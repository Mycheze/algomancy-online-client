/* A ROOM'S DRAFT AND BUILD (docs/27 §17). A pool format's room keeps its players after the
 * host's Start: they draft at the turn draft's layout, then each builds a deck from their pool on a
 * clock, then the room deals the one game. The screens are the cube draft's own — the pick screen
 * (ui/cubedraft.ts, its band the turn draft's layout) and the builder on a pool (ui/cubebuild.ts) —
 * handed a cube view made from the room's, and acts that speak the room's protocol.
 *
 * Back ("Room") shows the room page over the draft or the build, with a way back to it; a view
 * whose stage moved on (the build began, the game was dealt) takes the screen down by itself.
 */
import type { CubeView, TurnAction } from '../server/cube-types.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { paintCubeDraft, stopCubeDraft, type CubeActs } from './cubedraft.ts';
import { cubeBuild, openCubeBuilder, type CubeBuildActs } from './cubebuild.ts';
import { clockText } from './pages/cubedraft.ts';
import type { RoomWire } from './pages/room.ts';
import * as tt from './tabletop.ts';

/** the room whose screen is hidden behind its room page (Back), by code and stage */
let hidden: string | null = null;
/** taking the screen down ourselves: its Back is not the player's */
let quiet = false;
/** the Suggest waiting for the server's answer, and the Submit: the deck in (null), or the refusal */
let suggestWait: ((main: string[] | null) => void) | null = null;
let submitWait: ((err: string | null) => void) | null = null;
/** the deck that Submit sent, sorted: the view that holds it is the answer */
let sentDeck = '';
const deckKey = (cards: readonly string[]): string => [...cards].sort().join('\u0001');
/** the build's deadline by this browser's clock, and its ticking */
let buildEnd: number | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

const stageKey = (w: RoomWire): string => `${w.code}:${w.stage}`;

/** the cube view the pick screen and the builder draw from, made from the room's */
export function roomCubeView(w: RoomWire): CubeView {
  const now = w.now ?? Date.now();
  return {
    now, code: w.code,
    config: {
      name: `Room ${w.code}`, source: { kind: 'elements', elements: [] }, packs: null, packSize: null, minPlayers: 2, maxPlayers: 4,
      fillBots: false, startAt: null, tournament: 'roundrobin', swissRounds: 1, rules: w.settings.rules, bestOf: 1,
      format: w.settings.format === 'sealed' ? 'sealed' : 'draft',
    },
    phase: w.stage === 'drafting' ? 'drafting' : 'building',
    host: { user: '', name: '' }, isHost: w.host, me: null, joined: true, players: [], poolSize: 0, packMath: [],
    draft: null, turn: w.turn ?? null, myPool: w.pool ?? null, myDeck: w.built ? { main: [...w.built], side: [] } : null,
    myArrange: null, round: 0, breakUntil: null, pending: null, matches: [], standings: [], myMatch: null,
  };
}

/** the build's countdown, in the builder's toolbar; ticked in place */
const buildClockHtml = (): string =>
  buildEnd === null ? '' : `<span class="cdclock rbclock" role="timer" aria-label="Time to build">${clockText(buildEnd - Date.now())}</span>`;

function tick(): void {
  const el = typeof document !== 'undefined' ? document.querySelector('.rbclock') : null;
  if (!el || buildEnd === null) { if (ticker !== null) { clearInterval(ticker); ticker = null; } return; }
  const text = clockText(buildEnd - Date.now());
  if (el.textContent !== text) el.textContent = text;
}

/**
 * The room's screen for this view: the pick screen while drafting, the builder while building
 * (until Back hides it), and nothing in the lobby or once the game is dealt. True when it drew.
 */
export function paintRoomStage(app: HTMLElement, w: RoomWire, send: (m: ClientMsg) => void, rerender: () => void): boolean {
  if (w.stage === 'lobby') { closeRoomStage(); return false; }
  if (submitWait && w.stage === 'building' && w.built && deckKey(w.built) === sentDeck) { const done = submitWait; submitWait = null; done(null); }
  if (hidden === stageKey(w)) return false;
  const view = roomCubeView(w);
  const back = (): void => { if (!quiet) { hidden = stageKey(w); rerender(); } };
  if (w.stage === 'drafting') {
    const acts: CubeActs = {
      reserve: () => {}, pick: () => {}, backLabel: 'Room', back,
      act: (a: TurnAction) => send({ t: 'table', op: 'act', action: a }),
    };
    paintCubeDraft(app, view, acts);
    return true;
  }
  // building: the drafted table, if this tab drew the draft, is what the builder opens on
  quiet = true;
  try { stopCubeDraft(); } finally { quiet = false; }
  buildEnd = w.buildUntil != null ? w.buildUntil - (w.now ?? Date.now()) + Date.now() : null;
  const acts: CubeBuildActs = {
    submit: main => new Promise(res => {
      submitWait?.('Sent again.');
      submitWait = res;
      sentDeck = deckKey(main);
      send({ t: 'table', op: 'build', main });
    }),
    suggest: () => new Promise(res => {
      suggestWait?.(null);
      suggestWait = got => res(got ? { main: got, side: [] } : null);
      send({ t: 'table', op: 'suggest' });
    }),
    back, backLabel: 'Room', inUrl: false, toolsHtml: buildClockHtml,
  };
  openCubeBuilder(view, acts);
  if (ticker === null && typeof setInterval === 'function') {
    ticker = setInterval(tick, 500);
    (ticker as unknown as { unref?: () => void }).unref?.();
  }
  return true;
}

/** the server's suggested deck (`{t:'roomsuggest'}`) */
export function roomSuggested(main: string[]): void {
  const w = suggestWait;
  suggestWait = null;
  w?.(main);
}

/** a refusal from the server: the Submit waiting for it says why. True when it was the Submit's */
export function roomRefused(msg: string): boolean {
  const w = submitWait;
  if (!w) return false;
  submitWait = null;
  w(msg.charAt(0).toUpperCase() + msg.slice(1));
  return true;
}

/** Back to the draft or the build from the room page */
export function showRoomStage(): void { hidden = null; }

/** the draft or the build is over here (the lobby, or the game dealt): their screens come down */
export function closeRoomStage(): void {
  quiet = true;
  try {
    stopCubeDraft();
    if (cubeBuild()?.open && tt.tableOpen()?.startsWith('cube:')) tt.closeTabletop();
  } finally { quiet = false; }
  buildEnd = null;
  suggestWait?.(null);
  suggestWait = null;
  submitWait?.(null);
  submitWait = null;
}
