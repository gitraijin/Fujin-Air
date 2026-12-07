import { verifiedSymbol } from 'nostr-tools/core';
import { type NostrEvent, verifyEvent as verifyInJs, type VerifiedEvent } from 'nostr-tools/pure';

import { FujinNostr } from '../../modules/fujin-nostr';

const HEX = /^[0-9a-f]+$/;

/**
 * Checks an event's id and signature. On Android natively (libsecp256k1, like
 * Amethyst): in Hermes one Schnorr check costs milliseconds of the UI thread,
 * and a feed brings hundreds of events. Elsewhere nostr-tools does it in JS.
 */
export function verifyEvent(event: NostrEvent): event is VerifiedEvent {
  const marked = event as NostrEvent & { [verifiedSymbol]?: boolean };
  if (typeof marked[verifiedSymbol] === 'boolean') return marked[verifiedSymbol];
  if (!FujinNostr) return verifyInJs(event);
  const ok =
    typeof event.id === 'string' &&
    typeof event.pubkey === 'string' &&
    typeof event.sig === 'string' &&
    event.pubkey.length === 64 &&
    event.sig.length === 128 &&
    HEX.test(event.pubkey) &&
    HEX.test(event.sig) &&
    FujinNostr.verifyEvent(JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]), event.id, event.pubkey, event.sig);
  marked[verifiedSymbol] = ok;
  return ok;
}
