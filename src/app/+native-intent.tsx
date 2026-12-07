import { NOSTR_REF, nostrRefPath } from '@/lib/nostr-link';

/**
 * Links from other apps and websites: a `nostr:` link (NIP-21), e.g. "Open in
 * a Nostr app" on RaijinNews, reaches the router as "nostr:nevent1…" or as
 * "fujin:///nevent1…". Turn it into the screen it points to; other paths pass
 * through unchanged.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const m = path.match(NOSTR_REF);
    if (m) return nostrRefPath(m[1]) ?? '/';
  } catch {
    // fall through
  }
  return path;
}
