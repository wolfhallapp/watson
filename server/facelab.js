// Face lab: Oracle front door, step 1 (Horace approved 12/3/2026, "11. A").
// A test bench, on its own port so the live Oracle never restarts. It proves the voice and face pipeline:
//   Claude (Sonnet, streamed) -> phrase chunker -> her B2 voice, phrase by phrase -> word timings (Whisper)
//   -> the browser, where a 3D head (TalkingHead.js, MIT) lip-syncs each phrase and shows her mood.
// Every step is timed, so the page can show where the seconds go. Nothing here writes outside data/facelab.
//
// Start (WSL):  node server/facelab.js      then open http://localhost:8790/facelab.html#k=<WATSON_TOKEN>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { config, ROOT, DATA_DIR } from './config.js';
import { createFaceBridge, createFaceKeeper } from './face-bridge.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.FACELAB_PORT || 8790);
const LAB = path.join(DATA_DIR, 'facelab');
const CLIPS = path.join(LAB, 'clips');
const AVATARS = path.join(LAB, 'avatars');
const LOG = path.join(LAB, 'timings.jsonl');
const REF = path.join(DATA_DIR, 'voices', 'ref', 'oracle.wav');
const TTS_PY = path.join(os.homedir(), 'tts', '.venv', 'bin', 'python');
const QWEN_PY = path.join(os.homedir(), 'qwentts', '.venv', 'bin', 'python');
fs.mkdirSync(CLIPS, { recursive: true });

// ── Long-lived Python helpers (one JSON line in, one JSON line out; the model loads once) ──
function startProc(python, script) {
  const child = spawn(python, [script], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = [];
  let ready, fail;
  const readyP = new Promise((res, rej) => { ready = res; fail = rej; });
  let errTail = '';
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.ready) return ready(m);
    if (typeof m.ok !== 'boolean') return;
    const w = waiting.shift(); if (w) w(m);
  });
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  child.on('exit', (code) => {
    fail(new Error(`${path.basename(script)} exited ${code}: ${errTail.split('\n').filter(Boolean).slice(-2).join(' | ')}`));
    while (waiting.length) waiting.shift()({ ok: false, error: 'stopped' });
    proc.dead = true;
  });
  const proc = {
    ready: readyP, dead: false,
    call(req) { return new Promise((res) => { waiting.push(res); child.stdin.write(JSON.stringify(req) + '\n'); }); },
    stop() { try { child.kill(); } catch { /* */ } },
  };
  return proc;
}

// Voices for the ear test. Only one is loaded at a time (graphics memory: today's Chatterbox ~3-4 GB,
// Turbo ~2.3 GB, the Qwen3 clone ~6 GB), so switching unloads the last one.
// Horace picked Turbo by ear on 12/3 ("Turbo, start step 2"): it is her default voice; the others stay to compare.
export const DEFAULT_ENGINE = 'turbo';
export const ENGINES = {
  cb: { label: "Today's voice (Chatterbox, B2 clip)", make: [0.4, 0.2], python: TTS_PY, script: path.join(HERE, 'cookvoice_serve.py'),
    req: (text, mood) => ({ text, voice: REF, exaggeration: MOOD[mood]?.ex ?? 0.5, cfg: 0.4 }) },
  turbo: { label: 'Chatterbox Turbo (B2 clip)', make: [0.3, 0.07], python: TTS_PY, script: path.join(HERE, 'facelab_turbo_serve.py'),
    req: (text, mood) => ({ text: (MOOD[mood]?.turboTag || '') + text, voice: REF }) },
  qwen: { label: 'Qwen3 clone (B2 clip)', make: [1.0, 0.35], python: QWEN_PY, script: path.join(HERE, 'qwenclone_serve.py'),
    req: (text) => ({ text, voice: REF, ref_text: refText() }) },
};
// Mood tags she may start a sentence with. face = TalkingHead mood; ex = Chatterbox exaggeration.
export const MOOD = {
  warm: { face: 'happy', ex: 0.5 }, amused: { face: 'happy', ex: 0.65, turboTag: '[chuckle] ' }, serious: { face: 'neutral', ex: 0.4 },
  concerned: { face: 'sad', ex: 0.45 }, whisper: { face: 'neutral', ex: 0.35 }, delighted: { face: 'happy', ex: 0.75, turboTag: '[laugh] ' },
};
let engineKey = null, engine = null;
async function useEngine(key) {
  if (!ENGINES[key]) key = DEFAULT_ENGINE;
  if (engineKey === key && engine && !engine.dead) { await engine.ready; return engine; }
  if (engine) engine.stop();
  engineKey = key;
  const e = engine = startProc(ENGINES[key].python, ENGINES[key].script);
  // One throwaway line right after loading: the first real line used to pay ~1-2 s of warm-up (measured 12/3).
  e.ready = e.ready.then(() => e.call({ ...ENGINES[key].req('Mm, all right.', 'warm'), out: path.join(LAB, 'warmup.wav') })).then(() => e);
  await e.ready;
  return engine;
}
let aligner = null;
async function useAligner() {
  if (!aligner || aligner.dead) {
    const a = aligner = startProc(TTS_PY, path.join(HERE, 'facelab_align.py'));
    // Same for the aligner: its first clip took 1.2-1.3 s, later ones ~20 ms.
    a.ready = a.ready.then(() => a.call({ wav: REF, text: refText() || 'warm up' })).then(() => a);
  }
  await aligner.ready;
  return aligner;
}
// What the reference clip says (the Qwen clone wants it). Heard once by Whisper and cached.
let refTextCache = null;
const REF_TXT = path.join(LAB, 'oracle.ref.txt');
function refText() { return refTextCache ?? (refTextCache = fs.existsSync(REF_TXT) ? fs.readFileSync(REF_TXT, 'utf8').trim() : ''); }
async function ensureRefText() {
  if (refText()) return;
  const r = await (await useAligner()).call({ wav: REF, text: '' });
  if (r.ok && r.heard) { fs.writeFileSync(REF_TXT, r.heard.trim()); refTextCache = r.heard.trim(); }
}

// ── Phrase chunker: speak as soon as a phrase is worth saying, and never run dry ──
// A sentence end always cuts. A comma/semicolon/dash cuts once the phrase has enough words (3 for the very first,
// 7 after) and three words follow it. On top of that, a phrase may be no longer than the voice can make while the
// audio already queued is still playing: measured 12/3, a 2-word opener ("Well, honey,") played for 0.9 s while
// the 14-16-word phrase after it took 2.7-3.1 s to make, so she went quiet for ~2 s. The budget: ~0.33 s of speech
// a word, and each engine's make time from the 12/3 ear test (ENGINES[..].make: today's voice 0.4 s + 0.2 s a word,
// Turbo 0.3 + 0.07, Qwen 1.0 + 0.35); the first phrase is capped at 10 words
// (an 18-word opener cost 4.5 s before she spoke). Long phrases are cut at a comma, else before a joining word.
const SPEECH_S_PER_WORD = 0.33;
const JOIN = /^(and|with|but|or|so|because|that|which|while|whether|then|to|for|if|when|like|until|since|after|before)$/i;
const WEAK = /^(a|an|the|my|your|his|her|our|their|of|to|in|on|at|for|with|and|or|but|very|so|some|this|that)$/i;
export function makeChunker(onPhrase, [MAKE_S, MAKE_S_PER_WORD] = [0.4, 0.2]) {
  let buf = '', count = 0, mood = 'warm';
  let ahead = 0; // seconds of her speech queued beyond what the voice is still making
  const tagLen = (s) => (s.match(/^\s*(\[\w+\]\s*)+/) || [''])[0].length;
  const realWords = (s) => s.replace(/\[\w+\]/g, ' ').trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
  const done = (s) => (s.replace(/\[\w+\]/g, ' ').match(/\S+\s/g) || []).length; // a word counts once a space follows
  const emit = (text) => {
    let t = text.trim();
    const m = t.match(/^\[(\w+)\]\s*/);
    if (m && MOOD[m[1].toLowerCase()]) { mood = m[1].toLowerCase(); t = t.slice(m[0].length); }
    t = t.replace(/\[(\w+)\]\s*/g, (all, w) => (MOOD[w.toLowerCase()] ? '' : all)).trim();
    if (!t || !/[A-Za-z0-9]/.test(t)) return;
    const w = realWords(t);
    ahead = count === 0 ? w * SPEECH_S_PER_WORD : Math.max(0, ahead - (MAKE_S + MAKE_S_PER_WORD * w)) + w * SPEECH_S_PER_WORD;
    onPhrase({ text: t, mood, n: count++ });
  };
  const cap = () => (count === 0 ? 10 : ahead > 5 ? Infinity : Math.max(4, Math.floor((ahead - MAKE_S) / MAKE_S_PER_WORD)));
  // Cut buf[0:end] if it is over the cap: at the last comma that fits, else before a joining word, else at the cap.
  // Returns the cut index, or -1 to keep the phrase whole (a tail under three words is never split off).
  const split = (end) => {
    const c = cap();
    const span = buf.slice(0, end);
    if (realWords(span) <= c + 2) return -1;
    const off = tagLen(span);
    const ws = [...span.slice(off).matchAll(/\S+\s+/g)].map((m) => ({ i: off + m.index, w: m[0].trim() }));
    const first = count === 0 ? 3 : 2; // the opener keeps at least 4 words, later phrases at least 3
    for (let k = Math.min(c + 2, ws.length - 1) - 1; k >= first; k--) if (/[,;:—–]$/.test(ws[k].w)) return ws[k + 1].i;
    for (let k = first + 1; k <= Math.min(c, ws.length - 1); k++) if (JOIN.test(ws[k].w)) return ws[k].i;
    // No good place: cut at the cap, backing off so the phrase never ends on "a", "the", "of"...
    let k = Math.min(c, ws.length - 1);
    while (k > first + 1 && WEAK.test(ws[k - 1].w)) k--;
    return ws[k]?.i ?? -1;
  };
  return {
    push(delta) {
      buf += delta;
      for (;;) {
        const min = count === 0 ? 3 : 7;
        const sm = buf.match(/[.!?…]["')\]]?\s/);
        const sent = sm ? sm.index : -1;
        const sentEnd = sm ? sent + sm[0].trimEnd().length : -1;
        // First comma-like break with enough words before it (not just the first one: "Well, honey, ...").
        let soft = -1;
        for (const m of buf.matchAll(/[,;:—–]\s/g)) {
          if (sent >= 0 && m.index > sent) break;
          if (realWords(buf.slice(0, m.index)) >= min) { soft = m.index; break; }
        }
        let end = -1;
        // A sentence end always cuts, and swallows a soft break only a word or two before it ("green beans, honey?").
        if (sent >= 0 && (soft < 0 || realWords(buf.slice(soft + 1, sentEnd)) < 3)) end = sentEnd;
        // A soft break cuts once three words follow it, so the next phrase never starts as a one-word orphan.
        else if (soft >= 0 && done(buf.slice(soft + 1)) >= 3) end = soft + 1;
        if (end >= 0) {
          const cut = split(end);
          const at = cut > 0 ? cut : end;
          emit(buf.slice(0, at)); buf = buf.slice(at); continue;
        }
        // No break yet, but already more words than the budget allows: cut now rather than wait for one.
        if (sent < 0 && done(buf) > cap() + 2) {
          const cut = split(buf.length);
          if (cut > 0) { emit(buf.slice(0, cut)); buf = buf.slice(cut); continue; }
        }
        break;
      }
    },
    end() { if (buf.trim()) emit(buf); buf = ''; },
  };
}

// ── Her talk persona for the lab: today's Oracle seed (Horace 12/3, "3. A"), short and spoken ──
const PERSONA = `You are the Oracle, Horace's household companion. You speak as a calm, warm, knowing older woman with
a little old-Southern warmth ("honey", "sugar" now and then, never every line). Everything you write is spoken aloud.
- Answer in one to four short, natural sentences. No markdown, lists, code, URLs or emoji.
- Begin each sentence with one mood tag that fits how you feel saying it: [warm], [amused], [serious], [concerned],
  [whisper] or [delighted]. The tag is never spoken; it moves your face and voice.
- This is a test of your new voice and face. You have no tools here, so if he asks you to do something, say you'll
  handle it once you're fully awake.`;

async function* claudeStream(prompt, signal) {
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  const q = query({ prompt, options: {
    cwd: LAB, model: process.env.FACELAB_MODEL || 'claude-sonnet-5-5', effort: 'low', maxTurns: 1, tools: [],
    settingSources: [], systemPrompt: PERSONA, includePartialMessages: true, persistSession: false,
    env: { ...process.env, CLAUDE_CODE_MAX_RETRIES: '5' },
  } });
  signal?.addEventListener('abort', () => { try { q.interrupt?.(); } catch { /* */ } });
  let streamed = false;
  for await (const m of q) {
    if (m.type === 'stream_event' && m.event?.type === 'content_block_delta' && m.event.delta?.type === 'text_delta') {
      streamed = true; yield m.event.delta.text;
    } else if (m.type === 'assistant' && !streamed) {
      for (const b of m.message?.content || []) if (b.type === 'text') yield b.text;
    } else if (m.type === 'result') break;
  }
}

// ── One spoken turn: text in (from Claude or typed), timed phrases out ──
let clipN = 0;
async function speakTurn(ws, { mode, text, engine: ek }, ctl = { stop: false }) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const send = (o) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(o)); };
  const turn = crypto.randomUUID().slice(0, 8);
  ctl.turn = turn;
  const marks = { turn, mode, engine: ek, at: new Date().toISOString(), firstText: null, phrases: [] };
  send({ type: 'turn', turn, engine: ek });
  if (keeper && !keeper.voiceOk) { send({ type: 'error', message: 'memory is too tight for her voice right now (commit guard)' }); send({ type: 'done', turn, marks }); return; }
  if (mode === 'ask') face?.state('thinking'); // her presence face looks up and away while Claude thinks
  const eng = await useEngine(ek); // loaded before the clock matters for phrases (load time is reported apart)
  marks.engineReady = ms();
  const al = await useAligner();
  marks.alignerReady = ms();
  let ttsChain = Promise.resolve(), alignChain = Promise.resolve();
  const chunker = makeChunker((ph) => {
    const tPhrase = ms();
    const tts = ttsChain = ttsChain.then(async () => {
      if (ctl.stop) return null; // he asked something new: phrases not yet voiced are dropped
      const id = `${turn}-${ph.n}-${++clipN}`;
      const wav = path.join(CLIPS, `${id}.wav`);
      const s = ms();
      const r = await eng.call({ ...ENGINES[ek].req(ph.text, ph.mood), out: wav });
      return { id, wav, r, ttsStart: s, ttsMs: ms() - s };
    });
    alignChain = Promise.all([tts, alignChain]).then(async ([t]) => {
      if (!t || ctl.stop) return;
      if (!t.r.ok) { send({ type: 'error', message: `voice: ${t.r.error}` }); return; }
      const s = ms();
      const a = await al.call({ wav: t.wav, text: ph.text });
      const rec = { n: ph.n, text: ph.text, mood: ph.mood, phraseAt: tPhrase, ttsStart: t.ttsStart, ttsMs: t.ttsMs, alignMs: ms() - s, sentAt: ms(),
        dur: a.dur, matched: a.matched, words: a.words?.length };
      marks.phrases.push(rec);
      // Her presence face (OracleFace, stage 3) plays the phrase when it is up; the page then stays silent and shows
      // captions only, so her voice never plays twice.
      const onFace = !ctl.stop && !!face?.speak({ wav: t.wav, text: ph.text, mood: ph.mood, words: a.words || [], wtimes: (a.start || []).map((x) => Math.round(x * 1000)), turn, n: ph.n });
      send({ type: 'clip', faceApp: onFace, turn, n: ph.n, url: `/facelab/clip/${t.id}.wav`, text: ph.text, mood: ph.mood, face: MOOD[ph.mood]?.face || 'neutral',
        words: a.words || [], wtimes: (a.start || []).map((x) => Math.round(x * 1000)),
        wdurations: (a.start || []).map((x, i) => Math.round((a.end[i] - x) * 1000)), timing: rec });
    });
  }, ENGINES[ek].make);
  try {
    if (mode === 'ask') {
      for await (const d of claudeStream(text)) {
        if (marks.firstText == null) { marks.firstText = ms(); send({ type: 'mark', what: 'firstText', ms: marks.firstText }); }
        chunker.push(d);
        if (ctl.stop) break; // ends the Claude stream too
      }
    } else { marks.firstText = ms(); chunker.push(text + ' '); }
    chunker.end();
    await alignChain;
  } catch (e) { send({ type: 'error', message: e.message }); }
  if (ctl.stop) marks.cancelled = true;
  marks.done = ms();
  if (!marks.phrases.length) face?.state('idle'); // nothing to say after all: stop looking away
  fs.appendFileSync(LOG, JSON.stringify(marks) + '\n');
  send({ type: 'done', turn, marks });
}

// ── HTTP + WebSocket, loopback only, same token as the Oracle ──
// The lab also has its own key (data/facelab/lab.key, made on first start), which opens only this test bench,
// never the Oracle, so a lab link can be shared with a test browser without the Oracle's master token.
const LAB_KEY_FILE = path.join(LAB, 'lab.key');
if (!fs.existsSync(LAB_KEY_FILE)) fs.writeFileSync(LAB_KEY_FILE, crypto.randomBytes(18).toString('base64url'), { mode: 0o600 });
const LAB_KEY = fs.readFileSync(LAB_KEY_FILE, 'utf8').trim();
const same = (t, k) => { const a = Buffer.from(String(t || '')), b = Buffer.from(k || ''); return !!k && a.length === b.length && crypto.timingSafeEqual(a, b); };
const tokenOk = (t) => same(t, config.token) || same(t, LAB_KEY);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.wav': 'audio/wav', '.json': 'application/json' };
const HEAD = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; connect-src 'self' ws: blob: data: https://cdn.jsdelivr.net; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'" };
function serveFile(res, file) {
  if (!fs.existsSync(file)) { res.writeHead(404, HEAD).end('not found'); return; }
  res.writeHead(200, { ...HEAD, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/' || p === '/facelab.html') return serveFile(res, path.join(ROOT, 'public', 'facelab.html'));
  if (p === '/facelab.js') return serveFile(res, path.join(ROOT, 'public', 'facelab.js'));
  let m;
  if ((m = p.match(/^\/facelab\/avatar\/([\w-]+\.glb)$/))) return serveFile(res, path.join(AVATARS, m[1]));
  if ((m = p.match(/^\/facelab\/clip\/([\w-]+\.wav)$/))) return serveFile(res, path.join(CLIPS, m[1]));
  if (p === '/facelab/engines') { res.writeHead(200, { ...HEAD, 'Content-Type': 'application/json' }); res.end(JSON.stringify(Object.entries(ENGINES).sort(([a], [b]) => (b === DEFAULT_ENGINE) - (a === DEFAULT_ENGINE)).map(([k, e]) => ({ key: k, label: e.label })))); return; }
  res.writeHead(404, HEAD).end('not found');
});
const wss = new WebSocketServer({ noServer: true });
// ── Her presence face (front door step 4, stage 3): found and linked when OracleFace is running; FACELAB_FACE=0 turns it off ──
// Stage 4: the keeper starts and stops her (Tank turns, guards, face: full | lite); FACELAB_FACE_LAUNCH=0 = link only.
const faceLog = (...a) => console.log(new Date().toISOString().slice(11, 23), '[face]', ...a);
const keeper = process.env.FACELAB_FACE === '0' ? null : createFaceKeeper({ log: faceLog, launch: process.env.FACELAB_FACE_LAUNCH !== '0' });
const face = keeper ? createFaceBridge({ log: faceLog, allow: keeper.allow }) : null;
keeper?.attach(face);
const pages = new Set();
const toPages = (o) => { const j = JSON.stringify(o); for (const p of pages) if (p.readyState === p.OPEN) p.send(j); };
if (face) {
  face.on('up', (m) => toPages({ type: 'face', up: true, pid: m.pid }));
  face.on('down', () => toPages({ type: 'face', up: false }));
  for (const t of ['playing', 'done', 'stats', 'error']) face.on(t, (m) => toPages({ ...m, type: `face-${t}` }));
  face.on('playing', (m) => faceLog(`playing ${m.turn}/${m.n}: ${m.latMs} ms in the app, ${m.rtMs ?? '?'} ms from our send`));
  face.on('done', (m) => { if (m.cut) faceLog(`done ${m.turn}/${m.n} cut`); });
}
if (keeper) {
  // Stepping aside: the page's light face takes over the phrases she hasn't finished, right now (not at the exit).
  keeper.on('leaving', (m) => toPages({ type: 'face', up: false, leaving: true, reason: m.reason }));
  keeper.on('status', (st) => toPages({ type: 'face-status', ...st }));
  keeper.on('still', (still) => toPages({ type: 'face-still', still }));
  keeper.on('voice', (ok) => {
    if (ok) { faceLog('commit guard cleared: her voice may load again'); return; }
    faceLog('commit guard: unloading her voice'); // the next turn reloads it once commit is back under the line
    engine?.stop(); engine = null; engineKey = null;
  });
}
server.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/facelab/ws' || !tokenOk(url.searchParams.get('k'))) { sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws));
});
let busy = false; // the ear test
let live = null; // the turn she is speaking now
wss.on('connection', (ws) => {
  pages.add(ws);
  ws.on('close', () => pages.delete(ws));
  ws.send(JSON.stringify({ type: 'hello', engine: engineKey, face: !!face?.up, faceStatus: keeper?.status() || null }));
  ws.on('message', async (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'warm') { try { await useEngine(msg.engine); await useAligner(); await ensureRefText(); ws.send(JSON.stringify({ type: 'warm', engine: engineKey })); } catch (e) { ws.send(JSON.stringify({ type: 'error', message: e.message })); } return; }
    if (msg.type === 'eartest') {
      // Horace's ear test (12/3, "4. A"): the same lines in one voice, kept in data/facelab/eartest/<engine>/ with
      // how long each took and the graphics memory in use, so the voices can be compared side by side later.
      if (busy) { ws.send(JSON.stringify({ type: 'error', message: 'busy' })); return; }
      busy = true;
      try {
        const ek = ENGINES[msg.engine] ? msg.engine : DEFAULT_ENGINE;
        if (ek === 'qwen') await ensureRefText();
        const t0 = Date.now(); const eng = await useEngine(ek); const loadMs = Date.now() - t0;
        const dir = path.join(LAB, 'eartest', ek); fs.mkdirSync(dir, { recursive: true });
        const rows = [];
        for (const [i, raw0] of (msg.lines || []).slice(0, 12).entries()) {
          const mood = (String(raw0).match(/^\[(\w+)\]/) || [])[1]?.toLowerCase() || 'warm';
          const text = String(raw0).replace(/^\[\w+\]\s*/, '');
          const out = path.join(dir, `${String(i + 1).padStart(2, '0')}.wav`);
          const s = Date.now(); const r = await eng.call({ ...ENGINES[ek].req(text, mood), out });
          rows.push({ n: i + 1, text, mood, ok: r.ok, ms: Date.now() - s, error: r.error });
          ws.send(JSON.stringify({ type: 'eartest-line', engine: ek, ...rows.at(-1) }));
        }
        let vram = ''; try { vram = (await new Promise((res) => { const p = spawn('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader']); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('close', () => res(o.trim())); p.on('error', () => res('')); })); } catch { /* */ }
        const summary = { engine: ek, label: ENGINES[ek].label, at: new Date().toISOString(), loadMs, vram, rows };
        fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(summary, null, 2));
        ws.send(JSON.stringify({ type: 'eartest-done', ...summary }));
      } catch (e) { ws.send(JSON.stringify({ type: 'error', message: e.message })); }
      finally { busy = false; }
      return;
    }
    if (msg.type === 'lab-note') { faceLog('page:', String(msg.what || '').slice(0, 40), JSON.stringify(msg.data ?? {}).slice(0, 400)); return; }
    if (msg.type === 'snap') { // a still of the page's light face, for the drill's frame strip (data/facelab/snaps)
      const name = String(msg.name || 'snap').replace(/[^\w-]/g, '').slice(0, 40) || 'snap';
      const b64 = String(msg.img || '').replace(/^data:image\/jpeg;base64,/, '');
      if (b64.length > 8e6) return;
      const dir = path.join(LAB, 'snaps'); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${name}.jpg`), Buffer.from(b64, 'base64'));
      return;
    }
    if (msg.type === 'face') { // lab controls for the presence face: cut, state, mood, stats, bye, mode (full|lite), status
      if (!face) return;
      if (msg.op === 'mode') { keeper.setMode(msg.mode, 'Face Lab page'); return; }
      if (msg.op === 'status') { ws.send(JSON.stringify({ type: 'face-status', ...keeper.status() })); return; }
      if (msg.op === 'cut') face.cut(msg.turn || live?.turn || '');
      else if (msg.op === 'state') face.state(String(msg.state || 'idle'));
      else if (msg.op === 'mood') face.mood(msg);
      else if (msg.op === 'stats') face.stats();
      else if (msg.op === 'bye') face.bye(String(msg.reason || 'lab'));
      return;
    }
    if (msg.type !== 'ask' && msg.type !== 'say') return;
    if (busy) { ws.send(JSON.stringify({ type: 'error', message: 'busy with the ear test' })); return; }
    // A new question cuts her off: the turn still talking stops making phrases, then this one starts.
    if (live) { live.stop = true; face?.cut(live.turn); await live.done; }
    const ctl = live = { stop: false };
    ctl.done = (async () => {
      try { if (msg.engine === 'qwen') await ensureRefText(); await speakTurn(ws, { mode: msg.type, text: String(msg.text || '').slice(0, 1500), engine: ENGINES[msg.engine] ? msg.engine : DEFAULT_ENGINE }, ctl); }
      catch (e) { ws.send(JSON.stringify({ type: 'error', message: e.message })); }
      finally { if (live === ctl) live = null; }
    })();
    await ctl.done;
  });
});
// Old clips go after an hour.
setInterval(() => { const cut = Date.now() - 3600e3; for (const f of fs.readdirSync(CLIPS)) { const fp = path.join(CLIPS, f); try { if (fs.statSync(fp).mtimeMs < cut) fs.unlinkSync(fp); } catch { /* */ } } }, 600e3).unref();
// Stopping the lab closes her too: the Oracle side starts and stops OracleFace itself.
let stopping = false;
const stopAll = async () => {
  if (stopping) return; stopping = true;
  setTimeout(() => process.exit(0), 15000).unref();
  try { await keeper?.close({ leave: true }); } catch { /* */ }
  face?.close(); engine?.stop(); aligner?.stop(); process.exit(0);
};
process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  // Another lab already has the port: leave at once, without closing her face app (it belongs to that lab).
  server.on('error', (e) => { console.error(`Face lab: port ${PORT} ${e.code === 'EADDRINUSE' ? 'is taken by another Face Lab' : e.message}; exiting`); process.exit(3); });
  server.listen(PORT, '127.0.0.1', () => console.log(`Face lab on http://localhost:${PORT}/facelab.html (token required)`));
}
