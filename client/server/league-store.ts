/* THE LEAGUE — the half that remembers (docs/20-league.md).
 *
 * league.ts decides; this file keeps. It owns `var/league.json` — every
 * season, its entrants, pairings and results, and the OUTBOX — and it is the
 * only thing that moves a season from one phase to the next.
 *
 * ── THE OUTBOX, AND WHY NOT A PUSH ───────────────────────────────────────
 *
 * The queue's events sit in a bounded in-memory ring (hooks.ts) that the bot
 * polls, so a server restart or a long enough bot outage loses some. That is
 * fine for "someone is queueing" and not fine for "here are your opponents for
 * the week". So every league message is
 * a ROW here, written in the same atomic write as the change that caused it,
 * and it stays until the bot PULLS it (`/api/bot/league/outbox`) and ACKS it.
 * Neither side can lose one across a restart; a row the bot sent but never
 * acked is at worst sent twice, never zero times.
 *
 * ── PHASES ───────────────────────────────────────────────────────────────
 *
 * -1 announced · 0 sign-ups · 1..weeks · final · closed (league.ts). An
 * AUTOMATIC season follows its calendar (`tick`); a MANUAL one only moves when
 * the organizer presses Advance — that is how a test season runs a month in
 * half an hour, and nothing else about it differs. `hold` stops an automatic
 * season at its next boundary until the organizer advances it by hand.
 */
import { leagueFile } from './statepaths.ts';
import { arrayOfRecords, isRecord, readStoreFile, writeStoreFile } from './store-file.ts';
import { notePersist } from './store-health.ts';
import { accountById, admins, setLeagueHonour, type Account, type LeagueHonour } from './accounts.ts';
import {
  MIN_HOURS, calendarPhase, closedPhase, finalPhase, hoursIn, meetings, overlapScore, pairKey, pairWeek, phaseLabel,
  phaseStart, sharedWindows, standings, WEEK_MS,
  type LeagueMatch, type MatchResult, type Outcome, type Pairing, type SeasonClock, type StandingRow, type Window,
} from './league.ts';

export interface Entrant {
  userId: string;
  joinedAt: string;
  /** the phase it was when they joined: 0 = during sign-ups, 1 = a late entry in week 1 */
  joinedPhase: number;
  /** weeks they asked to sit out */
  skips: number[];
  withdrawnAt?: string;
}

/**
 * What a season's games are (owner, 2026-11-01). 'draft' is the October
 * season's: one live draft, random elements. 'constructed' is "casual
 * constructed": each player brings any deck to each game, the same one or a
 * different one every time. 'competitive' (docs/22 §6.2, 2026-11-02) is
 * Competitive Constructed: each league match is a best-of-three CC MATCH with
 * a registered deck and sideboard. A row written before the field existed has
 * none, and reads as draft — `formatOf`, never `s.format`.
 */
export type LeagueFormat = 'draft' | 'constructed' | 'competitive';
export const LEAGUE_FORMATS: readonly LeagueFormat[] = ['draft', 'constructed', 'competitive'];
/** ⚠ a format is one this build KNOWS, read by membership: the old
 * `=== 'constructed' ? … : 'draft'` read every new format as a draft */
export const formatOf = (s: { format?: unknown }): LeagueFormat =>
  (LEAGUE_FORMATS as readonly unknown[]).includes(s.format) ? s.format as LeagueFormat : 'draft';
/** the format a season's rooms are played in: a competitive season's games
 * are constructed games (each a game of a CC match) */
export const roomModeOf = (f: LeagueFormat): 'draft' | 'constructed' => (f === 'draft' ? 'draft' : 'constructed');

export type LeaguePlay = 'paired' | 'open';
export type LeagueElements = 'random' | 'rank';
export const DEFAULT_MIN_GAMES = 10;
export const isOpenPlay = (s: { play?: unknown }): boolean => s.play === 'open';
export const elementsOf = (s: { elements?: unknown }): LeagueElements => (s.elements === 'rank' ? 'rank' : 'random');
export const minGamesOf = (s: { minGames?: unknown }): number =>
  (typeof s.minGames === 'number' && Number.isInteger(s.minGames) && s.minGames >= 1 ? s.minGames : DEFAULT_MIN_GAMES);

export interface Season extends SeasonClock {
  /** `[a-z0-9-]`, e.g. `2026-10` — also the prefix of every match id */
  id: string;
  name: string;
  /** absent on a draft season (every season before November 2026): read it with formatOf */
  format?: LeagueFormat;
  /** opponents per week (capped at entrants − 1 when paired) */
  perWeek: number;
  /** 'open': no pairings. Entrants play whoever they like, as often as they like, from
   * week 1 until the final, and the table ranks win rate among those with `minGames`
   * games. Absent = weekly pairings, every season before December 2026. */
  play?: 'open';
  /** open play: the games a player needs to be on the leaderboard */
  minGames?: number;
  /** how a draft season's rooms choose their elements: 'rank' = ranked choice. Absent = random */
  elements?: 'rank';
  /** follows its calendar; false = moves only when the organizer advances it */
  auto: boolean;
  /** an automatic season waits at its next boundary */
  hold: boolean;
  /** seen by admins and its own entrants only — the prod smoke test */
  hidden: boolean;
  /** a late sign-up is accepted until this week's pairings go out */
  lateUntil: number;
  phase: number;
  createdAt: string;
  entrants: Entrant[];
  matches: LeagueMatch[];
  /** week → the player who was short that week */
  shorts: Record<string, string>;
  /** the final's winner, once the season is closed */
  champion?: string;
  /** what happened when, for the organizer */
  log: { at: string; what: string }[];
}

/** Who a row is for: an account id, or null for the league channel. */
export interface OutboxRow {
  id: number;
  season: string;
  to: string | null;
  kind: OutboxKind;
  /** everything the bot needs to render it; `ids` lists every account it names */
  data: Record<string, unknown> & { ids?: string[] };
  createdAt: string;
  sentAt?: string;
  /** why it could not be delivered: 'dm-closed', 'not-linked', … */
  failed?: string;
  /** when its recipient read it in the bell (ui/inbox.ts) — the site's own
   * delivery, beside the bot's. Never set on a channel row. */
  readAt?: string;
}

export type OutboxKind =
  | 'signup'         // you are in
  | 'signups-open'   // channel
  | 'pairings'       // your opponents this week
  | 'sitting-out'    // you skipped this week, or the numbers left you out
  | 'week-pairings'  // channel: the whole week
  | 'week-closed'    // channel: the table after a week
  | 'final'          // you are in the final / channel: the final is X vs Y
  | 'result'         // a match settled
  | 'challenge'      // week 0: somebody started a league game with you
  | 'waiting'        // your opponent opened your match and is waiting in it
  | 'season'         // the season is over: your place / channel: the champion
  | 'time'           // your opponent suggests a time for your match
  | 'time-agreed'    // your opponent accepted the time you suggested
  | 'time-reminder'  // your match's agreed time is fifteen minutes away (to both)
  | 'dispute';       // to each organizer: a player disputed the game that settled a match (BL-48, CT-339)

interface LeagueStore { version: 1; seasons: Season[]; outbox: OutboxRow[]; nextId: number }

/** sent and failed rows are kept this long, for the organizer to look at */
const OUTBOX_KEEP_MS = 30 * 24 * 3_600_000;

let store: LeagueStore | null = null;
let fileOverride: string | null = null;
const filePath = (): string => fileOverride ?? leagueFile();

const isLeagueShape = (raw: unknown): boolean =>
  isRecord(raw) && (raw['version'] === undefined || raw['version'] === 1)
  && arrayOfRecords(raw['seasons']) && arrayOfRecords(raw['outbox'])
  && (raw['nextId'] === undefined || typeof raw['nextId'] === 'number');

/** The store, read on first use. An absent file is an empty league; a present
 * one that does not load throws StoreLoadError on every use, so nothing is
 * ever written over it (store-file.ts). Boot calls loadLeague to surface that. */
function db(): LeagueStore {
  if (store) return store;
  const raw = readStoreFile(filePath(), isLeagueShape) as Partial<LeagueStore> | undefined;
  store = { version: 1, seasons: raw?.seasons ?? [], outbox: raw?.outbox ?? [], nextId: raw?.nextId ?? 1 };
  return store;
}

/** Re-read the file (boot, and tests). Throws StoreLoadError on a bad file. */
export function loadLeague(): void { store = null; db(); }

/** Tests only: point the store at a throwaway file. Returns a restore function. */
export function useLeagueFile(path: string): () => void {
  const prev = fileOverride;
  fileOverride = path;
  loadLeague();
  return () => { fileOverride = prev; loadLeague(); };
}

/** Temp file + rename, the previous generation kept as .bak (store-file.ts):
 * a crash mid-write must not leave half a season. A failure is visible in
 * storeHealth(). */
function persist(now = Date.now()): void {
  const s = db();
  s.outbox = s.outbox.filter(r => !(r.sentAt || r.failed) || now - Date.parse(r.sentAt ?? r.createdAt) < OUTBOX_KEEP_MS);
  try {
    writeStoreFile(filePath(), JSON.stringify(s, null, 1));
    notePersist('league', null);
  } catch (err) {
    notePersist('league', err);
  }
}

const iso = (ms: number): string => new Date(ms).toISOString();
const nameOf = (id: string): string => accountById(id)?.username ?? 'someone';

/** The Discord name a player gave for the league, else the handle of a linked
 * Discord account, else null. Typed and unverified (owner, 2026-10-04). */
export function contactOf(a: Account | undefined): string | null {
  return a?.league?.contact || a?.linked?.discord?.username || null;
}
const contactById = (id: string): string | null => contactOf(accountById(id));

function send(season: Season, to: string | null, kind: OutboxKind, data: OutboxRow['data'], now: number): void {
  const s = db();
  s.outbox.push({ id: s.nextId++, season: season.id, to, kind, data, createdAt: iso(now) });
}

function note(season: Season, what: string, now: number): void {
  season.log.push({ at: iso(now), what });
  if (season.log.length > 200) season.log.splice(0, season.log.length - 200);
}

// ── reading ───────────────────────────────────────────────────────────

export const allSeasons = (): Season[] => db().seasons;
export const seasonById = (id: string): Season | undefined => db().seasons.find(s => s.id === id);

export const isClosed = (s: Season): boolean => s.phase >= closedPhase(s);

/** Can this viewer see this season at all? A hidden one is for admins and its own entrants. */
export function canSee(s: Season, viewer: Account | undefined, admin: boolean): boolean {
  return !s.hidden || admin || (!!viewer && s.entrants.some(e => e.userId === viewer.id));
}

/**
 * The season a page should show: the newest one still running (or announced),
 * else the newest finished one. `?season=` picks a particular one instead.
 */
export function currentSeason(viewer: Account | undefined, admin: boolean): Season | null {
  const visible = db().seasons.filter(s => canSee(s, viewer, admin));
  const live = visible.filter(s => !isClosed(s));
  const pick = (xs: Season[]): Season | null =>
    xs.length ? xs.reduce((a, b) => (Date.parse(b.start) > Date.parse(a.start) ? b : a)) : null;
  return pick(live) ?? pick(visible);
}

/**
 * Every season this viewer can see that is not over, oldest first. Two run at
 * once for a week each month: the old season's final IS the new one's sign-up
 * week (owner, 2026-11-01), so a player must be able to play the one and join
 * the other. `currentSeason` is the newest of these; the page, the banner and
 * the bot show the rest beside it.
 */
export function liveSeasons(viewer: Account | undefined, admin: boolean): Season[] {
  return db().seasons.filter(s => canSee(s, viewer, admin) && !isClosed(s))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export const activeEntrants = (s: Season): Entrant[] => s.entrants.filter(e => !e.withdrawnAt);

/** The table, over everybody who entered (a withdrawn player keeps the results they played). */
export function table(s: Season): StandingRow[] {
  return standings(s.entrants.map(e => e.userId), s.matches, isOpenPlay(s) ? { minGames: minGamesOf(s) } : {});
}

/** The phase in which a match can no longer be played: the next one, except an
 * open-play season's game, which stays open until the final begins. */
export const closesIn = (s: Season, m: LeagueMatch): number =>
  (isOpenPlay(s) && !m.final && m.week >= 1 ? finalPhase(s) : m.week + 1);
const live = (s: Season, m: LeagueMatch): boolean => s.phase >= m.week && s.phase < closesIn(s, m);

const recordOf = (rows: StandingRow[], id: string): string => {
  const r = rows.find(x => x.id === id);
  return r ? `${r.w}–${r.l}` : '0–0';
};

// ── the organizer's side: seasons ─────────────────────────────────────

export interface SeasonInput {
  id: string; name: string; signupOpens: string; start: string;
  weeks: number; perWeek: number; auto: boolean; hidden: boolean; lateUntil?: number;
  /** omitted = draft */
  format?: LeagueFormat;
  /** omitted = paired */
  play?: LeaguePlay;
  minGames?: number;
  /** omitted = random */
  elements?: LeagueElements;
}

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function checkInput(i: Partial<SeasonInput>): string | null {
  if (!i.id || !/^[a-z0-9][a-z0-9-]{0,23}$/.test(i.id)) return 'the id is 1–24 lowercase letters, digits and dashes, like 2026-10';
  if (!i.name || i.name.length > 60) return 'give the season a name (60 characters at most)';
  if (!i.signupOpens || Number.isNaN(Date.parse(i.signupOpens))) return 'sign-ups need an opening date';
  if (!i.start || Number.isNaN(Date.parse(i.start))) return 'week 1 needs a start date';
  if (Date.parse(i.signupOpens) > Date.parse(i.start)) return 'sign-ups must open before week 1 starts';
  if (!Number.isInteger(i.weeks) || i.weeks! < 1 || i.weeks! > 8) return 'a season is 1–8 weeks';
  if (!Number.isInteger(i.perWeek) || i.perWeek! < 1 || i.perWeek! > 6) return '1–6 opponents a week';
  if (i.lateUntil !== undefined && (!Number.isInteger(i.lateUntil) || i.lateUntil < 1 || i.lateUntil > i.weeks!)) {
    return 'late sign-ups must close by a week of the season';
  }
  if (i.format !== undefined && !LEAGUE_FORMATS.includes(i.format)) return 'the format is draft, constructed or competitive';
  if (i.play !== undefined && i.play !== 'paired' && i.play !== 'open') return 'play is paired or open';
  if (i.minGames !== undefined && (!Number.isInteger(i.minGames) || i.minGames < 1 || i.minGames > 50)) return 'the minimum is 1–50 games';
  if (i.elements !== undefined && i.elements !== 'random' && i.elements !== 'rank') return 'elements are random or ranked choice';
  return null;
}

export function createSeason(i: SeasonInput, now: number): Res<{ season: Season }> {
  const bad = checkInput(i);
  if (bad) return { ok: false, error: bad };
  if (seasonById(i.id)) return { ok: false, error: `there is already a season called ${i.id}` };
  const season: Season = {
    id: i.id, name: i.name, signupOpens: iso(Date.parse(i.signupOpens)), start: iso(Date.parse(i.start)),
    // written only when it is not the default, so a draft season's row is
    // exactly what it was before formats existed
    ...(i.format && i.format !== 'draft' ? { format: i.format } : {}),
    ...(i.play === 'open' ? { play: 'open' as const, minGames: i.minGames ?? DEFAULT_MIN_GAMES } : {}),
    ...(i.elements === 'rank' ? { elements: 'rank' as const } : {}),
    weeks: i.weeks, perWeek: i.perWeek, auto: i.auto, hold: false, hidden: i.hidden,
    lateUntil: Math.min(i.lateUntil ?? 2, i.weeks), phase: -1, createdAt: iso(now),
    entrants: [], matches: [], shorts: {}, log: [],
  };
  db().seasons.push(season);
  note(season, 'created', now);
  // an automatic season whose sign-ups are already due opens now
  if (season.auto) catchUp(season, now);
  persist(now);
  return { ok: true, season };
}

/** Why this season's format can no longer change, or null: once any of its
 * league games has a room, that room was built for the format it had. */
export function formatProblem(s: Season): string | null {
  const opened = s.matches.find(m => m.room || m.result);
  return opened ? 'the format and elements are fixed once a league game has been opened' : null;
}

/** Change a season. The calendar can only change before week 1 is paired, the
 * format only before any league game is opened; `hold`, `hidden`, `auto` and
 * the name at any time. */
export function updateSeason(id: string, patch: Partial<SeasonInput> & { hold?: boolean }, now: number): Res<{ season: Season }> {
  const s = seasonById(id);
  if (!s) return { ok: false, error: 'no such season' };
  const calendar = ['signupOpens', 'start', 'weeks', 'perWeek', 'lateUntil', 'play', 'minGames'] as const;
  if (s.phase >= 1 && calendar.some(k => patch[k] !== undefined)) {
    return { ok: false, error: 'the calendar is fixed once week 1 is paired' };
  }
  if ((patch.format !== undefined && patch.format !== formatOf(s))
    || (patch.elements !== undefined && patch.elements !== elementsOf(s))) {
    const why = formatProblem(s);
    if (why) return { ok: false, error: why };
  }
  const next = { ...s, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Season;
  const bad = checkInput(next);
  if (bad) return { ok: false, error: bad };
  if (next.format && next.format !== 'draft') s.format = next.format; else delete s.format;
  if (next.play === 'open') { s.play = 'open'; s.minGames = next.minGames ?? DEFAULT_MIN_GAMES; } else { delete s.play; delete s.minGames; }
  if (next.elements === 'rank') s.elements = 'rank'; else delete s.elements;
  s.name = next.name; s.auto = next.auto === true; s.hidden = next.hidden === true;
  s.signupOpens = iso(Date.parse(next.signupOpens)); s.start = iso(Date.parse(next.start));
  s.weeks = next.weeks; s.perWeek = next.perWeek; s.lateUntil = Math.min(next.lateUntil, next.weeks);
  if (patch.hold !== undefined) s.hold = patch.hold === true;
  note(s, `settings changed: ${Object.keys(patch).join(', ')}`, now);
  if (s.auto) catchUp(s, now);
  persist(now);
  return { ok: true, season: s };
}

/** Only a HIDDEN season can be deleted — a test season. A real one is kept
 * even when it went wrong: people's results are in it. */
export function deleteSeason(id: string): Res {
  const st = db();
  const s = seasonById(id);
  if (!s) return { ok: false, error: 'no such season' };
  if (!s.hidden) return { ok: false, error: 'only a hidden (test) season can be deleted' };
  st.seasons = st.seasons.filter(x => x !== s);
  st.outbox = st.outbox.filter(r => r.season !== id);
  persist();
  return { ok: true };
}

// ── the player's side ─────────────────────────────────────────────────

/** Why this account cannot join right now, or null if it can. */
export function joinProblem(s: Season, account: Account, opts: { byAdmin?: boolean } = {}): string | null {
  const e = s.entrants.find(x => x.userId === account.id);
  if (e && !e.withdrawnAt) return 'you are already in';
  if (s.phase < 0 && !opts.byAdmin) return 'sign-ups are not open yet';
  if (s.phase >= finalPhase(s)) return 'this season is over';
  if (s.phase >= s.lateUntil && !opts.byAdmin) return 'late sign-ups for this season have closed';
  if (account.provisional && !opts.byAdmin) return 'give your guest account a name and password first';
  const grid = account.league?.grid;
  if (!account.league?.tz || !grid) return 'set when you are usually free first';
  if (hoursIn(grid) < MIN_HOURS && !opts.byAdmin) return `mark at least ${MIN_HOURS} hours a week when you could play`;
  // owner, 2026-10-04: a typed Discord name, not a linked account — opponents
  // arrange their games on Discord, and the bot is not in the community's server
  if (!opts.byAdmin && !contactOf(account)) return 'add your Discord name, so your opponents can message you';
  return null;
}

export function joinSeason(s: Season, account: Account, now: number, opts: { byAdmin?: boolean } = {}): Res {
  const why = joinProblem(s, account, opts);
  if (why) return { ok: false, error: why };
  const had = s.entrants.find(x => x.userId === account.id);
  if (had) { delete had.withdrawnAt; had.joinedPhase = Math.max(0, s.phase); }
  else s.entrants.push({ userId: account.id, joinedAt: iso(now), joinedPhase: Math.max(0, s.phase), skips: [] });
  note(s, `${account.username} joined${opts.byAdmin ? ' (added by the organizer)' : ''}`, now);
  const firstWeek = Math.max(1, s.phase + 1);
  send(s, account.id, 'signup', {
    season: s.name, format: formatOf(s), firstWeek, weeks: s.weeks,
    firstPairings: Math.floor(phaseStart(s, firstWeek) / 1000),
    late: s.phase >= 1,
    ...(isOpenPlay(s) ? { open: true, minGames: minGamesOf(s) } : {}),
  }, now);
  persist(now);
  return { ok: true };
}

/** Leave. During sign-ups that removes the entry outright; later it withdraws
 * (the results already played stay in the table, and no more pairings come). */
export function leaveSeason(s: Season, account: Account, now: number): Res {
  const e = s.entrants.find(x => x.userId === account.id && !x.withdrawnAt);
  if (!e) return { ok: false, error: 'you are not in this season' };
  if (s.phase >= closedPhase(s)) return { ok: false, error: 'this season is over' };
  if (s.phase <= 0) s.entrants = s.entrants.filter(x => x !== e);
  else e.withdrawnAt = iso(now);
  note(s, `${account.username} left`, now);
  persist(now);
  return { ok: true };
}

/** Sit out (or stop sitting out) a week whose pairings have not gone out yet. */
export function setSkip(s: Season, account: Account, week: number, on: boolean, now: number): Res<{ skips: number[] }> {
  const e = s.entrants.find(x => x.userId === account.id && !x.withdrawnAt);
  if (!e) return { ok: false, error: 'you are not in this season' };
  if (isOpenPlay(s)) return { ok: false, error: 'this season has no pairings to sit out: play when you like' };
  if (!Number.isInteger(week) || week < 1 || week > s.weeks) return { ok: false, error: 'no such week' };
  if (week <= s.phase) return { ok: false, error: `week ${week}'s pairings are already out` };
  e.skips = on ? [...new Set([...e.skips, week])].sort((a, b) => a - b) : e.skips.filter(w => w !== week);
  note(s, `${account.username} ${on ? 'will sit out' : 'will play'} week ${week}`, now);
  persist(now);
  return { ok: true, skips: e.skips };
}

/** Why the running week cannot be paired again, or null when it can: only
 * while nobody has started on it — no result, no room, no time suggested. */
export function repairProblem(s: Season): string | null {
  const k = s.phase;
  if (isOpenPlay(s)) return 'an open-play season has no pairings';
  if (k < 1 || k > s.weeks) return 'only a running week can be paired again';
  const begun = s.matches.find(m => m.week === k && (m.result || m.room || m.time));
  return begun ? `${nameOf(begun.a)} vs ${nameOf(begun.b)} has already started` : null;
}

/** The organizer throws the running week's pairings away and pairs it again —
 * putting back in a player who sat it out by mistake. Its pairing messages go
 * with it, so nobody's bell keeps the old opponents. */
export function repairWeek(s: Season, now: number, opts: { putBack?: string } = {}): Res<{ matches: number }> {
  const problem = repairProblem(s);
  if (problem) return { ok: false, error: problem };
  const k = s.phase;
  if (opts.putBack) {
    const e = activeEntrants(s).find(x => x.userId === opts.putBack);
    if (!e || !e.skips.includes(k)) return { ok: false, error: `they are not sitting week ${k} out` };
    e.skips = e.skips.filter(w => w !== k);
    note(s, `${nameOf(e.userId)} put back into week ${k}`, now);
  }
  s.matches = s.matches.filter(m => m.week !== k);
  delete s.shorts[String(k)];
  const gone = new Set<OutboxKind>(['pairings', 'sitting-out', 'week-pairings']);
  db().outbox = db().outbox.filter(r => !(r.season === s.id && gone.has(r.kind) && r.data['week'] === k));
  publishWeek(s, k, now);
  persist(now);
  return { ok: true, matches: s.matches.filter(m => m.week === k).length };
}

// ── week 0: sign-up week games (owner, 2026-10-04) ─────────────────────
//
// Sign-up week has no pairings. Instead the page RECOMMENDS the players whose
// hours overlap yours, and either of you can start a league game against the
// other — capped like a normal week: at most `perWeek` week-0 matches each,
// one per opponent. They are not rated — two players chose each other, which
// is what the rating keeps off the ladder — and, since 2026-11-10, not in the
// table either (league.ts `counts`: the owner wants only the paired matches
// in anybody's record). They are practice. One that was never played simply vanishes when week 1 is paired
// (it was optional, so it is not "unplayed", and it does not count as a
// meeting for week 1's repeat penalty).

/** the 7 days ending when week 1 starts — sign-up week's own week */
const weekZeroStart = (s: Season): number => phaseStart(s, 1) - WEEK_MS;
const weekZero = (s: Season): LeagueMatch[] => s.matches.filter(m => m.week === 0);
const isIn = (s: Season, id: string): boolean => activeEntrants(s).some(e => e.userId === id);

/** Open play: a challenge can be made from week 1 until the final, as often as
 * the two like; one unfinished game between the same two at a time. */
const openPlaying = (s: Season): boolean => isOpenPlay(s) && s.phase >= 1 && s.phase <= s.weeks;
/** the week a challenge made now is filed under, and the hour its shared windows count from */
const challengeWeekStart = (s: Season): number => (s.phase === 0 ? weekZeroStart(s) : phaseStart(s, s.phase));

/** What a viewer may still do in week 0 (or an open-play week) with this opponent, or why not. */
function challengeProblem(s: Season, me: string, them: string): string | null {
  if (openPlaying(s)) {
    if (me === them) return 'that is you';
    if (!isIn(s, me)) return 'join the league first';
    if (!isIn(s, them)) return 'they are not in the league';
    if (s.matches.some(m => !m.final && m.week >= 1 && !m.result && pairKey(m.a, m.b) === pairKey(me, them))) {
      return 'finish the game you already have with them first';
    }
    return null;
  }
  if (s.phase !== 0) return 'league games before week 1 are only for sign-up week';
  if (me === them) return 'that is you';
  if (!isIn(s, me)) return 'join the league first';
  if (!isIn(s, them)) return 'they are not in the league';
  const w0 = weekZero(s);
  if (w0.some(m => pairKey(m.a, m.b) === pairKey(me, them))) return 'you already have a game with them this week';
  const count = (id: string): number => w0.filter(m => m.a === id || m.b === id).length;
  if (count(me) >= s.perWeek) return `you already have ${s.perWeek} games this week`;
  if (count(them) >= s.perWeek) return `they already have ${s.perWeek} games this week`;
  return null;
}

/** Start a week-0 league game with another entrant. */
export function challenge(s: Season, me: Account, themId: string, now: number): Res<{ match: string }> {
  const why = challengeProblem(s, me.id, themId);
  if (why) return { ok: false, error: why };
  const k = s.phase;
  const prefix = `${s.id}-w${k}-`;
  const n = 1 + s.matches.filter(m => m.week === k && m.id.startsWith(prefix))
    .reduce((hi, m) => Math.max(hi, Number(m.id.slice(prefix.length)) || 0), 0);
  const windows = sharedWindows(avOf(me.id), avOf(themId), challengeWeekStart(s)).filter(w => w.start + w.hours * 3_600_000 > now);
  const m: LeagueMatch = { id: `${prefix}${n}`, week: k, a: me.id, b: themId, windows };
  s.matches.push(m);
  note(s, `${me.username} started a ${k === 0 ? 'sign-up week' : 'league'} game with ${nameOf(themId)} (${m.id})`, now);
  send(s, themId, 'challenge', {
    season: s.name, match: m.id, from: { id: me.id, name: me.username, contact: contactOf(me) },
    windows: windowsOut(windows), deadline: unix(phaseStart(s, closesIn(s, m))), ids: [themId, me.id],
    ...(k >= 1 ? { counts: true } : {}),
  }, now);
  persist(now);
  return { ok: true, match: m.id };
}

/** Call off a week-0 game nobody has finished. Either player may. */
export function cancelChallenge(s: Season, me: Account, matchId: string, now: number): Res {
  const m = s.matches.find(x => x.id === matchId);
  if (!m || m.final || (m.week !== 0 && !isOpenPlay(s))) return { ok: false, error: 'no such game' };
  if (m.a !== me.id && m.b !== me.id) return { ok: false, error: 'that is not your game' };
  if (m.result) return { ok: false, error: 'that game is already decided' };
  s.matches = s.matches.filter(x => x !== m);
  note(s, `${me.username} called off ${m.id}`, now);
  persist(now);
  return { ok: true };
}

/** Week 0 ends: the games that were never played vanish (see above). */
function closeWeekZero(s: Season, now: number): void {
  const drop = weekZero(s).filter(m => !m.result);
  if (!drop.length) return;
  s.matches = s.matches.filter(m => !drop.includes(m));
  note(s, `sign-up week closed: ${drop.length} unplayed game${drop.length === 1 ? '' : 's'} dropped`, now);
}

/** The players a viewer could play in week 0, best overlap first: everybody
 * else in the league, with the hours you share for the rest of the week. */
function suggestionsFor(s: Season, me: Account, now: number) {
  if ((s.phase !== 0 && !openPlaying(s)) || !isIn(s, me.id)) return [];
  const mine = avOf(me.id);
  return activeEntrants(s).filter(e => e.userId !== me.id).map(e => {
    const windows = sharedWindows(mine, avOf(e.userId), challengeWeekStart(s))
      .filter(w => w.start + w.hours * 3_600_000 > now);
    return {
      id: e.userId, name: nameOf(e.userId), contact: contactById(e.userId),
      days: overlapScore(windows), hours: windows.reduce((n, w) => n + w.hours, 0),
      windows: windows.slice(0, 4),
      problem: challengeProblem(s, me.id, e.userId),
    };
  }).sort((x, y) => y.days - x.days || y.hours - x.hours || x.name.localeCompare(y.name));
}

// ── playing a match ───────────────────────────────────────────────────

/** Can this player open this match's room right now? The match, and who
 * plays it, if so. Only a match of the phase the season is in: a week's
 * matches while it runs, the final in the final week, week 0 in sign-up week. */
export function matchToOpen(s: Season, me: Account, matchId: string): Res<{ match: LeagueMatch }> {
  const m = s.matches.find(x => x.id === matchId);
  if (!m) return { ok: false, error: 'no such match' };
  if (m.a !== me.id && m.b !== me.id) return { ok: false, error: 'that is not your match' };
  if (m.result) return { ok: false, error: 'that match is already decided' };
  if (!live(s, m)) return { ok: false, error: m.week > s.phase ? 'that match is not open yet' : 'that week is over' };
  return { ok: true, match: m };
}

/** The room is open (or was found open): remember it, and tell the opponent
 * once per half hour that somebody is waiting for them. */
export function matchOpened(s: Season, m: LeagueMatch, me: Account, code: string, now: number): void {
  m.room = code;
  const them = m.a === me.id ? m.b : m.a;
  if (!m.pingAt || now - Date.parse(m.pingAt) > 30 * 60_000) {
    m.pingAt = iso(now);
    send(s, them, 'waiting', {
      season: s.name, match: m.id, from: { id: me.id, name: me.username, contact: contactOf(me) },
      ids: [them, me.id],
    }, now);
  }
  persist(now);
}

// ── agreeing a time ──────────────────────────────────────────────────
//
// Owner, 2026-10-18: one suggestion at a time. Either player suggests; the
// other accepts or suggests another, which replaces it. The time is epoch ms
// and the bell, the League page and Discord each show it in the READER's own
// zone. Fifteen minutes before an agreed time both are reminded, once.

/** how far ahead of an agreed time the reminder goes */
export const REMIND_BEFORE_MS = 15 * 60_000;
/** a suggestion must leave at least this long to answer it */
const SUGGEST_LEAD_MS = 10 * 60_000;

/** Suggest when to play. A suggestion that names the very time the other
 * player already suggested is an acceptance of it, not a second suggestion. */
export function suggestTime(s: Season, me: Account, matchId: string, at: number, now: number): Res<{ match: LeagueMatch }> {
  // a time can be arranged for exactly the matches that can be opened
  const r = matchToOpen(s, me, matchId);
  if (!r.ok) return r;
  const m = r.match;
  if (!Number.isFinite(at)) return { ok: false, error: 'that is not a time' };
  at = Math.floor(at / 60_000) * 60_000;
  const deadline = phaseStart(s, closesIn(s, m));
  if (at < now + SUGGEST_LEAD_MS) return { ok: false, error: 'pick a time at least ten minutes from now' };
  if (at >= deadline) return { ok: false, error: 'pick a time before this week\'s matches close' };
  if (m.time && !m.time.agreed && m.time.by !== me.id && m.time.at === at) return acceptTime(s, me, matchId, now);
  m.time = { at, by: me.id };
  const them = m.a === me.id ? m.b : m.a;
  send(s, them, 'time', {
    season: s.name, match: m.id, at: unix(at), deadline: unix(deadline),
    from: { id: me.id, name: me.username, contact: contactOf(me) }, ids: [them, me.id],
  }, now);
  note(s, `${m.id}: ${me.username} suggests ${iso(at)}`, now);
  persist(now);
  return { ok: true, match: m };
}

/** Accept the other player's suggestion. */
export function acceptTime(s: Season, me: Account, matchId: string, now: number): Res<{ match: LeagueMatch }> {
  // a time can be arranged for exactly the matches that can be opened
  const r = matchToOpen(s, me, matchId);
  if (!r.ok) return r;
  const m = r.match;
  if (!m.time) return { ok: false, error: 'nobody has suggested a time yet' };
  if (m.time.by === me.id) return { ok: false, error: 'that is your own suggestion — your opponent accepts it' };
  if (m.time.agreed) return { ok: true, match: m };
  if (m.time.at <= now) return { ok: false, error: 'that time has passed — suggest another' };
  m.time.agreed = true;
  send(s, m.time.by, 'time-agreed', {
    season: s.name, match: m.id, at: unix(m.time.at),
    from: { id: me.id, name: me.username, contact: contactOf(me) }, ids: [m.time.by, me.id],
  }, now);
  note(s, `${m.id}: ${me.username} agreed to ${iso(m.time.at)}`, now);
  persist(now);
  return { ok: true, match: m };
}

/** Fifteen minutes out, tell both — once, and only for a match still to play.
 * A server that was down over the moment still reminds up to the time itself;
 * later than that a reminder is no use to anybody. */
function remindTimes(s: Season, now: number): void {
  let any = false;
  for (const m of s.matches) {
    const t = m.time;
    if (!t?.agreed || t.remindedAt || m.result || !live(s, m)) continue;
    if (now < t.at - REMIND_BEFORE_MS || now > t.at) continue;
    t.remindedAt = iso(now);
    for (const [me, them] of [[m.a, m.b], [m.b, m.a]] as const) {
      send(s, me, 'time-reminder', {
        season: s.name, match: m.id, at: unix(t.at),
        opponent: { id: them, name: nameOf(them), contact: contactById(them) }, ids: [me, them],
      }, now);
    }
    any = true;
  }
  if (any) persist(now);
}

// ── the bell (ui/inbox.ts) ────────────────────────────────────────────

/** how far back the bell looks */
const NOTES_WINDOW_MS = 14 * 24 * 3_600_000;
const NOTES_MAX = 12;

/** One league message as the bell shows it: the recipient's own outbox row. */
export interface LeagueNote {
  id: number; kind: OutboxKind; season: string; at: number; read: boolean;
  data: OutboxRow['data'];
}

/** This player's league messages, newest first. A 'time' row is left out: the
 * suggestion it carried is shown LIVE instead (timesAskedOf), so an answered
 * or replaced one cannot sit in the bell asking to be answered. */
export function notesFor(userId: string, now: number): LeagueNote[] {
  const out: LeagueNote[] = [];
  for (let i = db().outbox.length - 1; i >= 0 && out.length < NOTES_MAX; i--) {
    const r = db().outbox[i]!;
    if (r.to !== userId || r.kind === 'time') continue;
    const at = Date.parse(r.createdAt);
    if (now - at > NOTES_WINDOW_MS) break;
    out.push({ id: r.id, kind: r.kind, season: r.season, at, read: !!r.readAt, data: r.data });
  }
  return out;
}

/** The bell was opened: every league message to this player up to `upTo` is read. */
export function markNotesRead(userId: string, upTo: number, now: number): void {
  let n = 0;
  for (const r of db().outbox) {
    if (r.to === userId && r.id <= upTo && !r.readAt) { r.readAt = iso(now); n++; }
  }
  if (n) persist(now);
}

/** A suggestion waiting on this player's answer, as the bell shows it. */
export interface TimeAsk { season: string; seasonName: string; match: string; from: string; at: number }

export function timesAskedOf(userId: string, now: number): TimeAsk[] {
  const out: TimeAsk[] = [];
  for (const s of db().seasons) {
    for (const m of s.matches) {
      const t = m.time;
      if (!t || t.agreed || t.by === userId || (m.a !== userId && m.b !== userId)) continue;
      if (m.result || !live(s, m) || t.at <= now) continue;
      out.push({ season: s.id, seasonName: s.name, match: m.id, from: nameOf(t.by), at: t.at });
    }
  }
  return out;
}

// ── moving a season on ────────────────────────────────────────────────

/** Who gets paired in week k: in, not withdrawn, joined before week k began, not sitting it out. */
function pairable(s: Season, k: number): Entrant[] {
  return activeEntrants(s).filter(e => e.joinedPhase < k && !e.skips.includes(k));
}

/** What week k's pairings would be, without publishing anything. */
export function pairingFor(s: Season, k: number): Pairing {
  const rows = table(s);
  const rank = new Map(rows.map(r => [r.id, r]));
  const shortCount = (id: string): number => Object.values(s.shorts).filter(x => x === id).length;
  return pairWeek({
    players: pairable(s, k).map(e => {
      const a = accountById(e.userId);
      return {
        id: e.userId,
        wins: rank.get(e.userId)?.w ?? 0,
        av: a?.league?.tz && a.league.grid ? { tz: a.league.tz, grid: a.league.grid } : null,
        shortCount: shortCount(e.userId),
        rank: rank.get(e.userId)?.rank ?? rows.length + 1,
      };
    }),
    perWeek: s.perWeek,
    weekStartMs: phaseStart(s, k),
    met: meetings(s.matches.filter(m => !m.final)),
    seed: `${s.id}:w${k}`,
  });
}

/** The organizer's preview of the NEXT week's pairings (null when the next phase is not a week). */
export function previewNext(s: Season): { week: number; pairing: Pairing } | null {
  const k = Math.max(1, s.phase + 1);
  if (k > s.weeks || isOpenPlay(s)) return null;
  return { week: k, pairing: pairingFor(s, k) };
}

const unix = (ms: number): number => Math.floor(ms / 1000);
const windowsOut = (ws: Window[]): { start: number; hours: number }[] =>
  ws.map(w => ({ start: unix(w.start), hours: w.hours }));

function publishWeek(s: Season, k: number, now: number): void {
  const p = pairingFor(s, k);
  p.edges.forEach((e, i) => {
    s.matches.push({ id: `${s.id}-w${k}-${i + 1}`, week: k, a: e.a, b: e.b, windows: e.windows });
  });
  if (p.short) s.shorts[String(k)] = p.short;
  const rows = table(s);
  const deadline = unix(phaseStart(s, k + 1));
  const week = s.matches.filter(m => m.week === k);
  const paired = new Set(week.flatMap(m => [m.a, m.b]));
  for (const id of paired) {
    const mine = week.filter(m => m.a === id || m.b === id);
    send(s, id, 'pairings', {
      season: s.name, week: k, weeks: s.weeks, deadline, record: recordOf(rows, id),
      short: p.short === id,
      opponents: mine.map(m => {
        const opp = m.a === id ? m.b : m.a;
        return { id: opp, name: nameOf(opp), contact: contactById(opp), record: recordOf(rows, opp), match: m.id, windows: windowsOut(m.windows) };
      }),
      ids: [id, ...mine.map(m => (m.a === id ? m.b : m.a))],
    }, now);
  }
  for (const e of activeEntrants(s)) {
    if (paired.has(e.userId) || e.joinedPhase >= k) continue;
    send(s, e.userId, 'sitting-out', {
      season: s.name, week: k, skipped: e.skips.includes(k), next: k < s.weeks ? k + 1 : null,
    }, now);
  }
  send(s, null, 'week-pairings', {
    season: s.name, week: k, weeks: s.weeks, deadline,
    matches: week.map(m => ({
      a: m.a, b: m.b, aName: nameOf(m.a), bName: nameOf(m.b), aContact: contactById(m.a), bContact: contactById(m.b),
    })),
    ids: [...paired],
  }, now);
  note(s, `week ${k} paired: ${week.length} matches${p.weak.length ? `, ${p.weak.length} with little shared time` : ''}`, now);
}

/** Every match of week k still open becomes unplayed (docs/20 §9 Q2: no result, 0 points). */
function closeWeek(s: Season, k: number, now: number): void {
  let n = 0;
  for (const m of s.matches) {
    if (m.week !== k || m.result) continue;
    m.result = { outcome: 'unplayed', how: 'deadline', at: iso(now) };
    n++;
  }
  note(s, `week ${k} closed${n ? `, ${n} unplayed` : ''}`, now);
}

function openFinal(s: Season, now: number): void {
  const rows = table(s).filter(r => r.qualified !== false && activeEntrants(s).some(e => e.userId === r.id));
  const [one, two] = rows;
  if (!one || !two) { note(s, `no final: fewer than two ${isOpenPlay(s) ? 'qualified ' : ''}players`, now); return; }
  const k = finalPhase(s);
  const windows = sharedWindows(avOf(one.id), avOf(two.id), phaseStart(s, k));
  const m: LeagueMatch = { id: `${s.id}-final`, week: k, final: true, a: one.id, b: two.id, windows };
  s.matches.push(m);
  const deadline = unix(phaseStart(s, k + 1));
  for (const [me, them] of [[one.id, two.id], [two.id, one.id]] as const) {
    send(s, me, 'final', {
      season: s.name, finalist: true, opponent: { id: them, name: nameOf(them), contact: contactById(them), record: recordOf(rows, them) },
      match: m.id, windows: windowsOut(windows), deadline, ids: [me, them],
    }, now);
  }
  send(s, null, 'final', {
    season: s.name, finalist: false, a: one.id, b: two.id, aName: nameOf(one.id), bName: nameOf(two.id),
    aContact: contactById(one.id), bContact: contactById(two.id),
    deadline, ids: [one.id, two.id],
  }, now);
  note(s, `final: ${nameOf(one.id)} vs ${nameOf(two.id)}`, now);
}

function avOf(id: string): { tz: string; grid: string } | null {
  const a = accountById(id);
  return a?.league?.tz && a.league.grid ? { tz: a.league.tz, grid: a.league.grid } : null;
}

/** Close the season: settle the final, write every entrant's honour onto their account. */
function closeSeason(s: Season, now: number): void {
  closeWeek(s, finalPhase(s), now);
  const fin = s.matches.find(m => m.final);
  const out = fin?.result?.outcome;
  if (fin && (out === 'a' || out === 'b')) s.champion = out === 'a' ? fin.a : fin.b;
  const rows = table(s);
  const played = (id: string): boolean => s.matches.some(m => (m.a === id || m.b === id)
    && (m.result?.outcome === 'a' || m.result?.outcome === 'b'));
  for (const e of s.entrants) {
    if (!played(e.userId)) continue;
    const r = rows.find(x => x.id === e.userId);
    let w = r?.w ?? 0, l = r?.l ?? 0;
    if (fin && (fin.a === e.userId || fin.b === e.userId) && (out === 'a' || out === 'b')) {
      if (s.champion === e.userId) w++; else l++;
    }
    const place: LeagueHonour['place'] = s.champion === e.userId ? 'champion'
      : fin && (fin.a === e.userId || fin.b === e.userId) ? 'finalist' : 'participant';
    const account = accountById(e.userId);
    if (account) setLeagueHonour(account, { season: s.id, name: s.name, place, w, l });
    send(s, e.userId, 'season', { season: s.name, place, w, l, champion: s.champion ? nameOf(s.champion) : null }, now);
  }
  send(s, null, 'season', {
    season: s.name, champion: s.champion ?? null, championName: s.champion ? nameOf(s.champion) : null,
    table: rows.slice(0, 8).map(r => ({ id: r.id, name: nameOf(r.id), w: r.w, l: r.l, points: r.points })),
    ids: rows.slice(0, 8).map(r => r.id),
  }, now);
  note(s, s.champion ? `closed: ${nameOf(s.champion)} is champion` : 'closed: no champion', now);
}

/** Move a season on by exactly one phase. */
export function advance(s: Season, now: number): Res<{ phase: number; label: string }> {
  if (s.phase >= closedPhase(s)) return { ok: false, error: 'this season is already over' };
  const p = s.phase + 1;
  if (p === 0) {
    send(s, null, 'signups-open', {
      season: s.name, format: formatOf(s), start: unix(phaseStart(s, 1)), weeks: s.weeks, perWeek: s.perWeek,
      ...(isOpenPlay(s) ? { open: true, minGames: minGamesOf(s), lateUntil: s.lateUntil } : {}),
      ...(s.elements ? { elements: s.elements } : {}),
    }, now);
    note(s, 'sign-ups opened', now);
  } else if (p === 1) {
    closeWeekZero(s, now);
    if (isOpenPlay(s)) note(s, 'week 1: open play begins', now);
    else publishWeek(s, 1, now);
  } else if (p <= s.weeks) {
    // an open-play game stays open across the week's end (closesIn)
    if (!isOpenPlay(s)) closeWeek(s, p - 1, now);
    weekClosed(s, p - 1, now);
    if (!isOpenPlay(s)) publishWeek(s, p, now);
  } else if (p === finalPhase(s)) {
    if (isOpenPlay(s)) dropUnfinished(s, now); else closeWeek(s, s.weeks, now);
    weekClosed(s, s.weeks, now);
    openFinal(s, now);
  } else {
    closeSeason(s, now);
  }
  s.phase = p;
  persist(now);
  return { ok: true, phase: p, label: phaseLabel(s, p) };
}

function weekClosed(s: Season, k: number, now: number): void {
  const rows = table(s);
  send(s, null, 'week-closed', {
    season: s.name, week: k, weeks: s.weeks,
    ...(isOpenPlay(s) ? { open: true, minGames: minGamesOf(s) } : {}),
    table: rows.slice(0, 10).map(r => ({
      id: r.id, name: nameOf(r.id), w: r.w, l: r.l, points: r.points,
      ...(r.qualified !== undefined ? { qualified: r.qualified, pct: r.pct } : {}),
    })),
    ids: rows.slice(0, 10).map(r => r.id),
  }, now);
}

/** Open play ends when the final begins: a game nobody finished was optional,
 * so it vanishes rather than counting as unplayed. */
function dropUnfinished(s: Season, now: number): void {
  const drop = s.matches.filter(m => !m.final && m.week >= 1 && !m.result);
  if (!drop.length) return;
  s.matches = s.matches.filter(m => !drop.includes(m));
  note(s, `open play closed: ${drop.length} unfinished game${drop.length === 1 ? '' : 's'} dropped`, now);
}

/** An automatic season catches up with its calendar — one phase at a time,
 * so a server that was down over a boundary still pairs the week it missed. */
function catchUp(s: Season, now: number): boolean {
  if (!s.auto || s.hold) return false;
  let moved = false;
  const target = calendarPhase(s, now);
  while (s.phase < target && s.phase < closedPhase(s)) {
    advance(s, now);
    moved = true;
  }
  return moved;
}

/** The server's sweep calls this; it is cheap and does nothing most minutes. */
export function tick(now: number): void {
  for (const s of db().seasons) { catchUp(s, now); remindTimes(s, now); }
}

// ── results ───────────────────────────────────────────────────────────

/** The organizer's verdict on a match: a win either way, unplayed, a double
 * loss — or 'clear' to reopen it (only while its week is still running). */
export function overrideResult(s: Season, matchId: string, outcome: Outcome | 'clear', noteText: string, now: number): Res<{ match: LeagueMatch }> {
  const m = s.matches.find(x => x.id === matchId);
  if (!m) return { ok: false, error: 'no such match' };
  if (outcome === 'clear') {
    if (s.phase >= closesIn(s, m) || s.phase >= closedPhase(s)) return { ok: false, error: 'that week is closed — set a result instead' };
    delete m.result;
  } else if (['a', 'b', 'unplayed', 'double-loss'].includes(outcome)) {
    m.result = { outcome, how: 'organizer', at: iso(now), ...(noteText ? { note: noteText.slice(0, 200) } : {}) };
  } else {
    return { ok: false, error: 'unknown outcome' };
  }
  note(s, `${m.id} set to ${outcome} by the organizer${noteText ? `: ${noteText.slice(0, 80)}` : ''}`, now);
  if (m.result && (outcome === 'a' || outcome === 'b')) resultMessages(s, m, now);
  persist(now);
  return { ok: true, match: m };
}

/** A league room reached a result at the table (docs/20 §5). The first decided
 * game settles the match; later ones are ignored. A Competitive season's
 * match reports once, when its CC match is decided (docs/22 §6.2), with every
 * game's code in `codes` (the last is `code`). */
export function recordPlayed(matchId: string, winnerUserId: string, code: string, now: number, opts: { fixed?: boolean; codes?: string[] } = {}): boolean {
  for (const s of db().seasons) {
    const m = s.matches.find(x => x.id === matchId);
    if (!m) continue;
    if (m.result && m.result.outcome !== 'unplayed') return false;
    if (winnerUserId !== m.a && winnerUserId !== m.b) return false;
    m.result = { outcome: winnerUserId === m.a ? 'a' : 'b', how: 'played', code, at: iso(now),
      ...(opts.fixed ? { fixed: true as const } : {}),
      ...(opts.codes?.length ? { codes: [...opts.codes] } : {}) } satisfies MatchResult;
    note(s, `${m.id}: ${nameOf(winnerUserId)} won (${code})${opts.fixed ? ' — the game took agreed fixes' : ''}`, now);
    resultMessages(s, m, now);
    persist(now);
    return true;
  }
  return false;
}

/**
 * BL-48 — a player disputed a league game from the post-game screen. Flags the
 * match for the organizer (a line on the match and one in the season log);
 * the result stands until the organizer overrides it. Only the game that
 * SETTLED the match is flagged — a later game in the same room is a friendly
 * and moved nothing. False when there is nothing to flag.
 */
export function flagDispute(matchId: string, userId: string, code: string, noteText: string, now: number): boolean {
  for (const s of db().seasons) {
    const m = s.matches.find(x => x.id === matchId);
    if (!m) continue;
    if (userId !== m.a && userId !== m.b) return false;
    // docs/22 §6.2: a Competitive match was settled by every one of its games
    // (`codes`); any other league match by the one game in `code`
    if (m.result?.code && !(m.result.codes ?? [m.result.code]).includes(code)) return false;
    const text = noteText.trim().slice(0, 300);
    m.disputes = [...(m.disputes ?? []).filter(d => d.by !== userId), { by: userId, code, at: iso(now), note: text }];
    note(s, `${m.id}: ${nameOf(userId)} disputed the result (${code}): ${text.slice(0, 80)}`, now);
    // CT-339: and TELL the organizers — a row each, which is both their bell
    // line (notesFor) and the bot's DM, like every other league message. Not
    // the one who filed it, should an organizer be playing.
    const other = userId === m.a ? m.b : m.a;
    for (const org of admins()) {
      if (org.id === userId) continue;
      send(s, org.id, 'dispute', {
        season: s.name, match: m.id, week: m.week, final: m.final === true,
        by: { id: userId, name: nameOf(userId) }, opponent: { id: other, name: nameOf(other) },
        code, note: text, ids: [userId, other],
      }, now);
    }
    persist(now);
    return true;
  }
  return false;
}

/** docs/22 §2.5/§6.2 — does this league match already carry a result? (The
 * week closing marks every open one `unplayed`, so "the week closed on it" is
 * this.) The CC match sweep voids a league match between games or paused once
 * it does: "league matches also close at league-week end". */
export function leagueMatchSettled(matchId: string): boolean {
  for (const s of db().seasons) {
    const m = s.matches.find(x => x.id === matchId);
    if (m) return !!m.result;
  }
  return false;
}

/** CT-514 — when this league match's week closes (the moment closeWeek marks
 * it unplayed, and the CC sweep voids a match between games or paused), or
 * null once it carries a result or is unknown */
export function leagueMatchDeadline(matchId: string): number | null {
  for (const s of db().seasons) {
    const m = s.matches.find(x => x.id === matchId);
    if (m) return m.result ? null : phaseStart(s, closesIn(s, m));
  }
  return null;
}

function resultMessages(s: Season, m: LeagueMatch, now: number): void {
  const out = m.result?.outcome;
  if (out !== 'a' && out !== 'b') return;
  // a sign-up week game moves nobody's record (league.ts counts), so there is
  // no "your record is now" to send
  if (m.week === 0) return;
  const rows = table(s);
  const winner = out === 'a' ? m.a : m.b, loser = out === 'a' ? m.b : m.a;
  for (const id of [m.a, m.b]) {
    const r = rows.find(x => x.id === id);
    send(s, id, 'result', {
      season: s.name, match: m.id, final: m.final === true, won: id === winner,
      opponent: { id: id === m.a ? m.b : m.a, name: nameOf(id === m.a ? m.b : m.a) },
      record: recordOf(rows, id), rank: r?.rank || null,
      of: isOpenPlay(s) ? rows.filter(x => x.qualified).length : rows.length,
      ...(isOpenPlay(s) && r ? { games: r.w + r.l, minGames: minGamesOf(s) } : {}),
      ids: [winner, loser],
    }, now);
  }
}

// ── the outbox, from the bot's side ───────────────────────────────────

/** Rows not yet sent or failed, oldest first. */
export function pendingOutbox(limit = 50): OutboxRow[] {
  return db().outbox.filter(r => !r.sentAt && !r.failed).slice(0, limit);
}

export const outboxRows = (): OutboxRow[] => db().outbox;

/** The bot says it sent these (and could not send those). Idempotent. */
export function ackOutbox(sent: number[], failed: Record<string, string>, now: number): number {
  let n = 0;
  for (const r of db().outbox) {
    if (sent.includes(r.id) && !r.sentAt) { r.sentAt = iso(now); delete r.failed; n++; }
    const why = failed[String(r.id)];
    if (why && !r.sentAt) { r.failed = why.slice(0, 60); n++; }
  }
  if (n) persist(now);
  return n;
}

// ── views ─────────────────────────────────────────────────────────────

/** Everything the League page shows about a season. Availability never
 * leaves this file except as the SHARED windows of your own matches. */
export function seasonView(s: Season, viewer: Account | undefined, opts: { admin: boolean; now?: number }) {
  const now = opts.now ?? Date.now();
  const rows = table(s);
  const mine = viewer ? s.entrants.find(e => e.userId === viewer.id) : undefined;
  // a Discord name is shown to the season's own entrants and its organizers,
  // never to a passer-by (owner, 2026-10-04)
  const showContact = opts.admin || (!!mine && !mine.withdrawnAt);
  const person = (id: string) => ({ id, name: nameOf(id), ...(showContact ? { contact: contactById(id) } : {}) });
  const phases = Array.from({ length: closedPhase(s) + 1 }, (_, p) => ({
    phase: p, label: phaseLabel(s, p), at: iso(phaseStart(s, p)),
  }));
  return {
    id: s.id, name: s.name, format: formatOf(s), phase: s.phase, label: phaseLabel(s, s.phase),
    play: isOpenPlay(s) ? 'open' : 'paired', minGames: isOpenPlay(s) ? minGamesOf(s) : null, elements: elementsOf(s),
    weeks: s.weeks, perWeek: s.perWeek, lateUntil: s.lateUntil,
    signupOpens: s.signupOpens, start: s.start, phases,
    auto: s.auto, hold: s.hold, hidden: s.hidden,
    entrants: s.entrants.map(e => ({
      ...person(e.userId), joinedPhase: e.joinedPhase, withdrawn: !!e.withdrawnAt, skips: e.skips,
    })),
    standings: rows.map(r => ({ ...r, name: nameOf(r.id) })),
    matches: s.matches.map(m => ({
      id: m.id, week: m.week, final: m.final === true, a: person(m.a), b: person(m.b),
      result: m.result ?? null, room: m.room ?? null,
      // BL-48: a dispute is the organizer's to read, not the whole season's
      ...(opts.admin && m.disputes?.length
        ? { disputes: m.disputes.map(d => ({ name: nameOf(d.by), code: d.code, at: d.at, note: d.note })) } : {}),
    })),
    champion: s.champion ? person(s.champion) : null,
    me: viewer ? {
      id: viewer.id,
      entered: !!mine && !mine.withdrawnAt,
      withdrawn: !!mine?.withdrawnAt,
      skips: mine?.skips ?? [],
      joinProblem: joinProblem(s, viewer),
      contact: contactOf(viewer),
      suggestions: suggestionsFor(s, viewer, now),
      week0Cap: s.perWeek,
      matches: s.matches.filter(m => m.a === viewer.id || m.b === viewer.id).map(m => ({
        id: m.id, week: m.week, final: m.final === true,
        opponent: person(m.a === viewer.id ? m.b : m.a),
        windows: m.week === 0 ? m.windows.filter(w => w.start + w.hours * 3_600_000 > now) : m.windows,
        result: m.result ?? null,
        playable: live(s, m) && !m.result,
        time: m.time && !m.result
          ? { at: m.time.at, mine: m.time.by === viewer.id, agreed: m.time.agreed === true } : null,
        won: m.result?.outcome === 'a' ? m.a === viewer.id : m.result?.outcome === 'b' ? m.b === viewer.id : null,
      })),
    } : null,
    ...(opts.admin ? {
      repairProblem: repairProblem(s),
      formatProblem: formatProblem(s),
      log: s.log.slice(-40),
      outbox: db().outbox.filter(r => r.season === s.id).slice(-60).map(r => ({
        id: r.id, to: r.to ? nameOf(r.to) : '#channel', kind: r.kind, createdAt: r.createdAt,
        sentAt: r.sentAt ?? null, failed: r.failed ?? null,
      })),
    } : {}),
  };
}

/** A week's boundaries, for the page: when it started and when it closes. */
export const weekSpan = (s: Season, k: number): { from: number; to: number } =>
  ({ from: phaseStart(s, k), to: phaseStart(s, k) + WEEK_MS });
