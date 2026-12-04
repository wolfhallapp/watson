// The live Oracle's link to her presence face (front door step 4, merged 12/3 on Horace's "1. A").
// The Face Lab (server/facelab.js, its own process on 127.0.0.1:8790) owns her Turbo voice, the word timing, the
// keeper (Tank turns, guards, full | lite) and the bridge to the OracleFace app. This module is a small ws client
// of it: a reply the Oracle would speak on the PC is handed to the lab, which voices it phrase by phrase through her
// face; the page stays silent and shows the text. When the lab or her face isn't up, say() returns false and the page
// speaks as before.
//
//   const face = createFaceLink({ log, onEvent });
//   face.say(text) -> true if her face will speak it      face.state('thinking'|'listening'|'idle'|'waking'|'asleep')
//   face.wake()    face.mode('full'|'lite'|'stay')    face.cut()    face.status() -> { lab, up, asleep, mode, allow, blockers }
// Events (onEvent): { type: 'face_status', ... }, { type: 'face_spoken', turn } (every phrase of the turn has played),
//   { type: 'face_fallback', text } (phrases her face did not play: the page speaks them).
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { DATA_DIR } from './config.js';

const LAB_URL = process.env.ORACLE_FACE_LAB || 'ws://127.0.0.1:8790/facelab/ws';
const KEY_FILE = process.env.ORACLE_FACE_KEY_FILE || path.join(DATA_DIR, 'facelab', 'lab.key');
const WAKE_MS = Number(process.env.ORACLE_FACE_WAKE_MS || 2500); // eyes open before her first word
// She launches asleep (the keeper's FACE_ARGS carry -OracleAsleep=1): the first reply after a launch wakes her first.
const ASLEEP_ON_LAUNCH = process.env.ORACLE_FACE_ASLEEP !== '0';
const MOODS = /^\s*\[(warm|amused|serious|concerned|whisper|delighted)\]/i;

/** Plain spoken text for her voice: no markdown, links or code; a mood tag at the start if there is none. */
export function faceText(text) {
  let t = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'the link')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/[*_~>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return '';
  if (!MOODS.test(t)) t = `[warm] ${t}`;
  return t.slice(0, 1500);
}

export function createFaceLink({ log = (...a) => console.log('  Face:', ...a), onEvent = () => {} } = {}) {
  let ws = null, open = false, closed = false, retry = null;
  let up = false, pid = null, asleep = false, st = null;
  let turn = null; // { id, clips: Map(n -> {text, faceApp, done}), made: bool, spoken: bool }
  let pendingSay = null;
  let queue = []; // later text blocks of the same reply wait for the current one (a new say never cuts her mid-sentence)
  const emit = (e) => { try { onEvent(e); } catch (err) { log('event:', err.message); } };
  const status = () => ({ lab: open, up, pid, asleep, mode: st?.mode || null, allow: st ? st.allow : up, blockers: st?.blockers || [], leaving: !!st?.leaving, launching: !!st?.launching });
  const pushStatus = () => emit({ type: 'face_status', ...status() });
  const send = (o) => { if (open && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(o)); return true; } return false; };

  function connect() {
    if (closed) return;
    let key = '';
    try { key = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { retry = setTimeout(connect, 15000); return; }
    ws = new WebSocket(`${LAB_URL}?k=${encodeURIComponent(key)}`);
    ws.on('open', () => { open = true; log('linked to the Face Lab'); send({ type: 'warm' }); pushStatus(); });
    ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } onLab(m); });
    ws.on('close', () => {
      const was = open; open = false; up = false; st = null;
      if (was) { log('Face Lab link closed'); failTurn(); pushStatus(); }
      if (!closed) retry = setTimeout(connect, 5000);
    });
    ws.on('error', () => { /* close follows */ });
  }

  function setUp(isUp, newPid) {
    if (isUp && newPid && newPid !== pid && ASLEEP_ON_LAUNCH) asleep = true; // a fresh launch opens asleep
    up = isUp; if (newPid) pid = newPid;
    if (!isUp) { pid = null; failTurn(); }
    pushStatus();
  }
  // Her face left mid-turn (Tank, a guard, lite): whatever she hasn't played, the page speaks.
  function failTurn() {
    if (!turn || turn.spoken) return;
    const rest = [...[...turn.clips.values()].filter((c) => !c.done).map((c) => c.text), ...queue.map((q) => q.replace(/\[\w+\]\s*/g, ''))].join(' ');
    queue = [];
    turn.spoken = true;
    emit({ type: 'face_fallback', turn: turn.id, text: rest });
  }
  function checkSpoken() {
    if (!turn || turn.spoken || !turn.made) return;
    if ([...turn.clips.values()].every((c) => c.done)) { turn.spoken = true; emit({ type: 'face_spoken', turn: turn.id }); if (queue.length) start(queue.shift()); }
  }

  function onLab(m) {
    switch (m.type) {
      case 'hello': st = m.faceStatus || null; setUp(!!m.face); break;
      case 'face': setUp(!!m.up, m.pid); break;
      case 'face-status': st = m; up = !!m.up; pushStatus(); break;
      case 'turn': if (turn && !turn.id) turn.id = m.turn; break;
      case 'clip': {
        if (!turn) break;
        turn.clips.set(m.n, { text: String(m.text || '').replace(/^\[\w+\]\s*/, ''), faceApp: !!m.faceApp, done: !m.faceApp });
        if (!m.faceApp) emit({ type: 'face_fallback', turn: turn.id, text: turn.clips.get(m.n).text, partial: true });
        checkSpoken();
        break;
      }
      case 'face-done': {
        const c = turn && m.turn === turn.id ? turn.clips.get(m.n) : null;
        if (c) { c.done = true; checkSpoken(); }
        break;
      }
      case 'done': if (turn && (!turn.id || m.turn === turn.id)) { turn.made = true; checkSpoken(); } break;
      case 'error': log('lab:', m.message); if (turn && !turn.made) { turn.made = true; failTurn(); } break;
      default: break;
    }
  }

  function start(t) {
    clearTimeout(pendingSay);
    turn = { id: null, clips: new Map(), made: false, spoken: false };
    const go = () => { if (!send({ type: 'say', text: t })) failTurn(); };
    if (asleep) { link.wake(); pendingSay = setTimeout(go, WAKE_MS); } else go();
  }
  const ready = () => open && up && (st ? st.allow !== false : true);
  const link = {
    status,
    ready,
    /** Hand a reply to her face. Returns false (the page speaks it) if the lab or her face isn't up. */
    say(text) {
      const t = faceText(text);
      if (!t || !ready()) return false;
      if (turn && !turn.spoken) { queue.push(t); return true; } // the reply's next block plays after this one
      start(t);
      return true;
    },
    state(s) { if (asleep && s !== 'waking') return; send({ type: 'face', op: 'state', state: s }); },
    wake() { asleep = false; const ok = send({ type: 'face', op: 'state', state: 'waking' }); pushStatus(); return ok; },
    sleep() { asleep = true; const ok = send({ type: 'face', op: 'state', state: 'asleep' }); pushStatus(); return ok; },
    mode(m) { return send({ type: 'face', op: 'mode', mode: ['lite', 'stay'].includes(m) ? m : 'full' }); },
    cut() { clearTimeout(pendingSay); queue = []; if (turn) turn.spoken = true; return send({ type: 'face', op: 'cut' }); },
    refresh() { return send({ type: 'face', op: 'status' }); },
    /** The agent finished: back to idle unless she is still speaking a reply. */
    settle() { if (!turn || turn.spoken) link.state('idle'); },
    close() { closed = true; clearTimeout(retry); try { ws?.close(); } catch { /* */ } },
  };
  connect();
  return link;
}
