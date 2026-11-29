/* MULTIPLAYER TABLES (spec client/docs/27-multiplayer.md): a game of three or
 * four seats, free-for-all, any of them a bot.
 *
 * A table is not a `Room`. A room is a two-seat record whose every feature
 * (ratings, leagues, matches, agreed fixes, undo, clocks) is built on that
 * pair; a table is the lean N-seat record a multiplayer game needs and
 * nothing else. It speaks the room's wire protocol on purpose: `join` and
 * `action` in, `joined` and `update` out, each carrying the seat's redacted
 * view (view.ts `viewFor`, which hides every other seat) and its legal
 * actions. So the browser's game client drives a table with the code it
 * already has, and only the board layout differs.
 *
 * The fast defaults (spec §12, owner 2026-11-29) live here: a seat whose only
 * legal action is to pass, and that is not holding full control, is passed
 * for at once and never waits on its own browser.
 */
import type { WebSocket } from 'ws';
import { apply, createTable, forcedAction, IllegalAction, legalActions } from '../engine/src/apply.ts';
import { hiddenSegment } from '../engine/src/engine.ts';
import type { Action, CardName, EngineEvent, Element, GameMode, GameState, Seat } from '../engine/src/types.ts';
import { redactEvent, viewFor, visibleToSeat } from './view.ts';
import { seatMsg } from './seatmsg.ts';

export const TABLE_MIN = 3;
export const TABLE_MAX = 4;

export interface TableSeat {
  name: string;
  user: string | null;
  socket: WebSocket | null;
  bot: boolean;
  /** holding Ctrl: never passed for automatically */
  fullControl: boolean;
  /** the log lines this seat has been shown, in order */
  log: string[];
  /** events held back from this seat until the hidden step it is in closes */
  held: EngineEvent[];
  /** this socket has had its 'joined' for the dealt game; later pushes are 'update' */
  greeted?: boolean;
  /** constructed: the deck this seat plays */
  deck?: CardName[] | null;
  /** where this seat's log stood when the current hidden step opened (undo rebuilds from it) */
  segLogMark?: number;
}

export interface Table {
  code: string;
  seed: number;
  mode: GameMode;
  els?: Element[];
  sequential: boolean;
  size: number;
  seats: TableSeat[];
  host: number;
  state: GameState | null;
  actions: Action[];
  /** the board as the current hidden step opened (spec §5: Casual hides plays until the barrier) */
  snapshot: GameState | null;
  segKey: string | null;
  /** every action taken inside the current hidden step, in order — what an undo replays */
  segActions?: Action[];
  lastActionAt: number;
  created: number;
}

interface Hooks {
  send: (ws: WebSocket, obj: unknown) => void;
  boot: () => string;
  build: () => string | null;
}
let hooks: Hooks | null = null;
export function setTableHooks(h: Hooks): void { hooks = h; }

const tables = new Map<string, Table>();
const bySocket = new WeakMap<WebSocket, { table: Table; seat: number }>();

export function getTable(code: string): Table | undefined { return tables.get(code.toUpperCase()); }
export function tableOfSocket(ws: WebSocket): { table: Table; seat: number } | undefined { return bySocket.get(ws); }
export function tableCount(): number { return tables.size; }

const BOT_NAMES = ['Bot Ash', 'Bot Brine', 'Bot Cinder', 'Bot Dune', 'Bot Ember'];

/** a fresh table waiting for players; `bots` seats are filled by bots at once */
export function createTableRecord(opts: {
  code: string; seed: number; size: number; bots: number; mode: GameMode; els?: Element[]; sequential?: boolean;
}): Table {
  const size = Math.max(TABLE_MIN, Math.min(TABLE_MAX, Math.floor(opts.size)));
  const bots = Math.max(0, Math.min(size - 1, Math.floor(opts.bots)));
  const t: Table = {
    code: opts.code.toUpperCase(), seed: opts.seed, mode: opts.mode, ...(opts.els ? { els: opts.els } : {}),
    sequential: !!opts.sequential, size, seats: [], host: 0, state: null, actions: [], snapshot: null, segKey: null,
    lastActionAt: Date.now(), created: Date.now(),
  };
  for (let i = 0; i < bots; i++) t.seats.push(botSeat(i));
  tables.set(t.code, t);
  return t;
}

function botSeat(i: number): TableSeat {
  return { name: BOT_NAMES[i % BOT_NAMES.length]!, user: null, socket: null, bot: true, fullControl: false, log: [], held: [] };
}

/** sit `ws` down (a new seat, or the seat this account already holds) and start when full */
export function joinTable(t: Table, ws: WebSocket, name: string, user: string | null, deck: CardName[] | null = null,
  wantSeat: number | null = null): number {
  // a reload comes back before its old connection has closed: that seat is still theirs
  const free = (s: TableSeat): boolean => !s.socket || s.socket.readyState !== 1 || s.socket === ws;
  let seat = user ? t.seats.findIndex(s => !s.bot && s.user === user) : -1;
  if (seat === -1 && wantSeat !== null) {
    const w = t.seats[wantSeat];
    if (w && !w.bot && !w.user && !user && free(w)) seat = wantSeat;
  }
  if (seat === -1) seat = t.seats.findIndex(s => !s.bot && !s.user && s.name === name && free(s));
  if (seat === -1) {
    if (t.state) throw new IllegalAction('that table has already started');
    if (t.seats.length >= t.size) throw new IllegalAction('that table is full');
    // humans sit before the bots, so the host is seat 0
    const humans = t.seats.filter(s => !s.bot).length;
    t.seats.splice(humans, 0, { name, user, socket: null, bot: false, fullControl: false, log: [], held: [], deck });
    seat = humans;
  }
  const s = t.seats[seat]!;
  s.socket = ws;
  s.greeted = false;
  bySocket.set(ws, { table: t, seat });
  if (!t.state && t.seats.length === t.size) start(t);
  else if (!t.state) pushLobby(t);
  else pushAll(t, []);
  return seat;
}

/** the host fills every empty seat with a bot and deals */
export function startWithBots(t: Table): void {
  if (t.state) return;
  let i = t.seats.filter(s => s.bot).length;
  while (t.seats.length < t.size) t.seats.push(botSeat(i++));
  start(t);
}

function start(t: Table): void {
  // bySocket keys are re-pointed: inserting humans before bots shifted seat numbers
  t.seats.forEach((s, i) => { if (s.socket) bySocket.set(s.socket, { table: t, seat: i }); });
  const decks = t.mode === 'constructed' ? t.seats.map(s => s.deck ?? []) : undefined;
  const r = createTable(t.seed, t.seats.map(s => s.name), t.mode, t.els, decks, undefined,
    t.sequential ? { sequential: true } : undefined);
  t.state = r.state;
  deliver(t, r.events, null);
  settle(t);
}

export function tableSocketClosed(ws: WebSocket): void {
  const at = bySocket.get(ws);
  if (!at) return;
  const s = at.table.seats[at.seat];
  if (s && s.socket === ws) s.socket = null;
  bySocket.delete(ws);
  if (!at.table.state) pushLobby(at.table);
}

export function setFullControl(ws: WebSocket, on: boolean): void {
  const at = bySocket.get(ws);
  if (!at) return;
  at.table.seats[at.seat]!.fullControl = on;
  if (!on) settle(at.table);
}

/** a player's own action, from their socket */
export function tableAction(ws: WebSocket, action: Action): void {
  const at = bySocket.get(ws);
  if (!at) throw new IllegalAction('join a table first');
  const t = at.table;
  if (!t.state) throw new IllegalAction('the table has not started');
  if (action.seat !== at.seat) throw new IllegalAction(`you are seat ${at.seat}, not seat ${action.seat}`);
  land(t, action);
  settle(t);
}

function land(t: Table, action: Action): void {
  const r = apply(t.state!, action);
  t.state = r.state;
  t.actions.push(action);
  t.lastActionAt = Date.now();
  const before = t.segKey;
  deliver(t, r.events, action.seat);
  if (t.segKey !== null && t.segKey === before) (t.segActions ??= []).push(action);
}

/**
 * Take back `ws`'s own last move in the hidden step that is open (planning,
 * haste, deployment), as a two-player room allows. The step is replayed from
 * the board it opened on, without that move; everyone's view of it is rebuilt
 * from the replay, so nothing of the move is left behind. Refused once the step
 * has closed, or if the moves after it no longer stand without it.
 */
export function tableUndo(ws: WebSocket): void {
  const at = bySocket.get(ws);
  if (!at) throw new IllegalAction('join a table first');
  const t = at.table;
  if (!t.state || t.segKey === null || !t.snapshot) throw new IllegalAction('there is nothing to take back now');
  const acts = t.segActions ?? [];
  const i = acts.map(a => a.seat).lastIndexOf(at.seat);
  if (i === -1) throw new IllegalAction('you have not moved in this step yet');
  const keep = acts.filter((_, k) => k !== i);
  let state = structuredClone(t.snapshot);
  const byActor: { actor: number; events: EngineEvent[] }[] = [];
  try {
    for (const a of keep) { const r = apply(state, a); state = r.state; byActor.push({ actor: a.seat, events: r.events }); }
  } catch {
    throw new IllegalAction('that move cannot be taken back: what came after it depends on it');
  }
  if (segOf(state) !== t.segKey) throw new IllegalAction('there is nothing to take back now');
  const undone = acts[i]!;
  t.actions.splice(t.actions.lastIndexOf(undone), 1);
  t.state = state;
  t.segActions = keep;
  t.seats.forEach((ts, seat) => {
    ts.log.length = Math.min(ts.log.length, ts.segLogMark ?? ts.log.length);
    ts.held = [];
    for (const { actor, events } of byActor) {
      if (actor === seat) ts.log.push(...linesFor(events, t, seat)); else ts.held.push(...events);
    }
  });
  t.seats[at.seat]!.log.push('You took back your last move.');
  settle(t);
}

/**
 * Run everything nobody has to think about: forced actions, the fast
 * defaults' passes for seats with nothing else to do, and the bots. Then
 * push every seat its view.
 */
function settle(t: Table): void {
  for (let step = 0; step < 2000 && t.state && t.state.phase !== 'gameover'; step++) {
    const forced = forcedAction(t.state);
    if (forced) { land(t, forced); continue; }
    const auto = autoMove(t);
    if (auto) { land(t, auto); continue; }
    break;
  }
  pushAll(t, []);
}

/** the next move the table makes on a seat's behalf, or null to wait for a person */
function autoMove(t: Table): Action | null {
  const s = t.state!;
  for (let seat = 0; seat < t.seats.length; seat++) {
    if (s.players[seat]?.out) continue;
    const legal = legalActions(s, seat).filter(a => a.type !== 'concede');
    if (!legal.length) continue;
    const ts = t.seats[seat]!;
    if (ts.bot) return botMove(t, seat, legal);
    // spec §12 fast defaults: nothing to do but pass, and not holding full control
    if (!ts.fullControl && legal.length === 1) {
      const only = legal[0]!;
      if (only.type === 'passPriority' || only.type === 'doneHaste') return only;
    }
  }
  return null;
}

let botRng = 0x9e3779b9;
function rand(): number { botRng = (botRng * 1664525 + 1013904223) >>> 0; return botRng / 0x100000000; }
function pick<T>(xs: T[]): T { return xs[Math.floor(rand() * xs.length)]!; }

/**
 * A deliberately simple player for filling seats while people try the
 * format: it makes resources, deploys what it can, attacks the weakest
 * neighbour about half the time, blocks at random and passes in battle.
 */
function botMove(t: Table, seat: Seat, legal: Action[]): Action {
  const s = t.state!;
  const of = (type: Action['type']) => legal.filter(a => a.type === type);
  if (of('decide').length) return of('decide')[0]!;
  if (of('draftCommit').length) return pick(of('draftCommit'));
  if (of('bottomCards').length) return of('bottomCards')[0]!;
  if (of('activateResource').length) return of('activateResource')[0]!;
  const p = s.players[seat]!;
  if (of('recycleForResource').length && p.resources.length < Math.min(8, s.turn + 2) && rand() < 0.7) {
    return pick(of('recycleForResource'));
  }
  if (of('donePlanning').length) return of('donePlanning')[0]!;
  if (of('doneHaste').length) return of('doneHaste')[0]!;
  if (of('doneDeploying').length) {
    const plays = of('playCard');
    if (plays.length && rand() < 0.85) return pick(plays);
    return of('doneDeploying')[0]!;
  }
  const intents = of('declareIntents') as Extract<Action, { type: 'declareIntents' }>[];
  if (intents.length) {
    const full = intents.filter(a => a.sends.length > 1 || (a.sends.length === 1 && intents.every(b => b.sends.length <= 1)));
    if (!full.length || rand() < 0.45) return intents[0]!;
    // the weakest neighbour
    return full.slice().sort((a, b) => s.players[a.sends[0]!.to]!.life - s.players[b.sends[0]!.to]!.life)[0]!;
  }
  const attacks = of('declareAttack') as Extract<Action, { type: 'declareAttack' }>[];
  if (attacks.length) {
    // a shared region's formation must hold everything brought; at two players, attack most turns
    const widest = attacks.slice().sort((x, y) => y.columns.length - x.columns.length)[0]!;
    return s.battle?.attackers || rand() < 0.65 ? widest : attacks[0]!;
  }
  if (of('declareBlocks').length) return pick(of('declareBlocks'));
  if (of('passPriority').length) return of('passPriority')[0]!;
  return legal[0]!;
}

/** which hidden step the table is in; a change of key is a barrier */
function segOf(s: GameState): string | null {
  return hiddenSegment(s);
}

/**
 * Hand each seat the events it may see. In a hidden step (Casual) a seat sees
 * its own events at once and everyone else's only at the barrier; outside one,
 * everyone sees everything visible to them.
 */
function deliver(t: Table, events: EngineEvent[], actor: number | null): void {
  const s = t.state!;
  const key = segOf(s);
  const opened = key !== null && key !== t.segKey;
  const closed = t.segKey !== null && key !== t.segKey;
  if (closed) {
    for (const ts of t.seats) { ts.log.push(...linesFor(ts.held, t, t.seats.indexOf(ts))); ts.held = []; }
    t.snapshot = null;
  }
  if (opened) {
    t.snapshot = structuredClone(s);
    t.segActions = [];
  }
  if (closed && !opened) t.segActions = [];
  t.segKey = key;
  t.seats.forEach((ts, seat) => {
    const mine = key !== null && actor !== null && actor !== seat ? [] : events;
    if (key !== null && actor !== null && actor !== seat) ts.held.push(...events);
    ts.log.push(...linesFor(mine, t, seat));
    if (opened) ts.segLogMark = ts.log.length;
  });
}

function linesFor(events: EngineEvent[], t: Table, seat: number): string[] {
  const names = t.seats.map(s => s.name);
  return events.filter(e => e.msg && visibleToSeat(e, seat)).map(e => redactEvent(e, seat, names).msg);
}

function pushLobby(t: Table): void {
  t.seats.forEach((ts, seat) => {
    if (!ts.socket) return;
    if (!hooks) return;
    // a table's names and peers have one entry per seat (the protocol's Pair is the 1v1 shape)
    const many = <T>(xs: T[]): [T, T] => xs as unknown as [T, T];
    hooks.send(ts.socket, seatMsg('joined', {
      room: t.code, seat, boot: hooks.boot(), build: hooks.build(),
      waiting: lobbyInfo(t, seat), peers: many(t.seats.map(x => x.bot || !!x.socket)), names: many(t.seats.map(x => x.name)),
    }));
  });
}

export function lobbyInfo(t: Table, seat: number): object {
  return {
    table: true, code: t.code, size: t.size, mode: t.mode, competitive: t.sequential,
    seats: t.seats.map(s => ({ name: s.name, bot: s.bot, here: s.bot || !!s.socket })),
    host: seat === t.host,
  };
}

/** every human seat's view, legal actions and new log lines */
function pushAll(t: Table, _events: EngineEvent[]): void {
  if (!t.state) return;
  t.seats.forEach((ts, seat) => {
    if (!ts.socket || !hooks) return;
    const many = <T>(xs: T[]): [T, T] => xs as unknown as [T, T];
    const body = {
      view: viewFor(t.state!, seat, t.snapshot), legal: legalActions(t.state!, seat),
      peers: many(t.seats.map(x => x.bot || !!x.socket)), names: many(t.seats.map(x => x.name)), log: ts.log,
    };
    hooks.send(ts.socket, ts.greeted
      ? seatMsg('update', body)
      : seatMsg('joined', { room: t.code, seat, boot: hooks.boot(), build: hooks.build(), ...body }));
    ts.greeted = true;
  });
}

/** forget tables nobody has touched for `idleMs` (and every finished one an hour on) */
export function sweepTables(now = Date.now(), idleMs = 2 * 3600_000): void {
  for (const [code, t] of tables) {
    const humansHere = t.seats.some(s => !s.bot && s.socket);
    if (!humansHere && now - t.lastActionAt > idleMs) tables.delete(code);
  }
}
