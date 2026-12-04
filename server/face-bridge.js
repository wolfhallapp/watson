// Face bridge: the Oracle side of her presence face (front door step 4, stage 3, 12/3/2026).
// OracleFace (the packaged Unreal app) listens on ws://127.0.0.1:8793, loopback only, keyed by
// data/oracleface/bridge.key (git-ignored). This module finds the app, links to it, and sends it her phrases.
//
//   speak {wav, text, mood, words[], wtimes[], turn, n}   one phrase; the app queues them gaplessly in order
//   state {state: listening|thinking|idle|asleep|waking}   thinking = looks up and away; asleep = eyes closed until waking
//   mood  {p, a, d}                                        her resting face between turns
//   cut   {turn}                                           he talked over her: drop the queue
//   bye   {reason}                                         close now
// The app answers hello, playing {turn,n,at,latMs}, done {turn,n,cut?}, stats {fps,vramMB,ramMB,...}, error.
//
// Developed against the Face Lab (server/facelab.js, 8790), never the live Oracle (8787).
//
// The Oracle runs in WSL, whose 127.0.0.1 is not Windows' 127.0.0.1, and the app must stay loopback-only. So under
// WSL this file starts a tiny copy of itself on Windows' node.exe (`--relay`), which holds the WebSocket and passes
// JSON lines over stdin/stdout. On Windows it links directly.
//
// Stage 4 (12/3/2026, Horace: "Approved, go stage 4"): createFaceKeeper() below starts and stops the app itself, steps
// aside for Tank's render turns (crew\tank\turn.json HELD, a yield-request.json naming her, her own yield.json entry),
// runs the guards (GPU temperature, free graphics memory and commit; nvidia-smi at most once every 15 s) and keeps the
// one persisted face: full | lite setting. It plugs into the bridge as `allow()`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { EventEmitter } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const FACE_PORT = 8793;
export const KEY_FILE = path.join(ROOT, 'data', 'oracleface', 'bridge.key');
const IN_WSL = process.platform === 'linux' && /microsoft/i.test(os.release());
const NODE_EXE = process.env.FACE_NODE_EXE || '/mnt/c/Program Files/nodejs/node.exe';

/** /mnt/c/Users/... -> C:\Users\... (the app reads the same files straight off the Windows drive). Links and
 *  junctions are resolved first, since the app only takes wavs under the real watson\data. */
export function toWin(p) {
  let real = String(p);
  try { real = fs.realpathSync(real); } catch { /* not there (yet): as given */ }
  const m = real.match(/^\/mnt\/([a-z])\/(.*)$/i);
  return m ? `${m[1].toUpperCase()}:\\${m[2].replace(/\//g, '\\')}` : real;
}

/** OracleFace processes: [{pid, memKB}], biggest first (the real child under Binaries\Win64 holds the memory;
 *  the small one is the launcher stub). Empty when she isn't running. */
export function findApp() {
  return new Promise((resolve) => {
    execFile(IN_WSL ? 'tasklist.exe' : 'tasklist', ['/FI', 'IMAGENAME eq OracleFace.exe', '/FO', 'CSV', '/NH'], { timeout: 5000, windowsHide: true }, (err, out) => {
      if (err) return resolve([]);
      const rows = String(out).split(/\r?\n/).map((l) => l.match(/^"OracleFace\.exe","(\d+)",.*,"([\d,.\s]+)\s*K"\s*$/i)).filter(Boolean)
        .map((m) => ({ pid: Number(m[1]), memKB: Number(m[2].replace(/[^\d]/g, '')) }));
      resolve(rows.sort((a, b) => b.memKB - a.memKB));
    });
  });
}

/**
 * createFaceBridge({ log, allow, watchMs }) -> bridge
 *   bridge.up            linked to the app and it said hello
 *   bridge.pid           the app's own pid (from hello)
 *   bridge.speak(clip)   {wav, text, mood, words, wtimes, turn, n}; returns false if she isn't up (caller plays it)
 *   bridge.state(s), bridge.mood({p,a,d}), bridge.cut(turn), bridge.bye(reason), bridge.stats(), bridge.close()
 *   events: up, down, hello, playing (+ rtMs: our send -> her sound), done, stats, error
 *   allow(): stage-4 hook. Return false (Tank turn held, guards tripped, face: lite) and the bridge sends bye and
 *            stops linking until it returns true again.
 */
export function createFaceBridge({ log = (...a) => console.log('[face]', ...a), allow = () => true, watchMs = 4000 } = {}) {
  const ev = new EventEmitter();
  let link = null;          // { send(obj), close() }
  let up = false, pid = null, closed = false, lastTry = 0, linking = false, procs = [];
  const sentAt = new Map(); // `${turn}/${n}` -> Date.now() when we sent the speak
  const key = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; } };

  function onMsg(m) {
    if (m.type === '_link') {
      if (!m.up) { if (up) log('link down', m.why || ''); setDown(); }
      return;
    }
    if (m.type === 'hello') { up = true; pid = m.pid; log(`linked to OracleFace pid ${m.pid}`); ev.emit('hello', m); ev.emit('up', m); return; }
    if (m.type === 'playing') {
      const k = `${m.turn}/${m.n}`;
      if (sentAt.has(k)) { m.rtMs = Date.now() - sentAt.get(k); sentAt.delete(k); }
    }
    if (m.type === 'done') sentAt.delete(`${m.turn}/${m.n}`);
    ev.emit(m.type, m);
  }
  function setDown() {
    const was = up;
    up = false; pid = null; link = null; linking = false;
    if (was) ev.emit('down');
  }

  function linkRelay() {
    // Windows-side relay: this same file on node.exe, talking JSON lines.
    const child = spawn(NODE_EXE, [toWin(fileURLToPath(import.meta.url)), '--relay', String(FACE_PORT), toWin(KEY_FILE)], { stdio: ['pipe', 'pipe', 'pipe'] });
    const l = { child, send: (o) => { try { child.stdin.write(JSON.stringify(o) + '\n'); } catch { /* */ } }, close: () => { try { child.stdin.end(); } catch { /* */ } setTimeout(() => { try { child.kill(); } catch { /* */ } }, 1500).unref(); } };
    readline.createInterface({ input: child.stdout }).on('line', (line) => { let m; try { m = JSON.parse(line); } catch { return; } if (link === l) onMsg(m); });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-500); });
    child.on('exit', () => { if (link === l) { if (up) log('relay exited', err.trim()); setDown(); } });
    child.on('error', (e) => { log('relay failed to start:', e.message); if (link === l) setDown(); });
    return l;
  }
  async function linkDirect() {
    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${FACE_PORT}/face`, { headers: { 'X-Oracle-Key': key() }, handshakeTimeout: 3000 });
    const l = { send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { try { ws.close(); } catch { /* */ } } };
    ws.on('message', (d) => { let m; try { m = JSON.parse(d); } catch { return; } if (link === l) onMsg(m); });
    ws.on('close', () => { if (link === l) onMsg({ type: '_link', up: false, why: 'closed' }); });
    ws.on('error', () => { /* close follows */ });
    return l;
  }

  async function watch() {
    if (closed) return;
    try {
      procs = await findApp();
      ev.emit('procs', procs);
      if (!procs.length) { if (link) { link.close(); setDown(); } return; }
      if (!allow()) { if (up) bridge.bye('not allowed now'); return; } // stage 4: Tank turn / guards / lite
      if (!link && !linking && Date.now() - lastTry >= watchMs - 100) {
        if (!key()) { log(`no key at ${KEY_FILE}`); return; }
        lastTry = Date.now(); linking = true;
        link = IN_WSL ? linkRelay() : await linkDirect();
        linking = false;
      }
    } catch (e) { linking = false; log('watch:', e.message); }
  }
  const timer = setInterval(watch, watchMs);
  timer.unref?.();
  watch();

  const send = (o) => { if (!up || !link) return false; link.send(o); return true; };
  const bridge = {
    get up() { return up; },
    get pid() { return pid; },
    /** The last tasklist result: [{pid, memKB}], the real child (biggest) first. */
    get procs() { return procs; },
    on: (t, f) => { ev.on(t, f); return bridge; },
    off: (t, f) => { ev.off(t, f); return bridge; },
    once: (t, f) => { ev.once(t, f); return bridge; },
    speak(c) {
      if (!up || !allow()) return false; // stepping aside: the caller (the page's light face) plays it
      sentAt.set(`${c.turn}/${c.n}`, Date.now());
      return send({ type: 'speak', wav: toWin(c.wav), text: c.text, mood: c.mood, words: c.words || [], wtimes: c.wtimes || [], turn: String(c.turn), n: c.n });
    },
    state: (state) => send({ type: 'state', state }),
    mood: ({ p = 0, a = 0, d = 0 } = {}) => send({ type: 'mood', p, a, d }),
    cut: (turn) => send({ type: 'cut', turn: turn ? String(turn) : '' }),
    stats: () => send({ type: 'stats' }),
    bye: (reason = '') => send({ type: 'bye', reason }),
    /** Stops watching (the app keeps running). */
    close() { closed = true; clearInterval(timer); link?.close(); setDown(); },
    watch,
  };
  return bridge;
}

// ── Stage 4: her keeper. Starts and stops OracleFace, steps aside for Tank, runs the guards, keeps full | lite ──
// Horace 12/3: "2. B, but I want a lite version that removes it" (the full face is up whenever the graphics card is
// free; lite closes it and keeps the light face, and stays set until he changes it) and "3. A" (Tank's yield list).
const DOCS = process.env.FACE_DOCS || (IN_WSL ? '/mnt/c/Users/Owner/Documents' : path.join(os.homedir(), 'Documents'));
export const TANK_DIR = process.env.FACE_TANK_DIR || path.join(DOCS, 'crew', 'tank');
export const FACE_EXE = process.env.FACE_EXE || path.join(DOCS, 'Unreal Projects', 'OracleFace', 'Packaged', 'Windows', 'OracleFace.exe');
export const MODE_FILE = path.join(ROOT, 'data', 'oracleface', 'face-mode.json'); // git-ignored (data/)
// -OracleAsleep=1 (12/3, the waking): she opens with her eyes closed until the Oracle sends state "waking"; an older
// build ignores it. -OracleDelay= (the lip lead) is left at the app default unless FACE_ARGS sets it.
// -OracleDelay=60: the lip lead measured 12/3 (bilabial closures: median +13 ms, 24 of 31 within 60 ms; the build default 160 ran 130 ms early).
// -ini:Engine:[Audio]:UnfocusedVolumeMultiplier=1.0 (12/3 night): UE mutes an app whose window isn't focused; the
// Saved/Config Engine.ini override was dropped when she closed, and the 21:16 build predates the DefaultEngine.ini fix.
const FACE_ARGS = (process.env.FACE_ARGS || '-windowed -ResX=900 -ResY=1000 -OracleAsleep=1 -OracleDelay=60 -ini:Engine:[Audio]:UnfocusedVolumeMultiplier=1.0').split(/\s+/).filter(Boolean);
const NEED_MB = 3170;            // her own graphics memory, measured 12/3 (DXGI, idle and talking: 3.09 GB)
const SPARE_MB = 1536;           // free graphics memory she must leave for everyone else
const NEED_RAM_GB = 6;
const LEAVE_WAIT_MS = 10000;     // after bye, how long she gets to close before her pid is killed
const RETURN_WAIT_MS = 30000;    // after a turn is given back (or a guard clears), wait this long before relaunching
const TURN_EVERY_MS = 10000, GUARD_EVERY_MS = 15000, YIELD_EVERY_MS = 1000;
const HOT_C = 80, STILL_C = 85, COMMIT_PCT = 90;

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const run = (cmd, args, ms = 8000) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: ms, windowsHide: true, cwd: IN_WSL ? '/mnt/c/Windows' : undefined }, (err, out) => resolve(err ? null : String(out)));
});
const EXE = (name) => (IN_WSL ? `${name}.exe` : name);
async function pidAlive(pid) {
  if (!pid) return false;
  const out = await run(EXE('tasklist'), ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], 5000);
  return !!out && new RegExp(`^"OracleFace\\.exe","${pid}"`, 'im').test(out);
}

/** The one persisted setting: 'full' (her face is up whenever the card is free), 'lite' (light face only) or 'stay'
 *  (Horace 12/3 night: "keep her face available until I say otherwise": up always; she never steps aside for Tank or
 *  a short card, and only the two hardware safeties, GPU 85 C and memory commit 90%, can still close her). */
export const FACE_MODES = ['full', 'lite', 'stay'];
export const faceMode = (m) => (FACE_MODES.includes(m) ? m : 'full');
export function readFaceMode() { const m = readJson(MODE_FILE); return faceMode(m?.mode); }
export function writeFaceMode(mode, by = '') {
  fs.mkdirSync(path.dirname(MODE_FILE), { recursive: true });
  fs.writeFileSync(MODE_FILE, JSON.stringify({ mode: faceMode(mode), by, at: new Date().toISOString() }, null, 2));
}

/**
 * createFaceKeeper({ log, launch }) -> keeper. Wire it as: const k = createFaceKeeper(); const b = createFaceBridge({allow: k.allow}); k.attach(b).
 *   keeper.allow()          may her face be up right now (full, no turn held, no yield request, no guard tripped)
 *   keeper.setMode(m, by)   'full' | 'lite', persisted; lite closes her at once
 *   keeper.status()         what she is doing and why
 *   events: leaving {reason} (the page's light face takes over now), left {reason, exitMs, killed},
 *           launching, back {ms}, still (true|false: GPU >= 85 C, the page shows a still picture),
 *           voice (false: commit >= 90%, unload her voice; true: it may load again), status
 * Test hook (like Tank's TANK_TEST_FREE_FILE): FACE_TEST_GUARD_FILE, a JSON file whose {tempC, freeMB, commitPct,
 * ramFreeGB} replace the real readings while it exists.
 */
export function createFaceKeeper({ log = (...a) => console.log('[face]', ...a), launch = true } = {}) {
  const ev = new EventEmitter();
  let bridge = null;
  let mode = readFaceMode();
  let held = null, yreq = null, guard = null, guardBusy = false;
  const trip = { hot: false, vram: false, commit: false, still: false };
  let leaving = null, launching = null, clearSince = null, waitAfterTurn = false, lastLaunchFail = 0, needMB = NEED_MB;
  let lastLeave = null, lastBack = null, launchedStub = null, closed = false, lastWaitLog = 0;
  const appPid = () => bridge?.pid || bridge?.procs?.[0]?.pid || null;
  const running = () => !!(bridge?.up || bridge?.procs?.length || launching);

  function blockers() {
    const b = [];
    if (mode === 'stay') { // only the hardware safeties
      if (trip.still) b.push(`GPU ${guard?.tempC} C (still picture)`);
      if (trip.commit) b.push(`commit ${guard?.commitPct}%`);
      return b;
    }
    if (mode === 'lite') b.push('face: lite');
    if (held) b.push(`Tank turn held by ${held.who}${held.job ? ` (${held.job})` : ''}`);
    if (yreq) b.push(`Tank yield request from ${yreq.by || '?'}${yreq.job ? ` (${yreq.job})` : ''}`);
    if (trip.still) b.push(`GPU ${guard?.tempC} C (still picture)`);
    else if (trip.hot) b.push(`GPU ${guard?.tempC} C`);
    if (trip.vram) b.push(`graphics memory low (${guard?.freeMB} MB free)`);
    if (trip.commit) b.push(`commit ${guard?.commitPct}%`);
    return b;
  }
  const allow = () => !leaving && !blockers().length;

  // ── Tank's files ──
  function readTurn() {
    const t = readJson(path.join(TANK_DIR, 'turn.json'));
    return t && t.who && new Date(t.expires).getTime() > Date.now() ? { who: t.who, job: t.job, expires: t.expires } : null; // ran out = free
  }
  function readYieldRequest() {
    const r = readJson(path.join(TANK_DIR, 'yield-request.json'));
    return r && [].concat(r.names || []).includes('OracleFace') ? r : null;
  }
  // Her own entry in yield.json: written and removed only by us, every other entry kept as it is.
  function setYield(pid) {
    const f = path.join(TANK_DIR, 'yield.json');
    const y = readJson(f) || {};
    const others = [].concat(y.yielders || []).filter((e) => e && !(e.name === 'OracleFace' && e.by === 'Oracle'));
    const mine = [].concat(y.yielders || []).find((e) => e?.name === 'OracleFace' && e.by === 'Oracle');
    if (pid ? mine?.pid === pid : !mine) return;
    const next = { ...y, yielders: pid ? [...others, { name: 'OracleFace', pid, process: 'OracleFace', closeWithin: 20, by: 'Oracle' }] : others };
    const tmp = `${f}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(next, null, 2)); fs.renameSync(tmp, f); log(pid ? `yield.json: listed pid ${pid}` : 'yield.json: her entry removed'); }
    catch (e) { log('yield.json:', e.message); try { fs.unlinkSync(tmp); } catch { /* */ } }
  }

  // ── Guards: one reading at a time, at most every 15 s ──
  async function readGuards() {
    if (guardBusy) return guard;
    guardBusy = true;
    try {
      const g = { at: Date.now() };
      const smi = await run(IN_WSL ? 'nvidia-smi' : 'nvidia-smi', ['--query-gpu=temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], 8000);
      if (smi) { const [t, u, tot] = smi.split('\n')[0].split(',').map(Number); Object.assign(g, { tempC: t, usedMB: u, totalMB: tot, freeMB: tot - u }); }
      const ps = await run(EXE('powershell'), ['-NoProfile', '-NonInteractive', '-Command',
        '$o=Get-CimInstance Win32_OperatingSystem -Property FreePhysicalMemory,FreeVirtualMemory,TotalVirtualMemorySize; "$($o.FreePhysicalMemory) $($o.FreeVirtualMemory) $($o.TotalVirtualMemorySize)"'], 12000);
      if (ps) { const [fp, fv, tv] = ps.trim().split(/\s+/).map(Number); if (tv) Object.assign(g, { ramFreeGB: +(fp / 1048576).toFixed(1), commitPct: Math.round(100 * (1 - fv / tv)) }); }
      const test = process.env.FACE_TEST_GUARD_FILE && readJson(process.env.FACE_TEST_GUARD_FILE);
      if (test) Object.assign(g, test, { test: true });
      guard = g;
      // Trip at the line, clear a little below it, so she doesn't flicker on and off.
      const was = { ...trip };
      if (g.tempC != null) {
        trip.still = g.tempC >= STILL_C || (trip.still && g.tempC >= STILL_C - 5);
        trip.hot = g.tempC >= HOT_C || (trip.hot && g.tempC >= HOT_C - 5);
      }
      if (g.freeMB != null) {
        if (running() && !leaving && !launching && g.freeMB < SPARE_MB) trip.vram = true;
        else if (!running() && g.freeMB >= needMB + SPARE_MB) trip.vram = false;
      }
      if (g.commitPct != null) trip.commit = g.commitPct >= COMMIT_PCT || (trip.commit && g.commitPct >= COMMIT_PCT - 5);
      for (const k of Object.keys(trip)) if (trip[k] !== was[k]) log(`guard ${k} ${trip[k] ? 'TRIPPED' : 'cleared'}: ${g.tempC} C, ${g.freeMB} MB graphics free, commit ${g.commitPct}%, RAM ${g.ramFreeGB} GB free${g.test ? ' (test readings)' : ''}`);
      if (trip.still !== was.still) ev.emit('still', trip.still);
      if (trip.commit !== was.commit) ev.emit('voice', !trip.commit);
      if (Object.keys(trip).some((k) => trip[k] !== was[k])) ev.emit('status', status());
      return g;
    } finally { guardBusy = false; }
  }

  // ── Leaving: bye, up to 10 s for a clean close, then her own pid only ──
  function stepAside(reason) {
    if (leaving) return leaving;
    const t0 = Date.now();
    const pid = appPid();
    log(`stepping aside: ${reason}${pid ? ` (pid ${pid})` : ''}`);
    ev.emit('leaving', { reason, at: t0 });
    ev.emit('status', status());
    leaving = (async () => {
      let killed = false;
      if (bridge?.up) { bridge.cut(''); bridge.bye(reason); }
      while (Date.now() - t0 < LEAVE_WAIT_MS && await pidAlive(pid)) await new Promise((r) => setTimeout(r, 250));
      if (pid && await pidAlive(pid)) {
        killed = true;
        log(`she did not close in ${LEAVE_WAIT_MS / 1000} s: killing pid ${pid}`);
        await run(EXE('taskkill'), ['/PID', String(pid), '/F'], 8000);
        for (let i = 0; i < 12 && await pidAlive(pid); i++) await new Promise((r) => setTimeout(r, 250)); // the kill lands a moment later
      }
      // The launcher stub we started ends with her; if not, it is ours too.
      if (launchedStub && launchedStub !== pid && await pidAlive(launchedStub)) await run(EXE('taskkill'), ['/PID', String(launchedStub), '/F'], 8000);
      launchedStub = null;
      setYield(null);
      lastLeave = { reason, at: new Date(t0).toISOString(), exitMs: Date.now() - t0, killed };
      log(`left in ${lastLeave.exitMs} ms${killed ? ' (killed)' : ' (clean)'}: ${reason}`);
      ev.emit('left', lastLeave);
      await bridge?.watch?.(); // a fresh tasklist, so a stale process list doesn't look like she's still up
    })().finally(() => { leaving = null; clearSince = null; ev.emit('status', status()); });
    return leaving;
  }

  // ── Launch: Windows Start-Process (detached from this server), then wait for her hello on the bridge ──
  async function doLaunch(why) {
    const t0 = Date.now();
    log(`launching OracleFace (${why})`);
    ev.emit('launching', { why });
    launching = (async () => {
      const exe = toWin(FACE_EXE).replace(/'/g, "''");
      const args = FACE_ARGS.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
      const out = await run(EXE('powershell'), ['-NoProfile', '-NonInteractive', '-Command', `$p=Start-Process -FilePath '${exe}' -ArgumentList ${args} -PassThru; $p.Id`], 20000);
      launchedStub = Number(out?.trim()) || null;
      if (!launchedStub) throw new Error('Start-Process gave no pid');
      const hello = await new Promise((resolve) => {
        const on = () => { clearTimeout(to); resolve(true); };
        const to = setTimeout(() => { bridge.off('up', on); resolve(false); }, 90000);
        bridge.once('up', on);
      });
      if (!hello) throw new Error('no hello within 90 s');
      lastBack = { why, at: new Date(t0).toISOString(), ms: Date.now() - t0, pid: bridge.pid };
      log(`she is back in ${lastBack.ms} ms (pid ${bridge.pid}, stub ${launchedStub})`);
      ev.emit('back', lastBack);
    })().catch((e) => { lastLaunchFail = Date.now(); log('launch failed:', e.message); })
      .finally(() => { launching = null; ev.emit('status', status()); });
    return launching;
  }

  // ── The decision, every second (cheap) with the slower reads on their own clocks ──
  let lastTurnRead = 0, lastGuardRead = 0;
  // Something holds her back: leave if she is up. Returns true when blocked.
  function decide() {
    const b = blockers();
    if (!b.length) return false;
    clearSince = null;
    if (b.some((x) => x !== 'face: lite') && mode !== 'stay') waitAfterTurn = true; // after a turn or a guard she waits 30 s to return
    if (running() && !leaving && !launching) stepAside(b.join('; '));
    return true;
  }
  async function tick() {
    if (closed || !bridge) return;
    const now = Date.now();
    yreq = readYieldRequest();
    if (now - lastTurnRead >= TURN_EVERY_MS) { lastTurnRead = now; const h = readTurn(); if (!!h !== !!held) { log(h ? `Tank turn HELD by ${h.who}: ${h.job}` : 'Tank turn free'); if (!h) waitAfterTurn = true; } held = h; }
    // Decide before the slow guard read, so allow() never goes false without the leaving event right behind it.
    if (!leaving && !launching && decide()) { if (now - lastGuardRead >= GUARD_EVERY_MS && !guardBusy) { lastGuardRead = now; readGuards().then(decide).catch(() => {}); } return; }
    if (now - lastGuardRead >= GUARD_EVERY_MS && !guardBusy) { lastGuardRead = now; await readGuards(); }
    if (leaving || launching) return;
    if (decide()) return;
    if (running() || !launch) { clearSince = null; return; }
    // Free. After a turn or a guard: wait 30 s, then a fresh reading must show room for her.
    clearSince ??= now;
    if (mode === 'stay') { // up always: no wait for room or for Tank, just a pause after a failed launch
      if (now - lastLaunchFail < 30000) return;
      waitAfterTurn = false;
      doLaunch('stay: Horace keeps her face up');
      return;
    }
    if (waitAfterTurn && now - clearSince < RETURN_WAIT_MS) return;
    if (now - lastLaunchFail < 120000) return;
    if (!guard || guard.at < clearSince + (waitAfterTurn ? RETURN_WAIT_MS : 0)) { if (!guardBusy) { lastGuardRead = Date.now(); await readGuards(); } return; }
    const roomMB = needMB + SPARE_MB;
    if ((guard.freeMB ?? 0) < roomMB || (guard.ramFreeGB ?? 0) < NEED_RAM_GB) {
      if (now - lastWaitLog > 60000) { lastWaitLog = now; log(`waiting for room: ${guard.freeMB} MB graphics free (need ${roomMB}), RAM ${guard.ramFreeGB} GB (need ${NEED_RAM_GB})`); }
      return;
    }
    if (readTurn() || readYieldRequest()) return; // never start her while a turn is held: read it fresh right before
    waitAfterTurn = false;
    doLaunch('graphics card free');
  }

  function status() {
    return { mode, allow: allow(), running: running(), up: !!bridge?.up, pid: appPid(), leaving: !!leaving, launching: !!launching,
      blockers: blockers(), held, yieldRequest: yreq ? { by: yreq.by, job: yreq.job } : null, guard, still: trip.still, voice: !trip.commit, lastLeave, lastBack };
  }

  let timer = null;
  const keeper = {
    allow,
    status,
    on: (t, f) => { ev.on(t, f); return keeper; },
    get still() { return trip.still; },
    get voiceOk() { return !trip.commit; },
    attach(b) {
      bridge = b;
      let helloPid = null;
      b.on('hello', (m) => { if (m.pid) { helloPid = m.pid; setYield(mode === 'stay' ? null : m.pid); } ev.emit('status', status()); });
      b.on('down', () => {
        if (!leaving) waitAfterTurn = true; // she closed or crashed on her own: no instant relaunch loop
        const was = helloPid;
        setTimeout(async () => { if (!bridge.up && !(await pidAlive(was))) setYield(null); }, 1500);
        ev.emit('status', status());
      });
      b.on('stats', (m) => { if (m.vramMB > needMB) needMB = Math.round(m.vramMB); });
      log(`keeper: face ${mode}; Tank dir ${TANK_DIR}`);
      timer = setInterval(() => { tick().catch((e) => log('keeper:', e.message)); }, YIELD_EVERY_MS);
      timer.unref?.();
      return keeper;
    },
    setMode(m, by = '') {
      m = faceMode(m);
      if (m === mode) return status();
      mode = m; writeFaceMode(m, by);
      setYield(m === 'stay' ? null : (bridge?.up && appPid()) || null); // stay: Tank may not close her
      log(`face: ${m}${by ? ` (by ${by})` : ''}`);
      waitAfterTurn = false; clearSince = null; lastLaunchFail = 0; // full again: she comes back as soon as there is room
      ev.emit('status', status());
      tick().catch(() => {});
      return status();
    },
    /** Stops the keeper. With leave: true she also closes. */
    async close({ leave = false } = {}) { closed = true; clearInterval(timer); if (leave && running()) await stepAside('Oracle stopping'); },
  };
  return keeper;
}

// ── --relay: runs on Windows' node.exe, started by the bridge under WSL ──
async function relay(port, keyFile) {
  const { default: WebSocket } = await import('ws');
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  const key = fs.readFileSync(keyFile, 'utf8').trim();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/face`, { headers: { 'X-Oracle-Key': key }, handshakeTimeout: 3000 });
  const pending = [];
  ws.on('open', () => { out({ type: '_link', up: true }); for (const p of pending.splice(0)) ws.send(p); });
  ws.on('message', (d) => process.stdout.write(String(d) + '\n'));
  ws.on('close', (code) => { out({ type: '_link', up: false, why: `closed ${code}` }); process.exit(0); });
  ws.on('error', (e) => { out({ type: '_link', up: false, why: e.message }); process.exit(0); });
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    if (ws.readyState === 1) ws.send(line); else pending.push(line);
  }).on('close', () => { try { ws.close(); } catch { /* */ } setTimeout(() => process.exit(0), 500); });
}

if (process.argv[2] === '--relay' && fileURLToPath(import.meta.url).toLowerCase() === path.resolve(process.argv[1]).toLowerCase()) {
  relay(Number(process.argv[3]) || FACE_PORT, process.argv[4] || KEY_FILE).catch((e) => { process.stdout.write(JSON.stringify({ type: '_link', up: false, why: e.message }) + '\n'); process.exit(1); });
}
