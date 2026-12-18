import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import { Directory, File, Paths } from 'expo-file-system';
import type { EventTemplate, NostrEvent } from 'nostr-tools/pure';

import { MEDIA_SERVERS, mirrorsOf, uploadBytes } from './blossom';

/**
 * Files in private messages (NIP-17 kind 15), like other messengers do it:
 * the file is encrypted on the phone (AES-256-GCM, a fresh key per file),
 * uploaded to a Blossom server as an anonymous blob, and only the message
 * (itself end-to-end encrypted) carries the link, the key and the nonce. The
 * server sees random bytes.
 */
export type FileMeta = {
  url: string;
  mime: string;
  key?: string;
  nonce?: string;
  /** sha256 of the stored (encrypted) blob / of the original file. */
  x?: string;
  ox?: string;
  size?: number;
  dim?: { w: number; h: number };
  name?: string;
};

/** Files larger than this are not sent (encryption runs in JavaScript). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const tag = (tags: string[][], name: string) => tags.find((t) => t[0] === name)?.[1];

/** The file of a kind-15 message, or null when it lacks the link. */
export function fileMetaOf(content: string, tags: string[][]): FileMeta | null {
  const url = content.trim();
  if (!/^https?:\/\/\S+$/.test(url)) return null;
  const dim = /^(\d+)x(\d+)$/.exec(tag(tags, 'dim') ?? '');
  const size = Number(tag(tags, 'size'));
  const alg = tag(tags, 'encryption-algorithm');
  return {
    url,
    mime: tag(tags, 'file-type') ?? 'application/octet-stream',
    key: alg && alg !== 'aes-gcm' ? undefined : tag(tags, 'decryption-key'),
    nonce: tag(tags, 'decryption-nonce'),
    x: tag(tags, 'x'),
    ox: tag(tags, 'ox'),
    size: Number.isFinite(size) && size > 0 ? size : undefined,
    dim: dim ? { w: Number(dim[1]), h: Number(dim[2]) } : undefined,
    name: tag(tags, 'name') ?? tag(tags, 'alt'),
  };
}

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'file';
export function fileKind(mime: string): FileKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'pdf';
  return 'file';
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'text/plain': 'txt',
};
export function extOf(mime: string, name?: string): string {
  const fromName = name && /\.([a-z0-9]{1,6})$/i.exec(name)?.[1];
  return (fromName ?? EXT[mime] ?? 'bin').toLowerCase();
}

export function humanSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Encrypts and uploads a file; returns the kind-15 content and tags (without
 * the p tag, the sender adds it). Tries the chosen server first, then others.
 */
export async function prepareFile(
  bytes: Uint8Array,
  mime: string,
  name: string | undefined,
  dim: { w: number; h: number } | undefined,
  server: string,
  sign: (t: EventTemplate) => Promise<NostrEvent>,
  onStage?: (stage: 'encrypting' | 'uploading') => void,
): Promise<{ content: string; tags: string[][] }> {
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`file too large (max ${humanSize(MAX_FILE_BYTES)})`);
  onStage?.('encrypting');
  // Let the UI show the stage before the CPU-heavy part starts.
  await new Promise((r) => setTimeout(r, 30));
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = gcm(key, nonce).encrypt(bytes);
  onStage?.('uploading');
  let url = '';
  let lastError: unknown = null;
  for (const s of [server, ...MEDIA_SERVERS.filter((m) => m !== server)].slice(0, 4)) {
    try {
      url = await uploadBytes(s, cipher, 'application/octet-stream', sign);
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!url) throw lastError instanceof Error ? lastError : new Error('upload failed');
  const tags: string[][] = [
    ['file-type', mime],
    ['encryption-algorithm', 'aes-gcm'],
    ['decryption-key', bytesToHex(key)],
    ['decryption-nonce', bytesToHex(nonce)],
    ['x', bytesToHex(sha256(cipher))],
    ['ox', bytesToHex(sha256(bytes))],
    ['size', String(bytes.length)],
  ];
  if (dim) tags.push(['dim', `${dim.w}x${dim.h}`]);
  if (name) tags.push(['name', name.slice(0, 120)]);
  return { content: url, tags };
}

function dir(): Directory {
  const d = new Directory(Paths.cache, 'dm-files');
  if (!d.exists) d.create({ idempotent: true });
  return d;
}

async function download(url: string): Promise<Uint8Array> {
  let lastError: unknown = null;
  for (const u of [url, ...mirrorsOf(url).slice(0, 3)]) {
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('download failed');
}

const opening = new Map<string, Promise<string>>();

/**
 * The file of a message on this phone (downloaded and decrypted once, kept in
 * the app's cache folder); returns its file:// URI.
 */
export function openFile(meta: FileMeta): Promise<string> {
  const id = (meta.ox ?? meta.x ?? bytesToHex(sha256(new TextEncoder().encode(meta.url)))).slice(0, 32);
  const file = new File(dir(), `${id}.${extOf(meta.mime, meta.name)}`);
  if (file.exists && file.size > 0) return Promise.resolve(file.uri);
  let p = opening.get(id);
  if (!p) {
    p = (async () => {
      const blob = await download(meta.url);
      if (meta.x && bytesToHex(sha256(blob)) !== meta.x.toLowerCase()) throw new Error('file was changed on the server');
      let plain = blob;
      if (meta.key && meta.nonce) plain = gcm(hexToBytes(meta.key), hexToBytes(meta.nonce)).decrypt(blob);
      if (meta.ox && bytesToHex(sha256(plain)) !== meta.ox.toLowerCase()) throw new Error('file does not match its checksum');
      file.create({ overwrite: true });
      file.write(plain);
      return file.uri;
    })().finally(() => opening.delete(id));
    opening.set(id, p);
  }
  return p;
}

/** Already on the phone? (For showing pictures without a loading state.) */
export function cachedFileUri(meta: FileMeta): string | null {
  if (!meta.ox && !meta.x) return null;
  const id = (meta.ox ?? meta.x)!.slice(0, 32);
  const file = new File(dir(), `${id}.${extOf(meta.mime, meta.name)}`);
  return file.exists && file.size > 0 ? file.uri : null;
}
