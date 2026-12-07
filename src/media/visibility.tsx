import { createContext, useContext, useSyncExternalStore } from 'react';

/**
 * Which notes are on screen right now, reported by the feeds (only the
 * focused screen counts). Videos play while their note is visible and pause
 * when it scrolls away or another tab is opened.
 */
const byFeed = new Map<string, Set<string>>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function reportVisible(feed: string, ids: string[]) {
  byFeed.set(feed, new Set(ids));
  emit();
}

export function clearVisible(feed: string) {
  if (byFeed.delete(feed)) emit();
}

function isVisible(id: string): boolean {
  for (const set of byFeed.values()) if (set.has(id)) return true;
  return false;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The note a component belongs to; null outside a feed (note page: always "visible"). */
export const NoteIdContext = createContext<string | null>(null);

export function useNoteVisible(): boolean {
  const id = useContext(NoteIdContext);
  return useSyncExternalStore(
    subscribe,
    () => (id ? isVisible(id) : true),
    () => true,
  );
}

