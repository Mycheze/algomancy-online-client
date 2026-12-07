/* Accounts: username + password, a lifetime stat sheet, achievements, friends.
 *
 * Deliberately small. This server exists so two people can play Algomancy from
 * two cities; an account here is a name to hang your stats on, not an identity
 * system. So: no email, no reset flow, no roles, no rate limiter beyond the
 * one below. What IS taken seriously is that a password is never stored or
 * logged in the clear — scrypt with a per-user salt, compared in constant
 * time — because people reuse passwords even on a LAN toy.
 *
 * Storage is two files. accounts.json (accounts, sessions) is small and is
 * rewritten whole on every change, so it can be read, diffed and hand-fixed.
 * The match history beside it (statepaths.ts historyFile) is append-only, one
 * JSON line per write of a row, the last per code winning. The stat sheets and
 * ratings are a fold over that history, kept in memory and never written.
 *
 * Sessions live in the same file so a server restart does not log everyone out
 * (this box restarts on every deploy — see deploy/algomancy-game.service).
 */
import { tablesFor } from './table-history.ts';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, existsSync, ftruncateSync, openSync, statSync } from 'node:fs';
import type { CardName, Element, GameMode, Seat } from '../engine/src/types.ts';
import type { CollectionDeck } from './collection.ts';
import type { DeckShare } from './deckshare.ts';
import {
  ELEMENTS, favoriteElement, gameElements, gameSides, isDraw, seatElements, zeroElements, type SeatStats,
} from './stats.ts';
import { evaluateAchievements, type AchievementState } from './achievements.ts';
import {
  foldRatings, matchRatingRow, PUBLIC_AFTER, RATED_MODES, START_RATING,
  type RatableGame, type RatedMode, type RatingTable,
} from './rating.ts';
// docs/22 §2.6: a decided Competitive match is ONE rated result
import { allMatches } from './match-store.ts';
import type { PublicDeckView } from './publicdecks.ts';
import type { TrioHistoryRow } from './trio.ts';
import { accountsFile, historyBeside } from './statepaths.ts';
import { arrayOfRecords, isRecord, readStoreFile, readStoreLines, writeStoreFile } from './store-file.ts';
import { notePersist } from './store-health.ts';
import { RULES_EDITOR } from './crreview.ts';
import { canonicalCardName } from '../engine/src/cards/dsl.ts';
import { USERNAME_MAX, USERNAME_MIN } from '../shared/username.ts';
import { compareFriends } from '../shared/friend-order.ts';
// CR D8.5: a conceded game weighs by the turn it was conceded on. The fold below
// reads the stamp through this one function; the thresholds live over there.
import { concessionWeight, type Concession, type ConcessionWeight } from './concession.ts';
import { rulesSummary, type CustomRules } from '../ui/customrules.ts';

// ALGO_ACCOUNTS_FILE keeps the tests (which spawn the real server) off the
// real store — there is exactly one accounts file and it holds passwords
const DATA_FILE = accountsFile();

// ── the shape of a player ─────────────────────────────────────────────

/** Everything we count. Every field is a plain number/record so merging a
 * game into a profile is addition and nothing else — no derived state to keep
 * in sync, and a profile can always be REBUILT from the game log (see
 * foldProfiles). */
export interface Profile {
  games: number;
  wins: number;
  losses: number;
  /** CR 104.1b: drawn games — neither a win nor a loss, and they leave the streak alone */
  draws: number;
  /**
   * Games whose result we do not know. Almost always a game played on an older
   * engine whose log no longer replays to its ending (GameSummary.skipped) —
   * NOT a game anybody abandoned. Games played since the server started
   * stamping the winner at game over cannot land here.
   */
  unresolved: number;
  byMode: Record<GameMode, number>;
  /** games in which this element was in your pool: the trio in a draft, your
   * own colours in anything else (stats.ts seatElements — #190) */
  byElement: Record<Element, number>;
  /** element weight of every card you have played (hybrids split ½/½) —
   * "favorite element" is the argmax of this */
  cardElements: Record<Element, number>;
  recycled: Record<Element, number>;
  cards: Record<CardName, number>;
  unitsPlayed: number;
  spellsPlayed: number;
  tokensCast: number;
  modsApplied: number;
  cardsDrafted: number;
  resourcesActivated: number;
  abilitiesActivated: number;
  attacksDeclared: number;
  unitsAttackedWith: number;
  damageDealt: number;
  lifeLost: number;
  unitsLost: number;
  unitsKilled: number;
  turnsPlayed: number;
  longestGameTurns: number;
  /** per-game highlights, counted at fold time because a profile is only ever
   * a sum and cannot look back at an individual game */
  flawlessWins: number;
  closeWins: number;

  /**
   * More of the same (BL-31). Two shapes, and only two:
   *   `bestX`  — Math.max over games: "the most you ever did at once". These
   *              give the achievements UI honest progress ("63 / 100").
   *   `xWins`  — a count of games where something was true. Goal 1.
   *
   * ⚠ RETROACTIVITY LIMIT. These read `SeatStats` fields that did not exist
   * when older games were summarized, so a game already in the record scores
   * 0 on them until `seed-accounts.ts --force` re-summarizes it from the
   * saved log. Every read below is `?? 0` for exactly that reason: an old
   * history row is MISSING these, not zeroed. Unlocks are sticky, so a
   * backfill can only ever add badges.
   */
  bestGraftParts: number;
  bestSingleHit: number;
  bestCombatDamage: number;
  biggestUnit: number;
  mostUnitsInPlay: number;
  mostResources: number;
  mostCardsInHand: number;
  bestSameSpell: number;
  /** most enemy units destroyed in one game */
  bestUnitsKilled: number;
  /** most of your own units lost in a game you still WON */
  bestUnitsLostInAWin: number;
  /** most distinct elements you played cards from in a game you won */
  bestElementsInAWin: number;
  /** wins with a qualifying shape — see foldSeat for each one's conditions */
  pacifistWins: number;
  asceticWins: number;
  deckedWins: number;
  monoWins: number;
  comebackWins: number;
  blitzWins: number;
  /** win streak: current, and the best ever reached */
  streak: number;
  bestStreak: number;

  /**
   * BL-02 — Elo, per format, and how many rated games are behind it.
   *
   * ⚠ THE ONLY TWO FIELDS ON THIS INTERFACE THAT `foldSeat` DOES NOT WRITE.
   * Everything else here is addition on one account; a rating needs both
   * players at once, so it is written by foldProfiles() out of
   * rating.ts's pairwise fold instead. See the header of rating.ts — the
   * split is the point, not an accident of where the code ended up.
   *
   * `ratedGames` is not derivable from `byMode`: only the matchmaker's games
   * are rated, and byMode counts every game in the format.
   */
  rating: Record<RatedMode, number>;
  ratedGames: Record<RatedMode, number>;
  /** head-to-head, keyed by the opponent's account id */
  opponents: Record<string, { games: number; wins: number; losses: number; draws: number }>;
  firstPlayed: string | null;
  lastPlayed: string | null;
}

/** the favourite element every view shows: the one chosen, else the one
 * played most (stats.ts favoriteElement over the profile's card elements) */
export const favoriteOf = (a: Account): Element | null =>
  a.favorite ?? favoriteElement(a.profile.cardElements);

/** choose (an element) or clear (anything else) the favourite. Returns what
 * the account now shows. */
export function setFavorite(account: Account, el: unknown): Element | null {
  if (typeof el === 'string' && (ELEMENTS as string[]).includes(el)) account.favorite = el as Element;
  else delete account.favorite;
  persist();
  return favoriteOf(account);
}

/** One season of the league, as it stays on the account after the season
 * closes (docs/20-league.md §7). `place` is the badge: everybody who played a
 * league match is a participant, the final's two players are its finalist and
 * its champion. */
export interface LeagueHonour {
  season: string;
  /** the season's name as it was shown, e.g. "October 2026 pilot" */
  name: string;
  place: 'champion' | 'finalist' | 'participant';
  w: number;
  l: number;
}

/** see `Account.league` */
export interface AccountLeague {
  /** IANA zone the availability grid is written in */
  tz?: string;
  /** 168 × '0'/'1', Monday 00:00 → Sunday 23:00, in `tz` (server/league.ts) */
  grid?: string;
  /** the name opponents find you by on Discord — typed by the player, NOT
   * verified (owner, 2026-10-04: the bot is not in the community's server, so
   * a link cannot be required). Shown only to the season's other entrants
   * and its organizers. */
  contact?: string;
  /** every season this account finished, oldest first */
  seasons?: LeagueHonour[];
}

/** Set the league availability. The caller has validated both (league.ts
 * validTz / sanitizeGrid); this only stores them. */
export function setLeagueAvailability(account: Account, tz: string, grid: string): void {
  account.league = { ...account.league, tz, grid };
  persist();
}

/** A typed Discord name, cleaned: one line, no control characters, at most
 * 40 characters (Discord's own limit is 32), a leading @ dropped. '' clears it. */
export function sanitizeContact(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/^@+/, '').trim();
  return v.length <= 40 ? v : null;
}

/** Set (or with '' clear) the league contact; the caller has sanitized it. */
export function setLeagueContact(account: Account, contact: string): void {
  const next = { ...account.league };
  if (contact) next.contact = contact; else delete next.contact;
  account.league = next;
  persist();
}

/** Record (or re-record — a season can be re-closed by the organizer) one
 * season's honour, and stamp the league achievements it unlocks (docs/20 §7:
 * "refreshAchievements runs at season close" — the close's only write to an
 * account is this one). The stamp is persisted with the honour, so a restart
 * after the close keeps both; and since the counters read `league.seasons`,
 * they re-derive from the stored honours anyway. Unlocks are sticky: a
 * re-close that changes the champion does not take the badge back. Returns
 * what was just unlocked. */
export function setLeagueHonour(account: Account, honour: LeagueHonour): AchievementState[] {
  const seasons = (account.league?.seasons ?? []).filter(h => h.season !== honour.season);
  seasons.push(honour);
  account.league = { ...account.league, seasons };
  const fresh = refreshAchievements(account);
  persist();
  return fresh;
}

/** see `Account.badge` */
export interface AccountBadge {
  owner?: true;
  judge?: 1 | 2 | 3;
  /** when it was last set — ISO */
  since: string;
}

export interface Account {
  id: string;
  /** as typed at signup — the display name */
  username: string;
  /** lowercased username: the uniqueness key and what login matches on */
  key: string;
  salt: string;
  hash: string;
  createdAt: string;
  /** In memory only: a fold over the history (`foldProfiles`), never written
   * to the file. Everything else on the account is primary and stored. */
  profile: Profile;
  /** achievement id → ISO timestamp it was unlocked */
  achievements: Record<string, string>;
  /** account ids, mutual by construction */
  friends: string[];
  /** friend requests: ids who asked me / ids I asked */
  incoming: string[];
  outgoing: string[];
  /** accounts this one blocked: their friend requests are dropped unseen */
  blocked?: string[];
  /** requester id → when this account turned their request down (epoch ms);
   * they cannot ask again until REQUEST_COOLDOWN_MS has passed */
  turnedDown?: Record<string, number>;
  /**
   * The saved deck collection (collection.ts). Optional and lazily seeded:
   * `undefined` is an account that has never opened the decks page and gets
   * the five starters on its next visit; `[]` is somebody who deleted them
   * all, which nothing here second-guesses.
   */
  decks?: CollectionDeck[];

  /** External identities this account has proved it owns.
   *
   * A wrapper rather than a bare `discordId` so the next provider — or BL-17's
   * judge badges — does not add another top-level field.
   *
   * The queue events (hooks.ts) carry it to the bot. */
  linked?: { discord?: { id: string; username: string; linkedAt: string } };

  /**
   * BL-17, first slice — a TRUST MARK set by hand: the site's owner ("me"),
   * and/or a judge level. Nothing grants one by playing; only the tester-token
   * route (`POST /api/admin/badge`, `deploy/badge.sh` on the box) writes it.
   * It is copied onto every report the account files (report-fields.ts
   * `ReportedBy`), which is what it is for: the owner, 2026-09-05, triaging the first live game's reports, asked
   * to know "what kind of account left the report". Shown on the profile.
   * The admin dashboard's chips name it beside the filer (it lists reports
   * newest first, whoever filed), and every game push carries
   * each seat's mark for the board to draw beside the name (`seatBadge`,
   * server/main.ts seatBadges, 2026-11-08). The review queue is still BL-17.
   */
  badge?: AccountBadge;

  /**
   * BL-16 — THE ADMIN FLAG, and it is deliberately NOT the judge badge.
   *
   * The owner, 2026-08-25, asked the question and answered it in one
   * sentence: *"Ben is an admin and L1 judge. He will set the other accounts
   * when anyone else maybe ends up joining."* He puts himself at judge L1
   * while holding admin, which settles it outright — the two are independent
   * axes. A judge is a trusted voice on rules; an admin can change other
   * people's accounts. Neither implies the other, and a future L3 judge with
   * no operator access must stay possible.
   *
   * ⚠ NEVER GRANTED BY PLAYING, AND NEVER SELF-SERVICE. Two ways in, both
   * deliberate: the tester-token route (`deploy/admin.sh` on the box), which
   * is the BOOTSTRAP because the first admin has nobody to grant it, and an
   * existing admin granting it from the dashboard. `setAdmin` refuses to
   * clear the last one — a deploy with no admin can only be repaired by
   * SSHing to the box, and the flag exists so that is not necessary.
   */
  admin?: true;

  /**
   * May propose card edits (the card editor). A permission, not a badge: nobody
   * else sees it, and it grants no admin power. Granted only by an admin or by
   * the tester-token bootstrap; an admin may edit without it (designer.ts).
   */
  designer?: true;

  /**
   * Decks friends have sent this account (deckshare.ts, owner 2026-11-10):
   * the bell's "<friend> sent you <deck>" lines, until opened or dismissed.
   * Ids only — the deck's name and visibility are read off the sender's
   * collection every time. Persisted, unlike a game invite: a deck outlives a
   * restart.
   */
  deckShares?: DeckShare[];

  /**
   * The element the player CHOSE as their favourite (owner, 2026-09-05:
   * "Allow them to override and choose their favorite in the account stats
   * tab"). Absent means "whatever I have played most" — `favoriteOf` below is
   * the one reader, so every view (own, public, friend row, leaderboard)
   * agrees. A history row's per-game favourite is a different fact and is
   * not this.
   */
  favorite?: Element;

  /**
   * A GUEST: a real account with a real rating that nobody has claimed yet.
   *
   * The owner's call — "just assume it's going to be a fresh account starting
   * at 1000 elo. After the game, they can make an account and that game is
   * added to their ledger." So this is not a separate kind of player with its
   * own rules: it is an ordinary account with a generated name and no usable
   * password, and every rating, stat and history path treats it as one. That
   * is what makes claiming it afterwards free — the finished game already
   * points at this id, so `claimGuest` sets a name and a password and there is
   * nothing to migrate.
   *
   * ⚠ Excluded from the public leaderboard while it is still unclaimed: a
   * ladder row nobody can log in as is noise, and it would sit there for ever.
   */
  provisional?: boolean;

  /**
   * The league (docs/20-league.md): the player's weekly availability in their
   * own time zone, and the seasons they have finished with the honour each one
   * earned.
   *
   * ⚠ The availability is PRIVATE (privateView only): when somebody is free
   * is not something a stranger gets by typing their name into /api/player.
   * The honours are public, like the badge — they are trophies.
   */
  league?: AccountLeague;
}

/** `tokenHash` is the SHA-256 of the bearer token; the token itself is never stored. */
interface Session { tokenHash: string; userId: string; createdAt: string; lastSeen: string }

interface Store {
  version: 1;
  /** written without `profile` (persist) */
  accounts: Account[];
  sessions: Session[];
  /** every game played, newest last — what every profile is folded from.
   * Kept in the history file; an older build kept it here. */
  history: RecordedGame[];
}

/** A game as it enters the record: the summary plus who the seats belonged to.
 *
 * The summary (mode, els, finished, winner, turns, diverged, seats) and
 * matchMs, custom, single and amended are read again from the room file on
 * every re-import. users, signedUp, deckIds, rated, concession, disputed, match
 * and cube are PRIMARY: they may exist nowhere but here, so a re-import adds
 * them and never clears them (history.ts keepPrimary). playedAt is the room
 * file's mtime, which is also how a sync knows the file has not changed. */
export interface RecordedGame {
  code: string;
  playedAt: string;
  recordedAt: string;
  mode: GameMode;
  els: Element[];
  finished: boolean;
  winner: Seat | null;
  turns: number;
  /** the current engine could not replay this game to its end — its stats are
   * a floor, not a total, and its result is unknown unless somebody stamped it */
  diverged: boolean;
  /**
   * BL-37 — HOW LONG THE MATCH TOOK, in ms of live table time.
   *
   * The owner asked for this to "track average game length and tune the
   * clocks", and the history is where an average can be taken. ⚠ ABSENT, NOT
   * ZERO, when it is unknown: every game played before 2026-09-01 has no such
   * number, and a 0 folded into an average would drag it toward nothing while
   * looking like data. Anything reading this must skip the games that do not
   * carry it and say how many it skipped.
   */
  matchMs?: number;
  /** account id per seat (null = a seat nobody was logged in on) */
  users: [string | null, string | null];
  /**
   * Constructed: the COLLECTION deck id each seat brought (collection.ts), so
   * a deck's win/loss record can be folded out of this history the same way a
   * profile is. Absent on every draft/shared game, on a seat that was not
   * logged in, and on every game played before decks had ids — see
   * deckRecords(), which counts only what it can attribute.
   */
  deckIds?: [string | null, string | null];
  names: [string, string];
  seats: [SeatStats, SeatStats];
  /**
   * BL-02 — this game was made by the MATCHMAKER, so it moves ratings.
   *
   * Absent on every game played before the queue existed and on every game
   * started from a shared room code, which is the same thing as `false` and
   * is stored that way so no existing history row grows a field. See
   * rating.ts (1) for why a link game is deliberately not rated.
   */
  rated?: boolean;
  /**
   * CR D8.5 — IF a concede decided this game: who conceded, on which game turn.
   * Stamped by the room when the concede landed and copied here by
   * history.ts; never derived from the replay. `concessionWeight(game)` turns
   * it into walkover / early / normal, and every fold that cares asks that
   * function rather than reading the turn. Absent on every game that did
   * not end in a concession and on every row recorded before 2026-09-05,
   * which folds as `normal` — exactly as it always did.
   */
  concession?: Concession;
  /**
   * BL-43 — this game was played with CUSTOM RULES (the rules as chosen, for the
   * history tag). The owner's call: "Record, tag, exclude" — the row is in the
   * match history and counts toward no profile total, achievement, deck record
   * or rating. Absent on every standard game.
   */
  custom?: CustomRules;
  /**
   * CR D8.2e — a SINGLE CARD DUEL, and the card each seat played ([seat0, seat1]).
   * Recorded and tagged exactly like `custom`: in the match history, in no
   * profile total, achievement, deck record or player rating. It is what the
   * card ladder is folded from (cardladder.ts). Absent on every other game.
   */
  single?: [CardName, CardName];
  /**
   * BL-46 — how many AGREED FIXES this game took (rooms.ts `Room.amendments`).
   * The owner, 2026-10-16: a fixed game counts for everything — result,
   * rating, league, achievements, card stats — and is only TAGGED, in the
   * match history and the organizer's view. So no fold reads this; it is the
   * tag. Absent on every game nobody fixed.
   */
  amended?: number;
  /**
   * BL-48 — the seats that DISPUTED this result from the post-game screen
   * (rooms.ts `Room.disputes`). A tag and nothing more: the result, ratings
   * and stats stand until a person changes them. Absent on every game nobody
   * disputed.
   */
  disputed?: Seat[];
  /**
   * BL-28 — the seats that were bound by a SIGN-UP TICKET (`redeemSignupClaim`)
   * rather than by the room: somebody played the seat signed out and made an
   * account straight afterwards. The binding itself is in `users`; this only
   * says where it came from, so `legacy-claims.ts` can tell a ticket claim
   * from an old name claim (both show `users[seat]` set over a room file that
   * says nobody was signed in). Absent on every other game.
   */
  signedUp?: Seat[];
  /**
   * docs/22 §2.6 — this game was one game of a COMPETITIVE MATCH: which match,
   * which game of it, and how many it was out of. Every game of a match is
   * recorded and counted like any game (stats, achievements, the deck record);
   * only the rating leaves it to the match's single result (rating.ts isRated,
   * matchRatingRow). Absent on every other game.
   */
  match?: RecordedMatchTag;
  /**
   * docs/25 §8 — a game of a CUBE EVENT, and the event's code. Recorded and
   * tagged exactly like `custom`: in the match history, in no profile total,
   * achievement, deck record, rating or card stat. Absent on every other game.
   */
  cube?: string;
}

/** see RecordedGame.match — `bestOf` is absent only when the match record was
 * not loaded and the link (a game 1) cannot say */
export interface RecordedMatchTag { id: string; game: number; bestOf?: 1 | 3 }

export const emptyProfile = (): Profile => ({
  games: 0, wins: 0, losses: 0, draws: 0, unresolved: 0,
  byMode: { shared: 0, draft: 0, constructed: 0 },
  byElement: zeroElements(), cardElements: zeroElements(), recycled: zeroElements(),
  cards: {}, unitsPlayed: 0, spellsPlayed: 0, tokensCast: 0, modsApplied: 0,
  cardsDrafted: 0, resourcesActivated: 0, abilitiesActivated: 0,
  attacksDeclared: 0, unitsAttackedWith: 0, damageDealt: 0, lifeLost: 0,
  unitsLost: 0, unitsKilled: 0, turnsPlayed: 0, longestGameTurns: 0,
  flawlessWins: 0, closeWins: 0, streak: 0, bestStreak: 0, opponents: {}, firstPlayed: null, lastPlayed: null,
  // BL-02: an account that has never played a rated game still HAS a rating —
  // it is 1000 with 0 games behind it, which is a fact rather than a blank
  rating: { constructed: START_RATING, draft: START_RATING },
  ratedGames: { constructed: 0, draft: 0 },
  bestGraftParts: 0, bestSingleHit: 0, bestCombatDamage: 0, biggestUnit: 0,
  mostUnitsInPlay: 0, mostResources: 0, mostCardsInHand: 0, bestSameSpell: 0,
  bestUnitsKilled: 0, bestUnitsLostInAWin: 0, bestElementsInAWin: 0,
  pacifistWins: 0, asceticWins: 0, deckedWins: 0, monoWins: 0, comebackWins: 0, blitzWins: 0,
});

// ── the store ─────────────────────────────────────────────────────────

let store: Store = { version: 1, accounts: [], sessions: [], history: [] };
/** game code → its position in store.history (a code is the row's identity) */
let historyAt = new Map<string, number>();
let dataFile = DATA_FILE;
/** set while the file on disk could not be loaded: nothing may be written over it */
let loadFailed = false;
/** codes whose row changed since the last append that landed */
const unsaved = new Set<string>();
/** the history file's length as last written: an append truncates to it
 * first, so a failed one leaves no torn line under the next */
let historyBytes = 0;

/** password hashes and live sessions: owner-only */
const FILE_MODE = 0o600;

const isStoreShape = (raw: unknown): boolean =>
  isRecord(raw) && (raw['version'] === undefined || raw['version'] === 1)
  && arrayOfRecords(raw['accounts']) && arrayOfRecords(raw['sessions']) && arrayOfRecords(raw['history'])
  && ((raw['accounts'] as Record<string, unknown>[] | undefined) ?? [])
    .every(a => typeof a['id'] === 'string' && typeof a['key'] === 'string');

/** Load the store from disk. Safe to call twice (tests do). An absent file is
 * an empty store; a present one that does not load throws StoreLoadError and
 * blocks every write until a load succeeds (store-file.ts). */
export function loadAccounts(): void {
  historyRev++;
  let raw: Partial<Store> & { sessions?: unknown[] };
  try {
    raw = (readStoreFile(dataFile, isStoreShape) ?? {}) as typeof raw;
    raw.history = loadHistory(raw.history ?? []);
  } catch (err) {
    loadFailed = true;
    store = { version: 1, accounts: [], sessions: [], history: [] };
    historyAt = new Map();
    throw err;
  }
  loadFailed = false;
  let migrated = false;
  const now = Date.now();
  const sessions: Session[] = [];
  for (const s of (raw.sessions ?? []) as (Partial<Session> & { token?: unknown })[]) {
    // a session written before tokens were hashed: hash it in place, so its
    // holder stays signed in and the plaintext leaves the file on this write
    if (typeof s.tokenHash !== 'string' && typeof s.token === 'string') {
      const { token, ...rest } = s;
      sessions.push({ ...rest, tokenHash: tokenHash(token) } as Session);
      migrated = true;
    } else if (typeof s.tokenHash === 'string') sessions.push(s as Session);
  }
  store = {
    version: 1,
    // an older build also stored `profile` and `recorded`: both are dropped
    // here, so the fold below is the only source and the next write omits them
    accounts: (raw.accounts ?? []).map(({ profile: _p, recorded: _r, ...a }: Account & { recorded?: unknown }) => ({
      ...a,
      profile: emptyProfile(),
      // additive fields: an account written by an older build must still load
      achievements: a.achievements ?? {},
      friends: a.friends ?? [], incoming: a.incoming ?? [], outgoing: a.outgoing ?? [],
    })),
    sessions: sessions.filter(s => !sessionExpired(s, now)),
    history: raw.history,
  };
  unsaved.clear();
  historyAt = new Map(store.history.map((g, i) => [g.code, i]));
  foldProfiles();
  if (existsSync(dataFile)) {
    try { chmodSync(dataFile, FILE_MODE); } catch (err) { console.error('[accounts] could not chmod the store:', err); }
  }
  if (migrated) persist();
}

const isRow = (raw: unknown): boolean => isRecord(raw) && typeof raw['code'] === 'string' && Array.isArray(raw['users']);
const historyLines = (rows: readonly RecordedGame[]): string => rows.map(g => `${JSON.stringify(g)}\n`).join('');

/** The history file's rows, the last line per code winning. The load writes
 * it whole, one line per row, when it is missing (from `legacy`, the array an
 * older build kept in accounts.json) or holds far more lines than rows. */
function loadHistory(legacy: RecordedGame[]): RecordedGame[] {
  const file = historyBeside(dataFile);
  const lines = readStoreLines(file, isRow) as RecordedGame[] | undefined;
  const rows = [...new Map((lines ?? legacy).map(g => [g.code, g])).values()];
  if (lines ? lines.length - rows.length > Math.max(rows.length, 500) : rows.length) writeStoreFile(file, historyLines(rows), FILE_MODE);
  try { historyBytes = statSync(file).size; } catch { historyBytes = 0; }
  return rows;
}

/** Point the store at a different file (tests only — keeps them off the real
 * accounts file). Returns a restore function. */
export function useAccountsFile(path: string): () => void {
  const prev = dataFile;
  dataFile = path;
  loadAccounts();
  return () => { dataFile = prev; loadAccounts(); };
}

/** Write the accounts and sessions whole (temp + rename + .bak, store-file.ts),
 * then append each changed history row. Returns whether both landed; a failure
 * is in storeHealth(), and a row that did not land goes with the next save. */
function persist(): boolean {
  if (loadFailed) {
    notePersist('accounts', new Error(`${dataFile} did not load; refusing to write over it`));
    return false;
  }
  let failed: unknown = null;
  try {
    const accounts = store.accounts.map(({ profile: _p, ...a }) => a);
    writeStoreFile(dataFile, JSON.stringify({ version: 1, accounts, sessions: store.sessions }, null, 1), FILE_MODE);
    lastSeenFlushAt = Date.now();
  } catch (err) { failed = err; }
  try {
    const text = historyLines([...unsaved].map(code => historyGame(code)!));
    if (text) {
      const fd = openSync(historyBeside(dataFile), 'a', FILE_MODE);
      try { ftruncateSync(fd, historyBytes); appendFileSync(fd, text); } finally { closeSync(fd); }
      historyBytes += Buffer.byteLength(text);
      unsaved.clear();
    }
  } catch (err) { failed ??= err; }
  notePersist('accounts', failed);
  return failed === null;
}

/** While the store cannot be written, a new account would exist only until the
 * next restart — so one whose first write fails is taken back out and refused.
 * Each attempt is a fresh write, so a disk that recovers lets sign-ups through. */
const UNSAVED = 'the server cannot save new accounts right now — try again in a few minutes';

/** Take a just-created account back out, after its first write failed. */
function dropUnsaved(id: string): void {
  store.accounts = store.accounts.filter(a => a.id !== id);
  store.sessions = store.sessions.filter(s => s.userId !== id);
}

/** where the store currently lives (the dry-run seeder copies it aside) */
export const accountsFilePath = (): string => dataFile;

export const allAccounts = (): Account[] => store.accounts;
export const gameHistory = (): RecordedGame[] => store.history;

/** Bumped on every change to the history, so a fold over it (the card stats)
 * can cache until something changes. In memory only — a counter, not state. */
let historyRev = 0;
export const historyRevision = (): number => historyRev;
export const historyGame = (code: string): RecordedGame | undefined => {
  const i = historyAt.get(code);
  return i === undefined ? undefined : store.history[i];
};
export const accountById = (id: string | null | undefined): Account | undefined =>
  id ? store.accounts.find(a => a.id === id) : undefined;
export const accountByName = (name: string): Account | undefined =>
  store.accounts.find(a => a.key === name.trim().toLowerCase());

// ── passwords ─────────────────────────────────────────────────────────

const hashPassword = (password: string, salt: string): string =>
  scryptSync(password, salt, 64).toString('hex');

function passwordMatches(account: Account, password: string): boolean {
  const got = Buffer.from(hashPassword(password, account.salt), 'hex');
  const want = Buffer.from(account.hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * CT-276: names no account may take, because something that is NOT an account
 * writes under them and the page shows authors by name — the Rules editor's
 * replies on the rules review page (crreview.ts RULES_EDITOR). Compared folded:
 * case ignored, and the separators a username may hold (space _ . -) dropped,
 * so "rules.editor" and "RulesEditor" are the same name as "Rules editor".
 */
const RESERVED_USERNAMES: readonly string[] = [RULES_EDITOR.name];
const foldName = (u: string): string => u.toLowerCase().replace(/[ _.-]/g, '');

/** Usernames are what your opponent sees and what friend requests are typed
 * against, so keep them boring: letters, digits, and a couple of separators. */
export function usernameProblem(username: string): string | null {
  const u = username.trim();
  if (u.length < USERNAME_MIN) return `a username needs at least ${USERNAME_MIN} characters`;
  if (u.length > USERNAME_MAX) return `a username can be at most ${USERNAME_MAX} characters`;
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]*$/.test(u)) {
    return 'a username can use letters, digits, spaces, and _ . - (and must start with a letter or digit)';
  }
  if (RESERVED_USERNAMES.some(r => foldName(r) === foldName(u))) return 'that username is reserved';
  if (accountByName(u)) return 'that username is taken';
  return null;
}

export function passwordProblem(password: string): string | null {
  if (typeof password !== 'string' || password.length < 6) return 'a password needs at least 6 characters';
  if (password.length > 200) return 'that password is unreasonably long';
  return null;
}

export type AuthResult =
  | { ok: true; token: string; account: Account; /** BL-28: games a sign-up ticket claimed (0 or 1) */ claimed?: number }
  | { ok: false; error: string };

/** A short, unmistakably temporary name. Not chosen by the player: they pick a
 * real one when they claim the account, and letting them type one now would
 * mean a guest could squat a name they never come back to own. */
function guestName(): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 4; i++) tail += A[Math.floor(Math.random() * A.length)];
  const name = `Guest-${tail}`;
  return accountByName(name) ? guestName() : name;
}

/**
 * Start playing without signing up. Returns a session exactly like register()
 * does, so every downstream path — the WS join, the queue, stats — sees an
 * ordinary account and needs no guest-shaped special case.
 */
export function registerGuest(): AuthResult {
  const salt = randomBytes(16).toString('hex');
  const account: Account = {
    id: randomUUID(),
    username: guestName(),
    key: '',                 // filled below; keeps the shape honest
    // ⚠ A HASH NO PASSWORD CAN PRODUCE, rather than an empty one. An empty
    // or absent hash is one `if` away from being a login that always succeeds.
    // This used to scrypt a random password to get one — 100 ms of this
    // thread per guest, for a password nobody would ever type, on a route
    // anybody can call. `guest:` is not hex, so passwordMatches decodes it to
    // zero bytes and the length check fails before the comparison; claimGuest
    // replaces it with a real hash when the person picks a password.
    salt,
    hash: `guest:${randomBytes(32).toString('hex')}`,
    createdAt: new Date().toISOString(),
    profile: emptyProfile(),
    achievements: {},
    friends: [], incoming: [], outgoing: [],
    provisional: true,
  };
  account.key = account.username.toLowerCase();
  store.accounts.push(account);
  const token = newSession(account.id);
  if (!persist()) { dropUnsaved(account.id); return { ok: false, error: UNSAVED }; }
  console.log(`[accounts] guest ${account.username}`);
  return { ok: true, token, account };
}

/**
 * Turn a guest into a real account: a name they choose and a password they
 * know. Everything they did as a guest is already theirs, because it was
 * always the same account id.
 */
export function claimGuest(account: Account, username: string, password: string): AuthResult {
  if (!account.provisional) return { ok: false, error: 'that account is already yours' };
  const uProblem = usernameProblem(username);
  if (uProblem) return { ok: false, error: uProblem };
  const pProblem = passwordProblem(password);
  if (pProblem) return { ok: false, error: pProblem };
  const salt = randomBytes(16).toString('hex');
  account.username = username.trim();
  account.key = username.trim().toLowerCase();
  account.salt = salt;
  account.hash = hashPassword(password, salt);
  delete account.provisional;
  // BL-28: and NOTHING recorded under that name comes along. A guest's games
  // are already its own (same id); a game somebody else typed this name into
  // is not, and sweeping those up is the hole BL-28 closed.
  persist();
  console.log(`[accounts] guest became ${account.username}`);
  return { ok: true, token: newSession(account.id), account };
}

/* ── BL-28: the game you just finished, and nothing else ─────────────────
 *
 * The owner, 2026-08-25: "When live, no, you will not claim the games unless
 * you make an account right after finishing playing, in which case that
 * becomes your first tracked game."
 *
 * It used to be a NAME match: registering (or naming a guest) walked the whole
 * history and took every seat ever played under that name, and the same sweep
 * ran after every finished game and every boot. Right for a two-person LAN
 * box; on a public one it handed a stranger's game to whoever owned the name
 * they typed. All of that is gone. What replaces it is a TICKET: when a game
 * is decided, each seat that nobody was signed in on is handed a random,
 * single-use ticket for that seat of that game (main.ts recordFinishedGame,
 * sent to that seat's socket only, and never again on a rejoin). Registering
 * with it inside the window binds that one seat to the new account.
 *
 * ⚠ THE WINDOW IS THIS ONE NUMBER. Nothing else in the tree may hold a copy:
 * the client is told the expiry (`until`) with the ticket rather than knowing
 * the rule. A stranger cannot register tomorrow and take a game they did not
 * play: they never had the ticket, and the ticket is dead by then anyway.
 *
 * Held in memory on purpose. A restart inside the window drops the offer — the
 * player then registers with nothing attached and is told so — which is a far
 * smaller cost than a new persisted field of live secrets.
 */
export const SIGNUP_CLAIM_WINDOW_MS = 30 * 60_000;

interface SignupClaim { code: string; seat: Seat; until: number }
const signupClaims = new Map<string, SignupClaim>();

/** Hand a signed-out seat its ticket. `now` is for tests. */
export function issueSignupClaim(code: string, seat: Seat, now = Date.now()): { ticket: string; until: number } {
  for (const [t, c] of signupClaims) if (c.until <= now) signupClaims.delete(t);
  const ticket = randomBytes(18).toString('hex');
  const until = now + SIGNUP_CLAIM_WINDOW_MS;
  signupClaims.set(ticket, { code, seat, until });
  return { ticket, until };
}

/**
 * Spend a ticket on a just-made account: the seat must still be unowned, the
 * ticket unexpired and unused. Returns how many games it claimed (0 or 1).
 * Single-use whatever the outcome — a ticket is checked once.
 */
function redeemSignupClaim(account: Account, ticket: string | undefined, now = Date.now()): number {
  if (!ticket) return 0;
  const claim = signupClaims.get(ticket);
  if (!claim) return 0;
  signupClaims.delete(ticket);
  if (claim.until <= now) return 0;
  const game = historyGame(claim.code);
  if (!game || game.users[claim.seat]) return 0;
  game.users[claim.seat] = account.id;
  game.signedUp = [...new Set([...(game.signedUp ?? []), claim.seat])].sort() as Seat[];
  stashHistory(game);
  rebuildProfiles();
  return 1;
}

/** `claim`: a BL-28 sign-up ticket from the game just finished, if any. */
export function register(username: string, password: string, claim?: string): AuthResult {
  const uProblem = usernameProblem(username);
  if (uProblem) return { ok: false, error: uProblem };
  const pProblem = passwordProblem(password);
  if (pProblem) return { ok: false, error: pProblem };
  const salt = randomBytes(16).toString('hex');
  const account: Account = {
    id: randomUUID(),
    username: username.trim(),
    key: username.trim().toLowerCase(),
    salt,
    hash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
    profile: emptyProfile(),
    achievements: {},
    friends: [], incoming: [], outgoing: [],
  };
  store.accounts.push(account);
  // BL-28: a new account starts EMPTY, whatever games were played under its
  // name. It used to claim them all (claimSeats) — how Ben and Rashi walked
  // into their first login on the LAN box with their eight games in place,
  // and how, on a public deploy, a stranger's game landed in a real account.
  // The one game it may take is the one the ticket names — redeemed only
  // once the account itself is on disk.
  const token = newSession(account.id);
  if (!persist()) { dropUnsaved(account.id); return { ok: false, error: UNSAVED }; }
  const claimed = redeemSignupClaim(account, claim);   // persists what it claims
  console.log(`[accounts] registered ${account.username}`
    + (claimed ? ' (with the game just finished)' : ''));
  return { ok: true, token, account, claimed };
}

/** A failed login is deliberately slow-ish (scrypt) and says the same thing
 * whether the user exists or not. */
export function login(username: string, password: string): AuthResult {
  const account = accountByName(String(username ?? ''));
  if (!account || !passwordMatches(account, String(password ?? ''))) {
    return { ok: false, error: 'wrong username or password' };
  }
  const token = newSession(account.id);
  persist();
  return { ok: true, token, account };
}

/** Every other session of the account ends: a changed password is how
 * somebody locks out a device that should not be signed in. `keepToken` is
 * the caller's own session, which stays. */
export function changePassword(
  account: Account, oldPassword: string, newPassword: string, keepToken?: string | null,
): { ok: boolean; error?: string } {
  if (!passwordMatches(account, oldPassword)) return { ok: false, error: 'that is not your current password' };
  const problem = passwordProblem(newPassword);
  if (problem) return { ok: false, error: problem };
  account.salt = randomBytes(16).toString('hex');
  account.hash = hashPassword(newPassword, account.salt);
  const keep = keepToken ? tokenHash(keepToken) : null;
  store.sessions = store.sessions.filter(s => s.userId !== account.id || s.tokenHash === keep);
  persist();
  return { ok: true };
}

// ── sessions ──────────────────────────────────────────────────────────

/** A session ends on logout, on a password change (every other one of that
 * account), or after SESSION_IDLE_MS unused; and they are capped so a login
 * loop cannot grow the file forever. The file holds only each token's SHA-256,
 * so a copy of it signs nobody in.
 *
 * ⚠ CAPPED PER USER, NOT GLOBALLY. The cap used to be 200 across everybody,
 * oldest first — so two hundred anonymous guest sign-ups evicted every real
 * session on the box, which on an open port is a logout-everyone button. A
 * person keeps their newest ten; the global ceiling is only a backstop. */
const SESSIONS_PER_USER = 10;
const SESSION_CAP = 5000;
export const SESSION_IDLE_MS = 90 * 24 * 3_600_000;
/** lastSeen rides on ordinary writes; with none for this long, a sign-in
 * check writes the store itself — so the file's lastSeen is at most a day old
 * and a busy server still writes for sessions at most once a day */
const LAST_SEEN_FLUSH_MS = 24 * 3_600_000;
let lastSeenFlushAt = Date.now();

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const sessionExpired = (s: Session, now: number): boolean => {
  const seen = Date.parse(s.lastSeen || s.createdAt);
  return Number.isFinite(seen) && now - seen > SESSION_IDLE_MS;
};

function newSession(userId: string): string {
  const token = randomBytes(24).toString('hex');
  const now = new Date().toISOString();
  store.sessions.push({ tokenHash: tokenHash(token), userId, createdAt: now, lastSeen: now });
  let mine = store.sessions.filter(s => s.userId === userId).length;
  if (mine > SESSIONS_PER_USER) {
    store.sessions = store.sessions.filter(s => s.userId !== userId || --mine < SESSIONS_PER_USER);
  }
  if (store.sessions.length > SESSION_CAP) store.sessions.splice(0, store.sessions.length - SESSION_CAP);
  return token;
}

/** The account a token belongs to, or undefined. Touches lastSeen but
 * persists for that at most once a day (LAST_SEEN_FLUSH_MS) — a read on every
 * websocket message must not write the accounts file. An idle session ends
 * here, in memory; the next write drops it from the file. */
export function accountForToken(token: string | null | undefined, now = Date.now()): Account | undefined {
  if (!token) return undefined;
  const h = tokenHash(token);
  const i = store.sessions.findIndex(x => x.tokenHash === h);
  if (i < 0) return undefined;
  const s = store.sessions[i]!;
  if (sessionExpired(s, now)) { store.sessions.splice(i, 1); return undefined; }
  s.lastSeen = new Date(now).toISOString();
  // set after the write, and whether or not it landed: a failing disk is not retried per request
  if (now - lastSeenFlushAt > LAST_SEEN_FLUSH_MS) { persist(); lastSeenFlushAt = now; }
  return accountById(s.userId);
}

export function logout(token: string): void {
  const h = tokenHash(token);
  const i = store.sessions.findIndex(s => s.tokenHash === h);
  if (i >= 0) { store.sessions.splice(i, 1); persist(); }
}

// ── friends ───────────────────────────────────────────────────────────

const dedupe = (xs: string[]): string[] => [...new Set(xs)];

/** after a decline, how long before the same player may ask again */
export const REQUEST_COOLDOWN_MS = 7 * 24 * 3600_000;

/** Ask someone to be friends. If they already asked YOU, this accepts instead
 * — two people both hitting "add friend" should end up friends, not deadlocked
 * on two pending requests. A request to someone who blocked you looks sent and
 * never arrives: telling the sender would tell them they are blocked. */
export function requestFriend(me: Account, targetName: string, now = Date.now()): { ok: boolean; error?: string; friends?: boolean } {
  const them = accountByName(targetName);
  if (!them) return { ok: false, error: `no player called "${targetName}"` };
  if (them.id === me.id) return { ok: false, error: 'you are already your own best friend' };
  if (me.provisional) return { ok: false, error: 'name your account first — a guest has no friends list' };
  if (them.provisional) return { ok: false, error: `${them.username} is playing as a guest and cannot be added yet` };
  if (me.friends.includes(them.id)) return { ok: false, error: `you and ${them.username} are already friends` };
  if (me.blocked?.includes(them.id)) return { ok: false, error: `you blocked ${them.username} — unblock them first` };
  if (me.incoming.includes(them.id)) {
    acceptFriend(me, them.id);
    return { ok: true, friends: true };
  }
  if (me.outgoing.includes(them.id)) return { ok: false, error: `you already asked ${them.username}` };
  const declined = them.turnedDown?.[me.id];
  if (declined !== undefined && now - declined < REQUEST_COOLDOWN_MS) {
    return { ok: false, error: `you asked ${them.username} recently — give it a few days` };
  }
  me.outgoing = dedupe([...me.outgoing, them.id]);
  if (!them.blocked?.includes(me.id)) them.incoming = dedupe([...them.incoming, me.id]);
  persist();
  return { ok: true, friends: false };
}

export function acceptFriend(me: Account, theirId: string): { ok: boolean; error?: string } {
  const them = accountById(theirId);
  if (!them) return { ok: false, error: 'that player is gone' };
  if (!me.incoming.includes(them.id)) return { ok: false, error: 'they have not asked you' };
  me.incoming = me.incoming.filter(id => id !== them.id);
  them.outgoing = them.outgoing.filter(id => id !== me.id);
  me.friends = dedupe([...me.friends, them.id]);
  them.friends = dedupe([...them.friends, me.id]);
  persist();
  return { ok: true };
}

/** Turn down a request, cancel one you sent, or unfriend — all the same edit,
 * so one endpoint covers all three and the UI never has to guess which. A
 * turned-down request is remembered, so it cannot be sent straight back. */
export function removeFriend(me: Account, theirId: string, now = Date.now()): { ok: boolean; error?: string } {
  const them = accountById(theirId);
  if (!them) return { ok: false, error: 'that player is gone' };
  if (me.incoming.includes(them.id)) me.turnedDown = { ...pruneTurnedDown(me.turnedDown, now), [them.id]: now };
  sever(me, them);
  persist();
  return { ok: true };
}

/** every tie between two accounts, both ways: friends, requests either way */
function sever(a: Account, b: Account): void {
  a.friends = a.friends.filter(id => id !== b.id);
  a.incoming = a.incoming.filter(id => id !== b.id);
  a.outgoing = a.outgoing.filter(id => id !== b.id);
  b.friends = b.friends.filter(id => id !== a.id);
  b.incoming = b.incoming.filter(id => id !== a.id);
  b.outgoing = b.outgoing.filter(id => id !== a.id);
}

/** declines older than the cooldown say nothing any more */
function pruneTurnedDown(t: Record<string, number> | undefined, now: number): Record<string, number> {
  return Object.fromEntries(Object.entries(t ?? {}).filter(([, at]) => now - at < REQUEST_COOLDOWN_MS));
}

/** Block a player: every tie to them goes, and their requests stop arriving.
 * They are not told; their own side still shows a request they sent as waiting. */
export function blockPlayer(me: Account, theirId: string): { ok: boolean; error?: string } {
  const them = accountById(theirId);
  if (!them) return { ok: false, error: 'that player is gone' };
  if (them.id === me.id) return { ok: false, error: 'you cannot block yourself' };
  const asked = them.outgoing.includes(me.id);
  sever(me, them);
  // a request they had waiting on me stays waiting on their side, as a new one would
  if (asked) them.outgoing = dedupe([...them.outgoing, me.id]);
  me.blocked = dedupe([...(me.blocked ?? []), them.id]);
  persist();
  return { ok: true };
}

export function unblockPlayer(me: Account, theirId: string): { ok: boolean; error?: string } {
  me.blocked = (me.blocked ?? []).filter(id => id !== theirId);
  if (!me.blocked.length) delete me.blocked;
  persist();
  return { ok: true };
}

/** where `me` stands with `them`, for a button that offers a friend request */
export type Friendship = 'none' | 'friends' | 'asked' | 'theyAsked' | 'blocked';
export function friendshipWith(me: Account, them: Account): Friendship {
  if (me.friends.includes(them.id)) return 'friends';
  if (me.blocked?.includes(them.id)) return 'blocked';
  if (me.outgoing.includes(them.id)) return 'asked';
  if (me.incoming.includes(them.id)) return 'theyAsked';
  return 'none';
}

// ── recording games ───────────────────────────────────────────────────

const addInto = (into: Record<string, number>, from: Record<string, number>): void => {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
};
/** addInto for CARD-keyed counts: a history row that names a card by an alias
 * (registerAlias — a card summarised before it was renamed keeps the old name
 * for good, since rows are not re-summarised) is folded into the card's one
 * key here, or "Different cards" would count it twice and the top cards would
 * list a name the client cannot show */
const addCardsInto = (into: Record<string, number>, from: Record<string, number>): void => {
  for (const [k, v] of Object.entries(from)) {
    const c = canonicalCardName(k);
    into[c] = (into[c] ?? 0) + v;
  }
};

/** Fold one seat of one game into one profile. Pure addition plus the two
 * order-dependent bits (streaks and first/last played). */
function foldSeat(profile: Profile, game: RecordedGame, seat: Seat): void {
  // CR D8.5: a WALKOVER — conceded on turn 1 — "shouldn't really be a game", and
  // it is not one here: it touches nothing on either player's profile. Not
  // games, not wins or losses, not the streak, not first/last played, not a
  // single counter an achievement reads. The row stays in the history (the
  // match history tab labels it) and rating.ts docks the conceder; that is
  // the whole of what it does. The exit is HERE, before the first increment,
  // so a new counter added below cannot forget to skip it.
  const weight = concessionWeight(game);
  if (weight === 'walkover') return;
  // BL-43: a custom-rules game likewise touches nothing — same exit, same reason
  // it sits above the first increment
  if (game.custom) return;
  // CR D8.2e: and so does a single card duel — it rates the CARDS, not the players
  if (game.single) return;
  // docs/25 §8: nor does a cube event's game — a drafted pool's games are not
  // the player's record (the event keeps its own standings)
  if (game.cube) return;
  const s = game.seats[seat]!;
  const oppId = game.users[seat === 0 ? 1 : 0];
  profile.games++;
  profile.byMode[game.mode] = (profile.byMode[game.mode] ?? 0) + 1;
  // #190: never the stored `els` raw — a constructed row says fire/water/earth
  for (const el of seatElements(game, seat)) profile.byElement[el]++;
  addInto(profile.cardElements, s.cardElements);
  addInto(profile.recycled, s.recycled);
  addCardsInto(profile.cards, s.cards);
  profile.unitsPlayed += s.unitsPlayed;
  profile.spellsPlayed += s.spellsPlayed;
  profile.tokensCast += s.tokensCast;
  profile.modsApplied += s.modsApplied;
  profile.cardsDrafted += s.cardsDrafted;
  profile.resourcesActivated += s.resourcesActivated;
  profile.abilitiesActivated += s.abilitiesActivated;
  profile.attacksDeclared += s.attacksDeclared;
  profile.unitsAttackedWith += s.unitsAttackedWith;
  profile.damageDealt += s.damageDealt;
  profile.lifeLost += s.lifeLost;
  profile.unitsLost += s.unitsLost;
  profile.unitsKilled += s.unitsKilled;
  profile.turnsPlayed += game.turns;
  profile.longestGameTurns = Math.max(profile.longestGameTurns, game.turns);

  // ── the per-game highs (BL-31) ──
  // `?? 0` everywhere: a history row written before these existed is MISSING
  // them, and `undefined` would turn every Math.max below into NaN for good.
  const most = (have: number, got: number | undefined): number => Math.max(have, got ?? 0);
  profile.bestGraftParts = most(profile.bestGraftParts, s.bestGraftParts);
  profile.bestSingleHit = most(profile.bestSingleHit, s.bestSingleHit);
  profile.bestCombatDamage = most(profile.bestCombatDamage, s.bestCombatDamage);
  profile.biggestUnit = most(profile.biggestUnit, s.biggestUnit);
  profile.mostUnitsInPlay = most(profile.mostUnitsInPlay, s.mostUnitsInPlay);
  profile.mostResources = most(profile.mostResources, s.mostResources);
  profile.mostCardsInHand = most(profile.mostCardsInHand, s.mostCardsInHand);
  profile.bestSameSpell = most(profile.bestSameSpell, s.bestSameSpell);
  profile.bestUnitsKilled = most(profile.bestUnitsKilled, s.unitsKilled);

  if (!game.finished) {
    profile.unresolved++;
    // a result we cannot read breaks no streak: it says nothing about winning
  } else if (isDraw(game)) {
    // nobody won: the streak neither grows nor breaks
    profile.draws++;
  } else if (s.won) {
    profile.wins++;
    profile.streak = profile.streak >= 0 ? profile.streak + 1 : 1;
    profile.bestStreak = Math.max(profile.bestStreak, profile.streak);
    // Only from a game the engine can still replay end to end. A diverged
    // replay stops early — often before any combat — so "lost no life" and
    // "won on 4 life" would be artefacts of where the log gave out rather
    // than anything that happened at the table.
    if (!game.diverged) {
      /**
       * CR D8.5: an EARLY concession (turn 2) is a win for the record but "not
       * really a full game", so the feats a game that barely happened would
       * hand out for free are withheld from it. Four are gated on `full`:
       *   Blitz     "win by turn 5"            — a turn count, the named case
       *   Ascetic   "past turn 3, ≤3 resources" — a turn count (its own
       *              `turns > 3` already refuses turn 2; gated anyway so the
       *              rule reads in one place if that condition ever moves)
       *   Untouched "lost no life"             — trivially true before combat
       *   Pacifist  "no combat damage"         — same
       * The rest of this block is left alone: Close Call, Last Card and
       * Comeback need a board state a two-turn game cannot reach, Monochrome
       * has its own five-card floor, and the maxima (elements in a win, units
       * lost in a win) can only be made SMALLER by a short game.
       */
      const full = weight === 'normal';
      if (full && s.lifeLost === 0) profile.flawlessWins++;
      if (s.lifeLeft > 0 && s.lifeLeft <= 5) profile.closeWins++;

      // Every win-shaped highlight lives under this same `!game.diverged`
      // guard, and for the same reason the two above do: a diverged replay
      // stops early, often before combat ever happens, so it would hand out
      // "won without dealing combat damage" and "won on three resources" for
      // free to games that simply stopped being readable.
      const elementsPlayed = ELEMENTS.filter(e => (s.cardElements[e] ?? 0) > 0).length;
      profile.bestElementsInAWin = Math.max(profile.bestElementsInAWin, elementsPlayed);
      // Monochrome needs a floor on how much you played, or it fires on a win
      // where you put down one card: "exactly one element" is trivially true
      // of somebody who barely played, and the badge is meant to say you
      // committed to an element, not that you did nothing.
      if (elementsPlayed === 1 && s.unitsPlayed + s.spellsPlayed >= 5) profile.monoWins++;
      profile.bestUnitsLostInAWin = Math.max(profile.bestUnitsLostInAWin, s.unitsLost);

      if (full && game.turns > 0 && game.turns <= 5) profile.blitzWins++;

      /**
       * ⚠ The four below are the ones where LOW is what qualifies — no combat
       * damage, few resources, an empty deck, low life. On a history row
       * written before these counters existed the field is `undefined`, and
       * `?? 0` would read that as "zero resources left, zero cards in deck"
       * and hand every old game all four badges at once. So the whole block
       * is gated on the row actually HAVING been summarized by the code that
       * fills them in. Old rows score nothing here until `--force` re-reads
       * their log, which is the retroactivity limit stated on Profile.
       */
      if (s.combatDamageDealt !== undefined) {
        if (full && s.combatDamageDealt === 0) profile.pacifistWins++;
        // the parenthesis in "3 or fewer resources (which is longer than 3
        // turns)" is a CONDITION, settled by the owner 2026-08-30: the game
        // has to have actually run, so a freak turn-3 win does not qualify
        if (full && (s.resourcesLeft ?? Infinity) <= 3 && game.turns > 3) profile.asceticWins++;
        if ((s.deckLeft ?? Infinity) === 0) profile.deckedWins++;
        // "after dropping to 5 life or less" has to mean you CAME BACK, or
        // it is just Close Call with extra steps: the same win at 4 life
        // would earn both. So the low ebb has to be behind you by the end.
        if ((s.lowestLife ?? Infinity) <= 5 && s.lifeLeft > 5) profile.comebackWins++;
      }
    }
  } else {
    profile.losses++;
    profile.streak = 0;
  }

  if (oppId) {
    const h = profile.opponents[oppId] ?? { games: 0, wins: 0, losses: 0, draws: 0 };
    h.games++;
    if (isDraw(game)) h.draws++;
    else if (game.finished && s.won) h.wins++;
    else if (game.finished) h.losses++;
    profile.opponents[oppId] = h;
  }

  if (!profile.firstPlayed || game.playedAt < profile.firstPlayed) profile.firstPlayed = game.playedAt;
  if (!profile.lastPlayed || game.playedAt > profile.lastPlayed) profile.lastPlayed = game.playedAt;
}

/** Re-evaluate achievements, stamping newly-earned ones with now(). Returns
 * only what was JUST unlocked. Unlocks are sticky: an achievement never
 * un-earns, even if a rebuild changes the numbers under it. */
export function refreshAchievements(account: Account): AchievementState[] {
  const states = evaluateAchievements(account.profile, account);
  const fresh: AchievementState[] = [];
  const now = new Date().toISOString();
  for (const st of states) {
    if (st.earned && !account.achievements[st.id]) {
      account.achievements[st.id] = now;
      fresh.push(st);
    }
  }
  return fresh;
}

/**
 * Fold every profile from `history`, oldest game first, in memory only — so
 * changing how a stat is counted (or adding one) never means hand-editing
 * anyone's numbers. Never incremental: Elo depends on game order, and a
 * re-import, a sign-up claim or a match result changes the past. A newly
 * earned achievement is stamped here; the next write stores the stamp.
 */
export function foldProfiles(): void {
  const byId = new Map(store.accounts.map(a => [a.id, a]));
  for (const a of store.accounts) a.profile = emptyProfile();
  // a game counts once per account, even when both seats were theirs
  const counted = new Set<string>();
  const games = [...store.history].sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  for (const game of games) {
    for (const seat of [0, 1] as Seat[]) {
      const account = byId.get(game.users[seat] ?? '');
      if (!account || counted.has(`${account.id} ${game.code}`)) continue;
      counted.add(`${account.id} ${game.code}`);
      foldSeat(account.profile, game, seat);
    }
  }
  applyRatings();
  for (const a of store.accounts) refreshAchievements(a);
}

/** foldProfiles, then save: for a caller that has just changed the history
 * or something else the fold reads */
export function rebuildProfiles(): void {
  foldProfiles();
  persist();
}

/**
 * BL-02 — write the Elo fold onto the profiles.
 *
 * A SECOND PASS over the same history, and it has to be: `foldSeat` above
 * walks one account at a time, and a rating cannot be computed one account at
 * a time (rating.ts (2)). Running it here rather than inside the loop also
 * means the two passes cannot disagree about which games counted — they read
 * the same `store.history`.
 *
 * Accounts with no rated game are not in the table and keep the 1000/0 that
 * `emptyProfile()` already gave them.
 */
function applyRatings(): void {
  const table: RatingTable = foldRatings([...store.history, ...matchRatingRows()]);
  for (const a of store.accounts) {
    const stand = table.get(a.id);
    if (!stand) continue;
    for (const mode of RATED_MODES) {
      a.profile.rating[mode] = stand[mode].rating;
      a.profile.ratedGames[mode] = stand[mode].games;
    }
  }
}

/**
 * docs/22 §2.6 — one rated row per DECIDED Competitive match, read from the
 * match store (a stamped result: match.ts `finish`), beside the per-game rows
 * the fold skips for being in a match. A game-1 decision weighs as game 1's
 * concession says (CR D8.5), read off that game's own history row.
 */
function matchRatingRows(): RatableGame[] {
  const decided = allMatches().filter(m => m.phase === 'over');
  if (!decided.length) return [];
  return decided
    .map(m => matchRatingRow(m, code => historyGame(code)?.concession))
    .filter((r): r is RatableGame => r !== null);
}

/** Add or replace a history row without folding it (the seeder uses this,
 * then rebuilds — order-independent). A row changed in place must come back
 * through here, or no save writes it. */
export function stashHistory(game: RecordedGame): boolean {
  historyRev++;
  unsaved.add(game.code);
  const i = historyAt.get(game.code);
  if (i !== undefined) { store.history[i] = game; return false; }
  historyAt.set(game.code, store.history.push(game) - 1);
  return true;
}

export const saveAccounts = persist;

// ── views for the client ──────────────────────────────────────────────

/** What anybody may see about an account: the stat sheet, no secrets. */
export interface PublicView {
  /** spec 27: the account's free-for-all tables — counted apart from every 1v1 number */
  tables: ReturnType<typeof tablesFor>;
  id: string;
  username: string;
  createdAt: string;
  favoriteElement: Element | null;
  profile: Profile;
  topCards: { card: CardName; n: number }[];
  earned: number;
  opponents: { id: string; username: string; games: number; wins: number; losses: number; draws: number }[];
  /** BL-17: the trust mark, if any — public, it is a badge */
  badge: AccountBadge | null;
  /** league seasons finished, with the honour each earned — public, they are trophies */
  trophies: LeagueHonour[];
  /** the decks this account has PUBLISHED. Public only — an unlisted deck is
   * reachable by its link and by nothing else, which is the whole difference
   * between the two shared states. Filled in by the route (api-accounts.ts),
   * not here: publicdecks.ts reads collections, collections live on accounts,
   * and importing it here would close that ring. */
  decks?: PublicDeckView[];
}

/** A friend or requester as they appear in a list. */
export interface FriendView {
  id: string; username: string; online: boolean; games: number; wins: number;
  favoriteElement: Element | null; lastPlayed: string | null;
  /** my record against them: games, and the ones that were decided */
  vs: { games: number; wins: number; losses: number; draws: number };
}

/** Everything the owner of an account may see about themselves. */
export function privateView(account: Account, online: (id: string) => boolean): PublicView & {
  achievements: (AchievementState & { earnedAt: string | null })[];
  friends: FriendView[]; incoming: FriendView[]; outgoing: FriendView[];
  /** the players this account blocked — private, never in publicView */
  blocked: { id: string; username: string }[];
  history: MatchRow[];
  discord: string | null;
  provisional?: true;
  admin?: true;
  designer?: true;
  favoritePicked: Element | null;
  availability: { tz: string; grid: string } | null;
} {
  return {
    ...publicView(account),
    /* ⚠ PRIVATE VIEW ONLY, never publicView(). /api/player?name= is
     * unauthenticated, and somebody's Discord handle is not something a
     * stranger gets by typing their username into a box. The bot reads the id
     * through the token-gated /api/bot/profile instead. */
    discord: account.linked?.discord?.username ?? null,
    /** BL-42: still an unnamed guest? The post-game screen offers to keep it. */
    provisional: account.provisional === true ? true : undefined,
    /** BL-16, owner 2026-10-04: an admin is told so about THEMSELVES, so their
     * own profile can offer the dashboard (an installed web app has no address
     * bar to type ?admin=1 into). Absent for everybody else — a player still
     * cannot tell the page exists — and it is only a button: every admin
     * route is gated on the server, never on this. */
    admin: account.admin === true ? true : undefined,
    /** the account's own Card editor button; every card-edit route asks the server */
    designer: account.designer === true ? true : undefined,
    /** the favourite the player CHOSE, or null when it is the one played most */
    favoritePicked: account.favorite ?? null,
    /** the league availability — private, see `Account.league` */
    availability: account.league?.tz && account.league.grid
      ? { tz: account.league.tz, grid: account.league.grid } : null,
    achievements: evaluateAchievements(account.profile, account).map(a => ({
      ...a, earnedAt: account.achievements[a.id] ?? null,
    })),
    friends: account.friends.map(id => friendView(account, id, online)).filter((f): f is FriendView => !!f)
      .sort((a, b) => compareFriends({ ...a, onSite: a.online, games: a.vs.games }, { ...b, onSite: b.online, games: b.vs.games })),
    incoming: account.incoming.map(id => friendView(account, id, online)).filter((f): f is FriendView => !!f),
    outgoing: account.outgoing.map(id => friendView(account, id, online)).filter((f): f is FriendView => !!f),
    blocked: (account.blocked ?? []).flatMap(id => {
      const a = accountById(id);
      return a ? [{ id, username: a.username }] : [];
    }),
    history: recentGames(account.id, 25),
  };
}

/**
 * Set or clear an account's trust mark (BL-17 first slice). `owner: true`
 * marks the site's owner; `judge` 1–3 sets a level, anything else clears it.
 * Neither → the field is removed. Returns what the account now carries.
 * Only the tester-token admin route calls this: there is no in-client way
 * to grant a badge, by design ("Only an admin can grant or revoke a badge").
 */
export function setBadge(account: Account, want: { owner?: unknown; judge?: unknown }): AccountBadge | null {
  const badge: AccountBadge = { since: new Date().toISOString() };
  if (want.owner === true) badge.owner = true;
  if (want.judge === 1 || want.judge === 2 || want.judge === 3) badge.judge = want.judge;
  if (badge.owner || badge.judge) account.badge = badge;
  else delete account.badge;
  persist();
  return account.badge ?? null;
}

/** BL-17: a badge as the other player (or a spectator) sees it at the table —
 * the mark, without the date it was set. Null for no account or no mark.
 *
 * `champion`: the names of the league seasons this account WON, newest
 * first (owner, 2026-11-10, #steward: "champions should have their badges
 * displayed! That's the whole point of the badges existing … I want the
 * competitive people to just *slightly* care about getting a badge by winning
 * a league, then showing it off to everyone"). Only the champion place — a
 * finalist or participant honour stays on the profile. */
export type SeatBadge = { owner?: true; judge?: 1 | 2 | 3; champion?: string[] };
export function seatBadge(account: Account | undefined): SeatBadge | null {
  const b = account?.badge;
  const won = (account?.league?.seasons ?? []).filter(h => h.place === 'champion').map(h => h.name).reverse();
  if (!(b?.owner || b?.judge || won.length)) return null;
  return {
    ...(b?.owner ? { owner: true as const } : {}), ...(b?.judge ? { judge: b.judge } : {}),
    ...(won.length ? { champion: won } : {}),
  };
}

/**
 * BL-16: grant or revoke the admin flag. Returns the flag the account now
 * carries, or throws when the change would leave the deploy with no admin
 * at all.
 *
 * ⚠ THE LAST-ADMIN GUARD IS THE WHOLE OF THE SAFETY HERE. The dashboard is
 * the only in-browser way to grant the flag, and it is refused to anyone who
 * does not already hold it — so an admin who revokes themselves while being
 * the only one locks every remaining route behind a token that lives on the
 * box. That is recoverable (deploy/admin.sh) and it is exactly the SSH the
 * flag exists to avoid, so it is refused instead. Revoking the second-to-last
 * admin is fine; revoking the last is not.
 */
export function setAdmin(account: Account, want: boolean): boolean {
  if (!want && account.admin) {
    const others = store.accounts.filter(a => a.admin && a.id !== account.id);
    if (!others.length) {
      throw new Error('refusing to remove the last admin — grant another one first');
    }
  }
  if (want) account.admin = true;
  else delete account.admin;
  persist();
  return account.admin === true;
}

/** Grant or revoke the designer flag; returns what the account now carries.
 *  No last-holder guard: an admin can always grant it again. */
export function setDesigner(account: Account, want: boolean): boolean {
  if (want) account.designer = true;
  else delete account.designer;
  persist();
  return account.designer === true;
}

/** Every account holding the admin flag. Used by the last-admin guard above
 *  and by the dashboard, which says how many there are. */
export const admins = (): Account[] => store.accounts.filter(a => a.admin);

export function publicView(account: Account): PublicView {
  const p = account.profile;
  return {
    tables: tablesFor(account.id),
    id: account.id,
    username: account.username,
    createdAt: account.createdAt,
    favoriteElement: favoriteOf(account),
    profile: p,
    topCards: Object.entries(p.cards).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([card, n]) => ({ card, n })),
    earned: Object.keys(account.achievements).length,
    badge: account.badge ?? null,
    trophies: account.league?.seasons ?? [],
    opponents: Object.entries(p.opponents).map(([id, h]) => ({
      id, username: accountById(id)?.username ?? 'someone', ...h,
    })).sort((a, b) => b.games - a.games),
  };
}

function friendView(me: Account, id: string, online: (id: string) => boolean): FriendView | null {
  const a = accountById(id);
  if (!a) return null;
  const h = me.profile.opponents[id];
  return {
    id: a.id, username: a.username, online: online(a.id),
    games: a.profile.games, wins: a.profile.wins,
    favoriteElement: favoriteOf(a),
    lastPlayed: a.profile.lastPlayed,
    vs: { games: h?.games ?? 0, wins: h?.wins ?? 0, losses: h?.losses ?? 0, draws: h?.draws ?? 0 },
  };
}

/** One row of the match history, from the point of view of one account. */
export interface MatchRow {
  /** `els`: the draft trio, or the union of both sides (stats.ts gameElements) */
  code: string; playedAt: string; mode: GameMode; els: Element[]; turns: number;
  /**
   * #190 — a game that is not a draft has no trio, it has two sides: [the
   * colours YOU played, theirs]. Absent on a draft row. Derived from the row's
   * cardElements on every read, so the rows stored before the fix (all of them
   * labelled fire/water/earth) read right too.
   */
  sides?: [Element[], Element[]];
  /** the collection deck this seat brought, if any — what the decks page
   * filters on to show "your games with this deck" */
  deckId: string | null;
  finished: boolean; diverged: boolean; result: 'win' | 'loss' | 'drawn' | 'unknown';
  opponent: string; opponentId: string | null;
  life: [number, number];
  unitsPlayed: number; spellsPlayed: number; damageDealt: number;
  favoriteElement: Element | null;
  /**
   * CR D8.5: present only when a concede decided the game. `weight` is computed
   * HERE (concessionWeight) rather than by the client, so the thresholds stay
   * in one file; `mine` says whether this account was the one who conceded.
   * A `walkover` row is in the history and counted nowhere — the tab says so.
   */
  concession?: { turn: number; weight: ConcessionWeight; mine: boolean };
  /** BL-43: present only for a custom-rules game — its rules as summary lines */
  custom?: string[];
  /** CR D8.2: present only for a single card duel — [your card, theirs] */
  single?: [CardName, CardName];
  /** BL-46: present only for a game that took agreed fixes — how many */
  amended?: number;
  /** BL-48: present only for a disputed game — by you, by them, or both */
  disputed?: { mine: boolean; theirs: boolean };
  /** docs/22 §2.6: present only for a game of a Competitive match — "Game 2 of 3" */
  match?: RecordedMatchTag;
  /** docs/25 §8: present only for a game of a cube event — its code */
  cube?: string;
}

/**
 * The past games that say which TRIOS two players have drafted — what the
 * "something we have not played" method (trio.ts) reads. Lifted out of main.ts
 * so the filter can be tested on its own.
 *
 * DRAFT ONLY (#190). Only a draft is played with a trio; any other game's
 * `els` is either the fire/water/earth every constructed room was stamped with
 * or, read properly, the two sides' colours, and three of those can look
 * exactly like a trio. Either way a constructed game would mark a trio as
 * recently played that nobody drafted. A custom draft is out too (BL-43): it
 * says nothing about the standard trios.
 *
 * A seat that is not logged in matches by NAME — a signed-out Ben should
 * still not be handed the trio he played yesterday.
 */
export function trioHistoryRows(
  history: readonly RecordedGame[], users: readonly (string | null)[], names: readonly string[],
): TrioHistoryRow[] {
  const ids = new Set(users.filter((u): u is string => !!u));
  const typed = new Set(names.map(n => n.trim().toLowerCase()));
  return history
    .filter(g => g.mode === 'draft' && !g.custom)
    .filter(g =>
      g.users.some(u => u && ids.has(u))
      || g.names.some(n => typed.has(n.trim().toLowerCase())))
    .map(g => ({ els: g.els, playedAt: g.playedAt }));
}

/** The match history rows an account appears in, newest first. */
export function recentGames(userId: string, limit = 25): MatchRow[] {
  return [...store.history]
    .filter(g => g.users[0] === userId || g.users[1] === userId)
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
    .slice(0, limit)
    .map(g => {
      const seat: Seat = g.users[0] === userId ? 0 : 1;
      const me = g.seats[seat]!, them = g.seats[seat === 0 ? 1 : 0]!;
      const sides = gameSides(g);
      return {
        code: g.code, playedAt: g.playedAt, mode: g.mode, els: gameElements(g), turns: g.turns,
        ...(sides ? { sides: [sides[seat], sides[seat === 0 ? 1 : 0]] as [Element[], Element[]] } : {}),
        // constructed only, exactly as the deck RECORD is folded
        // (collection.ts's deckRecords) — the games tab on a deck filters on
        // this field, so a row that is not in the record must not be in the
        // list either, or the two surfaces disagree about the same game
        deckId: g.mode === 'constructed' ? (g.deckIds?.[seat] ?? null) : null,
        finished: g.finished, diverged: !!g.diverged,
        result: (!g.finished ? 'unknown' : isDraw(g) ? 'drawn' : me.won ? 'win' : 'loss') as MatchRow['result'],
        opponent: g.names[seat === 0 ? 1 : 0],
        opponentId: g.users[seat === 0 ? 1 : 0],
        life: [me.lifeLeft, them.lifeLeft],
        unitsPlayed: me.unitsPlayed, spellsPlayed: me.spellsPlayed,
        damageDealt: me.damageDealt,
        favoriteElement: favoriteElement(me.cardElements),
        ...(g.concession
          ? { concession: { turn: g.concession.turn, weight: concessionWeight(g), mine: g.concession.seat === seat } }
          : {}),
        ...(g.custom ? { custom: rulesSummary(g.custom) } : {}),
        ...(g.single ? { single: [g.single[seat], g.single[seat === 0 ? 1 : 0]] as [CardName, CardName] } : {}),
        ...(g.amended ? { amended: g.amended } : {}),
        ...(g.disputed?.length
          ? { disputed: { mine: g.disputed.includes(seat), theirs: g.disputed.includes(seat === 0 ? 1 : 0) } }
          : {}),
        ...(g.match ? { match: { ...g.match } } : {}),
        ...(g.cube ? { cube: g.cube } : {}),
      };
    });
}

/**
 * BL-48 — tag a recorded game as disputed by `seat`, in place. The room's file
 * carries the same fact (history.ts reads it back on a re-import), so this is
 * only what makes the match history say so before the next sync. Returns false
 * when the game is not in the history (nobody was signed in).
 */
export function markGameDisputed(code: string, seat: Seat): boolean {
  const g = historyGame(code);
  if (!g) return false;
  const seats = new Set<Seat>(g.disputed ?? []);
  seats.add(seat);
  g.disputed = [...seats].sort();
  stashHistory(g);
  persist();
  return true;
}

export interface LeaderRow {
  id: string; username: string; online: boolean; games: number; wins: number;
  losses: number; streak: number; bestStreak: number;
  favoriteElement: Element | null; earned: number; lastPlayed: string | null;
  /** BL-02: the rating in the format this board is showing, and how many
   * rated games are behind it. `listed` is false while that count is under
   * PUBLIC_AFTER — the row still exists so a player can find THEMSELVES. */
  rating: number;
  ratedGames: number;
  listed: boolean;
}

/**
 * The head-to-head board: everybody, ranked.
 *
 * `mode` picks which board. Without one this is the old wins-ordered
 * scoreboard, unchanged — the friends tab still wants that, and so does
 * test-accounts.ts. With one it is the BL-02 ladder for that format, ordered
 * by rating, and it includes rows that are not publicly listable: filtering
 * those out is the CALLER's job (api-accounts.ts), because a player has to be
 * able to see their own position before they are listed, and a rank computed
 * over a filtered list would be a different, smaller number.
 */
export function leaderboard(online: (id: string) => boolean, mode?: RatedMode): LeaderRow[] {
  const rows = store.accounts.map(a => {
    const rating = mode ? a.profile.rating[mode] : START_RATING;
    const ratedGames = mode ? a.profile.ratedGames[mode] : 0;
    return {
      id: a.id, username: a.username, online: online(a.id),
      games: a.profile.games, wins: a.profile.wins, losses: a.profile.losses,
      streak: a.profile.streak, bestStreak: a.profile.bestStreak,
      favoriteElement: favoriteOf(a),
      earned: Object.keys(a.achievements).length,
      lastPlayed: a.profile.lastPlayed,
      rating, ratedGames,
      // an unclaimed guest is a row nobody can ever log in as
      listed: ratedGames >= PUBLIC_AFTER && !a.provisional,
    };
  });
  if (!mode) {
    // the wins scoreboard is what the friends tab shows as "Everyone here";
    // an unclaimed guest is nobody you can befriend (owner, 2026-09-05)
    const guest = new Set(store.accounts.filter(a => a.provisional).map(a => a.id));
    return rows.filter(r => !guest.has(r.id))
      .sort((a, b) => b.wins - a.wins || b.games - a.games || a.username.localeCompare(b.username));
  }
  // The ladder. Anybody with no rated game in this format is not on it at
  // all — an untouched 1000 is not a standing, and seeding the board with
  // every registered account at the same number would bury the players who
  // have actually played.
  return rows
    .filter(r => r.ratedGames > 0)
    .sort((a, b) => b.rating - a.rating || b.ratedGames - a.ratedGames || a.username.localeCompare(b.username));
}

export { ELEMENTS };
