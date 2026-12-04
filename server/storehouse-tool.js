// Mifune's Storehouse tool (12/3/2026, Horace's 1A): crew sub-runs get no connectors and no Wolf Hall sign-in, so
// Mifune could never change his own record from a sub-run (card o-20261204-ee69fc stopped on a 401). This gives his
// sub-runs exactly two things: read the Storehouse list, and change item counts. Nothing else in Wolf Hall is reachable,
// nothing is deleted, the key stays in this code (the model never sees it), and every change is logged before and after.
// update_counts is one call for the whole batch, so Horace taps once on the PC (approvals.js: "update" = a change).
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { WORKER_URL, workerKey } from './knowledge.js';

/** Only the Storehouse list and one item's row. */
export function storehousePathOk(p) { return p === '/pantry/inventory' || /^\/pantry\/inventory\/[0-9a-f-]{32,36}$/i.test(p); }

export async function storehouseFetch(method, p, body, { fetchImpl = fetch, key = workerKey } = {}) {
  if (!storehousePathOk(p)) throw new Error('The Storehouse tool only reaches the Storehouse list');
  if (!['GET', 'PATCH'].includes(method)) throw new Error('The Storehouse tool only reads and changes counts');
  const k = typeof key === 'function' ? key() : key;
  if (!k) throw new Error('No worker key (.worker-key in the app repo)');
  const r = await fetchImpl(WORKER_URL + p, {
    method, headers: { 'X-Worker-Key': k, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
  });
  const t = await r.text();
  let json = null; try { json = JSON.parse(t); } catch { /* not JSON */ }
  return { status: r.status, body: t, json };
}

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const bad = (r) => (r.status >= 400 || r.json?.ok === false) ? `Error ${r.status}: ${r.json?.error || String(r.body).slice(0, 300)}` : null;

/**
 * The tools. `logFile` gets one JSON line per change (who, card, item, before, after, why), so nothing is lost even
 * if the sub-run's answer is. `card` is the handoff card id.
 */
export function createStorehouseTools({ card = '', logFile, fetcher = storehouseFetch, now = () => new Date() } = {}) {
  const list = async () => {
    const r = await fetcher('GET', '/pantry/inventory');
    const e = bad(r); if (e) throw new Error(e);
    return (r.json?.items || []).map((i) => ({ id: i.id, item: i.item, category: i.category, location: i.location, quantity: i.quantity, unit: i.unit, lowThreshold: i.lowThreshold }));
  };
  return [
    tool('list', 'Read the whole Wolf Hall Storehouse: every item with its id, name, category, location, quantity, unit and low mark.',
      {}, async () => {
        try { return text(JSON.stringify(await list())); } catch (e) { return { ...text(e.message), isError: true }; }
      }),
    tool('update_counts', 'Change Storehouse counts, all in one call (Horace taps once on the PC). Each change: the item id from list, the new quantity (0 or more, not a difference), and why. Only the count changes; nothing is added or deleted.',
      { changes: z.array(z.object({ id: z.string(), quantity: z.number().min(0).max(100000), why: z.string().min(3).max(200) })).min(1).max(40) },
      async ({ changes }) => {
        let before;
        try { before = new Map((await list()).map((i) => [i.id, i])); } catch (e) { return { ...text(e.message), isError: true }; }
        const out = [];
        for (const c of changes) {
          const was = before.get(c.id);
          if (!was) { out.push(`skipped ${c.id}: not in the Storehouse`); continue; }
          const r = await fetcher('PATCH', `/pantry/inventory/${c.id}`, { quantity: c.quantity });
          const e = bad(r);
          if (e) { out.push(`${was.item}: not changed (${e})`); continue; }
          const low = was.lowThreshold != null && c.quantity <= was.lowThreshold;
          out.push(`${was.item}: ${was.quantity} -> ${c.quantity}${was.unit ? ' ' + was.unit : ''}${low ? ' (at or under its low mark ' + was.lowThreshold + ')' : ''}`);
          if (logFile) {
            try {
              fs.mkdirSync(path.dirname(logFile), { recursive: true });
              fs.appendFileSync(logFile, JSON.stringify({ at: now().toISOString(), who: 'Mifune (sub-run)', card, id: c.id, item: was.item, before: was.quantity, after: c.quantity, unit: was.unit, why: c.why }) + '\n');
            } catch { /* the answer still lists it */ }
          }
        }
        return text(out.join('\n'));
      }),
  ];
}

export function createStorehouseServer(opts) {
  return createSdkMcpServer({
    name: 'storehouse',
    version: '0.1.0',
    instructions: 'The Wolf Hall Storehouse: read the list and change counts. Nothing else in Wolf Hall is reachable.',
    tools: createStorehouseTools(opts),
  });
}
