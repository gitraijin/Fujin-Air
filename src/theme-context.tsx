import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useColorScheme } from 'react-native';

import * as SecureStore from '@/lib/secure-store';

import { DEFAULT_THEME, parseThemePack, readableOn, registerThemes, type Theme, type ThemeColors, type ThemeName, themes } from './theme';

const SETTINGS_KEY = 'fujin.theme.v2';
const LEGACY_KEY = 'fujin.theme.v1';

/**
 * manual:   always `name`
 * system:   follows the system's light/dark setting (`light` / `dark` theme)
 * schedule: `dark` theme from `darkFrom` to `darkUntil` o'clock, else `light`
 */
export type ThemeMode = 'manual' | 'system' | 'schedule';

export type ThemeSettings = {
  mode: ThemeMode;
  name: ThemeName;
  dark: ThemeName;
  light: ThemeName;
  /** Replaces the theme's primary color; null = theme default. */
  accent: string | null;
  darkFrom: number;
  darkUntil: number;
  /** Text size factor for the whole app (on top of the system setting). */
  fontScale: number;
};

/** Text sizes offered in the settings: small to very large (for older eyes). */
export const FONT_SCALES = [0.9, 1, 1.15, 1.3, 1.5] as const;

// A function, not a constant: theme.ts re-exports this module, so values
// imported from it are not initialized yet while this module loads.
function defaultSettings(): ThemeSettings {
  return {
    mode: 'manual',
    name: DEFAULT_THEME,
    dark: DEFAULT_THEME,
    light: 'light',
    accent: null,
    darkFrom: 20,
    darkUntil: 7,
    fontScale: 1,
  };
}

type ThemeContextValue = Theme & {
  settings: ThemeSettings;
  updateSettings: (patch: Partial<ThemeSettings>) => void;
  /** Picks a fixed theme (manual mode). */
  setTheme: (name: ThemeName) => void;
  /** False until the saved theme has been read, to avoid a flash of the default. */
  loaded: boolean;
  /** Set by ThemeOverride (the article reader): text in the system serif font. */
  serif?: boolean;
  /** Set by ThemeOverride: line height factor on top of the text size. */
  lineSpacing?: number;
  /** The app theme's own colours, also inside a ThemeOverride (the reader's "App" preview). */
  appColors?: ThemeColors;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const PACKS_KEY = 'fujin.themepacks.v1';

/** Raw JSON of the installed packs, re-validated on every start. */
async function readPacks(): Promise<unknown[]> {
  const raw = await SecureStore.getItemAsync(PACKS_KEY);
  const list = raw ? (JSON.parse(raw) as unknown) : [];
  return Array.isArray(list) ? list : [];
}

async function loadThemePacks() {
  for (const raw of await readPacks()) {
    try {
      registerThemes(parseThemePack(raw).themes);
    } catch {
      /* a pack that no longer validates is ignored */
    }
  }
}

/**
 * Installs a theme pack (validated JSON, see docs/themes.md); replaces a pack
 * with the same id. Downloading packs comes later; this is the hook for it.
 */
export async function installThemePack(raw: unknown): Promise<string> {
  const pack = parseThemePack(raw);
  const others = (await readPacks()).filter((p) => (p as { id?: unknown })?.id !== pack.id);
  await SecureStore.setItemAsync(PACKS_KEY, JSON.stringify([...others, raw]));
  registerThemes(pack.themes);
  return pack.name;
}

function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && value in themes;
}

function isHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 24;
}

function sanitize(raw: unknown): ThemeSettings {
  const DEFAULT_SETTINGS = defaultSettings();
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mode: v.mode === 'system' || v.mode === 'schedule' ? v.mode : 'manual',
    name: isThemeName(v.name) ? v.name : DEFAULT_SETTINGS.name,
    dark: isThemeName(v.dark) && themes[v.dark].dark ? v.dark : DEFAULT_SETTINGS.dark,
    light: isThemeName(v.light) && !themes[v.light].dark ? v.light : DEFAULT_SETTINGS.light,
    accent: typeof v.accent === 'string' && /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : null,
    darkFrom: isHour(v.darkFrom) ? v.darkFrom : DEFAULT_SETTINGS.darkFrom,
    darkUntil: isHour(v.darkUntil) ? v.darkUntil : DEFAULT_SETTINGS.darkUntil,
    fontScale: FONT_SCALES.includes(v.fontScale as never) ? (v.fontScale as number) : 1,
  };
}

/** True if `hour` lies in [from, until), wrapping over midnight. */
export function inDarkHours(hour: number, from: number, until: number): boolean {
  if (from === until) return true;
  return from < until ? hour >= from && hour < until : hour >= from || hour < until;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ThemeSettings>(defaultSettings);
  const [loaded, setLoaded] = useState(false);
  const scheme = useColorScheme();
  const [hour, setHour] = useState(() => new Date().getHours());

  useEffect(() => {
    (async () => {
      // Installed theme packs first, so their themes are valid names below.
      await loadThemePacks();
      const saved = await SecureStore.getItemAsync(SETTINGS_KEY);
      if (saved) return sanitize(JSON.parse(saved));
      // Before v2 only the theme name was stored.
      const legacy = await SecureStore.getItemAsync(LEGACY_KEY);
      // v1 stored { name, mode }.
      const old = legacy ? (JSON.parse(legacy) as { name?: unknown; mode?: unknown }) : null;
      return sanitize(old ? { name: old.name, dark: old.name, mode: old.mode === 'system' ? 'system' : 'manual' } : null);
    })()
      .then(setSettings)
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  // The schedule needs the current hour; once a minute is plenty.
  useEffect(() => {
    if (settings.mode !== 'schedule') return;
    const timer = setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => clearInterval(timer);
  }, [settings.mode]);

  const updateSettings = useCallback((patch: Partial<ThemeSettings>) => {
    setSettings((current) => {
      const next = sanitize({ ...current, ...patch });
      SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setTheme = useCallback(
    (name: ThemeName) => updateSettings({ mode: 'manual', name }),
    [updateSettings],
  );

  const activeName: ThemeName =
    settings.mode === 'system'
      ? scheme === 'light'
        ? settings.light
        : settings.dark
      : settings.mode === 'schedule'
        ? inDarkHours(hour, settings.darkFrom, settings.darkUntil)
          ? settings.dark
          : settings.light
        : settings.name;

  const colors = useMemo<ThemeColors>(() => {
    const base = themes[activeName].colors;
    return settings.accent
      ? { ...base, primary: settings.accent, onPrimary: readableOn(settings.accent) }
      : base;
  }, [activeName, settings.accent]);

  const value = useMemo(
    () => ({ ...themes[activeName], colors, settings, updateSettings, setTheme, loaded }),
    [activeName, colors, settings, updateSettings, setTheme, loaded],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Another look for one part of the screen (the article reader): its own
 * colours, text size, serif font and line spacing. Everything inside that
 * uses makeStyles follows on its own.
 */
export function ThemeOverride({
  colors,
  dark,
  fontScale,
  serif,
  lineSpacing,
  children,
}: {
  colors?: ThemeColors;
  dark?: boolean;
  fontScale?: number;
  serif?: boolean;
  lineSpacing?: number;
  children: ReactNode;
}) {
  const base = useTheme();
  const value = useMemo(
    () => ({
      ...base,
      colors: colors ?? base.colors,
      dark: dark ?? base.dark,
      settings: fontScale === undefined ? base.settings : { ...base.settings, fontScale },
      serif: serif ?? base.serif,
      lineSpacing: lineSpacing ?? base.lineSpacing,
      appColors: base.appColors ?? base.colors,
    }),
    [base, colors, dark, fontScale, serif, lineSpacing],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

/**
 * Theme-aware StyleSheet. Define once at module level, call the returned hook
 * inside the component:
 *
 *   const useStyles = makeStyles((colors) => StyleSheet.create({ box: { backgroundColor: colors.surface } }));
 *   function Box() { const styles = useStyles(); ... }
 */
export function makeStyles<T>(factory: (colors: ThemeColors) => T) {
  const cache = new WeakMap<ThemeColors, Map<string, T>>();
  return function useStyles(): T {
    const { colors, settings, serif = false, lineSpacing = 1 } = useTheme();
    const scale = settings.fontScale;
    let byText = cache.get(colors);
    if (!byText) {
      byText = new Map();
      cache.set(colors, byText);
    }
    const key = `${scale}|${serif ? 1 : 0}|${lineSpacing}`;
    let styles = byText.get(key);
    if (!styles) {
      styles = scaleText(factory(colors), scale, serif, lineSpacing);
      byText.set(key, styles);
    }
    return styles;
  };
}

/** Manrope's weights as the system serif font: one family, the weight set apart. */
const SERIF_WEIGHT: Record<string, '400' | '600' | '700'> = {
  Manrope_400Regular: '400',
  Manrope_600SemiBold: '600',
  Manrope_700Bold: '700',
};

/**
 * Multiplies fontSize and lineHeight of every style in a StyleSheet by `scale`
 * (line heights also by `lineSpacing`); with `serif`, Manrope becomes the
 * system serif font.
 */
function scaleText<T>(sheet: T, scale: number, serif = false, lineSpacing = 1): T {
  if ((scale === 1 && !serif && lineSpacing === 1) || !sheet || typeof sheet !== 'object') return sheet;
  const out: Record<string, unknown> = {};
  for (const [name, style] of Object.entries(sheet as Record<string, unknown>)) {
    if (!style || typeof style !== 'object') {
      out[name] = style;
      continue;
    }
    const s = { ...(style as Record<string, unknown>) };
    if (typeof s.fontSize === 'number') s.fontSize = Math.round(s.fontSize * scale * 2) / 2;
    if (typeof s.lineHeight === 'number') s.lineHeight = Math.round(s.lineHeight * scale * lineSpacing);
    if (serif && typeof s.fontFamily === 'string' && SERIF_WEIGHT[s.fontFamily]) {
      s.fontWeight = SERIF_WEIGHT[s.fontFamily];
      s.fontFamily = 'serif';
    } else if (serif && s.fontFamily === undefined && typeof s.fontSize === 'number') {
      // Text in the system font (note texts set no family): serif as well.
      s.fontFamily = 'serif';
    }
    out[name] = s;
  }
  return out as T;
}
