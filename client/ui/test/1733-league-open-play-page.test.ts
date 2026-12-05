/**
 * 1733 — THE LEAGUE PAGE FOR AN OPEN-PLAY, RANKED-CHOICE SEASON.
 *
 * An open-play season has no pairings: anybody plays anybody, as often as they
 * like, and the leaderboard ranks win rate among the players with the
 * season's minimum of games. Its draft rooms choose elements by ranked choice.
 *
 *   §1  ⭐ the Discord post says open play, the bar and ranked choice, and
 *       never promises pairings
 *   §2  ⭐ the banner: a leaderboard of win rates, players under the bar
 *       unranked with how far they are, and no "pairings" anywhere
 *   §3  the home glance's leaders are qualified players, by win rate
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leagueBannerHtml, leagueGlanceView, postText, type LeagueState, type SeasonView } from '../pages/league.ts';

const W = 7 * 864e5;
const start = '2026-12-07T08:00:00Z';
const t0 = Date.parse(start);
const phases = [{ phase: 0, label: 'Sign-up week', at: '2026-12-05T12:00:00Z' },
  ...[1, 2, 3, 4].map(k => ({ phase: k, label: `Week ${k} of 4`, at: new Date(t0 + (k - 1) * W).toISOString() })),
  { phase: 5, label: 'The final', at: new Date(t0 + 4 * W).toISOString() },
  { phase: 6, label: 'Finished', at: new Date(t0 + 5 * W).toISOString() }];

function season(phase: number): SeasonView {
  return {
    id: '2026-12', name: 'Holiday League', phase, label: phases[phase]!.label, weeks: 4, perWeek: 3, lateUntil: 4,
    play: 'open', minGames: 10, elements: 'rank',
    signupOpens: phases[0]!.at, start, phases, auto: true, hold: false, hidden: false,
    entrants: [{ id: 'me', name: 'Me', joinedPhase: 0, withdrawn: false, skips: [] }, { id: 'ann', name: 'Ann', joinedPhase: 0, withdrawn: false, skips: [] }],
    standings: [
      { id: 'ann', name: 'Ann', w: 9, l: 3, unplayed: 0, points: 27, omw: 0.5, rank: 1, pct: 0.75, qualified: true },
      { id: 'bo', name: 'Bo', w: 12, l: 8, unplayed: 0, points: 36, omw: 0.5, rank: 2, pct: 0.6, qualified: true },
      { id: 'me', name: 'Me', w: 4, l: 0, unplayed: 0, points: 12, omw: 0.5, rank: 0, pct: 1, qualified: false },
    ],
    matches: [{ id: '2026-12-w2-1', week: 2, final: false, a: { id: 'me', name: 'Me' }, b: { id: 'ann', name: 'Ann' }, result: null, room: null }],
    champion: null,
    me: { id: 'me', entered: true, withdrawn: false, skips: [], joinProblem: null, contact: 'me', suggestions: [], week0Cap: 3,
      matches: [{ id: '2026-12-w2-1', week: 2, final: false, opponent: { id: 'ann', name: 'Ann' }, windows: [], result: null,
        won: null, playable: true, time: null }] },
  };
}
const state = (s: SeasonView): LeagueState => ({ season: s, others: [], seasons: [], signedIn: true,
  availability: null, contact: 'me', minHours: 6, organizer: false });

test('league open play page §1 ⭐ the Discord post', () => {
  const signup = postText(season(0), 'https://x');
  assert.match(signup, /No pairings: play anybody/);
  assert.match(signup, /at least 10/);
  assert.match(signup, /ranked choice/);
  assert.match(signup, /Late sign-ups are open until/);
  assert.doesNotMatch(signup, /pairings go up/);
  const week = postText(season(2), 'https://x');
  assert.match(week, /open play/);
  assert.match(week, /1\. Ann — 9–3, 75%/);
  assert.doesNotMatch(week, /Me —/, 'an unqualified player is not on the posted leaderboard');
});

test('league open play page §2 ⭐ the banner', () => {
  const html = leagueBannerHtml({ st: state(season(2)), open: true, howOpen: true, tz: 'UTC' });
  assert.match(html, /75%/);
  assert.match(html, /4\/10 games/, 'how far an unqualified player is');
  assert.match(html, /<td>–<\/td><td>Me/, 'and no rank');
  assert.match(html, /Your games/);
  assert.match(html, /data-btn="lg-play"/, 'an open game has its Play');
  assert.doesNotMatch(html, /Week \d+ pairings|opponents a week/i, 'no weekly pairings promised');
  assert.match(html, /win rate/);
});

test('league open play page §3 the glance leaders', () => {
  const v = leagueGlanceView(state(season(2)), 'UTC')!;
  assert.deepEqual(v.leaders, [{ name: 'Ann', points: '75%' }, { name: 'Bo', points: '60%' }]);
  assert.match(v.phase, /open play/);
});
