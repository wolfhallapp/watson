// Fewer Notion calls (Night Shift 12/15; Notion rate-limited the PC over and over on 12/14). Jake's Workshop Helper and
// Accountant, Taylor's Trinity and the cook-voice clips each polled a Wolf Hall route backed by Notion every 10-30 s.
// Since Wolf Hall v807 the worker sends a "nudge" with a kind over the line hub (server/line-hub.js) the moment one of
// those gets a new question or clip job, and its hello names the kinds it sends. While the line is open and the hub has
// named a kind, that helper looks at once on its nudge and polls only every BACKSTOP_MS; otherwise (the line is down,
// an older worker) it polls at its old pace, so nothing anyone waits on gets slower.
export const BACKSTOP_MS = 60000;

let known = new Set();
let isOpen = () => false;
const handlers = new Map();

/** line.js: how to tell whether the line is open right now. */
export function setHubOpen(fn) { isOpen = typeof fn === 'function' ? fn : () => false; }
/** The hub's hello on each connect: the kinds this worker nudges. */
export function setHello(kinds) { known = new Set(Array.isArray(kinds) ? kinds.map(String) : []); }
/** True when a nudge of this kind will arrive, so the helper may poll only as a backstop. */
export function nudged(kind) { return isOpen() && known.has(kind); }
/** The wait before a helper's next look: its own pace, or the backstop while nudges cover it. */
export function pollEvery(kind, ownMs) { return nudged(kind) ? Math.max(ownMs, BACKSTOP_MS) : ownMs; }
/** A helper asks to hear its kind's nudges. Returns an unsubscribe. */
export function onNudge(kind, fn) {
  if (!handlers.has(kind)) handlers.set(kind, new Set());
  handlers.get(kind).add(fn);
  return () => handlers.get(kind)?.delete(fn);
}
/** line.js, on a hub nudge with a kind. Returns how many helpers heard it. */
export function emitNudge(kind) {
  let n = 0;
  for (const fn of handlers.get(kind) || []) { try { fn(); n++; } catch (e) { console.warn(`[nudge] ${kind}:`, e.message); } }
  return n;
}

/**
 * A per-kind gate for a helper on a fixed tick: due(kind) is true when a nudge came in, or when the poll interval
 * (its own pace, or the backstop while nudges cover it) has passed since its last look.
 */
export function makeGate(ownMs, { now = Date.now, every = pollEvery } = {}) {
  const last = new Map(), flagged = new Set();
  return {
    flag(kind) { flagged.add(kind); },
    due(kind) {
      const t = now();
      if (flagged.has(kind) || !(t - (last.get(kind) ?? -Infinity) < every(kind, ownMs))) { flagged.delete(kind); last.set(kind, t); return true; }
      return false;
    },
    pending() { return flagged.size > 0; },
  };
}

export function _reset() { known = new Set(); isOpen = () => false; handlers.clear(); }
