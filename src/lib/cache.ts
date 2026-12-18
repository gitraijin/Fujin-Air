/**
 * Local event cache (SQLite on the device). Fujin shows what it has here at
 * once and then asks the relays only for what is new.
 *
 * What is stored: profiles (kind 0), the account's lists (3, 10000, 10002, 10003,
 * 10009, 10050), notes and reposts seen in feeds (1, 6, newest 3000 kept) and
 * private messages as they came: gift wraps (1059) and NIP-04 (4), still
 * encrypted; they are decrypted only for display. Raw signed events only, so
 * nothing in here can be forged without breaking the signature.
 */
import type { Filter } from 'nostr-tools/filter';
import type { NostrEvent } from 'nostr-tools/pure';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

const REPLACEABLE = new Set([0, 3, 10000, 10002, 10003, 10009, 10050]);
const MAX_NOTES = 3000;

let dbPromise: Promise<SQLiteDatabase | null> | null = null;

function db(): Promise<SQLiteDatabase | null> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const d = await openDatabaseAsync('fujin-cache.db');
      await d.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY NOT NULL,
          kind INTEGER NOT NULL,
          pubkey TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          owner TEXT,
          json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS events_kind_pubkey ON events (kind, pubkey, created_at);
        CREATE INDEX IF NOT EXISTS events_kind_time ON events (kind, created_at);
        CREATE INDEX IF NOT EXISTS events_owner ON events (owner, kind);
        CREATE TABLE IF NOT EXISTS deleted (id TEXT PRIMARY KEY NOT NULL);
        CREATE TABLE IF NOT EXISTS routes (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, json TEXT NOT NULL);
      `);
      return d;
    })().catch((error: unknown) => {
      console.warn('[cache] unavailable', error);
      return null;
    });
  }
  return dbPromise;
}

// Writes are collected and flushed together, once a second. Flushes run one
// after another: two transactions at once fail in SQLite ("cannot start a
// transaction within a transaction") and that batch was lost.
let pending: { event: NostrEvent; owner: string | null }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

/** Runs database writes strictly one after another. */
function serial(task: () => Promise<void>): Promise<void> {
  writing = writing.then(task, task);
  return writing;
}

function flush() {
  timer = null;
  return serial(writeBatch);
}

async function writeBatch() {
  const batch = pending;
  pending = [];
  const d = await db();
  if (!d || !batch.length) return;
  try {
    await d.withTransactionAsync(async () => {
      for (const { event: e, owner } of batch) {
        await d.runAsync(
          'INSERT OR IGNORE INTO events (id, kind, pubkey, created_at, owner, json) VALUES (?, ?, ?, ?, ?, ?)',
          e.id, e.kind, e.pubkey, e.created_at, owner, JSON.stringify(e),
        );
        if (REPLACEABLE.has(e.kind)) {
          // Keep only the newest version of a replaceable event.
          await d.runAsync('DELETE FROM events WHERE kind = ? AND pubkey = ? AND created_at < ?', e.kind, e.pubkey, e.created_at);
        }
      }
      await d.runAsync(
        `DELETE FROM events WHERE kind IN (1, 6) AND id NOT IN
         (SELECT id FROM events WHERE kind IN (1, 6) ORDER BY created_at DESC LIMIT ${MAX_NOTES})`,
      );
    });
  } catch (error) {
    console.warn('[cache] write failed', error);
  }
}

/** Remembers events; `owner` marks private ones (messages) of one account. */
export function cacheEvents(events: NostrEvent[], owner: string | null = null) {
  for (const event of events) pending.push({ event, owner });
  if (!timer) timer = setTimeout(flush, 1000);
}

const parse = (rows: { json: string }[]): NostrEvent[] =>
  rows.flatMap((r) => {
    try {
      return [JSON.parse(r.json) as NostrEvent];
    } catch {
      return [];
    }
  });

/** All cached profiles (newest per author). */
export async function cachedProfiles(limit = 5000): Promise<NostrEvent[]> {
  const d = await db();
  if (!d) return [];
  return parse(await d.getAllAsync<{ json: string }>('SELECT json FROM events WHERE kind = 0 ORDER BY created_at DESC LIMIT ?', limit));
}

/** Newest cached event of a replaceable kind by one author. */
export async function cachedLatest(kind: number, pubkey: string): Promise<NostrEvent | null> {
  const d = await db();
  if (!d) return null;
  return parse(await d.getAllAsync<{ json: string }>('SELECT json FROM events WHERE kind = ? AND pubkey = ? ORDER BY created_at DESC LIMIT 1', kind, pubkey))[0] ?? null;
}

/**
 * Cached notes for a feed filter. Only plain filters (kinds, optional
 * authors) are answered; tag filters return nothing and go to the relays.
 */
export async function cachedFeed(filter: Filter, limit = 40, around?: number): Promise<NostrEvent[]> {
  const extra = Object.keys(filter).filter((k) => !['kinds', 'authors', 'limit'].includes(k));
  if (extra.length || !filter.kinds?.length) return [];
  const d = await db();
  if (!d) return [];
  const kinds = filter.kinds.filter((k) => k === 1 || k === 6);
  if (!kinds.length) return [];
  const params: (string | number)[] = [...kinds];
  // Notes deleted by their authors (NIP-09) never come back from the cache.
  let where = `kind IN (${kinds.map(() => '?').join(',')}) AND id NOT IN (SELECT id FROM deleted)`;
  if (filter.authors?.length) {
    where += ` AND pubkey IN (${filter.authors.map(() => '?').join(',')})`;
    params.push(...filter.authors);
  }
  if (around === undefined) {
    return parse(await d.getAllAsync<{ json: string }>(`SELECT json FROM events WHERE ${where} ORDER BY created_at DESC LIMIT ?`, [...params, limit]));
  }
  // Reopening the app where you left off: the notes since that point plus a page before it.
  const newer = await d.getAllAsync<{ json: string }>(`SELECT json FROM events WHERE ${where} AND created_at >= ? ORDER BY created_at ASC LIMIT 400`, [...params, around]);
  const older = await d.getAllAsync<{ json: string }>(`SELECT json FROM events WHERE ${where} AND created_at < ? ORDER BY created_at DESC LIMIT ?`, [...params, around, limit]);
  return parse([...newer, ...older]);
}

/** Ids of notes deleted by their authors (NIP-09), remembered across starts. */
export async function cachedDeleted(): Promise<string[]> {
  const d = await db();
  if (!d) return [];
  return (await d.getAllAsync<{ id: string }>('SELECT id FROM deleted')).map((r) => r.id);
}

/** Forgets deleted notes and remembers that they were deleted (a relay may still send them). */
export function rememberDeleted(ids: string[]) {
  return serial(async () => {
    const d = await db();
    if (!d) return;
    try {
      await d.withTransactionAsync(async () => {
        for (const id of ids) {
          await d.runAsync('DELETE FROM events WHERE id = ?', id);
          await d.runAsync('INSERT OR IGNORE INTO deleted (id) VALUES (?)', id);
        }
        // A deleted note's id is enough to recognise it; keep the list from growing forever.
        await d.runAsync('DELETE FROM deleted WHERE rowid NOT IN (SELECT rowid FROM deleted ORDER BY rowid DESC LIMIT 5000)');
      });
    } catch (error) {
      console.warn('[cache] delete failed', error);
    }
  });
}

/** Cached private messages (still encrypted) of one account. */
export async function cachedPrivate(owner: string): Promise<NostrEvent[]> {
  const d = await db();
  if (!d) return [];
  return parse(await d.getAllAsync<{ json: string }>('SELECT json FROM events WHERE owner = ? AND kind IN (4, 1059) ORDER BY created_at DESC LIMIT 2000', owner));
}

/** Removes the private messages of an account (when it leaves the device). */
export function forgetPrivate(owner: string) {
  return serial(async () => {
    const d = await db();
    await d?.runAsync('DELETE FROM events WHERE owner = ?', owner);
    await d?.runAsync('DELETE FROM routes WHERE owner = ?', owner);
  });
}

/**
 * How private messages travelled (see nostr/dm-route.ts): which relays took
 * or brought them. Plain metadata of the account's own messages, no content.
 */
export function saveRoute(id: string, owner: string, json: string) {
  return serial(async () => {
    const d = await db();
    try {
      await d?.runAsync('INSERT OR REPLACE INTO routes (id, owner, json) VALUES (?, ?, ?)', id, owner, json);
    } catch (error) {
      console.warn('[cache] route write failed', error);
    }
  });
}

export async function cachedRoutes(owner: string): Promise<{ id: string; json: string }[]> {
  const d = await db();
  if (!d) return [];
  return d.getAllAsync<{ id: string; json: string }>('SELECT id, json FROM routes WHERE owner = ? LIMIT 5000', owner);
}
