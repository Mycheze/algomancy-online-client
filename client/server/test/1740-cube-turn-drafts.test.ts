/* docs/27 §17 — THE TURN DRAFTS: Winston, Winchester, Housman and Grid.
 *
 * §1 the math: each format's cards and the least pool a player is sure of; the player counts
 * §2 grid: rows and columns, the second pick from what is left, the discard, the first player rotating,
 *    three players' refill; every pool ≥ 30
 * §3 winchester: a pile taken, a card dealt onto every pile; nothing lost
 * §4 winston: take, pass (a card added), the last pass takes the stack's top; hidden piles
 * §5 housman: swaps keep the hand's size, hands are hidden, the hands become the pools
 * §6 the clock: an overdue turn is played for the player, at its due time
 * §7 the room (docs/27 §17): a Grid room drafts, then builds, then is ready to deal; Sealed deals its
 *    pools and the build clock builds the decks left; a player who leaves has their turns made; the
 *    host sets the format and its numbers
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import type { Element } from '../../engine/src/types.ts';
import { draftDeckList } from '../../engine/src/cards/registry.ts';
import { autoBuild } from '../cube-bot.ts';
import {
  allBuilt, beginPooled, canStart, capacity, elementsFor, joinPregame, leavePregame, openPregame, pregameAct, pregameView,
  setSetting, submitBuilt, sweepPooled, type Pregame, type RoomFormat,
} from '../pregame.ts';
import {
  TABLE_DEFAULTS, act, advanceTurns, autoAction, gridLines, startTurns, tableMath, turnView,
} from '../cube-turns.ts';
import type { TableConfig, TurnState } from '../cube-types.ts';


const cube = (n: number): string[] => Array.from({ length: n }, (_, i) => `c${i}`);
const two = [{ user: 'a', name: 'Ann' }, { user: 'b', name: 'Bo' }];
const three = [...two, { user: 'c', name: 'Cy' }];
const cfg = (o: Partial<TableConfig> = {}): TableConfig => ({ ...TABLE_DEFAULTS, ...o });
const all = (s: TurnState): string[] => s.seats.flatMap(x => x.picks);
/** a move was taken (else the test fails with its sentence) */
const yes = (r: { ok: true } | { ok: false; error: string }): void => { if (!r.ok) throw new Error(`expected ok, got: ${r.error}`); };
/** a rank that keeps the given order */
const first = (xs: string[]): string[] => xs;

test('§1 the math', () => {
  assert.deepEqual(tableMath('grid', cfg(), 2, 320), { seats: 2, need: 162, have: 320, perPlayer: 45, ok: true });
  assert.equal(tableMath('grid', cfg(), 3, 320).need, 18 * 12, 'three players: the first line is refilled');
  assert.equal(tableMath('grid', cfg({ grids: 12 }), 2, 320).perPlayer, 30);
  assert.equal(tableMath('housman', cfg(), 2, 320).need, 171, "Lucky Paper's 171");
  assert.equal(tableMath('housman', cfg(), 2, 320).perPlayer, 45);
  assert.equal(tableMath('winston', cfg(), 2, 320).need, 90);
  assert.equal(tableMath('winston', cfg(), 3, 320).ok, false, 'winston is for two');
  assert.equal(tableMath('winchester', cfg(), 4, 320).need, 180);
  assert.equal(tableMath('grid', cfg(), 2, 100).ok, false);
  assert.match(tableMath('grid', cfg(), 2, 100).why ?? '', /needs 162/);
});

test('§2 grid', () => {
  const s = startTurns('grid', cfg(), two, cube(320), 1, 0);
  const firstSeat = s.seats[0]!.name;
  assert.equal(s.cells.length, 9);
  const top = s.cells.slice(0, 3);
  yes(act(s, 0, { kind: 'line', line: 'r0' }, 1));
  assert.deepEqual(s.seats[0]!.picks, top);
  assert.equal(act(s, 0, { kind: 'line', line: 'r1' }, 1).ok, false, 'not your turn');
  assert.deepEqual(turnView(s, 1).lines, ['r1', 'r2', 'c0', 'c1', 'c2'], 'the taken row is gone');
  const left = [s.cells[3], s.cells[6]];
  yes(act(s, 1, { kind: 'line', line: 'c0' }, 2));
  assert.deepEqual(s.seats[1]!.picks, left, 'a column across the taken row has two cards');
  assert.equal(s.round, 1, 'the rest is discarded and the next grid laid out');
  assert.equal(s.cells.filter(Boolean).length, 9);
  assert.equal(s.turn, 1, 'the other player opens the next grid');
  assert.match(s.log.join('\n'), new RegExp(`${firstSeat} took the top row \\(3 cards\\)`));
  while (!s.done) yes(act(s, s.turn, autoAction(s, first), 3));
  for (const x of s.seats) assert.ok(x.picks.length >= 45, `${x.name}: at least 45`);
  assert.equal(new Set(all(s)).size, all(s).length, 'no card twice');

  const t = startTurns('grid', cfg(), three, cube(320), 2, 0);
  const r0 = t.cells.slice(0, 3);
  yes(act(t, 0, { kind: 'line', line: 'r0' }, 1));
  assert.ok(t.cells.slice(0, 3).every(c => c && !r0.includes(c)), 'three players: the first line is refilled');
  yes(act(t, 1, { kind: 'line', line: 'r0' }, 1));
  assert.equal(gridLines(t).length, 5, 'the second line is not');
  yes(act(t, 2, { kind: 'line', line: 'c1' }, 1));
  assert.equal(t.round, 1);
  assert.equal(t.turn, 1, 'the second seat opens grid 2');
});

test('§3 winchester', () => {
  const s = startTurns('winchester', cfg({ perPlayer: 30, piles: 4 }), two, cube(320), 3, 0);
  assert.equal(s.piles.length, 4);
  assert.ok(s.piles.every(p => p.length === 1));
  yes(act(s, 0, { kind: 'pile', pile: 2 }, 1));
  assert.deepEqual(s.piles.map(p => p.length), [2, 2, 1, 2], 'a card onto every pile, the taken one starts again');
  assert.equal(act(s, 1, { kind: 'pile', pile: 9 }, 1).ok, false);
  const v = turnView(s, 1);
  assert.deepEqual(v.piles!.map(p => p.cards!.length), [2, 2, 1, 2], 'face up');
  assert.ok(!('open' in v.seats.find(x => !x.me)!), "the other's picks are not sent");
  while (!s.done) yes(act(s, s.turn, autoAction(s, first), 2));
  assert.equal(all(s).length, 60, 'every card drafted');
});

test('§4 winston', () => {
  const s = startTurns('winston', cfg({ perPlayer: 30 }), two, cube(320), 4, 0);
  assert.deepEqual(s.piles.map(p => p.length), [1, 1, 1]);
  assert.equal(turnView(s, 1).piles![0]!.cards, null, 'the other player sees no pile');
  assert.equal(turnView(s, 0).piles![0]!.cards!.length, 1, 'I see the pile I look at');
  assert.equal(turnView(s, 0).piles![1]!.cards, null, 'and only that one');
  yes(act(s, 0, { kind: 'pass' }, 1));
  assert.deepEqual(s.piles.map(p => p.length), [2, 1, 1], 'a card added to the passed pile');
  assert.equal(s.look, 1);
  assert.equal(s.turn, 0, 'still my turn');
  yes(act(s, 0, { kind: 'take' }, 1));
  assert.equal(s.seats[0]!.picks.length, 1);
  assert.deepEqual(s.piles.map(p => p.length), [2, 1, 1], 'the taken pile is refilled with one');
  assert.equal(s.turn, 1);
  assert.equal(s.look, 0, 'the next player starts at the first pile');
  yes(act(s, 1, { kind: 'pass' }, 2));
  yes(act(s, 1, { kind: 'pass' }, 2));
  const stack = s.stack.length;
  yes(act(s, 1, { kind: 'pass' }, 2));
  assert.equal(s.seats[1]!.picks.length, 1, 'every pile passed: the top card of the stack');
  assert.equal(s.stack.length, stack - 2, 'one onto the last pile, one taken');
  while (!s.done) yes(act(s, s.turn, { kind: s.piles[s.look]!.length > 2 || !s.stack.length ? 'take' : 'pass' }, 3));
  assert.equal(all(s).length, 60, 'every card drafted');
});

test('§5 housman', () => {
  const s = startTurns('housman', cfg(), two, cube(320), 5, 0);
  assert.equal(s.seats[0]!.hand.length, 5);
  assert.equal(s.faceUp.length, 9);
  const v1 = turnView(s, 1);
  assert.equal(JSON.stringify(v1).includes(s.seats[0]!.hand[0]!), false, "the other's hand is hidden");
  const give = s.seats[0]!.hand[0]!, take = s.faceUp[4]!;
  yes(act(s, 0, { kind: 'swap', give, take }, 1));
  assert.equal(s.seats[0]!.hand[0], take);
  assert.equal(s.faceUp[4], give, 'the card put down lies where the taken one was');
  assert.equal(turnView(s, 0).myExchanges, 2);
  assert.equal(act(s, 1, { kind: 'swap', give: 'nope', take: give }, 1).ok, false);
  yes(act(s, 1, { kind: 'swap', give: s.seats[1]!.hand[0]!, take: give }, 1));
  for (let k = 0; k < 4; k++) yes(act(s, s.turn, autoAction(s, first), 2));
  assert.equal(s.round, 1, 'six exchanges end the round');
  assert.equal(s.seats[0]!.picks.length, 5, 'the hand goes to the pool');
  assert.equal(s.turn, 1, 'the other player starts round 2');
  while (!s.done) yes(act(s, s.turn, autoAction(s, first), 3));
  for (const x of s.seats) assert.equal(x.picks.length, 45);
});

test('§6 the clock plays an overdue turn at its due time', () => {
  const s = startTurns('grid', cfg({ turnSec: 30 }), two, cube(320), 6, 1000);
  assert.equal(turnView(s, 0).deadline, 31_000);
  assert.equal(advanceTurns(s, 30_999, x => autoAction(x, first)), false);
  assert.equal(advanceTurns(s, 61_000, x => autoAction(x, first)), true);
  assert.equal(s.round, 1, 'both turns ran out: 31 s and 61 s');
  assert.equal(s.since, 61_000);
  const off = startTurns('grid', cfg({ turnSec: 0 }), two, cube(320), 6, 0);
  assert.equal(turnView(off, 0).deadline, null, 'no clock');
});

const sock = (): WebSocket => ({ readyState: 1 }) as unknown as WebSocket;
let codes = 0;
const FIVE: Element[] = ['fire', 'water', 'earth', 'wood', 'metal'];
const roomOf = (format: RoomFormat, mode: 'draft' | 'constructed' = 'draft'): Pregame =>
  openPregame(`TD${codes++}`, { mode, competitive: false, clock: null, format });
const sit = (pg: Pregame, name: string): WebSocket => { const ws = sock(); joinPregame(pg, ws, name, null, null, '{}', null); return ws; };
const rank = (cards: string[]): string[] => cards;
const suggest = (pool: string[]): string[] => autoBuild(pool, new Map()).main;

test('§7 a Grid room: the draft, then the build, then the game is ready to deal', () => {
  const pg = roomOf('grid');
  assert.equal(pg.settings.format, 'grid');
  assert.equal(capacity(pg), 3, 'grid seats three at most');
  const a = sit(pg, 'Ann'), b = sit(pg, 'Bo');
  assert.equal(elementsFor(pg, 2), 3, 'a pool format\'s cube is the room\'s element count, three unless the host says');
  beginPooled(pg, draftDeckList(FIVE), FIVE, 1, 0);
  assert.equal(pg.stage, 'drafting');
  assert.throws(() => sit(pg, 'Cy'), /has started/, 'nobody new sits down once it starts');
  assert.throws(() => setSetting(a, 'rules', 'competitive'), /has started/);
  const wsOf = (key: string): WebSocket => (pg.players.find(p => p.key === key)!.ws!);
  for (let guard = 0; pg.stage === 'drafting'; guard++) {
    assert.ok(guard < 100);
    const t = pg.turn!;
    const who = wsOf(t.seats[t.turn]!.user);
    const v = pregameView(pg, who);
    assert.ok(v.turn!.myTurn);
    assert.throws(() => pregameAct(who === a ? b : a, { kind: 'line', line: 'r0' }, 1, rank), /not your turn/);
    pregameAct(who, { kind: 'line', line: v.turn!.lines![0]! }, 1, rank);
  }
  assert.equal(pg.stage, 'building');
  assert.ok(pg.buildUntil! > 0);
  const ann = pg.players.find(p => p.ws === a)!;
  assert.ok(ann.pool!.length >= 45);
  assert.deepEqual(pregameView(pg, a).pool, ann.pool, 'my pool in my view');
  const outside = draftDeckList(FIVE).find(n => !ann.pool!.includes(n))!;
  assert.throws(() => submitBuilt(a, [...ann.pool!.slice(0, 29), outside]), /not in your pool/);
  submitBuilt(a, suggest(ann.pool!));
  assert.equal(allBuilt(pg), false, 'Bo has not built yet');
  submitBuilt(b, suggest(pg.players.find(p => p.ws === b)!.pool!));
  assert.equal(allBuilt(pg), true);
});

test('§7b Sealed: the pools are dealt at the start; the build clock builds the decks left', () => {
  const pg = roomOf('sealed', 'constructed');
  assert.equal(pg.settings.mode, 'constructed');
  const a = sit(pg, 'Ann'); sit(pg, 'Bo');
  assert.equal(canStart(pg), 'make your pick first', 'the cube\'s elements are chosen, not a deck');
  beginPooled(pg, draftDeckList(FIVE), FIVE, 2, 1000);
  assert.equal(pg.stage, 'building');
  const [p1, p2] = pg.players;
  assert.equal(p1!.pool!.length, 60);
  assert.equal(new Set([...p1!.pool!, ...p2!.pool!]).size, 120, 'each their own pool');
  submitBuilt(a, suggest(p1!.pool!));
  let r = sweepPooled(1000 + 9 * 60_000, rank, suggest);
  assert.ok(!r.deal.includes(pg), 'the clock has not run out');
  r = sweepPooled(1000 + 10 * 60_000, rank, suggest);
  assert.ok(r.deal.includes(pg), 'the clock ran out: Bo\'s deck is the suggested one');
  assert.ok(p2!.deck!.length >= 30);
});

test('§7c a player who leaves mid-draft has their turns made', () => {
  const pg = roomOf('winchester');
  pg.settings.table = { ...pg.settings.table, perPlayer: 30, turnSec: 0 };
  const a = sit(pg, 'Ann'), b = sit(pg, 'Bo');
  beginPooled(pg, draftDeckList(FIVE), FIVE, 3, 0);
  leavePregame(b);
  sweepPooled(1, rank, suggest);
  for (let guard = 0; pg.stage === 'drafting'; guard++) {
    assert.ok(guard < 200);
    const t = pg.turn!;
    assert.equal(t.seats[t.turn]!.user, pg.players.find(p => p.ws === a)!.key, 'always my turn: Bo\'s are made at once');
    pregameAct(a, { kind: 'pile', pile: t.piles.findIndex(x => x.length) }, 2, rank);
  }
  assert.equal(pg.stage, 'building');
});

test('§7d the host sets the format and its numbers in the room', () => {
  const pg = roomOf('live');
  const a = sit(pg, 'Ann');
  setSetting(a, 'format', 'housman');
  assert.equal(pg.settings.mode, 'draft');
  setSetting(a, 'table.rounds', 12);
  assert.equal(pg.settings.table.rounds, 12);
  assert.throws(() => setSetting(a, 'table.rounds', 99), /6–15/);
  setSetting(a, 'format', 'sealed');
  assert.equal(pg.settings.mode, 'constructed');
  assert.throws(() => setSetting(a, 'bestOf', 3), /one game/);
  setSetting(a, 'mode', 'draft');
  assert.equal(pg.settings.format, 'live', 'the Draft/Constructed switch goes back to the plain formats');
});

test('§7e the cube is the chosen elements; two of each card when one is too few', () => {
  const pg = roomOf('grid');
  const a = sit(pg, 'Ann'); sit(pg, 'Bo');
  setSetting(a, 'poolColors', 2);
  assert.equal(elementsFor(pg, 2), 2, 'the host sets how many elements');
  assert.throws(() => setSetting(a, 'poolColors', 6), /2–5/);
  const two: Element[] = ['fire', 'wood'];
  const pool = draftDeckList(two);
  assert.ok(pool.length < 162, 'two elements alone cannot deal eighteen grids');
  beginPooled(pg, pool, two, 4, 0);
  assert.equal(pg.stage, 'drafting', 'two of each card deal it');
  const dealt = [...pg.turn!.cells, ...pg.turn!.stack].filter((x): x is string => !!x);
  assert.ok(dealt.every(n => pool.includes(n)), 'nothing from outside the chosen elements');
  const tally = new Map<string, number>();
  for (const n of dealt) tally.set(n, (tally.get(n) ?? 0) + 1);
  assert.ok([...tally.values()].every(k => k <= 2) && [...tally.values()].some(k => k === 2), 'at most two of a card');

  const big = roomOf('housman');
  const b = sit(big, 'Ann'); sit(big, 'Bo');
  setSetting(b, 'table.rounds', 15);
  assert.throws(() => beginPooled(big, draftDeckList(['fire']), ['fire'], 5, 0), /too few/, 'too few even at two of each: Start says so');
  assert.equal(big.stage, 'lobby');
});

test('§7f a pool short of a deck is made up from the cube\'s undealt cards', () => {
  const pg = roomOf('winchester');
  const a = sit(pg, 'Ann'), b = sit(pg, 'Bo'), c = sit(pg, 'Cy');
  setSetting(a, 'table.perPlayer', 30);
  const three: Element[] = ['fire', 'water', 'earth'];
  const pool = draftDeckList(three);
  beginPooled(pg, pool, three, 6, 0);
  const ann = pg.players.find(p => p.ws === a)!.key;
  for (let guard = 0; pg.stage === 'drafting'; guard++) {
    assert.ok(guard < 500);
    const t = pg.turn!;
    const who = t.seats[t.turn]!.user;
    const ws = [a, b, c].find(x => pg.players.find(p => p.ws === x)!.key === who)!;
    // Ann always takes the smallest pile, the others the biggest: her picks end short of a deck
    const sizes = t.piles.map((p, i) => [p.length, i] as const).filter(([n]) => n > 0).sort((x, y) => x[0] - y[0]);
    const pile = who === ann ? sizes[0]![1] : sizes[sizes.length - 1]![1];
    pregameAct(ws, { kind: 'pile', pile }, 1, rank);
  }
  const short = pg.turn!.seats.find(x => x.user === ann)!.picks.length;
  assert.ok(short < 30, `non-vacuous: Ann drafted ${short}`);
  for (const p of pg.players) {
    assert.ok(p.pool!.length >= 30, `${p.name}: ${p.pool!.length} cards, enough for a deck`);
    assert.ok(p.pool!.every(n => pool.includes(n)), 'made up from the same elements');
  }
});
