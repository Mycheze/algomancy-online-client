/* CR 803.5 — A {BURST} GROUP MAY BE CAST IN PART.
 *
 * The designer, rules-questions 2025-08-12, asked whether a player with five
 * Fireballs and too little mana is forced to pay for them all or cannot cast
 * any: "You can decide not to play some fireballs and the ones you don't play
 * will be erased". So the cast is offered whenever ONE token can be paid for,
 * the caster plays as many as they choose (at least the one cast), pays for
 * those alone, and the rest of the group is erased as it is cast.
 *
 * Seeds 162900-162999.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../src/harness.ts';
import { E } from '../src/engine.ts';
import { finishBattle, giveResources, pass, pick, spawn, toDeployment, toNextBattle, tokensOf } from './util.ts';
import type { Action, EntityId, Seat } from '../src/types.ts';

/** D defends with four Fireball 1 tokens under Tranquility (each costs [1] in
 * battle) and `mana` open, holding priority with an empty stack */
function fourFireballs(seed: number, mana: number): { h: Harness; A: Seat; D: Seat; ids: EntityId[] } {
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.initiative, D = (1 - A) as Seat;
  const atk = spawn(h, A, 'Unit Token');
  spawn(h, D, 'Tranquility');
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[atk]] });
  const e = new E(h.state);
  const r = e.homeRegion(D);
  for (let i = 0; i < 4; i++) e.createSpellToken(D, 'Fireball', 1, r);
  h.state = e.s;
  if (mana) giveResources(h, D, 'fire', mana);
  pass(h);
  assert.equal(h.state.priority, D, 'setup: D holds priority');
  assert.equal(new E(h.state).manaToPlay(D, 'Fireball', { region: r, purpose: 'play' }), 1, 'setup: a Fireball costs [1]');
  assert.equal(new E(h.state).openMana(D), mana, 'setup: open mana');
  const ids = tokensOf(h, D).filter(t => t.card === 'Fireball').map(t => t.id).sort((a, z) => a - z);
  return { h, A, D, ids };
}
const offers = (h: Harness, seat: Seat, id: EntityId): boolean =>
  h.legal(seat).some((a: Action) => a.type === 'castSpellToken' && a.entityId === id);
const fireballsLeft = (h: Harness, D: Seat) => tokensOf(h, D).filter(t => t.card === 'Fireball').length;
const stopIndex = (h: Harness): number =>
  h.state.decision!.options.findIndex(o => typeof o.value === 'object' && o.value !== null && 'stopBurst' in o.value);

test('CT-578 #441: four Fireballs and mana for two — the cast is offered, two are played and the other two erased', () => {
  const { h, A, D, ids } = fourFireballs(162900, 2);
  assert.ok(offers(h, D, ids[0]!), 'mana for one Fireball is enough to offer the cast');
  h.do({ type: 'castSpellToken', seat: D, entityId: ids[2]!, ordered: true, firstPick: true });
  pick(h, { player: A });
  assert.equal(h.state.suspension?.type, 'burstPick', 'the second Fireball is asked for');
  assert.ok(stopIndex(h) >= 0, 'and the caster may stop at one');
  pick(h, { unit: ids[0]! });
  pick(h, { player: A });
  assert.equal(h.state.stack.length, 2, 'a third is not paid for, so the cast ends at two');
  assert.equal(fireballsLeft(h, D), 0, 'the two not played are erased');
  assert.equal(new E(h.state).openMana(D), 0, 'the two played cost [2]');
  assert.ok(h.log.some(l => /plays 2 of 4 Fireball tokens; the rest are erased/.test(l)), 'and the log says so');
  assert.equal(h.state.priority, A, 'the opponent gets priority once the group is on the stack');
  finishBattle(h);
});

test('CT-578: with mana for all four the caster may still play one, pay [1], and erase three', () => {
  const { h, A, D, ids } = fourFireballs(162901, 4);
  h.do({ type: 'castSpellToken', seat: D, entityId: ids[1]!, ordered: true, firstPick: true });
  pick(h, { player: A });
  const stop = stopIndex(h);
  assert.equal(stop, h.state.decision!.options.length - 1, 'the stop is the last option, after every token');
  h.do({ type: 'decide', seat: D, choice: stop });
  assert.deepEqual(h.state.stack.map(i => i.x), [1]);
  assert.equal(fireballsLeft(h, D), 0, 'three erased');
  assert.equal(new E(h.state).openMana(D), 3, 'only the one played is paid for');
  finishBattle(h);
});

test('CT-578: the first question of an ordered burst has no stop — at least one is played', () => {
  const { h, D, ids } = fourFireballs(162902, 4);
  h.do({ type: 'castSpellToken', seat: D, entityId: ids[0]!, ordered: true });
  assert.equal(h.state.suspension?.type, 'burstPick');
  assert.equal(stopIndex(h), -1);
  finishBattle(h);
});

test('CT-578: an unordered cast plays all it can pay for, the cast token first, and erases the rest', () => {
  const { h, A, D, ids } = fourFireballs(162903, 2);
  h.do({ type: 'castSpellToken', seat: D, entityId: ids[3]! });
  pick(h, { player: A }); pick(h, { player: A });
  assert.equal(h.state.stack.length, 2);
  assert.equal(fireballsLeft(h, D), 0);
  assert.equal(new E(h.state).openMana(D), 0);
  finishBattle(h);
});

test('CT-578: with no mana for even one the cast is neither offered nor accepted', () => {
  const { h, D, ids } = fourFireballs(162904, 0);
  assert.ok(!offers(h, D, ids[0]!));
  assert.throws(() => h.do({ type: 'castSpellToken', seat: D, entityId: ids[0]!, ordered: true, firstPick: true }), /cannot pay/);
  assert.equal(fireballsLeft(h, D), 4, 'nothing is erased by a refused cast');
  finishBattle(h);
});
