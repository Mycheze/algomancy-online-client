/* CR 104.1b — a drawn game in the records: over, nobody won, and never a loss.
 *
 *   §1 the summary of a drawn game is finished with no winner
 *   §2 the room stamps the draw and its saved file keeps it
 *   §2b past the restore window it is left as a finished game, not closed as idle
 *   §3 the profile, the head-to-head, the match history and the deck record
 *      count it as a draw, and the win streak goes through it untouched
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// rooms.ts and accounts.ts write under var/ unless pointed elsewhere first
const SCRATCH = mkdtempSync(join(tmpdir(), 'algo-draws-test-'));
const GAMES = join(SCRATCH, 'games');
process.env['ALGO_GAMES_DIR'] = GAMES;
process.env['ALGO_ACCOUNTS_FILE'] = join(SCRATCH, 'accounts.json');

const { createRoom, stampResult, dropRoom, closedNotice, restoreRooms } = await import('../rooms.ts');
const { summarizeGame, isDraw } = await import('../stats.ts');
const { loadAccounts, register, stashHistory, foldProfiles, accountById, recentGames } = await import('../accounts.ts');
const { createDeck, deckRecords } = await import('../collection.ts');
const { defaultDecks } = await import('../decks.ts');

test('BL-79 §1: a game stamped drawn is summarized as finished, with no winner', () => {
  const s = summarizeGame({ code: 'DRWA', seed: 7, mode: 'shared', names: ['a', 'b'], actions: [], drawn: true });
  assert.equal(s.finished, true);
  assert.equal(s.winner, null);
  assert.equal(isDraw(s), true);
  assert.deepEqual(s.seats.map(x => x.won), [false, false]);
  const open = summarizeGame({ code: 'DRWB', seed: 7, mode: 'shared', names: ['a', 'b'], actions: [] });
  assert.equal(open.finished, false, 'a game with no result stamped and none reached is still unknown');
  assert.equal(isDraw(open), false);
});

test('BL-79 §2: a drawn room stamps the draw, and its file keeps it', () => {
  const room = createRoom('DRWC', 11, ['a', 'b'], 'shared');
  stampResult(room);
  assert.equal(room.drawn, undefined, 'a game in progress is not drawn');
  room.state.players[0]!.life = 0;
  room.state.players[1]!.life = 0;
  room.state.winner = null;
  room.state.phase = 'gameover';
  stampResult(room);
  assert.equal(room.drawn, true);
  assert.equal(room.winner, null);
  dropRoom('DRWC');
  const saved = JSON.parse(readFileSync(join(GAMES, 'DRWC.json'), 'utf8')) as { drawn?: boolean; winner: unknown };
  assert.equal(saved.drawn, true);
  assert.equal(saved.winner, null);
  assert.match(closedNotice('DRWC') ?? '', /it was a draw/);
});

test('BL-79 §2b: a drawn file a month old stays a finished game; an unfinished one is closed', () => {
  createRoom('DRWD', 12, ['a', 'b'], 'shared');
  dropRoom('DRWD');
  restoreRooms(Date.now() + 30 * 24 * 3600_000);
  const read = (code: string): { closed?: unknown; drawn?: boolean } =>
    JSON.parse(readFileSync(join(GAMES, `${code}.json`), 'utf8')) as { closed?: unknown; drawn?: boolean };
  assert.equal(read('DRWC').closed, undefined, 'the drawn game is not closed as idle');
  assert.equal(read('DRWC').drawn, true);
  assert.notEqual(read('DRWD').closed, undefined, 'the control: an unfinished game is');
  assert.match(closedNotice('DRWC') ?? '', /it was a draw/);
});

test('BL-79 §3: the records count a drawn game as a draw, never a loss', () => {
  loadAccounts();
  const me = register('Drawer79', 'a good password');
  const them = register('Other79', 'a good password');
  assert.ok(me.ok && them.ok);
  if (!me.ok || !them.ok) return;
  const deck = createDeck(me.account, { name: 'Even Keel', cards: defaultDecks()[0]!.cards });
  assert.ok(deck.ok);
  if (!deck.ok) return;

  const seat = (won: boolean): unknown => ({
    name: 'x', won, lifeLeft: 0, lifeLost: 20, cardElements: {}, recycled: {}, cards: {},
    unitsPlayed: 0, spellsPlayed: 0, tokensCast: 0, modsApplied: 0, cardsDrafted: 0,
    resourcesActivated: 0, abilitiesActivated: 0, attacksDeclared: 0, unitsAttackedWith: 0,
    damageDealt: 0, unitsLost: 0, unitsKilled: 0,
  });
  const row = (code: string, day: number, winner: 0 | 1 | null): unknown => ({
    code, playedAt: `2026-12-0${day}T00:00:00.000Z`, recordedAt: new Date().toISOString(),
    mode: 'constructed', els: ['fire'], finished: true, winner, turns: 9, diverged: false,
    users: [me.account.id, them.account.id], deckIds: [deck.deck.id, null], names: ['Drawer79', 'Other79'],
    seats: [seat(winner === 0), seat(winner === 1)],
  });
  stashHistory(row('DRW1', 1, 0) as never);
  stashHistory(row('DRW2', 2, 0) as never);
  stashHistory(row('DRW3', 3, null) as never);
  stashHistory(row('DRW4', 4, 0) as never);
  foldProfiles();

  const p = accountById(me.account.id)!.profile;
  assert.deepEqual([p.games, p.wins, p.losses, p.draws, p.unresolved], [4, 3, 0, 1, 0]);
  assert.equal(p.streak, 3, 'the draw neither broke the streak nor added to it');
  assert.deepEqual(p.opponents[them.account.id], { games: 4, wins: 3, losses: 0, draws: 1 });
  const theirs = accountById(them.account.id)!.profile;
  assert.deepEqual([theirs.wins, theirs.losses, theirs.draws], [0, 3, 1]);

  const history = recentGames(me.account.id);
  assert.equal(history.find(g => g.code === 'DRW3')?.result, 'drawn');
  assert.equal(history.find(g => g.code === 'DRW1')?.result, 'win');

  const rec = deckRecords(me.account)[deck.deck.id]!;
  assert.deepEqual([rec.games, rec.wins, rec.losses, rec.draws, rec.unresolved], [4, 3, 0, 1, 0]);
});
