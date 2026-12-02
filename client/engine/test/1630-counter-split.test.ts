/* A counter cost answered in one go: `decide` with the per-unit counts.
 *
 * Discharge: "[Remove X +1/+1 counters from allies]: I deal X damage to target
 * unit." The engine asks one ally at a time (CR 702.6b); a split answers the
 * whole cost at once and must reach exactly the state its single picks reach.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../src/harness.ts';
import type { EntityId, Seat } from '../src/types.ts';
import { counterSplitUnits, isCounterPick } from '../src/counter-split.ts';
import { ent, give, giveResources, pass, pick, spawn, toDeployment, toNextBattle } from './util.ts';

function discharge(seed = 16300): { h: Harness; A: Seat; allies: EntityId[]; foe: EntityId } {
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.deployPlayer!, D = (1 - A) as Seat;
  const allies = [8, 2, 8, 1].map(n => {
    const id = spawn(h, A, 'Unit Token');
    h.state.entities[id]!.counters = n;
    return id;
  });
  const foe = spawn(h, D, 'Lurking Slimebeast');
  giveResources(h, A, 'metal', 1);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: allies.map(id => [id]) });
  h.do({ type: 'playCard', seat: A, handIndex: give(h, A, 'Discharge') });
  return { h, A, allies, foe };
}

test('#442: one split pays Discharge across every ally, and X is the total', () => {
  const { h, A, allies, foe } = discharge();
  assert.ok(isCounterPick(h.state.decision));
  assert.deepEqual(counterSplitUnits(h.state.decision), allies, 'the units, in menu order');
  h.do({ type: 'decide', seat: A, choice: [8, 2, 3, 0] });
  assert.deepEqual(allies.map(id => ent(h, id)!.counters), [0, 0, 5, 1]);
  assert.match(h.state.decision!.prompt, /target unit/, 'the cost is paid; now aim');
  pick(h, { unit: foe });
  pass(h);
  assert.equal(ent(h, foe), undefined, 'X = 13 kills the 8/3');
});

test('#442: a split reaches the state its single picks reach', () => {
  const a = discharge(16301), b = discharge(16301);
  a.h.do({ type: 'decide', seat: a.A, choice: [3, 0, 0, 1] });
  pick(b.h, { counterFrom: b.allies[0], n: 3 });
  pick(b.h, { counterFrom: b.allies[3] });
  pick(b.h, { doneCost: true });
  // one action where the clicks took three: everything but the count agrees
  assert.equal(a.h.state.actionCount + 2, b.h.state.actionCount);
  assert.deepEqual({ ...a.h.state, actionCount: 0 }, { ...b.h.state, actionCount: 0 });
});

test('#442: the whole pool is a legal split — the variable cost closes itself', () => {
  const { h, A, allies } = discharge(16302);
  h.do({ type: 'decide', seat: A, choice: [8, 2, 8, 1] });
  assert.deepEqual(allies.map(id => ent(h, id)!.counters), [0, 0, 0, 0]);
  assert.match(h.state.decision!.prompt, /target unit/);
});

test('#442: all zeros is the X = 0 stop', () => {
  const { h, A, allies } = discharge(16303);
  h.do({ type: 'decide', seat: A, choice: [0, 0, 0, 0] });
  assert.deepEqual(allies.map(id => ent(h, id)!.counters), [8, 2, 8, 1]);
  assert.match(h.state.decision!.prompt, /target unit/);
});

test('#442: a bad split is refused and changes nothing', () => {
  const { h, A } = discharge(16304);
  const before = structuredClone(h.state);
  for (const choice of [[9, 0, 0, 0], [1, 1, 1], [1, 0, 0, 0, 0], [-1, 0, 0, 0], [1.5, 0, 0, 0]]) {
    assert.throws(() => h.do({ type: 'decide', seat: A, choice }), /counter split|names every unit/, JSON.stringify(choice));
    assert.deepEqual(h.state, before, `${JSON.stringify(choice)} left the state as it was`);
  }
});

test('#442: Soul Reaver, from me: a split of its own counters, and X = 0 is not on offer (X ≥ 1)', () => {
  const h = new Harness(16305);
  toDeployment(h);
  const A = h.state.deployPlayer!, D = (1 - A) as Seat;
  const sr = spawn(h, A, 'Soul Reaver');
  h.state.entities[sr]!.counters = 3;
  const slime = spawn(h, D, 'Lurking Slimebeast');
  giveResources(h, A, 'metal', 1);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[sr]] });
  h.do({ type: 'activateAbility', seat: A, entityId: sr, abilityIndex: 0, via: 'augment' });
  assert.deepEqual(counterSplitUnits(h.state.decision), [sr]);
  assert.throws(() => h.do({ type: 'decide', seat: A, choice: [0] }), /whole cost/);
  h.do({ type: 'decide', seat: A, choice: [2] });
  assert.equal(ent(h, sr)!.counters, 1);
  pick(h, { unit: slime });
  pass(h);
  assert.equal(ent(h, slime)!.damage, 2);
});
