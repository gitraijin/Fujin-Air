// Screenshot demo (scripts/demo/README.md): a small in-memory Nostr relay on
// :7447, the media on :8199 and the web build (with SPA fallback) on :8098.
// Usage: node server.mjs <events.json> <media-dir> <web-dir>
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import ws from 'ws';

// ws 7 (from React Native's tree) has Server; newer versions WebSocketServer.
const WebSocketServer = ws.WebSocketServer ?? ws.Server;

const [eventsFile, mediaDir, webDir] = process.argv.slice(2);
const events = JSON.parse(readFileSync(eventsFile, 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

const replaceable = (k) => k === 0 || k === 3 || (k >= 10000 && k < 20000) || (k >= 30000 && k < 40000);
function store(e) {
  if (replaceable(e.kind)) {
    const d = e.tags.find((t) => t[0] === 'd')?.[1] ?? '';
    const i = events.findIndex((x) => x.kind === e.kind && x.pubkey === e.pubkey && (e.kind < 30000 || (x.tags.find((t) => t[0] === 'd')?.[1] ?? '') === d));
    if (i >= 0) {
      if (events[i].created_at > e.created_at) return;
      events.splice(i, 1);
    }
  }
  if (!events.some((x) => x.id === e.id)) events.push(e);
}

function matches(f, e) {
  if (f.ids && !f.ids.includes(e.id)) return false;
  if (f.authors && !f.authors.includes(e.pubkey)) return false;
  if (f.kinds && !f.kinds.includes(e.kind)) return false;
  if (f.since && e.created_at < f.since) return false;
  if (f.until && e.created_at > f.until) return false;
  for (const [k, v] of Object.entries(f)) {
    if (k[0] === '#' && !e.tags.some((t) => t[0] === k.slice(1) && v.includes(t[1]))) return false;
  }
  if (f.search && !e.content.toLowerCase().includes(String(f.search).toLowerCase())) return false;
  return true;
}

const subs = new Set();
const wss = new WebSocketServer({ port: 7447 });
wss.on('connection', (socket) => {
  const mine = new Map();
  socket.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m[0] === 'REQ') {
      const [, id, ...filters] = m;
      mine.set(id, filters);
      const seen = new Set();
      for (const f of filters) {
        const hits = events.filter((e) => matches(f, e)).sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 500);
        for (const e of hits) if (!seen.has(e.id)) (seen.add(e.id), socket.send(JSON.stringify(['EVENT', id, e])));
      }
      socket.send(JSON.stringify(['EOSE', id]));
    } else if (m[0] === 'CLOSE') {
      mine.delete(m[1]);
    } else if (m[0] === 'EVENT') {
      store(m[1]);
      socket.send(JSON.stringify(['OK', m[1].id, true, '']));
      for (const s of subs) s(m[1]);
    } else if (m[0] === 'COUNT') {
      const [, id, ...filters] = m;
      socket.send(JSON.stringify(['COUNT', id, { count: events.filter((e) => filters.some((f) => matches(f, e))).length }]));
    }
  });
  const live = (e) => {
    for (const [id, filters] of mine) if (filters.some((f) => matches(f, e))) socket.send(JSON.stringify(['EVENT', id, e]));
  };
  subs.add(live);
  socket.on('close', () => subs.delete(live));
});

function serve(dir, port, spa) {
  createServer((req, res) => {
    let path = decodeURIComponent(req.url.split('?')[0]);
    let file = join(dir, path);
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (!spa) return res.writeHead(404).end();
      file = join(dir, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
    res.end(readFileSync(file));
  }).listen(port, '127.0.0.1');
}
serve(mediaDir, 8199, false);
serve(webDir, 8098, true);
console.log(`demo relay ws://127.0.0.1:7447 (${events.length} events), media :8199, web :8098`);
