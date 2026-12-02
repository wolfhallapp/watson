// "Time to sleep" (12/2): the command file the Windows dimmer takes. Uses a temp file, never the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dimMonitors, sleeping } from '../server/monitors.js';
import { unattendedBlock } from '../server/agent.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mon-')), 'go');

test('done once the dimmer takes the command', async () => {
  const file = tmp();
  const taker = setInterval(() => fs.rmSync(file, { force: true }), 30);
  assert.equal(await dimMonitors({ file, waitMs: 2000, stepMs: 20 }), true);
  clearInterval(taker);
});

test('dimmer not running: says so and leaves no command behind', async () => {
  const file = tmp();
  assert.equal(await dimMonitors({ file, waitMs: 60, stepMs: 20 }), false);
  assert.equal(fs.existsSync(file), false);
});

test('unattended routines cannot black out the monitors', () => {
  assert.ok(unattendedBlock('mcp__watson__sleep_monitors', {}));
});

test('sleeping: until 6 AM when said at night, otherwise only while the monitors are dark', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-'));
  const is = (d) => sleeping({ dir, now: () => d.getTime() });
  const said = (d) => { fs.writeFileSync(path.join(dir, 'monitor-sleep.at'), 'asleep'); fs.utimesSync(path.join(dir, 'monitor-sleep.at'), d, d); };
  assert.equal(is(new Date(2026, 11, 2, 1)), false);
  said(new Date(2026, 11, 2, 0, 30));
  assert.equal(is(new Date(2026, 11, 2, 3)), true);
  assert.equal(is(new Date(2026, 11, 2, 6, 1)), false);
  said(new Date(2026, 11, 2, 23));
  assert.equal(is(new Date(2026, 11, 3, 5, 59)), true);
  said(new Date(2026, 11, 2, 14)); // a nap
  assert.equal(is(new Date(2026, 11, 2, 15)), false);
  fs.writeFileSync(path.join(dir, 'monitor-dim.json'), '{}');
  assert.equal(is(new Date(2026, 11, 2, 15)), true);
});
