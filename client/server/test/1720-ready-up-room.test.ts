/* Spec 27 §15: the ready-up room. The host owns the settings and the others
 * follow them; every player makes their own choice and readies; the elements
 * are settled once, at the start, by the method the host chose. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import type { Element } from '../../engine/src/types.ts';
import { resolveElements, elementCount, TOP_N } from '../elements.ts';
import {
  canStart, capacity, closePregame, hostOf, hostSeatOp, joinPregame, leavePregame, openPregame, pregameView,
  present, setChoice, setDeck, setHostElements, setReady, setSetting, type Pregame,
} from '../pregame.ts';

const sock = (): WebSocket => ({ readyState: 1 }) as unknown as WebSocket;
let codes = 0;
const room = (o: Partial<Parameters<typeof openPregame>[1]> = {}): Pregame =>
  openPregame(`RU${codes++}`, { mode: 'draft', competitive: false, clock: null, ...o });
const sit = (pg: Pregame, name: string, user: string | null = null): WebSocket => {
  const ws = sock();
  joinPregame(pg, ws, name, user, null, '{}', null);
  return ws;
};

test('spec 27: elements — three for two or three players, four for four', () => {
  assert.deepEqual([2, 3, 4].map(elementCount), [3, 3, 4]);
});

test('spec 27: One each — every pick is in, a repeat counts once, the rest are drawn', () => {
  const els = resolveElements({ method: 'pick', choices: [{ pick: 'fire' }, { pick: 'fire' }, { pick: 'dark' }],
    hostEls: [], history: [], count: 3, rng: 7 });
  assert.equal(els.length, 3);
  assert.ok(els.includes('fire') && els.includes('dark'));
  const four = resolveElements({ method: 'pick', choices: [{ pick: 'fire' }, { pick: 'water' }, { pick: 'wood' }, { pick: 'light' }],
    hostEls: [], history: [], count: 4, rng: 7 });
  assert.deepEqual(new Set(four), new Set<Element>(['fire', 'water', 'wood', 'light']));
});

test('spec 27: Ranked vote — top three score 3, 2, 1; the highest totals are in', () => {
  assert.equal(TOP_N, 3);
  const els = resolveElements({ method: 'rank', hostEls: [], history: [], count: 3, rng: 11, choices: [
    { top: ['fire', 'water', 'earth'] }, { top: ['fire', 'water', 'metal'] }, { top: ['water', 'fire', 'dark'] },
  ] });
  // fire 3+3+2 = 8, water 2+2+3 = 7, then earth/metal/dark 1 each: one of them, at random
  assert.ok(els.includes('fire') && els.includes('water'));
  assert.equal(els.filter(e => ['earth', 'metal', 'dark'].includes(e)).length, 1);
});

test('spec 27: Host picks and Something new', () => {
  assert.deepEqual(resolveElements({ method: 'host', hostEls: ['wood', 'fire', 'dark'], choices: [], history: [], count: 3, rng: 1 }),
    ['fire', 'wood', 'dark']);
  const history = [
    { els: ['fire', 'water', 'earth'] as Element[], playedAt: '2026-11-01' },
    { els: ['fire', 'water', 'wood'] as Element[], playedAt: '2026-11-02' },
    { els: ['fire', 'metal', 'earth'] as Element[], playedAt: '2026-11-03' },
  ];
  // light and dark never played, then wood or metal (once each)
  const els = resolveElements({ method: 'new', hostEls: [], choices: [], history, count: 3, rng: 5 });
  assert.ok(els.includes('light') && els.includes('dark'));
  assert.ok(!els.includes('fire'));
});

test('spec 27: only the host sets the room, and a change unreadies everyone', () => {
  const pg = room();
  const a = sit(pg, 'Ana'), b = sit(pg, 'Bo');
  assert.equal(hostOf(pg)!.name, 'Ana');
  assert.throws(() => setSetting(b, 'method', 'rank'), /only the host/);
  setChoice(b, { pick: 'fire' });
  setReady(b, true);
  assert.equal(present(pg)[1]!.ready, true);
  setSetting(a, 'clock', 45 * 60_000);
  assert.equal(present(pg)[1]!.ready, false, 'a setting change unreadies');
  setSetting(a, 'method', 'rank');
  assert.deepEqual(present(pg)[1]!.choice, {}, 'a new method clears the old choices');
});

test('spec 27: a player readies only once their part is done; the host starts when everyone is', () => {
  const pg = room();
  const a = sit(pg, 'Ana');
  assert.match(canStart(pg)!, /one more player/);
  const b = sit(pg, 'Bo');
  assert.throws(() => setReady(b, true), /pick first/);
  setChoice(b, { pick: 'water' });
  setReady(b, true);
  assert.match(canStart(pg)!, /pick first/, 'the host has not picked');
  setChoice(a, { pick: 'fire' });
  assert.equal(canStart(pg), null);
  setSetting(a, 'method', 'host');
  assert.match(canStart(pg)!, /pick 3 elements/);
  setHostElements(a, ['fire', 'water', 'dark']);
  setChoice(b, {});
  setReady(b, true);
  assert.equal(canStart(pg), null);
});

test('spec 27: a choice is never shown to the other players', () => {
  const pg = room();
  sit(pg, 'Ana');
  const b = sit(pg, 'Bo');
  setChoice(b, { pick: 'dark' });
  const view = JSON.stringify(pregameView(pg, present(pg)[0]!.ws!));
  assert.ok(!view.includes('dark'), 'the host cannot see what Bo picked');
  assert.equal(pregameView(pg, b).mine.choice.pick, 'dark');
});

test('spec 27: duels — a Best of 3 or Competitive constructed match, and custom rules, seat two', () => {
  const pg = room({ mode: 'constructed' });
  const a = sit(pg, 'Ana');
  sit(pg, 'Bo');
  assert.equal(capacity(pg), 4);
  setSetting(a, 'bestOf', 3);
  assert.equal(capacity(pg), 2);
  assert.throws(() => sit(pg, 'Cy'), /full \(2 players\)/);
  setSetting(a, 'bestOf', 1);
  sit(pg, 'Cy');
  assert.throws(() => setSetting(a, 'bestOf', 3), /two-player setting/);
  const custom = room({ custom: true, customCount: 4 });
  sit(custom, 'A'); sit(custom, 'B');
  assert.equal(capacity(custom), 2);
  assert.equal(pregameView(custom, present(custom)[0]!.ws!).elements, 4);
});

test('spec 27: the host leaves, the next seat clockwise stands in; back, they are host again', () => {
  const pg = room();
  const a = sit(pg, 'Ana'), b = sit(pg, 'Bo');
  sit(pg, 'Cy');
  leavePregame(a);
  assert.equal(hostOf(pg)!.name, 'Bo');
  assert.equal(pregameView(pg, b).host, true);
  const a2 = sock();
  joinPregame(pg, a2, 'Ana', null, null, '{}', null);
  assert.equal(hostOf(pg)!.name, 'Ana', 'a reload takes the seat and the host back');
  assert.equal(present(pg).length, 3, 'and seats nobody twice');
});

test('spec 27: the host removes a player, who cannot come back; make host; move and shuffle', () => {
  const pg = room();
  const a = sit(pg, 'Ana');
  sit(pg, 'Bo', 'u-bo');
  sit(pg, 'Cy');
  assert.throws(() => hostSeatOp(present(pg)[1]!.ws!, 'shuffle'), /only the host/);
  const { removed } = hostSeatOp(a, 'remove', 1);
  assert.equal(removed!.name, 'Bo');
  assert.throws(() => joinPregame(pg, sock(), 'Bo', 'u-bo', null, '{}', null), /removed you/);
  hostSeatOp(a, 'move', 0, 1);
  assert.deepEqual(present(pg).map(p => p.name), ['Cy', 'Ana']);
  hostSeatOp(a, 'makehost', 0);
  assert.equal(hostOf(pg)!.name, 'Cy');
  hostSeatOp(present(pg)[0]!.ws!, 'shuffle');
  assert.equal(present(pg).length, 2);
});

test('spec 27: two people with one name are shown apart; a constructed player brings a deck', () => {
  const pg = room({ mode: 'constructed' });
  sit(pg, 'Gember');
  const b = sit(pg, 'Gember');
  assert.deepEqual(present(pg).map(p => p.name), ['Gember', 'Gember 2']);
  assert.throws(() => setReady(b, true), /deck first/);
  setDeck(b, { cards: ['Ignis Sprite'], id: null, name: 'Test' });
  setReady(b, true);
  assert.equal(pregameView(pg, b).mine.deckName, 'Test');
  assert.equal(closePregame(pg).length, 2);
});
