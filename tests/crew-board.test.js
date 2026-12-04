// The full Crew Board on her page (12/3/2026): replaying crew\board-outbox.jsonl, keeping private things out, and
// the read-only route's auth. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replayOutbox, groupCards, readBoard, handleCrewBoard } from '../server/crew-board.js';

const L = (at, op, id, value) => JSON.stringify({ at, op, path: `cards/${id}`, value });
const card = (over = {}) => ({ kind: 'running', title: 'A card', owner: 'Mifune', status: 'open', ask: 'Do the thing', builtOn: 'nothing live', sources: [{ label: 'Recipe', url: '/mnt/c/x.md' }], result: '', ...over });

test('replay: write then update merges in order; a later write replaces the card', () => {
  const text = [
    L('2026-12-04T01:00:00Z', 'write', 'a', card({ title: 'First', updated: '2026-12-04T01:00:00Z' })),
    L('2026-12-04T01:05:00Z', 'update', 'a', { status: 'done', result: 'Took out 20 meatballs', updated: '2026-12-04T01:05:00Z' }),
    L('2026-12-04T02:00:00Z', 'add', 'b', card({ title: 'Second', owner: 'Ghost', status: 'running' })),
    L('2026-12-04T02:10:00Z', 'write', 'b', card({ title: 'Second, rewritten', owner: 'Ghost', status: 'held' })),
  ].join('\n');
  const { cards, bad, orphans } = replayOutbox(text);
  assert.equal(bad, 0); assert.equal(orphans, 0);
  const a = cards.find((c) => c.id === 'a');
  assert.equal(a.status, 'done'); assert.equal(a.result, 'Took out 20 meatballs'); assert.equal(a.title, 'First'); assert.equal(a.ask, 'Do the thing');
  assert.equal(a.created, '2026-12-04T01:00:00Z'); assert.equal(a.updated, '2026-12-04T01:05:00Z');
  const b = cards.find((c) => c.id === 'b');
  assert.equal(b.title, 'Second, rewritten'); assert.equal(b.status, 'held'); assert.equal(b.updated, '2026-12-04T02:10:00Z');
  assert.deepEqual(b.sources, [{ label: 'Recipe', url: '/mnt/c/x.md' }]);
});

test('replay: bad lines are skipped and counted; updates for unknown cards are counted apart', () => {
  const text = [
    'not json at all',
    '{"at":"2026-12-04T01:00:00Z","op":"write","path":"cards/a","value":{"title":"Half a line"',
    JSON.stringify({ at: '2026-12-04T01:00:00Z', op: 'write', path: 'state/live', value: { v: 1 } }), // not a card
    JSON.stringify({ at: '2026-12-04T01:00:00Z', op: 'write', path: 'cards/x' }), // no value
    JSON.stringify({ at: '2026-12-04T01:00:00Z', op: 'frobnicate', path: 'cards/y', value: {} }), // unknown op
    '',
    L('2026-12-04T01:00:00Z', 'write', 'ok', card()),
    L('2026-12-04T01:01:00Z', 'update', 'ghosts-own', { status: 'done' }),
  ].join('\n');
  const r = replayOutbox(text);
  assert.equal(r.bad, 5);
  assert.equal(r.orphans, 1);
  assert.deepEqual(r.cards.map((c) => c.id), ['ok']);
  assert.deepEqual(replayOutbox(''), { cards: [], bad: 0, orphans: 0 });
});

test('replay: newest first by the latest update, not by when the card was made', () => {
  const text = [
    L('2026-12-04T01:00:00Z', 'write', 'old', card({ updated: '2026-12-04T01:00:00Z' })),
    L('2026-12-04T02:00:00Z', 'write', 'mid', card({ updated: '2026-12-04T02:00:00Z' })),
    L('2026-12-04T03:00:00Z', 'write', 'new', card({ updated: '2026-12-04T03:00:00Z' })),
    L('2026-12-04T04:00:00Z', 'update', 'old', { status: 'done', updated: '2026-12-04T04:00:00Z' }),
  ].join('\n');
  assert.deepEqual(replayOutbox(text).cards.map((c) => c.id), ['old', 'new', 'mid']);
});

test('needs Horace: kind "waiting" or needsHorace true, and only while not done', () => {
  const text = [
    L('2026-12-04T00:01:00Z', 'write', 'w', card({ kind: 'waiting', status: 'open', updated: '2026-12-04T05:00:00Z' })),
    L('2026-12-04T00:02:00Z', 'write', 'n', card({ kind: 'money', needsHorace: true, updated: '2026-12-04T04:00:00Z' })),
    L('2026-12-04T00:03:00Z', 'write', 'f', card({ kind: 'waiting', needsHorace: false, updated: '2026-12-04T03:00:00Z' })),
    L('2026-12-04T00:04:00Z', 'write', 'd', card({ kind: 'waiting', status: 'done', updated: '2026-12-04T02:00:00Z' })),
  ].join('\n');
  const by = Object.fromEntries(replayOutbox(text).cards.map((c) => [c.id, c]));
  assert.equal(by.w.waiting, true); assert.equal(by.n.waiting, true);
  assert.equal(by.f.waiting, false);
  assert.equal(by.d.needsHorace, true); assert.equal(by.d.waiting, false);
});

test('grouping: waiting on Horace / open / done, each by owner, newest first inside', () => {
  const text = [
    L('2026-12-04T00:01:00Z', 'write', 'k1', card({ owner: 'Keymaster', kind: 'waiting', updated: '2026-12-04T06:00:00Z' })),
    L('2026-12-04T00:02:00Z', 'write', 'n1', card({ owner: 'Neo', kind: 'waiting', updated: '2026-12-04T05:00:00Z' })),
    L('2026-12-04T00:03:00Z', 'write', 'm1', card({ owner: 'Mifune', status: 'done', updated: '2026-12-04T04:00:00Z' })),
    L('2026-12-04T00:04:00Z', 'write', 'm2', card({ owner: 'Mifune', status: 'done', updated: '2026-12-04T03:00:00Z' })),
    L('2026-12-04T00:05:00Z', 'write', 'g1', card({ owner: 'Ghost', status: 'running', updated: '2026-12-04T02:00:00Z' })),
    L('2026-12-04T00:06:00Z', 'write', 'm3', card({ owner: 'Mifune', status: 'watching', updated: '2026-12-04T07:00:00Z' })),
  ].join('\n');
  const g = groupCards(replayOutbox(text).cards);
  const flat = (gs) => gs.map((x) => [x.owner, x.cards.map((c) => c.id)]);
  assert.deepEqual(flat(g.waiting), [['Keymaster', ['k1']], ['Neo', ['n1']]]);
  assert.deepEqual(flat(g.open), [['Mifune', ['m3']], ['Ghost', ['g1']]]);
  assert.deepEqual(flat(g.done), [['Mifune', ['m1', 'm2']]]);
});

test('private things never come back: a field the NEVER_WRITE lint refuses is hidden, a private title hides the card', () => {
  const text = [
    L('2026-12-04T00:01:00Z', 'write', 'c1', card({ result: "It needs Horace's PIN, which I can't enter", updated: '2026-12-04T03:00:00Z' })),
    L('2026-12-04T00:02:00Z', 'write', 'c2', card({ title: 'Botanical order', ask: 'Something about Botanical', sources: [{ label: 'x', url: 'y' }], updated: '2026-12-04T02:00:00Z' })),
    L('2026-12-04T00:03:00Z', 'write', 'c3', card({ numbers: 'card 4111 1111 1111 1111', sources: [{ label: 'Statement', url: 'acct 4111111111111111' }, { label: 'Fine', url: 'https://example.com' }], updated: '2026-12-04T01:00:00Z' })),
  ].join('\n');
  const by = Object.fromEntries(replayOutbox(text).cards.map((c) => [c.id, c]));
  assert.equal(by.c1.result, ''); assert.equal(by.c1.title, 'A card'); assert.equal(by.c1.ask, 'Do the thing');
  assert.deepEqual(by.c1.hidden, ['result']);
  assert.deepEqual(by.c3.hidden, ['numbers', 'source']);
  assert.match(by.c2.title, /^Hidden card/); assert.equal(by.c2.ask, ''); assert.deepEqual(by.c2.sources, []);
  assert.equal(by.c3.numbers, '');
  assert.deepEqual(by.c3.sources, [{ label: 'Fine', url: 'https://example.com' }]);
  const all = JSON.stringify(replayOutbox(text).cards);
  assert.doesNotMatch(all, /botanical|4111|\bPIN\b/i);
});

test('readBoard: a missing outbox is an empty board; a real file gives a stamp that changes with it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crewboard-'));
  assert.deepEqual(readBoard(dir).cards, []);
  assert.equal(readBoard(dir).missing, true);
  const f = path.join(dir, 'board-outbox.jsonl');
  fs.writeFileSync(f, L('2026-12-04T01:00:00Z', 'write', 'a', card()) + '\n');
  const one = readBoard(dir);
  assert.equal(one.cards.length, 1);
  fs.appendFileSync(f, L('2026-12-04T01:01:00Z', 'update', 'a', { status: 'done' }) + '\n');
  const two = readBoard(dir);
  assert.notEqual(two.stamp, one.stamp);
  assert.equal(two.cards[0].status, 'done');
});

// ── The route ──
function call({ auth = true, method = 'GET', qs = '', dir }) {
  let out = null;
  const res = {};
  const json = (r, code, body) => { out = { code, body }; };
  handleCrewBoard({ method, headers: {} }, res, new URL(`http://x/crew/board${qs}`), { authOk: () => auth, json, crewDir: dir });
  return out;
}

test('route: a bad token gets 401 and no cards; it is read-only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crewboard-'));
  fs.writeFileSync(path.join(dir, 'board-outbox.jsonl'), L('2026-12-04T01:00:00Z', 'write', 'a', card({ kind: 'waiting' })) + '\n');
  const denied = call({ auth: false, dir });
  assert.equal(denied.code, 401); assert.equal(denied.body.cards, undefined);
  assert.equal(call({ method: 'POST', dir }).code, 405);
  const before = fs.readFileSync(path.join(dir, 'board-outbox.jsonl'), 'utf8');
  const ok = call({ dir });
  assert.equal(ok.code, 200);
  assert.equal(ok.body.total, 1); assert.equal(ok.body.needsHorace, 1); assert.equal(ok.body.bad, 0);
  assert.equal(ok.body.groups.waiting[0].owner, 'Mifune');
  assert.equal(fs.readFileSync(path.join(dir, 'board-outbox.jsonl'), 'utf8'), before);
  // ?since=<stamp> answers "same" when nothing changed, the full board when it did
  assert.deepEqual(call({ dir, qs: `?since=${ok.body.stamp}` }).body, { same: true, stamp: ok.body.stamp });
  assert.equal(call({ dir, qs: '?since=old' }).body.total, 1);
});

test('route: the real auth check guards it (wired in server/index.js)', () => {
  const src = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf("url.pathname === '/crew/board'"), src.indexOf("url.pathname === '/crew/board'") + 600);
  assert.match(block, /lockedOut\(ip\)/);
  assert.match(block, /tokenOk\(/);
  assert.match(block, /noteFailure\(/);
  assert.match(block, /handleCrewBoard\(/);
});
