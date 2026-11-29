/* THE READY-UP ROOM (spec client/docs/27-multiplayer.md, owner 2026-11-29): "it
 * should just be that if more people join a lobby before the game starts, then
 * it becomes a multiplayer game. So we co-opt the room setup page."
 *
 * A casual room made from the home page (draft or constructed) is not dealt
 * when its creator arrives. Everyone who joins its code before the start sits
 * here, marks themselves ready, and the host starts it: two players become an
 * ordinary two-player room, exactly as before (main.ts replays each player's
 * own join into it), three or four become a free-for-all table.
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

export const PREGAME_MAX = 4;

export interface PregamePlayer {
  ws: WebSocket | null;
  /** the name they asked for, and the one shown (made unique at this table) */
  asked: string;
  name: string;
  user: string | null;
  /** private to this player's browser: what takes their place back, here and at the table */
  key: string;
  ready: boolean;
  /** their join message as it arrived, replayed into the room at the start */
  raw: string;
  /** constructed: the deck this player brings */
  deck: CardName[] | null;
}

export interface Pregame {
  code: string;
  mode: 'draft' | 'constructed';
  competitive: boolean;
  els?: Element[];
  players: PregamePlayer[];
  created: number;
}

const games = new Map<string, Pregame>();
const bySocket = new WeakMap<WebSocket, Pregame>();
/** codes whose players have moved on to the room or table they started */
const started = new Set<string>();

export const getPregame = (code: string): Pregame | undefined => games.get(code.toUpperCase());
export const pregameOf = (ws: WebSocket): Pregame | undefined => bySocket.get(ws);
export const pregameStarted = (code: string): boolean => started.has(code.toUpperCase());

export function openPregame(code: string, mode: 'draft' | 'constructed', competitive: boolean, els?: Element[]): Pregame {
  const pg: Pregame = { code: code.toUpperCase(), mode, competitive, ...(els ? { els } : {}), players: [], created: Date.now() };
  games.set(pg.code, pg);
  return pg;
}

const OPEN = 1;   // WebSocket.OPEN

/** sit `ws` at the ready-up room; returns the player */
export function joinPregame(pg: Pregame, ws: WebSocket, asked: string, user: string | null, raw: string, deck: CardName[] | null,
  key: string | null = null): PregamePlayer {
  let p = (key ? pg.players.find(x => x.key === key) : undefined)
    ?? pg.players.find(x => (user !== null && x.user === user)
      || (!key && user === null && x.user === null && x.asked === asked && (x.ws === null || x.ws.readyState !== OPEN || x.ws === ws)));
  if (!p) {
    if (pg.players.length >= PREGAME_MAX) throw new IllegalAction(`that room is full (${PREGAME_MAX} players)`);
    p = { ws: null, asked, name: asked, user, key: randomBytes(12).toString('hex'), ready: false, raw, deck };
    pg.players.push(p);
  }
  // the same player on a new connection (a reload, a second tab): the old one is let go
  const old = p.ws && p.ws !== ws ? p.ws : null;
  if (old) bySocket.delete(old);
  p.ws = ws;
  p.raw = raw;
  if (deck) p.deck = deck;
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

export function setReady(ws: WebSocket, on: boolean): Pregame | undefined {
  const pg = bySocket.get(ws);
  const p = pg?.players.find(x => x.ws === ws);
  if (!pg || !p) return undefined;
  if (on && pg.mode === 'constructed' && !p.deck) throw new IllegalAction('pick a deck before you ready up');
  p.ready = on;
  return pg;
}

/** a player leaving before the start gives up their seat */
export function leavePregame(ws: WebSocket): Pregame | undefined {
  const pg = bySocket.get(ws);
  if (!pg) return undefined;
  bySocket.delete(ws);
  const p = pg.players.find(x => x.ws === ws);
  if (p) p.ws = null;
  return pg;
}

export function canStart(pg: Pregame): string | null {
  const here = pg.players.filter(p => p.ws);
  if (here.length < 2) return 'waiting for at least one more player';
  if (here.some(p => !p.ready)) return 'waiting for everyone to ready up';
  return null;
}

/** the host is the first player still here */
export function hostOf(pg: Pregame): PregamePlayer | undefined { return pg.players.find(p => p.ws); }

/** close the ready-up room for good: its players go on to a room or a table */
export function closePregame(pg: Pregame): PregamePlayer[] {
  games.delete(pg.code);
  started.add(pg.code);
  const here = pg.players.filter(p => p.ws);
  for (const p of pg.players) if (p.ws) bySocket.delete(p.ws);
  return here;
}

/** what a player's screen shows while they wait */
export function pregameView(pg: Pregame, ws: WebSocket): object {
  const host = hostOf(pg);
  return {
    pregame: true, code: pg.code, mode: pg.mode, competitive: pg.competitive, max: PREGAME_MAX,
    players: pg.players.filter(p => p.ws).map(p => ({ name: p.name, ready: p.ready, you: p.ws === ws, deck: pg.mode === 'constructed' ? !!p.deck : undefined })),
    host: host?.ws === ws,
    key: pg.players.find(p => p.ws === ws)?.key,
    named: !pg.players.find(p => p.ws === ws)?.user,
    asked: pg.players.find(p => p.ws === ws)?.asked,
    blocked: canStart(pg),
  };
}

export function sweepPregames(now = Date.now(), ttlMs = 6 * 3600_000): void {
  for (const [code, pg] of games) {
    if (!pg.players.some(p => p.ws) && now - pg.created > 10 * 60_000) games.delete(code);
    else if (now - pg.created > ttlMs) games.delete(code);
  }
}
