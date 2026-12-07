import type { Provider, TranslationSettings } from './types';
import { FujinTranslate } from '../../modules/fujin-translate';

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

/** LibreTranslate names some languages differently. */
const LIBRE_CODES: Record<string, string> = { zh: 'zh-Hans' };
const fromLibre = (code: string) => (code.startsWith('zh') ? 'zh' : code);

export function libreProvider(baseUrl: string, apiKey: string): Provider {
  const url = baseUrl.replace(/\/+$/, '') + '/translate';
  return {
    async translate(texts, source, target) {
      const body: Record<string, unknown> = {
        q: texts,
        source: source === 'auto' ? 'auto' : (LIBRE_CODES[source] ?? source),
        target: LIBRE_CODES[target] ?? target,
        format: 'text',
      };
      if (apiKey) body.api_key = apiKey;
      const data = (await postJson(url, body)) as {
        translatedText?: string[] | string;
        detectedLanguage?: { language: string }[] | { language: string };
      };
      const out = Array.isArray(data.translatedText) ? data.translatedText : [data.translatedText ?? ''];
      const det = Array.isArray(data.detectedLanguage) ? data.detectedLanguage[0] : data.detectedLanguage;
      return { texts: out, detected: det?.language ? fromLibre(det.language) : undefined };
    },
  };
}

/** DeepL with the user's own key (keys ending in ":fx" use the free API). */
export function deeplProvider(key: string): Provider {
  const host = key.trim().endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const targetCode = (t: string) => ({ en: 'EN-US', pt: 'PT-PT', zh: 'ZH-HANS' })[t] ?? t.toUpperCase();
  return {
    async translate(texts, source, target) {
      const body: Record<string, unknown> = { text: texts, target_lang: targetCode(target) };
      if (source !== 'auto') body.source_lang = source.toUpperCase();
      const data = (await postJson(`${host}/v2/translate`, body, {
        Authorization: `DeepL-Auth-Key ${key.trim()}`,
      })) as { translations: { text: string; detected_source_language?: string }[] };
      return {
        texts: data.translations.map((t) => t.text),
        detected: data.translations[0]?.detected_source_language?.toLowerCase().slice(0, 2),
      };
    },
  };
}

export class ProviderUnavailable extends Error {}

/** On the phone (Google ML Kit): the text never leaves it; each language's model is downloaded once. */
function deviceProvider(native: NonNullable<typeof FujinTranslate>): Provider {
  return {
    translate: (texts, source, target) => native.translate(texts, source, target),
  };
}

export function providerFor(settings: TranslationSettings): Provider {
  switch (settings.provider) {
    case 'deepl':
      if (!settings.deeplKey.trim()) throw new ProviderUnavailable('deepl key missing');
      return deeplProvider(settings.deeplKey);
    case 'libre':
      if (!settings.libreUrl.trim()) throw new ProviderUnavailable('libretranslate server missing');
      return libreProvider(settings.libreUrl, settings.libreKey);
    default:
      if (!FujinTranslate) throw new ProviderUnavailable('on-device translation needs the Android app');
      return deviceProvider(FujinTranslate);
  }
}
