// Night Shift 12/17: one-off game days (the Sooners' Citrus Bowl, Sat 1/2/2027) join the TV countdowns only in the
// 3 weeks before, and drop off the day after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countdowns, ONE_OFF_DAYS, GAME_DAY_LEAD, PRIVATE_LINE } from '../server/tv.js';

const bowl = (now) => countdowns(now, 10).find((c) => /Sooners/.test(c.name));

test('the bowl game is not on the TV a month out', () => {
  assert.equal(bowl(new Date(2026, 11, 1, 9)), undefined);
});
test('it shows 21 days before, with the right date and count', () => {
  const b = bowl(new Date(2026, 11, 12, 9));
  assert.ok(b); assert.equal(b.days, GAME_DAY_LEAD); assert.equal(b.date, '2027-01-02'); assert.equal(b.icon, '🏈');
});
test('after Christmas it sits right behind New Year\'s Day', () => {
  const c = countdowns(new Date(2026, 11, 26, 20));
  assert.equal(c[0].name, 'New Year\'s Day'); assert.equal(c[0].days, 6);
  assert.match(c[1].name, /Sooners/); assert.equal(c[1].days, 7);
});
test('game day reads 0 (the deck shows 🎉) and it is gone the next day', () => {
  assert.equal(bowl(new Date(2027, 0, 2, 8)).days, 0);
  assert.equal(bowl(new Date(2027, 0, 3, 8)), undefined);
});
test('one-off names are family-safe for the shared screen', () => {
  for (const o of ONE_OFF_DAYS) { assert.doesNotMatch(o.name, PRIVATE_LINE); assert.match(o.date, /^\d{4}-\d{2}-\d{2}$/); }
});
test('Thanksgiving 2026 check still holds (no one-off in the way)', () => {
  const c = countdowns(new Date(2026, 10, 23, 20));
  assert.equal(c[0].name, 'Thanksgiving'); assert.equal(c[1].name, 'Christmas');
});
