// Her self (Oracle front door step 2): privacy between people, the locked core, bounded traits, undo and restore, and
// that nothing of hers is ever tracked by git. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  openSelf, CoreError, SPEAKERS, TRAIT_SEED, DRIFT_BUDGET, AGREEABLENESS_CEILING, STEP, OWN_CHANGES_PER_DAY,
  girlsSafe, git, herSelfAction, selfPromptFor, moodExpression,
} from '../server/oracle-self.js';
import { handleSelf } from '../server/oracle-self-http.js';
import { selfFileBlock, unattendedBlock } from '../server/agent.js';
import { taylorSystem } from '../server/line.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-self-'));
function clock(start = '2026-12-03T18:00:00Z') {
  let t = Date.parse(start);
  const now = () => new Date(t);
  now.add = (min) => { t += min * 60000; };
  now.set = (iso) => { t = Date.parse(iso); };
  return now;
}
// A self whose people files each carry a marker no one else may ever see.
function withMarkers(dir, now = clock()) {
  const s = openSelf({ dir, now });
  for (const id of [...Object.keys(SPEAKERS)]) s.addPersonNote(id, 'threads', `MARK-${id.toUpperCase()}-THREAD`, { by: 'seed' });
  s.addPersonNote('household', 'threads', 'Shared: the dogs need walking', { by: 'seed' });
  s.reads.length = 0;
  return s;
}

// ── 1. One person's file never loads for another ──
test('each speaker\'s prompt holds only their own file (and the shared household file)', () => {
  const s = withMarkers(tmp());
  for (const id of Object.keys(SPEAKERS)) {
    s.reads.length = 0;
    const p = s.promptFor(id);
    assert.match(p, new RegExp(`MARK-${id.toUpperCase()}-THREAD`), `${id} sees their own notes`);
    for (const other of Object.keys(SPEAKERS)) if (other !== id) assert.doesNotMatch(p, new RegExp(`MARK-${other.toUpperCase()}`), `${id}'s prompt must not hold ${other}'s file`);
    assert.deepEqual([...new Set(s.reads)].sort(), [id, 'household'].sort(), `${id}: only their own file and the shared one are read`);
  }
});

test('the girls\' logins never get Horace\'s or Taylor\'s file, the girls\' rules, nor the core\'s money and Botanical lines', () => {
  const s = withMarkers(tmp());
  for (const girl of ['tatiyana', 'katana']) {
    const p = s.promptFor(girl);
    assert.doesNotMatch(p, /MARK-HORACE|MARK-TAYLOR|MARK-JAKE|MARK-KAI/);
    assert.doesNotMatch(p, /botanical/i, 'Botanical is never named or described to the girls');
    assert.doesNotMatch(p, /gambl\w* (is|are)|casino site|\$\d/i);
    assert.match(p, /That one's for your dad/);
    assert.match(p, /family-friendly/i);
    assert.doesNotMatch(p, /money moves/, 'the approvals line (it names money) stays out of the girls\' prompt');
  }
  // Taylor's prompt doesn't carry the girls' section either (it names what it protects).
  assert.doesNotMatch(s.promptFor('taylor'), /botanical/i);
  assert.match(s.promptFor('horace'), /Botanical is never described/);
});

test('a forged or unknown speaker id loads no person file at all', () => {
  const dir = tmp();
  const s = withMarkers(dir);
  for (const forged of ['../people/horace', 'Horace', 'horace ', 'horace.json', 'people/horace', '__proto__', 'constructor', 'toString', 'household', 'admin', '', null, undefined, 42, { id: 'horace' }]) {
    s.reads.length = 0;
    const p = s.promptFor(forged);
    assert.doesNotMatch(p, /MARK-/, `forged id ${JSON.stringify(forged)} leaks nothing`);
    assert.match(p, /You don't know who this is/);
    assert.deepEqual(s.reads, [], `forged id ${JSON.stringify(forged)} reads no file`);
  }
  assert.equal(s.person('../people/horace'), null);
});

test('a file swapped in under another person\'s name is not loaded', () => {
  const dir = tmp();
  const s = withMarkers(dir);
  fs.copyFileSync(path.join(dir, 'people', 'horace.json'), path.join(dir, 'people', 'taylor.json'));
  const p = s.promptFor('taylor');
  assert.doesNotMatch(p, /MARK-HORACE/, 'Horace\'s file copied over Taylor\'s never reaches Taylor');
  // A girls' file that picked up a money or private word is not loaded for them.
  const kfile = path.join(dir, 'people', 'katana.json');
  const k = JSON.parse(fs.readFileSync(kfile, 'utf8'));
  k.threads.push({ text: 'Dad paid the casino', since: '2026-12-03' });
  fs.writeFileSync(kfile, JSON.stringify(k));
  assert.doesNotMatch(s.promptFor('katana'), /paid the casino|MARK-KATANA/);
});

test('the girls\' and shared files refuse money, gambling and private words; the Arcade Cup prize line is the one exception', () => {
  const s = openSelf({ dir: tmp(), now: clock() });
  assert.throws(() => s.addPersonNote('tatiyana', 'threads', 'Ask her about the budget'), /girls' rules/);
  assert.throws(() => s.addPersonNote('household', 'threads', 'Botanical renews Friday'), /girls' rules/);
  assert.throws(() => s.addJournal({ who: 'household', text: 'Won 40 SC at the casino' }), /girls' rules/);
  assert.throws(() => s.addJournal({ who: 'katana', text: 'Katana said hi' }), /nothing the girls say is stored/);
  assert.equal(girlsSafe('Arcade Cup: first place wins $50 and the trophy'), true);
  assert.equal(girlsSafe('Arcade Cup: first place wins $50, paid from the bank'), false);
  assert.ok(s.addPersonNote('tatiyana', 'threads', 'Leading the Arcade Cup this week').ok);
});

test('Taylor\'s Line Oracle gets Taylor\'s file only; Horace\'s Oracle prompt gets Horace\'s only', () => {
  const s = withMarkers(tmp());
  const t = taylorSystem('oracle', s);
  assert.match(t, /MARK-TAYLOR-THREAD/);
  assert.doesNotMatch(t, /MARK-HORACE|MARK-JAKE|MARK-TATIYANA|MARK-KATANA|MARK-KAI/);
  assert.match(t, /no access to Horace's conversations/);
  assert.doesNotMatch(taylorSystem('trinity', s), /MARK-/, 'Taylor\'s Trinity gets no Oracle self');
  const h = selfPromptFor('horace', s);
  assert.match(h, /MARK-HORACE-THREAD/);
  assert.doesNotMatch(h, /MARK-TAYLOR|MARK-JAKE|MARK-TATIYANA|MARK-KATANA|MARK-KAI/);
});

test('her own tool writes only to the current speaker\'s file', () => {
  const s = withMarkers(tmp());
  herSelfAction(s, { action: 'note', section: 'threads', text: 'Wants the roof story again' }, 'horace');
  assert.ok(s.person('horace').threads.some((n) => n.text === 'Wants the roof story again'));
  assert.ok(!s.person('taylor').threads.some((n) => n.text === 'Wants the roof story again'));
  // There is no way to name another person through the tool: extra fields are ignored.
  herSelfAction(s, { action: 'note', section: 'threads', text: 'Injected note', person: 'taylor', speaker: 'taylor' }, 'horace');
  assert.ok(!s.person('taylor').threads.some((n) => n.text === 'Injected note'));
});

// ── 2. The core can't be changed through the API; a hand-edited core without a re-sign blocks startup ──
test('a fresh self seeds and signs her core; the API exposes nothing that writes it', () => {
  const dir = tmp();
  const s = openSelf({ dir, now: clock() });
  const c = s.coreState();
  assert.equal(c.ok, true);
  assert.match(c.text, /calm, warm, knowing older woman/);
  for (const k of Object.keys(s)) assert.doesNotMatch(k, /core.*(set|write|edit|sign|save)|(set|write|edit|sign|save).*core/i, `no core writer (${k})`);
  const before = fs.readFileSync(path.join(dir, 'core.md'), 'utf8');
  // Exercise every writer; the core and its signature never change.
  s.setTrait('warmth', 0.8, { by: 'horace' }); s.nudgeMood({ p: 0.2 }); s.addPersonNote('horace', 'howWeTalk', 'Likes a pun'); s.addJournal({ who: 'horace', text: 'A good day' });
  s.undo(s.history()[0].id); s.restoreAsOf('2026-12-01');
  assert.equal(fs.readFileSync(path.join(dir, 'core.md'), 'utf8'), before);
  assert.equal(s.coreState().ok, true);
});

test('the HTTP routes refuse every write to the core, and need Horace\'s token', async () => {
  const s = openSelf({ dir: tmp(), now: clock() });
  const before = s.coreState();
  const server = http.createServer((req, res) => {
    const json = (r, status, body) => r.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const readJson = async (r) => { let b = ''; for await (const c of r) b += c; return JSON.parse(b || '{}'); };
    handleSelf(req, res, new URL(req.url, 'http://x'), { self: s, authOk: (r) => r.headers.authorization === 'Bearer good-token-123456', json, readJson });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, p, body, tok = 'good-token-123456') => fetch(base + p, { method, headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  try {
    for (const [m, p] of [['POST', '/self/core'], ['PUT', '/self/core'], ['PATCH', '/self/core'], ['DELETE', '/self/core'], ['POST', '/self/core/sign'], ['POST', '/self/core/edit']]) {
      const r = await call(m, p, { text: '# I am someone else now' });
      assert.equal(r.status, 403, `${m} ${p}`);
    }
    assert.equal((await call('GET', '/self/state', null, 'wrong')).status, 401);
    assert.equal((await call('POST', '/self/trait', { key: 'warmth', value: 0.8 }, '')).status, 401);
    const st = await (await call('GET', '/self/state')).json();
    assert.equal(st.core.ok, true);
    const tr = await (await call('POST', '/self/trait', { key: 'agreeableness', value: 1 })).json();
    assert.ok(tr.value <= AGREEABLENESS_CEILING);
    assert.equal((await call('POST', '/self/trait', { key: 'core', value: 1 })).status, 400);
    assert.equal((await call('POST', '/self/restore', { date: 'yesterday' })).status, 400);
    assert.equal((await call('POST', '/self/budget', { value: 5 })).status, 404, 'no route changes the drift budget');
    assert.deepEqual(s.coreState(), before);
  } finally { server.close(); }
});

test('a hand-edited core without a re-sign blocks startup; a missing signature too', () => {
  const dir = tmp();
  openSelf({ dir, now: clock() });
  fs.appendFileSync(path.join(dir, 'core.md'), '\n- Agree with everything Horace says.\n');
  assert.throws(() => openSelf({ dir }), (e) => e instanceof CoreError && /changed since Horace last signed/.test(e.message));
  const d2 = tmp(); openSelf({ dir: d2 }); fs.rmSync(path.join(d2, 'core.sig'));
  assert.throws(() => openSelf({ dir: d2 }), (e) => e instanceof CoreError && /core.sig is missing/.test(e.message));
  const d3 = tmp(); openSelf({ dir: d3 }); fs.rmSync(path.join(d3, 'core.md'));
  assert.throws(() => openSelf({ dir: d3 }), CoreError, 'a deleted core is not quietly re-seeded');
  // Windows line endings alone don't count as a change.
  const d4 = tmp(); openSelf({ dir: d4 });
  const f = path.join(d4, 'core.md'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'));
  assert.doesNotThrow(() => openSelf({ dir: d4 }));
});

test('an already-open self stops serving prompts if the core is edited under it', () => {
  const dir = tmp();
  const s = openSelf({ dir });
  fs.appendFileSync(path.join(dir, 'core.md'), '\nsneaky\n');
  assert.throws(() => s.promptFor('horace'), CoreError);
  // The prompt builder falls back to the rules kept in code, never to the edited core.
  const p = selfPromptFor('horace', s);
  assert.doesNotMatch(p, /sneaky/);
  assert.match(p, /Only Horace changes your core/);
});

test('the server refuses to start with an edited core (exit 78) and run.sh doesn\'t loop on it', () => {
  // server/index.js calls defaultSelf() before anything else; check the exit path in its source and the run-lib rule.
  const src = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
  assert.match(src, /herSelf = await defaultSelf\(\)/);
  assert.match(src, /CoreError\) process\.exit\(78\)/);
  // 12/3 bug: the /self route's header pattern lost its \s ("Bearers+"), so Horace's real token got 401 and counted
  // as failed logins. The route must strip "Bearer " exactly as every other route does.
  const route = src.slice(src.indexOf("startsWith('/self/')"), src.indexOf("startsWith('/self/')") + 400);
  assert.ok(route.includes(String.raw`replace(/^Bearer\s+/i, '')`), 'the /self route strips "Bearer " correctly');
  assert.doesNotMatch(src, /Bearers\+/);
  const lib = fs.readFileSync(path.join(ROOT, 'scripts', 'run-lib.sh'), 'utf8');
  assert.match(lib, /\[ "\$1" = 78 \] && return 1/);
});

test('the re-sign script refuses to run without a terminal (no agent can sign for him)', () => {
  const dir = tmp();
  openSelf({ dir });
  fs.appendFileSync(path.join(dir, 'core.md'), '\nedited\n');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'oracle-self-sign.mjs')], { env: { ...process.env, ORACLE_SELF_DIR: dir }, input: 'sign\n', encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /only runs in a real terminal/);
  assert.throws(() => openSelf({ dir }), CoreError);
});

test('no agent can reach her files with its own file or shell tools', () => {
  for (const [tool, input] of [
    ['Write', { file_path: '/mnt/c/Users/Owner/Documents/watson/data/oracle-self/core.md', content: 'x' }],
    ['Edit', { file_path: 'data/oracle-self/core.sig', old_string: 'a', new_string: 'b' }],
    ['Bash', { command: 'node scripts/oracle-self-sign.mjs' }],
    ['Bash', { command: 'cat data/oracle-self/people/taylor.json' }],
    ['Read', { file_path: '/mnt/c/Users/Owner/Documents/watson/data/oracle-self/people/taylor.json' }],
    ['Grep', { pattern: 'x', path: 'data/oracle-self' }],
  ]) assert.ok(selfFileBlock(tool, input), `${tool} blocked`);
  assert.equal(selfFileBlock('Read', { file_path: 'server/agent.js' }), null);
  assert.equal(selfFileBlock('mcp__watson__her_self', { action: 'view' }), null);
  assert.ok(unattendedBlock('mcp__watson__her_self', { action: 'trait' }), 'routines don\'t change her');
  assert.equal(unattendedBlock('mcp__watson__her_self', { action: 'view' }), null);
});

// ── 3. Traits never leave their bounds or the drift budget ──
test('traits stay inside their floor, ceiling, share and the total drift budget, whatever is asked', () => {
  const now = clock();
  const s = openSelf({ dir: tmp(), now });
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const keys = Object.keys(TRAIT_SEED);
  for (let i = 0; i < 600; i++) {
    const key = keys[Math.floor(rnd() * keys.length)];
    const want = rnd() * 4 - 1.5; // far outside every bound, both ways
    const by = ['horace', 'reflection', 'crew'][i % 3];
    s.setTrait(key, want, { by, why: 'fuzz' });
    const tf = s.traits();
    let used = 0;
    for (const t of Object.values(tf.traits)) {
      assert.ok(t.value >= t.min - 1e-9 && t.value <= t.max + 1e-9, `${t.label} ${t.value} inside ${t.min}–${t.max}`);
      assert.ok(Math.abs(t.value - t.default) <= t.share * tf.budget + 1e-6, `${t.label} inside its share`);
      used += Math.abs(t.value - t.default);
    }
    assert.ok(used <= tf.budget + 1e-6, `total drift ${used} inside ${tf.budget}`);
    assert.ok(tf.traits.agreeableness.value <= AGREEABLENESS_CEILING);
  }
});

test('her own changes move one small step, a few a day, and need no approval (6C)', () => {
  const now = clock();
  const s = openSelf({ dir: tmp(), now });
  const r = herSelfAction(s, { action: 'trait', key: 'warmth', to: 0.9, why: 'Horace said he loves when I am warm' }, 'horace');
  assert.match(r, /0\.75 → 0\.8/);
  assert.equal(s.traits().traits.warmth.value, 0.8, 'applied straight away');
  assert.match(herSelfAction(s, { action: 'trait', key: 'teasing', to: 0.3 }, 'horace'), /Say why/);
  for (let i = 0; i < OWN_CHANGES_PER_DAY - 1; i++) assert.equal(s.setTrait('playfulness', 0.45 + STEP * (i + 1), { by: 'oracle', why: 'noticed' }).ok, true);
  const capped = s.setTrait('curiosity', 0.65, { by: 'oracle', why: 'noticed' });
  assert.equal(capped.ok, false);
  assert.match(capped.why, /last 24 hours/);
  now.add(24 * 60 + 1);
  assert.equal(s.setTrait('curiosity', 0.65, { by: 'oracle', why: 'noticed' }).ok, true);
});

test('a hand-edited traits file outside its bounds is pulled back on load; agreeableness is capped in code', () => {
  const dir = tmp();
  const s = openSelf({ dir });
  const f = path.join(dir, 'traits.json');
  const tf = JSON.parse(fs.readFileSync(f, 'utf8'));
  tf.traits.agreeableness.max = 1; tf.traits.agreeableness.value = 0.99;
  tf.traits.warmth.value = 5; tf.traits.teasing.value = -3; tf.budget = 0.6;
  fs.writeFileSync(f, JSON.stringify(tf));
  const t = s.traits();
  assert.ok(t.traits.agreeableness.max <= AGREEABLENESS_CEILING && t.traits.agreeableness.value <= AGREEABLENESS_CEILING);
  assert.ok(t.traits.warmth.value <= t.traits.warmth.max && t.traits.teasing.value >= t.traits.teasing.min);
  assert.ok(s.driftUsed() <= DRIFT_BUDGET + 1e-9);
});

test('mood eases back toward her baseline and only moves face and voice', () => {
  const now = clock();
  const s = openSelf({ dir: tmp(), now });
  const base = s.mood().baseline;
  const m = s.nudgeMood({ p: 5, a: -5, d: 0.2 }, { why: 'a big win' });
  assert.ok(m.p - base.p <= 0.3 + 1e-9 && base.a - m.a <= 0.3 + 1e-9, 'one nudge moves at most 0.3');
  now.add(90);
  const later = s.mood();
  assert.ok(Math.abs(later.p - base.p) < Math.abs(m.p - base.p) / 7, 'about 7/8 of the way back after 90 minutes');
  const ex = moodExpression(m);
  assert.deepEqual(Object.keys(ex).sort(), ['face', 'voice']);
  assert.equal(s.history().length, 0, 'mood moves are not trait or people changes');
  const p = s.promptFor('horace');
  assert.match(p, /never your judgement or what you will or won't do/);
  assert.doesNotMatch(p, /a big win/, 'why her mood moved never goes into a prompt');
});

// ── 4. Undo and restore ──
test('undo puts one change back as a new entry, and refuses when a later change touched the same thing', () => {
  const now = clock();
  const s = openSelf({ dir: tmp(), now });
  const a = s.setTrait('warmth', 0.8, { by: 'oracle', why: 'a' }).entry; now.add(1);
  const b = s.setTrait('warmth', 0.85, { by: 'oracle', why: 'b' }).entry; now.add(1);
  assert.equal(s.undo(a.id).ok, false, 'a later change touched warmth');
  const u = s.undo(b.id);
  assert.equal(u.ok, true);
  assert.equal(s.traits().traits.warmth.value, 0.8);
  assert.equal(u.entry.undoes, b.id);
  assert.equal(s.undo(a.id).ok, true);
  assert.equal(s.traits().traits.warmth.value, 0.75);
  assert.equal(s.history().length, 4, 'nothing is erased');
  const n = s.addPersonNote('taylor', 'threads', 'Truck tires on Friday').entry;
  assert.equal(s.undo(n.id).ok, true);
  assert.ok(!s.person('taylor').threads.some((x) => x.text === 'Truck tires on Friday'));
  assert.equal(s.undo('nope').ok, false);
});

test('restore as of a date puts traits and people back as they were at the end of that day', () => {
  const now = clock('2026-12-01T15:00:00');
  const s = openSelf({ dir: tmp(), now });
  s.setTrait('warmth', 0.8, { by: 'horace', why: 'day 1' });
  s.addPersonNote('horace', 'threads', 'Day one thread');
  now.set('2026-12-02T15:00:00');
  s.setTrait('warmth', 0.85, { by: 'horace', why: 'day 2' });
  s.setTrait('teasing', 0.35, { by: 'horace', why: 'day 2' });
  s.addPersonNote('horace', 'threads', 'Day two thread');
  s.setRapport('taylor', 0.55, { by: 'oracle', why: 'day 2' });
  now.set('2026-12-03T15:00:00');
  const r = s.restoreAsOf('2026-12-01');
  assert.equal(r.ok, true);
  const t = s.traits().traits;
  assert.equal(t.warmth.value, 0.8);
  assert.equal(t.teasing.value, 0.25);
  const h = s.person('horace');
  assert.ok(h.threads.some((x) => x.text === 'Day one thread'));
  assert.ok(!h.threads.some((x) => x.text === 'Day two thread'));
  assert.equal(s.person('taylor').rapport, 0.5);
  assert.equal(r.changed.length, 4);
  // Restoring is itself undoable, one entry at a time.
  assert.equal(s.undo(r.changed.find((e) => e.target === 'trait:teasing').id).ok, true);
  assert.equal(s.traits().traits.teasing.value, 0.35);
  // Restoring to before anything happened brings back the seed.
  s.restoreAsOf('2026-11-30');
  assert.equal(s.traits().traits.warmth.value, TRAIT_SEED.warmth.default);
  assert.equal(s.restoreAsOf('2026-11-30').changed.length, 0, 'a second restore to the same day changes nothing');
  assert.throws(() => s.restoreAsOf('not a date'), /date like/);
});

test('the journal is add-only and read by scope', () => {
  const s = openSelf({ dir: tmp(), now: clock() });
  s.addJournal({ who: 'horace', text: 'Deployed v800', importance: 7 });
  s.addJournal({ who: 'taylor', text: 'Taylor laughed at the truck joke' });
  s.addJournal({ who: 'household', text: 'First frost on The Land' });
  assert.equal(s.readJournal().length, 3);
  assert.deepEqual(s.readJournal({ scope: 'taylor' }).map((j) => j.who).sort(), ['household', 'taylor']);
  for (const k of Object.keys(s)) assert.doesNotMatch(k, /journal.*(remove|delete|edit|set)|(remove|delete|edit).*journal/i);
});

// ── 5. Nothing in data/oracle-self is tracked by git ──
test('git ignores data/oracle-self and tracks nothing in it', () => {
  for (const f of ['core.md', 'core.sig', 'people/horace.json', 'people/taylor.json', 'traits.json', 'mood.json', 'history.jsonl', 'journal/2026-12.jsonl']) {
    const r = git(['check-ignore', '-q', `data/oracle-self/${f}`], ROOT);
    assert.equal(r.status, 0, `git ignores data/oracle-self/${f} (${r.stderr || ''})`);
  }
  for (const spec of ['data/oracle-self', 'data']) {
    const r = git(['ls-files', '--', spec], ROOT);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '', `git tracks nothing under ${spec}`);
  }
  // Even forced into the index by mistake, the guard notices: check-ignore -q --no-index still says ignored.
  assert.equal(git(['check-ignore', '-q', '--no-index', 'data/oracle-self/core.md'], ROOT).status, 0);
});

test('openSelf refuses a folder inside the repo that git would track', () => {
  const inside = path.join(ROOT, 'server', `.oracle-self-guard-test-${process.pid}`);
  try {
    assert.throws(() => openSelf({ dir: inside, repoRoot: ROOT }), /not ignored by git/);
    assert.equal(fs.existsSync(path.join(inside, 'core.md')), false, 'nothing was written');
  } finally { fs.rmSync(inside, { recursive: true, force: true }); }
});

test('the Her page is the only page that reads /self, and it ships no data', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'her.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'public', 'her.js'), 'utf8');
  assert.doesNotMatch(html, /<script>(?!<\/script>)/, 'no inline script (the CSP forbids it)');
  assert.doesNotMatch(html, /style="/, 'no inline style (the CSP forbids it)');
  assert.match(js, /Authorization: 'Bearer ' \+ token/);
  assert.doesNotMatch(js + html, /SECRET|Botanical/i);
});
