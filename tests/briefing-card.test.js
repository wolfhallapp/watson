// The morning briefing as a picture card (12/12, notepad item 16): weather, Spend Today, bill chips, calendar timeline,
// casino and reminders from the saved briefing text only; plain text when there is nothing to draw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBriefing, parseBills, parseWeather, parseCalendar, briefingCardHtml, briefingCardDoc, splitLine } from '../public/briefing-card.js';

const SAMPLE = [
  '💵 Bills and Pool: Pool is $1,667.98. Overdue: Paramount $15.14 (5 days) and Water $55 (2 days). Allstate $156.52 is due today, Audible $16.18 tomorrow. Debt Consolidation $1,945 comes out of the Pool on the 15th, after your 12/14 check. Then Katana\'s gifts $130 and Taylor\'s ChatGPT $108.25 on the 16th, Bluebonnet $225 on the 18th.',
  '📅 Calendar: Today 10 AM to noon, Calendar Planning Meeting at the building. Tomorrow 9:30 AM worship; 6 PM budget meeting.',
  '☀️ Weather at the house (National Weather Service): Today high 78, sunny, 0% rain. Tonight low 51. Sunday high 60, 35% rain. No alerts.',
  '💰 Spend today: $42.50 left across the weekly buckets.',
  '🎰 Casino: 3 sites ready to collect.',
  '⏰ Reminders: 5 PM move the laundry.',
  '🔴 Red pill: 224 night branches waiting on you.',
  '📖 Isaiah 40:31 (ESV): But they who wait for the LORD shall renew their strength.',
].join('\n');

test('briefing card: weather, spend, bills, calendar, casino, reminders and the rest', () => {
  const c = parseBriefing(SAMPLE);
  assert.equal(c.weather.temp, 78);
  assert.equal(c.weather.low, 51);
  assert.equal(c.weather.icon, 'sun');
  assert.equal(c.spend.amount, '42.50');
  assert.equal(c.bills.pool, '1,667.98');
  assert.deepEqual(c.bills.chips.map((b) => [b.name, b.amount, b.when, b.overdue]), [
    ['Paramount', '15.14', '5 days late', true],
    ['Water', '55', '2 days late', true],
    ['Allstate', '156.52', 'today', false],
    ['Audible', '16.18', 'tomorrow', false],
    ['Debt Consolidation', '1,945', 'the 15th', false],
    ["Katana's gifts", '130', 'the 16th', false],
    ["Taylor's ChatGPT", '108.25', 'the 16th', false],
    ['Bluebonnet', '225', 'the 18th', false],
  ]);
  assert.deepEqual(c.calendar.map((e) => e.when), ['Today 10 AM to noon', 'Tomorrow 9:30 AM', '6 PM']);
  assert.equal(c.calendar[0].text, 'Calendar Planning Meeting at the building');
  assert.match(c.casino.text, /3 sites/);
  assert.match(c.reminders.text, /laundry/);
  assert.deepEqual(c.rows.map((r) => r.label), ['Red pill']);
  assert.equal(c.signOff.length, 1);

  const html = briefingCardHtml(SAMPLE, { day: 'Saturday, December 12' });
  assert.match(html, /class="bc-temp">78°/);
  assert.match(html, /Spend today<\/h6><b>\$42\.50<\/b>/);
  assert.match(html, /bc-chip late">Paramount <b>\$15\.14<\/b>/);
  assert.match(html, /<ol class="bc-tl"><li><b>Today 10 AM to noon<\/b>/);
  assert.match(html, /🎰 Casino/);
  assert.match(html, /⏰ Reminders/);
  assert.doesNotMatch(html, /style=|<script/i); // her page's policy blocks inline styles; never a script
});

test('briefing card: weather words pick the icon; no Spend Today line shows the Pool instead', () => {
  assert.equal(parseWeather('Today high 61, showers likely, 70% rain.').icon, 'rain');
  assert.equal(parseWeather('Today high 55, thunderstorms.').icon, 'storm');
  assert.equal(parseWeather('Today high 50, mostly cloudy.').icon, 'cloud');
  assert.equal(parseWeather('No forecast').temp, null);
  const html = briefingCardHtml('💵 Bills: Pool is $900. Water $55 due today.');
  assert.match(html, /The Pool<\/h6><b>\$900<\/b>/);
  assert.match(html, /bc-top one/);
  assert.doesNotMatch(html, /Spend today/);
});

test('briefing card: safe and falls back', () => {
  assert.equal(parseBriefing(''), null);
  assert.equal(briefingCardHtml(null), '');
  assert.equal(briefingCardDoc(''), '');
  const evil = briefingCardHtml('📧 Email: <img src=x onerror=alert(1)> "hi"');
  assert.doesNotMatch(evil, /<img/);
  assert.match(evil, /&lt;img/);
  // a briefing with no bills, weather or calendar still renders as rows
  assert.match(briefingCardHtml('A plain line with no label.'), /bc-row/);
  assert.deepEqual(splitLine('no label here'), { emoji: '', label: '', text: 'no label here' });
  assert.deepEqual(parseBills('Nothing due.'), { pool: null, chips: [] });
  assert.deepEqual(parseCalendar(''), []);
});

test('briefing card: the desk page carries its own styles and nothing from outside', () => {
  const css = fs.readFileSync(new URL('../public/briefing-card.css', import.meta.url), 'utf8');
  const doc = briefingCardDoc(SAMPLE, { css, day: 'Today' });
  assert.match(doc, /^<!doctype html>/);
  assert.match(doc, /<style>[^]*\.bc-chip/);
  assert.doesNotMatch(doc, /<script|https?:\/\/|<link/i);
  assert.equal(briefingCardDoc(SAMPLE, { css: '</style><script>x</script>' }).includes('</style><script>'), false);
});
