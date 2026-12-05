// One voice-over line in a designed voice (the Oracle, Trinity, Pappy, the Workshop Oracle), free and local.
//   node scripts/commercials/say.mjs <voice-id> <out.wav> "text"
//   node scripts/commercials/say.mjs --line <out.wav> '{"voice","text","style","speed","stress"}'
// --line (the Studio, 12/4): read with his direction through the Studio's own reader, so a line he already heard in
// the Control Room's rough cut comes straight from its cache: the take he approved is the take that airs.
import fs from 'node:fs';
import { synthesizeDesigned } from '../../server/tts.js';

const args = process.argv.slice(2);
let r;
if (args[0] === '--line') {
  const { studioSay } = await import('../../server/tv-studio.js');
  r = await studioSay(JSON.parse(args[2] || '{}'));
  if (r.ok) console.error(r.cached ? 'the take from the Studio preview' : 'a new take');
  args.splice(0, 1, '');
} else r = await synthesizeDesigned(args.slice(2).join(' '), args[0], 1);
const out = args[1];
if (!r.ok) { console.error(r.error); process.exit(1); }
fs.writeFileSync(out, r.audio);
console.log('ok', out, r.audio.length);
process.exit(0);
