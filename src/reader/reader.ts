import { useSyncExternalStore } from 'react';

import * as SecureStore from '@/lib/secure-store';
import { RED_COLORS, type ThemeColors, themes } from '@/theme';

/**
 * How articles are read: background, text size, font and line spacing.
 * One setting for all articles, kept on the device.
 * red: the red night mode (red light only, see modules/fujin-night).
 */
export type ReaderMode = 'app' | 'light' | 'sepia' | 'night' | 'red';
export type ReaderSettings = {
  mode: ReaderMode;
  /** The background the red night mode goes back to. */
  before: ReaderMode;
  /** Brightness of the red night mode, one of RED_LEVELS. */
  redLevel: number;
  /** Red night mode: dim through the picture, not through the panel (which would flicker). */
  steady: boolean;
  size: number;
  serif: boolean;
  wide: boolean;
};

/** Text sizes, on top of the app's own text size. */
export const READER_SIZES = [0.85, 1, 1.15, 1.3, 1.5, 1.75] as const;
export const READER_MODES: ReaderMode[] = ['app', 'light', 'sepia', 'night', 'red'];
/** Pixel brightness steps of the red night mode. */
export const RED_LEVELS = [0.18, 0.26, 0.36, 0.5, 0.7, 1] as const;
/** Line height factor for "wide" spacing. */
export const WIDE_SPACING = 1.25;

const KEY = 'fujin.reader.v1';
const DEFAULTS: ReaderSettings = { mode: 'app', before: 'app', redLevel: 0.5, steady: true, size: 1, serif: false, wide: false };

/** The colours of a reading background; null: the app's theme. */
export function readerColors(mode: ReaderMode): { colors: ThemeColors; dark: boolean } | null {
  if (mode === 'light') return { colors: themes.light.colors, dark: false };
  if (mode === 'sepia') return { colors: themes.paper.colors, dark: false };
  if (mode === 'night') return { colors: themes.oled.colors, dark: true };
  if (mode === 'red') return { colors: RED_COLORS, dark: true };
  return null;
}

function sanitize(raw: unknown): ReaderSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mode: READER_MODES.includes(v.mode as ReaderMode) ? (v.mode as ReaderMode) : DEFAULTS.mode,
    before: v.before !== 'red' && READER_MODES.includes(v.before as ReaderMode) ? (v.before as ReaderMode) : DEFAULTS.before,
    redLevel: RED_LEVELS.includes(v.redLevel as never) ? (v.redLevel as number) : DEFAULTS.redLevel,
    steady: v.steady !== false,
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
  const before = patch.mode === 'red' && current.mode !== 'red' ? current.mode : current.before;
  current = sanitize({ ...current, before, ...patch });
  SecureStore.setItemAsync(KEY, JSON.stringify(current)).catch(() => {});
  listeners.forEach((l) => l());
}

/** Switches the red night mode; off goes back to the background from before. */
export function setRed(on: boolean) {
  updateReader({ mode: on ? 'red' : current.before });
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
