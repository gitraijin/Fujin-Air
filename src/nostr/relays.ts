/**
 * Relays used before the account's own relay list (NIP-65, kind 10002) is known,
 * and to find that list. Big, well-connected general relays.
 */
export const BOOTSTRAP_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://offchain.pub',
  'wss://relay.nostr.net',
  'wss://nostr.bitcoiner.social',
];

/**
 * Suggestions on the relay screen (all answered with notes when checked,
 * 2026-11-28). Not used unless the user adds them.
 */
export const SUGGESTED_RELAYS = [
  'wss://relay.raijinhub.com',
  'wss://nostr.einundzwanzig.space',
  'wss://relay.nos.social',
  'wss://nostr.oxtr.dev',
  'wss://relay.coinos.io',
  'wss://nostr.data.haus',
  'wss://yabu.me',
  'wss://theforest.nostr1.com',
  'wss://relay.ditto.pub',
  'wss://nostr.wine',
  'wss://nostr.land',
];

/** The RaijinHub community relay: everyone reads, supporters write. */
export const STORM_RELAY = 'wss://relay.raijinhub.com';

/** Kinds a member's publish also sends to the RaijinHub relay (posts, not lists). */
export const MEMBER_KINDS = new Set([1, 6, 7, 11, 1111, 1068, 30023, 30402, 31923]);

let memberRelays: string[] = [];
/** Set by the storm provider once the account is known as a supporter. */
export function setMemberRelays(relays: string[]) {
  memberRelays = relays;
}
export function getMemberRelays(): string[] {
  return memberRelays;
}

/** Live streams and their chat (NIP-53). */
export const LIVE_RELAYS = ['wss://relay.zap.stream', 'wss://nos.lol', 'wss://relay.damus.io', 'wss://relay.primal.net'];

/** Podcast and music apps publish here (Fountain, Wavlake). */
export const PODCAST_RELAYS = ['wss://relay.fountain.fm', 'wss://relay.wavlake.com', 'wss://relay.primal.net', 'wss://relay.damus.io'];

/** Relays that index profiles and relay lists (kinds 0, 3, 10002). */
export const INDEXER_RELAYS = ['wss://purplepag.es', 'wss://relay.damus.io', 'wss://relay.primal.net'];

export function normalizeRelay(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'wss:' && u.protocol !== 'ws:') return null;
    return `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return null;
  }
}

/** Parses a NIP-65 relay list into read and write relays. */
export function parseRelayList(tags: string[][]): { read: string[]; write: string[] } {
  const read: string[] = [];
  const write: string[] = [];
  for (const [name, url, marker] of tags) {
    if (name !== 'r' || !url) continue;
    const relay = normalizeRelay(url);
    if (!relay) continue;
    if (marker !== 'write') read.push(relay);
    if (marker !== 'read') write.push(relay);
  }
  return { read, write };
}

/** Relays with full-text search (NIP-50), checked 2026-11-27. */
export const SEARCH_RELAYS = ['wss://search.nos.today', 'wss://relay.ditto.pub', 'wss://nostr.wine'];
