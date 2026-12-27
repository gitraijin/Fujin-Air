/** Web build: no local cache (the browser build is only for development). */
import type { Filter } from 'nostr-tools/filter';
import type { NostrEvent } from 'nostr-tools/pure';

export function cacheEvents(_events: NostrEvent[], _owner: string | null = null) {}
export async function cachedProfiles(_limit = 5000): Promise<NostrEvent[]> {
  return [];
}
export async function cachedLatest(_kind: number, _pubkey: string): Promise<NostrEvent | null> {
  return null;
}
export async function cachedFeed(_filter: Filter, _limit = 40, _around?: number): Promise<NostrEvent[]> {
  return [];
}
export async function cachedPrivate(_owner: string): Promise<NostrEvent[]> {
  return [];
}
export async function forgetPrivate(_owner: string) {}
export async function cachedDeleted(): Promise<string[]> {
  return [];
}
export async function rememberDeleted(_ids: string[]) {}
export function saveRoute(_id: string, _owner: string, _json: string) {
  return Promise.resolve();
}
export async function cachedRoutes(_owner: string): Promise<{ id: string; json: string }[]> {
  return [];
}
