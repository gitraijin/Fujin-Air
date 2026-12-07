import { parse } from 'nostr-tools/nip27';

/**
 * Splits a note into what may be translated and what must stay exactly as it
 * is: URLs, media, nostr: references, #hashtags, :emoji:, Lightning invoices,
 * Cashu tokens, addresses and code.
 */
export type Part = { keep: boolean; text: string };

// Inside text blocks: things nip27 does not know.
const EXTRA = new RegExp(
  [
    '`{3}[\\s\\S]*?`{3}', // code blocks
    '`[^`\\n]+`', // inline code
    '\\b(?:lnbc|lntb|lnbcrt)[0-9a-z]{20,}\\b', // bolt11
    '\\blnurl1[0-9a-z]{20,}\\b',
    '\\bcashu[AB][A-Za-z0-9_\\-=+/]{20,}', // cashu tokens
    '\\b(?:bc1|tb1)[0-9a-z]{20,}\\b', // bitcoin addresses
    '\\b[a-z0-9._-]+@[a-z0-9.-]+\\.[a-z]{2,}\\b', // lightning addresses / nip05
    '\\b(?:npub|nprofile|note|nevent|naddr)1[0-9a-z]{20,}\\b', // bare bech32
  ].join('|'),
  'gi',
);

// Markdown syntax in articles (NIP-23): marks, not words. Order matters: at
// one position the first alternative wins (a list "* " before emphasis "*").
const MARKDOWN = new RegExp(
  [
    '`{3}[\\s\\S]*?`{3}', // code blocks
    '`[^`\\n]+`', // inline code
    '!\\[[^\\]\\n]*\\]\\([^)\\n]*\\)', // a picture, alt text included
    '\\]\\([^)\\n]*\\)', // the target of a link: ](url)
    '\\[(?=[^\\]\\n]*\\]\\()', // the [ that opens a link
    '^[ \\t]*(?:-{3,}|\\*{3,}|_{3,})[ \\t]*$', // horizontal rule
    '^[ \\t]*#{1,6}[ \\t]+', // heading marks
    '^[ \\t]*>[ \\t]?', // quote
    '^[ \\t]*(?:[-*+]|\\d+\\.)[ \\t]+(?:\\[[ xX]\\][ \\t]+)?', // list item, task box
    '\\*{1,3}|_{2,3}|~~', // emphasis
    '\\|', // table cells
    '<[^>\\n]+>', // html tags
  ].join('|'),
  'gm',
);

/**
 * `markdown`: the text is Markdown (an article). Its syntax is kept first,
 * then the text between goes through the same splitting as a note.
 */
export function splitNote(content: string, markdown = false): Part[] {
  const parts: Part[] = [];
  const push = (keep: boolean, text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.keep === keep) last.text += text;
    else parts.push({ keep, text });
  };
  if (!markdown) {
    splitPlain(content, push);
    return parts;
  }
  let i = 0;
  for (const m of content.matchAll(MARKDOWN)) {
    splitPlain(content.slice(i, m.index), push);
    push(true, m[0]);
    i = (m.index ?? 0) + m[0].length;
  }
  splitPlain(content.slice(i), push);
  return parts;
}

/** A note's text: nostr references, URLs, invoices etc. stay, the rest may be translated. */
function splitPlain(content: string, push: (keep: boolean, text: string) => void) {
  for (const block of parse(content)) {
    const raw = content.slice(block.start, block.end);
    if (block.type !== 'text') {
      push(true, raw);
      continue;
    }
    let i = 0;
    for (const m of raw.matchAll(EXTRA)) {
      push(false, raw.slice(i, m.index));
      push(true, m[0]);
      i = (m.index ?? 0) + m[0].length;
    }
    push(false, raw.slice(i));
  }
}

const LETTERS = /\p{L}{2,}/u;

/**
 * A translation job: lines with placeholders X0X, X1X… for inline kept parts
 * (tested: survives LibreTranslate in en/fr/ja, unlike [[0]] or {0}).
 * Leading/trailing kept parts and whitespace stay outside the text sent to
 * the provider, so a note that is only links and emoji sends nothing.
 */
export type Job = {
  queries: string[];
  /** Indices of queries whose translation lost or duplicated a placeholder. */
  broken: (translated: string[]) => number[];
  /** Text pieces of query i, to translate one by one when the placeholders broke. */
  pieces: (i: number) => string[];
  rebuild: (translated: string[] | null, pieces?: Map<number, string[]>) => string;
};

const mark = (k: number) => `X${k}X`;

export function buildJob(content: string, markdown = false): Job {
  const parts = splitNote(content, markdown);
  // Re-split into lines; kept parts never contain the line breaks we cut at
  // (except code blocks, which simply stay one kept piece).
  type Line = { pre: string; mid: Part[]; post: string };
  const lines: Line[] = [];
  let cur: Part[] = [];
  const flushLine = () => {
    let a = 0;
    let b = cur.length;
    let pre = '';
    let post = '';
    while (a < b && (cur[a].keep || !cur[a].text.trim())) pre += cur[a++].text;
    while (b > a && (cur[b - 1].keep || !cur[b - 1].text.trim())) post = cur[--b].text + post;
    // Keep surrounding whitespace of the translatable middle.
    const mid = cur.slice(a, b).map((p) => ({ ...p }));
    if (mid.length) {
      const lead = mid[0].text.match(/^\s*/)?.[0] ?? '';
      const trail = mid[mid.length - 1].text.match(/\s*$/)?.[0] ?? '';
      mid[0].text = mid[0].text.slice(lead.length);
      mid[mid.length - 1].text = mid[mid.length - 1].text.slice(0, mid[mid.length - 1].text.length - trail.length);
      pre += lead;
      post = trail + post;
    }
    lines.push({ pre, mid, post });
    cur = [];
  };
  for (const part of parts) {
    if (part.keep) {
      cur.push(part);
      continue;
    }
    const pieces = part.text.split('\n');
    pieces.forEach((piece, idx) => {
      if (idx > 0) flushLine();
      if (piece) cur.push({ keep: false, text: piece });
    });
  }
  flushLine();

  const queries: string[] = [];
  const slots: { line: number; keeps: string[]; mid: Part[] }[] = [];
  lines.forEach((line, n) => {
    const text = line.mid.filter((p) => !p.keep).map((p) => p.text).join(' ');
    if (!LETTERS.test(text)) return;
    const keeps: string[] = [];
    const q = line.mid.map((p) => (p.keep ? mark(keeps.push(p.text) - 1) : p.text)).join('');
    slots.push({ line: n, keeps, mid: line.mid });
    queries.push(q);
  });

  const intact = (i: number, t: unknown) =>
    typeof t === 'string' && slots[i].keeps.every((_, k) => t.split(mark(k)).length === 2);
  const textPieces = (i: number) => slots[i].mid.filter((p) => !p.keep && LETTERS.test(p.text));

  return {
    queries,
    broken: (translated) => slots.map((_, i) => i).filter((i) => !intact(i, translated[i])),
    pieces: (i) => textPieces(i).map((p) => p.text.trim()),
    rebuild(translated, pieces) {
      const out = lines.map((l) => l.pre + l.mid.map((p) => p.text).join('') + l.post);
      slots.forEach((slot, i) => {
        const l = lines[slot.line];
        let t = translated?.[i];
        if (intact(i, t)) {
          slot.keeps.forEach((keep, k) => (t = (t as string).replace(mark(k), keep)));
          out[slot.line] = l.pre + t + l.post;
          return;
        }
        // Placeholders broke: put the separately translated pieces back between the kept parts.
        const done = pieces?.get(i);
        if (!done) return;
        let n = 0;
        const textParts = new Set(textPieces(i));
        const mid = slot.mid
          .map((p) => {
            if (!textParts.has(p)) return p.text;
            const lead = p.text.match(/^\s*/)?.[0] ?? '';
            const trail = p.text.match(/\s*$/)?.[0] ?? '';
            return lead + (done[n++] ?? p.text.trim()) + trail;
          })
          .join('');
        out[slot.line] = l.pre + mid + l.post;
      });
      return out.join('\n');
    },
  };
}
