import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import * as nip19 from 'nostr-tools/nip19';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';

/**
 * A remote signer (NIP-46): `uri` is the bunker:// link without its one-time
 * secret, `client` the hex secret of the app's own client key that talks to it.
 */
export type BunkerLink = { uri: string; client: string };

/** A signer app on this phone (NIP-55: Kinko, Amber …), reached directly by Android. */
export type PhoneSigner = { package: string };

/**
 * A logged-in account: with a secret key it signs on the device, with a
 * phone signer (NIP-55) or a bunker link (NIP-46) a signer app signs for it,
 * with only a pubkey it is read-only.
 */
export type StoredAccount = { pubkey: string; secret?: string; nip55?: PhoneSigner; bunker?: BunkerLink };

export type ParsedLogin =
  | { kind: 'secret'; account: StoredAccount }
  | { kind: 'readonly'; account: StoredAccount }
  | { kind: 'bunker'; input: string }
  | { kind: 'invalid' };

const HEX64 = /^[0-9a-f]{64}$/i;

/** Accepts nsec, npub, nprofile, a 64-char hex public key or a bunker:// link. */
export function parseLogin(input: string): ParsedLogin {
  const value = input.trim().replace(/^nostr:/, '');
  if (/^bunker:\/\//i.test(value)) return { kind: 'bunker', input: value };
  try {
    if (value.startsWith('nsec1')) {
      const decoded = nip19.decode(value);
      if (decoded.type !== 'nsec') return { kind: 'invalid' };
      const secret = bytesToHex(decoded.data);
      return { kind: 'secret', account: { pubkey: getPublicKey(decoded.data), secret } };
    }
    if (value.startsWith('npub1') || value.startsWith('nprofile1')) {
      const decoded = nip19.decode(value);
      if (decoded.type === 'npub') return { kind: 'readonly', account: { pubkey: decoded.data } };
      if (decoded.type === 'nprofile') return { kind: 'readonly', account: { pubkey: decoded.data.pubkey } };
    }
  } catch {
    return { kind: 'invalid' };
  }
  if (HEX64.test(value)) return { kind: 'readonly', account: { pubkey: value.toLowerCase() } };
  return { kind: 'invalid' };
}

export function createAccount(): StoredAccount {
  const sk = generateSecretKey();
  return { pubkey: getPublicKey(sk), secret: bytesToHex(sk) };
}

export const npubOf = (pubkey: string) => nip19.npubEncode(pubkey);
export const nsecOf = (secretHex: string) => nip19.nsecEncode(hexToBytes(secretHex));
export const secretBytes = (secretHex: string) => hexToBytes(secretHex);

/** True when the secret key belongs to the given pubkey (a stored pair that drifted apart fails this). */
export function secretMatches(pubkey: string, secretHex: string): boolean {
  try {
    return getPublicKey(hexToBytes(secretHex)) === pubkey.toLowerCase();
  } catch {
    return false;
  }
}

/** "npub1abcd…wxyz" for places without a profile name. */
export function shortNpub(pubkey: string): string {
  const npub = npubOf(pubkey);
  return `${npub.slice(0, 10)}…${npub.slice(-4)}`;
}
