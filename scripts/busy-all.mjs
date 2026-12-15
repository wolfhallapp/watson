// Prints whether each agent is busy right now (used before a restart).
// Usage (in WSL): node scripts/busy-all.mjs [agent ...]
// 12/15 (Night Shift; a restart cut off Morpheus mid-answer on Horace's phone 12/14): every live agent by default, plus
// the app questions the server is answering right now (the Line and its hub, the Workshop Helper, the Accountant,
// Taylor's Trinity), read from the Oracle's welcome as one "<lane>: BUSY" line each, or "helpers: idle".
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const AGENTS = ['oracle', 'architect', 'trinity', 'morpheus', 'keymaster', 'persephone'];

/** The lines one agent's welcome gives. A server older than 12/15 sends no `helpers`: nothing to wait for there. */
export function welcomeLines(m) {
  const out = [`${m.agent}: ${m.status?.busy ? 'BUSY' : 'idle'}`];
  if (m.agent !== 'oracle') return out;
  const lanes = Object.entries(m.helpers || {}).filter(([, n]) => n > 0);
  if (!lanes.length) out.push('helpers: idle');
  for (const [lane, n] of lanes) out.push(`${lane}: BUSY (${n} question${n === 1 ? '' : 's'} being answered)`);
  return out;
}

async function main() {
  const { WebSocket } = await import('ws');
  const env = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8');
  const token = env.match(/^WATSON_TOKEN=(.+)$/m)[1].trim();
  const port = (env.match(/^WATSON_PORT=(\d+)$/m) || [, '8787'])[1];
  const one = (agent) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?agent=${agent}`, { headers: { Origin: `http://127.0.0.1:${port}` } });
    const t = setTimeout(() => { ws.terminate(); resolve([`${agent}: no answer`]); }, 8000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token, clientId: 'busy-check' })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'welcome') { clearTimeout(t); ws.close(); resolve(welcomeLines(m)); } });
    ws.on('error', () => { clearTimeout(t); resolve([`${agent}: error`]); });
  });
  for (const a of process.argv.slice(2).length ? process.argv.slice(2) : AGENTS) for (const l of await one(a)) console.log(l);
  process.exit(0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) await main();
