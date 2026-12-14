// Her status wall (12/3/2026, Horace's 2C, face off for a while): a small strip on top of her desk with the weather
// at the house, what she is doing, the crew cards and what's next. Read-only: it only reads what is already here
// (the board outbox, reminders, her busy state, waiting approvals) plus the same NWS weather as the briefing.
import fs from 'node:fs';
import path from 'node:path';
import { houseWeather } from './weather.js';

/** The newest crew cards from crew\board-outbox.jsonl, each with its latest status. active: only jobs still running. */
export function crewCards(file, n = 4, bytes = 256 * 1024, { active = false } = {}) {
  let text = '';
  try {
    const size = fs.statSync(file).size, start = Math.max(0, size - bytes);
    const fd = fs.openSync(file, 'r');
    try { const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return []; }
  const cards = new Map();
  for (const line of text.split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (!e?.path?.startsWith('cards/') || !e.value) continue;
    const id = e.path.slice(6);
    const was = cards.get(id);
    if (e.op === 'write') { cards.delete(id); cards.set(id, { id, title: e.value.title || id, owner: e.value.owner || '', status: e.value.status || 'open', at: e.at }); }
    else if (was) Object.assign(was, { status: e.value.status || was.status, at: e.at });
  }
  const list = [...cards.values()];
  return (active ? list.filter((c) => c.status === 'running') : list).slice(-n).reverse();
}

/** The next few reminders still to come. */
export function nextReminders(list, now = new Date(), n = 3) {
  return (Array.isArray(list) ? list : [])
    .filter((r) => r && r.due && new Date(r.due) > now)
    .sort((a, b) => new Date(a.due) - new Date(b.due))
    .slice(0, n)
    .map((r) => ({ due: r.due, text: String(r.text || '').slice(0, 90) }));
}

/** One line for "she is": waiting on his tap beats working beats free. */
export function herState({ busy = false, approvals = [], live = null } = {}) {
  const mine = approvals.filter(Boolean);
  if (mine.length) return { kind: 'waiting', text: `Waiting on your tap: ${String(mine[0].title || mine[0].reason || 'an approval').slice(0, 90)}${mine.length > 1 ? ` (+${mine.length - 1} more)` : ''}` };
  // 12/12 live line: what she is doing in plain words, how long, her ETA, and "might be stuck" (server/live-line.js)
  if (busy && live?.busy) {
    const stuck = !!live.stall?.stalled;
    return {
      kind: stuck ? 'stuck' : 'working',
      text: live.doing || 'Working on it',
      live: { elapsedMs: live.elapsedMs, etaMinutes: live.etaMinutes, etaElapsedMs: live.etaElapsedMs, quietMs: live.quietMs, helpers: live.helpers || 0, stall: live.stall },
    };
  }
  if (busy) return { kind: 'working', text: 'Working on it' };
  return { kind: 'free', text: 'Free, listening for you' };
}

let weatherCache = { at: 0, value: null };
const WEATHER_MS = 15 * 60 * 1000;
export async function weatherNow(get, nowMs) {
  if (weatherCache.value && nowMs - weatherCache.at < WEATHER_MS) return weatherCache.value;
  try {
    const w = await get();
    const p = w.periods?.[0];
    weatherCache = { at: nowMs, value: p ? { ok: true, temp: p.temperature, unit: p.temperatureUnit || 'F', text: p.shortForecast || '', wind: [p.windDirection, p.windSpeed].filter(Boolean).join(' ') } : { ok: false } };
  } catch { weatherCache = { at: nowMs, value: { ok: false } }; }
  return weatherCache.value;
}
/** Tests reset the weather cache. */
export function resetWallCache() { weatherCache = { at: 0, value: null }; }

export async function wallState({ crewDir, reminders = [], busy = false, approvals = [], live = null, helpers = [], now = new Date(), getWeather = houseWeather } = {}) {
  return {
    at: now.toISOString(),
    weather: await weatherNow(getWeather, now.getTime()),
    she: herState({ busy, approvals, live }),
    // Horace 12/12: the wall shows only what the crew is working on right now, not finished jobs
    crew: crewDir ? crewCards(path.join(crewDir, 'board-outbox.jsonl'), 6, 256 * 1024, { active: true }) : [],
    next: nextReminders(reminders, now),
    // 12/14 helper watch: her helpers (running, gone quiet, or stopped in the last hour) with what they finished
    helpers: Array.isArray(helpers) ? helpers.slice(0, 6) : [],
  };
}
