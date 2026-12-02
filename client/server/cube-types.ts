/* CUBE DRAFT EVENTS — every shared type (docs/25-cube-draft.md is the contract).
 *
 * The server's event record (`CubeEvent`) and what one viewer is shown (`CubeView`); the socket
 * messages are in shared/protocol.ts. The UI imports this file TYPE-ONLY; nothing here may carry runtime code.
 *
 * Time is always epoch ms. The view carries absolute deadlines plus the server's `now`, and the client
 * counts down itself — the server never pushes per-second ticks.
 */

import type { Element } from '../engine/src/types.ts';

export type CubeSource =
  | { kind: 'elements'; elements: Element[] }
  /** with multiplicity, each name at most 2 copies (docs/25 §3) */
  | { kind: 'list'; names: string[] };

export type Tournament = 'swiss' | 'roundrobin' | 'exhibition';
export type CubeRules = 'casual' | 'competitive';
/** the turn drafts (docs/25 §15): two to four players take turns at one shared layout */
export type TableFormat = 'winston' | 'winchester' | 'housman' | 'grid';
/** a pod draft, sealed (every player is dealt a pool and goes straight to building), or a turn draft */
export type CubeFormat = 'draft' | 'sealed' | TableFormat;

/** the turn drafts' numbers (docs/25 §15); one record for all four, so switching formats keeps them */
export interface TableConfig {
  /** grid: how many 3×3 grids are laid out */
  grids: number;
  /** winston, winchester: cards in the stack for each player */
  perPlayer: number;
  /** winchester: face-up piles */
  piles: number;
  /** housman: rounds, each player's hand, the face-up cards, the exchanges each player makes a round */
  rounds: number;
  hand: number;
  faceUp: number;
  exchanges: number;
  /** seconds a player has for one turn; 0 = no clock */
  turnSec: number;
}

/** sealed's numbers (docs/25 §14) */
export interface SealedConfig {
  /** cards in each player's pool */
  cards: number;
  /** copies of each card in the cube the pools are dealt from: 1 singleton, 2 repeats */
  copies: 1 | 2;
  /** every player is dealt the same pool (else each a different one, without replacement) */
  same: boolean;
}

export interface CubeConfig {
  name: string;
  source: CubeSource;
  /** null = auto (3) */
  packs: number | null;
  /** null = auto: min(15, floor(pool / (seats × packs))) */
  packSize: number | null;
  minPlayers: number;
  maxPlayers: number;
  fillBots: boolean;
  /** null = the host starts it */
  startAt: number | null;
  tournament: Tournament;
  swissRounds: number;
  rules: CubeRules;
  bestOf: 1 | 3;
  /** absent = draft (an event made before sealed) */
  format?: CubeFormat;
  /** sealed's numbers; kept while the format is draft so switching back keeps them */
  sealed?: SealedConfig;
  /** the turn drafts' numbers; kept under every format */
  table?: TableConfig;
}

export type CubePhase = 'lobby' | 'drafting' | 'building' | 'playing' | 'done' | 'cancelled';

/** a person in the event (bots are never Players — they live only in the draft) */
export interface CubePlayer {
  user: string;            // account id
  name: string;            // display name at join
  joinedAt: number;
  dropped?: boolean;
  /** the drafted cards (names, with multiplicity), set when the draft ends; sealed: the dealt pool */
  pool?: string[];
  /** the last submitted deck */
  deck?: { main: string[]; side: string[]; at: number };
  /** how I laid my cards out on the deck table (the draft's picks, then the builder's) — the
   *  builder opens on it (docs/25 §6); every card one I drafted, counting copies */
  arrange?: CubeArrange;
  /** exhibition: willing to be paired now */
  ready?: boolean;
  readySince?: number;
}

/** a deck table's arrangement (POST /api/cube/<code>/arrange): the main deck's piles in order,
 *  each pile's cards top first; the sideboard; the Maybe pile. `names` = each pile's header
 *  (same length as `piles`; absent = by position). Cards with multiplicity. */
export interface CubeArrange {
  piles: string[][];
  names?: string[];
  side: string[];
  maybe: string[];
  /** who laid it out: the draft's table holds every pick (one missing is on its way, and lands
   *  by cost); the builder's leaves the rest in the pool. Absent = the draft's */
  from?: 'draft' | 'build';
}

// ── the draft ────────────────────────────────────────────────────────────────

export interface DraftSeat {
  /** account id, or null for a bot */
  user: string | null;
  name: string;            // a bot's name: "Bot 1"…
  picks: string[];
  /** FIFO; queue[0] is the current pack. A pack is a list of card names. */
  queue: string[][];
  /** when queue[0] became current (its clock started) */
  since: number | null;
  reserved: string | null;
}

export interface DraftState {
  seed: number;
  packs: number;           // pack rounds
  packSize: number;
  round: number;           // 0-based pack round
  /** the round's pick number for the seat with the fewest picks… informational; see seats */
  seats: DraftSeat[];      // in table order (seat i passes left to i+1)
  /** packs dealt but not opened yet: unopened[round][seat] */
  unopened: string[][][];
  msPerCard: number;
  done: boolean;
}

// ── the turn drafts ─────────────────────────────────────────────────────────

export interface TurnSeat {
  user: string;
  name: string;
  picks: string[];
  /** housman: the hand, hidden from the others */
  hand: string[];
}

/** a turn draft's state (server/cube-turns.ts); only the fields of its format are used */
export interface TurnState {
  format: TableFormat;
  seed: number;
  /** in turn order (shuffled at the start) */
  seats: TurnSeat[];
  /** the seat to act */
  turn: number;
  /** when that turn began */
  since: number;
  /** 0 = no clock */
  msPerTurn: number;
  /** the cards not dealt yet, top first */
  stack: string[];
  /** winston, winchester */
  piles: string[][];
  /** winston: the pile the player to act is looking at */
  look: number;
  /** grid: the 3×3 grid, row by row, null where a card was taken */
  cells: (string | null)[];
  /** grid: the grid's number; housman: the round's (0-based) */
  round: number;
  /** grid: grids; housman: rounds */
  rounds: number;
  /** grid: seats that took a line from this grid; housman: exchanges made this round */
  step: number;
  /** housman */
  faceUp: string[];
  exchanges: number;
  handSize: number;
  faceUpSize: number;
  /** what happened, the last few, oldest first */
  log: string[];
  done: boolean;
}

/** one move (socket `{t:'cube', op:'act', action}`) */
export type TurnAction =
  | { kind: 'take' }
  | { kind: 'pass' }
  | { kind: 'pile'; pile: number }
  | { kind: 'line'; line: string }
  | { kind: 'swap'; give: string; take: string };

export interface TurnSeatView {
  name: string;
  me: boolean;
  /** this seat is to act */
  active: boolean;
  picks: number;
  /** grid, winchester (every pick is in the open): the picks themselves */
  open?: string[];
}

/** what the player in one seat sees of a turn draft: never a hidden card that is not theirs */
export interface TurnDraftView {
  format: TableFormat;
  seats: TurnSeatView[];
  myTurn: boolean;
  /** when the turn runs out (whoever's it is), null = no clock */
  deadline: number | null;
  /** cards not dealt yet */
  stack: number;
  /** grid: the grid's number (1-based) and how many; housman: the round's */
  round: number;
  rounds: number;
  picks: string[];
  /** winchester: every pile face up; winston: each pile's size, and its cards only for the pile I look at */
  piles?: { count: number; cards: string[] | null }[];
  /** winston: the pile the player to act is at */
  look?: number;
  /** grid */
  cells?: (string | null)[];
  /** grid: the lines I may take now (r0…r2, c0…c2) */
  lines?: string[];
  /** housman */
  hand?: string[];
  faceUp?: string[];
  /** housman: exchanges I still make this round */
  myExchanges?: number;
  log: string[];
}

/** can the cube deal this turn draft for `seats` players? */
export interface TableMath { seats: number; need: number; have: number; perPlayer: number; ok: boolean; why?: string }

// ── the tournament ───────────────────────────────────────────────────────────

export type PairingOutcome =
  | { kind: 'win'; winner: string; games?: [number, number] }   // games = [a's, b's]
  | { kind: 'draw'; games?: [number, number] }
  | { kind: 'bye' };

export interface Pairing {
  id: string;              // stable within the event, e.g. "r2p3" / "x14"
  round: number;           // 1-based; exhibition and round robin also number them (rr: schedule round)
  a: string;               // user id
  b: string | null;        // null = bye
  posted: boolean;
  /** the live match, once someone pressed Play */
  match?: { id: string; room: string | null };
  result?: PairingOutcome & { at: number; by: 'play' | 'host' | 'drop' };
}

export interface StandingRow {
  user: string;
  name: string;
  rank: number;
  points: number;
  w: number; l: number; d: number;
  omw: number; gw: number; ogw: number;
  dropped: boolean;
}

// ── the record ───────────────────────────────────────────────────────────────

export interface CubeEvent {
  code: string;
  host: string;            // account id
  createdAt: number;
  config: CubeConfig;
  phase: CubePhase;
  players: CubePlayer[];
  /** the resolved pool at creation (names, with multiplicity) */
  pool: string[];
  draft?: DraftState;
  /** a turn draft (docs/25 §15) */
  turn?: TurnState;
  pairings: Pairing[];
  /** the current Swiss round (0 before round 1) */
  round: number;
  /** a computed-but-unposted round waits here during the break */
  breakUntil?: number | null;
  startedAt?: number;
  endedAt?: number;
  /** append-only log of host edits, for the record */
  edits: { at: number; what: string }[];
  /** the event's seed (the draft's, and every pairing's) — set at creation */
  seed?: number;
  /** the bell's lines for this event's players (cube-store.ts notes) */
  notes?: CubeNoteRow[];
}

// ── the bell ─────────────────────────────────────────────────────────────────

/** 'starting' the draft is starting · 'round' a round was posted (your opponent, or a bye) ·
 *  'match' exhibition found you an opponent · 'done' the event is over */
export type CubeNoteKind = 'starting' | 'round' | 'match' | 'done';

/** one stored note, in the event's file */
export interface CubeNoteRow {
  n: number;               // per event, increasing
  to: string;              // account id
  kind: CubeNoteKind;
  at: number;
  readAt?: number;
  round?: number;
  /** the opponent's name; null = a bye */
  opponent?: string | null;
}

/** what /api/inbox sends under `cube` (newest first) */
export interface CubeNote {
  id: string;              // "<CODE>:<n>"
  event: string;           // the event code
  eventName: string;
  kind: CubeNoteKind;
  at: number;
  read: boolean;
  round?: number;
  opponent?: string | null;
  /** a sealed event (its 'starting' line says the pools are dealt, not that a draft starts) */
  sealed?: boolean;
}

/** GET /api/cube/mine — one row per event I host or play in (not cancelled, not long done) */
export interface CubeMine {
  code: string;
  name: string;
  phase: CubePhase;
  isHost: boolean;
  players: number;
  maxPlayers: number;
  startAt: number | null;
  /** my current match, if any (playing) */
  myMatch: CubeMatchView | null;
}

// ── what one viewer sees ─────────────────────────────────────────────────────

export interface CubeSeatView {
  name: string;
  bot: boolean;
  /** packs waiting at this seat (incl. the current one) */
  waiting: number;
  picks: number;
  me: boolean;
}

export interface CubeDraftView {
  packNo: number;          // 1-based
  pickNo: number;          // 1-based, my next pick in this pack round
  packs: number;
  packSize: number;
  direction: 'left' | 'right';
  seats: CubeSeatView[];
  /** my current pack, or null while I wait for one */
  pack: string[] | null;
  /** when my current pack's clock runs out */
  deadline: number | null;
  reserved: string | null;
  /** the card the client highlights at ≤10 s and the server takes on timeout */
  suggest: string | null;
  picks: string[];
}

export interface CubeMatchView {
  pairing: string;
  round: number;
  a: { user: string; name: string };
  b: { user: string; name: string } | null;
  status: 'waiting' | 'live' | 'done';
  /** the live room, for Watch / rejoin */
  room: string | null;
  /** "2–1", "Bye", "Draw" */
  score: string | null;
  winner: string | null;
}

/** can the cube deal `seats` pools of `cards`? `need` cards of the `have` the cube holds */
export interface SealedMath { seats: number; cards: number; need: number; have: number; ok: boolean }

export interface CubeView {
  now: number;
  code: string;
  config: CubeConfig;
  phase: CubePhase;
  host: { user: string; name: string };
  isHost: boolean;
  me: string | null;       // my user id; null = signed out / not joined
  joined: boolean;
  players: { user: string; name: string; dropped: boolean; submitted: boolean; ready: boolean; inMatch: boolean }[];
  /** pool size and the pack math for the current count and for a full table */
  poolSize: number;
  packMath: { seats: number; packs: number; packSize: number; ok: boolean }[];
  /** sealed: the dealing math for the current count and for a full table; null = a draft */
  sealedMath?: SealedMath[] | null;
  draft: CubeDraftView | null;
  /** a turn draft's, mine; null otherwise */
  turn?: TurnDraftView | null;
  /** a turn draft: the dealing math for the current count and for a full table; null otherwise */
  tableMath?: TableMath[] | null;
  /** building+: my drafted cards and my submitted deck */
  myPool: string[] | null;
  myDeck: { main: string[]; side: string[] } | null;
  /** my last arrangement of the deck table (drafting+), null = never sent */
  myArrange?: CubeArrange | null;
  round: number;
  breakUntil: number | null;
  /** host only: the computed next round during the break */
  pending: CubeMatchView[] | null;
  matches: CubeMatchView[];
  standings: StandingRow[];
  /** my current or next match, if any */
  myMatch: CubeMatchView | null;
  error?: string;
}
