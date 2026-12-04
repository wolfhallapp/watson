// Horace 12/4/2026: "I want you to always have the authority to deploy and push." With trust mode on, the Oracle's own
// conversation deploys and pushes without an approval card. Trust off, routines, other agents and crew sub-runs: as before.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, alwaysAsks, deployAuthorized } from '../server/approvals.js';
import { hasDeployAuthority, unattendedBlock } from '../server/agent.js';
import { subRunBlock, crewHandoff, setCrewDir } from '../server/crew.js';
import { setUtteranceDir, recordUtterance } from '../server/utterances.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEPLOYS = [
  'bash scripts/deploy.sh --confirm v767 --news "Money relay"',
  'cd ~/projects/wolf-hall-app && bash scripts/deploy.sh --confirm v767 --news-file /mnt/c/x.txt',
  'npx wrangler deploy',
  'npx wrangler rollback',
  'npx netlify deploy --prod',
  'git push origin main',
  'git -C /mnt/c/Users/Owner/Documents/watson push',
  'git --no-pager push',
];
const on = { trust: true, deployAuthority: true };

test('with trust on, her own session deploys and pushes without a card', () => {
  for (const cmd of DEPLOYS) {
    assert.equal(classify('Bash', { command: cmd }, on), null, cmd);
    assert.equal(deployAuthorized('Bash', { command: cmd }, on), true, cmd);
    assert.ok(alwaysAsks('Bash', { command: cmd }), `still marked always-ask for everyone else: ${cmd}`);
  }
});

test('without her authority, or with trust off, deploys and pushes still ask every time', () => {
  for (const cmd of DEPLOYS) {
    const noAuth = classify('Bash', { command: cmd }, { trust: true });
    assert.ok(noAuth?.always, `trust on, no authority: ${cmd}`);
    const off = classify('Bash', { command: cmd }, { trust: false, deployAuthority: true });
    assert.ok(off?.always, `trust off: ${cmd}`);
    assert.equal(deployAuthorized('Bash', { command: cmd }, { trust: false, deployAuthority: true }), false);
  }
});

test('the deploy kit rule leaves the read-only pre-flight and dry runs alone', () => {
  for (const cmd of ['bash scripts/predeploy.sh', 'bash scripts/deploy.sh --dry-run', 'npx wrangler deploy --dry-run', 'bash scripts/lib-deploy.sh', 'git status', 'git commit -m "push the deploy fix"']) {
    assert.equal(alwaysAsks('Bash', { command: cmd }), false, cmd);
    assert.equal(deployAuthorized('Bash', { command: cmd }, on), false, cmd);
  }
});

test('her authority covers only the deploy or push, not anything chained to it, and no other always-ask rule', () => {
  const chained = 'git push origin main && rm -rf ~/projects/wolf-hall-app/site';
  assert.equal(deployAuthorized('Bash', { command: chained }, on), false);
  assert.match(classify('Bash', { command: chained }, on).reason, /delete files/);
  assert.ok(classify('Bash', { command: 'npx wrangler deploy; curl -X DELETE https://x.example/a' }, on));
  // npm publish is not a Wolf Hall deploy: still always-ask.
  assert.ok(classify('Bash', { command: 'npm publish' }, on)?.always);
  // Other kept rules don't change.
  assert.ok(classify('Bash', { command: 'npx wrangler delete wolf-hall' }, on));
  assert.ok(classify('Bash', { command: 'rm -rf ~/x' }, on));
  assert.ok(classify('mcp__watson__blink', { action: 'disarm' }, on));
  assert.ok(classify('mcp__claude_ai_Gmail__send_message', {}, on));
  assert.ok(classify('mcp__watson__jake_inbox', { action: 'reply' }, on));
});

test('only the Oracle\'s own conversation has the authority, never a routine or another agent', () => {
  assert.equal(hasDeployAuthority('oracle', 'client-abc', true), true);
  assert.equal(hasDeployAuthority('oracle', null, true), true);
  assert.equal(hasDeployAuthority('oracle', 'app', true), true, 'his Line from the app is still her own conversation');
  assert.equal(hasDeployAuthority('oracle', 'client-abc', false), false, 'trust off');
  assert.equal(hasDeployAuthority('oracle', 'routine', true), false);
  for (const k of ['night', 'routine', 'appWalk', 'keymaster', 'trinity', 'morpheus', 'architect', 'persephone'])
    assert.equal(hasDeployAuthority(k, 'client-abc', true), false, k);
  // Routines are still blocked outright.
  assert.ok(unattendedBlock('Bash', { command: 'npx wrangler deploy' }));
  assert.ok(unattendedBlock('Bash', { command: 'git push origin main' }));
});

test('crew sub-runs still never deploy or push, and crew relays of either are still refused', async () => {
  const dir = '/mnt/c/Users/Owner/Documents/crew';
  for (const cmd of DEPLOYS) for (const to of ['keymaster', 'mifune', 'ghost'])
    assert.ok(subRunBlock(to, 'Bash', { command: cmd }, dir, { approved: true }), `${to}: ${cmd}`);
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-auth-'));
  setCrewDir(tmp()); setUtteranceDir(tmp());
  const said = recordUtterance({ text: 'deploy it and free your mind', fromPc: true });
  const SRC = [{ label: 'Wolf Hall /health', url: 'https://wolf-hall.hall-horace.workers.dev/health' }];
  for (const ask of ['Deploy v767 to Wolf Hall', 'Free your mind: git push the branch']) {
    const r = await crewHandoff({ to: 'Niobe', ask, builtOn: 'v766 live', sources: SRC, needsHorace: false, approvalRef: said.id, run: true }, { runner: async () => { throw new Error('must not run'); } });
    assert.equal(r.ok, false, ask);
    assert.match(r.message, /never relayed/);
  }
});
