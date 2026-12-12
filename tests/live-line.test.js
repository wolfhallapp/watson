// Her live line and stuck watchdog (12/12, notepad items 10 and 14): plain words for each step, no secrets or paths,
// and "might be stuck" after 4 quiet minutes or 50% past her ETA, with one nudge per stall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainWords, commandWords, cleanWords, stallCheck, LiveLine, nudgeText, minutesText } from '../server/live-line.js';
import { herState } from '../server/wall.js';

test('plain words: common tools say what kind of job it is', () => {
  assert.equal(plainWords('Bash', { command: 'cd ~/projects/wolf-hall-app && bash scripts/deploy.sh --confirm v790 --news "x"' }), 'Deploying Wolf Hall');
  assert.equal(plainWords('Bash', { command: 'bash scripts/predeploy.sh' }), 'Running the deploy pre-flight');
  assert.equal(plainWords('Bash', { command: 'cd /mnt/c/Users/Owner/Documents/watson && npm test' }), 'Running my checks');
  assert.equal(plainWords('Bash', { command: 'cd ~/projects/wolf-hall-app && npm test 2>&1 | tail' }), 'Running the Wolf Hall tests');
  assert.equal(plainWords('Bash', { command: 'git -C ~/x push origin main' }), 'Pushing the code to GitHub');
  assert.equal(plainWords('Bash', { command: 'git status --short' }), 'Looking at the code changes');
  assert.equal(plainWords('Bash', { command: 'curl -s https://wolf-hall.hall-horace.workers.dev/health' }), 'Checking the live Wolf Hall app');
  assert.equal(plainWords('Bash', { command: 'some-odd-tool --flag' }), 'Running a command');
  assert.equal(plainWords('Read', { file_path: '/home/horacehall/projects/wolf-hall-app/cloudflare-worker.js' }), 'Reading cloudflare-worker.js');
  assert.equal(plainWords('Edit', { file_path: 'C:\\Users\\Owner\\Documents\\watson\\public\\index.html' }), 'Editing index.html');
  assert.equal(plainWords('Agent', { description: 'Find the bills code', subagent_type: 'Explore' }), 'A helper is working on Find the bills code');
  assert.equal(plainWords('mcp__watson__crew_handoff', { to: 'Niobe', title: 'Ship v790' }), 'Handing Niobe a job: Ship v790');
  assert.equal(plainWords('mcp__watson__wolf_hall', { path: '/pool' }), 'Reading the Wolf Hall app');
  assert.equal(plainWords('mcp__claude_ai_Gmail__search_threads', {}), 'Checking Gmail');
  assert.equal(plainWords('Skill', { skill: 'deploy' }), 'Deploying Wolf Hall');
  assert.equal(plainWords('WebFetch', { url: 'https://www.weather.gov/x?y=1' }), 'Reading a page on weather.gov');
  assert.equal(plainWords('SomethingNew', {}), 'Working on it');
});

test('plain words: never a secret, a key or a full path', () => {
  const secretCmd = 'echo -n "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" | npx wrangler secret put CLAUDE_KEY';
  const w = commandWords(secretCmd);
  assert.equal(w, 'Changing a worker secret');
  assert.doesNotMatch(w, /sk-ant|CLAUDE_KEY/);
  assert.equal(plainWords('Read', { file_path: '/home/horacehall/projects/wolf-hall-app/.worker-key' }), 'Reading a private settings file');
  assert.equal(plainWords('Read', { file_path: '/mnt/c/Users/Owner/Documents/watson/.env' }), 'Reading a private settings file');
  const d = plainWords('Agent', { description: 'Check /home/horacehall/.oracle-private/texts.json with token=abc123def' });
  assert.doesNotMatch(d, /home\/horacehall|abc123def/);
  assert.match(d, /texts\.json/);
  assert.doesNotMatch(cleanWords('use key AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'), /AbCdEf/);
  assert.equal(cleanWords('Debt Consolidation 1/2 and/or more'), 'Debt Consolidation 1/2 and/or more');
  assert.ok(cleanWords('x'.repeat(300)).length <= 90);
});

test('stall: 4 quiet minutes, or 50% past her ETA; waiting on his tap is never a stall', () => {
  const since = 1_000_000;
  const min = 60000;
  assert.equal(stallCheck({ busy: false, since, lastAt: since, now: since + 10 * min }).stalled, false);
  assert.equal(stallCheck({ busy: true, since, lastAt: since, now: since + 3 * min }).stalled, false);
  assert.deepEqual(stallCheck({ busy: true, since, lastAt: since + min, now: since + 5 * min }), { stalled: true, reason: 'quiet', minutes: 4 });
  assert.equal(stallCheck({ busy: true, since, lastAt: since, now: since + 9 * min, waiting: true }).stalled, false);
  // ETA 10 min: fine at 14 min, stuck at 15 even with steps coming in
  assert.equal(stallCheck({ busy: true, since, lastAt: since + 14 * min, etaMinutes: 10, etaAt: since, now: since + 14 * min }).stalled, false);
  assert.deepEqual(stallCheck({ busy: true, since, lastAt: since + 15 * min, etaMinutes: 10, etaAt: since, now: since + 15 * min }), { stalled: true, reason: 'eta', minutes: 5 });
});

test('live line: tracks her words, ETA, steps and helpers; one nudge per stall', () => {
  let t = 0;
  const live = new LiveLine({ now: () => t });
  assert.deepEqual(live.snapshot(), { busy: false });
  assert.equal(live.event({ type: 'busy', busy: true }), true);
  live.event({ type: 'activity', plain: 'Reading index.html' });
  assert.equal(live.snapshot().doing, 'Reading index.html');
  t = 60000;
  live.event({ type: 'working_on', text: 'Speeding up deploys', etaMinutes: 30 });
  t = 12 * 60000;
  live.event({ type: 'activity', plain: 'Running my checks' });
  live.event({ type: 'activity', sub: true, parent: 'toolu_1', plain: 'Reading a file' });
  const s = live.snapshot();
  assert.equal(s.doing, 'Speeding up deploys'); // her own words win over the latest step
  assert.equal(s.etaMinutes, 30);
  assert.equal(s.elapsedMs, 12 * 60000);
  assert.equal(s.helpers, 1);
  assert.equal(live.tick().nudge, null);
  // quiet for 4 minutes: amber and one nudge, not two
  t = 16 * 60000;
  const a = live.tick();
  assert.equal(a.changed, true);
  assert.match(a.nudge, /not from Horace.*no new step for 4 min/);
  assert.equal(live.tick().nudge, null);
  assert.equal(live.snapshot().stall.stalled, true);
  assert.equal(live.snapshot().helpers, 0); // the helper went quiet more than 2 minutes ago
  // a new step ends the stall; a later stall nudges again
  live.event({ type: 'say_part', text: 'Still going.' });
  assert.equal(live.snapshot().stall.stalled, false);
  t = 21 * 60000;
  assert.ok(live.tick().nudge);
  // turn ends: clear
  live.event({ type: 'busy', busy: false });
  assert.deepEqual(live.snapshot(), { busy: false });
  assert.match(nudgeText({ reason: 'eta', minutes: 7 }), /7 min past the estimate/);
  assert.equal(minutesText(30000), 'just started');
  assert.equal(minutesText(65 * 60000), '1 h 5 min');
});

test('wall: her tile carries the live line, and a waiting tap still comes first', () => {
  const live = { busy: true, doing: 'Deploying Wolf Hall', etaMinutes: 10, elapsedMs: 120000, quietMs: 5000, helpers: 0, stall: { stalled: false } };
  const s = herState({ busy: true, live });
  assert.equal(s.kind, 'working');
  assert.equal(s.text, 'Deploying Wolf Hall');
  assert.equal(s.live.etaMinutes, 10);
  assert.equal(herState({ busy: true, live: { ...live, stall: { stalled: true, reason: 'quiet', minutes: 5 } } }).kind, 'stuck');
  assert.equal(herState({ busy: true, live, approvals: [{ title: 'x' }] }).kind, 'waiting');
});
