// Night Shift 12/16 (port of beaa7c9, 12/10): the helper tick treats Notion's "timed out" answers as a quiet blip, and
// Taylor's Trinity lane joins the shared 429 pause like the workshop and accountant lanes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isQuietBlip } from '../server/workshop.js';

test('Notion slowness and dropped connections are quiet blips', () => {
  for (const m of [
    'accountant pending: HTTP 500 {"ok":false,"error":"Notion request to /databases/[id]/query timed out"}',
    'pending: HTTP 500 {"error":"Request to api.notion.com timed out after 10000ms"}',
    'fetch failed', 'This operation was aborted', 'ETIMEDOUT timeout',
  ]) assert.equal(isQuietBlip(new Error(m)), true, m);
});

test('real errors still warn', () => {
  for (const m of [
    'Claude Code returned an error result: Not logged in',
    'Unexpected token \'e\', "error code: 502" is not valid JSON',
    'HTTP 403 forbidden',
  ]) assert.equal(isQuietBlip(new Error(m)), false, m);
  assert.equal(isQuietBlip(undefined), false);
});

test('every helper lane uses the shared quiet check, and Trinity joins the 429 pause', () => {
  const src = fs.readFileSync(new URL('../server/workshop.js', import.meta.url), 'utf8');
  for (const tag of ['workshop', 'accountant', 'taylor-trinity']) {
    const line = src.split('\n').find((l) => l.includes(`console.warn('[${tag}]', e.message)`));
    assert.ok(line, tag);
    assert.match(line, /isQuietBlip\(e\)/, tag);
    assert.match(line, /limited\(e\)/, tag);
  }
  assert.doesNotMatch(src, /\/fetch failed\|aborted\|timeout\/i\.test/);
});
