// 12/09 (Night Shift): a routine whose prepare() failed on a blip retries in its slot instead of losing the day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareBlip, shortWhy, notePrepareFailure, retryWaiting, clearRetries, RETRY_MS, RETRY_MAX, ROUTINES } from '../server/routines.js';

// The 12/08 8 PM failure, as execFile reported it (first line + yt-dlp's stderr).
const YTDLP = [
  'Command failed: /home/horacehall/.local/bin/yt-dlp --flat-playlist --playlist-end 30 --print %(id)s|%(title)s https://www.youtube.com/@x/videos',
  'WARNING: [youtube:tab] [Errno -3] Temporary failure in name resolution. Retrying (1/3)...',
  "ERROR: [youtube:tab] @x/videos: Unable to download API page: [Errno -3] Temporary failure in name resolution (caused by TransportError('[Errno -3] Temporary failure in name resolution'))",
].join('\n');

test('prepareBlip: network blips, rate limits and server hiccups retry; real errors do not', () => {
  for (const m of [YTDLP, 'fetch failed', 'fetch failed (the internet is down)', 'The operation was aborted due to timeout',
    'getaddrinfo EAI_AGAIN api.notion.com', 'connect ECONNREFUSED 1.2.3.4:443', 'socket hang up',
    'HTTP 500 {"error":"Notion API error (/databases/x/query): 429 rate_limited"}', 'HTTP 503', 'HTTP 502 Bad Gateway'])
    assert.equal(prepareBlip(new Error(m)), true, m);
  const t = new Error('x'); t.name = 'TimeoutError';
  assert.equal(prepareBlip(t), true, 'a fetch timeout');
  const k = new Error('Command failed: yt-dlp'); k.killed = true; k.signal = 'SIGTERM';
  assert.equal(prepareBlip(k), true, 'yt-dlp killed at its 180 s timeout');
  for (const m of ["the worker's last week ends 2026-12-03, not yesterday (2026-12-04)", 'HTTP 403 forbidden', 'HTTP 404',
    "ENOENT: no such file or directory, open 'x'", 'Unexpected token < in JSON at position 0', ''])
    assert.equal(prepareBlip(new Error(m)), false, m);
  assert.equal(prepareBlip(null), false);
  const e = new Error('Command failed: yt-dlp'); e.code = 'ENOENT'; // yt-dlp missing: no amount of waiting fixes that
  assert.equal(prepareBlip(e), false);
});

test("shortWhy: yt-dlp's ERROR line, not its whole output; else the first line, capped", () => {
  assert.match(shortWhy(YTDLP), /^ERROR: \[youtube:tab\] .*Unable to download API page/);
  assert.equal(shortWhy('fetch failed'), 'fetch failed');
  assert.equal(shortWhy('first line\nsecond'), 'first line');
  assert.equal(shortWhy('x'.repeat(500)).length, 200);
  assert.equal(shortWhy(''), 'unknown error');
  assert.equal(shortWhy(undefined), 'unknown error');
});

test('notePrepareFailure: a blip waits 15 min, then gives up after RETRY_MAX tries; a real error skips as before', () => {
  clearRetries();
  const key = '__prep_test__', slot = '2026-12-08'; // a key never in routinesDone, so no state write
  const now = Date.UTC(2026, 11, 9, 2, 0);
  const said = notePrepareFailure(key, slot, null, new Error(YTDLP), now);
  assert.match(said, /^could not prepare \(will retry 2026-12-08 in 15 min \(try 1 of 8\): ERROR: /);
  assert.ok(!said.includes('WARNING'), 'one short line, not the whole yt-dlp output');
  assert.equal(retryWaiting(key, slot, now + RETRY_MS - 1), true, 'waits before the retry');
  assert.equal(retryWaiting(key, slot, now + RETRY_MS), false, 'then runs again');
  assert.equal(retryWaiting(key, '2026-12-09', now + 1), false, 'never touches the next day');
  for (let i = 2; i <= RETRY_MAX; i++) assert.match(notePrepareFailure(key, slot, null, new Error('fetch failed'), now), /will retry/);
  assert.match(notePrepareFailure(key, slot, null, new Error('fetch failed'), now), /gave up on 2026-12-08 after 8 retries/);

  clearRetries();
  const real = notePrepareFailure(key, slot, null, new Error("the worker's last week ends 2026-12-03, not yesterday"), now);
  assert.equal(real, "could not prepare: the worker's last week ends 2026-12-03, not yesterday");
  assert.equal(retryWaiting(key, slot, now + 1), false, 'a real error sets no retry');
  clearRetries();
});

test('the scheduler uses it: prepare routines honour the retry wait, and a prepare failure goes through notePrepareFailure', () => {
  const src = fs.readFileSync(new URL('../server/routines.js', import.meta.url), 'utf8');
  assert.match(src, /if \(\(r\.retryOnFail \|\| r\.prepare\) && retryWaiting\(r\.key, day\)\) continue;/);
  assert.match(src, /catch \(e\) \{ console\.log\(`  Routine \$\{r\.key\} \$\{notePrepareFailure\(r\.key, day, prev, e\)\}`\); return; \}/);
  const keys = ROUTINES.filter((r) => r.prepare).map((r) => r.key);
  for (const k of ['sermonNotes', 'readingPlan', 'weeklyLedger']) assert.ok(keys.includes(k), `${k} has a prepare step`);
});
