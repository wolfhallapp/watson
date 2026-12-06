// The Voice Booth (12/6/2026, Horace: "set it all up here where I could hit record and record the line I want, and see
// some voice notes for each thing as I go along"). A recording page for a voice script (first one: LIBERTY HELL ep 1).
//   Scripts: every ~/.oracle-private/voices/lh/*-voice-scripts.md (sorted by name, merged), each refreshed from a newer
//            Desktop copy of the same name (Cowork writes them there). The scripts are R-rated and private: they never go in this public repo.
//   Takes:   ~/.oracle-private/voices/lh/lh-<character>-<line>-t<N>.wav, 16-bit mono WAV made in the browser.
//   Notes:   ~/.oracle-private/voices/lh/booth.json  {takes: {file: {keep, bad}}, notes: {lineId: text}}
// Routes (his token only): GET /booth/script, POST /booth/take?id=, GET /booth/audio/<file>.wav?t=, POST /booth/mark,
// POST /booth/note. Nothing is ever deleted here: a bad take is only marked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PRIVATE = process.env.MORPHEUS_DIR || path.join(os.homedir(), '.oracle-private');
export const BOOTH_DIR = process.env.BOOTH_DIR || path.join(PRIVATE, 'voices', 'lh');
const DESKTOP = process.env.BOOTH_DESKTOP || '/mnt/c/Users/Owner/Desktop';
const SCRIPT_RE = /-voice-scripts\.md$/;
const MAX_TAKE = 40 * 1024 * 1024; // about 7 minutes of 48 kHz mono
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+){1,3}$/;
const FILE_RE = /^lh-[a-z0-9-]+-t\d{1,3}\.wav$/;

const clean = (s) => String(s || '').replace(/\*\*|\*/g, '').trim();
const slugOf = (name) => {
  const s = name.toLowerCase().replace(/^(the|senator|doctore|nonna)\s+/, '').split(/\s+the\s+/)[0].trim().split(/\s+/);
  return s[s.length - 1].replace(/[^a-z0-9]/g, '') || 'x';
};
const pad = (n) => String(n).padStart(2, '0');

/** Parses a Cowork voice script (markdown) into characters and lines. */
export function parseScript(md) {
  const out = { title: '', intro: [], characters: [], general: [] };
  let cur = null, inGeneral = false;
  const extras = (c, text) => {
    // "Extras: two kisses on his bicep ("mwah"), a grunt as he stands, ..." -> one recordable line each
    const parts = text.split(/,\s*(?![^(]*\))/).map((p) => p.trim()).filter(Boolean);
    for (const p of parts) {
      const n = c.lines.filter((l) => l.kind === 'extra').length + 1;
      c.lines.push({ id: `${c.slug}-x${n}`, kind: 'extra', num: `Extra ${n}`, dir: '', text: p.replace(/\.$/, '') });
    }
  };
  for (const raw of String(md).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === '---') continue;
    if (/^#\s/.test(line)) { out.title = line.replace(/^#\s+/, ''); continue; }
    const h = line.match(/^##\s+(?:\d+\.\s*)?(.+?)(?:\s*\((.+)\))?$/);
    if (h) {
      inGeneral = false;
      const name = h[1].trim(), sounds = /^sounds?$/i.test(name);
      cur = { slug: sounds ? 'sounds' : slugOf(name), name, desc: h[2] || '', lines: [], notes: [], choices: '', sounds };
      out.characters.push(cur);
      continue;
    }
    if (/^\*\*General choices/i.test(line)) { inGeneral = true; cur = null; continue; }
    if (inGeneral) { const g = line.match(/^\d+\.\s*(.+)$/); if (g) out.general.push(clean(g[1])); continue; }
    if (!cur) { out.intro.push(clean(line)); continue; }
    let m;
    if ((m = line.match(/^\*\*Voice choices:\*\*\s*(.+)$/i))) { cur.choices = clean(m[1]); continue; }
    if ((m = line.match(/^Extras?:\s*(.+)$/i))) {
      const d = m[1].match(/^\((.+?)\)\s*(.+)$/);
      if (d) { const n = cur.lines.filter((l) => l.kind === 'extra').length + 1; cur.lines.push({ id: `${cur.slug}-x${n}`, kind: 'extra', num: `Extra ${n}`, dir: d[1], text: d[2].replace(/\.$/, '') }); }
      else extras(cur, m[1]);
      continue;
    }
    if ((m = line.match(/^Note:\s*(.+)$/i))) { cur.notes.push(clean(m[1])); continue; }
    if (cur.sounds && (m = line.match(/^-\s*([^:]+):\s*(.+)$/))) {
      cur.lines.push({ id: `${slugOf(m[1])}-s1`, kind: 'sound', num: m[1].trim(), dir: '', text: m[2].trim() });
      continue;
    }
    if ((m = line.match(/^(\d+)\.\s*(?:\((.+?)\)\s*)?(.+)$/))) {
      cur.lines.push({ id: `${cur.slug}-${pad(m[1])}`, kind: 'line', num: `Line ${m[1]}`, dir: m[2] || '', text: m[3].trim().replace(/^"(.*)"$/, '$1') });
      continue;
    }
    cur.notes.push(clean(line));
  }
  return out;
}

function scripts(dir) {
  try { return fs.readdirSync(dir).filter((n) => SCRIPT_RE.test(n)).map((n) => ({ n, f: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs })); }
  catch { return []; }
}

/** Brings in any newer Desktop copies, then returns every private script file (by name; each adds its own characters). */
function scriptFiles() {
  fs.mkdirSync(BOOTH_DIR, { recursive: true });
  const mine = new Map(scripts(BOOTH_DIR).map((x) => [x.n, x]));
  for (const d of scripts(DESKTOP)) {
    const p = mine.get(d.n);
    if (p && p.t >= d.t) continue;
    const to = path.join(BOOTH_DIR, d.n);
    fs.copyFileSync(d.f, to);
    fs.utimesSync(to, new Date(), new Date(d.t));
  }
  return scripts(BOOTH_DIR).sort((a, b) => a.n.localeCompare(b.n));
}

const metaFile = () => path.join(BOOTH_DIR, 'booth.json');
function readMeta() { try { const m = JSON.parse(fs.readFileSync(metaFile(), 'utf8')); return { takes: m.takes || {}, notes: m.notes || {} }; } catch { return { takes: {}, notes: {} }; } }
function writeMeta(m) { const tmp = metaFile() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(m, null, 1)); fs.renameSync(tmp, metaFile()); }

/** Every take on disk, by line id: [{file, n, at, bytes, seconds, keep, bad}]. */
export function listTakes() {
  const meta = readMeta(), by = {};
  let names = [];
  try { names = fs.readdirSync(BOOTH_DIR).filter((n) => FILE_RE.test(n)); } catch {}
  for (const file of names) {
    const m = file.match(/^lh-(.+)-t(\d+)\.wav$/);
    const st = fs.statSync(path.join(BOOTH_DIR, file));
    (by[m[1]] ||= []).push({ file, n: Number(m[2]), at: st.mtime.toISOString(), bytes: st.size, seconds: wavSeconds(path.join(BOOTH_DIR, file)), ...(meta.takes[file] || {}) });
  }
  for (const k of Object.keys(by)) by[k].sort((a, b) => a.n - b.n);
  return by;
}

function wavSeconds(f) {
  try {
    const fd = fs.openSync(f, 'r'), b = Buffer.alloc(44); fs.readSync(fd, b, 0, 44, 0); fs.closeSync(fd);
    const rate = b.readUInt32LE(28); // bytes per second
    return rate ? Math.round(((fs.statSync(f).size - 44) / rate) * 10) / 10 : null;
  } catch { return null; }
}

export function scriptState() {
  const files = scriptFiles();
  if (!files.length) return { script: null, takes: {}, notes: {}, folder: BOOTH_DIR };
  const parts = files.map((x) => parseScript(fs.readFileSync(x.f, 'utf8')));
  const seen = new Set(), characters = [];
  for (const c of parts.flatMap((p) => p.characters)) { if (seen.has(c.slug)) continue; seen.add(c.slug); characters.push(c); }
  const script = { files: files.map((x) => x.n), updated: new Date(Math.max(...files.map((x) => x.t))).toISOString(),
    title: parts.map((p) => p.title).filter(Boolean)[0] || 'Voice script', intro: parts.flatMap((p) => p.intro), characters, general: parts.flatMap((p) => p.general) };
  return { script, takes: listTakes(), notes: readMeta().notes, folder: BOOTH_DIR };
}

/** Saves one take for a line id; returns its file name. */
export function saveTake(id, buf) {
  if (!ID_RE.test(id)) throw Object.assign(new Error('bad line id'), { status: 400 });
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw Object.assign(new Error('not a WAV file'), { status: 400 });
  fs.mkdirSync(BOOTH_DIR, { recursive: true });
  const have = (listTakes()[id] || []).map((t) => t.n);
  const n = (have.length ? Math.max(...have) : 0) + 1;
  const file = `lh-${id}-t${n}.wav`;
  fs.writeFileSync(path.join(BOOTH_DIR, file), buf, { flag: 'wx' });
  return file;
}

export function markTake(file, { keep, bad } = {}) {
  if (!FILE_RE.test(file) || !fs.existsSync(path.join(BOOTH_DIR, file))) throw Object.assign(new Error('no such take'), { status: 404 });
  const meta = readMeta();
  const id = file.replace(/-t\d+\.wav$/, '');
  if (keep) for (const k of Object.keys(meta.takes)) if (k.startsWith(id + '-t')) delete meta.takes[k].keep; // one keeper per line
  const t = { ...(meta.takes[file] || {}) };
  if (keep !== undefined) { if (keep) { t.keep = true; delete t.bad; } else delete t.keep; }
  if (bad !== undefined) { if (bad) { t.bad = true; delete t.keep; } else delete t.bad; }
  meta.takes[file] = t;
  writeMeta(meta);
  return t;
}

export function saveNote(id, text) {
  if (!ID_RE.test(id)) throw Object.assign(new Error('bad line id'), { status: 400 });
  const meta = readMeta();
  const s = String(text || '').trim().slice(0, 2000);
  if (s) meta.notes[id] = s; else delete meta.notes[id];
  writeMeta(meta);
  return s;
}

/** HTTP. authOk(req) checks the Bearer token; tokenOk(t) checks a token from the URL (audio tags can't send headers). */
export async function handleBooth(req, res, url, { authOk, tokenOk, json, readJson, headers }) {
  const p = url.pathname;
  const audio = p.match(/^\/booth\/audio\/(lh-[a-z0-9-]+-t\d{1,3}\.wav)$/);
  if (audio) {
    if (!tokenOk(url.searchParams.get('t') || '')) { res.writeHead(401, headers).end('bad token'); return; }
    const f = path.join(BOOTH_DIR, audio[1]);
    if (!fs.existsSync(f)) { res.writeHead(404, headers).end('Not found'); return; }
    res.writeHead(200, { ...headers, 'Content-Type': 'audio/wav', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  if (!authOk(req)) { json(res, 401, { error: 'bad token' }); return; }
  if (req.method === 'GET' && p === '/booth/script') { json(res, 200, scriptState()); return; }
  if (req.method === 'POST' && p === '/booth/take') {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_TAKE) { json(res, 413, { error: 'take too long' }); return; } chunks.push(c); }
    const file = saveTake(String(url.searchParams.get('id') || ''), Buffer.concat(chunks));
    json(res, 200, { file, takes: listTakes() });
    return;
  }
  if (req.method === 'POST' && p === '/booth/mark') {
    const b = await readJson(req, 2000);
    markTake(String(b.file || ''), { keep: b.keep, bad: b.bad });
    json(res, 200, { takes: listTakes() });
    return;
  }
  if (req.method === 'POST' && p === '/booth/note') {
    const b = await readJson(req, 8000);
    json(res, 200, { note: saveNote(String(b.id || ''), b.text) });
    return;
  }
  json(res, 404, { error: 'not found' });
}
