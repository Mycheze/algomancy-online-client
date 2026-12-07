/* CR 104.1b — a drawn game reads as a draw wherever a record is shown:
 * the match history row, the won–lost score, and a deck's record. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameRowsHtml, type MatchRow } from '../account.ts';
import { recordScore, resultWord } from '../util.ts';
import { deckBoxView } from '../pages/decks.ts';

const row = (extra: Partial<MatchRow> = {}): MatchRow => ({
  code: 'QDRW', playedAt: '2026-12-07T12:00:00.000Z', mode: 'constructed', els: ['fire'], turns: 8,
  deckId: null, finished: true, diverged: false, result: 'win', opponent: 'Bob', opponentId: null,
  life: [0, 0], unitsPlayed: 3, spellsPlayed: 2, damageDealt: 30, favoriteElement: 'fire', ...extra,
});

test('BL-79: the match history says Draw for a drawn game, never Loss or ?', () => {
  assert.equal(resultWord('drawn'), 'Draw');
  const html = gameRowsHtml([row({ result: 'drawn' })]);
  assert.match(html, />Draw</);
  assert.ok(!/>(Loss|\?)</.test(html));
});

test('BL-79: a record with draws reads W–L–D, and one without stays W–L', () => {
  assert.equal(recordScore(3, 1, 2), '3–1–2');
  assert.equal(recordScore(3, 1, 0), '3–1');
  assert.equal(recordScore(3, 1), '3–1');
  const deck = { id: 'd', name: 'Even Keel', cards: [] as string[], cover: null };
  assert.equal(deckBoxView({ ...deck, record: { games: 6, wins: 3, losses: 2, draws: 1, unresolved: 0 } }, false).meta, '3W–2L–1D');
  assert.equal(deckBoxView({ ...deck, record: { games: 5, wins: 3, losses: 2, unresolved: 0 } }, false).meta, '3W–2L');
});
