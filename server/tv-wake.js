// Is the morning TV wake-up working? (Night Shift 12/11.) scripts/roku-wake.ps1 turns on Big Daddy's TV every morning
// and writes data/roku-wake.log. From 11/06 Windows cut it off at its 5-minute limit almost every morning, before it
// ever reached the TV, so the log shows only "Waking Big Daddy's TV" and nothing told Horace for a month. The system
// check now reads the log and adds one "needs you" line when the newest wake-up didn't finish, failed, couldn't find
// the TV, or hasn't run for two days. Read-only: it never wakes, launches or changes anything.
import fs from 'node:fs';

export const STALE_DAYS = 2;     // no wake-up at all for this many days: say so (the task may be off, or the PC asleep)
export const RUNNING_MIN = 10;   // a wake-up this new may still be working: say nothing yet

/** The log's text split into wake-ups: [{ at: 'YYYY-MM-DD HH:MM:SS', day, lines: [message, ...] }], oldest first. */
export function parseWakeLog(text) {
  const runs = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = raw.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\s+(.*)$/);
    if (!m) continue;
    if (/^Waking\b/.test(m[3]) || !runs.length) runs.push({ at: `${m[1]} ${m[2]}`, day: m[1], lines: [] });
    runs.at(-1).lines.push(m[3].trim());
  }
  return runs;
}

/** How one wake-up ended: ok | notfound | failed | cut (stopped before it told YouTube to play). */
export function wakeOutcome(run) {
  const ls = run?.lines || [];
  if (ls.some((l) => /^Failed:/.test(l))) return 'failed';
  if (ls.some((l) => /^Couldn't find\b/.test(l))) return 'notfound';
  const ask = ls.find((l) => /^Asked YouTube to play\b/.test(l));
  if (ask) return /\(HTTP 2\d\d\)/.test(ask) ? 'ok' : 'failed';
  return 'cut';
}

// Log times are the PC's own clock (Central), so "now" is put on the same clock before they're compared.
const central = (now) => now.toLocaleString('sv-SE', { timeZone: 'America/Chicago', hour12: false }).replace('T', ' ');
const mins = (a, b) => (Date.parse(b.replace(' ', 'T') + 'Z') - Date.parse(a.replace(' ', 'T') + 'Z')) / 60000;
const say = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

/** The newest wake-up, judged: { status, day, streak, lastOk, words }. words is null when nothing needs Horace. */
export function judgeWake(runs, now = new Date()) {
  const nowC = central(now), today = nowC.slice(0, 10);
  if (!runs?.length) return { status: 'none', day: null, streak: 0, lastOk: null, words: null };
  let list = runs;
  // The newest one may still be working (started a few minutes ago): judge the one before it.
  if (wakeOutcome(list.at(-1)) === 'cut' && mins(list.at(-1).at, nowC) < RUNNING_MIN) list = list.slice(0, -1);
  if (!list.length) return { status: 'running', day: today, streak: 0, lastOk: null, words: null };
  const last = list.at(-1), status = wakeOutcome(last);
  let streak = 0;
  for (let i = list.length - 1; i >= 0 && wakeOutcome(list[i]) !== 'ok'; i--) streak++;
  const okRun = [...list].reverse().find((r) => wakeOutcome(r) === 'ok'), lastOk = okRun ? okRun.day : null;
  const gap = mins(`${last.day} 00:00:00`, `${today} 00:00:00`) / 1440;
  const out = { status, day: last.day, streak, lastOk, words: null };
  if (gap >= STALE_DAYS) {
    out.status = 'stale';
    out.words = `The morning TV wake-up hasn't run since ${say(last.day)}. The PC may have been off, or its Windows task is off.`;
    return out;
  }
  if (status === 'ok') return out;
  const why = status === 'cut' ? 'it was cut off before it reached the TV'
    : status === 'notfound' ? "it couldn't find the TV on the Wi-Fi" : 'it hit an error';
  const run = streak > 1 ? ` That's ${streak} wake-ups in a row` + (lastOk ? `; it last worked ${say(lastOk)}.` : '.') : '';
  out.words = `The morning TV wake-up didn't work on ${say(last.day)}: ${why}.${run}`;
  return out;
}

/** Reads the end of the log (it only grows a few lines a day) and judges it. A missing log means no wake-up is set. */
export function checkTvWake(file, now = new Date(), bytes = 32 * 1024) {
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size, start = Math.max(0, size - bytes), buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      text = buf.toString('utf8');
      if (start > 0) text = text.slice(text.indexOf('\n') + 1); // the first line is probably cut in half
    } finally { fs.closeSync(fd); }
  } catch { return { status: 'none', day: null, streak: 0, lastOk: null, words: null }; }
  return judgeWake(parseWakeLog(text), now);
}
