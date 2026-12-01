/* CR 703.7 — the deployment stack works exactly as the battle stack does: a
 * play goes on it, a trigger it causes goes on above it and resolves first.
 *
 * The engine drains a deployment play and its play trigger inside one action,
 * so the board explains it with beats (ui/flash.ts). A play under its own play
 * trigger must read as it does in battle: the play waits, the trigger above it
 * resolves, then the play resolves and its unit lands.
 *
 * Seeds 1631xx.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../../engine/src/harness.ts';
import type { GameState, Seat } from '../../engine/src/types.ts';
import { deferredKeys, queueFlashes, rowCaption, rowState, stackRows } from '../flash.ts';
import type { Flash } from '../flash.ts';
import { census } from '../motion.ts';
import type { Slot } from '../motion.ts';
import { give, giveResources, spawn, toDeployment } from '../../engine/test/util.ts';

const bornSince = (prev: GameState, next: GameState): Slot[] => {
  const had = new Set(census(prev).slots.map(s => s.key));
  return census(next).slots.filter(s => !had.has(s.key));
};

/** Lonely Forager (a spell unit) played in deployment under Unstable
 * Apparition, whose "when you play a nontoken spell" makes a Fireball */
function foragerUnderApparition(): { h: Harness; seat: Seat; q: Flash[]; events: ReturnType<Harness['do']> } {
  const h = new Harness(163101);
  toDeployment(h);
  const seat = h.state.deployPlayer!;
  spawn(h, seat, 'Unstable Apparition');
  giveResources(h, seat, 'water', 3);
  const idx = give(h, seat, 'Lonely Forager');
  const before = structuredClone(h.state);
  const events = h.do({ type: 'playCard', seat, handIndex: idx });
  const q = queueFlashes([], events, 0, new Map(), bornSince(before, h.state));
  return { h, seat, q, events };
}

const strip = (h: Harness, q: Flash[], now: number): string[] =>
  stackRows(h.state.stack, q, now).map(r => `${r.item.card ?? r.item.label.split(':')[0]}:${rowState(r)}`);

test('CT-581: the engine resolves the play trigger before the deployment play it rode on', () => {
  const { events } = foragerUnderApparition();
  const resolved = events.filter(e => e.type === 'resolved').map(e => e.msg);
  assert.equal(resolved.length, 2, 'the fixture is the real thing: a trigger and the play both resolve');
  assert.match(resolved[0]!, /Unstable Apparition/, 'the trigger, pushed above, resolves first');
  assert.match(resolved[1]!, /Lonely Forager/, 'the play resolves last');
});

test('CT-581: a deployment play waits under its play trigger, and resolves after it', () => {
  const { h, q } = foragerUnderApparition();
  const play = q.find(f => f.item.card === 'Lonely Forager')!;
  const trig = q.find(f => f.item.kind === 'triggered')!;
  assert.ok(play && trig, 'both had a beat');
  assert.ok(play.at < trig.at, 'the play goes on the strip first, the trigger above it');
  assert.ok(play.until > trig.until, 'and the play leaves after the trigger, as the stack resolves top first');
  assert.equal(play.resolvesAt, trig.until, 'the play starts resolving when the trigger has gone');

  assert.deepEqual(strip(h, q, play.at), ['Lonely Forager:waiting'], 'played: on the stack, not yet resolved');
  assert.deepEqual(strip(h, q, trig.at), ['Lonely Forager:waiting', 'Unstable Apparition:resolved'],
    'the trigger sits above the waiting play');
  const rows = stackRows(h.state.stack, q, trig.at);
  assert.equal(rowCaption(rows[0]!, rows).verb, 'resolves next', 'the waiting play reads as it does in battle');
  assert.deepEqual(strip(h, q, trig.until), ['Lonely Forager:resolved'], 'then the play resolves');
  assert.deepEqual(strip(h, q, play.until), [], 'and leaves');
});

test('CT-581: the play\'s unit lands after the trigger\'s Fireball, not before it', () => {
  const { h, q } = foragerUnderApparition();
  const play = q.find(f => f.item.card === 'Lonely Forager')!;
  const trig = q.find(f => f.item.kind === 'triggered')!;
  const forager = Object.values(h.state.entities).find(e => e.card === 'Lonely Forager')!;
  assert.ok(play.results?.includes(`e${forager.id}`), 'the play holds back its own unit');
  assert.ok(trig.results?.length, 'the trigger holds back its Fireball');
  const between = deferredKeys(q, trig.until);
  assert.ok(!trig.results!.some(k => between.has(k)), 'the Fireball has landed once the trigger is gone');
  assert.ok(between.has(`e${forager.id}`), 'while Forager is still on its way');
  assert.equal(deferredKeys(q, play.until).size, 0, 'and Forager lands when its own beat ends');
});

test('CT-581: a play nothing went on above keeps its beat exactly as before', () => {
  // Ignis Sprite: its spawn trigger is pushed only after the play resolved
  const h = new Harness(163102);
  toDeployment(h);
  const seat = h.state.deployPlayer!;
  giveResources(h, seat, 'fire', 6);
  const events = h.do({ type: 'playCard', seat, handIndex: give(h, seat, 'Ignis Sprite') });
  const q = queueFlashes([], events, 0);
  assert.equal(q.length, 2, 'the fixture is the real thing: a play and its spawn trigger');
  assert.ok(q.every(f => f.resolvesAt === undefined), 'nothing waits');
  assert.deepEqual(q.map(f => [f.at, f.until]), [[0, 1200], [1000, 2200]], 'the old pacing, untouched');
  assert.deepEqual(strip(h, q, 0).map(s => s.split(':')[1]), ['resolved'], 'it resolves as it arrives');
});
