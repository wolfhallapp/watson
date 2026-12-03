#!/usr/bin/env node
// Re-signs the Oracle's core (data/oracle-self/core.md) after Horace edits it by hand. Run it yourself, in a real
// terminal, from the watson folder (WSL):   node scripts/oracle-self-sign.mjs
// It shows the core and its fingerprint, and signs only when you type "sign". It refuses to run without a terminal,
// so no agent (the Oracle included) can run it for you. The Oracle won't start while the core is unsigned.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.ORACLE_SELF_DIR || path.join(ROOT, 'data', 'oracle-self');
const core = path.join(dir, 'core.md'), sigFile = path.join(dir, 'core.sig');

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('This only runs in a real terminal, typed by Horace. Nothing was signed.');
  process.exit(2);
}
let text;
try { text = fs.readFileSync(core, 'utf8'); } catch { console.error(`No core at ${core}.`); process.exit(1); }
const hash = crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
let old = null; try { old = JSON.parse(fs.readFileSync(sigFile, 'utf8')); } catch {}

console.log(`\n----- ${core} -----\n${text}\n-----`);
console.log(`Fingerprint now:    ${hash}`);
console.log(`Last signed:        ${old?.sha256 || '(never)'}${old?.signedAt ? `  on ${old.signedAt}` : ''}`);
if (old?.sha256 === hash) { console.log('\nThe core is already signed and unchanged. Nothing to do.'); process.exit(0); }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = (await rl.question('\nType "sign" to make this her core (anything else cancels): ')).trim();
rl.close();
if (answer !== 'sign') { console.log('Cancelled. Nothing was signed.'); process.exit(1); }
const tmp = sigFile + '.tmp';
fs.writeFileSync(tmp, JSON.stringify({ sha256: hash, signedAt: new Date().toISOString(), by: 'Horace (by hand)', previous: old?.sha256 || null }, null, 2) + '\n', { mode: 0o600 });
fs.renameSync(tmp, sigFile);
console.log('Signed. Restart the Oracle to load her new core.');
