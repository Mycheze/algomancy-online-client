/* The ready-up room's state and clicks (spec 27 §15). The drawing is
 * pages/room.ts; this keeps what only this browser knows (the invite
 * popover, the open seat menu, the host's settings dialog), turns a click into the message the server
 * takes, and lets the host drag a player to another seat. */
import * as acct from './account.ts';
import { showToast } from './components/index.ts';
import { chooseDeck, chosenDeck, type ChosenDeck } from './util.ts';
import { deckPickerView, wireDeckPicker } from './pages/deckpicker.ts';
import { frameChromeView, paintFrame } from './pages/frame.ts';
import { formatOf, roomHtml, type RoomDeck, type RoomView, type RoomWire } from './pages/room.ts';
import { roomFriendsBody } from './inbox.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { showRoomStage } from './roomdraft.ts';

export function isRoom(w: unknown): w is RoomWire {
  return !!w && typeof w === 'object' && (w as { pregame?: unknown }).pregame === true;
}

let inviteOpen = false;
let menuFor: number | null = null;
let settingsOpen = false;

/** the decks this player may bring: their saved collection, or the bundled ones signed out (as the picker) */
function deckList(): (ChosenDeck & { key: string })[] | null {
  const v = deckPickerView();
  if (v.mine.length) return v.mine.map((d, i) => ({ ...d, key: `c${i}` }));
  return v.defaults ? v.defaults.map((d, i) => ({ ...d, key: `d${i}` })) : null;
}

export function roomView(w: RoomWire, error: string): RoomView {
  const decks = formatOf(w.settings) === 'prebuilt' ? deckList() : null;
  // the deck the server holds for me; a deck brought on the join without a saved id is the one this browser chose
  const chosen = chosenDeck();
  const me = w.players.find(p => p.you);
  const mine = decks?.find(d => (w.mine.deckId && d.id === w.mine.deckId) || (!w.mine.deckId && !!w.mine.deckName && d.name === w.mine.deckName))
    ?? (me?.done && chosen ? decks?.find(d => (!!chosen.id && d.id === chosen.id) || d.name === chosen.name) : undefined);
  return {
    room: w, chrome: frameChromeView(), friendsHtml: inviteOpen ? roomFriendsBody() : '', signedIn: !!acct.token(),
    inviteOpen: inviteOpen && w.players.length < w.capacity, menuFor: w.host ? menuFor : null,
    settingsOpen: settingsOpen && w.host,
    decks: decks?.map((d): RoomDeck => ({ key: d.key, name: d.name, author: d.author })) ?? null,
    deckKey: mine?.key ?? null, error,
  };
}

export function paintRoom(app: HTMLElement, w: RoomWire, error: string, send: (m: ClientMsg) => void, rerender: () => void): void {
  // every repaint (a deck picked, another player readying) keeps the deck list's scroll and the pictures
  paintFrame(app, roomHtml(roomView(w, error)));
  if (formatOf(w.settings) === 'prebuilt') wireDeckPicker(rerender);
  wireSeatDrag(app, w, send);
  // signed out, your name is typed on your own seat: Enter or leaving the box sends it
  const box = app.querySelector<HTMLInputElement>('#tname');
  box?.addEventListener('change', () => {
    const name = box.value.trim();
    if (!name) { showToast('Type a name', { tone: 'danger' }); box.value = w.asked ?? ''; return; }
    try { localStorage.setItem('algoName', name); } catch { /* private window */ }
    send({ t: 'table', op: 'name', name });
  });
  box?.addEventListener('keydown', e => { if (e.key === 'Enter') box.blur(); });
}

const link = (code: string): string => `${location.origin}/?room=${encodeURIComponent(code)}`;

/** a room button; false when it is not one of ours */
export function handleRoomButton(btn: HTMLElement, w: RoomWire, send: (m: ClientMsg) => void): boolean {
  const b = btn.dataset['btn'] ?? '';
  const seat = Number(btn.dataset['seat']);
  switch (b) {
    case 'room-copy':
      void navigator.clipboard?.writeText(link(w.code)).then(() => showToast('Link copied'), () => showToast(link(w.code), { tone: 'info' }));
      return true;
    case 'room-invite': inviteOpen = true; menuFor = null; settingsOpen = false; return true;
    case 'room-invite-close': inviteOpen = false; return true;
    case 'room-settings': settingsOpen = !settingsOpen; inviteOpen = false; menuFor = null; return true;
    case 'room-settings-close': settingsOpen = false; return true;
    case 'room-menu': menuFor = menuFor === seat ? null : seat; return true;
    case 'room-makehost': menuFor = null; send({ t: 'table', op: 'makehost', seat }); return true;
    case 'room-remove': menuFor = null; send({ t: 'table', op: 'remove', seat }); return true;
    case 'room-shuffle': send({ t: 'table', op: 'shuffle' }); return true;
    case 'room-stage-show': showRoomStage(); return true;
    case 'room-set': {
      const key = btn.dataset['key'] ?? '';
      const raw = btn.dataset['value'] ?? '';
      const numeric = key === 'bestOf' || key === 'sealedCards' || key === 'buildMin' || key === 'poolColors' || key.startsWith('table.');
      const value = key === 'clock' ? (Number(raw) || null) : numeric ? Number(raw) : raw;
      send({ t: 'table', op: 'set', key, value });
      return true;
    }
    case 'room-el': {
      const el = btn.dataset['el'] ?? '';
      const s = w.settings;
      if (s.method === 'host') {
        const has = s.hostEls.includes(el);
        let els = has ? s.hostEls.filter(e => e !== el) : [...s.hostEls, el];
        if (els.length > w.elements) els = els.slice(els.length - w.elements);
        send({ t: 'table', op: 'hostels', els });
      } else if (s.method === 'rank') {
        const top = w.mine.choice.top ?? [];
        if (top.includes(el)) send({ t: 'table', op: 'choose', choice: { top: top.filter(e => e !== el) } });
        else if (top.length < 3) send({ t: 'table', op: 'choose', choice: { top: [...top, el] } });
      } else send({ t: 'table', op: 'choose', choice: { pick: el } });
      return true;
    }
    case 'room-clear': send({ t: 'table', op: 'choose', choice: {} }); return true;
    case 'room-deck': {
      const d = deckList()?.find(x => x.key === btn.dataset['deck']);
      if (!d) return true;
      chooseDeck(d);
      send({ t: 'table', op: 'deck', ...(d.id ? { deckId: d.id } : {}), deck: d.cards, name: d.name });
      return true;
    }
    default: return false;
  }
}

/** a click anywhere else closes the seat menu */
export function roomClickedAway(): boolean {
  if (menuFor === null) return false;
  menuFor = null;
  return true;
}

/** the host drags a player onto another seat: they swap */
function wireSeatDrag(app: HTMLElement, w: RoomWire, send: (m: ClientMsg) => void): void {
  if (!w.host) return;
  let from: number | null = null;
  let card: HTMLElement | null = null;
  app.querySelectorAll<HTMLElement>('.rmseat[data-drag]').forEach(el => {
    el.addEventListener('pointerdown', e => {
      if ((e.target as HTMLElement).closest('button')) return;
      from = Number(el.dataset['seat']);
      card = el;
      el.classList.add('dragging');
    });
  });
  const end = (e: PointerEvent): void => {
    if (from === null) return;
    card?.classList.remove('dragging');
    const over = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.rmseat[data-seat]');
    const to = over ? Number(over.dataset['seat']) : null;
    if (to !== null && to !== from) send({ t: 'table', op: 'move', seat: from, to });
    from = null; card = null;
  };
  app.addEventListener('pointerup', end, { once: false });
}
