import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import * as nip04 from 'nostr-tools/nip04';
import * as nip19 from 'nostr-tools/nip19';
import * as nip44 from 'nostr-tools/nip44';
import { BunkerSigner, createNostrConnectURI, parseBunkerInput, toBunkerURL } from 'nostr-tools/nip46';
import { type EventTemplate, finalizeEvent, generateSecretKey, getEventHash, getPublicKey, type NostrEvent } from 'nostr-tools/pure';

import { FujinNostr, type SignerAnswer, type SignerApp } from '../../modules/fujin-nostr';

import type { StoredAccount } from './keys';
import { pool } from './pool';
import { verifyEvent } from './verify';

/**
 * Who signs for an account: the key on this device, a signer app on this
 * phone (NIP-55: Kinko, Amber; Android passes the requests directly, like
 * Amethyst does it), or a remote signer (NIP-46: nsec.app, a bunker …)
 * reached over Nostr relays. A remote signer may need a moment (or a tap in
 * the signer app) for every request.
 */
export type Signer = {
  remote: boolean;
  signEvent: (template: EventTemplate) => Promise<NostrEvent>;
  nip44Encrypt: (peer: string, plaintext: string) => Promise<string>;
  nip44Decrypt: (peer: string, ciphertext: string) => Promise<string>;
  nip04Decrypt: (peer: string, ciphertext: string) => Promise<string>;
  /**
   * Pays a BOLT11 invoice from the wallet kept in the signer app (Kinko's
   * pay_invoice); resolves with the preimage. Missing when the signer cannot
   * pay. Throws SignerCannotPay (use another wallet) or PaymentDeclined
   * (the user said no: do not pay another way).
   */
  payInvoice?: (invoice: string) => Promise<string>;
};

/** The signer app cannot pay this (no wallet in it, method unknown, refused by a rule): use another wallet. */
export class SignerCannotPay extends Error {}

/** The user refused the payment in the signer app: no other wallet may pay it then. */
export class PaymentDeclined extends Error {
  constructor() {
    super('payment declined in the signer app');
  }
}

/** A payment can take a while (routing): longer than a signature. */
const PAY_TIMEOUT_MS = 120_000;

/** Relays for nostrconnect:// links: ours first (it passes NIP-46 messages on for everyone), then the usual signer relays. */
export const CONNECT_RELAYS = ['wss://relay.raijinhub.com', 'wss://relay.nsec.app', 'wss://relay.primal.net'];

/** What Fujin Air asks a signer app for when connecting. */
const PERMS = ['sign_event', 'nip44_encrypt', 'nip44_decrypt', 'nip04_decrypt'];

const APP = { name: 'Fujin Air', url: 'https://raijinhub.com/features/fujin/' };

function localSigner(secretHex: string, pubkey?: string): Signer {
  const sk = hexToBytes(secretHex);
  // The key on this device must be the account's key: a pair that drifted
  // apart would sign every message as someone else.
  if (pubkey && getPublicKey(sk) !== pubkey.toLowerCase()) throw new Error('the stored secret key does not belong to this account');
  return {
    remote: false,
    signEvent: async (template) => {
      const event = finalizeEvent(template, sk);
      if (!verifyEvent(event)) throw new Error('the signature of the event is invalid');
      return event;
    },
    nip44Encrypt: async (peer, text) => nip44.encrypt(text, nip44.getConversationKey(sk, peer)),
    nip44Decrypt: async (peer, data) => nip44.decrypt(data, nip44.getConversationKey(sk, peer)),
    nip04Decrypt: async (peer, data) => nip04.decrypt(sk, peer, data),
  };
}

/** One open connection per remote account (and client key), reused for every request. */
const remotes = new Map<string, BunkerSigner>();

/**
 * A request to the remote signer. "unauthorized" is the signer saying it no
 * longer knows this client key (the connection was removed there, or the
 * account re-imported): say what to do instead of showing the bare word.
 */
async function askRemote<T>(p: Promise<T>): Promise<T> {
  try {
    return await withTimeout(p);
  } catch (e) {
    if (/unauthorized/i.test(String((e as Error)?.message ?? e))) {
      throw new Error('the signer app no longer knows this account — reconnect it in the signer app');
    }
    throw e;
  }
}

async function remoteSigner(account: StoredAccount): Promise<Signer> {
  const link = account.bunker!;
  const id = `${account.pubkey}:${link.client}`;
  let bunker = remotes.get(id);
  if (!bunker) {
    const bp = await parseBunkerInput(link.uri);
    if (!bp) throw new Error('bad bunker link');
    bunker = BunkerSigner.fromBunker(hexToBytes(link.client), bp, { pool });
    remotes.set(id, bunker);
    // A saved link may carry the secret: connect again so the signer sees this
    // client key before we ask it to sign. A failure here surfaces on the
    // first request, with a message that says what to do.
    if (bp.secret) await bunker.connect(APP).catch(() => {});
  }
  const b = bunker;
  return {
    remote: true,
    signEvent: async (template) => {
      const event = await askRemote(b.signEvent(template));
      // The signer must sign as this account, not as some other key.
      if (event.pubkey !== account.pubkey || !verifyEvent(event)) throw new Error('the signer answered with another key');
      return event;
    },
    nip44Encrypt: (peer, text) => askRemote(b.nip44Encrypt(peer, text)),
    nip44Decrypt: (peer, data) => askRemote(b.nip44Decrypt(peer, data)),
    nip04Decrypt: (peer, data) => askRemote(b.nip04Decrypt(peer, data)),
    payInvoice: remoteNoPay.has(id)
      ? undefined
      : async (invoice) => {
          try {
            const preimage = await withTimeout(b.sendRequest('pay_invoice', [invoice]), PAY_TIMEOUT_MS);
            if (!/^[0-9a-f]{64}$/i.test(preimage.trim())) throw new SignerCannotPay('no preimage');
            return preimage.trim();
          } catch (e) {
            if (e instanceof SignerTimeout) {
              // Signers that ignore unknown methods: do not ask them again this session.
              remoteNoPay.add(id);
              throw e;
            }
            const msg = String((e as Error)?.message ?? e);
            if (msg === 'rejected') throw new PaymentDeclined();
            if (/unsupported|unknown method|not supported|no wallet/i.test(msg)) remoteNoPay.add(id);
            throw new SignerCannotPay(msg);
          }
        },
  };
}

/** Remote signers (bunker connections) that cannot pay; asked no more this session. */
const remoteNoPay = new Set<string>();

/** A remote signer that does not answer must not keep the app waiting forever. */
export const SIGNER_TIMEOUT_MS = 30_000;

export class SignerTimeout extends Error {
  constructor() {
    super('the signer app did not answer');
  }
}

function withTimeout<T>(p: Promise<T>, ms = SIGNER_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new SignerTimeout()), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/* NIP-55: a signer app on this phone --------------------------------------- */

/** Asked for once at login; the signer app shows them and may allow them for good. */
const PHONE_PERMS = JSON.stringify([
  ...[0, 1, 3, 5, 6, 7, 13, 1111, 9734, 10000, 10002, 10003, 10009, 10050, 22242, 24242, 27235].map((kind) => ({ type: 'sign_event', kind })),
  { type: 'nip04_encrypt' },
  { type: 'nip04_decrypt' },
  { type: 'nip44_encrypt' },
  { type: 'nip44_decrypt' },
]);

/** Signer apps installed on this phone (empty on the web and iOS). */
export function phoneSignerApps(): SignerApp[] {
  // Screenshot demo build only (scripts/demo): show Kinko as if it were installed.
  if (process.env.EXPO_PUBLIC_DEMO_RELAY) return [{ package: 'com.raijin.kinko', label: 'Kinko' }];
  try {
    return FujinNostr?.signerApps() ?? [];
  } catch {
    return [];
  }
}

export class SignerRejected extends Error {
  constructor() {
    super('the signer app refused');
  }
}

/** Logs in with a signer app on this phone: it opens, the user picks an account and allows Fujin Air. */
export async function connectPhoneSigner(pkg: string): Promise<StoredAccount> {
  if (!FujinNostr) throw new Error('no signer apps here');
  const answer = await FujinNostr.signerIntent(pkg, 'get_public_key', '', { permissions: PHONE_PERMS });
  if (answer.rejected || !answer.result) throw new SignerRejected();
  let pubkey = answer.result.trim();
  if (pubkey.startsWith('npub1')) {
    const decoded = nip19.decode(pubkey);
    pubkey = decoded.type === 'npub' ? decoded.data : '';
  }
  if (!/^[0-9a-f]{64}$/.test(pubkey)) throw new Error('the signer app sent no key');
  return { pubkey, nip55: { package: answer.package || pkg } };
}

/** Approval screens one after the other: every intent brings the signer app to the front. */
let intentChain: Promise<unknown> = Promise.resolve();
/** Request types the user refused on the approval screen: not asked again until the app restarts. */
const refused = new Set<string>();

async function askPhone(pkg: string, me: string, type: string, content: string, pubkey: string | null): Promise<SignerAnswer> {
  const native = FujinNostr;
  if (!native) throw new Error('no signer apps here');
  const quiet = async () => {
    const answer = await native.signerQuery(pkg, type, content, pubkey, me);
    if (answer?.rejected) throw new SignerRejected();
    return answer;
  };
  const first = await quiet();
  if (first) return first;
  const key = `${pkg}:${me}:${type}`;
  if (refused.has(key)) throw new SignerRejected();
  const run = intentChain.then(async () => {
    // Perhaps the user allowed this for good on an earlier screen.
    const again = await quiet();
    if (again) return again;
    if (refused.has(key)) throw new SignerRejected();
    const extras: Record<string, string> = { current_user: me, id: Math.random().toString(36).slice(2) };
    if (pubkey) extras.pubkey = pubkey;
    const answer = await native.signerIntent(pkg, type, content, extras);
    if (answer.rejected) {
      refused.add(key);
      throw new SignerRejected();
    }
    return answer;
  });
  intentChain = run.catch(() => {});
  return run;
}

function phoneSigner(account: StoredAccount): Signer {
  const pkg = account.nip55!.package;
  const me = account.pubkey;
  const text = (a: SignerAnswer) => {
    const out = a.result ?? a.signature;
    if (out === undefined) throw new Error('the signer app sent nothing');
    return out;
  };
  return {
    remote: false,
    signEvent: async (template) => {
      const unsigned = { ...template, pubkey: me };
      const draft = { ...unsigned, id: getEventHash(unsigned) };
      const answer = await askPhone(pkg, me, 'sign_event', JSON.stringify(draft), null);
      let event: NostrEvent | null = null;
      try {
        if (answer.event) event = JSON.parse(answer.event) as NostrEvent;
      } catch {
        event = null;
      }
      if (!event?.sig) event = { ...draft, sig: answer.signature ?? answer.result ?? '' } as NostrEvent;
      if (event.pubkey !== me || !verifyEvent(event)) throw new Error('the signer answered with another key');
      return event;
    },
    nip44Encrypt: async (peer, plaintext) => text(await askPhone(pkg, me, 'nip44_encrypt', plaintext, peer)),
    nip44Decrypt: async (peer, data) => text(await askPhone(pkg, me, 'nip44_decrypt', data, peer)),
    nip04Decrypt: async (peer, data) => text(await askPhone(pkg, me, 'nip04_decrypt', data, peer)),
    payInvoice: phoneCanPay(pkg) ? (invoice) => payByPhone(pkg, me, invoice) : undefined,
  };
}

/** Only Kinko has a pay_invoice provider: other or older signer apps are never asked to pay. */
function phoneCanPay(pkg: string): boolean {
  try {
    return !!FujinNostr?.signerSupports?.(pkg, 'pay_invoice');
  } catch {
    return false;
  }
}

/**
 * Kinko pays in the background when the app's budget allows it, refuses at
 * once when it has no wallet or the invoice is bad (then another wallet may
 * pay), and otherwise shows its payment screen.
 */
async function payByPhone(pkg: string, me: string, invoice: string): Promise<string> {
  const native = FujinNostr!;
  const preimage = (a: SignerAnswer) => {
    const out = (a.result ?? a.signature ?? '').trim();
    if (!/^[0-9a-f]{64}$/i.test(out)) throw new SignerCannotPay('no preimage');
    return out;
  };
  // Provider projection for pay_invoice: [invoice, amount msat (only without an amount), current_user].
  const quiet = await native.signerQuery(pkg, 'pay_invoice', invoice, '', me).catch(() => null);
  if (quiet?.rejected) throw new SignerCannotPay('refused by the signer app');
  if (quiet) return preimage(quiet);
  const run = intentChain.then(async () => {
    const answer = await native.signerIntent(pkg, 'pay_invoice', invoice, { current_user: me, id: Math.random().toString(36).slice(2) });
    if (answer.rejected) throw new PaymentDeclined();
    return preimage(answer);
  });
  intentChain = run.catch(() => {});
  return run;
}

/** The signer of an account, or null for read-only accounts. */
export async function signerFor(account: StoredAccount | null): Promise<Signer | null> {
  if (account?.secret) return localSigner(account.secret, account.pubkey);
  if (account?.nip55 && FujinNostr) return phoneSigner(account);
  if (account?.bunker) return remoteSigner(account);
  return null;
}

/** Closes the connection to a removed account's signer. */
export function forgetSigner(account: StoredAccount) {
  if (!account.bunker) return;
  const id = `${account.pubkey}:${account.bunker.client}`;
  remotes.get(id)?.close();
  remotes.delete(id);
}

/** Connects with a pasted bunker:// link (or name@domain NIP-05 of a bunker). */
export async function connectBunker(input: string): Promise<StoredAccount> {
  const bp = await parseBunkerInput(input.trim());
  if (!bp) throw new Error('bad bunker link');
  const client = generateSecretKey();
  const bunker = BunkerSigner.fromBunker(client, bp, { pool });
  try {
    await bunker.connect(APP);
    const pubkey = await bunker.getPublicKey();
    // The link's secret is single-use: keep the link without it.
    const account: StoredAccount = { pubkey, bunker: { uri: toBunkerURL({ ...bunker.bp, secret: null }), client: bytesToHex(client) } };
    remotes.set(`${pubkey}:${account.bunker!.client}`, bunker);
    return account;
  } catch (e) {
    bunker.close();
    throw e;
  }
}

/**
 * Starts a nostrconnect:// login: show `uri` as a QR code or open it in the
 * signer app; `done` resolves with the account once the signer accepted.
 * `cancel()` stops waiting.
 */
export function startNostrConnect(): { uri: string; done: Promise<StoredAccount>; cancel: () => void } {
  const client = generateSecretKey();
  const secret = bytesToHex(generateSecretKey()).slice(0, 16);
  const uri = createNostrConnectURI({ clientPubkey: getPublicKey(client), relays: CONNECT_RELAYS, secret, perms: PERMS, ...APP });
  const abort = new AbortController();
  const done = (async () => {
    const bunker = await BunkerSigner.fromURI(client, uri, { pool }, abort.signal);
    const pubkey = await bunker.getPublicKey();
    const account: StoredAccount = { pubkey, bunker: { uri: toBunkerURL(bunker.bp), client: bytesToHex(client) } };
    remotes.set(`${pubkey}:${account.bunker!.client}`, bunker);
    return account;
  })();
  return { uri, done, cancel: () => abort.abort() };
}

/* NIP-17 / NIP-59 through any signer --------------------------------------- */

export type Rumor = { id: string; pubkey: string; kind: number; content: string; created_at: number; tags: string[][] };

const now = () => Math.floor(Date.now() / 1000);
/** Up to two days in the past, so relays cannot tell when a message was sent. */
const randomPast = () => now() - Math.floor(Math.random() * 2 * 24 * 60 * 60);

/** Opens a gift wrap (kind 1059) addressed to the signer's account. */
export async function unwrapGift(signer: Signer, wrap: NostrEvent): Promise<Rumor> {
  const seal = JSON.parse(await signer.nip44Decrypt(wrap.pubkey, wrap.content)) as NostrEvent;
  if (seal.kind !== 13 || !verifyEvent(seal)) throw new Error('bad seal');
  const rumor = JSON.parse(await signer.nip44Decrypt(seal.pubkey, seal.content)) as Rumor;
  // The seal's author is the real sender; a rumor claiming someone else is forged.
  if (rumor.pubkey !== seal.pubkey) throw new Error('forged rumor');
  return { ...rumor, id: getEventHash(rumor) };
}

/** An unsigned private message (kind 14 text, 15 file, 7 reaction) from `me` to `peer`. */
export function buildRumor(me: string, peer: string, template: { kind: number; content: string; tags?: string[][] }): Rumor {
  const base = { pubkey: me, kind: template.kind, content: template.content, created_at: now(), tags: [['p', peer], ...(template.tags ?? [])] };
  return { ...base, id: getEventHash(base) };
}

/** Gift-wraps a rumor for `recipient`; the seal is signed by the signer (app). */
export async function wrapRumor(signer: Signer, rumor: Rumor, recipient: string): Promise<NostrEvent> {
  const seal = await signer.signEvent({ kind: 13, created_at: randomPast(), tags: [], content: await signer.nip44Encrypt(recipient, JSON.stringify(rumor)) });
  const ephemeral = generateSecretKey();
  return finalizeEvent(
    { kind: 1059, created_at: randomPast(), tags: [['p', recipient]], content: nip44.encrypt(JSON.stringify(seal), nip44.getConversationKey(ephemeral, recipient)) },
    ephemeral,
  );
}
