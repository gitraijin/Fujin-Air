import { RaijinTor } from '../../modules/raijin-tor';

import { httpViaTor, isOnionUrl } from './tor';

/**
 * fetch() that goes over Tor when the Tor mode says so (installed as the
 * global fetch, so every web request in the app follows it: NIP-05, link
 * previews, zaps, uploads, translation, wallet, relay info). Direct otherwise.
 */
const originalFetch = globalThis.fetch.bind(globalThis);
const TOR_TIMEOUT_MS = 60_000;
/**
 * The app's own timeouts (8–20 s) fit direct connections; a first Tor circuit
 * can take longer. Over Tor an abort only takes effect after this much time.
 */
const TOR_MIN_WAIT_MS = 45_000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out[o++] = (n >> 16) & 255;
    if (clean[i + 2] !== undefined && o < out.length) out[o++] = (n >> 8) & 255;
    if (clean[i + 3] !== undefined && o < out.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (Array.isArray(headers)) headers.forEach(([k, v]) => (out[k] = v));
  else if (typeof (headers as Headers).forEach === 'function') (headers as Headers).forEach((v, k) => (out[k] = v));
  else Object.assign(out, headers);
  return out;
}

function encodeBody(body: unknown, headers: Record<string, string>): { body?: string; bodyBase64?: string } {
  if (body === undefined || body === null) return {};
  if (typeof body === 'string') return { body };
  if (body instanceof URLSearchParams) {
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    return { body: body.toString() };
  }
  if (body instanceof ArrayBuffer) return { bodyBase64: bytesToBase64(new Uint8Array(body)) };
  if (ArrayBuffer.isView(body)) return { bodyBase64: bytesToBase64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)) };
  throw new Error('This upload cannot go over Tor yet.');
}

/** Text answers become text again; everything else stays bytes. */
function isText(type: string): boolean {
  return /^text\/|json|xml|javascript|html|x-www-form-urlencoded/i.test(type);
}

async function torFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const signal = init.signal;
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const headers = headerRecord(init.headers);
  const encoded = encodeBody(init.body, headers);
  const request = RaijinTor!.request({
    url,
    method: (init.method ?? 'GET').toUpperCase(),
    headers,
    ...encoded,
    timeoutMs: TOR_TIMEOUT_MS,
    viaTor: true,
    trustAllCerts: isOnionUrl(url),
    firstLineOnly: false,
    responseBase64: true,
  });
  const started = Date.now();
  const result = await (signal
    ? Promise.race([
        request,
        new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => {
            const wait = Math.max(0, TOR_MIN_WAIT_MS - (Date.now() - started));
            setTimeout(() => reject(new DOMException('Aborted', 'AbortError')), wait);
          }),
        ),
      ])
    : request);
  const type = result.contentType ?? '';
  const bytes = base64ToBytes(result.body);
  const body = isText(type) ? new TextDecoder().decode(bytes) : bytes;
  return new Response(result.status === 204 || result.status === 304 ? null : (body as BodyInit), {
    status: result.status,
    headers: type ? { 'Content-Type': type } : {},
  });
}

function routedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
  if (!RaijinTor || !httpViaTor(url)) return originalFetch(input, init);
  return torFetch(url, init);
}

let installed = false;

/** Replaces the global fetch once (done by TorGate before anything goes online). */
export function installTorFetch(): void {
  if (installed || !RaijinTor) return;
  installed = true;
  globalThis.fetch = routedFetch as typeof fetch;
}
