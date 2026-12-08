import { roomHtml, type RoomView, type RoomWire } from '../../../ui/pages/room.ts';
import { CHROME, page } from './_page.ts';

const P = (name: string, o: Partial<RoomWire['players'][number]> = {}): RoomWire['players'][number] =>
  ({ name, fav: null, ready: false, you: false, host: false, signedIn: true, done: false, ...o });

function room(over: Partial<RoomWire> = {}): RoomWire {
  return {
    pregame: true, code: 'QXRT', custom: false, capacity: 4, elements: 3, host: true, blocked: 'waiting for everyone to ready up',
    settings: { mode: 'draft', rules: 'casual', clock: 60 * 60_000, method: 'pick', bestOf: 1, hostEls: [] },
    players: [P('Ana', { you: true, host: true, ready: true, done: true }), P('Gember', { fav: 'fire', ready: true, done: true }), P('Bo')],
    mine: { choice: { pick: 'water' }, deckId: null, deckName: null }, named: false,
    ...over,
  };
}
function view(over: Partial<RoomView> = {}, r: Partial<RoomWire> = {}): RoomView {
  return {
    room: room(r), chrome: CHROME, friendsHtml: '', signedIn: true, inviteOpen: false, menuFor: null,
    decks: null, deckKey: null, error: '', ...over,
  };
}
const FRIENDS = `<div class="roomfriend online"><span class="fdot on"></span><span class="rfname">Mira</span><span class="rfstatus">online</span><button class="primary" data-inbox="invite" data-id="m">Invite</button></div>
  <div class="roomfriend offline"><span class="fdot"></span><span class="rfname">Kat</span><span class="rfstatus">offline</span><button data-inbox="invite" data-id="k">Invite</button></div>`;

export default {
  title: 'Pages/Ready-up room',
  parameters: { layout: 'fullscreen' },
};

export const Alone = {
  name: 'Host, just opened, alone',
  render: () => page(roomHtml(view({}, { players: [P('Ana', { you: true, host: true })], blocked: 'waiting for at least one more player', mine: { choice: {}, deckId: null, deckName: null } }))),
};
export const Host = { name: 'Host, draft, three players', render: () => page(roomHtml(view())) };
export const Guest = {
  name: 'Guest, the same room',
  render: () => page(roomHtml(view({}, {
    host: false,
    players: [P('Ana', { host: true, ready: true, done: true }), P('Gember', { fav: 'fire', ready: true, done: true }), P('Bo', { you: true })],
    mine: { choice: {}, deckId: null, deckName: null },
  }))),
};
export const Settings = { name: 'Host, changing the settings', render: () => page(roomHtml(view({ settingsOpen: true }))) };
export const Inviting = { name: 'Host, inviting a friend', render: () => page(roomHtml(view({ inviteOpen: true, friendsHtml: FRIENDS }))) };
export const SeatMenu = { name: 'Host, a seat\'s menu', render: () => page(roomHtml(view({ menuFor: 1 }))) };
export const Ranking = {
  name: 'Guest, four players, ranked vote',
  render: () => page(roomHtml(view({}, {
    host: false, elements: 4, capacity: 4,
    settings: { mode: 'draft', rules: 'casual', clock: null, method: 'rank', bestOf: 1, hostEls: [] },
    players: [P('Ana', { host: true, done: true, ready: true }), P('Gember', { fav: 'fire' }), P('Bo', { you: true }), P('Cy', { fav: 'wood', ready: true, done: true })],
    mine: { choice: { top: ['dark', 'water'] }, deckId: null, deckName: null },
  }))),
};
export const HostPicks = {
  name: 'Guest, the host picks the elements',
  render: () => page(roomHtml(view({}, {
    host: false, settings: { mode: 'draft', rules: 'casual', clock: null, method: 'host', bestOf: 1, hostEls: ['fire', 'water', 'wood'] },
    players: [P('Ana', { host: true, done: true, ready: true }), P('Gember', { you: true, done: true })],
  }))),
};
export const Constructed = {
  name: 'Host, constructed duel',
  render: () => page(roomHtml(view({
    decks: [{ key: 'c0', name: 'Ember Rush', author: 'you' }, { key: 'c1', name: 'Tidal Control', author: 'you' }, { key: 'c2', name: 'Grovewalkers', author: 'Rashi' }],
    deckKey: 'c0',
  }, {
    settings: { mode: 'constructed', rules: 'casual', clock: 45 * 60_000, method: 'pick', bestOf: 3, hostEls: [] }, capacity: 2,
    players: [P('Ana', { you: true, host: true, done: true, ready: true }), P('Gember', { fav: 'fire', ready: true, done: true })],
    blocked: null,
  }))),
};
/** docs/27 §17: a pool format — Grid, its numbers, the cube's elements chosen */
export const GridHost = {
  name: 'Host, a Grid draft',
  render: () => page(roomHtml(view({}, {
    settings: { mode: 'draft', rules: 'casual', clock: 60 * 60_000, method: 'pick', bestOf: 1, hostEls: [], format: 'grid', buildMin: 10 },
    elements: 5, capacity: 3, blocked: null,
    players: [P('Ana', { you: true, host: true, done: true }), P('Gember', { fav: 'fire', ready: true, done: true })],
  }))),
};
export const SealedGuest = {
  name: 'Guest, a Sealed Deck room',
  render: () => page(roomHtml(view({}, {
    host: false, elements: 5,
    settings: { mode: 'constructed', rules: 'casual', clock: null, method: 'rank', bestOf: 1, hostEls: [], format: 'sealed', sealedCards: 60, buildMin: 15 },
    players: [P('Ana', { host: true, done: true }), P('Gember', { you: true })],
  }))),
};
export const Building = {
  name: 'After the start: building decks (the room page, behind the builder)',
  render: () => page(roomHtml(view({}, {
    stage: 'building', blocked: 'the room has started',
    settings: { mode: 'draft', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [], format: 'winston' },
    players: [P('Ana', { you: true, host: true, done: true }), P('Gember', { fav: 'fire' })],
  }))),
};
