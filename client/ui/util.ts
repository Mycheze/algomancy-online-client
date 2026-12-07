/* Tiny shared helpers for the UI modules — the pieces that were being copied
 * between main, lobby, account and postgame until the copies drifted. */

import { ICON_BASE } from './assets.ts';

/** HTML-escape for interpolating untrusted text into markup */
export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** One game's result for one player, as the server's match history sends it (CR 104.1b: a
 * drawn game is its own result, never a loss). */
export type GameResult = 'win' | 'loss' | 'drawn' | 'unknown';

/** that result as the record tables print it */
export const resultWord = (r: GameResult): string =>
  r === 'win' ? 'Win' : r === 'loss' ? 'Loss' : r === 'drawn' ? 'Draw' : '?';

/** a won–lost record, with the drawn games after it only when there are any */
export const recordScore = (w: number, l: number, d = 0): string => d ? `${w}–${l}–${d}` : `${w}–${l}`;

/** the tooltip on every favourite-element icon, escaped for an attribute */
export const favouriteTitle = (el: string): string => `favourite element: ${esc(el)}`;

/** The game's REAL icon (element pip, cost circle, marker) as an inline img.
 * `alt` shows only while the file is missing: pass the name where no word is
 * printed beside the icon (the topbar trio), nothing where one already is. */
export const elIcon = (el: string, alt = ''): string =>
  `<img class="elicon" src="${ICON_BASE}${el}.webp" alt="${alt}" onerror="this.style.display='none'">`;

/** The verb of an instruction a player reads: "Click" under a mouse, "Tap"
 * on a finger-first device (`html.touch`), through the `.mouseonly` /
 * `.touchonly` pair (styles/shared/37-touch.css). A sentence that told a
 * tablet to "Click 2 cards" was docs/23-ui-inventory/05 §18.14; test 1204 is
 * the census that keeps a bare "click" out of the text a player reads. */
const TAP = { click: 'tap', Click: 'Tap', clicking: 'tapping' } as const;
export const clickOrTap = (word: keyof typeof TAP = 'click'): string =>
  `<span class="mouseonly">${word}</span><span class="touchonly">${TAP[word]}</span>`;

/** The "send your opponent this link" strip. One copy of the furniture for
 * the draft lobby, the constructed waiting room and the mid-game banner —
 * only the lead-in sentence differs between them. */
export const shareBar = (lead: string, room: string, link: string): string =>
  `<div class="sharebar">${lead} <b>${esc(room)}</b> or this link:
    <input class="sharelink" readonly aria-label="Room link" value="${esc(link)}" onclick="this.select()">
    <button data-btn="copylink" data-link="${esc(link)}">Copy</button></div>`;

/* ── copying to the clipboard ──────────────────────────────────────────
 *
 * ONE implementation, because the second one was wrong.
 *
 * `copylink` in ui/main.ts had the working version; the deck page's "copy the
 * list" button (ui/decks.ts) grew its own and got three things wrong at once:
 * it called `navigator.clipboard` ONLY — which is `undefined` on the plain-http
 * LAN deploy, so it never once copied there — and its fallback selected the
 * textarea and then REPAINTED the page, throwing away the very selection it had
 * just told the reader to copy. The duplication is what let those diverge, so
 * the fix is to have one of these, not two that agree.
 *
 * Both paths are attempted on purpose. `navigator.clipboard` needs a secure
 * context and is the one that works when it exists; `execCommand('copy')` is
 * deprecated but is the only thing plain http has, and it needs a real
 * selection in the document to copy FROM — which is why `selectEl` is not
 * optional decoration.
 *
 * NOTHING HERE REPAINTS. The button's own label is updated in place: a repaint
 * would destroy both the selection and the button that was just clicked.
 */
export function copyText(
  text: string,
  selectEl: HTMLInputElement | HTMLTextAreaElement | null,
  btn?: HTMLElement | null,
  label = 'Copied \u2713',
): void {
  void navigator.clipboard?.writeText(text).catch(() => {});
  if (selectEl) {
    selectEl.select();
    try { document.execCommand('copy'); } catch { /* no execCommand either */ }
  }
  if (btn) btn.textContent = label;
}

/** Hand the browser a file. An object URL rather than a `data:` one because a
 * 30-card deck file with a long description is bigger than some browsers will
 * accept in a URL, and revoking it is what keeps the blob from leaking. */
export function downloadText(name: string, body: string): void {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ── the deck you are bringing to constructed ─────────────────────────
 *
 * One browser-local choice, read by the home screen, the constructed waiting
 * room and the socket join — and WRITTEN by two screens that
 * cannot import each other (main.ts's picker and the decks page). It lived as
 * a private pair of functions in main.ts until the second writer arrived.
 *
 * `id` is the collection deck this came from, when it came from one. It rides
 * along on the join so the server can credit the game to that deck's record
 * (server/collection.ts); a pasted list or a logged-out pick simply has none.
 */
export interface ChosenDeck {
  id?: string;
  name: string;
  author: string;
  url?: string;
  cards: string[];
}

const CHOSEN_KEY = 'algoDeck';

export const chosenDeck = (): ChosenDeck | null => {
  try {
    const d = JSON.parse(localStorage.getItem(CHOSEN_KEY) ?? '') as ChosenDeck;
    return Array.isArray(d?.cards) && d.cards.length ? d : null;
  } catch { return null; }
};

export const chooseDeck = (d: ChosenDeck): void => {
  localStorage.setItem(CHOSEN_KEY, JSON.stringify({
    ...(d.id ? { id: d.id } : {}), name: d.name, author: d.author,
    ...(d.url ? { url: d.url } : {}), cards: d.cards,
  }));
};
