// D&D night (12/12): the DM narrator and table mode.
//
// The narrator watches GET /dnd/state on the Wolf Hall worker and sends every NEW DM line to the Oracle's page, once,
// in order, to be spoken in the Dungeon Master's voice (tts.js DM_VOICE: deep, slow, in a cavern). Roll lines are said
// briefly in her own voice ("Serena rolls 16."). The page queues them behind her own speech, so nobody talks over anyone.
// The ids already seen are kept in data/dnd/narrator.json, so a restart never reads old lines again.
//
// Table mode: "Oracle, take us to the table" and from then on Horace's words go straight to POST /dnd/act (no Claude
// turn), as the first seated hero he names (Rumble when he names none). "Leave the table" / "table mode off", or asking
// her something that isn't the game ("what's the weather"), ends it. It ends by itself after 45 quiet minutes.
//
// The worker key is read here, from the git-ignored .worker-key, for each request. It is never logged and never sent
// to a page. Polling runs fast only while it's needed: table mode on, or the Oracle just ran dnd-act (a 20-minute
// window). Every new line in the game log, from any source, stretches that window (12/13: on 12/12 the game went on
// from the TV chat box and mic and the narrator stopped 20 minutes after her last relay). When nothing is going on, a
// sentinel looks once every 2 minutes (DND_SENTINEL_MS, 0 = off; ~720 requests a day) so a game started from the TV
// wakes the narrator too. It reads only lines newer than its previous look, never older ones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { DM_VOICE, DM_SPEED } from './tts.js';
import { heroesOf, routeTable, tablePhrase } from '../public/dnd-who.js';

export const DND_WORKER = process.env.DND_WORKER_URL || 'https://wolf-hall.hall-horace.workers.dev';
export const FAST_MS = 1500;            // right after a move, while the DM is answering
export const SLOW_MS = 5000;            // at the table but quiet (GET /dnd/state is ~100 KB, so not every 1.5 s all night)
export const FAST_FOR_MS = 3 * 60 * 1000;
export const NUDGE_FOR_MS = 20 * 60 * 1000;
export const TABLE_IDLE_MS = 45 * 60 * 1000;
export const SENTINEL_MS = 2 * 60 * 1000; // the quiet-time look for a game started from the TV
/** DND_SENTINEL_MS overrides the sentinel's gap; 0 turns it off. Never faster than 30 s (Cloudflare request budget). */
export function sentinelMs(env = process.env) {
  const raw = env.DND_SENTINEL_MS;
  if (raw == null || raw === '') return SENTINEL_MS;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < 0) return SENTINEL_MS;
  return v === 0 ? 0 : Math.max(30000, v);
}
const SEEN_KEEP = 400;                  // the log keeps 200 lines; twice that is plenty

/** Where the key may live: the D&D worktree first, then the app repo. WOLF_HALL_WORKER_KEY overrides both. */
export function keyFiles(home = os.homedir()) {
  return [process.env.DND_WORKER_KEY_FILE, path.join(home, 'wt', 'wh-dnd', '.worker-key'), path.join(home, 'projects', 'wolf-hall-app', '.worker-key')].filter(Boolean);
}
export function readKey(files = keyFiles()) {
  if (process.env.WOLF_HALL_WORKER_KEY?.trim()) return process.env.WOLF_HALL_WORKER_KEY.trim();
  for (const f of files) {
    try { const k = fs.readFileSync(f, 'utf8').trim(); if (k) return k; } catch { /* next */ }
  }
  throw new Error('no Wolf Hall worker key (.worker-key)');
}

/** True only when she actually runs a move ("Run: bash scripts/dnd-act.sh ..."). A grep or read that merely names the
 *  script must not wake the narrator: on 12/12 that kept it polling GET /dnd/state all morning (Cloudflare 75% alert). */
export function isDndRelay(text) {
  return /^Run: (?:cd \S+ (?:&&|;) )?bash \S*dnd-act\.sh\b/.test(String(text || ''));
}

/** "Serena rolls 16." A natural 20 or 1 is called out. */
export function rollSpeech(e) {
  const who = String(e.who || '').trim() || 'Someone';
  let total = e.total;
  if (total == null) { const m = String(e.text || '').match(/= (-?\d+)/); total = m ? Number(m[1]) : null; }
  if (total == null) return '';
  const nat = e.nat === 20 || /NATURAL 20/.test(e.text || '') ? ', a natural twenty!' : e.nat === 1 || /natural 1\b/.test(e.text || '') ? ', a natural one.' : '.';
  return `${who} rolls ${total}${nat}`;
}

/**
 * The seen-id queue. Given the log and what was seen before, returns the new lines (oldest first) and the updated memory.
 * The first look ever only remembers what's there: old lines are never read out. `since` (ms): lines from before the
 * narrator started watching this time are old too (a game played in the app while it wasn't watching stays unread).
 * mem: { primed, lastId, lastAt, seen: [ids] }
 */
export function takeNew(log, mem = {}, { since = 0 } = {}) {
  const lines = (Array.isArray(log) ? log : []).filter((e) => e && e.id);
  const seen = new Set(mem.seen || []);
  const old = (e) => (mem.lastAt && Number(e.at) < mem.lastAt - 10 * 60 * 1000) || (since && Number(e.at) < since);
  const fresh = mem.primed ? lines.filter((e) => !seen.has(e.id) && !old(e)) : [];
  for (const e of lines) seen.add(e.id);
  const last = lines[lines.length - 1];
  const keep = [...seen].slice(-SEEN_KEEP);
  return {
    fresh,
    mem: { primed: true, lastId: last ? last.id : mem.lastId || null, lastAt: Math.max(Number(mem.lastAt) || 0, ...lines.map((e) => Number(e.at) || 0)), seen: keep },
  };
}

/** What to say for the new lines: DM narration in his voice, a few rolls in hers. Player and system lines stay quiet. */
export function toSpeech(fresh, { maxRolls = 3 } = {}) {
  const out = [];
  let rolls = 0, skipped = 0;
  for (const e of fresh) {
    if (e.k === 'dm' && String(e.text || '').trim()) {
      if (skipped) { out.push({ kind: 'roll', text: `And ${skipped} more roll${skipped === 1 ? '' : 's'}.` }); skipped = 0; }
      out.push({ kind: 'dm', id: e.id, text: String(e.text).trim() });
      rolls = 0;
    } else if (e.k === 'roll') {
      const t = rollSpeech(e);
      if (!t) continue;
      if (rolls < maxRolls) { out.push({ kind: 'roll', id: e.id, text: t }); rolls++; } else skipped++;
    }
  }
  if (skipped) out.push({ kind: 'roll', text: `And ${skipped} more roll${skipped === 1 ? '' : 's'}.` });
  return out;
}

/** Every DM line is spoken in this voice; DND_DM_VOICE picks another (e.g. kk:am_onyx~0.86~dm). */
export const dmVoice = () => process.env.DND_DM_VOICE || DM_VOICE;

export function createDndTable({ fetchImpl = (...a) => fetch(...a), key = () => readKey(), file = path.join(DATA_DIR, 'dnd', 'narrator.json'),
  now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms).unref?.() ?? null, clearTimer = (t) => clearTimeout(t), log = console,
  sentinel = sentinelMs() } = {}) {
  let broadcast = () => {};
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  let mem = saved.mem || {};
  let on = !!saved.table?.on && now() - (Number(saved.table.at) || 0) < TABLE_IDLE_MS;
  let lastActivity = on ? Number(saved.table.at) || now() : 0;
  let watchFrom = on ? now() - 2 * 60 * 1000 : 0;
  let fastUntil = 0, nudgedUntil = 0, timer = null, polling = false, failures = 0, started = false, stopped = false;
  let lastLook = 0; // when the sentinel last looked (its next look reads only lines newer than this)
  let heroes = [];
  let chain = Promise.resolve(), pending = 0, busy = false;

  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ mem, table: { on, at: lastActivity || now() } }));
    } catch (e) { log.warn?.('  D&D narrator: could not save:', e.message); }
  };
  const heroNames = () => heroes.map((h) => h.short);
  const say = (text) => broadcast({ type: 'dnd_say', kind: 'oracle', text });
  const tableEvent = () => broadcast({ type: 'dnd_table', on, heroes: heroNames(), busy });

  async function worker(method, p, body) {
    const r = await fetchImpl(DND_WORKER + p, {
      method, headers: { 'X-Worker-Key': key(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(method === 'POST' ? 180000 : 20000),
    });
    let j = null; try { j = await r.json(); } catch { /* not JSON */ }
    if (!r.ok || !j?.ok) throw new Error(j?.error || `the worker answered ${r.status}`);
    return j;
  }

  const active = () => on || now() < nudgedUntil;
  function schedule(ms) {
    if (timer) clearTimer(timer);
    timer = null;
    if (stopped) return;
    if (!active()) {
      if (!started || !sentinel) return;
      timer = setTimer(() => { timer = null; look().finally(() => schedule()); }, sentinel * (failures >= 3 ? 3 : 1));
      return;
    }
    lastLook = 0;
    const wait = ms ?? (now() < fastUntil ? FAST_MS : SLOW_MS) * (failures >= 3 ? 3 : 1);
    timer = setTimer(() => { timer = null; poll().finally(() => schedule()); }, wait);
  }

  /** The sentinel's quiet-time look: anything new since its previous look (a move from the TV) wakes the narrator and
   *  is spoken; anything older stays unread. Returns the speech items sent (for tests). */
  async function look() {
    if (active()) return poll();
    const t = now();
    watchFrom = lastLook || t - (sentinel || SENTINEL_MS);
    lastLook = t;
    return poll();
  }

  /** Speak the new lines in a game state (from GET /dnd/state or a POST /dnd/act reply). Returns the speech items sent. */
  function speakNew(state) {
    const h = heroesOf(state);
    if (h.length) heroes = h;
    const r = takeNew(state?.log, mem, { since: watchFrom });
    mem = r.mem;
    // Any new line (a move typed or said on the TV, a roll, the DM) keeps the narrator watching for another 20 minutes.
    if (r.fresh.length) { lastActivity = now(); fastUntil = Math.max(fastUntil, now() + FAST_FOR_MS); nudgedUntil = Math.max(nudgedUntil, now() + NUDGE_FOR_MS); }
    const items = toSpeech(r.fresh);
    for (const it of items) {
      broadcast(it.kind === 'dm' ? { type: 'dnd_say', kind: 'dm', id: it.id, text: it.text, voice: dmVoice(), speed: DM_SPEED } : { type: 'dnd_say', kind: 'roll', text: it.text });
    }
    if (r.fresh.length || !saved.mem) { save(); saved.mem = mem; }
    if (on && now() - lastActivity > TABLE_IDLE_MS) setTable(false, 'Nobody has played for 45 minutes, so I left the table.');
    return items;
  }

  /** One look at the game: speak the new lines. Returns the speech items sent (for tests). */
  async function poll() {
    if (polling) return [];
    polling = true;
    try {
      const j = await worker('GET', '/dnd/state');
      failures = 0;
      return speakNew(j.state);
    } catch (e) {
      failures++;
      if (failures === 5) log.warn?.('  D&D narrator: GET /dnd/state keeps failing:', e.message);
      if (failures === 5 && on) broadcast({ type: 'notice', text: `The D&D narrator can't reach the game: ${e.message}` });
      return [];
    } finally { polling = false; }
  }

  function setTable(next, line) {
    if (next && !active()) watchFrom = now() - 60 * 1000;
    on = !!next;
    lastActivity = now();
    if (on) fastUntil = now() + FAST_FOR_MS;
    save();
    tableEvent();
    if (line) say(line);
    schedule(on ? 0 : undefined);
    return on;
  }

  async function ensureHeroes() {
    if (heroes.length) return;
    try { const j = await worker('GET', '/dnd/state'); heroes = heroesOf(j.state); if (!mem.primed) { mem = takeNew(j.state?.log, mem).mem; save(); } } catch { /* Rumble by default */ }
  }

  /** Send one move to the DM. Moves go one at a time, in order; his answer arrives through the narrator. */
  function act(r) {
    if (pending >= 3) { say('Hold on, the Dungeon Master is still answering.'); return Promise.resolve(false); }
    pending++;
    lastActivity = now();
    const run = async () => {
      busy = true; tableEvent();
      fastUntil = now() + FAST_FOR_MS;
      schedule(FAST_MS);
      let spoke = false;
      try {
        const body = r.kind ? { kind: r.kind, ...(r.text ? { text: r.text } : {}) } : { text: r.text, who: r.who };
        const j = await worker('POST', '/dnd/act', body);
        // Faster (12/12): the reply already carries the game state with his answer, so speak it straight from there
        // instead of another GET /dnd/state over Starlink.
        if (j.state?.log) { speakNew(j.state); spoke = true; }
        return true;
      } catch (e) {
        say(`The Dungeon Master didn't answer: ${e.message}.`);
        return false;
      } finally {
        pending--; busy = pending > 0; tableEvent();
        lastActivity = now(); fastUntil = now() + FAST_FOR_MS;
        if (!spoke) await poll(); // speak his answer now, not on the next tick
        schedule();
      }
    };
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
  }

  return {
    /** Give it the Oracle page's broadcast and start (polls only while table mode is on or after a nudge). */
    attach(fn) { broadcast = fn || (() => {}); if (!started) { started = true; if (on) { fastUntil = now() + FAST_FOR_MS; schedule(0); } else schedule(); } },
    /** The Oracle just ran dnd-act: watch the game for a while so the DM's answer is spoken. */
    nudge() { const was = active(); if (!was) watchFrom = now() - 60 * 1000; nudgedUntil = now() + NUDGE_FOR_MS; fastUntil = now() + FAST_FOR_MS; if ((!timer || !was) && !polling) schedule(FAST_MS); },
    status() { return { on, busy, heroes: heroNames(), watching: active(), lastSeen: mem.lastId || null }; },
    setTable,
    poll,
    look,
    /**
     * Horace's words, before Claude sees them. Returns:
     *   { handled: true }               table mode took it (turned on or off, or sent to the DM)
     *   { handled: false, text }        give `text` to the Oracle as usual (table mode may have just ended)
     * via: 'table' when a hero's name woke the page.
     */
    async handle(text, { via = '' } = {}) {
      const t = String(text || '');
      if (!on) {
        if (tablePhrase(t) !== 'on') return { handled: false, text: t };
        await ensureHeroes();
        setTable(true, `Taking you to the table. Speak as your heroes${heroes.length ? `: ${heroNames().join(', ')}` : ''}. Say "leave the table" when you're done.`);
        return { handled: true };
      }
      if (tablePhrase(t) === 'on') { say("We're already at the table."); return { handled: true }; }
      await ensureHeroes();
      const r = routeTable(t, heroes, { via });
      if (r.action === 'off') { setTable(false, 'Leaving the table. I\'m back with you, Neo.'); return { handled: true }; }
      if (r.action === 'oracle') { setTable(false); broadcast({ type: 'notice', text: 'Left the table: that one was for the Oracle.' }); return { handled: false, text: r.text }; }
      if (r.action === 'ignore') return { handled: true };
      act(r);
      return { handled: true, who: r.who || null, kind: r.kind || null };
    },
    /** For tests: wait until queued moves are done. */
    idle() { return chain; },
    stop() { stopped = true; if (timer) clearTimer(timer); timer = null; nudgedUntil = 0; },
  };
}

/** The Oracle's one narrator (index.js attaches the page broadcast; the dnd_table tool reads and flips it). */
export const dndTable = createDndTable();
