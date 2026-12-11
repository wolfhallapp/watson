// The weekly app walk's health in the daily system check (Night Shift 12/11): it walked 0 screens since it began
// (11/29 stopped at the Wolf Hall sign-in in Chrome, 12/06 didn't run) and nothing said so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAppWalk, lastWalkSunday, readWalks, walkPrompt } from '../server/appwalk.js';
import { attention, renderSystemState } from '../server/system-state.js';

function dir(walks) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'walkhealth-'));
  for (const [day, json, md] of walks) {
    if (json) fs.writeFileSync(path.join(d, `${day}.json`), typeof json === 'string' ? json : JSON.stringify(json));
    if (md) fs.writeFileSync(path.join(d, `${day}.md`), md + '\n\n# details\n');
  }
  return d;
}
const SIGNIN_MD = '🚶 App walk: stopped at the sign-in screen ("Who\'s logging in?"), so 0 app screens were walked.';
const at = (s) => new Date(s);

test('lastWalkSunday: the newest Sunday whose 1-5 AM window is over (Central)', () => {
  assert.equal(lastWalkSunday(at('2026-12-11T08:54:00Z')), '2026-12-06'); // Fri 2:54 AM CST
  assert.equal(lastWalkSunday(at('2026-12-13T09:00:00Z')), '2026-12-06'); // Sun 3 AM: tonight's may still be running
  assert.equal(lastWalkSunday(at('2026-12-13T11:30:00Z')), '2026-12-13'); // Sun 5:30 AM
  assert.equal(lastWalkSunday(at('2026-12-14T05:30:00Z')), '2026-12-13'); // Sun 11:30 PM
});

test('the real situation on 12/11: signed out on 11/29, skipped 12/06 -> flagged with the sign-in fix', () => {
  const d = dir([['2026-11-29', { screens: 0, writesSeen: 0, findings: [] }, SIGNIN_MD]]);
  const r = checkAppWalk({ dir: d, now: at('2026-12-11T08:54:00Z') });
  assert.equal(r.status, 'missed');
  assert.equal(r.lastGood, null);
  assert.match(r.words, /hasn't walked the app yet/);
  assert.match(r.words, /didn't run on Dec 6/);
  assert.match(r.words, /on Nov 29 it stopped at the Wolf Hall sign-in in Chrome/);
  assert.match(r.words, /Saturday evening open Wolf Hall in Chrome on the PC and sign in/);
});

test('last Sunday stopped at sign-in (new stoppedAt field) -> stopped, with the fix', () => {
  const d = dir([['2026-11-29', { screens: 12 }, '🚶 App walk: 12 screens'], ['2026-12-06', { screens: 0, stoppedAt: 'signin' }, '🚶 App walk: nothing']]);
  const r = checkAppWalk({ dir: d, now: at('2026-12-08T15:00:00Z') });
  assert.equal(r.status, 'stopped');
  assert.match(r.words, /since Nov 29: on Dec 6 it stopped at the Wolf Hall sign-in/);
  assert.match(r.words, /lasts 12 hours/);
});

test('no Chrome -> its own fix; an unknown stop quotes the notes, no made-up fix', () => {
  const c = checkAppWalk({ dir: dir([['2026-12-06', { screens: 0, stoppedAt: 'chrome' }]]), now: at('2026-12-07T15:00:00Z') });
  assert.match(c.words, /couldn't reach Chrome/);
  assert.match(c.words, /Claude in Chrome extension on/);
  const u = checkAppWalk({ dir: dir([['2026-12-06', { screens: 0 }, '🚶 App walk: the site was down']]), now: at('2026-12-07T15:00:00Z') });
  assert.equal(u.status, 'stopped');
  assert.match(u.words, /its notes: "the site was down"/);
  assert.doesNotMatch(u.words, /sign in|Chrome open/);
});

test('a good walk is ok; one missed week after a good walk is not flagged; two are', () => {
  const d = dir([['2026-11-29', { screens: 14 }, '🚶 App walk: 14 screens']]);
  assert.equal(checkAppWalk({ dir: d, now: at('2026-11-30T15:00:00Z') }).status, 'ok');
  assert.equal(checkAppWalk({ dir: d, now: at('2026-12-07T15:00:00Z') }).status, 'ok');
  const two = checkAppWalk({ dir: d, now: at('2026-12-14T15:00:00Z') });
  assert.equal(two.status, 'missed');
  assert.match(two.words, /since Nov 29: it didn't run on Dec 13/);
  assert.doesNotMatch(two.words, /sign-in/);
});

test('no walks on file, or an unreadable json -> safe', () => {
  assert.deepEqual(checkAppWalk({ dir: path.join(os.tmpdir(), 'no-such-walk-dir'), now: at('2026-12-11T08:54:00Z') }), { status: 'none' });
  const w = readWalks(dir([['2026-12-06', '{not json', SIGNIN_MD]]));
  assert.deepEqual(w.map((x) => [x.day, x.screens, x.stoppedAt]), [['2026-12-06', 0, 'signin']]);
});

test('the system check lists it under Needs you and in the Oracle section', () => {
  const r = checkAppWalk({ dir: dir([['2026-11-29', { screens: 0 }, SIGNIN_MD]]), now: at('2026-12-11T08:54:00Z') });
  const s = { at: '2026-12-11T12:00:00Z', agents: [], appWalk: r };
  assert.ok(attention(s).some((x) => /weekly app walk/.test(x)));
  assert.match(renderSystemState(s), /- App walk: nothing walked since it began/);
  assert.ok(!attention({ agents: [], appWalk: { status: 'ok', lastGood: '2026-12-06' } }).some((x) => /app walk/.test(x)));
});

test('the walk prompt asks for stoppedAt when it stops early', () => {
  const p = walkPrompt('2026-12-13');
  assert.match(p, /"stoppedAt": "signin"/);
  assert.match(p, /"stoppedAt": null/);
});
