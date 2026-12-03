// The Her page's routes (Oracle front door step 2). Horace's login only: the same access token as the Oracle itself.
//   GET  /self/state              her core (read-only, with its hash state), traits, mood, people, history, journal
//   POST /self/trait   {key, value, why}   a slider move by Horace (still inside the bounds and the drift budget)
//   POST /self/undo    {id}                undo one change (a new history entry)
//   POST /self/restore {date}              restore traits and people as of the end of that day (new entries)
//   anything under /self/core     403: her core changes only by hand, then Horace re-signs it in a terminal.
// No route writes core.md, core.sig, bounds or the drift budget, and no route takes a speaker id: prompts are built
// in code from who the server knows is talking.

const CORE_REFUSAL = 'Her core changes only by hand: Horace edits data/oracle-self/core.md and re-signs it in a terminal (node scripts/oracle-self-sign.mjs). No page or tool can change it.';

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {URL} url
 * @param {{ self: object, authOk: (req) => boolean, json: Function, readJson: Function }} deps
 */
export async function handleSelf(req, res, url, { self, authOk, json, readJson }) {
  if (!authOk(req)) { json(res, 401, { error: 'bad token' }); return; }
  const p = url.pathname;
  if (p === '/self/core' || p.startsWith('/self/core/')) {
    if (req.method === 'GET' && self) { const c = self.coreState(); json(res, 200, { ok: c.ok, reason: c.reason, text: c.text, hash: c.hash, signedHash: c.signedHash, signedAt: c.signedAt }); return; }
    json(res, 403, { error: CORE_REFUSAL }); return;
  }
  if (!self) { json(res, 503, { error: 'her self is not loaded' }); return; }
  try {
    if (req.method === 'GET' && p === '/self/state') { json(res, 200, self.pageState()); return; }
    if (req.method === 'POST' && p === '/self/trait') {
      const b = await readJson(req, 4000);
      const r = self.setTrait(String(b.key || ''), Number(b.value), { by: 'horace', why: String(b.why || 'Horace moved the slider on the Her page').slice(0, 300) });
      json(res, r.ok ? 200 : 409, r); return;
    }
    if (req.method === 'POST' && p === '/self/undo') {
      const b = await readJson(req, 2000);
      const r = self.undo(String(b.id || ''), { by: 'horace' });
      json(res, r.ok ? 200 : 409, r); return;
    }
    if (req.method === 'POST' && p === '/self/restore') {
      const b = await readJson(req, 2000);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) { json(res, 400, { error: 'give a date like 2026-12-03' }); return; }
      json(res, 200, self.restoreAsOf(String(b.date), { by: 'horace' })); return;
    }
  } catch (e) { json(res, e.status || 400, { error: e.message }); return; }
  json(res, 404, { error: 'not found' });
}
