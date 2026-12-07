import { SimplePool } from 'nostr-tools/pool';

import { followTorMode, poolOptions } from '@/net/pools';

import { verifyEvent } from './verify';

/**
 * One relay pool for the whole app (relays go over Tor when the Tor mode says
 * so). Signatures are checked natively (see verify.ts).
 */
export const pool = new SimplePool({ enablePing: true, enableReconnect: true, verifyEvent, ...poolOptions } as ConstructorParameters<typeof SimplePool>[0]);
followTorMode(pool);

export function uniq<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}
