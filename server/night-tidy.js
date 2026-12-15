// Auto-tidy for the Night Shift's worktrees (Horace's spring cleaning pick 5A, 12/6/2026).
// By 12/6 ~/night held 683 worktree copies (75 GB). Every morning, code only: a worktree under ~/night is removed
// once its branch is merged into main or its last commit is 14+ days old. The BRANCH always stays (nothing is lost);
// only the folder copy goes. A worktree with any change of its own is kept and listed; the only untracked things
// that don't count are reinstallable folders (node_modules, .wrangler). Anything touched in the last day is left
// alone, so a Night Shift run that is still working is never pulled out from under it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR } from './config.js';

export const NIGHT_ROOT = path.join(os.homedir(), 'night');
export const TIDY_REPOS = [path.join(os.homedir(), 'projects/wolf-hall-app'), '/mnt/c/Users/Owner/Documents/watson'];
export const TIDY_LOG = path.join(DATA_DIR, 'night-tidy.log');
export const TIDY_RULES = { maxAgeDays: 14, minQuietHours: 24, ignorable: ['node_modules/', 'node_modules', '.wrangler/'] }; // 'node_modules' alone = a symlink to the main repo's

// Async (12/15): ~100 worktrees x 3-4 blocking git calls on /mnt/c froze the Oracle server at 7:15 every morning.
const execFileP = promisify(execFile);
const gitRun = async (cwd, args) => (await execFileP('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })).stdout;

/** Worktrees of `repo` that live under `root`: [{ dir, branch }]. */
export async function listWorktrees(repo, root, git = gitRun) {
  const out = [];
  let cur = null;
  for (const line of (await git(repo, ['worktree', 'list', '--porcelain'])).split('\n')) {
    if (line.startsWith('worktree ')) { cur = { dir: line.slice(9), branch: null }; out.push(cur); }
    else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).replace(/^refs\/heads\//, '');
  }
  return out.filter((w) => w.dir.startsWith(root + path.sep));
}

/** "clean", "ignorable" (only node_modules/.wrangler untracked) or "changed". */
export function changeState(porcelain, ignorable = TIDY_RULES.ignorable) {
  const lines = porcelain.split('\n').filter(Boolean);
  if (!lines.length) return 'clean';
  return lines.every((l) => l.startsWith('?? ') && ignorable.includes(l.slice(3))) ? 'ignorable' : 'changed';
}

/** Decide for one worktree. Pure, so it's tested without git. */
export function tidyVerdict({ state, merged, lastCommitMs, newestTouchMs }, now = Date.now(), rules = TIDY_RULES) {
  if (state === 'changed') return { remove: false, why: 'has its own changes' };
  if (now - Math.max(lastCommitMs || 0, newestTouchMs || 0) < rules.minQuietHours * 3600e3) return { remove: false, why: 'touched in the last day' };
  if (merged) return { remove: true, why: 'merged into main' };
  if (now - (lastCommitMs || 0) >= rules.maxAgeDays * 86400e3) return { remove: true, why: `${rules.maxAgeDays}+ days old (branch kept)` };
  return { remove: false, why: 'still fresh' };
}

/** Newest modification time of the worktree's own files (top level and one level down; cheap, skips ignorable dirs). */
function newestTouch(dir, ignorable) {
  let newest = 0;
  const skip = new Set(['.git', ...ignorable.map((s) => s.replace(/\/$/, ''))]); // incl. a node_modules symlink
  const visit = (d, depth) => {
    let names = [];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of names) {
      if (skip.has(n.name)) continue;
      const p = path.join(d, n.name);
      try { newest = Math.max(newest, fs.statSync(p).mtimeMs); } catch { /* gone */ }
      if (n.isDirectory() && depth < 1) visit(p, depth + 1);
    }
  };
  visit(dir, 0);
  return newest;
}

/** One pass over every repo. Returns { removed, kept, line }; appends one line to the log. */
export async function tidyNightWorktrees({ repos = TIDY_REPOS, root = NIGHT_ROOT, now = Date.now(), git = gitRun, touch = newestTouch, dryRun = false, log = TIDY_LOG, rules = TIDY_RULES } = {}) {
  const removed = [], kept = [];
  for (const repo of repos) {
    if (!fs.existsSync(repo)) continue;
    try { await git(repo, ['worktree', 'prune']); } catch { /* fine */ }
    let wts = [];
    try { wts = await listWorktrees(repo, root, git); } catch (e) { kept.push({ dir: repo, why: `couldn't list worktrees: ${e.message}` }); continue; }
    for (const w of wts) {
      try {
        const state = changeState(await git(w.dir, ['status', '--porcelain']), rules.ignorable);
        const lastCommitMs = Number((await git(w.dir, ['log', '-1', '--format=%ct'])).trim()) * 1000;
        const merged = w.branch ? !(await git(repo, ['cherry', 'main', w.branch])).split('\n').some((l) => l.startsWith('+')) : false;
        const v = tidyVerdict({ state, merged, lastCommitMs, newestTouchMs: state === 'clean' || state === 'ignorable' ? touch(w.dir, rules.ignorable) : 0 }, now, rules);
        if (!v.remove) { kept.push({ dir: w.dir, why: v.why }); continue; }
        if (!dryRun) {
          // A node_modules symlink points at the main repo's packages: unlink it first so nothing can follow it.
          const nm = path.join(w.dir, 'node_modules');
          try { if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm); } catch { /* none */ }
          await git(repo, ['worktree', 'remove', ...(state === 'ignorable' ? ['--force'] : []), w.dir]);
        }
        removed.push({ dir: w.dir, branch: w.branch, why: v.why });
      } catch (e) { kept.push({ dir: w.dir, why: `error: ${String(e.message).split('\n')[0]}` }); }
    }
  }
  const changed = kept.filter((k) => k.why === 'has its own changes').length;
  const line = `Night tidy${dryRun ? ' (dry run)' : ''}: removed ${removed.length} worktree copies, kept ${kept.length} (${changed} with their own changes). Branches untouched.`;
  if (log && !dryRun) {
    try { fs.appendFileSync(log, `${new Date(now).toISOString()} ${line}\n${removed.map((r) => `  - ${r.dir} (${r.branch || 'detached'}): ${r.why}`).join('\n')}${removed.length ? '\n' : ''}`); } catch { /* log is best effort */ }
  }
  return { removed, kept, line };
}
