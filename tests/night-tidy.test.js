// Night tidy (12/6, Horace's spring cleaning 5A): worktree copies go, branches and real changes stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { changeState, tidyVerdict, tidyNightWorktrees } from '../server/night-tidy.js';

const DAY = 86400e3;
const NOW = Date.parse('2026-12-06T13:15:00Z');

test('changeState: only node_modules/.wrangler untracked is ignorable', () => {
  assert.equal(changeState(''), 'clean');
  assert.equal(changeState('?? node_modules/\n'), 'ignorable');
  assert.equal(changeState('?? node_modules/\n?? .wrangler/\n'), 'ignorable');
  assert.equal(changeState('?? node_modules/\n?? notes.md\n'), 'changed');
  assert.equal(changeState(' M index.html\n'), 'changed');
});

test('tidyVerdict: merged or 14 days old goes; changes, fresh or recently touched stay', () => {
  const old = NOW - 20 * DAY;
  assert.equal(tidyVerdict({ state: 'clean', merged: true, lastCommitMs: NOW - 2 * DAY }, NOW).remove, true);
  assert.equal(tidyVerdict({ state: 'ignorable', merged: false, lastCommitMs: old }, NOW).remove, true);
  assert.equal(tidyVerdict({ state: 'changed', merged: true, lastCommitMs: old }, NOW).remove, false);
  assert.equal(tidyVerdict({ state: 'clean', merged: false, lastCommitMs: NOW - 5 * DAY }, NOW).why, 'still fresh');
  assert.equal(tidyVerdict({ state: 'clean', merged: true, lastCommitMs: NOW - 3600e3 }, NOW).remove, false, 'a run still working');
  assert.equal(tidyVerdict({ state: 'clean', merged: true, lastCommitMs: old, newestTouchMs: NOW - 3600e3 }, NOW).remove, false);
});

test('tidyNightWorktrees on a real repo: removes the right copies, keeps every branch', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tidy-'));
  const repo = path.join(base, 'repo'), root = path.join(base, 'night');
  const g = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  fs.mkdirSync(repo); fs.mkdirSync(root);
  g(repo, 'init', '-q', '-b', 'main'); g(repo, 'config', 'user.email', 't@t'); g(repo, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a'); g(repo, 'add', '.'); g(repo, 'commit', '-qm', 'a');
  const mk = (name, extra) => {
    const dir = path.join(root, name);
    g(repo, 'worktree', 'add', '-q', '-b', `night/${name}`, dir);
    if (extra) extra(dir);
    return dir;
  };
  const merged = mk('merged');
  const stale = mk('stale', (d) => { fs.writeFileSync(path.join(d, 's.txt'), 's'); g(d, 'add', '.'); g(d, 'commit', '-qm', 's'); fs.mkdirSync(path.join(d, 'node_modules')); fs.writeFileSync(path.join(d, 'node_modules', 'x'), 'x'); });
  // Like the real night copies: node_modules is a symlink to the main repo's packages, which must survive.
  const pkgs = path.join(base, 'main-node_modules'); fs.mkdirSync(pkgs); fs.writeFileSync(path.join(pkgs, 'keep.js'), 'k');
  const linked = mk('linked', (d) => { fs.writeFileSync(path.join(d, 'l.txt'), 'l'); g(d, 'add', '.'); g(d, 'commit', '-qm', 'l'); fs.symlinkSync(pkgs, path.join(d, 'node_modules')); });
  const dirty = mk('dirty', (d) => { fs.writeFileSync(path.join(d, 'd.txt'), 'd'); g(d, 'add', '.'); g(d, 'commit', '-qm', 'd'); fs.writeFileSync(path.join(d, 'wip.md'), 'unsaved'); });
  // "Now" a month ahead, so every commit counts as old.
  const r = await tidyNightWorktrees({ repos: [repo], root, now: Date.now() + 30 * DAY, touch: () => 0, log: null });
  const gone = r.removed.map((x) => path.basename(x.dir)).sort();
  assert.deepEqual(gone, ['linked', 'merged', 'stale']);
  assert.ok(!fs.existsSync(linked) && fs.existsSync(path.join(pkgs, 'keep.js')), 'the symlinked packages are untouched');
  assert.ok(!fs.existsSync(merged) && !fs.existsSync(stale));
  assert.ok(fs.existsSync(path.join(dirty, 'wip.md')), 'unsaved work is never removed');
  const branches = g(repo, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean).sort();
  assert.deepEqual(branches, ['main', 'night/dirty', 'night/linked', 'night/merged', 'night/stale'], 'branches all stay');
  fs.rmSync(base, { recursive: true, force: true });
});
