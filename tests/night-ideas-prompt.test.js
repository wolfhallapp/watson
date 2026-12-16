// The Oracle knows where the Night Shift's research lives (Night Shift 12/16, self-chosen):
// "what did the night shift find about X?" should send her to data/night-ideas/INDEX.md, then the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ORACLE } from '../server/agent.js';
import { ROOT } from '../server/config.js';

test('the prompt points at the night research folder and its index', () => {
  const p = ORACLE.prompt();
  assert.ok(p.includes(path.join(ROOT, 'data', 'night-ideas').replace(/\\/g, '/')) || p.includes(`${ROOT}/data/night-ideas`), 'names the night-ideas folder');
  assert.match(p, /INDEX\.md first, then the matching file/);
  assert.match(p, /what the night shift found/i);
});

test('the line sits in the Night Shift section, before the red pill rule', () => {
  const p = ORACLE.prompt();
  const night = p.indexOf('## The Night Shift');
  const line = p.indexOf('night-ideas');
  const red = p.indexOf('"Red pill" on night work');
  assert.ok(night >= 0 && night < line && line < red);
  assert.match(p, /If nothing matches, say so and offer to put it on the night shift/);
});
