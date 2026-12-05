// Sati's queue (12/5): cards, the render's own progress, her notes, and the suggestions, from temp folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { satiQueue, SATI_STATUS_ASK } from '../server/tv-sati.js';

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sati-'));
  const crew = path.join(root, 'crew'), work = path.join(root, 'work'), drafts = path.join(root, 'drafts');
  for (const d of [path.join(crew, 'sati', 'inbox'), path.join(crew, 'sati', 'status'), path.join(crew, 'tank'), work, drafts]) fs.mkdirSync(d, { recursive: true });
  const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
  return { root, crew, work, drafts, w };
}
const card = (id, at, title, extra = {}) => ({ id, at, title, ask: extra.ask || 'Make it.', sources: extra.sources || [], card: { result: '' } });

test('a card nobody has picked up waits at 5%, and the suggestion says to open her session', () => {
  const { crew, work, drafts, w } = setup();
  w(path.join(crew, 'sati', 'inbox', 'o-1.json'), card('o-1', '2026-12-05T01:00:00Z', 'TV commercial: Pie Day'));
  const q = satiQueue({ crewDir: crew, workDir: work, draftsDir: drafts, now: new Date('2026-12-05T14:00:00Z') });
  assert.equal(q.cards[0].stage, 'waiting'); assert.equal(q.cards[0].pct, 5);
  assert.match(q.suggestions[0].text, /1 card waiting, the oldest for 13 h.*Kitchen TV/);
  assert.equal(q.suggestions[0].act, 'copy');
  assert.ok(q.gpu.free);
});

test('a render that carries the draft id fills the bar from its own progress, with time left', () => {
  const { crew, work, drafts, w } = setup();
  w(path.join(crew, 'sati', 'inbox', 'o-2.json'), card('o-2', '2026-12-05T14:00:00Z', 'TV skit: Pie Day', { sources: [{ url: `${drafts}/tvd-20261205-abc123.json` }] }));
  w(path.join(drafts, 'tvd-20261205-abc123.json'), { title: 'Pie Day' });
  w(path.join(work, 'pie-day-v2', 'progress.json'), { name: 'pie-day-v2', draft: 'tvd-20261205-abc123', label: 'Painting shot 2 of 3', done: 10, total: 20, pct: 50,
    started: '2026-12-05T14:10:00Z', at: '2026-12-05T14:20:00Z' });
  w(path.join(crew, 'sati', 'status', 'o-2.json'), { status: 'working', note: 'Doing the stills first.', suggestions: ['More pie'], render: 'pie-day-v2' });
  const q = satiQueue({ crewDir: crew, workDir: work, draftsDir: drafts, now: new Date('2026-12-05T14:21:00Z') });
  const c = q.cards[0];
  assert.equal(c.stage, 'working'); assert.equal(c.pct, Math.round(12 + 0.83 * 50)); assert.equal(c.label, 'Painting shot 2 of 3');
  assert.equal(c.eta, '2026-12-05T14:30:00.000Z');
  assert.equal(c.her.note, 'Doing the stills first.'); assert.deepEqual(c.her.suggestions, ['More pie']);
});

test('a finished render waiting in the library is ready for his OK; a stalled or stopped one says so', () => {
  const { crew, work, drafts, w } = setup();
  w(path.join(crew, 'sati', 'inbox', 'o-3.json'), card('o-3', '2026-12-05T10:00:00Z', 'Remake: Pie Day', { sources: [{ url: '/x/specs/pie-day.json' }], ask: 'Horace scored it (Motion 1/5).' }));
  w(path.join(work, 'pie-day', 'progress.json'), { name: 'pie-day', label: 'Ready for your OK', done: 20, total: 20, pct: 100, finished: true, started: '2026-12-05T11:00:00Z', at: '2026-12-05T11:30:00Z' });
  w(path.join(crew, 'sati', 'inbox', 'o-4.json'), card('o-4', '2026-12-05T10:00:00Z', 'TV commercial: Taco Night', { sources: [{ url: '/x/specs/taco-night.json' }] }));
  w(path.join(work, 'taco-night', 'progress.json'), { name: 'taco-night', label: 'Animating key shot 1 (the slow part)', done: 4, total: 20, pct: 20, started: '2026-12-05T11:00:00Z', at: '2026-12-05T11:05:00Z' });
  w(path.join(crew, 'tank', 'turn.json'), { who: 'Sati', job: 'render', expires: '2026-12-05T13:00:00Z' });
  const q = satiQueue({ crewDir: crew, workDir: work, draftsDir: drafts, library: [{ name: 'pie-day', pending: true, on: false }], now: new Date('2026-12-05T12:00:00Z') });
  const pie = q.cards.find((c) => c.id === 'o-3'), taco = q.cards.find((c) => c.id === 'o-4');
  assert.equal(pie.stage, 'ready'); assert.equal(pie.pct, 100);
  assert.equal(taco.stage, 'stalled');
  assert.equal(q.gpu.free, false);
  const all = q.suggestions.map((s) => s.text).join('\n');
  assert.match(all, /graphics card is busy \(Sati: render\)/);
  assert.match(all, /Taco Night" hasn't moved/);
  assert.match(all, /1 cut is ready/);
});

test('a make and a remake of the same title are flagged for one pass; weak motion suggests stills', () => {
  const { crew, work, drafts, w } = setup();
  w(path.join(crew, 'sati', 'inbox', 'o-5.json'), card('o-5', '2026-12-05T01:00:00Z', 'Remake: BOOKWORM DELUXE', { ask: 'Scored (Timing 5/5, Motion 1/5, Picture 1/5).' }));
  w(path.join(crew, 'sati', 'inbox', 'o-6.json'), card('o-6', '2026-12-05T02:00:00Z', 'TV commercial: BOOKWORM DELUXE'));
  const q = satiQueue({ crewDir: crew, workDir: work, draftsDir: drafts, now: new Date('2026-12-05T03:00:00Z') });
  const all = q.suggestions.map((s) => s.text).join('\n');
  assert.match(all, /"BOOKWORM DELUXE" has 2 cards/);
  assert.match(all, /scored Motion 1\/5/);
});

test('the status ask names her status file and the progress bar', () => {
  assert.match(SATI_STATUS_ASK, /crew\\sati\\status\\<this card's id>\.json/);
  assert.match(SATI_STATUS_ASK, /"suggestions"/);
});
