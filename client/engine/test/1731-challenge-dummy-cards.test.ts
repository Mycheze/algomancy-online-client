/* WEEKLY CHALLENGES — Dummy Cards (client/docs/21-weekly-challenges.md
 * "What counts as used"; src/challenge.ts, cards/registry.ts DUMMY_CARD).
 *
 * A challenge deck may carry face-down filler: a game object that is drawn,
 * bottomed, recycled and discarded like a card, is never played, cast or
 * attached, and never counts toward the score, whatever it is spent on.
 *
 * Seeds 173100-173199.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECK_LIST } from '../src/cards/registry.ts';
import { DUMMY_CARD, allCardNames, getCard, isObjectCard } from '../src/cards/dsl.ts';
import { apply, checkDeck, createGame, legalActions, objectCardOf } from '../src/apply.ts';
import {
  DUMMY_DECK, PLAYER, challengeDeal, checkChallengeDeck, foldRun, newChallengeGame, newRun, scoreRun, settleDummy, verifyRun,
  type ChallengeDef, type RunAcc,
} from '../src/challenge.ts';
import type { Action, CardName, GameState } from '../src/types.ts';

const SPRITE = 'Ignis Sprite';   // r, 1/1
const def = (seed: number): ChallengeDef => ({
  id: `t${seed}`, week: '2026-12-06', title: 'Test', blurb: '', goal: { kind: 'unitsInPlay', n: 3 }, seed, par: 90,
});

/** two Dummy Cards on top, then Sprites: the turn-1 hand holds both dummies */
const DECK: CardName[] = [DUMMY_CARD, DUMMY_CARD, ...Array.from({ length: 18 }, () => SPRITE)];

/** what the plays and recycles touched: every player action that names a hand card */
const handCard = (s: GameState, a: Action): CardName | undefined =>
  'handIndex' in a ? s.players[a.seat]!.hand[a.handIndex] : undefined;

/** Bottom two Sprites, recycle both Dummy Cards for fire, turn the Prismites to
 * fire, play Sprites, never attack; until the goal is met. Asserts at every
 * player move that no Dummy Card is offered as a play. */
function drive(d: ChallengeDef, deck: CardName[]) {
  const h = newChallengeGame(d, deck);
  let acc: RunAcc = newRun(d.goal, deck);
  let state = createGame(d.seed, ['A', 'B'], 'constructed', undefined, [deck, [...DUMMY_DECK]], undefined, challengeDeal(d)).state;
  const fold = () => {
    for (const a of h.actions.slice(acc.actions)) {
      const r = apply(state, a);
      acc = foldRun(acc, state, a, r.state, r.events);
      state = r.state;
    }
  };
  let sawDummyInHand = false;
  for (let i = 0; i < 600 && h.state.phase !== 'gameover' && !acc.met; i++) {
    settleDummy(h);
    fold();
    if (acc.met) break;
    const p = h.state.players[PLAYER]!;
    const legal = h.legal(PLAYER);
    if (p.hand.includes(DUMMY_CARD)) sawDummyInHand = true;
    for (const a of legal) {
      assert.equal(objectCardOf(h.state, a), null, `a Dummy Card is never offered: ${JSON.stringify(a)}`);
    }
    const by = (t: Action['type']) => legal.find(a => a.type === t);
    const a = legal.find(x => x.type === 'bottomCards' && x.handIndices.every(j => p.hand[j] === SPRITE))
      ?? legal.find(x => x.type === 'recycleForResource' && p.hand[x.handIndex] === DUMMY_CARD && x.element === 'fire')
      ?? [...legal].reverse().find(x => x.type === 'activateResource')
      ?? legal.find(x => x.type === 'exchangePrismite' && x.element === 'fire')
      ?? legal.find(x => x.type === 'playCard' && p.hand[x.handIndex] === SPRITE)
      ?? by('donePlanning') ?? by('doneHaste')
      ?? legal.find(x => x.type === 'declareAttack' && x.columns.length === 0)
      ?? legal.find(x => x.type === 'declareBlocks' && Object.keys(x.blocks).length === 0)
      ?? by('passPriority') ?? by('doneDeploying') ?? by('decide');
    assert.ok(a, `the scripted player has a move (turn ${h.state.turn}, ${h.state.phase})`);
    h.do(a);
  }
  fold();
  assert.ok(sawDummyInHand, 'the Dummy Cards reached the hand');
  return { h, acc };
}

test('BL-87: the Dummy Card is a game object only a challenge deck may hold', () => {
  const c = getCard(DUMMY_CARD);
  assert.equal(c.kind, 'object');
  assert.deepEqual(c.factions ?? [], [], 'no element, so it pays no affinity');
  assert.ok(isObjectCard(DUMMY_CARD));
  assert.ok(allCardNames().includes(DUMMY_CARD));
  assert.ok(!DECK_LIST.includes(DUMMY_CARD), 'never in a constructed, draft or shared deal');
  assert.equal(checkDeck([...Array.from({ length: 29 }, () => SPRITE), DUMMY_CARD]).ok, false);
  const ok = checkChallengeDeck([DUMMY_CARD, SPRITE, DUMMY_CARD]);
  assert.deepEqual(ok, { ok: true, cards: [DUMMY_CARD, SPRITE, DUMMY_CARD] });
  assert.equal(checkChallengeDeck(['Training Construct']).ok, false);
});

test('BL-87 #439 #451: a Dummy Card recycled for a cost never counts in the score', () => {
  const d = def(173100);
  const { h, acc } = drive(d, DECK);
  assert.equal(acc.met, true);
  const recycled = h.actions.filter(a => a.type === 'recycleForResource').length;
  assert.ok(recycled >= 2, 'resources were made');
  // both recycles were Dummy Cards: replay the log and read the card each one took
  let s = createGame(d.seed, ['A', 'B'], 'constructed', undefined, [DECK, [...DUMMY_DECK]], undefined, challengeDeal(d)).state;
  const recycledNames: CardName[] = [];
  for (const a of h.actions) {
    if (a.type === 'recycleForResource') recycledNames.push(handCard(s, a)!);
    s = apply(s, a).state;
  }
  assert.deepEqual(recycledNames, [DUMMY_CARD, DUMMY_CARD]);
  assert.equal(acc.used[DUMMY_CARD], undefined, 'a Dummy Card is never a used copy');
  const score = scoreRun(acc, d.par);
  assert.equal(score.unique, 1, 'only the Sprites count');
  assert.equal(score.elements, 1, 'fire, and nothing for the dummies');
  assert.equal(score.cards, acc.used[SPRITE]! <= 2 ? 1 : 1 + acc.used[SPRITE]! - 2);
  // the server's verifyRun deals and scores the same deck the same way
  const v = verifyRun(d, DECK, h.actions);
  assert.ok(v.ok, v.ok ? '' : v.error);
  assert.deepEqual(v.score, score);
});

test('BL-87: no action plays, casts, prophesies or attaches a Dummy Card', () => {
  const d = def(173101);
  const h = newChallengeGame(d, DECK);
  settleDummy(h);
  const s = h.state;
  const at = s.players[PLAYER]!.hand.indexOf(DUMMY_CARD);
  assert.ok(at >= 0, 'a Dummy Card is in the opening hand');
  for (const a of [
    { type: 'playCard', seat: PLAYER, handIndex: at },
    { type: 'prophesy', seat: PLAYER, from: 'hand', index: at },
    { type: 'augment', seat: PLAYER, from: 'hand', index: at },
  ] as Action[]) {
    assert.equal(objectCardOf(s, a), DUMMY_CARD);
    assert.throws(() => apply(s, a), /Dummy Card cannot be played/, a.type);
  }
  // the gate is the card, not the seat's moment: a Sprite in the same hand is not caught by it
  const sprite = s.players[PLAYER]!.hand.indexOf(SPRITE);
  assert.equal(objectCardOf(s, { type: 'playCard', seat: PLAYER, handIndex: sprite }), null);
  // it can be bottomed in the card step, as any card can (recycling: the run above)
  assert.ok(legalActions(s, PLAYER).some(a => a.type === 'bottomCards' && a.handIndices.includes(at)));
});

test('BL-87: in deployment, with mana open and a Dummy Card in hand, only the real cards are offered', () => {
  const d = def(173102);
  const h = newChallengeGame(d, DECK);
  // keep the dummies: bottom two Sprites, recycle Sprites for fire, open everything, then deploy
  for (let i = 0; i < 60 && h.state.phase !== 'deploy'; i++) {
    settleDummy(h);
    if ((h.state.phase as string) === 'deploy') break;   // the dummy's settling can end the battle
    const p = h.state.players[PLAYER]!;
    const legal = h.legal(PLAYER);
    const by = (t: Action['type']) => legal.find(a => a.type === t);
    const a = legal.find(x => x.type === 'bottomCards' && x.handIndices.every(j => p.hand[j] === SPRITE))
      ?? legal.find(x => x.type === 'recycleForResource' && p.hand[x.handIndex] === SPRITE && x.element === 'fire'
        && p.resources.length < 4)
      ?? [...legal].reverse().find(x => x.type === 'activateResource')
      ?? legal.find(x => x.type === 'exchangePrismite' && x.element === 'fire')
      ?? by('donePlanning') ?? by('doneHaste')
      ?? legal.find(x => x.type === 'declareAttack' && x.columns.length === 0)
      ?? legal.find(x => x.type === 'declareBlocks' && Object.keys(x.blocks).length === 0)
      ?? by('passPriority');
    assert.ok(a, `a move toward deployment (${h.state.phase})`);
    h.do(a);
  }
  assert.equal(h.state.phase, 'deploy');
  const s = h.state;
  const hand = s.players[PLAYER]!.hand;
  assert.ok(hand.includes(DUMMY_CARD), 'a Dummy Card is still in hand');
  const all = legalActions(s, PLAYER);
  assert.ok(all.some(a => a.type === 'playCard' && hand[a.handIndex] === SPRITE), 'non-vacuous: a Sprite can be played');
  assert.deepEqual(all.filter(a => objectCardOf(s, a) !== null), [], 'and nothing plays or attaches the Dummy Card');
  assert.throws(() => apply(s, { type: 'playCard', seat: PLAYER, handIndex: hand.indexOf(DUMMY_CARD) }), /Dummy Card cannot be played/);
});
