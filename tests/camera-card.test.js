// The Wolf Hall Cameras card's PC half. No network and no Blink account. Run: node --test tests/camera-card.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardFetch, doJob, processCard, cardDelay, IDLE_MS, QUICK_MS } from '../server/camera-card.js';

const cams = (r, log = []) => ({ log, status: async () => { log.push('status'); return r; }, arm: async (w) => { log.push(w ? 'arm' : 'disarm'); return r; } });
function worker(pending, { take = 200, reports = [200] } = {}) {
  const sent = [];
  return { sent, fetcher: async (m, p, b) => {
    if (p === '/cameras/pending') return { status: 200, json: { ok: true, pending } };
    sent.push(b);
    if (b.status === 'Working') return { status: take, json: { ok: take === 200 } };
    const s = reports.shift() ?? 200; if (s === 'down') throw new Error('fetch failed');
    return { status: s, json: { ok: s === 200 } };
  } };
}
const wait = async () => {}, quiet = { warn() {} };

test('only its own two routes', async () => {
  for (const p of ['/pool', '/cameras', '/cameras/../pool']) await assert.rejects(cardFetch('GET', p, null, { fetchImpl: async () => { throw new Error('reached'); }, key: () => 'k' }), /only reaches its own/);
});

test('nothing waiting: Blink is not touched', async () => {
  const c = cams({ ok: true }), w = worker(null);
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c }), false);
  assert.deepEqual([c.log, w.sent], [[], []]);
});

test('takes it first, then does it once, then reports', async () => {
  const c = cams({ ok: true, armed: false, confirmed: true, already: false }), w = worker({ id: 'cm11', kind: 'disarm', at: new Date().toISOString() });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c, wait }), true);
  assert.deepEqual(c.log, ['disarm']);
  assert.equal(w.sent[0].status, 'Working');
  assert.deepEqual(w.sent[1], { id: w.sent[0].id, status: 'Done', text: 'Blink confirms every camera is disarmed.', armed: false });
});

test('a request the worker will not hand over is never run, and neither is an unknown one', async () => {
  let c = cams({ ok: true }), w = worker({ id: 'cm12', kind: 'disarm', at: new Date().toISOString() }, { take: 409 });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c }), false); assert.deepEqual(c.log, []);
  c = cams({ ok: true }); w = worker({ id: 'cm13', kind: 'snapshot', at: new Date().toISOString() });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c }), false); assert.deepEqual(c.log, []);
});

test('a report that fails is sent again; Blink is not', async () => {
  const c = cams({ ok: true, armed: true, confirmed: true }), w = worker({ id: 'cm14', kind: 'arm', at: new Date().toISOString() }, { reports: ['down', 500, 200] });
  await processCard({ fetcher: w.fetcher, cams: c, wait, log: quiet });
  assert.deepEqual(c.log, ['arm']); assert.equal(w.sent.length, 4);
});

test('what each answer says', async () => {
  assert.deepEqual(await doJob('status', cams({ ok: true, systems: [1], hubs: [], cameras: [], extra: 1 })), { status: 'Done', text: 'Checked with Blink.', snapshot: { systems: [1], hubs: [], cameras: [] } });
  assert.deepEqual(await doJob('status', cams({ ok: false, error: 'busy' })), { status: 'Failed', text: 'busy' });
  assert.deepEqual(await doJob('arm', cams({ ok: true, armed: false, confirmed: false })), { status: 'Failed', text: 'Blink did NOT confirm the arm. Check the Blink app.', armed: false });
  assert.match((await doJob('arm', cams({ ok: true, armed: true, already: true, confirmed: true }))).text, /already armed/);
  assert.equal((await doJob('arm', { arm: async () => { throw new Error('secret path'); } })).text.includes('secret'), false);
});

test('slow when idle, quicker right after a request', () => {
  assert.equal(cardDelay(1e9, -Infinity), IDLE_MS); assert.equal(cardDelay(1e9, 1e9 - 1000), QUICK_MS);
});

test('late, seen before or a kept answer: never passed off as done', async () => {
  let c = cams({ ok: true, armed: false, confirmed: true }), w = worker({ id: 'late1', kind: 'disarm', at: new Date(Date.now() - 125000).toISOString() });
  await processCard({ fetcher: w.fetcher, cams: c, wait }); assert.deepEqual(c.log, []); assert.match(w.sent[1].text, /nothing was done/);
  c = cams({ ok: true, armed: true, confirmed: true }); w = worker({ id: 'twice1', kind: 'arm', at: new Date().toISOString() });
  await processCard({ fetcher: w.fetcher, cams: c, wait }); await processCard({ fetcher: w.fetcher, cams: c, wait }); assert.deepEqual(c.log, ['arm']);
  c = cams({ ok: true, armed: true, confirmed: true }); w = worker({ id: 'retry1', kind: 'arm', at: new Date().toISOString() }, { reports: [429, 200] });
  await processCard({ fetcher: w.fetcher, cams: c, wait, log: quiet }); assert.equal(w.sent.length, 3);
  const r = await doJob('status', cams({ ok: true, cached: true, systems: [], hubs: [], cameras: [] })); assert.equal(r.status, 'Failed'); assert.equal(r.snapshot, undefined);
});

test('12/15: a Notion rate limit wrapped as a 500 backs off 2 minutes and is logged once, plainly', async () => {
  const limited = { status: 500, json: { ok: false, error: 'Notion API error (/pages/x): 429 rate_limited You have been rate limited.' } };
  await assert.rejects(processCard({ fetcher: async () => limited, cams: cams({ ok: true }) }), /HTTP 500 .*429 rate_limited/);
  await assert.rejects(processCard({ fetcher: async () => ({ status: 500, json: null }) }), /^Error: HTTP 500$/);
  const { startCameraCard } = await import('../server/camera-card.js');
  const delays = [], ticks = [], warned = [], real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { delays.push(ms); ticks.push(fn); return { unref() {} }; };
  try {
    const run = async () => { throw new Error(`HTTP 500 ${limited.json.error}`); };
    assert.equal(startCameraCard({ run, log: { warn: (...a) => warned.push(a.join(' ')) } }), true);
    await ticks[0](); await ticks[1]();
  } finally { globalThis.setTimeout = real; }
  assert.deepEqual(delays.slice(1), [120000, 120000]);
  assert.deepEqual(warned, ['[cameras] Notion is rate-limiting: checking again in 2 minutes']);
});
