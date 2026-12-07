import { useSyncExternalStore } from 'react';

import * as SecureStore from '@/lib/secure-store';
import { type ThemeColors, themes } from '@/theme';

/**
 * How articles are read: background, text size, font and line spacing.
 * One setting for all articles, kept on the device.
 */
export type ReaderMode = 'app' | 'light' | 'sepia' | 'night';
export type ReaderSettings = { mode: ReaderMode; size: number; serif: boolean; wide: boolean };

/** Text sizes, on top of the app's own text size. */
export const READER_SIZES = [0.85, 1, 1.15, 1.3, 1.5, 1.75] as const;
export const READER_MODES: ReaderMode[] = ['app', 'light', 'sepia', 'night'];
/** Line height factor for "wide" spacing. */
export const WIDE_SPACING = 1.25;

const KEY = 'fujin.reader.v1';
const DEFAULTS: ReaderSettings = { mode: 'app', size: 1, serif: false, wide: false };

/** The colours of a reading background; null: the app's theme. */
export function readerColors(mode: ReaderMode): { colors: ThemeColors; dark: boolean } | null {
  if (mode === 'light') return { colors: themes.light.colors, dark: false };
  if (mode === 'sepia') return { colors: themes.paper.colors, dark: false };
  if (mode === 'night') return { colors: themes.oled.colors, dark: true };
  return null;
}

function sanitize(raw: unknown): ReaderSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mode: READER_MODES.includes(v.mode as ReaderMode) ? (v.mode as ReaderMode) : DEFAULTS.mode,
    size: READER_SIZES.includes(v.size as never) ? (v.size as number) : DEFAULTS.size,
    serif: v.serif === true,
    wide: v.wide === true,
  };
}

let current = DEFAULTS;
const listeners = new Set<() => void>();
SecureStore.getItemAsync(KEY)
  .then((raw) => {
    if (!raw) return;
    current = sanitize(JSON.parse(raw));
    listeners.forEach((l) => l());
  })
  .catch(() => {});

export function updateReader(patch: Partial<ReaderSettings>) {
  current = sanitize({ ...current, ...patch });
  SecureStore.setItemAsync(KEY, JSON.stringify(current)).catch(() => {});
  listeners.forEach((l) => l());
}

export function useReader(): ReaderSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
