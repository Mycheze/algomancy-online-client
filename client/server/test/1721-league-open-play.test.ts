/* 1721 — AN OPEN-PLAY SEASON, AND A RANKED-CHOICE LEAGUE ROOM.
 *
 * An open-play season has no pairings: from week 1 until the final, any two
 * entrants may start a league game, as often as they like (one unfinished game
 * between the same two at a time). The leaderboard is win rate among the
 * players with at least `minGames` decided games; the top two of those play the
 * final. A season may also fix its draft rooms to ranked-choice elements.
 *
 *   §1  the options are stored, defaulted and shown
 *   §2  ⭐ week 1 pairs nobody; challenges are uncapped, one unfinished per pair
 *   §3  ⭐ a game outlives its week; it stops at the final, and vanishes unplayed
 *   §4  ⭐ the table: win rate among the qualified, the rest below with rank 0
 *   §5  the final is the top two QUALIFIED players
 *   §6  sitting out and re-pairing are refused; late sign-up through week 3
 *   §7  ⭐ the league room's lobby is fixed to ranked choice
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accountByName, register, setLeagueAvailability, setLeagueContact, useAccountsFile, type Account } from '../accounts.ts';
import { GRID_LEN, WEEK_MS, standings, type LeagueMatch } from '../league.ts';
import {
  advance, cancelChallenge, challenge, createSeason, joinSeason, matchToOpen, outboxRows, recordPlayed,
  repairProblem, seasonById, seasonView, setSkip, table, updateSeason, useLeagueFile, type Season,
} from '../league-store.ts';

const dir = mkdtempSync(join(tmpdir(), 'league-open-'));
const restoreAccounts = useAccountsFile(join(dir, 'accounts.json'));
const restoreLeague = useLeagueFile(join(dir, 'league.json'));
test.after(() => { restoreLeague(); restoreAccounts(); rmSync(dir, { recursive: true, force: true }); });

const OPEN = Date.parse('2026-12-05T12:00:00Z');
const WEEK1 = Date.parse('2026-12-07T08:00:00Z');
const HOUR = 3_600_000;

function grid(): string {
  const g = new Array<string>(GRID_LEN).fill('0');
  for (let d = 0; d < 7; d++) for (let h = 18; h < 23; h++) g[d * 24 + h] = '1';
  return g.join('');
}

let n = 0;
function player(): Account {
  const name = `Op${++n}`;
  assert.ok(register(name, 'correct horse battery').ok);
  const a = accountByName(name)!;
  setLeagueAvailability(a, 'Europe/London', grid());
  setLeagueContact(a, `${name.toLowerCase()}_dc`);
  return a;
}

function season(id: string, extra: { minGames?: number; lateUntil?: number } = {}): Season {
  const r = createSeason({
    id, name: `Open ${id}`, signupOpens: new Date(OPEN).toISOString(), start: new Date(WEEK1).toISOString(),
    weeks: 4, perWeek: 2, auto: false, hidden: false, play: 'open', elements: 'rank', ...extra,
  }, OPEN - HOUR);
  assert.ok(r.ok, r.ok ? '' : r.error);
  const s = seasonById(id)!;
  advance(s, OPEN);
  return s;
}

/** a challenge `a` makes against `b`, played out at once with `winner` winning */
function play(s: Season, a: Account, b: Account, winner: Account, at: number): LeagueMatch {
  const r = challenge(s, a, b.id, at);
  assert.ok(r.ok, r.ok ? '' : r.error);
  const m = s.matches.find(x => x.id === r.match)!;
  assert.ok(recordPlayed(m.id, winner.id, `C${m.id}`, at));
  return m;
}

test('league open play §1 the options are stored, defaulted and shown', () => {
  const s = season('op1');
  assert.equal(s.play, 'open');
  assert.equal(s.minGames, 10, 'ten games is the default bar');
  assert.equal(s.elements, 'rank');
  const v = seasonView(s, undefined, { admin: false, now: OPEN });
  assert.equal(v.play, 'open');
  assert.equal(v.minGames, 10);
  assert.equal(v.elements, 'rank');
  const bad = createSeason({
    id: 'op1x', name: 'x', signupOpens: new Date(OPEN).toISOString(), start: new Date(WEEK1).toISOString(),
    weeks: 4, perWeek: 2, auto: false, hidden: true, play: 'open', minGames: 0,
  }, OPEN);
  assert.equal(bad.ok, false, 'a minimum of zero games is refused');
  // a paired season's row is what it always was
  const p = createSeason({
    id: 'op1p', name: 'p', signupOpens: new Date(OPEN).toISOString(), start: new Date(WEEK1).toISOString(),
    weeks: 4, perWeek: 2, auto: false, hidden: true,
  }, OPEN);
  assert.ok(p.ok);
  const row = seasonById('op1p')!;
  assert.equal('play' in row || 'minGames' in row || 'elements' in row, false);
});

test('league open play §2 ⭐ week 1 pairs nobody; challenges are uncapped, one unfinished per pair', () => {
  const s = season('op2');
  const [a, b, c] = [player(), player(), player()];
  for (const p of [a, b, c]) assert.ok(joinSeason(s, p, OPEN).ok);
  advance(s, WEEK1);
  assert.equal(s.matches.length, 0, 'no pairings');
  assert.equal(outboxRows().filter(r => r.season === s.id && (r.kind === 'pairings' || r.kind === 'week-pairings')).length, 0);
  assert.equal(seasonView(s, a, { admin: false, now: WEEK1 }).me!.suggestions.length, 2, 'everybody else is suggested');

  // far past perWeek, against the same opponent, all counted
  for (let i = 0; i < 5; i++) play(s, a, b, i % 2 ? a : b, WEEK1 + i * HOUR);
  const open = challenge(s, a, b.id, WEEK1 + 6 * HOUR);
  assert.ok(open.ok);
  const again = challenge(s, b, a.id, WEEK1 + 6 * HOUR);
  assert.equal(again.ok, false, 'one unfinished game between the same two at a time');
  assert.ok(challenge(s, a, c.id, WEEK1 + 6 * HOUR).ok, 'but another opponent is fine');
  const ids = s.matches.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length, 'match ids are unique');
  assert.ok(ids.every(id => id.startsWith('op2-w1-')));
  const row = table(s).find(r => r.id === a.id)!;
  assert.equal(row.w + row.l, 5, 'every finished game counts');
  const note = outboxRows().filter(r => r.season === s.id && r.kind === 'challenge').at(-1)!;
  assert.equal(note.data['counts'], true, 'the challenge says it counts');
  assert.ok(cancelChallenge(s, a, open.ok ? open.match : '', WEEK1 + 7 * HOUR).ok, 'either player may call one off');
});

test('league open play §3 ⭐ a game outlives its week, and stops at the final', () => {
  const s = season('op3', { minGames: 1 });
  const [a, b, c] = [player(), player(), player()];
  for (const p of [a, b, c]) assert.ok(joinSeason(s, p, OPEN).ok);
  advance(s, WEEK1);
  const r = challenge(s, a, b.id, WEEK1 + WEEK_MS - HOUR);
  assert.ok(r.ok);
  advance(s, WEEK1 + WEEK_MS);
  assert.ok(matchToOpen(s, a, r.ok ? r.match : '').ok, '⭐ still playable in week 2');
  assert.equal(s.matches.find(m => r.ok && m.id === r.match)!.result, undefined, 'and not marked unplayed');
  advance(s, WEEK1 + 2 * WEEK_MS); advance(s, WEEK1 + 3 * WEEK_MS);
  play(s, b, c, b, WEEK1 + 3 * WEEK_MS + 2 * HOUR);
  play(s, a, c, a, WEEK1 + 3 * WEEK_MS + 3 * HOUR);
  assert.ok(challenge(s, c, b.id, WEEK1 + 3 * WEEK_MS + 4 * HOUR).ok, 'a week-4 game nobody finishes');
  advance(s, WEEK1 + 4 * WEEK_MS);   // the final
  assert.equal(s.matches.some(m => !m.final && !m.result), false, '⭐ unfinished games vanish at the final');
  assert.equal(s.matches.some(m => m.result?.outcome === 'unplayed'), false, 'nobody is charged an unplayed');
  assert.equal(challenge(s, a, b.id, WEEK1 + 4 * WEEK_MS + HOUR).ok, false, 'no challenges once the final is on');
});

test('league open play §4 ⭐ the table: win rate among the qualified, the rest below', () => {
  const m = (id: string, a: string, b: string, w: 'a' | 'b'): LeagueMatch =>
    ({ id, week: 1, a, b, windows: [], result: { outcome: w, how: 'played', at: '' } });
  const games: LeagueMatch[] = [];
  let i = 0;
  // volume: 6–4 (10 games). sharp: 3–0 (3 games). steady: 2–1 (3 games)
  for (let k = 0; k < 6; k++) games.push(m(String(i++), 'volume', 'pad', 'a'));
  for (let k = 0; k < 4; k++) games.push(m(String(i++), 'volume', 'pad', 'b'));
  for (let k = 0; k < 3; k++) games.push(m(String(i++), 'sharp', 'pad', 'a'));
  games.push(m(String(i++), 'steady', 'pad', 'a'), m(String(i++), 'steady', 'pad', 'a'), m(String(i++), 'steady', 'pad', 'b'));
  const rows = standings(['volume', 'sharp', 'steady', 'pad', 'idle'], games, { minGames: 3 });
  const by = Object.fromEntries(rows.map(r => [r.id, r]));
  assert.deepEqual(rows.filter(r => r.qualified).map(r => r.id), ['sharp', 'steady', 'volume', 'pad'],
    '⭐ win rate, not points: 3–0 beats 6–4');
  assert.equal(by['sharp']!.rank, 1);
  assert.equal(by['idle']!.qualified, false);
  assert.equal(by['idle']!.rank, 0, 'below the bar has no rank');
  assert.equal(rows.at(-1)!.id, 'idle');
  assert.ok(Math.abs(by['volume']!.pct! - 0.6) < 1e-9);
  // the paired table is untouched by the option
  assert.equal(standings(['volume', 'sharp'], games)[0]!.id, 'volume', 'paired: points still rule');
});

test('league open play §5 the final is the top two QUALIFIED players', () => {
  const s = season('op5', { minGames: 3 });
  const [a, b, c, d] = [player(), player(), player(), player()];
  for (const p of [a, b, c, d]) assert.ok(joinSeason(s, p, OPEN).ok);
  advance(s, WEEK1);
  let t = WEEK1 + HOUR;
  // d: 2–0, the best rate but under the bar. a: 3–0, b: 2–1, c: 1–3
  play(s, d, c, d, t += HOUR); play(s, d, c, d, t += HOUR);
  play(s, a, b, a, t += HOUR); play(s, a, c, a, t += HOUR); play(s, a, b, a, t += HOUR);
  play(s, b, c, b, t += HOUR); play(s, b, c, b, t += HOUR);
  play(s, c, b, c, t += HOUR);
  for (let k = 2; k <= 5; k++) advance(s, WEEK1 + (k - 1) * WEEK_MS);
  const fin = s.matches.find(m => m.final)!;
  assert.deepEqual([fin.a, fin.b].sort(), [a.id, b.id].sort(), 'd is unqualified and out of the final');
  assert.equal(table(s).find(r => r.id === d.id)!.rank, 0);
});

test('league open play §6 no sitting out or re-pairing; late sign-up through week 3', () => {
  const s = season('op6', { lateUntil: 4 });
  const a = player();
  assert.ok(joinSeason(s, a, OPEN).ok);
  assert.equal(setSkip(s, a, 2, true, OPEN).ok, false);
  advance(s, WEEK1);
  assert.match(repairProblem(s)!, /no pairings/);
  advance(s, WEEK1 + WEEK_MS); advance(s, WEEK1 + 2 * WEEK_MS);
  assert.equal(s.phase, 3);
  assert.ok(joinSeason(s, player(), WEEK1 + 2 * WEEK_MS + HOUR).ok, 'joining in week 3 is fine');
  advance(s, WEEK1 + 3 * WEEK_MS);
  assert.equal(joinSeason(s, player(), WEEK1 + 3 * WEEK_MS + HOUR).ok, false, 'week 4 is too late');
  assert.equal(updateSeason(s.id, { play: 'paired' }, WEEK1 + 3 * WEEK_MS).ok, false, 'play is fixed once running');
});

type Rooms = typeof import('../rooms.ts');
test('league open play §7 ⭐ the league room lobby is fixed to ranked choice', async () => {
  const games = mkdtempSync(join(tmpdir(), 'league-open-rooms-'));
  try {
    process.env['ALGO_GAMES_DIR'] = games;
    const R = await import(`../rooms.ts?open=${Math.random()}`) as Rooms;
    const room = R.createLeagueRoom({ userId: 'u-a', username: 'Ann' }, { userId: 'u-b', username: 'Bob' },
      'LGR1', { season: 'dec', match: 'dec-w1-1' }, false, 'draft', 'rank');
    assert.equal(R.roomLobby(room)!.method, 'rank');
    assert.equal(R.setLobbyMethod(room, 'random'), false, 'the method cannot be changed');
    assert.equal(R.setLobbyMethod(room, 'pick-one'), false);
    const order = ['fire', 'water', 'earth', 'wood', 'metal', 'light', 'dark'];
    R.setLobbySubmission(room, 0, { ranking: order }, true);
    assert.equal(R.resolveLobby(room, []), null, 'one ranking is not enough');
    R.setLobbySubmission(room, 1, { ranking: [...order].reverse() }, true);
    const trio = R.resolveLobby(room, [])!;
    assert.equal(new Set(trio.els).size, 3);
    assert.equal(room.rated, undefined, 'an open-play game is not rated');
  } finally {
    rmSync(games, { recursive: true, force: true });
  }
});
