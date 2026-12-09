// 12/9/2026 Night Shift: scripts/voice-lines-pull.mjs --show copies Taylor's and Jake's LIBERTY HELL show takes
// (Wolf Hall v778) to the PC, the way the 12/5 pull does for their 40 voice lines. A pretend worker on localhost
// with made-up takes; nothing goes online. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'voice-lines-pull.mjs');
const KEY = 'test-key-123';

function fakeWorker(state) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    hits.push(u.pathname + u.search);
    if (req.headers['x-worker-key'] !== KEY) { res.writeHead(403); return res.end('{"ok":false}'); }
    if (u.pathname === '/voice-lines/show/takes') {
      if (state.takesDown) { res.writeHead(500); return res.end('{"ok":false,"error":"Notion is down"}'); }
      const want = u.searchParams.get('who'), people = {};
      for (const [who, p] of Object.entries(state.people)) if (!want || want === who) people[who] = p;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, folder: 'Wolf Hall Voice Lines/<person>/LIBERTY HELL', people }));
    }
    if (u.pathname === '/voice-lines/show/audio') {
      const who = u.searchParams.get('who'), set = u.searchParams.get('set'), line = u.searchParams.get('line');
      const t = (state.people[who]?.takes || []).find(x => x.set === set && x.line === line);
      if (!t || state.audioDown?.includes(line)) { res.writeHead(404); return res.end('{"ok":false}'); }
      res.writeHead(200, { 'content-type': t.mime });
      return res.end(`AUDIO ${who} ${set}/${line} ${t.at}`);
    }
    if (u.pathname === '/voice-lines') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, done: 1, total: 40, consent: true, lines: [{ id: 'l01', mood: 'happy', text: 'Hi', take: { at: 'a1', secs: 2 } }, { id: 'l02', mood: 'sad', text: 'Bye' }] }));
    }
    if (u.pathname === '/voice-lines/audio') { res.writeHead(200, { 'content-type': 'audio/webm' }); return res.end('LINE AUDIO'); }
    res.writeHead(404); res.end('{}');
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, hits, base: `http://127.0.0.1:${srv.address().port}` })));
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vlpull-'));
  fs.writeFileSync(path.join(dir, 'key'), KEY + '\n');
  return { out: path.join(dir, 'voices'), keyFile: path.join(dir, 'key') };
}
const run = (base, t, args) => new Promise(r => execFile(process.execPath, [SCRIPT, ...args], {
  env: { ...process.env, WH_BASE: base, WH_KEY_FILE: t.keyFile, VOICES_DIR: t.out }, timeout: 20000,
}, (err, stdout) => r({ code: err ? err.code : 0, out: stdout })));

const take = (set, line, at, mime = 'audio/mp4') => ({ set, line, at, secs: 3.2, mime, ext: 'm4a' });

test('--show pulls each man\'s takes into lh/show-takes/<name>/<set>/, then only what changed', async () => {
  const state = { people: {
    Taylor: { set: 'lh-ep1-act1', total: 22, done: 2, consent: true, takes: [take('lh-ep1-act1', 'taylor-27', 't1'), take('lh-ep1-act1', 'taylor-28', 't2')] },
    Jake: { set: 'lh-ep1-act1', total: 15, done: 1, consent: true, takes: [take('lh-ep1-act1', 'jake-09', 'j1', 'audio/webm')] },
  } };
  const w = await fakeWorker(state), t = setup();
  try {
    let r = await run(w.base, t, ['--show']);
    assert.equal(r.code, 0, r.out);
    const tay = path.join(t.out, 'lh', 'show-takes', 'taylor'), jak = path.join(t.out, 'lh', 'show-takes', 'jake');
    assert.equal(fs.readFileSync(path.join(tay, 'lh-ep1-act1', 'taylor-27.m4a'), 'utf8'), 'AUDIO Taylor lh-ep1-act1/taylor-27 t1');
    assert.ok(fs.existsSync(path.join(jak, 'lh-ep1-act1', 'jake-09.webm')));
    const man = JSON.parse(fs.readFileSync(path.join(tay, 'takes.json'), 'utf8'));
    assert.deepEqual(man['lh-ep1-act1/taylor-28'], { file: 'lh-ep1-act1/taylor-28.m4a', set: 'lh-ep1-act1', line: 'taylor-28', at: 't2', secs: 3.2 });
    assert.match(r.out, /Taylor: 2 of 22 show lines recorded \(lh-ep1-act1\); 2 new or redone take\(s\)/);
    assert.equal(w.hits.filter(h => h.startsWith('/voice-lines/show/audio')).length, 3);
    assert.ok(w.hits.every(h => !h.startsWith('/voice-lines?') && !h.startsWith('/voice-lines/audio')), 'the 40-line pull is not touched');

    // nothing changed: no audio downloaded again
    w.hits.length = 0;
    r = await run(w.base, t, ['--show']);
    assert.equal(w.hits.filter(h => h.includes('/audio')).length, 0);
    assert.match(r.out, /Taylor: .*; 0 new or redone/);

    // Taylor redoes 27 (now webm), removes 28; Jake deletes everything. A file Horace dropped next to them stays.
    fs.writeFileSync(path.join(tay, 'notes.txt'), 'mine');
    state.people.Taylor.takes = [take('lh-ep1-act1', 'taylor-27', 't9', 'audio/webm')];
    state.people.Jake.takes = [];
    w.hits.length = 0;
    r = await run(w.base, t, ['--show']);
    assert.deepEqual(fs.readdirSync(path.join(tay, 'lh-ep1-act1')), ['taylor-27.webm']);
    assert.equal(fs.readFileSync(path.join(tay, 'lh-ep1-act1', 'taylor-27.webm'), 'utf8'), 'AUDIO Taylor lh-ep1-act1/taylor-27 t9');
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(tay, 'takes.json'), 'utf8'))), ['lh-ep1-act1/taylor-27']);
    assert.equal(fs.readFileSync(path.join(tay, 'notes.txt'), 'utf8'), 'mine');
    assert.deepEqual(fs.readdirSync(jak), ['takes.json'], 'an emptied set folder goes too');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(jak, 'takes.json'), 'utf8')), {});
  } finally { w.srv.close(); }
});

test('--show Taylor asks for Taylor only; a failed download keeps the old file; odd ids never become paths', async () => {
  const state = { people: {
    Taylor: { set: 's1', total: 3, done: 3, consent: true, takes: [take('s1', 'taylor-1', 'a'), take('s1', '../../evil', 'b'), take('..', 'taylor-2', 'c')] },
    Jake: { set: 's1', total: 1, done: 1, consent: true, takes: [take('s1', 'jake-1', 'a')] },
  } };
  const w = await fakeWorker(state), t = setup();
  try {
    let r = await run(w.base, t, ['--show', 'Taylor']);
    assert.equal(r.code, 0, r.out);
    assert.ok(w.hits.includes('/voice-lines/show/takes?who=Taylor'));
    assert.ok(!fs.existsSync(path.join(t.out, 'lh', 'show-takes', 'jake')));
    assert.deepEqual(fs.readdirSync(path.join(t.out, 'lh', 'show-takes', 'taylor', 's1')), ['taylor-1.m4a']);
    assert.equal(fs.readdirSync(t.out).join(), 'lh', 'nothing written outside lh/');
    assert.equal((r.out.match(/odd id/g) || []).length, 2);

    // a redo whose download fails: the old take stays, and the next run tries again
    state.people.Taylor.takes = [take('s1', 'taylor-1', 'a2')];
    state.audioDown = ['taylor-1'];
    r = await run(w.base, t, ['--show', 'Taylor']);
    assert.match(r.out, /couldn't download/);
    assert.equal(fs.readFileSync(path.join(t.out, 'lh', 'show-takes', 'taylor', 's1', 'taylor-1.m4a'), 'utf8'), 'AUDIO Taylor s1/taylor-1 a');
    state.audioDown = [];
    r = await run(w.base, t, ['--show', 'Taylor']);
    assert.equal(fs.readFileSync(path.join(t.out, 'lh', 'show-takes', 'taylor', 's1', 'taylor-1.m4a'), 'utf8'), 'AUDIO Taylor s1/taylor-1 a2');
  } finally { w.srv.close(); }
});

test('--show reports a worker failure and touches nothing; the 40-line pull still works as before', async () => {
  const state = { takesDown: true, people: {} };
  const w = await fakeWorker(state), t = setup();
  try {
    let r = await run(w.base, t, ['--show']);
    assert.equal(r.code, 1);
    assert.match(r.out, /show lines: couldn't read \(500 Notion is down\)/);
    assert.ok(!fs.existsSync(t.out));
    r = await run(w.base, t, ['Taylor']);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(fs.readdirSync(path.join(t.out, 'taylor')).sort(), ['l01-happy.webm', 'lines.json']);
    assert.match(r.out, /Taylor: 1 of 40 recorded; 1 new or redone/);
  } finally { w.srv.close(); }
});
