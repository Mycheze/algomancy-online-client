/* THE TURN DRAFTS' PICK SCREEN — Winston, Winchester, Housman and Grid (docs/25 §15).
 *
 * The same screen as a pod draft's (pages/cubedraft.ts): the builder with the deck table below and
 * a band above it — here the band is the shared layout the players take turns at, not a pack.
 *
 *   grid        the 3×3 grid, a "Take row" button beside each row and a "Take column" under each column
 *   winchester  the face-up piles side by side, each fanned so every card's name shows
 *   winston     the stack and the three face-down piles; on my turn, the cards of the pile I look at
 *   housman     the face-up cards, and my hand under them
 *
 * A tap chooses (a line, a pile; housman: a hand card and a face-up card) and Confirm (or a second
 * tap on the same line or pile) makes the move. Winston's two moves are its two buttons. Hold, or
 * press the wheel, on any card to read it (`data-zoom`). Every button is a `cd-t-` name, which
 * ui/cubedraft.ts takes.
 *
 * Pure (pages/README.md): turnPageView gathers, the …Html functions draw.
 */
import type { CubeView, TableFormat, TurnDraftView, TurnSeatView } from '../../server/cube-types.ts';
import { button, emptyState } from '../components/index.ts';
import { scanHtml } from '../piletable.ts';
import { readSplit } from '../splitter.ts';
import { esc } from '../util.ts';
import { builderHtml } from './builder.ts';
import { clockText, URGENT_MS, type CubeDraftTable } from './cubedraft.ts';

/** the turn drafts' own divider: their layouts are not a pack's */
export const TURN_SPLIT_KEY = 'algoCubeTurnSplit';
/** the band's first share: a grid's three rows want more of the height than one row of piles */
const FIRST_SPLIT: Record<TableFormat, number> = { grid: 0.7, winchester: 0.6, winston: 0.58, housman: 0.62 };

export const FORMAT_NAMES: Record<TableFormat, string> = { winston: 'Winston', winchester: 'Winchester', housman: 'Housman', grid: 'Grid' };

/** what I have chosen and not yet sent */
export interface TurnChoice {
  line: string | null;
  pile: number | null;
  give: string | null;
  take: string | null;
}
export const NO_CHOICE: TurnChoice = { line: null, pile: null, give: null, take: null };

export interface TurnPageView {
  event: string;
  t: TurnDraftView;
  choice: TurnChoice;
  /** my move is on its way: nothing more until the server answers */
  sent: boolean;
  /** ms left on the turn's clock, by the server's time; null = no clock */
  msLeft: number | null;
  split: number;
  /** the tiles' width, fitted to the band */
  pw: number;
  /** grid, winchester: whose open picks are shown (a seat's name), or null */
  openPicks: string | null;
}

export interface TurnLocal {
  choice: TurnChoice;
  sent: boolean;
  serverNow: number;
  openPicks: string | null;
}

/* the band's measures: the frame, the bar, the body's padding, a gap; the tiles' least and most */
const FRAME_H = 106, DIVIDER_H = 24, BAR_H = 39, PAD = 26, PAD_H = 24, GAP = 6, SCROLLBAR = 10;
const LABEL_H = 22, LINE_BTN_H = 30, LINE_BTN_W = 80, LOG_H = 22;
const TILE_MAX = 220, TILE_MIN = 64;
/** a fanned pile shows this much of each card under the top one */
export const FAN = 0.2;

/** the band's height in px for a share of a `h`-tall window */
const bandPx = (split: number, h: number): number => split * (h - FRAME_H - DIVIDER_H);

/** The tiles' width for this layout in a band `band` px tall and a window `w` wide: the largest at
 *  which the whole layout shows without scrolling. Pure. */
export function boardFit(t: TurnDraftView, w: number, band: number): number {
  const room = band - BAR_H - PAD - LOG_H;
  const width = w - PAD_H - SCROLLBAR;
  const fit = (byH: number, byW: number): number => Math.round(Math.max(TILE_MIN, Math.min(TILE_MAX, byH, byW)));
  switch (t.format) {
    case 'grid':
      return fit((room - LINE_BTN_H - 3 * GAP) / 3 * 0.72, (width - LINE_BTN_W - 3 * GAP) / 3);
    case 'housman': {
      const n = Math.max(t.faceUp?.length ?? 9, t.hand?.length ?? 5, 1);
      return fit((room - 2 * LABEL_H - GAP) / 2 * 0.72, (width - (n - 1) * GAP) / n);
    }
    case 'winchester': {
      const piles = t.piles ?? [];
      const k = Math.max(1, ...piles.map(p => p.count));
      const n = Math.max(1, piles.length);
      return fit((room - LABEL_H) / (1 + (k - 1) * FAN) * 0.72, (width - (n - 1) * 3 * GAP) / n);
    }
    case 'winston': {
      const looked = t.piles?.[t.look ?? 0]?.cards?.length ?? 0;
      const n = 4 + looked;
      return fit((room - LABEL_H) * 0.72, (width - (n + 1) * GAP) / n);
    }
  }
}

/** The view: the server's, my choice, the divider, the window. */
export function turnPageView(v: CubeView, local: TurnLocal): TurnPageView | null {
  const t = v.turn;
  if (!t) return null;
  const w = typeof innerWidth === 'number' ? innerWidth : 1200;
  const h = typeof innerHeight === 'number' ? innerHeight : 800;
  const split = readSplit(TURN_SPLIT_KEY) ?? FIRST_SPLIT[t.format];
  return {
    event: v.config.name, t, choice: local.choice, sent: local.sent,
    msLeft: t.deadline !== null ? t.deadline - local.serverNow : null,
    split, pw: boardFit(t, w, bandPx(split, h)),
    openPicks: local.openPicks,
  };
}

/** my clock is urgent: my turn, ≤ 10 s */
export const turnUrgent = (v: Pick<TurnPageView, 'msLeft' | 't'>): boolean => v.t.myTurn && v.msLeft !== null && v.msLeft <= URGENT_MS;

/** the one whose turn it is, by name ("You" for me) */
const activeName = (t: TurnDraftView): string => {
  const a = t.seats.find(s => s.active);
  return a ? (a.me ? 'You' : a.name) : '';
};

/** the table strip: each seat, its picks, the one to act lit */
export function turnSeatsHtml(t: TurnDraftView): string {
  const seat = (s: TurnSeatView): string =>
    `<li class="cdseat${s.me ? ' cdme' : ''}${s.active ? ' tdactive' : ''}"${s.active ? ' aria-current="true"' : ''}>`
    + `<span class="cdseatname">${esc(s.me ? 'You' : s.name)}</span><span class="tdcount" aria-label="${s.picks} picks">${s.picks}</span></li>`;
  return `<ol class="cdseats tdseats" aria-label="The table">${t.seats.map(seat).join('')}</ol>`;
}

/** one card, readable by a hold; `btn` makes it a choice */
function tile(name: string, cls = '', btn?: { name: string; on: boolean; disabled?: boolean }): string {
  const b = btn ? ` data-btn="${btn.name}" data-card-pick="${esc(name)}" aria-pressed="${btn.on}"${btn.disabled ? ' aria-disabled="true"' : ''}` : '';
  return `<div class="ttpooltile tdtile${cls ? ` ${cls}` : ''}${btn?.on ? ' cdreserved' : ''}" data-card="${esc(name)}" data-zoom${b}>${scanHtml(name, 'ttart')}</div>`;
}

const cellsOf = (line: string): number[] => {
  const k = Number(line[1]);
  return [0, 1, 2].map(i => (line[0] === 'r' ? k * 3 + i : i * 3 + k));
};

function gridHtml(v: TurnPageView): string {
  const t = v.t, cells = t.cells ?? [], legal = new Set(t.lines ?? []);
  const lit = new Set(v.choice.line ? cellsOf(v.choice.line) : []);
  const lineBtn = (line: string, label: string, title: string): string => button({
    label, title, size: 'sm', variant: v.choice.line === line ? 'primary' : 'secondary', dataBtn: 'cd-t-line',
    className: `tdline tdline--${line[0]}`, attrs: { 'data-line': line, 'aria-pressed': String(v.choice.line === line), 'aria-label': `Take ${title.slice(5)}` },
    disabled: !t.myTurn || v.sent || !legal.has(line),
  });
  let html = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c, name = cells[i];
      html += name ? tile(name, `tdcell${lit.has(i) ? ' tdlit' : ''}`) : '<div class="tdcell tdempty" aria-hidden="true"></div>';
    }
    html += lineBtn(`r${r}`, '← Take', `take the ${['top', 'middle', 'bottom'][r]} row`);
  }
  for (let c = 0; c < 3; c++) html += lineBtn(`c${c}`, '↑ Take', `take the ${['left', 'middle', 'right'][c]} column`);
  return `<div class="tdgrid" style="--pw:${v.pw}px">${html}<span aria-hidden="true"></span></div>`;
}

function winchesterHtml(v: TurnPageView): string {
  const t = v.t;
  const piles = (t.piles ?? []).map((p, i) => {
    const on = v.choice.pile === i, cards = p.cards ?? [];
    return `<div class="tdpile${on ? ' tdpicked' : ''}">
      ${button({ label: `Pile ${i + 1} · ${p.count}`, size: 'sm', variant: on ? 'primary' : 'secondary', dataBtn: 'cd-t-pile', className: 'tdpilebtn',
        attrs: { 'data-pile': String(i), 'aria-pressed': String(on) }, disabled: !t.myTurn || v.sent || !p.count })}
      <div class="tdfan">${cards.map(n => tile(n)).join('') || '<div class="tdcell tdempty" aria-hidden="true"></div>'}</div></div>`;
  });
  return `<div class="tdpiles" style="--pw:${v.pw}px">${piles.join('')}</div>`;
}

function winstonHtml(v: TurnPageView): string {
  const t = v.t, look = t.look ?? 0;
  const back = (label: string, cls: string): string =>
    `<div class="tdwpile ${cls}"><div class="tdback" aria-hidden="true"></div><span class="tdwlabel">${esc(label)}</span></div>`;
  const piles = (t.piles ?? []).map((p, i) => back(`Pile ${i + 1} · ${p.count}`, i === look && t.stack + p.count > 0 ? 'tdlook' : ''));
  const looked = t.piles?.[look]?.cards;
  const shown = t.myTurn && looked
    ? `<div class="tdlooked" aria-label="Pile ${look + 1}"><span class="tdwlabel">Pile ${look + 1}</span><div class="tdrowcards">${looked.map(n => tile(n)).join('')}</div></div>`
    : '';
  return `<div class="tdwinston" style="--pw:${v.pw}px">${back(`Stack · ${t.stack}`, 'tdstack')}${piles.join('')}${shown}</div>`;
}

function housmanHtml(v: TurnPageView): string {
  const t = v.t, can = t.myTurn && !v.sent;
  const face = (t.faceUp ?? []).map(n => tile(n, 'tdface', { name: 'cd-t-take', on: v.choice.take === n, disabled: !can })).join('');
  const hand = (t.hand ?? []).map(n => tile(n, 'tdhand', { name: 'cd-t-give', on: v.choice.give === n, disabled: !can })).join('');
  const left = t.myExchanges ?? 0;
  return `<div class="tdhous" style="--pw:${v.pw}px">
    <div class="tdwlabel">Face up</div><div class="tdrowcards">${face}</div>
    <div class="tdwlabel">Your hand · ${left} exchange${left === 1 ? '' : 's'} left this round</div><div class="tdrowcards">${hand}</div>
  </div>`;
}

/** the bar's moves: Confirm, Swap, or Winston's Take and Pass */
function movesHtml(v: TurnPageView): string {
  const t = v.t;
  if (!t.myTurn) return '';
  const off = v.sent;
  switch (t.format) {
    case 'winston': {
      const look = t.look ?? 0, piles = t.piles ?? [];
      const last = !piles.slice(look + 1).some(p => p.count > 0);
      return button({ label: last ? 'Pass: take the top card' : 'Pass', size: 'sm', dataBtn: 'cd-t-pass', className: 'cdconfirm',
        disabled: off || (last && t.stack === 0), title: 'add a card to this pile and look at the next' })
        + button({ label: `Take pile ${look + 1}`, variant: 'primary', size: 'sm', dataBtn: 'cd-t-take-pile', className: 'cdconfirm', disabled: off });
    }
    case 'housman':
      return button({ label: 'Swap', variant: 'primary', size: 'sm', dataBtn: 'cd-t-confirm', className: 'cdconfirm',
        disabled: off || !v.choice.give || !v.choice.take });
    case 'grid':
      return button({ label: 'Take it', variant: 'primary', size: 'sm', dataBtn: 'cd-t-confirm', className: 'cdconfirm', disabled: off || !v.choice.line });
    case 'winchester':
      return button({ label: 'Take it', variant: 'primary', size: 'sm', dataBtn: 'cd-t-confirm', className: 'cdconfirm', disabled: off || v.choice.pile === null });
  }
}

/** what to do now, in a few words */
export function turnPrompt(t: TurnDraftView): string {
  if (!t.myTurn) {
    const who = activeName(t);
    return who ? `${who} is choosing` : 'The draft is over';
  }
  switch (t.format) {
    case 'grid': return 'Your turn: take a row or a column';
    case 'winchester': return 'Your turn: take a pile';
    case 'winston': return `Your turn: take pile ${(t.look ?? 0) + 1}, or pass it`;
    case 'housman': return 'Your turn: swap a card from your hand for a face-up card';
  }
}

/** grid and winchester draft in the open: another player's picks, on a press */
function openHtml(v: TurnPageView): string {
  const others = v.t.seats.filter(s => !s.me && s.open);
  if (!others.length) return '';
  const btns = others.map(s => button({ label: `${s.name}'s picks · ${s.picks}`, size: 'sm', variant: 'link', dataBtn: 'cd-t-open',
    attrs: { 'data-seat': s.name, 'aria-expanded': String(v.openPicks === s.name) } })).join('');
  const shown = others.find(s => s.name === v.openPicks);
  const list = shown ? `<div class="tdopenlist">${(shown.open ?? []).map(n => `<span class="tdopenname" data-card="${esc(n)}" data-zoom>${esc(n)}</span>`).join('')}</div>` : '';
  return `<div class="tdopen">${btns}${list}</div>`;
}

/** the band's scroll key: one per layout */
export const turnScrollKey = (t: TurnDraftView): string => `td-${t.round}-${t.stack}-${t.log.length}`;

/** THE BAND: the bar (the table, what to do, the moves) and the layout. Pure. */
export function turnBandHtml(v: TurnPageView): string {
  const t = v.t;
  const body = t.format === 'grid' ? gridHtml(v) : t.format === 'winchester' ? winchesterHtml(v)
    : t.format === 'winston' ? winstonHtml(v) : housmanHtml(v);
  const log = t.log.length ? `<p class="tdlog" aria-live="polite">${esc(t.log[t.log.length - 1]!)}</p>` : '';
  const empty = !t.myTurn && !t.seats.some(s => s.active);
  return `<section class="ttpool cdpack tdboard tdboard--${t.format}${t.myTurn ? ' tdmine' : ''}" data-cd-zone="pack" aria-label="The draft">`
    + `<div class="ttpoolbar cdpackbar tdbar">${turnSeatsHtml(t)}<span class="tdprompt">${esc(turnPrompt(t))}</span>${movesHtml(v)}</div>`
    + `<div class="ttpoolresults tdbody" data-scroll="${turnScrollKey(t)}">`
    + (empty ? emptyState({ bare: true, className: 'cdwaiting', text: 'The draft is over' }) : `${log}${body}${openHtml(v)}`)
    + '</div></section>';
}

/** the toolbar's title: the format and how far along it is. Pure. */
export function turnTitleHtml(v: Pick<TurnPageView, 't'>): string {
  const t = v.t, name = FORMAT_NAMES[t.format];
  const where = t.format === 'grid' ? `Grid ${Math.min(t.round, t.rounds)} of ${t.rounds}`
    : t.format === 'housman' ? `Round ${Math.min(t.round, t.rounds)} of ${t.rounds}` : `${t.stack} in the stack`;
  return `<span class="cdwhere">${esc(name)}</span><small class="cddir">${esc(where)}</small>`;
}

/** the clock, in the toolbar: whoever's turn it is; red when it is mine and short. Pure. */
export function turnClockHtml(v: Pick<TurnPageView, 'msLeft' | 't'>): string {
  return `<span class="cdclock${turnUrgent(v) ? ' cdurgent' : ''}" role="timer" aria-label="Time left">${v.msLeft !== null ? clockText(v.msLeft) : ''}</span>`;
}

/** The turn draft's screen: the builder with the shared layout for its band. Pure. */
export function turnDraftHtml(v: TurnPageView, table: CubeDraftTable): string {
  return builderHtml({
    ...table,
    pool: null,
    band: { html: turnBandHtml(v), split: v.split, splitKey: TURN_SPLIT_KEY, what: 'pack' },
    titleHtml: turnTitleHtml(v),
    hostToolsHtml: turnClockHtml(v) + table.hostToolsHtml,
    pageClass: 'cdpage',
  });
}
