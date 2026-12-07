import { useSyncExternalStore } from 'react';

import { RaijinTor, type TorStatus } from '../../modules/raijin-tor';
import * as SecureStore from '@/lib/secure-store';

export type { TorStatus } from '../../modules/raijin-tor';

/**
 * Tor in Fujin Air (embedded Tor daemon, Android only, shared with Raijin
 * Wallet's raijin-tor module).
 *
 * - off: everything direct; only .onion addresses go over Tor.
 * - relays: Nostr relays over Tor (relays no longer see your IP address);
 *   web requests and media stay direct.
 * - all: relays, web requests (NIP-05, link previews, zaps, uploads,
 *   translation, wallet) and pictures over Tor; videos and audio only on tap,
 *   because they cannot go through Tor.
 */
export type TorMode = 'off' | 'relays' | 'all';

const KEY = 'fujin.tor.v1';

/** Embedded Tor exists on Android only (null module on web and iOS). */
export const torAvailable = RaijinTor !== null;

let mode: TorMode = 'off';
let loaded = false;
const modeListeners = new Set<() => void>();
const changeHooks = new Set<(mode: TorMode) => void>();

/** Reads the saved mode. Must finish before the first connection (see TorGate). */
export async function loadTorMode(): Promise<TorMode> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const saved = raw ? (JSON.parse(raw) as { mode?: string }).mode : null;
    mode = torAvailable && (saved === 'relays' || saved === 'all') ? saved : 'off';
  } catch {
    mode = 'off';
  }
  loaded = true;
  changeHooks.forEach((h) => h(mode));
  return mode;
}

export function isTorModeLoaded(): boolean {
  return loaded;
}

export function getTorMode(): TorMode {
  return mode;
}

export async function setTorMode(next: TorMode): Promise<void> {
  const value = torAvailable ? next : 'off';
  await SecureStore.setItemAsync(KEY, JSON.stringify({ mode: value }));
  mode = value;
  modeListeners.forEach((l) => l());
  changeHooks.forEach((h) => h(value));
  // Off stops the daemon; a .onion address starts it again on demand.
  if (value === 'off') RaijinTor?.stop();
  else RaijinTor?.start().catch(() => {});
}

/** For the network layer: called on load and on every change (pool timeouts, reconnects). */
export function onTorModeChange(hook: (mode: TorMode) => void): () => void {
  changeHooks.add(hook);
  return () => changeHooks.delete(hook);
}

export function useTorMode(): TorMode {
  return useSyncExternalStore(
    (l) => {
      modeListeners.add(l);
      return () => modeListeners.delete(l);
    },
    () => mode,
  );
}

/* ------------------------------------------------------------------ */
/* Routing decisions                                                   */
/* ------------------------------------------------------------------ */

function hostnameOf(url: string): string {
  return url
    .replace(/^\w+:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
}

export function isOnionUrl(url: string): boolean {
  return hostnameOf(url).endsWith('.onion');
}

function isLocal(url: string): boolean {
  const host = hostnameOf(url);
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/** A relay connection (WebSocket) goes over Tor. */
export function relayViaTor(url: string): boolean {
  if (!torAvailable || isLocal(url)) return false;
  return mode !== 'off' || isOnionUrl(url);
}

/** A web request goes over Tor. */
export function httpViaTor(url: string): boolean {
  if (!torAvailable || isLocal(url) || !/^https?:/i.test(url)) return false;
  return mode === 'all' || isOnionUrl(url);
}

/** Pictures are fetched over Tor; videos and audio wait for a tap. */
export function mediaViaTor(): boolean {
  return torAvailable && mode === 'all';
}

/* ------------------------------------------------------------------ */
/* Daemon status                                                       */
/* ------------------------------------------------------------------ */

const OFF: TorStatus = { state: 'off', progress: 0, socksPort: 0, error: null };
let status: TorStatus = RaijinTor?.getStatus() ?? OFF;
const statusListeners = new Set<() => void>();

RaijinTor?.addListener('onStatus', (next) => {
  status = next;
  statusListeners.forEach((l) => l());
});

export function getTorStatus(): TorStatus {
  return status;
}

export function useTorStatus(): TorStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    getTorStatus,
    getTorStatus,
  );
}

export function startTor(): Promise<number> {
  if (!RaijinTor) return Promise.reject(new Error('Tor is not available on this device.'));
  return RaijinTor.start();
}
