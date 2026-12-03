// Front-door step 3 (12/3/2026): the crew bridge, the always-ask rule for deploys and pushes, and PC-only approvals.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classify, alwaysAsks, requestApproval, answerApproval, pendingApprovals, denyAllPending } from '../server/approvals.js';
import { isPcRequest } from '../server/devices.js';
import { recordUtterance, recentUtterances, useUtterance, setUtteranceDir, APPROVAL_TTL_MS } from '../server/utterances.js';
import { crewHandoff, setCrewDir, subRunBlock, validateHandoff, hardGate, neverRelayed, weekPctFromState, SUBRUN_OK, subRunPrompt } from '../server/crew.js';
import { unattendedBlock } from '../server/agent.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'crew-'));
const SRC = [{ label: 'Wolf Hall /health', url: 'https://wolf-hall.hall-horace.workers.dev/health' }];
const base = (over = {}) => ({ to: 'Keymaster', ask: 'What does the budget look like for next week?', builtOn: 'Pool read 3:10 PM', sources: SRC, needsHorace: false, ...over });
const fresh = () => { const crew = tmp(); const data = tmp(); setCrewDir(crew); setUtteranceDir(data); return { crew, data }; };
const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n');

// ── Always ask: deploys and pushes ──

test('deploys and pushes ask even in trust mode, and are marked always-ask', () => {
  for (const cmd of ['npx wrangler deploy', 'npx wrangler rollback', 'npx netlify deploy --prod', 'git push origin main', 'git -C ~/projects/wolf-hall-app push', 'git --no-pager push', 'cd x && git push', 'npm publish']) {
    const r = classify('Bash', { command: cmd }, { trust: true });
    assert.ok(r, `trust mode must still ask: ${cmd}`);
    assert.equal(r.always, true, `always-ask: ${cmd}`);
    assert.ok(alwaysAsks('Bash', { command: cmd }));
  }
  for (const cmd of ['git commit -m "push fix for the forecast"', 'npx wrangler deploy --dry-run', 'git status', 'echo "deploy later"'])
    assert.equal(alwaysAsks('Bash', { command: cmd }), false, `not always-ask: ${cmd}`);
});

test('a deploy or push never offers "Yes, for this session"', async () => {
  const p = requestApproval({ toolName: 'Bash', input: { command: 'git push origin main' }, level: 'high', reason: 'push', canAlways: true });
  const card = pendingApprovals().find((a) => a.detail.includes('git push'));
  assert.equal(card.canAlways, false);
  answerApproval(card.id, false, false, { fromPc: true });
  assert.equal((await p).approved, false);
  const p2 = requestApproval({ toolName: 'Bash', input: { command: 'ls ~/other' }, level: 'medium', reason: 'list', canAlways: true });
  const c2 = pendingApprovals().find((a) => a.detail.includes('ls ~/other'));
  assert.equal(c2.canAlways, true);
  answerApproval(c2.id, false, false, { fromPc: true });
  await p2;
});

// ── Approvals only from the PC (his answer 1C) ──

test('an answer that is not from the PC is refused and the card stays open', async () => {
  const p = requestApproval({ toolName: 'Bash', input: { command: 'npx wrangler deploy' }, level: 'high', reason: 'deploy' });
  const card = pendingApprovals().find((a) => a.detail.includes('wrangler deploy'));
  assert.equal(answerApproval(card.id, true), false, 'default is not the PC');
  assert.equal(answerApproval(card.id, true, false, { fromPc: false }), false);
  assert.ok(pendingApprovals().some((a) => a.id === card.id), 'still waiting');
  assert.equal(answerApproval(card.id, true, false, { fromPc: true }), true);
  assert.equal((await p).approved, true);
  denyAllPending();
});

test('only a direct loopback connection with local host and origin counts as the PC', () => {
  const req = (remoteAddress, headers) => ({ socket: { remoteAddress }, headers });
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'localhost:8787', origin: 'http://localhost:8787' })), true);
  assert.equal(isPcRequest(req('::ffff:127.0.0.1', { host: '127.0.0.1:8787' })), true);
  assert.equal(isPcRequest(req('::1', { host: 'localhost:8787' })), true);
  // The phone comes through the Cloudflare tunnel: loopback too, but with forwarding headers.
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'localhost:8787', 'cf-connecting-ip': '129.222.1.2' })), false);
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'localhost:8787', 'x-forwarded-for': '10.0.0.5' })), false);
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'abc-def.trycloudflare.com', origin: 'https://abc-def.trycloudflare.com' })), false);
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'localhost:8787', origin: 'https://abc-def.trycloudflare.com' })), false);
  assert.equal(isPcRequest(req('192.168.1.40', { host: 'localhost:8787' })), false);
  assert.equal(isPcRequest(req('127.0.0.1', { host: 'evil.example' })), false);
  assert.equal(isPcRequest({ headers: { host: 'localhost' } }), false);
});

// ── His exact words (5A) ──

test('his words are signed: a changed record, a phone message, an old one or a reused one never counts', () => {
  const { data } = fresh();
  const pc = recordUtterance({ text: 'yes, add milk to the HEB list', clientId: 'pc', fromPc: true });
  const phone = recordUtterance({ text: 'yes do it', clientId: 'phone', fromPc: false });
  const old = recordUtterance({ text: 'sure', fromPc: true, at: new Date(Date.now() - APPROVAL_TTL_MS - 1000) });
  const listed = recentUtterances().map((u) => u.id);
  assert.deepEqual(listed, [pc.id], 'only fresh PC words are offered');
  assert.equal(useUtterance(phone.id, 'x').ok, false);
  assert.match(useUtterance(old.id, 'x').why, /2 hours/);
  assert.match(useUtterance('u-nope', 'x').why, /no message/);
  // Someone edits the log to say something else.
  const f = path.join(data, 'utterances.jsonl');
  const forged = recordUtterance({ text: 'ok', fromPc: true });
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('"text":"ok"', '"text":"deploy everything"'));
  assert.match(useUtterance(forged.id, 'x').why, /signature/);
  // Single use.
  assert.equal(useUtterance(pc.id, 'Mifune: milk').ok, true);
  assert.match(useUtterance(pc.id, 'Mifune: milk').why, /already/);
  assert.deepEqual(recentUtterances(), []);
});

// ── crew_handoff ──

test('a handoff writes the inbox file, the handoffs.md line, the board card and the Ledger entry', async () => {
  const { crew } = fresh();
  const r = await crewHandoff(base({ numbers: 'Pool 510.68' }), { now: () => new Date('2026-12-03T21:10:00Z') });
  assert.equal(r.ok, true, r.message);
  const inbox = JSON.parse(fs.readFileSync(path.join(crew, 'keymaster', 'inbox', `${r.id}.json`), 'utf8'));
  assert.equal(inbox.to, 'Keymaster');
  assert.equal(inbox.numbers, 'Pool 510.68');
  const hl = lines(path.join(crew, 'handoffs.md'));
  assert.equal(hl.length, 1);
  assert.match(hl[0], /^- 2026-12-03 3:10 PM \| Oracle -> Keymaster \(card o-20261203-[0-9a-f]{6}, open\) \| What does the budget/);
  assert.match(hl[0], /\| needs Horace: no \|/);
  const board = lines(path.join(crew, 'board-outbox.jsonl')).map((l) => JSON.parse(l));
  assert.equal(board[0].path, `cards/${r.id}`);
  for (const k of ['kind', 'title', 'owner', 'status', 'ask', 'builtOn', 'numbers', 'sources', 'session', 'result', 'updated']) assert.ok(k in board[0].value, `card has ${k}`);
  assert.equal(board[0].value.kind, 'running');
  const ledger = lines(path.join(crew, 'ledger-outbox.jsonl')).map((l) => JSON.parse(l));
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].Kind, 'Handoff');
});

test('bad handoffs are refused with what to fix, and nothing is written', async () => {
  const { crew } = fresh();
  for (const h of [base({ to: 'Smith' }), base({ to: 'Oracle' }), base({ ask: 'hi' }), base({ builtOn: '' }), base({ sources: [] }), base({ needsHorace: undefined })]) {
    const r = await crewHandoff(h);
    assert.equal(r.ok, false);
    assert.match(r.message, /Not handed off/);
  }
  assert.equal(validateHandoff(base()).length, 0);
  for (const h of [base({ ask: 'Note the Botanical order for next week' }), base({ ask: 'Log in with password hunter22 and check it' }), base({ numbers: 'card 4111 1111 1111 1111' })]) {
    const r = await crewHandoff(h);
    assert.equal(r.ok, false, h.ask);
  }
  assert.equal(fs.readdirSync(crew).length, 0, 'nothing written');
});

test('deploys, pushes and money moves are always a waiting card and never relayed', async () => {
  fresh();
  assert.ok(hardGate('Please deploy v770'));
  assert.ok(hardGate('free your mind on the watson repo'));
  assert.ok(hardGate('pay the electric bill'));
  assert.equal(hardGate('What does the budget look like next week?'), null);
  assert.ok(neverRelayed('update the Pool to 500'));
  const said = recordUtterance({ text: 'yes deploy it', fromPc: true });
  const r = await crewHandoff(base({ to: 'Niobe', ask: 'Deploy v770 to Wolf Hall', approvalRef: said.id }));
  assert.equal(r.ok, false);
  assert.match(r.message, /never relayed/);
  assert.equal(recentUtterances().length, 1, 'his words were not used up');
  const r2 = await crewHandoff(base({ to: 'Keymaster', ask: 'Update the Pool to 500 after the paycheck', approvalRef: said.id }));
  assert.match(r2.message, /never relayed/);
  const r3 = await crewHandoff(base({ to: 'Niobe', ask: 'Deploy v770 to Wolf Hall', needsHorace: false, run: true }), { runner: async () => { throw new Error('must not run'); } });
  assert.equal(r3.ok, true);
  assert.equal(r3.card.kind, 'waiting');
  assert.equal(r3.ran, false);
  assert.match(r3.message, /his own session|own session/);
});

test('his words travel by id, copied by code, once, into the card and an Approval Ledger entry', async () => {
  const { crew } = fresh();
  const said = recordUtterance({ text: 'yes, put eggs and milk on the HEB list', fromPc: true });
  const r = await crewHandoff(base({ to: 'Mifune', ask: 'Add eggs and milk to the HEB list', builtOn: 'HEB list read 3:00 PM', approvalRef: said.id }));
  assert.equal(r.ok, true, r.message);
  const inbox = JSON.parse(fs.readFileSync(path.join(crew, 'mifune', 'inbox', `${r.id}.json`), 'utf8'));
  assert.equal(inbox.approval.text, 'yes, put eggs and milk on the HEB list');
  const ledger = lines(path.join(crew, 'ledger-outbox.jsonl')).map((l) => JSON.parse(l));
  const ap = ledger.find((e) => e.Kind === 'Approval');
  assert.equal(ap.Agent, 'Horace');
  assert.match(ap.Entry, /yes, put eggs and milk/);
  assert.match(ap.Sources, new RegExp(said.id));
  const again = await crewHandoff(base({ to: 'Mifune', ask: 'Add bread to the HEB list', approvalRef: said.id }));
  assert.equal(again.ok, false);
  assert.match(again.message, /already/);
});

test('sub-runs: only the 3A specialists, never past 80% of the week, and the answer closes the card', async () => {
  const { crew } = fresh();
  assert.deepEqual([...SUBRUN_OK].sort(), ['dozer', 'ghost', 'keymaster', 'kid', 'mifune', 'morpheus', 'persephone', 'trinity']);
  let calls = 0;
  const runner = async (spec) => { calls++; assert.equal(spec.to, 'keymaster'); return 'Next week is covered: $412 left after bills.'; };
  const r = await crewHandoff(base({ run: true }), { runner, weekPct: () => 39 });
  assert.equal(r.ran, true);
  assert.match(r.message, /Keymaster answered:\nNext week is covered/);
  const board = lines(path.join(crew, 'board-outbox.jsonl')).map((l) => JSON.parse(l));
  assert.equal(board[0].value.status, 'running');
  assert.deepEqual([board[1].op, board[1].value.status], ['update', 'done']);
  assert.equal(lines(path.join(crew, 'handoffs.md')).length, 2);
  const late = await crewHandoff(base({ run: true }), { runner, weekPct: () => 81 });
  assert.equal(late.ran, false);
  assert.match(late.message, /81% used/);
  for (const to of ['Neo', 'Niobe', 'Sati', 'Architect', 'Tank']) {
    const x = await crewHandoff(base({ to, ask: 'Look at the kitchen TV slides', run: true }), { runner, weekPct: () => 10 });
    assert.equal(x.ran, false, to);
    assert.match(x.message, /card only/);
  }
  const needs = await crewHandoff(base({ needsHorace: true, run: true }), { runner, weekPct: () => 10 });
  assert.equal(needs.ran, false);
  assert.equal(calls, 1);
  const broken = await crewHandoff(base({ run: true }), { runner: async () => { throw new Error('boom'); }, weekPct: () => 10 });
  assert.equal(broken.ok, true);
  assert.equal(broken.ran, false);
  assert.match(broken.message, /didn't finish: boom/);
  assert.equal(weekPctFromState({ seven_day: { utilization: 0.42 } }), 42);
  assert.equal(weekPctFromState({ seven_day: { utilization: 55 } }), 55);
  assert.equal(weekPctFromState({}), null);
});

test('a sub-run stays read-only or inside its own folder, and never deploys or pushes', () => {
  const dir = '/mnt/c/Users/Owner/Documents/crew';
  const b = (to, tool, input) => subRunBlock(to, tool, input, dir);
  assert.ok(b('mifune', 'Bash', { command: 'git push origin main' }));
  assert.ok(b('keymaster', 'Bash', { command: 'npx wrangler deploy' }));
  assert.ok(b('ghost', 'Bash', { command: 'git -C ~/x merge main' }));
  assert.ok(b('keymaster', 'Bash', { command: 'curl -X POST https://wolf-hall.hall-horace.workers.dev/pool -d "{}"' }), 'Keymaster is read-only from her');
  assert.equal(b('mifune', 'Bash', { command: 'curl -s -X POST https://wolf-hall.hall-horace.workers.dev/grocery -d "{}"' }), null, 'Mifune list adds go to the gate (a tap on the PC)');
  assert.ok(classify('Bash', { command: 'curl -s -X POST https://wolf-hall.hall-horace.workers.dev/grocery -d "{}"' }, { trust: false }), '...which asks');
  assert.ok(b('kid', 'Bash', { command: 'echo hi > /mnt/c/Users/Owner/Documents/crew/neo/notes.md' }));
  assert.ok(b('kid', 'Bash', { command: 'rm notes.md' }));
  assert.equal(b('kid', 'Bash', { command: 'grep -rn "Arcade" . 2>/dev/null' }), null);
  assert.equal(b('kid', 'Bash', { command: 'curl -s https://wolf-hall.hall-horace.workers.dev/health' }), null);
  assert.equal(b('kid', 'Write', { file_path: `${dir}/kid/memory/notes.md` }), null);
  assert.ok(b('kid', 'Write', { file_path: `${dir}/neo/CLAUDE.md` }));
  assert.ok(b('kid', 'Edit', { file_path: `${dir}/kid/../CLAUDE.md` }));
  assert.ok(b('kid', 'Write', { file_path: '/home/horacehall/watson/data/oracle-self/core.md' }));
  assert.ok(b('kid', 'Read', { file_path: '/home/horacehall/watson/data/oracle-self/core.md' }));
  assert.ok(b('kid', 'Agent', {}));
  assert.ok(b('kid', 'mcp__claude_ai_Notion__notion-create-pages', {}));
  assert.equal(b('kid', 'Read', { file_path: `${dir}/kid/CLAUDE.md` }), null);
});

test('the sub-run prompt carries his words only as the stored record, and the rules', () => {
  const p = subRunPrompt({ name: 'Mifune', id: 'o-1', ask: 'Add eggs', builtOn: 'list at 3 PM', numbers: '', sources: SRC, approval: { id: 'u-1', at: '2026-12-03T21:00:00Z', text: 'yes add eggs' } });
  assert.match(p, /signed record u-1/);
  assert.match(p, /"yes add eggs"/);
  assert.match(p, /can't deploy, push, pay/);
  assert.doesNotMatch(subRunPrompt({ name: 'Kid', id: 'o-2', ask: 'x y z', builtOn: 'b', sources: SRC }), /Horace's own words/);
});

test('routines may leave a crew card but never run a specialist or pass on his words', () => {
  assert.equal(unattendedBlock('mcp__watson__crew_handoff', { to: 'Ghost' }), null);
  assert.ok(unattendedBlock('mcp__watson__crew_handoff', { to: 'Ghost', run: true }));
  assert.ok(unattendedBlock('mcp__watson__crew_handoff', { to: 'Mifune', approvalRef: 'u-1' }));
});
