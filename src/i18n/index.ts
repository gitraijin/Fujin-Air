import { de } from './de';
import { type Dict, en, type TKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { ja } from './ja';
import { pt } from './pt';
import { ru } from './ru';
import { zh } from './zh';

export type { TKey } from './en';

/** App languages: the same nine as raijinhub.com. */
export type Lang = 'en' | 'de' | 'es' | 'fr' | 'it' | 'pt' | 'ja' | 'zh' | 'ru';

/** Languages in picker order, each named in its own language. */
export const LANGUAGES: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' },
  { code: 'ja', name: '日本語' },
  { code: 'zh', name: '简体中文' },
  { code: 'ru', name: 'Русский' },
];

const dictionaries: Record<Lang, Dict> = { en, de, es, fr, it, pt, ja, zh, ru };

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && value in dictionaries;
}

export function resolveLang(preference: Lang | 'auto', deviceLanguage: string | null): Lang {
  if (preference !== 'auto') return preference;
  return isLang(deviceLanguage) ? deviceLanguage : 'en';
}

export type TParams = Record<string, string | number>;
export type Translate = (key: TKey, params?: TParams) => string;

export function translator(lang: Lang): Translate {
  const dict = dictionaries[lang];
  return (key, params) => {
    const text = dict[key] ?? en[key];
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
  };
}

/** Languages notes can be translated into / from, with their names per UI language. */
export const NOTE_LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'pt', 'ja', 'zh', 'ru'] as const;

const CODES = ["en", "de", "es", "fr", "it", "pt", "ja", "zh", "ru", "ko", "nl", "uk", "ar", "fa", "he", "th", "hi", "el", "tr", "pl"] as const;

/** Names of note languages, per app language (same order as CODES). */
const NAMES: Record<Lang, string[]> = {
  en: ["English", "German", "Spanish", "French", "Italian", "Portuguese", "Japanese", "Chinese", "Russian", "Korean", "Dutch", "Ukrainian", "Arabic", "Persian", "Hebrew", "Thai", "Hindi", "Greek", "Turkish", "Polish"],
  de: ["Englisch", "Deutsch", "Spanisch", "Französisch", "Italienisch", "Portugiesisch", "Japanisch", "Chinesisch", "Russisch", "Koreanisch", "Niederländisch", "Ukrainisch", "Arabisch", "Persisch", "Hebräisch", "Thailändisch", "Hindi", "Griechisch", "Türkisch", "Polnisch"],
  es: ["inglés", "alemán", "español", "francés", "italiano", "portugués", "japonés", "chino", "ruso", "coreano", "neerlandés", "ucraniano", "árabe", "persa", "hebreo", "tailandés", "hindi", "griego", "turco", "polaco"],
  fr: ["anglais", "allemand", "espagnol", "français", "italien", "portugais", "japonais", "chinois", "russe", "coréen", "néerlandais", "ukrainien", "arabe", "persan", "hébreu", "thaï", "hindi", "grec", "turc", "polonais"],
  it: ["inglese", "tedesco", "spagnolo", "francese", "italiano", "portoghese", "giapponese", "cinese", "russo", "coreano", "olandese", "ucraino", "arabo", "persiano", "ebraico", "thailandese", "hindi", "greco", "turco", "polacco"],
  pt: ["inglês", "alemão", "espanhol", "francês", "italiano", "português", "japonês", "chinês", "russo", "coreano", "neerlandês", "ucraniano", "árabe", "persa", "hebraico", "tailandês", "hindi", "grego", "turco", "polaco"],
  ja: ["英語", "ドイツ語", "スペイン語", "フランス語", "イタリア語", "ポルトガル語", "日本語", "中国語", "ロシア語", "韓国語", "オランダ語", "ウクライナ語", "アラビア語", "ペルシア語", "ヘブライ語", "タイ語", "ヒンディー語", "ギリシャ語", "トルコ語", "ポーランド語"],
  zh: ["英语", "德语", "西班牙语", "法语", "意大利语", "葡萄牙语", "日语", "中文", "俄语", "韩语", "荷兰语", "乌克兰语", "阿拉伯语", "波斯语", "希伯来语", "泰语", "印地语", "希腊语", "土耳其语", "波兰语"],
  ru: ["английский", "немецкий", "испанский", "французский", "итальянский", "португальский", "японский", "китайский", "русский", "корейский", "нидерландский", "украинский", "арабский", "персидский", "иврит", "тайский", "хинди", "греческий", "турецкий", "польский"],
};

export function languageName(code: string, ui: Lang): string {
  const i = (CODES as readonly string[]).indexOf(code);
  return i >= 0 ? NAMES[ui][i] : code.toUpperCase();
}
