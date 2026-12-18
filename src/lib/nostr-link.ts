import { router } from 'expo-router';
import { nip19 } from 'nostr-tools';

import { encodeAddress, LIVE_KIND } from '@/nostr/address';

import { openNote } from './open-note';

/** A NIP-19 code, with or without the `nostr:` prefix. */
export const NOSTR_REF = /(?:nostr:)?((?:npub|nprofile|note|nevent|naddr)1[02-9ac-hj-np-z]+)/;

/** Kind 11 (NIP-7D thread): a RaijinNews item, shown on the news screen. */
const NEWS_KIND = 11;

/**
 * The app path for what a nostr reference points to: a profile, a note, a
 * news item, a live stream or any other addressable event (article, calendar
 * event, listing, list). Null when there is nothing to open (broken code, an
 * unknown type).
 */
export function nostrRefPath(ref: string): string | null {
  let d: nip19.DecodedResult;
  try {
    d = nip19.decode(ref.replace(/^nostr:/, ''));
  } catch {
    return null;
  }
  const enc = encodeURIComponent;
  switch (d.type) {
    case 'npub':
      return `/profile/${enc(d.data)}`;
    case 'nprofile':
      return `/profile/${enc(d.data.pubkey)}`;
    case 'note':
      return `/note/${enc(d.data)}`;
    case 'nevent':
      if (d.data.kind === NEWS_KIND) return `/news/${enc(d.data.id)}`;
      return `/note/${enc(d.data.id)}`;
    case 'naddr':
      // Live streams have their own screen with chat; everything else (articles,
      // events, listings, lists …) the address screen.
      if (d.data.kind === LIVE_KIND) return `/live/${enc(encodeAddress(d.data))}`;
      return `/article/${enc(encodeAddress(d.data))}`;
    default:
      return null;
  }
}

/** Opens a nostr reference inside the app; false when there is nothing to open. */
export function openNostrRef(ref: string): boolean {
  const path = nostrRefPath(ref);
  if (!path) return false;
  // Notes go through openNote: inside a thread they load in the same screen.
  const note = /^\/note\/(.+)$/.exec(path);
  if (note) openNote(decodeURIComponent(note[1]));
  else router.push(path as never);
  return true;
}
