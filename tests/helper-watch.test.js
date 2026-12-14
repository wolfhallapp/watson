// Helper watch (12/14, Horace 12/13): she never says "still working" about a helper that died. On 12/11 the D&D helpers
// died at a context reset and she kept saying they were building for ~45 min.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HelperWatch, helperFromToolUse, finishedWords, QUIET_MS } from '../server/helper-watch.js';
import { wallState } from '../server/wall.js';

function clock(start = Date.UTC(2026, 11, 11, 19, 0)) { let t = start; const f = () => t; f.add = (ms) => { t += ms; }; return f; }
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hw-')), 'helpers.json');

test('which tool calls are helpers', () => {
  assert.deepEqual(helperFromToolUse('Agent', { description: 'Build the D&D engine', prompt: 'x' }), { kind: 'agent', what: 'Build the D&D engine', background: true });
  assert.equal(helperFromToolUse('Task', { description: 'Check it', run_in_background: false }).background, false);
  assert.equal(helperFromToolUse('Workflow', { script: 'x' }).kind, 'workflow');
  assert.equal(helperFromToolUse('mcp__watson__crew_handoff', { to: 'Keymaster', title: 'Set the Pool', run: true }).what, 'Keymaster: Set the Pool');
  assert.equal(helperFromToolUse('mcp__watson__crew_handoff', { to: 'Keymaster', run: false }), null, 'a plain handoff is not a running helper');
  assert.equal(helperFromToolUse('Bash', { command: 'ls' }), null);
});

test('the 12/11 case: a context reset ends every running helper, and she is told what each finished', () => {
  const now = clock();
  const hw = new HelperWatch({ now });
  hw.toolUse('t1', 'Agent', { description: 'Worker D&D engine' });
  hw.toolUse('t2', 'Agent', { description: 'D&D phone screen' });
  hw.toolResult('t1'); hw.toolResult('t2'); // background: only launched, still running
  assert.equal(hw.snapshot().filter((r) => r.state === 'running').length, 2);
  hw.step('t1', 'Edit', { file_path: '/home/x/wt/wh-dnd/cloudflare-worker.js' });
  hw.step('t1', 'Bash', { command: 'git commit -m "engine"' });
  now.add(20 * 60000);
  assert.equal(hw.sessionGone('my conversation restarted'), 2);
  assert.ok(hw.hasNote());
  const note = hw.takeNote();
  assert.match(note, /not from Horace/);
  assert.match(note, /"Worker D&D engine" STOPPED after 20 min/);
  assert.match(note, /1 commit; changed cloudflare-worker\.js/);
  assert.match(note, /"D&D phone screen" STOPPED/);
  assert.match(note, /Never tell Neo a stopped helper is still working/);
  assert.equal(hw.takeNote(), '', 'told once');
  const rows = hw.snapshot();
  assert.ok(rows.every((r) => r.state === 'stopped'));
  assert.match(rows[0].text, /stopped\. Finished: 1 commit/);
  assert.doesNotMatch(rows[0].text, /wh-dnd/, 'no full paths on the wall');
});

test('an Oracle restart: helpers saved as running come back as stopped', () => {
  const file = tmp();
  const now = clock();
  const a = new HelperWatch({ file, now });
  a.toolUse('t1', 'Agent', { description: 'Build the TV page' });
  a.toolUse('t2', 'Agent', { description: 'Quick check', run_in_background: false });
  a.toolResult('t2'); // foreground finished cleanly
  const b = new HelperWatch({ file, now });
  assert.equal(b.load(), 1);
  const note = b.takeNote();
  assert.match(note, /"Build the TV page" STOPPED .*the Oracle restarted/);
  assert.doesNotMatch(note, /Quick check/);
  const c = new HelperWatch({ file, now });
  assert.equal(c.load(), 0, 'not counted twice');
  assert.equal(c.takeNote(), '', 'already told');
});

test('quiet past the ETA (or 10 min without one) is flagged once, and a new step clears it', () => {
  const now = clock();
  const hw = new HelperWatch({ now });
  hw.toolUse('t1', 'Agent', { description: 'Long build' });
  hw.eta(30); // her working_on ETA right after she started it
  now.add(QUIET_MS + 1000);
  assert.equal(hw.check(), 0, 'quiet but still inside its 30 min estimate');
  now.add(25 * 60000);
  assert.equal(hw.check(), 1);
  assert.match(hw.takeNote(), /"Long build" has gone quiet: no step for 35 min, past its 30 min estimate/);
  assert.equal(hw.check(), 0, 'flagged once');
  hw.step('t1', 'Read', { file_path: 'a.js' });
  assert.equal(hw.snapshot()[0].state, 'running');
  const hw2 = new HelperWatch({ now });
  hw2.toolUse('t9', 'Agent', { description: 'No ETA' });
  now.add(QUIET_MS);
  assert.equal(hw2.check(), 1);
});

test('the SDK bookends: progress keeps it alive, a failure or worker restart is a stop, completion is quiet', () => {
  const now = clock();
  const hw = new HelperWatch({ now });
  hw.toolUse('t1', 'Agent', { description: 'A' });
  hw.toolUse('t2', 'Agent', { description: 'B' });
  hw.toolUse('t3', 'Workflow', { script: 'x' });
  hw.system({ type: 'system', subtype: 'task_started', task_id: 'k1', tool_use_id: 't1', description: 'A' });
  now.add(QUIET_MS + 1);
  hw.system({ type: 'system', subtype: 'task_progress', task_id: 'k1', summary: 'wrote the engine' });
  hw.system({ type: 'system', subtype: 'task_notification', task_id: 'k2', tool_use_id: 't2', status: 'stopped', reason: 'worker_restart', summary: '', output_file: '' });
  hw.system({ type: 'system', subtype: 'task_notification', tool_use_id: 't3', status: 'completed', summary: 'all done', output_file: '' });
  assert.equal(hw.check(), 0, 'A had progress just now');
  const note = hw.takeNote();
  assert.match(note, /"B" STOPPED .*restarted/);
  assert.doesNotMatch(note, /a workflow/, 'a completed workflow is not a stop');
  assert.equal(hw.snapshot().map((r) => r.what).join(','), 'A,B', 'a finished workflow leaves the wall');
  hw.system({ type: 'system', subtype: 'task_notification', task_id: 'k1', status: 'failed', summary: 'tests broke', output_file: '' });
  assert.match(hw.takeNote(), /"A" STOPPED .*it failed\)\. What it finished: its own summary: tests broke/);
});

test('a crew sub-run is done when its tool call returns; an error result is a stop', () => {
  const hw = new HelperWatch({ now: clock() });
  hw.toolUse('c1', 'mcp__watson__crew_handoff', { to: 'Mifune', title: 'Pantry count', run: true });
  hw.toolResult('c1');
  assert.equal(hw.snapshot().length, 0);
  hw.toolUse('c2', 'mcp__watson__crew_handoff', { to: 'Trinity', title: 'Verse', run: true });
  hw.toolResult('c2', true);
  assert.match(hw.takeNote(), /"Trinity: Verse" STOPPED .*failed/);
});

test('finished words fall back to the last steps', () => {
  assert.equal(finishedWords({ steps: ['Reading a.js', 'Searching the code'], files: [], commits: [] }), 'last steps: Reading a.js; Searching the code');
  assert.equal(finishedWords({ steps: [], files: [], commits: [], stepCount: 0 }), 'nothing I could see');
});

test('the wall carries the helper rows', async () => {
  const w = await wallState({ helpers: [{ kind: 'agent', what: 'X', state: 'stopped', text: 'X: stopped' }], getWeather: async () => ({ periods: [] }) });
  assert.equal(w.helpers.length, 1);
  assert.equal(w.helpers[0].state, 'stopped');
  const w2 = await wallState({ getWeather: async () => ({ periods: [] }) });
  assert.deepEqual(w2.helpers, []);
});

test('her conversation gets the note in front of her next turn; the Night Shift and routines do not', async () => {
  const { ORACLE, NIGHT, ROUTINE, APP_WALK, helperWatch } = await import('../server/agent.js');
  assert.equal(ORACLE.helperWatch, helperWatch);
  assert.equal(NIGHT.helperWatch, null);
  assert.equal(ROUTINE.helperWatch, null);
  assert.equal(APP_WALK.helperWatch, null);
  const file = helperWatch.file;
  helperWatch.file = null; // never touch the real data/helpers.json from a test
  try {
    helperWatch.toolUse('test-x', 'Agent', { description: 'Test helper' });
    helperWatch.sessionGone('test');
    assert.match(ORACLE.pendingNote(), /"Test helper" STOPPED/);
    assert.doesNotMatch(ORACLE.pendingNote() || '', /Test helper/);
  } finally { helperWatch.file = file; helperWatch.list.clear(); }
});
