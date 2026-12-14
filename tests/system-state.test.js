import test from 'node:test';
import assert from 'node:assert/strict';
import { agentSummary, openQueue, attention, systemLine } from '../server/system-state.js';

const now = new Date('2026-12-03T20:00:00Z');

test('agentSummary: a question left after Horace spoke is waiting; usage lines are ignored', () => {
  const s = agentSummary([
    { at: '2026-11-05T00:10:00Z', role: 'you', text: 'make me a channel' },
    { at: '2026-11-05T00:12:00Z', role: 'watson', text: 'Happy to. First step: what name do you want for the channel?' },
    { at: '2026-11-05T00:16:00Z', role: 'system', text: 'Usage: session +1%' },
  ], now);
  assert.equal(s.question, 'First step: what name do you want for the channel?');
  assert.equal(s.idleDays, 28);
  assert.equal(s.horaceDays, 28);
});

test('agentSummary: no question once Horace has the last word, or the agent ends without asking', () => {
  assert.equal(agentSummary([{ at: '2026-12-03T10:00:00Z', role: 'watson', text: 'Want it?' }, { at: '2026-12-03T11:00:00Z', role: 'you', text: 'yes' }], now).question, null);
  assert.equal(agentSummary([{ at: '2026-12-03T10:00:00Z', role: 'watson', text: 'Done, honey.' }], now).question, null);
  assert.equal(agentSummary([], now).lastAt, null);
});

test('openQueue counts only open items', () => {
  assert.deepEqual(openQueue('- [ ] one\n- [x] done\n  - [ ] two\ntext'), ['one', 'two']);
});

test('attention and systemLine: version gap, failing tests, branches, unpushed commits', () => {
  const s = {
    agents: [{ name: 'the Architect', idleDays: 3, horaceDays: 20, question: 'Which one?' }, { name: 'the Oracle', idleDays: 0, horaceDays: 0, question: null }],
    night: { branches: { total: 2, wolfHall: 1, oracle: 1, oldest: { date: '2026-11-01' } } },
    wolfHall: { liveVersion: 'v765-2026-12-03', repoVersion: 'v766-2026-12-03', tests: { ran: 10, failed: ['a.mjs'] }, repo: { branch: 'main', ahead: 3, changed: 0 } },
    oracle: { repo: { branch: 'main', ahead: 0, changed: 2 } },
    problems: [],
  };
  const a = attention(s);
  assert.equal(a.length, 6);
  assert.match(a[0], /Architect asked you something 3 days ago: "Which one\?"/);
  assert.match(a[1], /repo has v766.*live is still v765/);
  assert.match(a[2], /1 of 10 Wolf Hall tests fail/);
  const line = systemLine(s);
  assert.match(line, /^🧭 System: 6 things need you/);
  assert.match(line, /Wolf Hall live v765/);
  assert.match(line, /haven't talked to the Architect/);
  assert.doesNotMatch(line, /the Oracle in two weeks/);
});

test('live newer than the repo is called out as a hazard', () => {
  const a = attention({ agents: [], wolfHall: { liveVersion: 'v770-x', repoVersion: 'v765-x' }, oracle: {}, problems: [] });
  assert.match(a[0], /NEWER than the repo/);
  assert.equal(systemLine({ agents: [], wolfHall: {}, oracle: {}, problems: [] }), '🧭 System: all quiet, nothing waiting on you.');
});

test('memoryDrift and attention: flags files that differ or exist on one side only', async () => {
  const { memoryDrift, renderSystemState } = await import('../server/system-state.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memdrift-'));
  const a = path.join(root, 'a'), b = path.join(root, 'b'); fs.mkdirSync(a); fs.mkdirSync(b);
  for (const d of [a, b]) { fs.writeFileSync(path.join(d, 'MEMORY.md'), '- x\n'); fs.writeFileSync(path.join(d, 'same.md'), 'same'); }
  assert.deepEqual(memoryDrift([a, b]), { files: 2, onlyA: [], onlyB: [], differ: [] });
  fs.writeFileSync(path.join(b, 'MEMORY.md'), '- x\n- y\n'); fs.writeFileSync(path.join(a, 'new.md'), 'n'); fs.writeFileSync(path.join(b, 'notes.txt'), 'ignored');
  const m = memoryDrift([a, b]);
  assert.deepEqual(m, { files: 3, onlyA: ['new.md'], onlyB: [], differ: ['MEMORY.md'] });
  const s = { at: '2026-12-14T08:00:00Z', agents: [], memory: m, problems: [] };
  assert.match(attention(s)[0], /memory folders have drifted \(2 files: MEMORY\.md, new\.md\)/);
  assert.match(renderSystemState(s), /Memory folders: drifted/);
  assert.equal(attention({ agents: [], memory: { files: 3, onlyA: [], onlyB: [], differ: [] }, problems: [] }).length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});
