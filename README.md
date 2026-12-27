# Fujin Air

Fujin Air (named after Fujin 風神, the wind god and Raijin's brother) is the Nostr client of the
RaijinHub family, next to [Raijin Wallet](https://raijinhub.com). It is modeled
on Amethyst: Android-first, broad NIP coverage, own relays and Lightning built in.
Fujin Air can translate notes into your language. Translation is off by default; when turned
on, it runs on the phone (Google ML Kit, which reports usage data but never the text to Google)
or with your own LibreTranslate server or DeepL key.

Status: **beta** (Android). Get it on [Zapstore](https://zapstore.dev/apps/com.raijin.fujin) or from the
[releases](https://github.com/gitraijin/Fujin-Air/releases/latest);
more on [raijinhub.com/fujin](https://raijinhub.com/fujin/). Concept: [docs/00-concept.md](docs/00-concept.md),
roadmap: [docs/01-roadmap.md](docs/01-roadmap.md).

The screenshots are made with invented content on a local relay, see [scripts/demo](scripts/demo/README.md).

## Development

Expo / React Native (SDK 58), same stack as Raijin Wallet. Nostr via `nostr-tools`.

```bash
npm install
npx expo start              # dev server
npx tsc --noEmit && npx expo lint
npx expo prebuild --platform android --clean && (cd android && ./gradlew assembleRelease)
```

Release builds are signed with the RaijinHub release key from `~/.gradle/gradle.properties`
(see `plugins/withReleaseSigning.js`); without it Gradle falls back to the debug key and warns.

| Path | What |
|---|---|
| `src/nostr/` | account (keys in the device keystore, contact + relay list), relay pool, feeds, profile cache |
| `src/translate/` | note translation: language detection (NIP-32 tag or local guess), masking of links/mentions/invoices, on-device (ML Kit, modules/fujin-translate), DeepL and LibreTranslate providers (own key / own server), session cache |
| `src/app/` | screens (Expo Router) |
| `src/i18n/` | app texts, one file per language (21 languages) |

## Brand

| | |
|---|---|
| Mark | One taiko drum (ring, dotted ring, three tomoe) from the spinning drum ring on raijinhub.com, in purple |
| Primary | `#9B4DFF` |
| Accent (dotted ring) | `#C4A0FF` |
| Background | `#0A0614` |

Icons are generated, never drawn by hand:

```bash
python3 scripts/generate-icons.py            # writes assets/images/*
python3 scripts/generate-icons.py --preview out.png
```

![Fujin Air mark](docs/logo-preview.png)

## License

[AGPL-3.0-only](LICENSE), with an [additional permission](LICENSE-EXCEPTION.md) to combine the app
with Google ML Kit, which is not open source.
