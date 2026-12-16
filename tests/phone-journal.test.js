// 12/15 Night Shift: a phone talk with Morpheus lands in his journal like a talk at the PC.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.MORPHEUS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-')); // never the real ~/.oracle-private
const { horaceAsk, answerHorace, journalPhoneTalk, PHONE_TALK_MS } = await import('../server/line.js');
const { morpheusJournal, journalEntries } = await import('../server/morpheus.js');

function fakeJournal({ entries = [], lastAt = 0 } = {}) {
  const j = { entries: [...entries], at: lastAt, added: [], appended: [] };
  j.count = () => j.entries.length;
  j.last = () => j.entries.at(-1) || '';
  j.lastAt = () => j.at;
  j.add = (e) => { j.added.push(e); j.entries.push(`## now · #${e.tags.join(' #')}\n${e.entry}`); };
  j.append = (t) => { j.appended.push(t); };
  return j;
}
const NOW = Date.parse('2026-12-15T15:00:00Z');

test('Morpheus is asked to journal a phone talk; the others are not', () => {
  assert.match(horaceAsk({ agent: 'morpheus', question: 'rough day' }), /journal_add \(tag phone\)/);
  assert.doesNotMatch(horaceAsk({ agent: 'oracle', question: 'hi' }), /journal_add/);
  assert.doesNotMatch(horaceAsk({ agent: 'trinity', question: 'hi' }), /journal_add/);
});

test('an unjournaled phone turn is saved by code, tagged phone and auto', () => {
  const j = fakeJournal({ entries: ['## old entry'], lastAt: NOW - 3 * 3600e3 });
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'I feel stuck' }, 'I hear you, **Neo**.', j, { before: 1, now: NOW }), 'added');
  assert.deepEqual(j.added[0].tags, ['phone', 'auto']);
  assert.match(j.added[0].entry, /He said: I feel stuck\nI said: I hear you, Neo\./);
});

test('nothing is added when Morpheus journaled the turn himself', () => {
  const j = fakeJournal({ entries: ['## a', '## his own'], lastAt: NOW });
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'q' }, 'a', j, { before: 1, now: NOW }), null);
  assert.equal(j.added.length + j.appended.length, 0);
});

test('the next turn of an auto-saved talk goes under the same entry', () => {
  const j = fakeJournal({ entries: ['## Mon · #phone #auto\nA talk'], lastAt: NOW - 5 * 60000 });
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'and then' }, 'Go on.', j, { before: 1, now: NOW }), 'appended');
  assert.match(j.appended[0], /He said: and then\nI said: Go on\./);
});

test('a turn right after his own recent entry is left to him; an old one is not', () => {
  const recent = fakeJournal({ entries: ['## Mon · #phone\nhis words'], lastAt: NOW - 5 * 60000 });
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'q' }, 'a', recent, { before: 1, now: NOW }), null);
  const old = fakeJournal({ entries: ['## Mon · #phone\nhis words'], lastAt: NOW - PHONE_TALK_MS - 1 });
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'q' }, 'a', old, { before: 1, now: NOW }), 'added');
});

test('only Morpheus, only with an answer, only with a journal', () => {
  const j = fakeJournal();
  assert.equal(journalPhoneTalk({ agent: 'oracle', question: 'q' }, 'a', j, { before: 0, now: NOW }), null);
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'q' }, '  ', j, { before: 0, now: NOW }), null);
  assert.equal(journalPhoneTalk({ agent: 'morpheus', question: 'q' }, 'a', null, { before: 0, now: NOW }), null);
  assert.equal(j.added.length, 0);
});

test('answerHorace journals a Morpheus phone answer, and a journal failure never fails his answer', async () => {
  const j = fakeJournal();
  const live = async (_a, _p, { onPart }) => { onPart('I hear you.'); return 'I hear you.'; };
  const out = await answerHorace({ id: 'aaaaaaaa21', agent: 'morpheus', question: 'long day' }, { agents: { morpheus: {} }, live, clip: null, log: {}, journal: j });
  assert.equal(out, 'I hear you.');
  assert.equal(j.added.length, 1);
  const broken = { ...fakeJournal(), count: () => 0, lastAt: () => { throw new Error('disk'); } };
  const warned = [];
  const out2 = await answerHorace({ id: 'aaaaaaaa22', agent: 'morpheus', question: 'x' }, { agents: { morpheus: {} }, live, clip: null, log: { warn: (m) => warned.push(m) }, journal: broken });
  assert.equal(out2, 'I hear you.');
  assert.match(warned[0], /didn't reach his journal/);
});

test('the real journal writer: an auto entry, then a follow-up under it', () => {
  journalPhoneTalk({ agent: 'morpheus', question: 'first' }, 'One.', morpheusJournal, { before: 0, now: Date.now() });
  // "a minute later", measured from the file's own save time (the journal's lastAt is the file's mtime, which a faked
  // test clock doesn't move; 12/16 clock-ahead sweep: Date.now() here made this fail under any shifted clock)
  journalPhoneTalk({ agent: 'morpheus', question: 'second' }, 'Two.', morpheusJournal, { before: 1, now: morpheusJournal.lastAt() + 60000 });
  const e = journalEntries();
  assert.equal(e.length, 1);
  assert.match(e[0], /#phone #auto/);
  assert.match(e[0], /He said: first\nI said: One\.[\s\S]*He said: second\nI said: Two\./);
});
