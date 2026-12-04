// The Radar's "Your places" source (Horace 12/4, "1C 2D"): the Gmail and Chrome fences, the 3-hour browser pace,
// and code's checks on what the reader answers. All offline (a fake query stream).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../server/radar-mine.js';
import { normUrl } from '../server/radar.js';

const NOW = new Date('2026-12-04T23:30:00Z');
const GQ = M.gmailQuery(2);
const ctx = (o = {}) => ({ query: GQ, threads: new Set(['t1']), browser: true, tabs: new Set([77]), ...o });

test('Gmail: only the one search code wrote, only threads it returned, never send, label, trash or draft', () => {
  assert.equal(M.mineBlock('mcp__claude_ai_Gmail__search_threads', { query: GQ }, ctx()), null);
  assert.match(M.mineBlock('mcp__claude_ai_Gmail__search_threads', { query: 'from:bank newer_than:2d' }, ctx()), /one listing-alert search/);
  assert.match(M.mineBlock('mcp__claude_ai_Gmail__search_threads', { query: GQ, includeTrash: true }, ctx()), /one listing-alert search/);
  assert.equal(M.mineBlock('mcp__claude_ai_Gmail__get_thread', { threadId: 't1' }, ctx()), null);
  assert.match(M.mineBlock('mcp__claude_ai_Gmail__get_thread', { threadId: 'other' }, ctx()), /search returned/);
  for (const t of ['send_message', 'create_draft', 'reply', 'forward', 'trash_thread', 'label_thread', 'get_message'])
    assert.match(M.mineBlock(`mcp__claude_ai_Gmail__${t}`, {}, ctx()), /only reads email/);
  assert.match(GQ, /^newer_than:2d \(from:facebookmail\.com OR /);
});

test('Chrome: its own new tab only, Marketplace only, look and scroll only, nothing on an email-only sweep', () => {
  const C = (t) => `mcp__claude-in-chrome__${t}`;
  assert.equal(M.mineBlock(C('tabs_create_mcp'), {}, ctx()), null);
  assert.equal(M.mineBlock(C('navigate'), { tabId: 77, url: 'https://www.facebook.com/marketplace/category/free?sortBy=creation_time_descend' }, ctx()), null);
  assert.match(M.mineBlock(C('navigate'), { tabId: 77, url: 'https://www.facebook.com/messages/t/123' }, ctx()), /marketplace/);
  assert.match(M.mineBlock(C('navigate'), { tabId: 77, url: 'https://facebook.com.evil.example/marketplace/' }, ctx()), /marketplace/);
  assert.match(M.mineBlock(C('navigate'), { tabId: 5, url: 'https://www.facebook.com/marketplace/' }, ctx()), /tab the radar opened/);
  assert.equal(M.mineBlock(C('get_page_text'), { tabId: 77 }, ctx()), null);
  assert.equal(M.mineBlock(C('computer'), { tabId: 77, action: 'scroll' }, ctx()), null);
  assert.equal(M.mineBlock(C('computer'), { tabId: 77, action: 'key', text: 'PageDown' }, ctx()), null);
  for (const a of ['left_click', 'type', 'double_click', 'left_click_drag']) assert.match(M.mineBlock(C('computer'), { tabId: 77, action: a }, ctx()), /only looks and scrolls/);
  assert.match(M.mineBlock(C('computer'), { tabId: 77, action: 'key', text: 'Enter' }, ctx()), /scrolling keys/);
  for (const t of ['form_input', 'javascript_tool', 'file_upload', 'browser_batch', 'shortcuts_execute']) assert.ok(M.mineBlock(C(t), { tabId: 77 }, ctx()));
  assert.equal(M.mineBlock(C('tabs_close_mcp'), { tabId: 77 }, ctx()), null);
  assert.match(M.mineBlock(C('tabs_close_mcp'), { tabId: 5 }, ctx()), /tab the radar opened/);
  assert.match(M.mineBlock(C('tabs_create_mcp'), {}, ctx({ browser: false })), /email only/);
  for (const t of ['Bash', 'WebFetch', 'Write', 'mcp__watson__wolf_hall']) assert.ok(M.mineBlock(t, {}, ctx()));
  assert.equal(M.mineBlock('ToolSearch', { query: 'gmail' }, ctx()), null);
});

test('The browser runs at most every 3 hours, and WATSON_RADAR_BROWSER=off keeps it to email', () => {
  assert.equal(M.browserDue({}, NOW, {}), true);
  assert.equal(M.browserDue({ browserAt: new Date(NOW - 2 * 3600e3).toISOString() }, NOW, {}), false);
  assert.equal(M.browserDue({ browserAt: new Date(NOW - 3.1 * 3600e3).toISOString() }, NOW, {}), true);
  assert.equal(M.browserDue({}, NOW, { WATSON_RADAR_BROWSER: 'off' }), false);
});

test('Finds: only links seen this run, on listing sites, deduped, trimmed', () => {
  const seen = new Set(['https://www.facebook.com/marketplace/item/111/', 'https://nextdoor.com/p/abc', 'https://evil.example/x', 'https://scontent.fbcdn.net/p.jpg'].map(normUrl));
  const items = M.mineItems({ items: [
    { url: 'https://www.facebook.com/marketplace/item/111/', title: 'Free pallets', price: 0, town: 'Taylor', postedAt: '2026-12-04T20:00:00Z', source: 'Facebook Marketplace', photo: 'https://scontent.fbcdn.net/p.jpg' },
    { url: 'https://www.facebook.com/marketplace/item/111/?fbclid=zz', title: 'Same one again' },
    { url: 'https://www.facebook.com/marketplace/item/999/', title: 'Made-up link' },
    { url: 'https://evil.example/x', title: 'Not a listing site' },
    { url: 'https://nextdoor.com/p/abc', title: 'Dresser', price: 15, desc: 'x'.repeat(900), postedAt: 'soon', photo: 'https://img.example/not-seen.jpg' },
  ] }, seen, { norm: normUrl });
  assert.deepEqual(items.map((i) => i.title), ['Free pallets', 'Dresser']);
  assert.equal(items[0].free, true); assert.equal(items[0].photo, 'https://scontent.fbcdn.net/p.jpg');
  assert.equal(items[1].free, false); assert.equal(items[1].price, 15); assert.equal(items[1].desc.length, 600);
  assert.equal(items[1].postedAt, null); assert.equal(items[1].photo, '');
  assert.equal(M.listingHost('http://www.facebook.com/x'), false, 'https only');
});

const fakeQuery = (steps, answer, seenPrompt = []) => ({ prompt, options }) => {
  seenPrompt.push({ prompt, options });
  return (async function* () {
    for (const [id, name, input, result] of steps) {
      yield { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } };
      const hook = await options.hooks.PreToolUse[0].hooks[0]({ hook_event_name: 'PreToolUse', tool_name: name, tool_input: input });
      const denied = hook.hookSpecificOutput?.permissionDecision === 'deny';
      yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: denied ? `DENIED: ${hook.hookSpecificOutput.permissionDecisionReason}` : result }] } };
    }
    yield { type: 'result', subtype: 'success', result: answer };
  })();
};

test('A sweep: the search, a thread it returned, the Marketplace tab, then only real links come back', async () => {
  const saved = [], calls = [];
  const steps = [
    ['a', 'mcp__claude_ai_Gmail__search_threads', { query: GQ }, JSON.stringify({ threads: [{ id: 'th12345' }] })],
    ['b', 'mcp__claude_ai_Gmail__get_thread', { threadId: 'th12345' }, 'Free couch in Hutto https://nextdoor.com/p/couch1 posted today'],
    ['c', 'mcp__claude_ai_Gmail__get_thread', { threadId: 'secret99' }, 'should be denied https://www.facebook.com/marketplace/item/555/'],
    ['d', 'mcp__claude-in-chrome__tabs_create_mcp', {}, JSON.stringify({ tabId: 4242 })],
    ['e', 'mcp__claude-in-chrome__navigate', { tabId: 4242, url: 'https://www.facebook.com/marketplace/category/free' }, 'ok'],
    ['f', 'mcp__claude-in-chrome__get_page_text', { tabId: 4242 }, 'Free lumber https://www.facebook.com/marketplace/item/777/ 2 hours ago'],
    ['g', 'mcp__claude-in-chrome__read_page', { tabId: 4242 }, 'link "Free bricks" href="/marketplace/item/8888812/?ref=browse"'],
  ];
  const answer = '```json\n' + JSON.stringify({ items: [
    { url: 'https://nextdoor.com/p/couch1', title: 'Couch', price: 0, free: true, town: 'Hutto', postedAt: '2026-12-04T18:00:00Z', source: 'Nextdoor' },
    { url: 'https://www.facebook.com/marketplace/item/555/', title: 'From the denied thread' },
    { url: 'https://www.facebook.com/marketplace/item/777/', title: 'Lumber', price: 0, town: 'Taylor', postedAt: '2026-12-04T21:30:00Z', source: 'Facebook Marketplace' },
    { url: 'https://www.facebook.com/marketplace/item/8888812/', title: 'Bricks', price: 0, town: 'Taylor', postedAt: '2026-12-04T21:00:00Z', source: 'Facebook Marketplace' },
  ], notes: 'read 1 email, Marketplace' }) + '\n```';
  const r = await M.fetchMine({ now: NOW, queryImpl: fakeQuery(steps, answer, calls), state: {}, save: (s) => saved.push(s), norm: normUrl, env: {} });
  assert.deepEqual(r.items.map((i) => i.title), ['Couch', 'Lumber', 'Bricks'], 'a path-only Marketplace link counts as seen');
  assert.equal(r.browser, true);
  assert.equal(saved[0].browserAt, NOW.toISOString());
  assert.deepEqual(calls[0].options.extraArgs, { chrome: null });
  assert.deepEqual(calls[0].options.settingSources, ['user']);
  assert.match(calls[0].prompt, /EXACTLY this query/);
});

test('Email-only sweep inside the 3 hours: no Chrome flag; off switch; a non-JSON answer is a loud error', async () => {
  const calls = [];
  const r = await M.fetchMine({ now: NOW, queryImpl: fakeQuery([], '{"items":[]}', calls), state: { browserAt: new Date(NOW - 3600e3).toISOString() }, save: () => assert.fail('no browser, no save'), env: {} });
  assert.deepEqual(r.items, []); assert.equal(r.browser, false);
  assert.equal(calls[0].options.extraArgs, undefined);
  assert.match(calls[0].prompt, /No browser this time/);
  assert.match((await M.fetchMine({ env: { WATSON_RADAR_MINE: 'off' } })).off, /off/);
  await assert.rejects(M.fetchMine({ now: NOW, queryImpl: fakeQuery([], 'sorry, no', []), state: { browserAt: NOW.toISOString() }, env: {} }), /JSON/);
});
