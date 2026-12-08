/* THE READY-UP ROOM (spec client/docs/27-multiplayer.md §15; the owner's
 * approved canvas, 2026-11-29). Every casual room made from the home page
 * opens here: the players sit around a table, the host sets the room on the
 * right, each player makes their own choice under it and readies; the host
 * starts.
 *
 *   ┌ the table ──────────────────────────────┬ Settings, as chips (the    ┐
 *   │        (seat)        ← next clockwise    │   host's Change opens them)│
 *   │ (seat)  ( table )  (+ Invite)            ├ Your element / top 3 /     │
 *   │         ( code / format, elements )      │   deck                     │
 *   │        (you, always at the bottom)       ├ [ Ready ] or [ Start ] n/m │
 *   └──────────────────────────────────────────┴────────────────────────────┘
 *
 * You sit at the bottom and the next seat clockwise is on your left, as on the
 * board. Each player is ringed in their seat's colour, the one the board gives
 * them. Few words: labels, names, and the one button.
 */
import { ALL_ELEMENTS } from '../../engine/src/apply.ts';
import type { TableConfig, TableFormat, TurnDraftView } from '../../server/cube-types.ts';
import { inCardSet, type CardSet } from '../../shared/protocol.ts';
import { button, icon, segmented, statusMessage } from '../components/index.ts';
import { ICON_BASE } from '../assets.ts';
import { esc } from '../util.ts';
import { frameHtml, type FrameChrome } from './frame.ts';

/** where a room's decks come from (server/pregame.ts RoomFormat, docs/27 §17) */
export type RoomFormat = 'live' | 'prebuilt' | 'sealed' | TableFormat;
/** the stage of a pool format's room after its start */
export type RoomStage = 'lobby' | 'drafting' | 'building';

/** the room as the server sends it (server/pregame.ts PregameView) */
export interface RoomWire {
  pregame: true;
  code: string;
  settings: {
    mode: 'draft' | 'constructed'; rules: 'casual' | 'competitive'; clock: number | null;
    method: 'pick' | 'rank' | 'host' | 'random' | 'new'; bestOf: 1 | 3; hostEls: string[];
    /** absent from a server before the formats: the live draft, or a deck brought */
    format?: RoomFormat; table?: TableConfig; sealedCards?: number; buildMin?: number; poolColors?: number;
    /** the sets the elements come from (absent from an older server: all) */
    cardSet?: CardSet;
  };
  /** absent: the lobby */
  stage?: RoomStage;
  turn?: TurnDraftView | null;
  pool?: string[] | null;
  built?: string[] | null;
  buildUntil?: number | null;
  now?: number;
  custom: boolean;
  capacity: number;
  elements: number;
  players: { name: string; fav: string | null; ready: boolean; you: boolean; host: boolean; signedIn: boolean; done: boolean }[];
  mine: { choice: { pick?: string; top?: string[] }; deckId: string | null; deckName: string | null };
  /** this browser's seat key; signed out (`named`), the name it asked for may be changed here */
  key?: string;
  named: boolean;
  asked?: string;
  host: boolean;
  blocked: string | null;
}

export interface RoomDeck { key: string; name: string; author: string }

export interface RoomView {
  room: RoomWire;
  chrome: FrameChrome;
  /** the friends' rows (ui/inbox.ts), or '' signed out */
  friendsHtml: string;
  signedIn: boolean;
  inviteOpen: boolean;
  /** the seat whose host menu is open */
  menuFor: number | null;
  /** the host's full settings are open over the table (Change) */
  settingsOpen?: boolean;
  /** constructed: the decks this player may bring, or null while they load */
  decks: RoomDeck[] | null;
  /** the key of the deck this player has in */
  deckKey: string | null;
  error: string;
}

const METHODS: { value: RoomWire['settings']['method']; label: string; chip: string }[] = [
  { value: 'pick', label: 'One each', chip: 'One element each' },
  { value: 'rank', label: 'Ranked vote', chip: 'Ranked vote, top 3' },
  { value: 'host', label: 'Host picks', chip: 'Host picks' },
  { value: 'random', label: 'Random', chip: 'Random elements' },
  { value: 'new', label: 'Something new', chip: 'Something new' },
];
const CLOCKS: { ms: number | null; label: string }[] = [
  { ms: null, label: 'Off' }, { ms: 45 * 60_000, label: '45m' }, { ms: 60 * 60_000, label: '60m' },
];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/* the formats (docs/27 §17): where the decks come from, and each one's numbers as the host may set them */
export const formatOf = (s: RoomWire['settings']): RoomFormat => s.format ?? (s.mode === 'draft' ? 'live' : 'prebuilt');
export const isPooled = (f: RoomFormat): boolean => f !== 'live' && f !== 'prebuilt';
/** the room's elements are chosen: the live draft's, or the cube a pool is made from */
export const choosesElements = (s: RoomWire['settings']): boolean => formatOf(s) !== 'prebuilt';
export const FORMAT_LABELS: Record<RoomFormat, string> = {
  live: 'Live', winston: 'Winston', winchester: 'Winchester', housman: 'Housman', grid: 'Grid', prebuilt: 'Prebuilt', sealed: 'Sealed',
};
const DRAFT_FORMATS: RoomFormat[] = ['live', 'winston', 'winchester', 'housman', 'grid'];
/** each format, on hover */
const FORMAT_TIPS: Record<RoomFormat, string> = {
  live: 'Draft as you play: the game deals the packs.',
  winston: 'Two players draft a cube of the chosen colors: look at three face-down piles in turn and take one, or add a card and look at the next. Then build and play.',
  winchester: 'Two to four players draft a cube of the chosen colors: take one of the face-up piles, then every pile gets another card. Then build and play.',
  housman: 'Two to four players draft a cube of the chosen colors: swap cards from your hand with the face-up ones; your hand is your pick. Then build and play.',
  grid: 'Two or three players draft a cube of the chosen colors: take a row or a column of a 3×3 grid. Then build and play.',
  prebuilt: 'Bring a deck you built.',
  sealed: 'Everyone opens a pool from a cube of the chosen colors, builds a deck from it, then you play.',
};
const CONSTRUCTED_FORMATS: RoomFormat[] = ['prebuilt', 'sealed'];
const DEFAULT_TABLE: TableConfig = { grids: 18, perPlayer: 45, piles: 4, rounds: 9, hand: 5, faceUp: 9, exchanges: 3, turnSec: 60 };
/** a pool format's settings: label, key (server/pregame.ts setSetting), the choices offered, the words for one */
interface NumberRow {
  label: string; key: string; values: number[]; word: (n: number) => string; get: (s: RoomWire['settings']) => number;
  /** the setting as a guest's chip: "18 grids" */
  chip: (n: number) => string;
}
const tableOf = (s: RoomWire['settings']): TableConfig => ({ ...DEFAULT_TABLE, ...s.table });
const T = (k: keyof TableConfig, label: string, values: number[], word: (n: number) => string, chip: (n: number) => string): NumberRow =>
  ({ label, key: `table.${k}`, values, word, chip, get: s => tableOf(s)[k] });
const clockWord = (n: number): string => (n === 0 ? 'Off' : n < 60 ? `${n}s` : `${n / 60}m`);
const TURN_CLOCK = T('turnSec', 'Turn clock', [0, 30, 60, 120], clockWord, n => (n === 0 ? 'No turn clock' : `${clockWord(n)} turns`));
const BUILD: NumberRow = { label: 'Build time', key: 'buildMin', values: [5, 10, 15, 20], word: n => `${n}m`, chip: n => `${n}m to build`,
  get: s => s.buildMin ?? 10 };
/** how many elements a pool's cube is made of (the element choice below fills them) */
const COLORS: NumberRow = { label: 'Colors', key: 'poolColors', values: [2, 3, 4, 5], word: String, chip: n => `${n} colors`,
  get: s => s.poolColors ?? 3 };
export const FORMAT_NUMBERS: Record<RoomFormat, NumberRow[]> = {
  live: [], prebuilt: [],
  grid: [COLORS, T('grids', 'Grids', [12, 15, 18, 21, 24], String, n => `${n} grids`), TURN_CLOCK, BUILD],
  winston: [COLORS, T('perPlayer', 'Cards each', [30, 40, 45, 60], String, n => `${n} cards each`), TURN_CLOCK, BUILD],
  winchester: [COLORS, T('perPlayer', 'Cards each', [30, 40, 45, 60], String, n => `${n} cards each`),
    T('piles', 'Piles', [3, 4, 5, 6], String, n => `${n} piles`), TURN_CLOCK, BUILD],
  housman: [COLORS, T('rounds', 'Rounds', [6, 9, 12], String, n => `${n} rounds`),
    T('exchanges', 'Exchanges', [2, 3, 4], String, n => `${n} exchanges`), TURN_CLOCK, BUILD],
  sealed: [COLORS, { label: 'Pool size', key: 'sealedCards', values: [45, 60, 75, 90], word: String, chip: n => `${n}-card pools`,
    get: s => s.sealedCards ?? 60 }, BUILD],
};
/** a guest's chips for the format: ["Grid", "18 grids", "1m turns", "10m to build"] */
export function formatChips(s: RoomWire['settings']): string[] {
  const f = formatOf(s);
  return [FORMAT_LABELS[f], ...FORMAT_NUMBERS[f].map(r => r.chip(r.get(s)))];
}
const elImg = (el: string): string => `<img src="${ICON_BASE}${esc(el)}.webp" alt="">`;

/** the seats around the table: you at the bottom, then clockwise, then an open seat if there is room */
export function seatSpots(r: RoomWire): { seat: number | null; x: number; y: number }[] {
  const n = r.players.length;
  const me = Math.max(0, r.players.findIndex(p => p.you));
  const order: (number | null)[] = Array.from({ length: n }, (_, k) => (me + k) % n);
  if (n < r.capacity) order.push(null);
  return order.map((seat, i) => {
    const a = (90 + (i * 360) / order.length) * Math.PI / 180;
    return { seat, x: 50 + 36 * Math.cos(a), y: 50 + 34 * Math.sin(a) };
  });
}

function seatHtml(v: RoomView, seat: number, x: number, y: number): string {
  const r = v.room;
  const p = r.players[seat]!;
  const manage = r.host && !p.you;
  const avatar = p.fav ? elImg(p.fav) : `<span>${esc(p.name.charAt(0).toUpperCase())}</span>`;
  const menu = manage && v.menuFor === seat
    ? `<div class="rmmenu" role="menu">
        <button role="menuitem" data-btn="room-makehost" data-seat="${seat}">Make host</button>
        <button role="menuitem" class="danger" data-btn="room-remove" data-seat="${seat}">Remove</button>
      </div>` : '';
  return `<div class="rmseat rmseat--p${seat % 4}${p.you ? ' you' : ''}" data-seat="${seat}"${r.host ? ' data-drag="1"' : ''}
      style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%">
    ${manage ? `<button class="rmseatmore" data-btn="room-menu" data-seat="${seat}" aria-label="Seat options" aria-expanded="${v.menuFor === seat}">${icon('more')}</button>` : ''}
    <span class="rmcrown">${p.host ? icon('crown', { title: 'Host' }) : ''}</span>
    <span class="rmav">${avatar}${p.ready && !p.host ? `<span class="rmready" role="img" aria-label="Ready">${icon('check')}</span>` : ''}</span>
    ${p.you && r.named
    ? `<input id="tname" class="rmname rmnamein" maxlength="24" value="${esc(r.asked ?? p.name)}" aria-label="Your name" autocomplete="off">`
    : `<span class="rmname">${esc(p.name)}</span>`}
    <span class="rmsub">${p.you ? 'you' : ''}</span>
    ${menu}
  </div>`;
}

function openSeatHtml(x: number, y: number): string {
  return `<button class="rmseat rmopen" data-btn="room-invite" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%">
    <span class="rmav">${icon('plus')}</span><span class="rmname">Invite</span></button>`;
}

function tableCentreHtml(r: RoomWire): string {
  const n = r.players.length;
  if (n < 2) {
    return `<span class="rmcode">${esc(r.code)}</span>
      ${button({ variant: 'primary', labelHtml: `${icon('copy')} Copy link`, dataBtn: 'room-copy' })}`;
  }
  const s = r.settings;
  const done = r.players.filter(p => p.done).length;
  const slots = Array.from({ length: r.elements }, (_, i) => {
    if (!choosesElements(s)) return '';
    if (s.method === 'host' && s.hostEls[i]) return `<span class="rmslot shown">${elImg(s.hostEls[i]!)}</span>`;
    if (s.method === 'pick' && i < done) return '<span class="rmslot sealed"></span>';
    return '<span class="rmslot">?</span>';
  }).join('');
  const f = formatOf(s);
  return `<span class="rmformat">${n === 2 ? 'Duel' : 'Free-for-all'}</span>
    <span class="rmcount">${n} players${isPooled(f) ? ` · ${esc(FORMAT_LABELS[f])}` : ''}</span>
    ${slots ? `<span class="rmslots" aria-label="Elements in play">${slots}</span>` : ''}`;
}

function inviteHtml(v: RoomView): string {
  if (!v.inviteOpen) return '';
  const code = `<div class="rminvitefoot"><span class="rmcode small">${esc(v.room.code)}</span>
    ${button({ labelHtml: `${icon('copy')} Copy link`, dataBtn: 'room-copy' })}</div>`;
  const body = v.signedIn
    ? `<div id="roomfriends" class="rmfriends" data-scroll="room-friends">${v.friendsHtml}</div>`
    : button({ variant: 'link', label: 'Sign in to invite friends', dataBtn: 'acct-open-auth' });
  return `<div class="rminvite" role="dialog" aria-label="Invite">
    <div class="rminvitehead"><h2>Invite</h2>
      ${button({ variant: 'icon', title: 'Close', labelHtml: icon('close'), dataBtn: 'room-invite-close' })}</div>
    ${body}${code}</div>`;
}

/** the room's settings as one line of chips: what a guest sees, and the host before Change */
function settingChips(r: RoomWire): string[] {
  const s = r.settings, n = r.players.length;
  const draft = s.mode === 'draft';
  const pooled = isPooled(formatOf(s)), els = choosesElements(s);
  return [
    draft ? 'Draft' : 'Constructed', ...(pooled ? formatChips(s) : []), cap(s.rules),
    ...(n <= 2 ? [s.clock ? `${Math.round(s.clock / 60_000)}m clock` : 'No clock'] : []),
    ...(els ? [METHODS.find(m => m.value === s.method)!.chip] : []),
    ...(els && s.cardSet === 'base' ? ['Base game'] : []),
    ...(!draft && !pooled && n <= 2 ? [`Best of ${s.bestOf}`] : []),
    ...(r.custom ? ['Custom rules'] : []),
  ];
}

/* the home's Play card has already set the room, so the side column shows the settings as chips;
   the host's Change opens the full rows over the table, and the column never needs to scroll */
function settingsHtml(v: RoomView): string {
  const r = v.room;
  const host = r.players.find(p => p.host);
  const chips = `<div class="rmchips">${settingChips(r).map(c => `<span class="rmchip">${esc(c)}</span>`).join('')}</div>`;
  const side = r.host
    ? button({ variant: 'link', label: 'Change', dataBtn: 'room-settings', attrs: { 'aria-expanded': String(!!v.settingsOpen) } })
    : host ? `<span class="rmhost">${icon('crown', { title: 'Host' })}${esc(host.name)}</span>` : '';
  return `<div class="rmhead"><h2>Settings</h2>${side}</div>${chips}`;
}

/** the host's settings, every one the room may change, in a dialog over the table */
function settingsDialogHtml(v: RoomView): string {
  const r = v.room, s = r.settings, n = r.players.length;
  if (!r.host || !v.settingsOpen) return '';
  const draft = s.mode === 'draft';
  const f = formatOf(s), pooled = isPooled(f);
  const els = choosesElements(s);
  // a wrapped row's options sit in one line when they are short enough (--cols), else three a line
  const cols = (opts: { label: string }[]): number => (opts.every(o => o.label.length <= 10) ? Math.min(5, opts.length) : 3);
  const row = (label: string, key: string, opts: { value: string; label: string; on: boolean; title?: string }[], wrap = false): string =>
    `<div class="rmrow${wrap ? ' wrap' : ''}"${wrap ? ` style="--cols:${cols(opts)}"` : ''}><span class="rmlabel">${label}</span>${segmented({
      ariaLabel: label, full: true,
      options: opts.map(o => ({ ...o, dataBtn: 'room-set', attrs: { 'data-key': key } })),
    })}</div>`;
  return `<div class="rmsetdlg" role="dialog" aria-label="Room settings" data-scroll="room-settings">
    <div class="rminvitehead"><h2>Room settings</h2>
      ${button({ variant: 'icon', title: 'Close', labelHtml: icon('close'), dataBtn: 'room-settings-close' })}</div>
    ${row('Game', 'mode', [{ value: 'draft', label: 'Draft', on: draft }, { value: 'constructed', label: 'Constructed', on: !draft }])}
    ${row('Format', 'format', (draft ? DRAFT_FORMATS : CONSTRUCTED_FORMATS).map(x => ({ value: x, label: FORMAT_LABELS[x], on: x === f, title: FORMAT_TIPS[x] })), draft)}
    ${FORMAT_NUMBERS[f].map(nr => row(nr.label, nr.key, nr.values.map(x => ({ value: String(x), label: nr.word(x), on: nr.get(s) === x })))).join('')}
    ${row('Rules', 'rules', [{ value: 'casual', label: 'Casual', on: s.rules === 'casual' }, { value: 'competitive', label: 'Competitive', on: s.rules === 'competitive' }])}
    ${n <= 2 ? row('Clock', 'clock', CLOCKS.map(c => ({ value: String(c.ms ?? 0), label: c.label, on: c.ms === s.clock }))) : ''}
    ${els ? row('Sets', 'cardSet', [{ value: 'all', label: 'With Light & Dark', on: s.cardSet !== 'base' },
    { value: 'base', label: 'Base game', on: s.cardSet === 'base', title: 'only the base game\'s five elements: no Light or Dark' }]) : ''}
    ${els ? row('Elements', 'method', METHODS.map(m => ({ value: m.value, label: m.label, on: m.value === s.method })), true) : ''}
    ${!draft && !pooled && n <= 2 ? row('Best of', 'bestOf', [1, 3].map(b => ({ value: String(b), label: String(b), on: s.bestOf === b }))) : ''}
    ${r.custom ? '<div class="rmrow"><span class="rmlabel">Cards</span><span class="rmvalue">Custom rules</span></div>' : ''}
    <div class="rmsetfoot">${button({ variant: 'primary', label: 'Done', dataBtn: 'room-settings-close' })}</div>
  </div>`;
}

function choiceHtml(v: RoomView): string {
  const r = v.room, s = r.settings;
  const me = r.players.find(p => p.you);
  const locked = !!me && me.ready && !r.host;
  if (formatOf(s) === 'prebuilt') {
    const list = v.decks === null ? '<p class="rmdim">…</p>'
      : !v.decks.length ? '<p class="rmdim">No decks yet</p>'
        : v.decks.map(d => `<button class="rmdeck${d.key === v.deckKey ? ' on' : ''}" data-btn="room-deck" data-deck="${esc(d.key)}"
            aria-pressed="${d.key === v.deckKey}"${locked ? ' disabled' : ''}><span class="rmdeckname">${esc(d.name)}</span>
            ${d.author && d.author !== 'you' ? `<span class="rmdim">${esc(d.author)}</span>` : ''}</button>`).join('');
    return `<div class="rmhead"><h2>Your deck</h2></div><div class="rmdecks" data-scroll="room-decks">${list}</div>`;
  }
  const hostMode = s.method === 'host';
  if (s.method === 'random' || s.method === 'new') {
    return `<div class="rmhead"><h2>Elements</h2></div>
      <p class="rmdrawn">${s.method === 'new' ? 'Ones this table has not played lately' : 'Drawn at random'}</p>`;
  }
  const top = v.room.mine.choice.top ?? [];
  const shown = hostMode && !r.host ? ALL_ELEMENTS.filter(e => s.hostEls.includes(e)) : ALL_ELEMENTS.filter(e => inCardSet(s.cardSet, e));
  const tiles = shown.map(el => {
    const rank = top.indexOf(el);
    const on = s.method === 'pick' ? v.room.mine.choice.pick === el : hostMode ? s.hostEls.includes(el) : rank >= 0;
    const off = locked || (hostMode && !r.host);
    return `<button class="rmel${on ? ' on' : ''}" data-btn="room-el" data-el="${el}" aria-pressed="${on}"${off ? ' disabled' : ''}>
      ${elImg(el)}<span>${cap(el)}</span>${s.method === 'rank' && rank >= 0 ? `<span class="rmrank">${rank + 1}</span>` : ''}</button>`;
  }).join('');
  const title = s.method === 'pick' ? 'Your element' : s.method === 'rank' ? 'Your top 3'
    : r.host ? `Pick ${r.elements}` : 'Elements';
  const clear = s.method === 'rank' && top.length && !locked
    ? button({ variant: 'link', label: 'Clear', dataBtn: 'room-clear' }) : '';
  return `<div class="rmhead"><h2>${title}</h2>${clear}</div><div class="rmels">${tiles}</div>`;
}

function actionHtml(v: RoomView): string {
  const r = v.room;
  const me = r.players.find(p => p.you);
  const ready = r.players.filter(p => p.ready).length;
  if (r.host) {
    const count = r.players.length > 1 && r.blocked ? `<span class="rmtally">${ready} / ${r.players.length}</span>` : '';
    return `<div class="rmaction">${button({ variant: 'primary', label: 'Start', dataBtn: 'tstart', disabled: !!r.blocked, className: 'rmgo' })}${count}</div>`;
  }
  if (me?.ready) {
    return `<div class="rmaction">${button({ labelHtml: `${icon('check')} Ready`, dataBtn: 'tready', className: 'rmgo rmisready', attrs: { 'data-on': '0' } })}</div>`;
  }
  return `<div class="rmaction">${button({ variant: 'primary', label: 'Ready', dataBtn: 'tready', disabled: !me?.done, className: 'rmgo', attrs: { 'data-on': '1' } })}</div>`;
}

/** the reasons a host would not guess from the screen: the rest show as the tally */
const sayBlocked = (b: string | null): string =>
  b && /signed in|two-player|expired/.test(b) ? cap(b) : '';

/** spec 27: free-for-all is in beta, and a room of three or more is about to be one */
export const BETA_WARNING = 'Multiplayer is still in beta! You are likely to come across bugs and issues. '
  + 'Your feedback would be greatly appreciated! If you find something wrong, report it with the 📝 icon in the sidebar!';

/** a pool format after its start, on the room page (Back from the draft or the build): where it is,
 *  who is done, and the way back to it */
function stageHtml(v: RoomView): string {
  const r = v.room;
  const building = r.stage === 'building';
  const who = r.players.map(p => `<li class="rmstageline">${esc(p.you ? 'You' : p.name)}<span class="rmdim">${
    building ? (p.done ? 'deck in' : 'building') : (r.turn?.seats.find(x => x.active && x.name === p.name) ? 'choosing' : '')}</span></li>`).join('');
  return `<div class="rmhead"><h2>${building ? 'Building decks' : 'The draft is on'}</h2></div>
    <p class="rmdim">${building ? 'Build a deck from your pool. The game starts when every deck is in, or when the time runs out.'
      : 'Your turns keep their clock while you are here.'}</p>
    <ul class="rmstage">${who}</ul>
    <div class="rmaction">${button({ variant: 'primary', label: building ? 'Back to your deck' : 'Back to the draft', dataBtn: 'room-stage-show', className: 'rmgo' })}</div>`;
}

export function roomHtml(v: RoomView): string {
  const r = v.room;
  if (r.stage && r.stage !== 'lobby') {
    return frameHtml({
      page: 'roompage', title: `Room ${r.code}`, fill: true,
      titleHtml: `Room <span class="roomcode">${esc(r.code)}</span>`,
      back: { dataBtn: 'gohome', label: 'Leave' }, chrome: v.chrome,
      mainHtml: `<div class="rmwrap"><div class="rmroom rmstaged"><section class="rmside" aria-label="The room">
        <div class="rmpanel">${stageHtml(v)}</div>${v.error ? statusMessage({ tag: 'p', tone: 'error', className: 'rmnote', text: v.error }) : ''}</section></div></div>`,
    });
  }
  const beta = r.players.length > 2
    ? statusMessage({ tone: 'warn', boxed: true, className: 'rmbeta', text: BETA_WARNING }) : '';
  const seats = seatSpots(r).map(s => (s.seat === null ? openSeatHtml(s.x, s.y) : seatHtml(v, s.seat, s.x, s.y))).join('');
  const note = sayBlocked(r.host ? r.blocked : null) || v.error;
  const main = `<div class="rmwrap">${beta}<div class="rmroom">
    <section class="rmtable" aria-label="Seats">
      <div class="rmfelt">${tableCentreHtml(r)}</div>
      ${seats}
      ${r.host && r.players.length > 2 ? `<div class="rmtools">${button({ variant: 'ghost', labelHtml: `${icon('shuffle')} Shuffle seats`, dataBtn: 'room-shuffle' })}</div>` : ''}
      ${inviteHtml(v)}
      ${settingsDialogHtml(v)}
    </section>
    <section class="rmside" aria-label="Your setup" data-scroll="room-side">
      <div class="rmpanel rmsettings">${settingsHtml(v)}</div>
      <div class="rmpanel rmchoice${formatOf(r.settings) === 'prebuilt' ? '' : ' rmchoice--els'}">${choiceHtml(v)}</div>
      ${note ? statusMessage({ tag: 'p', tone: 'error', className: 'rmnote', text: note }) : ''}
      ${actionHtml(v)}
    </section>
  </div></div>`;
  return frameHtml({
    page: 'roompage', title: `Room ${r.code}`, fill: true,
    titleHtml: `Room <span class="roomcode">${esc(r.code)}</span>`,
    back: { dataBtn: 'gohome', label: 'Leave' },
    chrome: v.chrome,
    centerHtml: r.players.length > 1 ? button({ labelHtml: `${icon('copy')} Copy link`, dataBtn: 'room-copy', size: 'sm' }) : '',
    mainHtml: main,
  });
}
