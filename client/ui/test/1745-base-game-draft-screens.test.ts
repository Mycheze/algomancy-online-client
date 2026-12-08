/* A draft on the base game alone, on the three screens that choose a draft's elements (DOM-free):
 * the home page's Draft tab (Sets, under More settings; the chips and the 🎲 of "Pick now"; the
 * Create buttons that carry it), the ready-up room (the host's Sets row, a guest's chip, the
 * element tiles) and the two-player lobby a rematch opens (the chips, the ranking's length). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeHtml, type HomeView } from '../pages/home.ts';
import { roomHtml, type RoomView, type RoomWire } from '../pages/room.ts';
import { lobbyHtml, type LobbyView } from '../pages/lobby.ts';
import type { CustomRulesView } from '../pages/customrules.ts';
import type { CustomRules } from '../customrules.ts';
import { DEAL_DEFAULTS } from '../../engine/src/draftdeal.ts';

const STANDARD = { v: 1, ...DEAL_DEFAULTS, simpleOnly: false, query: '', bans: [], preset: null } as CustomRules;
const RULES: CustomRulesView = {
  active: null, rules: STANDARD, summary: [], values: [], beginner: false, advancedOpen: false, banDraft: '',
  deckCount: 528, simpleCount: 300, suggestions: '', queryNote: '', pool: '',
};
const ART = { src: 'a.jpg', card: 'A', focusY: 30 };
function home(draft: Partial<HomeView['draft']> = {}): string {
  return homeHtml({
    account: { resolving: false, me: null }, nameBox: '', signedIn: false, mode: 'draft', format: 'casual', sheet: null,
    draft: { k: 3, els: [], fixedOpen: false, setCount: 35, fixedError: undefined, customError: undefined, custom: false, rules: RULES, ...draft },
    clock: { mode: 'draft', auto: true, now: 60 * 60_000, byModeMin: 60 }, error: '',
    deckPicker: { current: null, signedIn: false, mine: [], defaults: null, msg: '' }, hasDeck: false,
    competitive: { signedIn: false, decks: null, bestOf: 1, pick: null }, singleCard: null,
    leagueLive: true, challengeLive: true, badges: { alerts: 0, join: 0, updates: 0 },
    slots: { league: '', challenge: '', queue: '', invites: '', yourMatches: '', leagueMatches: '', scpicker: '', info: '', updates: '' },
    art: { backdrop: ART, draft: ART, constructed: ART, league: ART, challenge: ART, queue: ART },
  });
}
const tag = (h: string, btn: string): string[] => [...h.matchAll(new RegExp(`<button[^>]*data-btn="${btn}"[^>]*>`, 'g'))].map(m => m[0]);
const LD = /data-el="(light|dark)"/;

test('BL-54: the Draft tab offers Sets under More settings, and the base game counts as a change', () => {
  const open = home({ more: true });
  const sets = tag(open, 'home-sets');
  assert.equal(sets.length, 2);
  assert.match(sets[0]!, /aria-pressed="true"[^>]*data-v="all"/, 'with Light & Dark by default');
  assert.match(tag(home({ more: true, cardSet: 'base' }), 'home-sets')[1]!, /aria-pressed="true"[^>]*data-v="base"/);
  assert.doesNotMatch(tag(home(), 'home-more')[0]!, /changed/);
  const shut = /<button[^>]*data-btn="home-more"[^>]*>[^]*?<\/button>/.exec(home({ cardSet: 'base' }))![0];
  assert.match(shut, /1 changed/, 'shut, the base game is not hidden');
  assert.match(shut, /title="Base game only"/);
});

test('BL-54: on the base game, Pick now has no Light or Dark chip and Create says so', () => {
  const all = home({ fixedOpen: true, els: ['fire', 'water', 'earth'] });
  assert.equal(tag(all, 'eltoggle').length, 7);
  assert.doesNotMatch(tag(all, 'newgame').join(''), /data-sets/);
  const base = home({ fixedOpen: true, els: ['fire', 'water', 'earth'], cardSet: 'base' });
  assert.equal(tag(base, 'eltoggle').length, 5);
  assert.doesNotMatch(tag(base, 'eltoggle').join(''), LD);
  assert.match(tag(base, 'newgame')[0]!, /data-sets="base"/, 'the picked elements\' Create');
  assert.match(tag(home({ cardSet: 'base' }), 'newgame')[0]!, /data-sets="base"/, 'choose in the room');
  assert.match(tag(home({ cardSet: 'base', format: 'winston' }), 'newgame')[0]!, /data-format="winston"[^>]*data-sets="base"/, 'a turn draft');
});

const P = (name: string, o: Partial<RoomWire['players'][number]> = {}): RoomWire['players'][number] =>
  ({ name, fav: null, ready: false, you: false, host: false, signedIn: false, done: false, ...o });
const room = (settings: Partial<RoomWire['settings']>, host = true): string => roomHtml({
  room: {
    pregame: true, code: 'QXRT', custom: false, capacity: 4, elements: 3, host, blocked: null,
    settings: { mode: 'draft', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [], ...settings },
    players: host ? [P('Ana', { you: true, host: true }), P('Bo')] : [P('Ana', { host: true }), P('Bo', { you: true })],
    mine: { choice: {}, deckId: null, deckName: null }, named: false,
  },
  chrome: { signedIn: false, alerts: 0 }, friendsHtml: '', signedIn: false, inviteOpen: false,
  menuFor: null, decks: null, deckKey: null, error: '', settingsOpen: true,
} as RoomView);

test('BL-54: the ready-up room\'s host sets Sets; on the base game nobody is offered Light or Dark', () => {
  const sets = tag(room({}), 'room-set').filter(b => /data-key="cardSet"/.test(b));
  assert.equal(sets.length, 2, 'the host has the row');
  assert.equal(tag(room({}), 'room-el').length, 7);
  const base = room({ cardSet: 'base' });
  assert.equal(tag(base, 'room-el').length, 5);
  assert.doesNotMatch(tag(base, 'room-el').join(''), LD);
  assert.equal(tag(room({ cardSet: 'base', method: 'host' }), 'room-el').length, 5, 'the host\'s own pick too');
  assert.equal(tag(room({ cardSet: 'base', format: 'sealed', mode: 'constructed' }), 'room-el').length, 5, 'a sealed cube too');
  const guest = room({ cardSet: 'base' }, false);
  assert.match(guest, /<span class="rmchip">Base game<\/span>/, 'a guest sees it');
  assert.equal(tag(guest, 'room-el').length, 5);
  assert.doesNotMatch(room({}, false), /Base game/);
  assert.doesNotMatch(room({ cardSet: 'base', format: 'prebuilt', mode: 'constructed' }), /data-key="cardSet"/, 'a brought deck chooses no elements');
});

test('BL-54: a rematch\'s lobby on the base game offers five elements', () => {
  const view = (method: string, elements?: string[]): LobbyView => ({
    lobby: { method, methods: [{ id: method, label: 'x', blurb: 'y' }], locked: [false, false], mine: {}, ...(elements ? { elements } : {}) },
    seat: 0, names: ['Ann', 'Bo'], peers: [true, true], room: 'QXZZ', link: 'http://x/?room=QXZZ&seat=1',
    friends: '', pick: null, ready: false, ranking: [], chrome: { signedIn: true, alerts: 0 },
  });
  const five = ['fire', 'water', 'earth', 'wood', 'metal'];
  assert.equal(tag(lobbyHtml(view('pick-one')), 'lobby-pick').length, 7);
  assert.equal(tag(lobbyHtml(view('pick-one', five)), 'lobby-pick').length, 5);
  assert.doesNotMatch(lobbyHtml(view('pick-one', five)), LD);
  assert.match(lobbyHtml(view('rank', five)), /0\/5 ranked/);
  assert.match(lobbyHtml(view('pick-one', five)), /base game/);
  assert.doesNotMatch(lobbyHtml(view('pick-one')), /base game/);
});
