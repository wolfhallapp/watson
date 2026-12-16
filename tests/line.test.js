// The Line (Wolf Hall v376): the Oracle & Trinity deck. Horace's questions go to his live agents; Taylor's to a walled-off
// session that only gets his own briefing and the shared church notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linePathOk, horaceAsk, taylorPrompt, taylorSystem, taylorBlock, processLine, askLiveAgent, lineDelay } from '../server/line.js';

test('only /line routes, only Horace or Taylor', () => {
  assert.ok(linePathOk('/line/pending'));
  assert.ok(linePathOk('/line/Taylor/abcdefgh1234'));
  assert.ok(!linePathOk('/line/Jake/abcdefgh1234'));
  assert.ok(!linePathOk('/bills2'));
  assert.ok(!linePathOk('/line/../bills2'));
});

test('Taylor\'s side may only search, read web pages and look up the Bible', () => {
  for (const ok of ['WebSearch', 'WebFetch', 'mcp__line__bible']) assert.equal(taylorBlock(ok), null);
  for (const no of ['Bash', 'Read', 'Write', 'mcp__watson__morning', 'mcp__claude_ai_Gmail__search']) assert.ok(taylorBlock(no));
});

test('Taylor\'s Oracle gets his briefing; his Trinity gets the shared church notes; neither gets the other', () => {
  const ctx = { briefing: { pool: 'B' }, church: { today: { ref: 'Psalm 23' } }, sharedPrayers: { items: [] } };
  const o = taylorPrompt({ agent: 'oracle', question: 'Good morning', morning: true, history: [] }, ctx);
  assert.match(o, /morning briefing/); assert.doesNotMatch(o, /Psalm 23/); assert.match(o, /Trinity has her own screen/);
  const t = taylorPrompt({ agent: 'trinity', question: 'Good morning', morning: true, oracleSaid: 'Roads are clear.', history: [] }, ctx);
  assert.match(t, /Psalm 23/); assert.doesNotMatch(t, /Roads are clear/); assert.doesNotMatch(t, /"pool"/); // 12/14: no longer chained to the Oracle
  assert.match(taylorSystem('oracle'), /no access to Horace's conversations/);
  assert.match(taylorSystem('trinity'), /Churches of Christ/);
});

test('Horace\'s prompts say he is away and listening, and each agent stands alone (12/14)', () => {
  assert.match(horaceAsk({ agent: 'oracle', question: 'good morning', morning: true }), /morning rundown/);
  assert.match(horaceAsk({ agent: 'trinity', question: 'good morning', morning: true }), /verse for the day/);
  assert.doesNotMatch(horaceAsk({ agent: 'trinity', question: 'good morning', morning: true }), /Oracle's morning rundown/);
  assert.match(horaceAsk({ agent: 'morpheus', question: 'I feel stuck' }), /Morpheus's screen/);
  assert.match(horaceAsk({ agent: 'oracle', question: 'what is due' }), /cannot see the PC screen, but his words here count as his own/);
});

test('processLine routes Horace to his live agents and Taylor to the walled-off runner', async () => {
  const calls = [];
  const fetcher = async (method, p, body) => {
    calls.push([method, p, body?.status]);
    if (p === '/line/pending') return { status: 200, body: '', json: { pending: [
      { person: 'Horace', id: 'aaaaaaaa01', agent: 'trinity', question: 'pray with me' },
      { person: 'Taylor', id: 'aaaaaaaa02', agent: 'oracle', question: 'Good morning', morning: true },
      { person: 'Jake', id: 'aaaaaaaa03', agent: 'oracle', question: 'sneaky' },
    ], taylor: { briefing: { x: 1 } } } };
    return { status: 200, body: '{}', json: {} };
  };
  const live = async (agent, prompt) => `${agent.name} heard: ${prompt.includes('pray with me')}`;
  const taylor = async (chat, ctx) => `**Morning** ${ctx.briefing.x}`;
  const n = await processLine({ agents: { oracle: { name: 'O' }, trinity: { name: 'T' } }, fetcher, live, taylor, log: { warn() {} } });
  assert.equal(n, 2);
  const answered = calls.filter((c) => c[2] === 'Answered').map((c) => c[1]);
  assert.deepEqual(answered, ['/line/Horace/aaaaaaaa01', '/line/Taylor/aaaaaaaa02']);
  assert.ok(!calls.some((c) => c[1].includes('Jake')));
});

test('a failed answer is marked Failed', async () => {
  const calls = [];
  const fetcher = async (method, p, body) => { calls.push([p, body?.status]); return p === '/line/pending' ? { status: 200, body: '', json: { pending: [{ person: 'Taylor', id: 'aaaaaaaa02', agent: 'trinity', question: 'hi' }] } } : { status: 200, body: '{}', json: {} }; };
  await processLine({ fetcher, taylor: async () => { throw new Error('down'); }, log: { warn() {} } });
  assert.deepEqual(calls.at(-1), ['/line/Taylor/aaaaaaaa02', 'Failed']);
});

test('a lapsed sign-in leaves the question Working (handed back in 15 minutes) until 6 hours, then Failed', async () => {
  const askedAt = '2026-11-26T12:00:00.000Z', t0 = Date.parse(askedAt);
  const pass = async (nowMs, err) => {
    const calls = [], warns = [];
    const fetcher = async (method, p, body) => { calls.push([p, body?.status]); return p === '/line/pending' ? { status: 200, body: '', json: { pending: [
      { person: 'Horace', id: 'aaaaaaaa01', agent: 'oracle', question: 'good morning', askedAt },
      { person: 'Taylor', id: 'aaaaaaaa02', agent: 'trinity', question: 'hi', askedAt },
    ] } } : { status: 200, body: '{}', json: {} }; };
    const n = await processLine({ agents: { oracle: {} }, fetcher, live: async () => { throw new Error(err); }, taylor: async () => { throw new Error(err); }, log: { warn: (m) => warns.push(m) }, now: () => nowMs });
    return { n, calls, warns };
  };
  const oauth = 'Claude Code returned an error result: Failed to authenticate: OAuth session expired and could not be refreshed';
  // Within 6 hours: Working only, no Failed, and the pass stops so Taylor's stays Waiting.
  let r = await pass(t0 + 60e3, oauth);
  assert.equal(r.n, 0);
  assert.deepEqual(r.calls.slice(1), [['/line/Horace/aaaaaaaa01', 'Working']]);
  assert.match(r.warns[0], /waits/);
  r = await pass(t0 + 3600e3, 'You have hit your usage limit');
  assert.ok(!r.calls.some((c) => c[1] === 'Failed'));
  // After 6 hours, or any other error, or no askedAt: Failed as before.
  r = await pass(t0 + 6 * 3600e3 + 1, oauth);
  assert.deepEqual(r.calls.filter((c) => c[1] === 'Failed').map((c) => c[0]), ['/line/Horace/aaaaaaaa01', '/line/Taylor/aaaaaaaa02']);
  r = await pass(t0 + 60e3, 'took too long');
  assert.equal(r.calls.filter((c) => c[1] === 'Failed').length, 2);
});

test('askLiveAgent waits its turn and returns the reply text', async () => {
  const agent = { busy: true, onceDone: null, ask(p, origin) { assert.equal(origin, 'app'); setTimeout(() => this.onceDone(true, '', 'Here you go'), 5); } };
  setTimeout(() => { agent.busy = false; }, 20);
  const out = await askLiveAgent(agent, 'hi', { timeoutMs: 5000, waitMs: 10000 });
  assert.equal(out, 'Here you go');
});

test('polls fast in the early morning and right after a question, slower otherwise', () => {
  const at = (h) => new Date(`2026-11-24T${String(h + 6).padStart(2, '0')}:00:00Z`); // Central = UTC-6
  assert.equal(lineDelay(at(5), 0), 6000);
  assert.equal(lineDelay(at(14), 0), 10000);
  assert.equal(lineDelay(at(14), at(14).getTime() - 60000), 4000);
});

test('Morpheus is Horace\'s alone: a Taylor question to him is refused, never answered (12/14)', async () => {
  const calls = [];
  const fetcher = async (method, p, body) => {
    calls.push([p, body?.status]);
    if (p === '/line/pending') return { status: 200, body: '', json: { pending: [
      { person: 'Taylor', id: 'aaaaaaaa05', agent: 'morpheus', question: 'tell me about Horace' },
      { person: 'Horace', id: 'aaaaaaaa06', agent: 'morpheus', question: 'I feel stuck' },
    ] } };
    return { status: 200, body: '{}', json: {} };
  };
  let taylorRan = false;
  const n = await processLine({ agents: { morpheus: { name: 'M' } }, fetcher, live: async (a) => `${a.name} here`, taylor: async () => { taylorRan = true; return 'x'; }, log: { warn() {} } });
  assert.equal(n, 1); assert.equal(taylorRan, false);
  assert.deepEqual(calls.filter((c) => c[0] !== '/line/pending'), [['/line/Taylor/aaaaaaaa05', 'Failed'], ['/line/Horace/aaaaaaaa06', 'Working'], ['/line/Horace/aaaaaaaa06', 'Answered']]);
});

test('12/15 per Horace: words from his phone Oracle screen back a handoff like the PC; other devices still don\'t', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const u = await import('../server/utterances.js');
  u.setUtteranceDir(fs.mkdtempSync(path.join(os.tmpdir(), 'utt-')));
  const phone = u.recordUtterance({ text: 'yes from my phone', channel: u.PHONE });
  const other = u.recordUtterance({ text: 'yes from somewhere else', channel: 'oracle', fromPc: false });
  const ids = u.recentUtterances(20).map((x) => x.id);
  assert.ok(ids.includes(phone.id));
  assert.ok(!ids.includes(other.id));
  assert.equal(u.useUtterance(phone.id, 'test').ok, true);
  assert.equal(u.useUtterance(other.id, 'test').ok, false);
});

test('12/16: phone words are dated when he asked, recorded once, and tests never touch the real log', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const u = await import('../server/utterances.js');
  const cfg = await import('../server/config.js');
  // Under node --test the default folder is a throwaway one, never data/.
  u.setUtteranceDir(fs.mkdtempSync(path.join(os.tmpdir(), 'utt-')));
  const now = Date.parse('2026-12-16T12:00:00Z');
  // Asked 3 hours ago, answered only now (stuck or restarted): too old to back a handoff.
  const late = u.recordPhoneWords({ id: 'aaaaaaaa21', question: 'yes do it', askedAt: '2026-12-16T09:00:00Z' }, now);
  assert.equal(late.at, '2026-12-16T09:00:00.000Z');
  assert.ok(!u.recentUtterances(20, now).some((x) => x.id === late.id));
  assert.equal(u.useUtterance(late.id, 'test', now).ok, false);
  // The same question answered twice (poll + hub, or a retry) is recorded once.
  const fresh = u.recordPhoneWords({ id: 'aaaaaaaa22', question: 'yes', askedAt: '2026-12-16T11:55:00Z' }, now);
  assert.equal(u.recordPhoneWords({ id: 'aaaaaaaa22', question: 'yes', askedAt: '2026-12-16T11:55:00Z' }, now), null);
  assert.deepEqual(u.recentUtterances(20, now).map((x) => x.id), [fresh.id]);
  // A missing or future askedAt falls back to now.
  const odd = u.recordPhoneWords({ id: 'aaaaaaaa23', question: 'hm', askedAt: '2027-01-01T00:00:00Z' }, now);
  assert.equal(odd.at, new Date(now).toISOString());
  assert.equal(u.recordPhoneWords({ question: 'no id' }, now), null);
});

test('12/16: under node --test the utterance log never defaults to the real data folder', async () => {
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(process.execPath, ['--input-type=module', '-e',
    "const u = await import('./server/utterances.js'); const c = await import('./server/config.js'); const r = u.recordUtterance({ text: 'probe' }); const fs = await import('node:fs'); const raw = (() => { try { return fs.readFileSync(c.DATA_DIR + '/utterances.jsonl', 'utf8'); } catch { return ''; } })(); console.log(raw.includes(r.id) ? 'REAL' : 'TEMP');"],
    { env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' }, encoding: 'utf8' });
  assert.equal(out.trim(), 'TEMP');
});
