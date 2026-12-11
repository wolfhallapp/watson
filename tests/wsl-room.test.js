import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseMeminfo, labelProcess, bigHolders, judgeRoom, roomAttention } from '../server/wsl-room.js';
import { attention, renderSystemState } from '../server/system-state.js';

// The 12/10 freeze, as ps saw it: ComfyUI idle for 7 h holding 18.9 GB, the Oracle's voice, a Claude session.
const MEMINFO_1210 = 'MemTotal:       24734340 kB\nMemFree:          300000 kB\nMemAvailable:    2400000 kB\n';
const PS_1210 = [
  '  1803 19818086 26000 /home/horacehall/ComfyUI/.venv/bin/python main.py --listen 127.0.0.1 --port 8188',
  ' 138395  2132696 38745 /home/horacehall/tts/.venv/bin/python /mnt/c/Users/Owner/Documents/watson/server/cookvoice_serve.py',
  ' 782295   295884    79 /mnt/c/Users/Owner/Documents/watson/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude --output-format stream-json',
  '    813   215132 65870 node server/index.js',
  'garbage line',
].join('\n');

test('parseMeminfo reads total and available, null on junk', () => {
  assert.deepEqual(parseMeminfo(MEMINFO_1210), { totalMB: 24155, availMB: 2344 });
  assert.equal(parseMeminfo('nothing here'), null);
  assert.equal(parseMeminfo(''), null);
});

test('labelProcess: model servers vs the Oracle, her voice and Claude sessions', () => {
  assert.deepEqual(labelProcess('/x/ComfyUI/.venv/bin/python main.py --listen 0.0.0.0'), { name: 'ComfyUI', model: true });
  assert.deepEqual(labelProcess('python /w/server/cookvoice_serve.py'), { name: "the Oracle's voice", model: false });
  assert.deepEqual(labelProcess('/home/h/.local/bin/comfy-mcp'), { name: 'the ComfyUI helper', model: false });
  assert.equal(labelProcess('python chatterbox_say.py --text hi').name, 'Chatterbox');
  assert.equal(labelProcess('node server/index.js').name, 'the Oracle');
  assert.equal(labelProcess('/n/claude-agent-sdk-linux-x64/claude --output-format stream-json').model, false);
  assert.equal(labelProcess('/usr/bin/python3 make_frames.py').model, true);
});

test('bigHolders keeps only big processes, biggest first, and skips bad lines', () => {
  const h = bigHolders(PS_1210);
  assert.deepEqual(h.map((x) => x.name), ['ComfyUI', "the Oracle's voice"]);
  assert.equal(h[0].pid, 1803);
  assert.equal(h[0].mb, 19354);
  assert.equal(h[0].upMin, 433);
});

test('judgeRoom on the 12/10 numbers says no and names ComfyUI, never the Oracle or her voice', () => {
  const r = judgeRoom({ mem: parseMeminfo(MEMINFO_1210), holders: bigHolders(PS_1210) });
  assert.equal(r.ok, false);
  assert.match(r.words, /^Not enough room: WSL has 2\.3 GB free of 23\.6 GB; this job needs 8\.0 GB\./);
  assert.match(r.words, /ComfyUI \(pid 1803, up 7 h 13 min\) holds 18\.9 GB/);
  assert.doesNotMatch(r.words, /voice|Oracle\b/);
});

test('judgeRoom: enough room says go; low with no model server says wait; unreadable says no', () => {
  const ok = judgeRoom({ mem: { totalMB: 24155, availMB: 20455 }, holders: bigHolders(PS_1210) });
  assert.equal(ok.ok, true);
  assert.match(ok.words, /^Room to go: WSL has 20\.0 GB free/);
  const wait = judgeRoom({ mem: { totalMB: 24155, availMB: 4000 }, holders: [] , needMB: 6144 });
  assert.equal(wait.ok, false);
  assert.match(wait.words, /No model server is holding it, so wait/);
  const none = judgeRoom({ mem: null });
  assert.equal(none.ok, false);
  assert.match(none.words, /Couldn't read WSL's memory/);
});

test('roomAttention speaks only when memory is low, and names the model server', () => {
  const low = judgeRoom({ mem: parseMeminfo(MEMINFO_1210), holders: bigHolders(PS_1210) });
  assert.match(roomAttention(low), /WSL is down to 2\.3 GB free memory and ComfyUI has held 18\.9 GB for 7 h 13 min; stop it when its job is done/);
  assert.equal(roomAttention({ availMB: 20000, holders: [] }), null);
  assert.equal(roomAttention(null), null);
  assert.equal(roomAttention({ availMB: 3000, holders: [{ name: "the Oracle's voice", mb: 2000, model: false, upMin: 5 }] }), 'WSL is down to 2.9 GB free memory.');
});

test('the system check shows WSL memory in its report and in "needs you" only when low', () => {
  const base = { at: '2026-12-11T08:00:00Z', agents: [], night: {}, wolfHall: {}, oracle: {}, problems: [] };
  const low = { ...base, wslMemory: { availMB: 2344, totalMB: 24155, holders: bigHolders(PS_1210) } };
  assert.ok(attention(low).some((x) => /WSL is down to 2\.3 GB/.test(x)));
  assert.match(renderSystemState(low), /- WSL memory: 2\.3 GB free of 23\.6 GB; biggest: ComfyUI 18\.9 GB, the Oracle's voice 2\.0 GB/);
  const fine = { ...base, wslMemory: { availMB: 20455, totalMB: 24155, holders: [] } };
  assert.equal(attention(fine).length, 0);
  assert.equal(attention(base).length, 0); // an old saved state without the field
});

test('scripts/wsl-room.mjs: exit 1 with the holders on the 12/10 numbers, 0 with room, 2 on a bad --need', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wslroom-'));
  const mi = path.join(dir, 'meminfo'), ps = path.join(dir, 'ps');
  fs.writeFileSync(mi, MEMINFO_1210); fs.writeFileSync(ps, PS_1210);
  const script = new URL('../scripts/wsl-room.mjs', import.meta.url).pathname;
  const go = (args, env) => { try { return { code: 0, out: execFileSync(process.execPath, [script, ...args], { env: { ...process.env, WSL_ROOM_MEMINFO: mi, WSL_ROOM_PS: ps, ...env }, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; } };
  const no = go([]);
  assert.equal(no.code, 1);
  assert.match(no.out, /Not enough room/);
  assert.match(no.out, /18\.9 GB {2}pid 1803 {2}ComfyUI/);
  assert.equal(go(['--need', '2']).code, 0);
  assert.equal(go(['--need', 'abc']).code, 2);
  const j = JSON.parse(go(['--json', '--need', '2']).out);
  assert.equal(j.ok, true);
  assert.equal(j.holders[0].name, 'ComfyUI');
  fs.rmSync(dir, { recursive: true, force: true });
});
