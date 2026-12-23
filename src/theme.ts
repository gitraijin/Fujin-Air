/**
 * Fujin design tokens and themes. Same roles as Raijin Wallet's theme.ts:
 * primary = main accent (buttons, links), accent = secondary highlight,
 * danger = errors/destructive, success = positive.
 *
 * Themes are plain data. Built-in themes live here; theme packs (later:
 * downloaded, see docs/themes.md) add more through registerThemes() after
 * parseThemePack() validated them. A pack can only bring colors, never code.
 */
export type ThemeColors = {
  bg: string;
  surface: string;
  border: string;
  borderStrong: string;
  text: string;
  textDim: string;
  textFaint: string;
  primary: string;
  accent: string;
  danger: string;
  success: string;
  /** Text/icons drawn on top of `primary`. */
  onPrimary: string;
};

export type ThemeName = string;

export type Theme = { name: ThemeName; label: string; dark: boolean; colors: ThemeColors; pack?: string };

const COLOR_KEYS: (keyof ThemeColors)[] = [
  'bg', 'surface', 'border', 'borderStrong', 'text', 'textDim', 'textFaint',
  'primary', 'accent', 'danger', 'success', 'onPrimary',
];

const t = (name: string, label: string, dark: boolean, c: string[]): Theme => ({
  name,
  label,
  dark,
  colors: Object.fromEntries(COLOR_KEYS.map((k, i) => [k, c[i]])) as ThemeColors,
});

//                         bg         surface    border     strong     text       dim        faint      primary    accent     danger     success    onPrimary
const BUILT_IN: Theme[] = [
  t('fujin', 'Fujin', true, ['#0A0614', '#140C24', '#251A3D', '#3A2A5E', '#ECE4FA', '#9A8BB8', '#5A4C78', '#9B4DFF', '#C4A0FF', '#FF4D7A', '#3DFF8B', '#FFFFFF']),
  t('storm', 'Storm', true, ['#060A1C', '#0D1430', '#1C2752', '#2C3A72', '#E9EDFF', '#8E9AC8', '#4A5584', '#FDD04C', '#7FA8FF', '#FF5A6E', '#3DFF8B', '#060A1C']),
  t('terminal', 'Terminal', true, ['#07080B', '#0D1016', '#1E2533', '#2E3850', '#D6DEEB', '#5F6B7E', '#3A4354', '#F7931A', '#00F0FF', '#FF2E88', '#3DFF8B', '#07080B']),
  t('matrix', 'Matrix', true, ['#000000', '#04110A', '#0F3320', '#1A5233', '#B8FFD0', '#3FA866', '#1E5C38', '#00FF66', '#7DFFB2', '#FF3355', '#00FF66', '#000000']),
  t('amber', 'Amber', true, ['#0A0600', '#140C02', '#3A2406', '#5C3A0A', '#FFC766', '#B07A22', '#5E4012', '#FFB000', '#FFD27A', '#FF5A36', '#FFE08A', '#0A0600']),
  t('cyberpunk', 'Cyberpunk', true, ['#0A0014', '#140726', '#2E1350', '#4A1F7A', '#F2E9FF', '#A07CC8', '#55377A', '#FF2E97', '#00F0FF', '#FF4D4D', '#B6FF3D', '#0A0014']),
  t('bitcoin', 'Bitcoin', true, ['#0C0C0C', '#161616', '#2A2A2A', '#3F3F3F', '#F5F5F5', '#9A9A9A', '#555555', '#F7931A', '#FFC56B', '#FF4A4A', '#4ADE80', '#0C0C0C']),
  t('oled', 'OLED', true, ['#000000', '#000000', '#1C1C1C', '#2E2E2E', '#E6E6E6', '#8A8A8A', '#454545', '#9B4DFF', '#C4A0FF', '#FF3B6B', '#3DFF8B', '#FFFFFF']),
  t('light', 'Light', false, ['#F6F3FB', '#FFFFFF', '#E2DAF0', '#C9BCE0', '#16101F', '#5E5272', '#A397B8', '#7A2FE0', '#5B21B6', '#D61F5C', '#11924A', '#FFFFFF']),
  t('paper', 'Paper', false, ['#F4EFE6', '#FBF8F2', '#DDD3C2', '#BFB29C', '#2B241A', '#6E604B', '#A69A86', '#7A3FD1', '#C2680A', '#C0263F', '#2E7D32', '#FFFFFF']),
  t('sakura', 'Sakura', false, ['#FFF5F8', '#FFFFFF', '#F6D6E1', '#E9B3C6', '#2A1420', '#7A4D60', '#B58A9C', '#D6336C', '#8E44AD', '#C0263F', '#2E7D32', '#FFFFFF']),
];

/**
 * Red night mode: red only, on black. Not in the theme list: it lies over the
 * chosen theme and comes with the window filter in modules/fujin-night.
 */
export const RED_COLORS: ThemeColors = t('red', 'Red', true, ['#000000', '#140000', '#480000', '#700000', '#FF0000', '#DC0000', '#A80000', '#FF0000', '#DC0000', '#FF0000', '#DC0000', '#000000']).colors;

/** All known themes: built-in first, then installed packs. */
export const themes: Record<ThemeName, Theme> = Object.fromEntries(BUILT_IN.map((x) => [x.name, x]));
export const THEME_ORDER: ThemeName[] = BUILT_IN.map((x) => x.name);
export const DEFAULT_THEME: ThemeName = 'fujin';
export const BUILT_IN_THEMES = new Set(THEME_ORDER);

/** Adds validated themes (from a pack). Built-in themes cannot be replaced. */
export function registerThemes(list: Theme[]) {
  for (const theme of list) {
    if (BUILT_IN_THEMES.has(theme.name)) continue;
    if (!(theme.name in themes)) THEME_ORDER.push(theme.name);
    themes[theme.name] = theme;
  }
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Validates a theme pack (format in docs/themes.md). Returns its themes with
 * ids prefixed by the pack id, or throws with a reason. Only colors are taken.
 */
export function parseThemePack(raw: unknown): { id: string; name: string; themes: Theme[] } {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (v.format !== 'fujin-theme-pack' || v.version !== 1) throw new Error('not a Fujin theme pack (v1)');
  const id = typeof v.id === 'string' && /^[a-z0-9-]{2,32}$/.test(v.id) ? v.id : null;
  const name = typeof v.name === 'string' ? v.name.slice(0, 40) : null;
  if (!id || !name) throw new Error('pack needs an id (a-z, 0-9, -) and a name');
  if (!Array.isArray(v.themes) || !v.themes.length || v.themes.length > 24) throw new Error('pack needs 1 to 24 themes');
  const list = v.themes.map((x, i) => {
    const th = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const c = (th.colors && typeof th.colors === 'object' ? th.colors : {}) as Record<string, unknown>;
    const missing = COLOR_KEYS.filter((k) => typeof c[k] !== 'string' || !HEX.test(c[k] as string));
    if (missing.length) throw new Error(`theme ${i + 1}: bad or missing colors: ${missing.join(', ')}`);
    if (typeof th.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(th.id)) throw new Error(`theme ${i + 1}: bad id`);
    return {
      name: `${id}/${th.id}`,
      label: typeof th.label === 'string' ? th.label.slice(0, 24) : th.id,
      dark: th.dark !== false,
      colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, c[k]])) as ThemeColors,
      pack: id,
    } satisfies Theme;
  });
  return { id, name, themes: list };
}

/** Accent colors the user can put on top of any theme (replaces `primary`). */
export const ACCENT_COLORS = ['#9B4DFF', '#F7931A', '#00F0FF', '#00FF66', '#FF2E97', '#FFB000', '#3D8BFF', '#FF3B3B'] as const;

/** Black or white text, whichever reads better on `hex`. */
export function readableOn(hex: string): string {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.4 ? '#000000' : '#FFFFFF';
}

/** Mixes two #RRGGBB colors: t=0 gives `a`, t=1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.replace('#', '').slice(i, i + 2), 16);
  return (
    '#' +
    [0, 2, 4]
      .map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Manrope, the text font of raijinhub.com (Raijin Wallet uses JetBrains Mono). */
export const fonts = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 } as const;

export { makeStyles, ThemeOverride, ThemeProvider, useTheme } from './theme-context';
