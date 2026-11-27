// The kitchen TV's forecast card (Night Shift 11/27): when Wolf Hall v534 says only the NWS alerts missed
// (alertsOk:false), the card says the alerts didn't load instead of showing no warnings. Its own file, so the
// TV's weather cache starts empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tvState, forecastCard } from '../server/tv.js';
import { houseWeather } from '../server/weather.js';

const P = [{ name: 'Tonight', temperature: 41, shortForecast: 'Clear', isDaytime: false, startTime: '2026-11-27T18:00:00-06:00' },
  { name: 'Friday', temperature: 60, shortForecast: 'Sunny', isDaytime: true, startTime: '2026-11-28T06:00:00-06:00' }];

test('forecastCard flags a missed alerts call only when there are no alerts to show', () => {
  assert.equal(forecastCard(P, [], 6, false).alertsMissed, true);
  assert.equal(forecastCard(P, []).alertsMissed, false); // an older worker: no alertsOk
  assert.equal(forecastCard(P, [], 6, true).alertsMissed, false);
  assert.equal(forecastCard(P, [], 6, undefined).alertsMissed, false);
  const both = forecastCard(P, [{ event: 'Freeze Warning' }], 6, false);
  assert.deepEqual(both.alerts, ['Freeze Warning']);
  assert.equal(both.alertsMissed, false);
  assert.equal(forecastCard([], [], 6, false), null); // no forecast, no card
});

test('houseWeather passes alertsOk through, true for an older worker', async () => {
  const get = (weather) => async () => ({ status: 200, body: JSON.stringify({ ok: true, weather: { ok: true, periods: P, alerts: [], ...weather } }) });
  assert.equal((await houseWeather({ get: get({ alertsOk: false }) })).alertsOk, false);
  assert.equal((await houseWeather({ get: get({ alertsOk: true }) })).alertsOk, true);
  assert.equal((await houseWeather({ get: get({}) })).alertsOk, true);
});

test('GET /tv/state carries alertsMissed, and the TV draws the hint only then', async () => {
  const get = async () => ({ status: 200, body: JSON.stringify({ ok: true }) });
  const s = await tvState({ get, weather: async () => ({ short: '41°F', periods: P, alerts: [], alertsOk: false }), now: new Date(2026, 10, 27, 7) });
  assert.equal(s.forecast.alertsMissed, true);
  assert.deepEqual(s.forecast.alerts, []);
  const src = fs.readFileSync(new URL('../public/tv-deck.js', import.meta.url), 'utf8');
  assert.match(src, /s\.forecast\.alertsMissed \? '<ul class="lines"><li class="warn">⚠️ Weather alerts didn\\'t load/);
  // Real alerts still come first: the hint is only the fallback when the list is empty.
  assert.ok(src.indexOf('s.forecast.alerts.length ?') < src.indexOf('s.forecast.alertsMissed ?'));
});

test('the TV deck draws the hint when alerts missed, real alerts when there are some, nothing otherwise', async () => {
  const { buildDeck } = await import('../public/tv-deck.js');
  const now = new Date(2026, 11, 16, 7);
  const html = (forecast) => buildDeck({ forecast }, { now }).map((c) => c.html).join('');
  const P2 = [{ name: 'Tonight', temp: 41, text: 'Clear', rain: 0, day: false }];
  assert.match(html({ periods: P2, alerts: [], alertsMissed: true }), /Weather alerts didn't load/);
  assert.doesNotMatch(html({ periods: P2, alerts: [], alertsMissed: false }), /didn't load|warn/);
  const real = html({ periods: P2, alerts: ['Freeze Warning'], alertsMissed: false });
  assert.match(real, /Freeze Warning/);
  assert.doesNotMatch(real, /didn't load/);
});
