import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseWakeLog, wakeOutcome, judgeWake, checkTvWake } from '../server/tv-wake.js';
import { attention, renderSystemState, gatherSystemState } from '../server/system-state.js';

// Lines in the real data/roku-wake.log's shape (11/05 worked; 11/16 worked; the other mornings stop after "Waking").
const good = (d) => `${d} 06:00:02  Waking Big Daddy's TV
${d} 06:00:11  Found Big Daddy's TV at 192.168.1.164 (power: Ready)
${d} 06:00:12  Asked YouTube to play X4nGU4DZUwE (HTTP 200)
${d} 06:00:24  Power after launch: PowerOn
${d} 06:00:58  Set volume to 70 (down 100, up 70; 0 presses failed)`;
const cut = (d) => `${d} 06:00:02  Waking Big Daddy's TV`;
const LOG = [good('2026-11-05'), cut('2026-11-06'), cut('2026-11-07'), good('2026-11-16'), ...['2026-12-08', '2026-12-09', '2026-12-10'].map(cut)].join('\r\n') + '\r\n';
const at = (s) => new Date(s); // Central is UTC-6 in December

test('parseWakeLog splits the log into wake-ups and wakeOutcome reads how each ended', () => {
  const runs = parseWakeLog(LOG);
  assert.equal(runs.length, 7);
  assert.deepEqual(runs.map(wakeOutcome), ['ok', 'cut', 'cut', 'ok', 'cut', 'cut', 'cut']);
  assert.equal(wakeOutcome({ lines: ['Waking x', "Couldn't find Big Daddy's TV on the network after 240 seconds"] }), 'notfound');
  assert.equal(wakeOutcome({ lines: ['Waking x', 'Found x', 'Failed: The operation has timed out.'] }), 'failed');
  assert.equal(wakeOutcome({ lines: ['Waking x', 'Asked YouTube to play X (HTTP 503)'] }), 'failed');
  // a tail that starts mid wake-up still counts it
  assert.equal(parseWakeLog('2026-10-30 07:01:10  Asked YouTube to play X (HTTP 200)\n')[0].day, '2026-10-30');
});

test('a month of cut-off mornings is one plain line with the streak and the last good day', () => {
  const j = judgeWake(parseWakeLog(LOG), at('2026-12-11T07:30:00Z')); // 1:30 AM Central on the 11th
  assert.equal(j.status, 'cut');
  assert.equal(j.streak, 3);
  assert.equal(j.lastOk, '2026-11-16');
  assert.equal(j.words, "The morning TV wake-up didn't work on Dec 10: it was cut off before it reached the TV. That's 3 wake-ups in a row; it last worked Nov 16.");
  assert.doesNotMatch(j.words, /roku|\.ps1|\.log|HTTP/i); // no file names or code talk
});

test('a good morning says nothing; a wake-up still in its first minutes is left alone', () => {
  assert.equal(judgeWake(parseWakeLog(LOG + good('2026-12-11') + '\n'), at('2026-12-11T13:00:00Z')).words, null);
  // 6:03 AM Central, the 6:00 wake-up has only said "Waking" so far: judge yesterday's instead, don't cry wolf about today's
  const j = judgeWake(parseWakeLog(LOG + cut('2026-12-11') + '\n'), at('2026-12-11T12:03:00Z'));
  assert.equal(j.day, '2026-12-10');
  // by 6:30 it counts
  assert.equal(judgeWake(parseWakeLog(LOG + cut('2026-12-11') + '\n'), at('2026-12-11T12:30:00Z')).streak, 4);
  assert.equal(judgeWake(parseWakeLog(cut('2026-12-11')), at('2026-12-11T12:01:00Z')).status, 'running');
});

test("couldn't find the TV, and no wake-up for two days, each get their own words", () => {
  const nf = judgeWake(parseWakeLog(good('2026-12-09') + "\n2026-12-10 06:04:40  Waking Big Daddy's TV\n2026-12-10 06:04:41  Couldn't find Big Daddy's TV on the network after 240 seconds.\n"), at('2026-12-10T18:00:00Z'));
  assert.match(nf.words, /didn't work on Dec 10: it couldn't find the TV on the Wi-Fi\.$/);
  const st = judgeWake(parseWakeLog(good('2026-12-08')), at('2026-12-10T18:00:00Z'));
  assert.equal(st.status, 'stale');
  assert.match(st.words, /hasn't run since Dec 8/);
  assert.equal(judgeWake(parseWakeLog(good('2026-12-09')), at('2026-12-10T18:00:00Z')).words, null); // yesterday's good one is fine
});

test('the system check carries the line; a missing log (no wake-up set) adds nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvwake-'));
  try {
    assert.equal(checkTvWake(path.join(dir, 'roku-wake.log')).status, 'none');
    fs.writeFileSync(path.join(dir, 'roku-wake.log'), 'x'.repeat(40000) + '\n' + LOG);
    const tv = checkTvWake(path.join(dir, 'roku-wake.log'), at('2026-12-11T07:30:00Z'));
    assert.equal(tv.streak, 3); // read from the tail only
    const s = { agents: [], wolfHall: {}, oracle: {}, problems: [], tvWake: tv, at: '2026-12-11T07:30:00Z' };
    assert.ok(attention(s).includes(tv.words));
    assert.match(renderSystemState(s), /- TV wake-up: The morning TV wake-up didn't work on Dec 10/);
    assert.deepEqual(attention({ agents: [], wolfHall: {}, oracle: {}, problems: [], tvWake: { status: 'none', words: null } }), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('gatherSystemState reads the wake-up log from its data folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvwake-g-'));
  try {
    fs.writeFileSync(path.join(dir, 'roku-wake.log'), LOG);
    const s = await gatherSystemState({ now: at('2026-12-11T07:30:00Z'), tests: false, dataDir: dir, branches: () => [],
      get: async () => ({ status: 200, body: '{"version":"v779-x"}' }), room: async () => ({ availMB: 20000, totalMB: 24000, holders: [] }) });
    assert.equal(s.tvWake.status, 'cut');
    assert.equal(s.tvWake.lastOk, '2026-11-16');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('roku-wake.ps1 stops looking for the TV well before the 5-minute task limit, so the log says why', async () => {
  const { readFileSync } = await import('node:fs');
  const ps = readFileSync(new URL('../scripts/roku-wake.ps1', import.meta.url), 'utf8');
  const m = ps.match(/\$clock\.Elapsed\.TotalSeconds -lt (\d+)/);
  assert.ok(m, 'the search loop has a time limit');
  assert.ok(Number(m[1]) <= 240, 'it ends with time left to write the log line');
  assert.match(ps, /Couldn't find \$Name on the network after/);
});
