import { useSyncExternalStore } from 'react';

/**
 * YouTube videos in notes: a tap swaps the preview picture for YouTube's own
 * player (nothing loads before). Only one plays at a time, app-wide.
 */
const LINK = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;

export function youtubeId(url: string): string | null {
  return LINK.exec(url)?.[1] ?? null;
}

/** Start time of a link in seconds: t=90, t=90s, t=1h2m3s, start=90. */
export function youtubeStart(url: string): number {
  const v = /[?&#](?:t|start)=([\dhms]+)/i.exec(url)?.[1];
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v);
  const part = (unit: string) => Number(new RegExp(`(\\d+)${unit}`, 'i').exec(v)?.[1] ?? 0);
  return part('h') * 3600 + part('m') * 60 + part('s');
}

/** The player page: YouTube's variant that sets no tracking cookies before playing. */
export function embedUrl(url: string): string {
  const start = youtubeStart(url);
  return `https://www.youtube-nocookie.com/embed/${youtubeId(url)}?autoplay=1&playsinline=1&rel=0${start ? `&start=${start}` : ''}`;
}

let current: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l());
}

/** Starts the video of one card (by its own id); any other one stops. */
export const playYouTube = (card: string) => set(card);

/** Stops the card's video, if it is the one playing. */
export function stopYouTube(card: string) {
  if (current === card) set(null);
}

export function useYouTubePlaying(card: string): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current === card,
    () => false,
  );
}
