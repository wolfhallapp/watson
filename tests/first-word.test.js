// First word fast (Night Shift 12/14): a reply that opens with a tool call gets a quick spoken line at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstWord, QUICK_ACKS } from '../server/agent.js';

const start = (type) => ({ type: 'content_block_start', content_block: { type } });
const clock = () => { let t = 1000; const now = () => t; now.add = (ms) => { t += ms; }; return now; };

test('a turn that opens with a tool call gets one quick line, and only one', () => {
  const now = clock();
  const f = firstWord(now);
  f.asked();
  now.add(300);
  assert.equal(f.event(start('thinking')), null); // thinking first: still waiting
  now.add(2000);
  assert.equal(f.event(start('tool_use')), QUICK_ACKS[0]);
  assert.equal(f.event(start('tool_use')), null); // the second tool stays quiet
  assert.equal(f.event(start('text')), null);
  now.add(5000);
  const t = f.finished();
  assert.equal(t.ackMs, 2300);
  assert.equal(t.toolFirst, true);
  assert.equal(t.doneMs, 7300);
});

test('a turn that speaks first gets no quick line, even if tools follow', () => {
  const now = clock();
  const f = firstWord(now);
  f.asked();
  now.add(1500);
  assert.equal(f.event(start('text')), null);
  assert.equal(f.event(start('tool_use')), null);
  const t = f.finished();
  assert.equal(t.textMs, 1500);
  assert.equal(t.toolFirst, undefined);
});

test('no message from Horace (a watchdog note, a routine): no quick line and no timing', () => {
  const f = firstWord(clock());
  assert.equal(f.event(start('tool_use')), null);
  assert.equal(f.finished(), null);
});

test('a message queued during a turn gets its own quick line after the result; lines rotate', () => {
  const f = firstWord(clock());
  f.asked();
  f.asked(); // spoken while she was busy
  assert.equal(f.event(start('tool_use')), QUICK_ACKS[0]);
  assert.ok(f.finished());
  assert.equal(f.event(start('tool_use')), QUICK_ACKS[1]);
  assert.ok(f.finished());
  assert.equal(f.event(start('tool_use')), null); // nothing left waiting
});

test('reset clears anything waiting; partial stream events are ignored', () => {
  const f = firstWord(clock());
  f.asked();
  assert.equal(f.event({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } }), null);
  assert.equal(f.event(undefined), null);
  f.reset();
  assert.equal(f.event(start('tool_use')), null);
  assert.equal(f.finished(), null);
});
