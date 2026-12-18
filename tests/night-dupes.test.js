import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findDupes, formatDupes, hasNightData, singular, keywordScore, plainWord, wholeWords, joinPhrases, ingStems, sectionHit } from '../scripts/night-dupes.mjs';
import { ROUTINES } from '../server/routines.js';

function fixture() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'night-dupes-'));
  fs.mkdirSync(path.join(d, 'night-ideas'));
  fs.mkdirSync(path.join(d, 'night-reports'));
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-swim-lessons.md'), '# Swim lessons for Kai\nPool prices.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-goat-fence.md'), '# Fencing for goats on The Land\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-15-goat-fence.md: livestock wire, cattle panels\n');
  fs.writeFileSync(path.join(d, 'night-queue.md'), [
    '# Queue', '- [x] (12/15) **Goat fence** prices', '- [ ] **Swim lessons** for Kai', '- [~] blocked: pool cover', 'plain text about goats',
  ].join('\n'));
  fs.writeFileSync(path.join(d, 'night-reports', '2026-12-15.md'), '# Report\n## Goat fence (research)\ngoats body line\n');
  fs.writeFileSync(path.join(d, 'night-reports', '2026-12-16.md'), '# Report\n## Swim lessons (research)\n### Pool notes\n');
  return d;
}

test('night-dupes finds idea files by name, heading and INDEX line', () => {
  const d = fixture();
  const r = findDupes(d, ['cattle']);
  assert.deepEqual(r.ideas.map((i) => i.file), ['2026-12-15-goat-fence.md']); // only the INDEX line says cattle
  const s = findDupes(d, ['KAI']);
  assert.equal(s.ideas[0].file, '2026-12-16-swim-lessons.md'); // case-insensitive, from the heading
  assert.equal(s.ideas[0].title, 'Swim lessons for Kai');
});

test('night-dupes reads queue task lines (any state) and report headings only', () => {
  const d = fixture();
  const r = findDupes(d, ['goat', 'pool']);
  assert.deepEqual(r.queue.map((q) => q.state).sort(), ['x', '~']); // the plain text line is not a task
  assert.deepEqual(r.reports.map((h) => h.report), ['2026-12-16.md', '2026-12-15.md']); // body lines skipped
  assert.equal(r.total.reports, 2);
});

test('night-dupes ranks by how many keywords match', () => {
  const d = fixture();
  const r = findDupes(d, ['goat', 'fence', 'swim']);
  assert.equal(r.ideas[0].file, '2026-12-15-goat-fence.md');
  assert.equal(r.ideas[0].score, 2);
});

test('night-dupes says when nothing matches, asks for keywords when none, and survives a missing folder', () => {
  const d = fixture();
  assert.match(formatDupes(findDupes(d, ['zebra'])), /looks new/);
  assert.match(formatDupes(findDupes(d, [])), /Give one or more keywords/);
  const empty = findDupes(path.join(d, 'nope'), ['goat']);
  assert.deepEqual(empty.total, { ideas: 0, queue: 0, reports: 0 });
});

test('night-dupes command line takes --data and never writes', () => {
  const d = fixture();
  const before = fs.readFileSync(path.join(d, 'night-queue.md'), 'utf8');
  const out = execFileSync(process.execPath, [path.resolve('scripts/night-dupes.mjs'), '--data', d, 'swim'], { encoding: 'utf8' });
  assert.match(out, /Idea files: 1/);
  assert.match(out, /2026-12-16-swim-lessons\.md/);
  assert.equal(fs.readFileSync(path.join(d, 'night-queue.md'), 'utf8'), before);
});

test('the Night Shift prompt points self-chosen runs at night-dupes', () => {
  const night = ROUTINES.find((r) => /the Night Shift/.test(r.prompt));
  assert.ok(night, 'night routine found');
  assert.match(night.prompt, /scripts[\\/]night-dupes\.mjs <keyword>/);
});

test('night-dupes refuses a data folder with no night files instead of saying nothing found', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'night-dupes-empty-'));
  assert.equal(hasNightData(empty), false);
  assert.equal(hasNightData(fixture()), true);
  const script = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'scripts', 'night-dupes.mjs');
  let code = 0, err = '';
  try { execFileSync(process.execPath, [script, '--data', empty, 'goats'], { stdio: 'pipe' }); }
  catch (e) { code = e.status; err = String(e.stderr); }
  assert.equal(code, 2);
  assert.match(err, /no night-ideas folder/);
});

test('night-dupes: a phrase also finds its single words, ranked below whole-phrase hits (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-leia-training.md'), "# Leia's training, free and cheap\n");
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-puppy-training.md'), '# Puppy training classes\n');
  const r = findDupes(d, ['puppy training']);
  assert.deepEqual(r.ideas.map((i) => [i.file, i.score]), [
    ['2026-12-16-puppy-training.md', 1], ['2026-12-16-leia-training.md', 0.5],
  ]);
  // filler words never match on their own
  assert.equal(findDupes(d, ['free fencing']).ideas.map((i) => i.file).includes('2026-12-16-leia-training.md'), false);
  assert.match(formatDupes(r), /\[0\.5\] 2026-12-16-leia-training\.md/);
});

test('night-dupes: simple plurals match the whole singular word, not a longer word', () => {
  assert.equal(singular('stars'), 'star');
  assert.equal(singular('puppies'), 'puppy');
  assert.equal(singular('boxes'), 'box');
  assert.equal(singular('glass'), 'glass');
  assert.equal(keywordScore('a star chart', 'stars'), 1);
  assert.equal(keywordScore('how to start', 'stars'), 0);
  assert.equal(keywordScore('cattle panels and goats', 'goat'), 1); // plain substring still works
  assert.equal(keywordScore('a fence for goats', 'goat fences'), 1); // every word of the phrase
  assert.equal(keywordScore('swim lessons', 'goat fences'), 0);
  assert.equal(keywordScore('c++ (notes)', 'c++ (notes)'), 1); // regex characters are safe
});

test('night-dupes: at the same score, a file named for the topic comes before an INDEX-only mention (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-tax-return-2026.md'), '# Your 2026 tax return\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-rainwater.md'), '# Rainwater collection\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-desk-setup.md'), '# A desk for Horace\n');
  fs.appendFileSync(path.join(d, 'night-ideas', 'INDEX.md'),
    '- 2026-12-16-rainwater.md: tanks; no sales tax on them\n- 2026-12-16-desk-setup.md: chair, tax-free weekend\n');
  const r = findDupes(d, ['tax']);
  assert.deepEqual(r.ideas.map((i) => i.file), [
    '2026-12-15-tax-return-2026.md', '2026-12-16-rainwater.md', '2026-12-16-desk-setup.md',
  ]);
  // a higher score still wins over a name hit
  const r2 = findDupes(d, ['tax', 'tanks']);
  assert.equal(r2.ideas[0].file, '2026-12-16-rainwater.md');
});

test('night-dupes: a file that only mentions the topic in its body is listed apart, most mentions first (12/17)', () => {
  const d = fixture();
  // (a neutral name: since 12/17 "freeze" in a name is a related hit for outage)
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-cold-snap.md'),
    '# Cold snap checklist\nIf the power goes out: an outage can last days. Outage kit: power banks, a generator.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-solar.md'), '# Solar kit\nOne outage note.\n');
  const r = findDupes(d, ['power outage', 'generator']);
  assert.equal(r.total.ideas, 0); // name, title and INDEX say nothing
  assert.deepEqual(r.inside.map((i) => i.file), ['2026-12-15-cold-snap.md', '2026-12-16-solar.md']);
  assert.equal(r.inside[0].score, 2); // generator, plus power + outage as the phrase's words
  const out = formatDupes(r);
  assert.match(out, /Mentioned inside .*: 2/);
  assert.doesNotMatch(out, /looks new/);
  // a file already matched by name is not repeated as a body hit
  assert.equal(findDupes(d, ['cold', 'outage']).inside.some((i) => i.file === '2026-12-15-cold-snap.md'), false);
  // no body section at all when nothing is inside
  assert.doesNotMatch(formatDupes(findDupes(d, ['goat'])), /Mentioned inside/);
});

test('night-dupes: a related word scores half when the keyword itself is missing (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-bible-plan-2027.md'), '# A 2027 family Bible reading plan\n');
  const r = findDupes(d, ['devotional']);
  assert.deepEqual(r.ideas.map((i) => i.file), ['2026-12-16-bible-plan-2027.md']);
  assert.equal(r.ideas[0].score, 0.5);
  // the word itself still scores a whole point, and plurals use the singular's related words
  assert.equal(keywordScore('a devotional plan', 'devotional'), 1);
  assert.equal(keywordScore('stargazing at the land', 'stars'), 0.5);
  assert.equal(keywordScore('leia sits', 'puppies'), 0.5);
  // related words are whole-word starts, and an unknown keyword gets nothing extra
  assert.equal(keywordScore('a cathedral', 'dog'), 0);
  assert.equal(keywordScore('bible', 'goat'), 0);
  // a whole-phrase hit still outranks a related-only hit
  assert.equal(keywordScore('dog training', 'dog training'), 1);
});

test('night-dupes: at the same score, a file whose text holds more of the keywords ranks first (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-freeze-ready.md'), '# Hard freeze readiness\nWrap the pipes before winter.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-venison.md'), '# Venison for the freezer\nDeer meat.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-meat-for-less.md'), '# Meat for less with a chest freezer\n');
  const r = findDupes(d, ['freeze', 'pipes', 'winter']);
  assert.equal(r.ideas[0].file, '2026-12-15-freeze-ready.md');
  // since the cold-weather words (12/17) "freeze" in the name also counts half for "winter",
  // so the freeze plan now wins on score outright, not only on the body tie-break
  assert.ok(r.ideas[0].score > r.ideas[1].score);
  const tie = findDupes(d, ['freeze', 'pipes']); // no related word here: same name score, the body breaks the tie
  assert.equal(tie.ideas[0].file, '2026-12-15-freeze-ready.md');
  assert.equal(tie.ideas[0].score, tie.ideas[1].score);
  // a higher name score still wins over a richer body
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-winter-pipes.md'), '# Winter pipes\n');
  assert.equal(findDupes(d, ['freeze', 'pipes', 'winter']).ideas[0].file, '2026-12-16-winter-pipes.md');
});

test('night-dupes: related words are whole words, nearest first, and reach phrase parts (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-bible-plan-2027.md'), '# A 2027 family Bible reading plan\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-sunday-worship.md'), '# Sunday worship without a car\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-church-potluck.md'), '# Church potluck dishes\n');
  // "bible" is devotional's first related word, so it ranks above worship and church at the same score
  const r = findDupes(d, ['devotional']);
  assert.equal(r.ideas[0].file, '2026-12-16-bible-plan-2027.md');
  assert.equal(r.ideas[0].score, r.ideas[1].score);
  // a related word must be a whole word: "freeze" does not match a freezer file
  assert.equal(keywordScore('freezer meals', 'outage'), 0);
  assert.equal(keywordScore('hard freeze readiness', 'outage'), 0.5);
  assert.equal(keywordScore('storms and tornadoes', 'outage'), 0.5);
  // dental and tooth know each other
  assert.equal(keywordScore('replacing the missing front tooth', 'dental'), 0.5);
  assert.equal(keywordScore('dental checkups', 'teeth'), 0.5);
  // a quoted phrase whose parts are missing still reaches their related words
  assert.equal(keywordScore('the missing front tooth', 'adult dental'), 0.5);
  assert.equal(keywordScore('adult dental care', 'adult dental'), 1);
  assert.equal(keywordScore('a goat fence', 'adult dental'), 0);
});

test('night-dupes: home-safety words find the smoke and CO alarm file (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-free-smoke-alarms.md'), '# Free smoke and CO alarms for Wolf Hall\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-wifi-reach.md'), '# Wi-Fi reach: the house and the future smoke shack\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-yard-pests.md'), '# Fire ants and snakes: safe yard work\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-fire-extinguishers.md'), '# Fire extinguishers for the kitchen\n');
  // "smoke detector": every smoke file scores half, the alarm file comes first
  assert.equal(findDupes(d, ['smoke detector']).ideas[0].file, '2026-12-16-free-smoke-alarms.md');
  // "fire safety": the extinguisher and alarm files come before fire ants
  const f = findDupes(d, ['fire safety']).ideas.map((i) => i.file);
  assert.ok(f.indexOf('2026-12-16-yard-pests.md') > f.indexOf('2026-12-16-fire-extinguishers.md'));
  assert.ok(f.indexOf('2026-12-16-yard-pests.md') > f.indexOf('2026-12-16-free-smoke-alarms.md'));
  // "carbon monoxide" now names the alarm file itself, not only in "Mentioned inside"
  assert.equal(findDupes(d, ['carbon monoxide']).ideas[0].file, '2026-12-16-free-smoke-alarms.md');
  // "co alarm" is a whole phrase: a co-op file does not match
  assert.equal(keywordScore('the feed co-op', 'carbon monoxide'), 0);
});

test('night-dupes: fitness words find the moving-more file (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-move-more-free.md'), '# Moving more for free: no car, no gym\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-move-more-free.md: ~140 cal/mile walking, start with a 10-min Leia walk\n');
  for (const k of [['exercise'], ['workout'], ['fitness'], ['weight loss'], ['weight', 'loss']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-move-more-free.md', k.join(' '));
  }
  // whole words only: "walkway" or "gymnastics" alone do not count
  assert.equal(keywordScore('a stone walkway', 'exercise'), 0);
  assert.equal(keywordScore('gymnastics class', 'workout'), 0);
});

test('night-dupes: audiobook words find the library-card file (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-library-card.md'), '# A free library card for the house (Thrall)\n\nLibby has free audiobooks.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-library-card.md: free card, Libby\n');
  for (const k of [['audiobooks'], ['audiobook'], ['ebooks']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-library-card.md', k.join(' '));
  }
});

test('night-dupes: kibble finds the pet-food file (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-pet-food.md'), '# Pet food for less: Leia, Snowball and Luke\n\nPurina ONE puppy and Friskies prices.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-pet-food.md: cheaper pet food\n');
  assert.equal(findDupes(d, ['kibble']).ideas[0]?.file, '2026-12-16-pet-food.md');
});

test('night-dupes: vehicle finds the car files (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-car-again.md'), '# A car again after the repossession: real paths and costs\n\nBuy-here-pay-here lots and cash cars.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-car-again.md: a car again\n');
  for (const k of [['vehicle'], ['vehicles'], ['automobile']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-car-again.md', k.join(' '));
  }
});

test('night-dupes: meteor and baking find their files (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-17-stargazing.md'), '# Stargazing at The Land with the girls, Christmas break\n\nGeminids and Quadrantids peak nights.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-homemade-bread-tortillas.md'), '# Homemade bread and tortillas vs store-bought\n\nFlour prices per loaf.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-17-stargazing.md: stargazing\n- 2026-12-16-homemade-bread-tortillas.md: bread\n');
  for (const k of [['meteor'], ['meteors'], ['meteor shower'], ['telescope']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-17-stargazing.md', k.join(' '));
  }
  for (const k of [['baking'], ['bake']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-homemade-bread-tortillas.md', k.join(' '));
  }
});

test('night-dupes: ergonomic and posture find the desk file (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-desk-setup.md'), '# A comfortable work-from-home desk for Horace, cheap\n\nSet the chair first, raise the screen.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-desk-setup.md: desk\n');
  for (const k of [['ergonomic'], ['ergonomics'], ['posture'], ['back pain'], ['neck pain'], ['home office']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-desk-setup.md', k.join(' '));
  }
});

test('night-dupes: coupon words find the cash-back files (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-grocery-cashback.md'), '# Cash back on the groceries we already buy (Fetch + Ibotta)\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-grocery-cashback.md: grocery cash back\n');
  for (const k of [['coupon'], ['coupons'], ['digital coupons'], ['couponing']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-grocery-cashback.md', k.join(' '));
  }
});

test('night-dupes: insomnia words find the sleep file (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-better-sleep.md'), '# Better sleep for free, from what the Oracle can see\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-better-sleep.md: better sleep\n');
  for (const k of [['insomnia'], ["can't sleep"], ['tired'], ['bedtime']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-better-sleep.md', k.join(' '));
  }
});

test("night-dupes: possessives count as the plain word (driver's license, 12/17)", () => {
  assert.equal(plainWord("Driver's"), 'driver');
  assert.equal(plainWord('driver’s license'), 'driver license');
  assert.equal(plainWord("drivers' license"), 'drivers license');
  assert.equal(plainWord("kids'"), 'kids');
  assert.equal(plainWord('license'), 'license');
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-jake-license.md'), '# A Texas driver license for Jake (18), the cheap path\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-venison.md'), '# Venison for the freezer\n\nA hunting license costs $25.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-16-venison.md: deer meat, hunting license\n');
  for (const k of [["driver's", 'license'], ["drivers'", 'license'], ["driver's license"]]) {
    const r = findDupes(d, k);
    assert.equal(r.ideas[0].file, '2026-12-16-jake-license.md', k.join(' '));
    assert.ok(r.ideas[0].score > (r.ideas[1] ? r.ideas[1].score : 0), k.join(' '));
  }
});

test('night-dupes: a whole-word name match beats a longer word (freeze vs freezer, 12/17)', () => {
  assert.equal(wholeWords('2026-12-15-freeze-ready.md hard freeze', ['freeze']), 1);
  assert.equal(wholeWords('venison for the freezer', ['freeze']), 0);
  assert.equal(wholeWords('credit freezes for the kids', ['freeze']), 1);
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-venison.md'), '# Venison for the freezer\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-meat-for-less.md'), '# Meat for less with a chest freezer\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-freeze-ready.md'), '# Hard freeze readiness\n');
  assert.equal(findDupes(d, ['freeze']).ideas[0].file, '2026-12-15-freeze-ready.md');
});

test('night-dupes: cold-weather words find the freeze plan (12/17)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-15-freeze-ready.md'), '# Hard freeze readiness\n\nBring Leia, Luke and Snowball inside.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-venison.md'), '# Venison for the freezer\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '- 2026-12-15-freeze-ready.md: hard freeze plan\n- 2026-12-16-venison.md: deer meat, chest freezer\n');
  for (const k of [['cold'], ['winter'], ['frost'], ['cold', 'snap']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-15-freeze-ready.md', k.join(' '));
  }
  assert.equal(keywordScore('venison for the freezer', 'cold'), 0);
});

test('night-dupes: eyeglasses and C4 find their files (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-eye-care.md'), '# Eye exams and glasses for less\n\nWalmart Vision Center prices.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-gas-station-buys.md'), "# Taylor's Gas Station Buys: packed cooler vs gas station\n\nPrices per can.\n");
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '');
  for (const k of [['eyeglasses'], ['vision']]) assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-eye-care.md', k.join(' '));
  for (const k of [['c4'], ['energy drinks']]) assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-gas-station-buys.md', k.join(' '));
});

test('night-dupes: screen time and kid-safe find the parental controls file (12/18)', () => {
  const d = fixture();
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-girls-parental-controls.md'), '# Free parental controls for the girls over Christmas break\n\nWindows and Starlink.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-wired-internet.md'), '# Cheaper home internet than Starlink?\n\nWhat reaches The Land.\n');
  fs.writeFileSync(path.join(d, 'night-ideas', 'INDEX.md'), '');
  for (const k of [['screen', 'time'], ['screen time'], ['kid-safe'], ['content filter']]) {
    assert.equal(findDupes(d, k).ideas[0]?.file, '2026-12-16-girls-parental-controls.md', k.join(' '));
  }
  assert.deepEqual(joinPhrases(['screen', 'time', 'girls']), ['screen time', 'girls']);
  assert.deepEqual(joinPhrases(['energy', 'drinks']), ['energy drinks']);
  assert.deepEqual(joinPhrases(['fence', 'goats']), ['fence', 'goats']);
  // "internet" is a whole-word hit on the Starlink file, so it may rank first; the controls file must still be listed.
  assert.ok(findDupes(d, ['kid-safe', 'internet']).ideas.some((i) => i.file === '2026-12-16-girls-parental-controls.md'));
});

test('night-dupes lists matching notes outside the night files (data/ and knowledge/), name and title only', () => {
  const d = fixture();
  fs.mkdirSync(path.join(d, 'linkedin'));
  fs.writeFileSync(path.join(d, 'linkedin', 'notes.md'), "# Horace's LinkedIn rebuild\nbody words goat\n");
  fs.mkdirSync(path.join(d, 'pool-check'));
  fs.writeFileSync(path.join(d, 'pool-check', 'linkedin-2026.md'), '# skipped bank report\n');
  fs.mkdirSync(path.join(d, 'backup-1024'));
  fs.writeFileSync(path.join(d, 'backup-1024', 'linkedin.md'), '# old backup\n');
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'night-dupes-k-'));
  fs.writeFileSync(path.join(k, 'kitchen.md'), '# The Wolf Hall kitchen\n');
  const r = findDupes(d, ['linkedin'], { knowledgeDir: k });
  assert.deepEqual(r.notes.map((n) => n.file), ['data/linkedin/notes.md']); // pool-check and backups skipped
  assert.equal(r.notes[0].title, "Horace's LinkedIn rebuild");
  const out = formatDupes(r);
  assert.match(out, /Other notes .*: 1/);
  assert.doesNotMatch(out, /looks new/);
  assert.deepEqual(findDupes(d, ['kitchen'], { knowledgeDir: k }).notes.map((n) => n.file), ['knowledge/kitchen.md']);
  assert.equal(findDupes(d, ['goat'], { knowledgeDir: k }).notes.length, 0); // body words are not read
  assert.equal(findDupes(d, ['goat'], { knowledgeDir: k }).ideas.length, 1); // night files unchanged
  assert.doesNotMatch(formatDupes(findDupes(d, ['zzqqx'], { knowledgeDir: k })), /Other notes/);
});

test('night-dupes: -ing words find their base form (smoking -> smoke), whole words only, file name breaks ties', () => {
  assert.deepEqual(ingStems('smoking'), ['smok', 'smoke']);
  assert.deepEqual(ingStems('quitting'), ['quitt', 'quit']);
  assert.deepEqual(ingStems('spelling'), ['spell', 'spelle']); // ll is not undoubled
  assert.deepEqual(ingStems('thing'), []); // too short
  assert.equal(keywordScore('free help to smoke less', 'smoking'), 1);
  assert.equal(keywordScore('spring garden 2027', 'gardening'), 1);
  assert.equal(keywordScore('it is quite cold', 'quitting'), 0); // quit is a whole word only
  assert.equal(keywordScore('how to quit for good', 'quitting'), 1);
  assert.equal(wholeWords('smoke less', ['smoking']), 1);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'night-dupes-ing-'));
  fs.mkdirSync(path.join(d, 'night-ideas'));
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-wifi-reach.md'), '# Wi-Fi reach: the yard and the future smoke shack\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-smoke-less-free-help.md'), '# Free help to smoke less\n');
  fs.writeFileSync(path.join(d, 'night-queue.md'), '');
  assert.equal(findDupes(d, ['smoking']).ideas[0].file, '2026-12-16-smoke-less-free-help.md');
});

test('night-dupes: a matching sub-heading inside a file is shown and ranked first in "Mentioned inside" (12/18)', () => {
  const words = ['leftovers'];
  assert.equal(sectionHit('# Christmas dinner\n## Shopping\n## Leftovers (the ham pays twice)\ntext', '# Christmas dinner', words), 'Leftovers (the ham pays twice)');
  assert.equal(sectionHit('# Leftovers\nleftovers in text only', '# Leftovers', words), ''); // the title is not a section
  assert.equal(sectionHit('# Week\n**Leftovers:** reheat it\n', '# Week', words), ''); // a bold lead-in with text after is body
  assert.equal(sectionHit('# Week\n**Leftovers**\nreheat it\n', '# Week', words), 'Leftovers');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'night-dupes-section-'));
  fs.mkdirSync(path.join(d, 'night-ideas'));
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-keto-week.md'), '# Cheap keto week\nleftovers leftovers leftovers leftovers\n');
  fs.writeFileSync(path.join(d, 'night-ideas', '2026-12-16-christmas-dinner.md'), '# Christmas dinner\n## Leftovers (the ham pays twice)\nham sliders\n');
  fs.writeFileSync(path.join(d, 'night-queue.md'), '');
  const r = findDupes(d, words);
  assert.deepEqual(r.inside.map((i) => i.file), ['2026-12-16-christmas-dinner.md', '2026-12-16-keto-week.md']);
  assert.equal(r.inside[1].section, '');
  const out = formatDupes(r);
  assert.match(out, /christmas-dinner\.md — Christmas dinner \(section "Leftovers \(the ham pays twice\)", 1x\)/);
  assert.match(out, /keto-week\.md — Cheap keto week \(4x\)/);
});
