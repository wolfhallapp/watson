// One casino writer (Horace 12/12): Persephone. The Oracle's casino tool only reads now; its old write actions
// write nothing and answer with a hand-off to Persephone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWatsonTools, casinoHandoff, CASINO_WRITES } from '../server/tools.js';
import { unattendedBlock } from '../server/agent.js';

const src = fs.readFileSync(new URL('../server/tools.js', import.meta.url), 'utf8');
const agentSrc = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
const casino = () => createWatsonTools(() => {}, () => null).instance._registeredTools.casino;

test('every casino write action hands off to Persephone and writes nothing', async () => {
  assert.deepEqual(CASINO_WRITES, ['claim', 'ten_plus', 'play_run', 'add_offers']);
  const t = casino();
  for (const args of [
    { action: 'claim', site: 'Chumba' },
    { action: 'ten_plus', site: 'Stake', on: true },
    { action: 'play_run', results: [{ site: 'Pulsz', won: 3 }] },
    { action: 'add_offers', offers: [{ site: 'Stake.us', what: '2 SC', emailId: 'abc' }] },
  ]) {
    const r = await t.handler(args, {});
    const said = r.content[0].text;
    assert.ok(!r.isError, args.action);
    assert.match(said, /^Not logged: Persephone is the only casino writer/, args.action);
    assert.match(said, /crew_handoff \(to Persephone: /, args.action);
    assert.match(said, /that's Persephone's table/, args.action);
  }
  assert.match(casinoHandoff({ action: 'claim', site: 'Chumba' }), /he collected Chumba/);
  assert.match(casinoHandoff({ action: 'play_run', results: [{ site: 'Pulsz', won: 3 }] }), /Pulsz won 3 SC/);
  assert.match(casinoHandoff({ action: 'ten_plus', site: 'Stake', on: false }), /Stake was played down below 10 SC/);
});

test('the tool keeps a read action and has no casino write path left', () => {
  const block = src.slice(src.indexOf("'casino',"), src.indexOf("'school_attendance',"));
  assert.match(block, /z\.enum\(\['view', \.\.\.CASINO_WRITES\]\)/);
  assert.match(block, /workerGet\('\/gambling\/bonus-run'\)/);
  assert.doesNotMatch(src, /workerPostGambling/, 'no casino POST from the Oracle\'s tools');
  assert.doesNotMatch(block, /\/gambling\/(claim|site|play-run|offers)/);
  // view is a read, so routines may use it too
  assert.equal(unattendedBlock('mcp__watson__casino', { action: 'view' }), null);
});

test("the Oracle's prompt sends casino logging to Persephone, not her own casino tool", () => {
  assert.doesNotMatch(agentSrc, /you may still log it with the casino tool/);
  assert.match(agentSrc, /Casino logging goes to Persephone too \(Horace 12\/12: she is the only casino writer\)/);
  assert.match(agentSrc, /hand it to her with crew_handoff \(to Persephone\)/);
});
