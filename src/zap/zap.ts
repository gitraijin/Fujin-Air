import { bech32 } from '@scure/base';
import { makeZapRequest } from 'nostr-tools/nip57';
import type { EventTemplate, NostrEvent } from 'nostr-tools/pure';

import { bolt11Sats } from '@/lib/bolt11';
import type { Profile } from '@/nostr/profiles';

/** LNURL-pay endpoint of a profile that accepts Nostr zaps (NIP-57). */
export type ZapEndpoint = {
  callback: string;
  minSats: number;
  maxSats: number;
  /** bech32 "lnurl1…" of the endpoint URL, for the zap request's lnurl tag. */
  lnurl: string;
  commentLength: number;
};

/** True if the profile has a Lightning address or LNURL at all. */
export function canZap(profile: Profile | undefined): boolean {
  return !!(profile?.lud16 || profile?.lud06);
}

function endpointUrl(profile: Profile): string {
  if (profile.lud16) {
    const [name, domain] = profile.lud16.trim().split('@');
    if (!name || !domain) throw new Error('bad Lightning address');
    return `https://${domain}/.well-known/lnurlp/${encodeURIComponent(name)}`;
  }
  if (profile.lud06) {
    const { words } = bech32.decode(profile.lud06.trim().toLowerCase() as `${string}1${string}`, 2000);
    return new TextDecoder().decode(bech32.fromWords(words));
  }
  throw new Error('no Lightning address');
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = (await res.json()) as Record<string, unknown>;
    if (body.status === 'ERROR') throw new Error(String(body.reason ?? 'LNURL error'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

const endpoints = new Map<string, Promise<ZapEndpoint>>();

export function getZapEndpoint(profile: Profile): Promise<ZapEndpoint> {
  const url = endpointUrl(profile);
  let p = endpoints.get(url);
  if (!p) {
    p = getJson(url).then((body) => {
      if (body.tag !== 'payRequest' || typeof body.callback !== 'string') throw new Error('not an LNURL-pay endpoint');
      if (!body.allowsNostr || typeof body.nostrPubkey !== 'string') throw new Error('this wallet does not accept zaps');
      return {
        callback: body.callback,
        minSats: Math.ceil(Number(body.minSendable ?? 1000) / 1000),
        maxSats: Math.floor(Number(body.maxSendable ?? 1e11) / 1000),
        lnurl: bech32.encode('lnurl', bech32.toWords(new TextEncoder().encode(url)), 2000),
        commentLength: Number(body.commentAllowed ?? 0),
      };
    });
    endpoints.set(url, p);
    p.catch(() => endpoints.delete(url));
  }
  return p;
}

/**
 * Builds and signs a zap request (kind 9734) and asks the recipient's LNURL
 * server for a matching invoice. The invoice amount is checked before it is
 * returned, so a wrong server cannot make you pay more than you chose.
 */
export async function requestZapInvoice(opts: {
  recipient: string;
  profile: Profile;
  event?: NostrEvent;
  amountSats: number;
  comment: string;
  relays: string[];
  sign: (t: EventTemplate) => Promise<NostrEvent>;
}): Promise<string> {
  const endpoint = await getZapEndpoint(opts.profile);
  if (opts.amountSats < endpoint.minSats || opts.amountSats > endpoint.maxSats) {
    throw new Error(`amount must be between ${endpoint.minSats} and ${endpoint.maxSats} sats`);
  }
  const msats = opts.amountSats * 1000;
  const template = opts.event
    ? makeZapRequest({ event: opts.event, amount: msats, comment: opts.comment, relays: opts.relays.slice(0, 6) })
    : makeZapRequest({ pubkey: opts.recipient, amount: msats, comment: opts.comment, relays: opts.relays.slice(0, 6) });
  template.tags.push(['lnurl', endpoint.lnurl]);
  const zapRequest = await opts.sign(template);

  const url = new URL(endpoint.callback);
  url.searchParams.set('amount', String(msats));
  url.searchParams.set('nostr', JSON.stringify(zapRequest));
  url.searchParams.set('lnurl', endpoint.lnurl);
  const body = await getJson(url.toString());
  const invoice = typeof body.pr === 'string' ? body.pr : '';
  if (!invoice) throw new Error('no invoice from the wallet server');
  if (bolt11Sats(invoice) !== opts.amountSats) throw new Error('invoice amount does not match');
  return invoice;
}

/**
 * An invoice from a Lightning address (name@domain) or LNURL, without a zap
 * request. The amount is checked like for zaps.
 */
export async function lightningAddressInvoice(address: string, amountSats: number, comment = ''): Promise<string> {
  const value = address.trim().replace(/^lightning:/i, '');
  const url = /^lnurl1/i.test(value) ? endpointUrl({ lud06: value } as Profile) : endpointUrl({ lud16: value } as Profile);
  const body = await getJson(url);
  if (body.tag !== 'payRequest' || typeof body.callback !== 'string') throw new Error('not an LNURL-pay endpoint');
  const min = Math.ceil(Number(body.minSendable ?? 1000) / 1000);
  const max = Math.floor(Number(body.maxSendable ?? 1e11) / 1000);
  if (amountSats < min || amountSats > max) throw new Error(`amount must be between ${min} and ${max} sats`);
  const cb = new URL(body.callback);
  cb.searchParams.set('amount', String(amountSats * 1000));
  const allowed = Number(body.commentAllowed ?? 0);
  if (comment && allowed > 0) cb.searchParams.set('comment', comment.slice(0, allowed));
  const res = await getJson(cb.toString());
  const invoice = typeof res.pr === 'string' ? res.pr : '';
  if (!invoice) throw new Error('no invoice from the wallet server');
  if (bolt11Sats(invoice) !== amountSats) throw new Error('invoice amount does not match');
  return invoice;
}
