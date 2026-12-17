// The Night Shift panel (12/12, Horace: "replace the little square with the list of what the night shift will be
// working on tonight and every night"). Read-only: the open items of data/night-queue.md top to bottom, which ones it
// takes TONIGHT, its window and the newest report line. Served by GET /desk/night; nothing here writes anywhere.
//
// How the runner picks (server/routines.js, routine nightShift): each run takes the FIRST unchecked task, skipping
// one gated "(only on or after YYYY-MM-DD)" until that date; it ticks the task off, and is started again for the
// next one while its window and the usage meter allow. A task that says "it repeats" stays unchecked, so the runs
// after it keep taking it and nothing below it is reached that night. The memory note says "up to two queued tasks"
// a night but since 12/14 it runs nonstop 9 PM-7 AM (about 10 tasks), so up to TONIGHT_MAX are marked Tonight (Horace 12/16).
import fs from 'node:fs';
import path from 'node:path';
import { openQueueItems } from './system-state.js';

export const TONIGHT_MAX = 12;
const TZ = 'America/Chicago';
const dayOf = (d) => d.toLocaleDateString('en-CA', { timeZone: TZ });

/** "(only on or after 2026-12-15 ...)" / "(after 2026-12-15)" / "not before 2026-12-15" -> "2026-12-15", else null. */
export function gateDate(text) {
  const m = /\b(?:on or after|after|not before|from)\s+(\d{4}-\d{2}-\d{2})\b/i.exec(String(text || ''));
  return m ? m[1] : null;
}
/** Does this task stay unchecked after a run ("Leave this task unchecked: it repeats")? */
export const repeats = (text) => /\bit repeats\b|leave this task unchecked/i.test(String(text || ''));

/** Drop leading "(...)" notes (balanced, may be long) so the card starts with the task itself. */
function stripLeadingNotes(s) {
  let t = s.trim();
  while (t.startsWith('(')) {
    let depth = 0, i = 0;
    for (; i < t.length; i++) { if (t[i] === '(') depth++; else if (t[i] === ')' && --depth === 0) break; }
    if (depth !== 0) break;
    t = t.slice(i + 1).trim();
  }
  return t;
}
/** A short readable line for the card: the **bold title** if there is one, else the first sentence, max ~120 chars. */
export function shortText(text, max = 120) {
  const raw = String(text || '');
  const bold = /\*\*(.+?)\*\*/.exec(raw);
  let s = bold ? bold[1] : stripLeadingNotes(raw).replace(/\*\*/g, '');
  if (!s) s = raw.replace(/\*\*/g, '');
  if (!bold) { const m = /^(.+?[.!?])(\s|$)/.exec(s); if (m && m[1].length >= 12) s = m[1]; }
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
}

/**
 * The plan from the queue text (pure; tests pass text and a date).
 * -> [{ n, short, full, tonight, gate, repeats }] in queue order.
 */
export function nightPlan(text, now = new Date(), max = TONIGHT_MAX) {
  const today = dayOf(now);
  let taken = 0, stopped = false;
  return openQueueItems(text).map((full, i) => {
    const gate = gateDate(full);
    const waiting = !!gate && gate > today;
    const rep = repeats(full);
    const tonight = !waiting && !stopped && taken < max;
    if (tonight) { taken++; if (rep) stopped = true; }
    return { n: i + 1, short: shortText(full), full: full.replace(/\*\*/g, ''), tonight, gate: waiting ? gate : null, repeats: rep };
  });
}

// ── A stuck queue (12/15, queue task): on 12/14 a repeating task whose list was finished sat first in the queue, so
// every run took it, found nothing to do and stood down, and nothing below it was reached all night. Say so in plain
// words on the panel and in the morning briefing, and when every open task waits for a date past tonight.
/** A report heading that means the run did nothing ("no new work", "stood down", "nothing new started"...). */
export const NOTHING_NEW = /\b(no new work|nothing new|stood down|stopped on purpose|no work|nothing to do)\b/i;
/** "## " headings of the given report texts, oldest first. */
export const reportHeadings = (texts) => texts.flatMap((t) => String(t || '').split(/\r?\n/))
  .filter((l) => /^##\s/.test(l)).map((l) => l.replace(/^##\s+/, '').trim());
const addDay = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** The date the runs of tonight belong to: from noon on it is tomorrow's (they run past midnight into it). */
export const nightOf = (now = new Date()) => { const today = dayOf(now); return Number(now.toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' })) >= 12 ? addDay(today, 1) : today; };

/**
 * One plain warning line, or null (pure). items: nightPlan() output; headings: reportHeadings() of the newest
 * reports; runs: how many of the last runs must have found nothing new.
 */
export function stuckLine(items, headings, now = new Date(), runs = 3) {
  if (!Array.isArray(items) || !items.length) return null;
  const night = nightOf(now);
  const gates = items.map((i) => gateDate(i.full));
  if (gates.every((g) => g && g > night)) {
    const next = gates.sort()[0];
    return `The Night Shift queue is stuck: all ${items.length} open task${items.length === 1 ? ' waits' : 's wait'} for a later date (the first opens ${next}), so tonight's runs have nothing to take. Add a task or move a date.`;
  }
  const first = items.find((i, k) => !(gates[k] && gates[k] > night));
  const tail = (headings || []).slice(-runs);
  if (first?.repeats && tail.length === runs && tail.every((h) => NOTHING_NEW.test(h))) {
    const below = items.length - 1 - items.indexOf(first);
    return `The Night Shift queue is stuck: the first open task, "${first.short}", repeats, and the last ${runs} runs found nothing new in it${below > 0 ? `, so the ${below} task${below === 1 ? '' : 's'} below it never get${below === 1 ? 's' : ''} reached` : ''}. Tick it off or move it down.`;
  }
  return null;
}

const hm = (mins) => { const h = Math.floor(mins / 60) % 24, m = mins % 60; return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };
/** { start, end } minutes after midnight -> "Runs 10 PM–6 AM". */
export const windowLine = (w) => (w && Number.isFinite(w.start) && Number.isFinite(w.end) ? `Runs ${hm(w.start)}–${hm(w.end)}` : null);

/** The newest report's date and a one-line summary (its first "## Task" heading, else its first "## " heading). */
export function reportLine(file, text) {
  const date = (/(\d{4}-\d{2}-\d{2})/.exec(file) || [])[1] || null;
  const heads = String(text || '').split(/\r?\n/).filter((l) => /^##\s/.test(l)).map((l) => l.replace(/^##\s+/, '').trim());
  const h = heads.find((l) => /^task\b/i.test(l)) || heads[0] || '';
  const summary = h.replace(/^task\s*(\([^)]*\))?\s*(#\d+)?\s*[:.-]?\s*/i, '').replace(/\*\*/g, '').trim();
  return date ? { date, summary: summary ? shortText(summary, 140) : null } : null;
}

/** The briefing's line (or null): the same check as the panel, with a moon in front. Never throws. */
export function nightStuckBriefingLine(deps = {}) {
  try { const s = nightPanel(deps).stuck; return s ? '🌙 ' + s : null; } catch { return null; }
}

/** Everything the panel shows. deps: { dataDir, window() -> {start,end} | null, now }. Fails soft per part. */
export function nightPanel({ dataDir, window: win, now = new Date() } = {}) {
  const out = { at: now.toISOString(), window: null, report: null, items: null, stuck: null, error: null };
  try { out.window = windowLine(win?.()); } catch {}
  let texts = [];
  try {
    const dir = path.join(dataDir, 'night-reports');
    const files = fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort().slice(-2);
    texts = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
    if (files.length) out.report = reportLine(files.at(-1), texts.at(-1));
  } catch {}
  try { out.items = nightPlan(fs.readFileSync(path.join(dataDir, 'night-queue.md'), 'utf8'), now); }
  catch { out.error = "Can't read the Night Shift queue right now"; }
  try { out.stuck = stuckLine(out.items, reportHeadings(texts), now); } catch {}
  return out;
}
