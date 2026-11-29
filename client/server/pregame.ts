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
 */
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { CardName, Element } from '../engine/src/types.ts';
import { IllegalAction } from '../engine/src/apply.ts';
import { rngShuffle } from '../engine/src/rng.ts';
import {
  choiceDone, cleanChoice, elementCount, isElement, isMethod,
  type ElementChoice, type ElementMethod,
} from './elements.ts';

export const PREGAME_MAX = 4;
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
}

export interface RoomSettings {
  mode: 'draft' | 'constructed';
  rules: 'casual' | 'competitive';
  /** each player's bank in ms; null is no clock */
  clock: number | null;
  method: ElementMethod;
  bestOf: 1 | 3;
  /** method 'host': the elements the host chose */
  hostEls: Element[];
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
  competitive: boolean;
  clock: number | null;
  /** elements fixed on the home page: the room opens on "Host picks" with them */
  els?: Element[];
  custom?: boolean;
  customCount?: number;
}

export function openPregame(code: string, o: PregameOpen): Pregame {
  const fixed = o.els?.filter(isElement) ?? [];
  const pg: Pregame = {
    code: code.toUpperCase(),
    settings: {
      mode: o.mode, rules: o.competitive ? 'competitive' : 'casual', clock: o.clock,
      method: fixed.length ? 'host' : 'pick', bestOf: 1, hostEls: fixed,
    },
    custom: !!o.custom, customCount: o.customCount ?? null, players: [], host: null, removed: new Set(), created: Date.now(),
  };
  games.set(pg.code, pg);
  return pg;
}

/** how many elements a game of `n` players here is played with */
export const elementsFor = (pg: Pregame, n: number): number => pg.customCount ?? elementCount(n);

/** the players at the table now, in seat order */
export const present = (pg: Pregame): PregamePlayer[] => pg.players.filter(p => p.ws);

/** how many may sit: a Best of 3, a Competitive constructed match and custom rules are duels */
export function capacity(pg: Pregame): number {
  const s = pg.settings;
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
  if (!p) {
    if (present(pg).length >= capacity(pg)) throw new IllegalAction(`that room is full (${capacity(pg)} players)`);
    p = { ws: null, asked, name: asked, user, fav, key: randomBytes(12).toString('hex'), ready: false, raw, choice: {}, deck: null, deckId: null, deckName: null };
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
  if (deck && !p.deck) { p.deck = deck.cards; p.deckId = deck.id; p.deckName = deck.name; }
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

const unreadyAll = (pg: Pregame): void => { for (const p of pg.players) p.ready = false; };

/** is this player's own part done: their element choice, or their deck */
export function playerDone(pg: Pregame, p: PregamePlayer): boolean {
  const s = pg.settings;
  if (s.mode === 'constructed') return !!p.deck;
  if (s.method === 'host') return hostOf(pg) !== p || s.hostEls.length === elementsFor(pg, present(pg).length);
  return choiceDone(s.method, p.choice);
}

export function setReady(ws: WebSocket, on: boolean): Pregame {
  const { pg, p } = me(ws);
  if (on && !playerDone(pg, p)) {
    throw new IllegalAction(pg.settings.mode === 'constructed' ? 'pick a deck first' : 'make your pick first');
  }
  p.ready = on;
  return pg;
}

/** the host changes a setting; everyone readies again */
export function setSetting(ws: WebSocket, key: unknown, value: unknown): Pregame {
  const { pg } = asHost(ws);
  const s = pg.settings;
  const before = JSON.stringify(s);
  if (key === 'mode' && (value === 'draft' || value === 'constructed')) s.mode = value;
  else if (key === 'rules' && (value === 'casual' || value === 'competitive')) s.rules = value;
  else if (key === 'clock') s.clock = typeof value === 'number' && value > 0 ? value : null;
  else if (key === 'bestOf' && (value === 1 || value === 3)) s.bestOf = value;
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
  const list = Array.isArray(els) ? [...new Set(els.filter(isElement))].slice(0, 7) : [];
  pg.settings.hostEls = list;
  unreadyAll(pg);
  return pg;
}

/** a player's own element choice, while they are not ready */
export function setChoice(ws: WebSocket, raw: unknown): Pregame {
  const { pg, p } = me(ws);
  if (p.ready && hostOf(pg) !== p) throw new IllegalAction('you are ready: unready to change your pick');
  p.choice = cleanChoice(raw);
  return pg;
}

/** a player's deck, already checked by the caller */
export function setDeck(ws: WebSocket, deck: { cards: CardName[]; id: string | null; name: string | null }): Pregame {
  const { pg, p } = me(ws);
  if (p.ready && hostOf(pg) !== p) throw new IllegalAction('you are ready: unready to change your deck');
  p.deck = deck.cards; p.deckId = deck.id; p.deckName = deck.name;
  return pg;
}

/** the host's seat tools. `seat` counts the players here, in seat order */
export function hostSeatOp(ws: WebSocket, op: 'remove' | 'makehost' | 'shuffle' | 'move', seat?: unknown, to?: unknown): { pg: Pregame; removed?: PregamePlayer } {
  const { pg, p: host } = asHost(ws);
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
  if (host && !playerDone(pg, host)) {
    return pg.settings.mode === 'constructed' ? 'pick your deck first'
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
    ...(p ? { key: p.key, asked: p.asked } : {}),
    named: !!p && !p.user,
    host: host?.ws === ws,
    blocked: canStart(pg),
  };
}

export function sweepPregames(now = Date.now(), ttlMs = 6 * 3600_000): void {
  for (const [code, pg] of games) {
    if (!pg.players.some(p => p.ws) && now - pg.created > 10 * 60_000) games.delete(code);
    else if (now - pg.created > ttlMs) games.delete(code);
  }
}
