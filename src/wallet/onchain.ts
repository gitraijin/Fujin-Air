import { hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { httpViaTor } from '@/net/tor';

/**
 * The on-chain wallet of a Nostr account: one Taproot address made from the
 * account's public key (BIP86 key path, no scripts). Anyone who knows the npub
 * can find the address and its balance, so it is shown as public.
 *
 * The same coins can be spent in any descriptor wallet with `tr(<private key>)`,
 * e.g. Sparrow or Bitcoin Core, so nothing is locked into Fujin.
 *
 * Chain data comes from an Esplora API (mempool.space by default).
 */

export const DEFAULT_ESPLORA = 'https://mempool.space/api';

type Net = typeof btc.NETWORK;

/** The network of an Esplora base URL (mempool.space/testnet4/api, …/signet/api, regtest). */
export function networkOf(esplora: string): Net {
  if (/regtest|localhost|127\.0\.0\.1/.test(esplora)) return { ...btc.TEST_NETWORK, bech32: 'bcrt' };
  if (/testnet|signet/.test(esplora)) return btc.TEST_NETWORK;
  return btc.NETWORK;
}

export function taprootAddress(pubkeyHex: string, network: Net = btc.NETWORK): string {
  const address = btc.p2tr(hex.decode(pubkeyHex), undefined, network).address;
  if (!address) throw new Error('no address');
  return address;
}

/** True for any address the network accepts (also legacy and SegWit v0). */
export function isAddress(value: string, network: Net = btc.NETWORK): boolean {
  try {
    btc.Address(network).decode(value.trim());
    return true;
  } catch {
    return false;
  }
}

/** Reads `bitcoin:ADDRESS?amount=0.001` (BIP21) or a bare address; amount in sats. */
export function parseBitcoinUri(value: string): { address: string; sats: number | null } {
  const v = value.trim();
  const m = /^bitcoin:([^?]+)(\?.*)?$/i.exec(v);
  if (!m) return { address: v, sats: null };
  const params = new URLSearchParams((m[2] ?? '').slice(1));
  const btcAmount = params.get('amount');
  const sats = btcAmount && /^\d+(\.\d{1,8})?$/.test(btcAmount) ? Math.round(Number(btcAmount) * 1e8) : null;
  return { address: m[1], sats };
}

export type Utxo = { txid: string; vout: number; value: number; confirmed: boolean };
export type ChainTx = { txid: string; sats: number; fee: number; confirmed: boolean; time: number | null };
export type Balance = { confirmed: number; unconfirmed: number };
export type FeeRates = { fast: number; medium: number; slow: number };

/** mempool.space's own onion service (its onion-location header, checked 2026-11-30). */
const MEMPOOL_ONION = 'http://mempoolhqx4isw62xs7abwphsq7ldayuidyx2v2oethdhhj6mlo2r6ad.onion';

/**
 * Over Tor, mempool.space is asked at its onion address: many Tor exits are
 * blocked there ("SOCKS server general failure"), the onion service is not.
 */
function routedBase(base: string): string {
  return httpViaTor(base) ? base.replace(/^https:\/\/mempool\.space(?=\/|$)/, MEMPOOL_ONION) : base;
}

async function call<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  try {
    return await callOnce<T>(routedBase(base), path, init);
  } catch (e) {
    // A Tor circuit fails now and then; one more try on a fresh one. Never twice for a broadcast.
    if (!httpViaTor(base) || init?.method === 'POST') throw e;
    return callOnce<T>(routedBase(base), path, init);
  }
}

async function callOnce<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(base.replace(/\/+$/, '') + path, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(text.slice(0, 200) || `HTTP ${res.status}`);
    return (init?.method === 'POST' ? text : JSON.parse(text)) as T;
  } finally {
    clearTimeout(timer);
  }
}

type Stats = { funded_txo_sum: number; spent_txo_sum: number };

export async function getBalance(base: string, address: string): Promise<Balance> {
  const a = await call<{ chain_stats: Stats; mempool_stats: Stats }>(base, `/address/${address}`);
  const sum = (s: Stats) => s.funded_txo_sum - s.spent_txo_sum;
  return { confirmed: sum(a.chain_stats), unconfirmed: sum(a.mempool_stats) };
}

type EsploraTx = {
  txid: string;
  fee: number;
  status: { confirmed: boolean; block_time?: number };
  vin: { prevout: { scriptpubkey_address?: string; value: number } | null }[];
  vout: { scriptpubkey_address?: string; value: number }[];
};

/** The address's newest transactions with what each did to the balance. */
export async function getTransactions(base: string, address: string): Promise<ChainTx[]> {
  const txs = await call<EsploraTx[]>(base, `/address/${address}/txs`);
  return txs.map((tx) => {
    const out = tx.vin.reduce((s, i) => s + (i.prevout?.scriptpubkey_address === address ? i.prevout.value : 0), 0);
    const inn = tx.vout.reduce((s, o) => s + (o.scriptpubkey_address === address ? o.value : 0), 0);
    return { txid: tx.txid, sats: inn - out, fee: tx.fee, confirmed: tx.status.confirmed, time: tx.status.block_time ?? null };
  });
}

export async function getUtxos(base: string, address: string): Promise<Utxo[]> {
  const list = await call<{ txid: string; vout: number; value: number; status: { confirmed: boolean } }[]>(base, `/address/${address}/utxo`);
  return list.map((u) => ({ txid: u.txid, vout: u.vout, value: u.value, confirmed: u.status.confirmed }));
}

/** sat/vB for about 10 minutes, an hour and a day. */
export async function getFeeRates(base: string): Promise<FeeRates> {
  try {
    const r = await call<{ fastestFee: number; halfHourFee: number; hourFee: number; economyFee: number }>(base, '/v1/fees/recommended');
    return { fast: r.fastestFee, medium: r.hourFee, slow: Math.max(1, r.economyFee) };
  } catch {
    // Plain Esplora (Blockstream, electrs): estimates by confirmation target in blocks.
    const e = await call<Record<string, number>>(base, '/fee-estimates');
    const at = (n: string) => Math.max(1, Math.ceil(e[n] ?? 1));
    return { fast: at('1'), medium: at('6'), slow: at('144') };
  }
}

export async function broadcast(base: string, rawHex: string): Promise<string> {
  const txid = await call<string>(base, '/tx', { method: 'POST', body: rawHex, headers: { 'content-type': 'text/plain' } });
  return txid.trim();
}

export type Draft = { hex: string; txid: string; fee: number; amount: number; change: number; vsize: number };

/**
 * Builds and signs a transaction from the account's Taproot address.
 * `amount` null sends everything (minus the fee) to `to`. Change goes back to
 * the same address. Throws when the coins do not cover amount + fee.
 */
export function buildTransaction(opts: {
  secret: Uint8Array;
  pubkeyHex: string;
  utxos: Utxo[];
  to: string;
  amount: number | null;
  feeRate: number;
  network?: Net;
}): Draft {
  const network = opts.network ?? btc.NETWORK;
  const spend = btc.p2tr(hex.decode(opts.pubkeyHex), undefined, network);
  const to = opts.to.trim();
  btc.Address(network).decode(to);
  if (!opts.utxos.length) throw new Error('no coins to spend');
  const inputs = opts.utxos.map((u) => ({
    ...spend,
    txid: hex.decode(u.txid),
    index: u.vout,
    witnessUtxo: { script: spend.script, amount: BigInt(u.value) },
  }));
  const sweep = opts.amount === null;
  if (!sweep && (!Number.isInteger(opts.amount) || (opts.amount as number) <= 0)) throw new Error('bad amount');
  const selected = btc.selectUTXO(inputs, sweep ? [] : [{ address: to, amount: BigInt(opts.amount as number) }], sweep ? 'all' : 'default', {
    feePerByte: BigInt(Math.max(1, Math.ceil(opts.feeRate))),
    changeAddress: sweep ? to : spend.address!,
    createTx: true,
    network,
  });
  if (!selected || !selected.tx) throw new Error('not enough funds');
  const { tx } = selected;
  tx.sign(opts.secret);
  tx.finalize();
  const outputs = selected.outputs.map((o) => ({ address: (o as { address?: string }).address, amount: Number(o.amount) }));
  const paid = outputs.filter((o) => o.address === to).reduce((s, o) => s + o.amount, 0);
  const change = sweep ? 0 : outputs.filter((o) => o.address === spend.address).reduce((s, o) => s + o.amount, 0);
  return { hex: tx.hex, txid: tx.id, fee: Number(selected.fee), amount: paid, change, vsize: tx.vsize };
}
