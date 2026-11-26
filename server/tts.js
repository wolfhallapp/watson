// ElevenLabs text-to-speech for the Oracle's voice. The API key stays on this
// machine: the browser asks the Oracle's server for audio, never ElevenLabs directly.
// If there's no key, or ElevenLabs fails, the browser falls back to its own voice.
import fs from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR } from './config.js';
import { withoutForeignCrashHandlers } from './crash-guard.js';

const API = 'https://api.elevenlabs.io/v1';

/** Read ELEVENLABS_API_KEY from an env-style file (`export ELEVENLABS_API_KEY='...'`). */
export function parseKeyFile(text) {
  const m = String(text || '').match(/^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*(['"]?)([^'"\r\n]*)\1\s*$/m);
  return m ? m[2].trim() : '';
}

function apiKey() {
  if (process.env.ELEVENLABS_API_KEY?.trim()) return process.env.ELEVENLABS_API_KEY.trim();
  try { return parseKeyFile(fs.readFileSync(config.tts.keyFile, 'utf8')); } catch { return ''; }
}

export const ttsEnabled = () => !!apiKey();

let voicesCache = null;
/** The account's voices, as [{ id, name }]. Cached after the first successful call. */
export async function listVoices() {
  if (voicesCache) return voicesCache;
  const key = apiKey();
  if (!key) return [];
  const res = await fetch(`${API}/voices`, { headers: { 'xi-api-key': key } });
  if (!res.ok) throw new Error(`ElevenLabs voices failed (${res.status})`);
  const data = await res.json();
  voicesCache = (data.voices || []).map((v) => ({ id: v.voice_id, name: v.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return voicesCache;
}

/**
 * Turn text into speech. Returns { ok: true, audio: Buffer } or
 * { ok: false, status, error } where status 402 means the monthly quota is used up.
 */
export async function synthesize(text, voiceId, speed) {
  const key = apiKey();
  if (!key) return { ok: false, status: 503, error: 'No ElevenLabs key configured.' };
  const id = /^[A-Za-z0-9]{10,40}$/.test(voiceId || '') ? voiceId : config.tts.voiceId;
  const res = await fetch(`${API}/text-to-speech/${id}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text,
      model_id: config.tts.model,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: Math.min(1.2, Math.max(0.7, Number(speed) || 1)) },
    }),
  });
  if (res.ok) return { ok: true, audio: Buffer.from(await res.arrayBuffer()) };
  let detail = '';
  try { const j = await res.json(); detail = j.detail?.status || j.detail?.message || ''; } catch {}
  const quota = /quota|credits|limit/i.test(detail) || res.status === 402;
  return { ok: false, status: quota ? 402 : 502, error: `ElevenLabs ${res.status}${detail ? ': ' + detail : ''}` };
}

// ── Designed voices (2026-11-23): free, unlimited, on this PC ──
// Horace picked each voice from Qwen3-TTS VoiceDesign samples (Apache-2.0; described in words, never a copy of a real
// person). The picked clip lives in data/voices/ref/<id>.wav, and Chatterbox (MIT, the same loaded model as Cook mode)
// speaks every line in that voice. Voice ids are sent as "dv:<id>".
export const DESIGNED_VOICES = [
  ['oracle', 'The Oracle (deep, smoky, mysterious)'],
  ['workshop-oracle', 'The Workshop Oracle (Jake\'s, a man\'s voice)'],
  ['trinity', 'Trinity (soft, low, gentle)'],
  ['pappy', 'Pappy Skillet (old, gravelly 1800s Southern drawl)'],
].map(([id, name]) => ({ id, name }));
const DESIGNED_IDS = new Set(DESIGNED_VOICES.map((v) => v.id));
export const isDesignedVoice = (id) => DESIGNED_IDS.has(id);
export const designedRef = (id, dir = path.join(DATA_DIR, 'voices', 'ref')) => path.join(dir, `${id}.wav`);
/** Chatterbox settings for every designed voice (here and in Wolf Hall's clips, server/cookvoice.js). */
export const DESIGNED_SAY = { exaggeration: 0.5, cfg: 0.4 };
let designedN = 0;
/** { ok: true, audio: Buffer (wav), type } or { ok: false, status, error }. getReader is swappable for tests. */
export async function synthesizeDesigned(text, id, speed, { getReader, dir, say } = {}) {
  if (!isDesignedVoice(id)) return { ok: false, status: 400, error: 'unknown designed voice' };
  let ref = designedRef(id, dir);
  // A <id>.qwen.wav (+ .qwen.txt, what it says) means Qwen's clone model reads this voice (Trinity, 11/23).
  const qref = ref.replace(/.wav$/, '.qwen.wav'), useQwen = fs.existsSync(qref);
  if (useQwen) ref = qref;
  if (!fs.existsSync(ref)) return { ok: false, status: 503, error: `no reference clip for ${id}` };
  try {
    const cv = getReader ? null : await import('./cookvoice.js');
    const rd = await (getReader || (useQwen ? cv.sharedQwenReader : cv.sharedReader))();
    let refText = ''; if (useQwen) { try { refText = fs.readFileSync(ref.replace(/.wav$/, '.txt'), 'utf8').trim(); } catch { /* x-vector only */ } }
    const out = path.join(path.dirname(ref), `..`, `out-${process.pid}-${++designedN}.wav`);
    const sp = Math.min(1.3, Math.max(0.7, Number(speed) || 1));
    const r = await rd.say(String(text).slice(0, 1000), ref, out, useQwen ? { ref_text: refText } : { ...DESIGNED_SAY, ...(say || {}), speed: sp }); // say: the Studio's line direction
    if (!r.ok || !fs.existsSync(out)) return { ok: false, status: 502, error: `Designed voice: ${r.error || 'no audio'}` };
    const audio = fs.readFileSync(out);
    try { fs.unlinkSync(out); } catch { /* */ }
    return { ok: true, audio, type: 'audio/wav' };
  } catch (e) { return { ok: false, status: 503, error: `Designed voice: ${e.message}` }; }
}

// ── Kokoro (2026-10-28): free, open-source, natural voices that run on this PC (no key, no limits) ──
// Loaded on first use (about 15 s, model cached after the first download), then one request at a time.
// Voice ids are sent as "kk:<voice>", e.g. kk:af_heart.
export const KOKORO_VOICES = [
  ['af_heart', 'Heart (warm American woman)'], ['af_bella', 'Bella (soft American woman)'], ['af_nicole', 'Nicole (gentle, hushed)'],
  ['af_sarah', 'Sarah (mature American woman)'], ['af_nova', 'Nova (clear American woman)'], ['af_sky', 'Sky (light American woman)'],
  ['bf_emma', 'Emma (British woman)'], ['bf_isabella', 'Isabella (British woman)'], ['bf_alice', 'Alice (British woman)'], ['bf_lily', 'Lily (British woman)'],
  ['am_michael', 'Michael (American man)'], ['am_adam', 'Adam (American man)'], ['am_onyx', 'Onyx (deep American man)'], ['am_eric', 'Eric (American man)'],
  ['bm_george', 'George (deep British man)'], ['bm_fable', 'Fable (British man)'], ['bm_daniel', 'Daniel (British man)'], ['bm_lewis', 'Lewis (British man)'],
  // Deeper, slower variants (2026-10-28, for the Oracle: an older, warm, wise woman). "~0.88" plays the voice at 88% speed,
  // which lowers its pitch and slows it, like an older voice. Not a copy of any real person's voice.
  ['af_nicole~0.88~r30', 'Oracle: Nicole, older, a little gravelly'], ['af_nicole~0.88~r55', 'Oracle: Nicole, older, more gravelly'],
  ['af_sarah~0.86', 'Oracle: Sarah, older and deeper'], ['am_onyx~0.9', 'Morpheus: Onyx, deep and slow'], ['af_heart~0.86', 'Heart, older and deeper'], ['af_nicole~0.88', 'Nicole, older and deeper'],
  // The Dungeon Master (D&D night, 12/12): a deep, slow male narrator in a cavern ("~dm": reverb, echo and a low drone).
  ['bm_george~0.86~dm', 'Dungeon Master: George, deep, in a cavern'], ['am_onyx~0.86~dm', 'Dungeon Master: Onyx, deep, in a cavern'],
  ['bm_lewis~0.86~dm', 'Dungeon Master: Lewis, deep, in a cavern'], ['bm_lewis~0.9~dm', 'Dungeon Master: Lewis, deep, no echo (Horace 12/12)'],
].map(([id, name]) => ({ id, name }));
/** The DM narrator's voice spec (the D&D watcher speaks every new DM line in it) and its pace. */
export const DM_VOICE = 'kk:bm_lewis~0.9~dm'; // Horace 12/12: Lewis, a couple notches higher than 0.86, no echo
export const DM_SPEED = 0.92;
const KOKORO_IDS = new Set(KOKORO_VOICES.map((v) => v.id));
// Gravel (Horace, 10/28: "a little more gravelly"): soft saturation for grit, a fast flutter in loudness
// for a rough, creaky edge, and a breath of noise that follows the voice. amount 0..1.
function rasp(wav, amount) {
  const b = Buffer.from(wav);
  if (!(amount > 0) || b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(20) !== 3 || b.readUInt16LE(34) !== 32) return b;
  const rate = b.readUInt32LE(24), start = 44, n = Math.floor((b.length - start) / 4);
  const drive = 1 + 3 * amount, norm = Math.tanh(drive);
  const depth = 0.25 * amount, breath = 0.12 * amount, w = 2 * Math.PI * 47 / rate;
  let env = 0, seed = 12345;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
  for (let i = 0; i < n; i++) {
    const o = start + i * 4, x = b.readFloatLE(o);
    env += (Math.abs(x) - env) * 0.01;
    const flutter = 1 - depth * (0.5 + 0.5 * Math.sin(w * i + 0.7 * Math.sin(w * 0.13 * i)));
    b.writeFloatLE((Math.tanh(x * drive) / norm) * flutter + noise() * env * breath, o);
  }
  return b;
}
// Kokoro comes out quiet (Nicole especially). Raise 32-bit float WAVs to a steady loudness, with a soft
// limiter so peaks never clip (Horace, 10/28: "louder").
function louden(wav, targetRms = 0.17) {
  const b = Buffer.from(wav);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(20) !== 3 || b.readUInt16LE(34) !== 32) return b;
  const start = 44, n = Math.floor((b.length - start) / 4);
  let sum = 0; for (let i = 0; i < n; i++) { const v = b.readFloatLE(start + i * 4); sum += v * v; }
  const rms = Math.sqrt(sum / Math.max(1, n));
  if (!(rms > 0)) return b;
  const gain = Math.min(5, targetRms / rms);
  for (let i = 0; i < n; i++) { const o = start + i * 4; b.writeFloatLE(Math.tanh(b.readFloatLE(o) * gain), o); }
  return b;
}
// Lower pitch and pace by rewriting the WAV header's sample rate (plays the same samples slower).
function deepen(wav, factor) {
  const b = Buffer.from(wav);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || !(factor > 0.5 && factor < 1)) return b;
  const rate = b.readUInt32LE(24), blockAlign = b.readUInt16LE(32);
  const nr = Math.round(rate * factor);
  b.writeUInt32LE(nr, 24); b.writeUInt32LE(nr * blockAlign, 28);
  return b;
}
// The Dungeon Master's cavern (12/12): no ffmpeg or sox on this PC, so it's done here on the 32-bit float WAV.
// A Freeverb-style reverb (8 damped combs + 4 allpasses) for the stone hall, two slow echoes off the far wall
// (kept light since 12/12: Horace wanted more bass and less echo), a bass boost,
// and a faint low drone (A1 with its fifth and octave, breathing slowly) under the voice. A tail is added so the
// echo dies away instead of being cut off. Deterministic: the same words always come out the same.
export function dungeon(wav, { wet = 0, room = 0.8, damp = 0.45, echo = 0, drone = 0.03, bass = 0.5, tailSec = 0.25, targetRms = 0.13 } = {}) { // echo and reverb off for good (Horace 12/12)
  const b = Buffer.from(wav);
  if (b.length < 48 || b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(20) !== 3 || b.readUInt16LE(34) !== 32 || b.readUInt16LE(22) !== 1) return b;
  const rate = b.readUInt32LE(24), start = 44, n = Math.floor((b.length - start) / 4);
  const total = n + Math.round(tailSec * rate);
  const x = new Float32Array(total);
  for (let i = 0; i < n; i++) x[i] = b.readFloatLE(start + i * 4);
  const scale = rate / 44100, pre = Math.round(0.03 * rate);
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => ({ buf: new Float32Array(Math.max(1, Math.round(d * scale * 1.25))), i: 0, lp: 0 }));
  const alls = [556, 441, 341, 225].map((d) => ({ buf: new Float32Array(Math.max(1, Math.round(d * scale))), i: 0 }));
  const taps = [[0.38, echo], [0.76, echo * 0.45]].map(([s, g]) => [Math.round(s * rate), g]);
  const out = new Float32Array(total);
  let echoLp = 0, bassLp = 0;
  const bassA = 1 - Math.exp(-2 * Math.PI * 170 / rate); // a low shelf under 170 Hz: more chest in his voice (Horace 12/12)
  for (let i = 0; i < total; i++) {
    bassLp += (x[i] - bassLp) * bassA;
    const inp = (i >= pre ? x[i - pre] : 0) * 0.015;
    let r = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.lp = y * (1 - damp) + c.lp * damp;
      c.buf[c.i] = inp + c.lp * room;
      if (++c.i >= c.buf.length) c.i = 0;
      r += y;
    }
    for (const a of alls) {
      const y = a.buf[a.i];
      a.buf[a.i] = r + y * 0.5;
      if (++a.i >= a.buf.length) a.i = 0;
      r = y - r;
    }
    let e = 0;
    for (const [d, g] of taps) if (i >= d) e += x[i - d] * g;
    echoLp += (e - echoLp) * 0.25; // the far wall swallows the highs
    out[i] = x[i] * 0.85 + bassLp * bass + r * wet * 3 + echoLp;
  }
  // The drone: quiet, fades in, breathes on a slow swell, and fades out over the tail.
  const fadeIn = 0.4 * rate, fadeOut = tailSec * rate;
  for (let i = 0; i < total; i++) {
    const t = i / rate;
    const env = Math.min(1, i / fadeIn) * Math.min(1, (total - i) / fadeOut) * (0.75 + 0.25 * Math.sin(2 * Math.PI * 0.11 * t));
    const tone = Math.sin(2 * Math.PI * 55 * t) + 0.55 * Math.sin(2 * Math.PI * 82.4 * t + 1.1) + 0.4 * Math.sin(2 * Math.PI * 110 * t + 0.4) + 0.15 * Math.sin(2 * Math.PI * 164.8 * t);
    out[i] += drone * env * tone / 2.1;
  }
  const o = Buffer.alloc(start + total * 4);
  b.copy(o, 0, 0, start);
  o.writeUInt32LE(36 + total * 4, 4);
  o.writeUInt32LE(total * 4, 40);
  // Clean level (12/12, Horace: "a little too distorted"): one gain to a steady loudness, held under the peak, no tanh squash.
  let sum = 0, peak = 0;
  for (let i = 0; i < total; i++) { sum += out[i] * out[i]; peak = Math.max(peak, Math.abs(out[i])); }
  const rms = Math.sqrt(sum / Math.max(1, total));
  const g = rms > 0 && peak > 0 ? Math.min(targetRms / rms, 0.95 / peak) : 1;
  for (let i = 0; i < total; i++) o.writeFloatLE(out[i] * g, start + i * 4);
  return o;
}
let kokoro = null;
let kokoroQueue = Promise.resolve();
async function kokoroModel() {
  if (!kokoro) {
    kokoro = (async () => {
      // kokoro-js loads phonemizer, whose crash handlers would turn any error into a silent exit 7.
      const { KokoroTTS } = await withoutForeignCrashHandlers(() => import('kokoro-js'));
      // fp32, not q8 (12/12): on this CPU the full model is ~3x faster (a 100-character sentence 1.4 s instead of 4 s)
      // for ~240 MB more memory. KOKORO_DTYPE overrides it.
      return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: process.env.KOKORO_DTYPE || 'fp32', device: 'cpu' });
    })().catch((e) => { kokoro = null; throw e; });
  }
  return kokoro;
}
/** { ok: true, audio: Buffer (wav), type } or { ok: false, status, error }. */
// Short lines repeat ("On it, Neo.", "Okay, Neo."), so their audio is kept (12/12): a repeat plays at once instead of
// waiting ~0.5 s for Kokoro. Only lines up to 60 characters, newest 200 kept.
const KOKORO_CACHE = new Map();
const KOKORO_CACHE_MAX = 200, KOKORO_CACHE_CHARS = 60;
export function synthesizeKokoro(text, voice, speed) {
  const key = String(text).length <= KOKORO_CACHE_CHARS ? `${voice}|${speed ?? ''}|${text}` : null;
  if (key && KOKORO_CACHE.has(key)) {
    const hit = KOKORO_CACHE.get(key);
    KOKORO_CACHE.delete(key); KOKORO_CACHE.set(key, hit); // newest last
    return Promise.resolve(hit);
  }
  const p = synthesizeKokoroNow(text, voice, speed);
  if (key) p.then((r) => { if (!r.ok) return; KOKORO_CACHE.set(key, r); if (KOKORO_CACHE.size > KOKORO_CACHE_MAX) KOKORO_CACHE.delete(KOKORO_CACHE.keys().next().value); });
  return p;
}
function synthesizeKokoroNow(text, voice, speed) {
  const v = KOKORO_IDS.has(voice) ? voice : 'af_heart';
  const [base, ...mods] = v.split('~');
  const factor = Number(mods.find((m) => /^\d/.test(m))) || 1;
  const gravel = (Number((mods.find((m) => m.startsWith('r')) || '').slice(1)) || 0) / 100;
  const run = async () => {
    try {
      const tts = await kokoroModel();
      // Speak a little faster before deepening, so the slowed result keeps a natural pace.
      const sp = Math.min(1.4, Math.max(0.6, (Number(speed) || 1) / Math.sqrt(factor)));
      const out = await tts.generate(String(text).slice(0, 1000), { voice: base, speed: sp });
      const dm = mods.includes('dm');
      const raw = rasp(Buffer.from(out.toWav()), gravel);
      const wav = dm ? raw : louden(raw); // the DM's level is set cleanly inside dungeon(), never squashed twice
      const deep = factor < 1 ? deepen(wav, factor) : wav;
      return { ok: true, audio: dm ? dungeon(deep) : deep, type: 'audio/wav' };
    } catch (e) { return { ok: false, status: 500, error: `Kokoro: ${e.message}` }; }
  };
  const p = kokoroQueue.then(run, run);
  kokoroQueue = p.catch(() => {});
  return p;
}
/** Warm the model up in the background so the first reply doesn't wait 15 seconds. */
export function warmKokoro() { kokoroModel().catch((e) => console.warn('  Kokoro warm-up:', e.message)); }
