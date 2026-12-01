/* CR 703.7 — the deployment stack works exactly as the battle stack does, so a
 * unit played there is named in the log as it is played, before it spawns, as
 * a spell played there already is. In battle the stack push names it.
 *
 * Seeds 1634xx.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../src/harness.ts';
import type { CardName, EngineEvent, EntityId, Seat } from '../src/types.ts';
import { revealView } from '../../ui/reveal.ts';
import { give, giveResources, spawn, toDeployment, toNextBattle } from './util.ts';

const lines = (evs: readonly EngineEvent[]): string[] => evs.filter(e => e.msg).map(e => e.msg);

function whaleInDeployment(): { h: Harness; seat: Seat; events: EngineEvent[] } {
  const h = new Harness(163401);
  toDeployment(h);
  const seat = h.state.deployPlayer! as Seat;
  giveResources(h, seat, 'water', 6);
  const events = h.do({ type: 'playCard', seat, handIndex: give(h, seat, 'Good Whale') });
  return { h, seat, events };
}

test('CT-584, #447: a unit played in deployment is named as it is played, before it spawns', () => {
  const { h, seat, events } = whaleInDeployment();
  const who = h.state.players[seat]!.name;
  const log = lines(events);
  const played = log.indexOf(`${who} plays Good Whale.`);
  const spawned = log.findIndex(l => /spawns Good Whale/.test(l));
  assert.ok(spawned >= 0, `the fixture is real: the whale spawned (${JSON.stringify(log)})`);
  assert.ok(played >= 0, `the play has its own line (${JSON.stringify(log)})`);
  assert.ok(played < spawned, 'and it comes before the spawn');
  assert.equal(log.filter(l => /plays Good Whale/.test(l)).length, 1, 'once');
  assert.equal(events.find(e => e.msg === `${who} plays Good Whale.`)!.type, 'cardPlayed');
});

test('CT-584: the deployment recap still shows the played unit as one card', () => {
  const { h, events } = whaleInDeployment();
  const cardOf = (id: EntityId): CardName | null => h.state.entities[id]?.card ?? null;
  const view = revealView(events, cardOf);
  const whales = view.rows.filter(r => r.card === 'Good Whale');
  assert.equal(whales.length, 1, 'one row for the whale');
  assert.equal(whales[0]!.count, 1, 'counted once, not as a play and a spawn');
});

test('CT-584: a unit played into the battle window is named once, by its stack line', () => {
  const h = new Harness(163402);
  toDeployment(h);
  const A = h.state.deployPlayer! as Seat;
  const attacker = spawn(h, A, 'Good Whale');
  giveResources(h, A, 'metal', 2);
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[attacker]] });
  const events = h.do({ type: 'playCard', seat: A, handIndex: give(h, A, 'Monke') });
  const log = lines(events);
  assert.ok(log.includes('Monke → stack.'), `the window names it (${JSON.stringify(log)})`);
  assert.equal(log.filter(l => /Monke/.test(l)).length, 1, 'and nothing names the play twice');
});
