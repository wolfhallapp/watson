import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasUsageReminder } from '../server/usage.js';

// The real 12/15 pair: the week's refill tagged at 22:00:00 and again at 22:00:01.
const list = [
  { id: '6520e902', tag: 'usage:seven_day:2026-12-15T22:00:00.000Z' },
  { id: '2d6e21f9', tag: 'usage:warn70:2026-12-15T22:00:00.000Z' },
  { id: 'e2f482e5' }, // a spoken reminder with no tag
];

test('a refill one second off is the same reminder, so it is not added twice', () => {
  assert.equal(hasUsageReminder(list, 'seven_day', new Date('2026-12-15T22:00:01.000Z')), true);
  assert.equal(hasUsageReminder(list, 'warn70', new Date('2026-12-15T21:59:59.000Z')), true);
});

test('next week, another kind, or an empty list still gets its reminder', () => {
  assert.equal(hasUsageReminder(list, 'seven_day', new Date('2026-12-22T22:00:00.000Z')), false);
  assert.equal(hasUsageReminder(list, 'five_hour', new Date('2026-12-15T22:00:00.000Z')), false);
  assert.equal(hasUsageReminder([], 'seven_day', new Date('2026-12-15T22:00:00.000Z')), false);
  assert.equal(hasUsageReminder(undefined, 'seven_day', new Date('2026-12-15T22:00:00.000Z')), false);
});

test('a refill that really moved (more than 10 minutes) is a new reminder', () => {
  assert.equal(hasUsageReminder(list, 'seven_day', new Date('2026-12-15T22:11:00.000Z')), false);
});
