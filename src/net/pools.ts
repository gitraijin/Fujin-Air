import type { SimplePool } from 'nostr-tools/pool';

import { getTorMode, isOnionUrl, onTorModeChange, type TorMode } from './tor';
import { RelayWebSocket } from './websocket';

/** Direct relays answer within seconds; over Tor the first circuit can take much longer. */
const DIRECT_CONNECT_MS = 3000;
const TOR_CONNECT_MS = 60_000;
const TOR_WAIT_FACTOR = 5;

/** Options every SimplePool in the app is created with. */
export const poolOptions = { websocketImplementation: RelayWebSocket } as const;

type Internals = {
  relays: Map<string, { ws?: { close?: () => void } }>;
  maxWaitForConnection: number;
  subscribeMap: (requests: { url: string }[], params: { maxWait?: number }) => unknown;
};

/**
 * Makes a pool follow the Tor mode: longer timeouts while relays go over Tor
 * (subscriptions that give up after a few seconds would otherwise end before
 * the first circuit is built), and on a mode change every open connection is
 * dropped, so nostr-tools reconnects (and resubscribes) on the new route.
 */
export function followTorMode(pool: SimplePool): void {
  const p = pool as unknown as Internals;
  const original = p.subscribeMap.bind(pool);
  p.subscribeMap = (requests, params) => {
    const slow = getTorMode() !== 'off' || requests.some((r) => isOnionUrl(r.url));
    const maxWait = slow && params?.maxWait ? Math.min(90_000, params.maxWait * TOR_WAIT_FACTOR) : params?.maxWait;
    return original(requests, { ...params, maxWait });
  };
  let current: TorMode | null = null;
  onTorModeChange((mode) => {
    p.maxWaitForConnection = mode === 'off' ? DIRECT_CONNECT_MS : TOR_CONNECT_MS;
    if (current !== null && current !== mode) {
      for (const relay of p.relays.values()) relay.ws?.close?.();
    }
    current = mode;
  });
}
