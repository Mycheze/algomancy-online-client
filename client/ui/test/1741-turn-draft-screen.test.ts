/* docs/25 §15 — THE TURN DRAFTS' SCREEN AND FORM, DOM-free.
 *
 * §1 the page's numbers are the server's: pages/cube.ts tableMath and its defaults agree with
 *    server/cube-turns.ts on every format, player count and setting tried
 * §2 a tap: a line or a pile is chosen, the same one again is the move; Housman's two cards then Swap;
 *    Winston's Take and Pass; nothing when it is not my turn, or the line is not legal
 * §3 the band: each format's layout, the moves in the bar, hidden cards never drawn, the title
 * §4 the form: a turn format seats its own players, plays a round robin, and has its own rows;
 *    back to Draft is a full table again
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECK_LIST } from '../../engine/src/cards/registry.ts';
import type { TableConfig, TableFormat, TurnDraftView } from '../../server/cube-types.ts';
import * as S from '../../server/cube-turns.ts';
import * as P from '../pages/cube.ts';
import { NO_CHOICE, turnBandHtml, turnDraftHtml, turnTitleHtml, type TurnPageView } from '../pages/turndraft.ts';
import { draftTable } from './cubedraft-fixture.ts';
import { turnKey, turnTap } from '../cubedraft.ts';

const C = (from: number, n: number): string[] => DECK_LIST.slice(from, from + n);
const seats = (mine: boolean): TurnDraftView['seats'] => [
  { name: 'Ann', me: false, active: !mine, picks: 3 }, { name: 'You', me: true, active: mine, picks: 0 },
];
const grid = (over: Partial<TurnDraftView> = {}): TurnDraftView => ({
  format: 'grid', seats: seats(true), myTurn: true, deadline: null, stack: 100, round: 1, rounds: 18, picks: [], log: [],
  cells: C(40, 9), lines: ['r0', 'r1', 'r2', 'c0', 'c1', 'c2'], ...over,
});
const page = (t: TurnDraftView, over: Partial<TurnPageView> = {}): TurnPageView => ({
  event: 'E', t, choice: NO_CHOICE, sent: false, msLeft: null, split: 0.6, pw: 100, openPicks: null, ...over,
});

test('§1 the page and the server count the same', () => {
  assert.deepEqual(P.TABLE_DEFAULTS, S.TABLE_DEFAULTS);
  assert.deepEqual(P.TABLE_LIMITS, S.TABLE_LIMITS);
  assert.deepEqual(P.TABLE_PLAYERS, S.TABLE_PLAYERS);
  assert.deepEqual(P.TABLE_FORMATS, S.TABLE_FORMATS);
  const tries: Partial<TableConfig>[] = [{}, { grids: 12 }, { perPlayer: 30, piles: 6 }, { rounds: 6, hand: 3, faceUp: 12 }, { grids: 30, perPlayer: 75 }];
  let n = 0;
  for (const f of S.TABLE_FORMATS as TableFormat[]) {
    for (const over of tries) {
      for (const seatsN of [1, 2, 3, 4, 5]) {
        for (const have of [90, 171, 320, 640]) {
          const c = { ...S.TABLE_DEFAULTS, ...over };
          assert.deepEqual(P.tableMath(f, c, seatsN, have), S.tableMath(f, c, seatsN, have), `${f} ${JSON.stringify(over)} ${seatsN} ${have}`);
          n++;
        }
      }
    }
  }
  assert.equal(n, 400);
});

test('§2 a tap chooses, the same tap again moves', () => {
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

test('§3 the band', () => {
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

  const secret = 'Hidden Card Name';
  const ws = turnBandHtml(page({ ...grid(), format: 'winston', myTurn: false, seats: seats(false), look: 0,
    piles: [{ count: 2, cards: null }, { count: 1, cards: null }, { count: 1, cards: null }] }));
  assert.doesNotMatch(ws, /data-card=/, 'face down: no card is drawn');
  assert.doesNotMatch(ws, new RegExp(secret));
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
  assert.match(whole, /class="[^"]*cdpage[^"]*"/, 'the pick screen\'s page');
  assert.match(whole, /<span class="cdclock" role="timer"[^>]*>0:42<\/span>/, 'the clock in the toolbar');
  assert.match(whole, /<section class="ttpool cdpack tdboard tdboard--grid tdmine"/, 'the layout in the band');
});

test('§4 the form', () => {
  const f = P.defaultForm('Ann', 0, 'grid');
  assert.equal(f.format, 'grid');
  assert.equal(f.name, "Ann's Grid");
  assert.deepEqual([f.minPlayers, f.maxPlayers, f.tournament], [2, 3, 'roundrobin']);
  const c = P.formConfig(f);
  assert.deepEqual(c.table, S.TABLE_DEFAULTS);
  P.setFormat(f, 'winston');
  assert.deepEqual([f.minPlayers, f.maxPlayers], [2, 2]);
  P.setFormat(f, 'draft');
  assert.deepEqual([f.minPlayers, f.maxPlayers, f.tournament], [2, 8, 'swiss'], 'back to a full table');
  const g = P.defaultForm('Ann', 0, 'housman');
  const m = P.formMathOf(g);
  assert.equal(m.tableFull!.need, 261, 'four players');
  assert.equal(m.tableLeast!.need, 171, 'two');
  assert.equal(P.formProblem(g, m.pool, m.tableFull!.ok), '');
  const html = P.cubeHtml(P.cubeView({
    code: null, event: null, list: [], listMissed: false, loading: false, signedIn: true, skew: 0, tab: 'standings',
    sheet: { kind: 'new' }, form: g, msg: '', msgTone: 'note', busy: false, arming: null, swapPick: null, banner: null, online: true,
  }));
  for (const label of ['Rounds', 'Hand', 'Face up', 'Exchanges', 'Turn clock']) assert.match(html, new RegExp(`ui-setting-row__label">${label}<`), label);
  assert.doesNotMatch(html, /data-k="tournament"|cube-f-bots|data-k="packs"/, 'no tournament choice, no bots, no packs');
  assert.match(html, /4 players · 261 of the 320 cards · at least 45 each/);
});
