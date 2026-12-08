/* BL-60: the board's leftover explanatory sentences, cut or shortened as the
 * owner picked them, and a stack line on a card that prints no X says the
 * number, "(so far)", never an X.
 *
 * Seeds 174800-174899.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Harness } from '../../engine/src/harness.ts';
import { E } from '../../engine/src/engine.ts';
import type { GameState, Seat, StackItem, TargetRef } from '../../engine/src/types.ts';
import { ent, pass, pick, spawn, toDeployment, toNextBattle, tokensOf } from '../../engine/test/util.ts';
import { doesLine, renderTemplate, type SlotContext } from '../doesline.ts';
import { resSumHtml } from '../ressum.ts';
import { entityTextBox } from '../cardtext.ts';

const read = (f: string): string => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
const MAIN = read('main.ts');

test('BL-60: the cut sentences stay gone and the shortened ones say only their head', () => {
  for (const [gone, what] of [
    [/Rates the cards, not you|thirty copies of one card each/, 'the Single Card Duel tip\'s gloss'],
    [/resolves as ONE composed ability/, 'the stack heading\'s tail'],
    [/as one chain|of different sizes/, 'the burst line\'s gloss'],
    [/Rot never decreases on its own/, 'the rot counter\'s second sentence'],
    [/the cache: both players see it/, 'the cache\'s "both players see it"'],
    [/cannot be touched until then/, 'the counterattack strip\'s gloss'],
  ] as const) assert.doesNotMatch(MAIN, gone, `${what} is back`);
  assert.match(MAIN, /line\('1× Single Card Duel'\)/);
  assert.match(MAIN, /Burst: Cast all \$\{t\.n\} at once\.</, 'the burst line, in the owner\'s words');
  assert.match(MAIN, /title="the cache\. Click to open/);
  assert.match(MAIN, /title="sent to counterattack"/);
  assert.match(MAIN, /title="\$\{rot\} damage at the start of every deployment\."/);
  // the ones he kept
  assert.match(MAIN, /watching — they see both hands/);
  assert.match(MAIN, /what you cannot pay carries over/);
});

test('BL-60: the resources window has no Dormant footer', () => {
  const html = resSumHtml({ mana: 0, activations: null, anyDormant: true,
    rows: [{ kind: 'fire', open: 0, expended: 0, dormant: 2, affinity: 0 }] } as Parameters<typeof resSumHtml>[0]);
  assert.match(html, /<th>dormant<\/th>/, 'the column still counts them');
  assert.doesNotMatch(html, /rsfoot|no mana or affinity/);
});

test('BL-60: a token\'s zoom says "token" and nothing more', () => {
  const h = new Harness(174800);
  toDeployment(h);
  const tok = spawn(h, h.state.deployPlayer!, 'Unit Token');
  ent(h, tok)!.token = true;
  const box = entityTextBox(new E(h.state), ent(h, tok)!);
  assert.ok(box.state.includes('token'), box.state.join(' | '));
  assert.equal(box.state.some(s => /erased/.test(s)), false, box.state.join(' | '));
});

const ctx = (o: Partial<SlotContext> = {}): SlotContext => ({
  target: i => ['Gember', 'Bubb'][i] ?? null, count: 1,
  controllerOf: () => 'Rashi', me: 'Verdant Vengeance', you: 'Ben', opponent: 'Rashi',
  amount: { x: 3, live: true }, mode: undefined, text: s => s, ...o,
});

test('BL-60: a live amount on a card with no X is its number, "(so far)"; a printed X stays an X', () => {
  assert.equal(renderTemplate('Deal {X} damage to {0}', ctx({ amount: { x: 3, live: true, noX: true } })),
    'Deal 3 damage to Gember (so far)');
  assert.equal(renderTemplate('Negate {0} if its cost is {X} or less', ctx({ amount: { x: 3, live: true, noX: true } })),
    'Negate Gember if its cost is 3 or less (so far)');
  assert.equal(renderTemplate('Deal {X} damage to {0}', ctx({ amount: { x: 3, live: true, noX: true }, powerful: true })),
    'Deal 6 damage to Gember (so far, Powerful)');
  assert.equal(renderTemplate('Deal {X} damage to {0}', ctx()), 'Deal X damage to Gember (currently 3)',
    'a card that prints X keeps the forecast');
  assert.equal(renderTemplate('Deal {X} damage to {0}', ctx({ amount: { x: 3, live: false, noX: true } })),
    'Deal 3 damage to Gember', 'a fixed amount is a bare number either way');
});

const nameIn = (s: GameState) => (t: TargetRef): string => ('unit' in t ? s.entities[t.unit]?.card ?? '?' : '?');

test('BL-60: Verdant Vengeance on the stack reads its unit count, with no X', () => {
  const h = new Harness(174801);
  toDeployment(h);
  const A = h.state.initiative, D = (1 - A) as Seat;
  const victim = spawn(h, A, 'The Foretold');
  spawn(h, D, 'Just a Unit');
  spawn(h, D, 'Just a Unit');
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[victim]] });
  new E(h.state).createSpellToken(D, 'Fireball', 1, h.state.battle!.region);
  while (h.state.priority !== D) pass(h);
  h.do({ type: 'castSpellToken', seat: D, entityId: tokensOf(h, D)[0]!.id });
  pick(h, { unit: victim });
  // the Fireball's item, re-dressed as Verdant Vengeance: the line is display only
  const fb = h.state.stack.find(i => i.controller === D)!;
  const it: StackItem = { ...fb, card: 'Verdant Vengeance', x: undefined,
    parts: fb.parts.map(p => ({ ...p, effectKey: 'spell:Verdant Vengeance' })) };
  const n = new E(h.state).unitsOf(D, fb.region).length;
  assert.ok(n >= 2, 'the premise: D controls units to count');
  assert.equal(doesLine(it, h.state, nameIn(h.state)), `Verdant Vengeance deals ${n} damage to The Foretold (so far)`);
});
