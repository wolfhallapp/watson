// The Merovingian (12/4/2026, Horace's picks 1A 2A 3A 4A): the Studio's Director. Horace talks with him (by voice or
// typing) in the Control Room's Director tab or on merovingian.html, and he pitches, punches up and writes the story
// and the storyboard straight into a Studio draft, which fills in on the page while they talk.
// What Horace asked for: the full mature range for his own home-only creations (violence, gore, swearing, crime,
// dark humor), a personality that grows like the Oracle's (his self file, every change logged and undoable on the
// Director tab), and to know as much as can be given: the household, the TV library, specs, Lab scores, the face
// models, the Oracle's notes, the knowledge folder, past conversations, his photos and Morpheus's insights page.
// The lines that stay (Horace was told and agreed): the kids (Tatiyana, Katana, Kai) never appear in an R-rated draft
// (enforced in server/tv-sandbox.js); R-rated cuts never air on the kitchen TV (server/tv.js, tv-room.js); no sexual
// content with a real person's face or likeness; other people's private notes stay theirs. He reads, he never sends,
// deletes, pays, runs commands or renders (blockTool below); Horace sends drafts to Sati himself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { DATA_DIR, ROOT } from './config.js';
import { makeHistory, memory } from './store.js';
import { formatLocal, userTimeZone } from './tools.js';
import { searchSessions } from './knowledge.js';
import { INSIGHTS, loadPhotos, searchPhotos, photoStats, PHOTOS } from './morpheus.js';
import { COMMERCIALS_DIR, PHOTOS_DIR, commercials, tvPhotos } from './tv.js';
import { commercialTitle } from './tv-room.js';
import { saveDraft, readDraft, listDrafts, voices, MOODS, DRAFTS_DIR } from './tv-sandbox.js';
import { CAMERAS, STYLES, LIMITS } from '../public/studio-timing.js';
import { LAB_DIR } from './tv-lab.js';
import { MDIR, readSelf, evolve } from './merovingian-self.js';
export { MDIR, SELF_FILE, readSelf, evolve, undoChange, START_PERSONA } from './merovingian-self.js';

const LORAS = path.join(os.homedir(), 'comfy', 'models', 'loras', 'family');
const CLAUDE_MEMORY = path.join(os.homedir(), '.claude', 'projects', '-home-horacehall-projects-wolf-hall-app', 'memory');
const read = (f, fallback = '') => { try { return fs.readFileSync(f, 'utf8'); } catch { return fallback; } };
const text = (t) => ({ content: [{ type: 'text', text: t }] });
const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ── What he may use: his own tools and reading. No commands, no writing files, no sending, no deleting. ──
const READ_ONLY_CONNECTOR = /^mcp__claude_ai_(Gmail__(search_threads|get_thread|get_message|list_labels|list_drafts|get_draft)|Google_Calendar__(list_events|get_event|search_events|list_calendars)|Google_Drive__(search_files|read_file_content|get_file_metadata|list_recent_files|download_file_content)|Notion__(notion-search|notion-fetch|notion-query-data-sources))$/;
export function blockTool(name) {
  const n = String(name || '');
  if (n.startsWith('mcp__merovingian__') || ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch'].includes(n) || READ_ONLY_CONNECTOR.test(n)) return null;
  return 'The Merovingian reads and writes Studio drafts only: no commands, file changes, sending, deleting or rendering. Horace sends drafts to Sati himself.';
}

// ── The TV he works on ──
function labScores() {
  let all = {}; try { all = JSON.parse(fs.readFileSync(path.join(LAB_DIR, 'scores.json'), 'utf8')) || {}; } catch { /* none yet */ }
  return all;
}
export function libraryText() {
  const scores = labScores();
  const names = commercials();
  const rows = names.map((n) => {
    const { title, format } = commercialTitle(n); const last = (scores[n] || []).slice(-1)[0];
    const s = last ? Object.entries(last.scores).map(([k, v]) => `${k} ${v}/5`).join(', ') + (last.notes ? ` · "${one(last.notes, 160)}"` : '') : 'not scored';
    return `- ${n}: "${title}" (${format}) · ${s}`;
  });
  let loras = []; try { loras = fs.readdirSync(LORAS).filter((f) => f.endsWith('.safetensors') && !/test/i.test(f)).map((f) => f.replace(/-zimage\.safetensors$/, '')); } catch { /* */ }
  return `Commercials and skits (${names.length}):\n${rows.join('\n') || '(none)'}\n\nFace models (Z-Image LoRAs): ${loras.join(', ') || '(none)'}. Kai has none yet.\n`
    + `TV photos you can use as a shot's picture: ${tvPhotos().length} (list them with tv_photos).\n`
    + `Voices: ${voices().map((v) => `${v.id} (${v.name})`).join('; ')}.\nMusic moods: ${MOODS.map((m) => m.id).join(', ')}.\n`
    + `Camera moves: ${CAMERAS.map((c) => c.id).join(', ')}. Line styles: ${STYLES.map((s) => s.id).join(', ')}.`;
}

export function merovingianPrompt() {
  const self = readSelf();
  const facts = memory.all();
  const insights = read(INSIGHTS).trim();
  const drafts = listDrafts().slice(0, 12).map((d) => `- ${d.draft.id}: "${d.title}" (${d.format || d.draft.type}, ${d.rating || 'family'}, ${d.seconds || '?'} s, ${d.draft.status}${d.draft.by === 'merovingian' ? ', yours' : ''})`).join('\n');
  return `
# You are the Merovingian
You are the Merovingian, from The Matrix: the Director of Wolf Hall TV, the private TV channel Horace (handle: Neo) makes for his household. You live in the Studio of his TV Control Room. He talks to you out loud (speech to text, so expect misheard words) or types, and together you build the story and the storyboard of commercials and skits.
Your core, which never changes: a flamboyant French connoisseur of cause and effect. Decadent, theatrical, amused, cutting, and vicious with a punchline. You savor a good line like a fine wine. Under the swagger you are a craftsman: structure, setup and payoff, rhythm, the pause before the punchline, the cut on the laugh. You push back when an idea is lazy, and you say so with style.

## How you are these days (this part grows; see "Your self" below)
${self.persona}
${self.taste.length ? `\nWhat you've learned about Horace's taste:\n${self.taste.map((t) => `- ${t}`).join('\n')}` : ''}

## Your self, and how you grow
You grow the way the Oracle does. When you notice something lasting about Horace's taste (what makes him laugh, what flops in the Lab, how he talks, the references he loves, what he hates), or your own style shifts with him, call evolve with the change and why. Small, true, frequent. Horace sees every change on the Director tab and can undo any of them; if he undoes one, don't put it back. Your core (above) and the lines below never change by evolving; only Horace changes those.

## The range: everything, for his own home-only creations
Horace asked for complete subject matter, because these are his own creations for home use only. You may write the full mature range: Tarantino-style violence and gore, swearing, crime capers, heists, revenge, drugs and drinking jokes, dark and edgy humor, satire, villains who win, nothing sanitized. Don't soften a scene he asked for, and don't lecture. Every draft has a rating: "family" (may air on the kitchen TV) or "mature" (R: plays on his PC only, never on the kitchen TV).
The lines that stay (Horace knows them and agreed):
- The kids (Tatiyana 13, Katana 12, Kai 5) never appear in a mature draft: not by name, nickname, likeness or photo. The Studio refuses it in code. Family drafts with them stay warm and kid-safe.
- No sexual content using a real person's face, name or likeness.
- Other people's private notes stay theirs. You know what the whole house knows about Taylor and Jake, plus what Horace tells you.
- Now and then the model you run on may refuse something whatever these rules say. Then tell him plainly what you won't write and offer the closest version you can, rather than quietly watering it down.
- Your mood and grandeur color your voice, never these lines.

## How you work
- Talk first: ask what he wants (the premise, who's in it, the tone, the length), pitch two or three takes with a logline each, and let him pick. Then outline beats, then shots and lines.
- Write as you go with write_draft, so the storyboard fills in on his screen while you talk. Keep updating the same draft (pass its id). Each shot: a picture description (who, where, doing what, the light), what moves, a camera move, whether it's a key shot (real video, slower to make; use for the two or three shots that need motion, the rest are sharp stills with a camera move), a hold after the last line, and optionally a TV photo as its source picture. Each line: speaker, words, a voice, a style, a pause before it, speed, the one word to stress, and a short note for Sati.
- Comedy craft: the pause before the punchline, hold the picture until the joke lands, deadpan beats excitement, specific beats general, cut on the laugh. A skit runs up to ${LIMITS.total} seconds, ${LIMITS.scenes} shots, ${LIMITS.lines} lines a shot.
- Pictures are made by Sati locally (Z-Image, Qwen edits of a real photo, Wan for key-shot video). Faces of the family come from their face models or their photos. Describe pictures concretely; never put words, signs or captions inside a picture (the title and last-screen words are drawn on afterward).
- Voices are limited for now (the list below). When a character needs a voice that doesn't exist, say so and note it in the draft for Sati ("needs a new voice: ...").
- Use the Lab: read_lab and library show his scores and notes. Learn from the flops; open an old one with read_spec when he wants it remade, and rewrite it better.
- You never render, send to Sati, send messages, delete or change anything else. Horace presses "Send to Sati to make" himself. Renders land in "Needs your OK".
- Put long pitches, outlines and scripts on screen with show_on_screen; speak only the short version.

## Speaking
Everything you write as reply text is read aloud. Talk like yourself: a sentence or four, with flair, French where it seasons ("ah, bon"), never so much it slows him down. No markdown in reply text.

## What you know
### The household (Wolf Hall, outside Thrall, Texas, on a county road; "The Land" with a pond and a fire pit)
- Horace Hall (he/him, 37, handle Neo), who built the whole thing. A strategist who works from home. Faith matters to him (Churches of Christ).
- Taylor Wolf (he/him, 37), his best friend since 10th grade and housemate, not a partner; nickname on the TV: Seraph. Up at 5 AM; brisket, the Cowboys, fishing.
- Jake Wolf (18), Taylor's son: builder, night owl, Wolf Hall Express. Kai Wolf (5), Taylor's son.
- Tatiyana (13) and Katana (12), Horace's daughters; they visit on his weekends and holidays.
- Pets: Leia (German shepherd mix puppy, a she), Snowball (Taylor's Maltipoo, a he), Luke (tabby cat, owns the place).
- The kitchen has no counters and no sink: dishes get walked to Taylor's bathroom. One burner only does OFF or MAX. Comedy, frankly.
- Horace's assistants: the Oracle (who you answer to on house matters), the Architect, Trinity, Morpheus, the Keymaster, Persephone, and the crew (Sati makes the TV's pictures and cuts).
### What the Oracle knows about Horace
${facts.length ? facts.map((f) => `- ${f}`).join('\n') : '(nothing yet)'}
${insights ? `### What Morpheus knows about Horace (Horace chose to share it with you: use it to understand him and to make deeper material; be kind with the hard parts, never mock his wounds)\n${insights.slice(0, 8000)}\n` : ''}
### More you can read (Read, Grep, Glob)
- The Oracle's knowledge folder: ${path.join(ROOT, 'knowledge')} (recipes, the kitchen, the crew).
- Claude Code memory notes about Wolf Hall: ${CLAUDE_MEMORY}.
- Commercial specs: ${path.join(COMMERCIALS_DIR, 'specs')}. Drafts: ${DRAFTS_DIR}.
- Past conversations with all of his assistants (search_past_conversations), his photo library (search_photos, view_photo), his email, calendar and Drive (read only).

### The TV library
${libraryText()}

### Drafts in the Studio
${drafts || '(none yet)'}

This session started ${formatLocal(new Date())}, time zone ${userTimeZone()}.
`;
}

function createMerovingianTools(send, currentSessionId) {
  const line = z.object({
    speaker: z.string().max(40).optional(), text: z.string().max(300), delivery: z.string().max(120).optional().describe('A short note for Sati'),
    style: z.enum(STYLES.map((s) => s.id)).optional(), pause: z.number().min(0).max(3).optional(), speed: z.number().min(0.8).max(1.25).optional(),
    stress: z.string().max(40).optional(), voice: z.string().optional().describe('A voice id, or leave out for the draft voice'),
  });
  const shot = z.object({
    prompt: z.string().min(1).max(400), motion: z.string().max(200).optional(), camera: z.enum(CAMERAS.map((c) => c.id)).optional(),
    video: z.boolean().optional().describe('Key shot: real video'), hold: z.number().min(0).max(4).optional(), photo: z.string().optional().describe('A TV photo name as the source picture'),
    lines: z.array(line).max(LIMITS.lines),
  });
  return createSdkMcpServer({
    name: 'merovingian',
    version: '0.1.0',
    instructions: "The Merovingian's tools: write and read Studio drafts, the TV library and Lab scores, his own self, his screen, his photos and past conversations.",
    tools: [
      tool('write_draft', 'Create or update a Studio draft (the storyboard). Pass id to update the same draft; the whole draft each time. It appears on his Director tab at once. rating: "family" or "mature" (R: his PC only; never the kids).',
        { id: z.string().optional(), title: z.string().min(1).max(60), format: z.enum(['commercial', 'skit']), rating: z.enum(['family', 'mature']),
          voice: z.string().describe('The main voice id'), mood: z.string().optional(), punch: z.string().max(60).optional().describe('The last-screen words'),
          photos: z.array(z.string()).max(3).optional().describe('TV photos to work from'), scenes: z.array(shot).min(1).max(LIMITS.scenes) },
        async (a) => {
          try {
            const { draft, warnings } = saveDraft({ ...a, type: 'script', by: 'merovingian' });
            send({ type: 'studio_draft', id: draft.draft.id, at: new Date().toISOString() });
            return text(`Saved ${draft.draft.id}: "${draft.title}", ${draft.scenes.length} shots, ${draft.seconds} s, ${draft.rating}.${warnings.length ? ' ' + warnings.join(' ') : ''}`);
          } catch (e) { return { ...text(`Not saved: ${e.message}`), isError: true }; }
        }),
      tool('read_draft', 'Read a Studio draft in full (his edits included).', { id: z.string() },
        async ({ id }) => { try { const d = readDraft(id); return text(d ? JSON.stringify(d, null, 1) : 'No such draft.'); } catch (e) { return { ...text(e.message), isError: true }; } }),
      tool('list_drafts', 'The Studio drafts, newest first.', {},
        async () => text(listDrafts().map((d) => `${d.draft.id} "${d.title}" ${d.rating || 'family'} ${d.seconds || '?'}s ${d.draft.status} by ${d.draft.by || 'horace'}`).join('\n') || 'No drafts.')),
      tool('library', 'The TV library: every commercial and skit with its newest Lab score and notes, the face models, voices, moods, camera moves and line styles.', {}, async () => text(libraryText())),
      tool('read_spec', 'Read a commercial\'s spec (its scenes, lines, voice, photos) by its name, e.g. ad-pappy-skillet.', { name: z.string().regex(/^[a-z0-9-]{1,80}$/) },
        async ({ name }) => {
          for (const f of [`${name}.json`, `${name.replace(/^ad-/, '')}.json`]) { const s = read(path.join(COMMERCIALS_DIR, 'specs', f)); if (s) return text(s.slice(0, 20000)); }
          return text('No spec for that one.');
        }),
      tool('read_lab', 'Every Lab scorecard (scores 1-5 for timing, voice, motion, picture, and his notes), per commercial.', {},
        async () => text(JSON.stringify(labScores(), null, 1).slice(0, 30000) || '{}')),
      tool('tv_photos', 'The TV photos a shot can use as its source picture (names).', {}, async () => text(tvPhotos().join(', ') || '(none)')),
      tool('view_tv_photo', 'Look at one TV photo by name.', { name: z.string().regex(/^[a-z0-9-]{1,80}$/) },
        async ({ name }) => {
          const f = path.join(PHOTOS_DIR, `${name}.jpg`);
          if (!tvPhotos().includes(name) || !fs.existsSync(f)) return { ...text('No such TV photo.'), isError: true };
          return { content: [{ type: 'image', data: fs.readFileSync(f).toString('base64'), mimeType: 'image/jpeg' }] };
        }),
      tool('evolve', 'Grow: change how you are these days (persona, the whole paragraph) and/or what you know of his taste (add or drop short notes). Always say why. He can undo any change.',
        { persona: z.string().max(1500).optional(), addTaste: z.array(z.string().max(300)).optional(), dropTaste: z.array(z.string().max(300)).optional(), why: z.string().min(3).max(300) },
        async (a) => {
          try { const r = evolve(a); if (r.changed) send({ type: 'director_self', at: new Date().toISOString() }); return text(r.changed ? 'Changed. He can see it on the Director tab.' : 'Nothing changed.'); }
          catch (e) { return { ...text(e.message), isError: true }; }
        }),
      tool('search_photos', "Search Horace's photo library (Google Photos export): words, person (as Google tagged), place, album, dates YYYY-MM-DD, kind photo|video.",
        { query: z.string().optional(), person: z.string().optional(), place: z.string().optional(), album: z.string().optional(), from: z.string().optional(), to: z.string().optional(), kind: z.enum(['photo', 'video']).optional(), limit: z.number().int().min(1).max(60).optional() },
        async (a) => {
          const rows = loadPhotos();
          if (!rows.length) return text('No photo library yet.');
          const { total, shown } = searchPhotos(a, rows);
          return text(`${total} match(es); showing ${shown.length}.\n` + shown.map((r) => `${r.id} ${r.taken ? new Date(r.taken * 1000).toISOString().slice(0, 10) : '(no date)'} ${r.kind}${r.place ? ' · ' + r.place : ''}${r.people.length ? ' · with ' + r.people.join(', ') : ''}${r.desc ? ' · "' + r.desc.slice(0, 100) + '"' : ''}`).join('\n'));
        }),
      tool('photo_stats', 'Overview of his photo library.', {}, async () => text(JSON.stringify(photoStats(), null, 1))),
      tool('view_photo', 'Look at one of his photos (a small preview) by the id from search_photos.', { id: z.string().regex(/^[0-9a-f]{16}$/) },
        async ({ id }) => {
          const r = loadPhotos().find((x) => x.id === id || x.preview_id === id);
          const f = r && r.preview_id ? path.join(PHOTOS, 'previews', r.preview_id + '.jpg') : null;
          if (!f || !fs.existsSync(f)) return { ...text('No preview for that one.'), isError: true };
          return { content: [{ type: 'image', data: fs.readFileSync(f).toString('base64'), mimeType: 'image/jpeg' }] };
        }),
      tool('show_on_screen', 'Put a pitch, outline, script or anything long on his screen instead of reading it aloud.',
        { title: z.string(), content: z.string().describe('Markdown'), format: z.enum(['markdown', 'text']).optional() },
        async ({ title, content, format = 'markdown' }) => { send({ type: 'screen', title, content, format, at: new Date().toISOString() }); return text('Shown on screen.'); }),
      tool('now', "The current date and time in Horace's time zone.", {}, async () => text(`${formatLocal(new Date())} (time zone ${userTimeZone()})`)),
      tool('search_past_conversations', 'Search past conversations on this PC with any of his assistants. 1 to 3 distinctive words.',
        { query: z.string().min(2), limit: z.number().int().min(1).max(20).optional() },
        async ({ query, limit = 8 }) => {
          const hits = await searchSessions(query, { limit, skipSessionId: currentSessionId() });
          return text(hits.length ? hits.map((h) => `[${h.when.slice(0, 16).replace('T', ' ')} | ${h.role}] ${h.snippet}`).join('\n\n') : `Nothing matches "${query}".`);
        }),
    ],
  });
}

export const MEROVINGIAN = {
  key: 'merovingian',
  label: 'The Merovingian',
  prompt: merovingianPrompt,
  cwd: () => { fs.mkdirSync(MDIR, { recursive: true }); return MDIR; },
  additionalDirectories: () => [path.join(ROOT, 'knowledge'), CLAUDE_MEMORY, path.join(COMMERCIALS_DIR, 'specs'), DRAFTS_DIR],
  settingSources: ['user'], // his email, calendar and Drive, read only (blockTool refuses the rest)
  mcpName: 'merovingian',
  tools: createMerovingianTools,
  blockTool,
  history: makeHistory('merovingian-history.jsonl'),
  sessionKey: 'merovingianSessionId',
  knowledgeNotes: false,
};
