// Does Horace's phone still take Wolf Hall notifications? (Night Shift 12/11, self-chosen.)
// Between 12/2 and 12/10 his phone dropped off: the v779 notice reached "Horace 0" phones, and the evening note on
// 12/9 and 12/10 said "no phones took it" and fell back to a Windows toast. Taylor's to-do notes, the casino and the
// bill alerts went nowhere, and nothing told him. Every push the Oracle sends him through POST /push/send is noted
// here (sent / no phone / no answer), and the daily system check says so in plain words when the newest one that
// the app actually answered found no working phone. Nothing here sends anything.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const PUSH_FILE = path.join(DATA_DIR, 'push-horace.jsonl');
export const KEEP = 60;

/** What one /push/send answer means: 'sent' (a phone took it), 'nophone' (the app answered, no phone took it), or
 *  'failed' (no answer, or the app had trouble; says nothing about his phone). */
export function pushOutcome(httpOk, j) {
  if (!httpOk || !j || !j.ok) return 'failed';
  return (Number(j.sent) || 0) > 0 ? 'sent' : 'nophone';
}

/** Note one push. Keeps the last KEEP lines. Never throws: a note that can't be saved must not stop the push. */
export function notePush(entry, { file = PUSH_FILE, now = new Date() } = {}) {
  try {
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch {}
    lines.push(JSON.stringify({ at: now.toISOString(), ...entry }));
    fs.writeFileSync(file, lines.slice(-KEEP).join('\n') + '\n');
  } catch { /* the push itself already happened */ }
}

/** The record to use: tests hand pushHorace their own fetch, so only the real one writes the real file. */
export function recorderFor(fetchImpl) { return fetchImpl === globalThis.fetch ? notePush : () => {}; }

function readPushes(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((e) => e && e.at && !isNaN(Date.parse(e.at)) && ['sent', 'nophone', 'failed'].includes(e.outcome));
  } catch { return []; }
}

const dayWords = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });

/**
 * The newest answered push decides: { status: 'none' | 'ok' | 'nophone', lastOkAt, since, count, words }.
 * 'failed' pushes (no internet, the app down) are skipped: they say nothing about his phone. words is set only for
 * 'nophone', one plain sentence for the "Needs you" list with the fix.
 */
export function checkPushHealth(file = PUSH_FILE) {
  const answered = readPushes(file).filter((e) => e.outcome !== 'failed').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!answered.length) return { status: 'none' };
  const last = answered[answered.length - 1];
  const oks = answered.filter((e) => e.outcome === 'sent');
  const lastOkAt = oks.length ? oks[oks.length - 1].at : null;
  if (last.outcome === 'sent') return { status: 'ok', lastOkAt };
  const run = answered.filter((e) => !lastOkAt || Date.parse(e.at) > Date.parse(lastOkAt));
  const count = run.length, since = run[0].at;
  const when = lastOkAt ? `since ${dayWords(lastOkAt)}` : `since at least ${dayWords(since)}`;
  const tries = count === 1 ? 'the last one' : `the last ${count}`;
  const words = `Your phone hasn't taken a Wolf Hall notification ${when}: the app found no working phone for you on ${tries} (newest ${dayWords(last.at)}), so alerts like Taylor's to-do notes reach no phone and the evening note goes to the PC instead. To fix it, open Wolf Hall on your phone, go to Settings, tap Turn on under "Notifications on this phone", then Send me a test.`;
  return { status: 'nophone', lastOkAt, since, count, words };
}
