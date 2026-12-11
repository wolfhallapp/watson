// The Southern cook's voice for Wolf Hall's Cook mode (v274, Horace 11/22: "it needs to be a southern cook").
//
// Jake records a short sample in the app (with his OK). When someone opens Cook mode, the app asks the Worker
// for each step as a clip; the clip waits as "Pending" until this loop picks it up, reads it with Chatterbox
// (open source, MIT) on the PC's GPU in Jake's sample voice, and posts the wav back. Each line is made once
// and reused. It runs only while the PC and the Oracle are on; the app falls back to the phone's own voice.
//
// It uses the Workshop Helper's key, and only ever calls the /tts routes (its own fence below). It never
// touches the helper's Claude session or its tools.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './config.js';
import { WORKER_URL } from './knowledge.js';
import { helperKey } from './workshop.js';
import { designedRef, isDesignedVoice, DESIGNED_SAY } from './tts.js';
import { onNudge, pollEvery } from './pc-nudges.js';

export const VOICE_DIR = path.join(DATA_DIR, 'cookvoice');
export const PYTHON = process.env.WATSON_TTS_PYTHON || path.join(os.homedir(), 'tts', '.venv', 'bin', 'python');
const SERVE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cookvoice_serve.py');

/** Only the cook-voice routes. */
export function ttsPathOk(p) { return /^\/tts\/(pending|voice\/audio|[0-9a-f-]{32,36}\/done)$/i.test(p); }
export async function ttsFetch(method, p, body, { fetchImpl = fetch, key = helperKey() } = {}) {
  if (!ttsPathOk(p)) throw new Error('The cook voice only reaches its own routes');
  if (!key) throw new Error('No helper key');
  return fetchImpl(WORKER_URL + p, { method, headers: { 'X-Helper-Key': key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
}

// 12/11 (Night Shift): a graphics-card crash inside the reader ("CUDA error: an illegal memory access was encountered",
// "CUDA error: unknown error", seen 12/4) leaves the Python process alive but broken: it answers every later line with
// the same error until the Oracle restarts. Such an answer stops the reader, so the next line loads a fresh one (~30 s).
// Running out of graphics memory is left a normal one-line failure (the next line may fit).
export function cudaFatal(error) {
  const e = String(error || '');
  return /CUDA error|CUBLAS_STATUS_|CUDNN_STATUS_|device-side assert/i.test(e) && !/out of memory/i.test(e);
}

/** The one long-lived Chatterbox process (the model loads once, ~30 s). */
export function startReader({ spawnImpl = spawn, python = PYTHON, script = SERVE, onExit = () => { reader = null; }, log = console } = {}) {
  const child = spawnImpl(python, [script], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = [];
  let ready, readyFail, dead = false;
  const readyP = new Promise((res, rej) => { ready = res; readyFail = rej; });
  readyP.catch(() => {}); // a reader nobody waited on yet can still exit
  // Once, whichever comes first (a fatal answer or the exit): the shared slot is cleared only for this reader, so a
  // late exit never clears the fresh one that replaced it.
  const gone = () => { if (!dead) { dead = true; onExit(); } };
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.ready) { ready(m); return; }
    if (typeof m.ok !== 'boolean') return; // only our answers
    const w = waiting.shift(); if (w) w(m);
    if (!m.ok && !dead && cudaFatal(m.error)) {
      log.log('  Voice reader: the graphics card crashed inside it; it reloads on the next line');
      gone();
      try { child.kill(); } catch { /* */ }
    }
  });
  child.stderr.on('data', () => {}); // model download progress etc.
  child.stdin.on('error', () => {}); // writing to a reader that just died must not take the Oracle down
  child.on('exit', (code) => { readyFail(new Error('reader exited ' + code)); while (waiting.length) waiting.shift()({ ok: false, error: 'reader stopped' }); gone(); });
  return {
    ready: readyP,
    say(text, voice, out, opts = {}) {
      return new Promise((res) => {
        if (dead) { res({ ok: false, error: 'reader stopped' }); return; }
        waiting.push(res); child.stdin.write(JSON.stringify({ ...opts, text, voice, out }) + '\n');
      });
    },
    stop() { try { child.kill(); } catch { /* */ } },
  };
}
let reader = null;
/** The one shared Chatterbox reader (Cook mode and the Oracle's designed voices use the same loaded model). */
export async function sharedReader() {
  if (!reader) reader = startReader();
  const r = reader;
  await r.ready;
  return r;
}

// Qwen3-TTS's clone model (Apache-2.0) for voices Chatterbox can't hold (Trinity, 11/23). Loaded on first use (~6 GB GPU).
export const QWEN_PYTHON = process.env.WATSON_QWEN_PYTHON || path.join(os.homedir(), 'qwentts', '.venv', 'bin', 'python');
const QWEN_SERVE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'qwenclone_serve.py');
let qwenReader = null;
export async function sharedQwenReader() {
  if (!qwenReader) qwenReader = startReader({ python: QWEN_PYTHON, script: QWEN_SERVE, onExit: () => { qwenReader = null; } });
  const r = qwenReader;
  await r.ready;
  return r;
}

const EXT = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/aac': 'm4a', 'audio/wav': 'wav' };
/** The voice sample, downloaded once per recording (a new recording has a new file id). */
export async function voiceFile(voice, { fetcher = ttsFetch, dir = VOICE_DIR } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `sample-${voice.fileId}.${EXT[voice.mime] || 'webm'}`);
  if (fs.existsSync(f)) return f;
  const r = await fetcher('GET', '/tts/voice/audio');
  if (!r.ok) throw new Error('could not download the voice sample: ' + r.status);
  fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  return f;
}

const isDv = (job) => String(job.voice || '').startsWith('dv:');
/** Wolf Hall voices read straight with Kokoro instead of a cloned clip: Morpheus keeps his page's voice (public/app.js). */
export const KOKORO_DESIGNED = { morpheus: 'am_onyx~0.9' };
/** One pass: make every pending clip. Returns how many were made / failed. */
export async function processTts({ fetcher = ttsFetch, getReader = sharedReader, dir = VOICE_DIR, refDir, log = console } = {}) {
  const r = await fetcher('GET', '/tts/pending');
  if (!r.ok) return { made: 0, failed: 0, skipped: r.status };
  const d = await r.json();
  // Wolf Hall v349: a job whose voice is "dv:<id>" (Jake's Workshop Oracle) is read with that designed voice's picked
  // clip (data/voices/ref), not the cook sample, so it never waits on a cook recording. Cook lines still wait for one.
  const jobs = (d.jobs || []).filter((job) => isDv(job) || d.voice);
  if (!jobs.length) return { made: 0, failed: 0 };
  const sample = d.voice && jobs.some((job) => !isDv(job)) ? await voiceFile(d.voice, { fetcher, dir }) : null;
  fs.mkdirSync(dir, { recursive: true });
  let rd0 = null; const rd = { say: async (...a) => (rd0 || (rd0 = await getReader())).say(...a) }; // 12/14 loaded only when a line needs it (Morpheus's Kokoro lines never load Chatterbox)
  let made = 0, failed = 0;
  for (const job of jobs) {
    const out = path.join(dir, `line-${job.id}.wav`);
    let res;
    if (isDv(job)) {
      const id = String(job.voice).slice(3), ref = designedRef(id, refDir);
      if (KOKORO_DESIGNED[id]) { // 12/14 Morpheus on Horace's phone: his own page's Kokoro voice, no cloning (fast, no GPU)
        const { synthesizeKokoro } = await import('./tts.js');
        const d = await synthesizeKokoro(job.text, KOKORO_DESIGNED[id]);
        if (d.ok) { fs.writeFileSync(out, d.audio); res = { ok: true }; } else res = { ok: false, error: d.error };
      } else if (!isDesignedVoice(id)) res = { ok: false, error: 'unknown designed voice' };
      else if (fs.existsSync(ref.replace(/\.wav$/, '.qwen.wav')) && !refDir) {
        // Wolf Hall v376: a voice with a Qwen clone clip (Trinity, take 1) reads through Qwen, same as on the PC, not Chatterbox.
        const { synthesizeDesigned } = await import('./tts.js');
        const d = await synthesizeDesigned(job.text, id);
        if (d.ok) { fs.writeFileSync(out, d.audio); res = { ok: true }; } else res = { ok: false, error: d.error };
      } else if (!fs.existsSync(ref)) res = { ok: false, error: `no reference clip for ${id}` };
      else res = await rd.say(job.text, ref, out, DESIGNED_SAY);
    } else res = await rd.say(job.text, sample, out);
    if (res.ok && fs.existsSync(out)) {
      const b64 = fs.readFileSync(out).toString('base64');
      const p = await fetcher('POST', `/tts/${job.id}/done`, { audioBase64: b64 });
      if (p.ok) made++; else { failed++; log.warn?.('[cookvoice] post failed', p.status); }
      try { fs.unlinkSync(out); } catch { /* */ }
    } else {
      failed++;
      await fetcher('POST', `/tts/${job.id}/done`, { failed: true, error: res.error || 'no audio' });
    }
  }
  return { made, failed };
}

let started = false;
export function startCookVoice({ every = 10000 } = {}) { // 10 s (was 3 s): ~8.6k worker calls a day instead of ~29k (Cloudflare 75% alert, 12/12)
  if (started || process.env.WATSON_COOKVOICE === 'off') return false;
  if (!helperKey()) return false;
  if (!fs.existsSync(PYTHON)) { console.log('  Cook voice: off (no Chatterbox environment at ~/tts/.venv yet).'); return false; }
  started = true;
  // 12/15: self-scheduling. While the line is open the worker nudges 'tts' when a clip is asked for, so this looks at once
  // and otherwise only every minute (server/pc-nudges.js); with the line down it checks every 10 s as before.
  let busy = false, again = false, timer = null;
  const tick = async () => {
    clearTimeout(timer); timer = null;
    if (busy) { again = true; return; }
    busy = true;
    try { const r = await processTts(); if (r.made || r.failed) console.log(`[cookvoice] made ${r.made}, failed ${r.failed}`); }
    catch (e) { if (!/fetch failed|aborted|timeout/i.test(e.message)) console.warn('[cookvoice]', e.message); }
    finally { busy = false; }
    if (again) { again = false; return tick(); }
    timer = setTimeout(tick, pollEvery('tts', every));
  };
  onNudge('tts', () => { setTimeout(tick, 0); });
  timer = setTimeout(tick, every);
  console.log('  Cook voice: on (Chatterbox on the GPU; looks when Wolf Hall nudges, else every 10s).');
  return true;
}
