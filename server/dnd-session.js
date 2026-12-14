// D&D "session over" (Night Shift 12/14, Horace 12/13): when the Oracle turns table mode off, she saves the night's
// story, the full log and the state into data/dnd/ by running Wolf Hall's `bash scripts/dnd-act.sh --session-over`.
// It only reads the game. Saving again the same night rewrites that session, and nothing new saves nothing, so a
// table-off for a break is harmless. A failed save never blocks turning table mode off; she just hears why.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The Wolf Hall checkout that has the script: DND_WH_DIR, else the main checkout, else the D&D worktree.
export function whDirs(home = os.homedir()) {
  return [process.env.DND_WH_DIR, path.join(home, 'projects', 'wolf-hall-app'), path.join(home, 'wt', 'wh-dnd')].filter(Boolean);
}
export function findWhDir(dirs = whDirs(), exists = (p) => fs.existsSync(p)) {
  return dirs.find((d) => exists(path.join(d, 'scripts', 'dnd-act.sh'))) || null;
}

/** Runs the save; resolves { ok, text } (never rejects). */
export function saveDndSession({ dir = findWhDir(), run = execFile, timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    if (!dir) return resolve({ ok: false, text: 'No Wolf Hall checkout with scripts/dnd-act.sh, so the session was not saved.' });
    run('bash', ['scripts/dnd-act.sh', '--session-over'], { cwd: dir, timeout: timeoutMs, encoding: 'utf8' }, (err, stdout, stderr) => {
      const out = String(stdout || '').trim(), errText = String(stderr || '').trim();
      if (err) {
        const why = /unknown option --session-over/.test(errText)
          ? 'this Wolf Hall checkout does not have --session-over yet (the v796 branch is not merged)'
          : (errText.split('\n').pop() || err.message || 'it failed');
        return resolve({ ok: false, text: `The session was not saved: ${why}` });
      }
      resolve({ ok: true, text: out.split('\n').pop() || 'Session saved.' });
    });
  });
}
