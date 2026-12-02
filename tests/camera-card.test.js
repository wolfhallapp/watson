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
  const c = cams({ ok: true, armed: false, confirmed: true, already: false }), w = worker({ id: 'cm1', kind: 'disarm' });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c, wait }), true);
  assert.deepEqual(c.log, ['disarm']);
  assert.equal(w.sent[0].status, 'Working');
  assert.deepEqual(w.sent[1], { id: 'cm1', status: 'Done', text: 'Blink confirms every camera is disarmed.', armed: false });
});

test('a request the worker will not hand over is never run, and neither is an unknown one', async () => {
  let c = cams({ ok: true }), w = worker({ id: 'cm1', kind: 'disarm' }, { take: 409 });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c }), false); assert.deepEqual(c.log, []);
  c = cams({ ok: true }); w = worker({ id: 'cm1', kind: 'snapshot' });
  assert.equal(await processCard({ fetcher: w.fetcher, cams: c }), false); assert.deepEqual(c.log, []);
});

test('a report that fails is sent again; Blink is not', async () => {
  const c = cams({ ok: true, armed: true, confirmed: true }), w = worker({ id: 'cm1', kind: 'arm' }, { reports: ['down', 500, 200] });
  await processCard({ fetcher: w.fetcher, cams: c, wait, log: quiet });
  assert.deepEqual(c.log, ['arm']); assert.equal(w.sent.length, 4);
});

test('what each answer says', async () => {
  assert.deepEqual(await doJob('status', cams({ ok: true, systems: [1], hubs: [], cameras: [], cached: true, extra: 1 })), { status: 'Done', text: 'Checked with Blink.', snapshot: { systems: [1], hubs: [], cameras: [] } });
  assert.deepEqual(await doJob('status', cams({ ok: false, error: 'busy' })), { status: 'Failed', text: 'busy' });
  assert.deepEqual(await doJob('arm', cams({ ok: true, armed: false, confirmed: false })), { status: 'Failed', text: 'Blink did NOT confirm the arm. Check the Blink app.', armed: false });
  assert.match((await doJob('arm', cams({ ok: true, armed: true, already: true, confirmed: true }))).text, /already armed/);
  assert.equal((await doJob('arm', { arm: async () => { throw new Error('secret path'); } })).text.includes('secret'), false);
});

test('slow when idle, quicker right after a request', () => {
  assert.equal(cardDelay(1e9, -Infinity), IDLE_MS); assert.equal(cardDelay(1e9, 1e9 - 1000), QUICK_MS);
});
