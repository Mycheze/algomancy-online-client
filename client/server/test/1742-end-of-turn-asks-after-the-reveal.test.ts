/* CR D1.4b, 508.1: deployment's hidden segment ends at its barrier, when every player is done,
 * and the end of turn comes after it. An end-of-turn trigger that asks a question is asked on
 * the revealed board, and the playback tells the end of turn once.
 *
 * Seeds 17420-17429.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forcedAction, hiddenSegment, legalActions } from '../../engine/src/apply.ts';
import type { Action, CardName, EngineEvent, Seat } from '../../engine/src/types.ts';
import { playbackFrames, redactEvent, viewFor, visibleToSeat } from '../view.ts';
import type { HeldFrame, SegmentClose } from '../view.ts';
import type { Room } from '../rooms.ts';

process.env['ALGO_GAMES_DIR'] = mkdtempSync(join(tmpdir(), 'algo-1742-'));
const { applyToRoom, createRoom, openSegment, segmentKey } = await import('../rooms.ts');

const NAMES: [string, string] = ['Player 1', 'Player 2'];
const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const onWire = (evs: EngineEvent[], seat: Seat): EngineEvent[] =>
  evs.filter(e => visibleToSeat(e, seat)).map(e => redactEvent(e, seat, NAMES));

/** one tick of main.ts's action handler, with the playback's raw material taken before
 * openSegment() clears it */
function tick(room: Room, a: Action): { events: EngineEvent[]; closed: boolean; frames: [HeldFrame[], HeldFrame[]]; close: SegmentClose | null } {
  const wasKey = room.segKey;
  const events = applyToRoom(room, a);
  for (let g = 0; g < 8; g++) {
    const f = forcedAction(room.state);
    if (!f) break;
    events.push(...applyToRoom(room, f));
  }
  if (segmentKey(room.state) === wasKey) return { events, closed: false, frames: [[], []], close: null };
  const frames = room.heldFrames, close = room.closing;
  openSegment(room);
  return { events, closed: wasKey !== null, frames, close };
}
function toDeployment(room: Room): void {
  tick(room, { type: 'donePlanning', seat: 0 });
  tick(room, { type: 'donePlanning', seat: 1 });
  for (const seat of [0, 1] as Seat[]) {
    if (room.state.hasteDone && !room.state.hasteDone[seat]) tick(room, { type: 'doneHaste', seat });
  }
  for (let g = 0; g < 2 && room.state.phase === 'battle' && room.state.battle; g++) {
    tick(room, { type: 'declareAttack', seat: room.state.battle.attacker, columns: [] });
  }
}
const give = (room: Room, seat: Seat, name: CardName): number => {
  room.state.players[seat]!.hand.push(name);
  return room.state.players[seat]!.hand.length - 1;
};
const giveEverything = (room: Room, seat: Seat): void => {
  for (const kind of ['fire', 'water', 'wood', 'metal', 'earth', 'light', 'dark']) {
    for (let i = 0; i < 8; i++) room.state.players[seat]!.resources.push({ kind, state: 'open' } as never);
  }
};
const told = (evs: readonly EngineEvent[], re: RegExp): number => evs.filter(e => re.test(e.msg ?? '')).length;

test('CT-585 #456: an end-of-turn target after both seats are done deploying is asked after the reveal, and the end of turn is told once', () => {
  const room = createRoom('QJEY', 17421, [...NAMES]);
  toDeployment(room);
  assert.equal(room.state.phase, 'deploy');
  const A = room.state.deployPlayer! as Seat, D = other(A);
  giveEverything(room, A); giveEverything(room, D);
  // A: an end-of-turn token maker and a unit that asks for a target when A creates a token
  tick(room, { type: 'playCard', seat: A, handIndex: give(room, A, 'Spawning Ground') });
  tick(room, { type: 'playCard', seat: A, handIndex: give(room, A, 'Mycelial Mentor') });
  tick(room, { type: 'doneDeploying', seat: A });
  // D deploys behind the screen, then closes the step
  tick(room, { type: 'playCard', seat: D, handIndex: give(room, D, 'Bubb') });
  const t = tick(room, { type: 'doneDeploying', seat: D });

  assert.equal(room.state.decision?.seat, A, 'the Mentor asks A for its target');
  assert.equal(hiddenSegment(room.state), null, 'with deployment over, nothing is hidden while it asks');
  assert.ok(t.closed && t.close, 'the step closed on D\'s done, before the question is answered');
  const v = viewFor(room.state, A);
  assert.ok(Object.values(v.entities).some(e => e.card === 'Bubb' && e.controller === D),
    'the board A answers on shows what D deployed');

  // the playback A watches: D's Bubb, then the end of turn, once
  const pb = playbackFrames({ seat: A, held: t.frames[A]!, tail: t.events, close: t.close!, redact: evs => onWire(evs, A) });
  assert.equal(pb.frames.filter(f => f.kind === 'opp').length, 1, 'D\'s Bubb is played back');
  const shown = [...pb.frames.flatMap(f => f.events), ...pb.rest];
  assert.equal(told(shown, /^End of turn\.$/), 1, 'the end of turn is told in the reveal');

  // A answers; nothing is played back again
  const answer = legalActions(room.state, A).find(a => a.type === 'decide');
  assert.ok(answer, 'A has the target to give');
  const after = tick(room, answer);
  assert.equal(after.closed, false, 'answering closes no hidden step: there is no second playback');
  assert.equal(told(after.events, /^End of turn\.$/), 0, 'and the end of turn is not told a second time');
  assert.equal(told(after.events, /creates a Poison 1/), 0, 'nor the token');
  assert.equal(segmentKey(room.state), 'plan', 'the next turn\'s resource step has opened');
});
