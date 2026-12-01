/* CT-580 / report #442 — Discharge's counter cost, as the bar draws it.
 *
 * "[Switch1] /[Remove X +1/+1 counters from allies]: I deal X damage to target
 * unit." The engine asks one ally at a time and re-asks after each pick, so X
 * can reach every counter on every ally. The bar's dial sizes ONE pick (a pick
 * names one unit, so it caps at the biggest stack), and the loudest button on
 * the first ask was the stop at X = 0. A player who dialled the stepper and
 * pressed that button cast Discharge for nothing, twice in one evening.
 *
 * Board: four attacking allies holding 8, 2, 8 and 1 counters — the shape of
 * the reported game (19 counters, the biggest stack 8).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client } from './ui-driver.ts';
import { Harness } from '../../engine/src/harness.ts';
import type { Decision, EntityId, Seat } from '../../engine/src/types.ts';
import { counterPoolLeft, counterStopClass } from '../inspect.ts';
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

const stopIndex = (d: Decision): number =>
  d.options.findIndex(o => !!o.value && typeof o.value === 'object' && 'doneCost' in (o.value as object));

/** the class the bar gives the button that answers option `i` */
function buttonClass(html: string, i: number): string {
  const m = new RegExp(`<button (?:class="([^"]*)" )?data-btn="decide" data-i="${i}"`).exec(html);
  assert.ok(m, `no button answers option ${i}`);
  return m[1] ?? '';
}

test('CT-580: the engine offers every counter on every ally — the premise', () => {
  const { h } = discharge();
  const d = h.state.decision!;
  assert.match(d.prompt, /X = 0 so far/);
  assert.equal(d.counterMax, 8, 'one pick takes at most the biggest stack');
  assert.equal(counterPoolLeft(d), 19, 'but the menu reaches all 19');
  assert.ok(stopIndex(d) >= 0, 'and X = 0 is a legal stop');
});

test('CT-580 #442 #443: the bar says the whole pool, and the X = 0 stop is not its main button', () => {
  const { h, A } = discharge();
  const html = ui.join(h.state, A, []);
  const d = h.state.decision!;
  assert.match(html, /19 counters left on 4 units/, 'the pool across every ally is said');
  assert.match(html, /per unit/, 'the dial says it sizes one unit’s pick');
  assert.equal(counterStopClass(d, d.options[stopIndex(d)]!), 'declinebtn');
  assert.equal(buttonClass(html, stopIndex(d)), 'declinebtn',
    'stopping at X = 0 is drawn as backing out, not as paying');
});

test('CT-580: after one unit is paid, the bar says what is left and the stop commits', () => {
  const { h, A, allies } = discharge(16281);
  ui.join(h.state, A, []);
  ui.click({ btn: 'ctrall' });
  ui.actions();
  ui.click({ act: 'unit', id: allies[0]! });
  const sent = ui.actions();
  assert.equal(sent.length, 1, 'a click on an attacking ally answers the cost');
  h.do(sent[0]!);
  assert.equal(h.state.entities[allies[0]!]!.counters, 0, 'All took the whole stack of 8');
  const html = ui.update(h.state, []);
  const d = h.state.decision!;
  assert.match(d.prompt, /X = 8 so far/);
  assert.match(html, /11 counters left on 3 units/, 'the second unit is plainly still on offer');
  assert.equal(buttonClass(html, stopIndex(d)), 'commitbtn', 'X = 8 is a real X: its stop commits');
});
