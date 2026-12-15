// Every agent recovers from a lost saved conversation (12/14 Morpheus fix bc993fd, checked per persona 12/15).
// Each persona runs through the same WatsonAgent, so each is tested with its own throwaway session key: the turn that
// hits "No conversation found" tells whoever waits (onceDone), forgets the session, and the next turn starts fresh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WatsonAgent, ORACLE, NIGHT, ROUTINE, APP_WALK } from '../server/agent.js';
import { ARCHITECT } from '../server/architect.js';
import { KEYMASTER } from '../server/keymaster.js';
import { PERSEPHONE, PERSEPHONE_ROUTINE } from '../server/persephone.js';
import { TRINITY } from '../server/trinity.js';
import { MORPHEUS } from '../server/morpheus.js';
import { MEROVINGIAN } from '../server/merovingian.js';
import { state } from '../server/store.js';

const PERSONAS = { ORACLE, ARCHITECT, KEYMASTER, PERSEPHONE, PERSEPHONE_ROUTINE, TRINITY, MORPHEUS, MEROVINGIAN, NIGHT, ROUTINE, APP_WALK };
const LOST = 'No conversation found with session ID: dead-1234';
const quietHistory = { append() {}, recent: () => [] };

// A fake SDK query: records its options, then either ends with an error result or throws (the two ways it fails).
function fakeQuery(calls, how) {
  return ({ prompt, options }) => {
    calls.push(options);
    const it = (async function* () {
      for await (const _ of prompt) {
        if (how() === 'throw') throw new Error(`Claude Code process exited: ${LOST}`);
        if (how() === 'result') { yield { type: 'result', subtype: 'error_during_execution', is_error: true, errors: [LOST] }; return; } // the CLI exits after it
        yield { type: 'system', subtype: 'init', session_id: 'fresh-5678', mcp_servers: [] };
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Hello, Neo.' };
        return;
      }
    })();
    it.applyFlagSettings = async () => {};
    it.close = () => {};
    return it;
  };
}

function testAgent(P, how) {
  const key = `testLost_${P.key}`;
  state.set({ [key]: 'dead-1234', [`${key}Tokens`]: 1000 });
  const calls = [];
  const persona = { ...P, sessionKey: key, history: quietHistory, tools: () => ({}), prompt: () => '', pendingNote: null,
    knowledgeNotes: false, helperWatch: null, queryImpl: fakeQuery(calls, how) };
  return { agent: new WatsonAgent(() => {}, persona), calls, key };
}
const turn = (agent, text) => new Promise((resolve) => { agent.onceDone = (ok, why, said) => resolve({ ok, why, said }); agent.ask(text, 'routine'); });
const idle = async (agent) => { for (let i = 0; i < 100 && (agent.q || agent.busy); i++) await new Promise((r) => setTimeout(r, 5)); };

test('every persona has its own saved-session key', () => {
  const keys = Object.values(PERSONAS).map((p) => p.sessionKey);
  assert.equal(new Set(keys).size, keys.length, keys.join(', '));
});

for (const [name, P] of Object.entries(PERSONAS)) {
  for (const way of ['result', 'throw']) {
    test(`${name}: a lost conversation (${way === 'throw' ? 'the agent crashes' : 'an error result'}) is forgotten and the next turn starts fresh`, async () => {
      let mode = way;
      const { agent, calls, key } = testAgent(P, () => mode);
      try {
        assert.equal(agent.sessionId, 'dead-1234');
        const first = await turn(agent, 'are you there?');
        assert.equal(first.ok, false);
        assert.match(first.why, /No conversation found/); // the phone line's one retry keys off this
        assert.equal(calls[0].resume, 'dead-1234');
        assert.equal(agent.sessionId, null);
        assert.equal(state.get()[key], null);
        assert.equal(agent.onceDone, null);
        await idle(agent);
        mode = 'ok';
        const second = await turn(agent, 'are you there?');
        assert.equal(second.ok, true);
        assert.equal(second.said, 'Hello, Neo.');
        assert.equal(calls.at(-1).resume, undefined); // started fresh, not the dead one again
        assert.equal(state.get()[key], 'fresh-5678');
      } finally {
        agent.input?.close(); agent.q = null;
        state.set({ [key]: null, [`${key}Tokens`]: null });
      }
    });
  }
}
