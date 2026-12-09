// The Budget Construct's "Plan runs to" month-ends come from the dates, not a fixed list (night shift 12/09: the list
// was Dec 2026-Mar 2027, so from April 2027 only "live plan" and "data ends" would have been left).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horizonMonthEnds, nextMonthDay } from '../public/budget-engine.js';

const live = (horizon, lastBill) => ({ today: horizon, horizon, events: [{ date: lastBill, amount: -10 }] });

test('same choices as the old list for this winter', () => {
  assert.deepEqual(horizonMonthEnds(live('2026-12-08', '2027-04-05')), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
});

test('keeps coming after the year turns (the old list ran out after March 2027)', () => {
  assert.deepEqual(horizonMonthEnds(live('2027-05-10', '2027-09-20')), ['2027-05-31', '2027-06-30', '2027-07-31', '2027-08-31']);
  assert.deepEqual(horizonMonthEnds(live('2027-11-15', '2028-03-01')), ['2027-11-30', '2027-12-31', '2028-01-31', '2028-02-29']);
});

test('stops where the data ends and skips the horizon itself', () => {
  assert.deepEqual(horizonMonthEnds(live('2027-01-31', '2027-03-15')), ['2027-02-28']);
  assert.deepEqual(horizonMonthEnds(live('2027-01-10', '2027-01-20')), []);
  assert.deepEqual(horizonMonthEnds(live('2026-12-08', '2026-12-31')), ['2026-12-31']);
});

test('max and bad input', () => {
  assert.equal(horizonMonthEnds(live('2027-01-01', '2028-12-31'), 2).length, 2);
  assert.deepEqual(horizonMonthEnds({ events: [] }), []);
  assert.deepEqual(horizonMonthEnds({ horizon: 'soon', events: [] }), []);
});

test('the Tax refund quick idea lands on the next Feb 15, never in the past', () => {
  assert.equal(nextMonthDay('2026-12-08', '02-15'), '2027-02-15'); // same as the old fixed date tonight
  assert.equal(nextMonthDay('2027-02-14', '02-15'), '2027-02-15');
  assert.equal(nextMonthDay('2027-02-15', '02-15'), '2028-02-15');
  assert.equal(nextMonthDay('2027-06-01', '02-15'), '2028-02-15');
});
