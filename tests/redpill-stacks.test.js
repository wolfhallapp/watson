// 12/12 (Night Shift, self-chosen): the briefing's red pill line and the system check count separate stacks, not just
// branches. On 12/11 they said "194 night branches waiting" when most were steps inside a newer waiting branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { branchCounts, stacksPhrase, redPillLine, markShips, waitingBranches } from '../server/briefing-extras.js';
import { attention, renderSystemState } from '../server/system-state.js';

const TODAY = '2026-12-12';
const row = (repo, branch, date, tip, extra = {}) => ({ repo, branch, date, tip, ...extra });

test('branchCounts: tips per repo, and the steps inside oracle/next (not itself)', () => {
  const br = [
    row('wolf-hall', 'oracle/next', '2026-12-12', true, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-12-11-a', '2026-12-11', false, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-12-10-b', '2026-12-10', false, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-10-31', '2026-10-31', true),
    row('oracle', 'oracle/night-2026-12-11-x', '2026-12-11', true),
    row('oracle', 'oracle/night-2026-12-10-y', '2026-12-10', false),
  ];
  assert.deepEqual(branchCounts(br), { total: 6, wolfHall: 4, oracle: 2, stacks: 3, stacksWolfHall: 2, stacksOracle: 1, inNext: 2 });
  // Rows without marks (an old caller, or a test) count every branch as its own stack, the old way.
  const plain = br.map(({ tip, inNext, ...r }) => r);
  assert.equal(branchCounts(plain).stacks, 6);
  assert.equal(stacksPhrase(branchCounts(plain)), '');
  assert.deepEqual(branchCounts([]), { total: 0, wolfHall: 0, oracle: 0, stacks: 0, stacksWolfHall: 0, stacksOracle: 0, inNext: 0 });
});

test('redPillLine: names the stacks and what one red pill on oracle/next ships', () => {
  const br = [
    row('wolf-hall', 'oracle/next', '2026-12-12', true, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-12-11-a', '2026-12-11', false, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-12-10-b', '2026-12-10', false, { inNext: true }),
    row('wolf-hall', 'oracle/night-2026-10-31', '2026-10-31', true),
    row('oracle', 'oracle/night-2026-12-11-x', '2026-12-11', true),
    row('oracle', 'oracle/night-2026-12-10-y', '2026-12-10', false),
  ];
  assert.equal(redPillLine(br, TODAY),
    "🔴 Red pill: 6 night branches waiting on you, in 3 separate stacks (2 Wolf Hall, 1 Oracle); one red pill on Wolf Hall's oracle/next ships 2 of them. The oldest has waited 42 days (Wolf Hall, Oct 31).");
  // Every branch on its own: the old line, word for word.
  const alone = [row('wolf-hall', 'oracle/night-2026-11-23-fire', '2026-11-23', true), row('oracle', 'oracle/night-2026-10-30', '2026-10-30', true)];
  assert.equal(redPillLine(alone, '2026-11-23'), '🔴 Red pill: 2 night branches waiting on you (1 Wolf Hall, 1 Oracle); the oldest has waited 24 days (Oracle, Oct 30).');
  // One stack in one repo, no oracle/next: no "one red pill" part.
  const one = [row('oracle', 'oracle/night-2026-12-11-x', '2026-12-11', true), row('oracle', 'oracle/night-2026-12-10-y', '2026-12-10', false)];
  assert.equal(redPillLine(one, TODAY), '🔴 Red pill: 2 night branches waiting on you, in 1 separate stack (1 Oracle). The oldest has waited 2 days (Oracle, Dec 10).');
});

test('system check: the attention line and the page say the stacks too', () => {
  const s = { agents: [], problems: [], wolfHall: {}, oracle: {},
    night: { branches: { total: 206, wolfHall: 159, oracle: 47, stacks: 61, stacksWolfHall: 38, stacksOracle: 23, inNext: 120, oldest: { date: '2026-10-31' } } } };
  assert.equal(attention(s)[0], "206 night branches wait for your red pill, in 61 separate stacks (38 Wolf Hall, 23 Oracle); one red pill on Wolf Hall's oracle/next ships 120 of them; the oldest is from 2026-10-31.");
  assert.match(renderSystemState({ ...s, at: '2026-12-12T12:00:00Z', day: TODAY }), /Branches waiting: 206 \(159 Wolf Hall, 47 Oracle\), in 61 separate stacks/);
  // A saved state from before 12/12 (no stacks field) reads as before.
  const old = { ...s, night: { branches: { total: 2, wolfHall: 1, oracle: 1, oldest: { date: '2026-11-01' } } } };
  assert.equal(attention(old)[0], '2 night branches wait for your red pill (1 Wolf Hall, 1 Oracle); the oldest is from 2026-11-01.');
});

test('markShips: a git failure counts every branch as its own stack', async () => {
  const rows = [{ branch: 'a', sha: '1' }, { branch: 'b', sha: '2' }];
  await markShips(rows, () => { throw new Error('git broke'); });
  const rejected = [{ branch: 'a', sha: '1' }, { branch: 'b', sha: '2' }];
  await markShips(rejected, async () => { throw new Error('git broke'); });
  assert.deepEqual(rejected.map((r) => r.tip), [true, true]);
  assert.deepEqual(rows.map((r) => r.tip), [true, true]);
  const empty = [{ branch: 'a', sha: '1' }, { branch: 'b', sha: '2' }];
  await markShips(empty, async () => '\n');
  assert.deepEqual(empty.map((r) => r.tip), [true, true]);
});

test('waitingBranches on a real repo: steps fold into their tip, oracle/next counts its steps, two names = one stack', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redpill-'));
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
  const commit = (msg) => { fs.writeFileSync(path.join(dir, 'f.txt'), msg); git('add', 'f.txt'); git('commit', '-q', '-m', msg); };
  try {
    git('init', '-q', '-b', 'main'); commit('base');
    // A stack of three on main: s1 < s2 < s3, and s3 also named s3-copy.
    git('checkout', '-q', '-b', 'oracle/night-s1'); commit('s1');
    git('checkout', '-q', '-b', 'oracle/night-s2'); commit('s2');
    git('checkout', '-q', '-b', 'oracle/night-s3'); commit('s3');
    git('branch', 'oracle/night-s3-copy');
    // oracle/next holds two task branches.
    git('checkout', '-q', 'main'); git('checkout', '-q', '-b', 'oracle/night-n1'); commit('n1');
    git('checkout', '-q', '-b', 'oracle/night-n2'); commit('n2');
    git('branch', 'oracle/next');
    // A lone branch, and one already in main (not waiting).
    git('checkout', '-q', 'main'); git('checkout', '-q', '-b', 'oracle/night-lone'); commit('lone');
    git('checkout', '-q', 'main'); git('branch', 'oracle/night-shipped');
    const br = await waitingBranches([{ repo: 'wolf-hall', dir }]);
    const by = Object.fromEntries(br.map((b) => [b.branch, b]));
    assert.equal(by['oracle/night-shipped'], undefined);
    assert.equal(br.length, 8);
    assert.deepEqual(br.filter((b) => b.tip).map((b) => b.branch).sort().length, 3); // s3 (one of its two names), next, lone
    assert.equal(by['oracle/night-s1'].tip, false);
    assert.equal(by['oracle/night-s2'].tip, false);
    assert.notEqual(by['oracle/night-s3'].tip, by['oracle/night-s3-copy'].tip);
    assert.equal(by['oracle/night-n1'].tip, false);
    assert.equal(by['oracle/next'].tip, true);
    assert.equal(by['oracle/night-lone'].tip, true);
    assert.equal(by['oracle/night-n1'].inNext, true);
    assert.equal(by['oracle/night-lone'].inNext, undefined);
    const c = branchCounts(br);
    assert.equal(c.stacks, 3);
    assert.equal(c.inNext, 2);
    assert.match(redPillLine(br, TODAY), /8 night branches waiting on you, in 3 separate stacks \(3 Wolf Hall\); one red pill on Wolf Hall's oracle\/next ships 2 of them\./);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
