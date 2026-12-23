# Fujin Air – concept

Draft, 2026-11-26. Nothing is decided until it is marked **decided**.

## 1. What other Nostr clients do

| Client | Platform / stack | Notable | Translation |
|---|---|---|---|
| **Amethyst** | Android (+ desktop, iOS sim), Kotlin Multiplatform + Compose, MIT | Widest NIP coverage: NIP-17/44 DMs, NIP-46/55 signers, NIP-47 NWC, NIP-57 zaps, NIP-60/61 Cashu, NIP-65 outbox, NIP-77 negentropy, Blossom, MLS/Marmot groups, multi-account, Tor, Play + F-Droid flavors | On-device via Google ML Kit (Play flavor only); per-language "don't translate", model download Always / Wi-Fi / Never |
| **Primal** | Android, iOS, Web (native each) | Fast caching server, built-in wallet, polished feeds | None yet (open issues, community PRs propose on-device + LibreTranslate/DeepL/Google with own key) |
| **Damus** | iOS, Swift | Simple, Damus Purple subscription | DeepL, LibreTranslate, NoKYCTranslate, nostr.wine, Damus Purple (paid, 24 languages) |
| **Nostur** | iOS/macOS, Swift | Power-user columns | No note translation |
| **Snort / Coracle / noStrudel** | Web | Relay-centric, outbox model | Snort: LibreTranslate |
| **Olas** | Expo / React Native, NDK Mobile | Proof that a Nostr client works well on Expo | – |
| **Amber** | Android signer (NIP-55) | Keeps the nsec out of clients | – |

Takeaways:

- Users expect translation to be optional, one tap or automatic, with "show original".
- Privacy matters on Nostr: on-device first; remote services only if the user picks them.
- Amethyst's strength is breadth; we copy its feature set step by step, not its code.

## 2. Stack (**decided 2026-11-26: A**)

| Option | Pro | Contra |
|---|---|---|
| **A. Expo / React Native, like Raijin** (recommended) | Same stack, tooling, signing, i18n, themes, Tor, desktop build as Raijin Wallet; NWC/zap code can be shared; iOS + Android + desktop from one codebase | JS feed performance needs care (virtualized lists, SQLite cache); NDK Mobile lags behind Expo SDK, so we use `nostr-tools` or NDK core with our own `expo-sqlite` cache |
| B. Fork Amethyst | Feature-complete on day one | Huge codebase, constant upstream merges, second stack next to Raijin, Fujin Air would be "Amethyst with a skin" |
| C. Native Kotlin with Amethyst's Quartz library | Native speed, mature protocol layer | Android-only UI work from scratch, second stack, no code sharing with Raijin |

## 3. Features

**v0.1 (MVP)**
- Login: create key, nsec (stored in secure storage), NIP-46 bunker, NIP-55 Amber
- Home feed of follows with outbox model (NIP-65), threads (NIP-10), reactions (NIP-25), reposts, replies, quotes
- Profiles, NIP-05 check, follow/unfollow, mute lists (NIP-51)
- Notifications (mentions, replies, reactions, zaps)
- Zaps (NIP-57) via NWC (NIP-47) or hand-off to Raijin Wallet (`lightning:` link)
- Relay management, local SQLite cache
- **Translation** (section 4)
- Themes and app languages like Raijin (en, de, es, fr, it, pt)

**v0.2+**: private DMs (NIP-17/44, read NIP-04), media upload (Blossom), search (NIP-50), content warnings (NIP-36), multi-account, Tor, long-form (NIP-23), lists/hashtag feeds, Cashu nutzaps (NIP-61), group chats (NIP-29 / Marmot), desktop build.

## 4. Translation

**Settings**
- Translation: off / tap to translate / automatic (default: tap to translate)
- Target language: app language (changeable)
- Never translate from: list of languages (default: the target language plus any the user adds)
- Provider (see below)

**Flow**
1. Detect the note's language: use a NIP-32 language tag (`["l", "de", "ISO-639-1"]`) if the author set one, otherwise detect on the device.
2. Skip if the language is in "never translate", or the note is too short / only links and emoji.
3. Mask everything that must not change: URLs, `nostr:` references, npub/note ids, @mentions, #hashtags, Lightning invoices and addresses, Cashu tokens, `:emoji:` shortcodes, code blocks.
4. Translate, unmask, cache the result locally (event id + target language).
5. Show under the note: "Translated from German · Show original". Long press: change language or "never translate German".

Also: profile bios. DMs only with the on-device provider; never send encrypted content to a remote service.
Fujin Air's own posts get a NIP-32 language tag so other clients can skip detection.

**Providers**

| Provider | Where it runs | Notes |
|---|---|---|
| On-device (default) | Phone | Android: Google ML Kit (downloads about 30 MB per language, Wi-Fi only by default); iOS 18+: Apple Translation framework. Google-free build: check Mozilla Bergamot (Firefox Translations) models |
| LibreTranslate | `https://translate.raijinhub.com` (default server, changeable) | Open source, self-hostable. RaijinHub runs it on the translate01 VM at home behind the VPS (raijinhub-translate repo); 60 requests/min and 2000/day per IP, max 5000 characters |
| DeepL | DeepL API, user's own key | Best quality, free tier 500k characters / month |

Remote providers show a privacy note once and can go through Tor.
Idea for later: a RaijinHub translation service paid per use in sats.

## 5. Brand

- Name: **Fujin Air** (after Fujin 風神, the wind god; renamed from "Fujin" on 2026-11-29), same in every language; package id proposal `com.raijin.fujin`, URL scheme `nostr:` + `fujin:`
- Logo: one taiko drum with three tomoe from the spinning drum ring on raijinhub.com, in Fujin Air purple; it spins slowly on the start screen like on the site (`scripts/generate-icons.py`; since 2026-11-27)
- Colors: primary `#9B4DFF`, accent `#C4A0FF`, background `#0A0614`
- License: AGPL-3.0-only like Raijin Wallet, with an exception for Google ML Kit (LICENSE-EXCEPTION.md)

## 6. Open questions

1. Package id and license.
2. Two Android flavors (with ML Kit / Google-free) like Amethyst, or one?
