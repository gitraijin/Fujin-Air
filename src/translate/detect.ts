import type { NostrEvent } from 'nostr-tools/pure';

import { splitNote } from './mask';

/** NIP-32 language label set by the author: ["l", "de", "ISO-639-1"]. */
export function taggedLanguage(event: NostrEvent): string | null {
  for (const t of event.tags) {
    if (t[0] === 'l' && t[2] === 'ISO-639-1' && /^[a-z]{2}$/.test(t[1] ?? '')) return t[1];
  }
  return null;
}

// Very common short words; enough to tell the big Latin-script languages apart
// in a short note. Anything unsure returns null and the provider decides.
const STOPWORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'are', 'you', 'that', 'this', 'with', 'for', 'have', 'not', 'what', 'just', 'it', 'of', 'to', 'in', 'my', 'was', 'be'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'ein', 'eine', 'mit', 'auf', 'für', 'auch', 'es', 'sich', 'wir', 'zu', 'den', 'dem'],
  es: ['el', 'la', 'los', 'las', 'que', 'y', 'es', 'por', 'para', 'con', 'no', 'una', 'un', 'pero', 'muy', 'lo', 'se', 'del', 'como', 'más'],
  fr: ['le', 'la', 'les', 'et', 'est', 'que', 'pas', 'pour', 'des', 'une', 'un', 'je', 'tu', 'avec', 'dans', 'sur', 'ce', 'qui', 'mais', 'du'],
  it: ['il', 'la', 'che', 'e', 'di', 'non', 'per', 'una', 'un', 'sono', 'con', 'è', 'del', 'della', 'gli', 'anche', 'ma', 'come', 'mi', 'ho'],
  pt: ['o', 'a', 'os', 'que', 'e', 'não', 'é', 'para', 'com', 'uma', 'um', 'do', 'da', 'em', 'mas', 'muito', 'se', 'eu', 'você', 'isso'],
  nl: ['de', 'het', 'een', 'en', 'is', 'niet', 'van', 'dat', 'ik', 'je', 'op', 'met', 'voor', 'zijn', 'maar', 'ook', 'wat', 'er', 'als', 'naar'],
  sv: ['och', 'är', 'jag', 'inte', 'att', 'det', 'som', 'på', 'för', 'av', 'ett', 'så', 'kan', 'från', 'mycket'],
  pl: ['nie', 'się', 'że', 'jest', 'jak', 'czy', 'już', 'dla', 'jestem', 'ale', 'tak', 'tylko', 'przez', 'są', 'mnie', 'tego', 'może'],
  cs: ['že', 'jsem', 'jako', 'když', 'už', 'jen', 'nebo', 'také', 'není', 'jsou', 'který', 'pro', 'být', 'bych', 'jsme', 'protože', 'ale'],
  hr: ['što', 'nije', 'kao', 'ili', 'samo', 'koji', 'koja', 'može', 'sam', 'smo', 'bih', 'ako', 'još', 'sve', 'kako', 'treba', 'jer'],
  tr: ['ve', 'bir', 'bu', 'için', 'çok', 'değil', 'ne', 'gibi', 'ama', 'daha', 'ben', 'her', 'olarak', 'kadar', 'sonra', 'şey'],
  id: ['yang', 'dan', 'ini', 'itu', 'untuk', 'dengan', 'tidak', 'ada', 'akan', 'dari', 'saya', 'kamu', 'bisa', 'juga', 'sudah', 'atau', 'karena'],
  vi: ['và', 'là', 'của', 'không', 'có', 'được', 'một', 'cho', 'những', 'người', 'này', 'với', 'các', 'trong', 'để', 'tôi', 'đã', 'khi'],
};

/** Best local guess of a note's language, or null when unsure. */
export function guessLanguage(content: string): string | null {
  const text = splitNote(content)
    .filter((p) => !p.keep)
    .map((p) => p.text)
    .join(' ');
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 3) return null;
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const share = (n: number) => n / letters;
  if (share(count(/[぀-ヿ]/g)) > 0.1) return 'ja';
  if (share(count(/[가-힯]/g)) > 0.3) return 'ko';
  if (share(count(/[一-鿿]/g)) > 0.3) return 'zh';
  if (share(count(/[Ѐ-ӿ]/g)) > 0.5) return text.match(/[іїєґ]/i) ? 'uk' : 'ru';
  if (share(count(/[؀-ۿ]/g)) > 0.5) return text.match(/[پچژگ]/) ? 'fa' : 'ar';
  if (share(count(/[֐-׿]/g)) > 0.5) return 'he';
  if (share(count(/[฀-๿]/g)) > 0.5) return 'th';
  if (share(count(/[ऀ-ॿ]/g)) > 0.5) return 'hi';
  if (share(count(/[Ͱ-Ͽ]/g)) > 0.5) return 'el';

  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 3) return null;
  const scores = Object.entries(STOPWORDS).map(([lang, list]) => {
    const set = new Set(list);
    return [lang, words.filter((w) => set.has(w)).length] as const;
  });
  scores.sort((a, b) => b[1] - a[1]);
  const [best, second] = scores;
  // Needs a clear winner: some hits, and clearly ahead of the runner-up.
  if (best[1] >= 2 && best[1] >= second[1] * 2) return best[0];
  if (/[äöüß]/.test(text) && best[0] === 'de') return 'de';
  return null;
}
