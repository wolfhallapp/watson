// D&D on the Oracle's page (12/12): the DM's lines play in his own voice, wait behind hers (never over her), and a
// hero's name wakes the page at the table. Fake Audio and a fake SpeechRecognition.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const played = [];
let rec = null;
globalThis.window = {
  webkitSpeechRecognition: class {
    constructor() { rec = this; }
    start() { this.onstart?.(); }
    abort() { this.onend?.(); }
    stop() { this.onend?.(); }
  },
};
globalThis.Audio = class {
  play() { played.push(this.src); setTimeout(() => this.onended?.(), 5); return Promise.resolve(); }
  pause() {}
};
const { Voice, toSpeakable } = await import('../public/voice.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hear = (t) => rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });

const make = (h = {}) => {
  const asked = [];
  const v = new Voice({ onState: () => {}, ...h });
  v.cloud = { fetch: async (text, id, speed) => { asked.push({ text, id, speed }); return new Blob([text]); } };
  v.voiceName = 'kk:af_sarah~0.86';
  v.rate = 1.25;
  return { v, asked };
};

test("the DM's line plays in his voice and pace, after hers, never over her", async () => {
  const { v, asked } = make();
  v.speak('Her line first.', { wakeAfter: false });
  v.speak('The bell tolls. Thirteen times.', { voice: 'kk:bm_george~0.86~dm', rate: 0.92, full: true });
  await wait(120);
  assert.deepEqual(asked.map((a) => [a.id, a.speed]), [['kk:af_sarah~0.86', 1.25], ['kk:bm_george~0.86~dm', 0.92]]);
  assert.equal(asked[1].text.replace(/\s+/g, ' '), 'The bell tolls. Thirteen times.');
  assert.equal(v.speaking, false);
});

test('a DM line waits while her face app speaks, then plays', async () => {
  const { v, asked } = make();
  v.externalStart();
  v.speak('From the dark, a voice.', { voice: 'kk:bm_george~0.86~dm', rate: 0.92 });
  await wait(30);
  assert.equal(asked.length, 0, 'held behind her face');
  v.externalEnd();
  await wait(60);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].id, 'kk:bm_george~0.86~dm');
});

test("if the DM's voice fails, his lines fall back without switching off hers", async () => {
  const notes = [];
  const v = new Voice({ onState: () => {}, onCloudOff: (m) => notes.push(m) });
  v.cloud = { fetch: async (text, id) => { if (id.endsWith('~dm')) throw new Error('boom'); return new Blob([text]); } };
  v.voiceName = 'kk:af_sarah~0.86';
  v.speak('Line.', { voice: 'kk:bm_george~0.86~dm', wakeAfter: false });
  await wait(40);
  assert.equal(v.dmOff, true);
  assert.notEqual(v.kokoroOff, true);
  assert.equal(notes.length, 1);
});

test('the DM is never cut short; her long replies still are', () => {
  const long = 'The corridor goes on. '.repeat(150);
  assert.ok(toSpeakable(long).join(' ').endsWith('The rest is on screen.'));
  assert.ok(!toSpeakable(long, { full: true }).join(' ').includes('The rest is on screen.'));
});

test("at the table a hero's name wakes the page and is kept; otherwise it doesn't", async () => {
  const sent = [];
  const v = new Voice({ onCommand: (t, meta) => sent.push([t, meta?.via]), onState: () => {} });
  v.endPauseMs = 40;
  v.setEnabled(true);
  hear('Serina picks the lock');
  await wait(80);
  assert.deepEqual(sent, [], 'not at the table: no wake word, nothing sent');
  v.tableHeroes = [{ short: 'Rumble' }, { short: 'Benjamin' }, { short: 'Serena' }];
  hear('Serina picks the lock');
  await wait(80);
  assert.deepEqual(sent, [['Serina picks the lock', 'table']]);
  hear('Oracle what time is it');
  await wait(80);
  assert.deepEqual(sent[1], ['what time is it', 'wake']);
  hear('Taylor pass the chips');
  await wait(80);
  assert.equal(sent.length, 2, 'table talk is not sent');
});
