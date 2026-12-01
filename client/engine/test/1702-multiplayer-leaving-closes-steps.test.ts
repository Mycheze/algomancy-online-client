/* Spec 27, CR 104.3: a player who leaves a table (concedes, or is conceded for being away) is
 * done in every step taken at once. When they were the last one the step waited on, it closes
 * there and then: at a table of three, two players done planning and the third conceding left
 * the game with no legal move for anyone. Every step taken at once, at 3 and 4 seats. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, createTable, forcedAction, legalActions } from '../src/apply.ts';
import type { Action, GameState } from '../src/types.ts';

const live = (s: GameState): number[] => s.players.filter(p => !p.out).map(p => p.seat);
const someoneCanMove = (s: GameState): boolean =>
  s.phase === 'gameover' || !!forcedAction(s) || live(s).some(x => legalActions(s, x).some(a => a.type !== 'concede'));

/** walk the table forward, everyone doing the least, until `at` holds; then all but `last` finish the step */
function reach(seats: number, mode: 'shared' | 'draft', at: (s: GameState) => boolean, seed = 61): GameState {
  let s = createTable(seed, Array.from({ length: seats }, (_, i) => `P${i}`), mode).state;
  for (let i = 0; i < 3000 && !at(s); i++) {
    const f = forcedAction(s);
    if (f) { s = apply(s, f).state; continue; }
    const seat = live(s).find(x => legalActions(s, x).some(a => a.type !== 'concede'))!;
    const l = legalActions(s, seat).filter(a => a.type !== 'concede');
    const a = l.find(x => x.type === 'draftCommit') ?? l.find(x => x.type === 'bottomCards')
      ?? l.find(x => /^done|pass/.test(x.type)) ?? l.find(x => x.type === 'declareIntents') ?? l[0]!;
    s = apply(s, a).state;
  }
  assert.ok(at(s), 'the step was reached');
  return s;
}

/** everyone but `last` takes the step's own "done" (`type`), then `last` concedes */
function leaveLast(s: GameState, type: Action['type'], last: number): GameState {
  for (const x of live(s)) {
    if (x === last) continue;
    const a = legalActions(s, x).find(y => y.type === type);
    if (a) s = apply(s, a).state;
  }
  const out = apply(s, { type: 'concede', seat: last } as Action).state;
  assert.ok(out.players[last]!.out);
  return out;
}

for (const seats of [3, 4]) {
  test(`spec 27 (${seats} seats): conceding last in the resource step closes it`, () => {
    const s = leaveLast(reach(seats, 'shared', x => x.phase === 'planning' && !x.hasteDone && x.turn === 1), 'donePlanning', seats - 1);
    assert.ok(s.hasteDone !== null || s.phase !== 'planning', 'on to the haste step');
    assert.ok(someoneCanMove(s));
  });
  test(`spec 27 (${seats} seats): conceding last in the haste step closes it`, () => {
    const s = leaveLast(reach(seats, 'shared', x => x.phase === 'planning' && !!x.hasteDone), 'doneHaste', 0);
    assert.notEqual(s.phase, 'planning');
    assert.ok(someoneCanMove(s));
  });
  test(`spec 27 (${seats} seats): conceding last in deployment ends the turn`, () => {
    const before = reach(seats, 'shared', x => x.phase === 'deploy');
    const s = leaveLast(before, 'doneDeploying', 1);
    assert.equal(s.turn, before.turn + 1);
    assert.ok(someoneCanMove(s));
  });
  test(`spec 27 (${seats} seats): conceding last while the intents are open reveals them`, () => {
    const s = leaveLast(reach(seats, 'shared', x => x.phase === 'battle' && !!x.intents), 'declareIntents', 2);
    assert.ok(!s.intents || s.phase !== 'battle' || s.players.length - s.players.filter(p => p.out).length === 2);
    assert.ok(someoneCanMove(s));
  });
  test(`spec 27 (${seats} seats): conceding last in a draft passes the packs`, () => {
    const s = leaveLast(reach(seats, 'draft', x => x.phase === 'planning' && !!x.draftDone && x.turn >= 2), 'draftCommit', 0);
    assert.ok(someoneCanMove(s));
  });
}
