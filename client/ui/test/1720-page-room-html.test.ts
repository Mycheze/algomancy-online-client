/* Spec 27 §15: the ready-up room, drawn without a page (pages/room.ts roomHtml
 * is pure). The host gets the room's controls; a guest gets what the host
 * chose and their own choice; you sit at the bottom with the next seat
 * clockwise on your left; an open seat is the invite; the one button is Ready
 * for a guest and Start for the host. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomHtml, seatSpots, type RoomView, type RoomWire } from '../pages/room.ts';

const P = (name: string, o: Partial<RoomWire['players'][number]> = {}): RoomWire['players'][number] =>
  ({ name, fav: null, ready: false, you: false, host: false, signedIn: false, done: false, ...o });
const wire = (over: Partial<RoomWire> = {}): RoomWire => ({
  pregame: true, code: 'QXRT', custom: false, capacity: 4, elements: 3, host: true, blocked: 'waiting for everyone to ready up',
  settings: { mode: 'draft', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [] },
  players: [P('Ana', { you: true, host: true }), P('Bo'), P('Cy')],
  mine: { choice: {}, deckId: null, deckName: null }, named: false,
  ...over,
});
const view = (r: Partial<RoomWire> = {}, over: Partial<RoomView> = {}): RoomView => ({
  room: wire(r), chrome: { signedIn: false, alerts: 0 }, friendsHtml: '', signedIn: false, inviteOpen: false,
  menuFor: null, decks: null, deckKey: null, error: '', ...over,
});
const btns = (html: string): string[] => [...html.matchAll(/data-btn="([^"]+)"/g)].map(m => m[1]!);

test('spec 27: the host sets the room; a guest sees what was set and cannot change it', () => {
  const host = roomHtml(view({}, { settingsOpen: true }));
  assert.ok(btns(host).includes('room-set'), 'the host has the settings');
  assert.ok(btns(host).includes('tstart') && !btns(host).includes('tready'), 'the host starts, and does not ready');
  const guest = roomHtml(view({ host: false, players: [P('Ana', { host: true }), P('Bo', { you: true }), P('Cy')] }));
  assert.ok(!btns(guest).includes('room-set'), 'a guest has no setting controls');
  assert.ok(btns(guest).includes('tready') && !btns(guest).includes('tstart'));
  assert.match(guest, /One element each/, 'the method the host chose is shown');
});

test('spec 27: five element methods; each asks for its own choice', () => {
  const host = roomHtml(view({}, { settingsOpen: true }));
  for (const m of ['pick', 'rank', 'host', 'random', 'new']) assert.match(host, new RegExp(`data-key="method"[^>]*data-value="${m}"|data-value="${m}"[^>]*data-key="method"`));
  assert.equal((roomHtml(view({ settings: { ...wire().settings, method: 'pick' } })).match(/data-btn="room-el"/g) ?? []).length, 7);
  const ranked = roomHtml(view({ host: false, players: [P('Ana', { host: true }), P('Bo', { you: true })],
    settings: { ...wire().settings, method: 'rank' }, mine: { choice: { top: ['dark', 'fire'] }, deckId: null, deckName: null } }));
  assert.match(ranked, /Your top 3/);
  assert.match(ranked, /data-el="dark"[^>]*aria-pressed="true"[\s\S]*?<span class="rmrank">1<\/span>/);
  const hostPicks = roomHtml(view({ host: false, players: [P('Ana', { host: true }), P('Bo', { you: true })],
    settings: { ...wire().settings, method: 'host', hostEls: ['fire', 'wood', 'dark'] } }));
  assert.equal((hostPicks.match(/data-btn="room-el"/g) ?? []).length, 3, 'a guest sees only the host\'s elements');
  assert.match(hostPicks, /rmslot shown/, 'and they are face up on the table');
  assert.doesNotMatch(roomHtml(view({ settings: { ...wire().settings, method: 'random' } })), /data-btn="room-el"/);
});

test('spec 27: you sit at the bottom; the next seat clockwise is on your left; an open seat invites', () => {
  const spots = seatSpots(wire({ players: [P('Ana'), P('Bo', { you: true }), P('Cy')] }));
  assert.deepEqual(spots.map(s => s.seat), [1, 2, 0, null], 'you, then clockwise, then the open seat');
  assert.ok(spots[0]!.y > 80, 'you are at the bottom');
  assert.ok(spots[1]!.x < 50, 'the next seat is on your left');
  assert.ok(btns(roomHtml(view())).includes('room-invite'));
  const full = roomHtml(view({ players: [P('Ana', { you: true, host: true }), P('Bo'), P('Cy'), P('Dee')] }));
  assert.ok(!btns(full).includes('room-invite'), 'a full table has no open seat');
});

test('spec 27: alone, the table shows the code to share; the host manages other seats only', () => {
  const alone = roomHtml(view({ players: [P('Ana', { you: true, host: true })] }));
  assert.match(alone, /class="rmcode">QXRT/);
  assert.ok(btns(alone).includes('room-copy'));
  const host = roomHtml(view({}, { menuFor: 1 }));
  assert.equal((host.match(/data-btn="room-menu"/g) ?? []).length, 2, 'a menu on each other player, none on yourself');
  assert.ok(btns(host).includes('room-makehost') && btns(host).includes('room-remove'));
  assert.ok(btns(host).includes('room-shuffle'));
});

test('spec 27: a guest who is ready is locked; Ready waits for their pick', () => {
  const g = (o: Partial<RoomWire['players'][number]>): string =>
    roomHtml(view({ host: false, players: [P('Ana', { host: true }), P('Bo', { you: true, ...o })] }));
  assert.match(g({}), /data-btn="tready"[^>]*disabled/, 'nothing picked: Ready is off');
  assert.doesNotMatch(g({ done: true }), /data-btn="tready"[^>]*disabled/);
  assert.match(g({ done: true, ready: true }), /data-on="0"/, 'ready: the button unreadies');
  assert.match(g({ done: true, ready: true }), /data-btn="room-el"[^>]*disabled/, 'and the tiles are locked');
});

test('spec 27: the invite popover — friends signed in, sign in signed out; the code either way', () => {
  const out = roomHtml(view({}, { inviteOpen: true }));
  assert.ok(btns(out).includes('acct-open-auth'));
  const inn = roomHtml(view({}, { inviteOpen: true, signedIn: true, friendsHtml: '<div class="roomfriend">Mira</div>' }));
  assert.match(inn, /id="roomfriends"[^>]*>[\s\S]*Mira/);
  assert.ok(btns(inn).includes('room-invite-close'));
});

test('spec 27: signed out, your own name is typed on your seat; nobody else\'s', () => {
  const html = roomHtml(view({ named: true, asked: 'Gember' }));
  assert.equal((html.match(/id="tname"/g) ?? []).length, 1);
  assert.match(html, /id="tname"[^>]*value="Gember"/);
  assert.doesNotMatch(roomHtml(view({ named: false })), /id="tname"/, 'signed in, the account name stands');
});


test('spec 27: a room of three or more warns that multiplayer is in beta; a duel\'s room does not', () => {
  const three = roomHtml(view());
  assert.match(three, /class="[^"]*rmbeta/);
  assert.match(three, /Multiplayer is still in beta! You are likely to come across bugs and issues\./);
  assert.match(three, /report it with the 📝 icon in the sidebar!/);
  const duel = roomHtml(view({ players: [P('Ana', { you: true, host: true }), P('Bo')] }));
  assert.doesNotMatch(duel, /rmbeta|still in beta/);
});
