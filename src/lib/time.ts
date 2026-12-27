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
  hr: { second: ['sekundu', 'sekundi'], minute: ['minutu', 'minuta'], hour: ['sat', 'sati'], day: ['dan', 'dana'], month: ['mjesec', 'mjeseci'], year: ['godinu', 'godina'] },
  nl: { second: ['seconde', 'seconden'], minute: ['minuut', 'minuten'], hour: ['uur', 'uur'], day: ['dag', 'dagen'], month: ['maand', 'maanden'], year: ['jaar', 'jaar'] },
  sv: { second: ['sekund', 'sekunder'], minute: ['minut', 'minuter'], hour: ['timme', 'timmar'], day: ['dag', 'dagar'], month: ['månad', 'månader'], year: ['år', 'år'] },
  pl: { second: ['sekundę', 'sekund'], minute: ['minutę', 'minut'], hour: ['godzinę', 'godzin'], day: ['dzień', 'dni'], month: ['miesiąc', 'miesięcy'], year: ['rok', 'lat'] },
  cs: { second: ['sekundu', 'sekund'], minute: ['minutu', 'minut'], hour: ['hodinu', 'hodin'], day: ['den', 'dní'], month: ['měsíc', 'měsíců'], year: ['rok', 'let'] },
  uk: { second: ['секунду', 'секунд'], minute: ['хвилину', 'хвилин'], hour: ['годину', 'годин'], day: ['день', 'днів'], month: ['місяць', 'місяців'], year: ['рік', 'років'] },
  el: { second: ['δευτερόλεπτο', 'δευτερόλεπτα'], minute: ['λεπτό', 'λεπτά'], hour: ['ώρα', 'ώρες'], day: ['ημέρα', 'ημέρες'], month: ['μήνα', 'μήνες'], year: ['χρόνο', 'χρόνια'] },
  tr: { second: ['saniye', 'saniye'], minute: ['dakika', 'dakika'], hour: ['saat', 'saat'], day: ['gün', 'gün'], month: ['ay', 'ay'], year: ['yıl', 'yıl'] },
  id: { second: ['detik', 'detik'], minute: ['menit', 'menit'], hour: ['jam', 'jam'], day: ['hari', 'hari'], month: ['bulan', 'bulan'], year: ['tahun', 'tahun'] },
  vi: { second: ['giây', 'giây'], minute: ['phút', 'phút'], hour: ['giờ', 'giờ'], day: ['ngày', 'ngày'], month: ['tháng', 'tháng'], year: ['năm', 'năm'] },
  ko: { second: ['초', '초'], minute: ['분', '분'], hour: ['시간', '시간'], day: ['일', '일'], month: ['개월', '개월'], year: ['년', '년'] },
  hi: { second: ['सेकंड', 'सेकंड'], minute: ['मिनट', 'मिनट'], hour: ['घंटे', 'घंटे'], day: ['दिन', 'दिन'], month: ['महीने', 'महीने'], year: ['साल', 'साल'] },
};

// Slavic languages have a third form for 2 to 4: 1 час, 2–4 часа, 5+ часов.
const FEW: Record<string, Record<Unit, string>> = {
  ru: { second: 'секунды', minute: 'минуты', hour: 'часа', day: 'дня', month: 'месяца', year: 'года' },
  uk: { second: 'секунди', minute: 'хвилини', hour: 'години', day: 'дні', month: 'місяці', year: 'роки' },
  pl: { second: 'sekundy', minute: 'minuty', hour: 'godziny', day: 'dni', month: 'miesiące', year: 'lata' },
  cs: { second: 'sekundy', minute: 'minuty', hour: 'hodiny', day: 'dny', month: 'měsíce', year: 'roky' },
  hr: { second: 'sekunde', minute: 'minute', hour: 'sata', day: 'dana', month: 'mjeseca', year: 'godine' },
};

// Czech "before" takes its own case: před 1 hodinou, před 5 hodinami.
const CS_PAST: Record<Unit, [string, string]> = {
  second: ['sekundou', 'sekundami'],
  minute: ['minutou', 'minutami'],
  hour: ['hodinou', 'hodinami'],
  day: ['dnem', 'dny'],
  month: ['měsícem', 'měsíci'],
  year: ['rokem', 'lety'],
};

function unitWord(lang: string, n: number, unit: Unit): string {
  const [one, many] = (UNITS[lang] ?? UNITS.en)[unit];
  const few = FEW[lang]?.[unit];
  if (!few) return n === 1 ? one : many;
  // 21 and 31 count like 1 in Russian, Ukrainian and Croatian, not in Polish.
  // Czech goes by the whole number, the others by the last digit.
  const teen = n % 100 >= 11 && n % 100 <= 14;
  const last = lang === 'cs' ? n : teen ? 0 : n % 10;
  if (n === 1 || (last === 1 && lang !== 'pl')) return one;
  return last >= 2 && last <= 4 ? few : many;
}

function phrase(lang: string, n: number, unit: Unit, future: boolean): string {
  const word = unitWord(lang, n, unit);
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
    case 'hr':
      return future ? `za ${n} ${word}` : `prije ${n} ${word}`;
    case 'nl':
      return future ? `over ${n} ${word}` : `${n} ${word} geleden`;
    case 'sv':
      return future ? `om ${n} ${word}` : `för ${n} ${word} sedan`;
    case 'pl':
      return future ? `za ${n} ${word}` : `${n} ${word} temu`;
    case 'cs':
      return future ? `za ${n} ${word}` : `před ${n} ${CS_PAST[unit][n === 1 ? 0 : 1]}`;
    case 'uk':
      return future ? `через ${n} ${word}` : `${n} ${word} тому`;
    case 'el':
      return future ? `σε ${n} ${word}` : `πριν από ${n} ${word}`;
    case 'tr':
      return future ? `${n} ${word} sonra` : `${n} ${word} önce`;
    case 'id':
      return future ? `dalam ${n} ${word}` : `${n} ${word} yang lalu`;
    case 'vi':
      return future ? `${n} ${word} nữa` : `${n} ${word} trước`;
    case 'ko':
      return future ? `${n}${word} 후` : `${n}${word} 전`;
    case 'hi':
      return future ? `${n} ${word} में` : `${n} ${word} पहले`;
    default:
      return future ? `in ${n} ${word}` : `${n} ${word} ago`;
  }
}

const NOW: Record<string, string> = { en: 'just now', de: 'gerade eben', es: 'ahora mismo', fr: 'à l’instant', it: 'proprio ora', pt: 'agora mesmo', ja: 'たった今', zh: '刚刚', ru: 'только что', hr: 'upravo sada', nl: 'zojuist', sv: 'just nu', pl: 'przed chwilą', cs: 'právě teď', uk: 'щойно', el: 'μόλις τώρα', tr: 'az önce', id: 'baru saja', vi: 'vừa xong', ko: '방금', hi: 'अभी-अभी' };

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
