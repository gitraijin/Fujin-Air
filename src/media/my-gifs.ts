import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { File, Paths } from 'expo-file-system';
import { type EventTemplate, finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { useSyncExternalStore } from 'react';

import { MEDIA_SERVERS, uploadBytes } from '@/nostr/blossom';
import type { GifHit } from '@/nostr/gif-search';

/**
 * "My GIFs": GIFs you added yourself (from a file, or from a chat), kept on
 * this phone in a small JSON file. Adding uploads the file to a Blossom
 * server with a throwaway key; sharing it publicly additionally publishes a
 * GIF file event (kind 1063, NIP-94) so others find it in their GIF search.
 */
export type MyGif = GifHit & { words?: string; added: number };

const MAX = 200;
let list: MyGif[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function file() {
  return new File(Paths.document, 'my-gifs.json');
}

function load(): MyGif[] {
  if (list) return list;
  try {
    const f = file();
    list = f.exists ? (JSON.parse(f.textSync()) as MyGif[]).filter((g) => typeof g?.url === 'string') : [];
  } catch {
    list = [];
  }
  return list;
}

function save(next: MyGif[]) {
  list = next.slice(0, MAX);
  try {
    const f = file();
    if (!f.exists) f.create();
    f.write(JSON.stringify(list));
  } catch {
    // keeps working in memory
  }
  emit();
}

const EMPTY: MyGif[] = [];
export function useMyGifs(): MyGif[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => list ?? (load(), list ?? EMPTY),
  );
}

export function hasMyGif(url: string): boolean {
  return load().some((g) => g.url === url);
}

export function addMyGif(gif: Omit<MyGif, 'added'>) {
  const cur = load().filter((g) => g.url !== gif.url);
  save([{ ...gif, added: Date.now() }, ...cur]);
}

export function removeMyGif(url: string) {
  save(load().filter((g) => g.url !== url));
}

/** Reads the GIF size from its header (for the dim tag), or undefined. */
function gifDim(bytes: Uint8Array): { w: number; h: number } | undefined {
  if (bytes.length < 10 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return undefined;
  return { w: bytes[6] | (bytes[7] << 8), h: bytes[8] | (bytes[9] << 8) };
}

export function isGifFile(bytes: Uint8Array): boolean {
  return gifDim(bytes) !== undefined;
}

/** Uploads a GIF file (not encrypted: it is meant to be sent and reused). */
export async function uploadGif(bytes: Uint8Array, server: string): Promise<{ url: string; dim?: { w: number; h: number }; x: string }> {
  if (!isGifFile(bytes)) throw new Error('not a GIF file');
  if (bytes.length > 15 * 1024 * 1024) throw new Error('GIF too large (max 15 MB)');
  const sign = async (t: EventTemplate) => finalizeEvent(t, generateSecretKey());
  let lastError: unknown = null;
  for (const s of [server, ...MEDIA_SERVERS.filter((m) => m !== server)].slice(0, 4)) {
    try {
      const url = await uploadBytes(s, bytes, 'image/gif', sign);
      return { url, dim: gifDim(bytes), x: bytesToHex(sha256(bytes)) };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('upload failed');
}

/** The public GIF file event (kind 1063) for a GIF, to publish with the account. */
export function gifEventTemplate(g: { url: string; dim?: { w: number; h: number }; x?: string; words?: string }): EventTemplate {
  const words = (g.words ?? '').trim();
  const tags: string[][] = [['url', g.url], ['m', 'image/gif']];
  if (g.x) tags.push(['x', g.x]);
  if (g.dim) tags.push(['dim', `${g.dim.w}x${g.dim.h}`]);
  if (words) {
    tags.push(['alt', words]);
    for (const w of words.toLowerCase().split(/[\s,]+/).filter(Boolean).slice(0, 10)) tags.push(['t', w]);
  }
  return { kind: 1063, created_at: Math.floor(Date.now() / 1000), content: words, tags };
}

