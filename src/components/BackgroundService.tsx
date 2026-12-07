import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import {
  backgroundAvailable,
  ensureNotificationPermission,
  isBackgroundRunning,
  loadBackgroundPref,
  startBackground,
  updateBackground,
  useBackgroundOn,
} from '@/net/background';
import { useTorMode, useTorStatus } from '@/net/tor';
import { pool } from '@/nostr/pool';
import { useT } from '@/preferences/PreferencesContext';

const UPDATE_MS = 10_000;

/** The notification: a summary line, and per relay a line for the expanded view. */
function useStatusText(): () => { text: string; details: string } {
  const t = useT();
  const torMode = useTorMode();
  const tor = useTorStatus();
  return () => {
    const relays = [...pool.listConnectionStatus()].map(([url, on]) => ({ host: url.replace(/^wss?:\/\//, '').replace(/\/$/, ''), on }));
    const connected = relays.filter((r) => r.on).length;
    const base = relays.length ? t('bg.connected', { connected, total: relays.length }) : t('bg.connecting');
    const text = torMode !== 'off' ? `${base} · ${tor.state === 'on' ? t('bg.viaTor') : t('bg.torStarting')}` : base;
    // Connected first, then the rest; alphabetical within each.
    const sorted = relays.sort((a, b) => Number(b.on) - Number(a.on) || a.host.localeCompare(b.host));
    const details = sorted.map((r) => `${r.on ? '●' : '○'} ${r.host}${r.on ? '' : ` · ${t('bg.disconnected')}`}`).join('\n');
    return { text, details };
  };
}

/**
 * Keeps the background service and its notification in step with the
 * setting and the relay connections (renders nothing).
 */
export function BackgroundService() {
  const t = useT();
  const on = useBackgroundOn();
  const latest = useStatusText();
  // A ref, so a new render does not restart the service and the timer.
  const text = useRef(latest);
  useEffect(() => {
    text.current = latest;
  });

  useEffect(() => {
    loadBackgroundPref().catch(() => {});
  }, []);

  useEffect(() => {
    if (!backgroundAvailable || !on) return;
    let alive = true;
    const start = () => {
      const now = text.current();
      return startBackground('Fujin Air', now.text, now.details, t('bg.channel'));
    };
    ensureNotificationPermission()
      .catch(() => false)
      .then(() => alive && start());
    const timer = setInterval(() => {
      const now = text.current();
      updateBackground('Fujin Air', now.text, now.details);
    }, UPDATE_MS);
    // Back in the foreground: start again if the system stopped the service.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !isBackgroundRunning()) start();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [on, t]);

  return null;
}
