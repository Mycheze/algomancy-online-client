/* A unit an effect sacrifices to pay its own cost may not also be that effect's
 * target (CR 702.3f, 705.3d). Targets are declared before the fixed costs are
 * paid, so the rule is kept from both ends: a declared target is not offered as
 * the sacrifice, and a unit the cost cannot do without is not offered as a
 * target. Seeds 16270-16279.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../src/harness.ts';
import {
  ent, give, giveResources, notOffered, offered, pass, pick, spawn, toDeployment, toNextBattle,
} from './util.ts';
import type { Seat } from '../src/types.ts';

const other = (s: Seat): Seat => (1 - s) as Seat;

/** D casts Sacrificial Burst in A's attack, with `mine` units of its own */
function burst(seed: number, mine: string[]) {
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.initiative, D = other(A);
  const atkr = spawn(h, A, 'Ignis Sprite');
  const own = mine.map(n => spawn(h, D, n));
  const [first, second] = own as [number, number];
  giveResources(h, D, 'fire', 1);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[atkr]] });
  pass(h);
  h.do({ type: 'playCard', seat: D, handIndex: give(h, D, 'Sacrificial Burst') });
  assert.equal(h.state.decision?.kind, 'targets');
  return { h, A, D, atkr, first, second };
}

test('Sacrificial Burst aimed at your own unit cannot sacrifice that unit to pay for it', () => {
  const { h, first: drifter, second: whale } = burst(16270, ['Curio Drifter', 'Good Whale']);
  pick(h, { unit: drifter });
  notOffered(h, { unit: drifter }, 'it is the target');
  assert.deepEqual(offered(h), [JSON.stringify({ unit: whale })]);
  pick(h, { unit: whale });
  assert.ok(!ent(h, whale), 'the other unit paid');
  assert.ok(ent(h, drifter), 'the target is still there to be hit');
});

test('Sacrificial Burst never offers your only unit as its target: the cost needs it', () => {
  const { h, atkr, first: drifter } = burst(16271, ['Curio Drifter']);
  notOffered(h, { unit: drifter }, 'it is the only unit that can pay');
  assert.ok(offered(h).includes(JSON.stringify({ unit: atkr })), 'other units stay targetable');
  pick(h, { unit: atkr });
  pick(h, { unit: drifter });
  assert.ok(!ent(h, drifter), 'the sacrifice is paid');
});

test('Throwing Boulder cannot aim its "Sacrifice me" throw at itself', () => {
  const h = new Harness(16273);
  toDeployment(h);
  const A = h.state.initiative, D = other(A);
  const boulder = spawn(h, A, 'Throwing Boulder');
  spawn(h, A, 'Curio Drifter');
  const whale = spawn(h, D, 'Good Whale');
  toNextBattle(h, A);
  const ids = Object.values(h.state.entities).filter(u => u.controller === A).map(u => u.id);
  h.do({ type: 'declareAttack', seat: A, columns: [[boulder, ...ids.filter(i => i !== boulder)]] });
  h.do({ type: 'activateAbility', seat: A, entityId: boulder, abilityIndex: 0, via: 'augment' });
  notOffered(h, { unit: boulder }, 'its cost sacrifices it');
  pick(h, { unit: whale });
  assert.equal(ent(h, boulder), undefined, 'the Boulder was sacrificed as the cost');
});
