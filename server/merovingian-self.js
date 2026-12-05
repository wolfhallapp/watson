// The Merovingian's self (12/4/2026): the part of him that grows (server/merovingian.js), kept apart so the Control
// Room can show it and undo changes without loading his whole brain. data/merovingian/self.json.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const MDIR = path.join(DATA_DIR, 'merovingian');
export const SELF_FILE = path.join(MDIR, 'self.json');
const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ── His self: the part that grows. Every change is logged with what it was before, so Horace can undo it. ──
export const START_PERSONA = 'Newly arrived at Wolf Hall. Theatrical, decadent, amused by everything, and very precise about comedy. '
  + 'He has not learned Horace\'s taste yet, so he pitches a range and watches what lands.';
const blankSelf = () => ({ persona: START_PERSONA, taste: [], log: [] });
export function readSelf(file = SELF_FILE) {
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return { ...blankSelf(), ...d, taste: Array.isArray(d.taste) ? d.taste : [], log: Array.isArray(d.log) ? d.log : [] }; } catch { return blankSelf(); }
}
function writeSelf(d, file = SELF_FILE) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n'); fs.renameSync(tmp, file); }

/** { persona?, addTaste?: [...], dropTaste?: [...], why } -> the new self. Each change is one log entry. */
export function evolve({ persona, addTaste = [], dropTaste = [], why }, { file = SELF_FILE, now = new Date() } = {}) {
  const d = readSelf(file), at = now.toISOString(), reason = one(why, 300);
  if (!reason) throw new Error('say why you are changing');
  let changed = false;
  if (persona != null && one(persona, 1500) && one(persona, 1500) !== d.persona) {
    d.log.push({ at, field: 'persona', before: d.persona, after: one(persona, 1500), why: reason }); d.persona = one(persona, 1500); changed = true;
  }
  const before = d.taste.slice();
  const drop = new Set(dropTaste.map((t) => one(t, 300).toLowerCase()));
  let taste = d.taste.filter((t) => !drop.has(t.toLowerCase()));
  for (const t of addTaste.map((x) => one(x, 300)).filter(Boolean)) if (!taste.some((x) => x.toLowerCase() === t.toLowerCase())) taste.push(t);
  taste = taste.slice(-60);
  if (JSON.stringify(taste) !== JSON.stringify(before)) { d.log.push({ at, field: 'taste', before, after: taste, why: reason }); d.taste = taste; changed = true; }
  if (!changed) return { self: d, changed: false };
  d.log = d.log.slice(-200);
  writeSelf(d, file);
  return { self: d, changed: true };
}

/** Horace's undo (from the Director tab): put a field back the way it was before entry i. Logged too. */
export function undoChange(i, { file = SELF_FILE, now = new Date() } = {}) {
  const d = readSelf(file), e = d.log[Number(i)];
  if (!e || e.undone) throw Object.assign(new Error('no such change'), { status: 404 });
  d.log.push({ at: now.toISOString(), field: e.field, before: d[e.field], after: e.before, why: `Horace undid the change of ${e.at.slice(0, 16).replace('T', ' ')}`, by: 'horace' });
  d[e.field] = e.before; e.undone = true;
  writeSelf(d, file);
  return d;
}

