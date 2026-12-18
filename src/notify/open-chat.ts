import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';

/**
 * The chat on screen right now: its messages need no notification. A chat
 * left open while Fujin Air is in the background is not on screen: its new
 * messages bring a notification like any other (before, they never did).
 */
let openPeer: string | null = null;

export function setOpenChat(peer: string | null) {
  openPeer = peer;
}

export function isChatOpen(peer: string): boolean {
  return openPeer === peer && AppState.currentState === 'active';
}

/** True while the app is in the foreground (for "read" only when really seen). */
export function useAppActive(): boolean {
  return useSyncExternalStore(
    (l) => {
      const sub = AppState.addEventListener('change', l);
      return () => sub.remove();
    },
    () => AppState.currentState === 'active',
  );
}
