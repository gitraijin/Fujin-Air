# Roadmap

Compared on 2026-11-27 with Amethyst (117 listed features/NIPs), Coracle, Jumble, noStrudel,
Primal and Damus. Fujin Air stays close to Amethyst's scope, one step at a time.

## Done (v0.1)

Accounts: create, nsec, npub read-only, **several accounts**, profile editing with Blossom image
upload (NIP-B7) · Feeds: following, global, hashtag feeds, threads (NIP-10), tap a note to open its
thread · Notes: post, reply, like (NIP-25), repost (NIP-18), delete (NIP-09), images (NIP-92), note
menu · Notifications: replies, mentions, likes, reposts, zap receipts · Search: NIP-50, NIP-05,
nip19 ids, hashtags · Relays: NIP-65 editor · Mute list (NIP-51 kind 10000) · Translation
(LibreTranslate on translate.raijinhub.com, DeepL, NIP-32 language tags) · 11 themes + theme pack
format · English/German.

## Next (proposal, in this order)

1. **Zaps** (NIP-57) through Nostr Wallet Connect (NIP-47), code shared with Raijin Wallet; or hand
   the invoice to Raijin Wallet. Zap totals on notes.
2. **Counts on notes**: replies, reposts, likes, zaps (aggregate events; NIP-45 COUNT where relays
   support it).
3. **Quotes and embedded notes**: `nostr:nevent…` shown as a small card, quote-repost button.
4. **Private messages** NIP-17 (NIP-44 + gift wrap NIP-59), read old NIP-04.
5. **Safer login**: bunker (NIP-46) done 2026-12-04: "Log in with a signer app" (nostrconnect:// link
   or QR for Amber, Primal, nsec.app; or a pasted bunker:// link), posting, DMs and everything else
   sign through it (src/nostr/signer.ts); the on-chain wallet can only receive there. Still open:
   Amber direct (NIP-55), encrypted nsec backup (NIP-49), QR code of your npub.
6. **Local cache** (expo-sqlite): instant start, offline reading, fewer relay requests.
7. **Outbox model**: read each author from their own write relays (NIP-65), like Amethyst/Coracle.
8. **Moderation**: content warnings (NIP-36), keyword and thread mute, report (NIP-56),
   optional web-of-trust filter.
9. **Media**: video playback, link previews, custom emoji (NIP-30), Markdown in long notes.
10. **Followers / following lists** on profiles.
11. **Notifications on the phone** (background fetch or UnifiedPush).
12. **On-device translation** (ML Kit build + a Google-free build).

## Later

Lists and custom feeds (NIP-51), hashtag following, bookmarks · long-form articles (NIP-23),
highlights (NIP-84) · polls (NIP-88) · picture feed (NIP-68) · live streams (NIP-53) · communities
(NIP-72) · DVM feeds (NIP-90) · Cashu nutzaps (NIP-60/61) · drafts
(NIP-37) · Tor (from Raijin Wallet) · desktop build · more app languages (es, fr, it, pt).

## Groups (NIP-29), started 2026-11-30

The planned desktop app becomes a Discord-like group client (like Nostrord): relay-based groups
(NIP-29) with channels (subgroups), threads, roles and moderation. The phone app gets the light
part of it, and both share the same Nostr data (joined groups in kind 10009), so a group joined on
one shows up on the other. The group logic lives in shared code (`src/nostr/groups.ts`); only the
screens differ.

On the phone, in this order:

1. ✅ **Login and reading** (2026-11-30): NIP-42 relay login (only when a group relay asks, only for group
   requests), a Groups segment in the Chats tab with your groups (kind 10009), browsing the groups
   of a relay (kind 39000, as a tree of channels), reading a group chat (kind 9).
2. ✅ **Writing** (2026-11-30): send chat messages, join requests (kind 9021) and leaving (9022), replies, quotes,
   reactions (emoji bar) and zaps in the chat.
3. **Channels and threads**: subgroups as a drawer from the left edge (like Discord on phones),
   threads (kind 11 + comments 1111, as in News), unread counts and @mentions.
4. **Invites and moderation**: invite link / QR (`fujin:` link with the group code), join with an
   invite code, for admins: delete a message (9005), remove a member (9001).

Later: custom emoji (NIP-30) in groups and the feed, listening to audio rooms, push for mentions,
encrypted groups (Marmot / MLS).

Desktop only: creating groups and channels with all settings, roles and permissions, multi-column
layout (relays, channels, chat, members), keyboard shortcuts, video in live rooms.

RaijinHub: relay.raijinhub.com runs on khatru, which has NIP-29 support, so it can become the
group relay for members (#general, #raijin-wallet, #fujin-air), with the existing membership deciding
who may write.

## Fujin Air's own ideas

- **Theme packs over Nostr**: a pack published as an event by its author, installable from a
  note, zappable (see `docs/themes.md`).
- **RaijinHub relay** on the VPS as an optional default relay for Fujin Air and Raijin users.
- **Raijin Wallet hand-off**: "zap with Raijin" opens the wallet with the invoice.
- **Translation everywhere**: profiles, DMs (on-device only), translate your own draft before
  posting.
