/**
 * Preview data for links in notes: X/Twitter posts (through the fxtwitter API,
 * X itself shows nothing without login), YouTube (oEmbed) and any page with
 * Open Graph tags. Results are kept for the session.
 */

export type Preview =
  | { kind: 'page'; url: string; site: string; title: string; description: string; image: string | null }
  | {
      kind: 'post';
      url: string;
      site: 'X';
      author: string;
      handle: string;
      avatar: string | null;
      text: string;
      image: string | null;
      time: number | null;
    };

const cache = new Map<string, Promise<Preview | null>>();
const MAX_CACHE = 300;

// At most two pages load at once: a fast scroll through a feed full of links
// must not start dozens of downloads (that froze and crashed phones).
const MAX_PARALLEL = 2;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

export function getPreview(url: string): Promise<Preview | null> {
  let p = cache.get(url);
  if (!p) {
    p = slot(() => load(url)).catch(() => null);
    cache.set(url, p);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
  }
  return p;
}

async function fetchText(url: string, accept = 'text/html'): Promise<{ text: string; type: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    // Only the start of the page is needed (the <head>); most servers honour Range.
    const headers: Record<string, string> = { accept, 'user-agent': 'Mozilla/5.0 (compatible; Fujin Air link preview)' };
    if (accept === 'text/html') headers.range = 'bytes=0-98303';
    const res = await fetch(url, { signal: ctrl.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    if (accept === 'text/html' && !/html/i.test(type)) return { text: '', type };
    // Servers that ignore Range and send a huge page: skip rather than load megabytes.
    if (Number(res.headers.get('content-length') ?? 0) > 1_500_000) return { text: '', type };
    // The head is enough; some pages are megabytes.
    return { text: (await res.text()).slice(0, 150_000), type };
  } finally {
    clearTimeout(timer);
  }
}

const X_POST = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d+)/i;
const YOUTUBE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;

async function load(url: string): Promise<Preview | null> {
  const x = X_POST.exec(url);
  if (x) return loadX(url, x[1], x[2]);
  const yt = YOUTUBE.exec(url);
  if (yt) {
    const { text } = await fetchText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, 'application/json');
    const o = JSON.parse(text) as { title?: string; author_name?: string };
    return {
      kind: 'page',
      url,
      site: 'YouTube',
      title: o.title ?? 'YouTube',
      description: o.author_name ?? '',
      image: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`,
    };
  }
  const { text } = await fetchText(url);
  if (!text) return null;
  const meta = readMeta(text);
  const title = meta['og:title'] || meta['twitter:title'] || readTitle(text);
  if (!title) return null;
  const image = meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || null;
  return {
    kind: 'page',
    url,
    site: meta['og:site_name'] || hostOf(url),
    title,
    description: meta['og:description'] || meta['twitter:description'] || meta.description || '',
    image: image ? absolute(image, url) : null,
  };
}

async function loadX(url: string, user: string, id: string): Promise<Preview | null> {
  const { text } = await fetchText(`https://api.fxtwitter.com/${user}/status/${id}`, 'application/json');
  const body = JSON.parse(text) as {
    tweet?: {
      text?: string;
      created_timestamp?: number;
      author?: { name?: string; screen_name?: string; avatar_url?: string };
      media?: { photos?: { url: string }[]; videos?: { thumbnail_url?: string }[] };
    };
  };
  const tw = body.tweet;
  if (!tw) return null;
  return {
    kind: 'post',
    url,
    site: 'X',
    author: tw.author?.name ?? user,
    handle: tw.author?.screen_name ?? user,
    avatar: tw.author?.avatar_url ?? null,
    text: tw.text ?? '',
    image: tw.media?.photos?.[0]?.url ?? tw.media?.videos?.[0]?.thumbnail_url ?? null,
    time: tw.created_timestamp ?? null,
  };
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function absolute(src: string, base: string): string {
  try {
    return new URL(src, base).toString();
  } catch {
    return src;
  }
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

/** The page's <meta> tags by property or name (first one wins). */
function readMeta(html: string): Record<string, string> {
  const head = html.slice(0, html.search(/<\/head>/i) + 1 || 300_000);
  const out: Record<string, string> = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !(key in out)) out[key] = decode(attrs.content);
  }
  return out;
}

function readTitle(html: string): string {
  const m = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html);
  return m ? decode(m[1]) : '';
}
