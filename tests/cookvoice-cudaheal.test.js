// 12/11 (Night Shift): a graphics-card crash inside the voice reader stops it, so the next line loads a fresh one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import readline from 'node:readline';
import { startReader, cudaFatal } from '../server/cookvoice.js';

// A fake Python reader: answers each line with answer(req), or nothing when answer returns null.
function fakeSpawn(answer, spawned = []) {
  return () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.killed = 0;
    child.kill = () => { child.killed++; child.stdin.destroy(); setImmediate(() => child.emit('exit', null)); };
    readline.createInterface({ input: child.stdin }).on('line', (l) => { const a = answer(JSON.parse(l)); if (a) child.stdout.write(JSON.stringify(a) + '\n'); });
    child.stdout.write(JSON.stringify({ ready: true }) + '\n');
    spawned.push(child);
    return child;
  };
}
const quiet = { log() {} };
const tick = () => new Promise((r) => setTimeout(r, 20));

test('which reader errors mean the graphics card crashed', () => {
  assert.ok(cudaFatal('CUDA error: an illegal memory access was encountered'));
  assert.ok(cudaFatal('CUDA error: unknown error'));
  assert.ok(cudaFatal('CUBLAS_STATUS_EXECUTION_FAILED when calling cublasGemmEx'));
  assert.ok(cudaFatal('CUDA error: device-side assert triggered'));
  assert.ok(!cudaFatal('CUDA out of memory. Tried to allocate 2.00 GiB'));
  assert.ok(!cudaFatal('CUDA error: out of memory'));
  assert.ok(!cudaFatal('[Errno 2] No such file or directory: ref.wav'));
  assert.ok(!cudaFatal(undefined));
});

test('a crashed reader stops itself once, and the shared slot is cleared only once', async () => {
  const spawned = []; let exits = 0; const lines = [];
  const r = startReader({ spawnImpl: fakeSpawn(() => ({ ok: false, error: 'CUDA error: an illegal memory access was encountered' }), spawned), onExit: () => exits++, log: { log: (l) => lines.push(l) } });
  await r.ready;
  const a = await r.say('Hello, baby.', 'ref.wav', 'out.wav');
  assert.equal(a.ok, false); assert.match(a.error, /illegal memory access/); // the caller still hears why
  await tick();
  assert.equal(spawned[0].killed, 1);
  assert.equal(exits, 1); // the fatal answer and the exit that follows clear the slot once
  assert.equal(lines.length, 1);
  // A line sent to the stopped reader answers at once instead of writing to a dead pipe.
  assert.deepEqual(await r.say('Again', 'ref.wav', 'out2.wav'), { ok: false, error: 'reader stopped' });
});

test('a normal failed line (bad file, out of memory) keeps the same reader', async () => {
  const spawned = []; let exits = 0;
  const errs = ['CUDA out of memory. Tried to allocate 2.00 GiB', 'No such file: ref.wav'];
  const r = startReader({ spawnImpl: fakeSpawn(() => ({ ok: false, error: errs.shift() || 'x' }), spawned), onExit: () => exits++, log: quiet });
  await r.ready;
  assert.equal((await r.say('one', 'v', 'o1')).ok, false);
  assert.equal((await r.say('two', 'v', 'o2')).ok, false);
  await tick();
  assert.equal(spawned[0].killed, 0); assert.equal(exits, 0);
});

test('lines queued behind the crash are answered "reader stopped", and a fresh reader takes the next line', async () => {
  const spawned = []; let slot = null; let n = 0;
  // Like sharedReader: onExit clears the slot unconditionally. The first reader answers its first line with the crash and never answers the rest; later readers work.
  const spawnImpl = fakeSpawn((req) => (spawned.length === 1 ? (n++ === 0 ? { ok: false, error: 'CUDA error: unknown error' } : null) : { ok: true, out: req.out }), spawned);
  const shared = () => { if (!slot) { const mine = startReader({ spawnImpl, onExit: () => { slot = null; }, log: quiet }); slot = mine; } return slot; };
  const first = shared(); await first.ready;
  const [a, b] = await Promise.all([first.say('one', 'v', 'o1'), first.say('two', 'v', 'o2')]);
  assert.match(a.error, /unknown error/);
  assert.deepEqual(b, { ok: false, error: 'reader stopped' });
  await tick();
  const second = shared(); await second.ready;
  assert.notEqual(second, first); assert.equal(spawned.length, 2);
  assert.deepEqual(await second.say('three', 'v', 'o3'), { ok: true, out: 'o3' });
  await tick();
  assert.equal(slot, second); // the old reader's late exit didn't clear the fresh one
});

test('a reader that dies before it is ready rejects its wait without an unhandled error', async () => {
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => {};
    setImmediate(() => child.emit('exit', 1));
    return child;
  };
  let exits = 0;
  const r = startReader({ spawnImpl, onExit: () => exits++, log: quiet });
  await assert.rejects(r.ready, /reader exited 1/);
  assert.equal(exits, 1);
});
