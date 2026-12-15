// The Oracle server: serves the voice web app and relays it to the agent over a
// token-protected WebSocket. Listens on 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { installCrashGuard } from './crash-guard.js';
import { DATA_DIR, ROOT, config } from './config.js';
import { WatsonAgent, NIGHT, ROUTINE, APP_WALK, helperWatch } from './agent.js';
import { answerApproval, onApprovalEvent, pendingApprovals } from './approvals.js';
import { isPcRequest } from './devices.js';
import { recordUtterance } from './utterances.js';
import { startReminderLoop } from './tools.js';
import { history, reminders, state, screens, SCREEN_LIMIT } from './store.js';
import { desk, screenId, MOCK_HEADERS } from './desk.js';
import { listVoices, synthesize, ttsEnabled, KOKORO_VOICES, synthesizeKokoro, warmKokoro, DESIGNED_VOICES, synthesizeDesigned } from './tts.js';
import { windowsNotify } from './notify.js';
import { startRoutines, nightPace } from './routines.js';
import { ARCHITECT, construct, noteScreenEdit } from './architect.js';
import { workerGet, workerPostMorning } from './knowledge.js';
import { TRINITY } from './trinity.js';
import { MORPHEUS, startPhotoWatcher } from './morpheus.js';
import * as journalPrompt from './journal-prompt.js';
import { KEYMASTER } from './keymaster.js';
import { MEROVINGIAN } from './merovingian.js';
import { PERSEPHONE, PERSEPHONE_ROUTINE, startPersephoneBooks, screenAction as casinoAction, screenState as casinoState, noteScreenEdit as noteCasinoEdit } from './persephone.js';
import { hubState, logMessage, tickerExtras, funMoneyOver } from './hub.js';
import * as sandbox from './sandbox.js';
import { readUsageReport, hasUsageReminder } from './usage.js';
import { readSpeedReport } from './speed.js';
import { startWorkshopHelper } from './workshop.js';
import { startLine } from './line.js';
import { busyLanes } from './inflight.js';
import { startNightBoard } from './nightboard.js';
import { startCookVoice } from './cookvoice.js';
import { commercialFile, spaceImage, slideFile, photoFile } from './tv.js';
import { createTvRoom } from './tv-room.js';

installCrashGuard(); // log a crash's real error (the voices' phonemizer used to hide it behind exit 7)
import { startUptimeWatch } from './uptime.js';
import { startHeartbeat } from './heartbeat.js';
import { startNotionBackup } from './notion-backup.js';
import { snapshotFile, startBlinkPrune } from './blink.js';
import { blinkLive } from './blink-live.js';
import { startCameraCard } from './camera-card.js';
import { defaultSelf, CoreError } from './oracle-self.js';
import { handleSelf } from './oracle-self-http.js';
import { createFaceLink } from './face-link.js';
import { wallState } from './wall.js';
import { LiveLine } from './live-line.js';
import { makeTicker } from './ticker.js';
import { nightPanel } from './night-list.js';
import { houseWeather } from './weather.js';
import { getCrewDir } from './crew.js';
import { handleCrewBoard } from './crew-board.js';
import { handleBooth } from './voice-booth.js';
import { notepad } from './notepad.js';
import { ideas } from './ideas.js';
import { dndTable, isDndRelay } from './dnd-table.js';

// Her self (Oracle front door step 2): data/oracle-self, git-ignored. A core that changed without Horace's re-sign, or a
// folder git doesn't ignore, stops the Oracle here, before anything starts.
let herSelf;
try { herSelf = await defaultSelf(); }
catch (e) {
  console.error(`
  The Oracle will not start: ${e.message}
`);
  if (e instanceof CoreError) process.exit(78);
  throw e;
}

const PUBLIC = path.join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'microphone=(self)',
};
const TV_FRAMEABLE_HEADERS = { ...SECURITY_HEADERS,
  'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'") };

const json = (res, status, body) => res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));

// ElevenLabs speech: GET /tts/voices and POST /tts { text, voice, speed } -> audio/mpeg.
async function handleTts(req, res, url) {
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const ip = clientIp(req);
  if (lockedOut(ip) || !tokenOk(auth)) { noteFailure(ip, 'speech request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
  if (req.method === 'GET' && url.pathname === '/tts/voices') {
    // Kokoro voices are always on (they run on this PC); ElevenLabs voices only with a key.
    if (!ttsEnabled()) { json(res, 200, { enabled: true, defaultVoice: config.tts.voiceId, voices: [], kokoro: KOKORO_VOICES, designed: DESIGNED_VOICES }); return; }
    try { json(res, 200, { enabled: true, defaultVoice: config.tts.voiceId, voices: await listVoices(), kokoro: KOKORO_VOICES, designed: DESIGNED_VOICES }); }
    catch (e) { json(res, 200, { enabled: true, defaultVoice: config.tts.voiceId, voices: [], kokoro: KOKORO_VOICES, designed: DESIGNED_VOICES, error: e.message }); }
    return;
  }
  if (req.method !== 'POST' || url.pathname !== '/tts') { json(res, 404, { error: 'not found' }); return; }
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 8192) { json(res, 413, { error: 'too long' }); return; } }
  let msg;
  try { msg = JSON.parse(body); } catch { json(res, 400, { error: 'bad json' }); return; }
  const text = String(msg.text || '').trim().slice(0, 1000);
  if (!text) { json(res, 400, { error: 'no text' }); return; }
  try {
    const v = String(msg.voice || '');
    // A designed voice that fails (its GPU reader crashed, 12/12) falls back to her Kokoro voice instead of going silent.
    const r = v.startsWith('dv:') ? await synthesizeDesigned(text, v.slice(3), msg.speed).then((d) => (d.ok ? d : synthesizeKokoro(text, 'af_sarah~0.86', msg.speed)))
      : v.startsWith('kk:') ? await synthesizeKokoro(text, v.slice(3), msg.speed) : await synthesize(text, v.replace(/^el:/, ''), msg.speed);
    if (!r.ok) { console.warn('  TTS:', r.error); json(res, r.status, { error: r.error }); return; }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': r.type || 'audio/mpeg', 'Cache-Control': 'no-store' }).end(r.audio);
  } catch (e) {
    console.warn('  TTS:', e.message);
    json(res, 502, { error: e.message });
  }
}

// The Construct Hub (2026-10-29): GET /hub/state, GET /hub/ticker, POST /hub/log { text }. Same token as speech.
async function handleHub(req, res, url) {
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const ip = clientIp(req);
  if (lockedOut(ip) || !tokenOk(auth)) { noteFailure(ip, 'hub request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
  if (req.method === 'GET' && url.pathname === '/hub/state') { json(res, 200, hubState({ funMoneyOver: funMoneyOver() })); return; }
  if (req.method === 'GET' && url.pathname === '/hub/ticker') {
    const s = hubState(); const extra = await tickerExtras();
    const r = reminders.all().filter((x) => !x.fired).sort((a, b) => String(a.due).localeCompare(String(b.due)))[0];
    json(res, 200, { ...extra, reminder: r ? { text: r.text, due: r.due } : null, line: s.line }); return;
  }
  if (req.method === 'POST' && url.pathname === '/hub/log') {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4000) { json(res, 413, { error: 'too long' }); return; } }
    let msg; try { msg = JSON.parse(body); } catch { json(res, 400, { error: 'bad json' }); return; }
    const text = String(msg.text || '').trim().slice(0, 1000);
    if (!text) { json(res, 400, { error: 'no text' }); return; }
    json(res, 200, logMessage(text, { quest: typeof msg.quest === 'string' ? msg.quest.slice(0, 20) : null, funMoneyOver: funMoneyOver() })); return;
  }
  json(res, 404, { error: 'not found' });
}

// The Usage page (Night Shift 2026-11-06): GET /usage/report?days=N sums data/usage-log.jsonl. Same token as speech.
function handleUsage(req, res, url) {
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const ip = clientIp(req);
  if (lockedOut(ip) || !tokenOk(auth)) { noteFailure(ip, 'usage request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
  if (req.method !== 'GET') { json(res, 404, { error: 'not found' }); return; }
  const days = Math.min(60, Math.max(1, parseInt(url.searchParams.get('days'), 10) || 14));
  // 12/15: plus the Speed card (first words, last 7 days, from data/latency-log.jsonl).
  json(res, 200, { ...readUsageReport({ days }), speed: readSpeedReport({ days: 7 }) });
}

// The Budget Construct (2026-11-05): a what-if sandbox. GET /sandbox/live (read-only /spend-today),
// GET/POST /sandbox/scenario, POST /sandbox/snapshot, POST /sandbox/ask (a question for the Oracle),
// GET /sandbox/replies?since=ISO (her answers since then). Same token as speech. Never writes to Notion.
async function readJson(req, limit = 200000) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw Object.assign(new Error('too long'), { status: 413 }); }
  try { return JSON.parse(body || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
}
async function handleSandbox(req, res, url) {
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const ip = clientIp(req);
  if (lockedOut(ip) || !tokenOk(auth)) { noteFailure(ip, 'sandbox request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
  const p = url.pathname;
  if (req.method === 'GET' && p === '/sandbox/live') { json(res, 200, await sandbox.liveData({ fresh: url.searchParams.get('fresh') === '1' })); return; }
  if (req.method === 'GET' && p === '/sandbox/scenario') { const s = sandbox.load(); json(res, 200, { tweaks: s.tweaks, updated: s.updated, snapshots: s.snapshots }); return; }
  if (req.method === 'POST' && p === '/sandbox/scenario') { json(res, 200, sandbox.saveScenario(await readJson(req))); return; }
  if (req.method === 'POST' && p === '/sandbox/snapshot') { const b = await readJson(req, 4000); json(res, 200, { snapshots: sandbox.snapshot(b.action, b.name) }); return; }
  if (req.method === 'POST' && p === '/sandbox/ask') {
    const b = await readJson(req, 8000);
    const q = String(b.question || '').trim().slice(0, 2000);
    if (!q) { json(res, 400, { error: 'no question' }); return; }
    if (b.summary || b.tweaks) sandbox.saveScenario({ tweaks: b.tweaks || sandbox.load().tweaks, summary: b.summary });
    agent.ask(`[Asked from the Budget Construct page; answer briefly, his screen shows the sandbox. Read ${sandbox.FILE} for the full scenario if you need it.] ${q}`, 'sandbox');
    json(res, 200, { ok: true, at: new Date().toISOString() }); return;
  }
  if (req.method === 'GET' && p === '/sandbox/replies') {
    const since = url.searchParams.get('since') || '';
    const msgs = agent.history.recent(30).filter((m) => m.role === 'watson' && String(m.at) > since).map((m) => ({ at: m.at, text: m.text }));
    json(res, 200, { replies: msgs, busy: !!agent.busy }); return;
  }
  json(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/sandbox/')) { handleSandbox(req, res, url).catch((e) => json(res, e.status || 500, { error: e.message })); return; }
  if (url.pathname === '/usage/report') { handleUsage(req, res, url); return; }
  // The Voice Booth (12/6): record a voice script line by line (server/voice-booth.js). His token only.
  if (url.pathname.startsWith('/booth/')) {
    const ip = clientIp(req);
    const authOk = (r) => { const ok = !lockedOut(ip) && tokenOk(String(r.headers.authorization || '').replace(/^Bearer\s+/i, '')); if (!ok) noteFailure(ip, 'voice booth request with a bad token'); return ok; };
    const urlTokenOk = (t) => { const ok = !lockedOut(ip) && tokenOk(t); if (!ok) noteFailure(ip, 'voice booth audio with a bad token'); return ok; };
    handleBooth(req, res, url, { authOk, tokenOk: urlTokenOk, json, readJson, headers: SECURITY_HEADERS })
      .catch((e) => { if (!res.headersSent) json(res, e.status || 500, { error: e.message }); else res.destroy(); });
    return;
  }
  if (url.pathname.startsWith('/self/')) {
    const ip = clientIp(req);
    const authOk = (r) => { const ok = !lockedOut(ip) && tokenOk(String(r.headers.authorization || '').replace(/^Bearer\s+/i, '')); if (!ok) noteFailure(ip, 'her-self request with a bad token'); return ok; };
    handleSelf(req, res, url, { self: herSelf, authOk, json, readJson }).catch((e) => json(res, e.status || 500, { error: e.message }));
    return;
  }
  // The TV control room (12/4): /tvroom/* on his Oracle screen (public/tvroom.html). His token only; writes need it in
  // the Authorization header, and the TV-only token is refused (server/tv-room.js).
  if (url.pathname.startsWith('/tvroom/')) {
    const ip = clientIp(req);
    const whoIs = (t) => (lockedOut(ip) ? null : tokenOk(t) ? 'horace' : tvTokenOk(t) ? 'tv' : null);
    tvRoom.handle(req, res, url, { whoIs, refuse: (why) => noteFailure(ip, why), json, readJson, headers: SECURITY_HEADERS })
      .catch((e) => { if (!res.headersSent) json(res, e.status || 500, { error: e.message }); else res.destroy(); });
    return;
  }
  if (url.pathname === '/tv/state') {
    const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const ip = clientIp(req);
    if (lockedOut(ip) || !tvReadOk(auth)) { noteFailure(ip, 'tv request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    tvRoom.notePosition(url); // where the TV is in its deck, for the control room's "Coming up next"
    tvRoom.stateForTv().then((s) => json(res, 200, s), (e) => json(res, 500, { error: e.message }));
    return;
  }
  // 20 seconds of live outdoor video on the TV: /tv/live.ts?t=<token> (server/blink-live.js picks the camera).
  if (url.pathname === '/tv/live.ts') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tvReadOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'tv live video with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    if (req.method !== 'GET') { res.writeHead(405, SECURITY_HEADERS).end(); return; }
    blinkLive.stream(res, SECURITY_HEADERS);
    return;
  }
  // The TV's space picture (NASA's picture of the day, fetched by this PC): /tv/space.img?t=<token>.
  if (url.pathname === '/tv/space.img') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tvReadOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'tv image with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    spaceImage().then((im) => { if (!im) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; } res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': im.type, 'Cache-Control': 'private, max-age=3600' }).end(im.buf); },
      () => res.writeHead(502, SECURITY_HEADERS).end('unavailable'));
    return;
  }
  // The family slides on the TV: /tv/slide/<name>.png?t=<token>, approved ones only (data/commercials/tv-slides.json).
  // Family photos the same way: /tv/photo/<name>.jpg?t=<token>, only files in data/commercials/tv-photos.
  const tvs = url.pathname.match(/^\/tv\/(slide|photo)\/([a-z0-9-]+)\.(png|jpg)$/);
  if (tvs) {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tvReadOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'tv image with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    const isSlide = tvs[1] === 'slide';
    // 12/4: only what may air (switched on in the control room, and OK'd if it's new).
    const f = !tvRoom.airable(`${tvs[1]}:${tvs[2]}`) ? null : isSlide ? (tvs[3] === 'png' ? slideFile(tvs[2]) : null) : (tvs[3] === 'jpg' ? photoFile(tvs[2]) : null);
    if (!f) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': isSlide ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  // The TV's commercials: /tv/media/<name>.mp4?t=<token> (a <video> can't send a header, so the token rides the URL).
  const tvm = url.pathname.match(/^\/tv\/media\/([a-z0-9-]+)\.mp4$/);
  if (tvm) {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tvReadOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'tv media with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    const f = tvRoom.airable(`commercial:${tvm[1]}`) ? commercialFile(tvm[1]) : null;
    if (!f) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; }
    const size = fs.statSync(f).size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { ...SECURITY_HEADERS, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(f, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': size });
      fs.createReadStream(f).pipe(res);
    }
    return;
  }
  // Blink pictures for his Oracle screen: /blink/snap/<name>.jpg?t=<token> (an <img> can't send a header). Never cached.
  const bsnap = url.pathname.match(/^\/blink\/snap\/([a-z0-9-]+\.jpg)$/);
  if (bsnap) {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'blink picture with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    const f = snapshotFile(bsnap[1]);
    if (!f) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  // Her desk (12/3): the full log, GET /desk/log?q=&before=&limit= (Bearer token), and her mockups,
  // /desk/mock/<id>?t=<token> (a frame can't send a header), served alone under their own strict policy.
  if (url.pathname === '/desk/log') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) { noteFailure(ip, 'log request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    json(res, 200, desk.log({ q: url.searchParams.get('q') || '', before: url.searchParams.get('before') || '', limit: url.searchParams.get('limit') }));
    return;
  }
  // Her status wall (12/3, 2C): GET /desk/wall (Bearer token), read-only.
  if (url.pathname === '/desk/wall') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) { noteFailure(ip, 'wall request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    wallState({ crewDir: getCrewDir(), reminders: reminders.all(), busy: !!agent.busy, approvals: pendingApprovals(), live: live.snapshot({ waiting: liveWaiting() }), helpers: helperWatch.snapshot() })
      .then((w) => json(res, 200, w), (e) => json(res, 500, { error: e.message }));
    return;
  }
  // The news ticker along the bottom of her page (12/12): GET /desk/ticker (Bearer token), read-only, cached (server/ticker.js).
  if (url.pathname === '/desk/ticker') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) { noteFailure(ip, 'ticker request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    ticker.get().then((t) => json(res, 200, t), (e) => json(res, 500, { error: e.message }));
    return;
  }
  // The Night Shift panel, top of her left column (12/12): GET /desk/night (Bearer token), read-only (server/night-list.js).
  if (url.pathname === '/desk/night') {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) { noteFailure(ip, 'night panel request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    try { json(res, 200, nightPanel({ dataDir: DATA_DIR, window: () => nightPace()?.window || { start: 21 * 60 + 15, end: 6 * 60 } })); }
    catch (e) { json(res, 500, { error: e.message }); }
    return;
  }
  // The full Crew Board (12/3, Horace's yes): GET /crew/board (Bearer token), read-only replay of crew\board-outbox.jsonl.
  if (url.pathname === '/crew/board') {
    const ip = clientIp(req);
    const authOk = (r) => { const ok = !lockedOut(ip) && tokenOk(String(r.headers.authorization || '').replace(/^Bearer\s+/i, '')); if (!ok) noteFailure(ip, 'crew board request with a bad token'); return ok; };
    handleCrewBoard(req, res, url, { authOk, json, crewDir: getCrewDir() });
    return;
  }
  const dmock = url.pathname.match(/^\/desk\/mock\/(d[a-z0-9]{6,24})$/);
  if (dmock) {
    const ip = clientIp(req);
    if (lockedOut(ip) || !tokenOk(url.searchParams.get('t') || '')) { noteFailure(ip, 'mockup with a bad token'); res.writeHead(401, SECURITY_HEADERS).end('bad token'); return; }
    const item = channels.oracle.screens.find((s) => screenId(s) === dmock[1] && s.format === 'html');
    if (!item) { res.writeHead(404, SECURITY_HEADERS).end('Not found'); return; }
    res.writeHead(200, MOCK_HEADERS).end(String(item.content || ''));
    return;
  }
  if (url.pathname.startsWith('/hub/')) { handleHub(req, res, url).catch((e) => json(res, 500, { error: e.message })); return; }
  if (url.pathname === '/tts' || url.pathname.startsWith('/tts/')) { handleTts(req, res, url).catch(() => res.destroy()); return; }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, SECURITY_HEADERS).end('Not found');
    return;
  }
  // The Control Room's Virtual TV frames tv.html and its Director tab frames merovingian.html (12/4), so those two pages
  // may be framed by our own pages; nothing else.
  const headers = rel === '/tv.html' || rel === '/merovingian.html' ? TV_FRAMEABLE_HEADERS : SECURITY_HEADERS; // the Director tab frames his page
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

// ── Clients: one channel per agent (the Oracle at /ws, the Architect at /ws?agent=architect) ──
const channels = {
  oracle: { key: 'oracle', clients: new Set(), screens: screens.load('oracle') }, // screens: last few show_on_screen items, replayed to new screens (saved in data/screens.json)
  architect: { key: 'architect', clients: new Set(), screens: screens.load('architect') },
  trinity: { key: 'trinity', clients: new Set(), screens: [] },
  morpheus: { key: 'morpheus', clients: new Set(), screens: [] },
  keymaster: { key: 'keymaster', clients: new Set(), screens: [] },
  persephone: { key: 'persephone', clients: new Set(), screens: screens.load('persephone') },
  merovingian: { key: 'merovingian', clients: new Set(), screens: [] },
};
function broadcastTo(ch, event) {
  // Her desk (12/3): she clears her own item (desk_handled tool), or Horace marks one handled on the page.
  if (event.type === 'desk_handle') {
    const id = String(event.id || '');
    const left = desk.handle(ch.screens, id, { how: event.how, by: event.by || 'oracle' });
    if (!left) return;
    ch.screens.splice(0, ch.screens.length, ...left);
    screens.save(ch.key, ch.screens);
    event = { type: 'desk_done', id, by: event.by || 'oracle' };
  }
  if (event.type === 'screen') {
    if (!event.id) event.id = 'd' + crypto.randomBytes(6).toString('hex');
    ch.screens.push(event);
    if (ch.screens.length > SCREEN_LIMIT) ch.screens.shift();
    screens.save(ch.key, ch.screens);
  }
  const data = JSON.stringify(event);
  for (const ws of ch.clients) if (ws.readyState === ws.OPEN) ws.send(data);
}
const allClients = () => Object.values(channels).reduce((n, ch) => n + ch.clients.size, 0);
const otherOf = (key) => (key === 'oracle' ? 'architect' : 'oracle');

// Each agent's page also hears, in short, what the other is doing: "working" and "has a reply", so
// Horace knows to switch back when he's on the other page. Quiet routines don't ring.
const lastSay = {}; // agent -> { at, text } of its newest reply (seeded from its history after a restart)
function lastSayOf(key) {
  if (!(key in lastSay)) {
    const h = channels[key].agent.history.recent(40).filter((m) => m.role === 'watson').pop();
    lastSay[key] = h ? { at: h.at, text: String(h.text).slice(0, 280) } : null;
  }
  return lastSay[key];
}
// The account's usage windows (five_hour, seven_day) as Claude last reported them to either agent.
// They're shared by the whole account, so both agents feed them; only the Oracle's page shows the hourglass.
let usage = state.get().usage || {};
function noteUsage(info) {
  const windows = info?.unifiedWindows
    || (info?.rateLimitType ? { [info.rateLimitType]: { utilization: info.utilization, resetsAt: info.resetsAt, status: info.status } } : {});
  const fresh = {};
  for (const [kind, w] of Object.entries(windows)) {
    if (typeof w?.utilization === 'number') fresh[kind] = { utilization: w.utilization, resetsAt: w.resetsAt ?? w.resets_at, status: w.status };
  }
  if (!Object.keys(fresh).length) return;
  usage = { ...usage, ...fresh, at: new Date().toISOString() };
  state.set({ usage });
  // Per Horace (2026-11-04): a heads-up once the week is 70% used (the Night Shift stops at 75%).
  const wk = fresh.seven_day;
  if (wk?.utilization >= 0.7 && wk.resetsAt) {
    const due = new Date(wk.resetsAt > 1e12 ? wk.resetsAt : wk.resetsAt * 1000);
    const tag = `usage:warn70:${due.toISOString()}`;
    if (due > new Date() && !hasUsageReminder(reminders.all(), 'warn70', due)) {
      const when = due.toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'long', hour: 'numeric', minute: '2-digit' });
      reminders.add({ id: crypto.randomUUID().slice(0, 8), tag, text: `Heads up: your weekly Claude allowance is ${Math.round(wk.utilization * 100)}% used. It refills ${when}. The Night Shift stops at 75%.`, due: new Date().toISOString(), created: new Date().toISOString() });
      broadcastTo(channels.oracle, { type: 'reminders_changed' });
    }
  }
  // Per Horace (2026-10-26): once a window is 80% used, a reminder says when it refills.
  for (const [kind, w] of Object.entries(fresh)) {
    if (!(w.utilization >= 0.8) || !w.resetsAt) continue;
    const due = new Date(w.resetsAt > 1e12 ? w.resetsAt : w.resetsAt * 1000);
    if (!(due > new Date())) continue;
    const tag = `usage:${kind}:${due.toISOString()}`;
    if (hasUsageReminder(reminders.all(), kind, due)) continue;
    const label = kind === 'five_hour' ? 'Your 5-hour Claude session' : kind === 'seven_day' ? 'Your weekly Claude allowance' : `Claude usage (${kind})`;
    reminders.add({ id: crypto.randomUUID().slice(0, 8), tag, text: `${label} has refilled. The Oracle and the Architect are back at full strength.`, due: due.toISOString(), created: new Date().toISOString() });
    broadcastTo(channels.oracle, { type: 'reminders_changed' });
  }
  broadcastTo(channels.oracle, { type: 'usage', usage });
}
function agentSend(key) {
  return (event) => {
    if (event.type === 'usage') return noteUsage(event.info);
    broadcastTo(channels[key], event);
    const other = channels[otherOf(key)];
    if (event.type === 'say' && event.origin !== 'routine') {
      lastSay[key] = { at: event.at || new Date().toISOString(), text: String(event.text).slice(0, 280) };
      broadcastTo(other, { type: 'peer', from: key, kind: 'say', ...lastSay[key] });
    } else if (event.type === 'busy') {
      broadcastTo(other, { type: 'peer', from: key, kind: 'busy', busy: event.busy });
    }
  };
}
const oracleSend = agentSend('oracle');
// Her presence face (front door step 4, merged 12/3 on Horace's "1. A"): a reply asked from the PC is voiced by her
// face app through the Face Lab (8790); the page then stays silent. ORACLE_FACE=0 turns it off.
const pcClients = new Set(); // clientIds of Oracle pages on Horace's PC (her face is on the PC)
const face = process.env.ORACLE_FACE === '0' ? null : createFaceLink({ onEvent: (e) => broadcastTo(channels.oracle, e) });
// Her live line and stuck watchdog (12/12, notepad items 10 and 14): the wall's "The Oracle is" tile says what she is
// doing in plain words and for how long. Only cheap bookkeeping here; the 'live' push to her page is throttled.
const live = new LiveLine();
// The ticker's sources (12/12). Worker reads are read-only GETs, cached 5 min inside makeTicker.
const ticker = makeTicker({
  workerGet, crewDir: getCrewDir, reminders: () => reminders.all(), getWeather: houseWeather,
  nightRunning: () => !!nightAgent?.busy,
  nightWindow: () => nightPace()?.window || { start: 21 * 60 + 15, end: 6 * 60 },
  uploadLog: path.join(DATA_DIR, 'audit-2026-12-12', 'phone-upload.log'),
});
const liveWaiting = () => pendingApprovals().some((a) => !a.who || a.who === 'The Oracle');
let liveSentAt = 0, liveTimer = null;
function pushLive(now = false) {
  const go = () => { liveTimer = null; liveSentAt = Date.now(); oracleSend({ type: 'live', live: live.snapshot({ waiting: liveWaiting() }) }); };
  if (now || Date.now() - liveSentAt >= 1000) { clearTimeout(liveTimer); go(); }
  else if (!liveTimer) liveTimer = setTimeout(go, 1000);
}
// Helper watch (12/14): helpers that were running when the Oracle last stopped died with it; say so in her next turn.
{ const lost = helperWatch.load(); if (lost) console.log(`  Helper watch: ${lost} helper(s) were still running when the Oracle stopped; she'll be told.`); }
function helperTick() {
  helperWatch.check();
  if (!helperWatch.hasNote()) return;
  oracleSend({ type: 'helpers' });
  // In her running turn now; otherwise ORACLE.pendingNote puts it in front of her next one.
  if (agent.busy && !liveWaiting()) agent.note(helperWatch.takeNote(), 'Helper watch: a helper stopped or went quiet; asked her to tell you.');
}
setInterval(() => {
  try { helperTick(); } catch (e) { console.warn('  Helper watch tick failed:', e.message); }
  const t = live.tick({ waiting: liveWaiting() });
  if (t.nudge && agent.note(t.nudge, `Status wall: the Oracle might be stuck (${t.stall.reason === 'eta' ? 'past her estimate' : `no new step for ${t.stall.minutes} min`}); asked her to tell you.`)) console.log(`  The Oracle might be stuck (${t.stall.reason}); nudged her.`);
  if (t.changed) pushLive(true);
}, 30 * 1000).unref?.();
const broadcast = (event) => {
  if (['busy', 'activity', 'working_on', 'say', 'say_part'].includes(event.type) && live.event(event)) pushLive(event.type !== 'activity');
  // D&D (12/12): when she relays a move herself, the narrator watches the game so the DM's answer is spoken in his voice.
  if (event.type === 'activity' && isDndRelay(event.text)) dndTable.nudge();
  if (face && event.type === 'busy' && pcClients.size) { if (event.busy) face.state('thinking'); else face.settle(); }
  if (face && event.type === 'say_part' && event.origin && pcClients.has(event.origin) && face.ready()) return; // her face voices the whole reply
  if (face && event.type === 'say' && event.origin && pcClients.has(event.origin) && face.say(event.text)) event = { ...event, face: true };
  oracleSend(event);
};

const agent = new WatsonAgent(broadcast);
const architect = new WatsonAgent(agentSend('architect'), ARCHITECT);
// Trinity (2026-10-28): her own page; she doesn't trade busy/reply banners with the other two.
const trinity = new WatsonAgent((event) => broadcastTo(channels.trinity, event), TRINITY);
channels.trinity.agent = trinity;
// Morpheus (2026-10-29): Horace's guru and journal; his own page, no peer banners.
const morpheus = new WatsonAgent((event) => broadcastTo(channels.morpheus, event), MORPHEUS);
channels.morpheus.agent = morpheus;
// The Keymaster (2026-11-04; Horace's accountant since 2026-11-24): his own page, no peer banners.
const keymaster = new WatsonAgent((event) => broadcastTo(channels.keymaster, event), KEYMASTER);
channels.keymaster.agent = keymaster;
// Persephone (2026-11-06): keeper of the casino; her own page (a 3D chateau), no peer banners.
const persephone = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); broadcastTo(channels.persephone, event); }, PERSEPHONE);
channels.persephone.agent = persephone;
// The Merovingian (12/4): the Studio's Director; his own page, shown in the Control Room's Director tab. No peer banners.
const merovingian = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); broadcastTo(channels.merovingian, event); }, MEROVINGIAN);
channels.merovingian.agent = merovingian;
channels.oracle.agent = agent;
channels.architect.agent = architect;
dndTable.attach((e) => broadcastTo(channels.oracle, e)); // the DM narrator and table mode speak on the Oracle's page
// Approvals are shared: whichever screen is open can answer them.
onApprovalEvent((event) => { for (const ch of Object.values(channels)) broadcastTo(ch, event); });
construct.onChange((summary) => broadcastTo(channels.architect, { type: 'construct', construct: summary }));
journalPrompt.onPromptChange((prompt) => broadcastTo(channels.morpheus, { type: 'journal_prompt', prompt }));
// What Horace may change on the tree from the Architect's screen (the Architect is told on his next turn).
const SCREEN_ACTIONS = new Set(['update', 'step', 'note', 'payout', 'undo_payout', 'add']);
// What the Oracle's Morning tab may send to the app's Morning Log (the worker checks every value).
const MORNING_FIELDS = new Set(['bedtime', 'wake', 'sleepQuality', 'energy', 'mood', 'weight', 'meds', 'medsNote', 'water', 'caffeine',
  'waterAdd', 'caffeineAdd', 'keto', 'gratitude', 'note', 'top1', 'top2', 'top3', 'top1Done', 'top2Done', 'top3Done', 'checkIn']);
async function morningGet(ws) {
  try {
    const r = await workerGet('/morning?person=Horace');
    ws.send(JSON.stringify({ type: 'morning', data: JSON.parse(r.body) }));
  } catch (e) { ws.send(JSON.stringify({ type: 'morning_result', ok: false, message: `Couldn't load the morning: ${e.message}` })); }
}
async function morningDo(ws, body) {
  const clean = Object.fromEntries(Object.entries(body || {}).filter(([k]) => MORNING_FIELDS.has(k)));
  try {
    const r = await workerPostMorning(clean);
    if (!r.json?.ok) throw new Error(r.json?.error || `HTTP ${r.status}`);
    broadcastTo(channels.oracle, { type: 'morning', data: r.json });
    ws.send(JSON.stringify({ type: 'morning_result', ok: true, message: r.json.warning || (clean.checkIn ? 'Checked in.' : 'Saved') }));
  } catch (e) { ws.send(JSON.stringify({ type: 'morning_result', ok: false, message: `Not saved: ${e.message}` })); }
}

function tokenOk(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(config.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// The kitchen TV's own token (WATSON_TV_TOKEN, optional, 12/4): reads /tv/* only. Never the control room, never a change.
function tvTokenOk(given) {
  if (!config.tvToken || config.tvToken.length < 16 || config.tvToken === config.token) return false;
  const a = Buffer.from(String(given || '')), b = Buffer.from(config.tvToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const tvReadOk = (t) => tokenOk(t) || tvTokenOk(t);
const tvRoom = createTvRoom({ live: () => blinkLive.due() });

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  // Only accept sockets from pages served by the Oracle itself (blocks other websites).
  const origin = req.headers.origin;
  let sameOrigin = false;
  try {
    const host = new URL(origin).host;
    sameOrigin = host === req.headers.host || host === req.headers['x-forwarded-host']; // the latter behind a tunnel
  } catch {}
  if (url.pathname !== '/ws' || !sameOrigin) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

// ── Failed logins, counted per device so a stranger can't lock you out ──
const failures = new Map(); // ip -> count
setInterval(() => failures.clear(), 10 * 60 * 1000);
// Behind the tunnel every request comes from 127.0.0.1; Cloudflare puts the real address here.
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?');
const lockedOut = (ip) => (failures.get(ip) || 0) >= 20;
function noteFailure(ip, reason) {
  failures.set(ip, (failures.get(ip) || 0) + 1);
  console.warn(`  Login refused from ${ip}: ${reason} (${failures.get(ip)} in the last 10 min)`);
}
// Why a token didn't match, without ever printing the token.
function tokenProblem(given) {
  const g = String(given || '');
  if (!g) return 'no token';
  if (g.length !== config.token.length) return `wrong length (${g.length} characters, expected ${config.token.length})`;
  if (g.toLowerCase() === config.token.toLowerCase()) return 'right characters but wrong capitalization';
  return 'wrong token';
}

// ── Phone pairing: a 6-digit, single-use, 5-minute code that stands in for the token ──
let pairing = null; // { code, expires, tries }
function startPairing() {
  pairing = { code: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), expires: Date.now() + 5 * 60 * 1000, tries: 0 };
  return pairing;
}
function usePairCode(given) {
  if (!pairing || Date.now() > pairing.expires) { pairing = null; return 'no pairing code is active (make a new one on the PC)'; }
  if (String(given).trim() === pairing.code) { pairing = null; return null; }
  if (++pairing.tries >= 5) pairing = null; // too many guesses: the code is burned
  return 'wrong pairing code';
}
// The phone address printed by scripts/phone.sh, if a tunnel is running.
function phoneUrl() {
  try {
    const m = fs.readFileSync(path.join(DATA_DIR, 'tunnel.log'), 'utf8').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g);
    return m ? m[m.length - 1] : null;
  } catch { return null; }
}

// Listening log: what the browser's speech recognition did (starts, stops, gaps, errors,
// what it heard), so a cut-off sentence can be explained afterwards. data/ is never pushed.
const VOICE_LOG = path.join(DATA_DIR, 'voice-log.jsonl');
function saveVoiceLog(clientId, userAgent, events) {
  if (!Array.isArray(events) || !events.length) return;
  const device = /Android/i.test(userAgent || '') ? 'android' : /iPhone|iPad/i.test(userAgent || '') ? 'ios' : 'pc';
  const lines = events.slice(0, 200).map((e) => JSON.stringify({ client: clientId, device, ...e }).slice(0, 2000)).join('\n') + '\n';
  try {
    if (fs.existsSync(VOICE_LOG) && fs.statSync(VOICE_LOG).size > 2_000_000) fs.renameSync(VOICE_LOG, VOICE_LOG + '.1');
    fs.appendFileSync(VOICE_LOG, lines);
  } catch (e) { console.warn('  Voice log:', e.message); }
}

wss.on('connection', (ws, req) => {
  const ch = channels[new URL(req.url, 'http://x').searchParams.get('agent')] || channels.oracle;
  let authed = false;
  ws.clientId = null;
  const ip = clientIp(req);
  const fromPc = isPcRequest(req); // approvals count only from Horace's PC (front-door step 3, his 1C)
  const authTimer = setTimeout(() => { if (!authed) ws.close(4001, 'auth timeout'); }, 5000);

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (!authed) {
      let problem = msg.type !== 'hello' ? 'no hello' : lockedOut(ip) ? 'too many failed attempts; wait 10 minutes' : null;
      let paired = false;
      if (!problem && msg.pairCode) { problem = usePairCode(msg.pairCode); paired = !problem; }
      else if (!problem && !tokenOk(String(msg.token || '').replace(/\s+/g, ''))) problem = tokenProblem(msg.token);
      if (problem) {
        noteFailure(ip, problem);
        ws.send(JSON.stringify({ type: 'auth_failed', reason: problem }));
        setTimeout(() => ws.close(4003, 'bad token'), 1000);
        return;
      }
      if (paired) { ws.send(JSON.stringify({ type: 'paired', token: config.token })); console.log(`  Paired a new device from ${ip}.`); }
      authed = true;
      clearTimeout(authTimer);
      ws.clientId = String(msg.clientId || crypto.randomUUID()).slice(0, 64);
      if (msg.timeZone && typeof msg.timeZone === 'string') state.set({ timeZone: msg.timeZone.slice(0, 64) });
      ch.clients.add(ws);
      if (ch.key === 'oracle' && fromPc) pcClients.add(ws.clientId);
      ws.send(JSON.stringify({
        type: 'welcome',
        agent: ch.key,
        status: ch.agent.status(),
        helpers: busyLanes(), // 12/15: app questions being answered right now (the Line, the Workshop Helper...): restarts wait
        history: ch.agent.history.recent(),
        approvals: pendingApprovals(),
        canApprove: fromPc,
        screens: ch.screens.map((s) => ({ ...s, id: screenId(s) })),
        reminders: reminders.all().filter((r) => !r.fired),
        ...(ch.key === 'oracle' ? { tasks: desk.tasks.all(), live: live.snapshot({ waiting: liveWaiting() }), look: desk.look.get(), dnd: dndTable.status(), notepad: notepad.items(), ideas: ideas.items() } : {}),
        ...(ch.key === 'architect' ? { construct: construct.summary() } : { usage }),
        ...(ch.key === 'oracle' && face ? { face: face.status() } : {}),
        lastSay: lastSayOf(ch.key),
        ...(['trinity', 'morpheus', 'keymaster', 'persephone', 'merovingian'].includes(ch.key) ? {} : { peer: { from: otherOf(ch.key), busy: channels[otherOf(ch.key)].agent.busy, last: lastSayOf(otherOf(ch.key)) } }),
      }));
      return;
    }

    switch (msg.type) {
      case 'ask': {
        let t = String(msg.text || '').slice(0, 20000);
        // His exact words, signed and kept by the server before Claude sees them (front-door step 3, 5A):
        // crew_handoff can cite one by id, and code, never the model, copies the quote.
        if (ch.key === 'oracle') { try { recordUtterance({ text: t, clientId: ws.clientId, channel: ch.key, fromPc }); } catch (e) { console.warn('  Utterance log:', e.message); } }
        if (ch.key === 'morpheus') t = journalPrompt.frameAnswer(t); // his answer to tonight's journaling prompt
        // "Go lite" / "go full" (Horace 12/3): switch her presence face without asking Claude. "Keep your face on" /
        // "face stay" (12/3 night): up until he says otherwise ("go full" hands her back to the normal rules).
        const stay = ch.key === 'oracle' && face && /^\s*(?:(?:hey\s+)?(?:the\s+)?oracle[\s,.!-]*)?(?:please\s+)?(?:keep\s+(?:your|her)\s+face\s+(?:on|up)|face\s+stay|go\s+stay)[\s.!]*$/i.test(t);
        if (stay) {
          const ok = face.mode('stay');
          ws.send(JSON.stringify({ type: 'notice', text: ok ? 'Stay: her face stays up until you say "go full" or "go lite". Only GPU heat (85 C) or memory at 90% can close her.' : 'Her face is not linked right now (the Face Lab is not running).' }));
          break;
        }
        const fm = ch.key === 'oracle' && face && /^\s*(?:(?:hey\s+)?(?:the\s+)?oracle[\s,.!-]*)?(?:please\s+)?go\s+(lite|light|full)(?:\s+(?:mode|face))?[\s.!]*$/i.exec(t);
        if (fm) {
          const m = /full/i.test(fm[1]) ? 'full' : 'lite';
          const ok = face.mode(m);
          ws.send(JSON.stringify({ type: 'notice', text: ok ? (m === 'lite' ? 'Lite: her face app is closing; the page speaks for her.' : 'Full: her face app is coming back when the graphics card is free.') : 'Her face is not linked right now (the Face Lab is not running).' }));
          break;
        }
        // D&D table mode (12/12): "take us to the table" turns it on; at the table his words go straight to the DM, no Claude turn.
        if (ch.key === 'oracle') {
          let d;
          try { d = await dndTable.handle(t, { via: msg.via === 'table' ? 'table' : '' }); } catch (e) { d = { handled: false, text: t }; console.warn('  D&D table:', e.message); }
          if (d.handled) break;
          t = d.text;
        }
        ch.agent.ask(t, ws.clientId);
        break;
      }
      case 'journal_prompt_get': if (ch.key === 'morpheus') ws.send(JSON.stringify({ type: 'journal_prompt', prompt: journalPrompt.current() })); break;
      case 'journal_prompt_answer': if (ch.key === 'morpheus') journalPrompt.startAnswer(); break;
      case 'journal_prompt_skip': if (ch.key === 'morpheus') journalPrompt.skipTonight(); break;
      case 'interrupt': if (ch.key === 'oracle') face?.cut(); await ch.agent.interrupt(); break;
      case 'face': { // her presence face: wake, mode, status (wake and mode only from the PC)
        if (ch.key !== 'oracle' || !face) break;
        if (msg.op === 'status') { ws.send(JSON.stringify({ type: 'face_status', ...face.status() })); face.refresh(); break; }
        if (!fromPc) { ws.send(JSON.stringify({ type: 'notice', text: 'Her face is controlled from the PC.' })); break; }
        if (msg.op === 'wake') face.wake();
        else if (msg.op === 'sleep') face.sleep();
        else if (msg.op === 'mode') face.mode(msg.mode);
        else if (msg.op === 'cut') face.cut();
        break;
      }
      case 'reset': await ch.agent.reset(); break;
      case 'morning_get': if (ch.key === 'oracle') morningGet(ws); break;
      case 'morning_do': if (ch.key === 'oracle') morningDo(ws, msg.body); break;
      case 'construct_get': if (ch.key === 'architect') ws.send(JSON.stringify({ type: 'construct', construct: construct.summary() })); break;
      case 'construct_do': {
        if (ch.key !== 'architect' || !SCREEN_ACTIONS.has(msg.action)) break;
        let reply;
        try {
          const r = construct.apply(msg.action, msg.args || {});
          noteScreenEdit(r.message);
          reply = { type: 'construct_result', ok: true, message: r.message, ref: msg.ref };
        } catch (e) { reply = { type: 'construct_result', ok: false, message: e.message, ref: msg.ref }; }
        ws.send(JSON.stringify(reply));
        break;
      }
      case 'casino_get': {
        if (ch.key !== 'persephone') break;
        try { ws.send(JSON.stringify({ type: 'casino', data: await casinoState() })); }
        catch (e) { ws.send(JSON.stringify({ type: 'casino_result', ok: false, message: `Couldn't reach the app: ${e.message}`, ref: msg.ref })); }
        break;
      }
      case 'casino_do': {
        if (ch.key !== 'persephone') break;
        let reply;
        try {
          const message = await casinoAction(String(msg.action || ''), msg.args || {});
          noteCasinoEdit(message);
          reply = { type: 'casino_result', ok: true, message, ref: msg.ref };
          broadcastTo(channels.persephone, { type: 'casino_changed' });
        } catch (e) { reply = { type: 'casino_result', ok: false, message: e.message, ref: msg.ref }; }
        ws.send(JSON.stringify(reply));
        break;
      }
      case 'approve':
        if (!answerApproval(msg.id, msg.approved, msg.always, { fromPc }) && !fromPc) {
          console.warn(`  Approval answer refused from ${ip}: only the PC can approve.`);
          ws.send(JSON.stringify({ type: 'notice', text: 'Approvals only count from the PC. It is still waiting there.' }));
        }
        break;
      case 'reminders': ws.send(JSON.stringify({ type: 'reminders', reminders: reminders.all().filter((r) => !r.fired) })); break;
      // Her desk and the task board (Oracle page rework, 12/3)
      case 'desk_done': if (ch.key === 'oracle') broadcastTo(ch, { type: 'desk_handle', id: msg.id, how: msg.how || 'handled', by: 'horace' }); break;
      case 'tasks_get': if (ch.key === 'oracle') ws.send(JSON.stringify({ type: 'tasks', tasks: desk.tasks.all() })); break;
      case 'task_add': case 'task_move': case 'task_remove': case 'tasks_clear_done': {
        if (ch.key !== 'oracle') break;
        try {
          if (msg.type === 'task_add') desk.tasks.add({ text: msg.text, owner: msg.owner, status: msg.status, by: 'horace' });
          else if (msg.type === 'task_move') desk.tasks.update(String(msg.id || ''), { owner: msg.owner, status: msg.status, text: msg.text, index: Number.isInteger(msg.index) ? msg.index : undefined });
          else if (msg.type === 'task_remove') desk.tasks.remove(String(msg.id || ''));
          else desk.tasks.clearDone();
          broadcastTo(ch, { type: 'tasks', tasks: desk.tasks.all() });
        } catch (e) { ws.send(JSON.stringify({ type: 'notice', text: `Task board: ${e.message}` })); }
        break;
      }
      case 'dnd_table': if (ch.key === 'oracle') dndTable.setTable(!!msg.on, msg.on ? 'Taking you to the table.' : 'Leaving the table. I\'m back with you, Neo.'); break;
      // The Ideas board (12/12): he drags a card to set its priority, or onto the notepad to adopt it.
      case 'ideas_move': case 'ideas_adopt': {
        if (ch.key !== 'oracle') break;
        try {
          const id = String(msg.id || '');
          if (msg.type === 'ideas_move') ideas.apply({ action: 'move', id, to: msg.to });
          else {
            const card = ideas.items().find((x) => x.id === id);
            if (!card) throw new Error('That idea is not on the board any more.');
            const np = notepad.apply({ action: 'add', text: card.note ? `${card.title}: ${card.note}` : card.title });
            ideas.apply({ action: 'remove', id });
            broadcastTo(ch, { type: 'notepad', items: np.items });
          }
          broadcastTo(ch, { type: 'ideas', items: ideas.items() });
        } catch (e) { ws.send(JSON.stringify({ type: 'notice', text: `Ideas: ${e.message}` })); broadcastTo(ch, { type: 'ideas', items: ideas.items() }); }
        break;
      }
      case 'look_reset': if (ch.key === 'oracle') { desk.look.reset('horace'); broadcastTo(ch, { type: 'look', look: null }); } break;
      case 'ping': ws.send('{"type":"pong"}'); break;
      case 'voicelog': saveVoiceLog(ws.clientId, req.headers['user-agent'], msg.events); break;
      case 'pair_start': {
        const p = startPairing();
        ws.send(JSON.stringify({ type: 'pairing', code: p.code, expires: new Date(p.expires).toISOString(), phoneUrl: phoneUrl() }));
        break;
      }
    }
  });
  ws.on('close', () => {
    ch.clients.delete(ws); clearTimeout(authTimer);
    if (ws.clientId && ![...ch.clients].some((c) => c.clientId === ws.clientId)) pcClients.delete(ws.clientId);
  });
});

startReminderLoop((r) => {
  if (!allClients()) {
    // Nobody has the Oracle open: pop up a Windows notification once, and still speak it when a screen connects.
    if (r.toasted) return false;
    windowsNotify(`Reminder: ${r.text}`);
    return 'toasted';
  }
  history.append({ role: 'system', text: `⏰ Reminder: ${r.text}` });
  broadcast({ type: 'reminder', id: r.id, text: r.text });
  return true;
});

// The Night Shift's own session (fresh each night); its activity is kept in data/night-history.jsonl.
// 11/5: their usage reports must reach noteUsage, or the Night Shift's budget guard reads a stale meter and never
// stops (on 11/4-5 it restarted every 3 minutes all night, week 25% -> 38%).
const nightAgent = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); if (event.type === 'error') console.warn('  Night shift:', event.message); }, NIGHT);
// Daytime routines get their own fresh session too, so their email reading stays out of the Oracle's conversation.
const routineAgent = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); if (event.type === 'error') console.warn('  Routine:', event.message); }, ROUTINE);
// Persephone's casino email checks run in their own fresh session; her page refreshes when they change something.
const persephoneRoutine = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); if (event.type === 'casino_changed') broadcastTo(channels.persephone, event); if (event.type === 'error') console.warn('  Persephone routine:', event.message); }, PERSEPHONE_ROUTINE);
// The weekly app walk (11/24): its own fresh session with Claude in Chrome, read-only by appwalk.js's allowlist.
const appWalkAgent = new WatsonAgent((event) => { if (event.type === 'usage') return noteUsage(event.info); if (event.type === 'error') console.warn('  App walk:', event.message); }, APP_WALK);
startRoutines({ main: agent, night: nightAgent, routine: routineAgent, trinity, morpheus, keymaster, persephone, persephoneRoutine, appWalk: appWalkAgent });
startUptimeWatch(); // 11/23: worker + site every 15 min, no AI; pushes Horace after 2 misses and when it's back
const heartbeat = startHeartbeat(); // 11/24 (#114): a beat to the worker every 5 min; it pushes Horace if the PC goes quiet 20 min (Wolf Hall v362)
startNotionBackup(); // 11/23: private nightly copy of every Wolf Hall database after 3 AM, 14 days (needs Wolf Hall v300)
startCameraCard(); // 12/2: the Wolf Hall Cameras card (Horace only): status, arm and disarm he taps in the app
startBlinkPrune(); // 12/1: Blink pictures older than 7 days go, on start and daily
startWorkshopHelper(); // Wolf Hall v248: answers House Projects questions from the app (its own locked-down session)
startPersephoneBooks(); // Wolf Hall v378: Persephone's books on the Gambling screen, every 6 hours (code only, no AI)
startLine({ agents: { oracle: agent, trinity, morpheus } }); // Wolf Hall v376: the Line (Horace: the real ones; Taylor: walled off); 12/14 + Morpheus (Horace only)
startNightBoard(); // Wolf Hall v310: night branches + questions to the Red Pill board, Horace's taps back to night-answers.md (every 15 min, no AI)
startCookVoice(); // Wolf Hall v274: Cook mode lines in the Southern cook's voice (Chatterbox on the GPU)
startPhotoWatcher(); // imports his Google Photos Takeout from Drive once it lands (for Morpheus)
setTimeout(warmKokoro, 5000); // load the free local voices in the background

server.listen(config.port, config.host, () => {
  console.log(`\n  the Oracle is listening on http://localhost:${config.port}`);
  console.log(`  Project: ${config.projectDir}`);
  console.log(`  Model:   ${config.model} (effort ${config.effort}, permissions ${config.permissionMode})`);
  console.log('  Open the address above in Chrome or Edge. The access token is in .env (WATSON_TOKEN).\n');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log('\n  the Oracle is shutting down.');
    agent.shutdown();
    architect.shutdown();
    trinity.shutdown();
    morpheus.shutdown();
    keymaster.shutdown();
    persephone.shutdown();
    persephoneRoutine.shutdown();
    nightAgent.shutdown();
    routineAgent.shutdown();
    appWalkAgent.shutdown();
    server.close();
    // Tell the worker this is a clean stop (not a power or internet outage) before exiting; at most 3 s.
    heartbeat.stop().finally(() => setTimeout(() => process.exit(0), 500).unref());
  });
}
