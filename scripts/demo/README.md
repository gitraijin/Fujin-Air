# Screenshot demo

The screenshots on the website and on Zapstore come from the web build talking
to a local relay with invented content: no real people, posts or messages.

```bash
D=/tmp/fujin-demo
python3 scripts/demo/gen-images.py $D/media          # avatars and photos, drawn with PIL
node scripts/demo/seed.mjs $D/events.json > $D/keys.json   # profiles, notes, article, DMs (NIP-17)
EXPO_PUBLIC_DEMO_RELAY=ws://127.0.0.1:7447 npx expo export -p web --output-dir $D/web
node scripts/demo/server.mjs $D/events.json $D/media $D/web &   # relay :7447, media :8199, web :8098
PUPPETEER_DIR=<dir with puppeteer-core> node scripts/demo/shoot.mjs $D/keys.json $D/shots
```

`EXPO_PUBLIC_DEMO_RELAY` sends every relay connection of that build to the demo
relay (`src/net/websocket.ts`); it is never set for a real build. Chromium runs
with `--host-resolver-rules` so nothing but 127.0.0.1 can be reached.
