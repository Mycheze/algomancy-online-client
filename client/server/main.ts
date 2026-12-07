/* Algomancy game server (M2 slice): HTTP static host + WebSocket game loop.
 *
 * Server-authoritative: clients send an intended Action; the server checks the
 * action's seat matches the connection's seat, applies it through the pure
 * engine, then pushes to BOTH clients a per-seat REDACTED view + the new
 * (redacted) events + that seat's legalActions (computed server-side so the
 * client never needs hidden info to highlight plays).
 *
 * Scope is personal: a handful of players, join-by-room-code, no TLS. Accounts
 * (username + password, stats, achievements, friends) live in accounts.ts and
 * api-accounts.ts; the game loop only cares about them at two points — binding
 * a seat to an account on join, and recording the game when it ends.
 *
 *   npm install && node main.ts            # serves + listens on :8080
 *   PORT=9000 node main.ts                 # custom port
 *   PORT=0    node main.ts                 # let the OS pick — the ready line
 *                                          # below prints the port it got
 */
import { createServer } from 'node:http';
import { createHash, randomInt } from 'node:crypto';
import { appendFile, readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { artVersions } from './art-versions.ts';
import { judgeAskRequest } from './judge-history.ts';
import type { Action, CardName, Seat } from '../engine/src/types.ts';
import type { Amendment } from './types.ts';
// `legalActions` was imported here and never called — the seat-legality
// question goes through rooms.ts's `legalForSeat`. Removed; `noUnusedLocals`
// on server/tsconfig.json now catches the next one.
import { checkDeck, checkSingleCard, forcedAction, IllegalAction } from '../engine/src/apply.ts';
import { CARD_RANKED_AFTER, cardLadder, isDuelResult } from './cardladder.ts';
import { other, playbackFrames, spectatorView, viewFor, redactEvent, redactLog, visibleToSeat } from './view.ts';
import type { HeldFrame, SegmentClose } from './view.ts';
import { playbackBudget, PLAYBACK_MAX_MS } from './playback-budget.ts';   // how long a seat watching a playback is off the clock
import { answerTableFix, proposeTableFix, tableFixInfo, tableFixOptions, tableProposalExpired } from './table-fix.ts';
import { seatMsg, type SeatMsg } from './seatmsg.ts';   // CT-179: every 'joined' and 'update' is built there
import { parseClientMsg, type ServerMsg } from '../shared/protocol.ts';
import { bundleBuild } from './build-stamp.ts';
import { defaultDecks, importDeckPaste, importDeckUrl } from './decks.ts';
import { metaList, minRankedGames, publicDeckCounts, sharedDeck } from './publicdecks.ts';
import {
  applyToRoom, arrivalVerdict, clockSnapshot, createLeagueRoom, createMatch, createRematch, createRoom, decidedWinner, deferAction, gameDecided,
  deferrableRefusal, dropRoom, getRoom,
  allRooms, expireOnTime,
  joinRefusal, joinableRoom, legalInRoom, openSegment, renameSeat, sanitizeClock,
  peekReservation, reserveRoomCode, resolveLobby, settleReservation, roomElementCount, roomLobby, type RoomCustom,
  FORGET_AFTER_MS, restoreRooms, roomWaiting, segmentKey, setFullControl, setLobbyMethod, setLobbySubmission,
  setRoomDeck, singleCards, takesJoinDeck,
  setSeatUser, settleClock, takeDeferred, undoForSeat, unheldFor, unlockLobby,
  type Room, type SegKey,
  seatVerdict,
  notePassAllCovered, passAllDue, passAllStale, sanitizeAutoPass, sanitizePassAll, setAutoPass, setPassAll, setReportHold, setWatchHold, watchHoldExpired,
  closedNotice, codeTaken, setCodeTakenAlso, sweepIdleRooms, sandboxCodesByAge, hiddenActionsFrom,
  answerFix, dropProposal, fixInfo, fixesRefusal, editTiming, proposalExpired, proposeFix, recordAmendment,
  rewindOptions, rewindRoom, type Proposal, fixRunContinues, noteFixRun, takeFixRun, takeStaleFixRuns, FIX_RUN_IDLE_MS,
  disputedSeats, disputesRefusal, replayableBy,
  MATCH_CLOCK_MS, ccUndoOpen,
} from './rooms.ts';
// docs/22 — Competitive Constructed: the match record and everything between games
import {
  concedeMatch, matchGameDecided, matchLobbyInfo, matchOfRoom, matchOp, matchSeatJoined, matchStillOpen,
  matchSummary, matchesFor, playsIn, reconcileMatches, registerSeat, registrationFor, reserveMatchId,
  setMatchHooks, startMatch, matchRules, sweepMatches, type MatchLobbyInfo,
} from './match.ts';
import { loadMatches } from './match-store.ts';
import { fileDispute } from './dispute.ts';
// CR D8.4a — the scenario tester (docs/14). Everything about it is gated on
// ALGO_TESTER_TOKEN below; with no token set none of these routes exists.
import {
  OPPONENT, SANDBOX_ID, SCENARIOS, VERDICTS, isScenarioId, passiveMove, scenarioBrief, scenarioIds,
  ScenarioError, type Verdict,
} from './scenarios.ts';
import { engineVersion } from './engine-version.ts';
import { METHOD_LABELS, methodBlurbs, setElements, TRIO_METHODS, type TrioHistoryRow } from './trio.ts';
// BL-43: a creator's custom rules are checked with the resolver the home screen previews them with
import { checkCustomRules, fixedElements, rulesSummary, sanitizeCustomRules, type CustomRules } from '../ui/customrules.ts';
import { accountRoutes } from './api-accounts.ts';
import { inboxRoutes } from './api-inbox.ts';
import { arrivedAt, seenRecently, type InviteRoom } from './inbox.ts';
import { addrOf, directLoopback, limitReached, rateLimited, tokenOf, readBody } from './api-util.ts';
import { deckRoutes } from './api-decks.ts';
import { adminRoutes } from './api-admin.ts';
import { cardEditRoutes } from './api-cardedit.ts';
import { storybookRoutes } from './storybook.ts';
import { replayRoutes } from './api-replay.ts';
import { cardStats, cardStatsRoutes } from './api-cardstats.ts';
import { cardSearchRoutes } from './api-cardsearch.ts';
import { cardSearchPayload } from './api-cardsearch.ts';
import { deckPictureKey, deckTrio, previewFor, trioFacts, withPreview, type PreviewCtx } from './linkpreview.ts';
import { ogCacheDir } from './statepaths.ts';
import { execFile } from 'node:child_process';
import { activeEntrants, canSee, currentSeason, formatOf, isClosed as seasonClosed, seasonById } from './league-store.ts';
import { finalPhase, phaseLabel } from './league.ts';
import { currentChallenge, weekWindow } from './challenges.ts';
import { allRows, rowFor } from '../ui/cardindex.ts';
import { CR_JSON } from '../engine/scripts/paths.mjs';
import { crReviewRoutes, defaultReview } from './api-crreview.ts';
import { judgeReviewRoutes, type BotAnswer } from './api-judge-review.ts';
import { botRoutes } from './api-bot.ts';
import { simulateInWorker, warmSimulator } from './simulate-worker.ts';
import { linkRoutes } from './api-link.ts';
import { leagueRoutes } from './api-league.ts';
import { challengeRoutes } from './api-challenge.ts';
import { sweepChallenges } from './challenge-store.ts';
import { challengeNow } from './challenges.ts';
import { recordPlayed as leagueRecordPlayed, roomModeOf, tick as leagueTick, type LeagueElements, type LeagueFormat } from './league-store.ts';
import { installLeagueMatchHooks, openLeagueMatch } from './league-match.ts';
import { cubeRoutes, cubeSocketClosed, cubeSocketMessage, pushCube, pushMatched } from './api-cube.ts';
import { collabRoutes, collabSocketClosed, collabSocketMessage } from './api-collab.ts';
import { cubeMatchEnded, reconcileCubes, setCubeHooks, sweepCubes } from './cube.ts';
import { cubeCodeTaken, getCube, loadCubes } from './cube-store.ts';
import { emit, since as eventsSince, BOOT_ID } from './hooks.ts';
import {
  canStart, capacity, closePregame, elementsFor, getPregame, hostOf, hostSeatOp, joinPregame, openPregame, pregameOf,
  pregameStarted, pregameView, renamePregame, setChoice, setDeck as setPregameDeck, setHostElements, setSetting,
  setReady as setPregameReady, leavePregame, onReplaced as onPregameReplaced, sweepPregames, type Pregame,
  allBuilt, beginPooled, isPooled, isRoomFormat, poolOf, pregameAct, submitBuilt, sweepPooled, type Rank,
} from './pregame.ts';
import { autoBuild, scorePack, type WinRates } from './cube-bot.ts';
import { parseAction } from './cube-turns.ts';
import { draftDeckList } from '../engine/src/cards/registry.ts';
import { resolveElements } from './elements.ts';
import {
  createTableRecord, getTable, joinTable, restoreTables, sweepTables, tickTables, setFullControl as setTableFullControl, setTableHooks, startWithBots, type Table,
  tableAction, tableOfSocket, tableSocketClosed, tableUndo, allTables,
} from './table.ts';
import { CODE_ALPHABET } from './link.ts';
import { deckForPlay, savedDeckNow } from './collection.ts';
import { ACHIEVEMENTS } from './achievements.ts';
import { accountById, accountByName, accountForToken, friendshipWith, gameHistory, issueSignupClaim, loadAccounts, privateView, seatBadge, setAdmin, setBadge, setDesigner, type SeatBadge } from './accounts.ts';
import { loadLeague } from './league-store.ts';
import { StoreLoadError } from './store-file.ts';
// #190: the trio picker's history, draft rows only — a pure function so a test can hold it
import { favoriteOf, trioHistoryRows } from './accounts.ts';
import { ratedMode, ratingMove, type RatedMode, type RatingMove, type RatingStanding } from './rating.ts';
import {
  acceptOffer, closeOffer, dequeue, enqueue, entryFor, expiredOffers, makeOffer, offerFor,
  OFFER_MS, pairable, pairUp, queueCounts, queued, bandFor,
  type Offer, type QueueEntry,
} from './queue.ts';
import { matchLengths, recordLiveGame, recordLiveGameOffThread, syncGamesDir } from './history.ts';
import { keepPostgameRow, postgameRow, postgameStamp, type PostgameStamp } from './postgame-row.ts';
import { concessionWeight } from './concession.ts';
import { gameElements, gameSides, summarizeGame } from './stats.ts';
import { gamesDir, issuesFile, reportRunsFile, verdictsFile } from './statepaths.ts';
import { MAX_RUN_BYTES, RUNS_PER_HOUR, storeReportRun } from './report-run.ts';
import { fixReportFields, reportKind, reportSeverity, reportedBy, reporterLabel, type IssueRow } from './report-fields.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const UI_DIR = join(HERE, '..', 'ui');
/** the UI bundle served now: on every join and watch, and on every /api/ answer (ui/build.ts) */
const servedBuild = (): string | null => bundleBuild(join(UI_DIR, 'bundle.js'));
const GAMES_DIR = gamesDir();
/**
 * Where the 🐛 button's reports land. Overridable for the same reason
 * ALGO_GAMES_DIR and ALGO_ACCOUNTS_FILE are: this file is LIVE DATA on the
 * deploy box — it is the only copy of every playtest report ever filed — and
 * `npm test` has to be safe to run there. test-clock.ts posts two reports, and
 * before this existed it protected the real file by reading it into memory,
 * letting the server append to it, and writing the original back in a
 * `finally`. That works exactly until a run crashes or is killed between the
 * two, and then the reports are gone. Pointing the server somewhere else is
 * the version with no window.
 */
const ISSUES_FILE = issuesFile();
/** the runs reports from a solo room were filed on (report-run.ts) — captured like ISSUES_FILE */
const REPORT_RUNS_FILE = reportRunsFile();
const ART_DIR = join(HERE, '..', '..', 'data', 'cards');
const artVersionsOnDisk = artVersions(ART_DIR);
const PORT = Number(process.env['PORT'] ?? 8080);

// ── CR D8.4: the scenario tester's gate ──────────────────────────────────
//
// THIS CLIENT IS HEADING FOR A PUBLIC DEPLOY (docs/05, backlog BL-28). A route
// that mints a room with a hand-picked board, hand-picked resources and a
// scripted opponent is a cheating vector, not a debug convenience: anyone who
// found it could deal themselves whatever they liked and then invite a real
// opponent into it.
//
// So the gate is load-bearing and it fails CLOSED in two stages:
//
//  1. No ALGO_TESTER_TOKEN in the environment → the routes do not exist at
//     all. Not 403, not "forbidden" — 404, indistinguishable from any other
//     path this server does not serve. A deploy that never sets the variable
//     cannot leak the feature's existence, let alone the feature.
//  2. Token set, token wrong or missing on the request → 404 as well, and a
//     constant-time comparison so the response cannot be used to guess it.
//
// The scenario ROOM itself is an ordinary room once it exists (join by code
// like any other), which is deliberate: the design's whole point is that a
// scenario room is a normal room with a different deal, and giving it a
// second, privileged join path would be a second thing to get wrong.
const TESTER_TOKEN = process.env['ALGO_TESTER_TOKEN'] ?? '';
/**
 * Where the scenario tester's verdicts land, one JSON line each.
 *
 * Env-overridable for exactly the reason ISSUES_FILE above is: on the deploy
 * box this is the only copy of the owner's judgements, and `npm test` has to
 * be safe to run there. server/e2e/test-scenario.ts points it at a scratch file.
 */
const VERDICTS_FILE = verdictsFile();

/** Constant-time string compare, so a wrong token cannot be narrowed down by
 * timing. Length is allowed to leak — it always is, via the request. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Is this request allowed to touch the tester at all? See TESTER_TOKEN.
 * The `?token=` fallback is for a human opening a scenario from the address
 * bar; scripted routes use testerHeaderAllowed(). */
function testerAllowed(req: import('node:http').IncomingMessage, url: URL): boolean {
  if (!TESTER_TOKEN) return false;
  const header = req.headers['x-algo-tester'];
  const given = (typeof header === 'string' ? header : url.searchParams.get('token')) ?? '';
  return sameToken(given, TESTER_TOKEN);
}

/** The tester token from the header only — for the admin bootstraps, which a
 * script calls and a browser never does, so the token never sits in a URL. */
function testerHeaderAllowed(req: import('node:http').IncomingMessage): boolean {
  if (!TESTER_TOKEN) return false;
  const header = req.headers['x-algo-tester'];
  return sameToken(typeof header === 'string' ? header : '', TESTER_TOKEN);
}

// ── the Discord bot's gate ────────────────────────────────────────────
//
// The scenario tester's argument, applied again. /api/queue is unauthenticated and answers
// with numbers only, on purpose — see the paragraph above it. /api/bot/queue
// answers with NAMES, and /api/bot/profile reads a player's whole standing. So
// the same two-stage fail-closed applies: no ALGO_BOT_TOKEN and the routes do
// not exist; token set but wrong and they still do not exist. 404, never 403.
//
// ⚠ HEADER ONLY — no `?token=` fallback, unlike testerAllowed() above. The
// tester takes a query parameter because a human types its URL into a browser.
// A bot never does, and a token in a query string is a token in every access
// log between here and it. The inconsistency is deliberate; leave it.
//
// …and a DIRECT loopback peer (api-util.ts directLoopback). Every caller of
// these routes runs on this box and talks to 127.0.0.1; anything through the
// proxy is refused with the same 404, so a leaked token is no use from outside.
// deploy/Caddyfile also answers these paths 404 at the edge.
const BOT_TOKEN = process.env['ALGO_BOT_TOKEN'] ?? '';
// .env and tester.env must carry the same token, and a mismatch is a silent
// 404; this line at least says which side thinks the integration is on
if (BOT_TOKEN) console.log('[bot] integration: on');

/** Is this request allowed to touch the bot routes at all? See BOT_TOKEN.
 * The one gate for every bot-token route; none may read the header itself. */
function botAllowed(req: import('node:http').IncomingMessage): boolean {
  if (!BOT_TOKEN || !directLoopback(req)) return false;
  const header = req.headers['x-algo-bot'];
  return sameToken(typeof header === 'string' ? header : '', BOT_TOKEN);
}

/** When this process started. Its IDENTITY is hooks.BOOT_ID — one boot id,
 * shared, because the events endpoint and the health endpoint must agree about
 * which run they are describing. */
const STARTED_AT = Date.now();

// ── who is logged in right now ────────────────────────────────────────
//
// Counted rather than flagged: the same account can have two tabs open (the
// share-link flow encourages exactly that), and the first one to close must
// not make its owner look offline to their friends list.
//
// …and a seat is only half of it. The home screen has no socket, so the
// other half is the inbox poll every signed-in page makes (inbox.ts): a
// friend on the home page is exactly the one a game invite is for.

const onlineCount = new Map<string, number>();
const isOnline = (userId: string): boolean => (onlineCount.get(userId) ?? 0) > 0 || seenRecently(userId);
function markOnline(userId: string, delta: 1 | -1): void {
  const n = (onlineCount.get(userId) ?? 0) + delta;
  if (n > 0) onlineCount.set(userId, n); else onlineCount.delete(userId);
}

/** The accounts at a table that has been dealt and is not over — "in a game"
 * on a friends list, where an invite waits in the bell rather than popping up
 * over the board. A pass over every room, once per inbox poll. */
function playingNow(): Map<string, { room: string; label: string }> {
  const out = new Map<string, { room: string; label: string }>();
  for (const room of allRooms()) {
    if (roomWaiting(room) || gameDecided(room)) continue;
    forEachSeat(s => { const u = room.users[s]; if (u && room.sockets[s]) out.set(u, { room: room.code, label: roomLabel(room) }); });
  }
  return out;
}

/** what a room is called on an invite and on a friend's "playing" line */
function roomLabel(room: Room): string {
  return room.match ? 'Competitive match' : room.league ? 'League match'
    : room.single ? 'Single Card Duel' : room.custom ? 'Custom live draft'
      : room.mode === 'draft' ? 'Live draft' : room.mode === 'constructed' ? 'Constructed' : 'A game';
}

/** a room as an invite sees it (inbox.ts InviteRoom) */
function inviteRoom(room: Room): InviteRoom {
  return {
    code: room.code,
    mode: room.mode,
    label: roomLabel(room),
    seatOf: id => room.users[0] === id ? 0 : room.users[1] === id ? 1 : null,
    // a seat somebody claimed — an account bound to it, or anybody connected
    // — is not free, and neither is any seat of a decided game
    free: s => !room.users[s] && !room.sockets[s] && !gameDecided(room),
    here: s => !!room.sockets[s],
  };
}

/** spec 27: a ready-up room as an invite sees it — the sender is "seat 0",
 * and any friend not yet at the table may take "seat 1" while there is room */
function invitePregame(pg: Pregame): InviteRoom {
  const here = (id: string): boolean => pg.players.some(p => p.user === id && p.ws);
  return {
    code: pg.code,
    mode: pg.settings.mode,
    label: pg.settings.mode === 'draft' ? 'a live draft' : 'a constructed game',
    seatOf: id => (here(id) ? (hostOf(pg)?.user === id ? 0 : 1) : null),
    free: () => pg.players.filter(p => p.ws).length < capacity(pg),
    here: s => (s === 0 ? !!hostOf(pg) : true),
  };
}

// ── static file server ────────────────────────────────────────────────

/** the public origin a link preview names: ALGO_PUBLIC_URL behind the proxy,
 * else whatever this request came in on (the LAN box, a dev server) */
function publicOrigin(req: import('node:http').IncomingMessage): string {
  const pub = (process.env['ALGO_PUBLIC_URL'] ?? '').replace(/\/+$/, '');
  if (pub) return pub;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]!.trim() || 'http';
  return `${proto}://${req.headers.host ?? 'localhost'}`;
}

/** where the comprehensive rules page is served. ui/assets.ts CR_PAGE_URL is the
 * browser's spelling (the server may not import it: 282-dom-free-trio), and
 * test 771 holds the two equal. */
const CR_PAGE_URL = '/comprehensive-rules';

/** The comprehensive rules by number, read off the generated .json once per
 * edition (its mtime). Only what a preview quotes. */
let crRules: { mtimeMs: number; byNum: Map<string, { num: string; text: string; heading: string }> } | null = null;
function crRule(num: string): { num: string; text: string; heading: string } | null {
  try {
    const m = statSync(CR_JSON).mtimeMs;
    if (!crRules || crRules.mtimeMs !== m) {
      const doc = JSON.parse(readFileSync(CR_JSON, 'utf8')) as {
        rules: { num: string; text: string; title: string | null; sectionTitle: string }[];
      };
      crRules = { mtimeMs: m, byNum: new Map(doc.rules.map(r => [r.num, { num: r.num, text: r.text, heading: r.title ?? r.sectionTitle }])) };
    }
    return crRules.byNum.get(num) ?? null;
  } catch { return null; }
}

/** The comprehensive rules as the client's rules reader SEARCHES them (ui/crreader.ts,
 * 2026-11-04): each rule's number, section and words, nothing else. What the
 * reader SHOWS is the whole edition, /api/cr/review (api-crreview.ts) — the
 * same document the full edition and the review page are drawn from. Built
 * once per edition (its mtime) and served with an ETag. ui/assets.ts
 * CR_DATA_URL is the browser's spelling of the path. */
const CR_DATA_URL = '/comprehensive-rules.json';
let crData: { mtimeMs: number; body: string; etag: string } | null = null;
function crDataBody(): { body: string; etag: string } | null {
  try {
    const m = statSync(CR_JSON).mtimeMs;
    if (!crData || crData.mtimeMs !== m) {
      type R = { num: string; title: string | null; section: string; sectionTitle: string; chapterTitle: string; parent: string;
        text: string; see: string[]; examples: string[]; engineDiffers: boolean; untested: boolean };
      const doc = JSON.parse(readFileSync(CR_JSON, 'utf8')) as {
        edition: unknown; rules: R[]; annexD: R[]; glossary: { term: string; key: string; text: string; see: string[]; obsolete: boolean }[];
      };
      const lean = (r: R) => ({ num: r.num, title: r.title, section: r.section, sectionTitle: r.sectionTitle, chapterTitle: r.chapterTitle,
        parent: r.parent, text: r.text, see: r.see, examples: r.examples, engineDiffers: r.engineDiffers, untested: r.untested });
      const body = JSON.stringify({
        edition: doc.edition, rules: doc.rules.map(lean), annexD: doc.annexD.map(lean),
        glossary: doc.glossary.filter(g => !g.obsolete).map(g => ({ term: g.term, key: g.key, text: g.text, see: g.see })),
      });
      crData = { mtimeMs: m, body, etag: `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"` };
    }
    return { body: crData.body, etag: crData.etag };
  } catch { return null; }
}

/** what a link preview may know — each answer what a signed-out stranger may see.
 * `deckPics`: the deck pictures the URL names, read first (deckPicturesFor). */
function previewCtx(req: import('node:http').IncomingMessage, deckPics: ReadonlyMap<string, DeckPicture | null> = new Map()): PreviewCtx {
  const card = (name: string) => {
    const r = rowFor(name) ?? allRows().find(x => x.nameLc === name.toLowerCase()) ?? null;
    if (!r) return null;
    const file = r.image || r.name.replace(/ /g, '-') + '.jpg';
    return { name: r.name, type: r.type, scan: '/data/cards/' + encodeURIComponent(file), text: r.text };
  };
  return {
    origin: publicOrigin(req),
    league: id => {
      const s = id ? seasonById(id) : currentSeason(undefined, false);
      if (!s || !canSee(s, undefined, false)) return null;
      const finished = seasonClosed(s);
      return {
        name: s.name, format: formatOf(s), phase: phaseLabel(s, s.phase), players: activeEntrants(s).length,
        joinable: s.phase >= 0 && s.phase < finalPhase(s) && s.phase < s.lateUntil,
        announced: s.phase < 0, finished,
      };
    },
    cube: code => {
      const e = getCube(code);
      if (!e || e.phase === 'cancelled') return null;
      return {
        name: e.config.name, host: e.players.find(p => p.user === e.host)?.name ?? accountById(e.host)?.username ?? "a player",
        tournament: e.config.tournament, players: e.players.length, maxPlayers: e.config.maxPlayers,
        open: e.phase === 'lobby' && e.players.length < e.config.maxPlayers, done: e.phase === 'done',
        ...(e.config.format === 'sealed' ? { sealed: true } : {}),
      };
    },
    challenge: () => {
      const def = currentChallenge(challengeNow());
      return def ? { title: def.title, blurb: def.blurb, closes: weekWindow(def).closes } : null;
    },
    room: code => {
      const room = getRoom(code);
      if (!room) return null;
      const v = inviteRoom(room);
      return {
        label: v.label,
        host: room.users[0] ? room.names[0] : null,
        open: v.free(0) || v.free(1),
        finished: gameDecided(room),
      };
    },
    deck: id => {
      const d = sharedDeck(id);
      if (!d) return null;
      const pic = deckPics.get(id) ?? null;
      return {
        // the account that published it, as the decks page says (the `author`
        // field is a free-text import note that defaults to "you")
        name: d.name, author: d.owner.username, size: d.cards.length,
        image: pic ? `/og/deck/${encodeURIComponent(id)}.jpg?v=${pic.key}` : null,
      };
    },
    card,
    searchCount: q => { try { return cardSearchPayload(q, { limit: 1 }).total; } catch { return null; } },
    rule: crRule,
  };
}

/** A card's scan file name (data/cards/), or null when it has none. */
function scanFileOf(name: string): string | null {
  const r = rowFor(name);
  if (!r) return null;
  const file = r.image || r.name.replace(/ /g, '-') + '.jpg';
  return existsSync(join(ART_DIR, file)) ? file : null;
}

type DeckPicture = { files: string[]; key: string };

/** The three scans a deck's picture fans (linkpreview.ts deckTrio) and the
 * cache key they make with their art versions — the picture changes exactly
 * when they do. */
async function deckPicture(d: { cards: readonly string[]; cover: string | null }): Promise<DeckPicture | null> {
  const trio = deckTrio(d.cards, d.cover, n => {
    const r = rowFor(n);
    return r ? trioFacts(r, scanFileOf(n) !== null) : null;
  });
  if (!trio.length) return null;
  const files = trio.map(n => scanFileOf(n)!);
  const versions = await Promise.all(files.map(f => artVersionsOnDisk.versionOf(f)));
  return { files, key: deckPictureKey(files, versions) };
}

/** the picture of the shared deck a URL's `?deck=` names, for previewCtx */
async function deckPicturesFor(url: URL): Promise<Map<string, DeckPicture | null>> {
  const id = (url.searchParams.get('deck') ?? '').trim();
  const d = id ? sharedDeck(id) : null;
  return new Map(d ? [[id, await deckPicture(d)]] : []);
}

/* A deck's picture is drawn by ui/site-icons.py (Pillow — the bot's venv has
 * it; nothing in node draws images), once per set of three cards, into
 * var/og-cache/. At most two draws at once, and one per key: a link pasted in
 * a busy channel is fetched by every unfurler at the same moment. */
const PYTHON = process.env['ALGO_PYTHON'] ?? join(HERE, '..', '..', '.venv', 'bin', 'python');
const drawing = new Map<string, Promise<boolean>>();
function drawDeckPicture(files: string[], out: string): Promise<boolean> {
  const running = drawing.get(out);
  if (running) return running;
  if (drawing.size >= 2) return Promise.resolve(false);
  const p = new Promise<boolean>(resolve => {
    mkdirSync(dirname(out), { recursive: true });
    execFile(PYTHON, [join(UI_DIR, 'site-icons.py'), 'fan', out, ...files], { timeout: 20_000 }, err => {
      if (err) console.error(`[og] could not draw ${out}: ${err.message}`);
      resolve(!err && existsSync(out));
    });
  }).finally(() => drawing.delete(out));
  drawing.set(out, p);
  return p;
}

/** index.html, re-read when it changes on disk (a client-only deploy rewrites it) */
let indexCache: { mtimeMs: number; html: string } | null = null;
async function indexHtml(): Promise<string> {
  const file = join(UI_DIR, 'index.html');
  const m = (await stat(file)).mtimeMs;
  if (!indexCache || indexCache.mtimeMs !== m) indexCache = { mtimeMs: m, html: await readFile(file, 'utf8') };
  return indexCache.html;
}

/** A page built per request: revalidated by an ETag of what was built (the file's
 * mtime says nothing once the head varies by URL), gzipped when asked. A few
 * gzips are kept, so the big rules page is compressed once per edition. */
const htmlGzips = new Map<string, Buffer>();
function serveHtml(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, html: string): void {
  const raw = Buffer.from(html, 'utf8');
  const etag = `"${createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`;
  const headers: Record<string, string> = {
    'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache', etag, vary: 'accept-encoding',
  };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
  let body: Buffer = raw;
  if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && raw.length > 1024) {
    let z = htmlGzips.get(etag);
    if (!z) {
      if (htmlGzips.size >= 16) htmlGzips.delete(htmlGzips.keys().next().value!);
      htmlGzips.set(etag, z = gzipSync(raw));
    }
    body = z;
    headers['content-encoding'] = 'gzip';
  }
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.ico': 'image/x-icon',
  // the card-title face (ui/fonts/, OFL): an unknown extension is a 404
  '.woff2': 'font/woff2',
};

/* ── STATIC FILES, THE WAY A BROWSER EXPECTS THEM ──────────────────────
 *
 * This used to send a content-type and nothing else: no Cache-Control, no
 * Last-Modified, no ETag, no compression. So 58 MB of card scans had no
 * validator to revalidate against and were re-pulled on every fresh load,
 * and the 2.3 MB bundle went out uncompressed each time.
 *
 * Two policies, chosen by the caller:
 *   'immutable'  — the icons under data/, which never change in place, and a
 *                  scan asked for under its current content hash
 *                  (art-versions.ts): cache for a year, never ask again.
 *   'revalidate' — everything under ui/: ask every time, but the answer to
 *                  "still the file I have?" is a 304 with no body.
 * Text is gzipped when the client accepts it; the compressed bundle is kept
 * in memory keyed on mtime, so it is compressed once per build, not per
 * request. An extension MIME does not know is a 404, not a download — the
 * catch-all under ui/ used to hand out main.ts as application/octet-stream. */
const gzipped = new Map<string, { mtimeMs: number; body: Buffer }>();

async function serveFile(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse,
                         path: string, cache: 'immutable' | 'revalidate'): Promise<unknown> {
  const type = MIME[extname(path).toLowerCase()];
  if (!type) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not found');
  }
  let info: import('node:fs').Stats;
  try { info = await stat(path); } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not found');
  }
  if (!info.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not found');
  }
  const headers: Record<string, string> = {
    'content-type': type,
    'x-content-type-options': 'nosniff',
    'cache-control': cache === 'immutable' ? 'public, max-age=31536000, immutable' : 'no-cache',
    'last-modified': info.mtime.toUTCString(),
  };
  const since = req.headers['if-modified-since'];
  if (typeof since === 'string' && Math.floor(info.mtimeMs / 1000) <= Math.floor(Date.parse(since) / 1000)) {
    res.writeHead(304, headers);
    return res.end();
  }
  try {
    let body: Buffer = await readFile(path);
    const wantsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    if (wantsGzip && /^(text\/|application\/json)/.test(type) && body.length > 1024) {
      const hit = gzipped.get(path);
      if (hit && hit.mtimeMs === info.mtimeMs) body = hit.body;
      else { body = gzipSync(body); gzipped.set(path, { mtimeMs: info.mtimeMs, body }); }
      headers['content-encoding'] = 'gzip';
      headers['vary'] = 'accept-encoding';
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
}


/** Room codes: 4 letters, skipping easily-confused ones. From the CSPRNG:
 * Math.random is V8's xorshift128+, whose state is recoverable from a few
 * dozen outputs, and /api/new hands anyone as many outputs as they like —
 * and the same stream minted Discord link codes (link.ts). Four letters is
 * 280k codes, which is small; what makes it enough is that guessing one is
 * rate-limited per socket (see `watch`). */
// the alphabet lives in link.ts, which room codes and link codes share
function freshRoomCode(): string {
  for (let tries = 0; tries < 100; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    // not merely "no room in memory": a forgotten or closed game's code is
    // still its saved file's name, and reusing it would overwrite that record
    if (!codeTaken(code)) return code;
  }
  return 'R' + Date.now().toString(36).toUpperCase().slice(-4);
}

/* ⚠ EVERY REQUEST GOES THROUGH ONE CATCH. This used to be the createServer
 * callback itself, async, with nothing around it — so `new URL()` on a
 * malformed Host header, or `decodeURIComponent('/%')`, threw inside an async
 * function, became an unhandled rejection, and Node's default for that is to
 * EXIT. One bad URL from anyone ended every live game on the box. The handler
 * is now a named function and the callback below owns the failure: 400 to the
 * caller, a line in the log, and the process stays up. */
const sandboxCodes: string[] = [];
const SANDBOX_CAP = 50;
let judgeInFlight = 0;
const JUDGE_MAX_IN_FLIGHT = 4;
/* …and a per-ACCOUNT day cap, because the per-address brake below is per
 * address: behind the proxy that is real, but a guest account costs one POST
 * and a signed-in loop could still spend all day. Forty questions is more
 * than a person asks in a session; the number is a tester.env setting. */
const JUDGE_PER_ACCOUNT_PER_DAY = Math.max(1, Number(process.env['JUDGE_PER_ACCOUNT_PER_DAY'] ?? 40));
const judgeDaily = new Map<string, { day: string; n: number }>();
/** true when `userId` has used today's allowance; otherwise counts this one */
function judgeOverDailyCap(userId: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const d = judgeDaily.get(userId);
  if (d && d.day === day) {
    if (d.n >= JUDGE_PER_ACCOUNT_PER_DAY) return true;
    d.n++;
    return false;
  }
  if (judgeDaily.size > 5000) judgeDaily.clear();   // bounded; a new day empties it anyway
  judgeDaily.set(userId, { day, n: 1 });
  return false;
}
/** /api/cardinfo answers, by normalised name. Successes only — see the route. */
const cardinfoCache = new Map<string, string>();
const CARDINFO_CACHE_CAP = 2000;

async function handleRequest(req: import('node:http').IncomingMessage,
                             res: import('node:http').ServerResponse): Promise<unknown> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  let path = decodeURIComponent(url.pathname);
  if (path === '/' || path === '') path = '/index.html';
  // a page left open across a deploy learns of it from whatever it asks next
  const build = path.startsWith('/api/') ? servedBuild() : null;
  if (build) res.setHeader('x-algo-build', build);

  // accounts, stats, achievements and friends live in their own module; it
  // answers true when the request was one of its own
  if (await accountRoutes(req, res, path, url, {
    online: isOnline, discordLinking: Boolean(BOT_TOKEN),
  })) return;
  // the bell and the room's friends panel: game invites between friends,
  // friend requests, and who is around (api-inbox.ts)
  if (await inboxRoutes(req, res, path, url, {
    online: isOnline,
    playing: playingNow,
    lookup: code => { const room = getRoom(code); if (room) return inviteRoom(room); const pg = getPregame(code); return pg ? invitePregame(pg) : null; },
  })) return;
  // …and the saved deck collection everything under /api/decks
  if (await deckRoutes(req, res, path)) return;
  // BL-16: the operator dashboard. Every route under /api/admin/ except the
  // two tester-token bootstraps below, and all of them 404 to a non-admin.
  if (await adminRoutes(req, res, path)) return;
  // the card editor: designers and admins only, 404 to everybody else (api-cardedit.ts)
  if (await cardEditRoutes(req, res, path, url)) return;
  // the design system's Storybook at /storybook/, admins only, when it is
  // built; everybody else gets the 404 this server gives anything (storybook.ts)
  if (await storybookRoutes(req, res, path, url, (q, s, file) => serveFile(q, s, file, 'revalidate'))) return;

  // BL-38: a finished game, and an honest verdict on whether this engine can
  // still reproduce it. Your own games; any game if you are an admin; 404 to
  // everybody else, including the signed-out (api-replay.ts says why).
  // docs/22 §2.6: a game of a Competitive match still being played is not
  // served to its players (nor anybody but an admin) until the match is over
  if (await replayRoutes(req, res, path, {
    liveRoom: code => !!getRoom(code),
    playing: code => { const r = getRoom(code); return !!r && !gameDecided(r); },
    matchOpen: raw => !!matchStillOpen(raw),
  })) return;
  // docs/22 §5.6 — the "Your matches" row: this account's open matches, so a
  // paused or running match is always one button away (no URL bar)
  if (path === '/api/matches/mine') {
    const me = accountForToken(tokenOf(req));
    if (!me) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'sign in first' })); return; }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, matches: matchesFor(me.id) }));
    return;
  }

  // the Card Stats page: 17lands-style numbers for every card, folded out of
  // every finished game's card ledger (api-cardstats.ts). Public aggregates;
  // `&me=1` is the caller's own seats only.
  if (cardStatsRoutes(req, res, path, url)) return;

  // the rules review page (ui/crreview.ts): the comprehensive rules, built
  // in-process from the committed records, and comments on them. Reading is
  // public; writing needs a named account (api-crreview.ts). The Rules
  // editor's door (/api/cr/editor) is the bot token's, like /api/bot/*.
  if (await crReviewRoutes(req, res, path, url, { editorAllowed: botAllowed(req) })) return;

  // the card query language (ui/cardsearch.ts) over HTTP, for readers that are
  // not the browser — the Discord bot above all, which is Python and so cannot
  // import the parser. Public: these rows already ship inside ui/bundle.js.
  if (cardSearchRoutes(req, res, path, url)) return;

  // …and the read-only window the Discord bot looks through. Gated on
  // ALGO_BOT_TOKEN; 404s in every direction without it (api-bot.ts).
  if (await botRoutes(req, res, path, url, {
    allowed: botAllowed(req),
    online: isOnline,
    rooms: () => [...allRooms()].length,
    invite: (seat, mode) => {
      const code = freshRoomCode();
      reserveRoomCode(code);
      return { code, joinPath: `/?ws=1&room=${code}&seat=${seat}&mode=${mode}` };
    },
    bootId: BOOT_ID,
    startedAt: STARTED_AT,
    events: eventsSince,
    // the judge bot's engine calculator — a worker thread, never this one
    simulate: simulateInWorker,
    warmSimulator,
  })) return;

  // …and the player's own half of Discord linking, behind their session token.
  // Absent entirely when no bot token is configured: with nothing on the other
  // end to claim a code, offering to mint one would be a dead end.
  if (linkRoutes(req, res, path, { online: isOnline, enabled: Boolean(BOT_TOKEN) })) return;

  // the league (docs/20-league.md): the player's routes, the organizer's
  // (/api/league/admin/*, admin accounts only) and the bot's outbox
  // (/api/league/bot/*, the bot token) — api-league.ts has the three gates
  if (await leagueRoutes(req, res, path, url, {
    botAllowed: botAllowed(req), openRoom: openLeagueRoom,
  })) return;

  // cube draft events (docs/25): the event's ops; its live half is the
  // room-less `{t:'cube'}` socket channel below (api-cube.ts)
  if (await cubeRoutes(req, res, path)) return;
  // docs/26: a shared deck table's start and invites; its live half is the `{t:'collab'}` channel below
  if (await collabRoutes(req, res, path)) return;

  // weekly challenges (docs/21-weekly-challenges.md): the calendar, the
  // boards, and run submission — every submitted run is replayed in a worker
  // thread, never here (api-challenge.ts, challenge-worker.ts)
  if (await challengeRoutes(req, res, path, url)) return;

  // home screen asks here for an unused room code. The room itself is only
  // created when the first player joins it over WS — but the code is RESERVED
  // here, and a reservation is the only thing that lets a join create a room
  // (rooms.ts). That is what makes a mistyped code an error instead of a new
  // empty game.
  if (path === '/api/new') {
    // BL-43: a POST carries custom rules for a live draft, and the elements if
    // the creator fixed them now (with or without rules). They are cleaned, resolved into a deal and
    // pool-checked HERE, once, and the reservation keeps the result; a refusal
    // is a 400 carrying the sentence the settings panel shows. A GET — every
    // standard game — is exactly what it always was.
    let custom: RoomCustom | undefined;
    let fixed: import('../engine/src/types.ts').Element[] | undefined;
    if (req.method === 'POST') {
      let body: Record<string, unknown>;
      try { body = await readBody(req); } catch { body = {}; }
      fixed = fixedElements(body['els'], sanitizeCustomRules(body['rules'])?.elements ?? 3);
      const verdict = checkCustomRules(body['rules'], fixed);
      if (verdict.error) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: verdict.error }));
      }
      if (verdict.rules && verdict.deal) custom = { rules: verdict.rules, deal: verdict.deal };
    }
    const code = freshRoomCode();
    reserveRoomCode(code, custom, fixed);
    madeAtHome.add(code);
    if (madeAtHome.size > 2000) madeAtHome.delete(madeAtHome.values().next().value!);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ code }));
  }

  /* BL-01/BL-42 — what is actually open, for the home screen.
   *
   * Unauthenticated on purpose: "is anybody around?" is the question a visitor
   * asks BEFORE deciding whether signing in is worth it, and a queue that only
   * shows itself to people already in it is a queue nobody joins first.
   *
   * ⚠ THIS USED TO BE COUNTS ONLY, and said so in capitals: "never who is
   * waiting". The owner reversed it on 2026-09-02 — "I wanted the queue to
   * show not just a count, but actually which games are open… you can see 'Oh,
   * that person is waiting for ranked live draft. I'd do that, sure' then just
   * click on it and go." A number cannot be clicked, and cannot tell you
   * whether it is a format you want.
   *
   * So it now names people, to logged-out visitors included. What it carries
   * is exactly what a public profile already shows plus the account id the
   * Join link needs (`id` below — /api/player answers it too); no Discord
   * handle, nothing about the deck. */
  if (path === '/api/queue') {
    const now = Date.now();
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      counts: queueCounts(),
      open: queued()
        // somebody mid-offer is not open to be joined; showing them would
        // hand out a Join button that cannot work
        .filter(e => !offerFor(e.userId))
        .sort((a, b) => a.since - b.since)
        .map(e => ({
          id: e.userId,
          username: e.username,
          mode: e.mode,
          ranked: e.ranked,
          rating: e.rating,
          waitedMs: now - e.since,
        })),
    }));
  }

  // playtest feedback: append one JSON line per report to ISSUES_FILE
  // (var/issues.jsonl unless ALGO_ISSUES_FILE says otherwise).
  // actionIndex = the room's action count at report time, so the moment can be
  // replayed later (replay-room.ts + slicing the action log).
  if (path === '/api/report' && req.method === 'POST') {
    if (rateLimited(addrOf(req), 'report', 10, 60_000)) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'too many reports from here — wait a minute' }));
    }
    try {
      // the body cap leaves room for a solo room's run (report-run.ts); the
      // note itself is still cut at 4000 below
      const { room, seat, note, kind, severity, page, solo } = await readBody(req, MAX_RUN_BYTES + 64 * 1024, true) as {
        room?: string; seat?: number; note?: string; kind?: unknown; severity?: unknown; page?: unknown; solo?: unknown;
      };
      const code = String(room ?? '').toUpperCase().trim();
      const r = getRoom(code);   // unknown room: still log it (actionIndex null)
      const ts = new Date().toISOString();
      // Report round 2026-10-23: a report from a Weekly Challenge run or Learn
      // to Play carries the game it was filed on. The run goes to its own file
      // keyed by `ts`; the row gets a pointer. A refused run still files the note.
      const soloPtr = solo === undefined || solo === null ? undefined
        : rateLimited(addrOf(req), 'report-run', RUNS_PER_HOUR, 3_600_000) ? { refused: 'too many runs from here this hour' }
        : await storeReportRun(REPORT_RUNS_FILE, ts, solo);
      const entry: IssueRow = {
        ts,
        room: code,
        seat: seat === 0 || seat === 1 ? seat : null,
        note: String(note ?? '').slice(0, 4000),
        actionIndex: r ? r.actions.length : null,
        // T6: the form's two choices, coerced against report-fields.ts — an
        // unknown or missing value is 'other' / null, never a refusal. The
        // note is the part that cannot be reconstructed; the ticket fields can.
        kind: reportKind(kind),
        severity: reportSeverity(severity),
        // BL-17 first slice: WHO, read off the bearer token the client sends
        // with the report — never off the body, which anyone can type
        by: reportedBy(accountForToken(tokenOf(req))),
        // the form is on every page now; a report from the deck builder says so
        ...(typeof page === 'string' && page.trim() ? { page: page.trim().slice(0, 32) } : {}),
        ...(soloPtr ? { solo: soloPtr } : {}),
      };
      await appendFile(ISSUES_FILE, JSON.stringify(entry) + '\n');
      // one line: a note with newlines in it could otherwise forge log lines
      const soloTag = !soloPtr ? '' : 'refused' in soloPtr ? ` (run refused: ${soloPtr.refused})` : ` (${soloPtr.kind} run @${soloPtr.at})`;
      console.log(`[report] ${entry.room || `(${entry.page ?? 'no room'})`}${soloTag} seat ${entry.seat ?? '?'} @action ${entry.actionIndex ?? '?'} `
        + `by ${reporterLabel(entry.by)} `
        + `[${entry.kind}${entry.severity ? '/' + entry.severity : ''}]: ${entry.note.replace(/\s*\n\s*/g, ' ⏎ ')}`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err instanceof Error ? err.message : err) }));
    }
    return;
  }

  /* ── BL-06: TEST MODE ────────────────────────────────────────────
   *
   * Deal a sandbox room and go. NOT behind ALGO_TESTER_TOKEN, and that is the
   * owner's decision rather than an oversight — asked directly on 2026-08-25
   * whether test mode should be gated, he said "Yes, for anyone." It is a
   * sandbox for exploring how cards interact as much as a debug harness, so
   * it is open on a public deploy with no flag and no badge.
   *
   * The room is created OUTRIGHT rather than reserved, for the same reason the
   * scenario route does it: a reservation is spent by the first joiner and
   * carries only mode/els/deck, so there would be nowhere to put the deal id.
   *
   * `mode` is 'shared' and not configurable. A sandbox mints its own cards and
   * its own mana, so a deck is beside the point — and shared is the only mode
   * whose `state.elements` is all seven, which is what makes "set your mana to
   * anything" mean anything.
   */
  if (path === '/api/sandbox/open') {
    if (rateLimited(addrOf(req), 'sandbox', 10, 60_000)) {
      res.writeHead(429, { 'content-type': 'text/plain' });
      return res.end('too many sandbox rooms from here — wait a minute');
    }
    // The seed only decides the LIBRARY here (the sandbox board is empty by
    // construction), but a fixed default still makes "open it again and try
    // that differently" reproducible, which is the whole point of the mode.
    const seedParam = Number(url.searchParams.get('seed'));
    const seed = Number.isFinite(seedParam) && seedParam > 0 ? (seedParam >>> 0) : 60600606;
    const code = freshRoomCode();
    let room;
    try {
      room = createRoom(code, seed, ['Seat 1', 'Seat 2'], 'shared', undefined, undefined, SANDBOX_ID);
    } catch (err) {
      const why = `could not deal a sandbox room: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[sandbox] ${why}`);
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: why }));
    }
    // ⚠ CAPPED. Each of these is a fully dealt room, and this route needs no
    // account: a loop over it used to leave N rooms resident for ever (nothing
    // ever freed a room) and N files replayed at the next boot. The oldest
    // sandbox goes when the fifty-first opens, file and all — a sandbox IS
    // persisted (BL-06, test-sandbox.ts), it just does not outlive the cap.
    sandboxCodes.push(room.code);
    while (sandboxCodes.length > SANDBOX_CAP) dropRoom(sandboxCodes.shift()!, false);
    const join = `/?ws=1&room=${room.code}&seat=0`;
    console.log(`[sandbox] → room ${room.code}`);
    if (url.searchParams.get('json') === '1') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, code: room.code, join }));
    }
    res.writeHead(302, { location: join });
    return res.end();
  }

  // ── BL-17 (first slice): grant or clear a trust mark ─────────────
  //
  // Behind the scenario tester's token (header only), for the same reason: this
  // is the owner's instrument, an unconfigured deploy must not admit the path
  // exists, and "only an admin can grant or revoke a badge" (BL-17) is
  // exactly what a secret only the box's operator holds gives. On the box:
  // deploy/badge.sh <name> [--owner] [--judge N] [--clear].
  if (path === '/api/admin/badge' && req.method === 'POST') {
    if (!testerHeaderAllowed(req)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found');
    }
    const b = await readBody(req);
    const name = String(b['name'] ?? '').slice(0, 40);
    const account = accountByName(name);
    if (!account) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: `no player called "${name}"` }));
    }
    const badge = setBadge(account, { owner: b['owner'], judge: b['judge'] });
    console.log(`[badge] ${account.username}: ${badge ? JSON.stringify(badge) : 'cleared'}`);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, name: account.username, badge }));
  }

  // ── BL-16: BOOTSTRAP THE FIRST ADMIN ────────────────────────────
  //
  // Behind the tester token like the badge route above, and for a reason that
  // is not "it was convenient": the first admin has nobody to grant them the
  // flag, so the bootstrap has to be authorised by something that is not an
  // account. The box's own secret is that something.
  //
  // ⚠ IT STAYS AFTER THE FIRST ADMIN EXISTS, and that is deliberate too. It is
  // the ONLY way back in when the last admin loses their password — there is
  // no password reset on this deploy, by the owner's own ruling (BL-16's
  // notes), so without this route a forgotten password would mean a dead
  // dashboard and an SSH session with a JSON editor. `setAdmin`'s last-admin
  // guard leans on this existing.
  //
  // On the box: deploy/admin.sh <name> [--revoke], and deploy/admin.sh designer
  // <name> [--revoke] for the card editor's flag.
  if (path === '/api/admin/grant' && req.method === 'POST') {
    if (!testerHeaderAllowed(req)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found');
    }
    const b = await readBody(req);
    const name = String(b['name'] ?? '').slice(0, 40);
    const account = accountByName(name);
    if (!account) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: `no player called "${name}"` }));
    }
    // a body naming `designer` sets that flag and leaves admin alone
    if ('designer' in b) {
      const now = setDesigner(account, b['designer'] !== false);
      console.log(`[admin] ${account.username}: designer ${now ? 'granted' : 'revoked'} (tester token)`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, name: account.username, designer: now }));
    }
    try {
      const now = setAdmin(account, b['admin'] !== false);
      console.log(`[admin] ${account.username}: admin ${now ? 'granted' : 'revoked'} (tester token)`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, name: account.username, admin: now }));
    } catch (err) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({
        ok: false, error: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  // ── CR D8.4a: the scenario tester (docs/14) ──────────────────────────
  //
  // Both routes 404 unless ALGO_TESTER_TOKEN is set AND matched — see
  // testerAllowed(). The 404 is the point: an unconfigured deploy does not
  // admit that these paths mean anything.
  if (path.startsWith('/api/scenario/')) {
    if (!testerAllowed(req, url)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found');
    }
    // what is in the queue
    if (path === '/api/scenario/list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({
        engine: engineVersion(),
        scenarios: scenarioIds().map(id => {
          const sc = SCENARIOS[id]!;
          return { id, card: sc.card, why: sc.why, expect: sc.expect,
            needsLiveOpponent: sc.needsLiveOpponent === true };
        }),
      }));
    }
    // deal one and go. The room is created OUTRIGHT (like a rematch) rather
    // than reserved: a reservation is spent by the first joiner and carries
    // only mode/els/deck, so there would be nowhere to put the scenario id.
    if (path === '/api/scenario/open') {
      const id = url.searchParams.get('id') ?? '';
      if (!isScenarioId(id)) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: `no scenario '${id}'`, scenarios: scenarioIds() }));
      }
      // The seed is a normal room seed and the scenario board does not depend
      // on it — but the DECK does, and a scenario that draws a card should
      // draw the same one twice. So it is fixed unless asked otherwise, which
      // makes "open it again and try that differently" actually reproducible.
      const seedParam = Number(url.searchParams.get('seed'));
      const seed = Number.isFinite(seedParam) && seedParam > 0 ? (seedParam >>> 0) : 216216216;
      const code = freshRoomCode();
      let room;
      try {
        room = createRoom(code, seed, ['You', 'Tester Bot'], 'shared', undefined, undefined, id);
      } catch (err) {
        // a scenario whose setup this engine no longer accepts (ScenarioError)
        // is a BROKEN SCENARIO and says so — never a half-dealt board
        const why = err instanceof ScenarioError ? err.message
          : `could not deal ${id}: ${err instanceof Error ? err.message : String(err)}`;
        console.error(`[scenario] ${why}`);
        res.writeHead(500, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: why }));
      }
      const brief = scenarioBrief(id)!;
      const join = `/?room=${room.code}&seat=0`;
      console.log(`[scenario] ${id} → room ${room.code} (${brief.card})`);
      if (url.searchParams.get('json') === '1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, code: room.code, join, scenario: brief }));
      }
      // the owner types ONE url and lands on the board
      res.writeHead(302, { location: join });
      return res.end();
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not found');
  }

  /**
   * CR D8.4 — the verdict, one JSON line per judgement (docs/14 §5).
   *
   * Same shape and the same reasons as /api/report above: append-only JSONL,
   * an env-overridable path, and every fact the SERVER can know is stamped by
   * the server rather than trusted from the client. The client sends its
   * judgement; the room code, the scenario id, the action index and the engine
   * SHA are read off the room here. A verdict whose engine SHA came from the
   * browser would be worth nothing the moment anyone wanted to re-run it.
   *
   * Deliberately NOT behind the tester token. The token guards CREATING a
   * board; whoever is sitting in a scenario room has already been let in, and
   * making them carry a secret in order to say "this is broken" is the fastest
   * way to lose a verdict.
   */
  if (path === '/api/verdict' && req.method === 'POST') {
    if (rateLimited(addrOf(req), 'verdict', 10, 60_000)) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'too many verdicts from here — wait a minute' }));
    }
    try {
      const body = await readBody(req, 64 * 1024, true) as {
        room?: string; seat?: number; verdict?: string;
        note?: string; ruling?: string; clause?: string;
      };
      const code = String(body.room ?? '').toUpperCase().trim();
      const r = getRoom(code);
      const verdict = String(body.verdict ?? '');
      if (!VERDICTS.includes(verdict as Verdict)) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: `verdict must be one of ${VERDICTS.join(', ')}` }));
      }
      if (!r || !r.scenario) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: `room ${code || '(none)'} is not a scenario room` }));
      }
      const entry = {
        ts: new Date().toISOString(),
        scenario: r.scenario,
        card: SCENARIOS[r.scenario]?.card ?? null,
        verdict,
        // WHICH ENGINE this judgement was made against (see replay-room.ts). Without it a
        // verdict is a claim about a game nobody can find again — the whole
        // reason the saved-game corpus is only ~39% usable.
        engine: engineVersion(),
        room: code,
        seat: body.seat === 0 || body.seat === 1 ? body.seat : null,
        // where in the log the owner was standing when he judged, so the
        // moment can be replayed (replay-room.ts + slicing the action log)
        actionIndex: r.actions.length,
        clause: typeof body.clause === 'string' && body.clause ? body.clause.slice(0, 400) : null,
        note: String(body.note ?? '').slice(0, 4000) || null,
        ruling: String(body.ruling ?? '').slice(0, 4000) || null,
      };
      await appendFile(VERDICTS_FILE, JSON.stringify(entry) + '\n');
      console.log(`[verdict] ${entry.scenario} ${entry.verdict} (${entry.room} @action ${entry.actionIndex})`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err instanceof Error ? err.message : err) }));
    }
    return;
  }

  // constructed: the bundled test decks (attributed to their builders)
  if (path === '/api/deck/defaults') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ decks: defaultDecks() }));
  }

  /* The published half of the deck collection — the ONLY unauthed way to see
   * somebody else's list, and the reason it sits here beside /api/deck/defaults
   * rather than in api-decks.ts: everything under /api/decks* is behind a 401
   * by design, because a collection belongs to an account. These three answer
   * for anybody, logged in or not, and every one of them goes through
   * publicdecks.ts, which is where "is this deck allowed to be seen" is
   * decided exactly once. */

  // one shared deck, by id. A private deck and a nonexistent one give the SAME
  // answer on purpose — see sharedDeck.
  if (path === '/api/deck/shared') {
    const deck = sharedDeck(url.searchParams.get('id') ?? '');
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(deck ? { ok: true, deck } : { ok: false, error: 'no such deck' }));
  }

  // the metagame list: every PUBLIC deck, ranked. Unlisted decks are not here.
  if (path === '/api/deck/meta') {
    const sortParam = url.searchParams.get('sort') ?? '';
    const sort = (['winrate', 'games', 'new', 'name'] as const)
      .find(x => x === sortParam);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      decks: metaList({ ...(sort ? { sort } : {}) }),
      minGames: minRankedGames(),
    }));
  }

  // CR D8.2f: the card ladder — Elo for cards, folded out of every finished single
  // card duel in the history (cardladder.ts). Public, like the metagame list.
  if (path === '/api/cardladder') {
    const games = gameHistory().filter(g => g.single);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true, cards: cardLadder(games), rankedAfter: CARD_RANKED_AFTER, duels: games.filter(isDuelResult).length,
    }));
  }

  // how many public decks play each card — the browser's "played in N decks"
  if (path === '/api/deck/played') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, counts: Object.fromEntries(publicDeckCounts()) }));
  }

  // constructed: turn an algomancer.cc link, a pasted list or a pasted deck
  // file into engine card names — { url } or { text } in, DeckInfo out
  // (problems included). The logged-OUT way in; /api/decks/import is the same
  // three importers writing into a collection.
  if (path === '/api/deck/import' && req.method === 'POST') {
    try {
      const { url: deckUrl, text } = await readBody(req, 64 * 1024, true) as { url?: string; text?: string };
      const deck = deckUrl
        ? await importDeckUrl(String(deckUrl))
        : importDeckPaste(String(text ?? ''));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, deck }));
    } catch (err) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err instanceof Error ? err.message : err) }));
    }
    return;
  }

  // where the rules bot is. Loopback on the deploy box; .env.example's
  // ALGO_GAME_SERVER is the same setting in the other direction.
  const BOT_URL = process.env['ALGO_BOT_URL'] ?? 'http://127.0.0.1:8000';

  // right-click card inspector: card info + recorded rulings from the bot.
  // ⚠ ANONYMOUS, AND PROXIED INTO ANOTHER PROCESS. The bot's answer for a
  // name is static — the oracle JSON and the rulings file, 528 cards — so it
  // is served from memory after the first time and an anonymous loop cannot
  // turn one request here into one request there. Only successes are cached
  // (a junk name would otherwise fill the map, which is also why it is
  // capped), and a miss still pays the per-address brake.
  if (path === '/api/cardinfo') {
    const name = (url.searchParams.get('name') ?? '').slice(0, 80);
    const key = name.trim().toLowerCase();
    const cached = cardinfoCache.get(key);
    if (cached !== undefined) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(cached);
    }
    if (rateLimited(addrOf(req), 'cardinfo', 120, 60_000)) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ rulings: [], error: 'too many lookups from here — wait a minute' }));
    }
    try {
      const upstream = await fetch(`${BOT_URL}/api/card?name=${encodeURIComponent(name)}`, {
        signal: AbortSignal.timeout(10000),
      });
      const json = await upstream.text();
      if (upstream.ok) {
        if (cardinfoCache.size >= CARDINFO_CACHE_CAP) cardinfoCache.clear();
        cardinfoCache.set(key, json);
      }
      res.writeHead(upstream.status, { 'content-type': 'application/json' });
      return res.end(json);
    } catch (err) {
      res.writeHead(502, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ rulings: [], error: String(err instanceof Error ? err.message : err) }));
    }
  }

  // BL-17 — the judges' review queue (api-judge-review.ts): the bot's recent
  // answers, read off its log over the shared token, and the judges' flags on
  // them. A badged account or an admin; a 404 to everybody else.
  if (await judgeReviewRoutes(req, res, path, url, {
    fetchQuestions: async (limit: number): Promise<BotAnswer[]> => {
      if (!BOT_TOKEN) throw new Error('ALGO_BOT_TOKEN is not set on this server');
      const r = await fetch(`${BOT_URL}/api/review/questions?limit=${limit}`, {
        headers: { 'x-algo-bot': BOT_TOKEN }, signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) throw new Error(`the bot answered ${r.status}`);
      const body = await r.json() as { questions?: BotAnswer[] };
      return Array.isArray(body.questions) ? body.questions : [];
    },
  })) return;

  // the in-game judge popup: proxy to the rules bot (same box, :8000) so the
  // client needs no CORS and no second origin
  if (path === '/api/judge' && req.method === 'POST') {
    // ⚠ SOMEBODY ELSE'S INFERENCE BILL. Every judge question is a paid model
    // call held open for up to 60 s. So: a session (any account, a guest will
    // do — the point is that a loop has to have signed up first), a per-address
    // brake, a per-account day cap, a ceiling on how many can be in flight
    // at once, and a switch (ALGO_JUDGE_OFF) that turns the feature off
    // without a deploy when the bill says so.
    //
    // Deliberately NOT the CR D8.4a fail-closed shape (404 unless configured):
    // the scenario tester is a cheating vector no player should have, whereas
    // the judge is a feature every tester wants. Copying the 404 here would
    // read as consistency and be the wrong trade — a judge that is off says
    // so, so the player knows it is the server and not their question.
    if (process.env['ALGO_JUDGE_OFF']) {
      res.writeHead(503, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ answer: 'the judge is switched off on this server for now' }));
    }
    const asker = accountForToken(tokenOf(req));
    if (!asker) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ answer: 'sign in (or play as a guest) to ask the judge' }));
    }
    if (rateLimited(addrOf(req), 'judge', 20, 60_000) || judgeInFlight >= JUDGE_MAX_IN_FLIGHT) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ answer: 'the judge is busy — try again in a moment' }));
    }
    if (judgeOverDailyCap(asker.id)) {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({
        answer: `the judge has answered you ${JUDGE_PER_ACCOUNT_PER_DAY} times today — that is the daily limit`,
      }));
    }
    judgeInFlight++;
    try {
      const { question, context, history } = await readBody(req, 64 * 1024, true) as { question?: string; context?: string; history?: unknown };
      // CR D8.1: a Learn to Play lesson rides along as context — capped here at the
      // bot's own limit, and only when there is one
      const lesson = typeof context === 'string' ? context.trim().slice(0, 4000) : '';
      // CT-470 the thread, BL-17 the asker's badge — both in judge-history.ts
      const ask = judgeAskRequest({ question, history, lesson }, asker.badge, BOT_TOKEN, asker.id);
      const upstream = await fetch(`${BOT_URL}/api/ask`, {
        method: 'POST', headers: ask.headers, body: ask.body,
        signal: AbortSignal.timeout(60000),
      });
      const json = await upstream.text();
      res.writeHead(upstream.status, { 'content-type': 'application/json' });
      res.end(json);
    } catch (err) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ answer: `the judge is unreachable: ${err instanceof Error ? err.message : err}` }));
    } finally {
      judgeInFlight--;
    }
    return;
  }

  // a shared deck's link-preview picture: its cover fanned with two of its
  // cards, drawn on the first ask and kept (see drawDeckPicture). A deck the
  // server would not show (private, gone) is a 404, as on /api/deck/.
  if (path.startsWith('/og/deck/') && path.endsWith('.jpg')) {
    const d = sharedDeck(path.slice('/og/deck/'.length, -'.jpg'.length));
    const pic = d ? await deckPicture(d) : null;
    if (!pic) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    const out = join(ogCacheDir(), `deck-${pic.key}.jpg`);
    if (existsSync(out) || await drawDeckPicture(pic.files, out)) {
      return serveFile(req, res, out, url.searchParams.get('v') === pic.key ? 'immutable' : 'revalidate');
    }
    // could not draw it (no Python, busy): the cover's own scan says enough
    return serveFile(req, res, join(ART_DIR, pic.files[0]!), 'revalidate');
  }
  // the page itself, with the link preview this URL deserves written into its
  // head — Discord's unfurler runs no script (server/linkpreview.ts)
  if (path === '/index.html') {
    return serveHtml(req, res, withPreview(await indexHtml(), previewFor(url, previewCtx(req, await deckPicturesFor(url)))));
  }
  // the comprehensive rules as one page — what the How to play box's
  // Comprehensive rules tab frames (ui/assets.ts CR_PAGE_URL), and its
  // "open in a new tab". The html edition of the review's own build (nothing
  // rendered is committed), with a link preview of its own.
  if (path === CR_PAGE_URL) {
    let html: string;
    try { html = (await defaultReview()).files.html.text; } catch {
      res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('the comprehensive rules did not build');
    }
    return serveHtml(req, res, withPreview(html, previewFor(new URL('/?rules=cr', url), previewCtx(req))));
  }
  // …and the same rules as data, for the client's own reader (crDataBody)
  if (path === CR_DATA_URL) {
    const cr = crDataBody();
    if (!cr) { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('the comprehensive rules are not built'); }
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', etag: cr.etag };
    if (req.headers['if-none-match'] === cr.etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, headers);
    return res.end(cr.body);
  }
  // the rulebook the ? rules overlay frames (ui/assets.ts RULEBOOK_URL) — that
  // ONE file: data/rules/ is the bot's corpus, not a download area. Revalidated,
  // not immutable, because a new edition of the Manual keeps the same name.
  if (path === '/data/rules/Algomancy-Manual.pdf') {
    return serveFile(req, res, join(HERE, '..', '..', 'data', 'rules', 'Algomancy-Manual.pdf'), 'revalidate');
  }
  // which version of every scan is current — see art-versions.ts. Loaded by
  // index.html before bundle.js; small, so no-cache with an ETag is enough.
  if (path === '/art-versions.js') {
    const body = await artVersionsOnDisk.script();
    const etag = `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;
    const headers = { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, headers);
    return res.end(body);
  }
  // card art: the UI asks for /data/cards/<Name>.jpg?v=<hash>. Immutable only
  // under the CURRENT hash; unversioned or stale asks revalidate, so a scan
  // replaced in place (Light & Dark is still in development) reaches everyone.
  if (path.startsWith('/data/cards/')) {
    const rel = normalize(path.slice('/data/cards/'.length)).replace(/^(\.\.[/\\])+/, '');
    const v = url.searchParams.get('v');
    const current = v ? await artVersionsOnDisk.versionOf(rel) : null;
    return serveFile(req, res, join(ART_DIR, rel), v !== null && v === current ? 'immutable' : 'revalidate');
  }
  // the game's real icon set (element pips, cost circles, markers)
  if (path.startsWith('/data/icons/')) {
    const rel = normalize(path.slice('/data/icons/'.length)).replace(/^(\.\.[/\\])+/, '');
    return serveFile(req, res, join(HERE, '..', '..', 'data', 'icons', rel), 'immutable');
  }
  // everything else is the client bundle in client/ui
  const rel = normalize(path).replace(/^(\.\.[/\\])+/, '');
  return serveFile(req, res, join(UI_DIR, rel), 'revalidate');
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch((err: unknown) => {
    console.warn(`[http] ${req.method} ${req.url}: ${err instanceof Error ? err.message : String(err)}`);
    if (!res.headersSent) res.writeHead(400, { 'content-type': 'text/plain' });
    res.end('bad request');
  });
});

// ── websocket game loop ───────────────────────────────────────────────

interface Conn { room: Room; seat: Seat; userId: string | null; }
/** BL-29: which room a WATCHING socket is watching. Deliberately a second map
 * rather than a nullable seat on `Conn`: `conns` means "this socket is a
 * player", every action path reads it, and a spectator that appeared there
 * with a seat of `null` would be one `??` away from being treated as one. */
const watching = new Map<WebSocket, Room>();
/** how many unknown room codes each socket has asked to watch — see `watch` */
const watchMisses = new WeakMap<WebSocket, number>();
const WATCH_MISS_LIMIT = 20;
/** Unknown room codes per ADDRESS, across `watch` and `join`: past the limit
 * every lookup from that address is refused for the window, hit or miss, so
 * the answer stops telling a live code from a dead one. */
const CODE_MISS_BUCKET = 'room-code-miss';
const CODE_MISS_LIMIT = 20;
const CODE_MISS_WINDOW_MS = 10 * 60_000;
const CODE_MISS_REFUSAL = 'too many unknown room codes from this address — wait a few minutes and try again';
const conns = new WeakMap<WebSocket, Conn>();

/** spec 27: codes minted by the home page's Create room — the only rooms a ready-up room
 * stands in front of (a rematch, a league match or an event's room is dealt as it was) */
const madeAtHome = new Set<string>();

/** spec 27: every player in a ready-up room sees the room as it stands */
function pushPregame(pg: Pregame): void {
  const here = pg.players.filter(p => p.ws);
  const names = here.map(p => p.name);
  for (const p of here) {
    send(p.ws!, seatMsg('joined', { room: pg.code, seat: here.indexOf(p), boot: BOOT_ID, build: servedBuild(),
      waiting: pregameView(pg, p.ws!), peers: names.map(() => true) as [boolean, boolean], names: names as [string, string] }));
  }
}

/**
 * The host starts a ready-up room. The elements are settled here, once, from
 * the method the host chose. Two players: the room they would always have had,
 * each player's own join replayed into it carrying the room's settings, and
 * dealt at once. Three or four: a table.
 */
function startPregame(pg: Pregame, by: WebSocket): void {
  if (hostOf(pg)?.ws !== by) throw new IllegalAction('only the host can start the game');
  const blocked = canStart(pg);
  if (blocked) throw new IllegalAction(blocked);
  const s = pg.settings;
  const here = pg.players.filter(p => p.ws);
  const live = s.format === 'live';
  const els = live || isPooled(s.format) ? resolveElements({
    method: s.method, choices: here.map(p => p.choice), hostEls: s.hostEls, count: elementsFor(pg, here.length),
    history: trioHistoryRows(gameHistory(), here.map(p => p.user), here.map(p => p.name)), rng: randomInt(2 ** 31),
    cardSet: s.cardSet,
  }) : undefined;
  if (isPooled(s.format)) {
    // docs/27 §17: the draft (or the pools), then the build, all in this room; the game is dealt after
    beginPooled(pg, draftDeckList(els!), els!, randomInt(2 ** 31), Date.now());
    roomWinRates = null;
    console.log(`[pregame] ${pg.code}: ${s.format} with ${here.length} players on ${els!.join('+')}`);
    pushPregame(pg);
    return;
  }
  dealPregame(pg, live ? els : undefined);
}

/** the bots' win rates, read once per pool format's start (the clock's moves, the suggested decks) */
let roomWinRates: WinRates | null = null;
const roomRates = (): WinRates => {
  if (!roomWinRates) {
    try { roomWinRates = new Map(cardStats({ mode: 'all' }).cards.map(r => [r.card as string, r.gih])); }
    catch { roomWinRates = new Map(); }
  }
  return roomWinRates;
};
const roomRank: Rank = (cards, picks) => scorePack(cards, picks, roomRates(), 0).map(x => x.card);
const roomSuggest = (pool: string[]): string[] => autoBuild(pool, roomRates()).main;

/** the game itself: two players replayed into a room, three or four at a table. A pool format's
 *  players bring the decks they built, as a constructed game. */
function dealPregame(pg: Pregame, els: import('../engine/src/types.ts').Element[] | undefined): void {
  const s = pg.settings;
  const here = pg.players.filter(p => p.ws);
  const pooled = isPooled(s.format);
  const draft = s.format === 'live';
  const mode = pooled ? 'constructed' : s.mode;
  if (here.length === 2 && !settleReservation(pg.code, els, draft ? s.cardSet : undefined)) {
    throw new IllegalAction('this room has expired — make a new one');
  }
  const players = closePregame(pg);
  console.log(`[pregame] ${pg.code}: starting with ${players.length} players${els ? ` on ${els.join('+')}` : ''}`);
  if (players.length === 2) {
    const match = !draft && (s.bestOf === 3 || s.rules === 'competitive');
    players.forEach((p, seat) => {
      const join = JSON.parse(p.raw) as Record<string, unknown>;
      const deck = draft ? {} : { deck: p.deck, ...(p.deckId ? { deckId: p.deckId } : {}), ...(seat === 0 ? {} : { pick: true }) };
      const settings = seat === 0 ? {
        mode, clock: s.clock ?? 0,
        ...(draft && s.rules === 'competitive' ? { rules: 'competitive' } : {}),
        ...(match ? { cc: { bestOf: s.bestOf, casual: s.rules === 'casual' } } : {}),
      } : {};
      delete join['pregame']; delete join['cc']; delete join['single'];
      // under the name the room showed them (typed there, or told apart from a namesake)
      p.ws!.emit('message', Buffer.from(JSON.stringify({ ...join, ...settings, ...deck, seat, name: p.name })));
    });
    return;
  }
  const table = createTableRecord({
    code: pg.code, seed: randomInt(2 ** 31), size: players.length, bots: 0, mode,
    sequential: s.rules === 'competitive', ...(els ? { els } : {}),
  });
  for (const p of players) joinTable(table, p.ws!, p.name, p.user, p.deck, null, p.key);
}

/** the 1 s tick for the started pool formats: their clocks, and the game once every deck is in */
function sweepRoomPools(): void {
  const { changed, deal } = sweepPooled(Date.now(), roomRank, roomSuggest);
  for (const pg of deal) {
    try { dealPregame(pg, undefined); } catch (err) { console.error(`[pregame] ${pg.code}: could not deal:`, err); }
  }
  for (const pg of changed) if (!deal.includes(pg)) pushPregame(pg);
}

/** a deck a player brings into a ready-up room: a saved one re-read from the account, or a list checked here */
function pregameDeck(userId: string | null, m: { deckId?: unknown; deck?: unknown }, deckName: unknown):
  { cards: CardName[]; id: string | null; name: string | null } | string {
  const name = typeof deckName === 'string' ? deckName.slice(0, 60) : null;
  if (typeof m.deckId === 'string') {
    const saved = savedDeckNow(userId, m.deckId);
    if (saved?.ok) return { cards: saved.cards, id: m.deckId, name: saved.name ?? name };
    if (saved) return `your deck “${saved.name}” is not playable as it is now: ${saved.error}`;
  }
  if (Array.isArray(m.deck)) {
    const c = checkDeck(m.deck as CardName[]);
    return c.ok ? { cards: c.cards, id: null, name } : `that deck is not playable: ${c.error}`;
  }
  return 'pick a deck';
}

/**
 * Spec 27: a rematch for a finished table. The first to ask opens a fresh room made as the home
 * page makes one (so it is a ready-up room); everyone at the table is told where it is.
 */
function tableAgain(t: Table, seat: number): void {
  if (t.state?.phase !== 'gameover') return;
  if (!t.again) {
    t.again = freshRoomCode();
    reserveRoomCode(t.again, undefined, undefined);
    madeAtHome.add(t.again);
  }
  const mode = t.mode === 'constructed' ? 'constructed' : 'draft';
  for (const ts of t.seats) if (ts.socket) send(ts.socket, { t: 'tableagain', room: t.again, by: t.seats[seat]!.name, seat, mode });
}

/**
 * Spec 27: a multiplayer table answers on the room protocol. A `join` to a
 * table's code, or one that creates a table, sits at the table; a socket at a
 * table sends it its actions. True when the message was the table's.
 */
function tableMessage(ws: WebSocket, msg: ReturnType<typeof parseClientMsg> & { t: string }): boolean {
  const at = tableOfSocket(ws);
  const waiting = pregameOf(ws);
  if (msg.t === 'join') {
    const m = msg as { room?: unknown; name?: unknown; token?: unknown; mode?: unknown; table?: unknown; rules?: unknown;
      seat?: unknown; cc?: unknown; single?: unknown; deck?: unknown; deckId?: unknown; pregame?: unknown; key?: unknown };
    const key = typeof m.key === 'string' && /^[0-9a-f]{24}$/.test(m.key) ? m.key : null;
    const code = (typeof m.room === 'string' ? m.room : '').toUpperCase().trim();
    const make = !code && m.table && typeof m.table === 'object' ? m.table as { size?: unknown; bots?: unknown } : null;
    const existing = code ? getTable(code) : undefined;
    const who = accountForToken(typeof m.token === 'string' ? m.token : undefined);
    const name = who?.username ?? (typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 24) : 'Player');
    // spec 27: the ready-up room in front of a casual room — its own code, or a fresh one being opened
    const pg = code ? getPregame(code) : undefined;
    const mode = m.mode === 'draft' ? 'draft' as const : m.mode === 'constructed' ? 'constructed' as const : null;
    // only a browser that asks opens one: every other client (the Discord bot's invites, the
    // tests) keeps the direct two-player room
    const opens = !pg && m.pregame === true && madeAtHome.has(code) && !!code && !!mode && !m.cc && m.single === undefined && !pregameStarted(code)
      && !getRoom(code) && !existing && peekReservation(code) !== undefined;
    if (pg || opens) {
      if (conns.has(ws)) { send(ws, { t: 'error', msg: 'you are already in a game on this connection' }); return true; }
      const brought = m.deckId !== undefined || m.deck !== undefined ? pregameDeck(who?.id ?? null, m, (m as { deckName?: unknown }).deckName) : null;
      const deck = brought && typeof brought !== 'string' ? brought : null;
      if (!pg) madeAtHome.delete(code);
      const peek = peekReservation(code);
      const fmt = (m as { format?: unknown }).format;
      const room = pg ?? openPregame(code, {
        mode: mode!, competitive: m.rules === 'competitive', clock: sanitizeClock((m as { clock?: unknown }).clock),
        ...(isRoomFormat(fmt) ? { format: fmt } : {}),
        ...(peek?.els ? { els: peek.els } : {}),
        ...((m as { cardSet?: unknown }).cardSet === 'base' ? { cardSet: 'base' as const } : {}),
        ...(peek?.customCount !== undefined ? { custom: true, customCount: peek.customCount } : {}),
      });
      try {
        joinPregame(room, ws, name, who?.id ?? null, who ? favoriteOf(who) : null, JSON.stringify(msg), deck, key);
        if (who) arrivedAt(who.id, room.code);
      }
      catch (err) { send(ws, { t: 'error', msg: err instanceof Error ? err.message : 'could not join that room' }); return true; }
      pushPregame(room);
      return true;
    }
    if (!existing && !make) return false;
    if (conns.has(ws)) { send(ws, { t: 'error', msg: 'you are already in a game on this connection' }); return true; }
    let table = existing;
    if (!table) {
      const tmode = m.mode === 'draft' ? 'draft' as const : 'shared' as const;
      table = createTableRecord({
        code: freshRoomCode(), seed: randomInt(2 ** 31), size: Number(make!.size) || 4,
        bots: Number(make!.bots) || 0, mode: tmode, sequential: m.rules === 'competitive',
      });
      console.log(`[table] ${table.code}: ${table.size} seats, ${tmode}, created by ${name} (test link)`);
    }
    const want = typeof m.seat === 'number' ? m.seat : null;
    try { joinTable(table, ws, name, who?.id ?? null, null, want, key); }
    catch (err) { send(ws, { t: 'error', msg: err instanceof Error ? err.message : 'could not join that table' }); }
    return true;
  }
  if (waiting) {
    if (msg.t === 'table') {
      const m = msg as { op?: unknown; on?: unknown; key?: unknown; value?: unknown; els?: unknown; choice?: unknown;
        seat?: unknown; to?: unknown; deckId?: unknown; deck?: unknown; name?: unknown };
      try {
        if (m.op === 'start') { startPregame(waiting, ws); return true; }
        // docs/27 §17: a pool format's draft and build
        if (m.op === 'act') {
          const a = parseAction((m as { action?: unknown }).action);
          if (!a) throw new IllegalAction('that is not a move');
          pregameAct(ws, a, Date.now(), roomRank);
          pushPregame(waiting);
          return true;
        }
        if (m.op === 'build') {
          submitBuilt(ws, (m as { main?: unknown }).main);
          if (allBuilt(waiting)) dealPregame(waiting, undefined); else pushPregame(waiting);
          return true;
        }
        if (m.op === 'suggest') {
          send(ws, { t: 'roomsuggest', main: roomSuggest(poolOf(ws)) });
          return true;
        }
        if (m.op === 'ready') setPregameReady(ws, m.on === true);
        else if (m.op === 'set') setSetting(ws, m.key, m.value);
        else if (m.op === 'hostels') setHostElements(ws, m.els);
        else if (m.op === 'choose') setChoice(ws, m.choice);
        else if (m.op === 'deck') {
          const d = pregameDeck(waiting.players.find(p => p.ws === ws)?.user ?? null, m, m.name);
          if (typeof d === 'string') throw new IllegalAction(d);
          setPregameDeck(ws, d);
        } else if (m.op === 'remove' || m.op === 'makehost' || m.op === 'shuffle' || m.op === 'move') {
          const { removed } = hostSeatOp(ws, m.op, m.seat, m.to);
          if (removed?.ws) send(removed.ws, { t: 'kicked', msg: 'the host removed you from this room' });
        } else if (m.op === 'name') renamePregame(ws, String(m.name ?? ''));
        else return true;
        pushPregame(waiting);
      } catch (err) { send(ws, { t: 'error', msg: err instanceof Error ? err.message : 'could not do that' }); }
    }
    return true;   // nothing else is said in a ready-up room
  }
  if (!at) return false;
  if (msg.t === 'table') {
    if ((msg as { op?: unknown }).op === 'again') { tableAgain(at.table, at.seat); return true; }
    if (at.seat === at.table.host) startWithBots(at.table);
    return true;
  }
  if (msg.t === 'fullcontrol') { setTableFullControl(ws, (msg as { on?: unknown }).on === true); return true; }
  // spec 27: "Propose a fix" at a table, agreed by every other living player (table-fix.ts)
  if (msg.t === 'amend') {
    const t = at.table;
    const m = msg as unknown as { op?: unknown; id?: unknown; edit?: unknown; rewind?: unknown; reason?: unknown; takeBack?: unknown };
    if (m.op === 'options') { send(ws, { t: 'amendopts', ...tableFixOptions(t, at.seat) } as ServerMsg); return true; }
    if (m.op === 'propose') {
      const out = proposeTableFix(t, at.seat, { edit: m.edit, rewind: m.rewind, reason: m.reason, takeBack: m.takeBack });
      if (!out.ok) { send(ws, { t: 'amenderr', msg: out.why }); return true; }
      console.log(`[fix] table ${t.code}: seat ${at.seat} proposes: ${t.proposal!.what}`);
      broadcastTableFix(t, 'proposed');
      return true;
    }
    if (m.op === 'accept' || m.op === 'decline' || m.op === 'cancel') {
      let out: ReturnType<typeof answerTableFix>;
      try { out = answerTableFix(t, at.seat, m.op, m.id); }
      catch (err) {
        if (!(err instanceof IllegalAction)) throw err;
        t.proposal = null;
        broadcastTableFix(t, 'moved');
        send(ws, { t: 'amenderr', msg: `the fix could not be applied: ${err.message}` });
        return true;
      }
      if (!out.ok) { broadcastTableFix(t, 'moved'); send(ws, { t: 'amenderr', msg: out.why }); return true; }
      broadcastTableFix(t, out.how);
      if (out.how === 'applied') {
        const p = out.proposal;
        console.log(`[fix] table ${t.code}: everyone agreed to seat ${p.seat}'s fix: ${p.what}`);
        void fileFixReport({ code: t.code, users: t.seats.map(s => s.user) as unknown as Room['users'] }, {
          from: p.at, at: p.at, fixes: [{ kind: p.kind, at: p.kind === 'rewind' ? p.to! : p.at, seat: p.seat, by: at.seat, what: p.what,
            reason: p.reason, ...(p.takeBack ? { takeBack: true as const } : {}), when: new Date().toISOString(), ...(p.edit ? { edit: p.edit } : {}) }],
        });
      }
      return true;
    }
    send(ws, { t: 'amenderr', msg: 'unknown fix message' });
    return true;
  }
  if (msg.t === 'undo') {
    try { tableUndo(ws); }
    catch (err) { send(ws, { t: 'error', msg: err instanceof Error ? err.message : 'could not take that back' }); }
    return true;
  }
  if (msg.t === 'action') {
    try { tableAction(ws, (msg as { action?: unknown }).action as Action); }
    catch (err) {
      if (err instanceof IllegalAction) send(ws, { t: 'error', msg: err.message });
      else { console.error('[table] apply error:', err); send(ws, { t: 'error', msg: 'internal error' }); }
    }
    return true;
  }
  return true;   // every other message is a two-player room's
}
/** each socket's address, off its upgrade request (addrOf) */
const sockAddr = new WeakMap<WebSocket, string>();
/** each seat's address as of its latest join; in memory only */
const seatAddrs = new WeakMap<Room, [string | null, string | null]>();
/** the account each watcher signed in as, for the re-check when a seat binds */
const watcherUser = new WeakMap<WebSocket, string | null>();

/** A room whose result counts: rated (every queue room is), a league game,
 * or a game of a Competitive match. */
const roomCounts = (room: Room): boolean => !!room.rated || !!room.league || !!room.match;

/**
 * Why this socket may not watch this room, or null. The omniscient view of a
 * game that counts goes only to a signed-in account that is neither seat and
 * is not at either seat's address — a second tab, signed out or signed in as
 * somebody else, must not be a way to read the opponent's hand. Once the game
 * is decided (and its match, if any, is over) there is nothing left to hide.
 */
function watchRefusal(room: Room, ws: WebSocket, userId: string | null): string | null {
  if (!roomCounts(room)) return null;
  const openMatch = matchStillOpen(room.match);
  if (gameDecided(room) && !openMatch) return null;
  const addr = sockAddr.get(ws);
  const known = seatAddrs.get(room);
  const seatAt = (s: Seat): (string | null | undefined)[] =>
    [known?.[s], room.sockets[s] ? sockAddr.get(room.sockets[s]!) : null];
  const sameAddr = !!addr && [...seatAt(0), ...seatAt(1)].includes(addr);
  const isSeat = !!userId && (room.users.includes(userId) || (!!openMatch && playsIn(openMatch, userId)));
  if (userId && !isSeat && !sameAddr) return null;
  return 'a rated, league or match game can be watched only by a signed-in player who is not in it, from a different network to both players';
}

/** Re-check every watcher after a seat binds: one already watching from that
 * seat's address is dropped. */
function dropBarredWatchers(room: Room): void {
  for (const w of [...room.watchers]) {
    const why = watchRefusal(room, w, watcherUser.get(w) ?? null);
    if (!why) continue;
    room.watchers.delete(w);
    watching.delete(w);
    send(w, { t: 'kicked', msg: why });
    w.close();
    console.log(`[ws] ${room.code}: a spectator was dropped (${room.watchers.size} watching)`);
  }
}

const send = (ws: WebSocket, obj: ServerMsg): void => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
};

/* ── BL-01: THE QUEUE'S SOCKETS ───────────────────────────────────────────
 *
 * ⚠ A QUEUEING SOCKET IS IN NO ROOM, and until now nothing on this server
 * could describe one. `conns` gets an entry on JOIN and every entry carries a
 * `room`; `watching` carries a room too. A player sitting on the home screen
 * looking for a game has neither, so they need their own registry — and it is
 * a THIRD map for exactly the reason `watching` is a second one: the action
 * path reads `conns`, and a queueing socket that appeared there would be one
 * `??` away from being treated as a player at a table that does not exist.
 *
 * Keyed both ways. `queueSock` is what a sweep needs (userId → who to tell);
 * `queueUser` is what a close needs (socket → who just vanished).
 */
const queueSock = new Map<string, WebSocket>();
const queueUser = new Map<WebSocket, string>();

/** Stop tracking a socket's queue membership, and take its owner out of the
 * queue. Returns the offer they were being held by, if any. */
function leaveQueue(ws: WebSocket): Offer | undefined {
  const userId = queueUser.get(ws);
  if (!userId) return undefined;
  const entry = entryFor(userId);
  queueUser.delete(ws);
  if (queueSock.get(userId) === ws) queueSock.delete(userId);
  const offer = dequeue(userId);
  /* ⚠ HOOKED HERE, NOT AT THE TWO CALL SITES. Both the `q:'leave'` branch and
   * the socket-close handler funnel through this function, which mirrors how
   * touchWatchers is hooked to sendToSeat and nowhere else — enumerating push
   * sites is a mistake this file has already made twice.
   *
   * ⚠ THE `decline` PATH IS NOT HERE AND THAT IS CORRECT. It calls dequeue()
   * directly (see the ⚠ on that branch), so a declined offer surfaces as
   * `queue.lapse`'s `dropped[]`. It looks like a miss and is not. */
  if (entry) {
    const account = accountById(userId);
    emit({
      t: 'queue.leave', userId, username: entry.username,
      discordId: account?.linked?.discord?.id ?? null,
      mode: entry.mode, reason: 'left', counts: queueCounts(),
    });
  }
  return offer;
}

/** What one player is told about the queue: the counts everybody sees, plus
 * their own search if they have one, plus a live offer if they are in one. */
function queueStateFor(userId: string | null): ServerMsg {
  const counts = queueCounts();
  const mine = userId ? entryFor(userId) : undefined;
  const offer = userId ? offerFor(userId) : undefined;
  const now = Date.now();
  return {
    t: 'queue',
    counts,
    searching: mine
      ? {
          mode: mine.mode, ranked: mine.ranked, since: mine.since,
          // BL-42: whose game they clicked, so the searching line can say
          // "challenging Ben" rather than a ± that does not apply to them
          vs: mine.vs ?? null,
          vsName: mine.vs ? (entryFor(mine.vs)?.username ?? null) : null,
          // ⚠ SENT, not recomputed in the browser. The widening schedule is
          // one table (queue.ts BAND_STEPS) and the client showing a ± the
          // server is not actually using is precisely the way a "ranked"
          // promise becomes a lie nobody notices.
          band: bandFor(mine, now),
        }
      : null,
    offer: offer
      ? {
          opponent: offer.entries[offer.entries[0]!.userId === userId ? 1 : 0]!.username,
          opponentRating: offer.entries[offer.entries[0]!.userId === userId ? 1 : 0]!.rating,
          mode: offer.entries[0]!.mode,
          accepted: offer.accepted[offer.entries[0]!.userId === userId ? 0 : 1],
          expiresIn: Math.max(0, OFFER_MS - (now - offer.made)),
        }
      : null,
  };
}

/** Push the queue state to one waiting player. */
function pushQueue(userId: string): void {
  const ws = queueSock.get(userId);
  if (ws) send(ws, queueStateFor(userId));
}

/** Push to everybody waiting — the counts moved, so every open queue screen
 * is now wrong. Cheap: this map holds people looking at a search spinner. */
function pushQueueAll(): void {
  for (const [userId, ws] of queueSock) send(ws, queueStateFor(userId));
}

/** send() to whoever is connected on `seat`; a no-op for an empty chair. */
function sendToSeat(room: Room, seat: Seat, obj: ServerMsg): void {
  const sock = room.sockets[seat];
  if (sock) send(sock, obj);
  touchWatchers(room);
}

/* ── BL-29: KEEPING THE AUDIENCE IN STEP ──────────────────────────────────
 *
 * Hooked to `sendToSeat` and nowhere else, for the same reason the ally-misclick confirm (CR D2.8)
 * hooks `act()`: it is the ONE function every push to a player goes through —
 * updates, reveals, resyncs, game-over, the lobby — so a watcher cannot fall
 * behind through a path somebody adds later. Enumerating the push sites is the
 * failure this repo has already had twice (CT-135's three overlay lists).
 *
 * COALESCED to one push per turn of the event loop: a single action pushes to
 * both seats and would otherwise send the watchers two identical boards.
 */
const watchDirty = new Set<Room>();
function touchWatchers(room: Room): void {
  if (!room.watchers.size || watchDirty.has(room)) return;
  watchDirty.add(room);
  queueMicrotask(() => {
    watchDirty.delete(room);
    pushWatchers(room);
  });
}

/** The whole board, unredacted, to everybody watching. See view.ts's
 * `spectatorView` for why this one door bypasses `viewFor`. */
function pushWatchers(room: Room): void {
  if (!room.watchers.size) return;
  const payload: ServerMsg = roomWaiting(room)
    ? { t: 'watching', room: room.code, boot: BOOT_ID, build: servedBuild(), waiting: true, names: room.names, peers: peersOf(room) }
    : {
        t: 'watching', room: room.code, boot: BOOT_ID, build: servedBuild(),
        view: spectatorView(room.state),
        // the FULL log: a watcher sees everything, which is what omniscient
        // means, and a redacted one would be the seat-by-seat view the owner
        // did not ask for
        log: room.events.filter(e => e.msg).map(e => e.msg),
        names: room.names, peers: peersOf(room),
        watchers: room.watchers.size,
        ...seatBadges(room),
        ...(clockSnapshot(room) ? { clock: clockSnapshot(room) } : {}),
      };
  for (const ws of room.watchers) send(ws, payload);
}

/** Both seats, in seat order. */
const forEachSeat = (fn: (seat: Seat) => void): void => { fn(0); fn(1); };

/**
 * CR D8.4 — what the runner screen is told about the room it is in.
 *
 * The static half comes from scenarios.ts (`expect`, the derived clause list);
 * the moving half is the action index and the engine SHA, so the verdict bar
 * can show the owner exactly what a verdict would be stamped with before he
 * presses anything.
 */
function scenarioInfo(room: Room): unknown {
  const brief = room.scenario ? scenarioBrief(room.scenario) : null;
  if (!brief) return undefined;
  return {
    ...brief,
    verdicts: [...VERDICTS],
    actionIndex: room.actions.length,
    engine: engineVersion(),
    // docs/14 §4's ⚠ made visible rather than left implicit: the runner tells
    // the owner to open the other seat, and it can only do that if it knows
    // whether anybody is sitting there.
    opponentSeated: !!room.sockets[OPPONENT],
  };
}

/**
 * CR D8.4 — THE SCRIPTED OPPONENT (docs/14 §4).
 *
 * Most scenarios must not need a second tab. This drives seat 1 with the most
 * PASSIVE legal action available, so the owner drives one seat and the game
 * still moves: it passes priority, declines attacks, declines blocks, and
 * finishes every simultaneous step.
 *
 * ── the rules it plays by ────────────────────────────────────────────
 *
 * · It only ever runs in a scenario room, only when the scenario has not set
 *   `needsLiveOpponent`, and only while nobody is actually sitting in seat 1.
 *   A human who opens the other seat takes over mid-scenario and the bot goes
 *   quiet — which is what makes `needsLiveOpponent` a hint rather than a lock.
 * · Its actions are REAL actions through `applyToRoom`, so they are logged,
 *   replayed and undone like anything else. The bot does not need to be
 *   deterministic for a replay to be — the log already holds what it did —
 *   but it IS deterministic (first match in a fixed preference order), because
 *   a scenario that behaves differently on the second run is not a test.
 * · The CHOICE ITSELF is `passiveMove()` in scenarios.ts, not a rule written
 *   here. `186-scenario-library.test.ts` asserts that every scenario in the
 *   library can be answered by it, and a second copy of the preference order
 *   would turn that guard into a check on the copy — the `stripCode` /
 *   `65-effect-conformance` shape docs/13 §5 lists twice.
 */

/** Is the bot in charge of seat 1 right now? */
function botDrives(room: Room): boolean {
  if (!room.scenario) return false;
  if (SCENARIOS[room.scenario]?.needsLiveOpponent) return false;
  if (room.sockets[OPPONENT]) return false;   // a human took the seat
  return !gameDecided(room) && !roomWaiting(room);
}

/**
 * Run the scripted opponent until it has nothing passive left to do, appending
 * its events to `into`.
 *
 * Called from inside the action tick, BEFORE the segment bookkeeping runs, so
 * the bot's moves are part of the same push as the move that provoked them and
 * the hidden-segment reveal logic sees the state it actually ends on.
 *
 * The step cap is not decoration. A scenario is a board somebody built, and a
 * bot that could be handed a state where its own passive move re-offers itself
 * would spin the event loop forever inside a request. Sixty is far more than
 * any scenario needs and small enough to notice.
 */
function scriptedOpponent(room: Room, into: import('../engine/src/types.ts').EngineEvent[]): void {
  if (!botDrives(room)) return;
  for (let step = 0; step < 60; step++) {
    const legal = legalInRoom(room, OPPONENT);
    if (!legal.length) return;
    // nothing passive on offer means the board is asking seat 1 for a real
    // decision this bot has no business inventing — stop, and let the runner
    // screen's "open the other seat" notice do its job
    const pick = passiveMove(legal);
    if (!pick) return;
    try {
      into.push(...applyToRoom(room, pick));
      drainForced(room, into);
    } catch (err) {
      // legalForSeat offered it and apply refused it: a real disagreement,
      // and one worth seeing rather than retrying around
      console.warn(`[scenario] ${room.code}: bot's ${pick.type} was refused —`,
        err instanceof Error ? err.message : err);
      return;
    }
    if (gameDecided(room)) return;
  }
  console.warn(`[scenario] ${room.code}: scripted opponent hit its 60-step cap`);
}

/** The fields every state push shares: redacted view, this seat's legal
 * actions, presence, clock. Each caller spreads its own extras on top — the
 * per-site drift (log replace vs incremental events, reveal, trio) is
 * deliberate, so it stays at the sites. */
/**
 * BL-17 — "An account can hold a badge level and it is visible on their
 * profile and in game." Each seat's badge as the table sees it (accounts.ts
 * `seatBadge`: the mark, never the date), read off the seat's ACCOUNT on every
 * push, so a badge granted or revoked mid-game shows on the next one. Absent
 * when neither seat is badged, so an ordinary game's payload is unchanged.
 */
function seatBadges(room: Room): { badges?: [SeatBadge | null, SeatBadge | null] } {
  const b: [SeatBadge | null, SeatBadge | null] = [seatBadge(accountById(room.users[0])), seatBadge(accountById(room.users[1]))];
  return b[0] || b[1] ? { badges: b } : {};
}

/** docs/22 §3.3, for every game of a MATCH: the opponent's deck elements are
 * not sent, because between games a sideboard can change them. viewFor drops
 * them on a Competitive (`sequential`) state; a Casual match (report #356) has
 * no such stamp, so the match link decides here. */
function matchView<V extends { deckElements?: unknown[][] }>(room: Room, v: V, seat: Seat): V {
  if (!room.match || !v.deckElements) return v;
  return { ...v, deckElements: v.deckElements.map((els, s) => (s === seat ? els : [])) };
}

function baseView(room: Room, seat: Seat) {
  // BL-26: null for a room with the clock off, and then the field is OMITTED
  // rather than sent as null — a client must draw no clocks at all, and the
  // honest wire shape for "there is no clock" is silence, not a pair of
  // numbers that never move. (Safe to omit on every push: the setting is fixed
  // at creation, so a room that has never sent a clock never will.)
  const clock = clockSnapshot(room);
  return {
    view: matchView(room, viewFor(room.state, seat, room.segSnapshot, hiddenActionsFrom(room, seat)), seat),
    // CR D8.4: the runner screen's payload, on every push. `undefined` for every
    // ordinary room — which is what keeps the tester out of normal play: a
    // client only ever draws the verdict bar when the SERVER says this room is
    // a scenario, and no client-side flag can make it appear.
    ...(room.scenario ? { scenario: scenarioInfo(room) } : {}),
    // BL-43: the custom rules, on every push of a custom room — the in-game
    // chip reads them. Absent on every standard room.
    ...(room.custom ? { custom: customInfo(room.custom) } : {}),
    // a single card duel says so on every push (the in-game chip)
    ...(room.single ? { single: true as const } : {}),
    // CR D2.1b/CT-32: `legalForSeat`, not `legalActions` — inside a hidden
    // simultaneous segment the OTHER seat's open decision must not empty this
    // seat's list. See rooms.ts for why the engine's global gate is right in
    // battle and wrong here.
    // CT-160: asked of the ROOM (`legalInRoom`), because a FROZEN room offers
    // nothing however legal its state still is — the board is fine, the log
    // that produced it is not.
    legal: legalInRoom(room, seat),
    peers: peersOf(room),
    // BL-29: how many people are watching. Additive and absent when nobody is,
    // so a normal game's payload is byte-for-byte what it was. ⚠ The seats are
    // TOLD, deliberately: the owner chose an OMNISCIENT live spectator view
    // ("Just omniscient and live is fine for now"), and somebody who can see
    // both hands and talk to a player is a cheating vector — the one thing
    // that makes that manageable at a friendly table is that both players can
    // see there is an audience.
    ...(room.watchers.size ? { watchers: room.watchers.size } : {}),
    ...seatBadges(room),
    ...(clock ? { clock } : {}),
    // BL-46: present only in a room that takes agreed fixes — the menu entry
    // is drawn from it — with the open proposal, if any (a reconnect sees it)
    ...((): object => { const f = fixInfo(room, seat); return f ? { fix: f } : {}; })(),
    // docs/22 §5.5: a CC game says which match and game it is (the in-game
    // chip, "Concede match") — public facts only
    ...((): object => { const m = matchOfRoom(room); return m ? { match: matchSummary(m) } : {}; })(),
    // CR D4.6 / docs/22 §3.6 point 5: in a CC game, "you can undo now" — a
    // boolean, never the marks
    ...(room.state.sequential ? { ccUndo: ccUndoOpen(room, seat) } : {}),
  };
}

/** Drain the forced steps a state owes (an empty board "attacks"/"blocks" by
 * itself), appending their events to `into`. */
function drainForced(room: Room, into: import('../engine/src/types.ts').EngineEvent[]): void {
  for (let guard = 0; guard < 8; guard++) {
    const f = forcedAction(room.state);
    if (!f) break;
    // BL-18 — FULL CONTROL, on the fourth of the four things that act for you
    // and the one that lives on the server.
    //
    // ⚠ PER SEAT, NOT PER ROOM, and that is the whole of requirement 4: the
    // other player has not opted in and must not be made to wait on a window
    // that exists only because you did. `forcedAction` names the seat it is
    // answering for, so the drain stops only at a step belonging to somebody
    // who asked it to. Their opponent's own forced steps still drain.
    //
    // ⚠ AND IT IS A `break`, NOT A `continue`. Skipping does not change the
    // state, so `forcedAction` would keep offering the same step and the loop
    // would spin to its guard eight times for nothing.
    //
    // ⚠ THE SWITCH IS HERE AND NOT IN `forcedAction()`. BL-18's own note
    // records why as history: `forcedAction` is a pure question about a state
    // that 242 scripted tests rely on the answer to, and engine-side auto-skip
    // was tried once and reverted. What full control changes is whether
    // anybody ANSWERS the question for you.
    if (room.fullControl[f.seat as Seat]) break;
    into.push(...applyToRoom(room, f));
  }
}

/**
 * One seat's action, through the WHOLE path a socket's action takes: deferral,
 * the forced-step drain, the parked queue, the scripted opponent, the segment
 * bookkeeping, the broadcast and the end-of-game record. Throws IllegalAction
 * for the caller to report.
 *
 * Lifted out of the `action` handler (2026-09-28) so the standing pass's
 * backstop (`sweepPassAll`) can send a seat's `passPriority` for it and have
 * it land, log, broadcast and replay exactly as if the client had sent it —
 * there is no second way for an action to reach a room.
 */
function landAction(room: Room, seat: Seat, action: Action): void {
  // BL-46: an action that lands ends a proposed fix (applyToRoom clears it);
  // both seats are told once the action is in
  const hadProposal = !!room.proposal;
  const was = room.actions.length;
  try {
    landActionInner(room, seat, action);
  } finally {
    if (hadProposal && !room.proposal) broadcastFix(room, 'moved');
  }
  // …and a game action that LANDED ends a run of agreed fixes, which files
  // its one report now (an agreed edit is part of the run, not the end of it)
  if (action.type !== 'amend' && room.actions.length !== was) flushFixRun(room);
}
function landActionInner(room: Room, seat: Seat, action: Action): void {
  // a seat that acts is plainly not watching a playback any more
  setWatchHold(room, seat, null);
  // which hidden segment (if any) this action was taken INSIDE
  const wasKey = room.segKey;
  // CR D2.1c/CT-32: an opponent's open decision inside a hidden simultaneous
  // segment PARKS this action instead of getting it refused by the
  // engine's global decision gate. Nothing goes back on the wire: the
  // client's own send-latch already paints "Sent — waiting for the
  // server…", which is the truth, and leaving the latch on is also what
  // stops the player double-sending the same deploy while it waits.
  if (arrivalVerdict(room.state, action, wasKey, room.deferred[seat]!.length) === 'defer') {
    deferAction(room, action);
    return;
  }
  const wasOver = room.state.phase === 'gameover';
  // the committed declaration supersedes every in-progress one
  room.building = [null, null];
  // CR D2.1d: the engine now takes most of what arrives during an opponent's
  // question, and refuses (atomically, draft discarded) only what would
  // have disturbed it — which cannot be known until it has run. That
  // refusal is a "not yet", so it goes in the same queue rather than
  // back on the wire.
  let events: import('../engine/src/types.ts').EngineEvent[];
  try {
    events = applyToRoom(room, action);
  } catch (err) {
    if (!deferrableRefusal(room, action, err)) throw err;
    deferAction(room, action);
    return;
  }
  drainForced(room, events);
  // …and now that this action may have CLOSED a decision, whatever the
  // other seat parked behind it lands, in arrival order. Their events are
  // kept separate: inside a segment they are still hidden from this seat
  // (applyToRoom has already put them in the held queue for the reveal),
  // so they must not ride out on this seat's update.
  const oppEvents: import('../engine/src/types.ts').EngineEvent[] = [];
  for (const parked of takeDeferred(room)) {
    // a parked action can itself open a decision for its own seat, which
    // re-parks whatever was queued behind it for the other one
    if (arrivalVerdict(room.state, parked, segmentKey(room.state),
      room.deferred[parked.seat]!.length) === 'defer') {
      deferAction(room, parked);
      continue;
    }
    const into = parked.seat === seat ? events : oppEvents;
    try {
      into.push(...applyToRoom(room, parked));
      drainForced(room, into);
    } catch (err) {
      // CR D2.1c: a released action can hit a question the action ahead of
      // it in this same drain has just opened — re-park it rather than
      // refuse it, exactly as on arrival
      if (deferrableRefusal(room, parked, err)) { deferAction(room, parked); continue; }
      // the world moved under it while it waited — the same refusal the
      // player would have got instantly, told to the seat it belongs to
      if (!(err instanceof IllegalAction)) throw err;
      sendToSeat(room, parked.seat, { t: 'error', msg: err.message });
    }
  }
  // the scripted opponent takes its turn INSIDE this tick, before
  // the segment bookkeeping below. Its events belong to the other seat,
  // so they ride in `oppEvents` exactly as a released deferred action of
  // theirs would; nothing here needs to know that a bot rather than a
  // person produced them. Placing it here (rather than after the
  // broadcast) is what keeps `nowKey` describing the state the players
  // are actually shown.
  scriptedOpponent(room, oppEvents);
  // ONE rule for all three hidden segments: the key changed → flush the
  // old segment's reveal, snapshot the new one. (Note that 'deploy' →
  // 'plan' is a close and an immediate re-open on the SAME action —
  // doneDeploying runs endTurn and startTurn — which this handles for
  // free where a deploy-shaped special case could not.)
  const nowKey = segmentKey(room.state);
  if (wasKey === nowKey) {
    if (wasKey) {
      // still inside the same hidden segment: each seat sees their own
      // events (the other seat's parked actions are theirs, and stay
      // held); a seat with nothing of its own gets a view refresh only,
      // because their half is frozen but the done-flags are public
      //
      // …PLUS whatever of this tick was NOT parked for them, asked as a
      // question about the QUEUE (rooms.ts unheldFor) so no rule about
      // which events those are lives here. Since glimpses are held too (CR D6.2), nothing of the actor's escapes the hold — a glimpse included, once sent out live and now held for the recap — so what this adds is only
      // the opponent's OWN events that rode in on this tick (a forced step
      // of theirs drained after the actor's action).
      sendUpdate(room, seat, events);
      sendUpdate(room, other(seat), [...oppEvents, ...unheldFor(room, other(seat), events)]);
    } else {
      broadcastAfterAction(room, [...events, ...oppEvents]);
    }
  } else {
    const opp = other(seat);
    // the segment is over, so everything applied this tick is public —
    // both seats' own final events (incl. the step/turn end) are the
    // tail of the reveal; split them out so it holds only what was
    // actually hidden
    const tail = [...events, ...oppEvents];
    const theirsHeld = wasKey ? room.heldEvents[opp]!.filter(e => !tail.includes(e)) : [];
    const mineHeld = wasKey ? room.heldEvents[seat]!.filter(e => !tail.includes(e)) : [];
    // the playback's raw material (server/view.ts playbackFrames), taken
    // before openSegment() below clears it
    const held = room.heldFrames;
    const close = room.closing;
    // a parked action cannot survive the segment it was taken in: refuse
    // it rather than let it land in a phase its author never saw
    for (const seat of [0, 1] as Seat[]) {
      for (const lost of room.deferred[seat]!) {
        sendToSeat(room, seat, { t: 'error', msg: `${lost.type} was still waiting when the step ended` });
      }
    }
    room.deferred = [[], []];
    openSegment(room);   // close the old freeze, open the new one
    if (wasKey) {
      // both seats are about to watch a playback: hold both clocks FIRST, so
      // neither update's snapshot shows the other seat's clock running (each
      // sendReveal then sets its own seat's real deadline, or releases it)
      if (close && wasKey !== 'plan') {
        forEachSeat(s => setWatchHold(room, s, Date.now() + PLAYBACK_MAX_MS));
        settleClock(room);
      }
      // heldFrames[s] are the frames held FROM s — the other seat's actions
      sendReveal(room, seat, mineHeld, tail, wasKey, close && { held: held[seat]!, close });
      sendReveal(room, opp, theirsHeld, tail, wasKey, close && { held: held[opp]!, close });
      // and the deadlines are final now (the second sendReveal may have
      // shortened or released the hold the first seat's snapshot assumed)
      const clock = clockSnapshot(room);
      if (clock) forEachSeat(s => sendToSeat(room, s, { t: 'clock', clock }));
    } else {
      broadcastAfterAction(room, tail);
    }
  }
  // the transition into a decided game — record it once
  if (!wasOver && room.state.phase === 'gameover') recordFinishedGame(room);
}

/** Lobby state, attached to every message while the room is not a game yet.
 * Two kinds: a constructed room waiting for decks (`have`), and a draft room
 * choosing its trio (`trio`). undefined once the game is real.
 *
 * The other seat's SUBMISSION is deliberately absent — a pick you can see is
 * a pick you can counter, and the whole point of choosing blind is that you
 * each bring something you actually want. Only "are they locked in" travels. */
function waitingInfo(room: Room, seat: Seat): {
  have: [boolean, boolean];
  /** BL-26: this room's clock setting, in ms — `null` is "no clock". Present
   *  on the WAITING payload as well as the game one because the entry asks
   *  that BOTH SEATS SEE THE SETTING BEFORE THE FIRST ACTION, and a
   *  constructed or draft room spends its whole pre-game life here, where
   *  `baseView` (and therefore the clock snapshot) never runs. Sent as a bare
   *  setting rather than a snapshot: there is nothing ticking yet. */
  clockStart: number | null;
  /** BL-43: the room's custom rules, for the panel both seats see before the deal */
  custom?: CustomInfo;
  /** CR D8.2: a single card duel — the waiting room asks for a card */
  single?: true;
  /** a constructed LEAGUE room: each player picks this game's deck here */
  league?: true;
  /** docs/22 §5.3: a Competitive match's game 1 registration or its
   *  between-games window — built per seat; the opponent's deck is never in it */
  match?: MatchLobbyInfo;
  /** CR D8.2c: the last pair this duel was drawn on, from THIS seat's side —
   * shown until a game is dealt, and the only time the opponent's card is named */
  drawn?: { mine: CardName; theirs: CardName };
  trio?: {
    method: string;
    /** BL-43: how many elements this lobby is choosing — 3 unless custom */
    count: number;
    /** a base-game room: the elements it chooses among (absent: all seven) */
    elements?: string[];
    methods: { id: string; label: string; blurb: string }[];
    /** method 'chosen': the elements the room was made with */
    chosen?: string[];
    locked: [boolean, boolean];
    /** your own submission, echoed back so a reconnect keeps your ranking */
    mine: unknown;
  };
} | undefined {
  if (!roomWaiting(room)) return undefined;
  const lobby = roomLobby(room);
  const count = roomElementCount(room);
  const blurbs = methodBlurbs(count, room.cardSet);
  const pool = setElements(room.cardSet, count);
  // only a match room asks the match store: every other room's lobby stands alone
  const mi = room.match ? matchLobbyInfo(room, seat) : undefined;
  return {
    have: [!!room.decks[0], !!room.decks[1]],
    clockStart: room.clockStart,
    // a constructed league room: the waiting room says so, and has no code to share
    ...(room.league && room.mode === 'constructed' ? { league: true as const } : {}),
    // docs/22 §5.3: a CC match room — this seat's own deck, never the other's
    ...(mi ? { match: mi } : {}),
    // CR D8.2b: the waiting room asks for a CARD, not a deck. Blind: `have` says
    // that the opponent's card is in, never which — you find out on the table.
    ...(room.single ? { single: true } : {}),
    // CR D8.2c: …except after a DRAW, when both cards are named to both seats
    ...(room.single && room.singleDraw
      ? { drawn: { mine: room.singleDraw[seat]!, theirs: room.singleDraw[other(seat)]! } } : {}),
    ...(room.custom ? { custom: customInfo(room.custom) } : {}),
    ...(lobby ? {
      trio: {
        method: lobby.method,
        count,
        ...(room.cardSet ? { elements: [...pool] } : {}),
        // "run it back" only exists coming out of a game — offering it on a
        // fresh room would be a button with nothing behind it
        // a league room's lobby is fixed to its season's method (random, or ranked choice), and a
        // room whose creator picked the elements to 'chosen': one method, no choice
        methods: (room.league || lobby.method === 'random' || lobby.method === 'chosen' ? [lobby.method] : TRIO_METHODS)
          .filter(id => id !== 'again' || lobby.previousTrio?.length === count)
          .map(id => ({
            id,
            label: id === 'again' && lobby.previousTrio
              ? `Run it back — ${lobby.previousTrio.join(' + ')}`
              : id === 'chosen' ? `${METHOD_LABELS.chosen} — ${room.els.join(' + ')}`
              : id === 'rank' && pool.length !== 7 ? `Rank all ${pool.length === 5 ? 'five' : pool.length}` : METHOD_LABELS[id],
            blurb: blurbs[id],
          })),
        ...(lobby.method === 'chosen' ? { chosen: [...room.els] } : {}),
        locked: [...lobby.locked] as [boolean, boolean],
        mine: lobby.submissions[seat],
      },
    } : {}),
  };
}

/** BL-43: what both seats are told about a room's custom rules — the rules as
 * chosen, their summary lines, and how many cards the deal leaves out. The
 * excluded NAMES stay on the server: a hundred names on every push buys nothing. */
interface CustomInfo { rules: CustomRules; summary: string[]; excluded: number }
function customInfo(custom: RoomCustom): CustomInfo {
  return { rules: custom.rules, summary: rulesSummary(custom.rules), excluded: custom.deal.excluded.length };
}

/** Past games involving either seat, for the "something we have not played"
 * method — draft only, by account or by name (accounts.ts trioHistoryRows). */
function trioHistoryFor(room: Room): TrioHistoryRow[] {
  return trioHistoryRows(gameHistory(), room.users, room.names);
}

/** Push an update to one seat: redacted view (+optional events). Inside a
 * hidden segment the opponent's half of the view comes from the freeze. */
function sendUpdate(room: Room, seat: Seat, events: import('../engine/src/types.ts').EngineEvent[]): void {
  // still waiting for decks: no game to show — just the lobby state.
  // CT-179: asked of waitingInfo itself (undefined = there is a game), so the
  // choice between a lobby and a view is one decision, not two that agree
  const waiting = waitingInfo(room, seat);
  if (waiting) {
    sendToSeat(room, seat, seatMsg('update', { waiting, peers: peersOf(room), names: room.names }));
    return;
  }
  sendToSeat(room, seat, seatMsg('update', {
    ...baseView(room, seat),
    ...(events.length ? { events: events.filter(e => visibleToSeat(e, seat)).map(e => redactEvent(e, seat, room.names)) } : {}),
  }));
}

/** The segment-end flush: like sendUpdate, but the opponent's held (hidden)
 * events travel in a separate `reveal` field so the client can show a "here
 * is what your opponent did" interstitial before play continues.
 *
 * `step` says WHICH segment just closed — the client renders a 'plan' close as
 * log lines and board animation only (it fires every single turn and the
 * payload is resource lines), and keeps the modal for 'haste' and 'deploy'.
 *
 * 2026-10-03 — and for 'haste' and 'deploy' there is no modal any more: the
 * seat is sent `frames`, the board after each of the opponent's actions and
 * after each resolution of the closing action (server/view.ts playbackFrames),
 * and the client plays them before it lands on this update. `events` is then
 * only what came after the last frame — every event goes out exactly once,
 * in a frame or here. */
function sendReveal(
  room: Room, seat: Seat,
  revealEvents: import('../engine/src/types.ts').EngineEvent[],
  tailEvents: import('../engine/src/types.ts').EngineEvent[],
  step: SegKey,
  playback?: { held: readonly HeldFrame[]; close: SegmentClose } | null,
): void {
  const redact = (evs: import('../engine/src/types.ts').EngineEvent[]) =>
    evs.filter(e => visibleToSeat(e, seat)).map(e => redactEvent(e, seat, room.names));
  if (playback && step !== 'plan') {
    const pb = playbackFrames({ seat, held: playback.held, tail: tailEvents, close: playback.close, redact });
    // the owner: the clock ticks only when you could be deciding something —
    // so this seat is off it while the playback runs (rooms.ts Room.watchHold),
    // set BEFORE baseView so the snapshot riding this update already says so
    if (setWatchHold(room, seat, pb.frames.length ? Date.now() + playbackBudget(pb.frames) : null)) settleClock(room);
    sendToSeat(room, seat, seatMsg('update', { step, ...baseView(room, seat), frames: pb.frames, events: pb.rest }));
    return;
  }
  sendToSeat(room, seat, seatMsg('update', {
    step,
    ...baseView(room, seat),
    reveal: redact(revealEvents),
    events: redact([...revealEvents, ...tailEvents]),
  }));
}

/** Push the current authoritative state to one seat as a redacted resync. */
function pushView(room: Room, seat: Seat): void {
  sendUpdate(room, seat, []);
}

/** CT-533: from this many actions a finished game is summarized for its
 * record in a worker (summarize-worker.ts) rather than on the event loop.
 * Every real game is past it (the saved games on the home box ran 113 to 600
 * actions, ~0.2-0.3 s each to replay there, MCHQ ~23 s); the scripted games
 * of the server's own tests mostly are not, so they keep the synchronous
 * record they were written against. ALGO_RECORD_OFF_THREAD_FROM=0 sends
 * every game to the worker (server test 1155). */
const RECORD_OFF_THREAD_FROM = ((): number => {
  const n = Number(process.env['ALGO_RECORD_OFF_THREAD_FROM']);
  return process.env['ALGO_RECORD_OFF_THREAD_FROM'] !== undefined && Number.isFinite(n) && n >= 0 ? n : 100;
})();
/** finished rooms whose record is still being summarized in the worker: their
 * post-game screen goes out when it lands, to whoever is seated then, and a
 * rejoin meanwhile does not replay the game a second time on the event loop */
const recordPending = new WeakSet<Room>();

/**
 * The game just ended: fold it into both players' stats and tell them what it
 * unlocked.
 *
 * Called only on the transition to a winner, because the fold is a rebuild
 * over the whole history and is not something to run on every action. An
 * abandoned game (the common case for us) is picked up instead by the boot
 * sync over var/games/ — see history.ts.
 */
function recordFinishedGame(room: Room): void {
  // BL-46: a game that ends ends its run of agreed fixes too
  flushFixRun(room);
  // CR D8.4: a scenario room is a test fixture, not a game — see history.ts's
  // matching guard in syncGamesDir(). Folding one into somebody's win/loss
  // record would let the instrument quietly rewrite the numbers it exists to
  // check. Only the RECORD is skipped: the post-game screen still goes out,
  // HERE. It did not until 2026-11-04 — this return came before the send
  // below, so test mode's "Leave the match" ended the game and left a dead
  // board until a reload, whose rejoin path sent the screen (owner: "you have
  // to reload the page to get it to show up"). Test mode is a scenario room.
  if (room.scenario) {
    for (const seat of [0, 1] as Seat[]) sendGameOver(room, seat, { row: null, unlocked: [], account: accountById(room.users[seat]) });
    return;
  }
  // before the match below can refold anything: a match's deciding game shows the match's move
  if (!ratingsBefore.has(room)) ratingsBefore.set(room, ratingStandings(room));
  // docs/22 §5.5 — A COMPETITIVE MATCH'S GAME, FIRST. This is the one choke
  // point a win, a concede and a flag all reach: the score moves, the banks
  // are written, and the match either ends or creates its next room (and
  // tells both seats where it is) before the post-game screen goes out below.
  if (room.match) {
    try { matchGameDecided(room); } catch (err) { console.error(`[match] ${room.code}: could not record the game:`, err); }
  }
  // the league (docs/20-league.md §5): a league room's first decided game
  // settles its match — a win, a concede (a turn-1 walkover included) or a
  // timeout alike. league-store ignores a second report for the same match.
  // A CC match reports once, as a MATCH (docs/22 §6.2 — W4), never per game.
  if (room.league && !room.match) {
    const seat = room.winner ?? decidedWinner(room);
    const winner = seat === 0 || seat === 1 ? room.users[seat] : null;
    try {
      if (winner) leagueRecordPlayed(room.league.match, winner, room.code, Date.now(), { fixed: room.amendments.length > 0 });
    } catch (err) {
      console.error(`[league] could not record ${room.code} for ${room.league.match}:`, err);
    }
  }
  // CT-533: a real game's record replays it (stats.ts summarizeGame): seconds
  // on a crowded board, with every other room on the server waiting. From
  // RECORD_OFF_THREAD_FROM actions on, the replay runs in a worker and the
  // post-game screen goes out when it lands; a shorter game (a scripted test
  // game, an early concede) is cheap and is recorded here and now, as before.
  if (room.actions.length >= RECORD_OFF_THREAD_FROM) {
    const asOf = postgameStamp(room);
    let before: Map<string, Set<string>> | undefined;
    recordPending.add(room);
    recordLiveGameOffThread(room, () => { before = achievementsOf(room); })
      .catch((err: unknown) => {
        console.error(`[accounts] could not record ${room.code}:`, err);
        return undefined;
      })
      .then(row => {
        recordPending.delete(room);
        // a game taken back out of its ending meanwhile gets no post-game screen
        // over its live board (its record still stands, as it always did)
        if (!gameDecided(room)) {
          if (row) keepPostgameRow(room, row.game, asOf);
          return;
        }
        gameRecorded(room, before ?? achievementsOf(room), row, asOf);
      })
      .catch((err: unknown) => console.error(`[accounts] ${room.code}: could not send the post-game screen:`, err));
    return;
  }
  const before = achievementsOf(room);
  let row;
  try {
    row = recordLiveGame(room);
  } catch (err) {
    // stats must never cost anybody their game — log it, and still show them
    // the post-game screen below
    console.error(`[accounts] could not record ${room.code}:`, err);
  }
  gameRecorded(room, before, row, postgameStamp(room));
}

/** each signed-in seat's achievements as they stand now */
function achievementsOf(room: Room): Map<string, Set<string>> {
  const before = new Map<string, Set<string>>();
  for (const id of room.users) {
    const a = accountById(id);
    if (a) before.set(a.id, new Set(Object.keys(a.achievements)));
  }
  return before;
}

/** each signed-in seat's standing in the room's rated format, or none when the format has no rating */
function ratingStandings(room: Room): Map<string, RatingStanding> {
  const out = new Map<string, RatingStanding>();
  const mode = ratedMode(room.mode);
  if (!mode) return out;
  for (const id of room.users) {
    const a = accountById(id);
    if (a) out.set(a.id, { rating: a.profile.rating[mode], games: a.profile.ratedGames[mode] });
  }
  return out;
}

/** Each seat's standing before the room's first record. Kept, not retaken, so a
 * game taken back and decided again still measures from before it was played. */
const ratingsBefore = new WeakMap<Room, Map<string, RatingStanding>>();
/** What the record did to each seat's rating, for this room's post-game screen
 * now and on a rejoin. */
const ratingMoves = new WeakMap<Room, [RatingMove | null, RatingMove | null]>();

/** The record is in (or failed: `row` undefined): keep its row for the
 * post-game screen and send the screen to both seats, with what this game
 * unlocked — the achievements that are new since `before` — and how it moved
 * each seat's rating. */
function gameRecorded(room: Room, before: Map<string, Set<string>>,
  row: ReturnType<typeof recordLiveGame> | undefined, asOf: PostgameStamp): void {
  if (row) {
    // CT-530: the post-game screen (now, and on every rejoin) reads this row
    // rather than replaying the game again
    keepPostgameRow(room, row.game, asOf);
    console.log(`[accounts] recorded ${room.code}: ${row.game.names.join(' vs ')}, ` +
      `${!row.game.finished ? 'unfinished' : row.game.winner === null ? 'a draw' : `${row.game.names[row.game.winner]} won`}`);
  }
  const mode = ratedMode(room.mode);
  const was = ratingsBefore.get(room);
  const after = ratingStandings(room);
  ratingMoves.set(room, room.users.map(id => {
    const b = id ? was?.get(id) : undefined, a = id ? after.get(id) : undefined;
    return mode && b && a ? ratingMove(mode, b, a) : null;
  }) as [RatingMove | null, RatingMove | null]);
  for (const seat of [0, 1] as Seat[]) {
    const unlocked: { id: string; name: string; desc: string; icon: string }[] = [];
    const account = accountById(room.users[seat]);
    if (account) {
      const had = before.get(account.id) ?? new Set<string>();
      for (const id of Object.keys(account.achievements)) {
        if (had.has(id)) continue;
        const def = ACHIEVEMENTS.find(a => a.id === id);
        unlocked.push(def ? { id, name: def.name, desc: def.desc, icon: def.icon }
          : { id, name: id, desc: '', icon: '🏅' });
      }
    }
    // BL-28: a seat nobody was signed in on is offered THIS game, once, now —
    // the owner's "make an account right after finishing playing". Issued here,
    // at the transition, and never on a rejoin (that path sends no ticket), so
    // whoever takes the chair over afterwards is offered nothing. Only when
    // the game is in the history (a recorded row) and somebody is in the seat
    // to be told.
    const signup = !account && row && !row.game.users[seat] && room.sockets[seat]
      ? issueSignupClaim(room.code, seat) : undefined;
    sendGameOver(room, seat, { row: row?.game ?? null, unlocked, account, signup });
  }
}

/**
 * The post-game screen's payload: who won, both players' numbers, and — if
 * you were logged in — what it did to your profile.
 *
 * Sent to everyone, account or not. The stats come from the same
 * summarizeGame() the record uses, so the screen and the profile can never
 * disagree about what just happened.
 */
function sendGameOver(room: Room, seat: Seat, extra: {
  row: import('./accounts.ts').RecordedGame | null;
  unlocked: { id: string; name: string; desc: string; icon: string }[];
  account: ReturnType<typeof accountById>;
  /** BL-28: this seat's sign-up ticket for this game (recordFinishedGame only) */
  signup?: { ticket: string; until: number };
}): void {
  // checked up front, not left to sendToSeat: summarizeRoom() replays the
  // whole game, which is not worth doing for an empty chair
  if (!room.sockets[seat]) return;
  // CT-530: and it replays it once per finished room, not once per rejoin or
  // per seat — about four seconds of a stalled server on a crowded board
  const row = extra.row ?? postgameRow(room, () => summarizeRoom(room));
  sendToSeat(room, seat, {
    t: 'gameover',
    seat,
    winner: row.winner ?? decidedWinner(room),
    names: room.names,
    mode: room.mode,
    // #190: a draft's trio; anything else is two sides, sent by seat — the
    // screen puts its own first. Read through stats.ts, never row.els raw.
    els: gameElements(row),
    ...((): object => { const sides = gameSides(row); return sides ? { sides } : {}; })(),
    turns: row.turns,
    seats: row.seats,
    // BL-37: how long this actually took. Sent only when there is a real
    // number — a game restored from a file written before the timer existed
    // has none, and the screen omits the line rather than claiming 0:00.
    ...(room.matchMs > 0 ? { matchMs: room.matchMs } : {}),
    rematch: [...room.rematch],
    rematchRoom: room.rematchRoom,
    // "is this game in somebody's profile" — asked of the record, not of
    // whether THIS call did the recording. A rejoin into a game recorded an
    // hour ago must not tell you it went uncounted.
    recorded: gameHistory().some(g => g.code === room.code && g.users.some(u => !!u)),
    // CR D8.5: a conceded game says how much it weighed. The weight is decided
    // HERE (the thresholds live in concession.ts), so the screen only has to
    // read a word and a turn — the room's stamp beats the row's because a
    // room nobody was signed in on has no row.
    ...((): object => {
      const c = room.concession ?? row.concession;
      return c ? { concession: { seat: c.seat, turn: c.turn, weight: concessionWeight({ concession: c }) } } : {};
    })(),
    ...(extra.unlocked.length ? { unlocked: extra.unlocked } : {}),
    // absent, not zero, on a rejoin after a restart: the move was measured at the record
    ...((): object => { const r = ratingMoves.get(room)?.[seat]; return r ? { rating: r } : {}; })(),
    ...(extra.account ? { me: privateView(extra.account, isOnline) } : {}),
    // the opponent, as a friend request would find them: both named accounts
    ...((): object => {
      const mine = extra.account ?? accountById(room.users[seat] ?? '');
      const them = accountById(room.users[other(seat)] ?? '');
      if (!mine || !them || mine.id === them.id || mine.provisional || them.provisional) return {};
      const state = friendshipWith(mine, them);
      return state === 'blocked' ? {} : { friend: { username: them.username, state } };
    })(),
    // BL-28: "sign up now and this game is your first" — this seat's alone
    ...(extra.signup ? { signup: extra.signup } : {}),
    // a single card duel names both cards — the table has shown them by now
    ...(singleCards(room) ? { single: singleCards(room)! } : {}),
    // BL-48: a game between two players can be disputed from this screen —
    // and who already has. Absent on a scenario or sandbox room's payload.
    ...(disputesRefusal(room) === null ? { disputable: true, disputed: disputedSeats(room) } : {}),
    // the game this seat can open in the replay viewer (`/api/replay` admits it once decided)
    ...(replayableBy(room, seat) ? { replay: room.code } : {}),
    // docs/22 §5.5: a match game's screen shows the match score and Continue
    // (`match.room` is where the match is now) in place of Rematch
    ...((): object => { const m = matchOfRoom(room); return m ? { match: matchSummary(m) } : {}; })(),
  });
}

/** A summary for a room we could not record (nobody logged in, or the record
 * threw) — the post-game screen still deserves real numbers. */
function summarizeRoom(room: Room): import('./accounts.ts').RecordedGame {
  const s = summarizeGame({
    code: room.code, seed: room.seed, mode: room.mode, els: room.els,
    names: room.names, actions: room.actions, winner: room.winner,
    ...(room.drawn ? { drawn: true } : {}),
    decks: room.mode === 'constructed' ? room.decks : undefined,
    // CR D8.4: without this the post-game screen would replay a scenario room on
    // the plain opening board and print numbers from a game nobody played
    scenario: room.scenario,
    // BL-43: and without this, a custom room on the standard deal
    ...(room.custom ? { custom: room.custom } : {}),
  });
  return {
    code: s.code, playedAt: s.playedAt, recordedAt: s.playedAt, mode: s.mode,
    els: s.els, finished: s.finished, winner: s.winner, turns: s.turns,
    diverged: s.skipped > 0, users: [...room.users], names: [...room.names],
    seats: s.seats,
    // CR D8.5: the stamp rides along even when nobody was signed in
    ...(room.concession ? { concession: room.concession } : {}),
    // BL-43: and the custom tag, so the post-game screen can say "not counted"
    ...(room.custom ? { custom: room.custom.rules } : {}),
    // …and the single-card tag, for the same reason
    ...(singleCards(room) ? { single: singleCards(room)! } : {}),
    // BL-46: and the "fixed" tag
    ...(room.amendments.length ? { amended: room.amendments.length } : {}),
  };
}

/**
 * docs/22 — the socket half of server/match.ts. A match transition has been
 * saved by the time any of these runs; each only tells the seats.
 */
function joinedMsgFor(room: Room, s: Seat): SeatMsg {
  const waiting = waitingInfo(room, s);
  return waiting
    ? seatMsg('joined', { room: room.code, seat: s, boot: BOOT_ID, build: servedBuild(), waiting, peers: peersOf(room), names: room.names })
    : seatMsg('joined', {
      room: room.code, seat: s, boot: BOOT_ID, build: servedBuild(), ...baseView(room, s), log: visibleLog(room, s), names: room.names,
      building: room.building[other(s)],
    });
}
setMatchHooks({
  code: () => freshRoomCode(),
  // the next game is dealt: both seats get a full 'joined', as a completed
  // constructed pair does today
  dealt: room => { settleClock(room); forEachSeat(s => sendToSeat(room, s, joinedMsgFor(room, s))); },
  lobby: room => forEachSeat(s => pushView(room, s)),
  // where the match went: to both seats of the room the game was played in
  // (the post-game screen's Continue), and of the room it moved to
  moved: (m, from, next) => {
    const msg: ServerMsg = { t: 'match', match: matchSummary(m), room: next?.code ?? null };
    const told = new Set<WebSocket>();
    for (const r of [from, next]) {
      if (!r) continue;
      for (const ws of r.sockets) if (ws && !told.has(ws)) { told.add(ws); send(ws, msg); }
    }
    // docs/25 §8: a cube match moving to its next game's room changes the event page's Play and
    // Watch links (the view reads the match's current room) — push it
    const ev = m.cube ? getCube(m.cube.event) : undefined;
    if (ev) pushCube(ev);
  },
  concede: (room, seat) => landAction(room, seat, { type: 'concede', seat }),
});
// docs/22 §2.6/§6.2 (W4): a decided match reports to the league once and
// re-folds the ratings (`ended`); a league week's close voids a league match
// waiting between games or paused
// docs/25 §8: and the cube events' `ended`, through the same ONE dispatcher
// (a second setMatchHooks({ended}) would replace the league's)
installLeagueMatchHooks([m => cubeMatchEnded(m)]);
// docs/25: an event's code is never handed to a room (one code space), and
// the controller's pushes go out through api-cube.ts's subscriber map
setCodeTakenAlso(code => cubeCodeTaken(code) || !!getTable(code));
onPregameReplaced(ws => send(ws, { t: 'kicked', msg: 'You opened this room somewhere else.' }));
setTableHooks({
  send: (ws, obj) => send(ws, obj as ServerMsg), boot: () => BOOT_ID, build: servedBuild,
  fixMoved: t => broadcastTableFix(t, 'moved'), fixInfo: (t, seat) => tableFixInfo(t, seat) ?? null,
});

/** spec 27: where a table's proposed fix stands, to every seat (the duel's broadcastFix) */
function broadcastTableFix(t: Table, how: 'proposed' | 'agreed' | 'declined' | 'cancelled' | 'expired' | 'moved' | 'applied'): void {
  t.seats.forEach((ts, seat) => { if (ts.socket) send(ts.socket, { t: 'amend', how, fix: (tableFixInfo(t, seat) ?? null) as never }); });
}

/** a table's proposals past their minute */
function sweepTableFixes(): void {
  for (const t of allTables()) if (tableProposalExpired(t)) broadcastTableFix(t, 'expired');
}
setCubeHooks({
  eventCode: () => freshRoomCode(),
  roomCode: () => { const c = freshRoomCode(); reserveRoomCode(c); return c; },
  changed: (e, only) => pushCube(e, only),
  matched: (e, user, match) => pushMatched(e, user, match),
  winRates: () => {
    try { return new Map(cardStats({ mode: 'all' }).cards.map(r => [r.card as string, r.gih])); }
    catch (err) { console.error('[cube] no win rates for the bots:', err); return new Map(); }
  },
});

/** Push the current rematch state to both seats. */
function broadcastRematch(room: Room): void {
  forEachSeat(seat => sendToSeat(room, seat, { t: 'rematch', rematch: [...room.rematch], room: room.rematchRoom }));
}

/**
 * BL-46 — tell both seats where the proposed fix stands. Not paced and not a
 * view (nothing on the board moved): the proposal, the cooldown, the clock
 * (a proposal stops both, its end starts them) and, when one just ended,
 * how — so the proposer hears a decline and both hear an expiry.
 */
function broadcastFix(room: Room, how: 'proposed' | 'declined' | 'cancelled' | 'expired' | 'moved' | 'applied'): void {
  const clock = clockSnapshot(room);
  forEachSeat(seat => sendToSeat(room, seat, {
    t: 'amend', how,
    fix: fixInfo(room, seat) ?? null,
    ...(clock ? { clock } : {}),
  }));
}

/**
 * BL-46 — carry out an ACCEPTED fix: the edit lands as an `amend` action
 * through the one door every action takes; a rewind cuts the log. Either way
 * a bug report is filed into the ordinary report journal with the proposer's
 * "what went wrong" (owner, 2026-10-16), and the room records the fix.
 */
function carryOutFix(room: Room, p: Proposal, by: Seat): void {
  // a fix on the very log the last one left continues its run; anything else
  // files the run before it and starts a new one
  const continues = fixRunContinues(room);
  if (!continues) flushFixRun(room);
  if (p.kind === 'edit') {
    const at = room.actions.length;
    landAction(room, p.seat, { type: 'amend', seat: p.seat, by, edit: p.edit! });
    // landAction refuses by throwing, and parks only what a decision blocks —
    // which a proposal never reaches (editTiming). Landed means logged.
    if (room.actions.length !== at + 1) throw new IllegalAction('the fix did not land');
    recordAmendment(room, { kind: 'edit', at, seat: p.seat, by, what: p.what, reason: p.reason,
      ...(p.takeBack ? { takeBack: true as const } : {}), when: new Date().toISOString(), edit: p.edit! });
  } else {
    const out = rewindRoom(room, p, by);
    if (!out.ok) throw new IllegalAction(out.why);
    // the rebuilt board may owe a forced step, exactly as after any action
    const forced: import('../engine/src/types.ts').EngineEvent[] = [];
    drainForced(room, forced);
    // the public line, in both logs (the edit's own engine event is its line)
    // CT-325: in the PUBLIC wording — both seats read this line, and the
    // record's names the other seat's hidden actions
    room.events.push({
      type: 'note',
      msg: `🛠 Agreed fix: ${p.pub ?? p.what} — proposed by ${room.names[p.seat]}, agreed by ${room.names[by]}.`,
      data: { amend: 'rewind', seat: p.seat, by },
    } as unknown as import('../engine/src/types.ts').EngineEvent);
    // a WHOLE fresh view, as on a join: the log lost lines, and each client
    // must drop its standing pass, its half-built formation and its queue of
    // paced updates about a board that no longer exists (`rewound`)
    forEachSeat(s => sendToSeat(room, s, seatMsg('joined', {
      room: room.code, seat: s, boot: BOOT_ID, build: servedBuild(),
      ...baseView(room, s),
      log: visibleLog(room, s),
      names: room.names, building: null, rewound: true as const,
    })));
  }
  console.log(`[fix] ${room.code}: seat ${by} agreed to seat ${p.seat}'s fix: ${p.what}`);
  broadcastFix(room, 'applied');
  noteFixRun(room, continues, p.at);
}

/**
 * The bug report every accepted fix files (owner, 2026-10-16) — the same
 * journal and row shape as the in-game 📝 Report, recognisable by `fix`.
 *
 * ONE ROW PER RUN of fixes (rooms.ts FixRun): filed when the run ends, so a
 * player stepping back three times files one report, not three. The journal
 * is append-only and a row's line index is its report id, so a row is never
 * rewritten — it waits for the run to end instead. Every fix's own words and
 * reason are in it, in order.
 */
function flushFixRun(room: Room, keepDate = false): void {
  const run = takeFixRun(room, keepDate);
  if (run) void fileFixReport(room, run);
}

async function fileFixReport(room: Pick<Room, 'code' | 'users'>, run: { from: number; at: number; fixes: Amendment[] }): Promise<void> {
  const first = run.fixes[0]!;
  // BL-76: the row's note, kind and `fix` — a run of take-backs is not a bug
  const fields = fixReportFields(run);
  const entry: IssueRow = {
    ts: new Date().toISOString(),
    room: room.code,
    ...fields,
    by: reportedBy(accountById(room.users[first.seat])),
  };
  try {
    await appendFile(ISSUES_FILE, JSON.stringify(entry) + '\n');
    console.log(`[report] ${room.code} seat ${first.seat} @action ${run.at} by ${reporterLabel(entry.by)} [${entry.fix?.takeBack ? 'take-back' : 'fix'} ×${run.fixes.length}]: ${entry.note.replace(/\s*\n\s*/g, ' ⏎ ')}`);
  } catch (err) {
    console.error(`[fix] could not file the report for ${room.code}:`, err);
  }
}

/** Push freshly-produced events + new state to both seats (per-seat redacted). */
function broadcastAfterAction(room: Room, rawEvents: import('../engine/src/types.ts').EngineEvent[]): void {
  forEachSeat(seat => sendUpdate(room, seat, rawEvents));
}

/** The log lines `seat` is currently allowed to see (the opponent's moves in
 * the open hidden segment are filtered out — they arrive with the reveal). */
function visibleLog(room: Room, seat: Seat): string[] {
  const held = new Set(room.heldEvents[seat]);
  return redactLog(room.events.filter(e => !held.has(e)), seat, room.names);
}

const peersOf = (room: Room): [boolean, boolean] => [!!room.sockets[0], !!room.sockets[1]];

// The seat decision is `seatVerdict` in rooms.ts — a value a test can read
// without a socket, beside `joinRefusal` for the same reason. It used to be a
// `pickSeat` here that granted any REQUESTED seat, occupied or not, and the
// account was resolved eighteen lines after it: on a LAN with two known
// players that was the feature ("a stale tab must never dead-end the real
// person"); on an open URL it was anyone with a four-letter code sitting down
// in a live game and reading that hand. Now the account is resolved first and
// a seat CLAIMED by another account refuses.

/** Whose pages may open a socket here. No Origin at all is allowed — the test
 * suite's raw clients and any non-browser caller send none, and the auth is a
 * token in the message body that a foreign page cannot read anyway. What this
 * refuses is a page on some OTHER site driving watch/join/queue from a
 * visitor's browser. The deploy's own origin is whatever Host the request
 * came in on, or ALGO_PUBLIC_URL when a proxy in front rewrites Host. */
function originAllowed(req: import('node:http').IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const hostOf = (u: string): string | null => { try { return new URL(u).hostname; } catch { return null; } };
  const from = hostOf(origin);
  if (from === null) return false;
  const own = hostOf(`http://${req.headers.host ?? ''}`);
  const pub = process.env['ALGO_PUBLIC_URL'] ? hostOf(process.env['ALGO_PUBLIC_URL']) : null;
  return from === own || (pub !== null && from === pub);
}

/* ⚠ maxPayload: ws defaults to 100 MiB per frame, and the first thing done
 * with a frame is JSON.parse(String(raw)). Nothing this server accepts is
 * over a few KB — a full deck list is under 4 KB — so 256 KB is generous. */
const wss = new WebSocketServer({
  server, maxPayload: 256 * 1024,
  verifyClient: (info: { req: import('node:http').IncomingMessage }) => originAllowed(info.req),
});
wss.on('error', err => console.error('[ws] server error:', err));

/* ── KEEPALIVE ───────────────────────────────────────────────────────────
 *
 * ws sends no pings of its own. Without them a laptop lid, a NAT timeout or a
 * phone changing networks leaves a half-open TCP connection that never
 * closes: `room.sockets[seat]` stays populated, so the clock keeps billing a
 * seat nobody is at (this file's own rule is that a disconnected seat is NOT
 * billed) and sweepExpiry can eventually award the game to the other player
 * on time. Every 30 s: anyone who did not answer the last ping is terminated,
 * which fires 'close' and runs the ordinary leave path. */
const KEEPALIVE_MS = 30_000;
const alive = new WeakMap<WebSocket, boolean>();
const keepalive = setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) { ws.terminate(); continue; }
    alive.set(ws, false);
    ws.ping();
  }
}, KEEPALIVE_MS);
keepalive.unref();

wss.on('connection', (ws, req) => {
  sockAddr.set(ws, addrOf(req));
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));
  // without this, one malformed frame (say, invalid UTF-8 from a mangling
  // proxy) raises an unhandled 'error' event and takes down the whole
  // process — every game, not just the offending socket. Log and let the
  // library close the connection.
  ws.on('error', err => console.warn('[ws] socket error:', err instanceof Error ? err.message : err));
  ws.on('message', raw => {
    // the tag is checked; every other field is `unknown` until its branch checks it
    const msg = parseClientMsg(String(raw));
    if ('refused' in msg) return send(ws, { t: 'error', msg: msg.refused });
    if (tableMessage(ws, msg)) return;

    /* ── BL-29: WATCH A LIVE ROOM ──────────────────────────────────────
     *
     * The owner, 2026-09-01: *"Just omniscient and live is fine for now."*
     *
     * ⚠ A WATCHER IS NEVER A SEAT, and that is the whole safety argument
     * rather than a nicety. `pickSeat` is not called, `conns` gets no entry,
     * and the action path below reads `conns` — so a watching socket has no
     * seat to act as and every game message it sends is dropped by
     * CONSTRUCTION, not by a check somebody has to remember. It is also why
     * the omniscient view (which really does bypass `viewFor`) cannot leak to
     * a player: a socket is one or the other and can never be both.
     *
     * ⚠ AND "NEVER BOTH" HAS TO BE GUARDED IN BOTH DIRECTIONS. Below, a seated
     * socket is refused a watch. The join branch does the mirror: a watching
     * socket that sits down is taken out of `room.watchers` first. Without
     * that second half the sentence above was false for a day — `{watch}`
     * then `{join}` on one connection kept every omniscient push coming to a
     * player, and test-spectate.ts §3 only ever tried the first order.
     *
     * It also never touches the clock: `clockRunning` asks about
     * `room.sockets`, which a watcher is not in, so an audience cannot start
     * or stop anybody's bank.
     */
    if (msg.t === 'watch') {
      const code = (typeof msg.room === 'string' ? msg.room : '').toUpperCase().trim();
      const addr = sockAddr.get(ws) ?? '?';
      if (limitReached(addr, CODE_MISS_BUCKET, CODE_MISS_LIMIT)) return ws.close(1008, 'too many unknown room codes');
      const room = code ? getRoom(code) : undefined;
      if (!room) {
        // ⚠ this is the guess path for the whole 4-letter code space, and it
        // answers with both players' hands on a hit. Twenty misses and the
        // socket is closed; a person mistyping a code will not get near it.
        rateLimited(addr, CODE_MISS_BUCKET, CODE_MISS_LIMIT, CODE_MISS_WINDOW_MS);
        const misses = (watchMisses.get(ws) ?? 0) + 1;
        watchMisses.set(ws, misses);
        if (misses > WATCH_MISS_LIMIT) return ws.close(1008, 'too many unknown room codes');
        return send(ws, { t: 'error', msg: closedNotice(code) ?? `No game with code ${code}. Nothing to watch yet.` });
      }
      // a socket that is already a SEAT may not also watch: it would be handed
      // the opponent's hand, which is the one thing this must never do
      if (conns.has(ws)) return send(ws, { t: 'error', msg: 'this connection is already sitting at that table' });
      // docs/22 §2.6 — NO MID-MATCH PEEKING. The omniscient view would show a
      // player the opponent's deck between games and in them, from a second
      // tab. While a Competitive match is open its rooms are watched only by a
      // SIGNED-IN account that is not one of its two players (a signed-out tab
      // could be either of them).
      const openMatch = matchStillOpen(room.match);
      const who = accountForToken(typeof msg.token === 'string' ? msg.token : undefined);
      if (openMatch) {
        if (!who || playsIn(openMatch, who.id)) {
          return send(ws, { t: 'error', msg: 'a Competitive match in progress can be watched only by a signed-in player who is not in it' });
        }
      }
      const barred = watchRefusal(room, ws, who?.id ?? null);
      if (barred) return send(ws, { t: 'error', msg: barred });
      room.watchers.add(ws);
      watching.set(ws, room);
      watcherUser.set(ws, who?.id ?? null);
      pushWatchers(room);
      // and the players are told there is an audience — see Room.watchers
      forEachSeat(seat => pushView(room, seat));
      console.log(`[ws] ${code}: a spectator joined (${room.watchers.size} watching)`);
      return;
    }
    /* ── BL-01: THE MATCHMAKING QUEUE ─────────────────────────────────
     *
     * Handled HERE, above `join`, because it is the one message a socket may
     * send while it is in no room at all. Everything below this point either
     * names a room or reads `conns`, and neither exists for somebody sitting
     * on the home screen looking for a game.
     *
     * ⚠ SIGNED OUT IS REFUSED WITH A SENTENCE, not ignored. BL-01 asks for
     * that by name, and the reason is that "nothing happened when I clicked"
     * is the failure mode a queue cannot afford: the player cannot tell it
     * from an empty queue.
     */
    if (msg.t === 'queue') {
      const account = accountForToken(typeof msg.token === 'string' ? msg.token : undefined);
      if (!account) {
        return send(ws, { t: 'error', msg: 'the queue needs an account — sign in first, so a rated game has somebody to belong to' });
      }
      const q = String(msg.q ?? '');

      if (q === 'leave') {
        const dropped = leaveQueue(ws);
        if (dropped) resolveOffer(dropped, false);
        send(ws, queueStateFor(account.id));
        return pushQueueAll();
      }

      if (q === 'accept' || q === 'decline') {
        const offer = offerFor(account.id);
        // an offer that has already lapsed is not an error worth a red box —
        // the sweep has told them, and the state push says what is true now
        if (!offer) return send(ws, queueStateFor(account.id));
        if (q === 'decline') {
          // ⚠ dequeue, NOT leaveQueue: leaveQueue also drops the socket from
          // `queueSock`, and resolveOffer would then have nobody to send the
          // "you are out" state to — the decliner's own screen would keep
          // showing the offer it had just refused. resolveOffer untracks them.
          dequeue(account.id);
          resolveOffer(offer, false);
          return;
        }
        const both = acceptOffer(offer, account.id);
        if (!both) {
          // tell BOTH: the other side's screen should say "they accepted"
          for (const e of offer.entries) pushQueue(e.userId);
          return;
        }
        return resolveOffer(offer, true);
      }

      if (q !== 'join') return send(ws, { t: 'error', msg: `unknown queue command ${q}` });

      // ⚠ Already holding an offer? Answer it rather than starting a second
      // search. `pairable()` hides a held player, so a fresh entry here would
      // be invisible until the offer resolved and would then be deleted by
      // closeOffer — a search that silently never runs.
      if (offerFor(account.id)) return send(ws, queueStateFor(account.id));

      const mode: RatedMode | null = ratedMode(
        msg.mode === 'draft' ? 'draft' : msg.mode === 'constructed' ? 'constructed' : 'shared');
      if (!mode) {
        return send(ws, { t: 'error', msg: 'the queue runs constructed and live draft — pick one of those' });
      }

      // Constructed needs a deck AT QUEUE TIME, not at join time. The room is
      // built by the server the instant both sides accept, and createMatch
      // deals immediately — there is no deck-picker lobby to fall back on, so
      // a player without a deck has to be turned away here.
      let deck: CardName[] | undefined;
      let deckId: string | undefined;
      if (mode === 'constructed') {
        const id = typeof msg.deckId === 'string' ? msg.deckId : '';
        const chosen = id ? deckForPlay(account.id, id) : null;
        if (!chosen) {
          return send(ws, { t: 'error', msg: 'pick one of your saved decks before queueing for constructed' });
        }
        deck = chosen.cards;
        deckId = chosen.id;
      }

      // One entry per ACCOUNT. A second tab replaces the first and the first
      // is told why — the same move pickSeat makes for a seat, and for the
      // same reason: the newest connection is the one the player is looking at.
      const old = queueSock.get(account.id);
      if (old && old !== ws) {
        send(old, { t: 'error', msg: 'another tab took over your place in the queue' });
        queueUser.delete(old);
      }
      const ranked = msg.ranked !== false;
      const previous = entryFor(account.id);
      // ⚠ Changing format or ranked/open RESTARTS the wait; re-sending the
      // SAME search does not. It is a new search: carrying the old `since`
      // across a change would let somebody sit three minutes in an empty
      // draft queue and then arrive in constructed with an already-unlimited
      // band, matching a stranger 400 points away who was told ±100. And
      // restarting it on an identical re-send would let a client reset its
      // own wait by reconnecting, which is the same hole from the other side.
      const since = previous && previous.mode === mode && previous.ranked === ranked
        ? previous.since : Date.now();
      /* BL-42 — a DIRECT CHALLENGE: they clicked somebody's open game rather
       * than queueing into the pool. See QueueEntry.vs.
       *
       * ⚠ IF THAT PERSON HAS ALREADY GONE, DO NOT SILENTLY BECOME A NORMAL
       * SEARCH AGAINST THEIR NAME. The player clicked one specific game; a
       * targeted entry whose target has vanished would sit for ever, and one
       * that quietly fell back into the pool would hand them a stranger while
       * their screen still said whose game they had joined. So the target is
       * checked here, the `vs` is dropped, and they are TOLD it became an
       * ordinary search. `pairable()` hides anyone mid-offer, which is why a
       * target who is being offered a game right now counts as gone. */
      let vs: string | undefined;
      const wanted = typeof msg.vs === 'string' ? msg.vs : '';
      if (wanted) {
        const target = entryFor(wanted);
        if (target && target.mode === mode && !offerFor(wanted)) {
          vs = wanted;
        } else {
          send(ws, { t: 'error', msg: target
            ? `${target.username} is already being matched — you are in the queue instead`
            : 'that game is gone — you are in the queue instead' });
        }
      }

      const entry: QueueEntry = {
        userId: account.id, username: account.username, mode, ranked,
        rating: account.profile.rating[mode],
        ...(deck ? { deck } : {}), ...(deckId ? { deckId } : {}),
        ...(vs ? { vs } : {}),
        since,
      };
      queueSock.set(account.id, ws);
      queueUser.set(ws, account.id);
      enqueue(entry);
      console.log(`[queue] ${account.username} joined ${mode} `
        + `(${entry.ranked ? 'ranked' : 'open'}${vs ? `, challenging ${vs}` : ''})`);
      emit({
        t: 'queue.join', userId: account.id, username: account.username,
        discordId: account.linked?.discord?.id ?? null,
        mode, ranked: entry.ranked, rating: entry.rating, counts: queueCounts(),
      });
      sweepQueue();
      // sweepQueue may have matched them already, in which case this push
      // carries the offer rather than a search
      send(ws, queueStateFor(account.id));
      return pushQueueAll();
    }

    /* docs/25 §9 — A CUBE EVENT'S CHANNEL. Above `join` for the queue's
     * reason: the event page's socket is in no room. It never reaches
     * `conns`, so nothing below can mistake it for a seat. */
    if (msg.t === 'cube') {
      cubeSocketMessage(ws, msg);
      return;
    }

    /* docs/26 — A SHARED DECK TABLE'S CHANNEL, room-less like the cube's: it
     * never reaches `conns`. */
    if (msg.t === 'collab') {
      collabSocketMessage(ws, msg);
      return;
    }

    if (msg.t === 'join') {
      const token = typeof msg.token === 'string' ? msg.token : undefined;
      const code = (typeof msg.room === 'string' ? msg.room : '').toUpperCase().trim();
      // CR D7.5/CT-148: the sentence itself is rooms.ts's joinRefusal(), so it is
      // a value a test can read rather than something only a real socket can
      // provoke. Nothing about the decision changed when it moved.
      // the same per-address brake as `watch`: "no such game" against "that
      // seat is taken" is otherwise an unlimited oracle for live codes
      const addr = sockAddr.get(ws) ?? '?';
      if (code && limitReached(addr, CODE_MISS_BUCKET, CODE_MISS_LIMIT)) {
        return send(ws, { t: 'error', msg: CODE_MISS_REFUSAL });
      }
      const refusal = joinRefusal(code);
      if (refusal !== null) {
        if (code) {
          console.log(`[ws] join refused: no room ${code}`);
          rateLimited(addr, CODE_MISS_BUCKET, CODE_MISS_LIMIT, CODE_MISS_WINDOW_MS);
        }
        return send(ws, { t: 'error', msg: refusal });
      }
      // a deck riding on the join (constructed): validate it up front — the
      // client sends its selected deck with every join and the server uses it
      // only where it matters (creating a constructed room / a waiting seat)
      //
      // CR D8.2: a SINGLE CARD DUEL takes a card name (`single`) instead, and the
      // server builds the thirty. Which one applies is the ROOM's call once it
      // exists — a joiner's saved deck riding along is ignored in a single
      // room, and a stray `single` is ignored in an ordinary one. Only the
      // creating join gets to say which kind of room this is.
      const existing = getRoom(code);
      const single = existing ? !!existing.single : msg.mode === 'constructed' && msg.single !== undefined;
      let deckCards: CardName[] | null = null;
      const saved = !single && typeof msg.deckId === 'string'
        ? savedDeckNow(accountForToken(token)?.id ?? null, msg.deckId) : null;
      if (single) {
        if (msg.single !== undefined) {
          const c = checkSingleCard(msg.single);
          if (c.ok) deckCards = c.cards;
          else if (!existing) return send(ws, { t: 'error', msg: `that card cannot be a deck: ${c.error}` });
        }
      } else if (saved) {
        // A SAVED DECK IS PLAYED AS IT IS NOW, never as the browser's copy of
        // it (collection.ts savedDeckNow): the join's `deck` is the list as it
        // stood when "Play this deck" was pressed, and every edit since was
        // being left out of the game (owner, 2026-11-07).
        if (saved.ok) deckCards = saved.cards;
        else {
          const why = `your deck “${saved.name}” is not playable as it is now: ${saved.error}`;
          if (msg.mode === 'constructed' && !existing) return send(ws, { t: 'error', msg: why });
          // a waiting constructed seat that would have taken it is told why it
          // got no deck; any other room (a draft, a dealt game, a match) ignores
          // the deck, as it always has
          if (existing && existing.mode === 'constructed' && roomWaiting(existing)
            && takesJoinDeck(existing, msg.pick === true)) send(ws, { t: 'error', msg: why });
        }
      } else if (msg.deck !== undefined) {
        const c = checkDeck(msg.deck);
        if (c.ok) deckCards = c.cards;
        else if (msg.mode === 'constructed' && !existing) {
          return send(ws, { t: 'error', msg: `that deck is not playable: ${c.error}` });
        }
      }
      // mode + chosen trio only apply when this join CREATES the room (the
      // creator's link carries them); an existing room keeps its own.
      const mode = msg.mode === 'draft' ? 'draft' : msg.mode === 'constructed' ? 'constructed' : 'shared';
      // docs/22 §5.1 — THE CREATING JOIN OF A COMPETITIVE MATCH. Signed in (a
      // match hangs off accounts), and a CC-legal registration: a saved deck
      // re-read from the account, or a main + side off the wire, either way
      // checked with checkMatchDeck. The match id is minted before the room so
      // room 1 is created already carrying its rules and its link.
      const ccCreate = !existing && mode === 'constructed' && !single && !!msg.cc && typeof msg.cc === 'object';
      let ccReg: import('./match-store.ts').Registered | null = null;
      let ccId: string | null = null;
      // report #356: Best of is apart from the rules set — a match may be Casual
      const ccCasual = ccCreate && (msg.cc as { casual?: unknown }).casual === true;
      if (ccCreate) {
        const who = accountForToken(token);
        if (!who) return send(ws, { t: 'error', msg: 'a Competitive match needs an account — sign in (or play as a guest) first' });
        const reg = registrationFor(who.id, msg.deckId, msg.deck, msg.side);
        if ('error' in reg) return send(ws, { t: 'error', msg: reg.error });
        ccReg = reg;
        ccId = reserveMatchId();
        deckCards = reg.main;
      }
      if (mode === 'constructed' && !existing && !deckCards) {
        return send(ws, { t: 'error', msg: single
          ? 'a single card duel needs a card — pick one on the home screen first'
          : 'a constructed game needs a deck — pick one on the home screen first' });
      }
      // BL-26: and the clock setting, which rides the join exactly as `mode`
      // and `els` do — and, exactly as they do, ONLY when this join creates the
      // room. joinableRoom ignores it for an existing room, which is what stops
      // the second player re-specifying their opponent's bank.
      const room = joinableRoom(code, mode,
        Array.isArray(msg.els) ? (msg.els as import('../engine/src/types.ts').Element[]) : undefined,
        deckCards ?? undefined,
        // docs/22 §6.1: a match's bank is the creator's Clock choice (owner,
        // 2026-11-03: "it's up to the players if they want to override that"),
        // and with none on the link the owner's default, 45 minutes each for
        // the whole match. Only ever a CREATING join: a league match room
        // exists before anybody joins it, so it keeps its fixed default.
        ccId ? (msg.clock !== undefined ? sanitizeClock(msg.clock) : MATCH_CLOCK_MS.constructed) : sanitizeClock(msg.clock), single,
        ccId ? { rules: matchRules({ casual: ccCasual }), match: { id: ccId, game: 1 } }
          // report #356: a draft's creating link may ask for the Competitive rules
          : mode === 'draft' && !existing && msg.rules === 'competitive' ? { rules: { sequential: true } } : undefined);
      // only reachable if the reservation expired between the check above and
      // here; treated exactly like a typo
      if (!room) return send(ws, { t: 'error', msg: `No game with code ${code}. Start a new game to create one.` });
      if (ccId && room.match?.id === ccId && !matchOfRoom(room)) {
        const bestOf = (msg.cc as { bestOf?: unknown }).bestOf === 1 ? 1 : 3;
        startMatch(room, ccId, bestOf, Date.now(), ccCasual);
        console.log(`[match] ${ccId}: new ${ccCasual ? 'Casual' : 'Competitive'} Best of ${bestOf} in ${room.code}`);
      }
      // ⚠ the other half of the watcher/seat fence — see the ⚠ on `watch`.
      // A socket that was watching (this room or any other) stops the moment
      // it takes a seat, BEFORE the seat exists, so no push in between can
      // hand a player the unredacted board.
      const wasWatching = watching.get(ws);
      if (wasWatching) {
        wasWatching.watchers.delete(ws);
        watching.delete(ws);
        forEachSeat(s => pushView(wasWatching, s));
        console.log(`[ws] ${wasWatching.code}: a spectator sat down (${wasWatching.watchers.size} watching)`);
      }
      // accounts: the join carries the browser's session token. Resolved
      // BEFORE the seat is picked, because the seat decision needs to know
      // who is asking — see seatVerdict.
      const account = accountForToken(token);
      const picked = seatVerdict(room, typeof msg.seat === 'number' ? msg.seat : undefined, account?.id ?? null);
      if ('refuse' in picked) return send(ws, { t: 'error', msg: picked.refuse });
      const seat = picked.seat;
      // BL-18: …and this seat's own "nothing may act for me", which — unlike
      // `mode`, `els` and `clock` above — applies on EVERY join and not only
      // the creating one. It is not a property of the room being made, it is
      // this player's setting arriving with them, and re-asserting it here is
      // what makes it survive a reconnect, a seat takeover and a restart
      // without anything being persisted.
      setFullControl(room, seat, msg.on === true);
      // …while a standing pass is dropped on every join: the client's resetUi
      // drops its own arm when this join is answered, so the server's copy
      // would be an arm nobody is keeping
      setPassAll(room, seat, null);
      // report #323: …and so are its auto-pass toggle and yields, which the
      // client sends again on its first paint after the join (NET.autoPass)
      setAutoPass(room, seat, null);
      // CT-182: …and the report dialog's hold, which the client re-asserts on
      // a join made while its dialog is open (a reconnect under the form)
      setReportHold(room, seat, msg.hold === true);
      // …and a playback: a join is answered with the live board, not frames
      setWatchHold(room, seat, null);
      // a re-join on the SAME connection (waiting room: "here is my deck now")
      // must not kick itself
      if (picked.kicked && picked.kicked !== ws) {
        send(picked.kicked, {
          t: 'kicked', msg: `another connection took over seat ${seat} — this tab is done (close it, or rejoin)`,
        });
        picked.kicked.close();
        console.log(`[ws] ${code}: seat ${seat} taken over by a new connection`);
      }
      // A logged-in player's ACCOUNT NAME wins over the typed name box — the
      // name is what the stats get filed under, so it must be the one thing
      // it cannot disagree with.
      const typed = typeof msg.name === 'string' ? msg.name.trim().slice(0, 24) : '';
      const name = account ? account.username : typed;
      if (name && name !== room.names[seat]) renameSeat(room, seat, name);
      // Only ever BIND here, never clear: seatVerdict has already refused a
      // signed-out joiner a claimed seat, so a null account at this point
      // means an unclaimed seat, and writing null over a claim is exactly
      // the "hijack erases the victim's stats" bug this replaced.
      if (account) setSeatUser(room, seat, account.id);
      room.sockets[seat] = ws;
      const at = seatAddrs.get(room) ?? [null, null];
      at[seat] = addr;
      seatAddrs.set(room, at);
      dropBarredWatchers(room);
      // BL-01: you are at a table now, so you are not looking for one. The
      // ordinary matched client navigates (which closes its queue socket);
      // this covers the odd case of a client that queues and then joins a
      // room over the SAME socket without closing it.
      const staleQueue = leaveQueue(ws);
      if (staleQueue) resolveOffer(staleQueue, false);
      const previous = conns.get(ws);
      if (previous?.userId) markOnline(previous.userId, -1);   // re-join on the same socket
      if (account) markOnline(account.id, 1);
      conns.set(ws, { room, seat, userId: account?.id ?? null });
      // constructed lobby: register this seat's deck; when it completes the
      // pair the real game is dealt and BOTH seats get a fresh 'joined'
      // Which SAVED deck this is, when the player brought one out of their
      // collection. Re-read server-side from the account rather than trusted
      // off the wire: the id is what a deck's win/loss record is folded on,
      // and a client that could name any id could credit any deck.
      // CR D8.2e: thirty copies of one card is nobody's saved deck
      const claimed = typeof msg.deckId === 'string' && !room.single ? msg.deckId : null;
      const owned = deckForPlay(account?.id ?? null, claimed);
      // only the creating join and the waiting room's own pick register a deck
      // (rooms.ts takesJoinDeck, CT-542): a friend arriving lands in the room.
      // A single card duel's card IS a pick: the client sends one only from
      // the room's own Play button (ui/main.ts sendJoin, `singleArmed`).
      const isPick = msg.pick === true || (!!room.single && msg.single !== undefined);
      let gameJustStarted = roomWaiting(room) && deckCards && takesJoinDeck(room, isPick, !existing)
        ? setRoomDeck(room, seat, deckCards, owned ? owned.id : null) : false;
      // docs/22 §5.1: a CC match's game 1 takes a REGISTRATION (main + side),
      // never the bare deck above (takesJoinDeck is false in every match room);
      // games 2-3 take nothing off a join at all — they deal from the match.
      // CT-518: a registration is the creating join or the waiting room's own
      // "Play this deck" (`pick`). Every other join carries whatever deck the
      // browser last selected — a code typed on the home page sends the
      // Constructed deck — and a CC-legal one would deal game 1 unchosen.
      if (room.match && account) {
        const m = matchOfRoom(room);
        const brings = msg.pick === true && (msg.deckId !== undefined || msg.deck !== undefined);
        if (m && room.match.game === 1 && roomWaiting(room) && m.phase === 'game' && (ccReg || brings)) {
          const reg = ccReg ?? registrationFor(account.id, msg.deckId, msg.deck, msg.side);
          if ('error' in reg) send(ws, { t: 'error', msg: reg.error });
          else {
            const r = registerSeat(room, seat, account.id, account.username, reg);
            if (!r.ok) send(ws, { t: 'error', msg: r.why });
            else gameJustStarted = r.dealt;
          }
        }
      }
      settleClock(room);   // a connected seat with pending work goes on the clock
      // CT-179: a lobby or a view, decided once (waitingInfo is undefined iff
      // the game is dealt) and built by seatMsg, which refuses anything else
      const joinedMsg = (s: Seat): SeatMsg => {
        const waiting = waitingInfo(room, s);
        return waiting
          ? seatMsg('joined', {
            room: code, seat: s, boot: BOOT_ID, build: servedBuild(),
            waiting, peers: peersOf(room), names: room.names,
          })
          : seatMsg('joined', {
            room: code, seat: s, boot: BOOT_ID, build: servedBuild(),
            ...baseView(room, s),
            log: visibleLog(room, s),
            names: room.names,
            // a reconnect mid-declaration picks the opponent's half-built
            // formation straight back up instead of waiting for their next move
            building: room.building[other(s)],
          });
      };
      send(ws, joinedMsg(seat));
      // the account payload rides along so a reconnecting client does not
      // need a second round trip to know who it is
      if (account) send(ws, { t: 'me', me: privateView(account, isOnline) });
      // rejoining a game that is already over: the post-game screen is the
      // screen for that room now, so send it rather than a dead board
      // (CT-533: unless its record is still being summarized in the worker —
      // it goes out to this seat when the record lands)
      if (!roomWaiting(room) && gameDecided(room) && !recordPending.has(room)) {
        sendGameOver(room, seat, { row: null, unlocked: [], account });
      }
      // let the other seat know a peer arrived (fresh view refreshes presence;
      // on game start they need the full reset, i.e. their own 'joined')
      const otherSeat = other(seat);
      if (room.sockets[otherSeat]) {
        if (gameJustStarted) sendToSeat(room, otherSeat, joinedMsg(otherSeat));
        else pushView(room, otherSeat);
      }
      console.log(`[ws] ${code}: seat ${seat} joined${roomWaiting(room) ? ' (waiting for decks)' : gameJustStarted ? ' (constructed game started)' : ''}`);
      // docs/22 §5.2: the sideboarding window opens once both seats are in
      if (room.match) matchSeatJoined(room);
      // CR D8.4: a scenario room may open with the table already waiting on seat
      // 1 (a scenario whose prologue ends on the opponent's window). Without
      // this the owner would join a board that never moves — which docs/14 §4
      // says reads as a hung game, and a hung game reads as a bug.
      if (room.scenario && !roomWaiting(room)) {
        const wasKey = room.segKey;
        const botEvents: import('../engine/src/types.ts').EngineEvent[] = [];
        scriptedOpponent(room, botEvents);
        if (botEvents.length) {
          if (segmentKey(room.state) !== wasKey) openSegment(room);
          forEachSeat(s => sendUpdate(room, s, botEvents));
        }
      }
      return;
    }

    /* ── docs/22 §5 — A COMPETITIVE MATCH BETWEEN GAMES ─────────────────
     *
     *   {t:'cc', op:'config', main, side}   this seat's next configuration
     *   {t:'cc', op:'ready', ready, initiative?}   the loser's Ready carries the choice
     *   {t:'cc', op:'pause' | 'unpause' | 'resume'}
     *   {t:'concedeMatch'}                  in a game or between (one function)
     *
     * Refusals come back as {t:'error'}; every accepted op pushes both seats
     * a fresh waiting payload (match.ts hooks.lobby). */
    if (msg.t === 'cc') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const out = matchOp(conn.room, conn.seat, String(msg.op ?? ''), msg as unknown as Record<string, unknown>);
      if (!out.ok) return send(ws, { t: 'error', msg: out.why });
      return;
    }
    if (msg.t === 'concedeMatch') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const out = concedeMatch(conn.room, conn.seat);
      if (!out.ok) return send(ws, { t: 'error', msg: out.why });
      return;
    }

    // ── post-game: another one? ──
    if (msg.t === 'rematch') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const room = conn.room;
      // already moved: a late clicker follows their opponent rather than
      // starting a second, empty rematch
      if (room.rematchRoom) {
        return send(ws, { t: 'rematch', rematch: [...room.rematch], room: room.rematchRoom });
      }
      if (!gameDecided(room)) {
        return send(ws, { t: 'error', msg: 'the game is not over yet' });
      }
      // docs/22 §5.5: in a match, Continue follows the match; a rematch is a
      // NEW match, made from the lobby — createRematch would build a casual room
      if (room.match) return send(ws, { t: 'error', msg: 'a Competitive match goes on with Continue — start a new match from the lobby for a rematch' });
      room.rematch[conn.seat] = msg.want !== false;
      if (room.rematch[0] && room.rematch[1]) {
        // createRematch registers the room outright, so there is nothing to
        // reserve — a reservation is only for codes a join has yet to claim
        const next = createRematch(room, freshRoomCode());
        console.log(`[ws] ${room.code}: rematch → ${next.code} (${next.mode})`);
      }
      broadcastRematch(room);
      return;
    }

    // ── BL-48: post-game, "this result is wrong" ──
    // A seat only: a spectator's socket has no entry in `conns`, so it is
    // refused by construction (dispute.ts asks rooms.ts disputeRefusal for
    // the rest — over, a game between two players, once per seat).
    if (msg.t === 'dispute') {
      const conn = conns.get(ws);
      const room = conn?.room ?? watching.get(ws) ?? null;
      if (!room) return send(ws, { t: 'disputeerr', msg: 'only a player in this game can dispute it' });
      void fileDispute(room, conn?.room === room ? conn.seat : null, msg.note).then(r => {
        if (!r.ok) return send(ws, { t: 'disputeerr', msg: r.error });
        forEachSeat(s => sendToSeat(room, s, { t: 'dispute', disputed: r.disputed }));
      }).catch(err => {
        console.error(`[dispute] ${room.code}:`, err);
        send(ws, { t: 'disputeerr', msg: 'the dispute could not be filed' });
      });
      return;
    }

    // ── the draft lobby: choosing the trio, before there is a game ──
    if (msg.t === 'lobby') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const room = conn.room;
      const lobby = roomLobby(room);
      if (!lobby) return send(ws, { t: 'error', msg: 'this room is past choosing its elements' });

      if (msg.method !== undefined) setLobbyMethod(room, msg.method);
      else if (msg.lock === false) unlockLobby(room, conn.seat as 0 | 1);
      else setLobbySubmission(room, conn.seat as 0 | 1, msg.submission, msg.lock !== false);

      // both locked in: decide, deal, and tell them how it went
      const result = resolveLobby(room, trioHistoryFor(room));
      if (result) {
        // the working goes into the game log, where both players can read it
        // after the fact — a trio nobody can audit is a trio somebody
        // suspects, and this one is decided by a seeded draw they cannot see
        room.events.push({
          type: 'info',
          msg: `Trio: ${result.els.join(' + ')} — ${result.how}. ${result.detail.join(' ')}`,
          data: { els: result.els },
        } as unknown as import('../engine/src/types.ts').EngineEvent);
        settleClock(room);
        console.log(`[ws] ${room.code}: trio ${result.els.join('+')} (${lobby.method})`);
        forEachSeat(s => sendToSeat(room, s, seatMsg('joined', {
          room: room.code, seat: s, boot: BOOT_ID, build: servedBuild(),
          ...baseView(room, s),
          log: visibleLog(room, s),
          names: room.names, building: null,
          trio: { els: result.els, how: result.how, detail: result.detail },
        })));
        return;
      }
      forEachSeat(s => pushView(room, s));
      return;
    }

    if (msg.t === 'action') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const action = msg.action as Action | undefined;
      if (roomWaiting(conn.room)) return send(ws, { t: 'error', msg: 'the game has not started — waiting for both decks' });
      if (!action || typeof action !== 'object') return send(ws, { t: 'error', msg: 'no action' });
      if (action.seat !== conn.seat) {
        return send(ws, { t: 'error', msg: `you are seat ${conn.seat}, not seat ${action.seat}` });
      }
      // BL-46 — ⚠ THE GATE. An agreed fix is built by the server's accept path
      // and nowhere else; the engine accepts a logged one on every replay, so
      // nothing below this line could tell a forged one from a real one. A
      // client proposes with { t: 'amend' } and the other seat must agree.
      // server/test/486 is the negative test.
      if ((action as { type?: unknown }).type === 'amend') {
        return send(ws, { t: 'error', msg: 'a fix is proposed, and lands only when your opponent agrees' });
      }
      // The standing pass: the backstop already passed THIS window for the
      // seat, and this is the client's own answer to it arriving late (its view
      // was still paced behind the server's). Landing it would pass whatever
      // window the game has reached since, which the client has not seen and
      // may have wanted. Dropped without a word: the client's queued updates
      // already carry the backstop's pass, and its latch lifts on the next one.
      if (action.type === 'passPriority' && passAllStale(conn.room, conn.seat, msg.at)) {
        console.log(`[ws] ${conn.room.code}: seat ${conn.seat}'s pass for ${String(msg.at)} was already sent for it`);
        return;
      }
      try {
        landAction(conn.room, conn.seat, action);
      } catch (err) {
        if (err instanceof IllegalAction) send(ws, { t: 'error', msg: err.message });
        else { console.error('[ws] apply error:', err); send(ws, { t: 'error', msg: 'internal error' }); }
      }
      return;
    }

    // The formation a seat is building, relayed to the other seat as they
    // build it (rooms.ts Room.building). Not an action: it never touches the
    // engine, never enters the log, and is dropped the moment a real action
    // lands. Sizes are capped so a rogue client cannot use it as a firehose.
    if (msg.t === 'building') {
      const conn = conns.get(ws);
      if (!conn || roomWaiting(conn.room)) return;
      const raw = msg;
      const ids = (v: unknown, max: number): number[] => (Array.isArray(v) ? v : [])
        .filter((n): n is number => Number.isInteger(n)).slice(0, max);
      const cols = (Array.isArray(raw.cols) ? raw.cols : []).slice(0, 12).map(c => ids(c, 2));
      // CR 606.4a: the left side-blocks, nearest column 1 first — only when any
      const left = (Array.isArray(raw.left) ? raw.left : []).slice(0, 12).map(c => ids(c, 2));
      const built = { cols, send: ids(raw.send, 12), ...(left.some(c => c.length) ? { left } : {}) };
      const empty = !built.cols.some(c => c.length) && !built.send.length && !built.left;
      conn.room.building[conn.seat] = empty ? null : built;
      sendToSeat(conn.room, other(conn.seat), { t: 'building', seat: conn.seat, ...(empty ? { cols: [], send: [] } : built) });
      return;
    }

    /*
     * BL-18 — "nothing may act for me", from the browser that owns the
     * preference. Modelled on `building` directly above: per-seat, soft, never
     * an action, never logged, never persisted. The client re-asserts it on
     * every join (ui/main.ts sendJoin), so a reconnect, a seat takeover or a
     * server restart re-establishes it without anything being saved.
     *
     * It does NOT ride the join the way `clock` does. BL-26's bank is a
     * property of the room, chosen once and binding on both seats, which is
     * why a later join may not re-specify it; this is one seat's own setting,
     * changeable mid-game, binding on nobody else. Same wire, opposite shape.
     *
     * A change is ACKNOWLEDGED with a fresh view rather than silently: turning
     * it on mid-game can leave a forced step un-drained that the previous
     * push already advanced past, and the seat has to be shown the window it
     * has just taken responsibility for.
     */
    if (msg.t === 'fullcontrol') {
      const conn = conns.get(ws);
      if (!conn) return;
      if (!setFullControl(conn.room, conn.seat, msg.on === true)) return;
      if (roomWaiting(conn.room)) return;
      if (msg.on === true) {
        // this seat only: the other player's board has not changed, and
        // telling them would leak a preference that is nobody's business but
        // this one's. The push is not decoration — turning it ON can leave a
        // forced step un-drained, and the seat has to be shown the window it
        // has just taken responsibility for.
        pushView(conn.room, conn.seat);
        return;
      }
      // ⚠ AND TURNING IT OFF HAS TO RESUME THE DRAIN. Otherwise a player who
      // switches back mid-game is left sitting at a window they have just said
      // they do not want to answer, and the board never moves again on its own
      // — a stuck game produced by switching a preference OFF, which is the
      // worst shape this feature could take. Both seats see it, because a
      // forced step that lands is ordinary public game news.
      const resumed: import('../engine/src/types.ts').EngineEvent[] = [];
      drainForced(conn.room, resumed);
      broadcastAfterAction(conn.room, resumed);
      return;
    }

    /*
     * THE STANDING PASS (owner, 2026-09-28: "When a player is 'Pass all'ed,
     * their timer should never go down"). The browser's Pass all / Pass
     * through stack arm, sent when it is armed and again whenever it comes
     * off. Shaped like `fullcontrol` directly above: per-seat, soft, never an
     * action, never logged, never persisted.
     *
     * While it holds, the seat's clock stops in every window the arm is
     * answering (rooms.ts clockRunning / settlePassAll), and `sweepPassAll`
     * passes for it if its own pass has not arrived in PASS_ALL_BACKSTOP_MS.
     *
     * Answered with the clock snapshot alone, to both seats: the seat's clock
     * has just stopped (or started), and a display extrapolating the old
     * `running` would tick a stopped clock down until the next update — the
     * very thing the note asks never to see. Not a view: nothing on the board
     * moved, and a view would jump the client's pacing queue.
     */
    if (msg.t === 'passall') {
      const conn = conns.get(ws);
      if (!conn || roomWaiting(conn.room)) return;
      const arm = sanitizePassAll(msg as unknown as Record<string, unknown>);
      if (!setPassAll(conn.room, conn.seat, arm)) return;
      const clock = clockSnapshot(conn.room);   // settles: bills up to now, re-judges
      if (clock) forEachSeat(s => sendToSeat(conn.room, s, { t: 'clock', clock }));
      return;
    }

    /*
     * Report #323 — the auto-pass toggle and the yields, from the browser
     * that owns them. Shaped like `passall` directly above, and for the same
     * reason: a window the client is going to answer by itself (its own
     * `autoPassPlan`) is not the seat's time, so the server has to know which
     * windows those are. Answered with the clock alone, to both seats.
     */
    if (msg.t === 'autopass') {
      const conn = conns.get(ws);
      if (!conn || roomWaiting(conn.room)) return;
      if (!setAutoPass(conn.room, conn.seat, sanitizeAutoPass(msg as unknown as Record<string, unknown>))) return;
      const clock = clockSnapshot(conn.room);   // settles: bills up to now, re-judges
      if (clock) forEachSeat(s => sendToSeat(conn.room, s, { t: 'clock', clock }));
      return;
    }

    /*
     * CT-182 — the 📝 Report dialog is open (or has closed) on this seat's
     * screen. Owner, 2026-09-30: a standing auto-pass HOLDS while it is open.
     * The arm is kept; `settlePassAll` stops stamping its window, so the
     * backstop does not pass and the seat's clock runs (rooms.ts
     * `Room.reportHold` says why). Shaped like `passall`: soft, never an
     * action, never logged — nothing here can reach a replay — and answered
     * with the clock alone, because a clock has just started (or stopped).
     */
    if (msg.t === 'reporthold') {
      const conn = conns.get(ws);
      if (!conn || roomWaiting(conn.room)) return;
      if (!setReportHold(conn.room, conn.seat, msg.on === true)) return;
      const clock = clockSnapshot(conn.room);   // settles: re-judges the arm, restamps on release
      if (clock) forEachSeat(s => sendToSeat(conn.room, s, { t: 'clock', clock }));
      return;
    }

    /*
     * 2026-10-03 — this seat's playback has finished (or been skipped): it is
     * looking at the live board again, so it is back on the clock (rooms.ts
     * `Room.watchHold`). Soft, like `reporthold`, and answered the same way.
     */
    if (msg.t === 'playbackdone') {
      const conn = conns.get(ws);
      if (!conn || roomWaiting(conn.room)) return;
      if (!setWatchHold(conn.room, conn.seat, null)) return;
      const clock = clockSnapshot(conn.room);   // settles: the seat is billed again from now
      if (clock) forEachSeat(s => sendToSeat(conn.room, s, { t: 'clock', clock }));
      return;
    }

    if (msg.t === 'undo') {
      // single-step undo (docs/07 §15): only during the solo phases, and only
      // when the most recent action in the whole log is yours — anything the
      // opponent has acted on top of stays put.
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'error', msg: 'join a room first' });
      const room = conn.room;
      if (roomWaiting(room)) return send(ws, { t: 'error', msg: 'the game has not started — nothing to undo' });
      // THE WHOLE DECISION lives in rooms.ts (undoForSeat), not here. It is
      // the piece ledger #37 and then #76 were both about, and a decision
      // that only exists inside a WebSocket message handler can only be
      // tested by playing a whole game over a socket — which is why #37's
      // guards pinned the segment machinery and never the take-back itself.
      const hadProposal = !!room.proposal;
      const outcome = undoForSeat(room, conn.seat);
      if (hadProposal && !room.proposal) broadcastFix(room, 'moved');
      if (!outcome.ok) return send(ws, { t: 'error', msg: outcome.why });
      // Playtest VEAV: "I was able to see in the deployment recap that 'Rashi
      // undid an action.' No need to show that to the other person, it's just
      // confusing, since you can't see what they undid." It is not a move —
      // it is the ABSENCE of one, and the log already shows the absence. So
      // the note is `privateTo` the seat that pressed the button: it never
      // enters the opponent's log, held or revealed (view.ts visibleToSeat).
      // It still goes on room.events so the actor's own full-log replace below
      // (and any later resync) keeps it.
      // CR D4.6 (owner, docs/22 §8 answer 2): in a CC game there is no hidden
      // step — the opponent watched the move and watches the take-back — so
      // the line is everybody's there
      const note = {
        type: 'note', msg: `${room.names[conn.seat]} undid their last action.`,
        data: room.state.sequential ? {} : { privateTo: conn.seat },
      } as unknown as import('../engine/src/types.ts').EngineEvent;
      room.events.push(note);
      forEachSeat(s => sendToSeat(room, s, seatMsg('update', {
        ...baseView(room, s),
        log: visibleLog(room, s),   // full log replace: lines were removed
      })));
      return;
    }

    /*
     * BL-46 — AGREED FIXES ("Beta: propose a fix"). Owner, 2026-10-16:
     * "Assuming both players agree, it doesn't change anything in the game.
     * it'll only be used to solve broken engine/game issues."
     *
     *   options   what a rewind could go back to now, and whether an edit can
     *             be proposed now (the dialog greys out what cannot)
     *   propose   { edit } or { rewind }, with the required `reason`
     *   accept / decline   the OTHER seat's answer; cancel   the proposer's
     *
     * A refusal comes back as `amenderr`, not `error`: the client's error path
     * releases its action latch and paints the prompt bar, and the fix dialog
     * is where a fix refusal has to be read.
     *
     * Soft until accepted, like a rematch offer: nothing reaches the log but
     * the accepted edit (an `amend` action) or the accepted rewind (a cut).
     */
    if (msg.t === 'amend') {
      const conn = conns.get(ws);
      if (!conn) return send(ws, { t: 'amenderr', msg: 'join a room first' });
      const room = conn.room;
      const m = msg as unknown as { op?: unknown; id?: unknown; edit?: unknown; rewind?: unknown; reason?: unknown; takeBack?: unknown };
      if (m.op === 'options') {
        const no = fixesRefusal(room);
        return send(ws, {
          t: 'amendopts',
          ...(no !== null ? { why: no } : { rewinds: rewindOptions(room, conn.seat), editWhy: editTiming(room) }),
        });
      }
      if (m.op === 'propose') {
        const out = proposeFix(room, conn.seat, { edit: m.edit, rewind: m.rewind, reason: m.reason, takeBack: m.takeBack });
        if (!out.ok) return send(ws, { t: 'amenderr', msg: out.why });
        console.log(`[fix] ${room.code}: seat ${conn.seat} proposes: ${room.proposal!.what}`);
        broadcastFix(room, 'proposed');
        return;
      }
      if (m.op === 'accept' || m.op === 'decline' || m.op === 'cancel') {
        const out = answerFix(room, conn.seat, m.op, m.id);
        if (!out.ok) { broadcastFix(room, 'moved'); return send(ws, { t: 'amenderr', msg: out.why }); }
        if (m.op !== 'accept') {
          broadcastFix(room, m.op === 'decline' ? 'declined' : 'cancelled');
          return;
        }
        try {
          carryOutFix(room, out.proposal, conn.seat);
        } catch (err) {
          if (err instanceof IllegalAction) {
            broadcastFix(room, 'moved');
            return send(ws, { t: 'amenderr', msg: `the fix could not be applied: ${err.message}` });
          }
          console.error('[fix] apply error:', err);
          return send(ws, { t: 'amenderr', msg: 'internal error' });
        }
        return;
      }
      return send(ws, { t: 'amenderr', msg: 'unknown fix message' });
    }

    // a table's own message from a socket at no table: nothing to do
    if (msg.t === 'table') return;

    // parseClientMsg refused every other tag, so this is unreachable
    const unhandled: never = msg;
    return unhandled;
  });

  ws.on('close', () => {
    tableSocketClosed(ws);
    const pgLeft = leavePregame(ws);
    if (pgLeft) pushPregame(pgLeft);
    // BL-29: a watcher leaving is not a seat leaving — no clock settles, no
    // presence changes, and the seats are told only so the audience count on
    // their screen stops being wrong.
    const watched = watching.get(ws);
    if (watched) {
      watching.delete(ws);
      watched.watchers.delete(ws);
      forEachSeat(seat => pushView(watched, seat));
      console.log(`[ws] ${watched.code}: a spectator left (${watched.watchers.size} watching)`);
    }
    /* BL-01 — "leaving the page or disconnecting removes you from the queue —
     * no ghost entries pairing with nobody". ⚠ It falls out of the TRANSPORT
     * rather than out of a rule somebody has to remember to apply at each of
     * the ways a player can go away: there is exactly one way a socket ends,
     * and this is it. A player held by an offer counts as declining, so the
     * other side is released rather than left watching a countdown for
     * somebody who has closed the tab. */
    cubeSocketClosed(ws);
    collabSocketClosed(ws);
    const wasQueued = queueUser.has(ws);
    const droppedOffer = leaveQueue(ws);
    if (droppedOffer) resolveOffer(droppedOffer, false);
    else if (wasQueued) pushQueueAll();

    const conn = conns.get(ws);
    if (!conn) return;
    if (conn.userId) markOnline(conn.userId, -1);
    if (conn.room.sockets[conn.seat] === ws) {
      conn.room.sockets[conn.seat] = null;
      setPassAll(conn.room, conn.seat, null);   // and nothing passes for an empty chair
      setAutoPass(conn.room, conn.seat, null);  // …by any route (report #323)
      setReportHold(conn.room, conn.seat, false);   // …or holds for one (CT-182)
      setWatchHold(conn.room, conn.seat, null);     // …or watches a playback in one
      // BL-46: nobody is left to answer (or to be answered) — and the clocks
      // a proposal stopped must not stay stopped for an empty chair
      if (dropProposal(conn.room)) broadcastFix(conn.room, 'moved');
      settleClock(conn.room);   // a disconnected seat is not billed
    }
    const otherSeat = other(conn.seat);
    if (conn.room.sockets[otherSeat]) pushView(conn.room, otherSeat);
    console.log(`[ws] ${conn.room.code}: seat ${conn.seat} left`);
  });
});

/* ── BL-27: THE SWEEP, and the trap it exists for ─────────────────────────
 *
 * NOTHING POLLS. `settleClock()` runs when something HAPPENS — an action, an
 * undo, a join, a leave — which means the exact situation this feature exists
 * for, both players stopped acting, is the one where it never runs and never
 * notices the zero. A clock that only ticks when somebody moves cannot catch
 * somebody who has stopped moving. So expiry needs something of its own.
 *
 * WHY A SWEEP RATHER THAN A PER-ROOM TIMER. A timer armed for the exact
 * moment a bank hits zero is more precise and much worse: it has to be
 * re-armed by every one of the seven sites that can change who is on the
 * clock, and a site that forgets is a game that never ends — the same silent
 * failure this entry is about, reintroduced one layer along. A sweep asks the
 * question from outside and cannot be forgotten.
 *
 * WHY IT COSTS NOTHING. `expiredSeat()`'s cheap gate is two subtractions
 * against the CACHED running set, so a room where nobody's clock is running —
 * every finished game, every empty room, every clockless room, every room with
 * a player disconnected — is skipped without touching the engine. Only a room
 * whose bank has actually reached zero pays for a settle.
 *
 * ⚠ `unref()`. This must never be the reason the process stays alive: a server
 * with nothing else to do should still be able to exit, and an interval is
 * exactly the thing that quietly stops that. The test suite spawns and kills
 * this server thirty times a run and would hang on every one.
 *
 * The three "must not fire" cases are all inside `expiredSeat` rather than
 * here — a clockless room (BL-26), a FROZEN one (CT-160: it refuses every
 * move, so losing for not moving would be absurd) and an already-decided one.
 * Stating them here as well would be a second copy of the rule.
 */
const EXPIRY_TICK_MS = 1000;
function sweepExpiry(): void {
  for (const room of allRooms()) {
    const out = expireOnTime(room);
    if (out === null) continue;
    // Both seats see it: the ⏱ LOG LINE, the stopped clocks, and an empty
    // legal list (legalInRoom refuses a game decided outside the state).
    // ⚠ `out.events`, not `pushView` — a view refresh with an empty event list
    // leaves both players staring at a stopped board and an unchanged log,
    // which is precisely the silent ending this entry exists to abolish. The
    // first draft did that; test-clock caught it.
    forEachSeat(s => sendUpdate(room, s, out.events));
    // …and then the ordinary end-of-game path, exactly as a concede takes.
    // The room's `winner` is already stamped, so the fold, the post-game
    // screen and the history row all see a decided game with no idea that the
    // clock rather than the board decided it.
    recordFinishedGame(room);
  }
}
/* ── BL-01: THE QUEUE TICK ────────────────────────────────────────────────
 *
 * Hung on the SAME interval as the expiry sweep, and for the arguments the
 * comment above already makes. A queue needs a heartbeat for two things that
 * happen when nobody clicks anything — the search band widening past the next
 * step, and an unanswered offer running out — and both want roughly the second
 * this interval already ticks at. A second timer would be a second thing to
 * remember to `unref()`.
 *
 * It is cheap in the empty case, which is the case it will be in nearly all
 * the time: `pairable()` over an empty Map, and a `filter` over no offers.
 */
function sweepQueue(): void {
  const now = Date.now();
  // (a) offers nobody answered. Whoever DID accept goes back in the queue with
  //     their original wait — see queue.ts `survivors`.
  for (const offer of expiredOffers(now)) resolveOffer(offer, false);
  // (b) new pairs
  for (const pair of pairUp(pairable(), now)) {
    makeOffer(pair, now);
    for (const e of pair) pushQueue(e.userId);
    console.log(`[queue] offered ${pair[0].username} vs ${pair[1].username} (${pair[0].mode})`);
    emit({
      t: 'queue.offer', mode: pair[0].mode,
      players: pair.map(e => ({ userId: e.userId, username: e.username, rating: e.rating })),
    });
  }
}

/**
 * An offer is over: either both sides accepted (build the room and push them
 * into it) or it fell through (return whoever accepted to the queue).
 *
 * ⚠ THE ROOM IS BUILT BEFORE EITHER CLIENT IS TOLD ANYTHING, exactly as the
 * rematch does. A client that was sent "go to CODE" and then found no room —
 * because the build threw between the two — would be stranded on a join
 * refusal with no way back to the queue.
 */
function resolveOffer(offer: Offer, settled: boolean): void {
  if (!settled) {
    const back = closeOffer(offer, false);
    const returning = new Set(back.map(e => e.userId));
    for (const e of offer.entries) {
      if (returning.has(e.userId)) {
        pushQueue(e.userId);
      } else {
        // dropped: their socket may still be open (they declined) or gone
        // (they closed the tab). Tell the one that is there — and tell it
        // BEFORE untracking, or the push has nowhere to go and the decliner
        // is left looking at the offer they just refused.
        const ws = queueSock.get(e.userId);
        if (ws) { send(ws, queueStateFor(e.userId)); queueUser.delete(ws); queueSock.delete(e.userId); }
      }
    }
    console.log(`[queue] offer lapsed; ${back.length} back in line`);
    emit({
      t: 'queue.lapse', mode: offer.entries[0].mode,
      backInLine: back.map(e => e.userId),
      dropped: offer.entries.filter(e => !back.some(b => b.userId === e.userId))
        .map(e => e.userId),
    });
    return pushQueueAll();
  }
  const [a, b] = offer.entries;
  // Which of them takes seat 0 is a coin flip. Anything derivable — longer
  // wait, higher rating, alphabetical — would hand somebody a systematic
  // side, and initiative is not symmetric in this game.
  const [shuffledA, shuffledB] = Math.random() < 0.5 ? [a, b] : [b, a];
  // …and each brings its saved deck as it is NOW, not as it was when they
  // queued: an edit made while searching is in the game (owner, 2026-11-07;
  // collection.ts savedDeckNow). A deck edited into an illegal one keeps the
  // list it queued with, which was checked then — an offer is no moment to
  // refuse a game both players just accepted.
  const current = (e: QueueEntry): QueueEntry => {
    const now = e.deckId ? deckForPlay(e.userId, e.deckId) : null;
    return now ? { ...e, deck: now.cards } : e;
  };
  const [first, second] = [current(shuffledA), current(shuffledB)];
  let room: Room;
  try {
    const code = freshRoomCode();
    reserveRoomCode(code);
    room = createMatch(first, second, first.mode, code);
  } catch (err) {
    console.error('[queue] could not build the match room:', err);
    // Put them back rather than dropping them: the failure was ours.
    closeOffer(offer, false);
    for (const e of offer.entries) {
      enqueue(e);
      const ws = queueSock.get(e.userId);
      if (ws) send(ws, { t: 'error', msg: 'could not start that game — still searching' });
      pushQueue(e.userId);
    }
    return pushQueueAll();
  }
  closeOffer(offer, true);
  for (const [i, e] of [first, second].entries()) {
    const ws = queueSock.get(e.userId);
    queueSock.delete(e.userId);
    if (ws) {
      queueUser.delete(ws);
      send(ws, { t: 'queue', matched: { room: room.code, seat: i, mode: room.mode } });
    }
  }
  console.log(`[queue] ${room.code}: ${first.username} vs ${second.username} (${room.mode}, rated)`);
  emit({
    t: 'queue.match', room: room.code, mode: room.mode,
    seats: [first, second].map((e, i) => ({
      userId: e.userId, username: e.username, seat: i, rating: e.rating,
    })),
  });
  pushQueueAll();
}

/* ── FINISHED ROOMS ARE FORGOTTEN ────────────────────────────────────────
 *
 * Nothing ever removed a room from the map: every game since boot stayed
 * resident and was walked by the sweep above once a second. A decided room
 * with nobody connected — no seat, no audience — is dropped an hour after
 * the sweep first sees it that way. The file is the record and stays, and the
 * replay viewer reads it; the post-game screen and a rematch both happen well
 * inside the hour. restoreRooms leaves out a game already past it. */
const finishedSeen = new Map<string, number>();
function sweepFinished(): void {
  const now = Date.now();
  for (const room of allRooms()) {
    const idle = gameDecided(room) && !room.sockets[0] && !room.sockets[1] && !room.watchers.size;
    if (!idle) { finishedSeen.delete(room.code); continue; }
    const first = finishedSeen.get(room.code);
    if (first === undefined) { finishedSeen.set(room.code, now); continue; }
    if (now - first < FORGET_AFTER_MS) continue;
    finishedSeen.delete(room.code);
    dropRoom(room.code);
    console.log(`[rooms] ${room.code}: finished and idle for an hour — forgotten (file kept)`);
  }
}

/* ── IDLE ROOMS CLOSE (2026-10-04) ───────────────────────────────────────
 *
 * The unfinished counterpart of sweepFinished, and the rule is the owner's:
 * see rooms.ts `sweepIdleRooms` for what closes, when, and why a closed game
 * has no result. This only runs it and tidies the two lists here that hold
 * room codes. */
function sweepIdle(): void {
  for (const code of sweepIdleRooms(Date.now())) {
    // a closed sandbox has already lost its file; the cap must not later
    // "evict" a new room that has since been given the same code
    const i = sandboxCodes.indexOf(code);
    if (i >= 0) sandboxCodes.splice(i, 1);
    console.log(`[rooms] ${code}: nobody here and no move in its window — closed (no result)`);
  }
}

/* ── THE STANDING PASS'S BACKSTOP ─────────────────────────────────────────
 *
 * While a seat's Pass all is answering a window its clock is stopped
 * (rooms.ts clockRunning), so a client that never sends the pass — a tab gone
 * to sleep, a pacing queue that never drains — would hold the table forever
 * with no clock to end it. So the server sends the pass itself once the seat
 * has sat in the same window for PASS_ALL_BACKSTOP_MS.
 *
 * It is the SAME pass the client would have sent: `passAllDue` re-judges the
 * arm with the client's own release list before trusting the stamp, and
 * `landAction` is the path a socket's action takes, so it is logged, broadcast
 * and replayed exactly like one. The saved game cannot tell the difference,
 * which is the point — a replay is a function of the action log alone.
 *
 * On the expiry sweep's one-second tick, for the reasons that sweep gives: a
 * window is passed between 2s and 3s after it opened, the armed seat is not
 * billed for any of it, and its opponent has no legal action in a priority
 * window, so neither clock runs while it waits.
 */
function sweepPassAll(): void {
  const now = Date.now();
  for (const room of allRooms()) {
    const seat = passAllDue(room, now);
    if (seat === null) continue;
    const at = room.state.actionCount;
    const why = room.passAll[seat] ? 'Pass all' : 'auto-pass';   // before the pass can release it
    try {
      landAction(room, seat, { type: 'passPriority', seat });
      notePassAllCovered(room, seat, at);
      console.log(`[ws] ${room.code}: passed for seat ${seat} at ${at} (${why}, no answer in time)`);
    } catch (err) {
      // not retried every second: drop the arm, and the seat is billed again
      setPassAll(room, seat, null);
      setAutoPass(room, seat, null);
      settleClock(room);
      console.error(`[ws] ${room.code}: the Pass-all backstop could not pass for seat ${seat}:`, err);
    }
  }
}

/** A playback hold whose client never said it was done lapses at its deadline
 * (rooms.ts `Room.watchHold`) — but only a settle notices, and nothing else
 * may happen at that moment, so the sweep settles and tells both seats. */
function sweepWatchHold(): void {
  const now = Date.now();
  for (const room of allRooms()) {
    if (!watchHoldExpired(room, now)) continue;
    const clock = clockSnapshot(room);   // settles, which lapses the hold
    if (clock) forEachSeat(s => sendToSeat(room, s, { t: 'clock', clock }));
  }
}

/**
 * The room a league match is played in: the one already open for it, or a new
 * one (docs/20-league.md §5). Built lazily, on the first Play, so there is no
 * reservation to expire and nothing dealt before anybody turns up. A room that
 * was decided, closed for idling, or forgotten is not reused — the match
 * would have its result already if it had been decided, so a new room is the
 * right answer to every other case.
 */
function openLeagueRoom(req: {
  existing: string | null;
  a: { userId: string; username: string };
  b: { userId: string; username: string };
  season: string; match: string; rated: boolean; mode: LeagueFormat; elements: LeagueElements;
}): { code: string; users: [string | null, string | null]; match?: string } {
  // docs/22 §6.2: a Competitive season's match is a CC MATCH — Play opens its
  // current room (league-match.ts), and the league remembers the match id
  if (req.mode === 'competitive') {
    return openLeagueMatch(req, () => { const c = freshRoomCode(); reserveRoomCode(c); return c; });
  }
  const old = req.existing ? getRoom(req.existing) : undefined;
  if (old && old.league?.match === req.match && !old.closed && old.winner === null && !gameDecided(old)) {
    return { code: old.code, users: [...old.users] };
  }
  // which of them takes seat 0 is a coin flip, as in the queue
  const [first, second] = Math.random() < 0.5 ? [req.a, req.b] : [req.b, req.a];
  const code = freshRoomCode();
  reserveRoomCode(code);
  const room = createLeagueRoom(first, second, code, { season: req.season, match: req.match }, req.rated, roomModeOf(req.mode), req.elements);
  console.log(`[league] ${room.code}: ${first.username} vs ${second.username} for ${req.match} (${req.mode})${req.rated ? ' (rated)' : ''}`);
  return { code: room.code, users: [...room.users] };
}

/* The league's calendar: an automatic season opens sign-ups, pairs a week,
 * closes a week and awards its honours at the boundaries it was given. Checked
 * every half minute — a boundary is a Monday midnight, and nobody is waiting
 * on the second. league-store.ts tick() does nothing on most calls. */
const LEAGUE_TICK_MS = 30_000;
let leagueTickAt = 0;
function sweepLeague(): void {
  const now = Date.now();
  if (now - leagueTickAt < LEAGUE_TICK_MS) return;
  leagueTickAt = now;
  try { leagueTick(now); } catch (err) { console.error('[league] tick failed:', err); }
}

/** BL-46: a proposed fix lapses after FIX_PROPOSAL_MS (owner, 2026-10-16),
 * and the clocks it stopped run again */
function sweepFixes(): void {
  const now = Date.now();
  for (const room of allRooms()) {
    if (proposalExpired(room)) broadcastFix(room, 'expired');
    // a run of fixes nobody has moved after in a while is filed anyway
    if (room.fixRun && !room.proposal && now - room.fixRun.last > FIX_RUN_IDLE_MS) flushFixRun(room);
  }
}
/* Weekly challenges: freeze each week that has closed (winner and top ten)
 * into var/challenges/weeks.json. Checked every half minute like the
 * league — a week closes on a Sunday morning and nobody is waiting on the
 * second. Catches up on every week missed while the server was down, and does
 * nothing on almost every call (challenge-store.ts sweepChallenges). */
const CHALLENGE_TICK_MS = 30_000;
let challengeTickAt = 0;
function sweepChallengeWeeks(): void {
  const t = Date.now();
  if (t - challengeTickAt < CHALLENGE_TICK_MS) return;
  challengeTickAt = t;
  try { sweepChallenges(challengeNow()); } catch (err) { console.error('[challenges] sweep failed:', err); }
}
/** docs/22 §2.5: the match sweep — open and lock sideboarding windows, void
 * what lapsed. After sweepIdle, so a game room closed this tick voids its match. */
function sweepCc(): void {
  try { sweepMatches(Date.now()); } catch (err) { console.error('[match] sweep failed:', err); }
}
/** docs/25: the cube events — scheduled starts, the pick clocks and the bots,
 * break ends, exhibition pairing. After sweepCc, so a match it voided this
 * tick has already returned its pairing. */
function sweepCube(): void {
  try { sweepCubes(Date.now()); } catch (err) { console.error('[cube] sweep failed:', err); }
}
const expiryTimer = setInterval(() => { sweepExpiry(); sweepPassAll(); sweepWatchHold(); sweepFixes(); sweepQueue(); sweepFinished(); sweepIdle(); sweepCc(); sweepCube(); sweepLeague(); sweepChallengeWeeks(); sweepTables(); sweepPregames(); sweepRoomPools(); tickTables(); sweepTableFixes(); }, EXPIRY_TICK_MS);
expiryTimer.unref();

// The stores that are the only copy of what they hold load first, and one that
// is present but unreadable stops the boot before anything below can write
// over it (store-file.ts). The league is read lazily otherwise; read it here.
try {
  loadAccounts();
  loadLeague();
} catch (err) {
  if (!(err instanceof StoreLoadError)) throw err;
  console.error(`[boot] ${err.message}`);
  process.exit(1);
}
// docs/22 §2.5 — boot order: the match store, then the rooms, then the
// reconcile (a game decided just before a crash moves its match on; what
// lapsed while the server was down is voided)
loadMatches();
// docs/25: the cube events after the matches (their reconcile reads match records)
loadCubes();
restoreRooms();
{ const n = restoreTables(); if (n) console.log(`[table] restored ${n} table(s)`); }
reconcileMatches();
reconcileCubes();
// CT-197: the sandbox cap counts the sandboxes a restart brought back, oldest
// first, so the next one opened evicts the oldest of them rather than none
sandboxCodes.push(...sandboxCodesByAge());
// BL-46: a run of agreed fixes the last process did not get to file
// (CT-196: filing it is not a move, so the file keeps its date)
for (const room of allRooms()) if (room.fixRun) flushFixRun(room, true);
// CT-335: …and the runs in files too old (or closed) to be restored at all
for (const stray of takeStaleFixRuns()) void fileFixReport(stray, stray);
// Every saved game becomes a match-history row and feeds the players' stats,
// finished or not — most of ours end when somebody has to go, and those games
// still happened. Cheap after the first pass: a game whose file has not been
// written since we last read it is skipped (history.ts).
{
  const t0 = Date.now();
  const report = syncGamesDir(GAMES_DIR);
  if (report.added || report.updated) {
    console.log(`[accounts] history sync: ${report.added} new, ${report.updated} updated ` +
      `(${Date.now() - t0}ms)`);
  }
  // BL-37: what a game actually costs, over the games that measured it. Logged
  // at startup because that is where the operator already looks and because
  // the number's whole purpose is choosing a bank — see `matchLengths` for why
  // `n` and the median are printed rather than the mean alone.
  const len = matchLengths(gameHistory());
  if (len.n) {
    const m = (x: number): string => `${Math.round(x / 60_000)}m`;
    console.log(`[accounts] match length over ${len.n} timed game${len.n === 1 ? '' : 's'}: `
      + `median ${m(len.median)}, mean ${m(len.mean)}, longest ${m(len.longest)}`);
  }
  // the card stats' default fold, warmed off the request path: the first
  // cold one replays every game that has no recorded card log
  setImmediate(() => {
    const t1 = Date.now();
    try {
      const r = cardStats({ mode: 'all' });
      console.log(`[cardstats] ${r.games} games folded (${JSON.stringify(r.sources)}) in ${Date.now() - t1}ms`);
    } catch (err) { console.error('[cardstats] could not fold:', err); }
  });
}
/* CT-85 (see test-clock.ts): print the port we ACTUALLY bound, not the one we asked for.
 *
 * The two are the same for `PORT=9000` and for the default, and different for
 * exactly one caller that matters: `PORT=0`, where the OS picks. That is how
 * the test suite now starts a server — bind :0, read the number back out of
 * this line — because the old way (a helper bound :0, read the number, CLOSED
 * the socket, and handed the bare number to a child that re-bound it) left a
 * window in which anything else on the box could take the port. With fifteen
 * agents running suites at once that window is not theoretical.
 *
 * So: if you change this line, keep a decimal port immediately after
 * `localhost:`. test-util.ts's spawnServer() parses it, and every server test
 * boots through that. */
/* ⚠ THE PROCESS STAYS UP. Every room is already durable on disk (rooms.ts
 * persists on each action), so the right answer to an unexpected throw is a
 * log line, not an exit that drops every socket and replays every game on
 * the way back. These are the backstop behind handleRequest's catch and the
 * message-shape check — not a licence to leave throws in the handlers. */
process.on('unhandledRejection', (err: unknown) => {
  console.error('[fatal?] unhandled rejection, staying up:', err instanceof Error ? err.stack ?? err.message : err);
});
process.on('uncaughtException', (err: Error) => {
  console.error('[fatal?] uncaught exception, staying up:', err.stack ?? err.message);
});

// HOST: behind the reverse proxy on the deploy box this is 127.0.0.1, so the
// plaintext port is not reachable from outside at all (the firewall is the
// second layer). Unset binds everything, which is what dev and the tests want.
server.listen(PORT, process.env['HOST'] || undefined, () => {
  const addr = server.address();
  const bound = typeof addr === 'object' && addr ? addr.port : PORT;
  console.log(`Algomancy server on http://localhost:${bound}  (open it, or /?ws=1&room=CODE&seat=0)`);
});
