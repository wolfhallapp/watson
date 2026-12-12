// The news ticker along the bottom of her page (12/12, Horace): Spend Today, the next bill, casino bonuses ready, crew
// jobs running, the next reminder, the weather, the Night Shift and the phone backup's progress. One read-only route,
// GET /desk/ticker. Cheap on purpose: the whole answer is cached 60 s, and the three Wolf Hall worker reads
// (/spend-today, /upcoming, /gambling/bonus-run, all read-only GETs; never /forecast or /week-budget) are cached 5 min,
// so at most 3 worker calls per 5 minutes however many pages are open (the worker is on Cloudflare's free plan).
// Every item fails soft: a source that is missing or errors hides its item; never a made-up 0.
import fs from 'node:fs';
import path from 'node:path';
import { crewCards, nextReminders, weatherNow } from './wall.js';

const TZ = 'America/Chicago';
const money = (x) => '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: Number(x) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const dayOf = (d) => d.toLocaleDateString('en-CA', { timeZone: TZ });

/** "2026-12-14" -> "today" / "tomorrow" / "Mon Dec 14", seen from `now` in Central time. */
export function whenDay(iso, now = new Date()) {
  const today = dayOf(now);
  const tomorrow = dayOf(new Date(now.getTime() + 864e5));
  if (iso === today) return 'today';
  if (iso === tomorrow) return 'tomorrow';
  if (iso < today) return 'overdue';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
const clock = (iso) => new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const hm = (mins) => { const h = Math.floor(mins / 60) % 24, m = mins % 60; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };

/** The last "Transferred:" byte line of an rclone log -> "12% (1.2 GiB of 10 GiB), ETA 35m", or null. */
export function uploadProgress(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => /Transferred:/.test(l));
  if (!lines.length) return null;
  const bytes = lines.filter((l) => /[KMGT]?i?B\b/.test(l)).pop() || lines.pop();
  const m = /Transferred:\s*([^,]+?)\s*\/\s*([^,]+?),\s*(\d{1,3})%(?:,\s*[^,]*?,\s*ETA\s*(\S+))?/.exec(bytes);
  if (!m) return null;
  const eta = m[4] && m[4] !== '-' ? `, ETA ${m[4]}` : '';
  return `${m[3]}% (${m[1].trim()} of ${m[2].trim()})${eta}`;
}

/**
 * The ticker's items from whatever sources answered. Pure: tests pass mocks.
 * src: { spend, upcoming, casino, crew, reminders, weather, night, upload } (each may be null/undefined)
 */
export function buildTickerItems(src = {}, now = new Date()) {
  const items = [];
  const s = src.spend;
  if (s && s.ok !== false) {
    if (s.short === true) items.push({ kind: 'spend', text: `Hold off spending today${isNum(s.shortBy) && s.shortBy > 0 ? ` (the Pool runs ${money(s.shortBy)} short)` : ''}` });
    else if (s.short === false && isNum(s.daily)) items.push({ kind: 'spend', text: `Today you can spend ${money(s.daily)}` });
  }
  const up = src.upcoming;
  if (up && up.ok !== false && Array.isArray(up.items)) {
    const today = dayOf(now);
    const next = up.items.filter((b) => b && b.name && isNum(b.amount) && b.date && !b.kept && b.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (next) items.push({ kind: 'bill', text: `Next bill: ${String(next.name).slice(0, 40)} ${money(next.amount)}, ${whenDay(next.date, now)}` });
  }
  const c = src.casino;
  if (c && c.ok !== false && isNum(c.counts?.readyNow)) {
    const n = c.counts.readyNow;
    items.push({ kind: 'casino', text: n ? `${n} free casino bonus${n === 1 ? '' : 'es'} ready` : 'No casino bonuses ready right now' });
  }
  if (Array.isArray(src.crew) && src.crew.length) {
    const names = src.crew.slice(0, 3).map((j) => `${j.owner || 'Crew'}: ${String(j.title || '').slice(0, 50)}`);
    items.push({ kind: 'crew', text: `Crew working on ${names.join(' · ')}${src.crew.length > 3 ? ` (+${src.crew.length - 3})` : ''}` });
  }
  const r = (src.reminders || [])[0];
  if (r?.due) items.push({ kind: 'reminder', text: `Next reminder ${whenDay(dayOf(new Date(r.due)), now) === 'today' ? clock(r.due) : `${whenDay(dayOf(new Date(r.due)), now)} ${clock(r.due)}`}: ${r.text}` });
  const w = src.weather;
  if (w?.ok && isNum(w.temp)) items.push({ kind: 'weather', text: `The Land: ${w.temp}°${w.text ? `, ${w.text}` : ''}${w.wind ? `, wind ${w.wind}` : ''}` });
  const n = src.night;
  if (n) {
    if (n.running) items.push({ kind: 'night', text: 'Night Shift: working now' });
    else if (n.inWindow) items.push({ kind: 'night', text: `Night Shift: between jobs, window until ${hm(n.end)}` });
    else if (isNum(n.start)) items.push({ kind: 'night', text: `Night Shift: next window ${hm(n.start)}` });
  }
  if (src.upload) items.push({ kind: 'upload', text: `Phone backup: ${src.upload}` });
  return items;
}

/** Is `now` inside a { start, end } window (minutes after midnight Central; may wrap past midnight)? */
export function inWindow(win, now = new Date()) {
  if (!win || !isNum(win.start) || !isNum(win.end)) return false;
  const [h, m] = now.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
  const t = (h % 24) * 60 + m;
  return win.start <= win.end ? t >= win.start && t < win.end : t >= win.start || t < win.end;
}

const MONEY_MS = 5 * 60 * 1000;
const ANSWER_MS = 60 * 1000;
const UPLOAD_MAX_AGE_MS = 2 * 60 * 60 * 1000; // an old log is not "progress"

/**
 * The ticker with its caches. deps: { workerGet(path) -> {status, body}, crewDir, reminders(), nightRunning(), nightWindow(),
 * uploadLog, getWeather, now() }.
 */
export function makeTicker(deps) {
  const now = deps.now || (() => new Date());
  const reads = { '/spend-today': { at: 0, value: null }, '/upcoming': { at: 0, value: null }, '/gambling/bonus-run': { at: 0, value: null } };
  let answer = { at: 0, value: null };
  let inflight = null;

  async function workerRead(p, t) {
    const c = reads[p];
    if (c.at && t - c.at < MONEY_MS) return c.value;
    c.at = t; // a failure also waits 5 minutes before the next try
    try {
      const r = await deps.workerGet(p);
      c.value = r.status < 400 ? JSON.parse(r.body) : null;
    } catch { c.value = null; }
    return c.value;
  }
  function upload(t) {
    if (!deps.uploadLog) return null;
    try {
      const st = fs.statSync(deps.uploadLog);
      if (t - st.mtimeMs > UPLOAD_MAX_AGE_MS) return null;
      const size = st.size, start = Math.max(0, size - 64 * 1024);
      const fd = fs.openSync(deps.uploadLog, 'r');
      try { const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start); return uploadProgress(buf.toString('utf8')); } finally { fs.closeSync(fd); }
    } catch { return null; }
  }
  async function build() {
    const d = now(), t = d.getTime();
    const [spend, upcoming, casino, weather] = await Promise.all([
      workerRead('/spend-today', t), workerRead('/upcoming', t), workerRead('/gambling/bonus-run', t),
      deps.getWeather ? weatherNow(deps.getWeather, t).catch(() => null) : null,
    ]);
    let crew = [];
    try { const dir = typeof deps.crewDir === 'function' ? deps.crewDir() : deps.crewDir; crew = dir ? crewCards(path.join(dir, 'board-outbox.jsonl'), 6, 256 * 1024, { active: true }) : []; } catch {}
    let night = null;
    try { const win = deps.nightWindow?.(); night = { running: !!deps.nightRunning?.(), inWindow: inWindow(win, d), start: win?.start, end: win?.end }; } catch {}
    let reminders = [];
    try { reminders = nextReminders(deps.reminders?.() || [], d, 1); } catch {}
    const items = buildTickerItems({ spend, upcoming, casino, crew, reminders, weather, night, upload: upload(t) }, d);
    return { at: d.toISOString(), items };
  }
  return {
    async get() {
      const t = now().getTime();
      if (answer.value && t - answer.at < ANSWER_MS) return answer.value;
      if (!inflight) inflight = build().then((v) => { answer = { at: t, value: v }; return v; }).finally(() => { inflight = null; });
      return inflight;
    },
  };
}
