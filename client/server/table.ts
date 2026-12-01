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
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { apply, createTable, forcedAction, IllegalAction, legalActions } from '../engine/src/apply.ts';
import { hiddenSegment } from '../engine/src/engine.ts';
import type { Action, CardName, EngineEvent, Element, GameMode, GameState, Seat } from '../engine/src/types.ts';
import type { PlaybackFrame } from '../shared/protocol.ts';
import { redactEvent, viewFor, visibleToSeat } from './view.ts';
import { seatMsg } from './seatmsg.ts';
import { tableReplaysDir, tablesDir } from './statepaths.ts';
import { FIX_UNDO_REFUSAL } from './rooms.ts';
import { recordTableGame } from './table-history.ts';

export const TABLE_MIN = 3;
export const TABLE_MAX = 4;

export interface TableSeat {
  name: string;
  user: string | null;
  /** the seat key the ready-up room gave this player's browser (pregame.ts) */
  key?: string;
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
  /** when this player's connection went, while it is gone (spec §12's grace period runs from here) */
  awaySince?: number;
  /** gone past the grace period: the table makes their moves for them until they are back */
  standIn?: boolean;
  /** spec 27 §16: the battle as the table moved it without this seat, a board per move, played
   *  back before the next push lands (the 1v1 hidden-step playback, ui/main.ts playbackSteps) */
  frames?: PlaybackFrame[];
  /** lines of moves too small for a frame of their own, told with the next frame */
  carry?: EngineEvent[];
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
  /** the room a rematch of this finished table was opened in, once someone asked */
  again?: string;
  /** each seat's frame count after a player's own move, before the table moved on (noteFrame) */
  frameMark?: number[];
  /** an agreed fix waiting for everyone's yes (table-fix.ts) */
  proposal?: TableProposal | null;
  /** per seat, until when a proposal is refused after a decline (ms since the epoch) */
  fixCooldown?: number[];
  /** the next push is a whole fresh board: an agreed rewind cut the log */
  rewound?: boolean;
}

/** spec 27: a fix proposed at a table, landed only once every other living player agrees */
export interface TableProposal {
  id: number;
  seat: Seat;
  kind: 'edit' | 'rewind';
  edit?: import('../engine/src/types.ts').AmendEdit;
  /** 'rewind': the log length it goes back to */
  to?: number;
  /** the fix in one sentence, as every seat reads it (a cut is only ever offered at a public board) */
  what: string;
  reason: string;
  takeBack?: true;
  /** `actions.length` when it was made: an answer to a different board is refused */
  at: number;
  expires: number;
  /** the seats that have said yes */
  agreed: number[];
}

interface Hooks {
  send: (ws: WebSocket, obj: unknown) => void;
  /** an open fix proposal was dropped because the board moved (main.ts tells the table) */
  fixMoved?: (t: Table) => void;
  /** where a table's fix stands, to each seat (table-fix.ts tableFixInfo) */
  fixInfo?: (t: Table, seat: number) => unknown;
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
export function allTables(): IterableIterator<Table> { return tables.values(); }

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
  wantSeat: number | null = null, key: string | null = null): number {
  // a reload comes back before its old connection has closed: that seat is still theirs
  const free = (s: TableSeat): boolean => !s.socket || s.socket.readyState !== 1 || s.socket === ws;
  let seat = key ? t.seats.findIndex(s => !s.bot && s.key === key) : -1;
  if (seat === -1 && user) seat = t.seats.findIndex(s => !s.bot && s.user === user);
  if (seat === -1 && wantSeat !== null) {
    const w = t.seats[wantSeat];
    if (w && !w.bot && !w.user && !user && free(w)) seat = wantSeat;
  }
  if (seat === -1 && !key) seat = t.seats.findIndex(s => !s.bot && !s.user && !s.key && s.name === name && free(s));
  if (seat === -1) {
    if (t.state) throw new IllegalAction('that game has already started without you — ask for a new room code');
    if (t.seats.length >= t.size) throw new IllegalAction('that table is full');
    // humans sit before the bots, so the host is seat 0
    const humans = t.seats.filter(s => !s.bot).length;
    t.seats.splice(humans, 0, { name, user, ...(key ? { key } : {}), socket: null, bot: false, fullControl: false, log: [], held: [], deck });
    seat = humans;
  }
  const s = t.seats[seat]!;
  // the same player on a new connection (a reload, a second tab): the old one no longer acts
  if (s.socket && s.socket !== ws) {
    const old = s.socket;
    bySocket.delete(old);
    if (old.readyState === 1) hooks?.send(old, { t: 'kicked', msg: 'You opened this game somewhere else.' });
  }
  s.socket = ws;
  s.greeted = false;
  delete s.awaySince;
  delete s.standIn;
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
  deal(t);
  settle(t);
}

/** the table's opening board, from its seed and seats */
function dealt(t: Table): { state: GameState; events: EngineEvent[] } {
  const decks = t.mode === 'constructed' ? t.seats.map(s => s.deck ?? []) : undefined;
  return createTable(t.seed, t.seats.map(s => s.name), t.mode, t.els, decks, undefined,
    t.sequential ? { sequential: true } : undefined);
}
export const openingBoard = (t: Table): GameState => dealt(t).state;

function deal(t: Table): void {
  const r = dealt(t);
  t.state = r.state;
  deliver(t, r.events, null);
}

/**
 * An agreed rewind (table-fix.ts): the table dealt again and only its first `n`
 * actions replayed, every seat's log rebuilt from that replay, and every seat
 * sent the whole board afresh. The table then moves on as after any action.
 */
export function rewindTable(t: Table, n: number, line: string): void {
  const keep = t.actions.slice(0, n);
  t.actions = [];
  t.snapshot = null;
  t.segKey = null;
  t.segActions = [];
  for (const ts of t.seats) { ts.log = []; ts.held = []; ts.frames = []; ts.carry = []; ts.greeted = false; }
  deal(t);
  for (const a of keep) land(t, a);
  for (const ts of t.seats) ts.log.push(line);
  t.rewound = true;
  settle(t);
}

/** an agreed edit (table-fix.ts): the `amend` action lands through the one door every action takes */
export function landFix(t: Table, action: Action): void {
  land(t, action);
  settle(t);
}



export function tableSocketClosed(ws: WebSocket): void {
  const at = bySocket.get(ws);
  if (!at) return;
  const s = at.table.seats[at.seat];
  if (s && s.socket === ws) { s.socket = null; s.awaySince = Date.now(); }
  bySocket.delete(ws);
  if (!at.table.state) pushLobby(at.table);
  else pushAll(at.table, []);
}

/** spec §12: how long a table waits on a player whose connection has gone */
export const AWAY_GRACE_MS = 90_000;

/**
 * Spec §12, disconnects: a player gone for the grace period has their decisions
 * made for them (pass, done, keep everything home, no blocks), so three people
 * are not held by one; gone for it a second time, they are conceded and the game
 * goes on. Back at any point before that, they simply play on.
 */
export function tickTables(now = Date.now()): void {
  for (const t of tables.values()) {
    const s = t.state;
    if (!s || s.phase === 'gameover') continue;
    let changed = false;
    for (const [seat, ts] of t.seats.entries()) {
      if (ts.bot || ts.socket || ts.awaySince === undefined || s.players[seat]?.out) continue;
      const away = now - ts.awaySince;
      if (away >= 2 * AWAY_GRACE_MS) {
        try { land(t, { type: 'concede', seat }); } catch { /* the game ended under it */ }
        changed = true;
        if (t.state?.phase === 'gameover') break;
      } else if (away >= AWAY_GRACE_MS && !ts.standIn) { ts.standIn = true; changed = true; }
    }
    if (changed) settle(t);
  }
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
  if (action.type === 'amend') throw new IllegalAction('a fix is proposed, and lands only when everyone agrees');
  // the board a proposed fix was about is moving
  if (t.proposal) { t.proposal = null; hooks?.fixMoved?.(t); }
  // the player's own battle move opens the playback, kept only if the table moves on from it by itself
  noteFrame(t, land(t, action));
  t.frameMark = t.seats.map(ts => ts.frames?.length ?? 0);
  settle(t);
}

function land(t: Table, action: Action): EngineEvent[] {
  const fighting = !!t.state!.battle;
  const r = apply(t.state!, action);
  t.state = r.state;
  t.actions.push(action);
  t.lastActionAt = Date.now();
  const before = t.segKey;
  // an agreed fix is everyone's at once, inside a hidden step too (it is nobody's private move)
  deliver(t, r.events, action.type === 'amend' ? null : action.seat);
  if (t.segKey !== null && t.segKey === before) (t.segActions ??= []).push(action);
  // a region battle's moves: the ones that frame a playback (noteFrame)
  return fighting || r.state.battle ? r.events : [];
}

/** a playback longer than this is cut to its last frames: the board is never far behind */
export const TABLE_FRAMES_MAX = 40;

/**
 * Spec 27 §16: a battle move the table made by itself (a bot's, a stand-in's, a
 * pass for a seat with nothing to do) becomes a frame for every person at the
 * table, so a region battle nobody had to think about is still seen, a board at
 * a time, and not jumped over. A battle is never a hidden step, so each frame
 * is the plain view of that seat (view.ts viewFor) and says nothing the next
 * push would not.
 */
function noteFrame(t: Table, events: EngineEvent[]): void {
  if (!events.length || t.segKey !== null || !t.state) return;
  const names = t.seats.map(s => s.name);
  t.seats.forEach((ts, seat) => {
    if (ts.bot) return;
    const evs = [...(ts.carry ?? []), ...events.filter(e => visibleToSeat(e, seat)).map(e => redactEvent(e, seat, names))];
    // a move that says nothing on the board (a pass) is not a frame; its lines ride with the next
    if (!evs.some(e => e.msg && e.type !== 'phase')) { ts.carry = evs; return; }
    ts.carry = [];
    (ts.frames ??= []).push({ view: viewFor(t.state!, seat, null), events: evs, kind: 'battle' });
    if (ts.frames.length > TABLE_FRAMES_MAX) ts.frames.splice(0, ts.frames.length - TABLE_FRAMES_MAX);
  });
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
  const i = acts.map(a => (a.type === 'amend' ? -1 : a.seat)).lastIndexOf(at.seat);
  if (i === -1) throw new IllegalAction('you have not moved in this step yet');
  // an agreed fix is everyone's: one player's take-back never reaches past it
  if (acts.slice(i).some(a => a.type === 'amend')) throw new IllegalAction(FIX_UNDO_REFUSAL);
  const keep = acts.filter((_, k) => k !== i);
  let state = structuredClone(t.snapshot);
  const byActor: { actor: number | null; events: EngineEvent[] }[] = [];
  try {
    for (const a of keep) { const r = apply(state, a); state = r.state; byActor.push({ actor: a.type === 'amend' ? null : a.seat, events: r.events }); }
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
      if (actor === seat || actor === null) ts.log.push(...linesFor(events, t, seat)); else ts.held.push(...events);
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
  // a move the engine refused (CR D2.1d: it would disturb a question someone else is answering)
  // is not tried again until the board moves; the table never stops on one
  let refused = new Set<string>();
  for (let step = 0; step < 2000 && t.state && t.state.phase !== 'gameover'; step++) {
    const forced = forcedAction(t.state);
    if (forced) { noteFrame(t, land(t, forced)); refused = new Set(); continue; }
    const auto = autoMove(t, refused);
    if (!auto) break;
    try { noteFrame(t, land(t, auto)); refused = new Set(); }
    catch (err) {
      if (!(err instanceof IllegalAction)) throw err;
      refused.add(JSON.stringify(auto));
    }
  }
  pushAll(t, []);
}

/** the next move the table makes on a seat's behalf, or null to wait for a person. The seat
 *  being asked a question goes first: nothing else can land while it stands (CR D2.1). */
function autoMove(t: Table, refused: Set<string> = new Set()): Action | null {
  const s = t.state!;
  const first = s.decision ? [s.decision.seat] : [];
  for (const seat of [...first, ...t.seats.keys()]) {
    if (s.players[seat]?.out) continue;
    const legal = legalActions(s, seat).filter(a => a.type !== 'concede' && !refused.has(JSON.stringify(a)));
    if (!legal.length) continue;
    const ts = t.seats[seat]!;
    if (ts.bot) return botMove(t, seat, legal);
    if (ts.standIn) return standInMove(legal);
    // spec §12 fast defaults: nothing to do but pass, and not holding full control
    if (!ts.fullControl && legal.length === 1) {
      const only = legal[0]!;
      if (only.type === 'passPriority' || only.type === 'doneHaste') return only;
    }
  }
  return null;
}

/** spec §12: the least a seat can do for a player who is away — nothing anyone could call a choice */
export function standInMove(legal: Action[]): Action {
  const of = (type: Action['type']) => legal.filter(a => a.type === type);
  for (const type of ['passPriority', 'doneHaste', 'donePlanning', 'doneDeploying'] as const) if (of(type).length) return of(type)[0]!;
  const home = (of('declareIntents') as Extract<Action, { type: 'declareIntents' }>[]).find(a => !a.sends.length);
  if (home) return home;
  const noBlocks = (of('declareBlocks') as Extract<Action, { type: 'declareBlocks' }>[]).find(a => !Object.keys(a.blocks).length);
  if (noBlocks) return noBlocks;
  const attack = (of('declareAttack') as Extract<Action, { type: 'declareAttack' }>[]).sort((x, y) => x.columns.length - y.columns.length)[0];
  return attack ?? legal[0]!;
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
  const was = t.segKey;
  const key = segOf(s);
  // CR D6.1a: only a move that stays inside its hidden step is held; the move that closes
  // the step is the barrier, so it goes out to everyone right after what was held
  const inside = was !== null && key === was;
  if (was !== null && !inside) {
    t.seats.forEach((ts, seat) => { ts.log.push(...linesFor(ts.held, t, seat)); ts.held = []; });
    t.snapshot = null;
    t.segActions = [];
  }
  t.seats.forEach((ts, seat) => {
    if (inside && actor !== null && actor !== seat) ts.held.push(...events);
    else ts.log.push(...linesFor(events, t, seat));
  });
  if (key !== null && key !== was) {
    t.snapshot = structuredClone(s);
    t.segActions = [];
    for (const ts of t.seats) ts.segLogMark = ts.log.length;
  }
  t.segKey = key;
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
  const mark = t.frameMark;
  delete t.frameMark;
  persist(t);
  if (t.state.phase === 'gameover') recordFinished(t);
  t.seats.forEach((ts, seat) => {
    // the frames go to the seat that was here to see them made (a (re)join gets the live board),
    // and only once the table has moved on by itself: a player's own move alone is just the update
    const frames = ts.greeted && (ts.frames?.length ?? 0) > (mark?.[seat] ?? 0) ? ts.frames! : null;
    ts.frames = [];
    ts.carry = [];
    if (!ts.socket || !hooks) return;
    const many = <T>(xs: T[]): [T, T] => xs as unknown as [T, T];
    const fix = hooks.fixInfo?.(t, seat);
    const body = {
      ...(fix !== undefined ? { fix } : {}),
      ...(t.rewound ? { rewound: true as const, building: null } : {}),
      view: viewFor(t.state!, seat, t.snapshot), legal: legalActions(t.state!, seat),
      peers: many(t.seats.map(x => x.bot || !!x.socket)), names: many(t.seats.map(x => x.name)), log: ts.log,
      ...(frames ? { frames, step: 'battle' as const } : {}),
    };
    hooks.send(ts.socket, ts.greeted
      ? seatMsg('update', body)
      : seatMsg('joined', { room: t.code, seat, boot: hooks.boot(), build: hooks.build(), ...body }));
    ts.greeted = true;
  });
  delete t.rewound;
}

/** forget tables nobody has touched for `idleMs`, and every finished one an hour on */
export function sweepTables(now = Date.now(), idleMs = 2 * 3600_000): void {
  for (const [code, t] of tables) {
    const humansHere = t.seats.some(s => !s.bot && s.socket);
    const over = t.state?.phase === 'gameover';
    if ((over && now - t.lastActionAt > 3600_000) || (!humansHere && now - t.lastActionAt > idleMs)) {
      tables.delete(code);
      try { unlinkSync(fileOf(code)); } catch { /* never saved */ }
    }
  }
}

/** spec 27: a finished table counts as a game played for everyone signed in at it
 *  (table-history.ts); recording twice (a restart replays the end) is a no-op there */
function recordFinished(t: Table): void {
  const s = t.state!;
  keepReplay(t);
  recordTableGame({
    code: t.code, playedAt: new Date(t.lastActionAt).toISOString(), mode: t.mode, competitive: t.sequential,
    turns: s.turn, winner: s.winner ?? null,
    seats: t.seats.map((ts, i) => {
      const p = s.players[i]!;
      return { name: ts.name, user: ts.bot ? null : ts.user, place: p.place ?? null, life: p.life, ...(p.outBy ? { outBy: p.outBy } : {}) };
    }),
  });
}

// ── persistence: a restart (every deploy is one) must not end a game ─────────

const fileOf = (code: string): string => join(tablesDir(), `${code}.json`);

/** what a table is, short of its sockets: everything else is the replay of `actions` */
interface SavedTable {
  code: string; seed: number; mode: GameMode; els?: Element[]; sequential: boolean; size: number; host: number;
  seats: { name: string; user: string | null; key?: string; bot: boolean; deck?: CardName[] | null }[];
  actions: Action[]; created: number; lastActionAt: number;
}

function persist(t: Table): void {
  const saved: SavedTable = {
    code: t.code, seed: t.seed, mode: t.mode, ...(t.els ? { els: t.els } : {}), sequential: t.sequential, size: t.size,
    host: t.host, seats: t.seats.map(s => ({ name: s.name, user: s.user, ...(s.key ? { key: s.key } : {}), bot: s.bot, deck: s.deck ?? null })),
    actions: t.actions, created: t.created, lastActionAt: t.lastActionAt,
  };
  try {
    mkdirSync(tablesDir(), { recursive: true });
    const tmp = `${fileOf(t.code)}.tmp`;
    writeFileSync(tmp, JSON.stringify(saved));
    renameSync(tmp, fileOf(t.code));
  } catch (err) { console.error(`[table] ${t.code}: could not save:`, err); }
}

/** what a finished table keeps to be watched again: the deal and every move (ui/replayserver.ts) */
export interface TableReplayFile {
  table: true; code: string; seed: number; mode: GameMode; els?: Element[]; sequential: boolean;
  names: string[]; users: (string | null)[]; decks?: (CardName[] | null)[]; actions: Action[];
  winner: number | null; finishedAt: string;
}

/** a finished table's file, written once: the live save is swept an hour after the end, this is not */
function keepReplay(t: Table): void {
  const path = join(tableReplaysDir(), `${t.code}.json`);
  if (existsSync(path)) return;
  const file: TableReplayFile = {
    table: true, code: t.code, seed: t.seed, mode: t.mode, ...(t.els ? { els: t.els } : {}), sequential: t.sequential,
    names: t.seats.map(s => s.name), users: t.seats.map(s => (s.bot ? null : s.user)),
    ...(t.mode === 'constructed' ? { decks: t.seats.map(s => s.deck ?? null) } : {}),
    actions: t.actions, winner: t.state?.winner ?? null, finishedAt: new Date(t.lastActionAt).toISOString(),
  };
  try {
    mkdirSync(tableReplaysDir(), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(file));
    renameSync(`${path}.tmp`, path);
  } catch (err) { console.error(`[table] ${t.code}: could not keep the replay:`, err); }
}

/** a finished table's replay file, or null */
export function readTableReplay(code: string): TableReplayFile | null {
  try { return JSON.parse(readFileSync(join(tableReplaysDir(), `${code.toUpperCase()}.json`), 'utf8')) as TableReplayFile; }
  catch { return null; }
}

/** a saved table, dealt again and replayed; its players take their seats back by key or account */
export function restoreTable(saved: SavedTable): Table {
  const t: Table = {
    code: saved.code, seed: saved.seed, mode: saved.mode, ...(saved.els ? { els: saved.els } : {}), sequential: saved.sequential,
    size: saved.size, host: saved.host, state: null, actions: [], snapshot: null, segKey: null,
    seats: saved.seats.map(s => ({ name: s.name, user: s.user, ...(s.key ? { key: s.key } : {}), socket: null, bot: s.bot,
      fullControl: false, log: [], held: [], deck: s.deck ?? null })),
    lastActionAt: saved.lastActionAt, created: saved.created,
  };
  deal(t);
  for (const a of saved.actions) land(t, a);
  t.lastActionAt = saved.lastActionAt;
  const now = Date.now();
  for (const s of t.seats) if (!s.bot) s.awaySince = now;
  return t;
}

/** every saved table, at boot */
export function restoreTables(): number {
  if (!existsSync(tablesDir())) return 0;
  let n = 0;
  for (const f of readdirSync(tablesDir()).filter(x => x.endsWith('.json'))) {
    const path = join(tablesDir(), f);
    try {
      const t = restoreTable(JSON.parse(readFileSync(path, 'utf8')) as SavedTable);
      tables.set(t.code, t);
      n++;
    } catch (err) {
      console.error(`[table] ${f}: could not restore, set aside:`, err);
      try { renameSync(path, `${path}.broken`); } catch { /* gone */ }
    }
  }
  return n;
}
