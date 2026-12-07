/** Short relative time like "now", "5m", "3h", "2d", or a date for older notes. */
export function shortAge(createdAt: number, now = Date.now() / 1000, locale?: string): string {
  const s = Math.max(0, Math.floor(now - createdAt));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(createdAt * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

type Unit = 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year';

/**
 * "N units ago" / "in N units" per language. Android's JavaScript engine
 * (Hermes) has no Intl.RelativeTimeFormat, so this table stands in for it
 * (using `new Intl.RelativeTimeFormat` crashed the app on phones).
 */
const UNITS: Record<string, Record<Unit, [string, string]>> = {
  en: { second: ['second', 'seconds'], minute: ['minute', 'minutes'], hour: ['hour', 'hours'], day: ['day', 'days'], month: ['month', 'months'], year: ['year', 'years'] },
  de: { second: ['Sekunde', 'Sekunden'], minute: ['Minute', 'Minuten'], hour: ['Stunde', 'Stunden'], day: ['Tag', 'Tagen'], month: ['Monat', 'Monaten'], year: ['Jahr', 'Jahren'] },
  es: { second: ['segundo', 'segundos'], minute: ['minuto', 'minutos'], hour: ['hora', 'horas'], day: ['día', 'días'], month: ['mes', 'meses'], year: ['año', 'años'] },
  fr: { second: ['seconde', 'secondes'], minute: ['minute', 'minutes'], hour: ['heure', 'heures'], day: ['jour', 'jours'], month: ['mois', 'mois'], year: ['an', 'ans'] },
  it: { second: ['secondo', 'secondi'], minute: ['minuto', 'minuti'], hour: ['ora', 'ore'], day: ['giorno', 'giorni'], month: ['mese', 'mesi'], year: ['anno', 'anni'] },
  pt: { second: ['segundo', 'segundos'], minute: ['minuto', 'minutos'], hour: ['hora', 'horas'], day: ['dia', 'dias'], month: ['mês', 'meses'], year: ['ano', 'anos'] },
  ja: { second: ['秒', '秒'], minute: ['分', '分'], hour: ['時間', '時間'], day: ['日', '日'], month: ['か月', 'か月'], year: ['年', '年'] },
  zh: { second: ['秒', '秒'], minute: ['分钟', '分钟'], hour: ['小时', '小时'], day: ['天', '天'], month: ['个月', '个月'], year: ['年', '年'] },
  ru: { second: ['секунду', 'секунд'], minute: ['минуту', 'минут'], hour: ['час', 'часов'], day: ['день', 'дней'], month: ['месяц', 'месяцев'], year: ['год', 'лет'] },
};

// Russian has three forms: 1 час, 2–4 часа, 5+ часов.
const RU_FEW: Record<Unit, string> = { second: 'секунды', minute: 'минуты', hour: 'часа', day: 'дня', month: 'месяца', year: 'года' };

function phrase(lang: string, n: number, unit: Unit, future: boolean): string {
  const table = UNITS[lang] ?? UNITS.en;
  let word = n === 1 ? table[unit][0] : table[unit][1];
  if (lang === 'ru' && n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) word = RU_FEW[unit];
  if (lang === 'ru' && n % 10 === 1 && n % 100 !== 11) word = table[unit][0];
  switch (lang) {
    case 'de':
      return future ? `in ${n} ${unit === 'day' && n !== 1 ? 'Tagen' : word}` : `vor ${n} ${word}`;
    case 'es':
      return future ? `dentro de ${n} ${word}` : `hace ${n} ${word}`;
    case 'fr':
      return future ? `dans ${n} ${word}` : `il y a ${n} ${word}`;
    case 'it':
      return future ? `tra ${n} ${word}` : `${n} ${word} fa`;
    case 'pt':
      return future ? `daqui a ${n} ${word}` : `há ${n} ${word}`;
    case 'ja':
      return future ? `${n}${word}後` : `${n}${word}前`;
    case 'zh':
      return future ? `${n}${word}后` : `${n}${word}前`;
    case 'ru':
      return future ? `через ${n} ${word}` : `${n} ${word} назад`;
    default:
      return future ? `in ${n} ${word}` : `${n} ${word} ago`;
  }
}

const NOW: Record<string, string> = { en: 'just now', de: 'gerade eben', es: 'ahora mismo', fr: 'à l’instant', it: 'proprio ora', pt: 'agora mesmo', ja: 'たった今', zh: '刚刚', ru: 'только что' };

/** "11 hours ago" in the app language. */
export function relativeTime(createdAt: number, locale: string, now = Date.now() / 1000): string {
  const lang = locale.slice(0, 2).toLowerCase();
  const s = Math.round(createdAt - now);
  const abs = Math.abs(s);
  if (abs < 45) return NOW[lang] ?? NOW.en;
  let unit: Unit = 'year';
  let size = 365 * 86400;
  if (abs < 3600) [unit, size] = ['minute', 60];
  else if (abs < 86400) [unit, size] = ['hour', 3600];
  else if (abs < 30 * 86400) [unit, size] = ['day', 86400];
  else if (abs < 365 * 86400) [unit, size] = ['month', 30 * 86400];
  return phrase(lang, Math.max(1, Math.round(abs / size)), unit, s > 0);
}
