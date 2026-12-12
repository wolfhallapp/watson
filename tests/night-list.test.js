import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nightPlan, gateDate, shortText, reportLine, windowLine, nightPanel } from '../server/night-list.js';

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
  const p = nightPlan(Q, now);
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
  assert.equal(b.items.filter((i) => i.tonight).length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
