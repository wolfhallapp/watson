// The Voice Booth (12/6): the script parser, saving numbered takes, keeper/bad marks and notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-'));
process.env.BOOTH_DIR = path.join(tmp, 'lh');
process.env.BOOTH_DESKTOP = path.join(tmp, 'desk');
fs.mkdirSync(process.env.BOOTH_DESKTOP);
const B = await import('../server/voice-booth.js');

const MD = `# Test · Voice scripts
Intro line.
---
## 1. Varro (50s, owner)
1. (bored) "Adequate."
2. (flat) "Half an onion."
**Voice choices:** 1. Pitch: A low *(recommended)* · B middle.
## 3. Doctore Ursus (40s)
1. (quiet) "Walk out."
Extra: (silent stare) a slow breath out.
## 4. Claudius the Magnificent (cocky)
Extras: two kisses ("mwah"), a grunt as he stands.
## 7. Nonna Flavia (80s)
Note: a woman's voice.
## 10. Sounds (no lines)
- Shaking man: a whimper.
---
**General choices (answer once):**
1. Voice changer: A Applio · B none.
`;
const wav = (secs = 1) => { const b = Buffer.alloc(44 + 32000 * secs); b.write('RIFF', 0); b.write('WAVE', 8); b.writeUInt32LE(32000, 28); return b; };

test('parses characters, lines, extras, notes and sounds', () => {
  const s = B.parseScript(MD);
  assert.equal(s.title, 'Test · Voice scripts');
  assert.deepEqual(s.characters.map((c) => c.slug), ['varro', 'ursus', 'claudius', 'flavia', 'sounds']);
  assert.deepEqual(s.characters[0].lines.map((l) => [l.id, l.dir, l.text]), [['varro-01', 'bored', 'Adequate.'], ['varro-02', 'flat', 'Half an onion.']]);
  assert.match(s.characters[0].choices, /Pitch: A low/);
  assert.deepEqual(s.characters[1].lines[1], { id: 'ursus-x1', kind: 'extra', num: 'Extra 1', dir: 'silent stare', text: 'a slow breath out' });
  assert.deepEqual(s.characters[2].lines.map((l) => l.text), ['two kisses ("mwah")', 'a grunt as he stands']);
  assert.deepEqual(s.characters[3].notes, ["a woman's voice."]);
  assert.equal(s.characters[4].lines[0].id, 'man-s1');
  assert.equal(s.general.length, 1);
});

test('copies the Desktop script in, saves numbered takes, one keeper per line, notes', () => {
  fs.writeFileSync(path.join(process.env.BOOTH_DESKTOP, 'test-voice-scripts.md'), MD);
  const st = B.scriptState();
  assert.deepEqual(st.script.files, ['test-voice-scripts.md']);
  assert.ok(fs.existsSync(path.join(process.env.BOOTH_DIR, 'test-voice-scripts.md')));
  assert.equal(B.saveTake('varro-01', wav()), 'lh-varro-01-t1.wav');
  assert.equal(B.saveTake('varro-01', wav(2)), 'lh-varro-01-t2.wav');
  assert.throws(() => B.saveTake('../x', wav()), /bad line id/);
  assert.throws(() => B.saveTake('varro-01', Buffer.from('nope')), /not a WAV/);
  B.markTake('lh-varro-01-t1.wav', { keep: true });
  B.markTake('lh-varro-01-t2.wav', { keep: true });
  const t = B.listTakes()['varro-01'];
  assert.deepEqual(t.map((x) => [x.n, !!x.keep, x.seconds]), [[1, false, 1], [2, true, 2]]);
  B.markTake('lh-varro-01-t2.wav', { bad: true });
  assert.equal(B.listTakes()['varro-01'][1].keep, undefined);
  B.saveNote('varro-01', 'lazier');
  assert.equal(B.scriptState().notes['varro-01'], 'lazier');
});
