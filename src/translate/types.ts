export type TranslationMode = 'off' | 'tap' | 'auto';
/** 'device' = on the phone (ML Kit, Android); 'deepl' and 'libre' need the user's own key or server. */
export type ProviderName = 'libre' | 'deepl' | 'device';

export type TranslationSettings = {
  mode: TranslationMode;
  /** ISO-639-1 code, or 'app' = the app language. */
  target: string;
  /** Source languages never translated (ISO-639-1). */
  neverFrom: string[];
  provider: ProviderName;
  libreUrl: string;
  libreKey: string;
  deeplKey: string;
};

/**
 * RaijinHub's own LibreTranslate server (translate01) was switched off on
 * 2026-11-30: nine languages did not fit in its memory. Settings that still
 * point there move to on-device translation.
 */
export const RETIRED_LIBRE_URL = 'https://translate.raijinhub.com';

export const DEFAULT_TRANSLATION: TranslationSettings = {
  // Off until the user turns it on: ML Kit reports usage data to Google.
  mode: 'off',
  target: 'app',
  neverFrom: [],
  provider: 'device',
  libreUrl: '',
  libreKey: '',
  deeplKey: '',
};

export type Provider = {
  /** Translates each text; `source` 'auto' lets the provider detect it. */
  translate(texts: string[], source: string, target: string): Promise<{ texts: string[]; detected?: string }>;
};

export type TranslationResult =
  | { status: 'translated'; text: string; source: string }
  | { status: 'same'; source: string };
