/** NIP-11 relay information plus how long the relay took to answer. */
export type RelayInfo = {
  name?: string;
  description?: string;
  software?: string;
  version?: string;
  contact?: string;
  supported_nips?: number[];
  limitation?: { auth_required?: boolean; payment_required?: boolean; restricted_writes?: boolean; max_message_length?: number };
  payments_url?: string;
  icon?: string;
  ms: number;
};

const cache = new Map<string, Promise<RelayInfo | null>>();

export function getRelayInfo(url: string, fresh = false): Promise<RelayInfo | null> {
  let p = fresh ? undefined : cache.get(url);
  if (!p) {
    p = load(url);
    cache.set(url, p);
  }
  return p;
}

async function load(url: string): Promise<RelayInfo | null> {
  const http = url.replace(/^ws/, 'http');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  const t0 = Date.now();
  try {
    const res = await fetch(http, { headers: { accept: 'application/nostr+json' }, signal: ctrl.signal });
    const ms = Date.now() - t0;
    const body = (await res.json()) as Omit<RelayInfo, 'ms'>;
    return { ...body, ms };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Short names for NIPs a user might care about. */
export const NIP_NAMES: Record<number, string> = {
  1: 'Basics',
  9: 'Delete',
  11: 'Info',
  17: 'Private DMs',
  40: 'Expiry',
  42: 'Login',
  45: 'Counts',
  50: 'Search',
  59: 'Gift wrap',
  70: 'Protected',
  77: 'Sync',
};
