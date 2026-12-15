// The Wolf Hall Cameras card (v751, Horace 12/2/2026). Horace taps Check, Arm or Disarm in the app; the request waits in
// his own row until this loop takes it (GET /cameras/pending, master key), does it with the same Blink helper the Oracle
// uses and reports back (POST /cameras/job). Horace only; status and arm/disarm only, never a picture or video.
//  - It takes a request (Working) BEFORE touching Blink, and the worker lets each be taken once and never after 2 minutes,
//    so nothing runs twice or late (a disarm asked while this PC was off never happens hours after).
//  - The yes for a disarm is his tap on "Disarm every camera?" in the app.
import { WORKER_URL, workerKey } from './knowledge.js';
import { blink } from './blink.js';

export async function cardFetch(method, p, body, { fetchImpl = fetch, key = workerKey } = {}) {
  if (p !== '/cameras/pending' && p !== '/cameras/job') throw new Error('The Cameras card only reaches its own routes');
  const r = await fetchImpl(WORKER_URL + p, {
    method, headers: { 'X-Worker-Key': key(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
  });
  let json = null; try { json = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, json };
}

/** Does one request with Blink. Returns the report (without the id). */
export async function doJob(kind, cams = blink) {
  try {
    if (kind === 'status') {
      const r = await cams.status();
      if (r.ok && r.cached) return { status: 'Failed', text: 'Blink was checked less than a minute ago. Try again in a minute.' }; // the kept answer must not look new
      return r.ok ? { status: 'Done', text: 'Checked with Blink.', snapshot: { systems: r.systems, hubs: r.hubs, cameras: r.cameras } } : { status: 'Failed', text: r.error };
    }
    const r = await cams.arm(kind === 'arm');
    const armed = typeof r.armed === 'boolean' ? { armed: r.armed } : {};
    if (!r.ok) return { status: 'Failed', text: r.error, ...armed };
    if (r.already) return { status: 'Done', text: `It was already ${kind}ed. Nothing was sent.`, ...armed };
    return r.confirmed ? { status: 'Done', text: `Blink confirms every camera is ${kind}ed.`, ...armed }
      : { status: 'Failed', text: `Blink did NOT confirm the ${kind}. Check the Blink app.`, ...armed };
  } catch (e) { return { status: 'Failed', text: `The house PC couldn't finish (${e.name}). Check the Blink app.` }; }
}

/** One look. True when a request was done. */
const seen = new Set(); // requests this PC already took, so a stale read can't run one again
export const MAX_AGE_MS = 2 * 60000;
export async function processCard({ fetcher = cardFetch, cams = blink, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = console } = {}) {
  const p = await fetcher('GET', '/cameras/pending');
  // 12/15 (Night Shift): the worker answers a Notion rate limit (429) as a 500 with the reason in the body, so the
  // reason goes into the error: the tick then backs off 2 minutes instead of retrying (and logging) every 30 s.
  if (p.status >= 400) throw new Error(`HTTP ${p.status}${p.json?.error ? ' ' + String(p.json.error).slice(0, 160) : ''}`);
  const job = p.json?.pending;
  if (!job || seen.has(job.id) || !['status', 'arm', 'disarm'].includes(job.kind)) return false;
  const took = await fetcher('POST', '/cameras/job', { id: job.id, status: 'Working' });
  if (took.status !== 200 || !took.json?.ok) return false;
  seen.add(job.id);
  // Checked again here: taking it can be slow. 2 minutes after his tap nothing starts.
  const late = !(now() - Date.parse(job.at || '') <= MAX_AGE_MS);
  const report = { id: job.id, ...(late ? { status: 'Failed', text: 'The house PC got to it too late, so nothing was done.' } : await doJob(job.kind, cams)) };
  for (let n = 1; n <= 3; n++) { // a report can be sent again safely; the Blink request is never sent twice
    try { const r = await fetcher('POST', '/cameras/job', report); if (r.status < 400 || r.status === 409) return true; } catch { /* again */ }
    await wait(3000 * n);
  }
  log.warn?.('[cameras] the result could not be sent to Wolf Hall');
  return true;
}

export const IDLE_MS = 30000, QUICK_MS = 10000, QUICK_FOR_MS = 5 * 60000;
export const cardDelay = (now, lastMs) => (now - lastMs < QUICK_FOR_MS ? QUICK_MS : IDLE_MS);
let started = false;
export function startCameraCard({ run = processCard, now = Date.now, log = console } = {}) {
  if (started || process.env.WATSON_CAMERA_CARD === 'off') return false;
  started = true;
  let last = -Infinity, said = '';
  const tick = async () => {
    let wait = null;
    try { if (await run()) last = now(); said = ''; } catch (e) {
      const limited = /429|rate.?limit/i.test(e.message);
      if (limited) wait = 120000;
      else if (/HTTP 404/.test(e.message)) wait = 600000; // Wolf Hall v751 isn't live yet
      const say = limited ? 'Notion is rate-limiting: checking again in 2 minutes' : e.message;
      if (said !== say && !/fetch failed|aborted|timeout/i.test(e.message)) log.warn?.('[cameras]', say);
      said = say;
    }
    setTimeout(tick, wait || cardDelay(now(), last)).unref?.();
  };
  setTimeout(tick, 6000).unref?.();
  return true;
}
