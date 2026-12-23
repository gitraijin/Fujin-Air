import { getLocales } from 'expo-localization';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { isLang, type Lang, resolveLang, type Translate, translator } from '@/i18n';
import * as SecureStore from '@/lib/secure-store';
import { DEFAULT_ESPLORA } from '@/wallet/onchain';
import { DEFAULT_MEDIA_SERVER } from '@/nostr/blossom';
import { DEFAULT_TRANSLATION, RETIRED_LIBRE_URL, type TranslationSettings } from '@/translate/types';

const KEY = 'fujin.prefs.v1';

/** Emojis offered on a long press of the like button, in this order. */
export const DEFAULT_REACTIONS = ['❤️', '🤙', '🔥', '😂', '🫂', '😮', '😢', '⚡', '🙏', '👀'];

type Prefs = {
  language: Lang | 'auto';
  translation: TranslationSettings;
  mediaServer: string;
  /** Long-press reaction set (NIP-25 content). */
  reactions: string[];
  /** What a short tap on the like button sends: '+' (a plain like) or an emoji. */
  defaultReaction: string;
  /** Replies in the home feed. */
  showReplies: boolean;
  /** Preview cards for links (title, picture); loading them contacts the linked site. */
  linkPreviews: boolean;
  /** YouTube links with picture and player; off: a plain link, nothing is asked of Google. */
  youtube: boolean;
  /** Esplora API for the on-chain wallet (balance, coins, fees, broadcast). */
  esploraUrl: string;
  /** Show the on-chain card in the wallet tab. */
  onchain: boolean;
  /** Videos in notes load by themselves and play muted while on screen. */
  autoplayVideos: boolean;
  /** How QR codes are drawn. */
  qrStyle: QrStyle;
  /** The Fujin drum in the middle of QR codes. */
  qrLogo: boolean;
};

export type QrStyle = 'square' | 'rounded' | 'dots';

type PrefPatch = Partial<Pick<Prefs, 'reactions' | 'defaultReaction' | 'showReplies' | 'linkPreviews' | 'youtube' | 'esploraUrl' | 'onchain' | 'autoplayVideos' | 'qrStyle' | 'qrLogo'>>;

type PrefsContextValue = Prefs & {
  loaded: boolean;
  lang: Lang;
  t: Translate;
  /** Translation target as a concrete code ('app' resolved). */
  translateTarget: string;
  setLanguage: (language: Lang | 'auto') => void;
  setMediaServer: (url: string) => void;
  /** Patches the simple preferences (reactions, feed, links, on-chain). */
  updatePrefs: (patch: PrefPatch) => void;
  updateTranslation: (patch: Partial<TranslationSettings>) => void;
};

const PrefsContext = createContext<PrefsContextValue | null>(null);

function sanitize(raw: unknown): Prefs {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const tr = (v.translation && typeof v.translation === 'object' ? v.translation : {}) as Record<string, unknown>;
  const str = (x: unknown, d: string) => (typeof x === 'string' ? x : d);
  // A reaction is one short string without whitespace (an emoji, or "+").
  const okReaction = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 16 && !/\s/.test(x);
  const reactions = Array.isArray(v.reactions) ? [...new Set(v.reactions.filter(okReaction))].slice(0, 16) : [];
  const savedLibre = str(tr.libreUrl, '').trim();
  const retired = savedLibre === RETIRED_LIBRE_URL;
  const libreUrl = retired ? '' : savedLibre;
  return {
    reactions: reactions.length ? reactions : DEFAULT_REACTIONS,
    defaultReaction: okReaction(v.defaultReaction) ? v.defaultReaction : '+',
    showReplies: v.showReplies !== false,
    linkPreviews: v.linkPreviews !== false,
    youtube: v.youtube !== false,
    esploraUrl: typeof v.esploraUrl === 'string' && /^https?:\/\/\S+$/.test(v.esploraUrl) ? v.esploraUrl.replace(/\/+$/, '') : DEFAULT_ESPLORA,
    onchain: v.onchain !== false,
    autoplayVideos: v.autoplayVideos !== false,
    qrStyle: v.qrStyle === 'square' || v.qrStyle === 'dots' ? v.qrStyle : 'rounded',
    qrLogo: v.qrLogo !== false,
    language: isLang(v.language) ? v.language : 'auto',
    mediaServer: typeof v.mediaServer === 'string' && /^https:\/\//.test(v.mediaServer) ? v.mediaServer : DEFAULT_MEDIA_SERVER,
    translation: {
      mode: tr.mode === 'tap' || tr.mode === 'auto' ? tr.mode : DEFAULT_TRANSLATION.mode,
      target: str(tr.target, DEFAULT_TRANSLATION.target),
      neverFrom: Array.isArray(tr.neverFrom) ? tr.neverFrom.filter((x): x is string => typeof x === 'string') : [],
      // Still on the retired RaijinHub server (the old default): on the phone instead.
      // An empty server is fine: the user picks LibreTranslate first, then types the URL.
      provider: tr.provider === 'deepl' || (tr.provider === 'libre' && !retired) ? tr.provider : 'device',
      libreUrl,
      libreKey: str(tr.libreKey, ''),
      deeplKey: str(tr.deeplKey, ''),
    },
  };
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(() => sanitize(null));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((raw) => setPrefs(sanitize(raw ? JSON.parse(raw) : null)))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((fn: (p: Prefs) => Prefs) => {
    setPrefs((current) => {
      const next = sanitize(fn(current));
      SecureStore.setItemAsync(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setLanguage = useCallback((language: Lang | 'auto') => update((p) => ({ ...p, language })), [update]);
  const setMediaServer = useCallback((mediaServer: string) => update((p) => ({ ...p, mediaServer })), [update]);
  const updatePrefs = useCallback(
    (patch: PrefPatch) => update((p) => ({ ...p, ...patch })),
    [update],
  );
  const updateTranslation = useCallback(
    (patch: Partial<TranslationSettings>) => update((p) => ({ ...p, translation: { ...p.translation, ...patch } })),
    [update],
  );

  const lang = resolveLang(prefs.language, getLocales()[0]?.languageCode ?? null);
  const value = useMemo(
    () => ({
      ...prefs,
      loaded,
      lang,
      t: translator(lang),
      translateTarget: prefs.translation.target === 'app' ? lang : prefs.translation.target,
      setLanguage,
      setMediaServer,
      updatePrefs,
      updateTranslation,
    }),
    [prefs, loaded, lang, setLanguage, setMediaServer, updatePrefs, updateTranslation],
  );
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePreferences(): PrefsContextValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePreferences must be used inside <PreferencesProvider>');
  return ctx;
}

export const useT = () => usePreferences().t;
