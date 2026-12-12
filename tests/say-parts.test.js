// Sentence-at-a-time speech (12/12): the stream is cut into finished sentences, and the final say speaks only the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sayParts } from '../server/agent.js';

const start = (type = 'text') => ({ type: 'content_block_start', content_block: { type } });
const delta = (text) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } });
const stop = { type: 'content_block_stop' };

test('finished sentences come out as they are written; the last one waits for the final say', () => {
  const p = sayParts();
  const out = [];
  const feed = (ev) => out.push(...p.event(ev));
  feed(start());
  for (const d of ['Done, ', 'Neo. The voice', ' is three times faster', ' now! Want the ', 'next one?']) feed(delta(d));
  feed(stop);
  assert.deepEqual(out, ['Done, Neo.', 'The voice is three times faster now!']);
  const text = 'Done, Neo. The voice is three times faster now! Want the next one?';
  const spoken = p.done(text);
  assert.equal(text.slice(spoken).trim(), 'Want the next one?');
});

test('nothing streamed: done returns 0 and the whole text is spoken as before', () => {
  const p = sayParts();
  p.event(start()); p.event(delta('Short answer')); p.event(stop);
  assert.equal(p.done('Short answer'), 0);
  assert.equal(p.done('Some other text'), 0);
});

test('a code fence stops streaming for that block; tool blocks and decimals are ignored', () => {
  const p = sayParts();
  const out = [];
  out.push(...p.event(start('tool_use')), ...p.event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"a". ' } }));
  out.push(...p.event(start()), ...p.event(delta('It took 3.5 seconds. Here:\n```js\nx. y. z.\n```\nDone. ')));
  assert.deepEqual(out, []);
  const p2 = sayParts();
  assert.deepEqual([...p2.event(start()), ...p2.event(delta('It took 3.5 seconds. More'))], ['It took 3.5 seconds.']);
});

test('two text blocks in one reply each map to their own final say', () => {
  const p = sayParts();
  p.event(start()); p.event(delta('First one. Tail')); p.event(stop);
  p.event(start('tool_use')); p.event(stop);
  p.event(start()); p.event(delta('Second. Rest')); p.event(stop);
  assert.equal('First one. Tail'.slice(p.done('First one. Tail')), ' Tail');
  assert.equal('Second. Rest'.slice(p.done('Second. Rest')), ' Rest');
});
