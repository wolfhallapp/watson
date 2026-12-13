// D&D table mode and the DM narrator (12/12): who is acting, the table-mode phrases, the seen-id queue, the DM's
// cavern effect, and the narrator end to end against a fake worker (no network, a temp file for the seen ids).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectWho, heroesOf, heroWake, tablePhrase, isNonGame, routeTable, wordMatches } from '../public/dnd-who.js';
import { takeNew, toSpeech, rollSpeech, createDndTable, readKey } from '../server/dnd-table.js';
import { dungeon, DM_VOICE, KOKORO_VOICES } from '../server/tts.js';

const STATE = {
  seats: { horace: 'c_horace', taylor: 'c_taylor', jake: 'c_jake' },
  chars: { c_horace: { name: 'Rumble Devilcry', short: 'Rumble' }, c_taylor: { name: 'Benjamin Franklin', short: 'Benjamin' }, c_jake: { name: 'Serena Lovemyson', short: 'Serena' } },
};
const HEROES = heroesOf(STATE);

test('heroes come from the seated characters, with their players', () => {
  assert.deepEqual(HEROES.map((h) => [h.short, h.player]), [['Rumble', 'horace'], ['Benjamin', 'taylor'], ['Serena', 'jake']]);
  assert.deepEqual(heroesOf({ seats: { horace: 'c1', jake: null }, chars: { c1: { name: 'Tor Ironside', short: '' } } }).map((h) => h.short), ['Tor']);
  assert.deepEqual(heroesOf(null), []);
});

test('who: the first hero named, with speech-to-text misspellings', () => {
  assert.equal(detectWho('Serena sneaks up the stairs', HEROES), 'Serena');
  assert.equal(detectWho('serina picks the lock', HEROES), 'Serena');
  assert.equal(detectWho('Cerena checks for traps', HEROES), 'Serena');
  assert.equal(detectWho("Rumble's going to cast eldritch blast", HEROES), 'Rumble');
  assert.equal(detectWho('Rumbles grabs the box', HEROES), 'Rumble');
  assert.equal(detectWho('rumbel opens the door', HEROES), 'Rumble');
  assert.equal(detectWho('Benjamen heals Serena', HEROES), 'Benjamin', 'the first one named wins');
  assert.equal(detectWho('then Serena helps Rumble up', HEROES), 'Serena');
  assert.equal(detectWho('Ben casts cure wounds', HEROES), 'Benjamin', 'a short form of a long name');
  assert.equal(detectWho('Taylor says Benjamin prays', HEROES), 'Benjamin', "the player's name finds his hero");
  assert.equal(detectWho('Jake wants to look around', HEROES), 'Serena');
});

test('who: defaults to Rumble, and ordinary words are not heroes', () => {
  assert.equal(detectWho('I open the door', HEROES), 'Rumble');
  assert.equal(detectWho('a humble bow to the innkeeper', HEROES), 'Rumble', 'humble is not a name (and the default is Rumble anyway)');
  assert.equal(detectWho('we take the scenic route', HEROES), 'Rumble');
  assert.equal(detectWho('I make a serene face', HEROES), 'Serena', 'serene is one letter off: a known, harmless near miss');
  assert.equal(detectWho('I attack', []), 'Rumble');
  assert.equal(wordMatches('rum', 'Rumble'), false, '"rum" is a drink, not Rumble');
  assert.equal(wordMatches('tumble', 'Rumble'), false);
});

test('a hero name wakes the page at the table; a player name does not', () => {
  assert.equal(heroWake('Serina climbs the wall', HEROES), true);
  assert.equal(heroWake('Taylor pass the chips', HEROES), false);
  assert.equal(heroWake('what time is it', HEROES), false);
});

test('table mode on phrases', () => {
  for (const t of ['take us to the table', 'Oracle, take us to the table.', 'Oracle take us to the table please', 'table mode on', 'Table mode',
    'turn on table mode', 'start table mode', "let's go to the table", 'bring us back to the table', "let's play D&D", "let's play d and d tonight", "let's play dungeons and dragons"]) {
    assert.equal(tablePhrase(t), 'on', t);
  }
});

test('table mode off phrases', () => {
  for (const t of ['leave the table', 'Oracle, leave the table.', 'table mode off', 'turn off table mode', 'end the game', 'stop the session for tonight',
    "we're done for tonight", 'we are done playing', 'back to normal', 'get up from the table', 'exit table mode', 'okay leave the table']) {
    assert.equal(tablePhrase(t), 'off', t);
  }
});

test('everyday talk is not a table phrase', () => {
  for (const t of ['go to the table saw and cut the board', 'what is on the table', 'I flip the table', 'set the table for dinner', 'how is the game going', 'tell me about table mode in the app']) {
    assert.equal(tablePhrase(t), null, t);
  }
});

test('non-game requests at the table go back to the Oracle', () => {
  for (const t of ["what's the weather", 'Oracle, what time is it', 'remind me to take the trash out at 9', 'check my email', 'how much is in the pool', 'set a timer for ten minutes']) {
    assert.equal(isNonGame(t), true, t);
  }
  for (const t of ['I look into the pool of water', 'Serena checks the door for traps', 'what do I see', 'I cast a spell on the weather vane']) {
    assert.equal(isNonGame(t), false, t);
  }
});

test('routing an utterance at the table', () => {
  assert.deepEqual(routeTable('leave the table', HEROES), { action: 'off' });
  assert.deepEqual(routeTable("what's the weather tomorrow", HEROES), { action: 'oracle', text: "what's the weather tomorrow" });
  assert.deepEqual(routeTable('um', HEROES), { action: 'ignore' });
  assert.deepEqual(routeTable('Serina searches the cellar', HEROES), { action: 'act', who: 'Serena', text: 'Serina searches the cellar' });
  assert.deepEqual(routeTable('Oracle, I open the hatch', HEROES), { action: 'act', who: 'Rumble', text: 'I open the hatch' });
  assert.equal(routeTable('recap', HEROES).kind, 'recap');
  assert.equal(routeTable("it's the monsters turn", HEROES).kind, 'monsters');
  assert.equal(routeTable('continue', HEROES).kind, 'continue');
  assert.deepEqual(routeTable('out of character, can we take a break', HEROES), { action: 'act', kind: 'ooc', text: 'can we take a break', who: '' });
  // A hero's name woke the page: always a game line, even if it sounds like a question for her.
  assert.equal(routeTable('Serena checks my email', HEROES, { via: 'table' }).action, 'act');
});

// ── The seen-id queue ──
const L = (id, k, at, extra = {}) => ({ id, k, at, text: `${k} ${id}`, ...extra });

test('seen queue: the first look reads nothing old, then each new line exactly once, in order', () => {
  let r = takeNew([L('a', 'dm', 1), L('b', 'pl', 2)], {});
  assert.deepEqual(r.fresh, []);
  assert.equal(r.mem.primed, true);
  assert.equal(r.mem.lastId, 'b');
  r = takeNew([L('a', 'dm', 1), L('b', 'pl', 2), L('c', 'roll', 3), L('d', 'dm', 3)], r.mem);
  assert.deepEqual(r.fresh.map((e) => e.id), ['c', 'd']);
  r = takeNew([L('a', 'dm', 1), L('b', 'pl', 2), L('c', 'roll', 3), L('d', 'dm', 3)], r.mem);
  assert.deepEqual(r.fresh, [], 'nothing twice');
  assert.equal(r.mem.lastId, 'd');
});

test('seen queue: survives the log rolling over (200-line cap) and a merged-in line', () => {
  let mem = takeNew(Array.from({ length: 200 }, (_, i) => L('x' + i, 'sys', i)), {}).mem;
  const rolled = [...Array.from({ length: 198 }, (_, i) => L('x' + (i + 2), 'sys', i + 2)), L('n1', 'dm', 300), L('n2', 'dm', 301)];
  const r = takeNew(rolled, mem);
  assert.deepEqual(r.fresh.map((e) => e.id), ['n1', 'n2']);
  assert.ok(r.mem.seen.length <= 400);
  mem = r.mem;
  // Another device's line merged in a little out of time order still counts once.
  const r2 = takeNew([...rolled, L('late', 'dm', 299)], mem);
  assert.deepEqual(r2.fresh.map((e) => e.id), ['late']);
});

test('seen queue: lines from before the narrator started watching stay unread', () => {
  const mem = takeNew([L('a', 'dm', 1000)], {}).mem;
  const r = takeNew([L('a', 'dm', 1000), L('app', 'dm', 5000), L('now', 'dm', 9000)], mem, { since: 8000 });
  assert.deepEqual(r.fresh.map((e) => e.id), ['now']);
});

test('what gets said: DM lines in his voice, a few short rolls, players and system quiet', () => {
  assert.equal(rollSpeech({ who: 'Serena', total: 16, nat: 12 }), 'Serena rolls 16.');
  assert.equal(rollSpeech({ who: 'Rumble', total: 23, nat: 20 }), 'Rumble rolls 23, a natural twenty!');
  assert.equal(rollSpeech({ text: 'Cultist 3: Potion = 9' }), 'Someone rolls 9.');
  const items = toSpeech([L('p', 'pl', 1), L('s', 'sys', 1), ...['r1', 'r2', 'r3', 'r4', 'r5'].map((id, i) => ({ id, k: 'roll', who: 'Goblin', total: i })), L('d', 'dm', 2)]);
  assert.deepEqual(items.map((i) => i.kind), ['roll', 'roll', 'roll', 'roll', 'dm']);
  assert.equal(items[3].text, 'And 2 more rolls.');
  assert.equal(items[4].text, 'dm d');
});

// ── The DM's cavern ──
function floatWav(samples, rate = 20640) {
  const b = Buffer.alloc(44 + samples.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 4, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 4, 40);
  samples.forEach((v, i) => b.writeFloatLE(v, 44 + i * 4));
  return b;
}

test('the DM voice: a short tail is added (no echo since 12/12), the WAV stays valid, nothing clips', () => {
  const rate = 20640, n = rate; // one second of a 150 Hz tone
  const wav = floatWav(Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 150 * i / rate)), rate);
  const out = dungeon(wav);
  const frames = (out.length - 44) / 4;
  assert.equal(frames, n + Math.round(0.25 * rate));
  assert.equal(out.readUInt32LE(40), frames * 4);
  assert.equal(out.readUInt32LE(4), 36 + frames * 4);
  let tail = 0, body = 0, peak = 0;
  for (let i = 0; i < frames; i++) { const v = out.readFloatLE(44 + i * 4); peak = Math.max(peak, Math.abs(v)); if (i > n + rate * 0.05 && i < n + rate * 0.2) tail += v * v; else if (i > rate * 0.2 && i < rate * 0.8) body += v * v; }
  assert.ok(tail / (0.15 * rate) < 0.05 * body / (0.6 * rate), 'only the faint drone is left after the words stop: no echo (Horace 12/12)');
  assert.ok(peak < 1);
  assert.deepEqual(dungeon(Buffer.from('not a wav')), Buffer.from('not a wav'));
  assert.ok(KOKORO_VOICES.some((v) => 'kk:' + v.id === DM_VOICE), 'the DM voice is a known Kokoro voice spec');
});

// ── The narrator end to end ──
function fakeWorker(state) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, method: opts.method, body: opts.body && JSON.parse(opts.body), key: opts.headers['X-Worker-Key'] });
    if (url.endsWith('/dnd/act')) {
      const b = JSON.parse(opts.body);
      state.log.push({ id: 'pl' + calls.length, k: 'pl', who: b.who, text: b.text, at: Date.now() });
      state.log.push({ id: 'rl' + calls.length, k: 'roll', who: b.who, total: 14, nat: 9, at: Date.now() });
      state.log.push({ id: 'dm' + calls.length, k: 'dm', text: `The DM answers ${b.who}.`, at: Date.now() });
      return { ok: true, status: 200, json: async () => ({ ok: true, narration: 'x' }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, state: JSON.parse(JSON.stringify(state)) }) };
  };
  return { fetchImpl, calls };
}

test('narrator: table mode on, a move goes straight to the DM as the named hero, his answer is spoken once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-'));
  const file = path.join(dir, 'narrator.json');
  const state = { ...STATE, log: [{ id: 'old', k: 'dm', text: 'An old line', at: Date.now() - 3600e3 }] };
  const { fetchImpl, calls } = fakeWorker(state);
  const sent = [];
  const t = createDndTable({ fetchImpl, key: () => 'secret-key', file, setTimer: () => null, clearTimer: () => {} });
  t.attach((e) => sent.push(e));

  assert.deepEqual(await t.handle('what time is it'), { handled: false, text: 'what time is it' }, 'not at the table: everything goes to her');
  assert.deepEqual(await t.handle('take us to the table'), { handled: true });
  assert.equal(t.status().on, true);
  assert.ok(sent.some((e) => e.type === 'dnd_table' && e.on && e.heroes.join() === 'Rumble,Benjamin,Serena'));

  const r = await t.handle('Serina searches the cellar');
  assert.equal(r.who, 'Serena');
  await t.idle();
  const act = calls.find((c) => c.url.endsWith('/dnd/act'));
  assert.deepEqual(act.body, { text: 'Serina searches the cellar', who: 'Serena' });
  assert.equal(act.key, 'secret-key');
  const says = sent.filter((e) => e.type === 'dnd_say' && e.kind !== 'oracle');
  assert.deepEqual(says.map((e) => [e.kind, e.text]), [['roll', 'Serena rolls 14.'], ['dm', 'The DM answers Serena.']]);
  assert.equal(says[1].voice, DM_VOICE);
  assert.ok(!sent.some((e) => JSON.stringify(e).includes('secret-key')), 'the key never reaches a page');
  assert.ok(!sent.some((e) => e.text === 'An old line'), 'old lines are never read');

  await t.poll();
  assert.equal(sent.filter((e) => e.kind === 'dm').length, 1, 'nothing twice');

  // A restart: the seen ids come back from the file, so nothing is read again.
  const sent2 = [];
  const t2 = createDndTable({ fetchImpl, key: () => 'k', file, setTimer: () => null, clearTimer: () => {} });
  t2.attach((e) => sent2.push(e));
  assert.equal(t2.status().on, true, 'still at the table after a quick restart');
  await t2.poll();
  assert.equal(sent2.filter((e) => e.type === 'dnd_say').length, 0);

  // Asking her something else leaves the table and passes it on; "leave the table" just leaves.
  assert.deepEqual(await t2.handle("what's the weather"), { handled: false, text: "what's the weather" });
  assert.equal(t2.status().on, false);
  await t2.handle('table mode on');
  assert.deepEqual(await t2.handle('leave the table'), { handled: true });
  assert.equal(t2.status().on, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('narrator: his answer is spoken straight from the POST /dnd/act reply, with no extra GET (12/12)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-'));
  const state = { ...STATE, log: [] };
  const { fetchImpl: base, calls } = fakeWorker(state);
  const fetchImpl = async (url, opts) => {
    const r = await base(url, opts);
    if (!url.endsWith('/dnd/act')) return r;
    return { ok: true, status: 200, json: async () => ({ ok: true, narration: 'x', state: JSON.parse(JSON.stringify(state)) }) };
  };
  const sent = [];
  const t = createDndTable({ fetchImpl, key: () => 'k', file: path.join(dir, 'n.json'), setTimer: () => null, clearTimer: () => {} });
  t.attach((e) => sent.push(e));
  await t.handle('table mode on');
  await t.handle('Rumble kicks the door');
  await t.idle();
  const at = calls.findIndex((c) => c.url.endsWith('/dnd/act'));
  assert.equal(calls.slice(at + 1).length, 0, 'no GET /dnd/state after the move');
  assert.deepEqual(sent.filter((e) => e.type === 'dnd_say' && e.kind !== 'oracle').map((e) => [e.kind, e.text]), [['roll', 'Rumble rolls 14.'], ['dm', 'The DM answers Rumble.']]);
  await t.poll();
  assert.equal(sent.filter((e) => e.kind === 'dm').length, 1, 'nothing twice');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('narrator: a failed DM turn is said in her voice, not thrown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-'));
  const sent = [];
  const fetchImpl = async (url) => (url.endsWith('/dnd/act')
    ? { ok: false, status: 502, json: async () => ({ ok: false, error: 'The DM could not answer: timeout' }) }
    : { ok: true, status: 200, json: async () => ({ ok: true, state: { ...STATE, log: [] } }) });
  const t = createDndTable({ fetchImpl, key: () => 'k', file: path.join(dir, 'n.json'), setTimer: () => null, clearTimer: () => {} });
  t.attach((e) => sent.push(e));
  await t.handle('table mode on');
  await t.handle('I open the door');
  await t.idle();
  assert.ok(sent.some((e) => e.type === 'dnd_say' && e.kind === 'oracle' && /didn't answer: The DM could not answer: timeout/.test(e.text)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the key is read from the first key file that has one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-'));
  const a = path.join(dir, 'a'), b = path.join(dir, 'b');
  fs.writeFileSync(b, 'kb\n');
  const saved = process.env.WOLF_HALL_WORKER_KEY; delete process.env.WOLF_HALL_WORKER_KEY;
  try {
    assert.equal(readKey([a, b]), 'kb');
    fs.writeFileSync(a, '  ka \n');
    assert.equal(readKey([a, b]), 'ka');
    assert.throws(() => readKey([path.join(dir, 'none')]), /no Wolf Hall worker key/);
  } finally { if (saved !== undefined) process.env.WOLF_HALL_WORKER_KEY = saved; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('only a real dnd-act run wakes the narrator, not a grep or read that names it (12/12 Cloudflare alert)', async () => {
  const { isDndRelay } = await import('../server/dnd-table.js');
  assert.equal(isDndRelay('Run: bash scripts/dnd-act.sh "I swing" --who Rumble'), true);
  assert.equal(isDndRelay('Run: cd ~/wt/wh-dnd && bash scripts/dnd-act.sh --state'), true);
  assert.equal(isDndRelay('Run: grep -rn "dnd-act" tests/*.js'), false);
  assert.equal(isDndRelay('Read /home/x/wt/wh-dnd/scripts/dnd-act.sh'), false);
  assert.equal(isDndRelay('Run: git status  # ?? scripts/dnd-act.sh'), false);
  assert.equal(isDndRelay(undefined), false);
});

// 12/13: on 12/12 the game went on from the TV chat box and mic, and the narrator stopped 20 minutes after her last relay.
function clockedTable(state, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-'));
  let t0 = Date.parse('2026-12-12T19:00:00Z');
  const clock = { now: () => t0, add: (ms) => { t0 += ms; } };
  const timers = [];
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ ok: true, state: JSON.parse(JSON.stringify(state)) }) }; };
  const sent = [];
  const t = createDndTable({ fetchImpl, key: () => 'k', file: path.join(dir, 'n.json'), now: clock.now,
    setTimer: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; }, clearTimer: () => {}, ...extra });
  t.attach((e) => sent.push(e));
  return { t, clock, timers, calls, sent, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('narrator: when nothing is going on, a sentinel looks every 2 minutes; a move from the TV wakes it (12/13)', async () => {
  const state = { ...STATE, log: [{ id: 'old', k: 'dm', text: 'Last night, the bell tower.', at: Date.parse('2026-12-12T02:00:00Z') }] };
  const { t, clock, timers, sent, done } = clockedTable(state);
  assert.equal(t.status().watching, false);
  assert.equal(timers.at(-1).ms, 2 * 60 * 1000, 'the sentinel is scheduled on attach');
  await t.look(); // first look: remembers what's there, reads nothing
  assert.equal(sent.filter((e) => e.type === 'dnd_say').length, 0);
  assert.equal(t.status().watching, false, 'an old log does not wake it');

  clock.add(60 * 1000);
  state.log.push({ id: 'p1', k: 'player', who: 'Rumble', text: 'I knock on the tower door', at: clock.now() });
  state.log.push({ id: 'd1', k: 'dm', text: 'The door creaks open.', at: clock.now() + 2000 });
  clock.add(60 * 1000);
  await t.look();
  assert.deepEqual(sent.filter((e) => e.type === 'dnd_say').map((e) => [e.kind, e.text]), [['dm', 'The door creaks open.']]);
  assert.equal(t.status().watching, true, 'a move typed on the TV wakes the narrator');
  t.stop(); done();
});

test('narrator: the sentinel never reads a line from before its previous look', async () => {
  const state = { ...STATE, log: [] };
  const { t, clock, sent, done } = clockedTable(state);
  await t.look(); // primes, empty log
  clock.add(2 * 60 * 1000);
  await t.look(); // nothing new
  // A line that lands in the log stamped before that look (a slow turn saved late) stays unread.
  state.log.push({ id: 'late', k: 'dm', text: 'An answer from before.', at: clock.now() - 3 * 60 * 1000 });
  clock.add(2 * 60 * 1000);
  await t.look();
  assert.equal(sent.filter((e) => e.type === 'dnd_say').length, 0);
  assert.equal(t.status().watching, false);
  t.stop(); done();
});

test('narrator: every new line, from any source, keeps it watching another 20 minutes (12/12 session 2)', async () => {
  const state = { ...STATE, log: [] };
  const { t, clock, sent, done } = clockedTable(state);
  await t.poll(); // primes
  t.nudge(); // she relayed a move
  for (let i = 1; i <= 4; i++) { // 4 TV moves, 15 minutes apart: well past the 20 minutes after her relay
    clock.add(15 * 60 * 1000);
    state.log.push({ id: 'dm' + i, k: 'dm', text: `Answer ${i}.`, at: clock.now() });
    assert.equal(t.status().watching, true, `still watching at move ${i}`);
    await t.poll();
  }
  assert.deepEqual(sent.filter((e) => e.kind === 'dm').map((e) => e.text), ['Answer 1.', 'Answer 2.', 'Answer 3.', 'Answer 4.']);
  clock.add(19 * 60 * 1000);
  assert.equal(t.status().watching, true);
  clock.add(2 * 60 * 1000);
  assert.equal(t.status().watching, false, 'and it stops 20 quiet minutes after the last line');
  t.stop(); done();
});

test('narrator: the sentinel gap is set by DND_SENTINEL_MS (0 = off, never under 30 s); stop() ends it', async () => {
  const { sentinelMs, SENTINEL_MS } = await import('../server/dnd-table.js');
  assert.equal(sentinelMs({}), SENTINEL_MS);
  assert.equal(sentinelMs({ DND_SENTINEL_MS: '0' }), 0);
  assert.equal(sentinelMs({ DND_SENTINEL_MS: '5000' }), 30000);
  assert.equal(sentinelMs({ DND_SENTINEL_MS: '300000' }), 300000);
  assert.equal(sentinelMs({ DND_SENTINEL_MS: 'soon' }), SENTINEL_MS);
  const off = clockedTable({ ...STATE, log: [] }, { sentinel: 0 });
  assert.equal(off.timers.length, 0, 'no sentinel when it is off');
  off.done();
  const on = clockedTable({ ...STATE, log: [] });
  const n = on.timers.length;
  on.t.stop();
  await on.timers.at(-1).fn(); // a look already queued runs once and schedules nothing more
  assert.equal(on.timers.length, n);
  on.done();
});
