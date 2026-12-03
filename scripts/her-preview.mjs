#!/usr/bin/env node
// A throwaway preview of the Her page (Oracle front door step 2), apart from the live Oracle: it serves public/ and the
// /self routes on 127.0.0.1:8791 (or PORT) from a temporary self in the OS temp folder, filled with made-up demo
// changes, behind a random token printed below. Nothing touches data/oracle-self, .env or port 8787.
//   node scripts/her-preview.mjs        then open the printed address
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openSelf } from '../server/oracle-self.js';
import { handleSelf } from '../server/oracle-self-http.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8791);
if (PORT === 8787) { console.error('Not on 8787: that is the live Oracle.'); process.exit(1); }
const TOKEN = crypto.randomBytes(18).toString('base64url');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'her-preview-'));

// Demo history, spread over the last three days (all made up).
let t = Date.now() - 3 * 864e5;
const now = () => new Date(t);
const self = openSelf({ dir, now });
const step = (h) => { t += h * 3600e3; };
step(2); self.setTrait('warmth', 0.8, { by: 'oracle', why: 'Neo thanked me twice for the gentler wake-up' });
step(1); self.addPersonNote('horace', 'threads', 'Wants the porch light idea checked before Friday', { by: 'oracle' });
step(5); self.addJournal({ who: 'horace', text: 'Shipped the Cameras card together; he was pleased', importance: 7 });
step(14); self.setTrait('verbosity', 0.25, { by: 'oracle', why: 'He asked for the short version three times' });
step(1); self.addPersonNote('taylor', 'howWeTalk', 'Likes the traffic first, then the weather', { by: 'oracle' });
step(3); self.setTrait('playfulness', 0.5, { by: 'horace', why: 'Horace moved the slider on the Her page' });
step(2); self.addJournal({ who: 'household', text: 'First cold morning; the dogs stayed in by the heater', importance: 3 });
step(20); self.setTrait('teasing', 0.3, { by: 'oracle', why: 'He laughed at the gentle ribbing about the coffee count' });
step(1); self.setRapport('taylor', 0.55, { by: 'oracle', why: 'Easy talk on the morning drive' });
t = Date.now() - 25 * 60e3; self.nudgeMood({ p: 0.25, a: 0.2, d: 0.05 }, { why: 'Neo laughed at the roof story' });
t = NaN; // from here on, real time
const live = openSelf({ dir });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};
const json = (res, status, body) => res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
async function readJson(req, limit = 20000) {
  let b = ''; for await (const c of req) { b += c; if (b.length > limit) throw Object.assign(new Error('too long'), { status: 413 }); }
  try { return JSON.parse(b || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
}
const authOk = (req) => String(req.headers.authorization || '') === `Bearer ${TOKEN}`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/self/')) { handleSelf(req, res, url, { self: live, authOk, json, readJson }).catch((e) => json(res, 500, { error: e.message })); return; }
  const rel = url.pathname === '/' ? '/her.html' : decodeURIComponent(url.pathname);
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; }
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Her page preview (demo data in ${dir}):\n  http://127.0.0.1:${PORT}/her.html#token=${TOKEN}`);
});
