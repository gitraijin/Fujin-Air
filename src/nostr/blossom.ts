import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { EventTemplate, NostrEvent } from 'nostr-tools/pure';

/** Public Blossom servers that accept uploads from any Nostr key (checked 2026-11-28). */
export const MEDIA_SERVERS = [
  'https://blossom.primal.net',
  'https://nostr.download',
  'https://blossom.band',
  'https://blossom.nostr.build',
  'https://cdn.nostrcheck.me',
  'https://blossom.data.haus',
  'https://blossom.yakihonne.com',
  'https://nostr.media',
];

/** The sha256 in a Blossom URL (https://server/<64 hex>[.ext]), if it is one. */
export function blobHash(url: string): string | null {
  return /\/([0-9a-f]{64})(?:\.\w{1,5})?(?:\?.*)?$/i.exec(url)?.[1]?.toLowerCase() ?? null;
}

/** Other servers that may hold the same blob, tried when the original fails to load. */
export function mirrorsOf(url: string): string[] {
  const hash = blobHash(url);
  if (!hash) return [];
  const ext = /\.(\w{1,5})(?:\?.*)?$/.exec(url.split('/').pop() ?? '')?.[1];
  const origin = (() => {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  })();
  return MEDIA_SERVERS.filter((s) => s !== origin).map((s) => `${s}/${hash}${ext ? `.${ext}` : ''}`);
}
export const DEFAULT_MEDIA_SERVER = MEDIA_SERVERS[0];

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64(text: string): string {
  // btoa only takes Latin-1; the auth event is JSON and may contain other characters.
  return btoa(unescape(encodeURIComponent(text)));
}

/**
 * BUD-02 upload: PUT /upload with a signed kind-24242 authorization.
 * Returns the URL of the stored file.
 */
export async function uploadBlob(
  server: string,
  base64: string,
  mime: string,
  sign: (t: EventTemplate) => Promise<NostrEvent>,
): Promise<string> {
  return uploadBytes(server, base64ToBytes(base64), mime, sign);
}

/** BUD-02 upload of raw bytes (e.g. an encrypted file for a private message). */
export async function uploadBytes(
  server: string,
  bytes: Uint8Array,
  mime: string,
  sign: (t: EventTemplate) => Promise<NostrEvent>,
): Promise<string> {
  const hash = bytesToHex(sha256(bytes));
  const now = Math.floor(Date.now() / 1000);
  const auth = await sign({
    kind: 24242,
    created_at: now,
    content: 'Upload with Fujin Air',
    tags: [
      ['t', 'upload'],
      ['x', hash],
      ['expiration', String(now + 300)],
    ],
  });
  const res = await fetch(server.replace(/\/+$/, '') + '/upload', {
    method: 'PUT',
    headers: {
      Authorization: 'Nostr ' + toBase64(JSON.stringify(auth)),
      'Content-Type': mime,
      'X-SHA-256': hash,
    },
    // Only the bytes themselves, also when they are a view into a larger buffer.
    body: (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer,
  });
  if (!res.ok) throw new Error(res.headers.get('x-reason') || `HTTP ${res.status}`);
  const data = (await res.json()) as { url?: string; sha256?: string };
  if (!data.url) throw new Error('server sent no URL');
  if (data.sha256 && data.sha256 !== hash) throw new Error('server stored a different file');
  return data.url;
}
