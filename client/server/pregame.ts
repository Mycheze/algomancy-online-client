/* THE READY-UP ROOM (spec client/docs/27-multiplayer.md §15): every casual
 * room made from the home page opens here, whatever its size. Everyone who
 * joins its code waits at one table; the host sets the room and starts it;
 * two players become an ordinary two-player room, three or four a
 * free-for-all table.
 *
 * The host owns the settings and the others follow them: a change by the host
 * unreadies everyone, so nobody starts on settings they did not see. Each
 * player makes their own choice (an element, a top three, a deck) and readies
 * up; the host's choice is made the same way, and their Start is their ready.
 *
 * Who a player is: the seat key this room handed their browser (a reload or a
 * second tab brings it back), else their account, else, for a browser that has
 * no key yet, the same name once its old connection is gone. Two different
 * people may type the same name, and are then shown apart ("Gember", "Gember 2").
 *
 * A room's FORMAT says where the decks come from (docs/27 §17): the live draft, a deck each player
 * brings (Prebuilt), or a pool made in the room — Sealed, or a turn draft (Winston, Winchester,
 * Housman, Grid: server/cube-turns.ts). A pool format, once started, keeps everyone here: the turn
 * draft runs (`drafting`), then each player builds a deck from their pool on a clock (`building`),
 * and only then is the one game dealt, as a constructed game with those decks.
 */
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { CardName, Element } from '../engine/src/types.ts';
import { IllegalAction } from '../engine/src/apply.ts';
import { checkMatchDeck } from '../engine/src/matchdeck.ts';
import type { TableConfig, TableFormat, TurnAction, TurnDraftView, TurnState } from './cube-types.ts';
import {
  TABLE_DEFAULTS, TABLE_LIMITS, TABLE_PLAYERS, act, advanceTurns, autoAction, isTableFormat, startTurns, tableMath, turnSeatOf, turnView,
} from './cube-turns.ts';
import { dealSealed, sealedCube } from './cube-sealed.ts';
import { rng as seeded } from './league.ts';
import { inCardSet, isCardSet, type CardSet } from '../shared/protocol.ts';

/** a deck's least (engine/src/apply.ts checkDeck) */
const DECK_MIN = 30;
import { rngShuffle } from '../engine/src/rng.ts';
import {
  choiceDone, cleanChoice, elementCount, isElement, isMethod,
  type ElementChoice, type ElementMethod,
} from './elements.ts';

export const PREGAME_MAX = 4;
/** the base game's elements: a room on it chooses no more than this many */
const BASE_COUNT = 5;
/** absent players are remembered (a reload takes the seat back) up to this many in all */
const REMEMBERED_MAX = 12;
const OPEN = 1;   // WebSocket.OPEN

export interface PregamePlayer {
  ws: WebSocket | null;
  /** the name they asked for, and the one shown (made unique at this table) */
  asked: string;
  name: string;
  user: string | null;
  /** their account's favourite element: the avatar */
  fav: Element | null;
  /** private to this player's browser: what takes their place back, here and at the table */
  key: string;
  ready: boolean;
  /** their join message as it arrived; a two-player start replays it into the room */
  raw: string;
  choice: ElementChoice;
  /** constructed: the deck this player brings */
  deck: CardName[] | null;
  deckId: string | null;
  deckName: string | null;
  /** a pool format: the cards this player drafted or opened (the deck is built from them) */
  pool: string[] | null;
}

/** where the decks come from: the live draft, a deck brought, or a pool made in the room */
export type RoomFormat = 'live' | 'prebuilt' | 'sealed' | TableFormat;
export const ROOM_FORMATS: readonly RoomFormat[] = ['live', 'winston', 'winchester', 'housman', 'grid', 'prebuilt', 'sealed'];
export const isRoomFormat = (v: unknown): v is RoomFormat => (ROOM_FORMATS as readonly unknown[]).includes(v);
/** a format whose decks are built in the room, from a pool */
export const isPooled = (f: RoomFormat): boolean => f === 'sealed' || isTableFormat(f);
/** a pool format's cube: the chosen elements' deck cards, one copy each — two each when one copy is
 *  too few for the format's numbers (the copy cap) */
export const POOL_COLORS = { min: 2, max: 5, def: 3 } as const;
export const SEALED_ROOM = { min: 30, max: 90, def: 60 } as const;
export const BUILD_MIN = { min: 3, max: 30, def: 10 } as const;
/** a stage of a pool format; `lobby` is every room before its start */
export type PregameStage = 'lobby' | 'drafting' | 'building';

export interface RoomSettings {
  mode: 'draft' | 'constructed';
  rules: 'casual' | 'competitive';
  /** each player's bank in ms; null is no clock */
  clock: number | null;
  method: ElementMethod;
  bestOf: 1 | 3;
  /** method 'host': the elements the host chose */
  hostEls: Element[];
  /** where the decks come from; `mode` follows it (live and the turn drafts are 'draft', the rest 'constructed') */
  format: RoomFormat;
  /** the turn drafts' numbers */
  table: TableConfig;
  /** sealed: cards in each pool */
  sealedCards: number;
  /** a pool format: minutes to build a deck */
  buildMin: number;
  /** a pool format: how many elements its cube is made of */
  poolColors: number;
  /** the sets the elements are drawn from: every one, or the base game alone (no Light or Dark) */
  cardSet: CardSet;
}

export interface Pregame {
  code: string;
  settings: RoomSettings;
  /** BL-43 custom rules chosen on the home page: a two-player game only */
  custom: boolean;
  /** the custom rules' element count, when they set one */
  customCount: number | null;
  players: PregamePlayer[];
  /** who the host is; while they are away the next player clockwise stands in */
  host: PregamePlayer | null;
  /** removed by the host: their account, or (signed out) the name they asked for */
  removed: Set<string>;
  created: number;
  /** a pool format after its start */
  stage: PregameStage;
  /** the elements settled at the start */
  els: Element[] | null;
  turn: TurnState | null;
  /** a turn draft: the cube's cards it never dealt, which top up a pool short of a deck */
  spare: string[];
  /** building: when the decks not built by then are built for their players */
  buildUntil: number | null;
}

const games = new Map<string, Pregame>();
const bySocket = new WeakMap<WebSocket, Pregame>();
/** codes whose players have moved on to the room or table they started */
const started = new Set<string>();

export const getPregame = (code: string): Pregame | undefined => games.get(code.toUpperCase());
export const pregameOf = (ws: WebSocket): Pregame | undefined => bySocket.get(ws);
export const pregameStarted = (code: string): boolean => started.has(code.toUpperCase());

export interface PregameOpen {
  mode: 'draft' | 'constructed';
  /** the format chosen on the home page (absent: live, or prebuilt for constructed) */
  format?: RoomFormat;
  competitive: boolean;
  clock: number | null;
  /** elements fixed on the home page: the room opens on "Host picks" with them */
  els?: Element[];
  custom?: boolean;
  customCount?: number;
  /** the sets chosen on the home page (absent: all) */
  cardSet?: CardSet;
}

export function openPregame(code: string, o: PregameOpen): Pregame {
  const cardSet: CardSet = o.cardSet === 'base' && (o.customCount ?? 0) <= BASE_COUNT ? 'base' : 'all';
  const fixed = o.els?.filter(e => isElement(e) && inCardSet(cardSet, e)) ?? [];
  const format: RoomFormat = o.format && isRoomFormat(o.format) && modeOf(o.format) === o.mode ? o.format : o.mode === 'draft' ? 'live' : 'prebuilt';
  const pooled = isPooled(format);
  const pg: Pregame = {
    code: code.toUpperCase(),
    settings: {
      mode: o.mode, rules: o.competitive ? 'competitive' : 'casual', clock: o.clock,
      method: fixed.length && !pooled ? 'host' : 'pick', bestOf: 1, hostEls: pooled ? [] : fixed,
      format, table: { ...TABLE_DEFAULTS }, sealedCards: SEALED_ROOM.def, buildMin: BUILD_MIN.def, poolColors: POOL_COLORS.def,
      cardSet,
    },
    // custom rules are a live draft's
    custom: !!o.custom && !pooled, customCount: pooled ? null : o.customCount ?? null, players: [], host: null, removed: new Set(),
    created: Date.now(), stage: 'lobby', els: null, turn: null, spare: [], buildUntil: null,
  };
  games.set(pg.code, pg);
  return pg;
}

/** the game mode a format is played as */
export const modeOf = (f: RoomFormat): 'draft' | 'constructed' => (f === 'live' || isTableFormat(f) ? 'draft' : 'constructed');

/** how many elements a game of `n` players here is played with (a pool format: its cube's) */
export const elementsFor = (pg: Pregame, n: number): number =>
  (isPooled(pg.settings.format) ? pg.settings.poolColors : pg.customCount ?? elementCount(n));

/** the room's elements are chosen (the live draft's, or a pool's cube) */
export const choosesElements = (s: RoomSettings): boolean => s.format !== 'prebuilt';

/** the players at the table now, in seat order */
export const present = (pg: Pregame): PregamePlayer[] => pg.players.filter(p => p.ws);

/** how many may sit: a Best of 3, a Competitive constructed match and custom rules are duels */
export function capacity(pg: Pregame): number {
  const s = pg.settings;
  if (isTableFormat(s.format)) return TABLE_PLAYERS[s.format][1];
  if (pg.custom) return 2;
  if (s.mode === 'constructed' && (s.bestOf === 3 || s.rules === 'competitive')) return 2;
  return PREGAME_MAX;
}

/** the host, or while they are away the next player clockwise from their seat */
export function hostOf(pg: Pregame): PregamePlayer | undefined {
  const here = present(pg);
  if (!here.length) return undefined;
  if (pg.host?.ws) return pg.host;
  const at = pg.host ? pg.players.indexOf(pg.host) : -1;
  for (let k = 1; k <= pg.players.length; k++) {
    const p = pg.players[(at + k + pg.players.length) % pg.players.length];
    if (p?.ws) return p;
  }
  return here[0];
}

const identity = (user: string | null, asked: string): string => user ?? `name:${asked.toLowerCase()}`;

/** sit `ws` in the ready-up room; returns the player */
export function joinPregame(pg: Pregame, ws: WebSocket, asked: string, user: string | null, fav: Element | null,
  raw: string, deck: { cards: CardName[]; id: string | null; name: string | null } | null, key: string | null = null): PregamePlayer {
  let p = (key ? pg.players.find(x => x.key === key) : undefined)
    ?? pg.players.find(x => (user !== null && x.user === user)
      || (!key && user === null && x.user === null && x.asked === asked && (x.ws === null || x.ws.readyState !== OPEN || x.ws === ws)));
  if (!p && pg.removed.has(identity(user, asked))) throw new IllegalAction('the host removed you from this room');
  if (!p && pg.stage !== 'lobby') throw new IllegalAction('this room has started');
  if (!p) {
    if (present(pg).length >= capacity(pg)) throw new IllegalAction(`that room is full (${capacity(pg)} players)`);
    p = { ws: null, asked, name: asked, user, fav, key: randomBytes(12).toString('hex'), ready: false, raw, choice: {}, deck: null, deckId: null,
      deckName: null, pool: null };
    pg.players.push(p);
    // forget the longest-gone absent players once too many are remembered
    while (pg.players.length > REMEMBERED_MAX) {
      const gone = pg.players.findIndex(x => !x.ws && x !== pg.host);
      if (gone < 0) break;
      pg.players.splice(gone, 1);
    }
  } else if (!p.ws && present(pg).length >= capacity(pg)) {
    throw new IllegalAction(`that room is full (${capacity(pg)} players)`);
  }
  // the same player on a new connection (a reload, a second tab): the old one is let go
  const old = p.ws && p.ws !== ws ? p.ws : null;
  if (old) bySocket.delete(old);
  p.ws = ws;
  p.raw = raw;
  p.fav = fav;
  if (deck && !p.deck && !isPooled(pg.settings.format)) { p.deck = deck.cards; p.deckId = deck.id; p.deckName = deck.name; }
  if (!pg.host) pg.host = p;
  bySocket.set(ws, pg);
  rename(pg);
  if (old && old.readyState === OPEN) replaced(old);
  return p;
}

let replaced: (ws: WebSocket) => void = () => {};
/** what becomes of a connection whose player has come back on another */
export function onReplaced(fn: (ws: WebSocket) => void): void { replaced = fn; }

/** the name a player is shown by, changed in the room */
export function renamePregame(ws: WebSocket, name: string): Pregame | undefined {
  const pg = bySocket.get(ws);
  const p = pg?.players.find(x => x.ws === ws);
  const clean = name.trim().slice(0, 24);
  if (!pg || !p || !clean) return undefined;
  if (p.user) throw new IllegalAction('signed in, you play under your account name');
  p.asked = clean;
  rename(pg);
  return pg;
}

/** two people who asked for one name are shown apart, in the order they came */
function rename(pg: Pregame): void {
  const seen = new Map<string, number>();
  for (const p of pg.players) {
    const n = (seen.get(p.asked) ?? 0) + 1;
    seen.set(p.asked, n);
    p.name = n === 1 ? p.asked : `${p.asked} ${n}`;
  }
}

function me(ws: WebSocket): { pg: Pregame; p: PregamePlayer } {
  const pg = bySocket.get(ws);
  const p = pg?.players.find(x => x.ws === ws);
  if (!pg || !p) throw new IllegalAction('you are not in a room');
  return { pg, p };
}

function asHost(ws: WebSocket): { pg: Pregame; p: PregamePlayer } {
  const at = me(ws);
  if (hostOf(at.pg) !== at.p) throw new IllegalAction('only the host can do that');
  return at;
}

/** a choice with the elements outside the room's sets taken out */
const inSet = (c: ElementChoice, set: CardSet): ElementChoice => ({
  ...(c.pick && inCardSet(set, c.pick) ? { pick: c.pick } : {}),
  ...(c.top ? { top: c.top.filter(e => inCardSet(set, e)) } : {}),
});

const unreadyAll = (pg: Pregame): void => { for (const p of pg.players) p.ready = false; };

/** is this player's own part done: their element choice, or their deck */
export function playerDone(pg: Pregame, p: PregamePlayer): boolean {
  const s = pg.settings;
  if (pg.stage === 'building') return !!p.deck;
  if (pg.stage === 'drafting') return false;
  if (s.format === 'prebuilt') return !!p.deck;
  if (s.method === 'host') return hostOf(pg) !== p || s.hostEls.length === elementsFor(pg, present(pg).length);
  return choiceDone(s.method, p.choice);
}

export function setReady(ws: WebSocket, on: boolean): Pregame {
  const { pg, p } = me(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  if (on && !playerDone(pg, p)) {
    throw new IllegalAction(pg.settings.format === 'prebuilt' ? 'pick a deck first' : 'make your pick first');
  }
  p.ready = on;
  return pg;
}

/** the host changes a setting; everyone readies again */
export function setSetting(ws: WebSocket, key: unknown, value: unknown): Pregame {
  const { pg } = asHost(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  const s = pg.settings;
  const before = JSON.stringify(s);
  const num = (lo: number, hi: number): number => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new IllegalAction(`that must be ${lo}–${hi}`);
    return n;
  };
  if (key === 'mode' && (value === 'draft' || value === 'constructed')) {
    s.mode = value;
    s.format = value === 'draft' ? 'live' : 'prebuilt';
  } else if (key === 'format' && isRoomFormat(value)) {
    if (pg.custom && value !== 'live' && value !== 'prebuilt') throw new IllegalAction('custom rules are for a live draft');
    s.format = value;
    s.mode = modeOf(value);
    if (isPooled(value)) { s.bestOf = 1; s.hostEls = []; if (s.method === 'host') s.method = 'pick'; }
  } else if (typeof key === 'string' && key.startsWith('table.') && (key.slice(6) in TABLE_DEFAULTS)) {
    const k = key.slice(6) as keyof TableConfig;
    s.table = { ...s.table, [k]: num(TABLE_LIMITS[k][0], TABLE_LIMITS[k][1]) };
  } else if (key === 'sealedCards') s.sealedCards = num(SEALED_ROOM.min, SEALED_ROOM.max);
  else if (key === 'buildMin') s.buildMin = num(BUILD_MIN.min, BUILD_MIN.max);
  else if (key === 'poolColors') {
    s.poolColors = num(POOL_COLORS.min, POOL_COLORS.max);
    if (s.hostEls.length > s.poolColors) s.hostEls = s.hostEls.slice(0, s.poolColors);
  }
  else if (key === 'cardSet' && isCardSet(value)) {
    if (value === 'base' && (pg.customCount ?? 0) > BASE_COUNT) throw new IllegalAction('the base game has only five elements');
    s.cardSet = value;
    s.hostEls = s.hostEls.filter(e => inCardSet(value, e));
    for (const p of pg.players) p.choice = inSet(p.choice, value);
  }
  else if (key === 'rules' && (value === 'casual' || value === 'competitive')) s.rules = value;
  else if (key === 'clock') s.clock = typeof value === 'number' && value > 0 ? value : null;
  else if (key === 'bestOf' && (value === 1 || value === 3)) {
    if (value === 3 && isPooled(s.format)) throw new IllegalAction('a drafted or sealed deck plays one game');
    s.bestOf = value;
  }
  else if (key === 'method' && isMethod(value)) {
    s.method = value;
    for (const p of pg.players) p.choice = {};
  } else throw new IllegalAction('that is not a room setting');
  if (present(pg).length > capacity(pg)) {
    Object.assign(s, JSON.parse(before) as RoomSettings);
    throw new IllegalAction(`that is a two-player setting, and ${present(pg).length} are here`);
  }
  if (JSON.stringify(s) !== before) unreadyAll(pg);
  return pg;
}

/** method 'host': the host's elements */
export function setHostElements(ws: WebSocket, els: unknown): Pregame {
  const { pg } = asHost(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  const list = Array.isArray(els) ? [...new Set(els.filter(isElement))].filter(e => inCardSet(pg.settings.cardSet, e)).slice(0, 7) : [];
  pg.settings.hostEls = list;
  unreadyAll(pg);
  return pg;
}

/** a player's own element choice, while they are not ready */
export function setChoice(ws: WebSocket, raw: unknown): Pregame {
  const { pg, p } = me(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  if (p.ready && hostOf(pg) !== p) throw new IllegalAction('you are ready: unready to change your pick');
  p.choice = inSet(cleanChoice(raw), pg.settings.cardSet);
  return pg;
}

/** a player's deck, already checked by the caller */
export function setDeck(ws: WebSocket, deck: { cards: CardName[]; id: string | null; name: string | null }): Pregame {
  const { pg, p } = me(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  if (p.ready && hostOf(pg) !== p) throw new IllegalAction('you are ready: unready to change your deck');
  p.deck = deck.cards; p.deckId = deck.id; p.deckName = deck.name;
  return pg;
}

/** the host's seat tools. `seat` counts the players here, in seat order */
export function hostSeatOp(ws: WebSocket, op: 'remove' | 'makehost' | 'shuffle' | 'move', seat?: unknown, to?: unknown): { pg: Pregame; removed?: PregamePlayer } {
  const { pg, p: host } = asHost(ws);
  if (pg.stage !== 'lobby') throw new IllegalAction('the room has started');
  const here = present(pg);
  const at = (v: unknown): PregamePlayer => {
    const q = typeof v === 'number' ? here[v] : undefined;
    if (!q) throw new IllegalAction('nobody sits there');
    return q;
  };
  if (op === 'shuffle') {
    const [order] = rngShuffle(here, Date.now() >>> 0);
    let k = 0;
    pg.players = pg.players.map(x => (x.ws ? order[k++]! : x));
    return { pg };
  }
  if (op === 'move') {
    const a = at(seat), b = at(to);
    const i = pg.players.indexOf(a), j = pg.players.indexOf(b);
    pg.players[i] = b; pg.players[j] = a;
    return { pg };
  }
  const q = at(seat);
  if (q === host) throw new IllegalAction(op === 'remove' ? 'you cannot remove yourself — Leave instead' : 'you are already the host');
  if (op === 'makehost') { pg.host = q; return { pg }; }
  pg.removed.add(identity(q.user, q.asked));
  pg.players.splice(pg.players.indexOf(q), 1);
  if (q.ws) bySocket.delete(q.ws);
  return { pg, removed: q };
}

/** a player leaving before the start gives up their seat (a reload takes it back) */
export function leavePregame(ws: WebSocket): Pregame | undefined {
  const pg = bySocket.get(ws);
  if (!pg) return undefined;
  bySocket.delete(ws);
  const p = pg.players.find(x => x.ws === ws);
  if (p) { p.ws = null; p.ready = false; }
  return pg;
}

/** why the host cannot start yet, or null */
export function canStart(pg: Pregame): string | null {
  const here = present(pg);
  const host = hostOf(pg);
  if (here.length < 2) return 'waiting for at least one more player';
  if (here.length > capacity(pg)) return `that is a two-player setting, and ${here.length} are here`;
  if (pg.stage !== 'lobby') return 'the room has started';
  if (isTableFormat(pg.settings.format) && here.length < TABLE_PLAYERS[pg.settings.format][0]) return 'waiting for more players';
  if (host && !playerDone(pg, host)) {
    return pg.settings.format === 'prebuilt' ? 'pick your deck first'
      : pg.settings.method === 'host' ? `pick ${elementsFor(pg, here.length)} elements first` : 'make your pick first';
  }
  if (here.some(p => p !== host && !p.ready)) return 'waiting for everyone to ready up';
  const s = pg.settings;
  if (s.mode === 'constructed' && (s.bestOf === 3 || s.rules === 'competitive') && here.some(p => !p.user)) {
    return 'a Competitive or Best of 3 match needs everyone signed in';
  }
  return null;
}

/** close the ready-up room for good: its players go on to a room or a table */
export function closePregame(pg: Pregame): PregamePlayer[] {
  games.delete(pg.code);
  started.add(pg.code);
  const here = present(pg);
  for (const p of pg.players) if (p.ws) bySocket.delete(p.ws);
  return here;
}

/** what one player's screen shows (spec 27 §15) */
export interface PregameView {
  pregame: true;
  code: string;
  settings: RoomSettings;
  custom: boolean;
  capacity: number;
  /** how many elements the game will be played with */
  elements: number;
  players: {
    name: string; fav: Element | null; ready: boolean; you: boolean; host: boolean; signedIn: boolean;
    /** their part is done (picked, ranked, or holding a deck) — never WHAT they chose */
    done: boolean;
  }[];
  /** what I have chosen (my own, never another player's) */
  mine: { choice: ElementChoice; deckId: string | null; deckName: string | null };
  /** a pool format after its start: where it is, my side of the draft, my pool and my built deck */
  stage: PregameStage;
  turn?: TurnDraftView | null;
  pool?: string[] | null;
  built?: string[] | null;
  buildUntil?: number | null;
  /** the server's clock, for the build countdown */
  now?: number;
  /** this browser's seat key, and the name it asked for (signed out, it may be changed here) */
  key?: string;
  named: boolean;
  asked?: string;
  host: boolean;
  blocked: string | null;
}

export function pregameView(pg: Pregame, ws: WebSocket): PregameView {
  const host = hostOf(pg);
  const here = present(pg);
  const p = here.find(x => x.ws === ws);
  return {
    pregame: true, code: pg.code, settings: { ...pg.settings, hostEls: [...pg.settings.hostEls] },
    custom: pg.custom, capacity: capacity(pg), elements: elementsFor(pg, Math.max(2, here.length)),
    players: here.map(x => ({
      name: x.name, fav: x.fav, ready: x === host ? playerDone(pg, x) : x.ready, you: x.ws === ws,
      host: x === host, signedIn: !!x.user, done: playerDone(pg, x),
    })),
    mine: { choice: p?.choice ?? {}, deckId: p?.deckId ?? null, deckName: p?.deckName ?? null },
    stage: pg.stage,
    ...(pg.stage !== 'lobby' ? {
      turn: pg.turn && p ? turnView(pg.turn, turnSeatOf(pg.turn, p.key)) : null,
      pool: p?.pool ? [...p.pool] : null,
      built: pg.stage === 'building' && p?.deck ? [...p.deck] : null,
      buildUntil: pg.buildUntil, now: Date.now(),
    } : {}),
    ...(p ? { key: p.key, asked: p.asked } : {}),
    named: !!p && !p.user,
    host: host?.ws === ws,
    blocked: canStart(pg),
  };
}

/* ── a pool format: the draft, then the build ─────────────────────────── */

/** the start of a pool format, the elements settled: the turn draft begins, or (sealed) the pools are
 *  dealt and the build begins. Throws when the cube cannot deal it for the players here. */
export function beginPooled(pg: Pregame, pool: string[], els: Element[], seed: number, now: number): void {
  const s = pg.settings;
  const here = present(pg);
  const short = (need: number): string =>
    `${els.length} elements hold ${pool.length} cards (${pool.length * 2} at two of each): too few for ${need}. Choose more elements or smaller numbers`;
  if (s.format === 'sealed') {
    const need = here.length * s.sealedCards;
    const cube = sealedCube(pool, need <= pool.length ? 1 : 2);
    if (need > cube.length) throw new IllegalAction(short(need));
    const pools = dealSealed(cube, here.length, s.sealedCards, false, seed);
    here.forEach((p, i) => { p.pool = pools[i]!; });
    toBuilding(pg, now);
  } else if (isTableFormat(s.format)) {
    const once = tableMath(s.format, s.table, here.length, pool.length);
    const cube = once.ok ? pool : pool.flatMap(n => [n, n]);
    const m = once.ok ? once : tableMath(s.format, s.table, here.length, cube.length);
    if (!m.ok) throw new IllegalAction(m.need > cube.length ? short(m.need) : m.why ?? 'that cannot be dealt');
    pg.turn = startTurns(s.format, s.table, here.map(p => ({ user: p.key, name: p.name })), cube, seed, now);
    const dealt = new Map<string, number>();
    for (const n of [...pg.turn.stack, ...pg.turn.piles.flat(), ...pg.turn.cells.filter((x): x is string => !!x), ...pg.turn.faceUp,
      ...pg.turn.seats.flatMap(x => x.hand)]) dealt.set(n, (dealt.get(n) ?? 0) + 1);
    pg.spare = cube.filter(n => { const k = dealt.get(n) ?? 0; if (k > 0) { dealt.set(n, k - 1); return false; } return true; });
    pg.stage = 'drafting';
  } else throw new IllegalAction('that room has no pool');
  pg.els = [...els];
  for (const p of pg.players) { p.ready = false; p.deck = null; p.deckId = null; p.deckName = null; }
}

function toBuilding(pg: Pregame, now: number): void {
  if (pg.turn) for (const p of pg.players) { const i = turnSeatOf(pg.turn, p.key); if (i >= 0) p.pool = [...pg.turn.seats[i]!.picks]; }
  // Winston and Winchester take whole piles, so a pool can end short of a deck: the cube's undealt cards
  // (at random, by the draft's seed) make it up to one
  if (pg.turn) {
    const spare = [...pg.spare];
    const rand = seeded(pg.turn.seed);
    for (const p of pg.players) {
      while (p.pool && p.pool.length < DECK_MIN && spare.length) p.pool.push(spare.splice(Math.floor(rand() * spare.length), 1)[0]!);
    }
    pg.spare = spare;
  }
  pg.stage = 'building';
  pg.buildUntil = now + pg.settings.buildMin * 60_000;
}

/** ranks cards best first for a player holding `picks` (the bots' score): the clock's moves and the suggested decks */
export type Rank = (cards: string[], picks: string[]) => string[];

/** the turns of a player out of time or gone; true when anything moved */
function runTurns(pg: Pregame, now: number, rank: Rank): boolean {
  const t = pg.turn!;
  let changed = advanceTurns(t, now, x => autoAction(x, rank));
  for (let guard = 0; !t.done && guard < 5000; guard++) {
    const who = pg.players.find(p => p.key === t.seats[t.turn]!.user);
    if (who?.ws) break;
    if (!act(t, t.turn, autoAction(t, rank), now).ok) break;
    changed = true;
  }
  if (t.done && pg.stage === 'drafting') toBuilding(pg, now);
  return changed;
}

/** my move in the room's turn draft */
export function pregameAct(ws: WebSocket, a: TurnAction, now: number, rank: Rank): Pregame {
  const { pg, p } = me(ws);
  if (pg.stage !== 'drafting' || !pg.turn) throw new IllegalAction('the draft is not running');
  const r = act(pg.turn, turnSeatOf(pg.turn, p.key), a, now);
  if (!r.ok) throw new IllegalAction(r.error);
  runTurns(pg, now, rank);
  return pg;
}

/** my deck from my pool (main ≥ 30, the copy cap); the room is ready to deal once everyone's is in */
export function submitBuilt(ws: WebSocket, main: unknown): Pregame {
  const { pg, p } = me(ws);
  if (pg.stage !== 'building' || !p.pool) throw new IllegalAction('there is no deck to build now');
  const c = checkMatchDeck(main, []);
  if (!c.ok) throw new IllegalAction(c.error);
  const have = new Map<string, number>();
  for (const x of p.pool) have.set(x, (have.get(x) ?? 0) + 1);
  for (const x of c.main) {
    const k = have.get(x) ?? 0;
    if (k <= 0) throw new IllegalAction(`${x} is not in your pool`);
    have.set(x, k - 1);
  }
  p.deck = [...c.main] as CardName[];
  p.ready = true;
  return pg;
}

/** my pool, for the suggested deck */
export function poolOf(ws: WebSocket): string[] {
  const { p } = me(ws);
  return p.pool ? [...p.pool] : [];
}

/** every deck is in: deal the game (the caller does, with the players here) */
export const allBuilt = (pg: Pregame): boolean =>
  pg.stage === 'building' && present(pg).length >= 2 && present(pg).every(p => !!p.deck);

/**
 * The 1 s tick for the started pool formats: the draft's clock, the turns of players who left, and
 * the build's end — every deck not built by then is the suggested one. Returns the rooms that changed,
 * and those now ready to deal.
 */
export function sweepPooled(now: number, rank: Rank, suggest: (pool: string[]) => string[]):
  { changed: Pregame[]; deal: Pregame[] } {
  const changed: Pregame[] = [], deal: Pregame[] = [];
  for (const pg of games.values()) {
    if (pg.stage === 'drafting' && pg.turn && runTurns(pg, now, rank)) changed.push(pg);
    else if (pg.stage === 'building' && pg.buildUntil !== null && now >= pg.buildUntil && present(pg).length >= 2) {
      for (const p of present(pg)) if (!p.deck && p.pool) { p.deck = suggest(p.pool) as CardName[]; p.ready = true; }
      changed.push(pg);
    }
    if (allBuilt(pg)) deal.push(pg);
  }
  return { changed, deal };
}

export function sweepPregames(now = Date.now(), ttlMs = 6 * 3600_000): void {
  for (const [code, pg] of games) {
    if (!pg.players.some(p => p.ws) && now - pg.created > 10 * 60_000) games.delete(code);
    else if (now - pg.created > ttlMs) games.delete(code);
  }
}
