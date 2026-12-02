import { DECK_LIST } from '../../../engine/src/cards/registry.ts';
import type { TurnDraftView } from '../../../server/cube-types.ts';
import { NO_CHOICE, turnDraftHtml, type TurnPageView } from '../../../ui/pages/turndraft.ts';
import { draftTable } from '../../../ui/test/cubedraft-fixture.ts';
import { CHROME, page } from './_page.ts';

/* The turn drafts' pick screen (pages/turndraft.ts, docs/25 §15), from made-up views: the shared
 * layout in the band — a grid with a row chosen, Winchester's fanned piles, Winston's face-down piles
 * with the one I look at, Housman's face-up cards over my hand — and the deck table under it. */

const C = (from: number, n: number): string[] => DECK_LIST.slice(from, from + n);
const PICKS = C(0, 9);
const seats = (mine: boolean, open?: string[]): TurnDraftView['seats'] => [
  { name: 'Ann', me: false, active: !mine, picks: 9, ...(open ? { open } : {}) },
  { name: 'You', me: true, active: mine, picks: 9 },
];
const base = (over: Partial<TurnDraftView>): TurnDraftView => ({
  format: 'grid', seats: seats(true), myTurn: true, deadline: null, stack: 120, round: 4, rounds: 18, picks: PICKS, log: ['Ann took the left column (3 cards)'],
  ...over,
});
const view = (t: TurnDraftView, over: Partial<TurnPageView> = {}): TurnPageView => ({
  event: "Mycheze's cube", t, choice: NO_CHOICE, sent: false, msLeft: 42_000, split: 0.7, pw: 112, openPicks: null, ...over,
});
const table = () => ({ ...draftTable(PICKS, [], []), chrome: CHROME });

export default { title: 'Pages/Turn drafts', parameters: { layout: 'fullscreen' } };

export const Grid = {
  name: 'Grid: my turn, the middle row chosen',
  render: () => page(turnDraftHtml(view(base({ cells: C(40, 9), lines: ['r0', 'r1', 'r2', 'c0', 'c1', 'c2'], seats: seats(true, C(60, 9)) }),
    { choice: { ...NO_CHOICE, line: 'r1' } }), table())),
};
export const GridSecond = {
  name: 'Grid: the second pick, from what is left; their picks open',
  render: () => {
    const cells = C(40, 9).map((c, i) => (i < 3 ? null : c));
    return page(turnDraftHtml(view(base({ cells, lines: ['r1', 'r2', 'c0', 'c1', 'c2'], seats: seats(true, C(60, 12)) }), { openPicks: 'Ann' }), table()));
  },
};
export const GridWaiting = {
  name: 'Grid: Ann is choosing',
  render: () => page(turnDraftHtml(view(base({ cells: C(40, 9), lines: [], myTurn: false, seats: seats(false, C(60, 9)) })), table())),
};
export const Winchester = {
  name: 'Winchester: four piles, the third chosen',
  render: () => page(turnDraftHtml(view(base({
    format: 'winchester', stack: 52, rounds: 0, round: 1, seats: seats(true, C(60, 7)),
    piles: [C(40, 3), C(43, 1), C(44, 5), C(49, 2)].map(p => ({ count: p.length, cards: p })),
  }), { choice: { ...NO_CHOICE, pile: 2 }, split: 0.6, pw: 120 }), table())),
};
export const Winston = {
  name: 'Winston: looking at pile 2',
  render: () => page(turnDraftHtml(view(base({
    format: 'winston', stack: 61, rounds: 0, round: 1, look: 1,
    piles: [{ count: 2, cards: null }, { count: 3, cards: C(40, 3) }, { count: 1, cards: null }],
  }), { split: 0.58, pw: 120 }), table())),
};
export const Housman = {
  name: 'Housman: a hand card and a face-up card chosen',
  render: () => page(turnDraftHtml(view(base({
    format: 'housman', stack: 133, round: 2, rounds: 9, faceUp: C(40, 9), hand: C(50, 5), myExchanges: 2,
  }), { choice: { ...NO_CHOICE, give: C(50, 5)[1]!, take: C(40, 9)[4]! }, split: 0.62, pw: 104 }), table())),
};
export const Over = {
  name: 'The draft is over',
  render: () => page(turnDraftHtml(view(base({ cells: [], lines: [], myTurn: false, seats: [
    { name: 'Ann', me: false, active: false, picks: 45 }, { name: 'You', me: true, active: false, picks: 45 }] }), { msLeft: null }), table())),
};
