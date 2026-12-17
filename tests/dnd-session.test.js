// D&D "session over" (Night Shift 12/14): turning table mode off runs Wolf Hall's dnd-act.sh --session-over in the
// right checkout, reports its one line, and never throws or blocks when the script is missing or fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findWhDir, saveDndSession, whDirs } from '../server/dnd-session.js';

test('the checkout: DND_WH_DIR first, then the main checkout, then the D&D worktree; only one that has the script', () => {
  const dirs = whDirs('/home/h');
  assert.deepEqual(dirs.slice(-2), ['/home/h/projects/wolf-hall-app', '/home/h/wt/wh-dnd']);
  assert.equal(findWhDir(['/a', '/b'], (p) => p === '/b/scripts/dnd-act.sh'), '/b');
  assert.equal(findWhDir(['/a'], () => false), null);
});

test('runs the save in that folder and passes its last line on', async () => {
  let call;
  const run = (cmd, args, opts, cb) => { call = { cmd, args, cwd: opts.cwd }; cb(null, 'Saved session 3 (2026-12-19): 120 lines this session, 541 in the game. Files: a, b, c.\n', ''); };
  const r = await saveDndSession({ dir: '/wh', run });
  assert.deepEqual(call, { cmd: 'bash', args: ['scripts/dnd-act.sh', '--session-over'], cwd: '/wh' });
  assert.equal(r.ok, true);
  assert.match(r.text, /^Saved session 3/);
});

test('nothing new is fine; a failure says why and never throws', async () => {
  assert.match((await saveDndSession({ dir: '/wh', run: (c, a, o, cb) => cb(null, 'Nothing new since session 3; nothing saved.\n', '') })).text, /Nothing new/);
  const fail = await saveDndSession({ dir: '/wh', run: (c, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', 'dnd-act: the worker answered 500 for the game state; nothing saved\n') });
  assert.equal(fail.ok, false);
  assert.match(fail.text, /not saved: dnd-act: the worker answered 500/);
  const old = await saveDndSession({ dir: '/wh', run: (c, a, o, cb) => cb(new Error('x'), '', 'dnd-act: unknown option --session-over\n') });
  assert.match(old.text, /does not have --session-over yet/);
  assert.match((await saveDndSession({ dir: null })).text, /No Wolf Hall checkout/);
});

test('the dnd_table tool saves on off (and only on off)', () => {
  const src = fs.readFileSync(new URL('../server/tools.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ (?:preflightDnd, )?saveDndSession \} from '\.\/dnd-session\.js'/);
  assert.match(src, /action === 'off' \? ` \$\{\(await saveDndSession\(\)\)\.text\}` : ''/);
});
