# Themes and theme packs

Fujin Air ships 11 built-in themes (`src/theme.ts`): Fujin (default), Storm (raijinhub.com colors),
Terminal, Matrix, Amber, Cyberpunk, Bitcoin, OLED, Light, Paper, Sakura. Settings → Theme offers a
fixed theme, "follow the system" (one dark and one light theme) or "by time", plus an accent color
that replaces any theme's primary color. Same model as Raijin Wallet.

## Theme packs (prepared, not downloadable yet)

A theme pack is **data only**: a JSON file with colors. It can never contain code, fonts or images,
so installing one cannot do anything but recolor the app.

```json
{
  "format": "fujin-theme-pack",
  "version": 1,
  "id": "tokyo-night",
  "name": "Tokyo Night",
  "author": "npub1…",
  "themes": [
    {
      "id": "storm",
      "label": "Tokyo Storm",
      "dark": true,
      "colors": {
        "bg": "#1A1B26", "surface": "#24283B", "border": "#2F3549", "borderStrong": "#414868",
        "text": "#C0CAF5", "textDim": "#9AA5CE", "textFaint": "#565F89",
        "primary": "#7AA2F7", "accent": "#BB9AF7", "danger": "#F7768E", "success": "#9ECE6A",
        "onPrimary": "#1A1B26"
      }
    }
  ]
}
```

Rules (`parseThemePack` in `src/theme.ts`):

- `id` of the pack and of each theme: `a-z`, `0-9`, `-`, 2 to 32 characters. A theme is stored as
  `<pack id>/<theme id>`, so packs cannot clash with each other or replace built-in themes.
- 1 to 24 themes per pack; all 12 colors required, each `#RRGGBB`.
- Installed packs are kept as their raw JSON and validated again on every start; a pack that no
  longer validates is skipped.

`installThemePack(json)` in `src/theme-context.tsx` installs one. What is still missing is the way
to get packs: ideas are a URL, a file, or Nostr itself (a pack published as an event by its author,
so it can be shared, zapped and found like a note). To be decided.
