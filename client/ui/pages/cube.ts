/* THE CUBE EVENT PAGE, DRAWN (docs/25-cube-draft.md §10; the page contract, pages/README.md).
 *
 *   · cubeView(raw) gathers ui/cube.ts's state — the server's CubeView, the list of my
 *     events, the New-event form, the clock — into a plain view;
 *   · cubeHtml(view) draws it and touches nothing else;
 *   · paintCube(app, view, hooks) puts it on screen and carries what is typed.
 *
 * Two pages in one module: the LIST (my events + New event) and an EVENT, by phase —
 * lobby (the seats, the settings, the share link), building (who has submitted, Build your
 * deck), playing (Standings · Round/Schedule · Matches · Players in the toolbar, Your match
 * beside them), done (the final standings). The draft itself is the pick screen
 * (ui/cubedraft.ts), which ui/cube.ts paints instead of this while the viewer drafts.
 *
 * Everything shown is the server's answer (server/cube.ts cubeView): nothing here pairs,
 * scores or ranks. The one thing worked out here is the New-event sheet's live pack line,
 * which the server works out again at the start (§3) — it is a preview.
 *
 * Countdowns are drawn with the time left at `now` and carry `data-cube-until="<ms>"`;
 * ui/cube.ts rewrites their text in place once a second, so a tick never rebuilds a button
 * under the pointer.
 */
import type {
  CubeConfig, CubeFormat, CubeMatchView, CubeMine, CubePhase, CubeRules, CubeView, SealedMath, StandingRow, TableConfig, TableFormat,
  TableMath, Tournament,
} from '../../server/cube-types.ts';
import type { Element } from '../../engine/src/types.ts';
import { ALL_ELEMENTS } from '../../engine/src/apply.ts';
import { draftDeckList } from '../../engine/src/cards/registry.ts';
import { button, chip, emptyState, icon, segmented, settingRow, sheet, statusMessage, table, toggle } from '../components/index.ts';
import type { StatusTone } from '../components/status.ts';
import { elIcon, esc } from '../util.ts';
import { caretIn, restoreCaret } from './caret.ts';
import { frameChromeView, frameHtml, paintFrame, type FrameChrome } from './frame.ts';

// ── the numbers (docs/25 §3) ──────────────────────────────────────────

export const PLAYERS_MIN = 2;
export const PLAYERS_MAX = 12;
export const ROUNDS_MAX = 10;
/** the most pack rounds the server takes */
export const PACKS_MAX = 6;
/** the five elements of the base game: the standard cube */
export const BASE_ELEMENTS: readonly Element[] = ['fire', 'water', 'earth', 'wood', 'metal'];
/** a pack's least size before the draft refuses (§3) */
export const PACK_MIN = 5;
/** a pasted list keeps at most this many of a card (§3, the constructed copy cap) */
export const LIST_COPY_CAP = 2;

/** sealed (§14): cards in each pool — at least a deck, 75 unless the host says otherwise */
export const SEALED_MIN = 30;
export const SEALED_MAX = 150;
export const SEALED_DEFAULT = 75;
export const SEALED_STEP = 5;

/** the sealed cube's size: each distinct card of the pool, `copies` times (server/cube-sealed.ts) */
export const sealedCubeSize = (pool: readonly string[], copies: 1 | 2): number => new Set(pool).size * copies;

/** §14: unique pools are dealt without replacement (seats × cards); one shared pool needs cards */
export function sealedMath(cube: number, seats: number, cards: number, same: boolean): SealedMath {
  const need = same ? cards : seats * cards;
  return { seats, cards, need, have: cube, ok: seats >= 1 && cards >= SEALED_MIN && need <= cube };
}

/** §3's auto numbers: 3 packs, as many cards each as the pool allows (15 at most) */
export function packMath(pool: number, seats: number, packs: number | null, packSize: number | null):
  { seats: number; packs: number; packSize: number; ok: boolean } {
  const p = packs ?? 3;
  const size = packSize ?? Math.min(15, Math.floor(pool / Math.max(1, seats * p)));
  return { seats, packs: p, packSize: size, ok: size >= PACK_MIN && seats * p * size <= pool };
}

/* the turn drafts (§15): their numbers as server/cube-turns.ts has them (test 1741 holds the two together) */
export const TABLE_FORMATS: readonly TableFormat[] = ['winston', 'winchester', 'housman', 'grid'];
export const isTableFormat = (f: unknown): f is TableFormat => (TABLE_FORMATS as readonly unknown[]).includes(f);
export const TABLE_PLAYERS: Record<TableFormat, [number, number]> = { winston: [2, 2], winchester: [2, 4], housman: [2, 4], grid: [2, 3] };
export const TABLE_DEFAULTS: TableConfig = { grids: 18, perPlayer: 45, piles: 4, rounds: 9, hand: 5, faceUp: 9, exchanges: 3, turnSec: 60 };
export const TABLE_LIMITS: Record<keyof TableConfig, [number, number]> = {
  grids: [12, 30], perPlayer: [30, 75], piles: [3, 6], rounds: [6, 15], hand: [3, 7], faceUp: [5, 12], exchanges: [1, 5], turnSec: [0, 300],
};
export const FORMAT_WORDS: Record<CubeFormat, string> = {
  draft: 'Cube draft', sealed: 'Sealed', winston: 'Winston', winchester: 'Winchester', housman: 'Housman', grid: 'Grid',
};
/** what each format is, in a line */
export const FORMAT_HINTS: Record<CubeFormat, string> = {
  draft: 'Pass packs around the table, then build from your picks.',
  sealed: 'Each player opens a pool and builds a deck from it. No draft.',
  winston: 'Two players. Look at three face-down piles in turn: take one, or add a card to it and look at the next.',
  winchester: 'Two to four players. Take one of the face-up piles; then every pile gets another card.',
  housman: 'Two to four players. Swap cards from your hand with the face-up ones, three times a round; your hand is your pick.',
  grid: 'Two or three players. Take a row or a column of a 3×3 grid; the next player takes from what is left.',
};

/** the cards a turn draft deals for `seats` players */
function tableNeed(format: TableFormat, c: TableConfig, seats: number): number {
  switch (format) {
    case 'grid': return c.grids * (9 + 3 * Math.max(0, seats - 2));
    case 'winston': case 'winchester': return c.perPlayer * seats;
    case 'housman': return c.rounds * (seats * c.hand + c.faceUp);
  }
}
function leastPool(format: TableFormat, c: TableConfig, seats: number): number {
  switch (format) {
    case 'grid': {
      const per = Array.from({ length: seats }, (_, k) => (k === seats - 1 ? 2 : 3));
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
/** can a cube of `have` cards deal this turn draft for `seats` players? (server/cube-turns.ts tableMath) */
export function tableMath(format: TableFormat, c: TableConfig, seats: number, have: number): TableMath {
  const need = tableNeed(format, c, seats);
  const perPlayer = leastPool(format, c, seats);
  const [lo, hi] = TABLE_PLAYERS[format];
  let why: string | undefined;
  if (seats < lo || seats > hi) why = lo === hi ? `${lo} players exactly` : `${lo} to ${hi} players`;
  else if (perPlayer < 30) why = 'each player needs at least 30 cards';
  else if (need > have) why = `the cube has ${have} cards, it needs ${need}`;
  return { seats, need, have, perPlayer, ok: !why, ...(why ? { why } : {}) };
}

/** A pasted list as names with their copies: `2 Fire Spirit`, `2x Fire Spirit`, `Fire Spirit`.
 * Blank lines and `//` or `#` lines are skipped; each card at most LIST_COPY_CAP. Unknown names
 * stay in: the server names them when it refuses the list. */
export function parseList(text: string): string[] {
  const n = new Map<string, number>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line);
    const name = (m ? m[2]! : line).trim();
    const k = m ? Number(m[1]) : 1;
    if (name && k > 0) n.set(name, Math.min(LIST_COPY_CAP, (n.get(name) ?? 0) + k));
  }
  return [...n].flatMap(([name, k]) => Array<string>(k).fill(name));
}

// ── the New-event / settings form ─────────────────────────────────────

export interface CubeForm {
  name: string;
  format: CubeFormat;
  /** sealed: cards in each pool, copies of each card in the cube, everyone the same pool */
  sealedCards: number;
  sealedCopies: 1 | 2;
  sealedSame: boolean;
  /** the turn drafts' numbers (§15) */
  table: TableConfig;
  source: 'elements' | 'list';
  elements: Element[];
  listText: string;
  packs: number | null;
  packSize: number | null;
  minPlayers: number;
  maxPlayers: number;
  fillBots: boolean;
  start: 'host' | 'time';
  /** epoch ms, used when start is 'time' */
  startAt: number;
  tournament: Tournament;
  swissRounds: number;
  rules: CubeRules;
  bestOf: 1 | 3;
}

/** the next whole hour after the next one: a time to start at that is not "now" */
export const laterHour = (now: number): number => Math.ceil(now / 3_600_000) * 3_600_000 + 3_600_000;

export function defaultForm(hostName: string, now: number, format: CubeFormat = 'draft'): CubeForm {
  const f: CubeForm = {
    name: hostName ? `${hostName}'s cube` : 'Cube draft', format: 'draft', sealedCards: SEALED_DEFAULT, sealedCopies: 1, sealedSame: false,
    table: { ...TABLE_DEFAULTS },
    source: 'elements', elements: [...BASE_ELEMENTS], listText: '',
    packs: null, packSize: null, minPlayers: 2, maxPlayers: 8, fillBots: true, start: 'host', startAt: laterHour(now),
    tournament: 'swiss', swissRounds: 3, rules: 'casual', bestOf: 1,
  };
  setFormat(f, format);
  if (format !== 'draft') f.name = hostName ? `${hostName}'s ${FORMAT_WORDS[format]}` : FORMAT_WORDS[format];
  return f;
}

/** another format: a turn draft seats its own few players and plays a round robin, without bots;
 *  back to a pod draft, a full table again */
export function setFormat(f: CubeForm, format: CubeFormat): void {
  const was = f.format;
  f.format = format;
  if (isTableFormat(format)) {
    const [lo, hi] = TABLE_PLAYERS[format];
    f.maxPlayers = hi;
    f.minPlayers = Math.max(lo, Math.min(f.minPlayers, hi));
    f.tournament = 'roundrobin';
  } else if (isTableFormat(was)) {
    f.maxPlayers = 8;
    f.minPlayers = 2;
    f.tournament = 'swiss';
  }
}

export function formFromConfig(c: CubeConfig, now: number): CubeForm {
  return {
    name: c.name, format: c.format ?? 'draft', sealedCards: c.sealed?.cards ?? SEALED_DEFAULT, sealedCopies: c.sealed?.copies ?? 1,
    sealedSame: c.sealed?.same ?? false,
    table: { ...TABLE_DEFAULTS, ...c.table },
    source: c.source.kind, elements: c.source.kind === 'elements' ? [...c.source.elements] : [...BASE_ELEMENTS],
    listText: c.source.kind === 'list' ? listText(c.source.names) : '',
    packs: c.packs, packSize: c.packSize, minPlayers: c.minPlayers, maxPlayers: c.maxPlayers, fillBots: c.fillBots,
    start: c.startAt === null ? 'host' : 'time', startAt: c.startAt ?? laterHour(now),
    tournament: c.tournament, swissRounds: c.swissRounds, rules: c.rules, bestOf: c.bestOf,
  };
}

/** names with multiplicity → "2 Fire Spirit" lines */
function listText(names: readonly string[]): string {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([x, k]) => `${k} ${x}`).join('\n');
}

export function formConfig(f: CubeForm): CubeConfig {
  return {
    name: f.name.trim() || 'Cube draft',
    source: f.source === 'elements' ? { kind: 'elements', elements: ALL_ELEMENTS.filter(e => f.elements.includes(e)) }
      : { kind: 'list', names: parseList(f.listText) },
    packs: f.packs, packSize: f.packSize, minPlayers: f.minPlayers, maxPlayers: f.maxPlayers, fillBots: f.fillBots,
    startAt: f.start === 'time' ? f.startAt : null,
    tournament: f.tournament, swissRounds: f.swissRounds, rules: f.rules, bestOf: f.bestOf,
    format: f.format, sealed: { cards: f.sealedCards, copies: f.sealedCopies, same: f.sealedSame }, table: { ...f.table },
  };
}

/** the form's cards: the elements' deck-legal cards, or the pasted names */
const formCards = (f: CubeForm): string[] => (f.source === 'elements' ? draftDeckList(f.elements) : parseList(f.listText));

/** the form's pool size */
export const formPool = (f: CubeForm): number => formCards(f).length;

/** sealed: the cube the pools are dealt from, as many cards as it holds */
export const formSealedCube = (f: CubeForm): number => sealedCubeSize(formCards(f), f.sealedCopies);

// ── the view ──────────────────────────────────────────────────────────

export const CUBE_TABS = ['standings', 'round', 'matches', 'players'] as const;
export type CubeTab = typeof CUBE_TABS[number];

export type CubeSheet =
  | { kind: 'new' } | { kind: 'edit' } | { kind: 'pairings' } | { kind: 'startnow' }
  | { kind: 'result'; pairing: string };

/** what ui/cube.ts hands the view */
export interface CubeRaw {
  /** null: the list of my events */
  code: string | null;
  event: CubeView | null;
  list: CubeMine[] | null;
  /** the list could not be fetched */
  listMissed: boolean;
  loading: boolean;
  signedIn: boolean;
  /** the server's clock minus this one's, from the last view */
  skew: number;
  tab: CubeTab;
  sheet: CubeSheet | null;
  form: CubeForm | null;
  msg: string;
  msgTone: StatusTone;
  busy: boolean;
  /** a destructive button pressed once ("leave", "kick:<user>" …), waiting for the second press */
  arming: string | null;
  /** the pairings sheet's first pick */
  swapPick: string | null;
  /** a match was just found for me: the banner */
  banner: CubeMatchView | null;
  /** the socket is up */
  online: boolean;
}

export interface CubeDayChoice { label: string; offset: number; on: boolean }

export interface CubePageView extends Omit<CubeRaw, 'skew'> {
  chrome: FrameChrome;
  /** the server's clock, as well as this one knows it */
  now: number;
  tz: string;
  /** the event's link to share */
  shareUrl: string;
  /** the form's numbers: its pool, and the packs at a full table and with the fewest players */
  formMath: { pool: number; full: ReturnType<typeof packMath>; least: ReturnType<typeof packMath>;
    /** sealed: the dealing at a full table and with the fewest players */
    sealedFull: SealedMath; sealedLeast: SealedMath;
    /** a turn draft: the dealing at a full table and with the fewest players; null for the others */
    tableFull: TableMath | null; tableLeast: TableMath | null } | null;
  /** the scheduled start's day buttons and its words */
  days: CubeDayChoice[];
  startText: string;
}

const browserTz = (): string => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

/** the form's numbers: the packs and the sealed pools, at a full table and with the fewest players */
export function formMathOf(f: CubeForm): NonNullable<CubePageView['formMath']> {
  const pool = formPool(f), cube = formSealedCube(f);
  return {
    pool, full: packMath(pool, f.maxPlayers, f.packs, f.packSize), least: packMath(pool, f.minPlayers, f.packs, f.packSize),
    sealedFull: sealedMath(cube, f.maxPlayers, f.sealedCards, f.sealedSame), sealedLeast: sealedMath(cube, f.minPlayers, f.sealedCards, f.sealedSame),
    tableFull: isTableFormat(f.format) ? tableMath(f.format, f.table, f.maxPlayers, pool) : null,
    tableLeast: isTableFormat(f.format) ? tableMath(f.format, f.table, f.minPlayers, pool) : null,
  };
}

/** the day's local start (ms) of `ms` in the browser's zone */
function dayStart(ms: number): number { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }

/** Gather the page: the ONLY reader of the clock, the zone and the address bar. */
export function cubeView(raw: CubeRaw): CubePageView {
  const now = Date.now() + raw.skew;
  const tz = browserTz();
  const f = raw.form;
  const today = dayStart(Date.now());
  const days: CubeDayChoice[] = f ? Array.from({ length: 7 }, (_, i) => {
    const at = new Date(today); at.setDate(at.getDate() + i);
    return {
      offset: i, on: dayStart(f.startAt) === at.getTime(),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmt(at.getTime(), { weekday: 'short', day: 'numeric' }, tz),
    };
  }) : [];
  let origin = '';
  try { origin = location.origin; } catch { /* a test */ }
  const { skew: _skew, ...rest } = raw;
  return {
    ...rest, chrome: frameChromeView(), now, tz,
    shareUrl: `${origin}/?cube=${encodeURIComponent(raw.code ?? '')}`,
    formMath: f ? formMathOf(f) : null,
    days,
    startText: f ? fmt(f.startAt, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, tz) : '',
  };
}

// ── words ─────────────────────────────────────────────────────────────

export function fmt(ms: number, opts: Intl.DateTimeFormatOptions, tz: string): string {
  try { return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz }).format(ms); } catch { return new Date(ms).toISOString(); }
}

/** time left as a clock: "1:12", "2:05:09", "3 days" */
export function untilText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 2 * 86_400) return `${Math.floor(s / 86_400)} days`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** a countdown ui/cube.ts keeps ticking */
const until = (at: number, now: number): string => `<span class="cubeclock" data-cube-until="${at}">${untilText(at - now)}</span>`;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const TOURNAMENT_WORDS: Record<Tournament, string> = { swiss: 'Swiss', roundrobin: 'Round robin', exhibition: 'Exhibition' };

const PHASE_WORDS: Record<CubePhase, string> = {
  lobby: 'Waiting to start', drafting: 'Drafting', building: 'Building decks', playing: 'Playing', done: 'Finished', cancelled: 'Called off',
};

const tournamentLine = (c: CubeConfig): string =>
  c.tournament === 'swiss' ? `Swiss, ${c.swissRounds} round${c.swissRounds === 1 ? '' : 's'}` : TOURNAMENT_WORDS[c.tournament];

const mathLine = (m: { seats: number; packs: number; packSize: number }, pool: number): string =>
  `${m.seats} players · ${m.packs} packs of ${m.packSize} · ${pool} cards`;

/** "8 pools of 75 · 600 of the cube's 640 cards", or "Everyone opens the same 75 of 320 cards" */
export const sealedLine = (m: SealedMath, same: boolean): string => same
  ? `Everyone opens the same ${m.cards} of ${m.have} cards`
  : `${m.seats} pools of ${m.cards} · ${m.need} of the cube's ${m.have} cards`;

/** why that dealing cannot happen */
export const sealedShort = (m: SealedMath, same: boolean): string => same
  ? `The cube has only ${m.have} cards, fewer than ${m.cards}`
  : `Too few cards for ${m.seats} pools of ${m.cards}: the cube has ${m.have}, they need ${m.need}`;

const sealedOf = (c: CubeConfig): { cards: number; copies: 1 | 2; same: boolean } =>
  c.sealed ?? { cards: SEALED_DEFAULT, copies: 1, same: false };
const isSealed = (c: CubeConfig): boolean => c.format === 'sealed';
const tableOf = (c: CubeConfig): TableConfig => ({ ...TABLE_DEFAULTS, ...c.table });
const clockWords = (sec: number): string => (sec <= 0 ? 'no turn clock' : sec % 60 === 0 ? `${sec / 60} min a turn` : `${sec} s a turn`);

/** a turn draft's settings, in a line: "Grid · 18 grids · 60 s a turn" */
export function tableLine(format: TableFormat, c: TableConfig): string {
  const n = format === 'grid' ? `${c.grids} grids`
    : format === 'housman' ? `${c.rounds} rounds · hands of ${c.hand} · ${c.faceUp} face up · ${c.exchanges} exchanges`
      : format === 'winchester' ? `${c.perPlayer} cards each · ${c.piles} piles` : `${c.perPlayer} cards each`;
  return `${FORMAT_WORDS[format]} · ${n} · ${clockWords(c.turnSec)}`;
}

/** "2 players · 162 of the 320 cards · at least 45 each" */
export const tableMathLine = (m: TableMath): string =>
  m.ok ? `${m.seats} players · ${m.need} of the ${m.have} cards · at least ${m.perPlayer} each` : `${m.seats} players: ${m.why ?? 'cannot start'}`;

const nameOf = (v: CubeView, user: string): string => v.players.find(p => p.user === user)?.name ?? '?';

// ── the page ──────────────────────────────────────────────────────────

/** The cube page: the list of my events, or one event. Pure. */
export function cubeHtml(v: CubePageView): string {
  const e = v.event;
  // a refusal of the form's Create / Save is said in its sheet, where the form is
  const inForm = v.sheet?.kind === 'new' || v.sheet?.kind === 'edit';
  const msg = v.msg && !inForm ? statusMessage({ tone: v.msgTone, text: v.msg, className: 'cubemsg' }) : '';
  if (!v.code) {
    return frameHtml({
      page: 'cubepage', title: 'Cube draft', back: { dataBtn: 'cube-close', label: 'Home' }, chrome: v.chrome, fill: true,
      mainHtml: `${msg}${listHtml(v)}${sheetHtml(v)}`,
    });
  }
  const tabs = e?.phase === 'playing' || e?.phase === 'done' ? tabsFor(e) : [];
  const tab = tabs.includes(v.tab) ? v.tab : 'standings';
  return frameHtml({
    page: 'cubepage', title: e?.config.name ?? 'Cube draft',
    titleHtml: `${esc(e?.config.name ?? 'Cube draft')}<small>${esc(e ? PHASE_WORDS[e.phase] : '')}</small>`,
    back: { dataBtn: 'cube-back', label: 'Back', icon: 'back', title: 'your cube events' }, chrome: v.chrome, fill: true,
    centerHtml: tabs.length ? segmented({
      ariaLabel: 'Event', className: 'cubetabs',
      options: tabs.map(k => ({ label: TAB_LABEL(e!, k), value: k, on: k === tab, dataBtn: 'cube-tab', attrs: { 'data-v': k } })),
    }) : '',
    mainHtml: `${msg}${bannerHtml(v)}${!v.online && e ? '<p class="cubeoffline">Reconnecting…</p>' : ''}${e ? eventHtml(v, e, tab) : loadingHtml(v)}${sheetHtml(v)}`,
  });
}

function loadingHtml(v: CubePageView): string {
  if (v.loading) return '<p class="dim cubeloading">Loading…</p>';
  return emptyState({ title: 'No event here', text: 'Check the code, or open one of your events.',
    actionHtml: button({ label: 'Your events', dataBtn: 'cube-back' }) });
}

/** the playing tabs: Exhibition has no rounds, Round robin's is its schedule. Finished, the
 * standings and every match stay to browse (and Round robin's schedule); no live round, no players' states */
export function tabsFor(e: CubeView): CubeTab[] {
  return CUBE_TABS.filter(k => k !== 'round' || e.config.tournament !== 'exhibition')
    .filter(k => e.phase !== 'done' || k === 'standings' || k === 'matches' || (k === 'round' && e.config.tournament === 'roundrobin'));
}
const TAB_LABEL = (e: CubeView, k: CubeTab): string =>
  k === 'round' ? (e.config.tournament === 'roundrobin' ? 'Schedule' : 'Round') : cap(k);

// ── the list ──────────────────────────────────────────────────────────

const mineLine = (r: CubeMine): string => {
  if (r.phase === 'lobby') return `${r.players} of ${r.maxPlayers} joined`;
  if (r.phase === 'playing' && r.myMatch && r.myMatch.status !== 'done') return r.myMatch.status === 'live' ? 'Your match is on' : 'Your match is ready';
  return PHASE_WORDS[r.phase];
};

function listHtml(v: CubePageView): string {
  if (!v.signedIn) {
    return emptyState({ title: 'Cube draft', text: 'Sign in to make a cube event or join one. A guest account works too.',
      actionHtml: button({ label: 'Sign in', variant: 'primary', dataBtn: 'acct-open-auth' }) });
  }
  const rows = v.list ?? [];
  const bar = `<div class="framebar"><p class="framenote">Draft packs from a shared cube with up to ${PLAYERS_MAX} players, open sealed pools from it, or take turns at Winston, Winchester, Housman or Grid with a few friends, then play a tournament with the decks you build.</p>
    <span class="framespacer"></span>${button({ label: 'New event', variant: 'primary', dataBtn: 'cube-new' })}</div>`;
  if (!v.list) return `${bar}<p class="dim cubeloading">${v.listMissed ? 'Could not load your events just now.' : 'Loading…'}</p>`;
  if (!rows.length) {
    return `${bar}${emptyState({ text: 'No cube events yet. Make one and share its code, or open a link someone sent you.' })}`;
  }
  return `${bar}<div class="framelist cubelist" data-scroll="cube-list">${rows.map(r => `<button class="cuberow" data-btn="cube-open" data-code="${esc(r.code)}">
      <span class="cuberowname">${esc(r.name)}</span>
      <span class="cuberowline">${esc(mineLine(r))}</span>
      ${r.isHost ? chip({ label: 'Host', tone: 'accent' }) : ''}
      ${r.myMatch && r.myMatch.status !== 'done' ? chip({ label: r.myMatch.status === 'live' ? 'Playing' : 'Match ready', tone: 'success', shape: 'pill' }) : ''}
      <span class="cuberowcode">${esc(r.code)}</span>
    </button>`).join('')}</div>`;
}

// ── an event ──────────────────────────────────────────────────────────

function eventHtml(v: CubePageView, e: CubeView, tab: CubeTab): string {
  switch (e.phase) {
    case 'lobby': return lobbyHtml(v, e);
    case 'drafting': return draftingHtml(v, e);
    case 'building': return buildingHtml(v, e);
    case 'playing': return playingHtml(v, e, tab);
    case 'done': return doneHtml(v, e, tab);
    case 'cancelled':
      return emptyState({ title: 'Called off', text: 'The host called this event off.', actionHtml: button({ label: 'Your events', dataBtn: 'cube-back' }) });
  }
}

/** the settings, as a short list of facts */
function factsHtml(v: CubePageView, e: CubeView): string {
  const c = e.config;
  const cards = c.source.kind === 'elements'
    ? `<span class="cubeels">${c.source.elements.map(el => `<span class="cubeel">${elIcon(el, el)}${esc(cap(el))}</span>`).join('')}</span>`
    : `A pasted list`;
  const sl = sealedOf(c);
  const rows: [string, string][] = [
    ['Format', esc(isSealed(c)
      ? `Sealed · ${sl.cards} cards each · ${sl.same ? 'everyone the same pool' : 'a different pool each'} · ${sl.copies === 2 ? 'two of each card' : 'one of each card'}`
      : isTableFormat(c.format) ? tableLine(c.format, tableOf(c)) : 'Draft')],
    // the count on its own line under the elements: wrapped after them it began a line with "·"
    ['Cards', `${cards}<span class="dim cubepoolsize">${e.poolSize} cards</span>`],
    ['Players', esc(`${c.minPlayers} to ${c.maxPlayers}${c.fillBots && !isSealed(c) ? ', bots fill the table' : ''}`)],
    ['Tournament', esc(tournamentLine(c))],
    ['Games', esc(`${cap(c.rules)} · best of ${c.bestOf}`)],
    ['Host', esc(e.host.name)],
  ];
  if (e.phase === 'lobby') {
    rows.push(['Start', c.startAt === null ? 'When the host starts it'
      : `${esc(fmt(c.startAt, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, v.tz))}`
        + (c.startAt > v.now ? ` <span class="dim">· in ${until(c.startAt, v.now)}</span>` : '')]);
  }
  return `<dl class="cubefacts">${rows.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${x}</dd>`).join('')}</dl>`;
}

/** the pack line(s): now, and for a full table when that differs (sealed: the pools') */
function packsHtml(e: CubeView): string {
  if (e.tableMath) {
    const [now, full] = e.tableMath;
    if (!now) return '';
    const line = (label: string, m: TableMath): string =>
      `<p class="cubepacks${m.ok ? '' : ' bad'}">${label ? `<span class="dim">${esc(label)}:</span> ` : ''}${esc(tableMathLine(m))}</p>`;
    return full && full.seats !== now.seats ? line('Now', now) + line('Full table', full) : line('', now);
  }
  if (e.sealedMath) {
    const same = sealedOf(e.config).same;
    const [now, full] = e.sealedMath;
    if (!now) return '';
    const line = (label: string, m: SealedMath): string =>
      `<p class="cubepacks${m.ok ? '' : ' bad'}">${label ? `<span class="dim">${esc(label)}:</span> ` : ''}${esc(m.ok ? sealedLine(m, same) : sealedShort(m, same))}</p>`;
    return full && !same && full.seats !== now.seats ? line('Now', now) + line('Full table', full) : line('', now);
  }
  const [now, full] = e.packMath;
  if (!now) return '';
  const line = (label: string, m: CubeView['packMath'][number]): string =>
    `<p class="cubepacks${m.ok ? '' : ' bad'}">${label ? `<span class="dim">${esc(label)}:</span> ` : ''}${esc(m.ok ? mathLine(m, e.poolSize) : `Too few cards for ${m.seats} players`)}</p>`;
  return full && (full.seats !== now.seats || full.packSize !== now.packSize)
    ? line('Now', now) + line('Full table', full) : line('', now);
}

function shareHtml(v: CubePageView, e: CubeView): string {
  return `<div class="cubeshare">
    <div class="cubecode"><span class="dim">Code</span> <b>${esc(e.code)}</b>
      ${button({ label: 'Copy code', size: 'sm', dataBtn: 'cube-copy', attrs: { 'data-what': 'code' } })}</div>
    <div class="cubelink"><input id="cube-share" class="cubesharebox" readonly value="${esc(v.shareUrl)}" aria-label="the event's link">
      ${button({ label: 'Copy link', size: 'sm', variant: 'action', dataBtn: 'cube-copy', attrs: { 'data-what': 'link' } })}</div>
  </div>`;
}

/** a two-press button: the first press arms it, the second does it */
function armed(v: CubePageView, key: string, label: string, again: string, dataBtn: string, attrs: Record<string, string> = {}, size: 'sm' | 'md' = 'md'): string {
  const on = v.arming === key;
  return button({ label: on ? again : label, variant: on ? 'danger' : 'secondary', size, dataBtn, attrs, disabled: v.busy });
}

function lobbyHtml(v: CubePageView, e: CubeView): string {
  const c = e.config;
  const seats = Array.from({ length: Math.max(c.maxPlayers, e.players.length) }, (_, i) => e.players[i] ?? null);
  const seatHtml = seats.map(p => {
    if (!p) return `<li class="cubeseat empty">${c.fillBots && !isSealed(c) ? 'Bot' : 'Open'}</li>`;
    const host = p.user === e.host.user;
    return `<li class="cubeseat${p.user === e.me ? ' me' : ''}"><span class="cubeseatname">${esc(p.name)}</span>
      ${host ? chip({ label: 'Host', tone: 'accent' }) : ''}${p.user === e.me ? chip({ label: 'You' }) : ''}
      ${e.isHost && !host ? armed(v, `kick:${p.user}`, 'Remove', 'Remove?', 'cube-kick', { 'data-user': p.user }, 'sm') : ''}</li>`;
  }).join('');
  const short = c.minPlayers - e.players.length;
  const sealed = !!e.sealedMath;
  const startOk = short <= 0 && ((e.tableMath ? e.tableMath[0]?.ok : sealed ? e.sealedMath![0]?.ok : e.packMath[0]?.ok) ?? false);
  const actions = !v.signedIn
    ? button({ label: 'Sign in to join', variant: 'primary', dataBtn: 'acct-open-auth' })
    : e.isHost
      ? `${button({ label: sealed ? 'Open the pools' : 'Start draft', variant: 'primary', dataBtn: 'cube-start', disabled: !startOk || v.busy,
          title: short > 0 ? `needs ${short} more` : startOk ? undefined : 'too few cards for this table' })}
        ${button({ label: 'Edit settings', dataBtn: 'cube-edit' })}
        ${armed(v, 'cancel', 'Call off', 'Call off the event?', 'cube-cancel')}`
      : e.joined
        ? armed(v, 'leave', 'Leave', 'Leave the event?', 'cube-leave')
        : button({ label: 'Join', variant: 'primary', dataBtn: 'cube-join', disabled: v.busy || e.players.length >= c.maxPlayers,
          title: e.players.length >= c.maxPlayers ? 'the table is full' : undefined });
  return `<div class="cubework">
    <section class="cubepane" data-scroll="cube-lobby-seats">
      <h2 class="cubehead">Seats <span class="dim">${e.players.length} of ${c.maxPlayers}</span></h2>
      <ol class="cubeseats">${seatHtml}</ol>
      ${short > 0 ? `<p class="dim">Needs ${short} more player${short === 1 ? '' : 's'} to start.</p>` : ''}
      ${c.startAt !== null && c.startAt > v.now ? `<p class="cubebig">Starts in ${until(c.startAt, v.now)}</p>` : ''}
    </section>
    <aside class="cubeside" data-scroll="cube-lobby-side">
      ${factsHtml(v, e)}
      ${packsHtml(e)}
      ${shareHtml(v, e)}
      <div class="cubeactions">${actions}</div>
    </aside>
  </div>`;
}

function draftingHtml(v: CubePageView, e: CubeView): string {
  return `<div class="cubework">
    <section class="cubepane" data-scroll="cube-drafting">
      <h2 class="cubehead">The draft is on</h2>
      <p>${e.joined ? (isTableFormat(e.config.format) ? 'The draft goes on, and your turns keep their clock.' : 'Your pack is waiting, and its clock keeps running.') : 'The players are drafting. Decks are built next, then the matches start.'}</p>
      ${e.joined ? button({ label: 'Back to the draft', variant: 'primary', dataBtn: 'cube-draft-show' }) : ''}
      <ol class="cubeseats">${e.players.map(p => `<li class="cubeseat"><span class="cubeseatname">${esc(p.name)}</span></li>`).join('')}</ol>
    </section>
    <aside class="cubeside" data-scroll="cube-drafting-side">${factsHtml(v, e)}</aside>
  </div>`;
}

/** "Round 2 in 1:12" (the break), for everybody; the host's Pairings button with it */
function breakHtml(v: CubePageView, e: CubeView): string {
  if (!e.breakUntil || e.breakUntil <= v.now) return '';
  const next = e.config.tournament === 'swiss' ? `Round ${e.round + 1}` : e.round === 0 ? 'The matches' : 'Next round';
  return `<div class="cubebreak"><p class="cubebig">${esc(next)} in ${until(e.breakUntil, v.now)}</p>
    ${e.isHost && e.pending?.length ? button({ label: 'Pairings', variant: 'action', dataBtn: 'cube-pairings' }) : ''}</div>`;
}

function buildingHtml(v: CubePageView, e: CubeView): string {
  const me = e.players.find(p => p.user === e.me);
  const waiting = e.players.filter(p => !p.submitted && !p.dropped);
  const deck = e.myDeck;
  return `<div class="cubework">
    <section class="cubepane" data-scroll="cube-building">
      ${breakHtml(v, e)}
      ${me ? `<div class="cubeyours">
        <h2 class="cubehead">Your deck</h2>
        <p>${deck ? `Submitted: ${deck.main.length} cards${deck.side.length ? ` and ${deck.side.length} in the sideboard` : ''}. You can change it until your first match.`
          : `At least 30 cards and up to 7 in the sideboard, from the ${e.myPool?.length ?? 0} ${isSealed(e.config) ? 'in your sealed pool' : 'you drafted'}.`}</p>
        ${button({ label: deck ? 'Edit your deck' : 'Build your deck', variant: 'primary', dataBtn: 'cube-build' })}
      </div>` : ''}
      <h2 class="cubehead">Decks <span class="dim">${e.players.length - waiting.length} of ${e.players.length} in</span></h2>
      <ul class="cubesubmits">${e.players.map(p => `<li class="${p.submitted ? 'in' : ''}${p.dropped ? ' out' : ''}">
        <span class="cubemark" aria-hidden="true">${p.submitted ? '✓' : '…'}</span>${esc(p.name)}
        <span class="dim">${p.dropped ? 'dropped' : p.submitted ? 'submitted' : 'building'}</span></li>`).join('')}</ul>
    </section>
    <aside class="cubeside" data-scroll="cube-building-side">
      ${factsHtml(v, e)}
      ${e.isHost && waiting.length ? `<div class="cubeactions">${button({ label: 'Start now', variant: 'action', dataBtn: 'cube-startnow',
        title: 'start the matches without the decks still being built' })}</div>` : ''}
    </aside>
  </div>`;
}

// ── playing ───────────────────────────────────────────────────────────

const vsWords = (m: CubeMatchView, me: string | null): string => {
  if (!m.b) return `${m.a.name} has a bye`;
  if (m.a.user === me) return `vs ${m.b.name}`;
  if (m.b.user === me) return `vs ${m.a.name}`;
  return `${m.a.name} vs ${m.b.name}`;
};

const roundWord = (e: CubeView, m: CubeMatchView): string =>
  e.config.tournament === 'exhibition' ? '' : `Round ${m.round}`;

function yourMatchHtml(v: CubePageView, e: CubeView): string {
  const me = e.players.find(p => p.user === e.me);
  if (!me) return e.joined ? '' : '<p class="dim">You are watching this event.</p>';
  if (me.dropped) return `<div class="cubeyours"><h2 class="cubehead">Your match</h2><p>You have dropped out of this event.</p></div>`;
  const m = e.myMatch;
  let body: string;
  if (m && !m.b) {
    body = `<p class="cubebig">A bye${m.round ? ` in round ${m.round}` : ''}</p><p class="dim">It counts as a win. Watch a match while you wait.</p>`;
  } else if (m && m.status !== 'done') {
    body = `<p class="cubebig">${esc(vsWords(m, e.me))}</p>
      <p class="dim">${esc([roundWord(e, m), m.status === 'live' ? 'Under way' : 'Ready to play'].filter(Boolean).join(' · '))}</p>
      ${button({ label: m.status === 'live' ? 'Back to your match' : 'Play', variant: 'primary', className: 'cubeplay', dataBtn: 'cube-play',
        attrs: { 'data-pairing': m.pairing }, disabled: v.busy })}`;
  } else if (m) {
    body = `<p class="cubebig">${esc(vsWords(m, e.me))} <span class="cubescore">${esc(m.score ?? '')}</span></p>
      <p class="dim">${m.winner === e.me ? 'You won.' : m.winner ? 'You lost.' : 'Done.'} Waiting for the others to finish.</p>`;
  } else if (e.config.tournament === 'exhibition') {
    body = `<p>${me.ready ? 'Looking for someone you have not played.' : 'Taking a break: you will not be paired.'}</p>`;
  } else {
    body = '<p class="dim">No match for you right now.</p>';
  }
  const ready = e.config.tournament === 'exhibition' && !me.inMatch
    ? `<div class="cubeready">${toggle({ label: me.ready ? 'Ready to play' : 'Not ready', on: me.ready, strong: true, dataBtn: 'cube-ready',
      attrs: { 'data-on': me.ready ? '0' : '1' }, className: 'cubereadyswitch', disabled: v.busy })}</div>` : '';
  return `<div class="cubeyours"><h2 class="cubehead">Your match</h2>${ready}${body}
    <div class="cubeactions">${button({ label: 'Your deck', dataBtn: 'cube-build', disabled: me.inMatch,
      title: me.inMatch ? 'you can change your deck between matches' : 'change your deck for the next match' })}</div></div>`;
}

const STANDINGS_COLUMNS = [
  { key: 'rank', label: '#', align: 'right' as const }, { key: 'player', label: 'Player' },
  { key: 'pts', label: 'Points', align: 'right' as const }, { key: 'wld', label: 'W–L–D', align: 'center' as const },
  { key: 'omw', label: 'OMW', align: 'right' as const, title: 'how well your opponents did' },
  { key: 'gw', label: 'GW', align: 'right' as const, title: 'your share of games won' },
  { key: 'ogw', label: 'OGW', align: 'right' as const, title: 'your opponents’ share of games won' },
];
const pct = (x: number): string => `${Math.round(x * 100)}%`;
/** a player's three percentages: "—" until they have played a match (no result is not 33%) */
export const tiebreaks = (r: Pick<StandingRow, 'w' | 'l' | 'd' | 'omw' | 'gw' | 'ogw'>): { omw: string; gw: string; ogw: string } =>
  r.w + r.l + r.d === 0 ? { omw: '—', gw: '—', ogw: '—' } : { omw: pct(r.omw), gw: pct(r.gw), ogw: pct(r.ogw) };

function standingsHtml(e: CubeView): string {
  return table({
    className: 'cubestandings', columns: STANDINGS_COLUMNS, emptyText: 'No results yet.',
    rows: e.standings.map((r: StandingRow) => ({
      className: `${r.user === e.me ? 'me' : ''}${r.dropped ? ' out' : ''}`,
      cells: {
        rank: String(r.rank), player: { html: `${esc(r.name)}${r.dropped ? ' <span class="dim">dropped</span>' : ''}` },
        pts: String(r.points), wld: `${r.w}–${r.l}–${r.d}`, ...tiebreaks(r),
      },
    })),
  });
}

const STATUS_WORDS: Record<CubeMatchView['status'], string> = { waiting: 'Not started', live: 'Under way', done: 'Done' };

/** one match as a row: who, where it stands, Watch while live, the host's Edit */
function matchRowHtml(v: CubePageView, e: CubeView, m: CubeMatchView, showRound: boolean): string {
  const who = m.b ? `${esc(m.a.name)} <span class="dim">vs</span> ${esc(m.b.name)}` : `${esc(m.a.name)} <span class="dim">· bye</span>`;
  const mine = m.a.user === e.me || m.b?.user === e.me;
  const watch = m.status === 'live' && m.room && !mine
    ? button({ label: 'Watch', size: 'sm', variant: 'action', href: `/?ws=1&room=${encodeURIComponent(m.room)}&watch=1&cube=${encodeURIComponent(e.code)}`,
      className: 'cubewatch' }) : '';
  const play = mine && m.b && m.status !== 'done' && e.config.tournament === 'roundrobin'
    ? button({ label: m.status === 'live' ? 'Rejoin' : 'Play', size: 'sm', variant: 'primary', dataBtn: 'cube-play', attrs: { 'data-pairing': m.pairing } }) : '';
  const edit = e.isHost && m.b && e.phase === 'playing' ? button({ label: 'Result', size: 'sm', variant: 'ghost', dataBtn: 'cube-result-open', attrs: { 'data-pairing': m.pairing },
    title: 'set or clear this match’s result' }) : '';
  const state = m.status === 'done' ? `<b>${esc(m.score ?? '')}</b>${m.winner ? ` <span class="dim">${esc(nameOf(e, m.winner))}</span>` : ''}` : esc(STATUS_WORDS[m.status]);
  return `<div class="cubematch${mine ? ' me' : ''}${m.status === 'live' ? ' live' : ''}">
    ${showRound && e.config.tournament !== 'exhibition' ? `<span class="cubematchround dim">R${m.round}</span>` : ''}
    <span class="cubematchwho">${who}</span><span class="cubematchstate">${state}</span>
    <span class="cubematchbtns">${play}${watch}${edit}</span></div>`;
}

function matchListHtml(v: CubePageView, e: CubeView, list: CubeMatchView[], showRound: boolean, empty: string): string {
  return list.length ? `<div class="framelist cubematches">${list.map(m => matchRowHtml(v, e, m, showRound)).join('')}</div>`
    : `<p class="dim">${esc(empty)}</p>`;
}

function roundTabHtml(v: CubePageView, e: CubeView): string {
  if (e.config.tournament === 'roundrobin') {
    const rounds = [...new Set(e.matches.map(m => m.round))].sort((a, b) => a - b);
    return rounds.length ? rounds.map(r => `<h3 class="cubesub">Round ${r}</h3>${matchListHtml(v, e, e.matches.filter(m => m.round === r), false, '')}`).join('')
      : '<p class="dim">The schedule is posted when the break ends.</p>';
  }
  const now = e.matches.filter(m => m.round === e.round);
  return `<h3 class="cubesub">Round ${e.round || 1}${e.config.tournament === 'swiss' ? ` of ${e.config.swissRounds}` : ''}</h3>
    ${matchListHtml(v, e, now, false, 'The pairings are posted when the break ends.')}`;
}

function matchesTabHtml(v: CubePageView, e: CubeView): string {
  const order = { live: 0, waiting: 1, done: 2 } as const;
  const list = [...e.matches].sort((a, b) => order[a.status] - order[b.status] || b.round - a.round);
  return matchListHtml(v, e, list, true, 'No matches yet.');
}

function playersTabHtml(v: CubePageView, e: CubeView): string {
  return `<div class="framelist cubeplayers">${e.players.map(p => {
    const tags = [
      p.user === e.host.user ? chip({ label: 'Host', tone: 'accent' }) : '',
      p.dropped ? chip({ label: 'Dropped', tone: 'danger' }) : p.inMatch ? chip({ label: 'Playing', tone: 'success', shape: 'pill' })
        : e.config.tournament === 'exhibition' && p.ready ? chip({ label: 'Ready', tone: 'info', shape: 'pill' }) : '',
      !p.submitted && !p.dropped ? chip({ label: 'No deck', tone: 'warning' }) : '',
    ].join('');
    const host = e.isHost && p.user !== e.host.user
      ? (p.dropped ? button({ label: 'Put back', size: 'sm', dataBtn: 'cube-drop', attrs: { 'data-user': p.user, 'data-on': '0' }, disabled: v.busy })
        : armed(v, `drop:${p.user}`, 'Drop', 'Drop them?', 'cube-drop', { 'data-user': p.user, 'data-on': '1' }, 'sm')) : '';
    return `<div class="cubeplayer${p.user === e.me ? ' me' : ''}"><span class="cubeplayername">${esc(p.name)}</span>${tags}<span class="cubematchbtns">${host}</span></div>`;
  }).join('')}</div>`;
}

function playingHtml(v: CubePageView, e: CubeView, tab: CubeTab): string {
  const body = tab === 'round' ? roundTabHtml(v, e) : tab === 'matches' ? matchesTabHtml(v, e)
    : tab === 'players' ? playersTabHtml(v, e) : standingsHtml(e);
  return `<div class="cubework cubework--play">
    <aside class="cubeside" data-scroll="cube-play-side">
      ${breakHtml(v, e)}
      ${yourMatchHtml(v, e)}
      ${e.isHost ? `<div class="cubeactions cubehost">${armed(v, 'end', 'End the event', 'End it now?', 'cube-end')}</div>` : ''}
    </aside>
    <section class="cubepane" data-scroll="cube-tab-${tab}">${body}</section>
  </div>`;
}

function doneHtml(v: CubePageView, e: CubeView, tab: CubeTab): string {
  const top = e.standings[0];
  const body = tab === 'matches' ? matchesTabHtml(v, e) : tab === 'round' ? roundTabHtml(v, e) : standingsHtml(e);
  return `<div class="cubework cubework--play">
    <aside class="cubeside" data-scroll="cube-done-side">
      <div class="cubeyours"><h2 class="cubehead">Finished</h2>
        ${top ? `<p class="cubebig">${icon('league', { className: 'champmark', title: 'Winner' })} ${esc(top.name)}</p><p class="dim">${top.points} points · ${top.w}–${top.l}–${top.d}</p>` : ''}</div>
      ${factsHtml(v, e)}
    </aside>
    <section class="cubepane" data-scroll="cube-done-${tab}">${body}</section>
  </div>`;
}

/**
 * The banner, while its match is still mine to play: the event is not over or called off, and the view does
 * not have the match decided (a result, the host's, a drop's) or out of my hands (a swap). A match
 * the view does not list yet stays — the `matched` push can come before the view that posts it.
 * Pure; ui/cube.ts clears its banner by it on every view, and the page draws only what it passes.
 */
export function liveBanner(m: CubeMatchView | null, e: CubeView | null): CubeMatchView | null {
  if (!m || !e || e.phase === 'done' || e.phase === 'cancelled') return null;
  const now = e.matches.find(x => x.pairing === m.pairing);
  if (!now) return m;
  if (now.status === 'done' || !e.me || (now.a.user !== e.me && now.b?.user !== e.me)) return null;
  return now;
}

function bannerHtml(v: CubePageView): string {
  const e = v.event, m = liveBanner(v.banner, e);
  if (!m || !e) return '';
  const words = m.b ? `Your match is ready: <b>${esc(vsWords(m, e.me))}</b>` : `You have a bye${m.round ? ` in round ${m.round}` : ''}.`;
  return `<div class="cubebanner" role="status">${statusMessage({ tone: 'info', textHtml: words })}
    ${m.b ? button({ label: 'Play', variant: 'primary', size: 'sm', dataBtn: 'cube-play', attrs: { 'data-pairing': m.pairing } }) : ''}
    ${button({ label: 'Dismiss', size: 'sm', variant: 'ghost', dataBtn: 'cube-banner-close' })}</div>`;
}

// ── the sheets ────────────────────────────────────────────────────────

function sheetHtml(v: CubePageView): string {
  const s = v.sheet, e = v.event;
  if (!s) return '';
  const base = { open: true, dismissBtn: 'cube-sheet-close', className: 'cubesheet' } as const;
  switch (s.kind) {
    case 'new': case 'edit':
      return v.form ? sheet({ ...base, id: 'cube-form', placement: 'side', width: 'lg', title: s.kind === 'new' ? 'New cube event' : 'Event settings',
        bodyHtml: formHtml(v, v.form), footerHtml: formFooterHtml(v, v.form, s.kind) }) : '';
    case 'pairings':
      return e ? sheet({ ...base, id: 'cube-pairings', width: 'md', title: `Round ${e.round + 1} pairings`, bodyHtml: pairingsHtml(v, e),
        footerHtml: `${button({ label: 'Post now', variant: 'primary', dataBtn: 'cube-post', disabled: v.busy })}${button({ label: 'Done', dataBtn: 'cube-sheet-close' })}` }) : '';
    case 'startnow': {
      if (!e) return '';
      const out = e.players.filter(p => !p.submitted && !p.dropped);
      return sheet({ ...base, id: 'cube-startnow', width: 'sm', title: 'Start without them?',
        bodyHtml: `<p>${out.length ? `${esc(out.map(p => p.name).join(', '))} ${out.length === 1 ? 'has' : 'have'} no deck yet and will be dropped from the event.` : 'Everyone has a deck.'}</p>`,
        footerHtml: `${button({ label: 'Start now', variant: 'danger', dataBtn: 'cube-startnow-go', disabled: v.busy })}${button({ label: 'Wait', dataBtn: 'cube-sheet-close' })}` });
    }
    case 'result': {
      const m = e?.matches.find(x => x.pairing === s.pairing);
      if (!e || !m || !m.b) return '';
      const opt = (label: string, outcome: string, on: boolean): { label: string; value: string; on: boolean; dataBtn: string; attrs: Record<string, string> } =>
        ({ label, value: outcome, on, dataBtn: 'cube-result', attrs: { 'data-pairing': m.pairing, 'data-outcome': outcome } });
      const done = m.status === 'done';
      // the choices one under another, each its whole line: a row of four cut the names to "QA …"
      return sheet({ ...base, id: 'cube-result', width: 'md', title: `${m.a.name} vs ${m.b.name}`,
        bodyHtml: `${m.status === 'live' ? '<p class="dim">This match is being played. Setting a result ends it.</p>' : ''}
          ${segmented({ ariaLabel: 'Result', full: true, className: 'cuberesult', options: [
            // a win is sent as the winner's account id (server/api-cube.ts /result)
            opt(`${m.a.name} wins`, m.a.user, done && m.winner === m.a.user), opt(`${m.b.name} wins`, m.b.user, done && m.winner === m.b.user),
            opt('Draw', 'draw', done && !m.winner && m.score !== 'Bye'), opt('No result', 'clear', !done),
          ] })}`,
        footerHtml: button({ label: 'Close', dataBtn: 'cube-sheet-close' }) });
    }
  }
}

function pairingsHtml(v: CubePageView, e: CubeView): string {
  const pend = e.pending ?? [];
  const who = (p: { user: string; name: string }): string => {
    const on = v.swapPick === p.user;
    return `<button class="cubeswap${on ? ' on' : ''}" aria-pressed="${on}" data-btn="cube-swap" data-user="${esc(p.user)}">${esc(p.name)}</button>`;
  };
  return `<p class="dim">${v.swapPick ? `Now tap who ${esc(nameOf(e, v.swapPick))} swaps with.` : 'Tap two players to swap them.'}
      They post by themselves when the break ends${e.breakUntil ? ` (${until(e.breakUntil, v.now)})` : ''}.</p>
    <div class="framelist cubepend">${pend.map(m => `<div class="cubematch">${who(m.a)}<span class="dim">vs</span>${m.b ? who(m.b) : '<span class="dim">a bye</span>'}</div>`).join('')}</div>`;
}

const stepper = (key: string, n: string, lessOk: boolean, moreOk: boolean, label: string): string =>
  `<span class="cubestep" role="group" aria-label="${esc(label)}">${button({ label: '−', variant: 'icon', size: 'sm', title: `fewer: ${label}`, dataBtn: 'cube-f-step',
    attrs: { 'data-k': key, 'data-d': '-1' }, disabled: !lessOk })}<b class="cubestepval">${esc(n)}</b>${button({ label: '+', variant: 'icon', size: 'sm',
    title: `more: ${label}`, dataBtn: 'cube-f-step', attrs: { 'data-k': key, 'data-d': '1' }, disabled: !moreOk })}</span>`;

const seg = (label: string, key: string, options: [string, string][], cur: string): string => segmented({
  ariaLabel: label, size: 'sm',
  options: options.map(([value, text]) => ({ label: text, value, on: cur === value, dataBtn: 'cube-f-set', attrs: { 'data-k': key, 'data-v': value } })),
});

/** Auto, or a number with its stepper */
function autoNumber(key: 'packs' | 'packSize', label: string, n: number | null, auto: number, min: number, max: number): string {
  return `${seg(label, key, [['auto', `Auto (${auto})`], ['set', 'Set']], n === null ? 'auto' : 'set')}
    ${n === null ? '' : stepper(key, String(n), n > min, n < max, label)}`;
}

function formHtml(v: CubePageView, f: CubeForm): string {
  const m = v.formMath!;
  const els = `<div class="elrow cubeelpick">${ALL_ELEMENTS.map(el => {
    const on = f.elements.includes(el);
    return `<button class="elchip ${el}${on ? ' on' : ''}" aria-pressed="${on}" data-btn="cube-f-el" data-el="${el}">${elIcon(el, el)}${esc(cap(el))}</button>`;
  }).join('')}</div>`;
  const cards = f.source === 'elements' ? els
    : `<textarea id="cube-f-list" class="cubelistbox" rows="8" spellcheck="false" aria-label="the cards, one a line" placeholder="One card a line, e.g. 2 Fire Spirit">${esc(f.listText)}</textarea>`;
  const shown = f.fillBots ? m.full : m.least;
  const math = !m.pool ? '<p class="cubepacks bad">No cards yet.</p>'
    : m.full.ok ? `<p class="cubepacks">${esc(mathLine(m.full, m.pool))}${f.fillBots ? '' : ` <span class="dim">(a full table)</span>`}</p>`
      + (!f.fillBots && m.least.packSize !== m.full.packSize && m.least.ok ? `<p class="cubepacks dim">${esc(mathLine(m.least, m.pool))}</p>` : '')
      : `<p class="cubepacks bad">${esc(`Too few cards for ${m.full.seats} players: ${m.pool} cards, ${m.full.packs} packs of ${m.full.packSize}`)}</p>`;
  const row = (label: string, controlHtml: string, hintHtml = ''): string => settingRow({ label, controlHtml, hintHtml });
  const start = seg('Start', 'start', [['host', 'When I press Start'], ['time', 'At a set time']], f.start)
    + (f.start === 'time' ? `<div class="cubewhen">${segmented({ ariaLabel: 'Day', size: 'sm', className: 'cubedays',
      options: v.days.map(d => ({ label: d.label, value: String(d.offset), on: d.on, dataBtn: 'cube-f-day', attrs: { 'data-d': String(d.offset) } })) })}
      <span class="cubestep" role="group" aria-label="Time">${[-60, -15].map(d => button({ label: d === -60 ? '−1h' : '−15m', size: 'sm', dataBtn: 'cube-f-time',
        attrs: { 'data-d': String(d) } })).join('')}<b class="cubestepval">${esc(fmt(f.startAt, { hour: '2-digit', minute: '2-digit' }, v.tz))}</b>${[15, 60].map(d => button({
        label: d === 60 ? '+1h' : '+15m', size: 'sm', dataBtn: 'cube-f-time', attrs: { 'data-d': String(d) } })).join('')}</span></div>` : '');
  const sealed = f.format === 'sealed';
  const cardsHint = f.source === 'list' ? 'At most 2 copies of a card.'
    : sealed ? 'Every deck card of the chosen elements.' : 'Every deck card of the chosen elements, one copy each.';
  // sealed: no bots and no packs, the pools' own numbers instead
  const sm = m.sealedFull;
  const sealedMathHtml = !m.pool ? '<p class="cubepacks bad">No cards yet.</p>'
    : f.sealedSame || sm.ok ? `<p class="cubepacks${sm.ok ? '' : ' bad'}">${esc(sm.ok ? sealedLine(sm, f.sealedSame) : sealedShort(sm, f.sealedSame))}${
        !f.sealedSame && sm.ok ? ' <span class="dim">(a full table)</span>' : ''}</p>`
      : `<p class="cubepacks bad">${esc(sealedShort(sm, false))}</p>`
        + `<p class="cubepacks dim">${esc(`Enough for ${Math.floor(sm.have / sm.cards)} player${Math.floor(sm.have / sm.cards) === 1 ? '' : 's'}: lower the most players, pick Two of each, or open fewer cards.`)}</p>`;
  const drafting = `${row('Bots', toggle({ label: f.fillBots ? 'Bots fill empty seats' : 'No bots', on: f.fillBots, dataBtn: 'cube-f-bots' }),
      'Bots only draft. The tournament is people only.')}
    ${row('Packs', autoNumber('packs', 'packs', f.packs, 3, 1, PACKS_MAX))}
    ${row('Pack size', autoNumber('packSize', 'cards a pack', f.packSize, packMath(m.pool, shown.seats, f.packs, null).packSize, PACK_MIN, 20))}
    <div class="cubemath">${math}</div>`;
  const sealing = `${row('Pool size', stepper('sealedCards', `${f.sealedCards} cards`, f.sealedCards > SEALED_MIN, f.sealedCards < SEALED_MAX, 'cards each'),
      'How many cards each player opens.')}
    ${row('Repeats', seg('Repeats', 'sealedCopies', [['1', 'Singleton'], ['2', 'Two of each']], String(f.sealedCopies)),
      f.sealedCopies === 2 ? 'The cube holds two copies of every card.' : 'The cube holds one copy of every card.')}
    ${row('Pools', seg('Pools', 'sealedSame', [['unique', 'Each their own'], ['same', 'Everyone the same']], f.sealedSame ? 'same' : 'unique'),
      f.sealedSame ? 'Every player builds from the exact same cards.' : 'Pools are dealt from the cube without replacement, so no two share a copy.')}
    <div class="cubemath">${sealedMathHtml}</div>`;
  const turns = isTableFormat(f.format) ? f.format : null;
  const [pLo, pHi] = turns ? TABLE_PLAYERS[turns] : [PLAYERS_MIN, PLAYERS_MAX];
  const players = pLo === pHi ? `<b class="cubestepval">${pLo}</b>`
    : `<span class="cuberange">${stepper('minPlayers', String(f.minPlayers), f.minPlayers > pLo, f.minPlayers < f.maxPlayers, 'fewest players')}
      <span class="dim">to</span>${stepper('maxPlayers', String(f.maxPlayers), f.maxPlayers > f.minPlayers, f.maxPlayers < pHi, 'most players')}</span>`;
  const sections = turns ? turnFormHtml(f, turns, m) : sealed ? sealing : drafting;
  return `<div class="cubeform">
    ${row('Name', `<input id="cube-f-name" class="cubeinput" maxlength="40" aria-label="the event's name" value="${esc(f.name)}">`)}
    ${row('Format', seg('Format', 'format', FORMAT_OPTIONS, f.format), esc(FORMAT_HINTS[f.format]))}
    ${row('Cards', seg('Cards', 'source', [['elements', 'Elements'], ['list', 'Paste a list']], f.source) + cards, cardsHint)}
    ${row('Players', players, turns ? 'More players join the event; this is the most a table holds.' : '')}
    ${sections}
    ${turns ? row('Tournament', '<span>Round robin</span>', 'Everyone plays everyone once, at any time.')
      : row('Tournament', seg('Tournament', 'tournament', [['swiss', 'Swiss'], ['roundrobin', 'Round robin'], ['exhibition', 'Exhibition']], f.tournament)
      + (f.tournament === 'swiss' ? stepper('swissRounds', `${f.swissRounds} rounds`, f.swissRounds > 1, f.swissRounds < ROUNDS_MAX, 'rounds') : ''),
      f.tournament === 'swiss' ? 'Players with the same record meet.' : f.tournament === 'roundrobin' ? 'Everyone plays everyone once, at any time.'
        : 'Play whoever is free and new to you, as often as you like.')}
    ${row('Rules', seg('Rules', 'rules', [['casual', 'Casual'], ['competitive', 'Competitive']], f.rules))}
    ${row('Best of', seg('Best of', 'bestOf', [['1', '1 game'], ['3', '3 games']], String(f.bestOf)))}
    ${row('Start', start, f.start === 'time' ? esc(v.startText) : sealed ? 'You open the pools from the event page.' : 'You start the draft from the event page.')}
  </div>`;
}

/** the form's Format choices: the pod draft, sealed, and the four turn drafts */
const FORMAT_OPTIONS: [string, string][] = [
  ['draft', 'Draft'], ['sealed', 'Sealed'], ['winston', 'Winston'], ['winchester', 'Winchester'], ['housman', 'Housman'], ['grid', 'Grid'],
];
const TURN_CLOCKS: [string, string][] = [['0', 'Off'], ['30', '30 s'], ['60', '1 min'], ['120', '2 min']];

/** a turn draft's own numbers (§15): its steppers, the turn clock, and whether the cube deals it */
function turnFormHtml(f: CubeForm, format: TableFormat, m: NonNullable<CubePageView['formMath']>): string {
  const row = (label: string, controlHtml: string, hintHtml = ''): string => settingRow({ label, controlHtml, hintHtml });
  const t = f.table;
  const num = (k: keyof TableConfig, label: string, text: string): string => {
    const [lo, hi] = TABLE_LIMITS[k];
    return stepper(`table.${k}`, text, t[k] > lo, t[k] < hi, label);
  };
  const rows: string[] = [];
  if (format === 'grid') rows.push(row('Grids', num('grids', 'grids', `${t.grids} grids`), 'Nine cards each; the leftovers are discarded.'));
  if (format === 'winston' || format === 'winchester') {
    rows.push(row('Cards each', num('perPlayer', 'cards each', `${t.perPlayer} cards`), 'The stack holds this many for every player.'));
  }
  if (format === 'winchester') rows.push(row('Piles', num('piles', 'piles', `${t.piles} piles`)));
  if (format === 'housman') {
    rows.push(row('Rounds', num('rounds', 'rounds', `${t.rounds} rounds`)));
    rows.push(row('Hand', num('hand', 'cards in hand', `${t.hand} cards`), 'Each round your hand is what you keep.'));
    rows.push(row('Face up', num('faceUp', 'face-up cards', `${t.faceUp} cards`)));
    rows.push(row('Exchanges', num('exchanges', 'exchanges a round', `${t.exchanges} each`), 'Swaps each player makes a round.'));
  }
  rows.push(row('Turn clock', seg('Turn clock', 'turnSec', TURN_CLOCKS, String(t.turnSec)),
    t.turnSec > 0 ? 'When it runs out, the best card by its win rate is taken for you.' : 'No clock: the host can call the event off if someone leaves.'));
  const full = m.tableFull, least = m.tableLeast;
  const math = !m.pool ? '<p class="cubepacks bad">No cards yet.</p>'
    : full ? `<p class="cubepacks${full.ok ? '' : ' bad'}">${esc(tableMathLine(full))}</p>`
      + (least && least.seats !== full.seats ? `<p class="cubepacks dim">${esc(tableMathLine(least))}</p>` : '') : '';
  return `${rows.join('')}<div class="cubemath">${math}</div>`;
}

/** why the form cannot be sent, or '' (`fullOk`: the packs, or sealed's pools, deal at a full table) */
export function formProblem(f: CubeForm, pool: number, fullOk: boolean): string {
  if (f.source === 'elements' && !f.elements.length) return 'Pick at least one element';
  if (!pool) return f.source === 'list' ? 'Paste a list first' : 'No cards in those elements';
  if (!fullOk) {
    return f.format === 'sealed' && f.sealedSame ? 'Too few cards for one pool'
      : isTableFormat(f.format) ? `${FORMAT_WORDS[f.format]} cannot be dealt for a full table` : 'Too few cards for a full table';
  }
  return '';
}

function formFooterHtml(v: CubePageView, f: CubeForm, kind: 'new' | 'edit'): string {
  const m = v.formMath!;
  const why = formProblem(f, m.pool, m.tableFull ? m.tableFull.ok : f.format === 'sealed' ? m.sealedFull.ok : m.full.ok);
  return `${button({ label: kind === 'new' ? 'Create event' : 'Save', variant: 'primary', dataBtn: kind === 'new' ? 'cube-create' : 'cube-save',
    disabled: !!why || v.busy, title: why || undefined })}${button({ label: 'Cancel', dataBtn: 'cube-sheet-close' })}
    ${why ? `<span class="cubewhy">${esc(why)}</span>` : ''}
    ${v.msg ? statusMessage({ tone: v.msgTone, text: v.msg, className: 'cubemsg' }) : ''}`;
}

// ── the home card and the Join sheet (docs/25 §10) ────────────────────

/** The Join sheet's "Your cube events" rows, each with its Open; '' when none. Pure. */
export function cubeJoinRowsHtml(rows: readonly CubeMine[]): string {
  if (!rows.length) return '';
  return `<div class="cubejoinrows">${rows.map(r => `<div class="cubejoinrow">
    <span><b>${esc(r.name)}</b> <span class="dim">· ${esc(r.code)} · ${esc(mineLine(r))}</span></span>
    ${button({ label: r.myMatch && r.myMatch.status !== 'done' ? 'Play' : 'Open', variant: r.myMatch && r.myMatch.status !== 'done' ? 'primary' : 'secondary',
      size: 'sm', dataBtn: 'cube-open', attrs: { 'data-code': r.code } })}
  </div>`).join('')}</div>`;
}

// ── painting ──────────────────────────────────────────────────────────

/** what the page's wiring may write back to ui/cube.ts */
export interface CubeHooks {
  /** a form box changed (the name, the pasted list) */
  typed(id: 'name' | 'list', value: string): void;
  /** the list box changed: repaint the numbers */
  repaint(): void;
}

const TYPED = ['cube-f-name', 'cube-f-list'] as const;

/** Put the page on screen, the typing boxes' caret where it was. */
export function paintCube(app: HTMLElement, v: CubePageView, hooks: CubeHooks): void {
  const caret = caretIn(TYPED);
  paintFrame(app, cubeHtml(v));
  restoreCaret(caret);
  const name = document.getElementById('cube-f-name') as HTMLInputElement | null;
  name?.addEventListener?.('input', () => hooks.typed('name', name.value));
  const list = document.getElementById('cube-f-list') as HTMLTextAreaElement | null;
  // the pack line follows the list as it is typed or pasted (the caret is carried over the repaint)
  list?.addEventListener?.('input', () => { hooks.typed('list', list.value); hooks.repaint(); });
}
