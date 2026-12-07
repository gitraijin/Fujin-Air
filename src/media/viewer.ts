import { useSyncExternalStore } from 'react';

/** The picture viewer: which pictures, starting at which one; null = closed. */
export type ViewerState = { urls: string[]; index: number } | null;

let state: ViewerState = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openViewer(urls: string[], index = 0) {
  if (!urls.length) return;
  state = { urls, index: Math.max(0, Math.min(urls.length - 1, index)) };
  emit();
}

export function closeViewer() {
  state = null;
  emit();
}

export function useViewer(): ViewerState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
