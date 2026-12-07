// Screenshots of the web build against the demo relay (scripts/demo/README.md).
// Usage: node shoot.mjs <keys.json> <out-dir> [only-name]
// Needs puppeteer-core (PUPPETEER_DIR=<dir with node_modules>) and Chromium.
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(`${process.env.PUPPETEER_DIR ?? process.cwd()}/`);
const puppeteer = require('puppeteer-core');
const [keysFile, outDir, only] = process.argv.slice(2);
const keys = JSON.parse(readFileSync(keysFile, 'utf8'));
mkdirSync(outDir, { recursive: true });
const WEB = 'http://127.0.0.1:8098';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const theme = (name, accent = null) => ({ mode: 'manual', name, dark: 'fujin', light: 'light', accent, darkFrom: 20, darkUntil: 7, fontScale: 1 });
const reader = (mode = 'app', extra = {}) => ({ mode, size: 1, serif: false, wide: false, ...extra });

// name, path, theme, reader settings, steps after load
const SHOTS = [
  { name: '01-home', path: '/home', theme: theme('fujin') },
  { name: '02-article', path: `/article/${keys.article.replace('nostr:', '')}`, theme: theme('fujin'), reader: reader('sepia', { serif: true }), scroll: 0 },
  { name: '03-reader', path: `/article/${keys.article.replace('nostr:', '')}`, theme: theme('fujin'), reader: reader('sepia', { serif: true }), click: 'text=Aa' },
  { name: '04-messages', path: '/messages', theme: theme('storm') },
  { name: '05-notifications', path: '/notifications', theme: theme('oled') },
  { name: '06-profile', path: '/me', theme: theme('cyberpunk') },
  { name: '07-thread', path: '/home', theme: theme('light'), clickText: 'Sunrise above the clouds' },
  { name: '08-viewer', path: '/home', theme: theme('fujin'), clickImage: 'photo-mountain' },
];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium-browser',
  headless: true,
  // Nothing leaves this machine: every host but 127.0.0.1 resolves to nothing.
  args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--lang=en-US', '--no-first-run'],
});
for (const shot of SHOTS.filter((s) => !only || s.name.startsWith(only))) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 412, height: 892, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  const store = {
    'fujin.accounts.v1': JSON.stringify({ accounts: [keys.mika], active: keys.mika.pubkey }),
    'fujin.prefs.v1': JSON.stringify({ language: 'en', showReplies: false }),
    'fujin.theme.v2': JSON.stringify(shot.theme),
    'fujin.reader.v1': JSON.stringify(shot.reader ?? reader()),
    [`fujin.dmread.${keys.mika.pubkey.slice(0, 16)}`]: JSON.stringify({ since: 0, peers: { [keys.lena]: Math.floor(Date.now() / 1000) + 60 } }),
  };
  await page.evaluateOnNewDocument((s) => {
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, store);
  await page.goto(WEB + shot.path, { waitUntil: 'networkidle0', timeout: 60000 }).catch(() => {});
  await sleep(4000);
  if (shot.clickText) {
    const [el] = await page.$$(`xpath/.//*[contains(text(), ${JSON.stringify(shot.clickText)})]`);
    await el?.click();
    await sleep(3000);
  }
  if (shot.clickImage) {
    const img = await page.$(`img[src*="${shot.clickImage}"]`);
    await img?.click();
    await sleep(2500);
  }
  if (shot.click === 'text=Aa') {
    const [el] = await page.$$(`xpath/.//*[text()='Aa']`);
    await el?.click();
    await sleep(1500);
  }
  await page.screenshot({ path: `${outDir}/${shot.name}.png` });
  console.log('shot', shot.name);
  await context.close();
}
await browser.close();
