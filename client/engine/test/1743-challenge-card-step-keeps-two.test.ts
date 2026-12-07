/* WEEKLY CHALLENGES — the card step keeps 2 (client/docs/21-weekly-challenges.md,
 * "The game a challenge deals"; src/challenge.ts KEEP_TWO_FROM_WEEK).
 *
 * From the week of 13 Dec 2026 a challenge's card step still draws up to 4, keeps
 * 2, and puts back one card for each drawn beyond 2: drew 4 → 2 back, drew 3 → 1,
 * drew 2 or fewer → none. Earlier weeks, constructed games and lessons keep the
 * real step, so every stored run still replays.
 *
 * Seeds 174300-174399.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/cards/registry.ts';
import { apply, createGame, legalActions } from '../src/apply.ts';
import { DECK_LIST } from '../src/cards/registry.ts';
import { sanitizeLessonDeal } from '../src/lessondeal.ts';
import { E } from '../src/engine.ts';
import {
  KEEP_TWO_FROM_WEEK, PLAYER, challengeDeal, newChallengeGame, type ChallengeDef,
} from '../src/challenge.ts';
import type { CardName } from '../src/types.ts';

const def = (seed: number, week: string): ChallengeDef => ({
  id: `t${seed}`, week, title: 'Test', blurb: '', goal: { kind: 'unitsInPlay', n: 40 }, seed, par: 100,
});
const NEW = KEEP_TWO_FROM_WEEK;
const OLD = '2026-12-06';
const deck = (n: number): CardName[] => DECK_LIST.slice(0, n);

/** the put-backs on offer to the player, as their sizes */
function sizes(h: ReturnType<typeof newChallengeGame>): number[] {
  return [...new Set(h.legal(PLAYER).filter(a => a.type === 'bottomCards')
    .map(a => (a as { handIndices: number[] }).handIndices.length))];
}

test('BL-86, #438: a challenge seat drawing 3 puts back 1, never 2', () => {
  const h = newChallengeGame(def(174300, NEW), deck(7));
  const me = h.state.players[PLAYER]!;
  assert.equal(me.hand.length, 7, 'opening 4 + the 3 cards the deck had left');
  assert.deepEqual(h.state.bottomDone, [false, true]);
  assert.equal(new E(h.state).bottomRequired(PLAYER), 1);
  assert.deepEqual(sizes(h), [1], 'every put-back on offer is one card');
  assert.throws(() => apply(h.state, { type: 'bottomCards', seat: PLAYER, handIndices: [0, 1] }), /exactly 1/);
  h.do({ type: 'bottomCards', seat: PLAYER, handIndices: [6] });
  assert.equal(h.state.players[PLAYER]!.hand.length, 6, 'kept 6: the 4 dealt and 2 of the 3 drawn');
  assert.equal(h.state.bottomDone, null);
});

test('BL-86: a challenge seat drawing 2 or fewer puts nothing back', () => {
  for (const [n, drawn] of [[6, 2], [5, 1]] as const) {
    const h = newChallengeGame(def(174301 + n, NEW), deck(n));
    assert.equal(h.state.players[PLAYER]!.hand.length, n, `drew ${drawn}: the whole deck is in hand`);
    assert.equal(h.state.bottomDone, null, `drew ${drawn}: no put-back step opens`);
    assert.ok(!h.legal(PLAYER).some(a => a.type === 'bottomCards'));
  }
});

test('BL-86: a challenge seat drawing 4 still puts back 2', () => {
  const h = newChallengeGame(def(174310, NEW), deck(40));
  assert.equal(h.state.players[PLAYER]!.hand.length, 8);
  assert.deepEqual(sizes(h), [2]);
});

test('BL-86: weeks before the change keep the real step: drew 3, put back 2', () => {
  assert.equal(challengeDeal(def(174320, OLD)).cardStepKeep, undefined, 'the old deal carries no key');
  const h = newChallengeGame(def(174320, OLD), deck(7));
  assert.equal(h.state.lesson?.cardStepKeep, undefined);
  assert.equal(h.state.bottomOwed, undefined);
  assert.deepEqual(sizes(h), [2]);
});

test('BL-86: constructed games and lesson deals are untouched', () => {
  const g = createGame(174330, ['A', 'B'], 'constructed', undefined, [deck(30), deck(30)]).state;
  assert.equal(g.bottomOwed, undefined);
  assert.deepEqual(g.bottomDone, [false, false]);
  for (const seat of [0, 1] as const) {
    assert.ok(legalActions(g, seat).filter(a => a.type === 'bottomCards').every(a => a.handIndices.length === 2));
  }
  assert.ok(!('cardStepKeep' in sanitizeLessonDeal({})!), 'a lesson deal without the knob carries no key');
  assert.equal(sanitizeLessonDeal({ cardStepKeep: 2 })!.cardStepKeep, 2);
});
