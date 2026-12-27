import { cs } from './cs';
import { de } from './de';
import { el } from './el';
import { type Dict, en, type TKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { hi } from './hi';
import { hr } from './hr';
import { id } from './id';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { sv } from './sv';
import { tr } from './tr';
import { uk } from './uk';
import { vi } from './vi';
import { zh } from './zh';

export type { TKey } from './en';

/** App languages. */
export type Lang =
  | 'en'
  | 'de'
  | 'es'
  | 'fr'
  | 'it'
  | 'pt'
  | 'nl'
  | 'sv'
  | 'pl'
  | 'cs'
  | 'hr'
  | 'ru'
  | 'uk'
  | 'el'
  | 'tr'
  | 'id'
  | 'vi'
  | 'ja'
  | 'ko'
  | 'zh'
  | 'hi';

/** Languages in picker order, each named in its own language. */
export const LANGUAGES: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'sv', name: 'Svenska' },
  { code: 'pl', name: 'Polski' },
  { code: 'cs', name: 'Čeština' },
  { code: 'hr', name: 'Hrvatski' },
  { code: 'ru', name: 'Русский' },
  { code: 'uk', name: 'Українська' },
  { code: 'el', name: 'Ελληνικά' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh', name: '简体中文' },
  { code: 'hi', name: 'हिन्दी' },
];

const dictionaries: Record<Lang, Dict> = {
  en,
  de,
  es,
  fr,
  it,
  pt,
  nl,
  sv,
  pl,
  cs,
  hr,
  ru,
  uk,
  el,
  tr,
  id,
  vi,
  ja,
  ko,
  zh,
  hi,
};

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && value in dictionaries;
}

export function resolveLang(preference: Lang | 'auto', deviceLanguage: string | null): Lang {
  if (preference !== 'auto') return preference;
  // Older Android versions report Indonesian under its former code.
  if (deviceLanguage === 'in') return 'id';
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
export const NOTE_LANGUAGES: readonly Lang[] = LANGUAGES.map((l) => l.code);

const CODES = ["en", "de", "es", "fr", "it", "pt", "ja", "zh", "ru", "ko", "nl", "uk", "ar", "fa", "he", "th", "hi", "el", "tr", "pl", "hr", "sv", "cs", "id", "vi"] as const;

/** Names of note languages, per app language (same order as CODES). */
const NAMES: Record<Lang, string[]> = {
  en: ["English", "German", "Spanish", "French", "Italian", "Portuguese", "Japanese", "Chinese", "Russian", "Korean", "Dutch", "Ukrainian", "Arabic", "Persian", "Hebrew", "Thai", "Hindi", "Greek", "Turkish", "Polish", "Croatian", "Swedish", "Czech", "Indonesian", "Vietnamese"],
  de: ["Englisch", "Deutsch", "Spanisch", "Französisch", "Italienisch", "Portugiesisch", "Japanisch", "Chinesisch", "Russisch", "Koreanisch", "Niederländisch", "Ukrainisch", "Arabisch", "Persisch", "Hebräisch", "Thailändisch", "Hindi", "Griechisch", "Türkisch", "Polnisch", "Kroatisch", "Schwedisch", "Tschechisch", "Indonesisch", "Vietnamesisch"],
  es: ["inglés", "alemán", "español", "francés", "italiano", "portugués", "japonés", "chino", "ruso", "coreano", "neerlandés", "ucraniano", "árabe", "persa", "hebreo", "tailandés", "hindi", "griego", "turco", "polaco", "croata", "sueco", "checo", "indonesio", "vietnamita"],
  fr: ["anglais", "allemand", "espagnol", "français", "italien", "portugais", "japonais", "chinois", "russe", "coréen", "néerlandais", "ukrainien", "arabe", "persan", "hébreu", "thaï", "hindi", "grec", "turc", "polonais", "croate", "suédois", "tchèque", "indonésien", "vietnamien"],
  it: ["inglese", "tedesco", "spagnolo", "francese", "italiano", "portoghese", "giapponese", "cinese", "russo", "coreano", "olandese", "ucraino", "arabo", "persiano", "ebraico", "thailandese", "hindi", "greco", "turco", "polacco", "croato", "svedese", "ceco", "indonesiano", "vietnamita"],
  pt: ["inglês", "alemão", "espanhol", "francês", "italiano", "português", "japonês", "chinês", "russo", "coreano", "neerlandês", "ucraniano", "árabe", "persa", "hebraico", "tailandês", "hindi", "grego", "turco", "polaco", "croata", "sueco", "checo", "indonésio", "vietnamita"],
  ja: ["英語", "ドイツ語", "スペイン語", "フランス語", "イタリア語", "ポルトガル語", "日本語", "中国語", "ロシア語", "韓国語", "オランダ語", "ウクライナ語", "アラビア語", "ペルシア語", "ヘブライ語", "タイ語", "ヒンディー語", "ギリシャ語", "トルコ語", "ポーランド語", "クロアチア語", "スウェーデン語", "チェコ語", "インドネシア語", "ベトナム語"],
  zh: ["英语", "德语", "西班牙语", "法语", "意大利语", "葡萄牙语", "日语", "中文", "俄语", "韩语", "荷兰语", "乌克兰语", "阿拉伯语", "波斯语", "希伯来语", "泰语", "印地语", "希腊语", "土耳其语", "波兰语", "克罗地亚语", "瑞典语", "捷克语", "印尼语", "越南语"],
  ru: ["английский", "немецкий", "испанский", "французский", "итальянский", "португальский", "японский", "китайский", "русский", "корейский", "нидерландский", "украинский", "арабский", "персидский", "иврит", "тайский", "хинди", "греческий", "турецкий", "польский", "хорватский", "шведский", "чешский", "индонезийский", "вьетнамский"],
  hr: ["engleski", "njemački", "španjolski", "francuski", "talijanski", "portugalski", "japanski", "kineski", "ruski", "korejski", "nizozemski", "ukrajinski", "arapski", "perzijski", "hebrejski", "tajlandski", "hindski", "grčki", "turski", "poljski", "hrvatski", "švedski", "češki", "indonezijski", "vijetnamski"],
  nl: ["Engels", "Duits", "Spaans", "Frans", "Italiaans", "Portugees", "Japans", "Chinees", "Russisch", "Koreaans", "Nederlands", "Oekraïens", "Arabisch", "Perzisch", "Hebreeuws", "Thai", "Hindi", "Grieks", "Turks", "Pools", "Kroatisch", "Zweeds", "Tsjechisch", "Indonesisch", "Vietnamees"],
  sv: ["engelska", "tyska", "spanska", "franska", "italienska", "portugisiska", "japanska", "kinesiska", "ryska", "koreanska", "nederländska", "ukrainska", "arabiska", "persiska", "hebreiska", "thailändska", "hindi", "grekiska", "turkiska", "polska", "kroatiska", "svenska", "tjeckiska", "indonesiska", "vietnamesiska"],
  pl: ["angielski", "niemiecki", "hiszpański", "francuski", "włoski", "portugalski", "japoński", "chiński", "rosyjski", "koreański", "niderlandzki", "ukraiński", "arabski", "perski", "hebrajski", "tajski", "hindi", "grecki", "turecki", "polski", "chorwacki", "szwedzki", "czeski", "indonezyjski", "wietnamski"],
  cs: ["angličtina", "němčina", "španělština", "francouzština", "italština", "portugalština", "japonština", "čínština", "ruština", "korejština", "nizozemština", "ukrajinština", "arabština", "perština", "hebrejština", "thajština", "hindština", "řečtina", "turečtina", "polština", "chorvatština", "švédština", "čeština", "indonéština", "vietnamština"],
  uk: ["англійська", "німецька", "іспанська", "французька", "італійська", "португальська", "японська", "китайська", "російська", "корейська", "нідерландська", "українська", "арабська", "перська", "іврит", "тайська", "гінді", "грецька", "турецька", "польська", "хорватська", "шведська", "чеська", "індонезійська", "вʼєтнамська"],
  el: ["Αγγλικά", "Γερμανικά", "Ισπανικά", "Γαλλικά", "Ιταλικά", "Πορτογαλικά", "Ιαπωνικά", "Κινεζικά", "Ρωσικά", "Κορεατικά", "Ολλανδικά", "Ουκρανικά", "Αραβικά", "Περσικά", "Εβραϊκά", "Ταϊλανδικά", "Χίντι", "Ελληνικά", "Τουρκικά", "Πολωνικά", "Κροατικά", "Σουηδικά", "Τσεχικά", "Ινδονησιακά", "Βιετναμικά"],
  tr: ["İngilizce", "Almanca", "İspanyolca", "Fransızca", "İtalyanca", "Portekizce", "Japonca", "Çince", "Rusça", "Korece", "Felemenkçe", "Ukraynaca", "Arapça", "Farsça", "İbranice", "Tayca", "Hintçe", "Yunanca", "Türkçe", "Lehçe", "Hırvatça", "İsveççe", "Çekçe", "Endonezce", "Vietnamca"],
  id: ["Inggris", "Jerman", "Spanyol", "Prancis", "Italia", "Portugis", "Jepang", "Tionghoa", "Rusia", "Korea", "Belanda", "Ukraina", "Arab", "Persia", "Ibrani", "Thai", "Hindi", "Yunani", "Turki", "Polandia", "Kroasia", "Swedia", "Ceko", "Indonesia", "Vietnam"],
  vi: ["tiếng Anh", "tiếng Đức", "tiếng Tây Ban Nha", "tiếng Pháp", "tiếng Ý", "tiếng Bồ Đào Nha", "tiếng Nhật", "tiếng Trung", "tiếng Nga", "tiếng Hàn", "tiếng Hà Lan", "tiếng Ukraina", "tiếng Ả Rập", "tiếng Ba Tư", "tiếng Do Thái", "tiếng Thái", "tiếng Hindi", "tiếng Hy Lạp", "tiếng Thổ Nhĩ Kỳ", "tiếng Ba Lan", "tiếng Croatia", "tiếng Thụy Điển", "tiếng Séc", "tiếng Indonesia", "tiếng Việt"],
  ko: ["영어", "독일어", "스페인어", "프랑스어", "이탈리아어", "포르투갈어", "일본어", "중국어", "러시아어", "한국어", "네덜란드어", "우크라이나어", "아랍어", "페르시아어", "히브리어", "태국어", "힌디어", "그리스어", "튀르키예어", "폴란드어", "크로아티아어", "스웨덴어", "체코어", "인도네시아어", "베트남어"],
  hi: ["अंग्रेज़ी", "जर्मन", "स्पेनिश", "फ़्रेंच", "इतालवी", "पुर्तगाली", "जापानी", "चीनी", "रूसी", "कोरियाई", "डच", "यूक्रेनी", "अरबी", "फ़ारसी", "हिब्रू", "थाई", "हिन्दी", "यूनानी", "तुर्की", "पोलिश", "क्रोएशियाई", "स्वीडिश", "चेक", "इंडोनेशियाई", "वियतनामी"],
};

export function languageName(code: string, ui: Lang): string {
  const i = (CODES as readonly string[]).indexOf(code);
  return i >= 0 ? NAMES[ui][i] : code.toUpperCase();
}
