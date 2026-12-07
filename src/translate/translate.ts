import type { NostrEvent } from 'nostr-tools/pure';

import { MARKDOWN_KINDS } from '@/nostr/address';

import { guessLanguage, taggedLanguage } from './detect';
import { buildJob } from './mask';
import { providerFor } from './providers';
import type { Provider, TranslationResult, TranslationSettings } from './types';

/** Translations of this session, per note and target language. Never written to disk. */
const cache = new Map<string, Promise<TranslationResult>>();

// At most two requests at a time and 40 a minute: the server allows 120 per
// minute and IP, and several phones may share one address at home.
let running = 0;
const waiting: (() => void)[] = [];
const started: number[] = [];
const PER_MINUTE = 40;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    for (;;) {
      const now = Date.now();
      while (started.length && now - started[0] > 60_000) started.shift();
      if (started.length < PER_MINUTE) break;
      await sleep(60_000 - (now - started[0]) + 50);
    }
    started.push(Date.now());
    try {
      return await fn();
    } catch (error) {
      // Too many requests: wait a little and try once more.
      if (error instanceof Error && /HTTP 429/.test(error.message)) {
        await sleep(15_000);
        return await fn();
      }
      throw error;
    }
  } finally {
    running--;
    waiting.shift()?.();
  }
}

// The server takes at most 5000 characters and 20 texts per request
// (LT_CHAR_LIMIT, LT_BATCH_LIMIT on translate01; DeepL allows 50): a long
// article goes out in several requests, each through the limit above.
const MAX_CHARS = 4500;
const MAX_TEXTS = 20;

/** Splits the texts into requests below the limits; one text that is too long goes alone. */
export function chunkTexts(texts: string[]): string[][] {
  const chunks: string[][] = [];
  let cur: string[] = [];
  let size = 0;
  for (const text of texts) {
    if (cur.length && (size + text.length > MAX_CHARS || cur.length >= MAX_TEXTS)) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(text);
    size += text.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** Translates any number of texts: in chunks, one request at a time, each counted by the rate limit. */
async function translateAll(provider: Provider, texts: string[], source: string, target: string): Promise<{ texts: string[]; detected?: string }> {
  const out: string[] = [];
  let detected: string | undefined;
  for (const chunk of chunkTexts(texts)) {
    const res = await slot(() => provider.translate(chunk, source, target));
    out.push(...res.texts);
    detected ??= res.detected;
  }
  return { texts: out, detected };
}

/** Articles (NIP-23) and listings (NIP-99) are Markdown: their syntax must survive the translation. */
/** Articles, and RaijinNews items (kind 11): their Markdown syntax must survive the translation. */
const isMarkdown = (event: NostrEvent) => MARKDOWN_KINDS.has(event.kind) || event.kind === 11;

/** Source language if we can tell without asking a server. */
export function knownLanguage(event: NostrEvent): string | null {
  return taggedLanguage(event) ?? guessLanguage(event.content);
}

/** True when this note should not even be offered for translation. */
export function skipTranslation(event: NostrEvent, target: string, neverFrom: string[]): boolean {
  const lang = knownLanguage(event);
  if (lang && (lang === target || neverFrom.includes(lang))) return true;
  return buildJob(event.content, isMarkdown(event)).queries.length === 0;
}

export function translateNote(
  event: NostrEvent,
  target: string,
  settings: TranslationSettings,
): Promise<TranslationResult> {
  const key = `${event.id}:${target}:${settings.provider}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const job = buildJob(event.content, isMarkdown(event));
      const known = knownLanguage(event);
      const provider = providerFor(settings);
      // A source the provider does not know fails; let it detect the language instead.
      const res = await translateAll(provider, job.queries, known ?? 'auto', target).catch((error: unknown) => {
        if (!known) throw error;
        return translateAll(provider, job.queries, 'auto', target);
      });
      const source = known ?? res.detected ?? 'auto';
      if (source === target || settings.neverFrom.includes(source)) return { status: 'same', source } as const;
      const pieces = new Map<number, string[]>();
      for (const i of job.broken(res.texts)) {
        const texts = job.pieces(i);
        if (!texts.length) continue;
        const fixed = await translateAll(provider, texts, source === 'auto' ? 'auto' : source, target).catch(() => null);
        if (fixed) pieces.set(i, fixed.texts);
      }
      return { status: 'translated', text: job.rebuild(res.texts, pieces), source } as const;
    })();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}
