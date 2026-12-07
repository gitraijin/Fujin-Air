import { useSyncExternalStore } from 'react';

import * as SecureStore from '@/lib/secure-store';

/**
 * Which events bring a system notification while Fujin Air is in the
 * background (Settings → Notifications). Private messages from people you
 * know are on; requests from strangers are off (that is where spam lands);
 * the text of a private message stays off the lock screen unless asked for.
 */
export type NotifySettings = {
  dm: boolean;
  dmRequests: boolean;
  replies: boolean;
  zaps: boolean;
  reactions: boolean;
  reposts: boolean;
  /** Show the text of private messages in the notification. */
  showText: boolean;
};

export const NOTIFY_DEFAULTS: NotifySettings = { dm: true, dmRequests: false, replies: true, zaps: true, reactions: false, reposts: false, showText: false };
const KEY = 'fujin.notify.v1';

let current = NOTIFY_DEFAULTS;
const listeners = new Set<() => void>();

function sanitize(raw: unknown): NotifySettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...NOTIFY_DEFAULTS };
  for (const k of Object.keys(NOTIFY_DEFAULTS) as (keyof NotifySettings)[]) if (typeof v[k] === 'boolean') out[k] = v[k] as boolean;
  return out;
}

SecureStore.getItemAsync(KEY)
  .then((raw) => {
    if (!raw) return;
    current = sanitize(JSON.parse(raw));
    listeners.forEach((l) => l());
  })
  .catch(() => {});

export function getNotify(): NotifySettings {
  return current;
}

export function updateNotify(patch: Partial<NotifySettings>) {
  current = sanitize({ ...current, ...patch });
  SecureStore.setItemAsync(KEY, JSON.stringify(current)).catch(() => {});
  listeners.forEach((l) => l());
}

export function useNotify(): NotifySettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
