import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nightPlan, gateDate, shortText, reportLine, windowLine, nightPanel, TONIGHT_MAX } from '../server/night-list.js';

const now = new Date('2026-12-12T22:00:00Z'); // Dec 12, 4 PM Central
const Q = [
  '# Night queue',
  '- [x] done already',
  '- [ ] (11/23 add #98) (only on or after 2026-12-15) **Keto fresh start on Jan 1.** Build a keto mode.',
  '- [~] blocked: needs Horace',
  '- [ ] Fix the ticker spacing. Then more words here.',
  '- [ ] (only on or after 2026-12-01) **Old gate already passed.**',
  '- [ ] Third eligible task, past the nightly limit.',
].join('\n');

test('nightPlan: queue order, open items only, gated items wait, at most two Tonight', () => {
  const p = nightPlan(Q, now, 2);
  assert.equal(p.length, 4);
  assert.deepEqual(p.map((i) => i.tonight), [false, true, true, false]);
  assert.equal(p[0].gate, '2026-12-15');
  assert.equal(p[0].short, 'Keto fresh start on Jan 1.');
  assert.equal(p[1].short, 'Fix the ticker spacing.');
  assert.equal(p[2].gate, null); // its date has passed
});

test('nightPlan: the gate opens on its date (Central)', () => {
  assert.equal(nightPlan(Q, new Date('2026-12-15T07:00:00Z'))[0].tonight, true); // 1 AM Central, Dec 15
  assert.equal(nightPlan(Q, new Date('2026-12-15T05:00:00Z'))[0].tonight, false); // still Dec 14 in Central
});

test('nightPlan: a repeating task is taken every run, so nothing after it is Tonight', () => {
  const p = nightPlan('- [ ] (resumed: long (nested) notes) UI polish, one screen per night. Leave this task unchecked: it repeats.\n- [ ] next one', now);
  assert.deepEqual(p.map((i) => [i.tonight, i.repeats]), [[true, true], [false, false]]);
  assert.equal(p[0].short, 'UI polish, one screen per night.');
});

test('gateDate, shortText, windowLine, reportLine', () => {
  assert.equal(gateDate('(after the v219 home screen is live)'), null);
  assert.equal(gateDate('(only on or after 2026-12-20, so it is ready Jan 1)'), '2026-12-20');
  assert.ok(shortText('x'.repeat(300)).length <= 120);
  assert.equal(windowLine({ start: 22 * 60, end: 6 * 60 }), 'Runs 10 PM–6 AM');
  assert.equal(windowLine(null), null);
  assert.deepEqual(reportLine('2026-12-12.md', '# Night Shift report\n\n## Task (self-chosen): release check of oracle/next\n## Other'),
    { date: '2026-12-12', summary: 'release check of oracle/next' });
});

test('nightPanel: reads the newest report, fails soft without a queue', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-'));
  fs.mkdirSync(path.join(dir, 'night-reports'));
  fs.writeFileSync(path.join(dir, 'night-reports', '2026-12-10.md'), '## Task: older');
  fs.writeFileSync(path.join(dir, 'night-reports', '2026-12-11.md'), '## Task: newest one');
  const a = nightPanel({ dataDir: dir, window: () => ({ start: 1320, end: 360 }), now });
  assert.equal(a.items, null);
  assert.equal(a.error, "Can't read the Night Shift queue right now");
  assert.deepEqual(a.report, { date: '2026-12-11', summary: 'newest one' });
  assert.equal(a.window, 'Runs 10 PM–6 AM');
  fs.writeFileSync(path.join(dir, 'night-queue.md'), Q);
  const b = nightPanel({ dataDir: dir, window: () => null, now });
  assert.equal(b.error, null);
  assert.equal(b.items.filter((i) => i.tonight).length, Math.min(TONIGHT_MAX, b.items.filter((i) => !i.gate).length));
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── A stuck queue (12/15) ──
import { stuckLine, reportHeadings, nightOf, NOTHING_NEW, nightStuckBriefingLine } from '../server/night-list.js';
import { prepareBriefingExtras } from '../server/briefing-extras.js';

const night = new Date('2026-12-15T04:00:00Z'); // Dec 14, 10 PM Central: tonight's runs belong to Dec 15
const REP = '- [ ] **UI polish, one screen per night.** Leave this task unchecked: it repeats.\n- [ ] Fix the ticker.\n- [ ] Another one.';
const IDLE = ['## Task: something real', '## Night Shift run ~02:56: no new work', '## 03:05 run: nothing new started', '## Run at 3:23 AM: stood down'];

test('nightOf: from noon on, tonight belongs to tomorrow (Central)', () => {
  assert.equal(nightOf(night), '2026-12-15');
  assert.equal(nightOf(new Date('2026-12-15T08:00:00Z')), '2026-12-15'); // 2 AM Dec 15
  assert.equal(nightOf(new Date('2026-12-15T17:00:00Z')), '2026-12-15'); // 11 AM Dec 15
  assert.equal(nightOf(new Date('2026-12-15T19:00:00Z')), '2026-12-16'); // 1 PM Dec 15
});

test('stuckLine: a repeating first task + the last 3 runs found nothing new', () => {
  const s = stuckLine(nightPlan(REP, night), IDLE, night);
  assert.match(s, /stuck: the first open task, "UI polish, one screen per night\.", repeats/);
  assert.match(s, /last 3 runs found nothing new/);
  assert.match(s, /the 2 tasks below it never get reached/);
});

test('stuckLine: quiet when any of the last runs did work, or the first task does not repeat', () => {
  assert.equal(stuckLine(nightPlan(REP, night), [...IDLE.slice(0, 3), '## Task: real work done'], night), null);
  assert.equal(stuckLine(nightPlan(REP, night), IDLE.slice(-2), night), null); // fewer than 3 runs on record
  assert.equal(stuckLine(nightPlan('- [ ] Fix the ticker.\n- [ ] More.', night), IDLE, night), null);
  assert.equal(stuckLine([], IDLE, night), null);
  assert.equal(stuckLine(null, IDLE, night), null);
});

test('stuckLine: a gated task ahead of the repeating one does not hide it', () => {
  const s = stuckLine(nightPlan('- [ ] (only on or after 2026-12-20) **Later.**\n' + REP, night), IDLE, night);
  assert.match(s, /"UI polish/);
});

test('stuckLine: every open task waits for a date past tonight', () => {
  const q = '- [ ] (only on or after 2026-12-20) **Christmas check.**\n- [ ] (only on or after 2026-12-19) **Pages dry run.**';
  assert.match(stuckLine(nightPlan(q, night), [], night), /all 2 open tasks wait for a later date \(the first opens 2026-12-19\)/);
  // a gate that opens tonight (after midnight) is not stuck
  assert.equal(stuckLine(nightPlan('- [ ] (only on or after 2026-12-15) **Opens at midnight.**', night), [], night), null);
  assert.match(stuckLine(nightPlan('- [ ] (only on or after 2026-12-16) **One.**', night), [], night), /the 1 open task waits|all 1 open task waits/);
});

test('reportHeadings + NOTHING_NEW', () => {
  assert.deepEqual(reportHeadings(['# T\n## A\ntext\n## B', '## C']), ['A', 'B', 'C']);
  assert.ok(NOTHING_NEW.test('Late run (~3 AM): stopped on purpose'));
  assert.ok(!NOTHING_NEW.test('Task: new working notes'));
});

test('nightPanel + briefing line read the newest two reports', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-'));
  fs.mkdirSync(path.join(dir, 'night-reports'));
  fs.writeFileSync(path.join(dir, 'night-reports', '2026-12-14.md'), IDLE.slice(0, 3).join('\n'));
  fs.writeFileSync(path.join(dir, 'night-reports', '2026-12-15.md'), IDLE[3]);
  fs.writeFileSync(path.join(dir, 'night-queue.md'), REP);
  assert.match(nightPanel({ dataDir: dir, now: night }).stuck, /^The Night Shift queue is stuck/);
  assert.match(nightStuckBriefingLine({ dataDir: dir, now: night }), /^🌙 The Night Shift queue is stuck/);
  fs.writeFileSync(path.join(dir, 'night-queue.md'), '- [ ] Fix the ticker.');
  assert.equal(nightPanel({ dataDir: dir, now: night }).stuck, null);
  assert.equal(nightStuckBriefingLine({ dataDir: dir, now: night }), null);
  assert.equal(nightStuckBriefingLine({ dataDir: path.join(dir, 'nope'), now: night }), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the briefing adds the night line after the red pill line, and a failure is left out', async () => {
  const base = { construct: () => null, get: async () => { throw new Error('offline'); }, branches: () => [], statePath: path.join(os.tmpdir(), 'ns-x.json'), now: night, log: () => {} };
  const lines = await prepareBriefingExtras({ ...base, nightStuck: async () => '🌙 stuck' });
  assert.equal(lines.at(-1), '🌙 stuck');
  const logs = [];
  const safe = await prepareBriefingExtras({ ...base, log: (m) => logs.push(m), nightStuck: async () => { throw new Error('boom'); } });
  assert.ok(!safe.includes('🌙 stuck'));
  assert.ok(logs.some((m) => /night shift skipped/.test(m)));
});
