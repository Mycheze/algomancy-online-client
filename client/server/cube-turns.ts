/* THE TURN DRAFTS — Winston, Winchester, Housman and Grid (docs/27-multiplayer.md §17).
 *
 * PURE: time is passed in, randomness comes from the event's seed, and every function MUTATES the
 * TurnState it is given (the controller persists it as part of the event record).
 *
 * Every format is a few players taking turns at one shared layout, so one state carries them all:
 *
 *   winston     three face-down piles. The player to act looks at a pile: TAKE it (it is refilled
 *               with one card) or PASS (one card is added to it, and they look at the next). Passing
 *               the last pile takes the stack's top card instead.
 *   winchester  `piles` face-up piles. The player to act takes a whole pile; then one card is dealt
 *               onto every pile.
 *   grid        a 3×3 grid. Each player in turn takes a row or a column (what is left of it); with
 *               three players the first line taken is refilled. The rest is discarded, the next grid
 *               is laid out, and the first player rotates.
 *   housman     each player holds a hand; `faceUp` cards lie between them. In turn each player swaps
 *               a hand card for a face-up one until each has made `exchanges`; the hands go to the
 *               pools, the face-up cards are discarded, the next round is dealt, the first player rotates.
 *
 * A turn has a clock (msPerTurn, 0 = none). advance() makes the overdue moves (the controller's
 * `auto`, the best card by the bots' score), each AT its due time, so the next clock starts then.
 */

import type { TableConfig, TableFormat, TableMath, TurnAction, TurnDraftView, TurnSeat, TurnState } from './cube-types.ts';
import { rng } from './league.ts';

export type Res = { ok: true } | { ok: false; error: string };

export const TABLE_FORMATS: readonly TableFormat[] = ['winston', 'winchester', 'housman', 'grid'];
export const isTableFormat = (f: unknown): f is TableFormat => (TABLE_FORMATS as readonly unknown[]).includes(f);

/** each format's fewest and most players */
export const TABLE_PLAYERS: Record<TableFormat, [number, number]> = {
  winston: [2, 2], winchester: [2, 4], housman: [2, 4], grid: [2, 3],
};

export const TABLE_DEFAULTS: TableConfig = {
  grids: 18, perPlayer: 45, piles: 4, rounds: 9, hand: 5, faceUp: 9, exchanges: 3, turnSec: 60,
};
export const TABLE_LIMITS: Record<keyof TableConfig, [number, number]> = {
  grids: [12, 30], perPlayer: [30, 75], piles: [3, 6], rounds: [6, 15], hand: [3, 7], faceUp: [5, 12], exchanges: [1, 5],
  turnSec: [0, 300],
};

/** every player must end with at least a deck's worth (docs/25 §3: main ≥ 30) */
const MIN_POOL = 30;
const WINSTON_PILES = 3;
const GRID = 3;
export const GRID_LINES = ['r0', 'r1', 'r2', 'c0', 'c1', 'c2'] as const;
const LOG_MAX = 4;

/** the cells of a line: r1 = the middle row, c2 = the right column */
export function lineCells(line: string): number[] | null {
  const m = /^([rc])([0-2])$/.exec(line);
  if (!m) return null;
  const k = Number(m[2]);
  return Array.from({ length: GRID }, (_, i) => (m[1] === 'r' ? k * GRID + i : i * GRID + k));
}
/** "the top row", "the left column" */
export function lineName(line: string): string {
  const k = Number(line[1]);
  return line[0] === 'c' ? `the ${['left', 'middle', 'right'][k] ?? '?'} column` : `the ${['top', 'middle', 'bottom'][k] ?? '?'} row`;
}

/** grid: the seats whose line is refilled after they take it (all but the last two) */
const refills = (n: number): number => Math.max(0, n - 2);

/** the cards a format deals for `seats` players */
export function tableNeed(format: TableFormat, c: TableConfig, seats: number): number {
  switch (format) {
    case 'grid': return c.grids * (GRID * GRID + GRID * refills(seats));
    case 'winston': case 'winchester': return c.perPlayer * seats;
    case 'housman': return c.rounds * (seats * c.hand + c.faceUp);
  }
}

/** the fewest cards a player is sure to end with (winston and winchester: the even share) */
function leastPool(format: TableFormat, c: TableConfig, seats: number): number {
  switch (format) {
    case 'grid': {
      // the first takes 3; with a refill the next takes 3 too; the last may find only 2
      const per = Array.from({ length: seats }, (_, k) => (k === seats - 1 ? GRID - 1 : GRID));
      let least = Infinity;
      for (let s = 0; s < seats; s++) {
        let got = 0;
        for (let g = 0; g < c.grids; g++) got += per[((s - g) % seats + seats) % seats]!;
        least = Math.min(least, got);
      }
      return least;
    }
    case 'winston': case 'winchester': return c.perPlayer;
    case 'housman': return c.rounds * c.hand;
  }
}

/** can a cube of `have` cards deal this format for `seats` players? */
export function tableMath(format: TableFormat, c: TableConfig, seats: number, have: number): TableMath {
  const need = tableNeed(format, c, seats);
  const perPlayer = leastPool(format, c, seats);
  const [lo, hi] = TABLE_PLAYERS[format];
  let why: string | undefined;
  if (seats < lo || seats > hi) why = lo === hi ? `${lo} players exactly` : `${lo} to ${hi} players`;
  else if (perPlayer < MIN_POOL) why = `each player needs at least ${MIN_POOL} cards`;
  else if (need > have) why = `the cube has ${have} cards, it needs ${need}`;
  return { seats, need, have, perPlayer, ok: !why, ...(why ? { why } : {}) };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
}

/** Shuffle the seats and the pool, take the cards the format needs, and lay out the first turn. */
export function startTurns(format: TableFormat, c: TableConfig, seats: { user: string; name: string }[], pool: string[],
  seed: number, now: number): TurnState {
  const m = tableMath(format, c, seats.length, pool.length);
  if (!m.ok) throw new Error(`startTurns: ${m.why}`);
  const rand = rng(seed);
  const order = shuffle(seats.map(s => ({ ...s })), rand);
  const stack = shuffle([...pool], rand).slice(0, m.need);
  const s: TurnState = {
    format, seed,
    seats: order.map((x): TurnSeat => ({ user: x.user, name: x.name, picks: [], hand: [] })),
    turn: 0, since: now, msPerTurn: c.turnSec * 1000, stack, piles: [], look: 0, cells: [],
    round: 0, rounds: format === 'grid' ? c.grids : format === 'housman' ? c.rounds : 0,
    step: 0, faceUp: [], exchanges: c.exchanges, handSize: c.hand, faceUpSize: c.faceUp, log: [], done: false,
  };
  if (format === 'winston' || format === 'winchester') {
    const n = format === 'winston' ? WINSTON_PILES : c.piles;
    s.piles = Array.from({ length: n }, () => (s.stack.length ? [s.stack.shift()!] : []));
  } else if (format === 'grid') {
    s.cells = s.stack.splice(0, GRID * GRID);
  } else {
    dealHousman(s);
  }
  return s;
}

/** housman: a round's hands and face-up cards; its first player rotates */
function dealHousman(s: TurnState): void {
  for (const seat of s.seats) seat.hand = s.stack.splice(0, s.handSize);
  s.faceUp = s.stack.splice(0, s.faceUpSize);
  s.step = 0;
  s.turn = s.round % s.seats.length;
}

const say = (s: TurnState, line: string): void => {
  s.log.push(line);
  if (s.log.length > LOG_MAX) s.log.splice(0, s.log.length - LOG_MAX);
};
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

/** the next seat to act, its clock started at `t` */
function pass(s: TurnState, t: number): void {
  s.turn = (s.turn + 1) % s.seats.length;
  s.since = t;
}

/** winston: the first pile with cards in it, from `from` on; −1 = none */
const nonEmptyFrom = (s: TurnState, from: number): number => {
  for (let i = from; i < s.piles.length; i++) if (s.piles[i]!.length) return i;
  return -1;
};

/** the piles' formats: done once every card is drafted (or discarded) */
function pilesOver(s: TurnState): boolean {
  return !s.stack.length && s.piles.every(p => !p.length);
}

/** the grid's lines the player to act may take: any with a card in it */
export function gridLines(s: Pick<TurnState, 'cells'>): string[] {
  return GRID_LINES.filter(l => lineCells(l)!.some(i => s.cells[i] != null));
}

/** Make a move for `seat` at `now`. */
export function act(s: TurnState, seat: number, a: TurnAction, now: number): Res {
  if (s.done) return { ok: false, error: 'the draft is over' };
  const me = s.seats[seat];
  if (!me) return { ok: false, error: 'no such seat' };
  if (seat !== s.turn) return { ok: false, error: 'it is not your turn' };
  switch (s.format) {
    case 'winston': return winston(s, me, a, now);
    case 'winchester': return winchester(s, me, a, now);
    case 'grid': return grid(s, me, a, now);
    case 'housman': return housman(s, me, a, now);
  }
}

function winston(s: TurnState, me: TurnSeat, a: TurnAction, now: number): Res {
  const pile = s.piles[s.look];
  if (!pile?.length) return { ok: false, error: 'there is no pile to look at' };
  if (a.kind === 'take') {
    me.picks.push(...pile);
    say(s, `${me.name} took pile ${s.look + 1} (${plural(pile.length, 'card')})`);
    s.piles[s.look] = s.stack.length ? [s.stack.shift()!] : [];
  } else if (a.kind === 'pass') {
    const next = nonEmptyFrom(s, s.look + 1);
    if (next >= 0) {
      if (s.stack.length) pile.push(s.stack.shift()!);
      s.look = next;
      return { ok: true };
    }
    // the last pile passed: a card onto it, and the stack's top card is the pick
    if (!s.stack.length) return { ok: false, error: 'the stack is empty: take this pile' };
    if (s.stack.length > 1) pile.push(s.stack.shift()!);
    me.picks.push(s.stack.shift()!);
    say(s, `${me.name} passed every pile and took the top card of the stack`);
  } else return { ok: false, error: 'take the pile or pass it' };
  s.look = Math.max(0, nonEmptyFrom(s, 0));
  if (pilesOver(s)) s.done = true; else pass(s, now);
  return { ok: true };
}

function winchester(s: TurnState, me: TurnSeat, a: TurnAction, now: number): Res {
  if (a.kind !== 'pile') return { ok: false, error: 'take a pile' };
  const pile = s.piles[a.pile];
  if (!Number.isInteger(a.pile) || !pile?.length) return { ok: false, error: 'that pile is empty' };
  me.picks.push(...pile);
  say(s, `${me.name} took pile ${a.pile + 1} (${plural(pile.length, 'card')})`);
  s.piles[a.pile] = [];
  for (const p of s.piles) if (s.stack.length) p.push(s.stack.shift()!);
  if (pilesOver(s)) s.done = true; else pass(s, now);
  return { ok: true };
}

function grid(s: TurnState, me: TurnSeat, a: TurnAction, now: number): Res {
  if (a.kind !== 'line') return { ok: false, error: 'take a row or a column' };
  const cells = lineCells(a.line);
  if (!cells) return { ok: false, error: 'no such row or column' };
  const cards = cells.map(i => s.cells[i]).filter((x): x is string => x != null);
  if (!cards.length) return { ok: false, error: 'that line is empty' };
  me.picks.push(...cards);
  say(s, `${me.name} took ${lineName(a.line)} (${plural(cards.length, 'card')})`);
  const refill = s.step < refills(s.seats.length);
  for (const i of cells) s.cells[i] = refill && s.stack.length ? s.stack.shift()! : null;
  s.step++;
  if (s.step >= s.seats.length || !gridLines(s).length) {
    s.round++;
    s.step = 0;
    if (s.round >= s.rounds || !s.stack.length) { s.done = true; s.cells = []; return { ok: true }; }
    s.cells = s.stack.splice(0, GRID * GRID);
  }
  s.turn = (s.round + s.step) % s.seats.length;
  s.since = now;
  return { ok: true };
}

function housman(s: TurnState, me: TurnSeat, a: TurnAction, now: number): Res {
  if (a.kind !== 'swap') return { ok: false, error: 'swap a card of your hand for a face-up card' };
  const h = me.hand.indexOf(a.give), f = s.faceUp.indexOf(a.take);
  if (h < 0) return { ok: false, error: 'that card is not in your hand' };
  if (f < 0) return { ok: false, error: 'that card is not face up' };
  me.hand[h] = a.take;
  s.faceUp[f] = a.give;
  say(s, `${me.name} took ${a.take} and put down ${a.give}`);
  s.step++;
  if (s.step >= s.exchanges * s.seats.length) {
    for (const seat of s.seats) { seat.picks.push(...seat.hand); seat.hand = []; }
    s.round++;
    if (s.round >= s.rounds) { s.done = true; s.faceUp = []; return { ok: true }; }
    dealHousman(s);
    say(s, `Round ${s.round + 1} is dealt`);
    s.since = now;
    return { ok: true };
  }
  pass(s, now);
  return { ok: true };
}

/** when the turn runs out, or null (no clock, or over) */
export function turnDue(s: TurnState): number | null {
  return s.done || s.msPerTurn <= 0 ? null : s.since + s.msPerTurn;
}

/**
 * The move made for a player whose clock ran out: the best card by `rank` (best first) decides.
 * winston: take the pile; winchester: the pile holding the best card; grid: the fullest line holding
 * the best card; housman: the best face-up card for the worst card in hand.
 */
export function autoAction(s: TurnState, rank: (cards: string[], picks: string[]) => string[]): TurnAction {
  const me = s.seats[s.turn]!;
  switch (s.format) {
    case 'winston': return { kind: 'take' };
    case 'winchester': {
      const best = rank(s.piles.flat(), me.picks)[0];
      const i = s.piles.findIndex(p => best !== undefined && p.includes(best));
      return { kind: 'pile', pile: i >= 0 ? i : s.piles.findIndex(p => p.length) };
    }
    case 'grid': {
      const lines = gridLines(s);
      const count = (l: string): number => lineCells(l)!.filter(i => s.cells[i] != null).length;
      const best = rank(s.cells.filter((x): x is string => x != null), me.picks)[0];
      const with_ = lines.filter(l => lineCells(l)!.some(i => s.cells[i] === best));
      const pool = with_.length ? with_ : lines;
      return { kind: 'line', line: pool.reduce((a, b) => (count(b) > count(a) ? b : a)) };
    }
    case 'housman': {
      const take = rank([...s.faceUp], [...me.picks, ...me.hand])[0]!;
      const order = rank([...me.hand], me.picks);
      return { kind: 'swap', give: order[order.length - 1]!, take };
    }
  }
}

/** Make every move that is overdue by `now`, each at its due time. True if any was made. */
export function advanceTurns(s: TurnState, now: number, auto: (s: TurnState) => TurnAction): boolean {
  let changed = false;
  for (let due = turnDue(s); due !== null && due <= now; due = turnDue(s)) {
    const r = act(s, s.turn, auto(s), due);
    if (!r.ok) throw new Error(`advanceTurns: the timeout's move was refused: ${r.error}`);
    changed = true;
  }
  return changed;
}

/** a move off the wire, or null */
export function parseAction(raw: unknown): TurnAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const k = o['kind'];
  if (k === 'take' || k === 'pass') return { kind: k };
  if (k === 'pile' && Number.isInteger(o['pile'])) return { kind: 'pile', pile: o['pile'] as number };
  if (k === 'line' && typeof o['line'] === 'string') return { kind: 'line', line: o['line'] };
  if (k === 'swap' && typeof o['give'] === 'string' && typeof o['take'] === 'string') return { kind: 'swap', give: o['give'], take: o['take'] };
  return null;
}

/** The seat a user sits in, or −1. */
export const turnSeatOf = (s: TurnState, user: string): number => s.seats.findIndex(x => x.user === user);

/** What the player in `seat` sees: the shared layout, and only their own hidden cards. */
export function turnView(s: TurnState, seat: number): TurnDraftView {
  const me = s.seats[seat];
  const myTurn = !s.done && seat === s.turn;
  const open = s.format === 'grid' || s.format === 'winchester';
  const v: TurnDraftView = {
    format: s.format,
    seats: s.seats.map((x, i) => ({
      name: x.name, me: i === seat, active: !s.done && i === s.turn, picks: x.picks.length,
      ...(open && i !== seat ? { open: [...x.picks] } : {}),
    })),
    myTurn,
    deadline: turnDue(s),
    stack: s.stack.length,
    round: s.round + 1,
    rounds: s.rounds,
    picks: me ? [...me.picks] : [],
    log: [...s.log],
  };
  if (s.format === 'winchester') v.piles = s.piles.map(p => ({ count: p.length, cards: [...p] }));
  if (s.format === 'winston') {
    v.piles = s.piles.map((p, i) => ({ count: p.length, cards: myTurn && i === s.look ? [...p] : null }));
    v.look = s.look;
  }
  if (s.format === 'grid') {
    v.cells = [...s.cells];
    v.lines = myTurn ? gridLines(s) : [];
  }
  if (s.format === 'housman') {
    v.hand = me ? [...me.hand] : [];
    v.faceUp = [...s.faceUp];
    // my exchanges left this round: the round's moves go round the table from its first seat
    const n = s.seats.length, first = s.round % n, mine = ((seat - first) % n + n) % n;
    const done = Math.floor(s.step / n) + (s.step % n > mine ? 1 : 0);
    v.myExchanges = s.done ? 0 : Math.max(0, s.exchanges - done);
  }
  return v;
}
