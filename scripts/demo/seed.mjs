// Invented Nostr content for the screenshot demo (scripts/demo/README.md).
// Every person, note and message here is made up. Keys come from fixed seeds.
// Usage: node seed.mjs <out.json>  (prints the demo account's keys)
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as nip59 from 'nostr-tools/nip59';
import * as nip19 from 'nostr-tools/nip19';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';

const MEDIA = 'http://127.0.0.1:8199';
const RELAY = 'ws://127.0.0.1:7447';
const now = Math.floor(Date.now() / 1000);
const ago = (min) => now - Math.round(min * 60);
const key = (name) => new Uint8Array(createHash('sha256').update(`fujin-demo-${name}`).digest());

const PEOPLE = {
  mika: { name: 'mika', display_name: 'Mika', about: 'Reading, writing, walking. Trying every Nostr client so you do not have to.', banner: `${MEDIA}/banner-mika.jpg` },
  lena: { name: 'lena', display_name: 'Lena Vogt', about: 'Mountains before breakfast. Photos from the trail.' },
  kenji: { name: 'kenji', display_name: 'Kenji', about: 'Builds small Bitcoin tools. Breaks them, fixes them.' },
  sofia: { name: 'sofia', display_name: 'Sofia Marín', about: 'Café Brisa ☕ We take sats.' },
  noah: { name: 'noah', display_name: 'Noah Brandt', about: 'Node runner. Two Raspberry Pis and a lot of patience.' },
  aiko: { name: 'aiko', display_name: 'Aiko', about: 'Pixel art, 64×64 at a time.' },
  tomas: { name: 'tomas', display_name: 'Tomás', about: 'Runner. Slow miles, happy legs.' },
  ruth: { name: 'ruth', display_name: 'Ruth Okafor', about: 'Writer. Long reads about small things.' },
  basti: { name: 'basti', display_name: 'Basti', about: 'Professional lurker.' },
  jules: { name: 'jules', display_name: 'Jules', about: 'Organizes the Thursday meetup.' },
};
const sk = Object.fromEntries(Object.keys(PEOPLE).map((n) => [n, key(n)]));
const pk = Object.fromEntries(Object.keys(PEOPLE).map((n) => [n, getPublicKey(sk[n])]));
const events = [];
const sign = (who, kind, content, tags, at) => {
  const e = finalizeEvent({ kind, content, tags, created_at: at }, sk[who]);
  events.push(e);
  return e;
};
const nevent = (e) => `nostr:${nip19.neventEncode({ id: e.id, author: e.pubkey, kind: e.kind, relays: [RELAY] })}`;

for (const [n, p] of Object.entries(PEOPLE)) {
  sign(n, 0, JSON.stringify({ ...p, picture: `${MEDIA}/av-${n}.png`, lud16: `${n}@example.com` }), [], ago(5000));
}
const follows = ['lena', 'kenji', 'sofia', 'noah', 'aiko', 'tomas', 'ruth', 'basti'];
sign('mika', 3, '', [['p', pk.mika], ...follows.map((n) => ['p', pk[n]])], ago(4000));
sign('mika', 10002, '', [['r', RELAY]], ago(4000));
sign('mika', 10050, '', [['relay', RELAY]], ago(4000));

// The feed, oldest first.
const kenjiFix = sign('kenji', 1, 'Shipped a small fix for fee estimation in my node dashboard. Turns out the mempool was right and I was wrong. 😅', [], ago(410));
const guide = sign(
  'kenji',
  1,
  'A short guide to self-custody, the way I explain it to friends:\n\n1. Start small. Move an amount you would not cry about.\n\n2. Write the 12 words on paper. Not in a photo, not in a note app.\n\n3. Restore the wallet from those words on a second device, before you send more.\n\n4. Only then move the rest.\n\n5. Tell one person you trust where the paper is.\n\nThat is it. No magic, just a little patience. The scary part is the first five minutes, after that it is just your money.',
  [],
  ago(380),
);
const sofiaCafe = sign('sofia', 1, `Café Brisa takes Lightning since Monday. 37 coffees paid in sats so far, and tapping a Bolt Card still feels like magic. ☕⚡\n${MEDIA}/photo-coffee.jpg`, [['imeta', `url ${MEDIA}/photo-coffee.jpg`, 'm image/jpeg', 'dim 1200x900']], ago(300));
sign('noah', 6, JSON.stringify(sofiaCafe), [['e', sofiaCafe.id, RELAY], ['p', pk.sofia]], ago(290));
sign('noah', 1, 'Node #2 is synced. Eight days on a Raspberry Pi with an SSD, zero drama. Run your own node, it is easier than you think.', [], ago(240));
const pixel = sign('aiko', 1, `New piece: "Storm over the bay". 64×64, made on the train this morning.\n${MEDIA}/pixel-storm.png`, [['imeta', `url ${MEDIA}/pixel-storm.png`, 'm image/png', 'dim 960x960']], ago(200));
const article = sign(
  'ruth',
  30023,
  `There is a quiet kind of freedom in writing somewhere that cannot take your words away.\n\nFor years I posted on platforms that decided who saw what. A post could reach thousands one day and nobody the next, and I never knew why. On Nostr my notes are signed with my own key. If a relay goes away, my readers find me on another one.\n\n## Small audiences, real people\n\nThe numbers are smaller here. The replies are longer. People zap a few sats when something moved them, and that tells me more than a like ever did.\n\n## Writing for the long read\n\nLong posts work again. Readers set the text size, the font, the background. Some read in sepia late at night, some in a bright light on the train. My job is only the words.\n\n> Write as if the reader has time. On a good day, they do.\n\n## What I would tell a new writer\n\nStart with one note a day. Answer every reply for the first month. Keep your key safe, it is your name.`,
  [['d', 'why-i-write-on-nostr'], ['title', 'Why I write on Nostr'], ['summary', 'On keys, small audiences and the return of the long read.'], ['image', `${MEDIA}/article-cover.jpg`], ['published_at', String(ago(150))], ['t', 'writing']],
  ago(150),
);
const naddr = `nostr:${nip19.naddrEncode({ kind: 30023, pubkey: pk.ruth, identifier: 'why-i-write-on-nostr', relays: [RELAY] })}`;
sign('ruth', 1, `New long read: why I write on Nostr. Grab a coffee.\n${naddr}`, [['a', `30023:${pk.ruth}:why-i-write-on-nostr`, RELAY]], ago(148));
sign('basti', 1, `The most honest commit message I have read all year.\n${nevent(kenjiFix)}`, [['q', kenjiFix.id, RELAY, pk.kenji], ['p', pk.kenji]], ago(120));
sign('tomas', 1, '42 km this morning, new personal best: 3:41. Legs say no, heart says yes. 🏃', [], ago(90));
const mountain = sign('lena', 1, `Sunrise above the clouds this morning. Worth every step of the 4 a.m. start. ⛰️\n${MEDIA}/photo-mountain.jpg`, [['imeta', `url ${MEDIA}/photo-mountain.jpg`, 'm image/jpeg', 'dim 1200x900']], ago(45));
const mikaReply = sign('mika', 1, 'Breathtaking! Which trail was that?', [['e', mountain.id, RELAY, 'root', pk.lena], ['p', pk.lena]], ago(38));
sign('lena', 1, 'The ridge path above the lake. I will send you the map 😊', [['e', mountain.id, RELAY, 'root', pk.lena], ['e', mikaReply.id, RELAY, 'reply', pk.mika], ['p', pk.mika]], ago(35));

// Mika's own note, with reactions, a reply and a zap (for the notices).
const mikaNote = sign('mika', 1, 'Trying out Fujin Air today. Reading long articles in sepia at night is lovely.', [], ago(30));
for (const [who, emoji, min] of [['lena', '💜', 28], ['noah', '+', 25], ['aiko', '🌀', 20], ['tomas', '🔥', 12], ['ruth', '💜', 8]]) {
  sign(who, 7, emoji, [['e', mikaNote.id, RELAY], ['p', pk.mika], ['k', '1']], ago(min));
}
for (const [who, n] of [['lena', mountain], ['kenji', guide], ['sofia', sofiaCafe], ['noah', pixel], ['mika', pixel], ['ruth', mountain], ['basti', guide], ['tomas', sofiaCafe]]) {
  sign(who, 7, ['💜', '+', '⚡', '🔥'][n.id.charCodeAt(0) % 4], [['e', n.id, RELAY], ['p', n.pubkey], ['k', '1']], ago(20));
}
sign('aiko', 1, 'Sepia gang 🌙 Ruth\'s new piece reads beautifully that way.', [['e', mikaNote.id, RELAY, 'root', pk.mika], ['p', pk.mika]], ago(15));
const zapper = key('zapper');
const zap = (from, to, note, sats, min) => {
  const request = finalizeEvent({ kind: 9734, content: '', created_at: ago(min), tags: [['p', pk[to]], ['e', note.id], ['amount', String(sats * 1000)], ['relays', RELAY]] }, sk[from]);
  const e = finalizeEvent(
    { kind: 9735, content: '', created_at: ago(min), tags: [['p', pk[to]], ['e', note.id], ['bolt11', `lnbc${sats * 10}n1pdemo`], ['description', JSON.stringify(request)]] },
    zapper,
  );
  events.push(e);
};
zap('sofia', 'mika', mikaNote, 2100, 10);
zap('kenji', 'sofia', sofiaCafe, 5000, 250);
zap('mika', 'aiko', pixel, 1000, 180);
zap('lena', 'kenji', guide, 210, 300);

// Private messages (NIP-17), sealed and gift-wrapped like real ones.
const dm = (from, to, text, min) => {
  const message = { kind: 14, content: text, created_at: ago(min), tags: [['p', pk[to]]] };
  events.push(nip59.wrapEvent(message, sk[from], pk[to]), nip59.wrapEvent(message, sk[from], pk[from]));
};
dm('lena', 'mika', 'Here is the ridge path 🗺️ Start at the little chapel, keep left at the fork, and bring a jacket. It is windy up there.', 30);
dm('mika', 'lena', 'Thank you! Going on Saturday.', 25);
dm('sofia', 'mika', 'Your Bolt Card is ready, pick it up whenever you like ⚡', 9);
dm('jules', 'mika', 'Hi! Are you coming to the Nostr meetup on Thursday? We have pizza.', 4);

writeFileSync(process.argv[2], JSON.stringify(events));
console.log(JSON.stringify({ events: events.length, mika: { pubkey: pk.mika, secret: Buffer.from(sk.mika).toString('hex') }, lena: pk.lena, ruth: pk.ruth, article: naddr }));
