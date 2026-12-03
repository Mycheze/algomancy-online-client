/* THE READY-UP ROOM (spec client/docs/27-multiplayer.md §15; the owner's
 * approved canvas, 2026-11-29). Every casual room made from the home page
 * opens here: the players sit around a table, the host sets the room on the
 * right, each player makes their own choice under it and readies; the host
 * starts.
 *
 *   ┌ the table ──────────────────────────────┬ Settings (host: controls;  ┐
 *   │        (seat)        ← next clockwise    │   guests: what was chosen) │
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
import { button, icon, segmented, statusMessage } from '../components/index.ts';
import { ICON_BASE } from '../assets.ts';
import { esc } from '../util.ts';
import { frameHtml, type FrameChrome } from './frame.ts';

/** the room as the server sends it (server/pregame.ts PregameView) */
export interface RoomWire {
  pregame: true;
  code: string;
  settings: {
    mode: 'draft' | 'constructed'; rules: 'casual' | 'competitive'; clock: number | null;
    method: 'pick' | 'rank' | 'host' | 'random' | 'new'; bestOf: 1 | 3; hostEls: string[];
  };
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
const elImg = (el: string): string => `<img src="${ICON_BASE}${esc(el)}.webp" alt="">`;

/** the seats around the table: you at the bottom, then clockwise, then an open seat if there is room */
export function seatSpots(r: RoomWire): { seat: number | null; x: number; y: number }[] {
  const n = r.players.length;
  const me = Math.max(0, r.players.findIndex(p => p.you));
  const order: (number | null)[] = Array.from({ length: n }, (_, k) => (me + k) % n);
  if (n < r.capacity) order.push(null);
  return order.map((seat, i) => {
    const a = (90 + (i * 360) / order.length) * Math.PI / 180;
    return { seat, x: 50 + 36 * Math.cos(a), y: 50 + 39 * Math.sin(a) };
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
    if (s.mode !== 'draft') return '';
    if (s.method === 'host' && s.hostEls[i]) return `<span class="rmslot shown">${elImg(s.hostEls[i]!)}</span>`;
    if (s.method === 'pick' && i < done) return '<span class="rmslot sealed"></span>';
    return '<span class="rmslot">?</span>';
  }).join('');
  return `<span class="rmformat">${n === 2 ? 'Duel' : 'Free-for-all'}</span>
    <span class="rmcount">${n} players</span>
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

function settingsHtml(v: RoomView): string {
  const r = v.room, s = r.settings, n = r.players.length;
  const draft = s.mode === 'draft';
  if (!r.host) {
    const host = r.players.find(p => p.host);
    const chips = [
      draft ? 'Draft' : 'Constructed', cap(s.rules),
      ...(n <= 2 ? [s.clock ? `${Math.round(s.clock / 60_000)}m clock` : 'No clock'] : []),
      ...(draft ? [METHODS.find(m => m.value === s.method)!.chip] : []),
      ...(!draft && n <= 2 ? [`Best of ${s.bestOf}`] : []),
      ...(r.custom ? ['Custom rules'] : []),
    ];
    return `<div class="rmhead"><h2>Settings</h2>${host ? `<span class="rmhost">${icon('crown', { title: 'Host' })}${esc(host.name)}</span>` : ''}</div>
      <div class="rmchips">${chips.map(c => `<span class="rmchip">${esc(c)}</span>`).join('')}</div>`;
  }
  const row = (label: string, key: string, opts: { value: string; label: string; on: boolean }[], wrap = false): string =>
    `<div class="rmrow${wrap ? ' wrap' : ''}"><span class="rmlabel">${label}</span>${segmented({
      ariaLabel: label, full: true,
      options: opts.map(o => ({ ...o, dataBtn: 'room-set', attrs: { 'data-key': key } })),
    })}</div>`;
  return `<div class="rmhead"><h2>Settings</h2></div>
    ${row('Format', 'mode', [{ value: 'draft', label: 'Draft', on: draft }, { value: 'constructed', label: 'Constructed', on: !draft }])}
    ${row('Rules', 'rules', [{ value: 'casual', label: 'Casual', on: s.rules === 'casual' }, { value: 'competitive', label: 'Competitive', on: s.rules === 'competitive' }])}
    ${n <= 2 ? row('Clock', 'clock', CLOCKS.map(c => ({ value: String(c.ms ?? 0), label: c.label, on: c.ms === s.clock }))) : ''}
    ${draft ? row('Elements', 'method', METHODS.map(m => ({ value: m.value, label: m.label, on: m.value === s.method })), true) : ''}
    ${!draft && n <= 2 ? row('Best of', 'bestOf', [1, 3].map(b => ({ value: String(b), label: String(b), on: s.bestOf === b }))) : ''}
    ${r.custom ? '<div class="rmrow"><span class="rmlabel">Cards</span><span class="rmvalue">Custom rules</span></div>' : ''}`;
}

function choiceHtml(v: RoomView): string {
  const r = v.room, s = r.settings;
  const me = r.players.find(p => p.you);
  const locked = !!me && me.ready && !r.host;
  if (s.mode === 'constructed') {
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
  const shown = hostMode && !r.host ? ALL_ELEMENTS.filter(e => s.hostEls.includes(e)) : ALL_ELEMENTS;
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

export function roomHtml(v: RoomView): string {
  const r = v.room;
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
    </section>
    <section class="rmside" aria-label="Your setup">
      <div class="rmpanel">${settingsHtml(v)}</div>
      <div class="rmpanel rmchoice">${choiceHtml(v)}</div>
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
