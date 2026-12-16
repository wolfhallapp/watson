// Night Shift 12/16 (port of 81070c5, 12/11): the Red Pill board folds a night branch already inside a newer
// waiting branch into that stack tip's card, so a straight stack of night branches is one card, not twelve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildBoard, foldStacks, markStackTips, waitingBranches } from '../server/nightboard.js';

const card = (branch, o = {}) => ({ repo: 'oracle', branch, version: '', date: '2026-12-16', commits: 1, summary: branch, shots: [], link: '', questions: [], ...o });
const q = (id, text) => ({ id, text, options: [{ k: 'A', t: 'yes' }, { k: 'B', t: 'no' }] });

test('foldStacks: stacked branches fold into their tip, questions and pictures follow, newest first', () => {
  const out = foldStacks([
    card('oracle/tip', { date: '2026-12-16', questions: [q('or:tip:1', 'Ship it?')], shots: ['a.png'], commits: 12 }),
    card('oracle/mid', { date: '2026-12-15', stackTip: 'oracle/tip', questions: [q('or:mid:1', 'Which voice?'), q('or:mid:2', 'Ship it?')], shots: ['b.png'] }),
    card('oracle/old', { date: '2026-12-14', stackTip: 'oracle/tip', questions: [q('or:old:1', 'Keep the log?')] }),
    card('oracle/alone', { date: '2026-12-13' }),
  ]);
  assert.deepEqual(out.map((c) => c.branch), ['oracle/tip', 'oracle/alone']);
  const tip = out[0];
  assert.match(tip.summary, /^oracle\/tip \(includes 2 stacked night branches\)$/);
  assert.deepEqual(tip.questions.map((x) => x.id), ['or:tip:1', 'or:mid:1', 'or:old:1']); // repeated "Ship it?" asked once
  assert.deepEqual(tip.shots, ['a.png', 'b.png']);
  assert.equal(tip.commits, 12);
});

test('foldStacks: version range, a repeated number, a missing tip and the other repo', () => {
  const wh = (b, o) => ({ ...card(b, o), repo: 'wolf-hall' });
  const out = foldStacks([
    wh('oracle/next', { version: 'v822' }),
    wh('oracle/night-a', { version: 'v820', stackTip: 'oracle/next' }),
    wh('oracle/night-b', { version: 'v821', stackTip: 'oracle/next' }),
    card('oracle/same', { version: '' }),
    card('oracle/orphan', { stackTip: 'oracle/gone' }), // its tip isn't listed: keeps its own card
    card('oracle/next', { stackTip: undefined }), // same name, other repo: not a tip for the Wolf Hall kids
  ]);
  assert.equal(out.find((c) => c.repo === 'wolf-hall').summary, 'oracle/next (includes 2 stacked night branches, v820-v821)');
  assert.ok(out.some((c) => c.branch === 'oracle/orphan'));
  assert.equal(out.length, 4);
  const same = foldStacks([card('t', { version: 'v819' }), card('k', { version: 'v819', stackTip: 't' })]);
  assert.equal(same[0].summary, 't (includes 1 stacked night branch)'); // not "v819-v819"
});

test('buildBoard folds by stackTip, caps 12 questions a card, and sends no stackTip to the app', () => {
  const branches = [{ repo: 'oracle', branch: 'oracle/tip', date: '2026-12-16', subject: 'Tip' }];
  for (let i = 0; i < 14; i++) branches.push({ repo: 'oracle', branch: `oracle/k${i}`, date: '2026-12-15', subject: `K${i}`, stackTip: 'oracle/tip' });
  const extra = branches.slice(1).map((b, i) => ({ branch: b.branch, questions: [q(`or:k${i}:1`, `Question ${i}?`)] }));
  const board = buildBoard(branches, [], extra);
  assert.equal(board.branches.length, 1);
  assert.equal(board.branches[0].questions.length, 12);
  assert.match(board.branches[0].summary, /includes 14 stacked/);
  assert.ok(!('stackTip' in board.branches[0]));
});

test('markStackTips on a real repo: a straight stack, oracle/next first, a second name, a side branch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-stack-'));
  const g = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  try {
    g('init', '-q', '-b', 'main'); g('commit', '-q', '--allow-empty', '-m', 'base');
    g('checkout', '-qb', 'oracle/night-a'); g('commit', '-q', '--allow-empty', '-m', 'a');
    g('checkout', '-qb', 'oracle/night-b'); g('commit', '-q', '--allow-empty', '-m', 'b');
    g('checkout', '-qb', 'oracle/night-c'); g('commit', '-q', '--allow-empty', '-m', 'c');
    g('branch', 'oracle/next'); // same commit as night-c: oracle/next claims it
    g('checkout', '-qb', 'oracle/night-side', 'main'); g('commit', '-q', '--allow-empty', '-m', 'side');
    g('checkout', '-q', 'main'); g('branch', 'oracle/night-old-merged'); // in main: not waiting at all
    const rows = await waitingBranches('oracle', dir, {});
    const tip = Object.fromEntries(rows.map((r) => [r.branch, r.stackTip || '']));
    assert.deepEqual(tip, { 'oracle/next': '', 'oracle/night-a': 'oracle/next', 'oracle/night-b': 'oracle/next', 'oracle/night-c': 'oracle/next', 'oracle/night-side': '' });
    const board = buildBoard(rows, []);
    assert.deepEqual(board.branches.map((b) => b.branch).sort(), ['oracle/next', 'oracle/night-side']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('markStackTips: a git failure leaves every card on its own', async () => {
  const rows = [{ branch: 'a', sha: '1' }, { branch: 'b', sha: '2' }];
  await markStackTips('/nowhere', rows, async () => { throw new Error('git broke'); });
  assert.ok(rows.every((r) => !r.stackTip));
  const one = [{ branch: 'a', sha: '1' }]; let calls = 0;
  await markStackTips('/nowhere', one, async () => { calls++; return ''; });
  assert.equal(calls, 0); // one branch: no git call
});
