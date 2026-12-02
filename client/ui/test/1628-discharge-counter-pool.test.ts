/* CT-580 / reports #442 #443 — Discharge's counter cost, paid off the board.
 *
 * "[Switch1] /[Remove X +1/+1 counters from allies]: I deal X damage to target
 * unit." The engine asks one ally at a time. The bar used to carry a dial that
 * sized the NEXT click (so it capped at the biggest stack) beside a stop at
 * X = 0, and a player who dialled it and pressed the button in front of them
 * cast Discharge for nothing, twice in one evening.
 *
 * Now every ally the cost can take from wears a dial — −, a die, + — the bar
 * says X and Pay, and Pay sends the whole split as one answer.
 *
 * Board: four attacking allies holding 8, 2, 8 and 1 counters — the shape of
 * the reported game (19 counters, the biggest stack 8).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client } from './ui-driver.ts';
import { Harness } from '../../engine/src/harness.ts';
import type { EntityId, Seat } from '../../engine/src/types.ts';
import { afterRemoval, counterSplitView, fillSplit, stepSplit, type SplitDecisionLike } from '../countersplit.ts';
import { give, giveResources, spawn, toDeployment, toNextBattle } from '../../engine/test/util.ts';

const ui = await client();

function discharge(seed = 16280): { h: Harness; A: Seat; allies: EntityId[] } {
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.deployPlayer!, D = (1 - A) as Seat;
  const allies = [8, 2, 8, 1].map(n => {
    const id = spawn(h, A, 'Unit Token');
    h.state.entities[id]!.counters = n;
    return id;
  });
  spawn(h, D, 'Lurking Slimebeast');
  giveResources(h, A, 'metal', 1);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: allies.map(id => [id]) });
  h.do({ type: 'playCard', seat: A, handIndex: give(h, A, 'Discharge') });
  return { h, A, allies };
}

/** the dial on `id`: the die's count, or null when the unit wears none */
function dialOn(html: string, id: EntityId): number | null {
  const m = new RegExp(`data-btn="ctrtog" data-id="${id}"[^>]*title="(\\d+) of`).exec(html);
  return m ? Number(m[1]) : null;
}

test('CT-580 #442: every ally wears a dial at 0, and the bar pays X, not a stop', () => {
  const { h, A, allies } = discharge();
  const html = ui.join(h.state, A, []);
  assert.deepEqual(allies.map(id => dialOn(html, id)), [0, 0, 0, 0], 'a dial on each of the four allies');
  assert.match(html, /data-btn="ctrpay" class="declinebtn">Pay X = 0</, 'at X = 0 Pay is the quiet button');
  assert.match(html, /X = 0 deals no damage/, 'and it says what X = 0 does');
  assert.doesNotMatch(html, /That's enough/, 'the engine\'s stop is not drawn: Pay is the stop');
  assert.doesNotMatch(html, /data-btn="ctrall"/, 'the old next-click dial is gone');
});

test('CT-580 #442 #443: X reaches every counter — dials, the die, the unit itself — and Pay sends one answer', () => {
  const { h, A, allies } = discharge(16281);
  ui.join(h.state, A, []);
  ui.click({ btn: 'ctrtog', id: allies[0]! });             // the die: all 8
  ui.click({ btn: 'ctradd', id: allies[1]! });
  ui.click({ btn: 'ctradd', id: allies[1]! });             // 2
  ui.click({ act: 'unit', id: allies[2]! });               // the unit itself: all 8
  ui.click({ btn: 'ctradd', id: allies[3]! });
  let html = ui.click({ btn: 'ctrsub', id: allies[3]! });  // back to 0
  assert.deepEqual(allies.map(id => dialOn(html, id)), [8, 2, 8, 0]);
  assert.equal(ui.actions().length, 0, 'nothing is sent while the dials move');
  assert.match(html, /data-btn="ctrpay" class="commitbtn">Pay X = 18</);
  assert.match(html, /ctrafter">→ 1\/1</, 'each dial says what its unit becomes: 9/9 back to 1/1');
  html = ui.click({ btn: 'ctrpay' });
  const sent = ui.actions();
  assert.deepEqual(sent, [{ type: 'decide', seat: A, choice: [8, 2, 8, 0] }]);
  h.do(sent[0]!);
  assert.deepEqual(allies.map(id => h.state.entities[id]!.counters), [0, 0, 0, 1]);
  assert.match(h.state.decision!.prompt, /target unit/, 'paid in one go; now aim');
});

test('CT-580: All and None on the bar', () => {
  const { h, A, allies } = discharge(16282);
  ui.join(h.state, A, []);
  let html = ui.click({ btn: 'ctrfill' });
  assert.deepEqual(allies.map(id => dialOn(html, id)), [8, 2, 8, 1]);
  assert.match(html, />Pay X = 19</);
  html = ui.click({ btn: 'ctrnone' });
  assert.deepEqual(allies.map(id => dialOn(html, id)), [0, 0, 0, 0]);
});

test('CT-580: a new question starts every dial at 0; the dials clamp to each unit', () => {
  const dec: SplitDecisionLike = {
    id: 7, prompt: 'Discharge: remove X +1/+1 counters from allies (X = 0 so far) — additional cost',
    options: [
      { label: 'a', value: { counterFrom: 1 } }, { label: 'a2', value: { counterFrom: 1, n: 2 } },
      { label: 'b', value: { counterFrom: 2 } },
      { label: 'stop', value: { doneCost: true } },
    ],
  };
  let d = stepSplit(dec, null, 1 as EntityId, 'add');
  d = stepSplit(dec, d, 1 as EntityId, 'add');
  d = stepSplit(dec, d, 1 as EntityId, 'add');
  assert.deepEqual(counterSplitView(dec, d).counts, [2, 0], '+ stops at the stack');
  d = stepSplit(dec, d, 1 as EntityId, 'toggle');
  assert.deepEqual(counterSplitView(dec, d).counts, [0, 0], 'the die at its top flips to none');
  d = fillSplit(dec, d, true);
  assert.equal(counterSplitView(dec, d).total, 3);
  assert.deepEqual(counterSplitView({ ...dec, id: 8 }, d).counts, [0, 0], 'a new decision id resets');
});

test('CT-580: Soul Reaver (X ≥ 1, from me): one dial, and Pay is off at 0', () => {
  const h = new Harness(16283);
  toDeployment(h);
  const A = h.state.deployPlayer!, D = (1 - A) as Seat;
  const sr = spawn(h, A, 'Soul Reaver');
  h.state.entities[sr]!.counters = 3;
  spawn(h, D, 'Lurking Slimebeast');
  giveResources(h, A, 'metal', 1);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[sr]] });
  h.do({ type: 'activateAbility', seat: A, entityId: sr, abilityIndex: 0, via: 'augment' });
  let html = ui.join(h.state, A, []);
  assert.equal(dialOn(html, sr), 0);
  assert.match(html, /data-btn="ctrpay" class="declinebtn" disabled>Pay X = 0</);
  assert.match(html, /take at least 1/);
  html = ui.click({ btn: 'ctrtog', id: sr });
  assert.match(html, /data-btn="ctrpay" class="commitbtn">Pay X = 3</);
});

test('CT-580: the dial says when taking counters kills the unit (damage already marked)', () => {
  assert.deepEqual(afterRemoval(4, 4, 2, 2), { p: 2, t: 2, dies: true });
  assert.deepEqual(afterRemoval(4, 4, 1, 2), { p: 2, t: 2, dies: false });
  assert.deepEqual(afterRemoval(4, 4, 3, 0), { p: 4, t: 4, dies: false }, 'nothing taken, nothing said');
});
