/* docs/27 §17 — A ROOM'S FORMAT: THE PICK SCREEN, THE ROOM PAGE AND THE HOME PAGE, DOM-free.
 *
 * §1 a tap: a line or a pile is chosen, the same one again is the move; Housman's two cards then Swap;
 *    Winston's Take and Pass; nothing when it is not my turn, or the line is not legal
 * §2 the band: each format's layout, the moves in the bar, hidden cards never drawn, the title; the
 *    whole screen is the builder's with the layout in the band
 * §3 the room page: the host's Format row and the format's numbers; a guest's chips; a pool format
 *    chooses the cube's elements (no deck); after the start, the stage page and its way back
 * §4 the view the pick screen and the builder draw from, made from the room's
 * §5 the home page: each tab's Format row, an extra row over the rows it had; a pool format's Create
 *    room says which format it is
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECK_LIST } from '../../engine/src/cards/registry.ts';
import type { TurnDraftView } from '../../server/cube-types.ts';
import { NO_CHOICE, turnBandHtml, turnDraftHtml, turnTitleHtml, type TurnPageView } from '../pages/turndraft.ts';
import { roomHtml, type RoomView, type RoomWire } from '../pages/room.ts';
import { homeHtml, type HomeView } from '../pages/home.ts';
import { turnKey, turnTap } from '../cubedraft.ts';
import { roomCubeView } from '../roomdraft.ts';
import { draftTable } from './cubedraft-fixture.ts';

const C = (from: number, n: number): string[] => DECK_LIST.slice(from, from + n);
const seats = (mine: boolean): TurnDraftView['seats'] => [
  { name: 'Ann', me: false, active: !mine, picks: 3 }, { name: 'You', me: true, active: mine, picks: 0 },
];
const grid = (over: Partial<TurnDraftView> = {}): TurnDraftView => ({
  format: 'grid', seats: seats(true), myTurn: true, deadline: null, stack: 100, round: 1, rounds: 18, picks: [], log: [],
  cells: C(40, 9), lines: ['r0', 'r1', 'r2', 'c0', 'c1', 'c2'], ...over,
});
const page = (t: TurnDraftView, over: Partial<TurnPageView> = {}): TurnPageView => ({
  event: 'E', t, choice: NO_CHOICE, sent: false, msLeft: null, split: 0.6, pw: 100, ...over,
});

test('§1 a tap chooses, the same tap again moves', () => {
  const t = grid();
  let r = turnTap(t, NO_CHOICE, 'cd-t-line', 'r1');
  assert.deepEqual(r, { choice: { ...NO_CHOICE, line: 'r1' }, move: null });
  r = turnTap(t, r.choice, 'cd-t-line', 'r1');
  assert.deepEqual(r.move, { kind: 'line', line: 'r1' });
  assert.deepEqual(turnTap(t, { ...NO_CHOICE, line: 'c2' }, 'cd-t-confirm', '').move, { kind: 'line', line: 'c2' }, 'Confirm');
  assert.equal(turnTap(grid({ lines: ['r1'] }), NO_CHOICE, 'cd-t-line', 'r0').move, null, 'not a legal line');
  assert.deepEqual(turnTap(grid({ myTurn: false }), NO_CHOICE, 'cd-t-line', 'r1').choice, NO_CHOICE, 'not my turn');

  const w: TurnDraftView = { ...grid(), format: 'winchester', piles: [{ count: 2, cards: C(0, 2) }, { count: 0, cards: [] }] };
  assert.equal(turnTap(w, NO_CHOICE, 'cd-t-pile', '1').choice.pile, null, 'an empty pile');
  const p = turnTap(w, NO_CHOICE, 'cd-t-pile', '0');
  assert.deepEqual(turnTap(w, p.choice, 'cd-t-pile', '0').move, { kind: 'pile', pile: 0 });

  const h: TurnDraftView = { ...grid(), format: 'housman', hand: C(0, 5), faceUp: C(10, 9) };
  let c = turnTap(h, NO_CHOICE, 'cd-t-give', C(0, 5)[2]!).choice;
  assert.equal(turnTap(h, c, 'cd-t-confirm', '').move, null, 'Swap waits for both cards');
  c = turnTap(h, c, 'cd-t-take', C(10, 9)[4]!).choice;
  assert.deepEqual(turnTap(h, c, 'cd-t-confirm', '').move, { kind: 'swap', give: C(0, 5)[2], take: C(10, 9)[4] });
  assert.equal(turnTap(h, c, 'cd-t-give', C(0, 5)[2]!).choice.give, null, 'a second tap on the hand card unchooses it');

  const ws: TurnDraftView = { ...grid(), format: 'winston' };
  assert.deepEqual(turnTap(ws, NO_CHOICE, 'cd-t-pass', '').move, { kind: 'pass' });
  assert.deepEqual(turnTap(ws, NO_CHOICE, 'cd-t-take-pile', '').move, { kind: 'take' });
  assert.notEqual(turnKey(grid()), turnKey(grid({ log: ['Ann took the top row (3 cards)'] })), 'a move changes the layout\'s key');
});

test('§2 the band', () => {
  const g = turnBandHtml(page(grid({ cells: C(40, 9).map((x, i) => (i < 3 ? null : x)), lines: ['r1', 'r2', 'c0', 'c1', 'c2'] }), { choice: { ...NO_CHOICE, line: 'r1' } }));
  assert.equal((g.match(/class="tdcell tdempty"/g) ?? []).length, 3);
  const btnOf = (line: string): string => new RegExp(`<button[^>]*data-line="${line}"[^>]*>`).exec(g)?.[0] ?? '';
  assert.match(btnOf('r0'), /\bdisabled\b/, 'the taken row is off');
  assert.doesNotMatch(btnOf('c0'), /\bdisabled\b/, 'a column across it is not');
  assert.equal((g.match(/class="ttpooltile tdtile tdcell tdlit"/g) ?? []).length, 3, 'the chosen row is lit');
  assert.match(g, /<button[^>]*data-btn="cd-t-confirm"[^>]*>Take it</);
  assert.match(g, /Your turn: take a row or a column/);

  const theirs = turnBandHtml(page(grid({ myTurn: false, seats: seats(false), lines: [] })));
  assert.doesNotMatch(theirs, /cd-t-confirm/, 'no move while Ann chooses');
  assert.match(theirs, /Ann is choosing/);

  const ws = turnBandHtml(page({ ...grid(), format: 'winston', myTurn: false, seats: seats(false), look: 0,
    piles: [{ count: 2, cards: null }, { count: 1, cards: null }, { count: 1, cards: null }] }));
  assert.doesNotMatch(ws, /data-card=/, 'face down: no card is drawn');
  const mine = turnBandHtml(page({ ...grid(), format: 'winston', look: 2,
    piles: [{ count: 2, cards: null }, { count: 1, cards: null }, { count: 2, cards: C(0, 2) }], stack: 10 }));
  assert.equal((mine.match(/data-card=/g) ?? []).length, 2, 'the pile I look at');
  assert.match(mine, />Pass: take the top card</, 'the last pile\'s Pass');
  assert.match(mine, />Take pile 3</);

  const hs = turnBandHtml(page({ ...grid(), format: 'housman', hand: C(0, 5), faceUp: C(10, 9), myExchanges: 1 }));
  assert.equal((hs.match(/data-btn="cd-t-take"/g) ?? []).length, 9);
  assert.equal((hs.match(/data-btn="cd-t-give"/g) ?? []).length, 5);
  assert.match(hs, /1 exchange left this round/);

  assert.match(turnTitleHtml({ t: grid({ round: 4 }) }), /Grid<\/span><small class="cddir">Grid 4 of 18/);
  assert.match(turnTitleHtml({ t: { ...grid(), format: 'winston', stack: 54 } }), /54 in the stack/);
  const whole = turnDraftHtml(page(grid(), { msLeft: 42_000 }), draftTable(C(0, 3), [], []));
  assert.match(whole, /<span class="cdclock" role="timer"[^>]*>0:42<\/span>/, 'the clock in the toolbar');
  assert.match(whole, /<section class="ttpool cdpack tdboard tdboard--grid tdmine"/, 'the layout in the band');
});

const P = (name: string, o: Partial<RoomWire['players'][number]> = {}): RoomWire['players'][number] =>
  ({ name, fav: null, ready: false, you: false, host: false, signedIn: false, done: false, ...o });
const wire = (over: Partial<RoomWire> = {}, settings: Partial<RoomWire['settings']> = {}): RoomWire => ({
  pregame: true, code: 'QXRT', custom: false, capacity: 3, elements: 5, host: true, blocked: null,
  settings: { mode: 'draft', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [], format: 'grid', buildMin: 10, ...settings },
  players: [P('Ana', { you: true, host: true }), P('Bo')],
  mine: { choice: {}, deckId: null, deckName: null }, named: false, stage: 'lobby',
  ...over,
});
const view = (w: RoomWire): RoomView => ({
  room: w, chrome: { signedIn: false, alerts: 0 }, friendsHtml: '', signedIn: false, inviteOpen: false,
  menuFor: null, decks: null, deckKey: null, error: '', settingsOpen: true,
});
const rowLabels = (h: string): string[] => [...h.matchAll(/<span class="rmlabel">([^<]+)<\/span>/g)].map(m => m[1]!);

test('§3 the room page', () => {
  const host = roomHtml(view(wire()));
  assert.deepEqual(rowLabels(host), ['Game', 'Format', 'Colors', 'Grids', 'Turn clock', 'Build time', 'Rules', 'Clock', 'Sets', 'Elements']);
  assert.match(host, /data-key="format" data-value="grid"|data-value="grid"[^>]*data-key="format"/);
  for (const f of ['live', 'winston', 'winchester', 'housman']) assert.match(host, new RegExp(`data-value="${f}"`), f);
  assert.doesNotMatch(host, /data-value="sealed"/, 'Sealed is a Constructed format');
  assert.doesNotMatch(host, /Best of/, 'a drafted deck plays one game');
  assert.match(host, /data-btn="room-el"/, 'the cube\'s elements are chosen');
  assert.doesNotMatch(host, /data-btn="room-deck"/, 'no deck is brought');
  assert.match(host, /2 players · Grid/);
  assert.match(host, /<button[^>]*title="Two or three players draft a cube of the chosen colors[^"]*"[^>]*data-value="grid"|data-value="grid"[^>]*title="Two or three/, 'what a format is, on hover');
  assert.doesNotMatch(host, /rmnote2/, 'and no note under the settings');

  const sealed = roomHtml(view(wire({}, { mode: 'constructed', format: 'sealed', sealedCards: 60 })));
  assert.deepEqual(rowLabels(sealed), ['Game', 'Format', 'Colors', 'Pool size', 'Build time', 'Rules', 'Clock', 'Sets', 'Elements']);
  const prebuilt = roomHtml(view(wire({}, { mode: 'constructed', format: 'prebuilt' })));
  assert.deepEqual(rowLabels(prebuilt), ['Game', 'Format', 'Rules', 'Clock', 'Best of'], 'Prebuilt is the constructed room it was');

  const guest = roomHtml(view(wire({ host: false, players: [P('Ana', { host: true }), P('Bo', { you: true })] },
    { format: 'winchester', table: { grids: 18, perPlayer: 45, piles: 4, rounds: 9, hand: 5, faceUp: 9, exchanges: 3, turnSec: 60 } })));
  const chips = [...guest.matchAll(/<span class="rmchip">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(chips.slice(0, 7), ['Draft', 'Winchester', '3 colors', '45 cards each', '4 piles', '1m turns', '10m to build']);

  const drafting = roomHtml(view(wire({ stage: 'drafting', players: [P('Ana', { you: true, host: true }), P('Bo')] })));
  assert.match(drafting, /The draft is on/);
  assert.match(drafting, /data-btn="room-stage-show"[^>]*>Back to the draft</);
  assert.doesNotMatch(drafting, /data-btn="tstart"|data-btn="room-set"/, 'nothing to set once it started');
  const building = roomHtml(view(wire({ stage: 'building', players: [P('Ana', { you: true, host: true, done: true }), P('Bo')] })));
  assert.match(building, />Back to your deck</);
  assert.match(building, /You<span class="rmdim">deck in<\/span>[^]*Bo<span class="rmdim">building<\/span>/);
});

test('§4 the view the pick screen and the builder draw from', () => {
  const t = grid();
  const v = roomCubeView(wire({ stage: 'drafting', turn: t, now: 5 }));
  assert.equal(v.turn, t);
  assert.equal(v.phase, 'drafting');
  assert.equal(v.config.name, 'Room QXRT');
  const b = roomCubeView(wire({ stage: 'building', pool: C(0, 45), built: C(0, 30) }, { mode: 'constructed', format: 'sealed' }));
  assert.equal(b.phase, 'building');
  assert.equal(b.config.format, 'sealed');
  assert.equal(b.myPool!.length, 45);
  assert.deepEqual(b.myDeck, { main: C(0, 30), side: [] });
});

const ART = { src: 'a.jpg', card: 'A', focusY: 30 };
const home = (over: Partial<HomeView> = {}, draft: Partial<HomeView['draft']> = {}): HomeView => ({
  account: { resolving: false, me: null }, nameBox: '', signedIn: false, mode: 'draft', format: 'casual', sheet: null,
  draft: { k: 3, els: [], fixedOpen: false, setCount: 35, fixedError: undefined, customError: undefined, custom: false,
    rules: { active: null, rules: { v: 1, simpleOnly: false, query: '', bans: [], preset: null } as never, summary: [], values: [], beginner: false,
      advancedOpen: false, banDraft: '', deckCount: 528, simpleCount: 300, suggestions: '', queryNote: '', pool: '' }, ...draft },
  clock: { mode: 'draft', auto: true, now: 60 * 60_000, byModeMin: 60 }, error: '',
  deckPicker: { current: null, signedIn: false, mine: [], defaults: null, msg: '' }, hasDeck: false,
  competitive: { signedIn: false, decks: null, bestOf: 1, pick: null }, singleCard: null,
  leagueLive: true, challengeLive: true, badges: { alerts: 0, join: 0, updates: 0 },
  slots: { league: '', challenge: '', queue: '', invites: '', yourMatches: '', leagueMatches: '', scpicker: '', info: '', updates: '' },
  art: { backdrop: ART, draft: ART, constructed: ART, league: ART, challenge: ART, queue: ART },
  ...over,
});
const labels = (h: string): string[] => [...h.matchAll(/<div class="ui-setting-row__label">([^<]+)<\/div>/g)].map(m => m[1]!);

test('§5 the home page: Format is one more row', () => {
  const live = homeHtml(home());
  assert.deepEqual(labels(live), ['Format', 'Rules', 'Clock', 'Elements', 'Alternate modes'], 'every row the Draft tab had, and Format');
  assert.match(live, /class="ui-segmented__option on" data-btn="home-dformat"[^>]*data-v="live">Live Draft</);
  assert.match(live, /data-btn="home-cube"/, 'Cube draft is where it was');
  for (const f of ['winston', 'winchester', 'housman', 'grid']) assert.doesNotMatch(live, new RegExp(`data-v="${f}"`), `${f} waits behind More formats`);
  assert.match(live, /<button[^>]*data-btn="home-formats"[^>]*aria-expanded="false"[^>]*>(?:<span>)?More formats/);
  const opened = homeHtml(home({}, { formatsOpen: true }));
  for (const f of ['winston', 'winchester', 'housman', 'grid']) assert.match(opened, new RegExp(`data-v="${f}"`), `${f} once opened`);
  assert.doesNotMatch(opened, /data-btn="home-formats"/);
  const grid = homeHtml(home({}, { format: 'grid' }));
  assert.match(grid, /data-v="housman"/, 'a chosen format keeps the row open');
  assert.deepEqual(labels(grid), ['Format', 'Rules', 'Clock', 'Elements', 'Alternate modes']);
  assert.match(grid, /<button[^>]*data-btn="newgame"[^>]*data-format="grid"[^>]*>Create room</, 'a room, made the usual way');
  assert.match(grid, /title="[^"]*take a row or a column of a 3×3 grid[^"]*"/, 'what the format is, on hover');
  assert.doesNotMatch(grid, /ui-setting-row__hint[^>]*>[^<]*3×3/, 'and not as a line under the row');
  const cons = homeHtml(home({ mode: 'constructed' }));
  assert.deepEqual(labels(cons), ['Format', 'Rules', 'Best of', 'Clock', 'Deck']);
  const sealed = homeHtml(home({ mode: 'constructed', consFormat: 'sealed' }));
  assert.deepEqual(labels(sealed), ['Format', 'Rules', 'Clock'], 'no deck to bring, and one game');
  assert.match(sealed, /<button[^>]*data-btn="newgame"[^>]*data-format="sealed"[^>]*>Create room</);
  assert.doesNotMatch(sealed, /homeplaysub/);
});
