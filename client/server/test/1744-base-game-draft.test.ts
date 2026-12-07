/* A draft on the base game alone: every Light & Dark card has the light or dark faction, so a
 * base-game draft is one whose elements never include either. Every way a draft's elements are
 * chosen honours it — the two-player lobby's methods, the ready-up room's methods and its host's
 * and players' picks — and the room keeps it through a rematch and a restart. It is not custom
 * rules: the room carries no `custom`, so the game counts like any other. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import type { Element } from '../../engine/src/types.ts';
import { resolveTrio, sanitizeSubmission, setElements, submissionReady, methodBlurbs, type TrioMethod } from '../trio.ts';
import { resolveElements, type ElementMethod } from '../elements.ts';
import { joinPregame, openPregame, setChoice, setHostElements, setSetting, type Pregame } from '../pregame.ts';

const DIR = mkdtempSync(join(tmpdir(), 'algo-1744-'));
process.env['ALGO_GAMES_DIR'] = DIR;
type Rooms = typeof import('../rooms.ts');
const fresh = (): Promise<Rooms> => import(`../rooms.ts?r1744=${Math.random()}`) as Promise<Rooms>;
const R = await fresh();

const LD = (els: readonly Element[]): boolean => els.includes('light') || els.includes('dark');

test('BL-54: a base-game set is the five base elements, and every element when a game wants more', () => {
  assert.deepEqual(setElements('base'), ['fire', 'water', 'earth', 'wood', 'metal']);
  assert.equal(setElements('all').length, 7);
  assert.equal(setElements(undefined).length, 7);
  assert.equal(setElements('base', 6).length, 7, 'six elements cannot come from five');
});

test('BL-54: no lobby method draws Light or Dark on the base game', () => {
  const methods: TrioMethod[] = ['pick-one', 'fresh', 'rank', 'random'];
  const pool = setElements('base');
  for (const method of methods) {
    for (let rng = 1; rng <= 60; rng++) {
      const submissions = [
        sanitizeSubmission(method === 'rank' ? { ranking: ['light', 'dark', 'fire'] } : { element: 'light' }, method, pool),
        sanitizeSubmission(method === 'rank' ? { ranking: ['dark', 'water'] } : { element: 'dark' }, method, pool),
      ] as [ReturnType<typeof sanitizeSubmission>, ReturnType<typeof sanitizeSubmission>];
      for (const count of [2, 3, 4]) {
        const r = resolveTrio({ method, submissions, names: ['A', 'B'], history: [], rng, count, cardSet: 'base' });
        assert.equal(r.els.length, count);
        assert.ok(!LD(r.els), `${method} ${rng} ${count}: ${r.els.join('+')}`);
      }
    }
  }
  // and the same lobby with every set does reach them
  let reached = false;
  for (let rng = 1; rng <= 60 && !reached; rng++) {
    reached = LD(resolveTrio({ method: 'random', submissions: [{}, {}], names: ['A', 'B'], history: [], rng }).els);
  }
  assert.ok(reached, 'the guard can fail: all seven are drawn from without it');
});

test('BL-54: a lobby pick of Light or Dark is refused on the base game; a ranking is five long', () => {
  const pool = setElements('base');
  assert.deepEqual(sanitizeSubmission({ element: 'dark' }, 'pick-one', pool), {});
  assert.ok(!submissionReady({ element: 'light' }, 'pick-one', pool));
  const ranking = sanitizeSubmission({ ranking: ['metal', 'light'] }, 'rank', pool).ranking!;
  assert.deepEqual(ranking, ['metal', 'fire', 'water', 'earth', 'wood']);
  assert.ok(submissionReady({ ranking }, 'rank', pool));
  assert.match(methodBlurbs(3, 'base').rank, /all five/);
  assert.match(methodBlurbs(3).rank, /all seven/);
});

test('BL-54: no ready-up room method draws Light or Dark on the base game', () => {
  const methods: ElementMethod[] = ['pick', 'rank', 'host', 'random', 'new'];
  const history = [{ els: ['fire', 'water', 'earth'] as Element[], playedAt: '2026-12-01' }];
  for (const method of methods) {
    for (let rng = 1; rng <= 60; rng++) {
      for (const count of [2, 3, 4, 5]) {
        const els = resolveElements({ method, cardSet: 'base', count, rng, history,
          hostEls: (['light', 'fire', 'water', 'earth', 'wood'] as Element[]).slice(0, count),
          choices: [{ pick: 'light', top: ['light', 'dark', 'fire'] }, { pick: 'dark', top: ['dark', 'light', 'water'] }] });
        assert.equal(els.length, count);
        assert.ok(!LD(els), `${method} ${rng} ${count}: ${els.join('+')}`);
      }
    }
  }
  // 'new' with every set prefers the two never played here
  assert.ok(LD(resolveElements({ method: 'new', count: 3, rng: 1, history, hostEls: [], choices: [] })));
});

const sock = (): WebSocket => ({ readyState: 1 }) as unknown as WebSocket;
let codes = 0;
const sit = (pg: Pregame, name: string): WebSocket => {
  const ws = sock();
  joinPregame(pg, ws, name, null, null, '{}', null);
  return ws;
};

test('BL-54: the ready-up room opens on the home page\'s sets, and its host may change them', () => {
  const pg = openPregame(`BG${codes++}`, { mode: 'draft', competitive: false, clock: null, cardSet: 'base', els: ['light', 'fire', 'water'] });
  assert.equal(pg.settings.cardSet, 'base');
  assert.deepEqual(pg.settings.hostEls, ['fire', 'water'], 'a fixed pick outside the sets is not kept');
  const host = sit(pg, 'Ann'), guest = sit(pg, 'Bo');
  setChoice(guest, { pick: 'dark' });
  assert.deepEqual(pg.players[1]!.choice, {}, 'a player cannot pick Dark');
  setHostElements(host, ['light', 'metal', 'wood']);
  assert.deepEqual(pg.settings.hostEls, ['metal', 'wood']);

  setSetting(host, 'cardSet', 'all');
  assert.equal(pg.settings.cardSet, 'all');
  setChoice(guest, { pick: 'dark', top: ['dark', 'light', 'fire'] });
  assert.deepEqual(pg.players[1]!.choice, { pick: 'dark', top: ['dark', 'light', 'fire'] });
  setSetting(host, 'cardSet', 'base');
  assert.deepEqual(pg.players[1]!.choice, { top: ['fire'] }, 'switching to the base game takes Light and Dark out of every choice');
  assert.throws(() => setSetting(guest, 'cardSet', 'all'), /host/);
  assert.equal(openPregame(`BG${codes++}`, { mode: 'draft', competitive: false, clock: null }).settings.cardSet, 'all');
});

test('BL-54: custom rules on six elements cannot be the base game', () => {
  const pg = openPregame(`BG${codes++}`, { mode: 'draft', competitive: false, clock: null, cardSet: 'base', custom: true, customCount: 6 });
  assert.equal(pg.settings.cardSet, 'all');
  const host = sit(pg, 'Ann');
  assert.throws(() => setSetting(host, 'cardSet', 'base'), /five elements/);
});

test('BL-54: a two-player base-game room keeps its sets through a rematch and a restart, and is not custom', async () => {
  R.reserveRoomCode('BGRM');
  assert.ok(R.settleReservation('BGRM', ['fire', 'water', 'earth'], 'base'));
  const room = R.joinableRoom('BGRM', 'draft')!;
  assert.equal(room.cardSet, 'base');
  assert.equal(room.custom, undefined, 'not custom rules: it counts toward stats');
  assert.deepEqual(room.els, ['fire', 'water', 'earth']);

  const next = R.createRematch(room, 'BGRN');
  assert.equal(next.cardSet, 'base');
  assert.ok(R.roomLobby(next), 'a rematch chooses again');
  R.setLobbyMethod(next, 'pick-one');
  R.setLobbySubmission(next, 0, { element: 'light' }, true);
  assert.equal(R.roomLobby(next)!.locked[0], false, 'Light cannot be locked in');
  R.setLobbySubmission(next, 0, { element: 'fire' }, true);
  R.setLobbySubmission(next, 1, { element: 'metal' }, true);

  const R2 = await fresh();
  R2.restoreRooms();
  const back = R2.getRoom('BGRN')!;
  assert.equal(back.cardSet, 'base', 'the sets survive a restart');
  const result = R2.resolveLobby(back, [])!;
  assert.ok(result && !LD(result.els), result?.els.join('+'));

  // a room made without the setting has none
  R.reserveRoomCode('BGAL');
  R.settleReservation('BGAL', ['light', 'water', 'earth']);
  assert.equal(R.joinableRoom('BGAL', 'draft')!.cardSet, undefined);
});
