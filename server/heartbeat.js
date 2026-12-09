// House PC heartbeat (11/24, Night Shift task #114, Horace round 16 3A/4A): every 5 minutes, one tiny POST to the
// Wolf Hall worker's /house/heartbeat (master key, no AI). The worker's 15-minute cron pushes Horace (only, round 17)
// when no beat has come for 20 minutes ("The house PC went quiet at 3:12 PM: power or internet?") and once more when
// the beats come back. The PC can't report its own power or Starlink outage, so the silence is the signal.
// A clean shutdown (Ctrl+C / SIGTERM) sends {stopping:true} first, so closing the Oracle on purpose isn't an outage.
// Needs Wolf Hall v362; until it's live the beats get a 404, which is logged once (not every 5 minutes).
import { WORKER_URL, workerKey } from './knowledge.js';

export const EVERY_MS = 5 * 60 * 1000;
export const TIMEOUT_MS = 15000;
export const STOP_TIMEOUT_MS = 3000;
// 12/09 (Night Shift): a failed beat (a Notion 429, a Starlink "fetch failed", a Notion timeout) is sent once more
// 90 s later instead of waiting 5 minutes. The worker alerts after 20 quiet minutes, so three single misses in a row
// were enough for a false "went quiet" push.
export const RETRY_MS = 90 * 1000;

/** One beat. Resolves {ok, status, at?, error?}; never throws. */
export async function sendBeat({ stopping = false, fetchImpl = fetch, key = workerKey, timeoutMs = TIMEOUT_MS } = {}) {
  try {
    const r = await fetchImpl(WORKER_URL + '/house/heartbeat', {
      method: 'POST', headers: { 'X-Worker-Key': typeof key === 'function' ? key() : key, 'Content-Type': 'application/json' },
      body: JSON.stringify(stopping ? { stopping: true } : {}), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return { ok: false, status: r.status, error: j.error || `HTTP ${r.status}` };
    return { ok: true, status: r.status, at: j.at };
  } catch (e) {
    return { ok: false, status: 0, error: String(e.message || e).slice(0, 120) };
  }
}

/** What to log after a beat: only when the outcome changes (ok -> failing, failing -> ok, or a new kind of failure). */
export function beatLogLine(prev, res) {
  const kind = res.ok ? 'ok' : (res.status === 404 ? 'missing' : 'error');
  if (prev === kind) return { kind, line: null };
  if (kind === 'ok') return { kind, line: prev ? '  Heartbeat: the worker hears the PC again' : null };
  if (kind === 'missing') return { kind, line: '  Heartbeat: the worker has no /house/heartbeat yet (Wolf Hall v362 not deployed)' };
  return { kind, line: `  Heartbeat failed: ${res.error}` };
}

// 12/09 (Night Shift, ported 12/16): a failed beat gets one retry after retryAfter ms (0 = none); a 404 (no route
// yet) doesn't. The log speaks only on the outcome after the retry, so a miss the retry covers stays quiet. A tick
// still running skips the next one.
export function startHeartbeat({ every = EVERY_MS, firstAfter = 10000, retryAfter = RETRY_MS, send = sendBeat, log = console.log } = {}) {
  let last = null, stopped = false, busy = false, wait = null;
  const pause = (ms) => new Promise((resolve) => { wait = { resolve, t: setTimeout(() => { wait = null; resolve(); }, ms) }; });
  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      let res = await send();
      if (!res.ok && res.status !== 404 && retryAfter > 0 && !stopped) {
        await pause(retryAfter);
        if (stopped) return;
        res = await send();
      }
      if (stopped) return;
      const { kind, line } = beatLogLine(last, res);
      last = kind;
      if (line) log(line);
    } finally { busy = false; }
  };
  const first = setTimeout(tick, firstAfter);
  const timer = setInterval(tick, every);
  return {
    /** Stop beating (and any waiting retry) and tell the worker it's a clean stop (at most STOP_TIMEOUT_MS). Never rejects. */
    async stop() {
      if (stopped) return;
      stopped = true; clearTimeout(first); clearInterval(timer);
      if (wait) { clearTimeout(wait.t); wait.resolve(); wait = null; }
      await send({ stopping: true, timeoutMs: STOP_TIMEOUT_MS }).catch(() => {});
    },
  };
}
