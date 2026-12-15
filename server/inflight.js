// Questions the PC is answering right now, from the app's helpers (12/15 Night Shift; Horace 12/14: a restart at 10:50
// killed Morpheus mid-answer to "I'm struggling mentally today" and left his phone stuck on "thinking").
//
//  - The restart scripts wait until this is empty: scripts/busy-all.mjs reads it from the Oracle's welcome (`helpers`).
//  - The Line's questions are also saved to data/line/inflight.json (chat and Taylor's context), so after a restart the
//    Line answers the ones it had taken straight away, instead of Wolf Hall handing them back after 15 minutes.
import fs from 'node:fs';
import path from 'node:path';

const live = new Map(); // `${lane}:${id}` -> { lane, id, at }

export function begin(lane, id, now = Date.now()) { live.set(`${lane}:${id}`, { lane, id: String(id), at: now }); }
export function end(lane, id) { live.delete(`${lane}:${id}`); }
/** { line: 1, workshop: 0, ... } for every lane with something in flight. */
export function busyLanes() {
  const out = {};
  for (const { lane } of live.values()) out[lane] = (out[lane] || 0) + 1;
  return out;
}
export function _reset() { live.clear(); }

// ── The Line's saved list (survives a restart) ──
export const RESUME_MAX_MS = 30 * 60000; // the hub keeps a question 30 minutes; older ones are left to Wolf Hall
const readList = (file) => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeList = (file, list) => {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list));
    fs.renameSync(tmp, file);
  } catch (e) { console.warn('[inflight]', e.message); }
};
export function saveTaken(file, chat, ctx = null, now = Date.now()) {
  const list = readList(file).filter((x) => x?.chat?.id !== chat.id);
  list.push({ chat, ...(ctx && Object.keys(ctx).length ? { ctx } : {}), at: now });
  writeList(file, list);
}
export function dropTaken(file, id) {
  const list = readList(file);
  const left = list.filter((x) => x?.chat?.id !== id);
  if (left.length !== list.length) writeList(file, left);
}
/** The questions a stopped server had taken and not finished (younger than RESUME_MAX_MS); the file is emptied. */
export function takeLeftovers(file, now = Date.now()) {
  const list = readList(file);
  if (list.length) writeList(file, []);
  return list.filter((x) => x?.chat?.id && Number.isFinite(x.at) && now - x.at < RESUME_MAX_MS);
}
