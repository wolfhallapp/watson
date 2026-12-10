// The Night Shift (2026-10-28): unattended routines can't deploy, push or write live, and it skips when usage is high.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unattendedBlock } from '../server/agent.js';
import { usageAllowsNightShift, ROUTINES, routineDue } from '../server/routines.js';

test('unattended runs cannot deploy, push or write live', () => {
  for (const c of ['npx wrangler deploy', 'npx netlify deploy --prod', 'git push origin main', 'git -C x push', 'curl -X POST https://w/pool -d {}', 'rm -rf ~/night', 'printf x | npx wrangler secret put K'])
    assert.ok(unattendedBlock('Bash', { command: c }), c);
  for (const c of ['node tests/v203-morning.mjs', 'git -C ~/projects/wolf-hall-app worktree add -B oracle/night-2026-10-29 ~/night/wolf-hall-app main', 'git commit -m x', 'curl -s -H "X-Worker-Key: k" https://w/upcoming'])
    assert.equal(unattendedBlock('Bash', { command: c }), null, c);
  assert.ok(unattendedBlock('mcp__claude_ai_Notion__notion-update-page', {}));
  assert.ok(unattendedBlock('mcp__claude_ai_Gmail__send_message', {}));
  assert.equal(unattendedBlock('mcp__claude_ai_Gmail__search_threads', {}), null);
  assert.ok(unattendedBlock('mcp__watson__morning', { action: 'save' }));
  assert.equal(unattendedBlock('mcp__watson__morning', { action: 'briefing' }), null);
  assert.ok(unattendedBlock('mcp__watson__casino', { action: 'claim' }));
  assert.equal(unattendedBlock('mcp__watson__casino', { action: 'add_offers' }), null);
});

test('the night shift waits when the week is 80% used or the 5-hour meter is full', () => {
  const mem = () => { let v = {}; return { get: () => v, set: (x) => { v = { ...v, ...x }; } }; };
  const now = new Date('2026-11-04T04:00:00Z'); // 10 PM Central
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.4 } }, now, mem(), null), true);
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.81 } }, now, mem(), null), false);
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.79 } }, now, mem(), null), true); // 80% stop since 11/22 (Max)
  const soon = Date.now() + 3600000;
  assert.equal(usageAllowsNightShift({ five_hour: { utilization: 0.97, resetsAt: soon } }, now, mem(), null), false);
  assert.equal(usageAllowsNightShift({ five_hour: { utilization: 0.97, resetsAt: Date.now() - 1000 } }, now, mem(), null), true); // refilled
  assert.equal(usageAllowsNightShift({}, now, mem(), null), true);
});

test('the night shift uses at most 10% of the week per night (Max, 11/22)', () => {
  let v = {}; const store = { get: () => v, set: (x) => { v = { ...v, ...x }; } };
  const night = new Date('2026-11-05T03:00:00Z'); // 9 PM Wed Central
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.30 } }, night, store, null), true); // the night starts at 30%
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.39 } }, new Date('2026-11-05T08:00:00Z'), store, null), true);
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.40 } }, new Date('2026-11-05T10:00:00Z'), store, null), false); // 4 AM: 10% used
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.40 } }, new Date('2026-11-06T03:00:00Z'), store, null), true); // next night starts over
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.02 } }, new Date('2026-11-06T05:00:00Z'), store, null), true); // the week reset mid-night
});

test('push window (11/22: "use all my weekly usage by Tues at 4pm"): no per-night cap, stops at 98%, ends on time', async () => {
  const { nightPush } = await import('../server/routines.js');
  let v = {}; const store = { get: () => v, set: (x) => { v = { ...v, ...x }; } };
  const push = { until: '2026-11-24T22:00:00Z', weekStop: 0.98 };
  const t = new Date('2026-11-23T15:00:00Z'); // 9 AM Monday: daytime
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.30 } }, t, store, push), true);
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.90 } }, t, store, push), true, 'far past 10% tonight and past 80%');
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.98 } }, t, store, push), false, 'stops at 98%');
  assert.equal(usageAllowsNightShift({ seven_day: { utilization: 0.5 }, five_hour: { utilization: 0.97, resetsAt: Date.now() + 3600000 } }, t, store, push), false, 'still waits for a full 5-hour window');
  assert.equal(nightPush(new Date('2099-01-01T00:00:00Z')), null, 'a past window is ignored');
});

test('the night shift repeats all night (9:15 PM to 6 AM Central), at least 3 minutes apart', () => {
  const r = { ...ROUTINES.find((x) => x.key === 'nightShift'), forceUntil: () => 0, window: () => null }; // ignore a real data/night-now (11/22 push) and pace mode
  assert.equal(r.agent, 'night');
  assert.ok(routineDue(r, new Date('2026-10-30T02:20:00Z'), null)); // 9:20 PM CDT
  assert.ok(routineDue(r, new Date('2026-10-30T06:30:00Z'), null)); // 1:30 AM
  assert.equal(routineDue(r, new Date('2026-10-30T11:40:00Z'), null), null); // 6:40 AM: done for the night
  assert.equal(routineDue(r, new Date('2026-10-29T20:00:00Z'), null), null); // 3 PM
  assert.equal(routineDue(r, new Date('2026-10-30T06:31:00Z'), '2026-10-30T06:30:00.000Z'), null); // too soon
  assert.ok(routineDue(r, new Date('2026-10-30T06:34:00Z'), '2026-10-30T06:30:00.000Z'));
});

test('the Night Shift can be started early with data/night-now (10/31)', () => {
  const night = ROUTINES.find((r) => r.key === 'nightShift');
  const noon = new Date('2026-10-31T17:00:00Z'); // noon CDT, outside the window
  assert.equal(routineDue({ ...night, forceUntil: () => 0, window: () => null }, noon, null), null);
  assert.equal(routineDue({ ...night, forceUntil: () => noon.getTime() + 3600e3, window: () => null }, noon, null), noon.toISOString());
});

test('night shift prompt: helpers run in the foreground or are waited for (11/23, queue #20)', () => {
  const night = ROUTINES.find((r) => r.key === 'nightShift');
  assert.match(night.prompt, /foreground \(run_in_background: false\)/);
  assert.match(night.prompt, /never end with "waiting on" helpers/);
  assert.equal(night.checkHelpers, true);
});

test('a run that skipped for a LIBERTY HELL render is not a cut-off (12/10)', async () => {
  const { endedWaitingOnHelpers } = await import('../server/routines.js');
  for (const t of [
    // real last words of skipped runs on 12/09-12/10, each logged as "ended with helpers still working"
    "I skipped this run and changed nothing, because a LIBERTY HELL render is still going (ComfyUI is using about 15.6 GB and the graphics card is at 98%), and I logged the skip in today's report.",
    'I skipped this run and changed nothing: a LIBERTY HELL render (fight shot an_S1_4109n) is still running, and nothing else runs in WSL beside a render, so I only added a skip note to today\'s report.',
    "Skipped this run because a LIBERTY HELL fight render (an_X4_4103) is still going and nothing else runs in WSL during one; I added a note to tonight's report and changed nothing else.",
    'I skipped this run because two LIBERTY HELL fight renders are still going, and nothing else runs alongside a render; I noted it in tonight\'s report and changed nothing else.',
    "Night Shift skipped this run: a LIBERTY HELL fight render is still going on the graphics card, so nothing else can run beside it. Nothing was changed except a note in tonight's report.",
    'Skipped this Night Shift run and changed nothing because the LIBERTY HELL 144 fps render is still running and holding about 17 GB of memory; I added a skip note to tonight\'s report.',
  ]) assert.equal(endedWaitingOnHelpers(t), false, t);
  // the real cut-offs from the same nights are still caught
  for (const t of [
    "Waiting on Agent Smith's re-check.",
    "Still waiting on Agent Smith's re-check; I'll write the report once his verdict comes in.",
    'The render is still running in the background.',
  ]) assert.ok(endedWaitingOnHelpers(t), t);
});

test('a run that ends waiting on helpers is spotted; finished runs are not (11/23)', async () => {
  const { endedWaitingOnHelpers } = await import('../server/routines.js');
  for (const t of [
    // the real 02:57 cut-off, and the other "still waiting" lines from that night
    "Night Shift is on task 10, the security audit; three reviewers are reading the code and I'll check their findings when they report.",
    "Waiting on the three reviewers; I'll verify whatever they find before fixing anything.",
    'Scripts are written; waiting on the sample download to test them end to end.',
    'Agent Smith is still reviewing it.',
    'The build is still running in the background.',
    'Waiting for the subagents to finish.',
  ]) assert.ok(endedWaitingOnHelpers(t), t);
  for (const t of [
    'Night task #9 is done, sugar: Taylor\'s Ram now has its service schedule as v293 on a night branch. It passes its own test and Agent Smith\'s review, and it waits on Horace\'s red pill to deploy.',
    'Task #57 is finished, and it\'s not deployed: v298 is ready on branch oracle/night-2026-11-23-v294fu. Agent Smith\'s one catch is fixed, and deploy and merge wait for your red pill.',
    'Security audit done: fixed 7 holes as v294; Agent Smith passed it, and the deploy waits for your red pill plus 5 questions in the report.',
    'Jake\'s console polish (task #12) is built and committed as v296 on its own night branch, waiting on your red pill.',
    'Done; ask Horace about the culvert when they come back from Oklahoma.',
    '', null,
  ]) assert.equal(endedWaitingOnHelpers(t), false, String(t));
});

test('a cut-off run is logged in the morning report (11/23)', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { noteHelpersCutOff, nightReportDate } = await import('../server/routines.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'night-'));
  const at = new Date('2026-11-23T02:59:37Z'); // 8:59 PM Sunday Central -> the Monday report
  assert.equal(nightReportDate(at), '2026-11-23');
  assert.equal(nightReportDate(new Date('2026-11-23T04:00:00Z')), '2026-11-23'); // 10 PM: the same morning
  assert.equal(noteHelpersCutOff('Task #9 is done and waits on your red pill.', at, dir), null);
  assert.equal(fs.readdirSync(dir).length, 0, 'nothing written for a finished run');
  const f = noteHelpersCutOff("Three reviewers are reading the code and I'll check their findings when they report.", at, dir);
  const md = fs.readFileSync(f, 'utf8');
  assert.match(md, /^# Night Shift report, 2026-11-23/);
  assert.match(md, /## ⚠️ A run ended with helpers still working \(8:59 PM\)/);
  assert.match(md, /Three reviewers are reading the code/);
  noteHelpersCutOff('Waiting on Agent Smith.', at, dir); // appends, never overwrites
  assert.equal(fs.readFileSync(f, 'utf8').match(/## ⚠️/g).length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the night agent passes its last words to the routine (11/23)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
  assert.match(src, /after\(ok, [^\n]*typeof m\.result === 'string' \? m\.result : ''\)/);
});

test('pace mode spreads the week: on pace, daytime keeps 40% of the 5-hour window, last day use-it-or-lose-it (11/23)', async () => {
  const { paceAllows, PACE } = await import('../server/routines.js');
  const reset = Date.parse('2026-12-01T22:00:00Z'); // next weekly reset, Tue 4 PM Central
  const u = (week, five, resetsAt = reset) => ({ seven_day: { utilization: week, resetsAt }, five_hour: { utilization: five, resetsAt: Date.parse('2026-12-02T00:00:00Z') } }); // the 5-hour window is still running at every test moment
  const thuNight = new Date('2026-11-27T06:00:00Z'); // Thu 12 AM Central, 2.33 days in: pace line about 0.32
  const thuDay = new Date('2026-11-26T20:00:00Z');   // Wed 2 PM Central, 1.92 days in: pace line about 0.26
  assert.equal(paceAllows(u(0.20, 0.10), thuNight), true, 'behind pace at night: run');
  assert.equal(paceAllows(u(0.40, 0.10), thuNight), false, 'more than 5 points ahead of pace: wait');
  assert.equal(paceAllows(u(0.20, 0.59), thuDay), true, 'daytime under 60% of the 5-hour window: run');
  assert.equal(paceAllows(u(0.20, 0.60), thuDay), false, 'daytime at 60%: leave Horace 40%');
  assert.equal(paceAllows(u(0.20, 0.90), thuNight), true, 'overnight it may go to 95%');
  assert.equal(paceAllows(u(0.20, 0.95), thuNight), false, 'overnight stop at 95% of the window');
  const lastDay = new Date('2026-12-01T16:00:00Z'); // Tue 10 AM Central, 6 h before the reset
  assert.equal(paceAllows(u(0.60, 0.80), lastDay), true, 'last day with the week under 80%: daytime cap lifted');
  assert.equal(paceAllows(u(0.85, 0.80), lastDay), false, 'last day but already over 80%: daytime cap stays');
  assert.equal(paceAllows(u(PACE.target, 0.10), lastDay), false, 'hard stop at the target');
  assert.equal(paceAllows({ seven_day: { utilization: 0.2 } }, thuNight), null, 'no reset time: fall back to the old rules');
  assert.equal(paceAllows(u(0.20, 0.10, reset / 1000), thuNight), true, 'reset times in seconds work too');
});

test('the one merge a night run may do: inside the oracle/next worktree (11/23 rolling release branch)', () => {
  for (const c of ['git -C ~/night/wolf-hall-next merge --ff-only oracle/night-2026-11-24-landlook', 'git -C ~/night/wolf-hall-next merge --no-edit main',
    'git -C ~/projects/wolf-hall-app merge-base --is-ancestor oracle/next oracle/night-2026-11-24-x'])
    assert.equal(unattendedBlock('Bash', { command: c }), null, c);
  for (const c of ['git -C ~/projects/wolf-hall-app merge oracle/next', 'git merge oracle/next', 'git -C ~/night/wolf-hall-next merge main; git push',
    'git -C ~/night/wolf-hall-next merge main && git -C ~/projects/wolf-hall-app merge oracle/next', 'cd ~/projects/wolf-hall-app && git merge x',
    'git -C ~/night/wolf-hall-next merge --ff-only oracle/next && git push origin main'])
    assert.ok(unattendedBlock('Bash', { command: c }), c);
});

test('pace mode runs nights only (12/12): 10 PM-6 AM Central by default, set in night-pace.json', async () => {
  const { paceWindow, PACE_WINDOW } = await import('../server/routines.js');
  assert.deepEqual(PACE_WINDOW, { start: '22:00', end: '06:00' });
  assert.deepEqual(paceWindow(undefined), { start: 22 * 60, end: 6 * 60 }, 'no window in the file: the default');
  assert.deepEqual(paceWindow({ start: '23:30', end: '05:00' }), { start: 23 * 60 + 30, end: 5 * 60 });
  for (const bad of [{ start: '25:00', end: '06:00' }, { start: 'ten', end: '06:00' }, { start: '22:00', end: '22:00' }, 'x', null])
    assert.deepEqual(paceWindow(bad), { start: 22 * 60, end: 6 * 60 }, JSON.stringify(bad));
  const night = ROUTINES.find((x) => x.key === 'nightShift');
  const paced = { ...night, forceUntil: () => 0, window: () => paceWindow(undefined) };
  // Central times in December (CST, UTC-6)
  assert.equal(routineDue(paced, new Date('2026-12-12T18:00:00Z'), null), null, 'noon: off');
  assert.equal(routineDue(paced, new Date('2026-12-13T03:30:00Z'), null), null, '9:30 PM: not yet, pace starts at 10');
  assert.ok(routineDue(paced, new Date('2026-12-13T04:00:00Z'), null), '10 PM: on');
  assert.ok(routineDue(paced, new Date('2026-12-13T09:00:00Z'), null), '3 AM: on');
  assert.ok(routineDue(paced, new Date('2026-12-13T11:59:00Z'), null), '5:59 AM: on');
  assert.equal(routineDue(paced, new Date('2026-12-13T12:00:00Z'), null), null, '6 AM: off');
  assert.equal(routineDue(paced, new Date('2026-12-13T13:43:00Z'), null), null, '7:43 AM (the 12/12 late briefing): off');
  // The live routine no longer forces itself on all day when pace mode is on.
  assert.doesNotMatch(String(night.forceUntil), /3600000/);
  assert.equal(typeof night.window, 'function');
});

test('morning priority (12/12): the briefing and casino check go ahead of the Night Shift and never wait on its run', async () => {
  const { routineBlocked, routineOrder } = await import('../server/routines.js');
  const fs = await import('node:fs');
  const R = (k) => ROUTINES.find((x) => x.key === k);
  const brief = R('morningBriefing'), casino = R('casinoOfferScan'), night = R('nightShift'), trinity = R('readingPlan');
  assert.equal(brief.priority, true); assert.equal(casino.priority, true);
  assert.ok(!night.priority && !trinity.priority);
  const agents = (busy = []) => Object.fromEntries(['main', 'night', 'routine', 'trinity', 'morpheus', 'keymaster', 'persephone', 'persephoneRoutine', 'appWalk']
    .map((k) => [k, { busy: busy.includes(k) }]));
  // A Night Shift run (or the app walk) is going: the briefing and casino check start anyway; nothing else does.
  for (const bg of ['night', 'appWalk']) {
    assert.equal(routineBlocked(brief, agents([bg])), false, `briefing during ${bg}`);
    assert.equal(routineBlocked(casino, agents([bg])), false, `casino during ${bg}`);
    assert.equal(routineBlocked(trinity, agents([bg])), true, `trinity waits for ${bg}`);
    assert.equal(routineBlocked(night, agents([bg])), true, `night waits for ${bg}`);
  }
  // Horace's own conversation, a page agent or another routine session still holds everyone, priority or not.
  for (const fg of ['main', 'routine', 'trinity', 'persephone', 'persephoneRoutine', 'keymaster', 'morpheus']) {
    assert.equal(routineBlocked(brief, agents([fg])), true, `briefing waits for ${fg}`);
    assert.equal(routineBlocked(casino, agents([fg])), true, `casino waits for ${fg}`);
  }
  assert.equal(routineBlocked(night, agents()), false, 'all idle: anyone may go');
  assert.equal(routineBlocked(brief, { busy: false }), false, 'a bare main agent (no others) works too');
  // Priority routines are tried first, so a Night Shift run that is due can't jump ahead of the Tuesday 3:15 briefing.
  const order = routineOrder().map((r) => r.key);
  assert.ok(order.indexOf('morningBriefing') < order.indexOf('nightShift'));
  assert.ok(order.indexOf('casinoOfferScan') < order.indexOf('nightShift'));
  assert.equal(order.length, ROUTINES.length);
  // The tick uses both, and no longer bails out when any agent at all is busy.
  const src = fs.readFileSync(new URL('../server/routines.js', import.meta.url), 'utf8');
  assert.match(src, /for \(const r of routineOrder\(\)\)/);
  assert.match(src, /if \(routineBlocked\(r, agents\)\) continue;/);
  assert.doesNotMatch(src, /agents\.appWalk\?\.busy\) return;/);
});

test('the Night Shift starts nothing new after 6 AM (was 6:30; 12/12)', () => {
  const r = { ...ROUTINES.find((x) => x.key === 'nightShift'), forceUntil: () => 0, window: () => null };
  assert.ok(routineDue(r, new Date('2026-12-12T11:59:00Z'), null), '5:59 AM CST');
  assert.equal(routineDue(r, new Date('2026-12-12T12:00:00Z'), null), null, '6:00 AM CST');
  assert.equal(routineDue(r, new Date('2026-12-12T12:20:00Z'), null), null, '6:20 AM CST');
});
