// Kitchen TV: House Projects progress (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Read-only from Wolf Hall's
// GET /homestead and GET /homestead/:id/items: name, steps done of total and the next step; never any cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickProjects, projectsCard, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

const prog = (steps, stepsDone) => ({ materials: 3, have: 1, steps, stepsDone, matTotal: 412.5, matToGet: 300 });
const proj = (id, name, status, over = {}) => ({ id, name, status, who: ['Jake', 'Horace'], estimatedCost: 999, actualCost: 777, notes: '', progress: prog(4, 1), ...over });
const list = (...projects) => ({ projects, role: 'full' });
const step = (s, done, who = '') => ({ id: 's' + s, step: s, order: null, done, who, notes: '' });
const items = (...steps) => ({ ok: true, projectId: 'x', materials: [{ item: 'Plywood 4x8', cost: 45.99, haveIt: false }], steps });

test('pickProjects: open ones only (no Done, an Idea only with steps), In Progress first, at most 4, private names off', () => {
  const p = pickProjects(list(
    proj('a', 'Back fence', 'Planning'), proj('b', 'Kitchen floor', 'In Progress'), proj('c', 'Shed', 'Done'),
    proj('d', 'Chicken coop', 'Idea', { progress: prog(0, 0) }), proj('e', 'Garden beds', 'Idea'), proj('f', 'Pay off the trailer', 'In Progress'),
    proj('g', 'Porch', 'Sourcing'), proj('h', 'Gutters', 'Planning'), { id: '', name: 'No id', status: 'Planning' },
  ));
  assert.deepEqual(p.map((x) => x.id), ['b', 'g', 'a', 'h']);
  assert.deepEqual(pickProjects({ error: 'x' }), []);
  assert.deepEqual(pickProjects(list(proj('d', 'Idea only', 'Idea', { progress: null }))), []);
});

test('projectsCard: steps done of total and the first open step, never a cost; falls back to the list counts', () => {
  const picked = [proj('b', 'Kitchen floor', 'In Progress'), proj('g', 'Porch', 'Sourcing', { who: ['Jake', 'Somebody'] }), proj('a', 'Back fence', 'Planning', { progress: prog(0, 0) })];
  const c = projectsCard(picked, { b: items(step('Pull up old floor', true), step('Lay plywood (circular saw)', false, 'Jake'), step('Tile', false)) });
  assert.deepEqual(c.rows[0], { name: 'Kitchen floor', status: 'In Progress', done: 1, total: 3, next: 'Lay plywood (circular saw)', nextWho: 'Jake', who: ['Jake', 'Horace'] });
  assert.deepEqual(c.rows[1], { name: 'Porch', status: 'Sourcing', done: 1, total: 4, who: ['Jake'] }, 'no steps read: the list counts, no next step');
  assert.equal(c.rows[2].total, 0);
  assert.doesNotMatch(JSON.stringify(c), /999|777|412|300|45\.99|cost|Plywood 4x8|\$/i);
  const priv = projectsCard([proj('b', 'Kitchen floor', 'In Progress')], { b: items(step('Pay $40 for the saw', false), step('Cut', false)) });
  assert.equal(priv.rows[0].next, undefined, 'a money step is never shown');
  assert.equal(projectsCard([]), null);
  assert.equal(projectsCard([proj('x', 'Gift wrap station', 'Planning')]), null, 'a private project name: no card');
});

test('the card: after What we\'re out of, escaped, a progress bar, no money, can be switched off', () => {
  assert.equal(DEFAULT_ORDER.indexOf('projects'), DEFAULT_ORDER.indexOf('need') + 1);
  assert.ok(INFO_CARDS.some((c) => c.key === 'projects'));
  const s = { projects: projectsCard([proj('b', 'Kitchen <floor>', 'In Progress'), proj('a', 'Back fence', 'Planning', { progress: prog(0, 0) }), proj('z', 'Done one', 'In Progress', { progress: prog(2, 2) })],
    { b: items(step('Pull up old floor', true), step('Lay plywood', false, 'Jake')), z: items(step('A', true), step('B', true)) }) };
  const html = infoCards(s).find((c) => c.key === 'projects').html;
  assert.match(html, /<h2>House Projects<\/h2>/);
  assert.match(html, /<b>Kitchen &lt;floor&gt;<\/b> <span class="pstat">1 of 2 steps<\/span><progress class="pbar" max="2" value="1"><\/progress><div class="bsub">Next: Lay plywood \(Jake\)<\/div>/);
  assert.match(html, /<b>Back fence<\/b> <span class="pstat">Planning<\/span><\/li>/);
  assert.match(html, /All steps done!/);
  assert.doesNotMatch(html, /\$|cost|price|budget|style=/i);
  assert.equal(infoCards({ ...s, cardsOff: ['projects'] }).some((c) => c.key === 'projects'), false);
  assert.equal(applyInfoControls({ ...s }, ['projects']).projects, null);
  assert.equal(infoCards({}).some((c) => c.key === 'projects'), false);
  const o = cardOrder(DEFAULT_ORDER.filter((k) => k !== 'projects'));
  assert.equal(o.indexOf('projects'), o.indexOf('need') + 1, 'a saved order from before gets it right after the NEED list');
});

test('tvState: reads /homestead then each picked project\'s steps; a failed steps read keeps the counts; a failed list leaves it off', async () => {
  const asked = [];
  const get = async (p) => {
    asked.push(p);
    if (p === '/homestead') return { status: 200, body: JSON.stringify(list(proj('aa11', 'Kitchen floor', 'In Progress'), proj('bb22', 'Porch', 'Sourcing'))) };
    if (p === '/homestead/aa11/items') return { status: 200, body: JSON.stringify(items(step('Cut', true), step('Nail', false))) };
    if (p === '/homestead/bb22/items') return { status: 500, body: '{"error":"x"}' };
    return { status: 200, body: JSON.stringify({ ok: true }) };
  };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2026, 10, 4, 9), sources: false });
  assert.ok(asked.includes('/homestead') && asked.includes('/homestead/aa11/items'));
  assert.deepEqual(s.projects.rows.map((r) => [r.name, r.done, r.total, r.next || '']), [['Kitchen floor', 1, 2, 'Nail'], ['Porch', 1, 4, '']]);
  assert.doesNotMatch(JSON.stringify(s.projects), /999|777|412/);
});
