// Night Shift 12/09, ported 12/16: the Red Pill board tries a failed pass once more after a short wait instead of 15 minutes.
// No real requests: sync is a stub, the wait is a few ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startNightBoard, retryableBoardError, BOARD_RETRY_MS } from '../server/nightboard.js';

const LIMIT = 'Notion API error (/databases/x/query): 429 rate_limited You have been rate limited. Please try again later.';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OK = { branches: 4, uploaded: true, copied: 1 };

test('the retry waits 90 seconds by default', () => {
  assert.equal(BOARD_RETRY_MS, 90 * 1000);
});

test('which failures are worth a quick retry', () => {
  for (const m of ['fetch failed', 'The operation was aborted due to timeout', 'HTTP 502', 'HTTP 500', 'Notion API error (/pages/x): 502 bad gateway'])
    assert.equal(retryableBoardError(new Error(m)), true, m);
  for (const m of [LIMIT, 'HTTP 429', 'HTTP 401', 'HTTP 403', 'HTTP 404', 'Only /night-board is allowed here'])
    assert.equal(retryableBoardError(new Error(m)), false, m);
  assert.equal(retryableBoardError(undefined), true, 'an empty error is a blip, not a crash');
});

test('a blip the retry covers stays quiet and the pass still lands', async () => {
  const lines = []; let calls = 0;
  const board = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 5, log: (l) => lines.push(l),
    sync: async () => { calls++; if (calls === 1) throw new Error('fetch failed'); return OK; } });
  try {
    assert.equal(await board.tick(), 'retrying');
    assert.equal(board.retryPending(), true);
    assert.deepEqual(lines, [], 'nothing logged before the retry');
    await wait(30);
    assert.equal(calls, 2);
    assert.equal(board.retryPending(), false);
    assert.deepEqual(lines, ['  Red Pill board: 4 branches, uploaded, 1 answer(s) copied']);
  } finally { board.stop(); }
});

test('a retry that fails too is logged once, and only one retry is tried', async () => {
  const lines = []; let calls = 0;
  const board = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 5, log: (l) => lines.push(l),
    sync: async () => { calls++; throw new Error('fetch failed'); } });
  try {
    await board.tick();
    await wait(40);
    assert.equal(calls, 2, 'the pass and one retry, no more');
    assert.equal(board.retryPending(), false);
    assert.deepEqual(lines, ['  Red Pill board failed: fetch failed']);
    // the next regular tick fails the same way: retried again, still logged only once (same message)
    await board.tick(); await wait(40);
    assert.equal(calls, 4);
    assert.deepEqual(lines, ['  Red Pill board failed: fetch failed']);
  } finally { board.stop(); }
});

test('a rate limit or another 4xx is not retried and is logged right away', async () => {
  for (const m of [LIMIT, 'HTTP 403']) {
    const lines = []; let calls = 0;
    const board = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 5, log: (l) => lines.push(l),
      sync: async () => { calls++; throw new Error(m); } });
    try {
      assert.equal(await board.tick(), 'ran');
      assert.equal(board.retryPending(), false);
      await wait(30);
      assert.equal(calls, 1, m);
      assert.deepEqual(lines, [`  Red Pill board failed: ${m}`]);
    } finally { board.stop(); }
  }
});

test('a regular tick replaces a waiting retry, and stop() cancels it', async () => {
  let calls = 0;
  const board = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 50, log: () => {},
    sync: async () => { calls++; if (calls === 1) throw new Error('fetch failed'); return OK; } });
  await board.tick();
  assert.equal(board.retryPending(), true);
  assert.equal(await board.tick(), 'ran', 'the regular pass runs');
  assert.equal(board.retryPending(), false, 'and the retry is dropped');
  board.stop();
  calls = 0;
  const b2 = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 20, log: () => {}, sync: async () => { calls++; throw new Error('fetch failed'); } });
  await b2.tick();
  b2.stop();
  await wait(50);
  assert.equal(calls, 1, 'no retry after stop');
  assert.equal(await b2.tick(), 'stopped');
});

test('a pass still running makes an overlapping tick step aside', async () => {
  let release; let calls = 0;
  const board = startNightBoard({ firstAfter: 1e9, every: 1e9, retryAfter: 5, log: () => {},
    sync: () => { calls++; return new Promise((r) => { release = () => r(OK); }); } });
  try {
    const first = board.tick();
    assert.equal(await board.tick(), 'busy');
    release();
    assert.equal(await first, 'ran');
    assert.equal(calls, 1);
  } finally { board.stop(); }
});
