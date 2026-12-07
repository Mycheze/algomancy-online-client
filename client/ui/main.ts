/* THE BROWSER CLIENT — the whole board, over the pure engine (docs/04 §7).
 *
 * Full re-render after every authoritative state; pending decisions render as
 * highlights or a prompt. Every game mutation goes through `act()`, which
 * SENDS and never applies: the server is authoritative, always, and there is
 * exactly one kind of backend (`NetBackend`) behind everything drawn here.
 *
 * This header used to read "Hotseat UI … Both hands are visible: this is the
 * M1 test rig, not the product", which stayed true of the file for a year
 * after it stopped being true of the client. The hotseat mode it described was
 * removed on 2026-09-23; the both-seats view it needed survives only in
 * `test/ui-driver.ts`, for CR D2.1. */
import {
  createGame, decisionBlocks, legalActions, withHoldPriority, ALL_ELEMENTS,
} from '../engine/src/apply.ts';
import { getCard } from '../engine/src/cards/dsl.ts';
import type { XPreviewRow } from '../engine/src/cards/dsl.ts';
import { afterRemoval, counterSplitView, fillSplit, splitChoice, stepSplit, type SplitDraft } from './countersplit.ts';
import {
  actionNeedsMenu, activatableUnits, activationBadge, activationNeedsConfirm,
  assignSplitStep, assignSplitStepper, assignSplitSubmit, autoHasteDone,
  blockPlanIssue, boardMenuEntries, cacheBlockReason, cardClasses, castableTokens, handBlockLine, handBlockReason,
  counterAmountIndex, counterPickValue, counterStepper,
  counterStepperCount,
  dismissSeenCard, dismissSeenHand,
  erasedPileView, growCardLedger, handOfferBadge, handOffers,
  linkCardNames, modHostCount, modHostPhrase,
  modHosts, modStrips, nameBarIcon, numberEntry, declineButtonClass, suppressionBand, suppressionNote, numberEntrySubmit, onlyKnownNames, optionPingId, packBadgeLine,
  isReplacementDefault, partitionOptions, planOffer, playableCachedIndexes, playableCachedNames, restoreSeenHand,
  seenHandView,
  scrollHidesHoverTip, spellAugmentNote,
  stackAbilityRows, stackItemX, stackItemModes, stepNumberEntry,
  prismiteClickPlan, resourceMenuElements,
  stackXHint, stackXMark, takeAutoPass, tokenLossNotice, tokensCreatedBy, transformFaces, unitClickOptions,
  waitingNote, watchCast,
} from './inspect.ts';
import type {
  AutoPassPlan, Badge, CacheBlock, CastWatch, FormationRole, ModHosts, ModStripSource,
  NumberDecisionLike, PassMode,
  SeenHandDismissals, UnitClickOption,
} from './inspect.ts';
import {
  armSnapshot, attackFrom, attackToBlock, autoPassDecision, blockVerdict, canJoinFormation, counterPool, counterShapes,
  counterUnplaced,
  formationCandidates, passEndsBattlePhase, ridableTokens, sendableRest, sendableTokens, shouldAskRide,
  shouldAskCounter, shouldAskSend, splitCounterattack,
} from './battle.ts';
import type * as bat from './battle.ts';
import { passLabel } from './nextstep.ts';
import { judgeHistory, type JudgeTurn } from './judgehistory.ts';
import { placementWarnings, placeWarnHtml } from './placewarn.ts';
import {
  buildOfPlan, clearBuild, dropIntoRow, forwardRow, halfRows, hasBuild, leftCols, leftReach, moveInBuild, openLeft,
  planOfBuild, pruneBackOnly, publishCols, rekeyBuild, rowsOf,
  swapInBuild, takeOutOfBuild,
} from './formation.ts';
import { formationSlotOffer } from './fslot.ts';
import { boardIndex, imposedCost, isBoard, optionSubjects, pickVerbs } from './boardpick.ts';
import { earlierNote, earlierUnits } from './earlier.ts';
import type { Subject } from './boardpick.ts';
import { EFFECT_ART_TOP, effectFace, lostTargetsForRow, roleSentence, stackBadges, type EffectFace } from './effectface.ts';
import { doesLine, lastKnown, noteTable, tableMemory } from './doesline.ts';
import { glimpseHeadline, glimpseNotice, revealRecords, revealView } from './reveal.ts';
import { dismissNotice, installRevealsLayer, isRevealsOpen, loadReveals, noticeReveal, openReveals, recordReveals, revealCount } from './reveallog.ts';
import { barNoticeHtml, COST_TOAST_HEAD, costToasts, foldNotices, type BarNotice } from './toast.ts';
import { liveChip, liveLines, printsX } from './livecount.ts';
import type { SpotTarget } from './fslot.ts';
import { entityTextBox, iconizeText, modsUnnamedBy, predictionOf, printedTextBox, textBoxFor, txtIcon, attrReminders} from './cardtext.ts';
import type { AttrOrigin, CardTextBox, LineOrigin, StatBreakdown } from './cardtext.ts';
import { census, diffCensus, HIDDEN_CARD, nameKeys } from './motion.ts';
import { glossaryHits, GLOSSARY } from './glossary.ts';
import {
  focusRulesSearch, helpBoxHtml, installRulesOverlay, jumpToSection, setCrAt, setHelpTab,
} from './rules.ts';
import { crAfterPaint, handleCrButton, onCrChange } from './crreader.ts';
import { mdToHtml } from './markdown.ts';
import { installHelpLayer, openHelp } from './helplayer.ts';
import { alertTab, installTabAlert } from './tabalert.ts';
// #124: THE search, not a second one. The card browser and the deck drawer run
// this same parser over these same rows — see the note above bigCardMenuHtml.
import { search as runSearch } from './cardsearch.ts';
import { rowFor } from './cardindex.ts';
import type { CardRow } from './cardindex.ts';
import { resourceRow, resourceSummary } from './resources.ts';
import { resSumAfterPaint, resSumAt, resSumNotePointer, resSumOff, resSumRow } from './ressum.ts';
import { lifeHistory, lifeTipHtml } from './lifelog.ts';
import { countsTipHtml, tipAfterPaint, tipAt, tipClick, tipNotePointer, tipOff, tipTarget, tipToggle } from './infotip.ts';
import type { ResourceView } from './resources.ts';
import type { GlossEntry } from './glossary.ts';
import type { Census, Slot } from './motion.ts';
import {
  ALL_OF, captureFrame, clarityOn, clearArrows, flashLife, holdDeferred, initAnim, motionOn, playMotion, pulseKeys,
  repaintArrows, setBaseArrows, setHoverArrows, setMotionOn,
} from './anim.ts';
import type { ArrowSpec } from './anim.ts';
import { syncPhaseSlide } from './phaseslide.ts';
import { armsIdle, audibleLife, diffSfx, lifeChanges, sfxSnap } from './sfx.ts';
import type { SfxSnap } from './sfx.ts';
import {
  beatCensus, combatStages, deferredKeys, dueBeats, flashBatches, heldLines, nextBeatWake, nextFlashWake,
  flushBeats, flushFlashes, heldLife, pendingFlashes, shownLife,
  pruneFlashes, queueBeats, queueFlashes, rowCaption, rowState, stackCaption, stackRows, STAGGER_MS,
} from './flash.ts';
import type { Beat, Flash, StackCaption } from './flash.ts';
import { emptyPace, holdable, pace, paceBehind, paceDue, paceFlush, paceGo, paceHeld, paceSequence, paceStopped, paceToStop, paceWake, PACE_MS, PACE_SAME_SOURCE_MS, playbackGapsOf, playbackStopsOf, sameSourceTop } from './pace.ts';
import type { PaceQueue } from './pace.ts';
import { undoAvailable } from './undo.ts';
// Report [142]: may the long-hover box survive the paint that just happened? The rule
// is a module for the same reason CR D6.17's is (test/199 §0) — the driver cannot
// see a tooltip, so the decision has to be reachable without one.
import { hoverSurvivesPaint } from './hover.ts';
import {
  armIdle, disarmIdle, playCue, primeAudio, setSoundOn, soundOn,
} from './audio.ts';
import { E } from '../engine/src/engine.ts';
import { fitBoard, focusRegion, ringBoard } from './layout.ts';
import { freeSpot, type Rect } from './freespot.ts';
import { railClearance } from './railclear.ts';
import { waitingFlights, type Parked } from './beatflight.ts';
import {
  menuBeside, setZoomDecorator, zoomAfterPaint, zoomAt, zoomCheck, zoomHeld, zoomHold, zoomNotePointer, zoomOff,
  zoomPeeking, zoomRect,
} from './zoom.ts';
import type {
  Action, ActivateVia, CachedCard, CardName, Decision, DecisionOption, EngineEvent, Entity, EntityId, EventType,
  GameState, Phase, ResourceKind, Seat, StackItem, TargetRef,
} from '../engine/src/types.ts';
import * as tbl from './table.ts';
import { battleBarHtml, markZoomOwner, MOMENT_MS, noteBattle, ownerAttrs } from './battleclarity.ts';
import * as acct from './account.ts';
import { disputeAnswered, installReport, isReportOpen, openDispute, openReport, reportJustSent } from './report.ts';
import { inboxListOpen, inboxUnread, installInbox, inviteOnArrival, onShareFriends, shareFriends } from './inbox.ts';
import * as amend from './amend.ts';
import { installTouch, peekEnd, tapRead, touchSeen } from './touch.ts';
import { installPressZoom } from './presszoom.ts';
import { dragActive, installDrag, type DragPlan } from './drag.ts';
// BL-38 — the match replay viewer: a saved game driven through the same
// socket seam Learn to Play uses, plus its own transport bar beside #app
import { ReplayServer } from './replayserver.ts';
import { installReplayBar, openReplay, replayActive, type ReplayMeta } from './replaybar.ts';
// the rules question board: a staged position, walked by the replay viewer
import { questionById, questionUrl, stageQuestion } from './questions.ts';
/** true on a rules question's board (`?question=`), whose NetBackend room is
 *  this name — a staged board nobody is playing */
const QUESTION_ROOM = 'QUESTION';
const asQuestion = (): boolean => replayActive() && NET?.room === QUESTION_ROOM;
import { FakeSocket } from './fakesocket.ts';
import * as Wire from '../shared/protocol.ts';
import { installBuildCheck, servedBuild } from './build.ts';
import type { Building, ClientMsg, PlaybackFrame } from '../shared/protocol.ts';
import { Harness } from '../engine/src/harness.ts';
import * as dk from './decks.ts';
import * as cb from './cards.ts';
import * as meta from './meta.ts';
import * as lg from './league.ts';
// the Comprehensive Rules review page (?crreview), and its layer beside #app
import * as crr from './crreview.ts';
// the admin's "Design (Storybook)" button: a ticket, then /storybook/ in a new window
import { openStorybook } from './storybook-link.ts';
import { installCrLayer } from './crlayer.ts';
import * as lob from './lobby.ts';
// the home's Custom rules (pages/home.ts handles their buttons since BL-63);
// still imported here, where it always was, so it is evaluated when it was
import './customrulespanel.ts';
import * as sc from './singlecard.ts';
import * as pg from './postgame.ts';
// docs/22 — a Competitive match: the home card, the waiting room, the between screen
import * as mt from './match.ts';
import * as ps from './pickset.ts';
import * as rp from './ride-picker.ts';
import * as mm from './queue.ts';
import { installLegal } from './legal.ts';
import * as tt from './tabletop.ts';
import * as co from './collab.ts';
// CR D8.4 — the scenario tester's runner strip (docs/14 §3/§5). It draws nothing
// unless a SERVER push says this room was dealt with a scenario, so nothing a
// client can set makes it appear over a real game.
import * as scn from './scenario.ts';
import * as learn from './learn.ts';
// docs/21 — the weekly challenge: its page, and the run (a SoloServer like learn's)
import * as chal from './challenge.ts';
import * as cube from './cube.ts';   // docs/25: cube draft events
import * as chrun from './challengerun.ts';
import { DUMMY_DECK, challengeDeal, type ChallengeDef } from '../engine/src/challenge.ts';
import { closeLesson, installLessonLayer, lessonTick } from './lessonlayer.ts';
import { installLearnMenu, openLearnMenu } from './learnmenu.ts';
import { gameLessons } from './lessons.ts';
// BL-06 — test mode's controls. A self-installing panel: it paints outside
// #app, injects its own styles and claims its own clicks, and it draws nothing
// unless the SERVER-pushed state says this room was dealt as a sandbox. Two
// lines here on purpose — the import, and the installSandbox() call at the
// very bottom of this file.
import { installSandbox } from './sandbox.ts';
import * as roomChange from './roomchange.ts';
import { chooseDeck, chosenDeck, clickOrTap, copyText, elIcon as elIconOf, esc, shareBar } from './util.ts';
import { expectOrder, moveCard, reconcile } from './handorder.ts';
import type { HandOrder } from './handorder.ts';
import { resGoKey, tapActsAtOnce, tapGoHtml, tapGoKeyOf, tapGoLabel, tapGoLive, tokenGoKey, zoomGoHtml, type TapGo } from './tapgo.ts';

import { artUrl, ICON_BASE } from './assets.ts';
// the non-game pages (docs/23 § Target structure: pageView() + pure pageHtml()).
// Imported LAST on purpose: they import only modules imported above, so every
// one of those has already been evaluated and the boot order is unchanged.
import * as admin from './pages/admin.ts';
import * as jr from './pages/judgereview.ts';
// the card editor (docs/card-editor.md §2); it sits on top of the card browser that opens it
import * as ce from './cardeditor.ts';
import { caretIn, type CaretSnap } from './pages/caret.ts';
import './pages/clockpick.ts';   // boot order, as before BL-63 (pages/home.ts uses it now)
import { CONNECTING, connectingHtml, kickedHtml } from './pages/connecting.ts';
import { seatBadgeHtml, seatBadgeTipHtml, type SeatBadge } from './pages/profile.ts';
import { icon } from './components/icon.ts';
import { statusMessage } from './components/status.ts';
import './pages/deckpicker.ts';   // boot order, as before BL-63 (pages/home.ts uses it now)
import { handleHomeButton, homePick, paintHome, type HomeButtonHost } from './pages/home.ts';
import { paintWaiting } from './pages/waiting.ts';
import { paintQueue } from './pages/queue.ts';
import { frameChromeView, keepArt, setChromeSource } from './pages/frame.ts';
import { revealHtml } from './pages/lobby.ts';
import { postGameHtml, postGameView } from './pages/postgame.ts';
import { handleRoomButton as roomButton, isRoom, paintRoom, roomClickedAway } from './room.ts';
import { closeRoomStage, paintRoomStage, roomRefused, roomSuggested } from './roomdraft.ts';
const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

/** chess-clock snapshot the server attaches to every state broadcast (#6);
 * absent on an older server → the topbar clocks simply stay hidden.
 * rx = local Date.now() at receipt (fallback anchor when clocks are skewed). */
interface ClockSnap {
  ms: [number, number]; running: [boolean, boolean]; at: number;
  /** BL-26: the room's own bank, in ms. The warning threshold is derived from
   * it (see `clockWarnAt`), so a short game warns proportionally rather than
   * at some constant that would fire before it started. A room with the clock
   * OFF sends no snapshot at all, so there is no "0" case to handle here. */
  start: number;
}
let clockSnap: (ClockSnap & { rx: number }) | null = null;

/** How NetBackend opens its connection. A WebSocket to the server, except in
 * Learn to Play (CR D8.1), where the "server" is ui/solo.ts running in the page
 * and this is swapped for its socket-shaped stand-in before the backend is built. */
let openSocket: (url: string) => WebSocket = url => new WebSocket(url);

/** minimal backend contract the UI renders against — a NetBackend, or the
 * empty placeholder that stands in before a game exists (see `NO_GAME`) */
interface Backend { state: GameState; log: string[]; do(a: Action): void; }

/** the wire (shared/protocol.ts), with the payloads this page reads named */
type Waiting = { have: [boolean, boolean]; trio?: lob.TrioLobby; custom?: lob.CustomRulesInfo; single?: true; league?: true; drawn?: { mine: string; theirs: string }; match?: mt.MatchLobbyInfo };
type ServerMsg = Wire.ServerMsg<{
  me: acct.Me; gameOver: pg.GameOver; waiting: Waiting; clock: ClockSnap; scenario: scn.ScenarioInfo;
  custom: lob.CustomRulesInfo; badge: SeatBadge; fix: amend.FixInfo; rewind: amend.RewindOption;
  match: mt.MatchSummary; trio: lob.TrioReveal; queue: mm.QueueState;
}> & { clock?: ClockSnap };   // a clock may ride any message, and is read off all of them
type GameUpdate = Extract<ServerMsg, { t: 'update'; view: GameState }>;
/** an update as CR D5.4's pacing queue holds it (ui/pace.ts), or a playback
 * frame made from one. The fields below never ride the wire. */
type QueuedUpdate = Omit<GameUpdate, 'peers'> & {
  playback?: Playback;
  /** the update a server-sent playback ends on: applying it is what puts this
   * seat back on the clock — not the first ordinary update applied, which may
   * be an older one the playback let out ahead of itself */
  endsPlayback?: true;
  /** the LAST message of any playback, a "watch again" included: while it is
   * still queued the playback is still running, and an arrival waits behind it */
  playbackTail?: true;
};

/** Remote backend: sends intents over WS, renders from server-pushed redacted views.
 * The server is authoritative — do() never mutates local state; a server 'update'
 * (or 'joined') message replaces state/log/legal and re-renders. */
class NetBackend implements Backend {
  state: GameState = null as unknown as GameState;
  log: string[] = [];
  /** EventType per log line, index-aligned with `log` (log styling). Lines
   * that arrived as a bare full-log resync have no type and stay unstyled. */
  logTypes: (EventType | undefined)[] = [];
  seat: Seat = 0;
  room: string;
  legal: Action[] = [];
  peers: [boolean, boolean] = [false, false];
  joined = false;
  /** a reconnect re-sent the join of a room this client was IN, and the
   * server has not answered yet. A refusal now (the room closed while the
   * device slept: rooms.ts joinRefusal) is not an error on a live board — the
   * board is gone, and the refused screen, with its way home, is the screen. */
  rejoining = false;
  /** the socket closed and the page is trying again by itself; cleared by the
   * server's first word on the new socket (onMsg). Before 'joined' this is the
   * connecting screen's "still on its way" state, not a refusal: it must not
   * read as final (docs/23-ui-inventory/05 §18.19, pages/connecting.ts). */
  retrying = false;
  /** constructed lobby: non-null while the room waits for both decks */
  waiting: Waiting | null = null;
  /**
   * docs/22 — A COMPETITIVE MATCH ROOM. Known from the link (`cc=1` on a match
   * link, `bo` + `ccdeck` on the creator's) or from the first push that says
   * so. A match room never takes the casual deck off a join: game 1 takes a
   * REGISTRATION (`ccDeck`, the deck's id), games 2-3 take nothing at all.
   */
  cc = ((): boolean => { const q = new URLSearchParams(location.search); return q.has('cc') || q.has('ccdeck'); })();
  /** the creating join's Best of — only on the creator's link */
  private ccBestOf: 1 | 3 | null = ((): 1 | 3 | null => {
    const q = new URLSearchParams(location.search);
    return q.has('ccdeck') ? (q.get('bo') === '1' ? 1 : 3) : null;
  })();
  /** game 1: the saved deck this seat registers (re-sent on a reconnect, where
   * the server ignores it: only the creating join and a `pick` join register) */
  ccDeck: string | null = new URLSearchParams(location.search).get('ccdeck');
  /** report #356: the creating link's rules set — `casual` on a Casual match's
   * (with `bo` + `ccdeck`), `competitive` on a Competitive draft's. The server
   * reads it only on the join that creates the room. */
  private linkRules: string | null = new URLSearchParams(location.search).get('rules');
  /** docs/27 §17: the creating link's format (a pool format: the decks are made in the room) */
  private format: string | null = new URLSearchParams(location.search).get('format');
  /** the creating link's sets: `base` is a draft on the base game alone */
  private baseGame = new URLSearchParams(location.search).get('sets') === 'base';
  /** CR D4.6: the server says this seat can undo now (a CC step, before Done) */
  ccUndo = false;
  /** the match this room is a game of, as the last push described it */
  match: mt.MatchSummary | null = null;
  /** the match ended (or was voided) while this page sat in its waiting room */
  matchEnded: mt.MatchSummary | null = null;
  /** CR D8.2: this room is a single card duel — the server says so (every push,
   * and the waiting payload), or the creating link does (`&single=1`) before
   * the room exists. Only ever set. */
  single = new URLSearchParams(location.search).get('single') === '1';
  /** CR D8.2b: may a join carry this browser's card? Only the CREATING join (whose
   * link says `&single=1`; the share link never does) and a join after the
   * player pressed Play. Otherwise a joiner's card from last week would lock
   * itself in on arrival, and a blind pick they never made is no pick. */
  singleArmed = this.single;
  /** BL-43: the room's custom rules, off every push of a custom room — the topbar chip reads them */
  custom: lob.CustomRulesInfo | null = null;
  names: [string, string] = ['Player 1', 'Player 2'];
  /** set when the server hands this seat to a newer connection — stop rendering game UI */
  dead = false;
  /**
   * The formation the OPPONENT is building right now, before they commit it
   * (server/rooms.ts Room.building). The digital stand-in for watching someone
   * slide units into columns across the table — playtest ask, 2026-08-20.
   * Cleared by any real action, because the declaration supersedes it.
   */
  building: Building | null = null;
  /** the last payload we sent, so a re-render does not re-send it */
  private sentBuilding = '';
  /** the standing pass as the server last heard it ('' = none): see passAll() */
  private sentPassAll = '';
  /** report #323: the last `autopass` sent ('' = nothing on, which is also
   * what the server assumes after a join, so an all-off client sends nothing) */
  private sentAutoPass = '';
  /**
   * CR D5.4/CT-28: authoritative updates waiting their turn on the clock, so the
   * table can never move faster than a human can read it. See ui/pace.ts for
   * the whole argument; the two invariants worth repeating here are that the
   * queue only ever holds updates the player cannot act on, and that an
   * un-holdable update FLUSHES everything ahead of it rather than jumping it.
   */
  private paced: PaceQueue<QueuedUpdate> = emptyPace();
  private paceTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * An intent of ours is on the wire, so the next update is (very probably)
   * our own echo and must not be delayed — the throttle may never add latency
   * to the player's own input. Over-eager by construction: if the opponent's
   * update overtakes ours the worst case is one update surfacing early, which
   * is the safe direction.
   */
  private mineInFlight = false;
  /** 2026-10-03: a playback the SERVER sent is running — its clock is held
   * (server/rooms.ts Room.watchHold) until this client says it is over */
  private serverPlayback = false;
  ws!: WebSocket;
  /** back-off between reconnect attempts; reset on the next open */
  private reconnectDelay = 1000;
  /** The server process this page first joined. A reconnect that lands on a
   *  DIFFERENT one means the server was restarted — a deploy, most likely —
   *  and this page is running whatever bundle it loaded before it. Reloading
   *  is what the old "refresh to reconnect" got right by accident: nobody
   *  lingers on a stale client. The room and seat are in the URL, so the
   *  reload rejoins by itself. */
  private boot: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantSeat: Seat | null;
  private mode?: string;
  private els?: string[];
  /** BL-26: the bank this client asked for, off the URL. Like `mode` and
   * `els`, the server reads it ONLY when this join CREATES the room — which is
   * what stops the second player handing their opponent a three-second game by
   * editing the link they were sent. */
  private clock?: string;
  /**
   * BL-29 — THIS CLIENT IS WATCHING, NOT PLAYING.
   *
   * The owner, 2026-09-01: *"Just omniscient and live is fine for now."* So a
   * spectator gets the WHOLE board — both hands, both decks — and no seat.
   *
   * ⚠ `seat` STAYS 0 AND MEANS "WHICH WAY ROUND THE TABLE IS DRAWN", not
   * "who I am". Every one of this file's eight thousand lines reads
   * `NET.seat` for orientation, and a null there would be a null-check in each
   * of them. What actually keeps a watcher out of the game is the SERVER: a
   * watching socket is not in `conns`, so it has no seat to act as and every
   * action it could send is refused by construction. `legal` arriving empty is
   * belt and braces on top of that, not the fence.
   */
  spectating = false;
  /** CR D2.1: this connection acts for BOTH seats — see `joined`'s `both`. */
  both = false;
  /** BL-29: how many people are watching this room (0 when nobody is) */
  watchers = 0;
  /** BL-17: each seat's badge, drawn beside the player's name */
  badges: [SeatBadge | null, SeatBadge | null] = [null, null];
  constructor(room: string, seat: Seat | null, mode?: string, els?: string[], clock?: string,
    spectating = false) {
    this.spectating = spectating;
    if (seat != null) this.seat = seat;
    this.wantSeat = seat;
    this.mode = mode;
    this.els = els;
    this.clock = clock;
    this.room = room;
    // spec 27: `?room=new&table=4&bots=2` opens a new multiplayer table
    const q = new URLSearchParams(location.search);
    if (q.get('table') && room === 'NEW') {
      this.tableReq = { size: Number(q.get('table')) || 4, bots: Number(q.get('bots') ?? 0) || 0 };
    }
    this.connect();
  }
  /** spec 27: this socket asks the server for a new table rather than a room */
  tableReq: { size: number; bots: number } | null = null;
  /** Open the socket, and re-open it when it closes.
   *
   * ⚠ RECONNECT, DO NOT ASK FOR A REFRESH. The server restores every room
   * from disk and hands a seat back to a fresh join (main.ts's seat takeover
   * is exactly that path), so every deploy, every respawn and every wifi
   * blip used to drop both players to a dead board with "refresh to
   * reconnect" — for a reconnect the page could do itself. It does now:
   * 1 s, 2 s, 4 s … 15 s between attempts, and the join (or watch) is re-sent
   * on open exactly as it was the first time. `dead` — a kicked seat, or a
   * deliberate close — is the one thing that stops it. */
  private connect(): void {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = openSocket(`${proto}://${location.host}`);
    this.ws.onopen = () => {
      this.reconnectDelay = 1000;
      this.rejoining = this.joined;
      if (this.spectating) this.sendWatch(); else this.sendJoin();
    };
    this.ws.onmessage = ev => {
      let m: ServerMsg;
      try { m = JSON.parse(String(ev.data)) as ServerMsg; } catch { return; }
      this.onMsg(m);
    };
    this.ws.onclose = () => {
      if (this.dead) return;
      const wait = this.reconnectDelay;
      this.reconnectDelay = Math.min(wait * 2, 15_000);
      uiError = `disconnected from the server — reconnecting in ${Math.round(wait / 1000)}s…`;
      this.retrying = true;
      // unconditionally: a connection that failed BEFORE 'joined' routes to
      // renderConnecting, which is where the error and the way home live —
      // without this the user is stuck on "Connecting…" forever
      render();
      this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.connect(); }, wait);
    };
  }
  /** stop reconnecting: the page is leaving this room on purpose */
  private stopReconnecting(): void {
    this.dead = true;
    if (this.reconnectTimer !== null) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
  }
  /** BL-29: ask to WATCH. Deliberately its own message and not a flag on the
   * join — the server's join path picks a seat, and a spectator must never
   * reach that code at all. */
  sendWatch(): void {
    // docs/22 §2.6: a Competitive match room is watched only by a signed-in
    // account that is not one of its players — the token says who is asking
    const token = acct.token();
    this.sendMsg({ t: 'watch', room: this.room, ...(token ? { token } : {}) });
  }
  /** every message to the room goes through here; `ifOpen` drops it, rather
   * than sending, while the socket is not open */
  sendMsg(msg: ClientMsg, ifOpen = false): boolean {
    if (ifOpen && this.ws.readyState !== WebSocket.OPEN) return false;
    Wire.sendMsg(this.ws, msg);
    return true;
  }
  /** (re-)join — also called from the waiting screen once a deck is picked.
   * mode + trio only matter when this join creates the room; the selected
   * deck rides along on every join and the server uses it where it matters
   * (constructed room creation / a waiting seat). `pick` marks the waiting
   * room's own "Play this deck": apart from the join that creates a friend's
   * room, a constructed room takes a deck only from that (server/rooms.ts
   * takesJoinDeck, CT-542) — the joiner sees their deck before it deals. */
  sendJoin(pick = false): void {
    const name = (localStorage.getItem('algoName') ?? '').trim();
    const deck = savedDeck();
    const token = acct.token();
    const card = sc.chosen();
    this.sendMsg({
      t: 'join', room: this.tableReq ? '' : this.room, seat: this.wantSeat, name,
      ...(this.tableReq ? { table: this.tableReq } : { pregame: true, ...(tbl.seatKey(this.room) ? { key: tbl.seatKey(this.room)! } : {}) }),
      ...(pick ? { pick: true } : {}),
      // accounts: the session token binds this seat to an account server-side,
      // which is what makes the game count toward your stats
      ...(token ? { token } : {}),
      mode: this.mode, els: this.els,
      // docs/27 §17: where the room's decks come from, read by the join that opens the room
      ...(this.format ? { format: this.format } : {}),
      ...(this.baseGame ? { cardSet: 'base' as const } : {}),
      ...(this.linkRules === 'competitive' && (this.mode === 'draft' || this.format) ? { rules: 'competitive' } : {}),
      // BL-26: rides the join exactly as `mode` and `els` do, and is ignored
      // for a room that already exists (server/rooms.ts joinableRoom)
      ...(this.clock !== undefined ? { clock: this.clock } : {}),
      // BL-18: …and this seat's full-control switch, which unlike the three
      // above applies on EVERY join. The browser owns the preference; the
      // server holds an unpersisted copy purely so `drainForced` can honour
      // it, and this line is what re-establishes that copy after a reconnect,
      // a seat takeover or a server restart.
      on: fullControlOn(),
      // CT-182: …and the report dialog's hold, when this join is made with the
      // form open (a reconnect under it) — a join forgets it on the server
      ...(isReportOpen() || amend.isAmendOpen() ? { hold: true } : {}),
      // …and, when the deck came out of the saved collection, WHICH deck it
      // is, so the game counts toward that deck's record (server/collection.ts)
      //
      // CR D8.2: a single card duel brings a CARD instead — the one this browser
      // last picked. The server ignores a deck in a single room and a card in
      // any other, so sending the one the room wants is all this decides.
      //
      // docs/22 §5.1: a Competitive match room brings a REGISTRATION instead —
      // a saved deck's id, which the server re-reads with its sideboard and
      // presets — and only when this seat chose one; the creating join adds
      // the Best of. Games 2-3 bring nothing.
      ...(this.cc
        ? { ...(this.ccBestOf ? { cc: { bestOf: this.ccBestOf, ...(this.linkRules === 'casual' ? { casual: true } : {}) } } : {}), ...(this.ccDeck ? { deckId: this.ccDeck } : {}) }
        : this.single
        ? (this.singleArmed && card ? { single: card } : {})
        : deck ? { deck: deck.cards, deckName: deck.name, ...(deck.id ? { deckId: deck.id } : {}) } : {}),
    });
  }
  /**
   * CR D2.4 — automatic intents this client has sent that the server has not
   * answered yet, counted since the last intent a HUMAN sent.
   *
   * The client sends things the player did not: the haste-step ready (CR D2.5)
   * and the automatic pass ([59]/#2/#68). A refusal of one of those is not
   * something the player did wrong, and #122 is what it costs to tell them it
   * is — a red ✗ and an error cue, in the prompt bar, naming an engine rule
   * about an action they never took. Any human intent resets this to 0, so a
   * refusal that follows a click is always attributed to the click; the
   * cautious direction, because a human refusal must never go quiet.
   */
  private autoOutstanding = 0;

  /** the PLAYER's intent — everything act() sends, and every direct caller
   * that is answering a click */
  do(a: Action): void { this.send(a, false); }
  /** CR D2.4: an intent the CLIENT decided on by itself (the haste-step ready,
   * the automatic pass). Same wire, same latch; only the attribution of a
   * refusal differs, and #122 is what getting that wrong looks like. */
  doAuto(a: Action): void { this.send(a, true); }
  private send(a: Action, auto: boolean): void {
    // an intent is going out, whoever sent it — the auto-pass and auto-yield
    // paths call this directly, without act(), and must stop the idle
    // countdown too: the obligation it was counting down to is being consumed
    disarmIdle();
    if (auto) this.autoOutstanding++; else this.autoOutstanding = 0;
    // [59] …and must take the latch with them. This state has now been spent;
    // nothing else may act on it until the server says what it became.
    this.latch();
    this.mineInFlight = true;   // CR D5.4b: our own echo is never paced
    this.sentBuilding = '';                       // a real action resets the relay
    // A pass carries the count of the view it answers: if the server's
    // Pass-all backstop has already passed that window for this seat, the
    // server recognises this as the same answer arriving late and drops it,
    // rather than landing it on a window this client has not been shown yet.
    const at = a.type === 'passPriority' && this.state ? { at: this.state.actionCount } : {};
    this.sendMsg({ t: 'action', action: a, ...at });
  }
  /** [59] one intent per authoritative state — see UiState.sentFor */
  private latch(): void { ui.sentFor = this.state?.actionCount ?? -1; }
  /** publish the formation being built (no-op when nothing changed) */
  sendBuilding(cols: EntityId[][], send: EntityId[], left: EntityId[][] = []): void {
    // CR 606.4a: `left` only when there is one, so every other payload is the
    // one it always was
    const msg: ClientMsg = { t: 'building', cols, send, ...(left.length ? { left } : {}) };
    const payload = JSON.stringify(msg);
    if (payload === this.sentBuilding || this.ws.readyState !== WebSocket.OPEN) return;
    this.sentBuilding = payload;
    this.sendMsg(msg);
  }
  undo(): void {
    this.latch(); this.mineInFlight = true;
    // CR D2.4a: an undo is always the player's own — a refusal of it is theirs
    this.autoOutstanding = 0;
    this.sendMsg({ t: 'undo' });
  }

  // ── CR D5.4/CT-28: the drain ───────────────────────────────────────────
  /** release everything whose moment has come, then re-arm the timer */
  private pumpPace(): void {
    const { out, rest } = paceDue(this.paced, Date.now());
    this.paced = rest;
    for (const m of out) this.applyUpdate(m);
    if (out.length) render();
    this.schedulePace();
    // CR D5.5a/CT-123: an ARRIVAL lands here too (onMsg calls this straight after
    // queueing), and a held one releases nothing, so `out` is empty and the
    // line above painted nothing at all. This is the one thing that still has
    // to happen: the ⏭ chip and the presence dot, patched in place. It never
    // renders — see paintLive().
    paintLive();
  }

  /** the skip / fast-forward affordance: jump to the live state in one step */
  flushPace(): void {
    const { out, rest } = paceFlush(this.paced);
    this.paced = rest;
    this.schedulePace();
    for (const m of out) this.applyUpdate(m);
    if (out.length) render();
    paintLive();   // CR D5.5: and the chip that was offering the skip goes away
  }

  /** how many updates the throttle is holding — what the skip chip counts */
  heldUpdates(): number { return paceHeld(this.paced, Date.now()); }

  /** 2026-10-03: play the last playback again, then come back to the board as
   * it stands now. Nothing is re-told to the log (`replay`), and a live update
   * that arrives meanwhile waits behind it like any other (onMsg). */
  watchAgain(): void {
    if (!lastPlayback || !this.state || this.paced.queue.length) return;
    const back: QueuedUpdate = { t: 'update', view: this.state, legal: this.legal, events: [] };
    const steps = playbackSteps(back, lastPlayback.frames, lastPlayback.step, true);
    const gaps = playbackGaps(steps);
    gaps.splice(0, gaps.length, ...momentHolds(steps, gaps));
    // back to the board before the step first, in the same instant as frame 1
    // (both gaps 0), so the first move is an arrival, not a card already there
    if (lastPlayback.before) {
      steps.unshift({ t: 'update', view: lastPlayback.before, events: [], legal: [], playback: steps[0]!.playback });
      gaps.unshift(0);
    }
    this.paced = paceSequence(this.paced, steps, gaps, Date.now(), playbackStops(steps));
    this.pumpPace();
  }

  /** Report #198: a playback is waiting on a stop for the player to go on */
  playbackStopped(): boolean { return paceStopped(this.paced); }

  /** Report #198, Skip: up to the playback's next stop, and wait there. With
   * no stop queued it is the whole queue, exactly as `flushPace`. */
  skipToStop(): void {
    const { out, rest } = paceToStop(this.paced);
    this.paced = rest;
    this.schedulePace();
    for (const m of out) this.applyUpdate(m);
    if (out.length) render();
    paintLive();
  }

  /** Report #198, the confirm: let the stop out, and the next part play */
  continuePlayback(): void {
    this.paced = paceGo(this.paced, Date.now());
    this.pumpPace();
  }

  private schedulePace(): void {
    if (this.paceTimer !== null) { clearTimeout(this.paceTimer); this.paceTimer = null; }
    const at = paceWake(this.paced, Date.now());
    if (at === null) return;
    this.paceTimer = setTimeout(() => {
      this.paceTimer = null;
      this.pumpPace();
    }, Math.max(0, at - Date.now()));
  }
  /** BL-18: tell the server this seat's "nothing may act for me" switch, so
   * its `drainForced` stops stepping an empty board along on their behalf. */
  fullControl(on: boolean): void {
    this.sendMsg({ t: 'fullcontrol', on }, true);
  }
  /** CT-182: the 📝 Report dialog opened (or closed) on this screen — the
   * server's copy of a standing pass holds while it is open. Soft state, not
   * an action: nothing it does can reach the log or a replay. */
  reportHold(on: boolean): void {
    this.sendMsg({ t: 'reporthold', on }, true);
  }
  /**
   * Tell the server this seat's standing pass (Pass all / Pass through stack),
   * so its clock stops in the windows the arm is answering — owner, 2026-09-28:
   * "When a player is 'Pass all'ed, their timer should never go down." The arm
   * rides whole (mode, phase, stack ids, option keys: ui/battle.ts armSnapshot)
   * because the server asks the same `passAllRelease` this client does, and
   * passes for the seat itself if this client's pass is late (server/main.ts
   * sweepPassAll). A no-op when the server already has exactly this; a join
   * forgets it on both sides, so `joined` resets the memory.
   */
  passAll(arm: {
    mode: PassMode; phase: Phase; round: GameState['battleRound']; items: readonly EntityId[]; opts: readonly string[];
  } | null): void {
    const msg: ClientMsg = arm ? { t: 'passall', on: true, ...arm } : { t: 'passall', on: false };
    const payload = JSON.stringify(msg);
    const same = arm ? payload === this.sentPassAll : this.sentPassAll === '';
    if (same || this.ws.readyState !== WebSocket.OPEN) return;
    this.sentPassAll = arm ? payload : '';
    this.sendMsg(msg);
  }
  /**
   * Report #323 — tell the server this seat's auto-pass toggle and yields, so
   * its clock stops in the windows they answer, as it does for Pass all. The
   * owner, 2026-11-05: "if you're 'all passed' and the stack is just ticking
   * down … (and you have no actions you can legally take), the clock must not
   * tick down." The server asks the same `autoPassPlan` this client does
   * (server/rooms.ts settlePassAll). A no-op when nothing changed; a join
   * forgets it on both sides, so `joined` resets the memory.
   */
  autoPass(pref: boolean, yields: readonly EntityId[]): void {
    const msg: ClientMsg = { t: 'autopass', pref, yields: [...yields].sort((a, b) => a - b) };
    const payload = pref || yields.length > 0 ? JSON.stringify(msg) : '';
    if (payload === this.sentAutoPass || this.ws.readyState !== WebSocket.OPEN) return;
    this.sentAutoPass = payload;
    this.sendMsg(msg);
  }
  /** BL-48: dispute the game that just ended — false when the socket is not open */
  dispute(note: string): boolean {
    return this.sendMsg({ t: 'dispute', note }, true);
  }
  private onMsg(m: ServerMsg): void {
    this.retrying = false;   // the server answered: whatever uiError says next is its word
    // the rejoin was answered: only an 'error' BEFORE this is its refusal (below)
    if (m.t === 'joined' || m.t === 'watching') this.rejoining = false;
    // the post-game screen: the whole payload on game over, then just the
    // rematch state as the two of you make up your minds
    if (m.t === 'gameover') {
      this.flushPace();   // CR D5.4b: nothing is left waiting behind the result
      postGame = m;
      // BL-28: a signed-out seat's sign-up ticket outlives a refresh of this
      // screen — remembered when it arrives, put back when a rejoin's payload
      // (which never carries one) comes in instead
      if (postGame.signup) acct.rememberSignupClaim(this.room, postGame.signup);
      else if (!acct.token()) {
        const kept = acct.pendingSignupClaim(this.room);
        if (kept) postGame = { ...postGame, signup: kept };
      }
      postGameHidden = false;
      if (m.me) acct.applyMe(m.me);
      render();
      return;
    }
    if (m.t === 'rematch') {
      if (postGame) {
        postGame = { ...postGame, rematch: m.rematch ?? postGame.rematch, rematchRoom: m.room ?? null };
        // both said yes: the server has already built the room
        if (postGame.rematchRoom) { pg.goToRematch(postGame.rematchRoom, postGame); return; }
        render();
      }
      return;
    }
    // BL-48: a dispute was filed (by either seat) or refused (ours)
    if (m.t === 'dispute') {
      const mine = !!postGame && !postGame.disputed?.[postGame.seat] && !!m.disputed?.[postGame.seat];
      if (postGame && m.disputed) postGame = { ...postGame, disputed: m.disputed };
      if (mine) disputeAnswered(true);
      render();
      return;
    }
    if (m.t === 'disputeerr') { disputeAnswered(false, m.msg ?? ''); return; }
    // docs/22 §5.8 — A COMPETITIVE MATCH. Where it stands rides every push of
    // one of its rooms; `{t:'match'}` says where it went when a game ended
    // (the post-game screen's Continue) or that it is over while this page
    // waited between games.
    if ('match' in m && m.match) this.match = m.match;
    // a seat's lobby, before the deal
    const lobby = (m.t === 'joined' || m.t === 'update') && m.waiting ? m.waiting : null;
    // a dealt game ends any Change still open in the waiting room before it
    if ((m.t === 'joined' || m.t === 'update') && !m.waiting) roomChange.endChange();
    if (lobby?.match) { this.cc = true; mt.onLobby(lobby.match); }
    if (isRoom(lobby) && lobby.key) tbl.rememberKey(lobby.code, lobby.key);
    if (m.t === 'match') {
      if (postGame) postGame = { ...postGame, ...(m.match ? { match: m.match } : {}) };
      if (this.waiting && !m.room && m.match) this.matchEnded = m.match;
      // docs/25 §8: a cube match that is over goes back to its event (between games: now)
      if (!m.room && m.match) cube.matchOver(m.match.cube?.event, !!this.waiting);
      render();
      return;
    }
    // accounts: the profile that rides along with a join (a game's end pushes
    // its profile + unlocks on the 'gameover' payload instead)
    if (m.t === 'me') { if (m.me) acct.applyMe(m.me); return; }
    // the opponent moved a unit into (or out of) a column they are still
    // building — presentation only, no state, no log
    if (m.t === 'building') {
      const cols = (m.cols ?? []).filter(c => c.length);
      const left = (m.left ?? []).filter(c => c.length);
      this.building = cols.length || m.send?.length || left.length
        ? { cols: m.cols ?? [], send: m.send ?? [], ...(left.length ? { left: m.left! } : {}) } : null;
      render();
      return;
    }
    if (m.clock) clockSnap = { ...m.clock, rx: Date.now() };
    if ('names' in m && m.names) this.names = m.names;
    // BL-46 — the agreed-fix channel. Not paced: a proposal is not game news
    // the table has to read in order, and its bar is answered in seconds.
    if (m.t === 'amend') { amend.setFixInfo(m.fix ?? null, m.how); render(); return; }
    if (m.t === 'amendopts') { amend.setFixOptions(m); return; }
    if (m.t === 'amenderr') { amend.fixRefused(m.msg ?? 'the fix was refused'); return; }
    // whether this room takes fixes at all rides every push (the menu entry)
    if (m.t === 'update' && !m.waiting && m.view) amend.setFixesOn(m.fix !== undefined && m.fix !== null);
    // CR D5.5a: WHO IS CONNECTED IS NOT GAME NEWS. It is true the moment it
    // arrives, it is not something the player acts on, and CR D5.4b's gate does
    // not look at it — so a disconnect (server/main.ts pushes a view when a
    // socket closes) used to be throttled like a resolution, up to
    // PACE_MAX_HELD × PACE_MS = 12s behind the truth. Applied HERE, ahead of
    // the hold gate, for the same reason the clock and the names are.
    // ⚠ And REMOVED from applyUpdate rather than left in both: an update
    // released a second from now carries the peers of a second ago, and
    // re-applying it would put the opponent back online after they had gone.
    // …and the one place an opponent ARRIVING can be seen: a seated player who
    // is already in the room, whose opponent's seat just turned connected. Said
    // to a background tab (ui/tabalert.ts); the first join's own peers are not
    // an arrival, which is what `this.joined` rules out.
    const peers = 'peers' in m ? m.peers : undefined;
    if (peers && peers.length === 2 && this.joined && m.t !== 'watching' && !this.peers[other(this.seat)] && peers[other(this.seat)]) {
      alertTab('Your opponent is here');
    }
    if (peers) this.peers = peers;
    // BL-29: same reasoning as `peers` above — an audience arriving or leaving
    // is not game news and must not be held behind CR D5.4b's pacing gate. Read as
    // "the field is absent ⇒ nobody", because the server omits it rather than
    // sending a zero (see baseView).
    if (m.t === 'update' || m.t === 'joined' || m.t === 'watching') this.watchers = ('watchers' in m ? m.watchers : undefined) ?? 0;
    // BL-17: the same "absent ⇒ nobody" reading, for the same reason
    if (m.t === 'update' || m.t === 'joined' || m.t === 'watching') this.badges = ('badges' in m ? m.badges : undefined) ?? [null, null];
    // every scenario push carries the whole brief (the action index and
    // the opponent's presence move), so this is a set rather than a set-once.
    if ('scenario' in m && m.scenario) scn.setScenario(m.scenario);
    // BL-43: a custom room's rules ride every push (and the waiting payload before the deal)
    if ('custom' in m && m.custom) this.custom = m.custom;
    else if (lobby?.custom) this.custom = lobby.custom;
    // likewise the single-card flag
    if (('single' in m && m.single) || lobby?.single) this.single = true;
    // …and a DRAW cleared both cards: this seat has to choose again, so a
    // reconnect must not quietly resubmit the card that just drew
    if (lobby?.drawn && !lobby.have[this.seat]) this.singleArmed = false;
    // BL-29: the spectator's whole payload — the unredacted board and the full
    // log, arriving on its own message type so nothing in the seat paths has
    // to grow a branch. `legal` is emptied HERE as well as being absent on the
    // wire: the render reads it for affordances, and an audience is offered
    // none of them.
    if ((m.t === 'watching' || m.t === 'joined') && m.boot) {
      if (this.boot === null) this.boot = m.boot;
      else if (this.boot !== m.boot) { this.stopReconnecting(); location.reload(); return; }
    }
    if ((m.t === 'watching' || m.t === 'joined') && servedBuild(m.build)) { this.stopReconnecting(); return; }
    if (m.t === 'watching') {
      this.joined = true;
      this.waiting = m.waiting ? { have: [false, false] } : null;
      if (m.view) {
        const first = !this.state;
        this.state = m.view;
        this.log = m.log ?? []; this.logTypes = this.log.map(() => undefined);
        this.legal = [];
        if (first) resetUi();
      }
      uiError = ''; render(); return;
    }
    if (m.t === 'joined') {
      // CT-179: the SERVER owns "a join carries a lobby or a game" — every one
      // is built by server/seatmsg.ts, which refuses anything else. This is
      // the client CHECKING that rather than assuming it: a join with neither
      // is refused here, before it can mark the seat joined and hand
      // renderNow a board over a null state (the report #135 shape — a throw
      // that eats the message and leaves "Connecting…" up for ever).
      if (!m.waiting && !m.view) {
        uiError = 'The server sent a game with nothing in it. Reload the page to try again.';
        render(); return;
      }
      this.joined = true; this.seat = m.seat!;
      if (this.tableReq && m.room) {
        // the table exists now: later joins (a reconnect) sit at it by its code
        this.tableReq = null;
        this.room = m.room;
        history.replaceState(null, '', `?room=${encodeURIComponent(m.room)}`);
      }
      if (m.both) this.both = true;   // CR D2.1 — latched: a room does not stop having two seats
      this.wantSeat = m.seat!;   // reconnect/deck-rejoin keeps this seat
      if (m.waiting) { this.waiting = m.waiting; this.peers = m.peers ?? [false, false]; uiError = ''; render(); return; }
      // the room you were sitting in just filled: say so to a background tab
      if (this.waiting) alertTab('Your game has started');
      this.waiting = null;
      closeRoomStage();
      // CT-511: a join is the live board, and on one socket every update still
      // queued arrived before it — releasing one later painted an older board
      // over this one. Drop them; the rate floor (`last`) stays.
      this.paced = { queue: [], last: this.paced.last };
      this.schedulePace();
      // BL-46: an agreed rewind cut the log, so the playback to watch again is
      // of a board that no longer exists either
      if (m.rewound) { this.paced = emptyPace(); lastPlayback = null; }
      amend.setFixInfo(m.fix ?? null);
      // the lobby just resolved: show what the trio is and how it got there
      if (m.trio) { pendingTrio = m.trio; lob.resetLobby(); }
      this.state = m.view!;   // CT-179: non-null — the no-view join was refused above
      this.building = m.building ?? null;   // reconnect mid-declaration
      this.log = m.log ?? []; this.logTypes = this.log.map(() => undefined);
      this.legal = m.legal ?? []; this.peers = m.peers ?? [false, false];
      this.ccUndo = m.ccUndo === true;   // CR D4.6: absent outside a Competitive game
      this.autoOutstanding = 0;   // CR D2.4: a (re)join answers nothing; start clean
      this.serverPlayback = false;   // a join is the live board, never frames
      this.sentPassAll = '';      // the server dropped the standing pass on this join, and resetUi drops ours
      this.sentAutoPass = '';     // …and its copy of the toggle and yields, which the next paint re-sends
      resetUi();
      // report #224: the reveals this seat was shown, kept across a reconnect
      // or a refresh of the same game (ui/reveallog.ts)
      loadReveals(revealGame(this), this.state.actionCount);
      // seed the cast watch AFTER resetUi has dropped the baselines, so
      // the first update after a join has something to diff against. Never
      // `quiet` — a join is not an action somebody just took.
      noteCast(this.state, this.seat, false);
      uiError = ''; render(); return;
    }
    if (m.t === 'update') {
      if (m.waiting) { this.waiting = m.waiting; this.peers = m.peers ?? this.peers; render(); return; }
      // 2026-10-03 — a hidden step closed: play it back, a board at a time,
      // before this update lands (ui/pace.ts paceSequence says why the update
      // is held although it is the player's turn)
      if (m.frames?.length && m.view) {
        this.mineInFlight = false;
        this.serverPlayback = true;
        const step = playbackStepOf(m.step);
        const steps = playbackSteps(m, m.frames, step, false);
        this.paced = paceSequence(this.paced, steps, playbackGaps(steps), Date.now(), playbackStops(steps));
        if (step === 'battle') this.paced = holdMoments(this.paced, steps);
        lastPlayback = { frames: m.frames, step, turn: m.view.turn, before: this.state };
        this.pumpPace();
        return;
      }
      // …and while one is playing, everything else waits its turn behind it
      if (this.paced.queue.some(p => p.item.playback || p.item.playbackTail)) {
        this.mineInFlight = false;
        this.paced = paceBehind(this.paced, m, Date.now());
        this.pumpPace();
        return;
      }
      // CR D5.4/CT-28: a readable ceiling on how fast the table may move. The
      // gate is in ui/pace.ts and is tested there; all this does is ask it,
      // queue, and pump.
      const mine = this.mineInFlight;
      this.mineInFlight = false;
      const legal = m.legal ?? this.legal;
      // "this window is going to be answered without asking the player" — two
      // ways in. The Pass-all chip is a loud, visible arm with its own ✕ stop.
      // The PREFERENCE only fires when passing is the sole legal action, so
      // that case is tested rather than assumed: a window offering a real
      // choice is never held on the strength of the preference alone.
      const autoPassArmed = ui.passMode !== null
        || (localStorage.getItem('algoAutopass') === '1'
          && legal.length > 0 && legal.every(a => a.type === 'passPriority'));
      const hold = holdable({
        mine,
        // server/view.ts nulls a decision that is not yours, so a decision
        // this client can see is always this seat's to answer
        askedOfMe: !!m.view?.decision,
        legal: legal.length,
        autoPassArmed,
        over: m.view?.phase === 'gameover',
      });
      // Same-source run (owner, 2026-09-28): a held update that continues one
      // — the view before it has two items from one source on top — follows
      // its predecessor at three a second rather than one. "The view before
      // it" is the newest one still queued, or the one on screen.
      const tail = this.paced.queue[this.paced.queue.length - 1];
      const before = tail?.item.view ?? this.state;
      const gap = hold && sameSourceTop(before?.stack) ? PACE_SAME_SOURCE_MS : PACE_MS;
      this.paced = pace(this.paced, m, Date.now(), hold, gap);
      this.pumpPace();
      return;
    }
    // spec 27: a rematch room opened for this table — its opener goes, everyone else is asked
    if (m.t === 'tableagain') {
      tableAgainRoom = { room: m.room, by: m.by, mode: m.mode };
      if (m.seat === this.seat) {
        location.search = `?ws=1&room=${encodeURIComponent(m.room)}&seat=0&mode=${encodeURIComponent(m.mode)}`;
        return;
      }
      render();
      return;
    }
    if (m.t === 'roomsuggest') { roomSuggested(m.main); return; }
    if (m.t === 'kicked') {
      this.stopReconnecting();
      $app.classList.remove('board');   // back to normal flow for the notice
      $app.innerHTML = kickedHtml(m.msg);   // pages/connecting.ts
      return;
    }
    if (m.t === 'error' && this.rejoining) {
      this.rejoining = false;
      this.joined = false;
      uiError = m.msg ?? 'this room is gone';
      render(); return;
    }
    // docs/27 §17: a refused deck is said in the builder that sent it
    if (m.t === 'error' && roomRefused(m.msg)) return;
    if (m.t === 'error') {
      // CR D5.4c: never say "no" about a board the player cannot see yet — spend
      // the queue first, so the refusal lands on the state it is about
      this.flushPace();
      // [59] a refusal leaves actionCount exactly where it was, so the latch
      // would never lift on its own — and the player would be locked out of a
      // state they are still holding. Release it here instead.
      ui.sentFor = -1; ui.autoAt = -1;
      ui.cancelling = false;
      // CR D2.4a / #122: a refusal of something the CLIENT decided to send is not
      // the player's refusal, and must not wear the player's refusal. It still
      // reaches the screen — a silent one would hide exactly the bug #122 is —
      // but as a plain toast and a log line, with no red bar and no error cue.
      if (this.autoOutstanding > 0) {
        this.autoOutstanding--;
        const msg = m.msg ?? 'error';
        this.log.push(`(the client answered for you and the server declined: ${msg})`);
        this.logTypes.push(undefined);
        noteBar(`the client answered for you and the server declined: ${msg}`);   // the log line is above
        render(); return;
      }
      uiError = m.msg ?? 'error'; playCue('error'); render(); return;
    }
  }

  /** One queued authoritative update, folded in. Everything here used to run
   * inline in onMsg; the pacing queue (CR D5.4) only moved WHEN it runs, never what it does. The
   * caller renders — a flush folds several in and paints once. */
  private applyUpdate(m: QueuedUpdate): void {
    // 2026-10-03 — ONE FRAME OF A PLAYBACK: the board as one of the
    // opponent's moves (or one end-of-turn resolution) left it. Nothing to act
    // on (`legal` is empty for its whole length), and none of the bookkeeping
    // below that answers to the LIVE state — the haste latch, the cast watch,
    // the toasts — because this is not the live state; the last message of
    // the playback is, and it takes the normal path.
    if (m.playback && m.view) {
      const prev = this.state;
      this.state = m.view;
      this.legal = [];
      playbackNow = m.playback;
      const evs = m.events ?? [];
      // a "watch again" has already told the log all of this once
      if (!m.playback.replay) {
        for (const e of evs) {
          if (!e.msg) continue;
          this.log.push(e.msg);
          this.logTypes.push(e.type);
        }
      }
      noteCardsSeen(evs);
      // the stack beats, with what each one made held back until its card
      // gets there — the same one trip a play of your own makes (round 1)
      absorbFlashes(evs, prev ? bornSince(prev, m.view) : null);
      // CR D5.2 (report #192): an opponent's glimpse inside the hidden step is
      // held for the recap, so THIS is the moment it happens on your screen —
      // the frame of the action that made it — and its card notice pops here,
      // as it would have live. A "watch again" pops it again: it is the same
      // recap, watched again. (Your own glimpse never pops: glimpseNotice
      // skips the viewer's seat, and you saw it live in your own modal.)
      absorbGlimpse(evs, m.view);
      return;
    }
    playbackNow = null;
    // the playback is over (played out, or skipped — flushPace lands here
    // too, on the same message): this seat is looking at the live board, so it is back on the
    // clock. The owner: "only tick down when you could actually be making
    // decisions". A "watch again" never set this — that time is the player's.
    if (m.endsPlayback && this.serverPlayback) {
      this.serverPlayback = false;
      if (this.ws) this.sendMsg({ t: 'playbackdone' }, true);
    }
    // CT-179: an update with no view is a server bug (server/seatmsg.ts builds
    // every one, and a view-less one only ever meant the lobby, which never
    // reaches here). With a board under it the old state stands and the rest
    // folds in; with NO board there is nothing to fold into — everything below
    // reads `this.state` — so it is refused and said, not painted over null.
    if (!m.view && !this.state) {
      uiError = 'The server sent a game with nothing in it. Reload the page to try again.';
      return;
    }
    // [59] a fresh authoritative state supersedes a complaint about the
    // previous one. uiError was cleared in act() and nowhere on the way IN,
    // so a refusal earned by an automatic pass — which never goes through
    // act() — stayed on screen for the rest of the game.
    uiError = '';
    rememberStack();   // CR 704.4: before the new view replaces the negated item
    // the board this update replaces — what its beats' results are new against
    // (absorbFlashes). Not across a full resync: that is a rewrite, not a step.
    const prevState = m.log ? null : this.state;
    if (m.view) { this.state = m.view; this.building = null; }   // a real action supersedes
    // CR D2.4 / #122: the server has spoken about the state — if it records my
    // automatic haste answer (or has moved past the step), the latch is down
    noteHasteAnswered(this.state, this.seat);
    if (m.log) { this.log = m.log; this.logTypes = m.log.map(() => undefined); }   // full resync (undo shrank it)
    if (m.events) {
      // a signal-only event ('stackFlash') is not a log line — same rule the
      // engine Harness and the server's redactLog follow, and the reason
      // logTypes can stay index-aligned with the log
      for (const e of m.events) {
        if (!e.msg) continue;
        this.log.push(e.msg);
        this.logTypes.push(e.type);
      }
    }
    if (m.legal) this.legal = m.legal;
    // CR D4.6: whether this seat can undo now travels WITH the state it is about
    if (m.view) this.ccUndo = m.ccUndo === true;
    // CR D5.5a: `m.peers` is deliberately NOT applied here — see onMsg. A held
    // update's presence reading is stale by the time it is released.
    // A cast-time suspension is the ONE thing that changes the board
    // and says nothing at all. A full log resync (`m.log` — an undo replayed
    // the game) is a wholesale arrival, not an action, so it re-baselines.
    noteCast(this.state, this.seat, !m.log
      && !(m.events ?? []).some(e => e.msg) && !(m.reveal ?? []).some(e => e.msg));
    // A hidden step's close: since 2026-10-03 a haste or deploy close arrives
    // as a PLAYBACK (the `frames` branch in onMsg), and this is its last
    // message — what came after the last frame. A resource-step close still
    // arrives whole (`reveal` + `events`), and its beats are its telling. Either
    // way, everything in `events` is new to this screen.
    // (BL-21's third complaint — the reveal's events replayed as beats after
    // the modal — has no modal left to follow: each event is played once, in
    // the frame it belongs to.)
    absorbFlashes(m.events ?? [], prevState && m.view ? bornSince(prevState, m.view) : null);
    // CT-78: it is a moment on YOUR screen, so it is noted from the batch that
    // carries it: a battle glimpse live, a resource-step one in the reveal half
    // of that step's close. CR D6.2: a haste or deployment glimpse arrives in a
    // playback frame instead (the branch above) — it is held for the recap, and
    // never reaches this live path while the step is open.
    absorbGlimpse(m.events ?? [], this.state);
    // CR D7.4a/CT-134: and the one announcement that has NO window to warn in —
    // the tokens a declined attack erases at regroup. Off the same batch, and
    // not held behind a reveal: it is a loss, not a beat.
    absorbTokenLoss(m.events ?? []);
    absorbCostToasts(m.events ?? []);   // CR D7.4b/CT-142 — see ui/toast.ts
    // UFAB: the cast list grows from the batch BEFORE anything is drawn, or
    // the very line announcing a card ("Ben plays Bripp → stack.") would be
    // the one line that fails to link it.
    noteCardsSeen(m.events ?? []);
    // CR D5.4: and the combat beats are staged off the same batch, so the log
    // lets go of a whole damage step one stage at a time. Behind the reveal
    // overlay nobody is looking at the log, so that batch is not paced —
    // and passing [] is also what clears a queue the reveal would otherwise
    // leave holding lines that now belong to a different batch.
    // (…and not off a full resync either: `m.log` means the log was
    // REWRITTEN — an undo replayed the game — so its tail is not a story
    // anybody just watched happen.)
    absorbBeats(m.log ? [] : (m.events ?? []));
  }
}

let NET: NetBackend | null = null;
/**
 * Is there a game going on at the other end of this socket?
 *
 * True for every real room, and for Learn to Play (the bot is playing now).
 * False for a replay and for the `?demo` board: both are served from inside
 * the page, out of a record, and nothing about them is happening. Only the
 * presence dot reads it — "● opponent connected" is a claim about a session,
 * and it was on screen beside a game that finished last week.
 */
let liveSession = true;
/**
 * The backend the whole board renders against — always a NetBackend once a
 * game is on screen, and an EMPTY BOARD until one is.
 *
 * It used to be seeded with a `Harness`: an entire playable game, dealt at
 * module load, for every visitor who only ever opened the card browser. That
 * was the hotseat mode's doing — it put the engine straight into this slot —
 * and it had a visible consequence, which is why the placeholder is kept
 * rather than the slot being made nullable: main.ts's board click-fallback can
 * fire on a page that has no game (the `?` rules box on the home screen did
 * exactly that), and `render()` reads `h.state` unconditionally. With a
 * Harness here that painted a REAL DEALT GAME over the home screen; with this
 * it paints an empty one; with `null` it would throw. 157 sites read `h.state`
 * and none of them should have to ask whether there is a game yet.
 */
const NO_GAME: Backend = { state: createGame(0).state, log: [], do() { /* nothing to play */ } };
let h: Backend = NO_GAME;
let uiError = '';
/** spec 27: the rematch room someone opened for this finished table */
let tableAgainRoom: tbl.Again | null = null;
/** the connecting screen's line while this page's game is on its way: a room
 * link waits for the server, a page that opens its game in the browser (a
 * replay, a lesson, a challenge, a rules question) says what it is loading */
let connectingLine = CONNECTING;

/** the zones a mod (augment/graft) can be applied from — the cache included (CR 507.2) */
type ModZone = 'hand' | 'bin' | 'cache';

/**
 * One entry in the click menu (ui.menu), and in the list `offer()` weighs
 * before deciding whether there is anything to open a menu FOR.
 *
 * [08b] `confirm` is the flag that keeps a lone entry from firing on the click
 * that revealed it — see actionNeedsMenu in ui/inspect.ts.
 */
interface MenuItem { label: string; icon?: string; go: () => void; confirm?: boolean }

interface UiState {
  carrying: EntityId | null;
  columns: EntityId[][];
  /** CR 606.4a: how many of `columns` are LEFT side-blocks, held at its front —
   * key k is index k + blockLeft (ui/formation.ts openLeft). 0 outside the
   * block step. */
  blockLeft: number;
  /** units put in a back slot with nobody in front yet; they move up on
   * Done — ui/formation.ts rowsOf */
  backOnly: EntityId[];
  send: EntityId[];
  /** spell tokens riding along with the attack being built (C1) */
  spellTokens: EntityId[];
  /** CR 403.3b, 720.5a: 'cache' is a third mod source — "you CAN augment or graft from
   * cache" (Caleb 2024-12-02), on the same permission a play from it needs —
   * so the in-progress mod has to name it too. */
  modding: { from: ModZone; index: number; seat: Seat; mode: 'augment' | 'graft' } | null;
  /** `right`: the menu's RIGHT edge, from the window's left — it opens leftward
   * at its natural width (board round 8: the ☰ in the toolbar at the window's edge) */
  menu: { x: number; y: number; items: MenuItem[]; right?: number } | null;
  /** BL-47: the trigger order being built, first-resolving first — held here
   * until "Confirm order" sends it as ONE decide (CR 706.5). */
  orderPicked: number[];
  /** CT-304: the decision id `orderPicked` was built for. gcStaleUi drops the
   * picks the moment the open question is any other one, so a pick can never
   * be carried onto a later ordering question and sent as if chosen there. */
  orderFor: number;
  /** BL-25/CR D7.2: how many counters the next counter-removal click takes, and
   * the decision id it was dialled for — a fresh question always starts at
   * the floor, so the count can never be carried onto a menu that never
   * offered it. */
  counterCount: number;
  counterFor: number;
  /** a counter cost being built on the board (ui/countersplit.ts) */
  ctrSplit: SplitDraft | null;
  /** CT-34/CR D7.2e: how much combat damage the elective-split ticker is offering
   * the victim currently being asked, and the decision id it was dialled for.
   * A strike asks one question per victim, so a fresh id always restarts at
   * that victim's floor rather than carrying a number its menu never had. */
  assignCount: number;
  assignFor: number;
  /** CR D7.2a: the number dialled or typed into a `kind: 'number'` decision, and
   * the decision id it was dialled for. A fresh question restarts at the
   * engine's own suggestion — carrying the last answer onto a different
   * question is how a client answers something nobody asked. */
  numberCount: number;
  numberFor: number;
  /** #124: the query typed into an oversized card menu, the decision id it was
   * typed for (a fresh question starts empty), and whether the player has
   * asked to see the whole pool rather than what is on the board. */
  decSearch: string;
  decSearchFor: number;
  decSearchAll: boolean;
  /** #126: the trigger-ordering bar has been asked to take the order the
   * engine offered, for THIS decision id and no other — the auto button is
   * opt-in per question and must never become a default (BL-18). */
  orderAutoFor: number;
  /** draft step: pile indices (into hand.concat(pack)) marked "leave in pack" */
  draftPack: number[] | null;
  /** draft step: the hand row's order, as pile indices — view only: the
   * engine keeps the hand in pile order (doDraftCommit), so this never sends */
  draftHand: number[];
  /** which turn+seat draftPack was built for (re-init on change) */
  draftFor: string;
  /**
   * CR D2.2: which of the two standing pass promises is armed, or null for none —
   * 'stack' passes on the effects that were on the stack when it was clicked
   * and hands priority back if anything changes, 'all' gives up priority until
   * the phase turns over. Net mode only. The one arm for both, because they are
   * one machine with two scopes (ui/inspect.ts PassMode).
   */
  passMode: PassMode | null;
  /** ⚠ legacy arm: stack height when the chip was armed. Subsumed by
   * `autopassItems`; see AutoPassArm.armedStack (ui/inspect.ts). */
  autopassStack: number;
  /** ⚠ legacy arm: activateAbility keys when the chip was armed. Subsumed by
   * `autopassOpts`. */
  autopassSig: string[];
  /** CR D2.2b: the stack BY IDENTITY when the chip was armed — an id that was not
   * in it is the "something new was played" the button promises, and under CR D2.2b
   * that same list is the SCOPE 'stack' mode passes through and then finishes. */
  autopassItems: EntityId[];
  /** CR D2.2b: ui/inspect.ts optionKeys at that same moment — every option the
   * game has since handed the player, not just an activated ability */
  autopassOpts: string[];
  /** CR D2.2: the phase the chip was armed in — "until the next phase", derived
   * from the arm rather than written down as `'battle'` */
  autopassPhase: Phase;
  /** CR D2.2d: the battle of the turn the chip was armed in — Pass all ends with it */
  autopassRound: GameState['battleRound'];
  /**
   * [59] actionCount an AUTOMATIC pass has already been scheduled for.
   *
   * One field for all three auto-pass reasons (Pass-all, the C4 toggle, an
   * auto-yielded trigger). They used to hold a stamp each, which made them
   * one-shot individually and not at all collectively: with the toggle on and
   * a yielded trigger on top, two passes went out for one state and the second
   * came back "you do not have priority".
   */
  autoAt: number;
  /**
   * [59] actionCount ANY intent was last handed to the socket for.
   *
   * The client has no local copy of the rules in net mode, so between a send
   * and the pushed view it is looking at a state it has already spent. This is
   * the latch that stops it spending it twice — set by NetBackend.do/undo,
   * released by the next authoritative actionCount (an applied action always
   * bumps it) or, if the server refused, by the error itself.
   */
  sentFor: number;
  /** #4: a chained cast-cancel is in progress (net: one undo per server state) */
  cancelling: boolean;
  /** actionCount the last cancel-chain undo was sent for */
  cancelAt: number;
  /**
   * CR D7.2/CT-162 — the X a committed variable-cost ramp is walking TO, or null
   * when no ramp is running. Shaped on `cancelling`/`cancelAt` above, and for
   * the same reason: the engine takes a variable cost ONE POINT AT A TIME, so
   * "pay 5" is five answers to five successive questions, and over a socket
   * each one has to wait for the state the last one produced.
   */
  rampTo: number | null;
  /** actionCount the last ramp payment was sent for */
  rampAt: number;
  /**
   * X as it stood when that payment went out — the TERMINATION PROOF. A run
   * that sends and does not move the receipt has stopped getting anywhere, and
   * stops rather than sending again. Without it a server that accepts an
   * answer and changes nothing is an infinite send loop.
   */
  rampDone: number;
  /** one-shot guard for the round-2 single-counterattacker prefill */
  prefillFor: string;
  /** "done planning" pressed with dormant resources + activations left: which
   * seat is being asked "are you sure?" */
  confirmDone: Seat | null;
  /** Pass pressed with castable spell tokens during battle (C5): which pass
   * button is being confirmed */
  confirmPass: 'pass' | PassMode | null;
  /** CR D2.8/BL-30: a target pick carrying `confirm` is being asked about — the
   * OPTION INDEX, so answering "yes" re-sends exactly the intent that was
   * interrupted rather than re-deriving it. */
  confirmTarget: number | null;
  /** a board click that named SEVERAL options of the open question (a unit
   * carrying two mods to erase, say): the bar asks which, with scans. Keyed to
   * the decision id, so a new question never inherits it. */
  boardPick: { dec: number; key: string } | null;
  /** [69] "Attack!" pressed with ride-along spell tokens available and none
   * picked: which seat is being asked which tokens come along. */
  confirmRide: Seat | null;
  /** [69] the ride-along question has been answered for the attack currently
   * being built — one dialogue per attack, not one per click of Attack!.
   * Cleared wherever the formation is (a declaration, a clear, a skip). */
  rideAnswered: boolean;
  /** #281/#292: Confirm pressed on blocks with units left over that could
   * counterattack and none sent — the seat being asked "send counterattackers?"
   * (ui/battle.ts shouldAskCounter) */
  confirmCounter: Seat | null;
  /** …and that question has been answered for this block step: once per
   * declaration, cleared wherever the plan is */
  counterAnswered: boolean;
  /** playtest: "done deploying" pressed while cards in the cache are playable
   * RIGHT NOW — easy to forget a zone you are not used to watching. Holds the
   * seat being asked. */
  confirmDeploy: Seat | null;
  /** the owner, 2026-10-21: "if the player takes no actions, but *could
   * have*, best to have a confirmation." The haste step's half of that: the
   * seat being asked before its doneHaste goes out. (Deployment's half rides
   * on `confirmDeploy`, which already asked the cache's question.) */
  confirmHaste: Seat | null;
  /** per seat, the last PLAY this screen sent: the step it was sent in and the
   * state's actionCount it was sent against. "Has acted this step" is that
   * mark, in this step, on a state that has moved past it — so a refused play
   * or an undo back past it reads as not having acted. */
  acted: ({ step: string; count: number } | null)[];
  /** playtest: an irreversible activation (a "Sacrifice me:" cost) with NO
   * target decision to walk you back — held until confirmed. */
  confirmAct: { seat: Seat; entityId: EntityId; abilityIndex: number;
    via?: ActivateVia; label: string; unit: string } | null;
  /** CT-408: the cast or activation a finger's tap held back; its button
   * (ui/tapgo.ts) is drawn on that token or resource */
  tapGo: TapGo | null;
  /** constructed draw phase: hand indices picked to go to the bottom, in order */
  bottomPick: number[];
  /** which turn+seat bottomPick was built for (re-init on change) */
  bottomFor: string;
  /** CR 602.5, 603.5a: the ATTACKING line as it stood at the last paint, so a collapse
   * or a left-insert can be spotted and `columns` — which is keyed by attack
   * column index — carried across it. Null outside my block step. */
  blockLine: EntityId[][] | null;
  /**
   * [77] The last block declaration the ENGINE refused, as structure: which
   * units went, why, and what the board kept. Held so the bar can name them
   * and offer "Reset blockers?" instead of the board silently emptying.
   * Cleared by the next declaration, by the reset, and by the step ending.
   */
  blockRefusal: bat.BlockVerdict | null;
  /**
   * [77] A block declaration is on the wire and the board is still holding the
   * plan that produced it.
   *
   * The plan used to be dropped the instant the action was sent, which is
   * right when the action is applied locally (`act()` would already have set
   * `uiError`) and wrong over a socket, where the refusal arrives after the
   * wipe. So the
   * plan is kept until an authoritative state says the declaration LANDED —
   * `ensureBlockKeys` drops it then.
   */
  blockSent: boolean;
  /**
   * CT-554 / report #375: [77]'s hold, for the attack. An attack declaration
   * is on the wire and the board is still drawing the formation that produced
   * it. Dropping the plan the instant Attack! was pressed repainted the old
   * declare-step state with no plan, so every chosen attacker leapt back into
   * In Play for one round trip (and a refusal found the plan already gone).
   * `dropLandedAttack` lets go of it once a state says that declare step is
   * over. '' = nothing in flight; else the step's key (`declareKey`) — a
   * round-2 declare step is another declaration, not this one still open.
   */
  attackSent: string;
}
const freshUi = (): UiState => ({
  carrying: null, columns: [], backOnly: [], send: [], spellTokens: [], modding: null, menu: null, orderPicked: [], orderFor: -1,
  counterCount: 1, counterFor: -1, ctrSplit: null,
  assignCount: 0, assignFor: -1,
  numberCount: 0, numberFor: -1,
  decSearch: '', decSearchFor: -1, decSearchAll: false, orderAutoFor: -1,
  draftPack: null, draftHand: [], draftFor: '', passMode: null, autopassStack: 0,
  autopassSig: [], autopassItems: [], autopassOpts: [], autopassPhase: 'battle', autopassRound: 0,
  autoAt: -1, sentFor: -1, cancelling: false, cancelAt: -1,
  rampTo: null, rampAt: -1, rampDone: 0,
  prefillFor: '', confirmDone: null, confirmPass: null, confirmTarget: null, boardPick: null,
  confirmRide: null, rideAnswered: false, confirmCounter: null, counterAnswered: false,
  confirmDeploy: null, confirmHaste: null, acted: [null, null], confirmAct: null, tapGo: null,
  bottomPick: [], bottomFor: '', blockLine: null, blockLeft: 0,
  blockRefusal: null, blockSent: false, attackSent: '',
});

// ── constructed decks (algomancer.cc format, docs: server/decks.ts) ────

/* The deck this browser brings to constructed games lives in ui/util.ts —
 * the decks page (ui/decks.ts) writes it too, and neither screen can import
 * the other. This name is kept because this file reads it in several places.
 * The picker itself (the bundled defaults, the import) is pages/deckpicker.ts. */
const savedDeck = chosenDeck;
let ui: UiState = freshUi();
/* ── 2026-10-03: THE PLAYBACK — the opponent's hidden step, a board at a time ──
 *
 * It replaces the "Your opponent's deployment" interstitial (BL-21 / C2). The
 * owner: "it's really hard to parse and sorta unclear. I've basically started
 * just ignoring it and then looking at their board and what changed … the
 * better idea might just be to 'replay' their board, one action at a time,
 * like a little movie". The server sends the frames (server/view.ts
 * playbackFrames); `playbackSteps` turns them into messages for the pace
 * queue, which lets one out a second (three a second for a run of the same
 * card — the owner's choice), and the board's own motion does the telling:
 * their card leaves their hand, has its beat on the stack, lands in their
 * region. The end of turn that closes a deployment plays the same way.
 */
/** which step a playback shows: a duel's closed hidden step, or (spec 27 §16) a
 * table's battle that moved on without this seat */
type PlaybackStep = 'haste' | 'deploy' | 'battle';
const playbackStepOf = (step: string | undefined): PlaybackStep =>
  (step === 'haste' || step === 'battle' ? step : 'deploy');
interface Playback {
  /** which step closed */
  step: PlaybackStep;
  /** whose frame: the opponent's move, the step's closing resolutions, or a table's battle move */
  kind: 'opp' | 'tail' | 'battle';
  /** 1-based, of `n` */
  i: number;
  n: number;
  /** one plain line about this frame, off its events (ui/reveal.ts) */
  caption: string;
  /** a "watch again": its log lines were told the first time */
  replay?: true;
}
/** the frame on screen right now, or null when the board is the live state */
let playbackNow: Playback | null = null;
/** the last playback, kept for "watch again" until the turn moves on */
let lastPlayback: {
  frames: PlaybackFrame[]; step: PlaybackStep; turn: number;
  /** the board as it stood before the step closed — a "watch again" starts
   * there, or its first frame would be told against a board that already has it */
  before: GameState | null;
} | null = null;

/** A playback as pace-queue messages: one per frame (no legal actions, the
 * board is not the player's to touch), then `last` — the real update, or for
 * a "watch again" the board as it stood when the button was pressed. */
function playbackSteps(last: QueuedUpdate, frames: PlaybackFrame[], step: PlaybackStep, replay: boolean): QueuedUpdate[] {
  const n = frames.length;
  return [
    ...frames.map((f, i): QueuedUpdate => ({
      t: 'update', view: f.view, events: f.events, legal: [],
      playback: { step, kind: f.kind, i: i + 1, n, caption: playbackCaption(f.events, f.view), ...(replay ? { replay: true as const } : {}) },
    })),
    { ...last, frames: undefined, playbackTail: true, ...(replay ? {} : { endsPlayback: true as const }) },
  ];
}

/** The gap before each step: one tempo per stack beat of the step before it,
 * a run of copies at the same-source tempo, and the hand-over to the real
 * update a longer pause (report #193) — all of it ui/pace.ts playbackGapsOf,
 * where a test can reach it. Live, watch-again and Learn to Play all come
 * through here. */
function playbackGaps(steps: readonly QueuedUpdate[]): number[] {
  return playbackGapsOf(steps.map(m => flashBatches(m.events ?? [])));
}

/** the queued playback `steps` (the queue's tail), each step moved later by what `momentHolds`
 *  adds before it and every step before it */
function holdMoments(q: PaceQueue<QueuedUpdate>, steps: readonly QueuedUpdate[]): PaceQueue<QueuedUpdate> {
  const base = playbackGaps(steps), held = momentHolds(steps, base);
  const first = q.queue.length - steps.length;
  let shift = 0;
  return { ...q, queue: q.queue.map((p, i) => {
    if (i < first) return p;
    shift += held[i - first]! - base[i - first]!;
    return shift ? { ...p, at: p.at + shift } : p;
  }) };
}

/** spec 27 §16: in a table's battle playback, a frame that opens a new region's battle holds
 *  long enough for that battle's moment (ui/battleclarity.ts) before the next one */
function momentHolds(steps: readonly QueuedUpdate[], gaps: number[]): number[] {
  const regionOf = (m: QueuedUpdate | undefined): number | undefined =>
    (m?.playback?.kind === 'battle' && m.view?.phase === 'battle' ? m.view.battle?.region : undefined);
  return gaps.map((g, i) => {
    const opened = regionOf(steps[i - 1]);
    return i > 0 && opened !== undefined && (i === 1 || regionOf(steps[i - 2]) !== opened) ? Math.max(g, MOMENT_MS + PACE_MS / 2) : g;
  });
}

/** Report #198: where the playback waits for Space / Enter / Continue — the
 * end of the opponent's moves and the end of the end of turn (ui/pace.ts
 * playbackStopsOf). Live, watch-again and Learn to Play alike. */
function playbackStops(steps: readonly QueuedUpdate[]): number[] {
  return playbackStopsOf(steps.map(m => m.playback?.kind));
}

/** what one frame did, in a line: the reveal surface's summary of its events
 * (ui/reveal.ts — the past tense, the life-cost fold, "(X = 2)"), over the
 * board the frame shows, so a card that left play inside it still has a name */
function playbackCaption(events: readonly EngineEvent[], view: GameState): string {
  const cardOf = (id: EntityId): CardName | null => { const en = view.entities[id]; return en ? faceOf(en) : null; };
  // what HAPPENED, before what was announced: "Trigger: X — …" says a trigger
  // was queued, and the line about what it did is the one worth the space.
  // (Only when something else is left — a frame of nothing but triggers says so.)
  const done = events.filter(e => e.type !== 'triggered' && e.type !== 'phase' && e.type !== 'endOfTurn');
  const v = revealView(done.some(e => e.msg) ? done : events, cardOf);
  const lines = [...v.rows.flatMap(r => [
    ...r.lines.map(l => (l.times > 1 ? `${l.text} (×${l.times})` : l.text)),
    ...r.mods.map(md => `${md.card} ${md.how === 'graft' ? 'grafted onto' : 'augmented onto'} ${r.card}.`),
  ]), ...v.notes];
  return lines.slice(0, 2).join(' ');
}

/** the trio the lobby just settled on, waiting behind its own interstitial —
 * the first thing you see when the cards are dealt is how they were chosen */
let pendingTrio: lob.TrioReveal | null = null;
/** the finished game's post-game screen (server payload), and whether it has
 * been dismissed to look at the final board */
let postGame: pg.GameOver | null = null;
let postGameHidden = false;
/**
 * Report #324 / CT-524: is the game in front of you over? The state's phase
 * is not enough. A game lost on time (and any result the server stamps on the
 * room rather than the state, rooms.ts decidedOutsideState) never reaches
 * phase 'gameover': the clock is not part of the state, so the board stays
 * where the game stopped. The server's post-game payload is the other half of
 * the answer, and a join (a new game, a rematch) drops it in resetUi.
 */
const gameIsOver = (): boolean => h.state.phase === 'gameover' || (!!NET && !!postGame);
const resetUi = () => {
  ui = freshUi();
  playbackNow = null;
  lastPlayback = null;
  postGame = null;
  postGameHidden = false;
  // module-level view state survives a re-deal unless dropped here — a concede
  // dialog opened before it could otherwise end the new game
  concedeAsk = null;
  binView = null;
  cacheView = null;
  erasedView = null;
  helpOpen = false;
  judgeOpen = false;
  inspect = null;
  showSpentCache = new Set();
  cardsSeen = new Set();
  // CR D2.4: a new game answers nothing that was outstanding in the old one,
  // and a latch left up would silently decline to answer its first haste step
  hasteAutoOut = false;
  dropBaselines();
};

// ── the log's cast list (ui/inspect.ts growCardLedger) ────────────────
//
// UFAB: "all strings that match card names become hoverable cards… so
// 'Battle:' (which happens every turn) looks like it's a card name. Instead,
// the game log should only highlight actual cards used in the game."
//
// `Battle` IS a card, so the phase line linked one every turn. This is the set
// of cards this game has really shown; `logLineHtml` links a name only if it
// is in here. It grows and never shrinks — a card recalled out of play must
// still link in the older lines that named it — and is dropped only by
// resetUi(), which is a NEW GAME, not a new view of this one.
let cardsSeen = new Set<CardName>();

/** Fold the current board (and, when a batch just arrived, its events) into
 * the cast list. Called from renderNow — so the set is always at least as big
 * as what is on screen, whatever route the state took to get here — and from
 * the two action paths, which is what catches the things state alone cannot:
 * a spell token created and resolved inside one batch is in no state this
 * client is ever handed, but its 'stackFlash' snapshot names it. */
function noteCardsSeen(events: readonly EngineEvent[] = []): void {
  growCardLedger(cardsSeen, h.state, events);
}

/** Drop every "what was on screen before" baseline — motion, sound, flash
 * beats. Called wherever the next paint is NOT the previous board plus one
 * action: a reset, the connecting screen, home, the lobby. clockSnap is
 * deliberately NOT dropped here: the 'joined' message sets it BEFORE resetUi
 * runs, so clearing it would wipe the very snapshot that just arrived. */
function dropBaselines(): void {
  motionReset();
  sfxReset();
  flashReset();
}

// ── the visual stack's flash queue (ui/flash.ts) ──────────────────────
//
// Items that resolve with no response window never touch state.stack, so the
// board could never show them there. The engine announces each one as a silent
// 'stackFlash' event; the queue below decides when each gets its beat, and
// stackBoardHtml draws them alongside whatever is really on the stack.

/** items having (or waiting for) their beat on the visual stack */
let flashQueue: Flash[] = [];
/**
 * CR 704.4: what the client last drew on the stack, by item id.
 *
 * Negating REMOVES an item now (CR 704.4) and the 'negated'
 * event carries only its id — the engine's own copy is detached and dropped.
 * So the beat that shows a player their spell was answered has to be drawn
 * from a snapshot this client kept while the item was still on screen.
 *
 * Merged rather than replaced, and cleared with the queue, because a beat can
 * be held behind the deploy reveal for a while before it is played. Stack ids
 * are monotonic within a game and never reused, so a stale entry can only ever
 * be unused, never wrong; the cap keeps a long game bounded.
 */
let seenStack = new Map<number, StackItem>();
const SEEN_STACK_CAP = 240;

/** Remember the stack as it stands RIGHT NOW — called immediately before any
 * state change, which is the last moment the about-to-be-negated item exists.
 * Cloned, so the snapshot cannot be edited underneath the beat (the same
 * discipline engine.ts uses for its own 'stackFlash' payloads). */
function rememberStack(): void {
  const stack = h?.state?.stack;
  if (!stack?.length) return;
  for (const it of stack) if (!seenStack.has(it.id)) seenStack.set(it.id, structuredClone(it));
  while (seenStack.size > SEEN_STACK_CAP) {
    seenStack.delete(seenStack.keys().next().value!);   // oldest id first
  }
}
/**
 * the "a card has left their hand and has not appeared" watch.
 *
 * A CAST-time suspension (X, {Modular} mods, a bracketed cost, CR 702.3c targets)
 * happens before the item reaches state.stack, and view.ts nulls the other
 * seat's suspension along with their decision — so `resolving` cannot help and
 * there is no `casting` field to read. ui/inspect.ts watchCast() infers it from
 * public counts alone and re-baselines rather than guess whenever it cannot;
 * this is only where the fold lives across updates. Only for a screen with a
 * seat of its own: one showing both seats shows everything and has no wait
 * banner to explain.
 */
/** spec 27: the opponent this screen means — the other seat in a two-player
 * game; at a table, the player whose board is in focus */
function foe(seat: Seat = NET?.seat ?? 0): Seat {
  return NET && h?.state && tbl.isTableGame(h.state) ? tbl.tableFocus(h.state, NET.seat) : other(seat);
}

let castWatch: CastWatch | null = null;

/** Fold one arriving view into the cast watch. `quiet` — the update carried no
 * log line — is the honesty gate; see ui/inspect.ts watchCast. */
function noteCast(state: GameState, mySeat: Seat, quiet: boolean): void {
  castWatch = watchCast(castWatch, state, state.players.length > 2 ? foe(mySeat) : other(mySeat), quiet);
}

/** beats parked behind the deploy-end reveal overlay (see NetBackend.onMsg) */
/**
 * CT-78 / report #104 — the opponent's glimpse, as something you NOTICE.
 *
 * `E.glimpse` leaves no structured record in GameState (ui/reveal.ts says
 * why), so the reveal is taken off the event batch that carries it, into the
 * record ui/reveallog.ts keeps of every reveal this seat was sent. Report #224
 * (owner, 2026-10-18): the notice is that record's newest pop-up, and it stays
 * until the viewer dismisses it or a newer reveal takes its place — no timer,
 * and a repaint, a toggle, a reconnect or a refresh leaves it where it is.
 */
function absorbGlimpse(events: readonly EngineEvent[], state: GameState): void {
  if (!NET || NET.spectating) return;   // no seat, no viewer to notify
  recordReveals(revealRecords(events), glimpseNotice(events, NET.seat), state.turn, state.actionCount);
  // deliberately SILENT. Every existing cue is a state change you may have to
  // act on (ui/sfx.ts: decision, phase, subphase, priority); this is news, and
  // giving news its own sound is a decision for the sound layer, not something
  // to slip in on the back of a visual fix.
}

/** which game the reveal record belongs to, as this seat sits in it */
const revealGame = (n: NetBackend): string => [n.room, n.seat, ...n.state!.players.map(p => p.name)].join('\u0001');

/** the strip itself: the same scans the glimpser got, on your screen until you
 * put it away (CT-302: a card's reveal — Tides of the Cosmos, Big Glimpse Card
 * — names the card). Its ✕ is a real button, so a finger has it too. */
function glimpseNoticeHtml(): string {
  const r = noticeReveal();
  if (!r) return '';
  const who = h.state.players[r.seat]?.name ?? 'Your opponent';
  return `<div class="glimpsenotice">
    <div class="glimpsehead">👁 ${esc(glimpseHeadline(r, who, NET ? NET.seat : null))}<button class="glimpsex"
      data-btn="glimpseclose" title="dismiss" aria-label="dismiss">✕</button></div>
    <div class="glimpsecards">${r.cards.map(n => cardHtml(n)).join('')}</div>
  </div>`;
}

/**
 * CR D7.4a / CT-134 — the unused spell tokens somebody just lost, still on screen.
 *
 * Sibling of the glimpse notice, and like it (since report #224) it has no
 * `until`: this is a LOSS, so it stays up until
 * the player puts it away or until the next battle makes it old news
 * (`gcStaleUi`). Nothing is undone by dismissing it — the tokens are already
 * gone, and a declined round opens no window (CR 610.4e), so the client cannot be handed the chance to stop it.
 *
 * Set from the event batch for the same reason the glimpse is: `startRegroup`
 * deletes the token entities in the same breath as announcing them, so there
 * is no state left to read this off. A client that reconnects across it has
 * missed it and has the log line — the same residual the old live reveal left on the glimpse.
 */
let tokenLossUp: { seat: Seat; n: number; msg: string } | null = null;

/** note a regroup token loss that belongs in front of THIS screen */
function absorbTokenLoss(events: readonly EngineEvent[]): void {
  // a screen with no seat of its own has no viewer to filter to
  const lost = tokenLossNotice(events, NET ? NET.seat : null);
  if (lost) tokenLossUp = lost;
}

/**
 * The notice itself — a `.promptbar`, in the prompt slot, because the owner
 * named the place: *"in the normal warning and choice area, where all the
 * normal buttons are."* Same markup as every confirm bar, so it inherits the
 * amber `pending` treatment and needs no CSS of its own; it is drawn ABOVE
 * `promptHtml()` so it never displaces a live question.
 *
 * The sentence is the engine's, verbatim (ui/inspect.ts says why) — this adds
 * only the ⚠ and the way out.
 */
function tokenLossBarHtml(): string {
  if (!tokenLossUp) return '';
  const who = esc(h.state.players[tokenLossUp.seat]?.name ?? '');
  return `<div class="promptbar pending"><span class="who">${who}:</span>
    <b class="duty">⚠ spell tokens lost</b> ${esc(tokenLossUp.msg)}
    <button data-btn="tokenlossclose">Got it</button></div>`;
}

/**
 * CR D7.4 / CT-142 — the cost toasts that are up.
 *
 * Third sibling of the glimpse notice and `tokenLossUp`, and the same argument for
 * being a moment rather than state: every one of these announcements says that
 * something did NOT happen, so there is nothing left in `GameState` to read it
 * off afterwards. If it is not taken off the batch it is gone.
 *
 * The rule that decides which events these are lives in ui/toast.ts and is
 * derived (see its header). Nothing here knows a single one of the nineteen
 * sentences by name, deliberately: a twentieth added next month must surface
 * without anybody editing this file.
 */
/** THE ACTION BAR'S NOTICE LINE (owner, 2026-11-03: the corner toast goes —
 * "It's a weird notification that pops up in a weird spot ... It then goes
 * away quickly"). What a resolution cost somebody, and the client's own "why
 * not" sentences (noteBar), wait on a line inside the action bar until the
 * player's next action (act) or the bar's next prompt (barNoticeLine) — or a
 * click on the line. `barNoticesUnder` is the prompt the line was first drawn
 * under; null until it has been drawn. test/1060 §5. */
let barNotices: BarNotice[] = [];
let barNoticesUnder: string | null = null;

/** note whatever this batch cost the player. Called from the two places
 * `absorbTokenLoss` is, and for the same reason — on the NET side that is
 * `applyUpdate`, which runs when ui/pace.ts RELEASES an update rather than
 * when it arrives, so a held batch's toasts land with the board that explains
 * them and never ahead of it. */
function absorbCostToasts(events: readonly EngineEvent[]): void {
  const add = costToasts(events).map(t => ({ ...t, head: COST_TOAST_HEAD }));
  if (!add.length) return;
  barNotices = foldNotices(barNotices, add);
  barNoticesUnder = null;
}

/** a sentence of the client's own for the notice line — what the corner toast
 * used to say. `log` also files it in the battle log, for the ones that are
 * something that HAPPENED (a dark card's reason is asked for, not an event). */
function noteBar(msg: string, opts: { log?: boolean } = {}): void {
  barNotices = foldNotices(barNotices, [{ key: `client ${msg}`, msg, n: 1 }]);
  barNoticesUnder = null;
  if (opts.log && NET) { NET.log.push(`(${msg})`); NET.logTypes.push(undefined); }
}

/** the line, for the action bar: drawn under the prompt it arrived with, and
 * gone the first time the bar asks something else (digits aside — a live
 * count in the prompt is not a new question) */
/** the bar's prompt, with the notice line above it (the prompt stays the
 * bar's LAST child, the one that fills its fixed height) */
function promptWithNotice(): string {
  const prompt = promptHtml();
  return `${barNoticeLine(prompt)}${prompt}`;
}

function barNoticeLine(prompt: string): string {
  if (!barNotices.length) return '';
  const under = prompt.replace(/\d+/g, '#');
  if (barNoticesUnder === null) barNoticesUnder = under;
  else if (barNoticesUnder !== under) { barNotices = []; barNoticesUnder = null; return ''; }
  return barNoticeHtml(barNotices);
}

/** the pending repaint that ends the current beat */
let flashTimer: ReturnType<typeof setTimeout> | null = null;

/** Drop the queue. Called wherever motionReset() is, and for the same reason:
 * a state that arrives WHOLESALE (a fresh join, a resync, an undo's replay) is
 * not something somebody just did, and must not replay old beats. */
function flashReset(): void {
  tokenLossUp = null;   // CR D7.4a: a resync is not somebody losing their tokens
  barNotices = []; barNoticesUnder = null;   // CR D7.4: nor anything a resolution cost somebody
  // (the reveal notice is not dropped here: it waits for the viewer, report #224)
  flashQueue = [];
  beatQueue = [];       // CR D5.4: and the narrative beats holding back log lines
  cancelAutoPass();     // CR D5.4: a pass scheduled against a board that is gone
  seenStack = new Map();
  // and the cast watch with them. It is a DIFF against the last thing you
  // were shown, so a state that arrives wholesale gives it nothing to diff —
  // and a stale baseline would read a fresh join's hand as a card in flight.
  castWatch = null;
  if (flashTimer !== null) { clearTimeout(flashTimer); flashTimer = null; }
}

/**
 * CR D5.5 — HOW MUCH THE ⏭ CHIP HAS TO OFFER TO SKIP.
 *
 * Three queues pace this client and the chip only ever counted one of them.
 * That was defensible while a cascade emptied itself inside 2.2 seconds; now
 * that the beat queues honour the same one-per-second ceiling as the update
 * queue, a cascade can legitimately hold the table for a dozen beats, and a
 * ceiling the player cannot opt out of is a wait rather than a courtesy.
 */
function pacedAhead(): number {
  const now = Date.now();
  return (NET ? NET.heldUpdates() : 0)
    + pendingFlashes(flashQueue, now)
    + (heldLines(beatQueue, now) ? 1 : 0);
}

/** everything still waiting, now. The board underneath is ALREADY the live
 * state — a beat is a replay for the eye, never a state — so the flashes are
 * dropped outright, while the beats are brought forward so the log lines they
 * are holding are told rather than lost (ui/flash.ts). */
function skipPacing(): void {
  // report #198: a playback sitting on a stop goes on to its next part, which
  // is not skipped — its frames are what the player just asked to see
  if (NET?.playbackStopped()) { NET.continuePlayback(); return; }
  // the update queue FIRST: a playback's frames each bring stack beats with
  // them as they are applied, and dropping the beats before releasing the
  // frames would only queue them all again behind the skip (2026-10-03).
  // Report #198: a playback's skip ends at its next stop, not the live board.
  NET?.skipToStop();         // renders on its own; harmless if there is nothing held
  const now = Date.now();
  flashQueue = flushFlashes();
  beatQueue = flushBeats(beatQueue, now);
  fireBeats();
  render();
}

/**
 * CR D5.5a — WHAT STAYS LIVE WHILE THE THROTTLE IS HOLDING.
 *
 * CR D5.4b holds an update the player cannot act on, and a held update paints
 * NOTHING: `pumpPace` renders only when something was released. For the board
 * that is the whole feature — the table is meant to move at one step per
 * second. But it took down two things that are not the board:
 *
 *   · the ⏭ chip, which is the only VISIBLE way out of the pacing, and so was
 *     absent exactly while the thing it offers to skip was happening
 *     (CT-123). Measured against the real drain over ten held arrivals: at a
 *     ~PACE_MS arrival gap the chip is drawn ZERO times, and the measured
 *     real gap is "a few hundred ms apart" — squarely in the band;
 *   · the opponent's presence, which is truth about the SESSION rather than
 *     news about the game. A disconnect reaches the client as an ordinary
 *     `update` (server/main.ts pushes a view on socket close), so it was held
 *     like game news — up to PACE_MAX_HELD × PACE_MS = 12 seconds of
 *     "opponent connected" after they had gone.
 *
 * WHY THIS IS NOT `render()`. CT-123 warns that a repaint here must draw the
 * chip "WITHOUT drawing the held state behind it", and the natural reading of
 * that — staleness — is NOT the hazard: an un-holdable update FLUSHES the
 * queue before anything paints, so a repaint during a hold can only repaint
 * the state already on screen.
 *
 * ⚠ AND THE SECOND GUESS IS ALSO WRONG, so it is written down here: the
 * dangerous-looking line is `runAutoPass()` at the foot of renderNow, which
 * sends an action. It cannot double-send. [59]/CR D2.4 latch it to one send per
 * `actionCount` (ui/inspect.ts takeAutoPass), and a held update does not move
 * actionCount, so the extra render finds the latch down. MEASURED, not
 * assumed — a render()-instead-of-paint build puts nothing extra on the wire.
 *
 * What is really wrong with a render here is what it IS: a whole-board
 * `$app.innerHTML =` plus a policy pass — hideHoverTip() (the card box the
 * player is reading, closed once per held arrival, at machine speed),
 * gcStaleUi(), planAutoPass(), maybeCancelChain(), publishBuilding(), a
 * viewport snapshot/restore and a full motion/sound/beat pass — run at exactly
 * the rate CR D5.4 exists to STOP. The throttle would still be holding the state
 * and doing all the work anyway. So this seam writes one node and calls
 * nothing, and test/237 asserts the render did not RUN rather than that the
 * markup did not change: those are different questions, and only the first one
 * can tell the two fixes apart.
 *
 * The technique is already in this file: the 1s chess-clock ticker patches
 * only the clock time nodes and never re-renders. What is different is WHEN.
 * That is a clock;
 * this is driven by the QUEUE, because every moment `pacedAhead()` can change
 * is an event we are already standing on — an arrival (onMsg → pumpPace), a
 * release (the pace timer → pumpPace, or flushPace), or a beat/flash wake
 * (scheduleFlashWake books a render). A periodic ticker would be a second,
 * later, less accurate writer of the same node, and — see test/ui-driver.ts —
 * one no test could ever see fire.
 */

/** Fill one of the nodes render() emits EMPTY for a patcher. The `liveslot`
 * class is how test/ui-driver.ts DERIVES the list of them, so a new one needs
 * no change there; do not rename either half on its own.
 *
 * ⚠ CT-161 — THE BAIL BELOW PROTECTS THIS FUNCTION AND NOTHING ELSE. `html` is
 * an ARGUMENT: whatever built it has already run by the time we get here, on
 * every screen, including the ones with no board. See paintLive(). */
function setLiveSlot(id: string, html: string): void {
  const el = document.getElementById(id);
  if (!el) return;                 // not a board screen (connecting / lobby)
  if (el.innerHTML !== html) el.innerHTML = html;
}

/* The ⏭ "catching up" skip chip that used to sit in the top strip is
 * GONE (the owner, 2026-09-28: "that catching up banner doesn't need to be
 * there at all"). The pacing stays, and so does S to skip it — the key is the
 * one way out, and it asks `pacedAhead()` itself, so nothing on screen has to
 * carry the count. */

/** the opponent's presence dot — session truth, never game news */
function presenceHtml(): string {
  if (!NET) return '';
  // Nobody is connected to a finished game or a still frame. "opponent
  // connected" is a claim about a SESSION, and a replay has none while a
  // ?demo board never had one.
  if (!liveSession) return '';
  const on = NET.peers[foe()];
  // board round 8: on the toolbar the dot alone, on the room icon — and
  // "offline" in words under it, because that one must not be missed
  if (NET.spectating) return '';
  return on ? '<span class="presence on" aria-label="opponent connected">●</span>'
    : '<span class="presence off" aria-label="opponent offline">●<span class="tbsub">offline</span></span>';
}

/**
 * Repaint every live slot in place. NEVER renders, never applies an update,
 * never sends — which is what makes it safe to call from inside the throttle.
 * The share banner rides along because it reads the same `peers`.
 *
 * ⚠ CT-161 — THE CONTRACT ON EVERY HELPER NAMED BELOW:
 *
 *     it runs on screens that have NO BOARD, so it must RETURN there.
 *     '' is a fine answer. A throw is not, and `h.state` is
 *     `null as unknown as GameState` until a `joined` arrives.
 *
 * This is not defensive taste, it is the reachability: `flushPace()` is the
 * first line of the `t === 'error'` handler, so paintLive runs on the
 * connecting screen and in the constructed waiting room — and a throw here
 * eats the `uiError = m.msg; playCue(...); render()` that would have told the
 * player why their join was refused. That was CT-148 (report #135), when
 * shareBannerHtml() read `h.state.phase`: a mistyped room code sat on
 * "Connecting to the server…" forever.
 *
 * Adding a third slot is fine and needs no test edit —
 * test/265-live-slots-without-a-board.test.ts DERIVES this list out of the
 * body below and drives each helper on both boardless screens. It will tell
 * you, by name, if the new one assumes a board.
 */
function paintLive(): void {
  setLiveSlot('presenceslot', presenceHtml());
  setLiveSlot('shareslot', shareBannerHtml());
}

/** Fold one action's events into the queue. Gated on clarityOn() rather than
 * motionOn(): a beat is the only chance to SEE an unrespondable effect, so
 * prefers-reduced-motion must not silently delete it — an explicit
 * "motion: off" does. */
function absorbFlashes(events: readonly EngineEvent[], born: readonly Slot[] | null): void {
  if (!clarityOn()) return;
  // `born` null: not one step on from the board on screen (a resync), so
  // nothing — no unit, no life change (report #203) — is held back
  flashQueue = queueFlashes(flashQueue, events, Date.now(), seenStack, born ?? [], born !== null);
}

/**
 * Report #203: the life each seat's total is still holding back for a beat
 * that has not ended (ui/flash.ts `heldLife`), read ONCE per paint in
 * renderNow so the number drawn and the number soundPass diffs are the same
 * reading — a split would leave a stale total on screen with no repaint
 * booked to fix it. Empty once the game is over: the result is the result.
 */
let lifeHeldNow: ReadonlyMap<number, number> = new Map();

/** the census slots `next` has and `prev` did not — what one update put on
 * the table, which is all a beat may hold back (ui/flash.ts resultKeys) */
function bornSince(prev: GameState, next: GameState): Slot[] {
  const had = new Set(census(prev).slots.map(sl => sl.key));
  return census(next).slots.filter(sl => !had.has(sl.key));
}

// ── CR D5.4: narrative beats — the combat step told one stage at a time ───
//
// UFAB: "Neither of us had anything to do during the end of that combat, but
// damage and all effects happened instantly. We should have been able to see,
// much slower, what happened and how much damage went through."
//
// ui/flash.ts does the arithmetic; this is the two lines of plumbing it needs.
// The board is NOT staged — docs/11's contract is that a beat explains and
// never gates, and the whole point of the report is that nobody had anything
// to answer. What is staged is the LOG: `heldLines` says how many lines at the
// tail of `h.log` have not been told yet, and renderNow simply draws fewer of
// them. The array itself is never touched, so an undo, a resync or a bug can
// only ever make the missing lines appear — at worst 2.2s (MAX_LEAD_MS) late.

/** the stages of the batch being told, and when each is told */
let beatQueue: Beat[] = [];

/** Stage one action's events. A new batch REPLACES the queue: its lines are
 * already appended behind the old ones, so holding those back now would hide
 * the newest events instead of pacing them. */
function absorbBeats(events: readonly EngineEvent[]): void {
  beatQueue = clarityOn() ? queueBeats(combatStages(events), Date.now()) : [];
}

/** Play the beats whose moment has come: pulse what each stage is about, once.
 * The first stage is skipped — it lands with the batch's own motion diff,
 * which has just pulsed the same cards, and pulsing them twice in one frame
 * reads as a stutter rather than as emphasis. */
function fireBeats(): void {
  const now = Date.now();
  for (const b of dueBeats(beatQueue, now)) {
    b.fired = true;
    if (b !== beatQueue[0]) pulseKeys(b.keys);
  }
}

/** Book the repaint that starts the next beat (or ends the last one). */
function scheduleFlashWake(): void {
  if (flashTimer !== null) { clearTimeout(flashTimer); flashTimer = null; }
  const now = Date.now();
  flashQueue = pruneFlashes(flashQueue, now);
  const flash = nextFlashWake(flashQueue, now);
  const beat = nextBeatWake(beatQueue, now);
  // the stack window's closing frame comes down on time (stackBoardHtml)
  const closing = stackClosedAt + STACK_CLOSE_MS > now ? stackClosedAt + STACK_CLOSE_MS : null;
  const at = [flash, beat, closing].filter((t): t is number => t !== null)
    .reduce<number | null>((best, t) => (best === null || t < best ? t : best), null);
  if (at === null) return;
  flashTimer = setTimeout(() => { flashTimer = null; render(); }, Math.max(16, at - now));
}

/**
 * Park the floating stack window beside the table.
 *
 * Playtest 2026-08-21: "it's too far in the middle… it should be its own
 * little window thingy, floating in space, sorta between where the bins are."
 * The bins sit at the right edge of each region panel, so the window rides the
 * right edge of the table column, halfway between them.
 *
 * It is `position: fixed` against MEASURED edges rather than arithmetic on the
 * grid, because the app is max-width'd and centred, the rail has its own
 * width, and net mode adds a hand dock under the table — three numbers that
 * would all have to be kept in sync by hand. The table's box does not move
 * when it scrolls, so this only has to run on paint and on resize.
 */
function placeStackWindow(): void {
  const main = document.querySelector('.main');
  if (!main) return;
  const r = main.getBoundingClientRect();
  // the table's bottom-left corner: where the card being played waits
  // (castingHtml), just above the hand
  $app.style.setProperty('--table-left', `${Math.max(0, r.left)}px`);
  $app.style.setProperty('--table-bottom', `${Math.max(0, innerHeight - r.bottom)}px`);
  const win = document.querySelector('.stackboard.live');
  const box = win?.getBoundingClientRect();
  if (!win || !box || !(box.width > 0)) stackPin = null;
  else if (!win.classList.contains('closing')) stackLastSize = { w: box.width, h: box.height };
  if (placeStackFree(r)) return;
  $app.classList.remove('stackfree');
  // Halfway down the table you can actually SEE — the sticky prompt sits over
  // the top of `.main`, so its own box centre reads high, and the two bins the
  // window is meant to sit between are further down than that.
  const capped = document.querySelector('.stickytop')?.getBoundingClientRect().bottom ?? r.top;
  const top = Math.max(r.top, Math.min(capped, r.bottom));
  $app.style.setProperty('--table-right', `${Math.max(0, innerWidth - r.right)}px`);
  $app.style.setProperty('--table-mid', `${(top + r.bottom) / 2}px`);
  // the window's TOP is pinned while it is open (see `stackPin`): centred on
  // the mid line when it opens, it then grows downward and never re-centres
  if (box && box.width > 0) {
    const sig = `classic:${innerWidth}x${innerHeight}`;
    if (stackPin?.sig !== sig) stackPin = { sig, x: 0, y: (top + r.bottom) / 2 - box.height / 2 };
    $app.style.setProperty('--stack-top', `${stackPin.y}px`);
    $app.style.setProperty('--stack-shift', 'none');
  } else {
    $app.style.removeProperty('--stack-top');
    $app.style.removeProperty('--stack-shift');
  }
}

/**
 * Where the open stack window is, held for as long as it stays open.
 *
 * Every paint used to place it afresh: centred on a point, sized by its
 * contents (`width: max-content`), against obstacles that move as cards land.
 * So it changed size and place on every beat — 787,286 195×160 → 755,265
 * 260×203 → 755,292 260×148 inside 1.2 s in the 2026-10-03 rig — and a card
 * flying into it landed where it had been. Now it is placed ONCE, when it
 * opens, by its top-left corner, and keeps that corner until it closes (or the
 * browser window is resized: `sig`). A longer caption grows it downward;
 * nothing re-centres it, and a phase change under it does not move it.
 */
let stackPin: { sig: string; x: number; y: number } | null = null;

/**
 * The regions board: the stack window sits over the battle block of the
 * region that is NOT the focus (ui/layout.ts focusRegion) — the one part of
 * the table guaranteed idle while you read the stack. Owner, 2026-09-22:
 * "on the side of the screen that is NOT the current focus region … when
 * we're in your region casting things, it's covering my region, which isn't
 * as important." Returns false when this is not the regions board, and the
 * classic arithmetic runs instead.
 */
/** the battle band of the region that is NOT the focus — the idle part of
 * the regions board, where the stack window and the card being played both
 * live. Null off the regions board, or when the band has no width. */
function idleBand(): DOMRect | null {
  if (!NET) return null;
  const focus = focusRegion(h.state, NET.seat);
  const band = [...document.querySelectorAll<HTMLElement>('.lboard .lfight')]
    .find(el => Number(el.dataset['region']) !== focus);
  const r = band?.getBoundingClientRect();
  // an idle band collapses to a line between the regions: a width is enough
  return r && r.width > 0 ? r : null;
}

function placeStackFree(table: DOMRect): boolean {
  const r = idleBand();
  if (!r) return false;
  const focus = NET ? focusRegion(h.state, NET.seat) : 0;
  const win = document.querySelector('.stackboard.live')?.getBoundingClientRect();
  if (win && win.width > 0) {
    // NOT keyed on the focus region. Playing your last haste card ends the
    // step on its own, the battle opens, the focus moves — and a window keyed
    // on it jumped across the table with that card still in it (2026-10-03
    // rig: 755 → 168 mid-beat). An open window stays where it is; the next one
    // opens over whatever band is idle by then.
    const sig = `regions:${innerWidth}x${innerHeight}`;
    if (stackPin?.sig !== sig) {
      // keep the window inside the table column: it is at most 3 cards wide
      const half = 140;
      const x = Math.max(table.left + half, Math.min(table.right - half, (r.left + r.right) / 2));
      const y = (r.top + r.bottom) / 2;
      // Owner, 2026-09-30: the inactive region stays its home, but the window
      // must not sit on what is in that region — "do the same thing with the
      // stack" as the card being played. The band's centre is the preference;
      // the window goes to the nearest spot that covers nothing (ui/freespot.ts).
      const at = freeSpot(tableArea(table), win.width, win.height,
        // the card being played is NOT avoided: it is placed after this and fits
        // around the stack, so the two never chase each other across paints
        tableBoxes('.stackboard, .castpending'), { x: x - win.width / 2, y: y - win.height / 2 });
      stackPin = { sig, x: at.x, y: at.y };
    }
    $app.style.setProperty('--stack-x', `${stackPin.x}px`);
    $app.style.setProperty('--stack-y', `${stackPin.y}px`);
  }
  // the window wears the focus region's colour, like the ring round its L
  $app.dataset['ring'] = String(focus);
  $app.classList.add('stackfree');
  return true;
}

/** the base card width in force — `--cw` off the root, which the 1100px media
 * query changes — read live so the fit pass never argues with the stylesheet */
function baseCardWidth(): number {
  // test/ui-driver.ts answers getComputedStyle with a proxy whose every
  // property is '' — including getPropertyValue — so ask before calling
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const v = cs && typeof cs.getPropertyValue === 'function' ? parseFloat(cs.getPropertyValue('--cw')) : NaN;
  return Number.isFinite(v) && v > 0 ? v : 78;
}

/** the part of the table a floating window may use: `.main`, below the
 * sticky strip that sits over its top */
function tableArea(m: DOMRect): Rect {
  const top = Math.max(m.top, document.querySelector('.stickytop')?.getBoundingClientRect().bottom ?? m.top);
  return { l: m.left, t: top, r: m.right, b: m.bottom };
}

/** Everything on the table a floating window must not cover: every card,
 * slot, resource, button, image, run of text and the other floating windows
 * (`skip` names the window being placed, so it does not avoid itself). Text
 * is measured as the TEXT, not its element, so a wide block with a short
 * label in it does not wall off the empty half beside the words. */
function tableBoxes(skip: string): Rect[] {
  const main = document.querySelector('.main');
  const boxes: Rect[] = [];
  const add = (r: DOMRect): void => { if (r.width > 0 && r.height > 0) boxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom }); };
  document.querySelectorAll('.main .card, .main .slot, .main .rescard, .main button, .main img, .main .life, .stackboard, .castpending .stackcard, .lseen')
    .forEach(el => { if (!el.closest(skip)) add(el.getBoundingClientRect()); });
  if (main && typeof document.createTreeWalker === 'function' && typeof document.createRange === 'function') {
    const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent?.trim() || n.parentElement?.closest('.card, .slot, button')) continue;
      range.selectNodeContents(n);
      add(range.getBoundingClientRect());
    }
  }
  return boxes;
}

/**
 * The card being played (castingHtml) waits on the table while its choices
 * are made — and must cover NOTHING. Owner, 2026-09-30: "the little 'being
 * cast' window can't overlap anything! It's impossible to see right now." The
 * fixed bottom-left corner sat on the regions board's own units — on the very
 * unit the Vengeance tax was asking to sacrifice. Its home is now a
 * preference (the idle band on the regions board, the corner on classic):
 * ui/freespot.ts picks the nearest spot that overlaps nothing on the table
 * (or, on a board with no room at all, the one that covers least).
 * Runs after placeStackWindow, because the stack window is one of the things
 * it avoids.
 */
function placeCasting(): void {
  const card = document.querySelector('.castpending .stackcard');
  const main = document.querySelector('.main');
  const cr = card?.getBoundingClientRect();
  if (!card || !main || !cr || !(cr.width > 0)) { $app.classList.remove('castfree'); return; }
  const area = tableArea(main.getBoundingClientRect());
  // Owner, 2026-09-30 (a screenshot with an arrow from the corner to the
  // stack): "This should be over here … basically where the stack should be,
  // over to the side". On the regions board its home is the idle band, like
  // the stack's; the stack is already placed and is an obstacle, so the card
  // lands right beside it. The classic board keeps the table's bottom-left.
  const band = idleBand();
  const prefer = band
    ? { x: (band.left + band.right - cr.width) / 2, y: (band.top + band.bottom - cr.height) / 2 }
    : { x: area.l + 14, y: area.b - 14 - cr.height };
  const at = freeSpot(area, cr.width, cr.height, tableBoxes('.castpending'), prefer);
  $app.style.setProperty('--cast-x', `${at.x}px`);
  $app.style.setProperty('--cast-y', `${at.y}px`);
  $app.classList.add('castfree');
}

/** after a paint and on any resize: size the regions board's zones to their
 * boxes (ui/layout.ts fitBoard), then park the stack window. The fit runs
 * FIRST because the window is placed against a band the fit may move. */
function relayout(): void {
  fitBoard(document, baseCardWidth()); ringBoard(document, motionOn());
  placeStackWindow();
  placeCasting();
  // CT-369: the pick dialog is centred in the window left of the rail
  if (document.querySelector('.overlay.pickover')) {
    $app.style.setProperty('--pick-railclear',
      `${railClearance(innerWidth, document.querySelector('#app > .side')?.getBoundingClientRect() ?? null)}px`);
  }
  // the windows placed above are arrow endpoints (the stack, the card being
  // played): an arrow measured before they moved points at where they were
  repaintArrows();
}
addEventListener('resize', relayout);
/* the table's box changes without a paint or a window resize: the tucked hand
 * dock grows on hover, the action bar's contents change height. A board that
 * must never scroll has to notice. Re-armed on `.main` after every paint. */
const tableWatcher: ResizeObserver | null = typeof ResizeObserver === 'function'
  ? new ResizeObserver(() => { relayout(); zoomCheck(); }) : null;

/** the rows on the visual stack right now: the real stack, then the beats,
 * then (CR D6.12) whatever is mid-resolution — off the rules stack, still happening */
const visualStack = (now = Date.now()): ReturnType<typeof stackRows> =>
  stackRows(h.state.stack, flashQueue, now, h.state.resolving ?? null);

/** A stack item by id, flashed ones included — the focus viewer, the arrows
 * and the target labels all address items by id and must not go blank the
 * moment an item's beat is the only reason it is on screen. */
function stackItemById(id: number): StackItem | undefined {
  return h.state.stack.find(i => i.id === id)
    ?? visualStack().find(r => r.item.id === id)?.item;
}

const $app = document.getElementById('app')!;
/** art path for a card: the registry's per-card image when it has one
 * (fixes e.g. 'Unit Token' → 'Generic-Unit.jpg'), else derived from the name
 * (resource faces and other non-registry art) */
const art = (name: string): string => {
  try {
    const img = getCard(name).image;
    if (img) return artUrl(img);
  } catch { /* not a registry card (resource faces etc.) — fall through */ }
  return artUrl(name.replace(/ /g, '-') + '.jpg');
};
// every face-down card (the opponent's hand, a card flying out of it, the
// lesson figures) wears the game's own back; style.css reads it as a var.
// Absolute, because a relative url() inside a custom property resolves
// differently from browser to browser. A look, not a load-bearing fact, so a
// page (or a test's stub DOM) that cannot take it still boots.
try {
  document.documentElement.style.setProperty('--cardback', `url("${new URL(art('Cardback'), location.href).href}")`);
} catch { /* no stylesheet to feed: the backs keep their drawn weave */ }

/** the game's REAL icon (element pip, cost circle, marker) as an inline img —
 * alt = the name, because the topbar shows the icon with no word beside it */
const elIcon = (name: string): string => elIconOf(name, name);

// card-text icon/markup formatting lives in ./cardtext.ts (iconizeText) so it
// can be tested — see 122-cardtext-markup. main.ts imports it with the other text helpers.

const q = () => new E(h.state);

/**
 * CR D6.8 — THE CARD AN ENTITY IS, for anything that SHOWS it.
 *
 * The engine deliberately never rewrites `Entity.card` (CR 201.5): that stays the PHYSICAL card
 * — the one that bins, is erased and belongs to a deck (ruling 1) — and the
 * face it currently wears lives in `Entity.copies`, behind `E.nameOf`. Every
 * surface that reads the card's TEXT already went through `E.nameOf`
 * (ui/cardtext.ts `entityTextBox`), which is exactly why a Borrower of Forms
 * showed the borrowed name over its own art: the box asked the face and the
 * `<img>` asked the cardboard.
 *
 * So: whatever the client shows a player as "this card" — art, alt text, the
 * art fallback, the inspector — reads THIS. It is `E.nameOf` and nothing else,
 * which is what keeps it from over-applying: a face with no `name` facet
 * (Ancient One projects `statics`/`activated`/`behavior` only) is not an
 * identity at all, so `nameOf` returns the entity's own name and the Ancient
 * One keeps its own portrait, which is the whole point of that card.
 *
 * What deliberately does NOT read this: the base-stat plate in `unitHtml`,
 * which reads `Entity.card`'s printed numbers on purpose so the copy's live
 * stats show green over the cardboard's own pair. The owner asked for the art
 * to follow the face *and* for that marking to stay ("the little note at the
 * bottom and the green power/defense is great to mark it as a copy"), and
 * those two asks pull in opposite directions on this one line.
 */
const faceOf = (u: Entity): string => q().nameOf(u);

// ── CR 403.1: the cache zone ───────────────────────────────────────────────
/** `seat`'s cache. The field is optional/additive (older saves have none), so
 * it is always read through the engine query rather than off PlayerState. */
const cacheOf = (seat: Seat): CachedCard[] => q().cache(seat);
/** the card name at `index` of `seat`'s `zone` — the cache holds ENTRIES, not
 * bare names, so every cross-zone read goes through here */
function zoneCardName(seat: Seat, zone: ModZone, index: number): string | undefined {
  if (zone === 'cache') return cacheOf(seat)[index]?.card;
  return h.state.players[seat]![zone][index];
}
/** human name of a mod source zone, for prompts */
const zoneLabel = (z: ModZone): string => (z === 'bin' ? 'the bin' : z === 'cache' ? 'the cache' : 'hand');


/** Every engine action funnels through act(). The focus
 * pin reads this to tell a MOVE from a LOOK: a click that reaches act() was
 * playing the game, not reading a card. */
let actCount = 0;

function act(a: Action): void {
  /**
   * CR D2.8 / BL-30 — THE ALLY MISCLICK GUARD, at the one door every intent goes
   * through.
   *
   * The owner, 2026-08-26: *"it might be nice to add a small warning if they
   * select two of their own units (Did you mean to target allies with this
   * spell? Yes or No, rechoose targets)."*
   *
   * ⚠ HERE AND NOT AT THE OPTION BUTTONS, deliberately. A target is answerable
   * from at least seven places in this file — the prompt bar's buttons, a
   * click on the board, the card strip, a cached card, the bin — and CT-135's
   * lesson is that a list of sites hand-maintained across a file this size
   * loses one. `act()` is the choke point: every `decide` passes through it,
   * so the guard cannot be walked around by a route somebody adds later.
   *
   * `confirm` and not `warning`: CR D7.1's warning says "this will do nothing" and
   * has never wanted a dialogue. See DecisionOption.confirm.
   */
  if (a.type === 'decide' && typeof a.choice === 'number' && ui.confirmTarget !== a.choice) {
    const ask = h.state.decision?.options[a.choice]?.confirm;
    if (ask) { ui.confirmTarget = a.choice; render(); return; }
  }
  actCount++;
  // you are demonstrably at the keyboard — stop counting down to the thump.
  // The next obligation to ARRIVE re-arms it (soundPass).
  disarmIdle();
  // The server is authoritative — send the intent and wait for the pushed
  // update (or an 'error'). Nothing is ever applied locally: there used to be
  // a second arm here that did, for hotseat, and it was the reason `h` could
  // be something other than a NetBackend at all.
  if (!NET) return;
  // CR D2.1: your seat — or either of them, on a screen that is playing both.
  // The server that serves both halves accepts both; the real one has one
  // socket per seat and would refuse, so this stays a client-side gate.
  // spec 27: at a table a player only ever acts for their own seat, so an action built for
  // another (a builder that read the battle's first attacker) is theirs, never a dead click
  if (!bothSeats() && a.seat !== NET.seat && tbl.isTableGame(h.state)) a = { ...a, seat: NET.seat } as Action;
  if (!bothSeats() && a.seat !== NET.seat) { uiError = 'not your seat'; playCue('error'); return; }
  // [59] this state has already been spent — by a click a frame ago, by an
  // automatic pass, or by a cast-cancel undo. A second intent for it is
  // either refused ("you do not have priority") or, worse, applied to a
  // window that is no longer the one the player was looking at.
  if (ui.sentFor === h.state.actionCount) return;
  if (isPlay(a)) ui.acted[a.seat] = { step: stepKey(), count: h.state.actionCount };
  // CR 703.2a / CT-253: Ctrl held or the hold toggle on — the action asks to
  // keep priority. Here, at the one door, so no route can send without it.
  if (holdPriorityOn() && h.state.phase === 'battle') a = withHoldPriority(a);
  barNotices = []; barNoticesUnder = null;   // the player's next action puts the notice line away
  NET.do(a);
  uiError = '';
}

/** Everything a seat sends that is not a PLAY: ending a step, passing,
 * answering a question somebody else's card asked, conceding, the sandbox's
 * own levers. What is left — a card, a mod, a prophecy, an ability, a
 * resource — is "doing something" for the idle-Done confirm below. */
const NOT_A_PLAY: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'doneDeploying', 'doneHaste', 'donePlanning', 'passPriority', 'decide', 'concede',
  'sandboxAdvance', 'sandboxLife', 'sandboxResources', 'sandboxSpawn',
]);
const isPlay = (a: Action): boolean => !NOT_A_PLAY.has(a.type);

/** the step a play belongs to: deployment, the haste step and the resource
 * step are each once a turn */
function stepKey(): string {
  const s = h.state;
  return `${s.turn}:${s.phase}:${s.phase === 'planning' && s.hasteDone ? 'haste' : ''}`;
}

/**
 * The owner, 2026-10-21: *"if the player takes no actions, but \*could have\*,
 * best to have a confirmation."* (ZKKX #225: Done deploying with two castable
 * cards ringed in hand; XSAP #246/#250, RTPE #256: the haste step's Done
 * pressed three times out of three over a legal haste play.)
 *
 * "Could have" is the legal list itself — any play the engine offers this seat
 * besides the Done — never a hand-kept list of cards. "Has not acted" is this
 * screen's own mark (`ui.acted`), so a page reloaded mid-step asks once more
 * than it strictly needs to, and never once less.
 */
function idleWithPlays(seat: Seat): boolean {
  const m = ui.acted[seat];
  if (m && m.step === stepKey() && h.state.actionCount > m.count) return false;
  return legalFor(seat).some(isPlay);
}

/** Done deploying needs a second click: a playable cached card (which the bar
 * names), or no play made yet while one is on offer */
const deployNeedsConfirm = (seat: Seat): boolean =>
  playableCached(seat).length > 0 || idleWithPlays(seat);

// ── #4: always-cancelable casting ─────────────────────────────────────
/** The pending decision belongs to a PRE-COMMIT cast chain of the viewer's
 * own (X / cast cost / target stages before the item reaches the stack, plus
 * pre-resolve haste/deploy casts). While it is pending nobody else can act,
 * so unwinding the chain (the originating play/cast/activate action and the
 * decide answers so far) takes nothing away from the opponent. Trigger
 * targeting (kind 'triggered') is mandatory — never cancelable. */
function cancelableCast(): boolean {
  const s = h.state;
  const sus = s.suspension, dec = s.decision;
  if (!dec || !sus) return false;
  const seat = bothSeats() ? dec.seat : NET!.seat;
  // CR D4.2: picking a burst's next token is part of the same pre-commit cast
  if (sus.type === 'burstPick') return dec.seat === seat && sus.seat === seat;
  if (sus.type !== 'cast') return false;
  if (sus.item.kind === 'triggered') return false;
  return dec.seat === seat && sus.item.controller === seat;
}
/** The server rewinds a cast-cancel, and it verifies this same predicate. */
function canCancelNow(): boolean { return cancelableCast(); }
function startCastCancel(): void {
  if (!canCancelNow() || !NET) return;
  ui.rampTo = null;   // CR D7.2b: taking the cast back ends any ramp that was running
  // the server undoes ONE of my actions per message — chain them until the
  // whole pre-commit cast is unwound (maybeCancelChain drives the rest). There
  // used to be a second arm here that rewound a local snapshot stack instead,
  // for hotseat; `snaps` existed for it and for nothing else.
  ui.cancelling = true;
  ui.cancelAt = h.state.actionCount;
  NET.undo();
}
/** one follow-up undo per received server state while a cast-cancel runs */
function maybeCancelChain(): void {
  if (!NET || !ui.cancelling) return;
  if (!cancelableCast()) { ui.cancelling = false; return; }
  if (h.state.actionCount === ui.cancelAt) return;   // still waiting on the last undo
  ui.cancelAt = h.state.actionCount;
  NET.undo();
}
/* ── CR D7.2b/CT-162: spending a dialled X ────────────────────────────────
 *
 * Shaped on the cast-cancel chain above, and for the same reason: the engine
 * takes one answer per state, so "pay 5" is five answers and over a socket
 * each one has to wait for the state the last one produced. Hotseat applies
 * locally and synchronously, so it runs the whole ramp in the click.
 *
 * ⚠ IT TERMINATES THREE WAYS, and the third is the one that matters. It stops
 * at the dialled X; it stops when the engine stops offering "pay one more"
 * (CR 111.6b's floor, or the mana reserve this client cannot see); and it stops when
 * a payment goes out and the RECEIPT does not move. Without that last one a
 * server that accepts an answer and changes nothing is a machine-speed send
 * loop — the same failure `ui.autoAt` exists to prevent for the auto-pass.
 */
function rampStep(): void {
  const r = costRamp(h.state.decision);
  ui.rampDone = r.done;
  act({ type: 'decide', seat: r.seat, choice: r.payIndex });
}
/** stop where we are: CR 702.6b's own "That's enough", pressed for the player */
function rampStop(): void {
  const r = costRamp(h.state.decision);
  if (r.active && r.doneIndex >= 0) act({ type: 'decide', seat: r.seat, choice: r.doneIndex });
}
function startCostRamp(to: number): void {
  ui.rampTo = null;
  const r = costRamp(h.state.decision);
  if (!r.active) return;
  if (to <= r.done || r.payIndex < 0) { rampStop(); return; }
  if (!NET) {
    // applied locally, `act()` settles before it returns, so the next question
    // of the loop is already on `h.state` — walk the whole ramp here
    for (let g = 0; g < 200; g++) {
      const cur = costRamp(h.state.decision);
      if (!cur.active || cur.done >= to || cur.payIndex < 0) break;
      rampStep();
      if (costRamp(h.state.decision).done <= cur.done) break;   // it did not move
    }
    rampStop();
    return;
  }
  ui.rampTo = to;
  ui.rampAt = h.state.actionCount;
  rampStep();
}
/** one follow-up payment per received server state while a ramp runs */
function maybeCostRamp(): void {
  if (!NET || ui.rampTo === null) return;
  const r = costRamp(h.state.decision);
  if (!r.active) { ui.rampTo = null; return; }
  if (h.state.actionCount === ui.rampAt) return;      // still waiting on the last one
  if (r.done <= ui.rampDone) { ui.rampTo = null; return; }   // the receipt did not move
  const to = ui.rampTo;
  ui.rampAt = h.state.actionCount;
  if (r.done >= to || r.payIndex < 0) { ui.rampTo = null; rampStop(); return; }
  rampStep();
}

/** CR 803.5d/BL-47: an ordered {Burst} cast is being built and at least one
 * token has been picked — so there is a pick for "↶ Undo last pick" to take
 * back. Read off the same suspension burstStripHtml draws. */
function burstPicked(): boolean {
  const sus = h.state.suspension;
  if (sus?.type === 'burstPick') return sus.aimed.length > 0;
  if (sus?.type !== 'cast' || !sus.item.burstRest) return false;
  // #322: in a firstPick cast the first pick IS the click that cast the group,
  // so while it is aimed the one step back is the whole cast — Start over
  return !(sus.item.burstRest.askLast && sus.item.burstRest.aimed.length === 0);
}
/** an ordered {Burst} cast is under construction at all (first question included) */
function burstBuilding(): boolean {
  const sus = h.state.suspension;
  return sus?.type === 'burstPick' || (sus?.type === 'cast' && !!sus.item.burstRest);
}
/** the ✕ Cancel button for the current pre-commit cast decision, if any.
 *
 * BL-47: for a Burst it is "↺ Start over" — the owner, 2026-10-16: start over
 * is cancel only, the whole group taken back (CR D4.2: "Burst cancelled
 * whole") — and beside it "↶ Undo last pick", ONE server undo, which takes
 * back the last pick or aim of this same pre-commit cast (the server's
 * cast-chain undo, rooms.ts undoForSeat; 483 proves it is accepted). */
function castCancelBtnHtml(): string {
  if (!cancelableCast()) return '';
  if (burstBuilding()) {
    return `${burstPicked() ? `<button data-btn="burstundo" title="take back the last token you picked or aimed">↶ Undo last pick</button> ` : ''}`
      + `<button data-btn="castcancel" title="take the whole burst back and choose again — your opponent has not acted yet">↺ Start over <span class="kh">(esc)</span></button>`;
  }
  return `<button data-btn="castcancel" title="take the play back — your opponent has not acted yet">✕ Cancel <span class="kh">(esc)</span></button>`;
}

// ── decision helpers ──────────────────────────────────────────────────
/* ── the board answers the question (owner, 2026-09-30) ────────────────
 *
 * *"All selections should be done by tapping/clicking the unit or player that
 * is actually on the board … rather than with a list of buttons."* WHERE each
 * option lives is ui/boardpick.ts, the one place that reads the engine's many
 * spellings of "this option is unit N"; the glow and the click below both ask
 * it, so what lights up and what answers can never disagree again. This used
 * to be `decisionOptionIndex`, which answered only `targets` questions and
 * only for a value spelled exactly as a TargetRef — Wraith's ally, every
 * sacrifice asked as a path, every hand discard was dead on the board.
 */
interface Picks { dec: Decision; subjects: Subject[]; board: Map<string, number[]>; verbs: Map<number, string> }
let picksMemo: (Picks & { st: GameState }) | null = null;
/** the open decision's option subjects and board index, or null */
function picks(): Picks | null {
  const dec = h.state.decision;
  if (!dec) return null;
  if (picksMemo && picksMemo.st === h.state && picksMemo.dec === dec) return picksMemo;
  const subjects = optionSubjects(dec, h.state);
  picksMemo = {
    st: h.state, dec, subjects,
    board: boardIndex(dec, h.state, subjects),
    verbs: pickVerbs(dec, h.state, subjects),
  };
  return picksMemo;
}
/** the word a glowing card wears when the question's options do different
 * things ("Keep", "Discard", "Sacrifice"), or '' */
function pickVerb(key: string): string {
  const P = picks();
  if (!P) return '';
  return [...new Set(pickIndexes(key).map(i => P.verbs.get(i)).filter((v): v is string => !!v))].join(' / ');
}
/** a mod strip that answers the open question ("erase one of my mods") takes
 * the click itself, and glows; any other mod strip is part of its unit */
const modPickAttrs = (id: EntityId): string =>
  pickable(`mod:${id}`) ? ` data-act="mod" data-id="${id}"` : '';
/** CR 102.3b: the units an earlier chooser in the asking effect picked, memoised per state */
let chosenMemo: { st: GameState; units: Map<EntityId, Seat> } | null = null;
/** "Gember's pick" / "Your pick" across a unit an earlier chooser picked, or '' */
function chosenTag(id: EntityId): string {
  if (!chosenMemo || chosenMemo.st !== h.state) chosenMemo = { st: h.state, units: earlierUnits(h.state) };
  const seat = chosenMemo.units.get(id);
  if (seat === undefined) return '';
  return NET && seat === NET.seat ? 'Your pick' : `${h.state.players[seat]!.name}'s pick`;
}
/** CR 102.3b: the earlier choosers' picks, as a line at the front of a prompt bar */
function earlierHtml(): string {
  const note = earlierNote(h.state, NET ? NET.seat : null);
  return note ? `<span class="earlier">${esc(note)}</span>` : '';
}
/** the option indexes a click on this board element answers */
const pickIndexes = (key: string): number[] => picks()?.board.get(key) ?? [];
/** CR D7.1's "this will do nothing" for the option(s) behind a board element */
function pickWarning(key: string): string {
  const dec = picks()?.dec;
  return dec ? pickIndexes(key).map(i => dec.options[i]!.warning).filter(Boolean).join(' · ') : '';
}
/** does this board element answer the open question? (the glow) */
const pickable = (key: string): boolean => pickIndexes(key).length > 0;

/**
 * A click on the board, offered to the open question first. True when it
 * answered (or narrowed to a choice between several options on one thing,
 * which the bar then asks with scans — never with names).
 */
function pickOnBoard(key: string): boolean {
  const dec = h.state.decision;
  if (!dec) return false;
  // BL-25/CR D7.2: a counter pick sends the (unit, amount) option the stepper
  // is dialled to, not the first option naming the unit
  if (key.startsWith('unit:')) {
    const id = Number(key.slice(5)) as EntityId;
    const split = counterSplitView(dec, ui.ctrSplit);
    if (split.active) {
      // the dial on the unit is the answer; the unit itself flips all and none
      if (split.units.includes(id)) ui.ctrSplit = stepSplit(dec, ui.ctrSplit, id, 'toggle');
      return split.units.includes(id);
    }
  }
  const idx = pickIndexes(key);
  if (!idx.length) return false;
  if (idx.length === 1) { ui.boardPick = null; act({ type: 'decide', seat: dec.seat, choice: idx[0]! }); return true; }
  ui.boardPick = { dec: dec.id, key };
  return true;
}

/** #3: when a decision option refers to a LIVE entity, its button/card pings
 * that unit on the board on hover (data-ping) and feeds the focus preview
 * (data-previd). Options without a live entity degrade to nothing. */
function pingAttrs(o: { value: unknown }): string {
  // the judgement (which option values name a live entity, per decision kind)
  // is ui/inspect.ts optionPingId, where BL-24's collision is tested: CR 602.6's
  // formation-slot options carry slot INDEXES, which are not entity ids
  const id = optionPingId(o.value, h.state.decision?.kind, !!h.state.decision?.pickSet);
  if (id === null || !h.state.entities[id]) return '';
  return ` data-ping="${id}" data-previd="${id}"`;
}

/* ── BL-25/CR D7.2: the counter-removal quantity stepper ──────────────────
 *
 * The owner: "it's just not clear that it wants you to click the unit. It
 * needs to say that. Plus maybe a counter with up/down arrows … or an 'All'
 * button which jumps the count to the max (WITHOUT auto submitting)".
 *
 * Every judgement — which decisions get one, the floor, the ceiling, what −/+/
 * All do, and which option index a unit click sends — is in ui/inspect.ts and
 * tested in test/124-counter-stepper. This is the drawing and the wiring only.
 */

/** the count the stepper is showing for the LIVE decision. A new decision id
 * resets it: an amount dialled for one menu is not an answer to the next
 * question, and a stale 6 over a menu that now caps at 2 would silently take
 * 2 while the bar still said 6. */
function counterCount(): number {
  const dec = h.state.decision;
  if (!dec) return 1;
  if (ui.counterFor !== dec.id) { ui.counterFor = dec.id; ui.counterCount = counterStepper(dec, 1).count; }
  return counterStepper(dec, ui.counterCount).count;
}

/** the bar half of a counter cost built on the board: the running total, All
 * and None, and Pay — the only one that answers (ui/countersplit.ts) */
function counterSplitBarHtml(dec: Decision): string {
  const v = counterSplitView(dec, ui.ctrSplit);
  const full = v.counts.every((n, i) => n === v.caps[i]);
  const quiet = v.variable && v.soFar + v.total === 0;
  return `<span class="ctrsplitbar">
    <span class="ctrhint">${pointerCanHover() ? 'Set' : 'Tap'} how many come off each glowing unit</span>
    <button data-btn="ctrfill"${full ? ' disabled' : ''}>All</button>
    <button data-btn="ctrnone"${v.total ? '' : ' disabled'}>None</button>
    <button data-btn="ctrpay" class="${quiet ? 'declinebtn' : 'commitbtn'}"${v.canPay ? '' : ' disabled'}>${esc(v.payLabel)}</button>
    ${v.note ? `<span class="ctrnote">${v.canPay ? '⚠ ' : ''}${esc(v.note)}</span>` : ''}
  </span>`;
}

function counterStepperHtml(dec: Decision): string {
  const v = counterStepper(dec, counterCount());
  if (v.mode === 'none') return '';
  const btn = (act: string, txt: string, on: boolean, title: string): string =>
    `<button data-btn="${act}" title="${esc(title)}"${on ? '' : ' disabled'}>${txt}</button>`;
  // the 'amount' shape has no unit to click (the effect already fixed it), so
  // it needs a confirm of its own; the 'pick' shape's confirm IS the unit
  const take = v.mode === 'amount' && counterAmountIndex(dec, v.count) >= 0
    ? ` ${btn('ctrtake', `Take ${v.count}`, true, 'answer with this many')}` : '';
  // styled inline: ui/style.css belongs to another change in flight, and the
  // stepper needs nothing a class would give it that three declarations don't
  return `<span class="ctrstep" style="display:inline-flex;align-items:center;gap:.2em;white-space:nowrap">${
    v.hint ? `<span style="color:var(--dim)">${esc(v.hint)}</span> ` : ''}${
    btn('ctrdown', '−', v.canDown, 'one fewer')}<b style="min-width:1.2em;text-align:center">${v.count}</b>${
    btn('ctrup', '+', v.canUp, 'one more')}${
    btn('ctrall', `All (${v.max})`, v.canAll, 'set the count to the most this can take — it does NOT submit')}${take}</span>`;
}

/* CT-34/CR D7.2e — the CR 608.6a elective damage-split ticker.
 *
 * Owner report #100: "The damage distribution UI is terrible and confusing.
 * Better would to have a ticker counter thing on each unit that you click
 * up/down and they always are forced to sum to the amount of damage you have."
 *
 * Every judgement — the floor, the ceiling, the clamp, which victims the
 * strike has, which option index a number sends, and why a submit is refused —
 * is in ui/inspect.ts and tested in test/126-assign-split. This is the drawing
 * and the wiring only, for the same reason BL-25 was lifted out of here: a
 * decision that only exists in main.ts is reachable only by playing a whole
 * game over a websocket, and nobody writes that test.
 */

/* CR D7.2a — THE NUMERIC ENTRY BAR.
 *
 * `kind: 'number'` is the one decision whose `choice` is the VALUE and not an
 * index (see `NumericEntry` in types.ts). Prediction Prophet is the card that
 * needed it: "predict your life total" takes ANY number, and an option list
 * running `0 … life + 5` was an engine cap wearing the card's clothes.
 *
 * The affordance is a typed box FIRST and a dial second, and that order is the
 * whole point — a range with no ceiling is not reachable by clicking `+`. The
 * box is the thing that makes "any number" true for the player and not merely
 * true in the engine. The judgement (clamping, the quick picks, what the
 * arrows do, and the refusal message) lives in ui/inspect.ts beside the other
 * two steppers, so it is testable without playing a whole game over a socket.
 */

/* CR D7.2/CT-162 — THE VARIABLE-COST RAMP.
 *
 * Owner report #147, room ZSPG action 62, on a Flesh Tithe ("[Pay X life],
 * create an X/X unit"): *"Pay X life effects should also have the up/down
 * arrows and the ability to type a number. I accidentally went too far and had
 * to hit cancel."* The log is the proof — thirteen consecutive
 * `Ben loses 1 life (Flesh Tithe (cost))` lines, then `X = 13`, then a play he
 * had to unwind. The word carrying the report is **also**: CR D7.2a's numeric
 * entry already exists two functions below, and this question never got it.
 *
 * ⚠ WHY IT DID NOT, AND WHY THE FIX IS SHAPED LIKE THIS. A variable cost is
 * not a number question. `E.collectCastCosts` loops, and every turn of the
 * loop raises a fresh `kind: 'targets'` decision offering ONE option — "Pay 1
 * more life" — plus CR 702.6b's "That's enough — X = n". Each answer is committed on
 * the spot (a life point is counted into X then, and the X life is lost as one
 * change when X closes — report 273) and cannot be taken back short of cancelling the cast, which is
 * exactly what the owner had to do. `castCostOptions` cannot collapse the loop
 * either: it is what re-asks CR 111.6b ("never your last life") before every single
 * point, and CR 705.3b gives `payMana` the same shape for the same reason.
 *
 * So the DIAL is client-side and the payment is still the engine's loop:
 * `numDec()` dresses the live cost question as the `NumberDecisionLike` the numeric entry (CR D7.2a) already knows how to draw, and `startCostRamp` spends the answer one point
 * at a time. That is the whole point of doing it here rather than writing a
 * second stepper — the box, the arrows, the quick picks, the Enter key,
 * `snapshotViewport`'s caret rescue and `rewireInputs`'s listeners are the
 * numeric entry's (CR D7.2a), unchanged.
 *
 * The dial reads the TOTAL X, floored at what is already paid: down is free
 * because nothing is spent until Confirm, and the floor is honest because a
 * committed point cannot come back. That is the "and had to hit cancel" half — an overshoot
 * is no longer reachable, because the number is read before it is spent
 * (CR D7.2, which every other stepper in this file already carries).
 *
 * DERIVED, NOT ENUMERATED: the ramp is recognised by the OPTION VALUE the
 * engine sends (`payLife1` / `payMana1` — `castCostOptions`'s two
 * single-option arms), never by a card name or a cost kind. A third iterated
 * scalar cost added tomorrow gets the dial by writing its option, which is the
 * same discipline `counterPickValue` and `partitionOptions` already use.
 */
interface CostRampView {
  /** the pending decision really is a one-point-at-a-time variable cost */
  active: boolean;
  seat: Seat;
  /** option index of "pay one more", or -1 when nothing more can be paid */
  payIndex: number;
  /** option index of CR 702.6b's "That's enough", or -1 below the cost's floor */
  doneIndex: number;
  /** X so far — the engine's OWN receipt off the suspension, never parsed out
   * of the prompt and never counted by this client */
  done: number;
  /** the largest total this dial may show. See `costRamp` for why life is
   * exact and mana is an upper bound. */
  max: number;
  unit: 'life' | 'mana';
  /** what the ramp is spending, for the button and the tooltip */
  noun: string;
}

const NO_RAMP: CostRampView = {
  active: false, seat: 0, payIndex: -1, doneIndex: -1, done: 0, max: 0, unit: 'life', noun: '',
};

/** the two iterated scalar costs `castCostOptions` offers one point at a time
 * (CR 702.6b for life, CR 705.3b for mana), keyed by the value shape they send */
const RAMP_KEYS = [
  { key: 'payLife1', unit: 'life' as const, noun: 'life' },
  { key: 'payMana1', unit: 'mana' as const, noun: 'mana' },
];

function costRamp(dec: Decision | null | undefined): CostRampView {
  if (!dec || dec.kind !== 'targets') return NO_RAMP;
  const has = (v: unknown, k: string): boolean => !!v && typeof v === 'object' && k in (v as object);
  const row = RAMP_KEYS.find(r => dec.options.some(o => has(o.value, r.key)));
  if (!row) return NO_RAMP;
  // the receipt. `E.costPaidSoFar` writes it onto the part the suspension
  // carries, and server/view.ts hands the whole cast suspension to the
  // seat that must answer — so this is the engine's own number, not a tally
  // this client kept. No suspension, no ramp: guessing X would be worse than
  // the wall of clicks it replaces.
  const sus = h.state.suspension;
  if (!sus || sus.type !== 'cast' || sus.stage !== 'cost') return NO_RAMP;
  const paid = sus.item.parts[sus.partIndex]?.costPaid;
  const done = (row.unit === 'life' ? paid?.life : paid?.mana) ?? 0;
  // ⚠ THE CEILING IS A DISPLAY BOUND, AND THE RUN DOES NOT TRUST IT. Life is
  // exact — `canPayLife` is `life > n` and the loop asks it one point at a
  // time, so CR 111.6b stops the ramp at 1 life and never below. Mana is an UPPER
  // bound: `castCostOptions` subtracts `activationManaReserve(item)`, which is
  // private to the engine, so a ramp aimed past it simply stops early when the
  // "pay one more" option is no longer offered. Both directions are safe
  // because the run's real terminator is the option's absence, never this.
  // Report 273: the chosen life points are not lost until X closes (one life
  // change of X), so the total still holds them — take them off the room here.
  const room = row.unit === 'life'
    ? Math.max(0, h.state.players[dec.seat]!.life - 1 - done)
    : Math.max(0, q().openMana(dec.seat));
  return {
    active: true, seat: dec.seat,
    payIndex: dec.options.findIndex(o => has(o.value, row.key)),
    doneIndex: dec.options.findIndex(o => has(o.value, 'doneCost')),
    done, max: done + room, unit: row.unit, noun: row.noun,
  };
}

/**
 * The numeric question the entry bar is drawing — the real one when the engine
 * asked a `kind: 'number'`, and the ramp dressed as one when it did not.
 *
 * This is the seam that makes "share it, do not build a second one" true: past
 * here, `numberEntry`, `stepNumberEntry`, `numberEntryHtml` and every `num*`
 * handler are the numeric entry's (CR D7.2a), and neither they nor `ui/inspect.ts` know a ramp exists.
 */
function numDec(): NumberDecisionLike | null {
  const dec = h.state.decision;
  if (dec?.kind === 'number') return dec;
  const r = costRamp(dec);
  if (!r.active) return null;
  return {
    kind: 'number', prompt: dec!.prompt,
    numeric: { min: r.done, max: r.max, suggest: r.done },
  };
}

/** the number the entry is showing for the LIVE question, clamped into the
 * range the engine actually sent */
function numberCount(): number {
  const dec = h.state.decision, nd = numDec();
  if (!dec || !nd) return 0;
  if (ui.numberFor !== dec.id) {
    ui.numberFor = dec.id;
    ui.numberCount = nd.numeric?.suggest ?? 0;    // the engine's own suggestion
  }
  return numberEntry(nd, ui.numberCount).value;
}

/** the typed box, the dial, the quick picks and the confirm. Drawn for CR D7.2a's
 * `kind: 'number'` and — CR D7.2 — for a variable cost's ramp, which is the same
 * control over the same judgement; see `numDec`. */
function numberEntryHtml(): string {
  const nd = numDec();
  const v = numberEntry(nd, numberCount());
  if (!v.active) return '';
  const sub = numberEntrySubmit(nd, v.value);
  const ramp = costRamp(h.state.decision);
  const btn = (act: string, txt: string, on: boolean, title: string, cls = ''): string =>
    `<button${cls ? ` class="${cls}"` : ''} data-btn="${act}" title="${esc(title)}"${
      on ? '' : ' disabled'}>${txt}</button>`;
  const range = v.max === null
    ? `any number from ${v.min} up — there is no ceiling`
    : `${v.min} … ${v.max}`;
  // on a ramp a quick pick at or below what is already paid is a button that
  // does nothing (the floor is honest — see costRamp): the live report's
  // "so many buttons" counted two of those
  const quick = v.quick.filter(q => !ramp.active || q.value > ramp.done).map(q =>
    `<button data-btn="numquick" data-n="${q.value}">${esc(q.label)}</button>`).join(' ');
  // CR D7.2: on a ramp the confirm is not "answer n", it is "spend up to here" —
  // and it says how many more points that is, because that is the number the
  // player is about to lose and the one the old menu never showed. Stopping
  // where you are is CR 702.6b's own option, so its label — "That's enough — X = 0
  // ⚠ X = 0 creates no unit" — is the button, warning and all: the raw option
  // is no longer drawn beside the dial (decisionBarHtml), and this is where
  // its sentence lives now.
  const more = ramp.active ? v.value - ramp.done : 0;
  const stopLabel = ramp.active && ramp.doneIndex >= 0
    ? iconizeText(h.state.decision!.options[ramp.doneIndex]!.label) : `Stop at X = ${ramp.done}`;
  const confirm = !ramp.active ? 'Confirm'
    : more <= 0 ? stopLabel
      : `Pay ${more} more ${esc(ramp.noun)} — X = ${v.value}`;
  const confirmTitle = !ramp.active ? (sub.ok ? `answer ${sub.choice}` : sub.why)
    : more <= 0 ? `stop here and play it with X = ${ramp.done}`
      : `pay ${more} more ${ramp.noun}, one point at a time, and then stop at X = ${v.value}`;
  return `<span class="numentry">
      ${btn('numdown10', '−10', v.canDown, 'ten lower')}
      ${btn('numdown', '−', v.canDown, 'one lower')}
      <input id="num-entry" type="number" inputmode="numeric" value="${v.value}"
        min="${v.min}"${v.max === null ? '' : ` max="${v.max}"`}
        title="${esc(range)}" style="width:5em;text-align:center">
      ${btn('numup', '+', v.canUp, 'one higher')}
      ${btn('numup10', '+10', v.canUp, 'ten higher')}
      ${btn('numtake', confirm, sub.ok && ui.rampTo === null, confirmTitle,
    ramp.active ? 'commitbtn' : '')}
      <span style="color:var(--dim)"> ${esc(range)}</span>
      ${quick ? `<span class="decpicks"> ${quick}</span>` : ''}
    </span>`;
}

/** the amount the ticker is showing for the LIVE question, clamped into the
 * menu the engine actually sent */
function assignCount(): number {
  const dec = h.state.decision;
  if (!dec) return 0;
  if (ui.assignFor !== dec.id) {
    ui.assignFor = dec.id;
    ui.assignCount = assignSplitStepper(dec, h.state, -Infinity).count;   // the floor
  }
  return assignSplitStepper(dec, h.state, ui.assignCount).count;
}

function assignSplitHtml(dec: Decision): string {
  const v = assignSplitStepper(dec, h.state, assignCount());
  if (v.mode === 'none') return '';
  const sub = assignSplitSubmit(dec, v.count);
  const btn = (act: string, txt: string, on: boolean, title: string): string =>
    `<button data-btn="${act}" title="${esc(title)}"${on ? '' : ' disabled'}>${txt}</button>`;
  // the whole column, so the player can SEE the sum being forced instead of
  // being told about it: what the victims in front were already given, what
  // this one is being offered, and what is left for the ones behind
  const rows = v.rows.map(r => {
    const live = r.state === 'active';
    const dim = r.state === 'behind' ? 'var(--dim)' : 'inherit';
    return `<span style="color:${dim}${live ? ';font-weight:700' : ''}">${
      esc(r.card)} <b>${r.amount}</b>${r.state === 'locked' ? ' ✓' : ''}</span>`;
  }).join('<span style="color:var(--dim)"> → </span>');
  // CR 802.16c: on a {Piercing} strike's last unit there is nobody behind — what
  // this unit does not take goes to the player
  const toFace = dec.prompt.includes('{Piercing}')
    && (!v.rows.length || v.rows[v.rows.length - 1]!.state === 'active');
  const left = `<span style="color:${v.remaining > 0 ? 'var(--dim)' : 'inherit'}">${
    v.remaining > 0 ? (toFace ? `${v.remaining} goes to the player` : `${v.remaining} still to assign behind`)
      : 'all of it assigned'}</span>`;
  const takeTitle = sub.ok ? `assign ${v.count} to this unit` : sub.why;
  return `<span class="asgstep" style="display:inline-flex;align-items:center;gap:.3em;flex-wrap:wrap">${
    v.hint ? `<span style="color:var(--dim)">${esc(v.hint)}</span>` : ''}${
    rows ? `<span style="display:inline-flex;align-items:center;gap:.2em">${rows}</span>` : ''}${
    btn('asgdown', '−', v.canDown, `one fewer (floor ${v.min} — lethal to this unit)`)}<b style="min-width:1.4em;text-align:center">${v.count}</b>${
    btn('asgup', '+', v.canUp, 'one more')}${
    btn('asgall', `All (${v.max})`, v.canAll, 'give this unit everything left — it does NOT submit')}${
    btn('asgtake', `Assign ${v.count} of ${v.total}`, sub.ok, takeTitle)}${
    v.defaultIndex >= 0 ? ` ${btn('asgdefault', 'Default split', true, 'share front-to-back, the whole column in one click')}` : ''
    } ${left}</span>`;
}

/**
 * What `seat` may do, according to whoever is serving this game.
 *
 * CR D2.1 — THE LIST SAYS WHOSE EACH ACTION IS, so this does not have to know what
 * kind of client it is. Every Action carries `seat`. The real server computes
 * and pushes only MY actions (the opponent's depend on cards I may not see, so
 * they cannot be computed here), and filtering a list that is already all mine
 * is exactly today's behaviour: everything for my seat, nothing for theirs. A
 * server that serves both halves sends both, and both seats become playable
 * with nothing here branching on it.
 *
 * It used to read `if (NET) … else legalActions(h.state, seat)`, which asked
 * "is this the hotseat client?" to answer "is there another seat here?" — true
 * together only by accident of there being exactly one caller of each kind.
 */
function legalFor(seat: Seat): Action[] {
  return NET ? NET.legal.filter(a => a.seat === seat) : legalActions(h.state, seat);
}

/**
 * CR D2.1 — ARE BOTH SEATS BEING PLAYED ON THIS SCREEN?
 *
 * The question a handful of branches in this file actually want, and the one
 * they used to approximate by asking `!NET`. That approximation held only
 * because the hotseat client was the single thing in the world that was not a
 * NetBackend; it said "this is not the online client" and got read as "there
 * is somebody else here to act". A server running inside the page can serve
 * both halves over the ordinary net path, and then the two come apart.
 *
 * Everything that keys off this is CR D2.1b's consequence: a decision belongs to a
 * SEAT, and the seat that is not being asked may carry on deploying. Online
 * there is no such seat on this screen; the question is whether there is one.
 */
function bothSeats(): boolean { return !NET || NET.both; }

/**
 * CR D2.1/CT-46 — does the open question (if any) stop `seat` from touching the
 * board? THE one predicate behind every "a decision is up, take no input"
 * branch in this file, and the reason there is only one is that the two
 * callers do not agree and used to.
 *
 * `apply()` and `legalActions()` know that a decision belongs to a
 * SEAT (CR D2.1b): outside battle, and where answering it will not rewind the world, the
 * other seat may keep deploying. The client stayed on the old global-gate reading —
 * a bare `!!s.decision` — and so drew a board it would then refuse to use:
 * measured, seat 1's hand card still wearing its green `playable` ring, taking
 * clicks and doing nothing, with no "done deploying" button anywhere on
 * screen. A frozen board, one layer above an engine that was no longer frozen.
 *
 * ⚠ ONLINE THIS IS A NO-OP BY CONSTRUCTION, and deliberately written so that
 * it can be read as one. `server/view.ts` nulls a decision that is not yours
 * before it ever reaches this client, so a net client's `s.decision` is always
 * its own and `!!NET ||` short-circuits to exactly the old expression.
 * HOTSEAT is the only caller that can see both seats at once, and therefore
 * the only one that ever needed the distinction.
 */
function decisionFreezes(seat: Seat): boolean {
  const s = h.state;
  return !!s.decision && (!bothSeats() || decisionBlocks(s, seat));
}

/** hosts the in-progress mod (ui.modding) could legally land on — computed
 * once per render(); unitHtml highlights the units and stackBoardHtml the
 * stack items (CR 723.4), both from the same read of the legal-action list */
let modHostCache: ModHosts = { units: new Set(), stack: new Set() };
/** UZRG: units with a legal activated ability RIGHT NOW — computed once per
 * render() from the legal-action list (never re-derived), so the glow and the
 * engine cannot disagree. unitHtml draws it. */
let actCache = new Set<EntityId>();
/** BL-50: the cards the block plan being built would have refused, with the
 * engine's reason — once per render(), read by unitHtml/tokenHtml */
let placeWarnCache = new Map<EntityId, string>();
function refreshPlaceWarnings(): void {
  const b = h.state?.battle;
  const mine = !!b && b.step === 'blocks' && !NET?.spectating && !replayActive() && (bothSeats() || b.defender === NET!.seat);
  if (!mine) { placeWarnCache = new Map(); return; }
  const { send, spellTokens } = splitCounterattack(h.state, ui.send);
  placeWarnCache = placementWarnings(h.state, b.defender, blockPlan(), send, spellTokens);
}
/** the list behind it, kept so the per-unit badge can name the ability without
 * recomputing legalActions once per card on the board */
let actLegalCache: Action[] = [];
/** every seat's legal actions, unioned — the glow is drawn for whoever's unit
 * it is (both seats on screen means both boards; one seat knows only its own) */
function refreshActCache(): void {
  actLegalCache = bothSeats() ? [...legalFor(0), ...legalFor(1)] : legalFor(NET!.seat);
  actCache = activatableUnits(actLegalCache);
}
function moddingHosts(): ModHosts {
  const m = ui.modding;
  // CR 721.4a: the state is what tells a spell-token host from a unit host — the
  // engine names both in `hostId`, so without it the token would glow as a
  // "unit" and the bar would say so.
  return modHosts(m ? legalFor(m.seat) : [], m, h.state);
}

/* [59] both of these are pure over a legal-action list, and autoPassPlan needs
 * them, so the arithmetic lives in ui/inspect.ts and these just say whose
 * list to read. */
/** distinct spell tokens `seat` could cast right now (C5 pass guard) */
const castableTokenCount = (seat: Seat): number => castableTokens(legalFor(seat));
/* CR D1.3: `abilityKeys` used to live here — the client's own copy of "what
 * Pass-all snapshots on arming". The snapshot is one function now
 * (ui/battle.ts armSnapshot), and it covers every kind of option rather than
 * activated abilities alone, so there is nothing left for a local helper to
 * spell out. */

// ── #2: auto-yield to a unit's triggers (MTGO-style) ──────────────────
/** entity id → card name (display) of units whose triggers I auto-yield to;
 * persisted per room so a refresh keeps the setting */
let yieldMap = new Map<EntityId, string>();
const yieldStoreKey = (): string | null => (NET ? `algoYield:${NET.room}` : null);
function loadYield(): void {
  const k = yieldStoreKey();
  if (!k) return;
  try { yieldMap = new Map(JSON.parse(localStorage.getItem(k) ?? '[]') as [EntityId, string][]); }
  catch { yieldMap = new Map(); }
}
function saveYield(): void {
  const k = yieldStoreKey();
  if (k) localStorage.setItem(k, JSON.stringify([...yieldMap]));
}
// ── round 13: the seen-hand aid's dismissals ──────────────────────────
/* "clicking a card removes it from the aid" / "a button to dismiss the whole
 * aid". `seenHand` is ENGINE state, re-sent whole on every snapshot, so the
 * dismissals are a view preference layered over it (ui/inspect.ts). They are
 * persisted per room exactly like the auto-yield set above: the client never
 * auto-reconnects, so every server restart reloads both players, and an aid
 * that resurrected everything you had forgotten would be worse than no aid.
 * The stored record names the look it belongs to, so a LATER reveal — a new
 * turn, or a different hand in the same turn — shows everything again. */
let seenDrop: SeenHandDismissals | null = null;
const seenStoreKey = (): string | null => (NET ? `algoSeen:${NET.room}` : null);
function loadSeenDrop(): void {
  const k = seenStoreKey();
  if (!k) return;
  try {
    const d = JSON.parse(localStorage.getItem(k) ?? 'null') as SeenHandDismissals | null;
    seenDrop = d && typeof d.key === 'string' && Array.isArray(d.cards) ? d : null;
  } catch { seenDrop = null; }
}
function saveSeenDrop(): void {
  const k = seenStoreKey();
  if (k && seenDrop) localStorage.setItem(k, JSON.stringify(seenDrop));
}

/* [59] The auto-yield pass used to live here as maybeAutoYield(), called
 * unconditionally right after maybeAutopass() — which is how the toggle and
 * the yield came to send two passes for one state. It is one branch of
 * autoPassPlan (ui/inspect.ts) now; only the yielded-unit SET still lives up
 * here, because it is a per-room browser preference and not game state. */

// ── #6: chess clocks (display only) ───────────────────────────────────
/** remaining ms for a seat, extrapolated locally from the last snapshot.
 * Anchor on the server's settle stamp; if the two clocks disagree wildly
 * (>5s skew) fall back to receipt time so the display never jumps. */
function clockDisplayMs(seat: Seat): number {
  const c = clockSnap!;
  const anchor = Math.abs(c.rx - c.at) > 5000 ? c.rx : c.at;
  return Math.max(0, c.ms[seat]! - (c.running[seat] ? Date.now() - anchor : 0));
}
function fmtClock(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
  const p = (n: number): string => String(n).padStart(2, '0');
  return hh > 0 ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}
/** the toolbar's clock (board round 8): m:ss, and from an hour up 1h05 —
 * h:mm would read as minutes in a strip that also shows m:ss */
function fmtClockShort(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  if (t < 3600) return fmtClock(ms);
  return `${Math.floor(t / 3600)}h${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
}
/**
 * BL-27 — WHEN A BANK GOES CRITICAL, and it is derived from the bank itself.
 *
 * "Both players see the clock going critical before it happens — a loss on
 * time must never be a surprise." A constant cannot say that for every room:
 * BL-26 made the bank a per-room setting with a one-SECOND floor (deliberately,
 * so BL-27 is testable at speed), and a fixed one-minute warning would already
 * be lit when a ninety-second game began — a warning that is always on is not
 * a warning. A tenth of the bank, capped at a minute: one minute of warning on
 * an hour, nine seconds on ninety.
 */
function clockWarnAt(start: number): number {
  return Math.min(60_000, start / 10);
}


/** 1s ticker: patches ONLY the clock time nodes — never a full re-render */
setInterval(() => {
  if (!clockSnap || !NET) return;
  // BL-27: ⚠ THE WARNING BELONGS HERE MOST OF ALL. This ticker is the only
  // thing still running when both players have stopped acting — which is
  // exactly the situation a loss on time arrives out of. A `.warn` toggled
  // only in clocksHtml() would light up on the next render, and the whole
  // point is that there may not be one.
  const warnAt = clockWarnAt(clockSnap.start);
  for (const el of document.querySelectorAll('.clocktime[data-clkseat]')) {
    const seat = Number((el as HTMLElement).dataset['clkseat']) as Seat;
    const ms = clockDisplayMs(seat);
    el.textContent = (el as HTMLElement).dataset['short'] ? fmtClockShort(ms) : fmtClock(ms);
    el.classList.toggle('run', !!clockSnap.running[seat] && ms > 0);
    el.classList.toggle('warn', ms > 0 && ms <= warnAt);
    el.classList.toggle('exp', ms <= 0);
  }
}, 1000);

// ── #7 / T6: the Report button — the FORM lives in ui/report.ts now ──
//
// Owner, 2026-09-05: "we need the Report button to appear somewhere on every
// page. Even in the lobby and deck building areas." The form was a slot in
// this file's board render, which the deck builder, the card browser and the
// account page (each painting #app themselves) could never reach. It is a
// layer of its own beside #app now (installReport, at boot), with its own
// clicks and its own Escape; the rail button below is the only thing left
// here, and all it does is open that layer with the room and the seat.
/** #5 / #85: the value(s) a card reading a hidden battle ledger would use if it
 * resolved right now. Both hooks are pure per-card queries the engine never
 * calls — see engine/src/cards/dsl.ts.
 *
 * #85 ("Soul Siphon should show what X is for each player") widened this from
 * one number to a list of labelled rows, because Soul Siphon's X is keyed on
 * the DECLARED TARGET player and so has one value per seat. A card carrying
 * only the older single-number `xPreview` comes back as one unlabelled row, so
 * every render site below has exactly one shape to handle.
 *
 * #130 widened it again — not in shape, but in WHO MAY ASK. It used to be a
 * hand-card query and read `s.battle.region` for itself; a stack item carries
 * its own `region` and its own `controller`, and those are the coordinates the
 * card will actually resolve against. Both are optional and both default to
 * what a card sitting in a hand would use, so this stays ONE definition of
 * "what would X be" for every surface that asks (CR D1.3). */
function xPreviewFor(name: string, seat: Seat, region?: number): XPreviewRow[] | null {
  const s = h.state;
  if (s.phase !== 'battle' || !s.battle) return null;
  try {
    const c = getCard(name);
    const r = region ?? s.battle.region;
    // rows win when a card defines both — they say strictly more
    const rows = c.xPreviewRows?.(q(), seat, r)
      ?.filter(row => Number.isFinite(row.x));
    if (rows?.length) return rows;
    const v = c.xPreview?.(q(), seat, r);
    return typeof v === 'number' && Number.isFinite(v) ? [{ label: '', x: v }] : null;
  } catch { return null; }
}

/**
 * #130 — THE X A STACK ITEM IS GOING TO USE, WHEN NOTHING ON THE ITEM ITSELF
 * COMMITTED ONE.
 *
 * Owner, report #130: *"Retribution Thing didn't show its X value (not in
 * Rashi's hand nor on the stack). All cards with an X in them need to show
 * their X value when on the stack."*
 *
 * ⚠ THIS IS A DIFFERENT FAMILY FROM UZRG/#43/#45, WHICH LOOKS IDENTICAL.
 * `ui/inspect.ts stackItemX` already answers "what X did this item COMMIT" —
 * a paid cast X (`StackItem.x`), a variable additional cost, the `n` off the
 * event that fired a trigger. Every one of those is a number somebody chose or
 * paid, and it rides on the item. Retribution Thing chooses no X at all: it
 * prints *"I deal X damage to target unit, where X is the life you've [lost or
 * gained] in this battle"*, so X is read off the battle ledger AT RESOLUTION
 * and nothing on the stack item has ever held it. `stackItemX` returned an
 * empty list and the card wore no mark, which is the report.
 *
 * The number does exist, and the client already knows how to get it: the very
 * hook that draws the hand chip (`CardBehavior.xPreviewRows`, #85). So this is
 * a REUSE, not a second mechanism — `xPreviewFor` above, asked with the item's
 * own seat and region instead of the hand owner's.
 *
 * TWO RULES IT KEEPS:
 *
 *  1. **A committed X wins, and silences this.** A forecast next to a number
 *     the player has already paid is two answers to one question, and the paid
 *     one is the true one. `stackItemX(it).length` is that test — one place.
 *  2. **A declared MODE narrows it.** CR 702.5 fixes Retribution Thing's bracket at
 *     cast, so on the stack "lost 7 / gained 0" is no longer a choice: one of
 *     those two rows is what this item will do. The narrowing is derived — the
 *     part's `mode` value matched against the preview rows' own labels — and
 *     it is *self-checking*: unless exactly one row matches, every row is
 *     shown. A card whose rows are not named after its modes therefore loses
 *     nothing; it just does not get narrowed.
 */
function stackPreviewX(it: StackItem): XPreviewRow[] {
  if (!it.card) return [];
  if (stackItemX(it).length) return [];   // it already committed a number
  const rows = xPreviewFor(it.card, it.controller, it.region);
  if (!rows) return [];
  const modes = it.parts
    .filter(p => !p.spent && typeof p.mode === 'string')
    .map(p => (p.mode as string).toLowerCase());
  for (const m of modes) {
    const hit = rows.filter(r => r.label.toLowerCase() === m);
    if (hit.length === 1) return hit;
  }
  //  3. **A declared PLAYER target narrows it the same way.** Live report
  //     2026-09-05 (VNNW): "when it's on the stack, it does say both players
  //     lost totals, rather than just the relevant one (the person being
  //     targeted)". Soul Siphon's X is the DECLARED target's life lost; once
  //     the target is on the item, one of the two per-seat rows is what the
  //     item will do. Same self-check as the mode: exactly one row for that
  //     seat, or every row is shown.
  const targeted = it.parts.flatMap(p => p.targets)
    .flatMap(t => ('player' in t ? [t.player] : []));
  for (const seat of targeted) {
    const hit = rows.filter(r => r.seat === seat);
    if (hit.length === 1) return hit;
  }
  return rows;
}

/** #130: the derived X as the same short tag `stackXMark` writes for a
 * committed one, so the strip has one vocabulary. Bare numbers, because the
 * chip is a few pixels wide; the labels ride in the focus viewer. */
const stackPreviewXMark = (it: StackItem): string => {
  const rows = stackPreviewX(it);
  if (!rows.length || !it.card) return '';
  return printsX(it.card) ? `X=${[...new Set(rows.map(r => r.x))].join('/')}` : liveChip(it.card, rows) ?? '';
};

/** the corner chip (#5): ONE short text — "X=3" on a card that prints an X,
 * the count in a counting card's own terms otherwise (ui/livecount.ts, owner
 * 2026-11-03: no X where the card has none) — and the rows on hover only when
 * there are several to tell apart */
const xBadge = (name: string, rows: XPreviewRow[]): Badge | null => {
  const t = liveChip(name, rows);
  if (!t) return null;
  const lines = liveLines(name, rows);
  return { t, ctr: true, ...(lines.length > 1 ? { title: lines.join('\n') } : {}) };
};

/** the same where there IS room (the zoom, the inspector, the stack viewer):
 * the bare count or one "X = N" per row — never a sentence about the card
 * (owner 2026-11-03: "it spells out how the card works … despite the card
 * being very clear") */
const xRowsHtml = (name: string, rows: XPreviewRow[], opts: { forecast?: boolean } = {}): string =>
  liveLines(name, rows, opts).map(l => `<div class="xnow">${esc(l)}</div>`).join('');

// ── rendering ─────────────────────────────────────────────────────────
/** one chip's markup — the table strip's, and the zoom's dice (round 4) */
const badgeSpan = (b: Badge): string => `<span class="${
  ['badge', b.mod ? 'mod' : '', b.ctr ? 'ctr' : '', b.cls ?? ''].filter(Boolean).join(' ')}"${
  b.title ? ` title="${esc(b.title)}"` : ''}>${b.html ? b.t : esc(b.t)}</span>`;

function cardHtml(name: string, opts: {
  playable?: boolean; candidate?: boolean; selected?: boolean; carrying?: boolean; modhost?: boolean;
  /** UZRG: it has a legal activated ability — a DIFFERENT fact from `playable`
   * ("can be dragged into a formation"), and both can be true at once */
  activatable?: boolean;
  /** CT-49/CT-50 — what the ring MEANS. See ui/inspect.ts `cardClasses`. */
  nocast?: boolean; multi?: boolean; cached?: boolean;
  badges?: Badge[]; stats?: string; dmg?: string; data?: string;
  /** a spell token's X as a big die face across the art (dieHtml) */
  die?: number;
  /** BL-50: the engine's reason Confirm would refuse this card where it is
   * placed — drawn as the (!) where the die sits (ui/placewarn.ts) */
  warn?: string;
  /** ui/motion.ts slot key — what makes this card the SAME card next render */
  anim?: string;
  /** what clicking this card does, when an open question's options differ
   * ("Keep", "Discard", "Sacrifice") — a label across the art, not a chip,
   * because the chip line folds and cuts words (ui/boardpick.ts pickVerbs) */
  pickTag?: string;
  /** the mods this card wears, hung under it (fieldMods), and their
   * height as a fraction of the card's — what the fit pass reserves */
  mods?: string; modh?: number;
  /** CT-408: a finger's held cast, as a button on the card (ui/tapgo.ts) */
  go?: string;
  /** CR 102.3b: an earlier player's open pick in the effect asking now (ui/earlier.ts) */
  chosen?: boolean;
  /** a counter cost's dial on this unit (ctrBoxHtml) */
  ctrbox?: string;
} = {}): string {
  // [35] the class list is ui/inspect.ts's cardClasses — `.activatable` is the
  // one class with no behaviour attached to it, so nothing but a test notices
  // when it stops being emitted and the green halo quietly goes away.
  const cls = cardClasses(opts);
  if (opts.mods) cls.push('modded');
  if (opts.chosen) cls.push('chosen');
  // BL-23: the strip is ONE line. Chips are pushed from a dozen call
  // sites that cannot each know how many others there will be, so the fold
  // decision lives here, in the container — ui/inspect.ts packBadgeLine, where
  // 123-badge-line can reach it. Nothing is dropped: what does not fit rides in
  // the "+N" chip's tooltip, and the strip itself carries the full list.
  const line = packBadgeLine(opts.badges ?? []);
  // CT-65/CR D6.16: `filter(Boolean).join(' ')`, not a template with three holes in
  // it. The template wrote `class="badge   "` for a plain chip — badge plus
  // THREE spaces — and `badge` + three spaces + `proph on` for a classed one.
  // CSS did not care; regexes did. `/badge offer/` could never match, so an
  // assertion written that way passed for a reason unrelated to what it named,
  // and the agent reworking the hand marking only caught it because a mutation failed to redden it.
  const badges = [...line.shown, ...(line.more ? [line.more] : [])].map(badgeSpan).join('');
  return `<div class="${cls.join(' ')}"${opts.data ? ` ${opts.data}` : ''} data-prev="${esc(name)}"${opts.anim ? ` data-anim="${esc(opts.anim)}"` : ''}${
    opts.mods ? ` data-modh="${opts.modh ?? 0}"` : ''}>
    <img src="${art(name)}" alt="${esc(name)}" onerror="this.classList.add('noart')">
    <div class="artfallback">${esc(name)}</div>
    ${badges ? `<div class="badges${line.more ? ' hasmore' : ''}"${line.more ? ` title="${esc(line.title)}"` : ''}>${badges}</div>` : ''}
    ${opts.pickTag ? `<div class="picktag">${esc(opts.pickTag)}</div>` : ''}
    ${opts.stats ? `<div class="stats">${opts.stats}</div>` : ''}
    ${opts.die !== undefined ? dieHtml(opts.die) : ''}
    ${opts.warn ? placeWarnHtml(opts.warn) : ''}
    ${opts.dmg ? `<div class="dmg">${opts.dmg}</div>` : ''}
    ${opts.mods ?? ''}${opts.go ?? ''}${opts.ctrbox ?? ''}
  </div>`;
}

/** The dial a counter cost puts on each unit it can take counters from: −, the
 * die (how many come off; a tap flips all and none), +, and what the unit
 * becomes. The pip die is the spell token's, so a count reads the same way. */
function ctrBoxHtml(u: Entity, p: number, t: number): string {
  const v = counterSplitView(h.state.decision, ui.ctrSplit);
  const i = v.units.indexOf(u.id);
  if (i < 0) return '';
  const n = v.counts[i]!, cap = v.caps[i]!;
  const after = afterRemoval(p, t, u.damage, n);
  return `<div class="ctrbox${n ? ' on' : ''}">
    <button data-btn="ctrsub" data-id="${u.id}" aria-label="one fewer counter off ${esc(faceOf(u))}"${n ? '' : ' disabled'}>−</button>
    <button data-btn="ctrtog" data-id="${u.id}" class="ctrdie" title="${n} of ${cap} counters come off — tap for ${n >= cap ? 'none' : 'all'}">${dieHtml(n)}<small>of ${cap}</small></button>
    <button data-btn="ctradd" data-id="${u.id}" aria-label="one more counter off ${esc(faceOf(u))}"${n < cap ? '' : ' disabled'}>+</button>
    ${n ? `<div class="ctrafter${after.dies ? ' dies' : ''}">→ ${after.p}/${after.t}${after.dies ? ' · dies' : ''}</div>` : ''}
  </div>`;
}

/** CR 803.5d — an ordered {Burst} cast, so far: the tokens already picked, in the
 * order they will RESOLVE, each with its die and what it is aimed at, then the
 * one being aimed now. Drawn at the front of the question's bar, because the
 * picked tokens have left the board (they are stack items under construction)
 * and this is the only place the order you are building can be seen. */
function burstStripHtml(): string {
  const sus = h.state.suspension;
  let aimed: StackItem[];
  let now: StackItem | null = null;
  let left: number;
  if (sus?.type === 'burstPick') { aimed = sus.aimed; left = sus.remaining.length; }
  else if (sus?.type === 'cast' && sus.item.burstRest) {
    aimed = sus.item.burstRest.aimed; now = sus.item; left = sus.item.burstRest.remaining.length;
  } else return '';
  const name = (r: TargetRef): string =>
    'player' in r ? h.state.players[r.player]?.name ?? 'a player'
      : 'unit' in r ? h.state.entities[r.unit]?.card ?? 'a unit'
        : 'something';
  const tile = (it: StackItem, n: number, aiming: boolean): string => {
    const at = it.parts.flatMap(p => p.targets).map(name).join(', ');
    return `<div class="bursttile${aiming ? ' now' : ''}">
      ${cardHtml(it.card ?? it.label, { die: it.x })}<span class="burstn">${n}</span>
      <span class="burstaim">${aiming ? 'aiming…' : at ? `→ ${esc(at)}` : ''}</span></div>`;
  };
  const tiles = [...aimed.map((it, i) => tile(it, i + 1, false)), ...(now ? [tile(now, aimed.length + 1, true)] : [])];
  return `<div class="burststrip"><span class="burstlabel">Burst · resolves in this order</span>${tiles.join('')}${
    left ? `<span class="burstleft">${left} more to order</span>` : ''}</div>`;
}

/** THE X DIE (owner, 2026-10-01: "a large, mock die face to show the X value
 * on the card rather than making it a small X=3 thing in the corner"). A spell
 * token is its X — two Fireballs differ by nothing else — so the number is the
 * biggest thing on it: a die face across the art, pips for 1–6, the numeral
 * past that (and for 0, which no die has). */
const DIE_PIPS: Record<number, number[]> = {
  1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9],
};
function dieHtml(x: number): string {
  const pips = DIE_PIPS[x];
  return pips
    ? `<div class="xdie" title="X = ${x}" aria-label="X = ${x}">${pips.map(p => `<span class="pip p${p}"></span>`).join('')}</div>`
    : `<div class="xdie num" title="X = ${x}" aria-label="X = ${x}"><span>${x}</span></div>`;
}

/** a face-down card back (opponent's hidden hand in network mode) */
function backHtml(anim?: string): string {
  return `<div class="card back" title="hidden card"${anim ? ` data-anim="${esc(anim)}"` : ''}></div>`;
}

/** CR 601.1c/#preview: what a card will be worth somewhere it is not yet — the
 * card's own note, evaluated engine-side against the seats it would meet in a
 * battle. See CardBehavior.previewNote: the client never does the arithmetic,
 * and a card with nothing to say returns null. */
function previewNoteFor(u: Entity): string | null {
  try {
    const seats = q().seatsInBattleWith(u);
    if (!seats) return null;
    return getCard(faceOf(u)).previewNote?.(q(), u, seats) ?? null;
  } catch { return null; }
}

/** every chip a unit wears, in push order — the table strip folds them to one
 * line (packBadgeLine), and the card zoom (round 4, owner 2026-09-26) lays the
 * whole list out as dice on the art. `zoom` leaves out the board-only chips
 * (the trigger-order number, a pick warning). A mod is no chip anywhere: the
 * card hangs under the unit (fieldMods). */
function unitBadges(u: Entity, opts: { inert?: boolean; zoom?: boolean } = {}): Badge[] {
  const badges: Badge[] = [...q().ownAttrs(u)].map(a => ({ t: a }));
  // its abilities or attributes are switched off: said on the unit, first
  const off = suppressionNote(q().suppressionOf(u));
  if (off) badges.unshift(off.badge);
  // what it becomes in battle, when that differs from what it is now
  const soon = previewNoteFor(u);
  if (soon) {
    badges.push({ t: `⤴ ${soon}`, cls: 'soon',
      title: 'not applying here — this is what it will be once you are in a battle' });
  }
  // UZRG: it can act. The outline says "something here"; the badge says what.
  const canAct = !opts.inert && actCache.has(u.id);
  if (canAct) {
    const label = activationBadge(h.state, u, actLegalCache);
    if (label) badges.unshift({
      t: `⚡ ${iconizeText(label)}`, html: true, cls: 'act',
      title: `activated ability, playable right now — click the unit: ${label.replace(/[[{]([^\]}]+)[\]}]/g, '$1')}`,
    });
  }
  if (u.counters) {
    const sign = u.counters > 0 ? '+' : '';
    badges.unshift({ t: `${sign}${u.counters}/${sign}${u.counters}`, ctr: true });
  }
  // a mod is no chip: it hangs under the card itself, on the table as in the
  // zoom (fieldMods), and the strip is where its flight and its pick land
  if (u.absent) badges.push({ t: 'sent', mod: true });
  // BL-47: its place in the trigger order being built — the same number the
  // ordering bar wears, so the order can be read off the board as well
  const order = opts.zoom ? '' : orderPlacesOf(u.id);
  if (order) badges.unshift({ t: order, cls: 'orderno', title: 'its trigger’s place in the order you are building — #1 resolves first' });
  // CR D7.1 on the board: the warning a target button used to carry in its label
  // rides on the unit itself now that the unit IS the button
  const warn = opts.zoom ? '' : pickWarning(`unit:${u.id}`);
  if (warn) badges.push({ t: '⚠', cls: 'optwarn', title: warn });
  /* #117 — CR 802.15 {Alluring}: THIS UNIT HAS BEEN LURED.
   *
   * Owner: *"It'd be nice to have some kind of indicator when a unit is
   * 'allured', like a badge."*
   *
   * ⚠ DERIVED FROM THE STATE, NOT FROM THE CARD THAT APPLIED IT. `Entity
   * .allured` IS the rule: `apply.ts` refuses an attack with `need(!u.allured,
   * …)` and refuses a counterattack with `need(!t.allured, …)`, both on the
   * bare presence of the field, so "cannot attack" is exactly "the field is
   * there" and the badge cannot hold a second opinion about it (CR D1.3). The
   * allurer may be long dead — the mark survives it — and no card is consulted
   * here for that reason.
   *
   * The field carries TWO effects with two different lifetimes (types.ts), and
   * the badge says which of them is live: the can't-attack half lasts the
   * battle phase whatever round stamped it, and the must-block half belongs
   * only to the round that lured it (`allured.round === battle.round`). A
   * duty whose column has ceased to exist has already been dropped from
   * `columns` by `E.rekeyColumns`, so an empty list after a re-key genuinely
   * means "nothing left to block" — which is the "kill the allurer and the
   * block is freed" line, and the badge follows it for free.
   *
   * `mod: true` ranks it 0 in packBadgeLine: a unit that cannot attack is not
   * an ornament, and it must survive the fold. */
  if (u.allured) {
    const duty = u.allured.round === h.state.battle?.round && u.allured.columns.length;
    badges.push({
      t: duty ? '🪝 lured — must block' : '🪝 lured',
      mod: true,
      title: duty
        ? '{Alluring}: it cannot attack for the rest of this battle phase, and it must '
          + 'block the column that lured it if it is able to on its own'
        : '{Alluring}: it cannot attack for the rest of this battle phase. The must-block '
          + 'half belonged to the round that lured it and is over',
    });
  }
  /* #124 — The Everywhere: WHAT IT LAST NAMED.
   *
   * Owner: *"it needs to say somewhere on the unit what the last named card
   * actually is."* The card prints "[Augment] During [Haste] name a card. My
   * last named card loses all abilities", and the naming is the whole of its
   * play — `Entity.named` is the memory the static then matches on, and until
   * now nothing on the board said what was in it.
   *
   * Derived from the state again, and from no card list: any unit carrying a
   * `named` says so, whether it got the ability printed or donated by an
   * augment mod. Empty string is a real answer — "name no card" is the menu's
   * own way to release a previous naming — and it is worth showing, because
   * "I released it" and "I never named" look identical otherwise. */
  if (u.named !== undefined) {
    badges.push({
      t: u.named ? `🗣 named ${u.named}` : '🗣 named nothing',
      mod: true,
      title: u.named
        ? `its last named card is ${u.named} — every copy of it in this region loses all abilities`
        : 'its last naming was released: nothing is being silenced',
    });
  }
  /* A PREDICTION IS PUBLIC (CR D6.9 family). Prediction Prophet's "predict your life
   * total" is said out loud; the owner (relayed from Discord): *"The prediction
   * made with a card like Prediction Prophet is public information and needs to
   * be displayed on the card so all can see."* Read off `Entity.predicted`,
   * which viewFor sends to both seats — so the chip is on the board and in the
   * zoom dice for the opponent too, like The Everywhere's naming above. */
  const predicted = predictionOf(u, h.state.turn);
  if (predicted !== undefined) {
    badges.push({
      t: `🔮 predicts ${predicted}`,
      mod: true,
      title: 'makes a 5/5 if its controller is at exactly this life at the start of deployment',
    });
  }
  /* CR D6.8 — THE MARKING THAT DOES NOT DEPEND ON THE NUMBERS.
   *
   * Now that the art follows the face, the board's only "this is a copy" tell
   * was the green stat plate — and that plate appears only when the borrowed
   * body differs from the printed one. Measured in a browser: a Borrower of
   * Forms (printed 2/2) wearing a Sporebloom Siren (2/2) rendered as a plain
   * Sporebloom Siren with a bare "2/2" and NOTHING else to distinguish it from
   * the real one. The owner asked for the art to follow the name AND for the
   * copy to stay recognisable; those two only both hold if one marking is
   * independent of the stats.
   *
   * So: exactly when the card on screen is not the cardboard. `mod: true`
   * ranks it 0 in packBadgeLine, so it survives the fold that plain attribute
   * chips lose — which card this IS outranks what it can do. ⧉ is already the
   * copy glyph (ui/main.ts LINE_TAG.copy), and the first word is how the mod
   * chips above spend their width.
   */
  if (faceOf(u) !== u.card) {
    badges.push({
      t: `⧉ ${u.card.split(' ')[0]}`, mod: true,
      title: `a copy — the card itself is ${u.card}, and that is what bins`,
    });
  }
  // #2: auto-yield indicator — this unit's triggers get passed automatically
  // BL-18: …and the badge goes with it. A stored yield that full control will
  // not honour must not be advertised on the board as if it still would be.
  if (NET && !fullControlOn() && yieldMap.has(u.id)) badges.push({ t: '⏩ auto-yield', mod: true });
  return badges;
}

function unitHtml(u: Entity, opts: { selected?: boolean; clickable?: boolean; inert?: boolean } = {}): string {
  const [p, t] = q().effStats(u);
  const badges = unitBadges(u, opts);
  const canAct = !opts.inert && actCache.has(u.id);
  // base vs effective P/T: when they differ, color the live number and show
  // the printed base underneath it (playtest: base stats matter to the game)
  let base: [number, number] = u.tokenStats ?? [0, 0];
  try { const c = getCard(u.card); base = u.tokenStats ?? [c.power, c.toughness]; } catch { /* unknown */ }
  // ⚠ CR D6.8: `base` stays the PHYSICAL card's printed pair on purpose. On a
  // copy that is the marking — live stats in green over "2/2" — and the owner
  // asked for it to survive the art fix, not to be tidied away by it.
  const changed = p !== base[0] || t !== base[1];
  const stats = changed
    ? `<span class="${p + t >= base[0] + base[1] ? 'statup' : 'statdown'}">${p}/${t}</span><span class="basestat">${base[0]}/${base[1]}</span>`
    : `${p}/${t}`;
  // CR D6.8: the FACE, not the cardboard — a Borrower of Forms wearing a Good
  // Whale is drawn as a Good Whale. `faceOf` is `E.nameOf`, so an additive
  // projection (Ancient One) is untouched.
  return cardHtml(faceOf(u), {
    anim: `e${u.id}`,
    ...fieldMods(u),
    stats, dmg: u.damage ? `−${u.damage}` : '', badges,
    candidate: !opts.inert && pickable(`unit:${u.id}`),
    pickTag: opts.inert ? '' : (pickVerb(`unit:${u.id}`) || chosenTag(u.id)),
    chosen: !opts.inert && chosenTag(u.id) !== '',
    selected: opts.selected, carrying: ui.carrying === u.id,
    playable: opts.clickable,
    activatable: canAct,
    modhost: !opts.inert && modHostCache.units.has(u.id),
    warn: opts.inert ? undefined : placeWarnCache.get(u.id),
    // inert (B2): absent "sent" units are not targets and take no clicks
    data: (opts.inert ? `data-previd="${u.id}"` : `data-act="unit" data-id="${u.id}" data-previd="${u.id}"`)
      + ownerAttrs(h.state, u.controller, NET?.seat ?? null),
    ...(opts.inert ? {} : { ctrbox: ctrBoxHtml(u, p, t) }),
  });
}

/** the scan every dormant (or opponent-hidden) resource wears */
const DORMANT_FACE = 'Dormant-Resource';

function resHtml(r: ResourceView, p: Seat, i: number, opts: { title?: boolean } = {}): string {
  const canact = legalFor(p).some(a =>
    (a.type === 'activateResource' || a.type === 'exchangePrismite') && a.index === i);
  // docs/07 §9.2 (decided): literal resource-card scans. Dormant = the face-down
  // back (your own gets a small element chip — you know what's under it; the
  // opponent's kind arrives redacted as 'hidden'), open = element card face-up,
  // expended = turned sideways, prismite = its own card.
  const face =
    r.state === 'dormant' || r.kind === 'hidden' ? DORMANT_FACE :
    r.kind === 'prismite' ? 'Prismite' :
    r.kind.charAt(0).toUpperCase() + r.kind.slice(1) + '-Resource';
  const chip = r.state === 'dormant' && r.kind !== 'hidden'
    ? `<span class="reschip ${r.kind}">${r.kind === 'prismite' ? 'P' : r.kind.charAt(0).toUpperCase()}</span>` : '';
  // CR 106.3b (CT-31): `title` and `emphasis` come from ui/resources.ts, so the
  // "dormant is not spendable here" rule is a tested value rather than a class.
  // Light and Dark have no resource-card scan in data/cards/ yet, so the
  // face 404s. Degrade to a coloured element plate rather than a broken image:
  // `onerror` tags the wrapper and CSS swaps the plate in.
  // the regions board's info block drops the per-card `title`: its row has
  // one window for all of them (ui/ressum.ts), and a native tooltip on top
  // of it would say less, later
  return `<span class="rescard ${r.state} ${r.kind}${canact ? ' canact' : ''}${r.emphasis === 'muted' ? ' muted' : ''}"${
    opts.title === false ? '' : ` title="${r.title}"`}
    data-act="res" data-p="${p}" data-i="${i}" data-prev="${face}"><img src="${art(face)}" alt=""
      onerror="this.closest('.rescard').classList.add('noart')"
    ><span class="resplate">${esc(r.kind === 'hidden' ? '?' : r.kind)}</span>${chip}${tapGoHtml(ui.tapGo, resGoKey(p, i))}</span>`;
}

/** one seat's hand row (also used by the sticky bottom dock in net mode) */
/** T12 (2026-09-05): the label over a hand strip. "Hand (0)" over an empty
 * strip read as the hand not rendering at all; at zero it says so in words. */
const handLabel = (who: string, n: number): string => (n ? `${who} (${n})` : `${who} — 0 cards in hand`);

/** a hand card's chips — the table strip's, and the zoom's dice (round 4) */
function handBadges(n: CardName, offers: ReturnType<typeof handOffers>, xrows: XPreviewRow[] | null): Badge[] {
  const badges: Badge[] = [];
  const offer = handOfferBadge(offers);
  // first in push order and rank 0 (it carries a `cls`), so the one chip that
  // says what a click will DO is the last thing packBadgeLine folds away
  if (offer) badges.push(offer);
  const xb = xrows ? xBadge(n, xrows) : null;
  if (xb) badges.push(xb);
  // CR 803.7: this card can be prophesied RIGHT NOW — the banner cost, up front
  if (offers.includes('prophesy')) {
    let mana: number | undefined;
    try { mana = getCard(n).prophecy?.mana; } catch { /* unknown */ }
    badges.push({ t: `📜 prophesy${mana === undefined ? '' : ` [${mana}]`}`, cls: 'proph on' });
  }
  return badges;
}

/** my hand's order on screen (ui/handorder.ts): drawing only, so it is kept
 * for my own seat alone, and per room */
let handOrder: { key: string; o: HandOrder } | null = null;
/** the seat whose hand this screen may rearrange, or null */
function ownHandSeat(): Seat | null { return NET && !NET.spectating && !replayActive() ? NET.seat : null; }
/** the engine indices of `p`'s hand, in the order they are drawn */
function shownOrder(p: Seat): number[] {
  const hand = h.state.players[p]!.hand;
  if (p !== ownHandSeat()) return hand.map((_, i) => i);
  const key = `${NET!.room}:${p}`;
  handOrder = { key, o: reconcile(handOrder?.key === key ? handOrder.o : null, hand) };
  return [...handOrder.o.order];
}

function handZoneHtml(p: Seat): string {
  const pl = h.state.players[p]!;
  const legal = legalFor(p);
  const keys = nameKeys(pl.hand, `h${p}:`);
  const cards = shownOrder(p).map(i => {
    const n = pl.hand[i]!;
    if (n === HIDDEN_CARD) return backHtml(keys[i]);
    // CT-49 (#54): the ring used to be this OR and nothing else, so a {Battle}
    // spell in deployment — GRAFT only — was drawn exactly like a castable
    // deploy card and disambiguated itself only after the click (report #80).
    // handOffers takes the same OR apart again; ui/inspect.ts owns the words.
    const offers = handOffers(legal, i);
    const playable = offers.length > 0;
    // #5 / #85: live X preview during battle for cards reading a hidden
    // battle ledger — one row per player where the number differs by player
    const xrows = xPreviewFor(n, p);
    const badges = handBadges(n, offers, xrows);
    return cardHtml(n, {
      playable, badges, anim: keys[i],
      candidate: pickable(`hand:${p}:${i}`), pickTag: pickVerb(`hand:${p}:${i}`),
      nocast: playable && !offers.includes('cast'),
      multi: offers.length > 1,
      data: `data-act="hand" data-p="${p}" data-i="${i}" data-xseat="${p}"`,
    });
  }).join('');
  return cards + handCachedHtml(p);
}

/**
 * CT-50 (#63): the cached cards this seat can play RIGHT NOW, drawn again at
 * the right-hand end of their hand.
 *
 * Owner, report #103: *"it feels like they're in your hand (which is should),
 * is clearly different from cards in hand (they're on the left) and are harder
 * to just forget about."* — and explicitly ADDITIVE: *"They should also be in
 * the cache area as they are now, this is just an easier way to see and play
 * them."* So `regionCacheHtml` is untouched and this is a second surface onto
 * the same entries.
 *
 * WHICH entries. It was "only the ones playable this instant" (#103), and
 * that made the reminder blink: a glimpsed {Battle} card stood beside the hand
 * only in the few windows its timing opened, which is exactly when it is
 * easiest to miss. Owner, report #358 (CT-547): *"Cached cards that are
 * playable in a turn should probably ALWAYS appear to the right of the hand
 * (even when not playable due to timing restrictions or something), but with
 * the same 'playable/not playable' UI that cards normally have in the hand."*
 * So the strip is every entry this seat holds a PERMISSION for
 * (`cachePermission`: a live glimpse, or a fulfilled prophecy — CR 403.3), lit
 * when an offer is sourced from it right now and dark otherwise, the way a
 * hand card is. A prophecy still counting, or a glimpse whose turn is over,
 * has no permission and stays in the cache row only. Only the seat that may
 * play from this cache sees the strip (one seat per screen online).
 *
 * Each wears one chip, "Cache", and there is no label over the group: the
 * chip says where the card is, and its colour and title say the window (a
 * glimpse expires silently at end of turn), as the cache row's chip does.
 *
 * ⚠ NO `anim` key. The cache row already draws these entries under `c<uid>`,
 * and a second element wearing the same motion key would give ui/anim.ts two
 * landing spots for one flight. The click on a LIT card is deliberately the
 * SAME `data-act="cache"` the cache row uses — one handler, so the two
 * surfaces can never come to play different cards. A DARK card opens the cache
 * dialog instead, which says in words why it cannot be played this step.
 */
function handCachedHtml(p: Seat): string {
  const cache = cacheOf(p);
  if (!cache.length) return '';
  if (!bothSeats() && NET!.seat !== p) return '';   // I can look at their cache, not play from it
  const e = q();
  const live = new Set(playableCachedIndexes(legalFor(p)).filter(i => cache[i]));
  const idx = cache.map((_, i) => i).filter(i => live.has(i) || e.cachePermission(p, i) !== null);
  if (!idx.length) return '';
  const cards = idx.map(i => {
    const cc = cache[i]!;
    const lit = live.has(i);
    const candidate = cc.uid !== undefined && pickable(`cache:${p}:${cc.uid}`);
    // ONE chip, "Cache": the cache row's chip (cacheChip) keeps its colour
    // and its title, which says the window; the row itself keeps the word
    const chip = cacheChip(p, i);
    const badge: Badge = { t: 'Cache', cls: chip.cls, title: chip.title };
    return cardHtml(cc.card, {
      playable: lit, cached: true, badges: [badge], candidate,
      // a target pick goes through handleCacheClick too, lit or not
      data: lit || candidate ? `data-act="cache" data-p="${p}" data-i="${i}"` : `data-btn="cacheopen" data-p="${p}" data-i="${i}"`,
    });
  }).join('');
  return `<div class="handcached" title="in your cache, not your hand — also shown in the cache row">
    <div class="handcachedcards">${cards}</div>
  </div>`;
}

/** what clicking a spell token does during formation building (C1):
 * 'ride' = toggle bring-along during my attack declare, 'send' = toggle
 * counterattack-send during my round-1 blocks, null = normal (cast). */
function tokenToggleMode(t: Entity): 'ride' | 'send' | null {
  const s = h.state, b = s.battle;
  if (!b || s.decision) return null;
  if (!bothSeats() && t.controller !== NET!.seat) return null;
  if (declaringNow(t.controller)) {
    // CR D1.3: the region a formation leaves from was written out here as well as
    // in ui/battle.ts twice over; it is `attackFrom` now, in one place
    if (t.region === attackFrom(s) && (!b.attackerPool || b.attackerPool.includes(t.id))) return 'ride';
    return null;
  }
  // [67] CR 610.3: and the counterattack side, from the same mirror of the engine
  // the dialogue lists — a token standing somewhere other than the contested
  // region is one doDeclareBlocks refuses, so it must not be clickable into
  // the send list either.
  if (b.step === 'blocks' && b.round === 1 && t.controller === b.defender) {
    return sendableTokens(s, b.defender).includes(t.id) ? 'send' : null;
  }
  return null;
}

/**
 * CT-125 / CR D6.9d — HOW MANY, AND OF WHAT SIZE.
 *
 * Report #132 (room PUCG): *"When casting a bunch of burst spells, it's very
 * hard to tell how many you have left and of which sizes they are."*
 *
 * Two facts about the pool make that question sharper than it sounds, and
 * neither of them was on the board anywhere:
 *
 *  · "burst spells" is not a sub-family. `burst === true` and
 *    `kind === 'spellToken'` are the SAME three cards — Poison, Crystal,
 *    Fireball — so this is the whole spell-token surface, and the string
 *    "burst" appeared in this file zero times. The rule that makes the
 *    question urgent (`apply.ts:1005` — casting one casts every token of the
 *    same NAME in that region as one uninterruptible chain) was never stated.
 *  · the size is not mana and not power/toughness. All three tokens print
 *    mana 0 and 3/3; what varies is `X`, carried per ENTITY. 27 printed cards
 *    mint them, at literal Xs of 1, 2, 5 and 6 plus four derived formulas —
 *    and `apply.ts:1006` groups the chain on `t.card` and IGNORES `t.x`. So a
 *    player holding Fireball 1, Fireball 1, Fireball 3 fires all three as one
 *    chain of three differently-sized spells.
 *
 * `tallyByName` is the one answer to both, and it is deliberately shaped like
 * the burst rule rather than like the strip: one row per NAME, because a name
 * IS a burst group, with the sizes inside it. Used by the token strip (what
 * you still hold) and by the stack caption (what a run still has to resolve),
 * so those two can never come to count differently.
 */
interface XTally { name: string; n: number; burst: boolean; sizes: { x: number | undefined; n: number }[] }

/** Is this name a burst spell — i.e. does casting one really cast the rest?
 *
 * ⚠ ASK THE CARD. `kind === 'spellToken'` is NOT the burst set and the strip
 * filters on the KIND: `src/apply.ts` registers a synthetic spell-token card
 * ('Alluring Attribute', `burst: false`) so a rules-owned attribute effect can
 * be a registered card the retargeting spells can reach. It is never an entity
 * today, so this is a claim about the pool rather than a bug being fixed — but
 * the row says "clicking one casts ALL of them", and that sentence must be
 * true of the card it is written under, not of the container it is drawn in. */
function isBurst(name: string): boolean {
  try { return getCard(name).burst === true; } catch { return false; }
}

function tallyByName(items: { name: string; x?: number }[]): XTally[] {
  const by = new Map<string, Map<number | undefined, number>>();
  for (const it of items) {
    if (!by.has(it.name)) by.set(it.name, new Map());
    const sizes = by.get(it.name)!;
    sizes.set(it.x, (sizes.get(it.x) ?? 0) + 1);
  }
  return [...by.entries()]
    .map(([name, sizes]) => ({
      name,
      burst: isBurst(name),
      n: [...sizes.values()].reduce((a, b) => a + b, 0),
      // an unknown X sorts last: it is the odd one out, not a zero
      sizes: [...sizes.entries()].map(([x, n]) => ({ x, n }))
        .sort((a, z) => (a.x ?? Infinity) - (z.x ?? Infinity)),
    }))
    .sort((a, z) => a.name.localeCompare(z.name));
}

/** the sizes half of a tally row, in words: `X=1 ×2 · X=3` */
function sizesText(t: XTally): string {
  return t.sizes.map(s => `X=${s.x ?? '?'}${s.n > 1 ? ` ×${s.n}` : ''}`).join(' · ');
}


function tokenHtml(t: Entity): string {
  const riding = ui.spellTokens.includes(t.id);
  const castable = legalFor(t.controller).some(a => a.type === 'castSpellToken' && a.entityId === t.id);
  // CR 721.4a: a spell token is the third kind of mod host (Caleb 2025-03-06 — "you
  // can augment spells during deployment but currently that would only be
  // possible with spell tokens"). It wears the same green pulse a unit host
  // does, because it is the same click.
  const modhost = modHostCache.tokens?.has(t.id) ?? false;
  const badges: Badge[] = [];
  if (riding) badges.push({ t: `${txtIcon('battle', '[battle]')} riding`, mod: true, html: true });
  if (t.absent) badges.push({ t: 'sent', mod: true });
  return cardHtml(t.card, {
    anim: `e${t.id}`,
    ...fieldMods(t),
    die: t.x,
    warn: placeWarnCache.get(t.id),
    playable: castable || tokenToggleMode(t) !== null,
    selected: riding || ui.send.includes(t.id),
    candidate: pickable(`unit:${t.id}`),
    modhost,
    badges,
    go: tapGoHtml(ui.tapGo, tokenGoKey(t.id)),
    data: `data-act="token" data-id="${t.id}"`,
  });
}

/**
 * BOARD ROUND 8, CHECKPOINT 4 — THE TOKEN CORNER AS STACKS (owner, 2026-10-29:
 * "Tokens of the same value could stack and just have a single count or fan out
 * when hovered. They can also be ordered by size … their creation order is
 * irrelevant.").
 *
 * Two tokens share a stack only when nothing about them differs on the board:
 * the same card at the same X, wearing the same mods, and every flag `tokenHtml`
 * draws from equal — riding, sent, castable, a board pick's candidate, a mod
 * host, a placement warning, a finger's armed button. So a click on a stack is
 * never ambiguous: whichever of its cards takes the click, the engine is handed
 * a token that is the same as the others in every way it reads. Toggling one
 * to ride changes its flags, and it leaves for a stack of its own.
 *
 * Every token is still its own real card in the DOM (its `data-id`, its flight
 * anchor `e<id>`), only overlapped, so animations, board picks and the zoom
 * work exactly as before.
 */
function tokenLookKey(t: Entity): string {
  return JSON.stringify([
    t.card, t.x ?? null, modsOf(t).map(m => m.card),
    ui.spellTokens.includes(t.id), !!t.absent, ui.send.includes(t.id),
    legalFor(t.controller).some(a => a.type === 'castSpellToken' && a.entityId === t.id),
    tokenToggleMode(t), pickable(`unit:${t.id}`), modHostCache.tokens?.has(t.id) ?? false,
    placeWarnCache.get(t.id) ?? null, ui.tapGo?.key === tokenGoKey(t.id),
  ]);
}

/** the viewing order of a region's tokens: by name, then the BIGGEST X first
 * (an unknown X last), then id so the order is total. A viewing order only —
 * apply.ts casts a burst chain by id (see regionParts). */
function tokenViewOrder(a: Entity, z: Entity): number {
  return a.card.localeCompare(z.card) || (z.x ?? -Infinity) - (a.x ?? -Infinity) || a.id - z.id;
}

/** `tokens` (already in viewing order) as stacks of alike tokens, in order */
function tokenStacks(tokens: readonly Entity[]): Entity[][] {
  const by = new Map<string, Entity[]>();
  for (const t of tokens) {
    const k = tokenLookKey(t);
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(t);
  }
  return [...by.values()];
}

/** one stack: its cards overlapped to a thin deck edge (`--edge`), the count
 * on top. `--j` is how many cards lie above each one, so a hover can fan the
 * stack inward without reflowing anything (style.css `.tokstack`). */
function tokenStackHtml(stack: readonly Entity[]): string {
  const k = stack.length;
  // the whole deck edge is never more than 9px, however tall the stack
  const edge = k > 1 ? Math.round(Math.min(3, 9 / (k - 1)) * 100) / 100 : 0;
  return `<div class="tokstack${k > 1 ? ' many' : ''}" data-zoomclear style="--k:${k};--edge:${edge}px">${
    stack.map((t, i) => `<div class="tokslot" style="--i:${i};--j:${k - 1 - i}">${tokenHtml(t)}</div>`).join('')}${
    k > 1 ? `<b class="tokcount">×${k}</b>` : ''}</div>`;
}

/**
 * The corner's summary, as the info tip shows it (owner, 2026-10-29: the
 * heading "should be basically just removed and replaced with the same sort of
 * overview box that you get when hovering a player name or resources"). One
 * row per NAME, as the burst rule groups them, the sizes biggest first like the
 * tiles; under the table, what clicking one does. It rides in the corner's
 * markup as a `<template>` (inert, invisible), so the tip shows what this paint
 * drew and test/233 reads it without hovering.
 */
function tokenTipHtml(tokens: readonly Entity[]): string {
  const rows = tallyByName(tokens.map(t => ({ name: t.card, x: t.x })));
  if (!rows.length) return '';
  const sizes = (t: XTally): string => [...t.sizes].reverse()
    .map(s => `X=${s.x ?? '?'}${s.n > 1 ? ` ×${s.n}` : ''}`).join(' · ');
  return `<div class="tiphead">Spell tokens · ${tokens.length}</div><table class="tiptab toktab"><tbody>${
    rows.map(t => `<tr class="tallyrow${t.burst && t.n > 1 ? ' burst' : ''}${t.burst && t.sizes.length > 1 ? ' mixed' : ''}"><th class="tallyname">${
      esc(t.name)}</th><td class="tallyn">×${t.n}</td><td class="tallyx">${esc(sizes(t))}</td></tr>`).join('')
  }</tbody></table>${rows.map(t => {
    // only what a click does that is NOT the default (owner 2026-11-03:
    // superfluous popup text goes — the non-burst token's line restating the default went)
    const why = t.burst && t.n > 1
      ? `Burst: ${clickOrTap('clicking')} a ${esc(t.name)} casts all ${t.n} at once, as one chain${t.sizes.length > 1 ? ', of different sizes' : ''}.`
      : '';
    return why ? `<div class="tipfoot tokwhy">${why}</div>` : '';
  }).join('')}`;
}

/**
 * BOARD ROUND 8, CHECKPOINT 4 — THE INVADERS AS A PILE (owner, 2026-10-29:
 * "invaders tend to be way too big, when they're largely irrelevant and can be
 * kept generally smaller/overlapping themselves and fan out when hovered
 * over"). Small cards (ui/layout.ts sizes them), each overlapping the one
 * before so a sliver of it shows (`--pilestep`); hovering the pile fans it out
 * along its row by transform, so nothing else moves — rightward in the
 * Invaders row, leftward (`fanleft`) in the fight's strip at the block's
 * right edge. A pile also stands fanned while a board pick can land on one of
 * its cards, or a finger has opened it with its count (`pilefan`), so every
 * card can be reached without hovering. Each card is its own real card, so the
 * zoom, picks and flights work as before; a piled card's zoom clears the row
 * (`data-zoomclear`, zoom.ts clearRow).
 */
const openPiles = new Set<string>();
function invaderPileHtml(region: number, ents: readonly Entity[]): string {
  const n = ents.length;
  const key = `inv:${region}`;
  const open = n > 1 && (openPiles.has(key) || ents.some(en => pickable(`unit:${en.id}`)));
  return `<div class="invaders"><div class="zone invaderzone invpile${n > 1 ? ' many' : ''}${open ? ' open' : ''}" data-zoomclear style="--n:${n}">${
    ents.map((en, i) => `<div class="invslot" style="--i:${i};--j:${n - 1 - i}">${standingEntHtml(en)}</div>`).join('')}${
    n > 1 ? `<button class="pilecount" data-btn="pilefan" data-pile="${key}" aria-label="${open ? 'close' : 'spread out'} the ${n} invaders">×${n}</button>` : ''
  }</div></div>`;
}

/**
 * A CROWD OF ALIKE UNITS AS ONE STACK (owner, #steward 2026-11-06: "For very
 * large boards that have many of the same unit tokens (for example, a ton of
 * Robot 2s) in play … semi overlap them (about half showing, like they're in a
 * fan stack of some kind) and use a x5 counter in the corner. And hovering
 * over them fans them all out, like with invaders. This would only work for
 * IDENTICAL Units … that have 100% the same text, same counters, same
 * everything and when there are 4 or more of them on the field at once, in the
 * same region.").
 *
 * "The same everything" is read off what the board DRAWS: two units are alike
 * when their card's markup is the same once their own ids are taken out — so
 * the face, the stats and their colour, the damage, every badge (counters,
 * keywords, lured, named, auto-yield …), and every affordance (playable, a
 * pick's candidate, chosen, activatable, a placement warning) are all equal.
 * A click on any card of a stack is then never ambiguous, as with the token
 * stacks; a unit whose state changes leaves the stack on the next paint. A
 * unit carrying mods never stacks: its strips hang under it and each strip is
 * its own entity.
 *
 * The stack stands where its first unit stood and takes ALIKE_SPAN card
 * slots of the row (ui/layout.ts counts it so, `data-span`), its cards spread
 * evenly across them — about half of each card showing at four or five, more
 * overlap past that. Every unit is still its own real card in the DOM (its
 * `data-id`, its flight anchor), so picks, flights and the zoom work as before.
 * Hovering fans it out over the row by transform — nothing else moves — and
 * the count (a finger's way) holds it open, like an invader pile.
 */
const ALIKE_MIN = 4;
const ALIKE_SPAN = 3;
function unitLookKey(en: Entity, html: string): string | null {
  if (en.kind !== 'unit' || modsOf(en).length) return null;
  return html.replace(new RegExp(`(["':e])${en.id}(?=["'])`, 'g'), '$1#');
}

function fieldRowHtml(ents: readonly Entity[], draw: (en: Entity) => string): string {
  const drawn = ents.map(en => ({ en, html: draw(en) }));
  const groups = new Map<string, typeof drawn>();
  for (const d of drawn) {
    const k = unitLookKey(d.en, d.html);
    if (k === null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  const done = new Set<EntityId>();
  const out: string[] = [];
  for (const d of drawn) {
    if (done.has(d.en.id)) continue;
    const k = unitLookKey(d.en, d.html);
    const g = k === null ? undefined : groups.get(k);
    if (!g || g.length < ALIKE_MIN) { out.push(d.html); continue; }
    g.forEach(x => done.add(x.en.id));
    out.push(unitStackHtml(g));
  }
  return out.join('');
}

function unitStackHtml(stack: ReadonlyArray<{ en: Entity; html: string }>): string {
  const k = stack.length;
  const key = `units:${stack[0]!.en.id}`;
  const open = openPiles.has(key);
  return `<div class="ustack${open ? ' open' : ''}" data-zoomclear data-span="${ALIKE_SPAN}" style="--k:${k};--span:${ALIKE_SPAN}">${
    stack.map((d, i) => `<div class="uslot" style="--i:${i}">${d.html}</div>`).join('')
  }<button class="pilecount" data-btn="pilefan" data-pile="${key}" aria-label="${open ? 'close' : 'spread out'} the ${k} ${esc(faceOf(stack[0]!.en))}">×${k}</button></div>`;
}

/**
 * Everything the client is holding OUT of the region panels because it is part
 * of a formation: declared, being built by me, or being built by the opponent
 * as I watch.
 */
function inFormationIds(): Set<EntityId> {
  const b = h.state.battle;
  const inFormation = new Set<EntityId>();
  if (b) {
    for (const col of b.columns) col.forEach(id => inFormation.add(id));
    for (const col of Object.values(b.blocks)) col.forEach(id => inFormation.add(id));
  }
  // ⚠ `ui.columns` is SPARSE by construction: the drop handler writes
  // `ui.columns[ci] = dropIntoRow(ui.columns[ci] ?? [], …)` into a `[]`, so
  // blocking attacking column 2 first leaves holes at 0 and 1. `for…of` walks
  // holes and yields `undefined` (unlike .map/.filter/.forEach, which skip
  // them) — so this line threw a TypeError out of the (classic) region panel and the board
  // stopped repainting, for every player whose first blocker did not go on
  // column 0. Every other reader of ui.columns already skips holes; blockPlan()
  // guards with the same `col &&`. 2026-08-25.
  for (const col of ui.columns) if (col) col.forEach(id => inFormation.add(id));
  ui.send.forEach(id => inFormation.add(id));
  // ZQPC: a spell token you have chosen to bring along is part of the attack
  // being built, not part of the region any more — it renders in the battle
  // panel's "riding along" row with the columns it is joining.
  ui.spellTokens.forEach(id => inFormation.add(id));
  // CT-192: the sent units waiting for a slot in a counterattack stand in the
  // battle panel's tray (regions board), not in the invader strip beside it
  counterTray().forEach(id => inFormation.add(id));
  // …and the ones the OPPONENT is sliding in right now: they should leave
  // their region the moment they are placed, so the move is visible
  for (const col of NET?.building?.cols ?? []) col.forEach(id => inFormation.add(id));
  for (const col of NET?.building?.left ?? []) col.forEach(id => inFormation.add(id));
  (NET?.building?.send ?? []).forEach(id => inFormation.add(id));
  return inFormation;
}

/** CT-192: the sent units a round-2 counterattack is being built from, when
 * it is THIS seat building it (ui/battle.ts counterPool); else null */
function myCounterPool(): EntityId[] | null {
  const b = h.state.battle;
  if (b?.attackers && NET) return counterPool(h.state, NET.seat);   // spec 27: my lane of a shared region
  if (!b || (!bothSeats() && b.attacker !== NET?.seat)) return null;
  return counterPool(h.state, b.attacker);
}

/** CT-192: on the regions board, the sent units not yet in a column. They
 * wait in the tray at the foot of the fight (battleHtml), full-size. */
function counterTray(): EntityId[] {
  const pool = myCounterPool();
  if (!pool) return [];
  const placed = new Set(ui.columns.flat());
  return pool.filter(id => !placed.has(id));
}

/**
 * One standing unit or spell token, as a region panel or the battle panel's
 * invader column draws it.
 *
 * [127] CR D1.3a: the ring on a unit says "you can put this in the declaration",
 * and it says it iff the engine would take it — ui/battle.ts
 * formationCandidates, which mirrors validFormation / checkBlocks. It used to
 * be step + controller alone, so in a round-2 counterattack the whole army lit
 * up, including the units standing at home and the ones nobody sent, and the
 * refusal only arrived on "Attack!".
 */
function standingEntHtml(en: Entity): string {
  const canClick = (bothSeats() || en.controller === NET!.seat) && canJoinFormation(h.state, en.id);
  return en.kind === 'spellToken' ? tokenHtml(en) : unitHtml(en, { clickable: canClick });
}

/** every in-play unit / spell token STANDING in `region` — i.e. not sent, not
 * in anybody's formation, and therefore something a panel has to draw */
function standingIn(region: number): Entity[] {
  const held = inFormationIds();
  return Object.values(h.state.entities).filter(en =>
    (en.kind === 'unit' || en.kind === 'spellToken') && !en.absent
    && en.region === region && !held.has(en.id));
}

/**
 * CR D6.13 / report #138 — THE INVADERS, AND THE ONE PLACE THAT DECIDES WHERE THEY
 * ARE DRAWN.
 *
 * *"The Invaders area should probably be in the attackers window somewhere.
 * Sending counter attackers way over there is good, but for tokens and things
 * made during combat, they'd look better in the attacking box area."*
 *
 * An invader is a unit or spell token standing in a region that is not its
 * controller's, and NOT in a column — so during a battle it is exactly the
 * things the report names: the spell tokens that rode in with the attack, and
 * whatever the fight has made since. They used to render only in the region
 * panel's side strip, which during a battle is the one moment they are part of
 * what you are reading and the one moment they are furthest from it.
 *
 * So during a battle HERE they move into the battle panel, and OUTSIDE a
 * battle (a formation that stayed in enemy territory between turns) they stay
 * where they were. Both panels ask this function, so they can never both draw
 * them and can never both skip them.
 */
function invadersIn(region: number): { seat: Seat; ents: Entity[] } | null {
  const owner = h.state.regions[region]?.owner;
  if (owner === undefined) return null;
  const ents = standingIn(region).filter(en => en.controller !== owner);
  return ents.length ? { seat: ents[0]!.controller, ents } : null;
}

/** B1: one REGION panel — every in-play unit/spell token standing in this
 * region (owner's first, then invaders marked), with the region owner's
 * identity row attached. Absent ("sent") units sit in their own strip (B2). */
/**
 * CR 408.2c — THE TWO NUMBERS BESIDE A DECK.
 *
 * The owner, 2026-09-16: *"We'll also need to change the UI so that you see how
 * many cards are actually left in the deck, plus recycled (but can't look at
 * the cards still) and then when deck hits 0, it shuffles in the recycled cards
 * and starts again."*
 *
 * Both counts come off the redacted view — every entry is `__HIDDEN__`, so
 * `.length` is all there is to read and there is nothing here to leak. The
 * recycled half is drawn only when it is non-zero: before anybody has recycled
 * anything, "· recycled 0" is noise on a line that is already dense.
 */
function deckLeft(s: GameState, seat: Seat): number {
  return s.mode === 'constructed' ? (s.decks?.[seat]?.length ?? 0) : s.sharedDeck.length;
}
function recycledLeft(s: GameState, seat: Seat): number {
  return s.mode === 'constructed'
    ? (s.recycled?.[seat]?.length ?? 0)
    : (s.sharedRecycled?.length ?? 0);
}

/** CR 608.3b: what the sub-step after this boundary window will be, in words. */
function damageWindowWhatsNext(s: GameState): string {
  const next = s.battle?.pendingSub;
  return next === 'Sluggish' ? 'Sluggish' : next === 'after' ? 'no further' : 'normal';
}

/** The pieces of one player's region, each a finished piece of markup, which
 * `lboardHtml` arranges (docs/18-board-layout-v2.md). They were built so two
 * boards could arrange the same pieces two ways; the classic board went in
 * board round 8. Every anchor a piece carries — `life:p`, `res:p`, `hand:p`,
 * `deck:p`, `field:p`, `tokens:p`, `bin:p`, `cache:p` — is emitted by the
 * piece, once. */
interface RegionParts {
  acting: boolean;
  /** 'battlefocus' / 'battledim' during a battle, '' otherwise */
  focus: string;
  /** the name with a slot for the initiative star (an SVG from the icon set,
   * not the ⭐ emoji every device drew its own way — report #379) that is there whether or not
   * the star is: the regions board pins the life total beside the name, and
   * a star coming and going every turn moved it (owner, 2026-09-26: the
   * name and life "should be fixed") */
  pnameFixed: string;
  life: string;
  counters: string;
  /** the resources, SORTED AND GROUPED: open,
   * then expended, then dormant, each by element, and each run of one kind
   * in one state overlapped into a fan (owner, 2026-09-23: "resources don't
   * need to stay in any particular order and we could overlap resources of
   * the same type"). Every card keeps its own `data-i`, so a click still
   * names the resource the engine means. */
  resGrouped: string;
  miniHand: string;
  seenStrip: string;
  /** the field zone — no "Region of …" caption: the board draws the region
   * as a colour */
  fieldZone: string;
  /** the regions board's token corner: the same tokens as stacks (checkpoint 4),
   * its tally a hover tip — and how many stacks, which is what the corner is sized by */
  tokenCorner: string;
  tokenStackCount: number;
  /** the regions board's invaders: the same cards as a small overlapping
   * pile that fans out when hovered (checkpoint 4, invaderPileHtml) */
  invaderPile: string;
  sentStrip: string;
  binMini: string;
  cache: string;
  handZone: string;
}

/** the info line's bin is a pile of at most this many of its newest cards;
 * the stylesheet places a card for each (.linfo .regionbinthumbs) */
const BIN_PILE = 6;

function regionParts(p: Seat, opts: { omitHand?: boolean } = {}): RegionParts {
  const s = h.state;
  const pl = s.players[p]!;
  const legal = legalFor(p);
  const acting = legal.length > 0;
  const e = q();
  const region = e.homeRegion(p);
  const b = s.battle;
  const here = standingIn(region);
  const entHtml = standingEntHtml;
  // ZQPC ("the spell tokens shouldn't get smushed in with the units — they
  // should have their own spot, over by the bin"): a spell token is not a
  // creature on the line, it is ammunition waiting to be spent, and mixing the
  // two made a formation impossible to read. Own strip, beside the bin.
  const isTok = (en: Entity): boolean => en.kind === 'spellToken';
  const ownHere = fieldRowHtml(here.filter(en => en.controller === p && !isTok(en)), entHtml);
  // CT-125 (#132): the tokens are drawn sorted into burst groups — same name
  // adjacent, the biggest X first (tokenViewOrder), id last so the order is
  // total — and alike ones stack. ⚠ A VIEWING order, not the cast order:
  // apply.ts sorts the chain by id (`apply.ts:1006`), which is why the
  // summary says "all at once" rather than listing them.
  const ownTokens = here.filter(en => en.controller === p && isTok(en)).sort(tokenViewOrder);
  // the regions board's corner: alike tokens as one stack, biggest X first;
  // the summary is a hover tip on the corner (touch: the ✨ chip), not a heading
  const stacks = tokenStacks(ownTokens);
  const tokenCorner = stacks.length
    ? `<span class="tokchip" data-btn="infotip" aria-label="spell tokens: the summary">✨${ownTokens.length}</span>
        <div class="zone tokenzone" data-animzone="tokens:${p}">${stacks.map(tokenStackHtml).join('')}</div>
        <template class="toktip">${tokenTipHtml(ownTokens)}</template>`
    : '';
  const inv = invadersIn(region);

  // B2 / playtest: counterattackers in transit. They used to sit under their
  // OWNER's formation, which is the one region they are provably not in. They
  // are heading HERE, so they render in the destination panel — a compact,
  // greyed, inert column beside the bin, the same visual weight as the bin
  // itself. Next round they stop being absent and drop back into the normal
  // formation rows where you declare with them.
  const incoming = Object.values(s.entities).filter(en =>
    (en.kind === 'unit' || en.kind === 'spellToken') && en.controller !== p && en.absent);
  const sentStrip = incoming.length
    ? `<div class="sentstrip" style="--sentcols:${sentCols(incoming.length)}" title="sent to counterattack — they arrive next round and cannot be touched until then">
        <div class="zonelabel">${txtIcon('battle', '[battle]')} incoming — ${esc(s.players[incoming[0]!.controller]!.name)}</div>
        <div class="zone sentzone">${incoming.map(en => en.kind === 'spellToken'
          ? cardHtml(en.card, { die: en.x })
          : unitHtml(en, { inert: true })).join('')}</div></div>`
    : '';

  const fieldZone = `<div class="zone" data-animzone="field:${p}">${ownHere}</div>`;

  // B3: during a battle only state.battle.region is "real"
  const focus = s.phase === 'battle' && b ? (b.region === region ? 'battlefocus' : 'battledim') : '';

  // B5: opponent's hidden hand lives in their identity row; seen-hand memory strip
  // T12 (2026-09-05): an EMPTY hand has no card to be hidden, so the other
  // seat's summary used to vanish at zero and an empty "Hand (0)" strip took
  // its place in the region — which read as "their hand did not render".
  // Online, the opponent's hand is summarised whatever its size; at zero the
  // summary says so in words, and it keeps the animzone so a draw still has
  // somewhere to fly to.
  const hiddenHand = pl.hand.length > 0
    ? pl.hand.every(n => n === HIDDEN_CARD)
    : !!NET && p !== NET.seat;
  const miniHand = hiddenHand
    ? `<span class="minihand" data-animzone="hand:${p}">${nameKeys(pl.hand, `h${p}:`).map(k => `<span class="miniback" data-anim="${k}"></span>`).join('')}</span><span class="handcount">${
        pl.hand.length ? `hand ${pl.hand.length}` : '0 cards in hand'}</span>`
    : '';
  // round 13: the label used to be one long inline sentence that explained
  // itself at length every render and ate the width the cards needed. Now it
  // stacks ABOVE them in two short rows, and every card carries a ✕ that
  // forgets it. The ✕ rather than a bare card click on purpose: these are
  // real `cardHtml` scans, so hovering one previews it and right-clicking
  // opens the inspector, and a left-click that deleted the card would make
  // looking at it the same gesture as losing it.
  const seen = NET && p === foe() ? s.seenHand?.[NET.seat] : null;
  const sv = seenHandView(seen, seenDrop);
  // CT-174/#156: the head is the same in both states, and "✕ dismiss" is the
  // ONLY thing that can take the aid off the screen. Crossing off the last
  // card collapses it to the head plus a way back rather than deleting it —
  // ui/inspect.ts::seenHandView says why that difference is the whole report.
  const seenRestore = sv.dismissed
    ? `<button class="seendismiss" data-btn="seenrestore" title="put every crossed-off card back">↺ show all ${sv.dismissed}</button>`
    : '';
  const seenStrip = sv.show
    ? `<div class="seenhand${sv.emptied ? ' emptied' : ''}">
        <div class="seenhead">
          <span class="seenlabel">👁 Their hand, seen turn ${sv.turn}</span>
          ${seenRestore}
          <button class="seendismiss" data-btn="seenhideall" title="hide until they show their hand again">✕ dismiss</button>
        </div>
        ${sv.emptied
          ? `<div class="seenhint">all ${sv.dismissed} crossed off — the aid stays up until you dismiss it</div>`
          : `<div class="seenhint">may be out of date${sv.dismissed ? ` · ${sv.dismissed} crossed off` : ''} — ✕ a card to forget it</div>
        <div class="seencards">${sv.cards.map(c => `<span class="seenslot">${cardHtml(c.name)
          }<button class="seenx" data-btn="seendrop" data-i="${c.index}" title="forget ${esc(c.name)}" aria-label="Forget ${esc(c.name)}">✕</button></span>`).join('')}</div>`}
      </div>`
    : '';

  const handZone = opts.omitHand || hiddenHand ? '' :
    `<div class="zonelabel">${handLabel('Hand', pl.hand.length)}</div>
     <div class="zone" data-animzone="hand:${p}">${handZoneHtml(p)}</div>`;

  // the bin lives IN its player's region: a mini stack on the right that
  // opens a full dialog (bin-play clicks work from the dialog).
  // #4: when bin cards are legally usable as mods right now, say so loudly.
  const binLive = binUsableIndexes(legal);
  const binUsable = binLive.size > 0;
  const binKeys = nameKeys(pl.bin, `b${p}:`);
  // CT-82(b)/CR D6.16: the twin of CT-64 that nobody filed. These thumbs used to
  // carry no affordance at all, so a bin card that could be PLAYED right now
  // (CR 405.9 — Abyssal Evocation's grant, Trench Stalker's own line) took two
  // clicks from the panel while the same card in the dialog took one. Same
  // predicate as the dialog's own glow (`binUsableIndexes`), so the two
  // surfaces cannot come to disagree about which entry is live.
  //
  // ⚠ `data-btn`, NOT `data-act` — the same trap CR D6.16 documented on the cache
  // and CT-75 turned into a guard. The click delegator asks
  // `closest('[data-btn]')` FIRST, and this panel IS a `data-btn="binopen"`
  // ancestor, so a `data-act` on a thumb would lose to the panel at any depth.
  // CARD-TODO #64's prescribed fix was exactly that shape, and test/176 now
  // fails loudly if anyone writes it again.
  //
  /* CR D6.6d — WHICH THUMBS. The strip is an overlapping pile of the newest
   * BIN_PILE cards, oldest first. A targeted card DISPLACES the oldest and is
   * drawn LAST: the pile paints later siblings on top, so "last" is "surfaced
   * to the top of the bin". The pile never grows past BIN_PILE: its slot is a
   * fixed width (.linfo .regionbinthumbs), and `--n` spreads the cards across it.
   */
  const binAim = binTargets(p);   // CT-537: and by what
  const binTgt = [...binAim.keys()].sort((a, b) => a - b);
  const binShown = [
    ...pl.bin.map((_n, i) => i).filter(i => !binTgt.includes(i)).slice(-Math.max(0, BIN_PILE - binTgt.length)),
    ...binTgt.slice(-BIN_PILE),
  ];
  const binMini = `<div class="regionbin${binUsable ? ' hasmods' : ''}" data-btn="binopen" data-p="${p}"
      data-animzone="bin:${p}" title="open ${esc(pl.name)}'s bin">
      <div class="zonelabel">bin (${pl.bin.length})</div>
      <div class="regionbinthumbs" style="--n: ${binShown.length}">${binShown.map(i => {
        const tgt = binTgt.includes(i);
        return cardHtml(pl.bin[i]!, {
          anim: binView === p ? undefined : binKeys[i],
          playable: binLive.has(i),
          ...(tgt ? { badges: [binTargetBadge(true, binAim.get(i) ?? [])] } : {}),
          data: `${binLive.has(i) ? `data-btn="binplay" data-p="${p}" data-i="${i}" ` : ''}${
            tgt ? 'data-bintgt="1"' : ''}`.trim(),
        });
      }).join('') || '<span class="binempty">empty</span>'}</div>
      ${binUsable ? `<div class="binmodhint">${txtIcon('augment', '+')}${txtIcon('graft', '[Switch]')} playable as mods</div>` : ''}
    </div>`;

  // CR 112.13, 112.14: rot and debt are per-player counters that bite every single turn
  // (rot damages you at the start of deployment and never decays; debt eats
  // mana at the end of your next resource step). They live next to life, and
  // ONLY when non-zero, so a base-set game's identity row looks unchanged.
  // Both are optional fields on PlayerState — always read through E. Plain
  // words, no pictograph (report #221; test/494).
  const rot = e.rot(p), debt = e.debt(p);
  const counters =
    (rot ? `<span class="pcount rot" title="${rot} damage at the start of every deployment. Rot never decreases on its own.">rot ${rot}</span>` : '') +
    (debt ? `<span class="pcount debt" title="pay 1 mana per debt (${debt}) at the end of your next resource step; what you cannot pay carries over.">debt ${debt}</span>` : '');

  return {
    acting, focus,
    pnameFixed: `<span class="pname">${esc(pl.name)}${seatBadgeHtml(NET?.badges[p] ?? null, p)}<span class="linit${s.initiative === p ? '' : ' off'}"${
      s.initiative === p ? ' title="has the initiative"' : ''}> ${icon('star')}</span></span>`,
    life: `<span class="life${pickable(`player:${p}`) ? ' candidate' : ''}" data-act="player" data-p="${p}" data-tip="life"
        data-animzone="life:${p}"
        ><span class="lifeheart">♥</span><span class="lifenum">${pl.life - (lifeHeldNow.get(p) ?? 0)}</span>${playerPickNote(p)}</span>`,
    counters,
    resGrouped: resGroupedHtml(e, p),
    miniHand,
    seenStrip,
    fieldZone,
    tokenCorner,
    tokenStackCount: stacks.length,
    invaderPile: inv ? invaderPileHtml(region, inv.ents) : '',
    sentStrip,
    binMini,
    cache: regionCacheHtml(p),
    handZone,
  };
}

function resGroupedHtml(e: E, p: Seat): string {
  const s = h.state;
  const STATE: Record<string, number> = { open: 0, expended: 1, dormant: 2 };
  // owner, 2026-09-26: activating a dormant resource meant "threading the
  // needle" through a fan that showed ten pixels of each card. One you can
  // activate right now is WAKE: its run sorts first — next to the name and
  // life, the one spot on the block that does not move — and does not fan.
  const legal = legalFor(p);
  const wake = (i: number): boolean => legal.some(a =>
    (a.type === 'activateResource' || a.type === 'exchangePrismite') && a.index === i);
  const rank = (r: ResourceView): number => (r.state === 'dormant' && wake(r.index) ? -1 : STATE[r.state] ?? 3);
  const rs = [...resourceRow(e, p).resources]
    .sort((a, z) => rank(a) - rank(z) || a.kind.localeCompare(z.kind) || a.index - z.index);
  const groups: string[] = [];
  for (let i = 0; i < rs.length;) {
    let j = i;
    while (j < rs.length && rank(rs[j]!) === rank(rs[i]!) && rs[j]!.kind === rs[i]!.kind) j++;
    const run = rs.slice(i, j);
    // a run of two or more says how many it holds: the fan hides the count
    groups.push(`<span class="resgroup${rank(run[0]!) < 0 ? ' wake' : ''}">${run.map(r => resHtml(r, p, r.index, { title: false })).join('')}${
      run.length > 1 ? `<span class="rescount">${run.length}</span>` : ''}</span>`);
    i = j;
  }
  return `<span class="resrow lresrow" data-animzone="res:${p}">${groups.join('')}
      <span class="resmana"><b class="resmananum">${e.openMana(p)}</b> mana open${s.phase === 'planning' ? `<span class="resact"><span class="ressep"> · </span>${s.players[p]!.activationsLeft} activations</span>` : ''}</span>
    </span>`;
}

/**
 * THE REGIONS BOARD (docs/18-board-layout-v2.md; owner's sketch 2026-09-22).
 *
 * Two interlocking Ls. The opponent's region is the right-hand column from
 * the top down to their Invaders row, plus an offshoot at the top left that
 * holds their life, hand and deck, resources, cache and bin. Yours is the
 * mirror: the left-hand column from your Invaders row down, plus the offshoot
 * at the bottom right. Three things hold at once, and each answers a
 * different question a player has:
 *
 *   - VERTICAL POSITION says who CONTROLS a card: yours on the bottom half,
 *     theirs on the top — even mid-attack.
 *   - COLOUR and the L say whose REGION it is in. Region ≠ control: your
 *     attackers stand in THEIR battle block, in their colour; a token your
 *     invader makes sits in their Invaders row, which is on your half.
 *   - THE SEAM down the middle is the crossing. Every attack crosses it,
 *     regroup uncrosses it, nothing else does.
 *
 * The battle panel is drawn once, inside the battle block of the region the
 * battle is IN (`battle.region`: the defender's in round 1, the attacker's in
 * round 2). The other block is idle: it shows the counterattackers heading
 * for it, or nothing. Outside a battle both blocks shrink to a band and the
 * In Play zones take the room (style.css `.lboard.idle`).
 *
 * Nothing here is new markup for a card — every piece is `regionParts` /
 * `battleHtml`, so every anchor, affordance and click handler is the classic
 * board's. Only the arrangement is new. Sizing is the fit pass (ui/layout.ts)
 * over every `[data-fit]` zone after the paint.
 */
function lboardHtml(topSeat: Seat, botSeat: Seat, others: Seat[] = []): string {
  const s = h.state;
  const e = q();
  // the seat at the table keeps its hand in the dock; the other seat's hand
  // is normally the minihand summary, but a SPECTATOR sees both hands, and
  // then the top seat's hand zone renders in full — in its info offshoot
  const t = regionParts(topSeat);
  const y = regionParts(botSeat, { omitHand: true });
  const tRegion = e.homeRegion(topSeat), yRegion = e.homeRegion(botSeat);
  // #172: a game that ENDS mid-battle keeps its battle — and inFormationIds
  // keeps every unit in it out of the region panels whatever the phase — so
  // the fight is drawn after the game too, or the attackers vanish from the
  // post-game board. (Nothing in it is clickable then: nothing is legal.)
  const b = s.phase === 'battle' || s.phase === 'gameover' ? s.battle : null;
  const focus = focusRegion(s, botSeat);
  // the counterattack send box is drawn in the OTHER block (counterSendHtml)
  const battle = battleHtml({ sendApart: true });

  // BOARD ROUND 8 (owner, 2026-10-27): each player's info is ONE full-width
  // line — theirs the board's top row, mine its bottom row, just above the
  // action bar and the hand. Mine reads, left to right: the resources (they
  // take whatever the line has left) · the phase icons · bin · cache · name and
  // life at the right edge, where they always were. Theirs is the mirror, with
  // no phase icons and their hand's card backs under the name. The deck line
  // is gone: hovering (tapping) the name shows every pile as a number
  // (ui/infotip.ts) — and the name carries the deck's anchor, so a draw still
  // has somewhere to fly from.
  const info = (side: 'theirs' | 'mine', p: Seat, r: RegionParts, region: number): string => {
    const id = `<div class="lid"><div class="lidtop"><span class="lname" data-tip="counts" data-btn="infotip" data-p="${p}" data-animzone="deck:${p}">${
      r.pnameFixed}</span>${r.life}${r.counters}</div>${side === 'theirs' && r.miniHand ? `<div class="lhand">${r.miniHand}</div>` : ''}</div>`;
    // the cache keeps its slot when it is empty (owner, 2026-10-27: "keep a
    // stable slot even when empty, so things don't jump") — a placeholder
    // with nothing to open and no anchor, like the classic board's absence
    const cache = `<div class="lcache">${r.cache || '<div class="regioncache cempty"><div class="zonelabel">cache</div><span class="binempty">empty</span></div>'}</div>`;
    const bin = `<div class="lbin">${r.binMini}</div>`;
    const res = `<div class="lres" data-fit="res">${r.resGrouped}</div>`;
    const spect = r.handZone ? `<div class="lspect">${r.handZone}</div>` : '';
    const inner = side === 'mine'
      // the phase icons stand in the middle of the window (owner,
      // 2026-10-27), so the bin, cache and name are one cell on the right
      ? `${res}${phaseIconsHtml()}<div class="lend">${bin}${cache}${id}</div>`
      : `${id}${spect}${cache}${bin}${res}`;
    return `<div class="linfo ${side}${r.acting ? '' : ' inactive'}" data-region="${region}" data-p="${p}"><div class="lin">${inner}</div></div>`;
  };
  // CT-191 / report #177: "their hand, seen" was a row of the info block, and
  // in a battle that block was squeezed to two lines and CLIPPED (overflow and
  // `container-type: size` — the second also makes it the containing block
  // of anything positioned inside it, so no amount of `position` can let the
  // strip out). Since board round 8 the info is one line in every phase, so
  // the strip is never in it: it floats
  // over the In Play block of the region that is NOT the focus, at that
  // block's outer corner — the region the stack window also floats over
  // (placeStackFree), and the owner's own answer: "It's fine to sorta hover
  // over the inactive region, like how the stack can be on either side."
  // The outer corner keeps it clear of the stack (centred on that region's
  // battle band) and of the counterattack send box (in that band). Placed by
  // the stylesheet off that In Play's grid area, so there is
  // nothing to measure. Outside a battle your region is the focus, so it
  // floats over theirs.
  //
  // CT-552 / report #365 (mycheze, TUDN: "The revealed hand zone covers your
  // units when declaring an attack. I can't see my units here!"): when you
  // attack, the fight is in THEIR region, so "not the focus" is your own In
  // Play — and while you choose your attackers that is exactly where you
  // pick them from. So while the bottom seat is the attacker in the declare
  // step (not a counterattack, whose units wait in the fight's tray), the
  // strip stays over their In Play, where it stood a moment before in
  // deployment. The defender's blocks need no exception: they pick from
  // their own region, which is the focus then.
  const pickingFromMine = !!b && declaringNow(botSeat)
    && !counterPool(s, botSeat);
  const seenFloat = (r: RegionParts): string => {
    if (!r.seenStrip) return '';
    const over = focus === tRegion && !pickingFromMine ? 'mine' : 'theirs';
    return `<div class="lseen ${over}" data-region="${over === 'mine' ? yRegion : tRegion}">${r.seenStrip}</div>`;
  };
  // the In Play block: the field zone, with the region's own spell tokens in
  // a corner of their own. The corner is a fit zone of its own (owner,
  // 2026-09-23: tokens and invaders were "shrunk down so small" they could not
  // be used), so its width never depends on what the field holds. It stands at
  // the OUTER end of the band — my right, their left — where the unit row
  // rarely reaches (owner, 2026-10-29: at the seam end it "is taking up space
  // specifically used for your units, which can get cramped" in deployment);
  // style.css `.lplay .ltok { order }`. Same place in every phase.
  const play = (side: 'theirs' | 'mine', p: Seat, r: RegionParts, region: number): string =>
    `<div class="lplay ${side}${r.focus ? ` ${r.focus}` : ''}" data-region="${region}" data-p="${p}" data-fit="cards">
        ${r.tokenCorner ? `<div class="ltok" data-fit="cards" data-tip="tokens" data-p="${p}" style="--tokcols:${Math.min(4, r.tokenStackCount)}">${r.tokenCorner}</div>` : ''}
        <div class="regionmain">${r.fieldZone}</div>
      </div>`;
  // the Invaders row: everything standing in this region that its owner does
  // not control and that is not in a column. `battleHoldsInvaders` is false
  // on this board, so the region draws them itself. No caption, empty or full
  // (owner, 2026-09-23: the zone names were for planning the board, not for
  // playing on it) — an empty row collapses to nothing.
  //
  // While the region is FIGHTING they stand in a strip at the right of the
  // fight instead (owner, 2026-09-27: "spell tokens and other invaders can
  // actually be over on the right hand side of the battle area" — the columns
  // pack left, so that side was bare table), smaller than the units in the
  // line; the row was a full-width band of full-size cards that took ~140px
  // from the fight and held its columns at the 40px floor. ui/layout.ts
  // sizes the strip with the battle.
  const fightingIn = (region: number): boolean => !!b && b.region === region;
  const invaders = (side: 'theirs' | 'mine', _p: Seat, r: RegionParts, region: number): string => {
    const html = fightingIn(region) ? '' : r.invaderPile;
    return `<div class="linv ${side}${html ? '' : ' empty'}" data-region="${region}" data-fit="pile">
        ${html}
      </div>`;
  };
  // the battle block: the fight if it is here; else, while the defender
  // declares, the counterattack send box (it is fought HERE next round);
  // else the counterattackers heading here (they arrive next round, into
  // THIS block); else idle
  //
  // Report #351 (2026-11-08: the riding spell tokens "don't need to be up in
  // the 'invaders' zone. It should be down *below* your row of units, close to
  // your own bin"): every invader in a fight is the attacker's, so the pile
  // stands at the ATTACKER's end of the strip — the foot when the attacker's
  // half is below the vs line (the attacker's own screen: under their units,
  // the end nearest their info line and bin), the head when it is above (the
  // defender's screen, where it always stood). `data-end` says which; the
  // stylesheet places it. While a counterattack is being built its tray
  // holds the foot (CT-192), so the pile keeps the head then.
  const invEnd = (): 'foot' | 'head' =>
    b && attackerBelow(b) && !(b.step === 'declare' && myCounterPool()) ? 'foot' : 'head';
  const fight = (side: 'theirs' | 'mine', _p: Seat, r: RegionParts, region: number): string => {
    const here = fightingIn(region);
    const send = here ? '' : counterSendHtml();
    const side_ = here && r.invaderPile ? `<div class="linvside" data-end="${invEnd()}">${r.invaderPile.replace('class="zone invaderzone invpile', 'class="zone invaderzone invpile fanleft')}</div>` : '';
    const inner = here ? battle + side_ : send || r.sentStrip;
    const cls = here ? ' focus' : send ? ' sendhere' : inner ? ' incoming' : ' idle';
    // round 7: the counterattackers heading here wrap down the narrow idle
    // column (`band`), where they used to fan along one row of a wide block
    return `<div class="lfight ${side}${cls}" data-region="${region}" data-fit="${here ? 'battle' : send ? 'line' : inner ? 'band' : 'row'}">
        ${inner}
      </div>`;
  };

  // ROUND 7 (report #204): in a battle the block holding the fight takes most
  // of the board and the other region's column is a narrow band at the side.
  // `data-fight` says which column is the fight's — mine (left) or theirs
  // (right); style.css `.lboard[data-fight]` is that grid, and ui/layout.ts
  // shapeBoard sizes its tracks from the room there is
  const fightSide = b ? ` data-fight="${b.region === yRegion ? 'mine' : 'theirs'}"` : '';
  // spec 27: in a free-for-all battle the region being fought in takes the board; the other In
  // Play on screen (units there do not exist for this battle, CR 505.4b) folds to a band you can
  // open. A battle at a table down to two is the 1v1 kind, attacking out of home: nothing folds.
  const fold = b?.attackers && tbl.isTableGame(s) && s.phase === 'battle' && !tbl.stageOpen(s)
    ? (b.region === yRegion ? 'top' : 'mine') : null;
  const foldWho = fold === 'mine' ? (NET?.seat === botSeat ? 'your' : `${esc(s.players[botSeat]!.name)}'s`) : `${esc(s.players[topSeat]!.name)}'s`;
  const foldBtn = fold ? `<button class="mpexpand ${fold}" data-btn="tstage">Show ${foldWho} region ▾</button>` : '';
  // BOARD ROUND 8 (owner, 2026-10-27, after the first review: "you killed
  // the very important dynamic resizing of the regions"): each region is a
  // full-width FOOT and a column of the MIDDLE. Their foot is their info line
  // and their In Play under it; mine is my In Play and my info line under
  // it. Only the middle is split by the seam: my Invaders row and my battle
  // block on the left, their battle block and their Invaders row on the
  // right. Outside a battle the middle collapses to thin bands and the two
  // In Plays share the height, so each region is about half the table; in a
  // battle the block being fought in takes the height it needs (round 7,
  // ui/layout.ts shapeBoard). Your cards stay on the bottom half (axis 1).
  return `<div class="lboard${b ? ' fighting' : ' idle'}" data-focus="${focus}"${fightSide}${fold ? ` data-mpfold="${fold}"` : ''}>
      <div class="lback theirs a rc${tRegion}"></div><div class="lback theirs b rc${tRegion}"></div>
      <div class="lback mine a rc${yRegion}"></div><div class="lback mine b rc${yRegion}"></div>
      <div class="lseam"></div>
      ${others.length > 1 && !b ? splitTop(others, info, play) : `${info('theirs', topSeat, t, tRegion)}
      ${play('theirs', topSeat, t, tRegion)}`}
      ${invaders('mine', botSeat, y, yRegion)}
      ${fight('mine', botSeat, y, yRegion)}
      ${fight('theirs', topSeat, t, tRegion)}
      ${invaders('theirs', topSeat, t, tRegion)}
      ${play('mine', botSeat, y, yRegion)}
      ${info('mine', botSeat, y, yRegion)}
      ${seenFloat(t)}${seenFloat(y)}${foldBtn}
    </div>`;
}

/**
 * THE ACTIVE REGION'S RING (owner, 2026-09-23): one border round the whole
 * L of the focus region — info offshoot, In Play, battle block, Invaders
 * row — and, once they are IN it, the visiting player's info offshoot too
 * ("that stuff always travels with them"). The Ls are not rectangles, so it
 * is an SVG path the relayout pass draws from the measured blocks
 * (ui/layout.ts ringBoard). Each region keeps ONE colour whoever is looking
 * (`rc<region>`) so "the green region" means the same thing to both players.
 *
 * "Once they are in it" is the engine's `presentSeats`: the attacker enters
 * on DECLARING the attack, not when the battle opens (owner, 2026-09-26: while
 * you are still choosing attackers you are not there yet — the ring grows to
 * take you in when you commit). A player who does not attack never enters.
 *
 * BOARD ROUND 8 (owner, 2026-10-27): the ring is drawn OUTSIDE the board, on
 * a fixed layer over the whole table column (`#app > .lring`), because YOUR
 * region's ring now runs on down round the action bar and the hand and off the
 * bottom of the screen — and those are rows of #app, outside `.main`, which
 * clips. `.ltail` is your region's tint behind the action bar and the dock, in
 * every phase: "this is mine" holds even while the ring is on theirs.
 */
/**
 * spec 27 (owner, 2026-11-29): "it should just split the top area and show me
 * both of them". Outside a battle the top half is every opponent side by side,
 * clockwise from your left, each with their info line and what they have in play.
 */
function splitTop(seats: Seat[],
  info: (side: 'theirs', p: Seat, r: RegionParts, region: number) => string,
  play: (side: 'theirs', p: Seat, r: RegionParts, region: number) => string): string {
  const e = q();
  const cols = seats.map(p => ({ p, r: regionParts(p), region: e.homeRegion(p) }));
  return `<div class="mpsplit mpsplitinfo">${cols.map(c => `<div class="mpcol" style="--seat: var(--rgn${c.p})">${info('theirs', c.p, c.r, c.region)}</div>`).join('')}</div>
    <div class="mpsplit mpsplitplay">${cols.map(c => `<div class="mpcol" style="--seat: var(--rgn${c.p})">${
      tbl.seatHeadHtml(h.state, NET ? NET.seat : 0, c.p, NET?.peers ?? [])}${play('theirs', c.p, c.r, c.region)}</div>`).join('')}</div>`;
}

function lringHtml(botSeat: Seat): string {
  const s = h.state;
  const e = q();
  const yRegion = e.homeRegion(botSeat);
  const b = s.phase === 'battle' || s.phase === 'gameover' ? s.battle : null;
  const focus = focusRegion(s, botSeat);
  const visiting = !!b && !!s.regions[b.region]?.presentSeats.includes(b.attacker);
  return `<svg class="lring rc${focus}" data-ring="${focus === yRegion ? 'bottom' : 'top'}" data-visit="${visiting ? 1 : 0}" aria-hidden="true"><path/></svg>
    <div class="ltail rc${yRegion}" aria-hidden="true"></div>`;
}

/** CT-82(b)/CR D6.16: the bin indexes `seat` can do something with RIGHT NOW.
 *
 * ONE predicate, two surfaces. The dialog glows an entry and the region panel
 * hands its thumb a first-click affordance off the same set, so the two can
 * never come to disagree about which card is live — the argument made for
 * the cache's `playableCachedIndexes` (CR D6.16), and the reason that pair has stayed
 * honest. Every route a bin card can take that STARTS with a click on the card
 * is here: applied as a mod (#4), prophesied (CR 803.7c), or played outright
 * (CR 405.9). Nothing else in the bin is clickable at all. */
function binUsableIndexes(legal: readonly Action[]): Set<number> {
  const out = new Set<number>();
  for (const a of legal) {
    if ((a.type === 'augment' || a.type === 'graft' || a.type === 'prophesy') && a.from === 'bin') {
      out.add(a.index);
    } else if (a.type === 'playFromBin') out.add(a.binIndex);
  }
  return out;
}

/**
 * CR D6.6d/CT-169 — the cards in `seat`'s bin that something on the stack is
 * currently AIMING AT.
 *
 * Owner report #154, room ZSPG action 200: *"When a card or effect is
 * targeting something in the bin, have that card visually surface to the top
 * of the bin so that it's easy to hover over and see by all players without
 * needing to click into the bin."* The live case in that game is action 199 —
 * a Hooba-Mon trigger on the stack pointed at `Smouldering Inferno` in a bin
 * six cards deep, while the region panel showed only the last three.
 *
 * ⚠ "BY ALL PLAYERS" IS THE HALF A FIX WRITTEN FROM THE ACTOR'S SEAT MISSES,
 * and it is why the derivation is the STACK and not the pending decision. A
 * decision is nulled by `server/view.ts` before it reaches the seat that is
 * not answering it, so anything read off `state.decision` is invisible to the
 * opponent by construction — while the item's declared targets are on the
 * public stack precisely so that they can be responded to. That is also what
 * making a bin card a real declared target (CR 110.1a) instead of a
 * mid-resolution pick bought: *"the spell went on the stack with nobody able to see
 * what it was reaching for"* (cards/sets/batch-fire-b.ts). The information has
 * been on the wire ever since; nothing drew it.
 *
 * `E.binIndexOf` resolves the ref, so a `nth` copy lands on the copy the
 * ENGINE will look up at resolution, and a ref whose card has left the bin
 * surfaces nothing rather than surfacing the wrong card.
 *
 * CT-537 (report #341, ASSX): it keeps WHAT aims at each entry too —
 * bin index → the aiming stack items' names, bottom of the stack first, one
 * name per item. "🎯 targeted" alone could not say which of two Dropslime
 * copies Blightwalker's recall was on and which Combustible Bogwalker's.
 * The name is the stack row's own (`it.card ?? it.label`), so the chip and
 * the row a player hovers read the same.
 */
function binTargets(seat: Seat): Map<number, string[]> {
  const e = q();
  const out = new Map<number, string[]>();
  for (const it of h.state.stack) {
    const hit = new Set<number>();
    for (const p of it.parts) {
      if (p.spent) continue;   // a spent part will do nothing — it aims at nothing
      for (const t of p.targets) {
        if (!('bin' in t) || t.bin.seat !== seat) continue;
        const i = e.binIndexOf(t.bin);
        if (i >= 0) hit.add(i);
      }
    }
    for (const i of hit) out.set(i, [...(out.get(i) ?? []), it.card ?? it.label]);
  }
  return out;
}

/**
 * CR D6.6d/CT-169: the badge that says WHY a bin card is showing. One class, one
 * tooltip, two surfaces — the discipline `binUsableIndexes` above already
 * keeps, so the panel and the dialog can never come to mean different things
 * by the same chip.
 *
 * Only the LABEL is width-driven, and measured: a region thumb is 46px and
 * "🎯 targeted" renders 42px wide inside it, which `.badge`'s
 * `text-overflow: ellipsis` then eats (Chrome 151, 1400×900). BL-23 made
 * exactly this argument for `packBadgeLine` — "the same strip is drawn over a
 * 40px sent-strip thumb and a 116px cache entry" — so the crosshair goes on
 * the thumb and the words go where there is room for them.
 */
const binTargetBadge = (short: boolean, aimers: readonly string[]): Badge => {
  // CT-537: say BY WHAT, on hover on both surfaces. The chip's own label stays
  // short — the strip holds ~14 characters and "Combustible Bogwalker" is 21 —
  // so the dialog spells the names out under the card instead (.bintgtby).
  const who = aimers.length ? aimers.join(' and ') : 'something on the stack';
  return {
    t: short ? '🎯' : '🎯 targeted', cls: 'tgtnow',
    title: `${who} ${aimers.length > 1 ? 'are' : 'is'} aiming at this card — it is shown here so both `
      + 'players can see it without opening the bin',
  };
};

/** the full-bin dialog (opened from a region's mini bin) — bin cards keep
 * their data-act so augment/graft-from-bin still works from here */
let binView: Seat | null = null;
function binDialogHtml(): string {
  if (binView === null) return '';
  const p = binView;
  const pl = h.state.players[p]!;
  const legal = legalFor(p);
  const binKeys = nameKeys(pl.bin, `b${p}:`);
  const live = binUsableIndexes(legal);
  const aim = binTargets(p);   // CR D6.6d/CT-169, and CT-537's names
  let anyUsable = false;
  const items = pl.bin.map((n, i) => {
    // #4: bin cards that can be applied as mods RIGHT NOW carry a badge and glow
    const canAug = legal.some(a => a.type === 'augment' && a.from === 'bin' && a.index === i);
    const canGraft = legal.some(a => a.type === 'graft' && a.from === 'bin' && a.index === i);
    // CR 803.7c: "I can be prophesied from your bin" (Angel of Anguish) — the only
    // way a bin card leaves the bin without being a mod
    const canProph = legal.some(a => a.type === 'prophesy' && a.from === 'bin' && a.index === i);
    // CR 405.9, 405.9a: a bin card that may be PLAYED right now — under Abyssal
    // Evocation's battle grant, or the card's own "played from your bin" line
    // (Trench Stalker). legalActions already knows which; this just renders it.
    const canPlay = legal.some(a => a.type === 'playFromBin' && a.binIndex === i);
    // CT-82(b)/CR D6.16: the badges above are per-ROUTE; "does this entry glow" is
    // the one fact the region panel's thumb needs too, so it is READ from the
    // shared predicate rather than recomputed here. Two copies of this
    // disjunction is how the panel would come to offer a click the dialog says
    // is not there.
    const usable = live.has(i);
    anyUsable ||= usable;
    const badges: Badge[] = [];
    // CR D6.6d/CT-169: the same chip the region thumb wears, first, because "this
    // is what the spell is pointed at" outranks every route chip below it
    const aimers = aim.get(i);
    if (aimers) badges.push(binTargetBadge(false, aimers));
    if (canAug || canGraft) {
      badges.push({
        t: `${canAug ? txtIcon('augment', '+') : ''}${canGraft ? txtIcon('graft', '[Switch]') : ''} usable as mod`,
        mod: true, html: true,
      });
    }
    if (canProph) badges.push({ t: '📜 prophesy from bin', cls: 'proph on' });
    if (canPlay) badges.push({ t: '▶ playable from bin', cls: 'proph on' });
    const card = cardHtml(n, {
      playable: usable, badges, anim: binKeys[i],
      data: `data-act="bin" data-p="${p}" data-i="${i}"${aimers ? ' data-bintgt="1"' : ''}`,
    });
    // CT-381 (report #201): a finger's tap on the card only READS it, and a
    // dialog's cards never drag — so a usable card carries a button, the
    // finger's route to the same handleBinClick a mouse click on the card
    // reaches. Shown on touch only (style.css .binuse); a button is a button.
    // CT-537 (report #341): under a targeted card, the whole of "by what", with
    // room to wrap — two Dropslime copies, two recalls, each says whose it is
    const by = aimers ? `<div class="bintgtby">by ${esc(aimers.join(' and '))}</div>` : '';
    if (!usable) return by ? `<div class="binentry">${card}${by}</div>` : card;
    const routes = [canPlay, canProph, canAug || canGraft].filter(Boolean).length;
    const verb = routes > 1 ? 'Use…' : canPlay ? '▶ Play' : canProph ? '📜 Prophesy' : `${txtIcon('augment', '+')} Use as mod`;
    return `<div class="binentry">${card}${by}<button class="binuse" data-btn="binuse" data-p="${p}" data-i="${i}">${verb}</button></div>`;
  }).join('');
  return `<div class="overlay mainonly"><div class="overlaybox binbox" role="dialog" aria-label="${esc(pl.name)}'s bin">
    <h3>${esc(pl.name)}'s bin (${pl.bin.length})</h3>
    ${anyUsable ? `<div class="binmodbanner">${txtIcon('augment', '+')} Glowing cards can be applied to a ${
      // CR 723.4: not always a unit — a virus from the bin can go onto a spell on
      // the stack too, and this banner used to deny that in so many words.
      modHostPhrase(modHosts(legal, { from: 'bin', mode: 'augment' }, h.state))
    } as a mod right now — <span class="mouseonly">click one</span><span class="touchonly">tap its button</span>, then pick a host.</div>` : ''}
    <div class="zone binzone bindialog">${items || '<span class="binempty">empty</span>'}</div>
    <button data-btn="binclose">Close</button>
  </div></div>`;
}

/** CR 407.1, 407.1a: the erased pile — cards taken OUT OF THE GAME. Not a zone anything is
 * played from, and nothing here is ever clickable; it exists because the
 * information is public and there was no way to look at it ("I dont think
 * there's currently a way to view erased cards").
 *
 * CR 410.5a sends every dying token through a bin and then erases it, so the pile
 * itself is now mostly dead Wisps. The engine's record keeps them; the VIEW
 * lists only the real cards and says how many tokens it left out —
 * erasedPileView() in ui/inspect.ts owns that decision and is tested there. */
let erasedView: Seat | null = null;
function erasedDialogHtml(): string {
  if (erasedView === null) return '';
  const pl = h.state.players[erasedView]!;
  // the owner, 2026-09-28: the title and the cards, nothing else — no banner,
  // and erased tokens are neither listed nor counted (CR 410.5a: every dead token is
  // erased, and a token was never a card)
  const gone = erasedPileView(pl.erased);
  const empty = gone.cards.length === 0 ? '<span class="binempty">none</span>' : '';
  return `<div class="overlay mainonly"><div class="overlaybox binbox" role="dialog" aria-label="${esc(pl.name)}'s erased cards">
    <h3>${esc(pl.name)}'s erased cards (${gone.cards.length})</h3>
    <div class="zone binzone bindialog">${gone.cards.map(n => cardHtml(n, {})).join('')}${empty}</div>
    <button data-btn="erasedclose">Close</button>
  </div></div>`;
}

// (bins moved into their players' info lines — see regionParts/binDialogHtml)

// ── CR D6.6: the cache — a fourth zone, and a PUBLIC one ──────────────────
//
// Both players see every cached card and the prophecy attached to it (CR D6.6), so
// this renders identically for either seat and the server does no redaction.
// Being cached is NOT permission to play: an entry is playable only through a
// FULFILLED prophecy (free, ignoring affinity — CR 803.7h) or a live glimpse stamp
// (pay the mana, ignoring affinity — CR 403.3a, 403.3c), and everything else just sits there.

/** the seat whose cache the full dialog is showing, or null */
let cacheView: Seat | null = null;

/** THE CACHE CHIP — one per entry, and the SAME chip on the table thumb, the
 * hand strip and the cache dialog (owner, 2026-10-01: "the WHOLE cache
 * interface and UI and text and everything is pretty bad and needs to be
 * reworked"; the owner chose "counter + state"):
 *
 *   ⏳ 5/13  a counting prophecy, ticking (E.prophecyProgress — the same delta
 *            the fulfilment test reads, so the count and the ✓ cannot disagree)
 *   waiting  a prophecy whose condition is a state, with nothing to count
 *   ✓ free   a fulfilled prophecy: play it free, ignoring affinity
 *   ⚡ turn  a live glimpse: play it this turn for its mana, ignoring affinity
 *   spent    neither, any more
 *
 * Short on purpose — it rides a 30–50px thumb. The title says it in full. */
function cacheChip(p: Seat, i: number): Badge & { title: string } {
  const e = q();
  const cc = e.cache(p)[i]!;
  const via = e.cachePermission(p, i);
  const pr = cc.prophecy;
  // CR 803.7g: fulfilment latches, so "✓ free" never goes back to counting
  if (pr && (pr.fulfilled || via === 'prophecy')) {
    return { t: '✓ free', cls: 'proph on', title: `Prophecy fulfilled (${pr.condition}): play it free, ignoring affinity` };
  }
  if (via === 'glimpse') {
    return { t: '⚡ turn', cls: 'glimpse on', title: 'Glimpsed: play it this turn for its mana, ignoring affinity' };
  }
  if (pr) {
    const prog = e.prophecyProgress(p, pr);
    return prog
      ? { t: `⏳ ${prog.done}/${prog.need}`, cls: 'proph',
        title: `Prophecy: ${pr.condition}. ${prog.done} of ${prog.need} ${prog.unit}${prog.need === 1 ? '' : 's'} so far` }
      : { t: 'waiting', cls: 'proph', title: `Prophecy: ${pr.condition}. Not yet` };
  }
  return { t: 'spent', cls: 'spent', title: 'Spent: it can no longer be used' };
}

/** " — 2 turns to go" for a counting prophecy that is not there yet; '' for a
 * fulfilled one, a state condition, or no prophecy at all. The number is the
 * engine's (E.prophecyProgress reads the same delta the fulfilment test
 * reads), so the meter and the ✓ cannot disagree. */
function prophecyToGo(p: Seat, cc: CachedCard): string {
  const pr = cc.prophecy;
  if (!pr || pr.fulfilled) return '';
  const prog = q().prophecyProgress(p, pr);
  if (!prog) return '';
  const left = prog.need - prog.done;
  return left > 0 ? ` — ${left} ${prog.unit}${left === 1 ? '' : 's'} to go` : '';
}

/** one cache entry: the real scan, its short status chips, and — under the
 * card, where a sentence can actually be read — the prophecy condition. */
function cacheCardHtml(p: Seat, i: number, opts: { clickable?: boolean } = {}): string {
  const cc = cacheOf(p)[i]!;
  const via = q().cachePermission(p, i);
  // CR 403.6: a cached card is a legal TARGET (Prismatic Observer) — in BOTH
  // players' caches, so the highlight is not gated on whose zone this is
  const candidate = cc.uid !== undefined && pickable(`cache:${p}:${cc.uid}`);
  const pr = cc.prophecy;
  const met = !!pr?.fulfilled || via === 'prophecy';
  // CR 403.3d: permission is not the whole story — a cached card is still played
  // "as if it were in your hand", so its TIMING gate applies on top. Say which
  // it is, rather than letting a permitted-but-unplayable card look broken.
  //
  // Report #78: it must say WHICH gate, and only after asking. This used to
  // print "…but only during deployment" whenever a permitted entry was not in
  // the legal list — during deployment, at a card that was merely unaffordable.
  // cacheBlockReason (ui/inspect.ts) asks the cache offer loops' questions in
  // their order (CR 702.2d: every mode — a battle Virus is not "only during
  // deployment") and this prints the answer it gets.
  const TIMING_WORD: Record<string, string> = { deploy: 'deployment', battle: 'battle', haste: 'the haste step' };
  const e = q();
  const when = via ? TIMING_WORD[e.cachedTiming(p, i)] ?? '' : '';
  const why: CacheBlock = opts.clickable ? cacheBlockReason(e, p, i, legalFor(p)) : 'none';
  const stale =
    why === 'mana' ? `<div class="cachepay none">…but it needs ${e.manaToPlay(p, cc.card)} mana and you have ${e.openMana(p)}</div>`
      : why === 'no-target' ? '<div class="cachepay none">…but there is nothing legal to aim it at</div>'
        : why === 'timing' && when ? `<div class="cachepay none">…but only during ${when}</div>`
          : '';
  const meta = [
    // CR 203.5b: this used to append "(released at haste)" off a marker the engine
    // no longer stores, because the marker never meant that — it widens the
    // window in which the card may be PROPHESIED, which is a fact about a card
    // still in hand, not about one already sitting here.
    // the chip on the card says the state; these lines say it in words, once.
    // A prophecy still counting is WAITING, never "spent" (the dialog said
    // spent until 2026-10-01; cacheSpent always said otherwise).
    pr ? `<div class="cachecond${met ? ' met' : ''}">📜 ${esc(pr.condition)}${prophecyToGo(p, cc)}</div>` : '',
    via === 'prophecy' ? '<div class="cachepay free">play it free</div>' :
      via === 'glimpse' ? '<div class="cachepay">play it this turn for its mana</div>' :
        pr ? '' : '<div class="cachepay none">spent: it can no longer be used</div>',
    stale,
  ].join('');
  const card = cardHtml(cc.card, {
    anim: cacheAnimKeys(p)[i],
    badges: [cacheChip(p, i)],
    // CR 720.5a: the `|| cacheModActions(...)` that used to sit here is gone. It
    // existed because a spent entry was still moddable and therefore still
    // worth glowing; now a mod offer implies a permission, so the permission
    // alone is the answer and the two can no longer drift apart.
    playable: !!opts.clickable && via !== null,
    candidate,
    data: `data-act="cache" data-p="${p}" data-i="${i}"`,
  });
  return `<div class="cacheentry">${card}${meta}</div>`;
}

/** motion keys for a seat's cache, index-aligned with cacheOf(seat). The uid
 * is the real handle; an entry cached before uids existed falls back to
 * name+occurrence, exactly as ui/motion.ts does. */
function cacheAnimKeys(p: Seat): string[] {
  const cache = cacheOf(p);
  const fb = nameKeys(cache.map(c => c.card), `c${p}:`);
  return cache.map((cc, i) => (cc.uid !== undefined ? `c${cc.uid}` : fb[i]!));
}

/**
 * CR 403.5, 801.9i: a cache entry that can never be USED again — no prophecy to fulfil,
 * and either no glimpse stamp at all or one that has expired.
 *
 * Since 2026-09-20 (CR 801.9i) it really is dead now. This comment used to say "not
 * quite dead (you may still augment or graft from cache)", which was the
 * engine bug — an expired glimpse stayed a live graft forever. Permission
 * governs the cache's mod verbs exactly as it governs its play verb, so a
 * spent entry is spent for every purpose. The row still shows (the zone is
 * public, and a player may want to look) — it just does nothing.
 *
 * Playtest 2026-08-20: "cards in the cache that are expired should be hidden.
 * Still able to be shown or viewed, but mostly out of sight."
 */
function cacheSpent(p: Seat, i: number): boolean {
  const cc = cacheOf(p)[i];
  if (!cc) return false;
  if (cc.prophecy) return false;                       // a condition may yet be met
  if (cc.playableUntilTurn === undefined) return true;  // never had permission
  return h.state.turn > cc.playableUntilTurn;           // the glimpse window closed
}

/** the seats whose spent cache entries the player has asked to see */
let showSpentCache = new Set<Seat>();

/** the augment/graft actions available from `seat`'s cache entry `i` — CR 403.3b's
 * "you CAN augment or graft from cache", under CR 720.5a's permission gate, so
 * this is empty for exactly the entries `cacheSpent` calls spent. */
function cacheModActions(seat: Seat, i: number): Action[] {
  return legalFor(seat).filter(a =>
    (a.type === 'augment' || a.type === 'graft') && a.from === 'cache' && a.index === i);
}

/** the cache panel in a player's info block, beside their bin.
 *
 * REWORKED 2026-10-01 (owner: "the WHOLE cache interface and UI and text and
 * everything is pretty bad"; the owner picked the shape). It is the bin's
 * shape now: a label and the cards, nothing else.
 *  - every LIVE entry is a real thumb, side by side (not a fan, so each chip
 *    shows), sized from the block's height like the bin (`--cacheth`);
 *  - each thumb wears its `cacheChip` — ⏳ 5/13, waiting, ✓ free, ⚡ turn — so
 *    the prophecy count ticks on the table where both players see it (CR D6.6a,
 *    and the owner's "a number that ticks up/down … visible from the normal
 *    play view");
 *  - the status SENTENCES that used to sit under it ("1 ready — not this
 *    step", "nothing live", the meter line) are gone: the chip and the glow
 *    say it, and the dialog says it in words;
 *  - spent entries are not on the table. They are inert for good, so all the
 *    table shows of them is a dim "N spent" when nothing else is left, which
 *    keeps the dialog one click away.
 * Rendered only when the zone is non-empty, so a base-set game is unchanged. */
function regionCacheHtml(p: Seat): string {
  const cache = cacheOf(p);
  if (!cache.length) return '';
  const legal = legalFor(p);
  const mine = bothSeats() || NET!.seat === p;   // one seat per screen knows no legal actions for the other
  const hot = mine && legal.some(a =>
    (a.type === 'playCached' || ((a.type === 'augment' || a.type === 'graft' || a.type === 'prophesy') && a.from === 'cache')));
  const keys = cacheAnimKeys(p);
  const liveIdx = cache.map((_, i) => i).filter(i => !cacheSpent(p, i));
  const spent = cache.length - liveIdx.length;
  // the newest two; older live ones fold into a "+N" that opens the dialog
  const shown = liveIdx.slice(-2);
  const folded = liveIdx.length - shown.length;
  // CT-64/CR D6.16: a thumb that can be PLAYED right now plays on one click; every
  // other thumb — and every other pixel of the panel — still opens the dialog.
  // Same predicate as the hand-side strip (handCachedHtml), so the two surfaces
  // cannot disagree about which entry is live.
  //
  // ⚠ `data-btn`, NOT the `data-act="cache"` the dialog entries carry. The
  // click listener asks `closest('[data-btn]')` FIRST and only then
  // `closest('[data-act]')`, and this panel IS a `data-btn="cacheopen"`
  // ancestor — so a `data-act` on a thumb would lose to the panel in a real
  // browser no matter how deep it sat. `closest` matches the element itself
  // before any ancestor, so a `data-btn` on the thumb is the one attribute that
  // wins. `cacheplay` hands straight to `handleCacheClick`, the dialog's own
  // handler, so the two routes play the same card by the same code.
  const playNow = mine ? new Set(playableCachedIndexes(legal)) : new Set<number>();
  const thumbs = shown.map(i => {
    const chip = cacheChip(p, i);
    // CT-551/report #364: the chip sits BESIDE the card, so the hover zoom
    // (which copies the card alone) lost it. `data-cslot` names the entry, and
    // decorateZoom re-hangs the same cacheChip on the copy as a die.
    const slot = `data-cslot="${p}:${i}"`;
    return `<div class="cthumb" title="${esc(`${cache[i]!.card}: ${chip.title}`)}">${cardHtml(cache[i]!.card, {
      anim: cacheView === p ? undefined : keys[i],
      playable: playNow.has(i), cached: playNow.has(i),
      data: playNow.has(i) ? `data-btn="cacheplay" data-p="${p}" data-i="${i}" ${slot}` : slot,
    })}<span class="cchip ${chip.cls ?? ''}">${esc(chip.t)}</span></div>`;
  }).join('');
  const label = liveIdx.length
    ? `cache ${liveIdx.length}`
    : `cache · ${spent} spent`;
  return `<div class="regioncache${hot ? ' hasplay' : ''}${liveIdx.length ? '' : ' onlyspent'}" data-btn="cacheopen" data-p="${p}"
      data-animzone="cache:${p}"
      title="the cache: both players see it. Click to open${playNow.size ? ', or click a glowing card to play it' : ''}">
    <div class="zonelabel">${label}</div>
    ${liveIdx.length ? `<div class="cthumbs">${thumbs}${folded ? `<span class="cmore">+${folded}</span>` : ''}</div>` : ''}
  </div>`;
}


/** see ui/inspect.ts — the pure logic lives there so it can be unit-tested.
 * Report #194: never where undo is on offer (ui/undo.ts) — a slip there is
 * one ↶ away, and the bar is for battle, where it is not. */
function needsConfirm(u: Entity, a: Extract<Action, { type: 'activateAbility' }>): boolean {
  if (undoAvailable(h.state, NET)) return false;
  return activationNeedsConfirm(q(), u, a);
}

/** see ui/inspect.ts */
function playableCached(seat: Seat): string[] {
  return playableCachedNames(cacheOf(seat), legalFor(seat));
}

/** the full cache dialog — the zone is public, so this opens for either seat */
function cacheDialogHtml(): string {
  if (cacheView === null) return '';
  const p = cacheView;
  const pl = h.state.players[p]!;
  const cache = cacheOf(p);
  const mine = bothSeats() || NET!.seat === p;
  const live = cache.map((_, i) => i).filter(i => !cacheSpent(p, i));
  const spent = cache.map((_, i) => i).filter(i => cacheSpent(p, i));
  const showSpent = showSpentCache.has(p);
  const items = live.map(i => cacheCardHtml(p, i, { clickable: mine })).join('');
  const spentItems = spent.length
    ? `<div class="spentcache">
        <button data-btn="cachespent" data-p="${p}">${showSpent ? '▾' : '▸'} ${spent.length} spent
          <span style="color:var(--dim)">— expired or never permitted</span></button>
        ${showSpent ? `<div class="zone binzone bindialog cachezone dim">${
          spent.map(i => cacheCardHtml(p, i, { clickable: mine })).join('')}</div>` : ''}
      </div>` : '';
  const anyPlayable = cache.some((_, i) => q().cachePermission(p, i) !== null);
  return `<div class="overlay mainonly"><div class="overlaybox binbox cachebox" role="dialog" aria-label="${esc(pl.name)}'s cache">
    <h3>${esc(pl.name)}'s cache (${cache.length})</h3>
    <div class="hint">Both players see the cache. A cached card can be used only once its
      prophecy is fulfilled (free) or while a glimpse allows it (this turn, for its mana).
      Affinity is ignored either way.</div>
    ${anyPlayable && mine ? `<div class="binmodbanner">Glowing cards can be used right now — ${clickOrTap()} one.</div>` : ''}
    <div class="zone binzone bindialog cachezone">${items || '<span class="binempty">nothing live</span>'}</div>
    ${spentItems}
    <button data-btn="cacheclose">Close</button>
  </div></div>`;
}

/** the main button's words, its key hint and its small second line (ui/nextstep.ts) */
function mainBtnLabel(seat: Seat, key: string): string {
  const l = passLabel(h.state, seat);
  return `${esc(l.text)} <span class="kh">(${key})</span>${l.note ? `<span class="btnnote">${esc(l.note)}</span>` : ''}`;
}

// ── rules reference + judge (in-game help) ────────────────────────────

let helpOpen = false;
let judgeOpen = false;
let judgeBusy = false;
/** one source in a judge answer's legend, as bot/app.py `_sources_payload` sends it */
type JudgeSource = { n: number; name: string; authority: string; url?: string | null };
const judgeLog: { q: string; a: string; cards: { title: string }[]; sources?: JudgeSource[]; failed?: boolean }[] = [];

/** one glossary entry as a reference row under a card in the inspector */
const glossRow = (e: GlossEntry): string =>
  `<div class="helprow"><b>${iconizeText(e.term)}</b><span>${iconizeText(e.short ?? e.text)}</span></div>`;

/* The `? rules` overlay itself — the rules reference and the "How to use the
 * interface" guide — lives in ui/rules.ts and ui/tutorial.ts: the copy is the
 * game's own documents (the help cards, the manual, the printed reminders)
 * and it must read as those, never as this client's rulings. The search box
 * is wired once, here, with a delegated listener, because every paint
 * replaces the overlay's DOM. */
installRulesOverlay();
// the comprehensive rules arrive (or Enter in its search moved): redraw the board's box
onCrChange(() => { if (helpOpen) render(); });
function helpOverlayHtml(): string {
  return `<div class="overlay mainonly">${helpBoxHtml()}</div>`;
}

/** one token as a scan plus its own stat line and text — the whole point is
 * not having to remember what a Wraith is */
function tokenRowHtml(name: string): string {
  let type = '', text = '', p = 0, t = 0;
  try { const c = getCard(name); type = c.type; text = c.text; p = c.power; t = c.toughness; }
  catch { return ''; }
  // a SPELL token has no meaningful printed P/T (its X is supplied when it is
  // created — "Create a Crystal 2" is a Crystal with X=2), so don't print one
  const stats = /spell/i.test(type) ? '<span class="hint">X set when created</span>' : `<b>${p}/${t}</b>`;
  return `<div class="tokenrow">
    ${cardHtml(name, { data: `data-prev="${esc(name)}"` })}
    <div class="tokenbody">
      <div class="tokenname">${esc(name)} ${stats}</div>
      <div class="hint">${iconizeText(type)}</div>
      ${text ? `<div class="hint">${iconizeText(text)}</div>` : ''}
    </div>
  </div>`;
}

// ── right-click card inspector ────────────────────────────────────────
let inspect: {
  name: string;
  id?: EntityId;
  rulings: string[] | null;   // null = still loading
  error?: string;
} | null = null;

function openInspector(name: string, id?: EntityId): void {
  inspect = { name, id, rulings: null };
  render();
  fetch(`/api/cardinfo?name=${encodeURIComponent(name)}`)
    .then(r => r.json())
    .then((r: { rulings?: unknown[]; error?: string }) => {
      if (!inspect || inspect.name !== name) return;
      inspect.rulings = (r.rulings ?? []).map(x => String(x));
      inspect.error = r.error;
      render();
    })
    .catch(() => { if (inspect?.name === name) { inspect.rulings = []; inspect.error = 'rulings unavailable (judge offline?)'; render(); } });
}

function inspectorHtml(): string {
  if (!inspect) return '';
  const name = inspect.name;
  let text = '', type = '';
  try { const c = getCard(name); text = c.text; type = c.type; } catch { /* unknown */ }
  // the details screen leads with the box AS THE GAME SEES IT: live when
  // there is a unit behind it, printed otherwise
  const u = inspect.id !== undefined ? h.state.entities[inspect.id] : undefined;
  const box = u ? entityTextBox(q(), u) : printedTextBox(name);
  // every attribute on that box gets its reminder text — including the ones
  // that are switched off, which is exactly when a player goes looking
  const attrs = box.attrs.map(a => a.attr);
  // CR D6.10: on a card whose whole rules content IS its type-line attributes, the
  // text box now prints each marker with its reminder — so repeating the same
  // sentence here is the CT-164 complaint ("the text is often redundant")
  // reappearing one panel over. Drop only the rows the box already states; a
  // card with printed text keeps every row, because its box says none of them.
  const inBox = new Set(attrReminders(name).map(r => r.attr));
  const attrShown = box.attrs.filter(a => !inBox.has(a.attr));
  const attrRows = attrShown.length
    ? attrShown.map(a => `<div class="attrgloss${a.active ? '' : ' off'}">${
        glossRow(GLOSSARY.find(e => e.term === a.attr) ?? { term: a.attr, text: 'see the rules reference' })
      }</div>`).join('')
    : box.attrs.length
      ? '<div class="hint">stated in the card text above</div>'
      : '<div class="hint">no attributes</div>';
  // Playtest ask: every keyword this card (or a ruling about it) MENTIONS gets
  // its reminder text right here, not behind the ? button. Scanned from the
  // printed text, the type line, the text of any mod riding on this unit, and
  // the rulings — minus the card's own attributes, which have their own
  // section directly above.
  const modTexts = (u?.mods ?? []).map(mid => {
    const m = h.state.entities[mid];
    try { return m ? getCard(m.card).text : ''; } catch { return ''; }
  });
  const referenced = glossaryHits(
    [type, text, ...modTexts, ...(inspect.rulings ?? [])], { skip: attrs });
  // UZRG ("Primordial Coalescence isn't showing the Tokens it creates"):
  // the DECLARED creates list, plus an inflection-tolerant scan of the box the
  // inspector is actually showing — so a token named in granted (CR 109.8) or
  // donated text counts, and "Wraiths" finds Wraith.
  const tokenRows = tokensCreatedBy(name, u ? { e: q(), unit: u } : undefined)
    .map(tokenRowHtml).join('');
  // Ledger #24 (ZQPC): "Scholar of the Void doesn't say what the Beyond card it
  // can transform into does". The back face gets the SAME row builder the
  // tokens do — tokenRowHtml prints stats, type line and rules text off a bare
  // name, which is exactly what "say what it does" means — and it must be
  // readable while the card is still in hand, because the cost of finding out
  // the other way is discarding your entire hand.
  const transformRows = transformFaces(name, u ? { e: q(), unit: u } : undefined)
    .map(tokenRowHtml).join('');
  // #85: "Soul Siphon should have a way of showing, WHILE IN YOUR HAND, what
  // the X value is for each player." The hand chip is a few pixels of corner;
  // this panel is where a player actually reads a card, and it showed no X at
  // all. Whose "you" it is: the seat this client plays in, or — where there is
  // no single viewer — the inspected unit's own controller.
  const xseat: Seat = NET ? NET.seat : (u?.controller ?? 0);
  const xRows = xPreviewFor(name, xseat);
  const refRows = referenced.length
    ? referenced.map(glossRow).join('')
    : `<div class="hint">${inspect.rulings === null
      ? 'checking the text and rulings…' : 'nothing else to explain'}</div>`;
  const rulings = inspect.rulings === null
    ? '<div class="hint">loading rulings…</div>'
    : inspect.rulings.length
      ? inspect.rulings.map(r => `<div class="rulingrow">${esc(r)}</div>`).join('')
      : `<div class="hint">no recorded rulings for this card${inspect.error ? ` (${esc(inspect.error)})` : ''}</div>`;
  return `<div class="overlay mainonly"><div class="overlaybox inspectbox" role="dialog" aria-label="${esc(name)}">
    <h3>${esc(name)} <span class="hint">${iconizeText(type)}</span></h3>
    <div class="inspectscroll">
      <div class="inspecttop"><img src="${art(name)}" alt="" onerror="this.style.display='none'">
        <div class="inspecttext">${textBoxHtml(box, { noTitle: true })}</div></div>
      ${xRows && liveLines(name, xRows).length ? `<h4>This battle</h4>${xRowsHtml(name, xRows)}` : ''}
      <h4>Attributes${u ? ' (current, shared/granted included)' : ' (printed)'}</h4>
      ${attrRows}
      ${tokenRows ? `<h4>Tokens it creates</h4>${tokenRows}` : ''}
      ${transformRows ? `<h4>Transforms into</h4>${transformRows}` : ''}
      <h4>Referenced rules <span class="hint">— named in the text${
        inspect.rulings?.length ? ' or the rulings' : ''}</span></h4>
      ${refRows}
      <h4>Rulings</h4>
      ${rulings}
    </div>
    <div class="judgerow">
      <button data-btn="inspectjudge" data-name="${esc(name)}">⚖ Ask the judge about ${esc(name)}</button>
      <button data-btn="inspectclose">Close</button>
    </div>
  </div></div>`;
}

/** The superscripts in a judge answer, spelled out: one line per source. A
 * rule of the Comprehensive Rules links to the rules review page at that
 * rule, on THIS origin (the bot's absolute link names the public site, and a
 * LAN box should open its own copy); only the `at` the bot gave is kept. */
function judgeSourcesHtml(sources: JudgeSource[] | undefined): string {
  if (!sources?.length) return '';
  const name = (s: JudgeSource): string => {
    const at = s.url ? /[?&]at=([^&#]+)/.exec(s.url)?.[1] : undefined;
    return at
      ? `<a href="/?crreview=1&amp;at=${esc(at)}" target="_blank" rel="noopener">${esc(s.name)}</a>`
      : esc(s.name);
  };
  return `<div class="hint">sources: ${sources.map(s => `${s.n}. ${name(s)} · <i>${esc(s.authority)}</i>`).join('<br>')}</div>`;
}

function judgeOverlayHtml(): string {
  // a refusal or an unreachable judge is drawn as an error, not in an
  // answer's box (BL-10, inventory 04 §L.7: "judge failures … look exactly like answers")
  const rows = judgeLog.map(e => e.failed ? `
    <div class="judgeq">Q: ${esc(e.q)}</div>
    ${statusMessage({ tone: 'error', boxed: true, className: 'judgefail', text: e.a })}` : `
    <div class="judgeq">Q: ${esc(e.q)}</div>
    <div class="judgea">${mdToHtml(e.a, { inline: iconizeText })}${judgeSourcesHtml(e.sources)}${e.cards.length
      ? `<div class="hint">cards: ${e.cards.map(c => `<span data-prev="${esc(c.title)}">${esc(c.title)}</span>`).join(' · ')}</div>` : ''}</div>`).join('');
  return `<div class="overlay mainonly"><div class="overlaybox judgebox" role="dialog" aria-label="Judge: ask the rules bot">
    <h3>⚖ Judge — ask the rules bot</h3>
    <div class="judgescroll">${rows || '<div class="hint">Ask anything — answered from the rulebook and the designer’s Q&A.</div>'}
      ${judgeBusy ? '<div class="hint">thinking…</div>' : ''}</div>
    <div class="judgerow">
      <input id="judge-q" aria-label="Ask the judge a rules question" placeholder="e.g. can a Feeble unit be sent to counterattack?" ${judgeBusy ? 'disabled' : ''}>
      <button class="primary" data-btn="judgeask" ${judgeBusy ? 'disabled' : ''}>Ask</button>
    </div>
    <button data-btn="judgeclose">Close</button>
  </div></div>`;
}

/** One judge question. `context` (CR D8.1) is the Learn to Play lesson the player
 * is reading, so the answer is about it. */
function judgeRequest(question: string, context?: string, history: JudgeTurn[] = []): Promise<{ answer: string; cards: { title: string }[]; sources: JudgeSource[]; ok: boolean }> {
  // the judge needs a signed-in caller (the server refuses anonymous spend on
  // the model), so the request carries the session like every other authed
  // one — it did not, and a signed-in player was told to sign in (2026-09-05)
  return fetch('/api/judge', {
    method: 'POST', headers: acct.authHeaders(),
    // CT-470: the box's earlier exchanges ride along, so a follow-up keeps its thread
    body: JSON.stringify(context ? { question, context } : history.length ? { question, history } : { question }),
  }).then(async res => {
    const r = await res.json() as { answer?: string; cited_cards?: { title: string }[]; sources?: JudgeSource[]; detail?: string };
    return { answer: r.answer ?? r.detail ?? 'no answer', cards: r.cited_cards ?? [], sources: Array.isArray(r.sources) ? r.sources : [], ok: res.ok && !!r.answer };
  });
}

function askJudge(question: string): void {
  judgeBusy = true;
  render();
  judgeRequest(question, undefined, judgeHistory(judgeLog)).then(r => {
    // a refusal (busy, the daily limit, sign in) shows in the box but is not
    // part of the conversation the next question carries
    judgeLog.push({ q: question, a: r.answer, cards: r.cards, sources: r.sources, ...(r.ok ? {} : { failed: true }) });
  }).catch(err => {
    judgeLog.push({ q: question, a: `could not reach the judge: ${err}`, cards: [], failed: true });
  }).finally(() => {
    judgeBusy = false;
    render();
    const box = document.querySelector('.judgescroll');
    if (box) box.scrollTop = box.scrollHeight;
  });
}

/** which way up the battle table stands: the attacker's half BELOW the vs
 * line when the viewer is the attacker, above it otherwise (and always above
 * with both seats). See battleHtml's `flip`. */
function attackerBelow(b: NonNullable<GameState['battle']>): boolean {
  if (b.attackers && NET) return b.defender !== NET.seat;   // spec 27: the defender is far unless it is you
  return NET ? NET.seat === b.attacker : false;
}

function battleHtml(opts: { sendApart?: boolean } = {}): string {
  const b = h.state.battle;
  if (!b) return '';
  const A = (b.attackers ?? [b.attacker]).map(x => h.state.players[x]!.name).join(' and '), D = h.state.players[b.defender]!.name;

  /* table orientation: YOUR units sit BELOW the vs-line, the opponent's above
   * (with a seat of your own; both-seats keeps attacker-on-top). Default layout has the
   * attacker on top — flip when the viewer IS the attacker.
   *
   * CR D6.13 / report #137 — DERIVED ONCE, ABOVE EVERY CONSUMER. This line used to
   * sit below the `declare` branch, so the live "watching" view returned
   * before the client had computed which way up the table goes and drew the
   * declarer's columns in a flat strip instead. Two views of one board that
   * disagree about which half is whose is the whole of the report ("the
   * columns switch around, which is very weird to see"), and a SECOND `flip`
   * next to the watching view would only have made them agree until the next
   * edit. There is one (`attackerBelow`), and `battleColHtml` is the one place
   * in this panel that spends it; the board's invader strip asks it too. */
  const flip = attackerBelow(b);

  if (b.step === 'declare') {
    // the seat that is NOT declaring watches it happen (playtest 2026-08-20:
    // "it'd be cool to see their thought process… live")
    const myTurn = b.attackers ? b.attackers.includes(NET!.seat) && !b.declared?.includes(NET!.seat) : b.attacker === NET!.seat;
    if (!bothSeats() && !myTurn) {
      return watchingHtml(A, b.attackers ? (b.attackers.includes(NET!.seat) ? 'set their formations — yours is set' : 'set their formations') : 'is choosing an attack', flip);
    }
    // CT-192 (report #179): a counterattack is built from a known set of sent
    // units, so every column they could fill is drawn up front, both rows
    // each — not the columns built so far and one more.
    const pool = myCounterPool();
    const cols = pool
      ? Array.from({ length: Math.max(pool.length, ui.columns.length) },
        (_, ci) => colBuilderHtml(ui.columns[ci] ?? [], ci)).join('')
      : ui.columns.map((col, ci) => colBuilderHtml(col, ci)).join('');
    const extra = pool ? '' : colBuilderHtml([], ui.columns.length);
    // ZQPC: a token you have picked up to bring along leaves the quiet "spell
    // tokens" strip and stands WITH the attack, next to the columns it is
    // joining — the one place a riding token has to stay legible.
    const riding = ui.spellTokens
      .map(id => h.state.entities[id]).filter((t): t is Entity => !!t);
    const rideCol = riding.length
      ? `<div class="col ridecol"><div class="collabel">${txtIcon('battle', '[battle]')} riding along</div>
          <div class="sendrow">${riding.map(t => tokenHtml(t)).join('')}</div></div>`
      : '';
    // CT-192: the sent units still to place, full-size, at the foot of the
    // fight — the edge nearest the builder's home — or beside the columns
    // where a third rank does not fit (ui/layout.ts stagePlan decides)
    const tray = pool ? counterTrayHtml(counterTray(), pool.length) : '';
    const ridingNote = ui.spellTokens.length ? ` <b>${ui.spellTokens.length} token${ui.spellTokens.length === 1 ? '' : 's'} riding.</b>` : '';
    // …and the tray's own caption carries the "click a unit, then a slot"
    // line, so the height that row took goes to the cards
    const remind = tray
      ? (ridingNote ? `<div class="remindrow" style="color:var(--dim);margin-bottom:6px">${ridingNote}</div>` : '')
      : `<div class="remindrow" style="color:var(--dim);margin-bottom:6px"><span class="remind">Click a unit, then a slot.</span>${ridingNote}</div>`;
    return `<div class="battle"><h3>${txtIcon('battle', '[battle]')} ${esc(A)} declares an attack — round ${b.round}${b.attackerPool ? ' (sent units only)' : ''}</h3>
      ${remind}
      ${tray
    ? `<div class="stagewrap"><div class="cols">${cols}${rideCol}</div>${tray}</div>`
    : `<div class="cols">${cols}${extra}${rideCol}</div>`}</div>`;
  }

  const iBlock = bothSeats() || b.defender === NET!.seat;
  /** CR D6.13: the defending half is the OPPONENT building it, live and
   * uncommitted — the same fact `blkCols` and `blockBuild` are already reading
   * off `NET.building`, named once so the half can be dressed as pending. */
  const watchingBlocks = b.step === 'blocks' && !iBlock;
  // #2: fronts stay on one shared line — each side lives in a fixed-height
  // half anchored against the vs line; extra depth grows AWAY from the front
  // (.bhalf.top is column-reverse, so the FIRST unit — the front — hugs the line)
  //
  // playtest DEYK: "the fact that, at every point during attacks, you can see
  // the whole column, including the back row (which might be totally empty)
  // takes up space. All the needed slots should be shown when there's a
  // choice to be made, but otherwise the visual space should be simplified."
  // So the shared height is now the DEEPEST column actually in play rather
  // than a hardcoded two rows — the fronts still line up, but a battle of
  // one-unit columns stops reserving a second row nobody is standing in.
  const atkRows = halfRows(b.columns.map(col => col.filter(id => h.state.entities[id])));
  const blkCols = b.columns.map((_col, ci) => b.step === 'blocks'
    ? (iBlock ? (ui.columns[ci + ui.blockLeft] ?? []) : (NET?.building?.cols[ci] ?? []))
    : (b.blocks[ci] ?? []));
  // …except while you are BUILDING a block: then every slot has to be
  // reachable, so the full depth comes back for exactly as long as the choice
  // is yours to make.
  const blkRows = halfRows(blkCols, b.step === 'blocks' && iBlock);
  const topRows = flip ? blkRows : atkRows;
  const botRows = flip ? atkRows : blkRows;
  // #107/CT-94: *"I should be able to click WHERE rather than using a button in
  // the top bar."* ui/fslot.ts turns each option's display-only `spot` into a
  // place on THIS panel; what goes out on the wire is still the option's
  // integer index (`data-i`), which is the answer namespace every saved game is
  // keyed on. The bar's buttons are untouched and still answer the same
  // question — this is a second way in, not a replacement.
  const fsOffer = formationSlotOffer(h.state, h.state.decision);
  const fsCol = new Map<number, SpotTarget>();
  let fsLeft: SpotTarget | undefined, fsRight: SpotTarget | undefined, fsOut: SpotTarget | undefined;
  for (const t of fsOffer?.targets ?? []) {
    if (t.anchor.kind === 'col') fsCol.set(t.anchor.ci, t);
    else if (t.anchor.kind === 'out') fsOut = t;
    else if (t.anchor.end === 'left') fsLeft = t;
    else fsRight = t;
  }
  /** whether the open placement question is about THIS seat's half of the line */
  const fsMine = (seat: Seat): boolean => !!fsOffer && fsOffer.gridSeat === seat;
  const fsSlot = (t: SpotTarget, caption = 'place here'): string =>
    `<div class="slot fslot" data-act="fslot" data-i="${t.i}" title="${esc(t.label)}">${caption}</div>`;
  /** "a new column on the left/right" is a column that does not exist yet, so
   * it gets drawn as one. Always in the ATTACKER's half — E.formationSlots
   * offers an end spot to the attacking grid and to no other, because a
   * blocking column is keyed to an attacking column (CR 602.6c) and a new one would
   * have no index to exist at. */
  const fsEndCol = (t: SpotTarget | undefined): string => {
    if (!t) return '';
    return battleColHtml({
      label: 'new column', flip, cls: 'fsendcol',
      atk: fsSlot(t, 'new column'), blk: '<div class="slot ghost">—</div>',
    });
  };
  // the printed "you MAY" (Tiderunner Initiate): a real answer, and it is not
  // anywhere on the line, so it gets its own place beside it rather than being
  // the one option you still have to go to the bar for.
  const fsOutCol = fsOut
    ? `<div class="col fsoutcol"><div class="collabel">or not at all</div>${fsSlot(fsOut, 'stay out')}</div>`
    : '';
  const attackCols = b.columns.map((col, ci) => {
    const blockers = b.blocks[ci] ?? [];
    const blockBuild = b.step === 'blocks'
      ? (iBlock ? blockBuilderHtml(ci) : pendingColHtml(NET?.building?.cols[ci] ?? []))
      : blockers.map(id => h.state.entities[id] ? unitHtml(h.state.entities[id]!) : '').join('');
    // the "nothing here" markers are a thin strip, not a card-sized hole: the
    // half already reserves the height it needs, so the marker only has to be
    // seen (ghostSlotHtml)
    const atkCards = col.map(id => h.state.entities[id] ? unitHtml(h.state.entities[id]!) : '').join('');
    // #107: a `behind` spot lands beside the one unit standing there; a `hole`
    // spot lands where the "gone" marker was, because a hole IS an empty
    // column. One expression covers both — the drop target is appended to
    // whatever the half already holds, and an empty half holds nothing.
    const atkDrop = fsMine(b.attacker) ? fsCol.get(ci) : undefined;
    // CR 606.4: a side-block's column never had an attacker in it — not "gone"
    const sideCol = !!b.sideCols?.includes(ci);
    const atkSide = atkDrop ? atkCards + fsSlot(atkDrop)
      : (atkCards || ghostSlotHtml(sideCol ? 'noatk' : 'atkgone'));
    const blkDrop = fsMine(b.defender) ? fsCol.get(ci) : undefined;
    // CT-190 / report #176: BLOCKED IS KEY PRESENCE, NOT A NON-EMPTY LIST
    // (BattleState.blocks; CR 606.3a). A block whose blocker has since left — a
    // recall, a kill — still stops the column's damage, so an emptied block is
    // drawn as one, not as the "unblocked" a column nobody answered gets.
    const blockedEmpty = b.step !== 'blocks' && Object.hasOwn(b.blocks, ci);
    const blkSide = blkDrop ? blockBuild + fsSlot(blkDrop)
      : (blockBuild || ghostSlotHtml(blockedEmpty ? 'blockgone' : 'through'));
    // spec 27, Q7: in a shared region each attacker's columns are their own formation — grouped,
    // apart from the next one, and headed with the attacker's name in their seat colour
    const owner = b.colOwner?.[ci];
    const shared = owner !== undefined && !!b.colOwner!.length && new Set(b.colOwner).size > 1;
    const first = shared && b.colOwner![ci - 1] !== owner;
    const nth = shared ? b.colOwner!.slice(0, ci + 1).filter(o => o === owner).length : ci + 1;
    const lane = first ? `<b class="ownname" style="--seat: var(--rgn${owner})">${esc(h.state.players[owner]!.name)}</b> · ` : '';
    return battleColHtml({
      label: `${lane}column ${nth}${sideCol ? ' · side-block' : ''}`, flip, atk: atkSide, blk: blkSide,
      ...(shared ? { cls: `owned${first && ci > 0 ? ' ownfirst' : ''}`, style: `--seat: var(--rgn${owner})` } : {}),
      blkPending: watchingBlocks && !!NET?.building?.cols[ci]?.length,
      sides: { atk: owner ?? b.attacker, blk: b.defender },
    });
  }).join('');
  /* CR 606.4 — SIDE-BLOCKS, while blocks are being built. The Manual: "Units may
   * even be placed blocking in slots where attackers aren't"; Caleb, on the
   * RAQ: any number of them, each its own column, and they count as blocked.
   * The builder draws the side columns already filled and one more open one
   * past the attack's right end; `blockPlan` sends them as keys past the last
   * attacking column, and `doDeclareBlocks` opens an empty attacking column
   * opposite each. The opponent watching sees the filled ones, pending. */
  /* …and to the LEFT of it, the same way: the built ones and one open one
   * before column 1, keyed -1, -2, … outward (drawn outermost first). The
   * build holds them at its front (ui/formation.ts openLeft); the opponent
   * is sent them as `building.left`, nearest first. */
  const leftN = leftSideColumns(b, iBlock);
  const leftSideCols = Array.from({ length: leftN }, (_, j) => {
    const ci = j - leftN;
    const watched = NET?.building?.left?.[-ci - 1] ?? [];
    return battleColHtml({
      label: 'side-block · left', flip, cls: 'sidecol',
      atk: ghostSlotHtml('noatk'),
      blk: iBlock ? blockBuilderHtml(ci) : pendingColHtml(watched),
      blkPending: watchingBlocks && !!watched.length,
      sides: { atk: b.attacker, blk: b.defender },
    });
  }).join('');
  const sideCols = Array.from({ length: sideBlockColumns(b, iBlock) }, (_, k) => {
    const ci = b.columns.length + k;
    return battleColHtml({
      label: `column ${ci + 1} · side-block`, flip, cls: 'sidecol',
      atk: ghostSlotHtml('noatk'),
      blk: iBlock ? blockBuilderHtml(ci) : pendingColHtml(NET?.building?.cols[ci] ?? []),
      blkPending: watchingBlocks && !!NET?.building?.cols[ci]?.length,
      sides: { atk: b.attacker, blk: b.defender },
    });
  }).join('');
  const colsStyle = `--rowstop:${topRows};--rowsbot:${botRows}`;
  // counterattackers lay out ACROSS, not down — the list has no 2-per-column
  // limit to keep it short, so stacking it vertically was the one part of the
  // battle panel that could grow without bound ("it'd be way easier to see
  // horizontally. We have a good amount of space to go to the right").
  const sendZone = (b.step === 'blocks' && b.round === 1 && !opts.sendApart)
    ? (iBlock
      ? `<div class="col sendcol"><div class="collabel">send to counterattack</div>
          <div class="sendrow">${ui.send.map(sendEntHtml).join('')}
          <div class="slot${ui.carrying ? ' open' : ''}" data-act="sendslot">send</div></div></div>`
      : (NET?.building?.send?.length
        ? `<div class="col sendcol"><div class="collabel">being sent to counterattack</div>
            ${pendingColHtml(NET.building.send, { across: true })}</div>` : ''))
    : '';
  const stepLabel: Record<string, string> = {
    attackWindow: 'response window (attack)',
    blocks: attackToBlock(h.state) ? `${esc(D)} declares blocks & counterattackers` : `${esc(D)} may send counterattackers`,
    blockWindow: 'response window (blocks)',
    // CR 608.3b: the window between two damage sub-steps. It only exists when
    // {Swift} or {Sluggish} split the step, and the label has to say what is
    // still COMING or it reads like the battle is over.
    damageWindow: `response window — ${damageWindowWhatsNext(h.state)} damage still to come`,
    afterWindow: 'after combat',
  };
  const fsHint = fsOffer
    ? `<div class="fshint">↓ <b>${clickOrTap('Click')} a spot on the line</b> to place it — the buttons in the bar `
      + 'answer the same question.</div>'
    : '';
  return `<div class="battle"><h3>${txtIcon('battle', '[battle]')} ${esc(A)} attacks ${esc(D)} — ${stepLabel[b.step] ?? b.step}</h3>${fsHint}
    <div class="cols" style="${colsStyle}">${fsEndCol(fsLeft)}${leftSideCols}${attackCols}${sideCols}${fsEndCol(fsRight)}${sendZone}${fsOutCol}</div></div>`;
}

/** CR 606.4: how many side-block columns the battle panel draws past the attack
 * — only in the block step: the ones built so far (mine, or the opponent's
 * live build) and, for the seat building them, one more open one. */
function sideBlockColumns(b: NonNullable<GameState['battle']>, iBlock: boolean): number {
  if (b.step !== 'blocks' || !attackToBlock(h.state)) return 0;   // CT-297: nothing to block beside
  const built = iBlock ? ui.columns.slice(ui.blockLeft) : (NET?.building?.cols ?? []);
  let last = b.columns.length - 1;
  built.forEach((c, ci) => { if (ci > last && c?.length) last = ci; });
  return last - (b.columns.length - 1) + (iBlock ? 1 : 0);
}

/** CR 606.4a: the same, to the LEFT of the attack — keys -1, -2, … outward. */
function leftSideColumns(b: NonNullable<GameState['battle']>, iBlock: boolean): number {
  if (b.step !== 'blocks' || !attackToBlock(h.state)) return 0;   // CT-297
  return iBlock ? leftReach(ui.columns, ui.blockLeft) + 1 : (NET?.building?.left?.length ?? 0);
}

/** CR 606.4a: the build index of block key `ci` (negative = a left side-block),
 * opening left columns at the front of the build when it reaches further
 * out than any has yet. The identity outside the block step. */
function buildIndex(ci: number): number {
  const o = openLeft(ui.columns, ui.blockLeft, ci);
  if (o.left !== ui.blockLeft) { ui.columns = o.columns; ui.blockLeft = o.left; }
  return o.index;
}

/**
 * CT-192 / report #179 — THE COUNTERATTACK TRAY (owner's layout, 2026-09-30).
 *
 * *"Counter attack UI is pretty bad. There should be a special layout for
 * choosing how to build your formation."* The sent units used to wait in the
 * invader strip at the side of the fight, at 0.6 of a card, while the columns
 * appeared one at a time. They wait here instead: a row of full-size cards
 * along the edge of the fight nearest the builder's home, under every slot
 * they could go in. Each is the same clickable unit (and drag source) it was
 * in the strip; placed, it leaves the tray for its column, and taken back out
 * it returns. Spell tokens that rode along keep the strip.
 */
function counterTrayHtml(ids: readonly EntityId[], poolSize: number): string {
  const cards = ids.map(id => h.state.entities[id]).filter((u): u is Entity => !!u)
    .map(standingEntHtml).join('');
  // `data-pool`: beside the columns the tray keeps room for every sent unit,
  // two ranks deep, so the cards do not grow as it empties
  return `<div class="stagerow" data-pool="${poolSize}" style="--traycols:${Math.max(1, Math.ceil(poolSize / 2))}"><div class="collabel">sent units${cards
    ? '<span class="remind"> — click one, then a slot</span>' : ' — all placed'}</div>
      <div class="zone stagezone">${cards}</div></div>`;
}

/** CT-383: how many 40px columns the classic board's in-transit strip lays
 * its cards in — two (what its old fixed 96px meant, and missed by a pixel,
 * so it stacked one card per row), and one more for every four past eight, so
 * eleven sent is three columns of four rather than one column eleven tall */
const sentCols = (n: number): number => Math.max(2, Math.ceil(n / 4));

/** a unit or token on the counterattack send list, as the blocker picked it */
function sendEntHtml(id: EntityId): string {
  const en = h.state.entities[id];
  if (!en) return '';
  return en.kind === 'spellToken'
    ? cardHtml(en.card, { die: en.x, warn: placeWarnCache.get(en.id), selected: true, data: `data-act="token" data-id="${en.id}"` })
    : unitHtml(en, { selected: true });
}

/**
 * THE COUNTERATTACK SEND BOX, ON THE REGIONS BOARD (owner, 2026-09-23).
 *
 * *"The whole point of the regions is that, to send counter attackers, I
 * would click OVER into the other region."* On the classic board the send
 * list is one more column in the battle panel (`battleHtml`'s `sendZone`);
 * here `battleHtml({ sendApart: true })` leaves it out and this draws it in
 * the ATTACKER's battle block — the region the counterattack will be fought
 * in — as one long box rather than a card-sized slot, because what you are
 * building there is a whole formation. It sits on the edge of that block
 * nearest the sender's home, where the units will stand when they arrive.
 *
 * The same `data-act="sendslot"` and the same `ui.send` list as the classic
 * column: a second place for the one affordance, not a second affordance.
 * The seat that is not blocking sees the list being built, inert.
 */
function counterSendHtml(): string {
  const b = h.state.battle;
  if (!b || b.step !== 'blocks' || b.round !== 1 || b.attackers) return '';   // CR 903.2: no counterattack in FFA
  if (bothSeats() || b.defender === NET?.seat) {
    return `<div class="lsend"><div class="zone lsendrow">${ui.send.map(sendEntHtml).join('')}
        <div class="slot lsendslot${ui.carrying ? ' open' : ''}" data-act="sendslot" title="send a unit here to counterattack — it arrives next round">send to counterattack</div></div></div>`;
  }
  const sending = NET?.building?.send ?? [];
  if (!sending.length) return '';
  const cards = sending.map(id => h.state.entities[id]).filter((u): u is Entity => !!u)
    .map(u => unitHtml(u, { inert: true })).join('');
  return `<div class="lsend pending"><div class="zone lsendrow">${cards}</div></div>`;
}

/**
 * CR D6.13 / report #137 — ONE COLUMN OF THE BATTLE TABLE, AND THE ONLY PLACE THAT
 * DECIDES WHICH HALF IS WHOSE.
 *
 * *"The 'live view' of an opponent's attacks or blocks are showing in the
 * orientation that the opponent sees… when they declare blocks/attacks, the
 * columns switch around, which is very weird to see."*
 *
 * The live view was not mirrored wrong; it was not oriented at all. Three
 * different builders drew a battle column — the committed table, the
 * placement end-columns, and `watchingHtml` — and only the first two knew
 * about `flip`. So the moment a declaration landed, the board that had been
 * showing the declarer's own top-to-bottom pile redrew it as a two-half table
 * seen from the watcher's side of the line, and everything in it moved.
 *
 * Everything that draws a column now comes through here, so a fourth one
 * cannot be added that disagrees. `atk`/`blk` are the two sides by MEANING,
 * never by position; position is this function's business and nobody else's.
 */
/**
 * THE EMPTY HALVES OF A BATTLE COLUMN, as shapes (owner, 2026-11-03: the faint
 * "unblocked" and "blocker gone" were so faint you could not tell they were
 * text — "Better to remove it and represent in other ways"). No word on the
 * table: each is an empty slot the size the word's strip was, marked so it
 * reads at a glance and on a finger (no hover-only meaning), its name in
 * `title` and `aria-label` (test/1060 §4):
 *   through    nobody blocks it — an arrow out of the slot, away from the
 *              fight, toward the player it hits
 *   blockgone  blocked, and the blocker has left (CT-190; still blocked, CR
 *              606.3a) — the slot struck through, and no arrow: nothing gets by
 *   atkgone    the attacker has left — struck through the same way
 *   noatk      a side-block's column: nobody ever stood there — just empty
 */
const GHOST_SLOT = {
  through: 'unblocked: its damage goes through',
  blockgone: 'blocker gone: the blocker left, but the column stays blocked, so no damage gets through',
  atkgone: 'attacker gone',
  noatk: 'no attacker',
} as const;
function ghostSlotHtml(kind: keyof typeof GHOST_SLOT): string {
  return `<div class="slot ghost ${kind}" role="img" aria-label="${GHOST_SLOT[kind]}" title="${GHOST_SLOT[kind]}"></div>`;
}

function battleColHtml(o: {
  label: string; flip: boolean; atk: string; blk: string;
  /** the half holds an UNCOMMITTED build (the opponent's, live) */
  atkPending?: boolean; blkPending?: boolean;
  cls?: string;
  /** inline style on the column (a shared region's seat colour) */
  style?: string;
  /** whose FORMATION each half is — marked on the half (`data-fside`) so an
   * arrow at `{formation: seat}` can land on it (targetSelectors) */
  sides?: { atk: Seat; blk: Seat };
}): string {
  const top = o.flip ? o.blk : o.atk;
  const bot = o.flip ? o.atk : o.blk;
  const topP = o.flip ? o.blkPending : o.atkPending;
  const botP = o.flip ? o.atkPending : o.blkPending;
  const side = (atk: boolean): string => (o.sides ? ` data-fside="${atk ? o.sides.atk : o.sides.blk}"` : '');
  return `<div class="col${o.cls ? ` ${o.cls}` : ''}"${o.style ? ` style="${o.style}"` : ''}><div class="collabel">${o.label}</div>
      <div class="bhalf top${topP ? ' pending' : ''}"${side(!o.flip)}>${top}</div>
      <div class="vs" style="width:100%"></div>
      <div class="bhalf bot${botP ? ' pending' : ''}"${side(o.flip)}>${bot}</div>
    </div>`;
}

/**
 * The opponent's half-built column, read-only: the units they have slid into
 * place so far. Inert — not clickable, not targetable — and marked `pending`
 * so it never reads as a committed declaration.
 *
 * ⚠ CR D6.13 — VERTICALLY THIS RETURNS BARE CARDS, NO WRAPPER, and it has to.
 * `.bhalf.top` is `flex-direction: column-reverse` (style.css §combat fronts)
 * so that a column's FRONT unit hugs the vs line however deep the column is.
 * A wrapper div is its own flex context: the reversal stopped at it, the
 * pending cards inside stayed front-on-top, and the two units in a column
 * swapped places on screen the instant the declaration committed. That was
 * the "blocks" half of report #137, and it was invisible to any test reading
 * DOM order, because the DOM order was identical and only the CSS box that
 * governed it had changed. Direct children of the same `.bhalf` a committed
 * card gets = the same rule, with nothing to keep in sync. The dashed
 * not-committed-yet treatment lives on `.bhalf.pending` instead.
 *
 * `across` (counterattackers) is a genuine row of its own and keeps its box.
 */
function pendingColHtml(col: EntityId[], opts: { across?: boolean } = {}): string {
  const cards = col.map(id => {
    const u = h.state.entities[id];
    return u ? unitHtml(u, { inert: true }) : '';
  }).join('');
  if (!cards) return '<div class="slot ghost">…</div>';
  return opts.across ? `<div class="pendingcol across">${cards}</div>` : cards;
}

/** the whole battle panel while the OTHER seat declares: their formation as
 * it is being built, with nothing of mine to click.
 *
 * CR D6.13: `flip` is the caller's — battleHtml computes it once for every view of
 * the table. Reaching here it is always `false` (only the seat that is not
 * declaring watches, and during `declare` the declarer is the attacker), but
 * taking it as an argument is what stops a second copy of the rule existing. */
function watchingHtml(who: string, doing: string, flip: boolean): string {
  // keep each column's TRUE index — the label is "column 3", so dropping the
  // empty ones before numbering would rename the ones that are left
  const built = (NET?.building?.cols ?? []).map(c => c ?? []);
  const cols = built.map((c, ci) => ({ c, ci })).filter(x => x.c.length);
  const sending = NET?.building?.send ?? [];
  // the same shared-front arithmetic the committed table uses (ui/formation.ts
  // halfRows), so the fronts stand on the same line before and after
  const rows = halfRows(built);
  const colsStyle = `--rowstop:${flip ? 0 : rows};--rowsbot:${flip ? rows : 0}`;
  const body = cols.length
    ? `<div class="cols" style="${colsStyle}">${cols.map(({ c, ci }) => battleColHtml({
        label: `column ${ci + 1}`, flip,
        atk: pendingColHtml(c), atkPending: true,
        // what the committed table puts opposite an undefended column, so the
        // half opposite does not appear out of nowhere when it commits
        blk: ghostSlotHtml('through'),
        // the same formation marks the committed table carries, so an arrow
        // at a formation lands the same in both views
        ...(h.state.battle ? { sides: { atk: h.state.battle.attacker, blk: h.state.battle.defender } } : {}),
      })).join('')}</div>`
    // report #385 (owner): no "nothing placed yet…" line — the empty fight
    // and the ● live header already say it
    : '';
  const sent = sending.length
    ? `<div class="collabel">sending to counterattack</div>
       <div class="cols"><div class="col sendcol">${pendingColHtml(sending, { across: true })}</div></div>` : '';
  // BL-38: in a replay this already happened, so it is not live — the ● live
  // pip is a statement about a game still going on. (The owner, 2026-09-28:
  // the live view carries no sentence at all; ● live says it.)
  const live = replayActive()
    ? ''
    : `<span class="livedot">● live</span>`;
  const note = replayActive()
    ? `<div style="color:var(--dim);margin-bottom:6px">What they had placed at this point.</div>`
    : '';
  return `<div class="battle watching"><h3>${txtIcon('battle', '[battle]')} ${esc(who)} ${esc(doing)}…
      ${live}</h3>
    ${note}
    ${body}${sent}</div>`;
}

function colBuilderHtml(col: EntityId[], ci: number): string {
  return `<div class="col"><div class="collabel">column ${ci + 1}</div>${colSlotsHtml(col, ci)}</div>`;
}
/** the two rows of one column being built: a unit, or an open slot you can
 * drop into. Both rows are always offered (playtest: the back row used to
 * appear only once the front was filled, which forced a click order) — and
 * both are always DRAWN, because the half reserves room for two rows while a
 * choice is live and an undrawn back row just left a hole in it. */
function colSlotsHtml(col: EntityId[], ci: number): string {
  // a unit put in the back with nobody in front is DRAWN there — the column
  // itself is already the collapsed one Done will send
  const [f, k] = rowsOf(col, ui.backOnly);
  const u0 = f !== undefined ? h.state.entities[f] : undefined;
  const u1 = k !== undefined ? h.state.entities[k] : undefined;
  const front = u0 ? unitHtml(u0, { selected: true }) : slotHtml(ci, 0, !!ui.carrying);
  const back = u1 ? unitHtml(u1, { selected: true }) : slotHtml(ci, 1, !!ui.carrying);
  return front + back;
}
function slotHtml(ci: number, row: number, open: boolean): string {
  return `<div class="slot${open ? ' open' : ''}" data-act="slot" data-ci="${ci}" data-row="${row}"
    title="${row === 0 ? 'front row — takes the damage; a unit already here moves to the back' : 'back row — with nobody in front, it moves up when you confirm'}">${row === 0 ? 'front' : 'back'}</div>`;
}
function blockBuilderHtml(ci: number): string {
  return colSlotsHtml(ui.columns[ci + ui.blockLeft] ?? [], ci);
}

/**
 * [77] The notice a refused block declaration leaves behind: what the engine
 * said, which units were taken out of the plan, what the board is compelled
 * to include — and the "Reset blockers?" button the report asked for by name.
 *
 * The units are NAMED, not counted. "Trying to declare illegal blocks entirely
 * resets the board" is half the complaint; the other half is that the only
 * feedback was one line of engine prose with no way to tell which of a dozen
 * blockers it was about. Everything here comes off `ui.blockRefusal`, which is
 * the engine's own verdict as structure (ui/battle.ts).
 */
function blockRefusalHtml(): string {
  const r = ui.blockRefusal;
  if (!r) return '';
  const names = [...new Set(r.offenders.map(o => o.card))];
  const cleared = names.length
    ? `<b class="duty">${esc(names.join(', '))}</b> ${names.length === 1 ? 'was' : 'were'} taken back out — the rest of your plan is still on the board.`
    : 'the rest of your plan is still on the board.';
  const req = Object.values(r.required).flat()
    .map(id => h.state.entities[id]?.card).filter(Boolean) as string[];
  const must = req.length
    ? ` <span class="duty">${esc([...new Set(req)].join(', '))}</span> must block — that one is compulsory.`
    : '';
  return `<span class="blockrefusal">✗ ${esc(r.why)} — ${cleared}${must}
    <button data-btn="resetblocks" title="clear every blocker and counterattacker and start again">Reset blockers?</button>
    </span> `;
}

/** BL-50: the (!) cards' reason in the bar, where a finger can read it too —
 * the engine's words, one line per distinct reason, the cards named */
function placeWarnLineHtml(): string {
  const by = new Map<string, string[]>();
  for (const [id, why] of placeWarnCache) by.set(why, [...(by.get(why) ?? []), h.state.entities[id]?.card ?? '?']);
  return [...by].map(([why, cards]) =>
    `<span class="placewarnline"><b class="duty">(!) ${esc([...new Set(cards)].join(', '))}</b>: ${esc(why)}</span>`).join(' ');
}

/** the block declaration the board is holding right now, in the shape the
 * action takes. ONE reader of `ui.columns`, so the bar's CR 606.2e duty check and
 * the button that sends the declaration can never be looking at two different
 * plans (the whole point of gating Confirm). CR 606.4a: a left side-block comes out
 * negative (ui/formation.ts planOfBuild); its inverse is buildOfPlan. */
function blockPlan(): Record<number, EntityId[]> {
  return planOfBuild(ui.columns, ui.blockLeft);
}

/** #4: the mod-in-progress banner — spells out card, source zone and mode,
 * and points at the highlighted legal hosts (modHostCache glows them) */
function moddingBarHtml(err: string): string {
  const m = ui.modding!;
  const card = zoneCardName(m.seat, m.from, m.index) ?? '?';
  const icon = txtIcon(m.mode === 'graft' ? 'graft' : 'augment', m.mode === 'graft' ? '[Switch]' : '[Augment]');
  const nHosts = modHostCount(modHostCache);
  // CR 723.4: the hosts are not always units — a virus may go onto a SPELL on the
  // stack, and the bar has to name what is actually glowing. modHostPhrase
  // reads the offer, so it can never promise a host the engine will refuse.
  const what = modHostPhrase(modHostCache);
  // CR 803.7k: a fulfilled prophecy makes the graft/augment free too, not only the play
  const free = m.from === 'cache' && q().cachePermission(m.seat, m.index) === 'prophecy'
    ? ' <span class="freetag">FREE — fulfilled prophecy</span>' : '';
  // CR 721.4a: "you can only do this with attributes" (Caleb 2025-03-06). A mod
  // whose whole payload is rules text is a legal thing to put on a spell token
  // and donates nothing at all — said HERE, while the card can still be taken
  // back, not in the log after it is spent.
  const gift = modHostCache.tokens?.size
    ? `<div class="modgift">${txtIcon('augment', '+')} ${esc(spellAugmentNote(card))}</div>` : '';
  return `<div class="promptbar pending"><span class="who">${esc(h.state.players[m.seat]!.name)}:</span>
    ${barMsg(`applying <b>${esc(card)}</b> from ${zoneLabel(m.from)}${free} as ${icon} <b>${m.mode}</b>
    — pick a glowing host: a ${what}${nHosts ? ` (${nHosts} legal)` : ''}`)}
    <button data-btn="modcancel">✕ cancel <span class="kh">(esc)</span></button>${gift}${err}</div>`;
}

/**
 * [59] What renderNow decided about passing this window, computed before the
 * markup so promptHtml can tell the truth about it. Recomputed every paint;
 * `pass: null` is the ordinary case where the window really is mine.
 */
let autoPassing: AutoPassPlan = { disarm: false, pass: null };
/** the reason, in the words the player set up */
const AUTO_PASS_WHY: Record<'passall' | 'pref' | 'yield' | 'haste', string> = {
  // CR D2.2: the plan's reason is 'passall' for BOTH standing promises, because
  // the machinery is one machine; the sentence is not, so it is asked of the
  // arm (passChipWhy) rather than read out of this row. Kept as the fallback
  // for an arm that has already dropped by the time the bar paints.
  passall: 'a standing pass is on — stop it in the bar above to act here.',
  pref: 'auto-pass is on and passing is your only legal action here.',
  yield: 'you chose to auto-yield to this unit’s triggers.',
  // CR D2.5. Both halves are said out loud: nothing is playable here, AND the way
  // to stay in the step anyway is the toggle in the side panel.
  haste: 'nothing you hold can be played in the haste step — “bluff haste” keeps you in it anyway.',
};
/** CR D2.5: the haste answer is a ready, not a pass, and the bar must not call it
 * one — "Auto-passing…" over a step nobody passes in reads as a bug. */
const AUTO_PASS_WHO: Record<'passall' | 'pref' | 'yield' | 'haste', string> = {
  passall: 'Auto-passing…', pref: 'Auto-passing…', yield: 'Auto-passing…',
  haste: 'Ready — passing the haste step…',
};

/**
 * CR D2.2 — the two standing promises, in the words of the button that made them.
 *
 * One sentence per mode and both of them say how it ENDS, because the whole of
 * report #123 ("Pass All still isn't working right") was a player unable to
 * predict when the chip would hand priority back.
 */
const PASS_MODE_CHIP: Record<PassMode, string> = {
  stack: 'passing through the stack',
  all: 'passing until this battle ends',
};
const PASS_MODE_WHY: Record<PassMode, string> = {
  stack: 'passing on the effects that were on the stack — priority comes back when they have resolved, or if anything changes.',
  all: 'you gave up priority until this battle ends. Stop it in the bar above to take this window back.',
};
/** the sentence for the promise actually armed, or the generic one if it has
 * already dropped by the time this paints */
const passChipWhy = (): string =>
  ui.passMode ? PASS_MODE_WHY[ui.passMode] : AUTO_PASS_WHY.passall;

/** The four "armed" confirm bars — activate, done planning, pass, end
 * deployment — are one pattern: the player clicked something irreversible,
 * the bar names what it would cost and offers Go back or a primary button
 * that does it anyway. Only the words and the data-btn names differ, so each
 * bar is a row here and promptHtml supplies the question. (The ride-along
 * question is deliberately NOT one of these — its token chips make it a
 * picker, not a yes/no.) The labels carry the hotkey hints: Esc is Go back on
 * every one of them (the keydown handler), only doneplan advertises it; the
 * confirm key is named where Enter/Space is wired to the primary button. */
const CONFIRM_BARS = {
  act:    { cancel: 'actcancel',      back: 'Cancel',        confirm: 'actconfirm',      go: 'Yes, activate' },
  done:   { cancel: 'doneplancancel', back: 'Go back <span class="kh">(esc)</span>', confirm: 'doneplanconfirm', go: 'Really done <span class="kh">(enter)</span>' },
  pass:   { cancel: 'passcancel',     back: 'Go back',       confirm: 'passconfirm',     go: 'Pass anyway <span class="kh">(space)</span>' },
  deploy: { cancel: 'deploycancel',   back: 'Go back',       confirm: 'deployconfirm',   go: 'End deployment anyway' },
  // the owner, 2026-10-21: neither of these two advertises Enter, and neither
  // is in ENTER_BTNS — the reports were Enter pressed by reflex, so a second
  // Enter must not be the way through
  haste:  { cancel: 'hastecancel',    back: 'Go back',       confirm: 'hasteconfirm',    go: 'Done anyway' },
  // CR D2.8/BL-30. "No" is deliberately not "cancel": nothing has been sent, the
  // question is still open, and going back drops you straight into the same
  // target pick. Taking the whole cast back is Escape's job and always was.
  ally:   { cancel: 'allycancel',      back: 'No, pick again', confirm: 'allyconfirm',    go: 'Yes, target my own' },
  // CT-307 (the owner, 2026-10-21): a change-the-targets card aimed at an effect
  // it cannot change — "this card will have no effect. Do you want to
  // continue?". The same open question as `ally`, so the same two handlers.
  noop:   { cancel: 'allycancel',      back: 'Go back',        confirm: 'allyconfirm',    go: 'Continue' },
} as const;
/** A prompt bar's sentence, as ONE element. The bar is a wrapping flex row
 * with a 12px gap, so every loose text run and every inline element in it —
 * a `<b>`, a rules icon, the click/tap word (util.ts clickOrTap, whose hidden
 * half is an item too) — was its own flex item, 12px from the next. The owner,
 * 2026-11-10, on the block bar that read "assign blockers (   click   unit,
 * then slot)": "totally messed up and nonsensical". Text that is one sentence
 * goes through here; the buttons stay the bar's own items. */
function barMsg(html: string): string {
  return `<span class="barmsg">${html}</span>`;
}
/** the idle-Done question (deployment and the haste step) — one game sentence */
const IDLE_DONE_ASK = 'you have not played anything yet, and you still can.';
/** one armed-confirm bar; `attrs` rides on the confirm button (doneplanconfirm
 * carries the seat it is answering for), `cls` on the bar (the act bar's nudge) */
function confirmBarHtml(kind: keyof typeof CONFIRM_BARS, seat: Seat, question: string, err: string, attrs = '', cls = ''): string {
  const c = CONFIRM_BARS[kind];
  return `<div class="promptbar pending${cls}"><span class="who">${esc(h.state.players[seat]!.name)}:</span>
        ${barMsg(question)}
        <button data-btn="${c.cancel}">${c.back}</button>
        <button class="primary" data-btn="${c.confirm}"${attrs}>${c.go}</button>${err}</div>`;
}

/* ── #124 — A MENU TOO BIG TO BE A MENU ───────────────────────────────────
 *
 * Owner, on The Everywhere: *"'Naming a card' can't just show a full list of
 * all the cards in the game. Better is to show the current cards in play, but
 * allow the player to search with a search box or use the lovely Scryfall like
 * searching filters to search through all cards."*
 *
 * The card's menu really is the whole pool, and that is CORRECT rather than a
 * bug: "name a card" is unrestricted, and the card's best line is naming
 * something not on the board yet, so narrowing the options would take a real
 * play away. What was wrong was the RENDERING — 490 card scans laid out in a
 * prompt bar. So this is an affordance over the menu, never a narrowing of it,
 * which is the same rule CT-34's split ticker and BL-18 ("full control")
 * already set: every option the engine offered stays reachable, in the
 * expander at the bottom.
 *
 * ⚠ NOT SPECIAL-CASED TO THE EVERYWHERE — nothing here names a card or a
 * decision kind. The trigger is the SHAPE of the question: more card-valued
 * options than a bar can lay out. Any future "name a card", "pick from your
 * whole deck" or "choose a card in any bin" gets it for nothing, and the day
 * The Everywhere's menu shrinks it stops paying for a filter it no longer
 * needs.
 *
 * ⚠ AND IT IS ONE SEARCH, NOT A SECOND ONE. `ui/cardsearch.ts` is the query
 * language the card browser and the deck drawer already share, run here over a
 * pool built from THIS decision's own options — so a query means the same
 * thing in all three places, and `ui/deckstats.ts`'s header (a second
 * projection of one rule is how they drift) does not get a new example.
 */
/** how many card scans a prompt bar can lay out before it stops being a menu */
const DEC_MENU_MAX = 14;
/** and how many the filtered view shows at once — a query matching 300 cards
 * is a query that has not been narrowed yet, and the count line says so */
const DEC_MENU_SHOW = 24;

/** the search box's draft, and the decision id it was typed for: a NEW
 * question starts empty, the same discipline `counterCount` uses for the
 * stepper. `all` is the "search the whole pool" toggle — off means the default
 * the owner asked for, which is what is standing on the board. */
function decSearch(dec: Decision): { q: string; all: boolean } {
  if (ui.decSearchFor !== dec.id) { ui.decSearchFor = dec.id; ui.decSearch = ''; ui.decSearchAll = false; }
  return { q: ui.decSearch, all: ui.decSearchAll };
}

/** every card name standing in a region right now, by FACE — `faceOf` is
 * `E.nameOf`, so a copy answers to what it is showing, which is the name that
 * would have to be named for The Everywhere's silence to bite it. */
function namesInPlay(): Set<string> {
  const out = new Set<string>();
  for (const en of Object.values(h.state.entities)) {
    if (en.absent) continue;
    if (en.kind !== 'unit' && en.kind !== 'spellToken') continue;
    try { out.add(faceOf(en)); } catch { out.add(en.card); }
  }
  return out;
}

/**
 * The filtered card menu, or null when this decision does not need one.
 * `btn` is the data-btn the scans carry, so the same widget serves `decide`
 * and `orderpick`.
 */
function bigCardMenuHtml(dec: Decision, btn: string): string | null {
  // only the options that are cards OUT of play: a unit standing on the board
  // is answered there (ui/boardpick.ts), however many of them there are
  const subs = picks()?.subjects;
  const cardIdx = dec.options.map((o, i) => (o.card && subs?.[i]?.at === 'card' ? i : -1)).filter(i => i >= 0);
  if (cardIdx.length <= DEC_MENU_MAX) return null;
  const { q, all } = decSearch(dec);
  const inPlay = namesInPlay();
  let shown: number[];
  let note: string;
  if (q.trim()) {
    // the shared parser, over a pool that is exactly this menu's own options
    const pool = cardIdx.map(i => rowFor(dec.options[i]!.card!)).filter((r): r is CardRow => !!r);
    const hits = new Set(runSearch(q, { pool }).rows.map(r => r.name));
    shown = cardIdx.filter(i => hits.has(dec.options[i]!.card!));
    note = `${shown.length} match`;
  } else if (all) {
    shown = cardIdx;
    note = `all ${cardIdx.length} nameable cards`;
  } else {
    shown = cardIdx.filter(i => inPlay.has(dec.options[i]!.card!));
    note = `${shown.length} on the board — type to search all ${cardIdx.length}`;
  }
  const over = shown.length - DEC_MENU_SHOW;
  const scans = shown.slice(0, DEC_MENU_SHOW).map(i => cardHtml(dec.options[i]!.card!, {
    playable: true, data: `data-btn="${btn}" data-i="${i}"${pingAttrs(dec.options[i]!)}`,
  })).join('');
  return `<div class="decsearch">
    <input id="dec-search" type="text" aria-label="Search the card pool" autocomplete="off" spellcheck="false"
      placeholder="search — name, t:unit, e:fire, m&lt;=3, o:&quot;draw a card&quot;"
      value="${esc(q)}">
    <button data-btn="decsearchall" class="${all ? 'on' : ''}" aria-pressed="${all}"
      title="the default is what is standing on the board; this offers the whole pool without typing">${
        all ? '☑' : '☐'} whole pool</button>
    <span class="hint">${esc(note)}${over > 0 ? ` · showing the first ${DEC_MENU_SHOW}` : ''}</span>
  </div>
  ${scans ? `<div class="deccards">${scans}</div>` : '<div class="hint">nothing matches that search.</div>'}
  <details class="decall"><summary>every option (${cardIdx.length})</summary>
    <span class="decpicks">${cardIdx.map(i =>
      `<button data-btn="${btn}" data-i="${i}"${pingAttrs(dec.options[i]!)}>${esc(dec.options[i]!.card!)}</button>`).join(' ')}</span>
  </details>`;
}

/**
 * #126 — the CARD behind each option of a trigger-ordering question, or null
 * when the client cannot be sure which is which.
 *
 * The ordering decision carries labels and nothing else: the engine builds its
 * options as `{ label: t.label, value: t.label }`. The cards are one lookup
 * away — `s.triggerQueue.filter(t => t.controller === seat)` is the list the
 * options were built from AND the list `doDecide` permutes when the answer
 * arrives (apply.ts), so the alignment is the engine's, not this file's.
 *
 * ⚠ AND IT IS CHECKED RATHER THAN ASSUMED. A stale paint — a repaint against a
 * state whose queue has moved on — would otherwise pin a click to whichever
 * trigger now sits at that index, and the player would order two abilities by
 * clicking pictures of two others. So: same length, same labels in the same
 * places, or null and the bar keeps the plain buttons it always had.
 */
function orderTriggerCards(dec: Decision): { card: string; sourceId: EntityId }[] | null {
  const mine = h.state.triggerQueue.filter(t => t.controller === dec.seat);
  if (mine.length !== dec.options.length) return null;
  if (!mine.every((t, i) => t.label === dec.options[i]!.label)) return null;
  return mine.map(t => ({ card: t.sourceCard, sourceId: t.sourceId }));
}

/** BL-47/CT-304: the trigger order built so far FOR THIS QUESTION — the picks
 * are keyed to the decision id they were made on, and a pick made on any
 * other question reads as no pick at all (gcStaleUi then drops it outright). */
function orderPicks(dec: Decision): number[] {
  return dec.kind === 'orderTriggers' && ui.orderFor === dec.id ? ui.orderPicked : [];
}
/** BL-47 (owner, 2026-10-16): "auto-place the last trigger — yes". With one
 * option left there is nothing to choose, so it takes the last place by
 * itself and the bar goes straight to Confirm. Run after every change to the
 * picks, so the n-1 state is never on screen. */
function setOrderPicks(dec: Decision, picks: number[]): void {
  const n = dec.options.length;
  const next = picks.filter((i, k) => Number.isInteger(i) && i >= 0 && i < n && picks.indexOf(i) === k);
  if (next.length === n - 1 && n > 1) next.push(dec.options.findIndex((_o, i) => !next.includes(i)));
  ui.orderPicked = next;
  ui.orderFor = next.length ? dec.id : -1;
}
/** BL-47: "#1", "#1 #3" — the places this entity's triggers hold in the order
 * being built, or '' (no ordering question, no picks, or none of them its). */
function orderPlacesOf(id: EntityId): string {
  const dec = h.state.decision;
  if (!dec) return '';
  const picks = orderPicks(dec);
  if (!picks.length) return '';
  const faces = orderTriggerCards(dec);
  if (!faces) return '';
  return picks.map((i, k) => faces[i]?.sourceId === id ? `#${k + 1}` : '').filter(Boolean).join(' ');
}
function clearOrderPicks(): void { ui.orderPicked = []; ui.orderFor = -1; }

/** Live report 2026-09-05 (VNNW, Soul Siphon): *"When casting Soul Siphon,
 * you can't actually see which player lost which amount of life. It needs to
 * tell you in the UI."* The card's X is read off the battle ledger PER TARGET
 * PLAYER, and #85 already gave it one preview row per seat — on the hand chip.
 * The moment the number is needed is the target question, so a `{player}`
 * option of a cast whose card previews per seat gets that seat's row on its
 * own button: "mycheze · X = 7". Derived from the row's `seat` (perSeatRows
 * stamps it), never from the label, and from the suspension's own item (its
 * card, controller and region — the coordinates it will resolve against). */
function playerOptionX(o: DecisionOption): string {
  const v = o.value;
  if (!v || typeof v !== 'object' || !('player' in v)) return '';
  const sus = h.state.suspension;
  if (sus?.type !== 'cast' || !sus.item.card) return '';
  const rows = xPreviewFor(sus.item.card, sus.item.controller, sus.item.region);
  const row = rows?.find(r => r.seat === (v as { player: Seat }).player);
  return row ? ` <span class="optx">· X = ${row.x}</span>` : '';
}

/** What a player target says ON the life total now that the bar no longer
 * draws a button per player: Soul Siphon's X for that seat (VNNW), and CR D7.1's
 * "this will do nothing" as a ⚠ with the reason on hover. */
function playerPickNote(p: Seat): string {
  const P = picks();
  if (!P) return '';
  const idx = pickIndexes(`player:${p}`);
  if (!idx.length) return '';
  const o = P.dec.options[idx[0]!]!;
  const warn = o.warning ? ` <span class="optwarn" title="${esc(o.warning)}">⚠</span>` : '';
  return playerOptionX(o) + warn;
}

/** the picture of the thing a board option names — its own `card` when the
 * engine stamped one, else read off the board */
function pickFace(sub: Subject, o: DecisionOption): string | null {
  if (o.card) return o.card;
  const s = h.state;
  if (sub.at === 'unit' || sub.at === 'mod') { const en = s.entities[sub.id]; return en ? faceOf(en) : null; }
  if (sub.at === 'hand') return s.players[sub.seat]?.hand[sub.index] ?? null;
  if (sub.at === 'stack') return s.stack.find(i => i.id === sub.id)?.card ?? null;
  return null;
}

/**
 * One board click named SEVERAL options (a unit wearing two mods to erase, a
 * unit that is both "keep" and a new target): ask which, with the cards
 * themselves and each option's own words on them — never a list of names.
 */
function boardPickHtml(dec: Decision, who: string, err: string): string | null {
  const bp = ui.boardPick;
  if (!bp || bp.dec !== dec.id) return null;
  const idx = pickIndexes(bp.key);
  const P = picks();
  if (idx.length < 2 || !P) return null;
  const items = idx.map(i => {
    const o = dec.options[i]!, face = pickFace(P.subjects[i]!, o);
    return face
      ? cardHtml(face, {
        playable: true,
        // the option's own word ("Erase", "Keep"), in the same label the
        // board wears; the whole label when there is no card name to cut
        pickTag: o.label === face ? '' : (o.label.replace(face, '').replace(/\s+/g, ' ').trim() || o.label),
        data: `data-btn="decide" data-i="${i}"${pingAttrs(o)}`,
      })
      : `<button data-btn="decide" data-i="${i}"${pingAttrs(o)}>${iconizeText(o.label)}</button>`;
  }).join('');
  return `<div class="promptbar pending"><span class="who">${who}:</span> ${barMsg(`${iconizeText(dec.prompt)} — which one?`)}
      <div class="deccards">${items}</div>
      <button data-btn="boardpickback">Back</button> ${castCancelBtnHtml()}${err}</div>`;
}

/** The pending decision's bar: the prompt, every option as something
 * clickable, and the cast-cancel escape hatch. Options that ARE cards render
 * as scans; the rest are buttons, ordered so the decline is never where the
 * affirmative was a click ago. */
function decisionBarHtml(dec: Decision, err: string): string {
  const s = h.state;
  const who = esc(s.players[dec.seat]!.name);
  // The owner, 2026-09-30: an option that names something ON THE BOARD is
  // answered by clicking it there, and gets nothing in this bar; a card that is
  // NOT in play (bin, deck top, a reveal) is a scan; everything else — a mode,
  // yes/no, an amount, "No more targets" — is a button. ui/boardpick.ts says
  // which is which. Never a card's bare name as the thing to click.
  const split = partitionOptions(dec.options);
  const subs = picks()?.subjects ?? [];
  const onBoard = (i: number): boolean => !!subs[i] && isBoard(subs[i]!);
  // a MOD is a scan too, as well as a glowing badge: it has no card of its own
  // on the table, only a chip that can fold into "+N" — so its picture is in
  // the bar from the start (owner, 2026-09-30: needing to click the host
  // first to see the choices was a needless click)
  const isScan = (i: number): boolean => subs[i]?.at === 'card' || subs[i]?.at === 'mod';
  // CT-310 (JJSE, Soul Siphon): a life total is not a card — when any of the
  // lit things is a player, the word that covers all of them is "target"
  const boardHint = subs.some(isBoard)
    ? ` <span class="pickhint">— ${pointerCanHover() ? 'click' : 'tap'} a highlighted ${
      subs.some(x => x?.at === 'player') ? 'target' : 'card'}</span>` : '';
  const chooser = boardPickHtml(dec, who, err);
  if (chooser) return chooser;
  const cardRow = (btn: string, skip?: (i: number) => boolean): string => {
    // #124: past a certain size a menu is a wall, and the wall gets a search
    // box instead. Only when nothing is being skipped — a skip means some
    // caller is already curating this row (the ordering bar hides the picks it
    // has taken), and two curations of one list would fight.
    if (!skip) {
      const big = bigCardMenuHtml(dec, btn);
      if (big !== null) return big;
    }
    const cards = dec.options.map((o, i) => (o.card && isScan(i) && !skip?.(i))
      ? cardHtml(o.card, {
        playable: true,
        // DWYV/2026-08-27: an option that stands for several indistinguishable
        // copies (a bin pick — see DecisionOption.count) drew one scan and said
        // nothing, which reads as "there is one card here". One chip is the
        // whole fix: the menu still offers ONE row, because picking either copy
        // is the same pick, but it no longer lies about how many are there.
        ...(o.count && o.count > 1
          ? { badges: [{ t: `×${o.count}`, cls: 'count', title: `${o.count} copies in the bin — picking this erases one` }] }
          : {}),
        data: `data-btn="${btn}" data-i="${i}"${pingAttrs(o)}`,
      }) : '').join('');
    return cards ? `<div class="deccards">${cards}</div>` : '';
  };
  /** one option as a real button (ui/inspect.ts decides which bucket it is in) */
  const optBtn = (i: number, cls = ''): string => {
    const o = dec.options[i]!;
    return `<button ${cls ? `class="${cls}" ` : ''}data-btn="decide" data-i="${i}"${
      pingAttrs(o)}>${iconizeText(o.label)}${playerOptionX(o)}</button>`;
  };
  // BL-25/CR D7.2: a counter-removal menu carries one option per (unit, amount)
  // pair. The bar draws ONE scan per unit and lets the stepper carry the
  // amount — the alternative, a wall of "Take 2 / Take 3 / Take 4 …" buttons
  // per ally, is the tedium the stepper exists to end.
  // counterCount() FIRST: it is what resets the dial on a new decision id, and
  // the scans below read the reset value. Reading `ui.counterCount` raw here
  // drew a bar whose number and whose clickable scans disagreed for exactly
  // one frame — the frame the new menu appeared on.
  const step = counterStepper(dec, counterCount());
  const ctrSplit = counterSplitView(dec, ui.ctrSplit);
  const stepperHtml = ctrSplit.active ? counterSplitBarHtml(dec) : counterStepperHtml(dec);
  const isCtrOpt = (i: number): boolean => counterPickValue(dec.options[i]!.value) !== null;
  // the counter pick's units glow on the board, and a click there sends the
  // amount the stepper is dialled to (pickOnBoard) — no scans down here
  if (dec.kind === 'targets') {
    // UZRG, and the expensive one: a ref-valued option ({stack:96}) used to
    // render NO button at all — you had to find and click the highlighted
    // card in the floating stack window. With min:0 the engine adds "No more
    // targets" from the very first slot, so the ONLY button in the bar was
    // the decline, in the same screen position the player had just clicked
    // ten times to pay a 10-card cost. Every option gets a real button now,
    // and the decline is last and secondary.
    /* Live report 2026-09-05 (VNNW, Flesh Tithe): *"There are so many buttons
     * and I literally don't know which to press. It's warning that X = 0, but
     * it doesn't???"* The bar drew CR D7.2b's dial AND the two raw engine options
     * it dials — "Pay 1 more life" and "That's enough — X = 0 ⚠ …" — eleven
     * buttons, two of them saying X = 0 while the box said 11. On a ramp the
     * dial's confirm IS both options (dial up and confirm pays; confirm where
     * you are stops — `startCostRamp`), so the raw pair is not drawn. The
     * engine's own stop label, with its warning, rides on the confirm instead
     * (numberEntryHtml), so the ⚠ still shows — and only when X really is 0. */
    const ramp = costRamp(dec).active;
    const btns = ramp ? '' : [...split.refs, ...split.plain]
      .filter(i => !onBoard(i) && (step.mode !== 'pick' || !isCtrOpt(i)))
      .map(i => optBtn(i)).join(' ');
    /* CR D7.2c/CT-162, the report's second half: *"the that's enough button is too
     * hard to see and tell that it's a button. it should be a full,
     * differently colored button"*. It was `.declinebtn` — transparent
     * background, dashed border, dim text — because `partitionOptions` sorts
     * every DECLINE_KEYS value into one bucket.
     *
     * ⚠ AND MOST OF THAT BUCKET MUST STAY QUIET. "No more targets" and "Don't
     * pay — skip this effect" are BACKING OUT, and playtest UZRG is what it
     * costs to make backing out loud: the player paid a ten-card variable cost
     * and then hit the decline sitting in the same screen position they had
     * just clicked ten times, losing their whole bin for nothing.
     *
     * `doneCost` is not that. It is the AFFIRMATIVE end of a ramp — "this is
     * my X, cast it" — and it is the only member of the bucket that commits
     * rather than abandons. So the split is by value, here, where the
     * distinction is about what the button DOES.
     */
    // report #206: and "No targets" — the stop of an up-to-N slot with nothing
    // picked yet — is an ordinary button too (inspect.ts declineButtonClass)
    const declines = ramp || ctrSplit.active ? '' : split.decline.map(i => optBtn(i, declineButtonClass(dec.options[i]!))).join(' ');
    // CR D2.8/BL-30: the misclick question stands in front of the pick it is
    // about — same bar, so the board underneath is untouched and the target
    // highlights are still there to look at while you answer.
    if (ui.confirmTarget !== null) {
      const o = dec.options[ui.confirmTarget];
      if (o?.confirm) return confirmBarHtml(o.confirmWhy === 'noop' ? 'noop' : 'ally', dec.seat, esc(o.confirm), err);
    }
    // CT-181: an imposed cost says what it is (ui/boardpick.ts imposedCost)
    const asked0 = imposedCost(dec, h.state)?.prompt ?? dec.prompt;
    // the dials say what to do; the engine's click instruction is for the old menu
    const asked = ctrSplit.active ? asked0.replace(/ — \w+ a unit to take counters off it$/, '') : asked0;
    return `<div class="promptbar pending"><span class="who">${who}:</span>
        ${barMsg(iconizeText(asked) + (ctrSplit.active ? '' : boardHint))}
        ${stepperHtml}
        ${numberEntryHtml()}
        ${cardRow('decide')} <span class="decpicks">${btns}</span>
        ${declines ? `<span class="decdecline">${declines}</span>` : ''} ${castCancelBtnHtml()}${err}</div>`;
  }
  // CT-34/CR D7.2e: the elective split gets the ticker instead of the wall of
  // "1 to X / 2 to X / 3 to X …" buttons the owner called terrible. The raw
  // options stay reachable behind the expander below, because the ticker is an
  // affordance over the menu, never a narrowing of it — every legal split the
  // engine offered is still takeable.
  const asg = assignSplitStepper(dec, h.state, assignCount());
  if (asg.mode === 'assign') {
    return `<div class="promptbar pending"><span class="who">${who}:</span>
        ${barMsg(iconizeText(dec.prompt))}
        ${assignSplitHtml(dec)}
        <details><summary style="color:var(--dim);cursor:pointer">every split</summary>
          <span class="decpicks">${dec.options.map((_o, i) => optBtn(i)).join(' ')}</span></details>
        ${castCancelBtnHtml()}${err}</div>`;
  }
  // CR D7.2a: TYPE A NUMBER. There are no options to render — the answer is the
  // value — so this bar is the entry itself, and it must exist: a decision
  // kind whose client shows nothing at all is a frozen game for the seat that
  // has to answer it.
  if (dec.kind === 'number') {
    return `<div class="promptbar pending"><span class="who">${who}:</span>
        ${barMsg(iconizeText(dec.prompt))}
        ${numberEntryHtml()} ${castCancelBtnHtml()}${err}</div>`;
  }
  if (dec.kind === 'orderTriggers') {
    /* #126 — THE STACK CHOOSER.
     *
     * Owner: *"there needs to be an 'auto stack triggers' button that you can
     * press when it doesn't matter what order they go on the stack in. There
     * should also be a more visual stack chooser rather than the extended
     * buttons. Clicking cards (MTGO style) would be better UX."*
     *
     * ⚠ THE AUTO BUTTON IS OPT-IN PER QUESTION, AND THAT IS NOT A DETAIL. It
     * pulls the opposite way from BL-18 ("full control — suppress every
     * shortcut the client takes for you"), and the two only coexist because
     * this one is a CLICK: it is never armed, never remembered across
     * decisions, never a preference, and `ui.orderAutoFor` exists purely so
     * that a repaint cannot re-fire it. Trigger order is a real decision (CR 706.5:
     * first picked resolves first) and a client that took it for you would be
     * playing the game.
     *
     * ⚠ THE SCANS ARE DERIVED, AND SELF-CHECKED. The engine builds these
     * options as `{ label, value }` off `s.triggerQueue.filter(t => t.controller
     * === seat)` (engine.ts processTriggerQueue) and answers them off exactly
     * that same filter (apply.ts, the orderTriggers arm), so the queue rows and
     * the options are index-aligned BY THE ENGINE, not by an agreement this
     * file invented. `orderTriggerCards` re-takes that filter and then REFUSES
     * to trust it unless every label still matches — a mismatch means the queue
     * moved under the question, and the bar falls back to the labels rather
     * than pinning a click to the wrong trigger. */
    /* BL-47 — THE ORDER IS BUILT ON SCREEN AND SENT ONCE.
     *
     * The owner, relayed from Discord 2026-10-16: *"there should be a way to
     * visually see what order you're chosing and then a way to undo that or
     * cancel and restart. It's easy to misstack your triggers"*. And on the two
     * questions that raised: a final Confirm — yes; with one trigger left,
     * place it automatically — yes.
     *
     * So nothing leaves the client until "✓ Confirm order": a picked scan stays
     * where it was, dimmed, wearing its place in the order; clicking it takes
     * that pick and every later one back; "↺ Start over" (and Escape) clears
     * the lot and brings auto-stack back. The answer is still the ONE decide the
     * engine has always taken (CR 706.5: first picked resolves first), so no
     * log, replay or legal-action list moves. `orderPicks` is the only reader of
     * the picks — it refuses picks built for another question (CT-304). */
    const faces = orderTriggerCards(dec);
    const picks = orderPicks(dec);
    const place = (i: number): number => picks.indexOf(i) + 1;
    const n = dec.options.length;
    const done = picks.length === n;
    const scans = faces
      ? dec.options.map((o, i) => {
        const at = place(i);
        const card = cardHtml(faces[i]!.card, {
          playable: !at,
          badges: [{ t: iconizeText(o.label), html: true, mod: true }],
          data: `data-btn="${at ? 'orderunpick' : 'orderpick'}" data-i="${i}" data-ping="${faces[i]!.sourceId}" data-previd="${faces[i]!.sourceId}"`,
        });
        return `<div class="ordertile${at ? ' picked' : ''}"${at ? ` title="#${at} to resolve — click to take this pick and the later ones back"` : ''}>${
          card}${at ? `<span class="burstn">${at}</span>` : ''}</div>`;
      }).join('')
      : '';
    // with scans the picked card itself wears the number; a label is drawn as
    // a numbered button only where there is no scan to wear it
    const btns = dec.options.map((o, i) => place(i)
      ? faces ? '' : `<button data-btn="orderunpick" data-i="${i}" class="orderdone"${pingAttrs(o)}
          title="click to take this pick and the later ones back"><span class="burstn">${place(i)}</span> ${iconizeText(o.label)}</button>`
      : (faces || o.card) ? '' : `<button data-btn="orderpick" data-i="${i}"${pingAttrs(o)}>${iconizeText(o.label)}</button>`).join(' ');
    const tail = picks.length
      ? `${done ? `<button class="primary" data-btn="orderconfirm"
          title="put them on the stack in this order — #1 resolves first">✓ Confirm order <span class="kh">(enter)</span></button>` : ''}
        <button data-btn="orderreset" class="declinebtn" title="clear the order and pick again">↺ Start over <span class="kh">(esc)</span></button>`
      : `<button data-btn="orderauto" class="declinebtn"
          title="stack them in the listed order — for when the order cannot matter">⚡ auto-stack (${n})</button>`;
    const hint = picks.length && !done
      ? ` <span class="pickhint">— ${n - picks.length} more to order</span>` : '';
    return `<div class="promptbar pending"><span class="who">${who}:</span>
        ${barMsg(`${iconizeText(dec.prompt)}${hint} —`)} ${scans ? `<div class="deccards">${scans}</div>` : cardRow('orderpick', i => place(i) > 0)} ${btns} ${tail}${err}</div>`;
  }
  // "choose up to two" (Wake the Dead, Tides), and Big Glimpse Card's pile
  // choice (CT-549): the picker is a dialog (ui/pickset.ts), and this bar is
  // the way back into it once it is hidden
  if (ps.pickSetView(dec) || ps.pilesView(dec)) {
    return `<div class="promptbar pending"><span class="who">${who}:</span> ${barMsg(iconizeText(dec.prompt))}
      <button class="primary" data-btn="psshow">↑ Choose</button> ${castCancelBtnHtml()}${err}</div>`;
  }
  // payOrDecline / electricPath: cards, then the affirmative
  // options, then the decline — same ordering rule as the targets bar, so
  // "stop" is never where "go" was a click ago
  // CR 708.4a: a replacement-order question whose one order is never worse
  // opens with a one-click DEFAULT that names what it gives — the owner,
  // 2026-10-25: "Sorta like when blocking, how it asks 'Choose your split? Or
  // just use default?'" — so it is the bar's primary button, first, and the
  // board takes a click on the one to apply first instead
  const isDefault = (i: number): boolean => isReplacementDefault(dec.options[i]!.value);
  const btns = [...split.refs, ...split.plain]
    .filter(i => !onBoard(i) && (step.mode !== 'pick' || !isCtrOpt(i)))
    .sort((a, b) => Number(isDefault(b)) - Number(isDefault(a)))
    .map(i => optBtn(i, isDefault(i) ? 'primary' : '')).join(' ');
  const declines = split.decline.map(i => optBtn(i, declineButtonClass(dec.options[i]!))).join(' ');
  return `<div class="promptbar pending"><span class="who">${who}:</span> ${barMsg(iconizeText(dec.prompt) + boardHint)}
      ${stepperHtml}
      ${cardRow('decide')} <span class="decpicks">${btns}</span>
      ${declines ? `<span class="decdecline">${declines}</span>` : ''} ${castCancelBtnHtml()}${err}</div>`;
}

/** The prompt bar while a playback runs: whose step, which frame, what it did,
 * and the way out. Text first — the board is doing the showing. */
function playbackBarHtml(p: Playback): string {
  const opp = NET ? h.state.players[foe()]?.name ?? 'Your opponent' : 'Your opponent';
  const what = p.step === 'battle' ? battlePlaybackTitle(h.state, NET?.seat ?? null)
    : p.kind === 'tail'
    ? (p.step === 'deploy' ? 'End of turn' : 'End of the haste step')
    : `${opp}'s ${p.step === 'haste' ? 'haste step' : 'deployment'}`;
  // report #198: at a stop the part has played out and waits to be confirmed
  const btn = NET?.playbackStopped()
    ? `<button data-btn="playskip" class="primary">Continue <span class="kh">(space)</span></button>`
    : `<button data-btn="playskip" title="jump to the end of this part">Skip <span class="kh">(space)</span></button>`;
  return `<div class="promptbar playbar"><span class="who">▶ ${esc(what)}</span>
    <span class="playstep">${p.i}/${p.n}</span>
    ${p.caption ? `<span class="playcap">${iconizeText(p.caption)}</span>` : ''}
    ${btn}</div>`;
}

/** a table's battle playback, by whose region the frame shows */
function battlePlaybackTitle(s: GameState, me: Seat | null): string {
  const r = s.phase === 'battle' ? s.battle?.region : undefined;
  const owner = r === undefined ? null : s.regions[r]?.owner ?? null;
  if (owner === null || owner === undefined) return 'The battle';
  return owner === me ? 'The battle in your region' : `The battle in ${s.players[owner]?.name ?? 'their'}'s region`;
}

/** ↺ the last playback, for as long as it is this turn's news */
function watchAgainHtml(): string {
  if (!NET || !lastPlayback || playbackNow || lastPlayback.turn !== h.state.turn) return '';
  const what = lastPlayback.step === 'battle' ? 'the battle' : lastPlayback.step === 'haste' ? 'their haste step' : 'their deployment';
  return `<button data-btn="playagain" title="watch ${what} again">↺<span class="lbl"> watch again</span></button>`;
}

function promptHtml(): string {
  // 2026-10-03: a playback is showing. Nothing on the board is yours to act on
  // until it ends, so the bar says what you are watching and how to stop.
  if (playbackNow) return playbackBarHtml(playbackNow);
  const s = h.state;
  const err = uiError ? `<span style="color:var(--danger)"> ✗ ${esc(uiError)}</span>` : '';
  // spec 27 §9: out of a game that goes on — they watch the rest from their seat, and nothing
  // they were doing (a standing pass, an intent) is theirs to wait on any more
  if (NET && tbl.isTableGame(s) && s.phase !== 'gameover' && s.players[NET.seat]?.out) {
    return `<div class="promptbar"><span class="who">You are out${s.players[NET.seat]!.place ? ` · ${tbl.ordinal(s.players[NET.seat]!.place!)}` : ''}.</span>
      <span style="color:var(--dim)">The game goes on; you can watch it to the end from here.</span>${cube.homeButtonHtml(NET.match?.cube?.event)}</div>`;
  }
  // spec 27: the free-for-all attack declaration (CR 905.2)
  if (NET && tbl.isTableGame(s) && s.phase === 'battle' && s.intents) {
    const wait = tbl.deciding(s, NET.seat);
    const waitTxt = wait.length ? ` Waiting on ${wait.map(esc).join(', ')}.` : '';
    if (tbl.intentsOpen(s, NET.seat)) {
      return `<div class="promptbar"><span><b>Your attacks</b> · hidden until everyone has declared. ${tbl.intentsSummary(s, NET.seat)}${err}</span>
        <button class="primary" data-btn="tlock">Declare intent</button></div>`;
    }
    return `<div class="promptbar"><span><b>Intent declared.</b>${waitTxt} Everyone's attacks are revealed when the last player declares.${err}</span></div>`;
  }
  // playtest: an irreversible activation that will not stop to ask for a
  // target asks here instead. Takes precedence over every other prompt — it is
  // a modal question about something you already clicked.
  if (ui.confirmAct) {
    const a = ui.confirmAct;
    return confirmBarHtml('act', a.seat, `activate <b>${esc(a.unit)}</b> — ${iconizeText(a.label)}?
        <span style="color:var(--dim)">this cost cannot be taken back</span>`, err, '',
      actNudge ? ` nudge${actNudge % 2 ? 'a' : 'b'}` : '');
  }
  // [59] this window is already being given away — a pass is scheduled for
  // this exact state. Painting "you have priority — Pass" over it was a lie
  // that lasted a whole server round trip, and clicking the button it drew
  // sent the second pass that came back "you do not have priority".
  if (NET && autoPassing.pass) {
    return `<div class="promptbar waiting"><span class="who">${esc(AUTO_PASS_WHO[autoPassing.pass])}</span>
      <span style="color:var(--dim)">${esc(autoPassing.pass === 'passall'
        ? passChipWhy() : AUTO_PASS_WHY[autoPassing.pass])}</span>${err}</div>`;
  }
  // #324: a game lost on time is over too, though its state never says so —
  // its winner is the post-game payload's
  if (gameIsOver()) {
    const winner = s.phase === 'gameover' ? s.winner : postGame?.winner ?? null;
    const won = winner === null ? null : s.players[winner]!.name;
    // net games get the full post-game screen; this bar is what is behind it
    // once you dismiss it to look at the board, so it has a way back
    // a rules question is nobody's game: its board is seen from seat 0, but
    // "You win!" would be said to whoever opened the link
    // …and ALWAYS a way home: a spectator gets no post-game screen at all, and
    // a board with no server behind it (a replay, ?demo) had a "New game"
    // button nothing answered (2026-11-04: every screen is leavable)
    // (a cube match's gohome goes back to its event, and says so: handleButton, docs/25 §8)
    const home = cube.homeButtonHtml(NET?.match?.cube?.event);
    if (NET) return `<div class="promptbar"><span class="who">${winner === NET.seat && !asQuestion() && !NET.spectating ? 'You win! 🎉'
        : won === null ? (s.phase === 'gameover' ? 'A draw.' : 'Game over.') : `${esc(won)} wins.`}</span>
      ${tbl.isTableGame(s) ? tbl.placingsHtml(s, NET.seat) + '<button data-btn="tresopen">Results</button>' : postGame ? '<button data-btn="pg-reopen">Post-game summary</button>' : ''}${home}</div>`;
    return `<div class="promptbar"><span class="who">${won === null ? (s.phase === 'gameover' ? 'A draw.' : 'Game over.') : `${esc(won)} wins!`}</span>${home}</div>`;
  }
  // Playtest 2026-08-20: "when a decision is pending for the other player I
  // get the window for priority and it asks me to pass, but I can't." The
  // server redacts the opponent's decision to null (view.ts — its options are
  // private), so the client fell through to the ordinary priority bar and
  // offered a button the server would refuse. It does not need the decision to
  // know: an EMPTY legal-action list means nothing at all is mine to do.
  // BL-38: every bar below this one describes something you are waiting to be
  // able to do, and in a replay there is nothing, ever — a breathing "Waiting
  // for Opponent…" over a game that finished last week is the same lie the
  // spectator banner was. Nothing takes its place: the transport is the whole
  // interface and it is on screen, so a bar saying "use the controls below"
  // would be restating a visible control. An empty prompt collapses the
  // actionbar outright (style.css `.actionbar:not(:has(.promptbar))`), which is
  // exactly the room the transport wants.
  if (replayActive()) return '';
  if (NET && !s.decision && !NET.legal.length) {   // gameover returned above
    const opp = tbl.isTableGame(s) ? tbl.waitingOn(s, NET.seat).join(', ') || 'the table' : s.players[foe()]!.name;
    // CR D6.3: WHY you are waiting, when the state can say. `resolving` names the
    // effect outright; the cast watch reports only what it observed. Both live
    // in ui/inspect.ts (waitingNote), which is where the judgement is tested.
    /* #116 — A PAUSE HAS TO LOOK ALIVE.
     *
     * Owner: *"opponent's should see the same effect … that's lightly flashing
     * to indicate when an opponent is choosing targets for a trigger … Show me
     * that Rashi is choosing that."*
     *
     * The bar BREATHES, which is the difference between "waiting" and "hung",
     * and that half is pure client: measured against a real {Alluring} trigger
     * (the report's own example) this seat's view held `decision: null`,
     * `stack: []`, `resolving: null` and an empty legal list, so there was no
     * stack item to flash on either screen and nothing to name.
     *
     * ⚠ NAMING THE EFFECT IS THE SERVER'S HALF, AND IT IS `pendingAsk` (CR D6.4).
     * `server/view.ts` still nulls a decision that is not yours, options and
     * all; alongside it a two-field stub now says WHO owes an answer and — when
     * the question came from a permanent already on this board — WHICH one, as
     * an entity id this client already holds. Nothing about the question
     * itself is on the wire, and nothing here may invent it. The whole judgement
     * lives in ui/inspect.ts `waitingNote`, which is where it is tested (from
     * both sides of the seam: engine/test/50-ui-inspect and, against a real
     * redacted view, server/e2e/test-pending-ask.ts). */
    return `<div class="promptbar waiting"><span class="who"><span class="livedot">●</span> ${esc(waitingNote(s, castWatch?.casting ?? false, opp))}</span>${earlierHtml()}${err}</div>`;
  }
  if (s.decision) {
    const strip = burstStripHtml() + earlierHtml();   // CR 102.3b: what was chosen before you
    const bare = decisionBarHtml(s.decision, err);
    const bar = strip ? bare.replace(/^(\s*<div class="promptbar[^"]*">)/, `$1${strip}`) : bare;
    // CR D2.1/CT-46: ONLINE this is the whole truth and always was — view.ts
    // nulls a decision that is not yours, so the only question a net client
    // ever holds is its own, and `decisionFreezes` says so for both seats.
    //
    // HOTSEAT is different in kind: one screen, both seats, no redaction. Under CR D2.1b
    // the seat which is NOT being asked may carry on
    // deploying, and returning only the asker's bar is what still froze them —
    // it is the bar that carries "done deploying". So the free seat's own bar
    // goes UNDER the question instead of being replaced by it. Nothing is
    // hidden and nothing is reordered: the question is still on top, still the
    // thing that has to be answered before the step can end.
    return decisionFreezes(other(s.decision.seat)) ? bar : bar + phaseBarHtml('');
  }
  return phaseBarHtml(err);
}

/** The ordinary phase bar: whose turn it is to do what, and the buttons for
 * doing it. Split out of `promptHtml` (CR D2.1) for one reason — with a decision
 * open for ONE seat on a both-seats screen, the other seat still needs this. */
function phaseBarHtml(err: string): string {
  const s = h.state;
  // network mode: if the current control belongs to the opponent, show a wait
  // banner instead of the opponent's buttons (their turn is theirs to drive).
  // CR D2.1: this bar's wait banner is about the seat you are NOT. With both seats
  // on one screen there is no such seat, and nothing to wait for.
  if (NET && !bothSeats() && !ui.modding) {
    const seat = NET.seat, b = s.battle;
    const mine =
      (s.phase === 'planning' && s.hasteDone) ? !s.hasteDone[seat] :
      (s.phase === 'planning') ? !s.planningDone[seat] :
      (s.phase === 'battle' && b?.step === 'declare' && b.attackers) ? b.attackers.includes(seat) && !b.declared?.includes(seat) :
      (s.phase === 'battle' && b?.step === 'declare') ? b.attacker === seat :
      (s.phase === 'battle' && b?.step === 'blocks') ? b.defender === seat :
      (s.phase === 'battle') ? s.priority === seat :
      (s.phase === 'deploy') ? !!s.deployDone && !s.deployDone[seat] : false;
    if (!mine) {
      const note = NET.peers[foe(seat)] ? '' : ' <span style="color:var(--dim)">(not connected yet)</span>';
      // the owner, 2026-09-28: few words — who, and (for deploy) at what
      const opp = tbl.isTableGame(s) ? tbl.waitingOn(s, seat).map(esc).join(', ') || 'the table' : esc(s.players[foe(seat)]!.name);
      const flavor = s.phase === 'deploy'
        ? `Waiting for ${opp} to deploy`
        : `Waiting for ${opp}…`;
      return `<div class="promptbar"><span class="who">${flavor}</span>${note}${err}</div>`;
    }
  }
  // CR D2.1: …and never to a seat the engine would refuse. With both seats on
  // screen this bar is drawn UNDER an open question (promptHtml), and the asked seat
  // must not be handed a "done deploying" button that `apply()` throws on —
  // that is the "screen full of refusals" the pacing ruling's own notes warn about. A no-op
  // online, where this bar is only ever reached with no decision at all.
  // board round 8: the button says what it does (ui/nextstep.ts passLabel)
  const doneRow = (done: boolean[], btn: string): string =>
    s.players.filter(x => !x.out).map(x => x.seat).map(p => (done[p] || (!bothSeats() && p !== NET!.seat) || decisionFreezes(p))
      ? `<span style="color:var(--dim)">${esc(s.players[p]!.name)} ${done[p] ? 'ready ✓' : '…'}</span>`
      : `<button data-btn="${btn}" data-p="${p}" title="hotkey: enter">${esc(s.players[p]!.name)}: ${mainBtnLabel(p, 'enter')}</button>`).join(' ');
  if (s.phase === 'planning' && s.hasteDone) {
    if (ui.confirmHaste !== null) {
      return confirmBarHtml('haste', ui.confirmHaste, IDLE_DONE_ASK, err);
    }
    // CT-510: the other seat's haste flag is never served while the step is
    // open (CR D2.5d), so it reads "…" — but in a Competitive game the non-
    // initiative player only gets this bar once the initiative player is done
    // (CR 501.4), and saying "…" about a finished seat would be false
    const haste = s.sequential && NET && !bothSeats() && NET.seat !== s.initiative
      ? s.hasteDone.map((d, p) => d || p === s.initiative) : s.hasteDone;
    return `<div class="promptbar"><span class="who">Haste step</span>
      <span class="remind">Cards with haste resolve at once.</span> ${doneRow(haste, 'donehaste')}${err}</div>`;
  }
  if (s.phase === 'planning' && s.mode === 'draft' && s.draftDone) {
    if (NET && s.draftDone[NET.seat]) {
      return `<div class="promptbar"><span class="who">Draft</span>
        Pack passed — your opponent is still drafting.
        ${doneRow(s.planningDone, 'doneplan')}${err}</div>`;
    }
    // the pick dialog says all of this; hidden, the bar above it (pickShowHtml)
    // carries the way back, and a second bar saying "below" would be a lie
    if (pickHidden) return err ? `<div class="promptbar pending">${err}</div>` : '';
    return `<div class="promptbar pending"><span class="who">Draft step</span>
      leave exactly ${s.draftDeal?.packSize ?? 10} cards in the pack.${err}</div>`;
  }
  if (s.phase === 'planning') {
    if (ui.confirmDone !== null) {
      const p = ui.confirmDone;
      const pl = s.players[p]!;
      const dormant = pl.resources.filter(r => r.state === 'dormant').length;
      return confirmBarHtml('done', p, `you still have <b>${pl.activationsLeft} activation${pl.activationsLeft === 1 ? '' : 's'}</b> and
        <b>${dormant} dormant resource${dormant === 1 ? '' : 's'}</b> — activate them this turn?`, err, ` data-p="${p}"`);
    }
    return `<div class="promptbar"><span class="who">Planning</span>
      <span class="remind">Recycle a card; activate up to 2 resources.</span> ${doneRow(s.planningDone, 'doneplan')}${err}</div>`;
  }
  if (s.phase === 'battle') {
    const b = s.battle!;
    if (b.step === 'declare') {
      // [69] the attack is built and Attack! has been pressed; the declaration
      // waits on the ride-along dialog (ui/ride-picker.ts) and the bar only
      // says what is being asked
      if (ui.confirmRide !== null) return rideBarHtml(ui.confirmRide, err);
      // BL-19: one reading of "is anything built" for both bars and for Esc —
      // ui/formation.ts hasBuild. This bar used to ask about spellTokens and
      // forget `send`, the block bar the exact other way round.
      const built = hasBuild(ui);
      // CT-192: a counterattack says what it is and how many it has to place,
      // and offers its whole-formation shapes beside "everything"
      const pool = myCounterPool();
      // CT-298 (owner, 2026-10-16): every sent unit "MUST be put into formation"
      // and every sent spell token rides along — a counterattack has no "Don't
      // attack", and Attack! waits until all of them are in (the engine refuses
      // anything less: CR 610.4b, CR 610.3)
      const me = atkSeat();
      const unplaced = pool ? counterUnplaced(s, me, ui.columns, ui.spellTokens) : [];
      const what = pool && b.attackers
        ? `Form up the ${pool.length} unit${pool.length === 1 ? '' : 's'} you brought`
          + (unplaced.length ? ` <span class="remind">all must attack — ${unplaced.length} to place</span>` : '')
        : pool
        ? `Build your counterattack (${pool.length} sent)`
          + (unplaced.length ? ` <span class="remind">all must attack — ${unplaced.length} to place</span>` : '')
        : 'build your attack';
      const shapes = pool ? counterShapes(pool).map(sh =>
        `<button data-btn="countershape" data-shape="${sh.key}" title="${esc(sh.title)}">${esc(sh.label)}</button>`).join('') : '';
      const canAttack = ui.columns.some(c => c.length) && !unplaced.length;
      return `<div class="promptbar"><span class="who">${esc(s.players[me]!.name)}:</span> ${barMsg(what)}
        <button data-btn="attackall" title="one unit per column — adjust before confirming">${txtIcon('battle', '[battle]')} Attack with everything</button>${shapes}
        <button class="primary" data-btn="confirmattack" ${canAttack ? '' : 'disabled'}${unplaced.length ? ' title="place every sent unit first"' : ''}>Attack! <span class="kh">(enter)</span></button>
        ${pool ? '' : '<button data-btn="skipattack">Don\'t attack</button>'}
        ${built ? '<button data-btn="clearform" title="empty the formation being built">✕ Clear <span class="kh">(esc)</span></button>' : ''}${err}</div>`;
    }
    if (b.step === 'blocks') {
      // [67] CR 610.3: the counterattack asks the same ride-along question
      if (ui.confirmRide !== null) return rideBarHtml(ui.confirmRide, err);
      // #281/#292 (owner, 2026-10-27): Confirm with units left over and none
      // sent asks once. Each chip is one leftover unit the engine would take
      // (ui/battle.ts sendableRest), toggled in and out of the send list the
      // board's send box already draws.
      if (ui.confirmCounter !== null) {
        const pool = sendableRest(s, ui.confirmCounter, ui.columns.flat());
        const chips = pool.map(id => s.entities[id]).filter((u): u is Entity => !!u)
          .map(u => `<span class="ridechip${ui.send.includes(u.id) ? ' on' : ''}"
              data-btn="countertoggle" data-id="${u.id}">${ui.send.includes(u.id) ? '✓ ' : ''}${esc(u.card)}</span>`)
          .join('');
        const n = splitCounterattack(s, ui.send).send.length;
        return `<div class="promptbar pending"><span class="who">${esc(s.players[ui.confirmCounter]!.name)}:</span>
          Send counterattackers? ${pool.length} unit${pool.length === 1 ? ' isn’t' : 's aren’t'} blocking.
          <span class="ridepick">${chips}</span>
          <button data-btn="countercancel">Go back <span class="kh">(esc)</span></button>
          ${n < pool.length ? `<button data-btn="counterall">All ${pool.length}</button>` : ''}
          <button ${n ? '' : 'class="primary" '}data-btn="counternone">No counterattack</button>
          ${n ? `<button class="primary" data-btn="counterconfirm">Counterattack — ${n} unit${n === 1 ? '' : 's'} <span class="kh">(enter)</span></button>` : ''}${err}</div>`;
      }
      const built = hasBuild(ui);   // BL-19 — same question, same answer, both bars
      // CR 606.2e: a lured unit's block is COMPULSORY, and the client used to know
      // nothing about it — Confirm was always live and the duty only ever
      // surfaced as a red error after the fact. blockPlanIssue (ui/inspect.ts)
      // asks the engine's own validator what it would say to this declaration.
      const duty = blockPlanIssue(s, b.defender, blockPlan());
      // CT-297: an emptied attacking formation cannot be blocked — only sent past
      const nothingToBlock = !attackToBlock(s);
      // report #196: one click sends every unit left over — the bar's half of
      // the fix; the other half is the send box wrapping (ui/layout.ts)
      const rest = sendableRest(s, b.defender, [...ui.columns.flat(), ...ui.send]);
      return `<div class="promptbar${duty || ui.blockRefusal ? ' pending' : ''}"><span class="who">${esc(s.players[b.defender]!.name)}:</span>
        ${blockRefusalHtml()}${duty
          ? barMsg(`<b class="duty">${esc(duty)}</b> — that block is compulsory.`)
          : placeWarnCache.size
            ? placeWarnLineHtml()
          : nothingToBlock
            ? `no attackers left to block${b.round === 1 ? ' — you may still send counterattackers' : ''}`
            : barMsg(`choose your blockers — ${clickOrTap()} one of your units, then a front or back space${b.round === 1 ? '; you may also send units to counterattack' : ''}`)}
        ${rest.length ? `<button data-btn="sendrest" title="adjust before confirming">${txtIcon('battle', '[battle]')} Counterattack with the rest</button>` : ''}
        <button class="primary" data-btn="confirmblocks" ${duty ? 'disabled' : ''}>${mainBtnLabel(b.defender, 'enter')}</button>
        ${built ? '<button data-btn="clearform" title="empty the blocks/send being built">✕ Clear <span class="kh">(esc)</span></button>' : ''}${err}</div>`;
    }
    if (ui.modding) return moddingBarHtml(err);
    if (ui.confirmPass !== null) {
      // C5/[66]: the owner wrote the copy for this one — "You're about to move
      // to Regroup which will remove your Spell Tokens. Are you sure?" — and it
      // is now shown only on the pass that would actually get there.
      const n = castableTokenCount(s.priority!);
      return confirmBarHtml('pass', s.priority!, `You're about to move to Regroup, which will remove your spell tokens.
        Are you sure? <span style="color:var(--dim)">(${n} still castable)</span>`, err);
    }
    // [59] …and the same lie told by hand: the manual Pass handler's trailing
    // render() repaints this bar, live button and all, over a state whose
    // priority has already gone to the socket. The latch says so — wait.
    if (NET && ui.sentFor === s.actionCount) {
      return `<div class="promptbar waiting"><span class="who">Sent — waiting for the server…</span>${err}</div>`;
    }
    return `<div class="promptbar"><span class="who">${esc(s.players[s.priority!]!.name)}:</span>
      you have priority
      <button class="primary" data-btn="pass">${mainBtnLabel(s.priority!, 'space')}</button>
      ${holdPriorityButton()}
      ${NET && !fullControlOn() && s.stack.length ? `<button data-btn="passstack" title="pass until the stack has resolved or something changes">Pass through stack</button>` : ''}
      ${NET && !fullControlOn() ? `<button data-btn="passall" title="give up priority until this battle ends">Pass all</button>` : ''}${err}</div>`;
  }
  if (s.phase === 'deploy') {
    if (ui.modding) return moddingBarHtml(err);
    const dd = s.deployDone ?? s.players.map(() => true);
    // playtest: the cache is a zone nobody has muscle memory for, and a
    // prophecy you paid for is easy to walk past. Name the cards, don't just
    // count them, and make "end anyway" the deliberate second click.
    if (ui.confirmDeploy !== null) {
      const names = playableCached(ui.confirmDeploy);
      // one bar, never two: the cache's question names the cards and so says
      // more; the idle one is asked only when the cache has nothing to say
      if (!names.length) return confirmBarHtml('deploy', ui.confirmDeploy, IDLE_DONE_ASK, err);
      return confirmBarHtml('deploy', ui.confirmDeploy, `you can still play <b>${names.length}</b> card${names.length === 1 ? '' : 's'} from your cache —
        <span class="cachenames">${names.map(n => `<span data-prev="${esc(n)}">${esc(n)}</span>`).join(', ')}</span>`, err);
    }
    return `<div class="promptbar"><span class="who">Deployment</span>
      ${doneRow(dd, 'donedeploy')}${err}</div>`;
  }
  return `<div class="promptbar">${esc(s.phase)}${err}</div>`;
}

// ── game log styling ──────────────────────────────────────────────────
/** EventType per log line, index-aligned with `h.log`. Both sides keep a
 * parallel array rather than indexing the event list, because not every event
 * is a log line: a signal-only event ('stackFlash') is absorbed and never
 * printed, so the two lists drift. */
function logTypeAt(i: number): EventType | undefined {
  if (NET) return NET.logTypes[i];
  return undefined;
}
/** The event types that earn their own colour in the log. Everything else
 * keeps the default dim line — the point is that the Light & Dark bookkeeping
 * (a zone and two counters nobody is used to watching) cannot slip past. */
const LOG_EVENT_CLASS: Partial<Record<EventType, string>> = {
  cached: 'ev-cache',
  prophesied: 'ev-cache',
  glimpsed: 'ev-cache',
  prophecyFulfilled: 'ev-prophecy',
  rotGained: 'ev-rot',
  debtGained: 'ev-debt',
  debtPaid: 'ev-debtpaid',
  trashed: 'ev-trash',
  lifeGained: 'ev-life',
};

/* ── #125 — THE GAME TALKING TO ITSELF ────────────────────────────────────
 *
 * Owner: *"the game log is too detailed. It says things that almost seem more
 * like the game is clarifying things to itself rather than being useful to the
 * players."*
 *
 * ⚠ NOTHING IS DELETED, AND THAT IS NOT CAUTION — IT IS A REQUIREMENT. This
 * detail is load-bearing off-screen: `server/replay-room.ts` runs its forensics
 * on these lines and several playtest-ledger entries were settled by reading
 * them. So `h.log` is untouched and every line stays one click away: this is a
 * CURTAIN, the same shape as CR D5.4's narrative hold.
 *
 * ⚠ AND READABLE IS NOT THE SAME AS SHORTER. Report #121, filed the day
 * before this one, is the opposite complaint — the owner tried to audit what
 * Cosmic Reversal considered and the log would not tell him. A view that
 * simply printed less would trade one report for the other. So the split is
 * not by volume.
 *
 * IT IS BY THE OWNER'S OWN CRITERION: *clarifying things to itself.* A line is
 * curtained iff it is an ECHO — the log has already said this in other words —
 * or a STEP MARKER that is byte-identical every single turn and therefore
 * carries no news at all. Measured over three fuzzed games (3750 log lines),
 * that is the family the owner would have been looking at: one ability spends
 * three lines (`triggered` → `stackPushed` → `resolved`) saying the same thing,
 * an attack spends two (`attackDeclared` then one `attacked` per unit), and
 * every turn spends five on markers whose text never varies.
 *
 * WHAT IS DELIBERATELY *NOT* CURTAINED, and is the bigger half of the volume:
 * `resourceActivated` (19% of all lines), `recycle` (14%), `draw` and `phase`.
 * Those are repetitive but they are not the game clarifying itself — each one
 * records a distinct thing a player did, and which card got recycled is real
 * information. Cutting them is a judgement about what a log is FOR, which is
 * the round-31 question sheet's Q3 and the owner's to answer, not this file's.
 *
 * ⚠ FAIL-OPEN. An unclassified line is always shown, and a line with no known
 * type is unclassified — which is every line of the backlog a net client
 * receives on join or after an undo (`NetBackend.applyUpdate` fills `logTypes`
 * with `undefined` on a full resync). A curtain that hid what it could not
 * identify would hide the most on exactly the screens that have been through
 * the most.
 */
const LOG_PLUMBING: Partial<Record<EventType, string>> = {
  stackPushed: 'the trigger/play line above already announced this ability; this repeats it as a stack move',
  resolved: 'the same ability a third time, on its way off the stack',
  targeted: 'the resolution below says what it did to the target, in its own words',
  attacked: 'the attack declaration above already said how many columns went',
  blocked: 'the block declaration above already said how many columns were blocked',
  combatDamage: 'a header over the damage lines that follow it',
  afterCombat: 'a step marker, identical every turn',
  endOfHaste: 'a step marker, identical every turn',
  startOfDeployment: 'a step marker, identical every turn',
  endOfTurn: 'a step marker, identical every turn — the next turn header says the same thing',
  regroup: 'a step marker, identical every turn',
};

/** #125: the log view. 'story' is the default and draws the curtain; 'all' is
 * exactly what the log has always printed. Per browser, because it is a
 * reading preference and not a game state. */
const logVerbose = (): boolean => localStorage.getItem('algoLogVerbose') === '1';
/** is this line behind the curtain? A line with no known type never is. */
const logCurtained = (t: EventType | undefined): boolean => !!t && !!LOG_PLUMBING[t];

/**
 * One log line, with every card it names made inspectable.
 *
 * UZRG: "the log and the stack are not inspectable." The engine does log X and
 * does log "Bena spawns Wraith", but `iconizeText` emitted no `data-prev`, so
 * the log was inert prose — and `data-prev` is the single hook behind the
 * hover preview, the long-hover text box AND right-click-inspect, so one
 * change buys all three. Segmenting is ui/inspect.ts's `linkCardNames`, the
 * one name-matcher in the client; this only paints the spans it returns.
 *
 * UFAB: and it links only the cards THIS GAME has shown. `linkCardNames` is a
 * question about a sentence and stays general (the deployment reveal asks it
 * the same way); `cardsSeen` is the answer to "is the log talking about a card
 * at all?", which is a question about the game. Without it the phase line
 * `Battle: Ben may attack.` linked the card Battle every single turn.
 */
function logLineHtml(msg: string): string {
  return onlyKnownNames(linkCardNames(msg), cardsSeen).map(sp => sp.name
    ? `<span class="logcard" data-prev="${esc(sp.name)}">${iconizeText(sp.text)}</span>`
    : iconizeText(sp.text)).join('');
}

/**
 * CT-124 / report #131 — THE LOG PANEL, WHOLE, AND SOMEWHERE ELSE.
 *
 *   "I've decided that the game log would be better to hide by default.
 *    Instead of always being on screen, it should be accessible by the
 *    'generic' right click menu. 'View game log' will bring up a modal (which
 *    is easier to read anyway) that functions just the same as the current
 *    log."
 *
 * ⚠ A MOVE, NOT A CUT, and this function is the reason it can be one. The
 * panel carried five things and four of them are interactive — the heading,
 * the #125 story/everything toggle, the typed rows, the `data-prev` card spans
 * (which alone feed the hover preview, the long-hover text box AND
 * right-click-inspect), and the curtain footer. Extracting the panel BODY
 * rather than re-authoring it inside an overlay is what keeps all five: there
 * is exactly one place the log is built, so a surface that lost one of them
 * would have to lose it here, where every guard is pointed.
 *
 * The `.logpanel` class and the `#log` id come with it deliberately: ~20 CSS
 * rules and both existing test anchors key off them, and the panel is the same
 * panel — it is the FRAME around it that moved.
 */
function logPanelHtml(): string {
  // CR D5.4: the tail of the log a narrative beat has not told yet. `h.log` itself
  // is untouched — this is a curtain, not an edit, and it lifts on a timer
  // bounded by MAX_LEAD_MS whatever else happens.
  const untold = heldLines(beatQueue, Date.now());
  const logEnd = Math.max(0, h.log.length - untold);
  /* CR D6.15a / report [145] — NO WINDOW. This was `Math.max(0, logEnd - 80)`, and
   * eighty lines was the right number for the 290px rail column the panel used
   * to live in: a taller list there simply pushed the focus viewer off the
   * screen. CT-124 moved the panel into the `.logbox` modal, which is far
   * wider and scrolls on its own, and the cap outlived the panel it was
   * written for — *"now that the game log is hidden, it should show the ENTIRE
   * log, without cutting things off"*.
   *
   * ⚠ THE OTHER TWO CURTAINS OVER THIS SAME OBSERVABLE STAY. `logEnd` above is
   * CR D5.4's pacing curtain (`untold` = the tail no narrative beat has told yet,
   * and it lifts on a timer), and `logCurtained` below is #125's story fold,
   * which counts what it holds and offers it back in one click. Neither is
   * this report, and test/252 §1b and §1c are pointed at exactly that
   * distinction: a guard that counts log rows can go red for a reason
   * unrelated to what it tests. */
  const logFrom = 0;
  // #125: the story view draws the curtain over the plumbing; the verbose view
  // is the log exactly as it has always printed. Counted rather than silently
  // dropped — the footer says how many are behind it and how to lift it.
  const verboseLog = logVerbose();
  let curtained = 0;
  const logRows = h.log.slice(logFrom, logEnd).map((l, i) => {
    const t = logTypeAt(logFrom + i);
    if (!verboseLog && logCurtained(t)) { curtained++; return ''; }
    const cls = [
      t ? LOG_EVENT_CLASS[t] ?? '' : '',
      // in the verbose view the plumbing is still plumbing — dimmed, so the
      // two views are the same log rather than two different documents
      verboseLog && logCurtained(t) ? 'ev-plumbing' : '',
    ].filter(Boolean).join(' ');
    return `<div class="${cls}">${logLineHtml(l)}</div>`;
  }).filter(Boolean);
  // "what just happened" is the brightest line in the panel, and it is the LAST
  // REAL LINE — not the curtain footer that may sit under it. `:last-child`
  // alone could not tell them apart, so the tail is marked here.
  const tail = logRows.length - 1;
  if (tail >= 0) logRows[tail] = logRows[tail]!.replace('<div class="', '<div class="logtail ');
  return `<div class="logpanel" id="log">
        <h3>Game log
          <button class="logmode${verboseLog ? ' on' : ''}" aria-pressed="${verboseLog}" data-btn="logmode"
            title="${verboseLog
              ? 'showing every line the engine printed, with the plumbing dimmed'
              : 'the game talking to itself is folded away — nothing is deleted, and every line is one click from here'
            }">${verboseLog ? '▾ everything' : '▸ story'}</button>
        </h3>${logRows.join('')}${!verboseLog && curtained
          ? `<div class="logcurtain"><button data-btn="logmode">+ ${curtained} bookkeeping line${
              curtained === 1 ? '' : 's'} hidden — show everything</button></div>`
          : ''}</div>`;
}

/** CT-124: is the log modal up? Session state, not a stored preference — the
 * report asks for hidden BY DEFAULT, and a log you left open three games ago
 * is not a default. */
let logOpen = false;

/**
 * CT-124 — and it is `.overlay.mainonly`, which is NOT the obvious call.
 *
 * `mainonly` was written so a dialog leaves the SIDE RAIL readable, and the
 * first instinct here is that a log modal wants that width back. It does not,
 * and the reason is the `data-prev` spans above: every card name in the log
 * carries one, and the hover preview those spans drive paints into `#preview`
 * — WHICH IS IN THE RAIL. A full-bleed overlay would leave the log's own
 * card-hover writing to a panel nobody can see, which is one of the three
 * things `data-prev` buys silently lost on the way into the modal.
 *
 * So the rail stays lit and the width comes from `.logbox` instead: far wider
 * than the 290px column the panel just left, which is the "easier to read"
 * the report is actually asking for.
 */
function logOverlayHtml(): string {
  return `<div class="overlay mainonly"><div class="overlaybox logbox" role="dialog" aria-label="Game log">
    ${logPanelHtml()}
    <button data-btn="logclose">Close</button>
  </div></div>`;
}

/** Focus-viewer body for a stack item: its art plus the text of the ABILITY
 * on the stack — each live part attributed to the card that contributed it,
 * which is the whole point for a graft stack (Manual p.33: they resolve as one
 * composed ability, and you need to see the composition). */
function previewStackHtml(id: number, opts: { noFace?: boolean } = {}): string {
  const it = stackItemById(id);
  if (!it) return '';
  // CR D6.10a: `q()` is what lets the rows narrow a declared modal clause down to
  // the half that was chosen — the same read `stackItemModes` below makes.
  const abRows = stackAbilityRows(it, q());
  const rows = abRows.map(t => {
    const tag = t.graft ? `${txtIcon('graft', '[Switch]')} ${esc(t.source)}` : esc(t.source);
    // CR 702.6b: a clause that paid its own variable cast cost defines its own X —
    // it belongs on the clause, not on the item, or a grafted rider's X and
    // its carrier's would read as the same number
    const x = t.x !== undefined
      ? `<div class="xnow xinline">X = ${t.x}${t.receipt ? ` <span class="hint">— ${esc(t.receipt)}</span>` : ''}</div>` : '';
    return `<div class="abrow"><span class="absrc">${tag}</span>${iconizeText(t.text)}${x}</div>`;
  }).join('');
  // UZRG: "it's not possible to see the X value for an effect while it's on
  // the stack." This viewer replaces the label with ability rows, and the label
  // was the ONLY string carrying X (apply.ts rewrites it to "Card (X=n)") — so
  // for any real spell the X was exactly what got dropped. Same badge as the
  // hand card's live X preview: one presentation for one idea. Rows already
  // attributed to a clause above are not repeated here.
  const shown = new Set(abRows.filter(r => r.x !== undefined).map(r => r.part));
  const xRows = stackItemX(it)
    .filter(r => r.part === undefined || !shown.has(r.part))
    .map(r => {
      const hint = stackXHint(r);
      return `<div class="xnow">X = ${r.x}${hint ? ` <span class="hint">— ${esc(hint)}</span>` : ''}</div>`;
    }).join('');
  // #130: the X this item is going to READ when it resolves, for a card that
  // never committed one. Worded as a forecast ("right now"), because that is
  // what it is — the ledger can still move before it resolves — and in exactly
  // the `.xnow` presentation the hand chip and the inspector already use.
  // a forecast, said as one (CR annexd x-forecast): the ledger can still move
  const soonX = it.card ? xRowsHtml(it.card, stackPreviewX(it), { forecast: true }) : '';
  // CR 702.5 (report #81, EGCW): the declared MODE rides on the stack so the
  // opponent can price their response. Choosing it at cast time is only half
  // the fix — an unreadable declaration leaves them responding blind, which is
  // the harm the report described. Same badge as X: one presentation, one idea.
  const modeRows = stackItemModes(it, q())
    .map(r => `<div class="xnow">${esc(r.key === 'stat' ? 'Doubling' : 'Mode')}: ${
      esc(r.label)}${r.source ? ` <span class="hint">— ${esc(r.source)}</span>` : ''}</div>`).join('');
  const targets = it.parts.flatMap(p => p.targets).map(tgtLabel).join(', ');
  const composed = it.parts.filter(p => !p.spent).length > 1;
  // {Modular}: mods applied as the card was PLAYED ride on the stack with it
  // (Caleb 2025-02-07). The label names them, but the label is one line of
  // text — the chips make them the separate, hoverable cards they are.
  const mods = it.mods ?? [];
  const modChips = mods.length
    ? `<div class="stackmods">${mods.map(m =>
        `<span class="badge mod" data-prev="${esc(m.card)}">${txtIcon('graft', '[Switch]')}${esc(m.card)}
          <span class="modfrom">from ${esc(m.from)}</span></span>`).join('')}</div>`
    : '';
  // #141: "Cards on the stack that are modded should show the little modded
  // effect under them when hovering, just like a modded unit." CR 724.3 — a
  // {Modular} card's mods ride on the stack WITH it, so this is the same
  // physical object the unit viewer draws, and it now draws it the same way
  // (ui/inspect.ts modStrips). The chips below still name them; the strips are
  // what makes the composed card recognisable at a glance.
  // an ability is its slice here too — the same picture as on the strip
  const fx = effectFace(it, h.state);
  const face = fx ? `<div class="stackcard fx fxview">${effectBodyHtml(fx)}</div>`
    : it.card ? `<img src="${art(it.card)}" alt="" onerror="this.style.display='none'">` : '';
  // the zoom's text panel (checkpoint 4) stands beside the card's own copy:
  // it wants the words, not a second picture
  return `${opts.noFace ? '' : `${face}
    ${modStripsHtml(mods)}`}
    <div class="abilitybox">
      <div class="abhead">${esc(STACK_KIND[it.kind] ?? it.kind)}${composed ? ' — resolves as ONE composed ability' : ''}</div>
      ${fx?.from ? `<div class="hint">${esc(fx.from)}</div>` : ''}
      ${xRows}${soonX}${modeRows}
      ${rows || `<div class="hint">${iconizeText(it.label)}</div>`}
      ${modChips}
      ${targets ? `<div class="abtargets">→ ${targets}</div>` : ''}
      ${it.negated ? '<div class="abneg">fizzled</div>' : ''}
      ${modHostCache.stack.has(it.id)
        // CR 723.4: the other place the player looks at a stack item. The glow is
        // on the strip; the viewer says what it means in words.
        ? `<div class="abmodhost">${txtIcon('augment', '+')} a legal host for the mod you are
            placing — ${clickOrTap()} this card on the stack to apply it</div>`
        : ''}
    </div>`;
}

/**
 * An ability's face (ui/effectface.ts): slices of real scans stacked in one
 * rounded column — the art from EFFECT_ART_TOP down, then (a Franken-card) the
 * donor's rules box across a seam, then one strip per graft. Every slice is
 * sized off the column's WIDTH (style.css `.fxslice`), so the same markup is
 * right on the strip, in the hover zoom's scaled copy and in the focus viewer.
 */
function effectBodyHtml(f: EffectFace): string {
  const slice = (card: string, a: number, b: number): string =>
    `<div class="fxslice" style="--a:${a.toFixed(3)};--b:${b.toFixed(3)}"><img src="${art(card)}" alt=""
      onerror="this.parentElement.classList.add('noart')"></div>`;
  const parts: string[] = [];
  if (f.art) parts.push(slice(f.art.card, EFFECT_ART_TOP, f.art.to));
  if (f.text) parts.push('<div class="fxseam"></div>', slice(f.text.card, f.text.from, 1));
  for (const g of f.grafts) {
    // the field strip's default cut when the scan has no measured one
    parts.push('<div class="fxgraft"></div>', slice(g.card, 1 - (g.peek ?? 0.16), 1));
  }
  // the printed bar's colours (style.css --bar-*): one element flat, a hybrid
  // as a run from one to the other; a mono Light bar is white, with black ink
  const [t1, t2] = f.tint;
  const bar = t1 ? ` style="--t1:var(--bar-${t1})${t2 ? `;--t2:var(--bar-${t2})` : ''}"` : '';
  const ink = t1 === 'light' && !t2 ? ' inkdark' : '';
  return `<div class="fxbody${f.art ? '' : ' bare'}">${parts.join('')}</div>
    <div class="fxname${ink}"${bar}><b>${esc(f.name)}</b><i>${f.word}</i></div>`;
}

/** the one line that names an ability, wherever it is named */
const effectName = (f: EffectFace): string => `${f.name} · ${f.word}`;

/** How wide the row of stack cards may get, in `--cw` units. Shared with the
 * window's max-width (style.css `.stackboard.live`) — change both together. */
const STACK_SPAN = 3;
/** one card's width, in `--cw` units (style.css `.stackcard`) */
const STACK_CARD = 1.05;
/** how far each card advances when there is room to spare */
const STACK_STEP_MAX = 0.55;

/** StackItem.kind, in words a player uses. The engine's names are internal
 * ('spellUnit', 'triggered'), and the tag under a stack card is two words of
 * space. */
const STACK_KIND: Record<string, string> = {
  unit: 'unit', spell: 'spell', spellUnit: 'spell unit', spellToken: 'token',
  virus: 'virus', triggered: 'trigger', activated: 'ability', ambush: 'ambush',
};

/**
 * The stack, ON THE TABLE, as cards.
 *
 * Playtest 2026-08-21: "the effects go on as list items… it would be better to
 * have a little horizontal stack using actual visual cards, slightly
 * overlapping, on the field". So this is a strip of real card scans between
 * the two regions — the middle of the table, where you are already looking —
 * rather than a bulleted list off in the side rail. Cards overlap left to
 * right in the order they went on, so the newest is on top and on the right,
 * which is also the one that resolves next.
 *
 * The rows come from ui/flash.ts, which mixes in items that resolved with no
 * response window and so never touched state.stack at all. Those are drawn as
 * cards like any other, marked as already-resolved, for one beat each.
 *
 * A third kind of row (CR D6.3): the item that is resolving RIGHT NOW. Playtest
 * round 13: "to my opponent, it looks like something already resolved… it would
 * make more sense if there was a different state before resolution like
 * 'Opponent is resolving [effect]'". It is off state.stack (so the "negate every
 * effect on the stack" sweeps cannot reach it) but it has not happened yet, so
 * it goes on the strip rightmost, teal and breathing, and the caption names its
 * controller. Which row is which, and what the caption says, is decided in
 * ui/flash.ts (stackRows / stackCaption) where it is tested; this only paints.
 */
/**
 * THE CARD BEING PLAYED, WHILE ITS CHOICES ARE MADE (owner, 2026-09-30):
 * *"while casting/choosing targets, the card is no longer visible. It's
 * immediately taken out of the hand … If cancelled, it goes back to hand. If
 * finished and followed through, it goes onto the stack. That way, there's no
 * point where it's fully invisible."* And, on the first version: no word on
 * it at all, not inside the stack window (it pushed the stack about), but its
 * own small place at the table's bottom-left, just above the hand — and it is
 * the thing the arrows start from (pendingAimArrows).
 *
 * The engine takes the card out of the hand the moment the play starts and
 * holds it on the cast SUSPENSION until every X, target and cost is chosen, so
 * that is what is drawn: the suspension's own item, face as the stack will
 * draw it (an ability is a slice — ui/effectface.ts). It wears the item's
 * motion key (`s<id>`, the id it keeps on the stack), so finishing slides the
 * same card onto the stack and cancelling (an undo) returns it to the hand.
 * Only the asking seat's screen has a suspension to draw (server/view.ts
 * redacts it). Nothing on it takes a click; hovering it shows the card.
 */
function castingHtml(): string {
  const sus = h.state.suspension;
  if (sus?.type !== 'cast' || !h.state.decision) return '';
  const it = sus.item;
  const fx = effectFace(it, h.state);
  const name = it.card ?? (it.sourceId !== undefined ? h.state.entities[it.sourceId]?.card : undefined);
  if (!fx && !it.card) return '';
  const face = fx ? effectBodyHtml(fx)
    : `<img src="${art(it.card!)}" alt="" onerror="this.parentElement.classList.add('noart')"><div class="stackface">${esc(it.card!)}</div>`;
  const mine = NET ? it.controller === NET.seat : true;
  return `<div class="castpending"><div class="stackcard casting${fx ? ' fx' : ''} ${mine ? 'mine' : 'theirs'}" data-anim="s${it.id}"${
    name ? ` data-prev="${esc(name)}"` : ''}>${face}</div></div>`;
}

/**
 * The stack window CLOSES rather than vanishing.
 *
 * Empty, it is not drawn — but the render that empties it is the one in which
 * its last card leaves, and a window removed in that same paint left the
 * card's ghost flying out of, or fading in, a hole in the table (2026-10-03
 * rig: "a lone card fading in mid-air"). So for STACK_CLOSE_MS after it empties
 * the frame stays, at the size and place it had, and fades (style.css
 * `.stackboard.closing`). `stackClosedAt` is when it emptied; the wake that
 * removes it is booked by scheduleFlashWake.
 */
const STACK_CLOSE_MS = 480;
/** …of which the first part the frame simply stays, fully there: a card flying
 * out of it (a FLY_MAX trip, a fading leave) is still inside it for that long.
 * style.css `.stackboard.closing` holds the same two numbers. */
const STACK_CLOSE_HOLD_MS = 180;
let stackWasOpen = false;
let stackClosedAt = -Infinity;
/** …and OPENS rather than popping: it fades in over the first card's flight
 * into it, instead of standing there as an empty box until the card lands */
let stackOpenedAt = -Infinity;
/** the open window's last measured size, for the closing frame */
let stackLastSize: { w: number; h: number } | null = null;

/** #189: every unit and stack item this board has been shown, so a target
 * that has since left the table still has a name and a seat (ui/doesline.ts
 * TableMemory). Fed on every paint of the strip, empty or not. */
const TABLE_MEMORY = tableMemory();

function stackBoardHtml(): string {
  const now = Date.now();
  noteTable(TABLE_MEMORY, h.state);
  const rows = visualStack(now);
  // Out of the flow it can simply not be there: an empty floating window is
  // clutter, and there is no layout to hold open — once it has finished closing.
  if (!rows.length) {
    if (stackWasOpen) { stackWasOpen = false; stackClosedAt = now; }
    const left = STACK_CLOSE_MS - (now - stackClosedAt);
    if (left <= 0 || !stackLastSize || !motionOn()) return '';
    // the delay counts down from the hold, so a repaint mid-fade carries on
    // rather than restarting it
    return `<div class="stackboard live closing" data-animzone="stack" style="width:${stackLastSize.w}px;height:${
      stackLastSize.h}px;animation-delay:${STACK_CLOSE_HOLD_MS - (now - stackClosedAt)}ms"></div>`;
  }
  if (!stackWasOpen) stackOpenedAt = now;
  stackWasOpen = true;
  // However deep the stack gets, the window stays the same width: the cards
  // close ranks instead of marching off across the table. STACK_SPAN is shared
  // with the window's max-width in style.css, so the row can never outgrow the
  // box it lives in — at the cost of very thin slivers on an absurd stack,
  // which is an honest picture of an absurd stack.
  const step = rows.length > 1
    ? Math.min(STACK_STEP_MAX, (STACK_SPAN - STACK_CARD) / (rows.length - 1))
    : STACK_STEP_MAX;
  // Only the RIGHTMOST card wears a floating chip: every other card is
  // overlapped from the right by its neighbour, which would eat the label.
  // The buried ones say what they are in their own tag instead.
  const last = rows.length - 1;
  const cards = rows.map((r, i) => {
    const it = r.item;
    // CR 723.4: this spell is a legal host for the mod the player is holding
    const modhost = modHostCache.stack.has(it.id);
    // an ABILITY is drawn as a slice, not as the card (ui/effectface.ts)
    const fx = effectFace(it, h.state);
    // TARGET MISSING (owner, 2026-09-30): a waiting item whose target has left
    // says so, in the red the stack used to spend on "answered" — it is why no
    // arrow reaches that target. A beat is history, and is not marked: a
    // fizzle is already grey. #189: nor is a RESOLVING item — whatever it lost,
    // it removed itself (ui/effectface.ts lostTargetsForRow).
    const lost = r.flashing ? [] : lostTargetsForRow(r, h.state);
    const mods = it.mods ?? [];
    // a modular item's extra parts ARE its mods' [Switch] effects — don't
    // double-count them as "grafted parts"
    const extraParts = it.parts.length - 1 - mods.length;
    // CR 704.4, D6.12: what this row IS, in one word. The three ternaries
    // that used to spell it out here, in the chip below and in stackCaption
    // are one exported classifier now (ui/flash.ts rowState) — CT-142 was
    // exactly what a fourth state does to a nest of ternaries: a FIZZLE is not
    // a negation, so it fell through to "resolved" and the strip asserted the
    // opposite of the truth about a spell that had just done nothing.
    const st = rowState(r);
    const marks = [
      st === 'waiting' ? '' : st,
      // CT-125: X used to live HERE, and that is exactly where a player could
      // not read it — see `xmark` below.
      // an ability with its grafts drawn below it shows its parts already
      extraParts > 0 && !fx?.grafts.length ? `${extraParts + 1}×` : '',
      mods.length ? `${txtIcon('graft', '[Switch]')}${mods.length}` : '',
    ].filter(Boolean).join(' · ');
    // CT-125 (#132) — X GOES WHERE THE CARD IS STILL VISIBLE.
    //
    // UZRG put X on every card, in `.stacktag`. The tag is `left:0; right:0;
    // bottom:0; text-align:left; overflow:hidden` and the cards overlap left
    // to right, so every card but the rightmost is covered from its RIGHT
    // edge: what survives is the leading `step * --cw` pixels of the tag, and
    // the kind word is spent first. Do the arithmetic the layout does — step
    // is `min(0.55, (3 - 1.05) / (n - 1))` of `--cw: 78px` — and at six items
    // the sliver is 30.4px while `"token · "` alone is ~28-30px at the tag's
    // 8px/.03em. One Flame Juggle plus a Molten Riftbreaker is six items. So
    // from six deep the number was behind the next card, on a strip whose
    // whole purpose is a burst run of near-identical Fireballs that differ ONLY
    // by that number.
    //
    // Its own element, anchored top-LEFT, inside the sliver that always
    // survives. Not a second reading of X — the same
    // `stackXMark || stackPreviewXMark` pair, moved. (#130's forecast declines
    // whenever the paid mark has anything to say, so these can never both
    // print; that is still true, and still their job, not this line's.)
    const xmark = stackXMark(it) || stackPreviewXMark(it);
    // #188: what it will resolve with — granted attributes included — and any
    // virus riding it, as the chips a unit wears (ui/effectface.ts stackBadges)
    const chips = stackBadges(it, h.state);
    const cls = [
      'stackcard',
      fx ? 'fx' : '',
      r.flashing ? 'flashing' : '',
      r.resolving ? 'resolving' : '',   // CR D6.12: pending, not finished (style.css)
      r.top ? 'top' : '',
      it.negated ? 'negated' : '',   // greys it, like a fizzle (style.css)
      st === 'fizzled' ? 'fizzled' : '',   // CR D6.12: greyed, but not answered (style.css)
      lost.length ? 'lost' : '',
      pickable(`stack:${it.id}`) ? 'candidate' : '',
      // CR 723.4: a mod is in flight and THIS spell is one of its legal hosts —
      // the same green pulse a unit host wears (style.css .card.modhost /
      // .stackcard.modhost), because it is the same click.
      modhost ? 'modhost' : '',
      // whose it is, at a glance: a seat of your own knows which is you;
      // otherwise colour by seat number
      NET ? (it.controller === NET.seat ? 'mine' : 'theirs') : `seat${it.controller}`,
    ].filter(Boolean).join(' ');
    const face = fx ? effectBodyHtml(fx)
      : it.card
        ? `<img src="${art(it.card)}" alt="" onerror="this.parentElement.classList.add('noart')">`
        : '';
    // the kind word is the card's tag; an ability says it in its name line, so
    // its tag carries only the marks, and is not drawn when there are none
    const tag = fx
      ? marks
      : `${esc(STACK_KIND[it.kind] ?? it.kind)}${marks ? ` · ${marks}` : ''}`;
    // UZRG: a stack card carried data-prevstack but no data-prev, so the
    // contextmenu handler's closest('[data-prev], [data-previd]') never matched
    // one — right-click-inspect could not fire on the stack at all, and the
    // auto-yield-on-trigger branch behind it was dead code. Name the card the
    // item is ABOUT (a trigger has none of its own: use its source unit), and
    // only when it really is a card — the label is prose, not a lookup key.
    const prevName = it.card ?? (it.sourceId !== undefined ? h.state.entities[it.sourceId]?.card : undefined);
    // a beat's drop-in continues across repaints rather than restarting
    const since = r.flashing && r.at !== undefined ? `;animation-delay:-${Math.max(0, now - r.at)}ms` : '';
    return `<div class="${cls}" style="z-index:${i + 1}${since}"${ownerAttrs(h.state, it.controller, NET?.seat ?? null)}
      data-act="stackitem" data-id="${it.id}" data-prevstack="${it.id}" data-anim="s${it.id}"
      ${prevName ? `data-prev="${esc(prevName)}"` : ''}
      ${/* no tooltip of its own (owner, 2026-09-30): the zoom's caption says
           what it does; only the mod-host click still needs a word */ ''}${
        modhost ? `title="${esc(`${it.label} — click to apply the mod to this spell`)}"` : ''}>
      ${face}${fx ? '' : `<div class="stackface">${esc(it.card ?? it.label)}</div>`}
      ${it.kind === 'spellToken' && it.x !== undefined && !fx ? dieHtml(it.x) : ''}
      ${xmark ? `<div class="stackx">${esc(xmark)}</div>` : ''}
      ${chips.length ? `<div class="badges stackchips" title="${esc(chips.map(b => b.t).join(' · '))}">${
        chips.map(badgeSpan).join('')}</div>` : ''}
      ${modhost ? `<div class="stackmodhost">${txtIcon('augment', '+')} host</div>` : ''}
      ${tag ? `<div class="stacktag">${tag}</div>` : ''}
      ${st === 'resolving'
        // the pending chip is NOT gated on being the rightmost card the
        // way the other two are. stackRows() puts the resolving item last so
        // in practice it is rightmost, but this is the one label that must
        // survive whatever else lands on the strip — it is the answer to "why
        // has nothing happened yet?", not a decoration.
        ? '<div class="stackbolt pending">resolving…</div>'
        // CR D6.12: the state word IS the chip. It cannot disagree with the tag
        // above or the caption below, because all three read `rowState`.
        : i === last && r.flashing && st !== 'waiting'
          // a negation reads "fizzled" too (owner, 2026-09-30 — flash.ts VERB)
          ? `<div class="stackbolt ${st}">${st === 'answered' ? 'fizzled' : st}</div>`
          : ''}
      ${lost.length ? `<div class="stacklost">⊘ ${lost.length > 1 ? `${lost.length} targets` : 'target'} gone</div>` : ''}
    </div>`;
  }).join('');
  // one line of prose for the card that matters: what is happening right now
  // (CR D6.3), else what resolves next, else — when nothing is really on the stack
  // — what just went off. ui/flash.ts stackCaption() picks the row and the
  // words; this only paints them.
  const cap = stackCaption(rows, {
    mySeat: NET ? NET.seat : null,
    names: h.state.players.map(p => p.name),
  })!;
  // CT-125 (#132) — "how many are LEFT". A burst chain reaches the strip as N
  // near-identical cards (apply.ts:1032 `castChain`), and the only aggregate
  // the caption offered was `N deep`, which counts the whole stack and says
  // nothing about what the run is made of. Same `tallyByName` the token strip
  // uses, so what you held and what is now waiting are counted by one
  // function: only the groups with more than one member, because a lone card
  // is already fully described by the card. Ticks down as the chain resolves,
  // which is the literal question the report asks.
  // abilities are not copies of a card: a unit and its own trigger were
  // counted as "Ignis Sprite ×2" (2026-10-03 rig)
  const runs = tallyByName(rows.filter(r => r.item.card !== undefined
    && r.item.kind !== 'triggered' && r.item.kind !== 'activated')
    .map(r => ({ name: r.item.card!, x: r.item.x }))).filter(t => t.n > 1);
  return `<div class="stackboard live${cap.pending ? ' pending' : ''}" data-animzone="stack" style="animation-delay:-${now - stackOpenedAt}ms">
    <div class="stackrow" style="--stackstep:${step.toFixed(3)}">${cards}</div>
    <div class="${captionClass(cap)}" data-anim-follow="s${cap.row.item.id}">
      ${captionBody(cap)}
      ${runs.length ? `<span class="stackruns" title="${esc(runs.map(t => `${t.name} ×${t.n}: ${sizesText(t)}`).join(' · '))
        }">${runs.map(t => `${esc(t.name)} ×${t.n}`).join(' · ')}</span>` : ''}
    </div>
  </div>`;
}

/** the caption's classes: `pending` (CR D6.12), and the row's state — a verb
 * about a thing that came to nothing is grey, like its card (style.css, THE
 * STACK HAS FOUR COLOURS) */
function captionClass(cap: StackCaption): string {
  return ['stackcaption', cap.pending ? 'pending' : '', `st-${rowState(cap.row)}`].filter(Boolean).join(' ');
}

/**
 * The words of a stack caption, for any row — the strip's (the lead row) and
 * the hover zoom's (the hovered row, hung under the copy: the zoom covers the
 * strip's own, owner 2026-09-29). The verb, the item's name, who, and its
 * targets — by their jobs where the card names them (TargetSpec.roles), on a
 * line of their own, else as a bare list. `from` is the Franken credit
 * (ui/effectface.ts), for the zoom, which has the room.
 */
function captionBody(cap: StackCaption, from?: string): string {
  const it = cap.row.item;
  const fx = effectFace(it, h.state);
  // a target that has left is struck through, in the stack's one red — on a
  // row still waiting for it (#189: never on the one that removed it)
  const gone = new Set(lostTargetsForRow(cap.row, h.state).map(t => JSON.stringify(t)));
  // (one the board never saw has no name left to strike: "gone")
  const label = (t: TargetRef): string => {
    const name = tgtLabel(t);
    if (name === 'gone') return '<span class="tgone">(gone)</span>';
    return gone.has(JSON.stringify(t)) ? `<s class="tgone">${name}</s>` : name;
  };
  // WHAT IT WILL DO (owner, 2026-09-30: "a short line of something like
  // 'Delete {Unit Name}' or 'Deal 2 damage to {A} and {B}'") — ui/doesline.ts.
  // It says who is hit, so it replaces the roles sentence and the bare list;
  // those remain only for a clause the data has no line for.
  const does = doesLine(it, h.state, t => `<em>${label(t)}</em>`, iconizeText, TABLE_MEMORY);
  const roles = does ? null : roleSentence(it, t => `<em>${label(t)}</em>`, esc);
  const list = does || roles ? '' : it.parts.flatMap(p => p.targets).map(label).join(', ');
  const by = cap.by !== null || list
    ? `<span class="by">${cap.by !== null ? esc(cap.by) : ''}${list ? ` → ${list}` : ''}</span>`
    : '';
  return `${cap.verb ? `<span class="stackverb">${esc(cap.verb)}</span>` : ''}
    <span class="stackname">${fx ? esc(effectName(fx)) : iconizeText(it.label)}</span>${
      cap.pending ? '<span class="stackwait">…</span>' : ''}
    ${by}${does ? `<span class="stackdoes">${does}</span>` : roles ? `<span class="stackroles">→ ${roles}</span>` : ''}${
      from ? `<span class="stackfrom">${esc(from)}</span>` : ''}`;
}

function tgtLabel(t: TargetRef): string {
  // #189: a unit or item that has left is named as the board last saw it
  if ('unit' in t) return esc(h.state.entities[t.unit]?.card ?? lastKnown(TABLE_MEMORY, t)?.name ?? 'gone');
  if ('player' in t) return esc(h.state.players[t.player]!.name);
  // CR 110.3d: "target formation" — a player's WHOLE SIDE of the battle grid
  if ('formation' in t) return esc(`${h.state.players[t.formation]!.name}'s formation`);
  // CR 403.6: a card in someone's cache (Prismatic Observer) — the zone is public
  if ('cached' in t) {
    const cc = (h.state.players[t.cached.seat]!.cache ?? []).find(c => c.uid === t.cached.uid);
    return esc(cc ? `${cc.card} (cache)` : 'gone');
  }
  // a card named in a bin — the zone is public, so it always reads
  if ('bin' in t) return esc(`${t.bin.card} (bin)`);
  return esc(stackItemById(t.stack)?.label ?? lastKnown(TABLE_MEMORY, t)?.name ?? 'gone');
}

function menuHtml(): string {
  if (!ui.menu) return '';
  const items = ui.menu.items.map((it, i) =>
    `<button data-btn="menuitem" data-i="${i}">${it.icon ? elIcon(it.icon) : ''}${iconizeText(it.label)}</button>`).join('');
  const at = ui.menu.right !== undefined ? `right:calc(100vw - ${ui.menu.right}px);left:auto` : `left:${ui.menu.x}px`;
  return `<div class="menu" style="${at};top:${ui.menu.y}px">${items}<button data-btn="menuclose">cancel</button></div>`;
}

/* BOARD ROUND 8 — THE TOOLBAR (owner, 2026-10-27: the 250px rail "mostly
 * repeats what hover zoom already does better"). The regions board's right
 * column is a strip of icons ~50px wide: every button the rail had, with the
 * SAME data-btn, its words in the hover title. Reading a card is the zoom
 * (a mouse) or the peek (a finger); the click-to-read viewer is gone.
 *
 * Nothing on it is hover-only (test/273's house rule): a button's tap IS its
 * action, and the few things that only SAY something — the room and presence,
 * the game's chips, the clocks — are info-tip targets (ui/infotip.ts), a
 * hover window for a mouse and the same window pinned by a tap. Their window
 * opens beside the strip, never on it. The toggles are behind ⋯ (a popover
 * in the markup at all times, shown while open, so each keeps its data-btn
 * and its test), and a scenario room's verdict panel is behind 🧪 — open on
 * the first paint of each scenario, so the tester reads the brief first.
 * Pinned by test/712. */
function toolbarHtml(o: { canUndo: boolean; autoPref: boolean; bluffPref: boolean; fullPref: boolean }): string {
  const { canUndo, autoPref, bluffPref, fullPref } = o;
  // Learn to Play has no room to speak of: its icon is the way to the lessons
  const room = NET && !learn.currentSolo() ? roomStatus() : null;
  const scnPop = NET ? scn.popOpen() : false;
  return `<div class="side toolbar">
    ${room ? `<button class="tbstat" data-tip="room" data-btn="infotip" aria-label="${esc(room.label)}">${room.icon}<span class="liveslot" id="presenceslot"></span>${
      NET!.watchers && !replayActive() && !NET!.spectating ? `<span class="tbcount">${NET!.watchers}</span>` : ''}</button>` : ''}
    ${NET && learn.currentSolo() ? '<button data-learn="menu" title="Learn to Play: the lessons" aria-label="Learn to Play">📘</button>' : ''}
    ${toolGameHtml()}
    ${ui.passMode ? `<button class="passallchip" data-btn="passallstop"
      title="${esc(PASS_MODE_CHIP[ui.passMode])}: ${esc(PASS_MODE_WHY[ui.passMode])} Click to stop.">⏩<span class="tbsub">stop</span></button>` : ''}
    ${NET && scn.isScenario() ? `<button data-btn="scn-pop" class="${scnPop ? 'on' : ''}" aria-expanded="${scnPop}"
      title="the scenario: what it should do, and your verdict" aria-label="The scenario">🧪</button>` : ''}
    ${boardMenuItems().length ? '<button data-btn="tablemenu" title="table: game log · erased piles · concede" aria-label="Table menu">☰</button>' : ''}
    ${canUndo ? '<button data-btn="undo" title="undo your last action (Ctrl+Z)" aria-label="Undo">↶</button>' : ''}
    ${watchAgainHtml()}
    <button data-btn="judgeopen" title="ask the rules judge bot" aria-label="Ask the rules judge">⚖</button>
    <button data-btn="helpopen" title="rules: the rules reference and the interface guide" aria-label="Rules and interface guide">?</button>
    ${NET ? '<button data-btn="reportopen" title="Report — this exact game moment is logged with what you write" aria-label="Report">📝</button>' : ''}
    <div class="tbfill"></div>
    ${toolClocksHtml()}
    ${fullPref && !settingsOpen ? '<span class="fcnote" title="full control: Ctrl is held, nothing acts for you">🔒</span>' : ''}
    <div class="tbmore">
      <button data-btn="settingsmenu" class="setbtn${settingsOpen ? ' on' : ''}" aria-expanded="${settingsOpen}"
        title="more: full control, auto-pass, bluff haste, motion, sound" aria-label="More settings">⋯</button>
      <div class="setgroup tbpop${settingsOpen ? ' open' : ''}">
        <button type="button" data-chip="fullcontrol" class="aptoggle fullctl${fullPref ? ' on' : ''}" aria-pressed="${fullPref}"
          title="Full control — hold Ctrl. While it is held nothing acts for you: no auto-pass, no standing pass, no auto-yield, no automatic haste ready — every window is yours, and it overrides the toggles below it. Let go to restore.">🔒 full control: ${fullPref ? 'on' : 'off'}</button>
        ${NET ? `<button data-btn="autopasstoggle" class="aptoggle${autoPref && !fullPref ? ' on' : ''}" aria-pressed="${autoPref && !fullPref}"
          title="when ON: automatically pass whenever passing is your only legal action${fullPref ? ' — overridden right now by full control' : ''}">⏭ auto-pass: ${
            fullPref ? 'off (full control)' : autoPref ? 'on' : 'off'}</button>` : ''}
        ${NET ? `<button data-btn="bluffhastetoggle" class="aptoggle${bluffPref ? ' on' : ''}" aria-pressed="${bluffPref}"
          title="ON: you always sit in the haste step, so your timing tells your opponent nothing. OFF: with nothing playable you are readied through it at once.">🎭 bluff haste: ${bluffPref ? 'on' : 'off'}</button>` : ''}
        <button data-btn="motiontoggle" class="aptoggle${motionOn() ? ' on' : ''}" aria-pressed="${motionOn()}"
          title="card-movement animations and targeting arrows">✨ motion: ${motionOn() ? 'on' : 'off'}</button>
        <button data-btn="soundtoggle" class="aptoggle${soundOn() ? ' on' : ''}" aria-pressed="${soundOn()}"
          title="notification sounds: phase and sub-step changes, priority, decisions, and a nudge if you haven't reacted in 15s">${soundOn() ? '🔊' : '🔇'} sound: ${soundOn() ? 'on' : 'off'}</button>
      </div>
    </div>
    ${NET && scnPop ? `<div class="scnpop tbpop">${scn.panelHtml(NET.room, true)}</div>` : ''}
  </div>`;
}

/** the room, said as one icon and its words: what kind of table this is.
 * The details (code, watchers, presence) are its info tip (toolTipHtml). */
function roomStatus(): { icon: string; label: string } {
  const room = NET!.room;
  if (replayActive()) return asQuestion() ? { icon: '❓', label: 'rules question' } : { icon: '▶', label: `replay ${room}` };
  if (NET!.spectating) return { icon: '👁', label: `spectating ${room}` };
  if (learn.currentSolo()) return { icon: '📘', label: 'Learn to Play' };
  const run = chrun.currentRun();
  if (run) return { icon: '🧩', label: run.def.title };
  return { icon: 'ⓘ', label: `room ${room}` };
}

/** the game's chips as one badge (the draft's elements; ⚙ a custom deal; 1×
 * a Single Card Duel), their words in its info tip — or nothing */
function toolGameHtml(): string {
  const s = h.state;
  const draft = s.mode === 'draft' && s.elements.length > 0;
  if (!draft && !s.draftDeal && !NET?.single) return '';
  return `<button class="tbgame" data-tip="game" data-btn="infotip" aria-label="this game's format">${
    draft ? `<span class="tbels">${s.elements.map(el => elIcon(el)).join('')}</span>` : ''}${
    s.draftDeal ? '<span class="tbglyph">⚙</span>' : ''}${NET?.single ? '<span class="tbglyph">1×</span>' : ''}</button>`;
}

/** the toolbar's clocks: theirs over yours, as the board stacks the seats,
 * the one that is running lit. Short, to fit the strip: m:ss, or 1h05 from
 * an hour up (`data-short` tells the 1s ticker). Display only, like the rail's. */
function toolClocksHtml(): string {
  if (!NET || !clockSnap) return '';
  const warnAt = clockWarnAt(clockSnap.start);
  const cell = (seat: Seat, who: string): string => {
    const ms = clockDisplayMs(seat);
    // BL-27: critical at clockWarnAt — the comprehensive rules quote this line
    // (annexd.clocks.banks.critical), so it keeps its words
    const cls = `clocktime ${who}${clockSnap!.running[seat] && ms > 0 ? ' run' : ''} `
      + `${ms > 0 && ms <= warnAt ? 'warn' : ''} ${ms <= 0 ? 'exp' : ''}`;
    return `<span class="${cls}" data-clkseat="${seat}" data-short="1">${fmtClockShort(ms)}</span>`;
  };
  return `<div class="tbclocks" data-tip="clocks" data-btn="infotip" aria-label="chess clocks">${
    cell(foe(), 'opp')}${cell(NET.seat, 'you')}</div>`;
}

/** an info tip of the toolbar's (ui/infotip.ts): the room, the game's
 * chips, the clocks — read at the moment it opens */
function toolTipHtml(kind: string): string | null {
  if (!NET) return null;
  const line = (t: string, cls = ''): string => `<div class="tipline${cls ? ` ${cls}` : ''}">${t}</div>`;
  if (kind === 'room') {
    const st = roomStatus();
    const on = NET.peers[foe()];
    return `<div class="tiphead">${st.icon} ${esc(st.label)}</div>${
      NET.spectating && !replayActive() ? line('you can see both hands', 'dim') : ''}${
      NET.watchers && !replayActive() && !NET.spectating ? line(`👁 ${NET.watchers} watching — they see both hands`) : ''}${
      liveSession && !NET.spectating ? line(on ? '● opponent connected' : '● opponent offline', on ? 'tipok' : 'tipwarn') : ''}${
      learn.currentSolo() || chrun.currentRun() ? line(`room ${esc(NET.room)}`, 'dim') : ''}`;
  }
  if (kind === 'game') {
    const s = h.state;
    return `${s.mode === 'draft' ? line(`live draft: ${s.elements.map(el => `${elIcon(el)} ${esc(el)}`).join(' · ')}`, 'wrap') : ''}${
      s.draftDeal ? line(`⚙ custom rules: ${esc(NET.custom?.summary.join(' · ') ?? `packs of ${s.draftDeal.packSize}`)}`, 'wrap') : ''}${
      NET.single ? line('1× Single Card Duel: thirty copies of one card each. Rates the cards, not you.', 'wrap') : ''}` || null;
  }
  if (kind === 'clocks') {
    if (!clockSnap) return null;
    const row = (seat: Seat, who: string): string =>
      `<tr${clockSnap!.running[seat] ? ' class="tiprun"' : ''}><th>${who}</th><td>${fmtClock(clockDisplayMs(seat))}</td></tr>`;
    return `<div class="tiphead">⏱ chess clocks</div><table class="tiptab"><tbody>${
      row(foe(), esc(h.state.players[foe()]!.name))}${row(NET.seat, NET.spectating ? esc(h.state.players[NET.seat]!.name) : 'you')}</tbody></table>`;
  }
  return null;
}

/** BOARD ROUND 8 — THE PHASE ICONS (owner, 2026-10-27: the phase bar "lives at
 * the top edge, far from the hand"). The turn's track as a strip of icons in
 * your info line, beside your resources: (Draft) · Plan · Haste · Battle
 * round 1 · Battle round 2 · Regroup · Deploy, the current one lit, the
 * battle's steps (attack · blocks · damage · after) as pips under its icon,
 * and the turn number as a small numeral. The caption (`phaseCaption`) says
 * it all in words — hover, or tap on touch (ui/infotip.ts) — so nothing here
 * is hover-only. The lit step also shows its name, and every step carries one
 * so ui/phaseslide.ts can measure both ends of the slide between two steps. */
function phaseIconsHtml(): string {
  const s = h.state;
  const planning = s.phase === 'planning';
  const drafting = planning && !!s.draftDone;
  const steps: { key: string; icon: string; label: string; word: string; cur: boolean; round?: 1 | 2 }[] = [
    ...(s.mode === 'draft' ? [{ key: 'draft', icon: 'draft.svg', label: 'Draft', word: 'Draft', cur: drafting }] : []),
    { key: 'plan', icon: 'planning.svg', label: 'Planning', word: 'Planning', cur: planning && !drafting && !s.hasteDone },
    { key: 'haste', icon: 'haste.webp', label: 'Haste', word: 'Haste', cur: planning && !!s.hasteDone },
    { key: 'battle1', icon: 'battle.webp', label: 'Battle, round 1', word: 'Battle', cur: s.phase === 'battle' && s.battleRound !== 2, round: 1 },
    { key: 'battle2', icon: 'battle.webp', label: 'Battle, round 2', word: 'Battle', cur: s.phase === 'battle' && s.battleRound === 2, round: 2 },
    { key: 'regroup', icon: 'regroup.svg', label: 'Regroup', word: 'Regroup', cur: s.phase === 'regroup' },
    { key: 'deploy', icon: 'deploy.svg', label: 'Deploy', word: 'Deploy', cur: s.phase === 'deploy' },
  ];
  const step = battleStepIndex();
  const pips = (round: 1 | 2, cur: boolean): string => `<span class="phpips">${[0, 1, 2, 3].map(i =>
    `<i class="${cur && i === step ? 'on' : cur && i < step ? 'done' : ''}"></i>`).join('')}</span>`;
  const caption = phaseCaption();
  return `<div class="phicons${gameIsOver() ? ' over' : ''}" data-tip="phase" data-btn="infotip" aria-label="${esc(caption)}">
      <span class="phturn">${s.turn}</span><span class="phcells"><i class="phbox"></i>${steps.map(st =>
        `<span class="phi ${st.key}${st.cur ? ' cur' : ''}"><span class="phic"><img src="${ICON_BASE}${st.icon}" alt="${st.label}">${
          st.round ? `<b class="phr">${st.round}</b>${pips(st.round, st.cur)}` : ''}</span><span class="phword" aria-hidden="true"><span>${st.word}</span></span></span>`).join('')}</span>
    </div>`;
}
/** the battle's step as one of four pips: attack (declaring and its window),
 * blocks (declaring and its window), damage, after combat; -1 outside a battle */
function battleStepIndex(): number {
  const b = h.state.battle;
  if (h.state.phase !== 'battle' || !b) return -1;
  if (b.damageStep === 'after' || b.step === 'afterWindow') return 3;
  if (b.damageStep || b.step === 'damageWindow') return 2;
  if (b.step === 'blocks' || b.step === 'blockWindow') return 1;
  return 0;
}
/** the phase icons' caption: where the turn is, in words — "Battle · round 1 ·
 * blocks · Turn 4" — and who has the initiative (the top bar's other line) */
function phaseCaption(): string {
  const s = h.state;
  const b = s.battle;
  const turn = `Turn ${s.turn}`;
  const init = NET && !NET.spectating && s.initiative === NET.seat ? 'you have the initiative'
    : `${s.players[s.initiative]!.name} has the initiative`;
  if (gameIsOver()) return `Game over · ${turn}`;   // #324: a time loss too
  if (s.phase === 'battle') {
    const STEP: Record<string, string> = {
      declare: 'choosing attackers', attackWindow: 'attack — responses', blocks: 'choosing blockers',
      blockWindow: 'blocks — responses', damageWindow: 'damage — responses', afterWindow: 'after combat',
    };
    const sub = b?.damageStep === 'after' ? 'after combat' : b?.damageStep ? 'damage' : STEP[b?.step ?? ''] ?? b?.step ?? '';
    return `Battle · round ${s.battleRound || b?.round || 1}${sub ? ` · ${sub}` : ''} · ${turn} · ${init}`;
  }
  const name = s.phase === 'planning'
    ? (s.draftDone ? 'Draft' : s.hasteDone ? 'Haste step' : 'Planning')
    : s.phase === 'regroup' ? 'Regroup' : s.phase === 'deploy' ? 'Deployment' : s.phase;
  return `${name} · ${turn} · ${init}`;
}


/** Share banner: shown while the opponent's seat is empty in network mode.
 * Never on a finished game — there is nothing left to invite anybody to, and
 * the post-game screen is what that room is for now. */
function shareBannerHtml(): string {
  if (!NET || NET.peers.length > 2 || NET.peers[other(NET.seat)]) return '';
  // CT-148/CR D7.5: paintLive() computes this from flushPace(), which is the
  // first line of the 'error' handler — so it runs on the CONNECTING screen
  // and in the waiting room, where NetBackend.state is still null. The throw
  // ate the refused-join message and left the player on "Connecting…".
  if (!h.state || h.state.phase === 'gameover' || postGame) return '';
  // CR D8.4: a scenario room with a scripted opponent has nobody to wait for, and
  // "waiting for your opponent" across the top of it is exactly the misreading
  // docs/14 §4 warns about — the owner goes looking for a second tab he does
  // not need. The runner strip says which of the two this room is; this banner
  // stays out of its way. A scenario that DOES need a live opponent keeps the
  // banner, because then the sentence is true.
  if (scn.needsSecondTab() === false) return '';
  const link = `${location.origin}/?ws=1&room=${encodeURIComponent(NET.room)}&seat=${other(NET.seat)}&mode=${h.state.mode}`;
  return shareBar('Waiting for your opponent — send them the room code', NET.room, link);
  // BL-29: the WATCH link is deliberately not here. This banner is the one you
  // send the person you are waiting for, and handing them a spectator link in
  // the same breath is how somebody ends up watching a game they meant to play
  // in. The watch link is `?ws=1&room=CODE&watch=1` and belongs wherever
  // spectating is offered on purpose.
}

// ── live draft (M4) ───────────────────────────────────────────────────

/** the seat whose draft step this client should render, or null.
 * Network mode: my seat while uncommitted. Hotseat: first uncommitted seat. */
function draftSeat(): Seat | null {
  const s = h.state;
  if (s.mode !== 'draft' || s.phase !== 'planning' || !s.draftDone) return null;
  // a spectator or a replay has no seat to answer for (it saw the dialog of
  // the seat it watches, over the replay's controls)
  if (NET) return NET.spectating || s.draftDone[NET.seat] ? null : NET.seat;
  const pending = s.draftDone.findIndex(d => !d);
  return pending === -1 ? null : (pending as Seat);
}

/** (re)build the tentative pack marks when the draft step (re)opens */
function ensureDraftUi(): void {
  const seat = draftSeat();
  if (seat === null) { ui.draftPack = null; return; }
  const key = `${h.state.turn}:${seat}`;
  if (ui.draftFor !== key || !ui.draftPack) {
    const H = h.state.players[seat]!.hand.length;
    ui.draftPack = h.state.packs[seat]!.map((_, i) => H + i);   // keep hand as-is
    ui.draftHand = h.state.players[seat]!.hand.map((_, i) => i);
    ui.draftFor = key;
  }
}

/** per-seat pack metadata the server adds to draft-mode views (additive —
 * absent on older servers, so consume defensively) */
interface PackInfo {
  packNumber?: number; originalSize?: number; remaining?: number;
  picksMade?: number; picksTotal?: number;
  after?: 'returns' | 'others' | 'recycled';
}

/**
 * What happens to the pack once you commit (server/view.ts PackInfo.after,
 * from engine.ts packCycle).
 *
 * The 'recycled' line is the fix for a banner that was actively lying: it used
 * to say "your opponent will see whatever you leave in it" on EVERY last look,
 * including the cycle's final one — where the leftovers go to the bottom of
 * the deck and nobody drafts them. That is the difference between a hate-draft
 * being worth a pick and being worth nothing (Bena, playtest 2026-08-20).
 */
const PACK_FATE: Record<string, { cls: string; text: string }> = {
  returns: { cls: 'back', text: 'Comes back to you' },
  others: { cls: 'last', text: 'Last look · your opponent drafts the rest' },
  recycled: { cls: 'final', text: 'Final look · the rest are recycled, unseen' },
};

/** "Pack 1 ●○○ Comes back to you" — which pack, how many looks at it, and
 * where the cards left in it go */
function packInfoHtml(): string {
  const pi = (h.state as GameState & { packInfo?: PackInfo }).packInfo;
  if (!pi || typeof pi !== 'object' || typeof pi.packNumber !== 'number') return '';
  const total = typeof pi.picksTotal === 'number' ? pi.picksTotal : 0;
  const made = typeof pi.picksMade === 'number' ? pi.picksMade : 0;
  const pips = total > 0 && total <= 8
    ? `<span class="dpips" title="look ${made + 1} of ${total} at this pack">${
      Array.from({ length: total }, (_, k) => `<i class="${k < made ? 'was' : k === made ? 'now' : ''}"></i>`).join('')}</span>`
    : '';
  const fate = pi.after === 'others' && tbl.isTableGame(h.state)
    ? { cls: 'last', text: 'Last look · the next players draft the rest' } : PACK_FATE[pi.after ?? ''];
  return `<span class="dpackno">Pack ${pi.packNumber}</span>${pips}${
    fate ? `<span class="dfate ${fate.cls}">${fate.text}</span>` : ''}`;
}

/** the hand row's order: the player's, with any card new to the row at its end */
function draftHandOrder(handIdx: number[]): number[] {
  const inHand = new Set(handIdx);
  const kept = ui.draftHand.filter(i => inHand.has(i));
  const seen = new Set(kept);
  return [...kept, ...handIdx.filter(i => !seen.has(i))];
}

/** a gentle fan: the slot's turn and drop, from its place in a row of n */
function fanStyle(k: number, n: number): string {
  if (n < 2) return '';
  const t = (k - (n - 1) / 2) / ((n - 1) / 2);   // -1 … 1
  const spread = Math.min(6, 1.5 + n * 0.45);
  return ` style="--fr:${(t * spread).toFixed(2)}deg;--fy:${(t * t * 7).toFixed(1)}px"`;
}

const emptyRow = (): string => `<span class="dempty">${clickOrTap()} or drag cards here</span>`;

/** the draft step's hand row becomes the hand's order on screen once the
 * merged hand arrives */
function keepDraftHandOrder(seat: Seat): void {
  if (seat !== ownHandSeat() || !ui.draftPack) return;
  const pile = [...h.state.players[seat]!.hand, ...h.state.packs[seat]!];
  const inPack = new Set(ui.draftPack);
  const want = draftHandOrder(pile.map((_, i) => i).filter(i => !inPack.has(i))).map(i => pile[i]!);
  shownOrder(seat);
  handOrder = { key: handOrder!.key, o: expectOrder(handOrder!.o, h.state.players[seat]!.hand, want) };
}

function draftPanelHtml(): string {
  const seat = draftSeat();
  if (seat === null || !ui.draftPack) return '';
  const s = h.state;
  const pile = [...s.players[seat]!.hand, ...s.packs[seat]!];
  const need = s.packs[seat]!.length;
  const inPack = new Set(ui.draftPack);
  const packIdx = ui.draftPack.slice();
  const handIdx = draftHandOrder(pile.map((_, i) => i).filter(i => !inPack.has(i)));
  ui.draftHand = handIdx;
  const slot = (i: number, style = ''): string => `<div class="dslot"${style}>${
    cardHtml(pile[i]!, { playable: true, data: `data-act="draftcard" data-i="${i}"` })}</div>`;
  const ok = packIdx.length === need;
  const fate = (h.state as GameState & { packInfo?: PackInfo }).packInfo?.after;
  const off = packIdx.length - need;
  const count = ok ? `<span class="dcount ok">${need}/${need}</span>`
    : `<span class="dcount bad">${packIdx.length}/${need} · ${off > 0 ? `${off} too many` : `${-off} short`}</span>`;
  return `<div class="draftpanel dstep">
    <div class="dtop">${packInfoHtml()}</div>
    <section class="dzone dpackzone">
      <div class="dlabel"><span>The pack</span><span class="dneed">leave ${need}</span>${count}</div>
      <div class="drow dpack zone draftleave" data-drow="pack">${packIdx.map(i => slot(i)).join('') || emptyRow()}</div>
    </section>
    <section class="dzone dhandzone">
      <div class="dlabel"><span>Your hand</span><span class="dneed">${handIdx.length}</span></div>
      <div class="drow dhand zone draftkeep" data-drow="hand">${handIdx.map((i, k) => slot(i, fanStyle(k, handIdx.length))).join('') || emptyRow()}</div>
    </section>
    <div class="dfoot">
      <button class="primary" data-btn="draftcommit" data-p="${seat}" ${ok ? '' : 'disabled'}>
        ${fate === 'recycled' ? 'End the pack' : 'Pass the pack'} <span class="kh">(enter)</span></button>
    </div>
  </div>`;
}

// ── constructed draw phase (draw 4, bottom 2) ─────────────────────────

/** the seat whose bottoming this client should render, or null.
 * Network mode: my seat while pending. Hotseat: first pending seat. */
function bottomSeat(): Seat | null {
  const s = h.state;
  if (s.mode !== 'constructed' || s.phase !== 'planning' || !s.bottomDone) return null;
  if (NET) return NET.spectating || s.bottomDone[NET.seat] ? null : NET.seat;   // as draftSeat
  const pending = s.bottomDone.findIndex(d => !d);
  return pending === -1 ? null : (pending as Seat);
}

/** (re)set the tentative picks when the draw phase (re)opens */
function ensureBottomUi(): void {
  const seat = bottomSeat();
  if (seat === null) { ui.bottomPick = []; ui.bottomFor = ''; return; }
  const key = `${h.state.turn}:${seat}`;
  if (ui.bottomFor !== key) { ui.bottomPick = []; ui.bottomFor = key; }
}

/**
 * BL-32 / playtest report #113 — *"when drafting or choosing which 2 (in
 * contructed) to put on the bottom, make the 'hand' along the bottom of the
 * screen slide down to not show. Since you can see your hand in the
 * draft/recycle area, it's just duplicated and moving it off screen would let
 * you more easily survey the battlefield at the same time"*.
 *
 * The duplication is real and was measured: a draft state renders 16
 * `draftcard` scans and the SAME 12 hand cards again in `.handdock`.
 *
 * ⚠ TUCKED, NOT UNMOUNTED, AND THIS IS THE WHOLE TRAP. `data-animzone="hand:N"`
 * exists ONLY on the dock in net mode (the region panel omits its own hand for
 * `botSeat`), and `ui/anim.ts` drops any flight whose endpoint measures zero
 * (`real()` wants width AND height > 0). So removing the dock from the DOM —
 * or collapsing it to nothing — silently kills every card flight into and out
 * of your hand. The CSS clips it to a strip that still has a real box, and
 * `:hover` gives it back. That also means no JS state to lose: `$app.innerHTML`
 * is replaced wholesale on every paint, so a toggle would not survive one and a
 * transition could never run.
 */
/*
 * THE DRAFT AND THE DRAW AS A DIALOG (owner, 2026-09-27: "The draft/draw &
 * discard step should be its own modal that can be hidden to look at board.
 * Trying to keep it in the board screen scrunches things way too much").
 *
 * Both panels used to sit at the top of the table column, and on a tablet the
 * board under them was squeezed past working. They are one dialog now, over
 * the board, with a way OUT that is not an answer: "look at the board" hides
 * it (so does Escape, or a tap on the dim outside it — closeTopOverlay), and
 * the action bar carries the way back in. Nothing is decided by hiding it; the
 * step is still open and the picks are kept (ui.draftPack / ui.bottomPick).
 */
/** the ride-along dialog's view: the tokens the declaration would accept
 * (ui/battle.ts mirrors doDeclareAttack and doDeclareBlocks), each marked
 * picked or not, read off the list the board's own token clicks toggle */
function rideView(): rp.RideView | null {
  const s = h.state;
  if (ui.confirmRide === null || !s.battle) return null;
  const counter = s.battle.step === 'blocks';
  const ids = counter ? sendableTokens(s, ui.confirmRide) : ridableTokens(s, ui.confirmRide);
  const list = counter ? ui.send : ui.spellTokens;
  const tokens = ids.map(id => s.entities[id]).filter((t): t is Entity => !!t)
    .map(t => ({ id: t.id, card: t.card, x: t.x, on: list.includes(t.id) }));
  return {
    who: s.players[ui.confirmRide]!.name, side: counter ? 'counter' : 'attack', tokens,
    picked: counter ? splitCounterattack(s, ui.send).spellTokens.length : ui.spellTokens.length,
  };
}
/** the action bar while the ride-along dialog is up: what is being asked, and no
 * buttons — the answers are in the dialog, so Enter finds only its confirm */
function rideBarHtml(seat: Seat, err: string): string {
  return `<div class="promptbar pending"><span class="who">${esc(h.state.players[seat]!.name)}:</span>
    choose the spell tokens to bring into the battle${err}</div>`;
}
/** the dialog was put away to look at the board, this step */
let pickHidden = false;
/** whose pick is open (the draft step, or the constructed bottom-2) */
function pickSeat(): Seat | null { return draftSeat() ?? bottomSeat(); }
/** is the pick dialog up? */
function pickOpen(): boolean {
  // the S hotkey asks this before any game is dealt (home page, lobby)
  if (!h?.state) return false;
  if (pickSeat() === null) { pickHidden = false; return false; }
  return !pickHidden && !!(draftSeat() !== null ? ui.draftPack : true);
}
function pickModalHtml(): string {
  return `<div class="overlay pickover"><div class="overlaybox pickbox" role="dialog" aria-label="Draft pick">
    <div class="pickbar"><button data-btn="pickhide" title="hide this and look at the table (Esc) — your picks are kept">▁ look at the board</button></div>
    ${draftPanelHtml()}${bottomPanelHtml()}</div></div>`;
}
/** the way back into a hidden pick, in the action bar */
function pickShowHtml(): string {
  if (!pickHidden || pickSeat() === null) return '';
  const draft = draftSeat() !== null;
  const n = draft ? 0 : q().bottomRequired(bottomSeat()!);
  return `<div class="promptbar pending"><span class="who">${draft ? 'Draft step' : 'Draw phase'}</span>
    ${draft ? 'your pick is waiting' : `${n === 1 ? 'a card' : n === 2 ? 'two cards' : `${n} cards`} to put on the bottom`}
    <button class="primary" data-btn="pickshow">↑ back to ${draft ? 'the draft' : 'your draw'}</button></div>`;
}

/* The Wake the Dead / Tides of the Cosmos picker (owner, 2026-09-28) is its
 * own dialog in ui/pickset.ts: both bins side by side, a running mana count,
 * and the engine's two questions answered in a row. Only the hooks are here. */
/** this seat's own open "choose up to two" question, if that is what is open */
function pickSetDec(): Decision | null {
  const d = h.state.decision;
  return d && NET && (NET.both || d.seat === NET.seat) && (ps.pickSetView(d) || ps.pilesView(d)) ? d : null;
}
/** is the picker up? */
function pickSetOpen(): boolean { return ps.pickSetUp(pickSetDec()); }
/** its buttons: tick a card, hide, show, confirm (which sends the first answer) */
function psButton(btn: HTMLElement): void {
  const dec = pickSetDec();
  const i = ps.pickSetButton(dec, btn.dataset['btn'] ?? '', Number(btn.dataset['i']), h.state.actionCount);
  if (i !== null && dec) act({ type: 'decide', seat: dec.seat, choice: i });
}
/** once per received state: the second answer, found by value in its question */
function maybePickSetChain(): void {
  const dec = pickSetDec();
  const r = ps.pickSetFollowUp(dec, h.state.actionCount);
  if (r === 'reopen') setTimeout(render, 0);
  else if (r !== null && dec) act({ type: 'decide', seat: dec.seat, choice: r });
}

function handDockTucked(): boolean {
  return draftSeat() !== null || bottomSeat() !== null || buildTucksHand();
}

/**
 * A TABLET ON ITS SIDE (2026-09-27): an iPad in landscape is ~700px tall once
 * the browser's bars are off it, and a block build — the attacker's card over
 * a front and a back slot — did not fit above a full hand dock: the back slot
 * was cut off. Nothing in the hand can be played while you build a formation
 * (the declaration is not a priority window), so on a short TOUCH screen the
 * dock tucks for the build exactly as it does for the draft, and a tap on its
 * label still opens it. A desktop keeps its dock: the owner tuned that frame
 * on a 768px laptop, and a mouse has the hover to peek with.
 */
/** spec 27: a table battle is being fought that this seat has no part in */
function notInBattle(): boolean {
  const s = h.state, b = s.phase === 'battle' ? s.battle : null;
  return !!NET && !!b?.attackers && tbl.isTableGame(s) && b.defender !== NET.seat && !b.attackers.includes(NET.seat);
}

function buildTucksHand(): boolean {
  if (typeof innerHeight !== 'number' || !NET) return false;
  const s = h.state, b = s.phase === 'battle' ? s.battle : null;
  if (!b || s.decision) return false;
  // spec 27: at a table, a battle you are not in gives you nothing to play (priority goes only to
  // the players present, CR 903.6), so on a short screen the dock makes way for the fight
  if (innerHeight < 900 && notInBattle()) return true;
  if (!touchSeen() || innerHeight >= 820) return false;
  return declaringNow(NET.seat) || (b.step === 'blocks' && b.defender === NET.seat);
}

function bottomPanelHtml(): string {
  const seat = bottomSeat();
  if (seat === null) return '';
  const s = h.state;
  const hand = s.players[seat]!.hand;
  const need = q().bottomRequired(seat);
  const owed = s.bottomOwed?.[seat];
  const drew = owed === undefined ? 4 : owed + (s.lesson?.cardStepKeep ?? 0);
  const picked = ui.bottomPick.filter(i => i < hand.length);
  const keep = hand.map((_, i) => i).filter(i => !picked.includes(i));
  const ok = picked.length === need;
  const row = (indices: number[]): string => indices.map(i =>
    cardHtml(hand[i]!, { playable: true, data: `data-act="bottomcard" data-i="${i}"` })).join('');
  return `<div class="draftpanel bottompanel">
    <div class="drafthead"><span class="who">${esc(s.players[seat]!.name)} — draw phase</span>
      You drew ${drew}. ${clickOrTap('Click')} ${need === 1 ? 'the card' : `${need} cards`} to put on the bottom of your deck, then confirm.
      <button class="primary" data-btn="bottomcommit" data-p="${seat}" ${ok ? '' : 'disabled'}>
        Put ${picked.length}/${need} on the bottom <span class="kh">(enter)</span></button></div>
    <div class="zonelabel">Keeping (${keep.length})</div>
    <div class="zone draftkeep">${row(keep)}</div>
    <div class="zonelabel">To the bottom of your deck, in this order (${picked.length}/${need})</div>
    <div class="zone draftleave">${row(picked) || `<span class="binempty">${clickOrTap()} cards above</span>`}</div>
  </div>`;
}

/** One-liner from playtest: a round-2 counterattack whose sent pool is exactly
 * one unit (but spell tokens could ride, so the engine deliberately does NOT
 * auto-declare) starts with that unit prefilled — the player just confirms. */
function ensureCounterPrefill(): void {
  const s = h.state, b = s.battle;
  if (s.phase !== 'battle' || !b || b.step !== 'declare' || b.round !== 2 || !b.attackerPool) return;
  if (!bothSeats() && b.attacker !== NET!.seat) return;
  const key = `${s.turn}:r2:${b.attacker}`;
  if (ui.prefillFor === key) return;   // once per counterattack — removals stick
  ui.prefillFor = key;
  if (ui.columns.some(c => c.length)) return;
  const eligible = q().unitsOf(b.attacker, b.region).filter(u => b.attackerPool!.includes(u.id));
  if (eligible.length === 1) ui.columns = [[eligible[0]!.id]];
}

/**
 * CR 602.5, 603.5a: keep the in-progress block preview pointing at the attackers the
 * player actually pointed at.
 *
 * `ui.columns` is keyed by ATTACK column index while blocking, and CR 602.5 leaves
 * those indices moving for exactly as long as the block step lasts: the last
 * unit in a column dies, the line closes ranks, and every key from the hole
 * rightwards means a different column than it did a moment ago. CR 603.5a's
 * left-insert does the same in the other direction. `doDeclareBlocks` rejects
 * a key naming no column, so the engine is safe — but from the table a
 * rejected declaration is indistinguishable from the client eating your work.
 *
 * ui/formation.ts owns the arithmetic (and the reasoning); this only spots the
 * change, applies it, and says so when a column the player was answering is
 * gone. The snapshot is dropped outside the step, so re-entering the block
 * step always starts from a fresh baseline.
 */
function ensureBlockKeys(): void {
  const b = h.state.battle;
  const mine = !!b && b.step === 'blocks' && (!NET || b.defender === NET.seat);
  // [77] the declaration LANDED (the step moved on, or the battle did): only
  // now is it safe to drop the plan that produced it. Sending is not landing —
  // over a socket the refusal arrives after the send, and dropping the plan
  // there is the whole of the report.
  if (ui.blockSent && !mine) {
    ui.blockSent = false;
    ui.columns = []; ui.blockLeft = 0; ui.backOnly = []; ui.send = []; ui.spellTokens = []; ui.rideAnswered = false;
    ui.counterAnswered = false;
  }
  // CR 606.4: left side-blocks mean nothing outside the block step, and an
  // attack build has no negative keys — whatever is left of one goes
  if (!mine && ui.blockLeft) { ui.columns = ui.columns.slice(ui.blockLeft); ui.blockLeft = 0; }
  if (!mine) { ui.blockRefusal = null; ui.blockLine = null; return; }
  if (!b) { ui.blockLine = null; return; }
  const was = ui.blockLine;
  ui.blockLine = b.columns.map(col => [...col]);
  if (!was) return;                       // first paint of this block step
  // CR 606.4a: a LEFT side-block keeps its key — its distance from column 1 —
  // whatever the line does, so only the part from column 1 on is re-keyed
  const r = rekeyBuild(was, ui.blockLine, ui.columns.slice(ui.blockLeft));
  if (!r.changed) return;
  ui.columns = [...Array.from({ length: ui.blockLeft }, (_, i) => ui.columns[i] ?? []), ...r.columns];
  ui.backOnly = pruneBackOnly(ui.columns, ui.backOnly);
  if (r.dropped.length) {
    const n = r.dropped.length;
    noteBar(`the line closed ranks — the column you were blocking is gone, so ${n === 1 ? 'your blocker is' : `your ${n} blockers are`} free to place again`, { log: true });
    playCue('error');
  }
}

/** Scrollers whose position must survive a repaint. `.main` is the board
 * itself — the one the playtest report was about. */
// '#rules-list' is the rules/tutorial dialog's own scroller: a push mid-read
// used to throw it back to the top (owner, 2026-09-05)
// the rules reader's panes too: the reference's list, the CR's contents and text
const SCROLLERS = ['.main', '#rules-list', '#cr-nav', '#cr-text'] as const;


/** Paint the whole UI. Returns false when it painted something that is NOT a
 * board (connecting / lobby) — the motion layer uses that to drop its
 * baseline instead of animating the first real board out of nowhere. */
function renderNow(): boolean {
  /* THE HIDE IS NOT UNCONDITIONAL AND NOT FIRST ANY MORE. It used to be
   * both, on the reasoning that "a long-hover box left floating over the board
   * would be describing a card that has moved or died". That reasoning is
   * right about the cards that HAVE moved or died and wrong about every other
   * paint, and every other paint is nearly all of them — see
   * keepHoverThroughPaint(), which asks the question rather than assuming the
   * answer, AFTER the new board exists to be asked about.
   * These three screens are not boards at all, so there is nothing to keep. */
  if (NET?.dead) { hideHoverTip(); return false; }          // kicked: the notice owns the page
  if (NET && !NET.joined) { hideHoverTip(); renderConnecting(); return false; }
  if (NET?.waiting) { hideHoverTip(); renderWaiting(); return false; }   // constructed lobby
  $app.classList.toggle('netmode', !!NET);   // net mode: the hand docks under the table
  $app.classList.add('board');   // full-height board layout (style.css §board)
  $app.classList.add('v2');   // the regions board (style.css §lboard)
  ensureDraftUi();
  ensureBottomUi();
  $app.classList.toggle('pickup', pickOpen());   // CT-369: the rail stands over the pick's dim
  dropLandedAttack();   // CT-554: before the prefill and the block step read ui.columns
  ensureCounterPrefill();
  ensureBlockKeys();
  modHostCache = moddingHosts();   // #4: legal hosts for a mod-in-progress glow
  refreshActCache();               // UZRG: units with a legal activated ability
  refreshPlaceWarnings();          // BL-50: the (!) on a card Confirm would refuse
  noteCardsSeen();                 // UFAB: the log links only cards in the game
  lifeHeldNow = h.state?.winner != null ? new Map() : heldLife(flashQueue, Date.now());   // #203
  // CT-124: the log itself is built by logPanelHtml(), and only when the modal
  // that now holds it is open. Nothing here computes it any more.
  // in network mode keep MY seat at the bottom (opponent on top)
  const tableGame = tbl.isTableGame(h.state);
  const topSeat: Seat = tableGame ? tbl.tableFocus(h.state, NET ? NET.seat : 0) : NET ? other(NET.seat) : 1;
  const botSeat: Seat = NET ? NET.seat : 0;
  const declaring = tableGame && tbl.intentsOpen(h.state, botSeat);
  // BL-29/BL-38: never to somebody with no seat. A spectator and a replay
  // can click nothing in the game, and an undo button is the one
  // control on this rail that would have tried to change the game.
  const canUndo = undoAvailable(h.state, NET);   // ui/undo.ts — also what skips "Yes, activate"
  gcStaleUi();
  const autoPref = localStorage.getItem('algoAutopass') === '1';
  const bluffPref = bluffHasteOn();   // CR D2.5b
  const fullPref = fullControlOn();   // BL-18 — the master switch over both
  // [59] BEFORE the markup: whether this client is about to pass this window
  // by itself decides what the prompt bar may claim. The send happens after
  // the paint (runAutoPass, at the bottom) — this only decides and disarms.
  autoPassing = planAutoPass();
  const snap = snapshotViewport();
  const hoverWas = hoverRect();   // before the node it names is detached
  $app.innerHTML = `
    <div class="main">
      <!-- playtest: the turn/phase strip is sticky at the top. The "what to do
           next" bar was its lower half until 2026-09-05; it is .actionbar
           now, pinned at the bottom of the column (see below). -->
      <div class="stickytop">
        ${chrun.currentRun() ? chrun.meterHtml(chrun.currentRun()!) : ''}
        <div class="liveslot" id="shareslot"></div>
      </div>
      ${tableGame ? battleBarHtml(h.state, NET?.seat ?? null) : ''}
      ${tableGame ? tbl.seatStripHtml(h.state, botSeat, topSeat, NET?.peers ?? [], tbl.onScreen(h.state, botSeat, topSeat, declaring)) : ''}
      ${declaring ? tbl.intentsBoardHtml(h.state, botSeat, u => unitHtml(u, { inert: true }), NET?.peers ?? [])
    : lboardHtml(topSeat, botSeat, tableGame ? tbl.opponentsInOrder(h.state, botSeat) : [])}
      ${tableGame && NET && tbl.resultsOpen(h.state) ? tbl.resultsHtml(h.state, NET.seat, tableAgainRoom,
        acct.currentUser() && !NET.spectating && !replayActive() ? pg.replayLink(NET.room) : null) : ''}
    </div>
    <!-- iPad, 2026-09-05: the "what to do next" bar — Pass, Confirm, every
         decision — sits at the BOTTOM of the table's column, its own grid row
         between the board and the docked hand, where a thumb reaches it. It
         was the lower half of .stickytop; it still never scrolls away. -->
    <div class="actionbar">
      ${pickShowHtml()}
      ${tokenLossBarHtml()}
      ${promptWithNotice()}
    </div>
    ${toolbarHtml({ canUndo, autoPref, bluffPref, fullPref })}
    ${NET ? `<div class="handdock${handDockTucked() ? ' tucked' : ''}"><div class="zonelabel">${handLabel('Your hand', h.state.players[botSeat]!.hand.length)}${handDockTucked() ? ` — tucked away ${notInBattle() ? 'during a battle you are not in' : 'while you choose'}; <span class="mouseonly">hover</span><span class="touchonly">tap here</span> to look` : ''}</div>
      <div class="zone" data-animzone="hand:${botSeat}">${handZoneHtml(botSeat)}</div></div>` : ''}
    ${lringHtml(botSeat)}
    ${stackBoardHtml()}
    ${castingHtml()}
    ${pickOpen() ? pickModalHtml() : ''}
    ${pickSetOpen() ? ps.pickSetHtml(pickSetDec(), cardHtml, iconizeText) : ''}
    ${ui.confirmRide !== null ? rp.ridePickerHtml(rideView(), cardHtml) : ''}
    ${erasedDialogHtml()}
    ${concedeHtml()}
    ${menuHtml()}
    ${binDialogHtml()}
    ${cacheDialogHtml()}
    ${helpOpen ? helpOverlayHtml() : ''}
    ${logOpen ? logOverlayHtml() : ''}
    ${inspectorHtml()}
    ${judgeOpen ? judgeOverlayHtml() : ''}
    ${pendingTrio ? `<div class="overlay trioover">${revealHtml(pendingTrio)}</div>` : ''}
    ${postGame && !postGameHidden ? postGameHtml(postGameView(postGame)) : ''}
    ${glimpseNoticeHtml()}
`;
  restoreViewport(snap);
  noteBattle(h.state, NET?.seat ?? null);
  // [142]: …and the hover, which is the other thing every paint used to
  // throw away. After restoreViewport, because "did the card move?" is a
  // question about the board in its final position.
  keepHoverThroughPaint(hoverWas);
  // CR D5.5a: the paint just destroyed every live slot along with the rest of the
  // board, so fill them again before anything else looks at the page. Same
  // markup, one writer — see paintLive().
  paintLive();
  runAutoPass(autoPassing);   // [59] the send, now that the truth is on screen
  maybeCancelChain();
  maybeCostRamp();            // CR D7.2b: the next point of a committed X ramp
  maybePickSetChain();        // the picker's second answer (ui/pickset.ts)
  publishBuilding();
  rewireInputs(snap);
  crAfterPaint(document);   // a move in the comprehensive rules: after the scrolls went back
  return true;
}

/** Game-state policy that renderNow applies before it paints: every confirm
 * bar asks a question about the state it was raised on, and the answer stops
 * meaning anything the moment that state moves on underneath it (an undo, a
 * resync, the opponent acting, the thing asked about becoming illegal). So
 * the arm is dropped here, on the way into the paint, rather than painted
 * over a question that is no longer being asked. */
function gcStaleUi(): void {
  // stale confirm — the bar asks about a pass that would end the battle with
  // tokens still castable, so it goes the moment either half stops being true
  // ([66]: the window moved on, or the tokens did)
  // CR D2.8/BL-30: the question belongs to ONE option of ONE decision. A new
  // decision, or the same decision without that option, and it is stale — a
  // confirm bar over a question that has moved would send an index into a
  // menu it was never about.
  if (ui.confirmTarget !== null && !h.state.decision?.options[ui.confirmTarget]?.confirm) {
    ui.confirmTarget = null;
  }
  // CT-304: a trigger order belongs to ONE ordering question. Any other open
  // question (or none) and the picks are stale: carried forward, they would
  // hide a card on the next ordering question and go out first in its answer
  // without the player ever choosing them there.
  if (ui.orderFor !== -1 || ui.orderPicked.length) {
    const od = h.state.decision;
    if (!od || od.kind !== 'orderTriggers' || od.id !== ui.orderFor) clearOrderPicks();
  }
  if (ui.confirmPass !== null && (h.state.priority === null
    || !passEndsBattlePhase(h.state, h.state.priority)
    || castableTokenCount(h.state.priority) === 0)) ui.confirmPass = null;
  // CR D7.4a/CT-134: the token-loss notice is not a question and cannot go stale
  // the way a confirm does — the tokens are gone and stay gone. What it CAN
  // become is old news, and the moment it does is the next battle: that is the
  // next chance to have tokens, so a notice about the last one has stopped
  // being about anything the player can act on. (Regroup runs at the END of
  // battle, so the phase the notice is raised in is never 'battle' itself.)
  if (tokenLossUp && h.state.phase === 'battle') tokenLossUp = null;
  // the two playtest confirms go stale the same way — the phase moved on, the
  // cache emptied, or the ability stopped being legal while the bar was up
  if (ui.confirmDeploy !== null
    && (h.state.phase !== 'deploy' || !deployNeedsConfirm(ui.confirmDeploy))) {
    ui.confirmDeploy = null;
  }
  if (ui.confirmHaste !== null && (h.state.phase !== 'planning' || !h.state.hasteDone
    || h.state.hasteDone[ui.confirmHaste] || !idleWithPlays(ui.confirmHaste))) {
    ui.confirmHaste = null;
  }
  if (ui.tapGo && !tapGoLive(ui.tapGo, legalFor(ui.tapGo.action.seat))) ui.tapGo = null;
  if (ui.confirmAct && !legalFor(ui.confirmAct.seat).some(a => a.type === 'activateAbility'
    && a.entityId === ui.confirmAct!.entityId && a.abilityIndex === ui.confirmAct!.abilityIndex)) {
    ui.confirmAct = null;
  }
  // [69] and the ride-along question: it belongs to ONE attack declaration, so
  // it goes the moment that declare step does (an undo, a resync, the attack
  // landing) — and `rideAnswered` goes with it, or the next attack would
  // inherit an answer given about a formation that no longer exists.
  // …and CR 610.3 gives the block step the same dialogue, so both steps keep it.
  if (h.state.battle?.step !== 'declare' && h.state.battle?.step !== 'blocks') {
    ui.confirmRide = null; ui.rideAnswered = false;
  }
  // #281/#292: the counterattack question belongs to one block step the same way
  if (h.state.battle?.step !== 'blocks') { ui.confirmCounter = null; ui.counterAnswered = false; }
}

/** What a repaint would otherwise destroy: the scroll position of each
 * SCROLLERS panel, and which of the two typing boxes (if either) owned focus
 * and where its caret sat. Read before `$app.innerHTML` is replaced, put back
 * by restoreViewport / rewireInputs after. */
type ViewportSnap = {
  scroll: (readonly [string, number])[];
  /** caretIn() — pages/caret.ts, shared with the home screen */
  keepFocus: CaretSnap;
  hadJudge: boolean;
  /** #124: the oversized-menu search box was already on screen last paint */
  hadDecSearch: boolean;
};

function snapshotViewport(): ViewportSnap {
  // playtest DEYK: "it constantly resets the scroll height, which means you
  // have to scroll down to see your units every time you click something".
  // The client repaints by replacing $app.innerHTML, which throws away the
  // scroll position of every scroller in it — and mid-battle the board is
  // taller than the window, so every click threw you back to the top. The
  // positions are read BEFORE the swap and put back after; the game log is
  // deliberately not in the list, because it always wants to be at the bottom.
  const scroll = SCROLLERS.map(sel =>
    [sel, document.querySelector(sel)?.scrollTop ?? 0] as const);
  // same discipline for the text inputs a server push can repaint mid-word:
  // remember which one (if any) owned focus and where the caret sat, so the
  // rebuilt input neither steals focus nor teleports the caret. CR D7.2a's typed box is the
  // third — a numeric answer is typed, and an opponent's action landing while
  // you type must not eat the digits or the caret.
  const keepFocus = caretIn(['judge-q', 'num-entry', 'dec-search', 'rules-q']);
  const hadJudge = !!document.getElementById('judge-q');
  const hadDecSearch = !!document.getElementById('dec-search');
  return { scroll, keepFocus, hadJudge, hadDecSearch };
}

/** After the paint: the focus viewer, the scroll positions, the log tail and
 * the two floating panels (stack window, context menu) — everything that has
 * to be right before the player can look at the new board. */
function restoreViewport(snap: ViewportSnap): void {
  // the rail was rebuilt with it: put the focused card back, re-derived from
  // the state that just landed, BEFORE the scroll positions go back on — the
  // panel has to have its content again for its scrollTop to mean anything
  for (const [sel, top] of snap.scroll) {
    if (!top) continue;
    const el = document.querySelector(sel);
    // clamped by the browser if the new content is shorter — a board that
    // shrank scrolls to its new bottom rather than to nowhere
    if (el) el.scrollTop = top;
  }
  // CT-124: `document.getElementById('log')!` was UNGUARDED here, on every
  // paint. It never threw only because the panel was unconditionally on the
  // board — and `test/ui-driver.ts` could not have caught it either, because
  // its element stub returned an object for every id not on its ABSENT list
  // and `'log'` was not on it. The log is now a modal, so the node is absent
  // on most paints; guard it the way `pinFocus` already guards `#preview`.
  const log = document.getElementById('log');
  if (log) log.scrollTop = log.scrollHeight;
  relayout();
  // round 4: a menu opened on the zoomed card holds the zoom until it closes
  zoomHold(!!ui.menu);
  zoomAfterPaint();
  resSumAfterPaint(resSumFor);
  tipAfterPaint(tipFor);
  if (tableWatcher) {
    tableWatcher.disconnect();
    const main = document.querySelector('.main');
    if (main) tableWatcher.observe(main);
  }
  clampMenu();
}

/** After the paint and the auto-actions: the two typing boxes are fresh DOM
 * nodes again, so their drafts, their listeners and (for the one that had it)
 * their focus and caret all have to be put back by hand. */
function rewireInputs(snap: ViewportSnap): void {
  const { keepFocus, hadJudge } = snap;
  // judge input: submit on Enter, survive re-renders mid-typing. Focus goes
  // back only to the box that HAD it (with its caret where it was) — or to a
  // freshly opened box, caret at the end of any prefill.
  // the rules search box: its text is state in ui/rules.ts and comes back with
  // the paint; only the focus and the caret have to be put back
  const rq = document.getElementById('rules-q') as HTMLInputElement | null;
  if (rq && keepFocus?.id === 'rules-q') { rq.focus(); rq.setSelectionRange(keepFocus.start, keepFocus.end); }
  const jq = document.getElementById('judge-q') as HTMLInputElement | null;
  if (jq) {
    if (judgeDraft) jq.value = judgeDraft;
    if (keepFocus?.id === 'judge-q') { jq.focus(); jq.setSelectionRange(keepFocus.start, keepFocus.end); }
    else if (!hadJudge) { jq.focus(); jq.setSelectionRange(jq.value.length, jq.value.length); }
    jq.addEventListener('input', () => { judgeDraft = jq.value; });
    jq.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') {
        judgeDraft = '';
        (document.querySelector('[data-btn="judgeask"]') as HTMLElement | null)?.click();
      }
    });
  }
  // the runner strip's optional note/ruling/clause boxes, for the same
  // reason — the moment a note is lost to a repaint the owner stops writing
  // notes, and an optional field nobody fills in is a field that is not there.
  scn.rewire();
  // CR D7.2a: the numeric-entry box is a typing box too, and it is fresh DOM after
  // every paint. Its draft lives in `ui.numberCount` so a re-render (an
  // opponent's action, a log line) cannot swallow half-typed digits, and Enter
  // confirms — the box is the affordance that makes an unbounded range
  // reachable, so it has to behave like one.
  const ne = document.getElementById('num-entry') as HTMLInputElement | null;
  if (ne) {
    if (keepFocus?.id === 'num-entry') { ne.focus(); ne.setSelectionRange(keepFocus.start, keepFocus.end); }
    ne.addEventListener('input', () => {
      const n = Number(ne.value);
      if (ne.value.trim() !== '' && Number.isFinite(n)) ui.numberCount = Math.floor(n);
    });
    ne.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') (document.querySelector('[data-btn="numtake"]') as HTMLElement | null)?.click();
    });
  }
  // #124: the oversized card menu's search box. Same three obligations as the
  // boxes above — keep the draft, keep the caret, and take focus when the box
  // is NEW (the menu has just appeared and the player is about to type into
  // it) but never when it is merely being repainted under their hands.
  const ds = document.getElementById('dec-search') as HTMLInputElement | null;
  if (ds) {
    if (keepFocus?.id === 'dec-search') { ds.focus(); ds.setSelectionRange(keepFocus.start, keepFocus.end); }
    else if (!snap.hadDecSearch) { ds.focus(); ds.setSelectionRange(ds.value.length, ds.value.length); }
    ds.addEventListener('input', () => { ui.decSearch = ds.value; render(); });
  }
}

// ── the motion pass (ui/motion.ts + ui/anim.ts) ───────────────────────
//
// The client re-renders EVERYTHING after every action, so no DOM node lives
// long enough to be animated. Instead: measure the old board, take a census of
// the old state, paint, then diff the two censuses and fly ghost cards along
// the routes the diff found. The board underneath is final and clickable the
// whole time — motion explains what happened, it never gates anything.

/** the census the board on screen was painted from; null = no baseline yet
 * (fresh join, home screen), which suppresses one round of animation */
let lastCensus: Census | null = null;
/** re-entrancy guard: renderChipOff() can re-render from inside a render */
let painting = false;

/** drop the motion baseline — nothing on screen is a "before" any more */
function motionReset(): void { lastCensus = null; clearArrows(); }

// ── the sound pass (ui/sfx.ts + ui/audio.ts) ──────────────────────────
//
// Same shape as the motion pass, and for the same reason: the phase that just
// changed is only visible as a DIFF between the state the board was painted
// from and the new one. At most one cue per render (ui/sfx.ts CUE_ORDER).

/** the snapshot the board on screen was painted from; null = no baseline,
 * which makes the next render silent */
let lastSfx: SfxSnap | null = null;

/** Drop the sound baseline. Called wherever motionReset() is, and for the
 * same reason: a state that arrives WHOLESALE — a fresh join, a reconnect
 * resync, an undo's full-log replay, a return to the home screen — is not a
 * change anybody just made, and must not fire cues for a phase that turned
 * ten minutes ago. */
function sfxReset(): void { lastSfx = null; disarmIdle(); }

function soundPass(): void {
  const s = h.state;
  // whose ears these are. Network mode: my seat, and legalFor() already knows
  // to use the legal actions the server pushed me. Hotseat: there is no
  // "opponent", so the listener is simply whoever the game is waiting on.
  const seat: Seat = NET ? NET.seat : (s.decision?.seat ?? s.priority ?? 0);
  const snap = sfxSnap(s, seat, legalFor(seat).length > 0);
  // report #203: the life the board SHOWS — a total a stack beat is still
  // holding back moves (and flashes, and is heard) when the beat ends
  snap.life = shownLife(snap.life, lifeHeldNow);
  const before = lastSfx;
  const cue = diffSfx(before, snap);
  lastSfx = snap;
  if (cue) playCue(cue);
  // …and the same moment for a player looking at another tab (ui/tabalert.ts)
  if (NET && (cue === 'decision' || cue === 'priority')) alertTab('Your move');
  else if (NET && cue === 'gameover') alertTab('Game over');
  // The idle thump catches "you looked away and missed your turn", so it only
  // makes sense where somebody could be missing. On a screen driving both
  // seats a nudge every 15s would be hurrying you along, not catching you out.
  if (NET && armsIdle(before, snap)) armIdle();
  // …and it can also stop being owed without this player acting at all: the
  // opponent's move mooted it, or the game ended. A countdown with nothing
  // left to owe must not fire.
  else if (!snap.mine || snap.over) disarmIdle();

  // ── the life meter, on its own channel (ui/sfx.ts lifeChanges) ───────
  //
  // Not part of the one-cue contest above: a life change practically never
  // arrives alone — damage lands as the damage sub-step turns — so a life cue
  // that had to win a precedence contest would lose it to 'subphase' every
  // time. Every change flashes; at most one of them is heard.
  const moved = lifeChanges(before, snap);
  for (const ch of moved) flashLife(ch.seat, ch.delta);
  // `seat` is already the listener: my own seat, or whoever the game is waiting
  // on when the screen drives both. Both are exactly what audibleLife wants.
  const mine = audibleLife(moved, seat, !!NET);
  if (mine) playCue(mine.delta > 0 ? 'lifeup' : 'lifedown');
}

/**
 * The census, plus the items having their beat on the visual stack.
 *
 * A flashed item is not in GameState anywhere — it already resolved — so
 * ui/motion.ts cannot see it. Splicing it in here is what makes the card
 * visibly LEAVE the hand (or leap off the unit whose trigger it is) and land
 * on the stack, instead of the board simply being different afterwards.
 *
 * Prepended, because the pairing in diffCensus is greedy and stable: a haste
 * card that goes hand → (stack) → bin has two equally plausible destinations
 * born in the same render, and the stack is the one worth watching.
 */
/** CT-384: hand cards whose beat is still waiting its turn (ui/beatflight.ts) */
const parkedFlights: Parked = new Map();

function censusWithFlashes(s: GameState): Census {
  // ONE clock reading for both halves (ui/flash.ts beatCensus)
  const now = Date.now();
  return beatCensus(census(s), visualStack(now), flashQueue, now, motionOn(),
    id => s.entities[id]?.card);
}

function render(): void {
  // a card in the air (ui/drag.ts): the paint waits for the drop, or the
  // source and every target would be rebuilt out from under the pointer
  if (dragActive()) { dragPaintPending = true; return; }
  dragPaintPending = false;
  if (painting) { renderNow(); syncPhaseSlide(motionOn()); return; }
  painting = true;
  try {
    const frame = captureFrame();
    const before = lastCensus;
    const painted = renderNow();
    syncPhaseSlide(motionOn());   // before the browser can draw the rebuilt bar
    lessonTick();   // CR D8.1: a Learn to Play lesson opens at its moment (a no-op elsewhere)
    if (!painted) { lastCensus = null; clearArrows(); sfxReset(); flashReset(); return; }
    holdDeferred(deferredKeys(flashQueue, Date.now()));
    const after = censusWithFlashes(h.state);
    lastCensus = after;
    // CT-384: a quick second play's card waits in the hand's place for its beat
    if (before) playMotion(frame, waitingFlights(frame, diffCensus(before, after), flashQueue, Date.now(), parkedFlights));
    updateArrows();
    soundPass();
    // CR D5.4: the narrative beats this paint just let out point at what they are
    // about — after playMotion, so the pulse lands on the settled board
    fireBeats();
    // a beat starts or ends at a known moment, so book the repaint for it
    scheduleFlashWake();
  } finally { painting = false; }
}

// ── targeting arrows ──────────────────────────────────────────────────

/** where a TargetRef lives on screen, best element first */
function targetSelectors(t: TargetRef): string[] {
  if ('unit' in t) return [`.card[data-anim="e${t.unit}"]`, `[data-anim="e${t.unit}"]`];
  if ('player' in t) return [`[data-animzone="life:${t.player}"]`];
  if ('stack' in t) return [`.stackcard[data-anim="s${t.stack}"]`];
  // CR D6.6d/CT-169: the targeted card is now ON the strip (see `binTargets`),
  // so the arrow can land on the CARD and only fall back to the pile. The key
  // is `nameKeys`'s, recomputed rather than passed down, for the same reason
  // `binIndexOf` is the engine's: two spellings of one id is how the arrow
  // comes to point at the wrong copy.
  if ('bin' in t) {
    const i = q().binIndexOf(t.bin);
    const key = i >= 0 ? nameKeys(h.state.players[t.bin.seat]!.bin, `b${t.bin.seat}:`)[i] : undefined;
    return [
      ...(key ? [`.card[data-anim="${CSS.escape(key)}"]`] : []),
      `[data-animzone="bin:${t.bin.seat}"]`,
    ];
  }
  // CR 602.1c: a formation is that player's half of EVERY battle column, so the
  // arrow lands on the box round all of them (anim.ts ALL_OF). It used to
  // point at the player's In Play zone — "the right player, the right half of
  // the screen" on the classic board; on the regions board that zone is
  // often the far corner from the fight (RCPN, 2026-09-26: "Targeting a
  // formation points to the wrong place on the board"). The zone stays as
  // the fallback for a moment the panel draws no columns (the declare step).
  if ('formation' in t) {
    return [`${ALL_OF}.bhalf[data-fside="${t.formation}"]`, `[data-animzone="field:${t.formation}"]`];
  }
  return [`[data-anim="c${t.cached.uid}"]`, `[data-animzone="cache:${t.cached.seat}"]`];
}

/** the arrows for one item ON the stack: what fired it (dashed, into the
 * item) and everything it is pointed at (solid, out of the item). Spent parts
 * are skipped — they are the parts that will do nothing. */
function stackArrows(id: number, cls: 'tgt' | 'soft'): ArrowSpec[] {
  const it = stackItemById(id);
  // CR 704.4: a negated item is off the rules stack, so this can only ever be a
  // flash snapshot having its beat — and an answered effect must not still be
  // drawing arrows at the things it was going to do
  if (!it || it.negated) return [];
  const self = [`.stackcard[data-anim="s${it.id}"]`];
  const out: ArrowSpec[] = [];
  if (it.sourceId !== undefined) {
    out.push({ from: [`.card[data-anim="e${it.sourceId}"]`], to: self, cls: 'src' });
  }
  const seen = new Set<string>();
  // a target that has left gets no arrow — the card says "target gone" instead.
  // Judged for the ROW (#189): a resolving item's target is not "lost".
  const row = visualStack().find(r => r.item.id === it.id)
    ?? { item: it, resolving: false, flashing: false, fizzled: false };
  const gone = new Set(lostTargetsForRow(row, h.state).map(t => JSON.stringify(t)));
  const aim = (t: TargetRef): void => {
    if (gone.has(JSON.stringify(t))) return;
    const sel = targetSelectors(t);
    if (seen.has(sel[0]!)) return;
    seen.add(sel[0]!);
    out.push({ from: self, to: sel, cls });
  };
  for (const part of it.parts) {
    if (part.spent) continue;
    part.targets.forEach(aim);
  }
  if (it.hostId !== undefined) aim({ unit: it.hostId });
  return out;
}

/** where the card being played waits (castingHtml) — what every arrow of a
 * cast in progress starts from */
const CASTING = '.castpending .stackcard.casting';

/** #4/CR 702.3c: targets chosen for a cast that has NOT reached the stack yet. They
 * start at the card being played, waiting at the table's corner (owner,
 * 2026-09-30: "the arrow needs to point to the actual card that's being
 * played … It should also be the source of the arrows") — so they leave the
 * same card the source's arrow arrives at, the way a stack item's do. The
 * source unit and then the prompt bar are fallbacks for a frame without it. */
function pendingAimArrows(): ArrowSpec[] {
  const sus = h.state.suspension;
  if (!sus || sus.type !== 'cast') return [];
  const it = sus.item;
  const from = it.sourceId !== undefined
    ? [CASTING, `.card[data-anim="e${it.sourceId}"]`, '.promptbar'] : [CASTING, '.promptbar'];
  const out: ArrowSpec[] = [];
  // "which card is asking me this?" — an ability's source can be anywhere on
  // the table: the dashed arrow runs from it INTO the card being played
  if (h.state.decision && it.sourceId !== undefined) {
    out.push({ from: [`.card[data-anim="e${it.sourceId}"]`], to: [CASTING, '.promptbar'], cls: 'src' });
  }
  const seen = new Set<string>();
  for (const part of it.parts) {
    if (part.spent) continue;
    for (const t of part.targets) {
      const sel = targetSelectors(t);
      if (seen.has(sel[0]!)) continue;
      seen.add(sel[0]!);
      out.push({ from, to: sel, cls: 'tgt' });
    }
  }
  return out;
}

/** the always-on arrows: what you are currently aiming, or failing that the
 * TOP of the stack — the one thing that is about to happen, drawn thin so a
 * three-deep stack does not turn the table into a cat's cradle. */
function updateArrows(): void {
  const aim = pendingAimArrows();
  if (aim.length) { setBaseArrows(aim); return; }
  const top = h.state.stack[h.state.stack.length - 1];
  setBaseArrows(top ? stackArrows(top.id, 'soft') : []);
}

/** the arrows for whatever the cursor is over, or null for "nothing special" */
function hoverArrowsFor(target: HTMLElement): ArrowSpec[] | null {
  const ping = target.closest('[data-ping]') as HTMLElement | null;
  if (ping) {
    const id = ping.dataset['ping']!;
    return [{ from: [CASTING, '.promptbar'], to: [`.card[data-anim="e${id}"]`, `[data-anim="e${id}"]`], cls: 'tgt' }];
  }
  const st = target.closest('[data-prevstack]') as HTMLElement | null;
  if (st) return stackArrows(Number(st.dataset['prevstack']), 'tgt');
  // hovering a unit answers the other half of the question: what is aimed AT
  // me, and what did I put on the stack?
  const card = target.closest('.card[data-anim]') as HTMLElement | null;
  const key = card?.dataset['anim'] ?? '';
  if (!key.startsWith('e')) return null;
  const id = Number(key.slice(1));
  const me = `.card[data-anim="e${id}"]`;
  const out = h.state.stack.flatMap(it => stackArrows(it.id, 'tgt').filter(a => a.to[0] === me));
  for (const it of h.state.stack) {
    if (it.sourceId === id) out.push({ from: [me], to: [`.stackcard[data-anim="s${it.id}"]`], cls: 'src' });
  }
  return out.length ? out : null;
}

/**
 * Show the opponent what I am building, while I build it.
 *
 * Only during MY declaration step — outside it there is nothing being built,
 * and an empty payload is how the other client learns I have cleared it.
 * NetBackend.sendBuilding de-duplicates, so calling this from every render is
 * one message per actual change.
 */
function publishBuilding(): void {
  if (!NET) return;
  const b = h.state.battle;
  const mine = !!b && ((b.step === 'declare' && b.attacker === NET.seat)
    || (b.step === 'blocks' && b.defender === NET.seat));
  // publishCols keeps the sparse column INDICES, which the old
  // `.filter(c => c.length)` compacted away — see ui/formation.ts.
  NET.sendBuilding(mine ? publishCols(ui.columns.slice(ui.blockLeft)) : [], mine ? ui.send : [],
    mine ? leftCols(ui.columns, ui.blockLeft) : []);   // CR 606.4a: the left side-blocks, nearest first
}

/**
 * BL-19: throw the whole declaration away and start again.
 *
 * The owner asked for it as *"reset blocks"*, but it is the same click and the
 * same frustration on all three declarations — an attack formation, a block
 * assignment, a counterattack send — so there is one of these and all three
 * entry points (the Clear button on either bar, and Esc) come through it. They
 * used to be three hand-written copies of the same five assignments, and they
 * had already drifted apart: Esc left a block refusal notice standing over the
 * plan it was complaining about, and the Clear button left `uiError` up.
 *
 * ui/formation.ts owns what an empty build IS, so the emptying is testable and
 * so the sparse block keys cannot be "tidied" on the way through — a cleared
 * `columns` is `[]`, never a compacted or re-indexed version of what was
 * there. Local only: nothing is declared, sent or committed here.
 *
 * The republish is the caller's `render()`, which runs publishBuilding above —
 * `publishCols([])` is `[]`, and that empty payload is the only thing that
 * takes the formation off the OPPONENT's screen. Clearing without repainting
 * would leave them staring at a line I have already thrown away.
 */
/** Put the unit you are carrying into row `row` of build column `ci` — a
 * click on a slot, or a number key (owner, 2026-09-27). The insert itself is
 * ui/formation.ts dropIntoRow, tested there — the back row of an empty column
 * included; it moves up on Done. The caller's render() republishes the build. */
function dropCarried(key: number, row: number): void {
  if (ui.carrying === null) return;
  // CR 606.4a: `key` is the column as the board numbers it — negative is a LEFT
  // side-block — and `ci` where the build holds it (the identity otherwise)
  const ci = buildIndex(key);
  const dropped = dropIntoRow(ui.columns[ci], row, ui.carrying, ui.backOnly);
  ui.columns[ci] = dropped.col;
  ui.backOnly = dropped.backOnly;
  ui.carrying = null;
}

/** How many build columns a number key can reach right now: while declaring,
 * the columns built so far and the empty one after them (the builder draws
 * it) — or, building a counterattack, every column the builder draws; while
 * blocking, one per attacking column. 0 = no builder is open. */
function numberableColumns(): number {
  const b = h.state.battle;
  if (!b || h.state.phase !== 'battle' || ui.carrying === null) return 0;
  if (b.step === 'declare') {
    // CT-192: a counterattack draws one column per sent unit up front
    const pool = myCounterPool();
    return pool ? Math.max(pool.length, ui.columns.length) : ui.columns.length + 1;
  }
  if (b.step === 'blocks') return b.columns.length + sideBlockColumns(b, true);   // CR 606.4
  return 0;
}

/* ── DRAG TO PLAY (2026-09-27) ───────────────────────────────────────────
 *
 * The plans ui/drag.ts runs. EVERY DROP IS A CLICK ROUTE: a card dropped on
 * the table is handleHandClick / handleCacheClick at the drop point (one play
 * fires, several open the same menu the click opens, there); on a glowing
 * host it is applyMod, the function the host click calls; a unit dropped on a
 * slot is dropCarried, the function the slot click calls. So a drag can do
 * nothing a click could not, and every guard the click has, it has.
 *
 * What a drag adds is only the pairing: the two clicks (pick up, put down)
 * become one gesture, and the mod's "augment a unit…" menu step disappears,
 * because where the card was dropped already says which host.
 */
/** a paint render() deferred while a card was in the air */
let dragPaintPending = false;

/** a point as the MouseEvent the click routes read their menu position off */
const atPoint = (x: number, y: number): MouseEvent => ({ clientX: x, clientY: y }) as MouseEvent;

/** the table: the drop area that means "play it" / "take it out" */
const tableEl = (): Element | null => document.querySelector('#app .main');

function dragSourceOf(el: Element): HTMLElement | null {
  const src = el?.closest?.('[data-act="hand"], [data-act="cache"], [data-act="unit"], .card[data-act="token"], '
    + '[data-act="draftcard"], [data-act="bottomcard"]') as HTMLElement | null;
  if (!src || !src.closest('#app') || src.closest('.menu')) return null;
  // the pick dialog's cards drag between its piles; nothing else in a dialog drags
  if (src.closest('.overlay') && !src.closest('.pickover')) return null;
  return src;
}

function dragPlanFor(src: HTMLElement): DragPlan | null {
  if (!inGame || !h.state || NET?.waiting || replayActive()) return null;
  if (actBarUp()) return null;   // D2: nothing is picked up while "Yes, activate" is asking
  const kind = src.dataset['act'];
  if (kind === 'hand') return withHandReorder(src, dragCardPlan('hand', Number(src.dataset['p']) as Seat, Number(src.dataset['i'])));
  if (kind === 'cache') return dragCardPlan(kind, Number(src.dataset['p']) as Seat, Number(src.dataset['i']));
  if (kind === 'unit') return dragUnitPlan(Number(src.dataset['id']) as EntityId);
  if (kind === 'token') return dragTokenPlan(src);
  if (kind === 'draftcard' || kind === 'bottomcard') return dragPickPlan(src);
  return null;
}

/** the element whose click would do what dropping `src` does: the source
 * itself, clicked where it was dropped */
const clickAt = (src: HTMLElement, x: number, y: number): true => { handleAction(src, atPoint(x, y)); return true; };

/** a spell token while you build: into the attack to ride along, into the
 * counterattack box to be sent — and back out onto the table. The token's own
 * click toggles exactly that (tokenToggleMode), so the drop IS that click. */
function dragTokenPlan(src: HTMLElement): DragPlan | null {
  const tok = h.state.entities[Number(src.dataset['id'])];
  const mode = tok ? tokenToggleMode(tok) : null;
  if (!tok || !mode) return null;
  const inNow = mode === 'ride' ? ui.spellTokens.includes(tok.id) : ui.send.includes(tok.id);
  const into = mode === 'ride' ? document.querySelector('#app .battle') : document.querySelector('#app [data-act="sendslot"]');
  const out = document.querySelector(`#app [data-animzone="field:${tok.controller}"]`);
  const zone = inNow ? out : into;
  if (!zone) return null;
  return {
    targets: [zone],
    zoneAt: el => el && zone.contains(el) ? zone : null,
    drop: (_z, x, y) => clickAt(src, x, y),
  };
}

/** the draft step and the constructed bottom-2: a card dragged across to the
 * other pile is the click that moves it there */
function dragPickPlan(src: HTMLElement): DragPlan | null {
  if (src.dataset['act'] === 'draftcard') return dragDraftPlan(src);
  const panel = src.closest('.draftpanel');
  const other = src.closest('.draftkeep') ? panel?.querySelector('.draftleave') : panel?.querySelector('.draftkeep');
  if (!other) return null;
  return {
    targets: [other],
    zoneAt: el => el && other.contains(el) ? other : null,
    drop: (_z, x, y) => clickAt(src, x, y),
  };
}

/** a card of my own hand dropped back on the hand goes where it was let go —
 * on screen only (ui/handorder.ts). Everywhere else the drag is the play it
 * always was; when there is no play, rearranging is all it can do. */
function withHandReorder(src: HTMLElement, play: DragPlan | null): DragPlan | null {
  const p = Number(src.dataset['p']) as Seat;
  const dock = document.querySelector(`#app .handdock [data-animzone="hand:${p}"]`);
  if (p !== ownHandSeat() || !dock || !dock.contains(src)) return play;
  const others = (): HTMLElement[] => ([...dock.querySelectorAll(':scope > [data-act="hand"]')] as HTMLElement[])
    .filter(c => c !== src);
  const indexAt = (x: number): number => others().filter(c => { const r = c.getBoundingClientRect(); return r.left + r.width / 2 < x; }).length;
  const clearGap = (): void => { for (const c of dock.querySelectorAll('.gapl, .gapr')) c.classList.remove('gapl', 'gapr'); };
  return {
    targets: play?.targets ?? [],
    zoneAt: el => (el && dock.contains(el) ? dock : play?.zoneAt(el) ?? null),
    over(zone, x, y) {
      clearGap();
      if (zone === dock) {
        const cards = others(), at = indexAt(x);
        if (at < cards.length) cards[at]!.classList.add('gapl'); else cards[cards.length - 1]?.classList.add('gapr');
        play?.over?.(null, x, y);
      } else play?.over?.(zone, x, y);
    },
    drop(zone, x, y) {
      if (zone !== dock) return play ? play.drop(zone, x, y) : false;
      shownOrder(p);
      handOrder = { key: handOrder!.key, o: moveCard(handOrder!.o, Number(src.dataset['i']), indexAt(x)) };
      render();
      return true;
    },
  };
}

/** the draft step: a card dropped in either row lands where it was let go —
 * across to the other row, or to a new place in its own */
function dragDraftPlan(src: HTMLElement): DragPlan | null {
  const panel = src.closest('.dstep');
  const rows = [...(panel?.querySelectorAll('.drow') ?? [])] as HTMLElement[];
  if (rows.length !== 2) return null;
  const zoneOf = (el: Element | null): HTMLElement | null => {
    const sec = el?.closest?.('.dzone');
    return sec && panel!.contains(sec) ? sec.querySelector('.drow') as HTMLElement : null;
  };
  /** where in `row` a drop at x lands: the count of the other slots whose
   * visible middle is left of it */
  const indexAt = (row: Element, x: number): { at: number; slots: HTMLElement[] } => {
    const slots = ([...row.querySelectorAll(':scope > .dslot')] as HTMLElement[]).filter(d => !d.contains(src));
    const at = slots.filter(d => { const r = d.getBoundingClientRect(); return r.left + r.width / 2 < x; }).length;
    return { at, slots };
  };
  const clearGap = (): void => {
    for (const r of rows) { r.classList.remove('gapend'); for (const d of r.querySelectorAll('.gapl')) d.classList.remove('gapl'); }
  };
  return {
    targets: rows,
    zoneAt: el => zoneOf(el),
    over(zone, x) {
      clearGap();
      if (!zone) return;
      const { at, slots } = indexAt(zone, x);
      if (at < slots.length) slots[at]!.classList.add('gapl'); else zone.classList.add('gapend');
    },
    drop(zone, x) {
      if (!ui.draftPack) return false;
      const i = Number(src.dataset['i']);
      const { at } = indexAt(zone, x);
      const toPack = (zone as HTMLElement).dataset['drow'] === 'pack';
      const pack = ui.draftPack.filter(j => j !== i);
      const hand = ui.draftHand.filter(j => j !== i);
      (toPack ? pack : hand).splice(at, 0, i);
      ui.draftPack = pack; ui.draftHand = hand;
      render();
      return true;
    },
  };
}

/** a card from the hand (or the hand's cached cards): onto the table to
 * play it (or, in planning, onto your resources to recycle it), onto a
 * glowing host to mod it */
function dragCardPlan(from: 'hand' | 'cache', p: Seat, i: number): DragPlan | null {
  const s = h.state;
  if (!bothSeats() && p !== NET!.seat) return null;
  if (decisionFreezes(p)) return null;
  const nameNow = (): string | undefined => from === 'hand' ? h.state.players[p]?.hand[i] : cacheOf(p)[i]?.card;
  const name = nameNow();
  if (!name || name === HIDDEN_CARD) return null;
  // the card may have moved while it was in the air (a push landed): then the
  // index names something else, and the drop is refused
  const same = (): boolean => nameNow() === name;
  const table = tableEl();
  const onTable = (el: Element | null): boolean => !!el && !!table?.contains(el);

  if (from === 'hand' && s.phase === 'planning' && !s.planningDone[p]) {
    if (s.mode === 'draft' && s.draftDone && !s.draftDone[p]) return null;
    const res = document.querySelector(`#app [data-animzone="res:${p}"]`);
    if (!res) return null;
    return {
      targets: [res],
      // anywhere on the table recycles: the resources are where it goes
      zoneAt: el => onTable(el) ? res : null,
      drop: (_z, x, y) => {
        if (!same()) return false;
        ui.menu = null;
        handleHandClick(p, i, atPoint(x, y));
        render();
        return true;
      },
    };
  }

  const legal = legalFor(p);
  const plays = from === 'hand'
    ? legal.filter(a => (a.type === 'playCard' && a.handIndex === i) || (a.type === 'prophesy' && a.from === 'hand' && a.index === i))
    : legal.filter(a => (a.type === 'playCached' || (a.type === 'prophesy' && a.from === 'cache')) && a.index === i);
  const mods = from === 'hand'
    ? legal.filter(a => (a.type === 'augment' || a.type === 'graft') && a.from === 'hand' && a.index === i)
    : cacheModActions(p, i);
  const hostsBy = {
    augment: modHosts(mods, { from, index: i, mode: 'augment' }, s),
    graft: modHosts(mods, { from, index: i, mode: 'graft' }, s),
  };
  const modesFor = (ref: ModHost): ('augment' | 'graft')[] => (['augment', 'graft'] as const).filter(m => {
    const hs = hostsBy[m];
    return 'stack' in ref ? hs.stack.has(ref.stack) : hs.units.has(ref.unit) || (hs.tokens?.has(ref.unit) ?? false);
  });
  const hostRef = (el: Element): ModHost | null => {
    const id = Number((el as HTMLElement).dataset['id']);
    const ref: ModHost = (el as HTMLElement).dataset['act'] === 'stackitem' ? { stack: id } : { unit: id as EntityId };
    return modesFor(ref).length ? ref : null;
  };
  const hosts = [...document.querySelectorAll('#app [data-act="unit"], #app [data-act="token"], #app [data-act="stackitem"]')]
    .filter(el => hostRef(el) !== null);
  const field = document.querySelector(`#app [data-animzone="field:${p}"]`);
  if (!plays.length && !hosts.length) return null;
  return {
    targets: [...hosts, ...(plays.length && field ? [field] : [])],
    zoneAt: el => {
      const host = el?.closest?.('[data-act="unit"], [data-act="token"], [data-act="stackitem"]');
      if (host && hosts.includes(host)) return host;
      return plays.length && onTable(el) ? field ?? table : null;
    },
    drop: (zone, x, y) => {
      if (!same()) return false;
      ui.menu = null;
      const ref = hosts.includes(zone) ? hostRef(zone) : null;
      if (ref) {
        const put = (mode: 'augment' | 'graft'): void => {
          ui.modding = null;
          applyMod({ seat: p, from, index: i, mode }, ref, atPoint(x, y));
        };
        const modes = modesFor(ref);
        if (modes.length === 1) put(modes[0]!);
        else ui.menu = { x, y, items: modes.map(m => ({
          label: `${m === 'augment' ? 'Augment it' : 'Graft it under'} with ${name}`, go: () => { put(m); render(); },
        })) };
      } else if (from === 'hand') handleHandClick(p, i, atPoint(x, y), { noMods: true });
      else handleCacheClick(p, i, atPoint(x, y), { noMods: true });
      render();
      return true;
    },
  };
}

/** one of your units while you build an attack, blocks or a counterattack:
 * onto a slot (or onto a unit already standing in one — that is its slot),
 * into the counterattack box, or back onto the field to take it out */
function dragUnitPlan(id: EntityId): DragPlan | null {
  const s = h.state;
  const b = s.phase === 'battle' ? s.battle : null;
  const u = s.entities[id];
  if (!b || !u) return null;
  if (!bothSeats() && u.controller !== NET!.seat) return null;
  if (decisionFreezes(u.controller)) return null;
  const declare = declaringNow(u.controller);
  if (!declare && !(b.step === 'blocks' && b.defender === u.controller)) return null;
  // an attack closes its emptied columns up as it is built — except a
  // counterattack (CT-192), whose columns are all drawn up front and stay put
  const compact = declare && !myCounterPool();
  const inCols = ui.columns.some(c => c?.includes(id));
  const placed = inCols || ui.send.includes(id);
  if (!placed && !canJoinFormation(s, id)) return null;
  // where a unit that is already standing in the build stands
  // …as a KEY, the namespace `data-ci` is in (CR 606.4a: a left side-block's is
  // negative, and sits at the front of the build)
  const posOf = (x: EntityId): { ci: number; row: number } | null => {
    const bi = ui.columns.findIndex(c => c?.includes(x));
    if (bi < 0) return null;
    const [f] = rowsOf(ui.columns[bi], ui.backOnly);
    return { ci: bi - ui.blockLeft, row: f === x ? 0 : 1 };
  };
  const slots = [...document.querySelectorAll('#app [data-act="slot"], #app [data-act="sendslot"]')];
  const standing = [...document.querySelectorAll('#app .card[data-act="unit"]')]
    .filter(el => { const x = Number((el as HTMLElement).dataset['id']) as EntityId; return x !== id && posOf(x) !== null; });
  // CT-192: a counterattack's sent units go back to their tray, not home
  const field = placed ? (document.querySelector('#app .stagerow')
    ?? document.querySelector(`#app [data-animzone="field:${u.controller}"]`)) : null;
  if (!slots.length && !standing.length) return null;
  const takeOut = (): void => {
    const out = takeOutOfBuild(ui.columns, id, ui.backOnly);
    ui.columns = out.columns.filter(c => compact ? c.length > 0 : true);
    ui.backOnly = out.backOnly;
    ui.send = ui.send.filter(x => x !== id);
  };
  return {
    targets: [...slots, ...standing, ...(field ? [field] : [])],
    zoneAt: el => {
      const z = el?.closest?.('[data-act="slot"], [data-act="sendslot"], .card[data-act="unit"]');
      if (z && (slots.includes(z) || standing.includes(z))) return z;
      return field && el && field.contains(el) ? field : null;
    },
    drop: zone => {
      ui.menu = null;
      ui.carrying = null;
      const z = zone as HTMLElement;
      if (zone === field) takeOut();
      else if (z.dataset['act'] === 'sendslot') {
        if (placed) takeOut();
        ui.send.push(id);
      } else {
        const at = z.dataset['act'] === 'slot'
          ? { ci: Number(z.dataset['ci']), row: Number(z.dataset['row']) || 0 }
          : posOf(Number(z.dataset['id']) as EntityId);
        if (!at) return false;
        // a placed unit dropped on a placed unit in another column trades places with it
        const onto = z.dataset['act'] === 'slot' ? null : Number(z.dataset['id']) as EntityId;
        const colOf = (x: EntityId): number => ui.columns.findIndex(c => c?.includes(x));
        if (inCols && onto !== null && colOf(onto) !== colOf(id)) {
          const swapped = swapInBuild(ui.columns, ui.backOnly, id, onto);
          ui.columns = swapped.columns;
          ui.backOnly = swapped.backOnly;
        } else if (inCols) {
          const bi = buildIndex(at.ci);
          const moved = moveInBuild(ui.columns, ui.backOnly, id, bi, at.row, compact);
          if (!moved) return false;
          ui.columns = moved.columns;
          ui.backOnly = moved.backOnly;
        } else {
          // a full column takes no more: the card goes home, as a refused move does
          const [f, k] = rowsOf(ui.columns[at.ci + ui.blockLeft], ui.backOnly);
          if (f !== undefined && k !== undefined) return false;
          ui.send = ui.send.filter(x => x !== id);
          ui.carrying = id;
          dropCarried(at.ci, at.row);
        }
      }
      render();
      return true;
    },
  };
}

function resetFormation(): void {
  const fresh = clearBuild();
  ui.columns = fresh.columns;
  ui.blockLeft = 0;
  ui.backOnly = fresh.backOnly;
  ui.send = fresh.send;
  ui.spellTokens = fresh.spellTokens;
  ui.carrying = fresh.carrying;
  ui.rideAnswered = fresh.rideAnswered;   // [69] a cleared formation is a new attack
  ui.counterAnswered = false; ui.confirmCounter = null;
  // the complaints were about the plan that no longer exists
  ui.blockRefusal = null;
  uiError = '';
}

/** the judge question being typed (survives server-push re-renders) */
let judgeDraft = '';

/** keep a context menu fully inside the viewport (playtest: the recycle menu
 * ran off the bottom of smaller screens) */
function clampMenu(): void {
  const el = document.querySelector('.menu') as HTMLElement | null;
  if (!el) return;
  const r = el.getBoundingClientRect();
  // round 4: the card this menu is for is held zoomed right under the click —
  // put the menu beside it rather than over it (ui/zoom.ts menuBeside)
  const z = zoomHeld() ? zoomRect() : null;
  if (z) {
    const at = menuBeside(z, r, { w: innerWidth, h: innerHeight }, { x: r.left, y: r.top });
    el.style.left = `${at.left}px`;
    el.style.top = `${at.top}px`;
    return;
  }
  if (r.bottom > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - r.height - 8)}px`;
  if (r.right > innerWidth - 8) el.style.left = `${Math.max(8, innerWidth - r.width - 8)}px`;
  // a right-anchored menu (the toolbar's ☰) that ran off the left edge
  if (r.left < 8) { el.style.left = '8px'; el.style.right = 'auto'; }
}

/**
 * [59] The whole automatic-pass decision, made BEFORE the board is painted.
 *
 * Report: "I turned on auto yield to a bunch of triggers and it's working, but
 * visually I see a flash of the top of the screen that looks like it's giving
 * me prio for like 1 frame AND I see a 'You do not have priority' note."
 *
 * The frame was not a frame. The pass used to be sent from the BOTTOM of
 * renderNow, after $app.innerHTML had already been written with a "you have
 * priority — Pass" bar; the send is a ws.send, so the corrective view only
 * arrives a whole round trip later. On a real network it gets worse, not
 * better. So the answer is computed here, up front, and promptHtml is told —
 * it paints the waiting bar instead of offering a window that is already gone.
 *
 * The judgement itself lives in ui/battle.ts (autoPassDecision) and ui/inspect.ts
 * (the toggle and the yield), where it is tested. This function is only the
 * bookkeeping around it: dropping the armed promise when it releases, and the
 * repaint that takes the chip off screen.
 *
 * CR D2.2: it does NOT arm anything and does not touch the snapshot. `armPass` is
 * the one writer of both, at the click, so "the stack I said yes to" is a set
 * with one author and a reader can point at it.
 *
 * [68] "I hit pass all, but then it stopped passing all. Why?" — because the
 * release list used to contain "you hold a castable spell token", which is true
 * of most windows of most battles, so the chip passed once and switched itself
 * off. ui/battle.ts passAllRelease is now the single named list of every
 * condition that takes the chip off, and the token clause in it asks the
 * sharper question (would this pass actually REACH Regroup and erase them).
 */
function planAutoPass(): AutoPassPlan {
  if (!NET) return { disarm: false, pass: null };
  const s = h.state;
  // BL-18 — FULL CONTROL, at the one place all three client-side automatics
  // are decided. Not three separate opt-outs: `autoPassDecision` already
  // takes each of them as an INPUT, so switching them off is switching off
  // their inputs, and there is no fourth path for one of them to sneak back
  // along. A standing promise armed before the switch was thrown is dropped
  // here rather than left on screen doing nothing.
  const full = fullControlOn();
  if (full && ui.passMode !== null) ui.passMode = null;
  const prefOn = !full && localStorage.getItem('algoAutopass') === '1';
  const yieldIds = full ? new Set<EntityId>() : new Set(yieldMap.keys());
  const plan = autoPassDecision(s, NET.seat, NET.legal, {
    armed: ui.passMode !== null, mode: ui.passMode ?? 'stack',
    armedStack: ui.autopassStack, armedSig: ui.autopassSig,
    armedItems: ui.autopassItems, armedOpts: ui.autopassOpts,
    armedPhase: ui.autopassPhase, armedRound: ui.autopassRound,
    prefOn, yieldIds,
  });
  // CR D2.2: the snapshot is NOT re-taken here. The earlier version re-took it at every window
  // the chip declined, so "new" meant "new since the last window I passed" —
  // a running diff with no fixed scope, which is neither of the owner's two
  // promises and is why the middle button could not be built. `armPass` takes
  // it once, at the click, and it stands for the life of the arm.
  if (ui.passMode !== null && plan.disarm) ui.passMode = null;
  // …and whatever the arm now is, the server hears it: a release drops the
  // server's copy (and restarts the seat's clock) in the same breath
  syncPassAll();
  // report #323: …and so do the toggle and the yields, the other two inputs
  // of the same decision — the server stops the clock for the windows they
  // answer too (NET.autoPass sends only a change)
  NET.autoPass(prefOn, [...yieldIds]);
  // CT-182 (owner, 2026-09-30): nothing passes for you while the 📝 Report
  // dialog is open — you opened it to report THIS moment. The arm is not
  // dropped (its releases above still run): closing the dialog repaints, and
  // this function decides again against the state as it is then.
  if (isReportOpen()) return { disarm: plan.disarm, pass: null };
  // BL-46: …nor while the fix dialog is open, or a proposed fix waits for its
  // answer — a pass is an action, and any action ends the proposal
  if (amend.isAmendOpen() || amend.proposalOpen()) return { disarm: plan.disarm, pass: null };
  // CR 703.8: the haste step is not a priority window — there is no priority in
  // it and nothing to pass — so it is asked LAST and only when the priority
  // machinery has nothing to say. `plan.disarm` is carried through untouched:
  // arriving in the haste step is itself a Pass-all release ('phase'), and
  // swallowing it here would leave the chip on screen with nothing behind it.
  // BL-18: …and the haste-step ready, which the entry does not name and which
  // acts for you exactly as much as the other three. `bluffHasteOn()` is the
  // narrow opt-out; full control is the wide one.
  if (!plan.pass && !full && autoHasteDone(s, NET.seat, NET.legal, bluffHasteOn())) {
    return { disarm: plan.disarm, pass: 'haste' };
  }
  return plan;
}

/** CT-182: the report dialog opened or closed. Opening stops a staggered
 * pass already scheduled (and frees its latch, so the state can be passed
 * once the dialog closes); closing repaints, which re-plans. The server hears
 * both, because its copy of a standing pass would otherwise pass for the seat
 * by itself. */
function reportOpenChanged(open: boolean): void {
  if (!NET || !inGame) return;
  // BL-46: the fix dialog holds the same way — one server flag for either
  NET.reportHold(isReportOpen() || amend.isAmendOpen());
  if (open) {
    if (autoPassTimer !== null) { cancelAutoPass(); ui.autoAt = -1; }
    return;
  }
  render();
}

/** [59] and the send, after the paint — one per authoritative state, whichever
 * of the three reasons won. */
function runAutoPass(plan: AutoPassPlan): void {
  if (!NET) return;
  // the chip was drawn this render but the arm just dropped: repaint it away
  if (plan.disarm) renderChipOff();
  const at = h.state.actionCount;
  // CR D2.5: the haste-step answer is `doneHaste`, not `passPriority`, and it
  // goes out NOW — there is no story to let finish (sendAutoPass's STAGGER is
  // about a resolving stack) and the owner asked for "very very quickly". The
  // secrecy this would otherwise cost is paid in server/view.ts, which stops
  // serving the opponent's readiness while the step is open, NOT by making
  // this slow.
  if (plan.pass === 'haste') {
    if (hasteAutoOut || ui.sentFor === at) return;
    hasteAutoOut = true;
    NET.doAuto({ type: 'doneHaste', seat: NET.seat });
    return;
  }
  // one send per authoritative state, whichever reason won and however many
  // times this state gets painted (ui/inspect.ts owns the latch, and tests it)
  if (!takeAutoPass(plan, at, ui)) return;
  sendAutoPass(at);
}

/**
 * CR D2.4 — AN AUTOMATIC HASTE-STEP READY IS OUTSTANDING: sent, and not yet
 * answered by the server.
 *
 * ⚠ THIS USED TO BE AN `actionCount` STAMP (`hasteAutoAt`), and playtest
 * report #122 is what that measured wrongly: *"I'm getting random 'errors' in
 * the top about not being in the haste step."*
 *
 * THE FIRST `doneHaste` IS NEVER THE PROBLEM. `autoHasteDone` reads the
 * authoritative state and the authoritative legal list, and its two guards are
 * exactly `doDoneHaste`'s two `need`s — so the first send is legal by
 * construction. What was unprotected is the SECOND.
 *
 * The haste step is a HIDDEN SIMULTANEOUS SEGMENT, so while it is open the
 * server pushes this seat an update for every action the OPPONENT takes
 * (server/main.ts: `sendUpdate(room, other(conn.seat), …)` inside the segment)
 * — a fresh `actionCount` each time, with the opponent's half of the board
 * frozen. My own `doneHaste` is not in any of them: it is still on the wire,
 * or it has been PARKED (rooms.ts `arrivalVerdict` → 'defer', up to
 * MAX_DEFERRED) behind a decision the opponent has open. So the state still
 * says the step is open and `hasteDone[me]` is false, the legal list still
 * says `doneHaste`, the stamp no longer matches — and the client sends it
 * again. And again. When the queue finally drains, the first one lands and
 * every later one is refused: `'you already finished the haste step'` while
 * the step is open, `'not the haste step'` once it has closed. That is the
 * report, plural and "random" because the refusals arrive when the OPPONENT
 * finishes rather than when the player did anything.
 *
 * An `actionCount` cannot express "I have an unanswered intent", because an
 * unanswered intent is precisely the thing that has not moved it. So the latch
 * is the fact itself. It is lowered ONLY by an authoritative state that shows
 * the answer landed (`applyUpdate` below: my flag is set, or the step is gone)
 * or by a new game — deliberately NOT by a refusal, which is the original
 * anti-loop argument (CR D2.4) and still right: an automatic answer that retries a
 * refusal is not a retry, it is a loop. A refusal therefore leaves the step to
 * the player's own Ready button, which is the safe direction.
 */
let hasteAutoOut = false;

/** CR D2.4: the answer to an outstanding automatic `doneHaste` has landed — this
 * state either records it or has moved past the step. Asked of every arriving
 * authoritative state, so the latch tracks the SERVER's opinion and not the
 * client's own hopes. */
function noteHasteAnswered(v: GameState, seat: Seat): void {
  if (hasteAutoOut && (!v.hasteDone || v.hasteDone[seat])) hasteAutoOut = false;
}

/** CR D2.5b: the per-player "Bluff Haste" preference. OFF by default, which is
 * what makes the step cheap; ON means "never answer the haste step for me — I
 * intend to sit in it", so an opponent cannot read my hand off how long I
 * spend there. Persisted exactly like `algoAutopass`, the client's other
 * behaviour preference — one pattern, one place. */
const bluffHasteOn = (): boolean => localStorage.getItem('algoBluffHaste') === '1';

/**
 * BL-18 — FULL CONTROL. The owner's words are two: *"full control"*, and what
 * he confirmed it means (2026-08-24) is *"never auto-anything, stop at every
 * window I could act in"*.
 *
 * FOUR THINGS ACT FOR YOU and this is the master switch over the three that
 * are the CLIENT's: the auto-pass preference, the standing Pass-all/Pass-stack
 * promise, and the right-click auto-yield map. (A fifth, the CR D2.5 automatic
 * haste-step ready, is not on the entry's list and acts for you just as much —
 * it goes off here too.) The FOURTH, the server's `forcedAction()` drain, is
 * not reachable from this file; see BL-18's own note on why it must be
 * switched off at the DRAIN SITE and never inside the reducer.
 *
 * ⚠ HOLD PRIORITY is CT-253's, not this switch's alone. A push hands priority
 * to the other seat (engine.ts `pushItem`) unless the action asks to keep it;
 * while Ctrl is held (or the hold toggle is on) `act()` adds that ask to every
 * action it sends. See `holdPriorityOn`.
 *
 * ══ CT-183 — ⚠ IT IS A KEY YOU HOLD, AND IT SHIPPED AS A TOGGLE ══════
 *
 * BL-18's `said` field was the two words *"full control"*; everything else in
 * that entry was an agent's reading of them, and this file built the reading.
 * The owner, asked directly (questions-round36 Q5):
 *
 *   "I just wanted \"Full control\" so when you're holding control, you will be
 *    given every single stop, regardless of your settings (auto pass) or
 *    yields or the haste step or anything. Even during deployment, nothing
 *    will automatically resolve if you're holding ctrl. When you let go, it
 *    goes right back to the way it was."
 *
 * MOMENTARY, NOT PERSISTENT. It is a modifier you hold for the beat you want
 * to look at, not a mode you live in — which is why "when you let go, it goes
 * right back" is in the sentence at all. A toggle asks the player to remember
 * to turn it off; a held key cannot be left on by accident. And it is
 * EXPLICITLY EXHAUSTIVE — "regardless of your settings or yields or the haste
 * step or anything" — so it outranks every automatic individually rather than
 * being one more preference among them, which is what the machinery below
 * already did and is the reason only the TRIGGER changed.
 *
 * THE THREE THINGS A TOGGLE NEVER HAD TO ANSWER:
 *
 *  (a) **The server is one round trip away.** The fourth automatic is the
 *      server's `forcedAction()` drain, which reads `room.fullControl[seat]`,
 *      so a key held HERE only stops it once `{t:'fullcontrol'}` has landed
 *      THERE. `setFullControl` sends on the very first keydown, before any
 *      paint, so the message is on the wire ahead of anything the player can
 *      do next — but a forced action already in flight when the key goes down
 *      is not recalled, and cannot be. Hold Ctrl BEFORE you act, not after.
 *      The three CLIENT automatics have no such gap: they are read
 *      synchronously out of `fullControlOn()` by `planAutoPass`.
 *  (b) **A blurred window never sends keyup.** Alt-tab away holding Control
 *      and the browser simply stops telling us, so the flag would stick on
 *      forever — the exact failure a toggle cannot have. `releaseFullControl`
 *      is wired to blur, pagehide and a hidden document, so leaving the tab is
 *      letting go.
 *  (c) **Control is a modifier.** Ctrl+Z is this client's own undo; Ctrl+C,
 *      Ctrl+T and Ctrl+Tab are the browser's. Any other key pressed while
 *      Control is down marks the press a CHORD and drops full control at once;
 *      it cannot come back until Control is released and pressed again. So the
 *      feature is "Control, alone", which is what the owner described.
 *
 * NOT PERSISTED, and the removal of `algoFullControl` is part of the fix: a
 * held key has no state to remember between sessions, and a leftover key in
 * storage would be a switch nothing can turn off. (`ui/legal.ts` lists what
 * the browser keeps, and 267 derives that list from these files — so the key
 * had to leave both or neither.)
 */
let fullControlHeld = false;
/** the rail's "more" group, open or shut (rules, the judge and the toggles live in it) */
let settingsOpen = false;
/** (c): Control went down and was then used as a modifier. Latched until the
 * key is released, so a chord cannot decay back into a full-control hold while
 * the player is still holding Control down for their shortcut. */
let ctrlIsChord = false;
const fullControlOn = (): boolean => fullControlHeld;

/**
 * Raise or drop the hold, and do everything that goes with it exactly once.
 * Idempotent by construction: `keydown` repeats while a key is held, and every
 * repeat would otherwise re-send on the wire and force a repaint.
 */
function setFullControl(on: boolean): void {
  // ⚠ THE HOME SCREEN IS NOT A GAME. `inGame` is derived from the URL once, at
  // load, so this is a constant — and without it a Ctrl press on the home
  // screen would call render(), which repaints the page and takes the room
  // code the player is halfway through typing with it. There is nothing to
  // control there either: `planAutoPass` never runs.
  if (!inGame) return;
  if (fullControlHeld === on) return;
  fullControlHeld = on;
  if (on) {
    // a standing promise made before the key went down is not a promise this
    // client may still keep — the same reasoning the toggle used
    ui.passMode = null;
    cancelAutoPass();
    syncPassAll();   // (the server drops its copy on full control too)
  }
  // (a): the server's drain reads its own copy, so tell it FIRST — before the
  // paint, so the message is on the wire ahead of anything the player does next
  NET?.fullControl(on);
  render();
}

/**
 * CR 703.2a / CT-253 — HOLD PRIORITY. The owner, 2026-10-22: "auto-pass, hold
 * to keep". After you act, priority goes to your opponent as it always has,
 * unless you hold Ctrl (full control, above) or turn this toggle on — then
 * every action you send asks to keep priority (`Action.holdPriority`, added
 * in `act()`), so you can add more before they get a look.
 *
 * The toggle is the finger's way in: a tablet has no Ctrl. Not persisted, like
 * full control — a leftover "on" would quietly change every window you play.
 */
let holdToggle = false;
const holdPriorityOn = (): boolean => holdToggle || fullControlOn();
/** the bar's toggle; while Ctrl is down it reads on and says why */
function holdPriorityButton(): string {
  const on = holdPriorityOn();
  const why = fullControlOn() && !holdToggle ? ' (Ctrl)' : '';
  return `<button data-btn="holdprio" class="aptoggle${on ? ' on' : ''}" aria-pressed="${on}" title="On: you keep priority after you act, so you can add more before your opponent responds. Holding Ctrl does the same.">Hold priority: ${on ? 'on' : 'off'}${why}</button>`;
}

/** (b): letting go is letting go, and so is leaving. */
const releaseFullControl = (): void => { ctrlIsChord = false; setFullControl(false); };

/** the "auto-passing…" chip was drawn this render but the arm just dropped —
 * repaint it away without re-entering the full pipeline recursively */
let chipRepainting = false;
function renderChipOff(): void {
  if (chipRepainting) return;
  chipRepainting = true;
  try { render(); } finally { chipRepainting = false; }
}

/**
 * CR D5.4: an automatic pass, a beat late.
 *
 * UFAB: "damage and all effects happened instantly." Half of that is the
 * engine's one-pump damage step (the beats above); the other half is this.
 * Both auto-passes fired their `passPriority` SYNCHRONOUSLY from inside
 * render(), so an unopposed end of combat was: paint, pass, server round-trip,
 * paint, pass, … — several server states collapsing into one apparent instant
 * with nothing on screen long enough to read.
 *
 * A short wait puts each of those states on screen for its own moment. It is
 * shorter than one beat (STAGGER_MS) because it is not telling a story, only
 * refusing to sprint, and the player is not waiting on it for anything: the
 * board is already final and any real click cancels the pass by moving the
 * game on underneath it.
 *
 * One send per server state, still. The callers stamp `actionCount` BEFORE
 * scheduling (so a re-entrant render cannot queue a second one), the timer is
 * single and self-replacing, and the send re-checks at fire time that the
 * world has not moved — a stale pass would be either illegal or, worse, legal
 * for a window that is now genuinely mine to use.
 */
let autoPassTimer: ReturnType<typeof setTimeout> | null = null;

/** The standing pass, as the server should hold it: the arm while one is up,
 * nothing otherwise. Called at every site that arms or drops it; NET.passAll
 * sends only a change. */
function syncPassAll(): void {
  NET?.passAll(ui.passMode === null ? null : {
    mode: ui.passMode, phase: ui.autopassPhase, round: ui.autopassRound,
    items: ui.autopassItems, opts: ui.autopassOpts,
  });
}
function cancelAutoPass(): void {
  if (autoPassTimer !== null) { clearTimeout(autoPassTimer); autoPassTimer = null; }
}
function sendAutoPass(at: number): void {
  cancelAutoPass();
  // …and it waits for the story to finish first. Without this the pass lands
  // mid-combat, the server's answer arrives, and the new batch supersedes the
  // beat queue — the client would be racing itself to cut off its own
  // explanation. Self-limiting: the queue is capped at MAX_LEAD_MS.
  const last = beatQueue[beatQueue.length - 1];
  const rest = last ? Math.max(0, last.at - Date.now()) : 0;
  autoPassTimer = setTimeout(() => {
    autoPassTimer = null;
    const s = h.state;
    // the world moved on while we waited: whoever moved it owns this window
    if (!NET || s.actionCount !== at || s.decision || s.priority !== NET.seat) return;
    // CT-182: the report dialog opened while this waited — hold, and let the
    // repaint on its close decide again (the latch is freed for it)
    if (isReportOpen() || amend.isAmendOpen() || amend.proposalOpen()) { ui.autoAt = -1; return; }
    // [59] …and "moved on" includes an intent that is still in flight. A click
    // during the wait spends this state without changing actionCount yet, so
    // the timer would otherwise land the second pass the report complained
    // about — one round trip later, and this time from a real decision.
    if (ui.sentFor === at) return;
    // CR D2.4: automatic — a refusal of it is not the player's to be told off for
    NET.doAuto({ type: 'passPriority', seat: NET.seat });
    // the pass that resolves the top of a same-source run (owner, 2026-09-28)
    // goes out at the run's tempo, three a second; anything else waits the beat
  }, rest + (sameSourceTop(h.state.stack) ? PACE_SAME_SOURCE_MS : STAGGER_MS));
}

function renderConnecting(): void {
  dropBaselines();
  $app.classList.remove('board');
  // a refused join (a room code that names no game) lands here, so this screen
  // needs a way out — without the button it is a dead end you can only leave by
  // editing the URL
  $app.innerHTML = connectingHtml({ error: uiError, waiting: connectingLine, retrying: !!NET?.retrying, chrome: frameChromeView() });   // pages/connecting.ts, in the app frame
}

/** THE ROUTER for every page that is not a game: whichever page owns #app
 * right now (sign-in/profile, rules review, card browser, tabletop, decks,
 * metagame, league, challenge, admin, queue — in that order of precedence)
 * paints itself; when none does, the home screen does (pages/home.ts, which
 * has the home screen's own story). Every page's rerender comes back here. */
function renderHome(): void {
  dropBaselines();
  $app.classList.remove('board');
  // a logged-out browser has no collection to remember
  if (!acct.token()) { dk.resetCollection(); mt.resetMyMatches(); }
  // an open account screen (sign-in / profile) owns the page instead
  if (acct.screen()) { acct.renderScreen(); return; }
  // the rules review page: right after the account screen, because its
  // "Sign in to comment" goes through that screen and comes straight back
  if (crr.screen()) { crr.renderScreen(); return; }
  // the card editor, above the card browser its Edit button opens it over
  if (ce.screen()) { ce.renderScreen(); return; }
  // …and the card browser (checked before the deck screens, as it always was:
  // its Building mode, which opened it over the deck page, went with BL-65)
  if (cb.screen()) { cb.renderScreen(); return; }
  // …then the builder (ui/tabletop.ts), which sits on top of the Decks page or
  // the challenge page that opened it (both stay open under it, so Back is a
  // repaint of that page)
  if (tt.screen()) { tt.renderScreen(); return; }
  // …and a shared table's own page while its table is not up (joining, signed out, over)
  if (co.screen()) { co.renderScreen(); return; }
  // …and the Decks page
  if (dk.screen()) { dk.renderScreen(); return; }
  // …and the metagame list / a shared deck, which is where a `?deck=` link lands
  if (meta.screen()) { meta.renderScreen(); return; }
  // …and the league page (docs/20-league.md), which is where a `?league` link lands
  if (lg.screen()) { lg.renderScreen(); return; }
  // …and a cube draft event (docs/25), below the builder its decks are built on
  if (cube.screen()) { cube.renderScreen(); return; }
  // …and the weekly challenge (docs/21), below the builder it builds with
  if (chal.screen()) { chal.renderScreen(); return; }
  // BL-16: …and the admin dashboard, which owns the page outright when open
  if (admin.screen()) { admin.renderScreen(); return; }
  // BL-17: …and the judges' review of the rules bot's answers
  if (jr.screen()) { jr.renderScreen(); return; }
  // BL-01: …and the matchmaking queue
  if (mm.screen()) { paintQueue($app, () => { if (!inGame) renderHome(); }); return; }   // pages/queue.ts
  // none does: the home screen itself (pages/home.ts)
  paintHome($app, { ...homePick(), error: uiError }, renderHome);
}

/** The waiting rooms (constructed, league, single card, draft trio, a
 * Competitive match): the room exists but the game has not been dealt.
 * pages/waiting.ts draws and wires whichever one this is. */
function renderWaiting(): void {
  // docs/27 §17: a room's draft and build are their own screens (the pick screen, the builder)
  const stage = NET?.waiting;
  // a late repaint (a deck list that finished loading) after the game was dealt: the board is painting
  if (!stage) return;
  if (!isRoom(stage)) closeRoomStage();
  else if (paintRoomStage($app, stage, m => NET?.sendMsg(m), renderWaiting)) return;
  // the Decks page ("My decks →") and the builder over it own #app until their
  // Back, which paints the room as it stands by then; a push must not cover them
  if (dk.screen() || tt.screen()) return;
  dropBaselines();
  $app.classList.remove('board');
  const lobby = NET!.waiting;
  if (tbl.isTableLobby(lobby)) { keepArt($app, () => { $app.innerHTML = tbl.tableLobbyHtml(lobby); }); return; }
  if (isRoom(lobby)) {
    // another player readying repaints the room: what you were typing stays
    const box = document.getElementById('tname') as HTMLInputElement | null;
    const typing = box && document.activeElement === box ? { v: box.value, at: box.selectionStart } : null;
    paintRoom($app, lobby, uiError, m => NET?.sendMsg(m), renderWaiting);
    const again = document.getElementById('tname') as HTMLInputElement | null;
    if (typing && again) { again.value = typing.v; again.focus(); again.setSelectionRange(typing.at, typing.at); }
    return;
  }
  paintWaiting($app, NET!, uiError, renderWaiting);
}

// ── the current text box ──────────────────────────────────────────────
/*
 * Playtest 2026-08-21, Bena: "cards have their oracle text changed all the
 * time […] The printed card is hardly ever correct." The scan is the card's
 * history; this is what the game currently thinks it says.
 *
 * All of the thinking is in ui/cardtext.ts (pure, tested). Everything below
 * is markup: one renderer, used by the focus viewer, the long-hover tooltip
 * and the inspector, so the box never says three different things about the
 * same unit.
 */

/** the little tag that says where a line came from */
const LINE_TAG: Record<LineOrigin, (from: string) => string> = {
  printed: () => 'printed',
  augment: from => `${txtIcon('augment', '+')} ${esc(from)}`,
  graft: from => `${txtIcon('graft', '⇄')} ${esc(from)}`,
  granted: from => `✦ granted by ${esc(from)}`,
  copy: from => `⧉ ${esc(from)}`,          // CR 710.1, 710.7: a copied / projected face
  static: from => `⟳ ${esc(from)}`,
  note: () => '⏳ spent',
  // CT-175: an until-regroup effect stamped on the entity. `from` is the card
  // that stamped it where the engine kept one (the damageShield does) and ''
  // where it did not — CR 802.15j's allurer may be long dead and is deliberately not
  // consulted, so the tag says the duration, which is the part that is always
  // true. Same wording as ATTR_TAG.temp: one phrase for one lifetime.
  until: from => `⏱ until regroup${from ? ` — ${esc(from)}` : ''}`,
};

const ATTR_TAG: Record<AttrOrigin, string> = {
  printed: 'printed', augment: 'from a mod', static: 'projected',
  temp: 'until regroup', column: 'shared by the column',
};

function statMathHtml(st: StatBreakdown): string {
  if (!st.parts.length) return '';
  const bits = st.parts.map(p => {
    const d = `${p.dp >= 0 ? '+' : ''}${p.dp}/${p.dt >= 0 ? '+' : ''}${p.dt}`;
    return `<span class="tbterm"><b>${esc(d)}</b> ${esc(p.label)}</span>`;
  });
  return `<div class="tbmath"><span class="tbterm"><b>${st.printed[0]}/${st.printed[1]}</b> printed</span>${bits.join('')}</div>`;
}

/**
 * The whole box.
 *
 *  - `compact` drops the arithmetic and the state notes — the long-hover
 *    tooltip wants the text, not the ledger.
 *  - `noTitle` drops the name and type line, for the inspector, whose own
 *    heading is already both of them. The "current text" badge stays: that
 *    one is a claim about the box, not a label for the card.
 */
function textBoxHtml(box: CardTextBox, opts: { compact?: boolean; noTitle?: boolean } = {}): string {
  const st = box.stats;
  const changed = st?.changed ?? false;
  const stats = st
    ? `<div class="tbstats">
        <b class="${changed ? (st.power + st.toughness >= st.printed[0] + st.printed[1] ? 'statup' : 'statdown') : ''}">${st.power}/${st.toughness}</b>
        ${changed ? `<span class="basestat">printed ${st.printed[0]}/${st.printed[1]}</span>` : ''}
        ${st.damage ? `<span class="tbdmg">−${st.damage} damage</span>` : ''}
      </div>${opts.compact ? '' : statMathHtml(st)}`
    : '';
  const attrs = box.attrs.length
    ? `<div class="tbattrs">${box.attrs.map(a =>
        `<span class="tbattr${a.active ? '' : ' off'}" title="${esc(ATTR_TAG[a.origin])}${a.from ? ` — ${esc(a.from)}` : ''}">${esc(a.attr)}${
          a.origin !== 'printed' ? `<em>${esc(ATTR_TAG[a.origin])}</em>` : ''}</span>`).join('')}</div>`
    : '';
  // the one thing a player must never miss: this card is not doing what it says
  const supp = box.suppressed.attrs || box.suppressed.abilities
    ? `<div class="tbsupp">⊘ ${esc([
        box.suppressed.attrs ? 'attributes' : '', box.suppressed.abilities ? 'abilities' : '',
      ].filter(Boolean).join(' and '))} switched off by ${esc(box.suppressed.by.join(', '))}</div>`
    : '';
  // on a card that is simply itself, "printed" is a tag with no other tag to
  // distinguish it from — the box is quieter without it
  const bare = box.lines.length === 1 && box.lines[0]!.origin === 'printed' && !box.modified;
  const lines = box.lines.length
    ? box.lines.map(l => `<div class="tbline tb-${l.origin}${l.active ? '' : ' off'}">
        ${bare ? '' : `<span class="tbfrom">${l.composed
          ? `${txtIcon('graft', '⇄')} grafted — one ability`
          : LINE_TAG[l.origin](l.from)}</span>`}
        <span class="tbtext">${iconizeText(l.text)}</span>
        ${l.why ? `<span class="tbwhy">${esc(l.why)}</span>` : ''}
      </div>`).join('')
    : '<div class="tbline tb-printed"><span class="tbtext hint">no rules text</span></div>';
  const state = !opts.compact && box.state.length
    ? `<div class="tbstate">${box.state.map(s => `<span>${esc(s)}</span>`).join('')}</div>`
    : '';
  const head = opts.noTitle
    ? (box.modified ? '<div class="tbhead bare"><span class="tbbadge">current text</span></div>' : '')
    : `<div class="tbhead">
        <span class="tbname">${esc(box.name)}</span>
        <span class="tbtype">${iconizeText(box.typeLine)}</span>
        ${box.modified ? '<span class="tbbadge">current text</span>' : ''}
      </div>`;
  return `<div class="textbox${box.modified ? ' modified' : ''}${opts.compact ? ' compact' : ''}">
    ${head}${stats}${attrs}${supp}
    <div class="tblines">${lines}</div>${state}
  </div>`;
}

/** the box for whatever the UI is pointing at, live where a live entity backs
 * it and printed where one does not */
function boxFor(name: string, id?: EntityId): CardTextBox {
  return textBoxFor(inGame ? q() : null, name, id);
}

// ── interaction ───────────────────────────────────────────────────────
/**
 * The focus viewer for a live unit: the composed modded card (base art with
 * each mod's text strip slid under it, the way it looks on a table), then the
 * CURRENT text box underneath.
 *
 * The art shows what is physically stacked there; the box says what the game
 * reads off it. Both, in that order, because the picture is how you recognise
 * the card and the box is how you play it correctly.
 *
 * CR D6.8: "physically stacked" is the MODS. The base art is the card the entity
 * IS (`faceOf`), because this panel is the big version of the board card and
 * the two disagreeing about which card you are looking at is the bug. Which
 * cardboard it really is stays one line further down, in the box, where
 * ui/cardtext.ts prints "A copy of X — the card itself is Y, and that is what
 * bins."
 */
/**
 * CR D6.12a (#141/#146) — the mods, as a physical stack of cards.
 *
 * The RULE (which mods, and what each one is) is `ui/inspect.ts modStrips`, so
 * the unit viewer and the stack viewer cannot draw two different pictures of
 * the same fact; this is only the markup. #146 took the badge off: the card
 * name is a `title`, not a label printed over the art it is covering.
 */
function modStripsHtml(mods: readonly ModStripSource[]): string {
  return modStrips(mods).map(s =>
    `<div class="modstrip" title="${esc(s.title)}"${
      s.peek !== undefined ? ` style="--modpeek: ${s.peek}"` : ''}><img src="${art(s.card)}" alt="${esc(s.card)}"
      onerror="this.parentElement.classList.add('noart')"></div>`).join('');
}

/** the mods a unit (or a spell token) wears, as entities, in the order they
 * went on — the first is the one nearest the card */
function modsOf(host: Entity): Entity[] {
  return host.mods.map(mid => h.state.entities[mid]).filter((m): m is Entity => !!m);
}
const modSource = (m: Entity): ModStripSource =>
  ({ card: m.card, ...(m.appliedAs ? { appliedAs: m.appliedAs } : {}) });

/**
 * THE MODS ON THE TABLE (owner, 2026-10-18): *"you have to hover over them to
 * see that they're augmented. I think that you should be able to see the
 * little card peeking out even while they're smaller on the field. They'd get
 * physically taller, like actual cards in the real game."* And: *"No limit to
 * height, I think it's funny when really modded units just get suuuper long."*
 *
 * So the strips the zoom and the rail hang under a modded card (modStripsHtml,
 * each cut at its own card's symbol) hang under the table card too, and the
 * `+Name` chip they replace is gone. The strip took over the chip's two jobs:
 * it carries the mod's motion key, so a mod applied in deployment flies to
 * the foot of its host and becomes the strip, and it takes the click when the
 * open question is about a mod ("erase one of my mods").
 *
 * `modh` is the strips' height as a fraction of the card's — ui/layout.ts
 * reads it off `data-modh` so a zone, a battle rank or the invader strip makes
 * room for a card that is taller than a card.
 */
function fieldMods(host: Entity): { mods?: string; modh?: number } {
  const mods = modsOf(host);
  if (!mods.length) return {};
  const strips = modStrips(mods.map(modSource));
  const html = strips.map((st, i) => {
    const m = mods[i]!;
    const pick = pickable(`mod:${m.id}`);
    return `<div class="modstrip${pick ? ' modpick' : ''}" data-anim="e${m.id}"${modPickAttrs(m.id)} title="${esc(st.title)}"${
      st.peek !== undefined ? ` style="--modpeek: ${st.peek}"` : ''}><img src="${art(st.card)}" alt="${esc(st.card)}"
      onerror="this.parentElement.classList.add('noart')"></div>`;
  }).join('');
  const modh = strips.reduce((n, st) => n + (st.peek ?? MOD_PEEK_FALLBACK), 0);
  return { mods: `<div class="fieldmods">${html}</div>`, modh: Math.round(modh * 1000) / 1000 };
}

/** the zoom's list of the mods its text box does not already name (a graft
 * folded into the composed ability; a mod that donates no text). A mod with
 * its own line is named once, in that line's tag. */
function modNamesHtml(mods: readonly Entity[]): string {
  if (!mods.length) return '';
  return `<div class="modnames">${mods.map(m => {
    const graft = m.appliedAs === 'graft';
    return `<span class="modname" data-prev="${esc(m.card)}" data-prevart>${
      txtIcon(graft ? 'graft' : 'augment', graft ? '⇄' : '+')}<span class="modhow">${graft ? 'grafted' : 'augmented'}</span> ${esc(m.card)}</span>`;
  }).join('')}</div>`;
}


/** The parts of the UI a click is allowed to change. Deliberately a LIST and
 * not `JSON.stringify(ui)`: the autopass / yield / cancel bookkeeping fields
 * are rewritten by render() itself, and handleAction always renders, so
 * including them would make every click look like it had done something. */
const CLICK_STATE_KEYS = ['carrying', 'columns', 'send', 'spellTokens', 'modding', 'menu',
  'orderPicked', 'draftPack', 'bottomPick', 'confirmDone', 'confirmPass', 'confirmDeploy',
  'confirmHaste', 'confirmAct', 'tapGo', 'confirmRide', 'confirmCounter', 'confirmTarget', 'counterCount', 'ctrSplit', 'assignCount', 'numberCount'] as const;

/** everything a click may move, as one string */
function clickSig(): string {
  return JSON.stringify([actCount, uiError, binView, cacheView, CLICK_STATE_KEYS.map(k => ui[k])]);
}

/* BOARD ROUND 8 — A FINGER'S TAP THAT MOVED NOTHING READS THE CARD.
 *
 * A mouse reads a card by the zoom, and its right-click is the card menu. A
 * FINGER has neither, and the rail under a clicked card was its card menu
 * (iPad, 2026-09-05). So on touch a tap that did nothing else opens the read a
 * hand card's tap opens (#201), with the card menu hung under it
 * (readMenuHtml). Only a tap that moved nothing reads — report #223: a move
 * must never put a read over the board it just changed — and the test is
 * empirical (clickSig before and after the normal handlers) rather than a
 * hand-kept list of safe places to click. The read is found again by the
 * tap's point: the click's own handler usually repaints, which replaces the
 * element it landed on.
 */
document.addEventListener('click', e => {
  const t = (e.target as HTMLElement)?.closest?.(
    '[data-prev], [data-previd], [data-prevstack]') as HTMLElement | null;
  if (!t) return;
  // a dormant resource is clicked to ACTIVATE it, every turn, and its face
  // says nothing (owner, 2026-09-27: "no need to see them, but you click on
  // one every single turn")
  if (t.dataset['prev'] === DORMANT_FACE && t.dataset['previd'] === undefined) return;
  // spec 27: on the attacks board a tap picks the unit up or puts it down; a hold still reads it
  if (t.closest('[data-btn="tcarry"], [data-btn="tdrop"], .mphome')) return;
  const before = clickSig();
  // a mouse reads by the zoom, and its right-click is the card menu
  if (pointerCanHover()) return;
  const at = { x: e.clientX, y: e.clientY };
  setTimeout(() => {
    if (clickSig() !== before || zoomPeeking() || typeof document.elementFromPoint !== 'function') return;
    menuRead(document.elementFromPoint(at.x, at.y), at);
  }, 0);
}, { capture: true });

/* ── the long-hover text box ────────────────────────────────────────────
 *
 * Playtest ask: the current text box "should also be shown when hovering for
 * long enough over a unit". The focus viewer in the side rail already has it,
 * but reading it means looking away from the board — and mid-battle nobody
 * does, which is how a silenced unit gets blocked as if it still had Flying.
 *
 * So: dwell on a card for HOVER_MS and the box comes to the cursor. Only on a
 * DWELL, never on a sweep, because a tooltip that fires on every pass across
 * a crowded formation is worse than none. It is inert to pointer events, so
 * it can never eat the click it is sitting on top of.
 */
const HOVER_MS = 550;
let hoverTimer: number | null = null;
let hoverKey = '';
/** CR D6.17: the element the dwell is being counted on, so a scroll can be asked
 * the only question that matters — could it have MOVED this card? */
let hoverEl: HTMLElement | null = null;
/** Report [142]: what the dwell was armed WITH, so a repaint that keeps the tip can
 * re-derive its contents from the state that just landed rather than leave the
 * old text floating. Held for as long as `hoverKey` is. */
let hoverArgs: { id: number | undefined; name: string; x: number; y: number } | null = null;
/** Report [142]: is the box on screen right now (as opposed to still counting down)?
 * `#hovertip` lives on document.body, OUTSIDE #app, so a paint does not
 * destroy it — it was only ever being closed by hand. */
let hoverShown = false;

const hoverTip = (): HTMLElement => {
  let el = document.getElementById('hovertip');
  if (!el) {
    el = document.createElement('div');
    el.id = 'hovertip';
    el.className = 'hovertip';
    document.body.appendChild(el);
  }
  return el;
};

function hideHoverTip(): void {
  if (hoverTimer !== null) { clearTimeout(hoverTimer); hoverTimer = null; }
  hoverKey = '';
  hoverEl = null;
  hoverArgs = null;
  hoverShown = false;
  const el = document.getElementById('hovertip');
  if (el) el.classList.remove('on');
}

/**
 * Report [142] — THE HOVER SURVIVES A PAINT THAT DID NOT MOVE ITS CARD.
 *
 * Report [142]: *"…and also resets the hover effects. It even happens when the
 * other player is doing things in a hidden zone, which just feels clunky."*
 * `hideHoverTip()` used to be the first statement of `renderNow()`,
 * unconditionally, so the card box the player was reading closed on every
 * paint — including the paints that change nothing this seat can see.
 *
 * The rule is ui/hover.ts (a pure function, because test/199 explains at
 * length why the browser half of this cannot be asserted through
 * test/ui-driver.ts); this is the wiring, and the wiring is what the numbers
 * in test/252's header measured. The pending DWELL is kept too, and that half
 * matters as much: a repaint arriving inside the 550ms window used to cancel
 * the countdown, so during a paced combat the tooltip could not appear at all
 * — which is report #110's complaint reached by a second route.
 */
function hoverSubjectNode(key: string): HTMLElement | null {
  if (!key) return null;
  // by key rather than by selector: a card name is an arbitrary string and
  // this must not depend on it being escapable into one
  for (const el of document.querySelectorAll<HTMLElement>('[data-prev], [data-previd]')) {
    const id = el.dataset['previd'];
    const k = id !== undefined ? `e${id}` : `c${el.dataset['prev'] ?? ''}`;
    if (k === key) return el;
  }
  return null;
}

/** where the hovered card sat BEFORE the paint. ⚠ It has to be read before
 * `$app.innerHTML` is replaced: after it, `hoverEl` is a detached node and
 * every browser answers its rect with zeros — which reads as "the card moved"
 * and drops every tip there is. (It did, for one build.) */
function hoverRect(): DOMRect | null {
  return hoverKey ? hoverEl?.getBoundingClientRect() ?? null : null;
}

function keepHoverThroughPaint(was: DOMRect | null): void {
  const now = hoverSubjectNode(hoverKey);
  const there = now?.getBoundingClientRect();
  const moved = !!was && !!there && (Math.abs(was.left - there.left) > 1 || Math.abs(was.top - there.top) > 1);
  // the RULE is ui/hover.ts's and stays there; `|| !now` after it is narrowing
  // for the compiler, not a second opinion — `present: false` already returned
  if (!hoverSurvivesPaint({ key: hoverKey, present: !!now, moved }) || !now) { hideHoverTip(); return; }
  hoverEl = now;                       // CR D6.17's scroll rule needs the NEW node
  if (!hoverShown || !hoverArgs) return;   // the dwell is still counting: leave it
  // re-derived from the state that just landed, so a kept box is never stale —
  // the counter that was just added to the unit is in it before the player
  // looks back down at it
  const a = hoverArgs;
  const el = hoverTip();
  // `now` is the node the card lives on AFTER the paint, so a kept tip is
  // re-derived the same way it was armed — an art tip stays an art tip
  el.innerHTML = hoverTipHtml(now, a.id === undefined ? undefined : String(a.id), a.name);
  el.classList.toggle('art', now.dataset['prevart'] !== undefined);
  placeHoverTip(el, a.x, a.y);
}

/** place the tip beside the cursor, folded back inside the viewport */
function placeHoverTip(el: HTMLElement, x: number, y: number): void {
  el.style.left = '0px';
  el.style.top = '0px';
  el.classList.add('on');
  const r = el.getBoundingClientRect();
  const left = x + 18 + r.width > window.innerWidth ? Math.max(4, x - 18 - r.width) : x + 18;
  const top = Math.max(4, Math.min(y + 14, window.innerHeight - r.height - 4));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

/**
 * TWO KINDS OF TIP, chosen by the element that armed it.
 *
 * The default is the printed text box, and on a board that is right: you are
 * looking at a card you can already see and what you want is the wording.
 *
 * `data-prevart` asks for the SCAN instead, and prose is where that is the
 * right answer — owner, 2026-09-20, on deck descriptions: *"The hover effect
 * on card names in the deck description should show the card image, not the
 * text box."* A reader of somebody's primer does not know what the card looks
 * like, and a picture answers "which one is that" in a glance. ui/cardlinks.ts
 * is what puts the attribute on, and only where a page asked for it.
 */
function hoverTipHtml(target: HTMLElement, id: string | undefined, name: string): string {
  if (target.dataset['prevart'] !== undefined) {
    return `<img class="hovertipart" src="${esc(art(name))}" alt="${esc(name)}"
      onerror="this.style.visibility='hidden'">`;
  }
  const box = id !== undefined ? boxFor(name, Number(id)) : printedTextBox(name);
  return textBoxHtml(box, { compact: true });
}

function armHoverTip(target: HTMLElement, x: number, y: number): void {
  const id = target.dataset['previd'];
  const name = target.dataset['prev'];
  if (id === undefined && !name) { hideHoverTip(); return; }
  const key = id !== undefined ? `e${id}` : `c${name}`;
  if (key === hoverKey) return;                    // same card: leave it alone
  hideHoverTip();
  hoverKey = key;
  hoverEl = target;
  hoverArgs = { id: id !== undefined ? Number(id) : undefined, name: name ?? '', x, y };
  /* ⚠ A PROSE LINK IS NOT A DWELL. The 550ms exists because a board is a
     crowded field of cards and a tooltip that fires on every pass across it is
     worse than none — you are sweeping the cursor THROUGH cards on the way to
     somewhere. A card name in a paragraph is the opposite: it is a small
     target inside text, you do not cross it by accident, and you clicked into
     the description precisely to read about the cards. So it shows at once —
     owner, 2026-09-20: *"Hovering over card names in the description should
     instantly show them rather than taking ~half second to show."* */
  const art = target.dataset['prevart'] !== undefined;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = null;
    const el = hoverTip();
    el.innerHTML = hoverTipHtml(target, id, name ?? '');
    // an art tip is a picture, not a paragraph — the two want different widths
    el.classList.toggle('art', art);
    placeHoverTip(el, x, y);
    hoverShown = true;          // [142]: from here a repaint may keep it
  }, art ? 0 : HOVER_MS);
}

/*
 * iPad, 2026-09-05 — THE HOVER TIP IS A MOUSE THING. A tap on a touch screen
 * synthesises the whole mouse sequence (mouseover, mousedown, click) in one go,
 * so the tap that opened a play menu also armed the 550ms dwell, and half a
 * second later the text box came up OVER the menu it had just opened:
 * *"When you tap a card to play it, quickly, the hover menu entirely covers up
 * your options visually."* The box is pointer-inert, so the taps still landed —
 * on buttons the player could not read.
 *
 * The gate is the pointer type of the most recent pointer event: a real
 * mouseover is always preceded by a `pointermove` of type mouse, and a tap's
 * synthesised one is always preceded by its own `pointerdown` of type touch (or
 * pen). So the box is armed for a cursor and never for a finger — on an iPad
 * with a trackpad, each gets its own answer. NOT `matchMedia('(hover: none)')`:
 * that is a claim about the device, not the event, and headless Chrome (no
 * input devices at all) answers it "no hover" while delivering real mouse
 * events — which is what a desktop with an odd input stack would do too, and
 * would have cost that desktop its tooltip. The focus rail still follows the
 * tap — on touch it IS the preview, and it carries the card menu.
 */
let lastPointerType = 'mouse';
const notePointer = (e: PointerEvent): void => { lastPointerType = e.pointerType || 'mouse'; };
document.addEventListener('pointerdown', notePointer, { passive: true, capture: true });
document.addEventListener('pointermove', notePointer, { passive: true, capture: true });
/** may a mouseover arm the long-hover box, or is it a finger pretending? */
function pointerCanHover(): boolean {
  return lastPointerType === 'mouse';
}

document.addEventListener('mouseover', e => {
  // a card in the air (ui/drag.ts) is not a hover: nothing zooms or previews
  // under it, and the targets it may land on are lit by the drag itself
  if (dragActive()) return;
  // targeting arrows follow the cursor's subject: a stack item shows what it
  // aims at, a unit shows what aims at it. null falls back to the base set.
  if (inGame) setHoverArrows(hoverArrowsFor(e.target as HTMLElement));
  // #3: hovering a decision button that refers to a live entity pings that
  // unit's card(s) on the board
  const ping = (e.target as HTMLElement).closest('[data-ping]') as HTMLElement | null;
  if (ping) {
    for (const el of document.querySelectorAll(`[data-id="${ping.dataset['ping']}"]`)) el.classList.add('pinghl');
  }
  // THE CARD ZOOM (ui/zoom.ts, owner 2026-09-23): the card under the cursor
  // grows where it is, and that IS the preview — nothing else follows the
  // hover (board round 8 took the rail's viewer away altogether) and the
  // long-hover box has nothing left to add over a readable scan
  // a card NAME that asks for its scan (`data-prevart`: a deck
  // description's link, a mod's name in the rail) has no picture of its own
  // for the zoom to magnify, so it gets the art tip, at once
  const named = (e.target as HTMLElement).closest?.('[data-prevart]') as HTMLElement | null;
  if (named && pointerCanHover()) {
    zoomOff();
    resSumOff();
    armHoverTip(named, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
    return;
  }
  // OFF THE BOARD a card's name or tile still gets the long-hover TEXT box: the
  // deck page, the card browser, the metagame and card stats draw `data-prev`
  // tiles and rows that are not `.card`s, so the zoom below has nothing to
  // magnify there. The owner asked for exactly this box on them ("the one that
  // shows the text … is more useful", decks.ts/cards.ts headers). Board round
  // 8 (b8f8a662, 2026-10-29) deleted this branch with the classic board and
  // left those pages with no preview at all; on a board the zoom is still the
  // only preview. test/907-hover-off-board.test.ts.
  if (!$app.classList.contains('board') && pointerCanHover()) {
    const prev = (e.target as HTMLElement).closest?.('[data-prev], [data-previd]') as HTMLElement | null;
    if (prev) {
      zoomOff();
      armHoverTip(prev, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
      return;
    }
  }
  hideHoverTip();
  // an info block's resources: the resource window, not the art (ui/ressum.ts)
  if (pointerCanHover() && resSumRow(e.target as Element)) {
    zoomOff();
    tipOff();
    resSumAt(e.target as Element, resSumFor);
    return;
  }
  resSumOff();
  // board round 8: a player's name (every pile as a number) and the phase
  // icons (the step in words) — ui/infotip.ts; a tap pins the same window
  const tipEl = pointerCanHover() ? tipTarget(e.target as Element) : null;
  if (tipEl) {
    tipAt(e.target as Element, tipFor);
    // the token corner is a tip target AND holds cards: a token under the
    // cursor still zooms (checkpoint 4), the tip beside the corner
    if (tipEl.dataset['tip'] === 'tokens') zoomAt(e.target as Element); else zoomOff();
    return;
  }
  if (pointerCanHover()) tipAt(null, tipFor);
  if (pointerCanHover()) zoomAt(e.target as Element); else zoomOff();
});

document.addEventListener('mouseout', e => {
  const ping = (e.target as HTMLElement).closest('[data-ping]') as HTMLElement | null;
  if (!ping) return;
  for (const el of document.querySelectorAll('.pinghl')) el.classList.remove('pinghl');
});

// the cursor leaving the window fires no mouseover, so drop the hover set here
document.addEventListener('mouseleave', () => { setHoverArrows(null); hideHoverTip(); zoomOff(); resSumOff(); tipAt(null, tipFor); });
/** the resource window's content for a seat. A function
 * DECLARATION: renderNow hands it over, and may run before this line has */
function resSumFor(seat: number): ReturnType<typeof resourceSummary> | null {
  return h.state?.players[seat as Seat] ? resourceSummary(q(), seat as Seat) : null;
}
/** the info tip's content for a target (ui/infotip.ts): a name's piles, or
 * the phase icons' caption. A function DECLARATION, like resSumFor */
function tipFor(el: HTMLElement): string | null {
  const s = h.state;
  if (!inGame || !s) return null;
  if (el.dataset['tip'] === 'phase') return `<div class="tipline">${esc(phaseCaption())}</div>`;
  // the token corner's summary, as this paint drew it (tokenTipHtml)
  if (el.dataset['tip'] === 'tokens') return el.querySelector('template.toktip')?.innerHTML.trim() || null;
  // a player's badges, in words (owner 2026-11-10: icons at the table, the
  // full text on hover — pages/profile.ts seatBadgeHtml)
  if (el.dataset['tip'] === 'badge') return seatBadgeTipHtml(NET?.badges[Number(el.dataset['p'])] ?? null) || null;
  // report #380: the life total's own list of this game's life changes,
  // read off the log as far as the beats have told it (ui/lifelog.ts)
  if (el.dataset['tip'] === 'life') {
    const p = Number(el.dataset['p']) as Seat;
    const pl = s.players[p];
    if (!pl) return null;
    const told = h.log.slice(0, Math.max(0, h.log.length - heldLines(beatQueue, Date.now())));
    return lifeTipHtml(esc(pl.name), pl.life - (lifeHeldNow.get(p) ?? 0),
      lifeHistory(told, s.players.map(x => x.name))[p] ?? [], esc);
  }
  if (el.dataset['tip'] !== 'counts') return toolTipHtml(el.dataset['tip'] ?? '');
  const p = Number(el.dataset['p']) as Seat;
  const pl = s.players[p];
  if (!pl) return null;
  return countsTipHtml({
    name: esc(pl.name), hand: pl.hand.length, deck: deckLeft(s, p), recycled: recycledLeft(s, p),
    bin: pl.bin.length, cache: cacheOf(p).length, shared: s.mode !== 'constructed',
    // (owner 2026-11-03: superfluous popup text goes — the table already says
    // deck and recycle pile; the paragraph about the mark under it is gone)
    ...(s.mode === 'draft' ? { pack: s.packs[p]?.length ?? 0 } : {}),
  });
}
// the zoom follows what is under the cursor, not which edges it crossed
// (ui/zoom.ts zoomCheck): at most once a frame, and only a mouse
let zoomFrame = 0;
document.addEventListener('pointermove', e => {
  zoomNotePointer(e.clientX, e.clientY);
  resSumNotePointer(e.clientX, e.clientY);
  tipNotePointer(e.clientX, e.clientY);
  if (zoomFrame || e.pointerType !== 'mouse' || dragActive()) return;
  zoomFrame = requestAnimationFrame(() => { zoomFrame = 0; zoomCheck(); });
}, { passive: true });

/*
 * THE CARD ZOOM, ROUND 4 (owner 2026-09-26) — what the big copy shows that
 * the small table card cannot:
 *
 *  - *"Modded cards don't show the attached mods! … that mod should peek out
 *    under the card according to the augment/graft anchor."* The same strips,
 *    from the same builder, as the rail (modStripsHtml → inspect.ts modStrips,
 *    each cut at its own card's symbol). A unit's `+Name` chips go, since the
 *    strips say it.
 *  - *"I'd love for them to almost feel like dice on the card, but only on the
 *    art area."* Every chip the unit wears, UNFOLDED — the table folds to one
 *    line and a "+N"; the zoom has the room, so nothing hides behind
 *    a tooltip. style.css lays them out as dice.
 *
 * Only a card with a live source is rebuilt: a unit (keyed by its motion key,
 * so a revealed card or a decision button that merely NAMES an entity is not
 * mistaken for it), a hand card, a stack item. Anything else keeps the chips
 * it already had, laid out the same way.
 */
/** style.css `.modstrip { --modpeek: .16 }` — the cut for a mod with no
 * measured anchor. Only used to size the zoom box; the stylesheet draws it. */
const MOD_PEEK_FALLBACK = 0.16;
/** where a rules box starts on a scan with no reading of its own (a token):
 * the median of the 505 read by bot/pipeline/read_text_boxes.py, 813 of 1000 */
const TEXT_TOP_FALLBACK = 0.813;
function decorateZoom(src: HTMLElement, copy: HTMLElement): { extraH?: number } | void {
  // the counter dial is answered on the table card; the zoom is for reading
  copy.querySelector('.ctrbox')?.remove();
  // CT-408: the read of a token or resource a finger's tap armed carries its button
  if (ui.tapGo && tapGoKeyOf(src) === ui.tapGo.key) copy.insertAdjacentHTML('beforeend', zoomGoHtml(ui.tapGo));
  let badges: Badge[] | null = null;
  let mods: ModStripSource[] = [];
  const eid = src.dataset['previd'];
  const u = eid !== undefined && src.dataset['anim'] === `e${eid}` ? h.state.entities[Number(eid)] : undefined;
  // the live P/D plate follows the printed pair, which a name-bar glyph pushes left
  const pname = src.dataset['prev'];
  if (pname && nameBarIcon(pname)) copy.classList.add('nbicon');
  if (u) {
    badges = unitBadges(u, { inert: src.dataset['act'] === undefined, zoom: true });
    // its rules are OFF: grey what is off and say so across it. The box
    // starts at a different height on every scan (bot/pipeline/
    // read_text_boxes.py → the catalogue's textTop). Report #208: attributes
    // and abilities are different things — attributes off greys the type
    // bar only, abilities off the text box below it (inspect.ts suppressionBand).
    const sup = q().suppressionOf(u);
    const off = suppressionNote(sup);
    const band = suppressionBand(sup, rowFor(u.card)?.textTop ?? TEXT_TOP_FALLBACK);
    if (off && band) {
      copy.classList.add('zsupp');
      copy.style.setProperty('--tbtop', String(band.top));
      if (band.bottom !== null) copy.style.setProperty('--tbbot', String(band.bottom));
      copy.insertAdjacentHTML('beforeend',
        `<div class="zoomsupp band-${band.kind}"><span>${esc(off.banner)}</span></div>`);
    }
    mods = modsOf(u).map(modSource);
  } else if (src.dataset['act'] === 'hand') {
    const p = Number(src.dataset['p']) as Seat, i = Number(src.dataset['i']);
    const n = h.state.players[p]?.hand[i];
    if (n && n !== HIDDEN_CARD) {
      const xrows = xPreviewFor(n, p);
      const offers = handOffers(legalFor(p), i);
      badges = handBadges(n, offers, xrows);
      // CT-288 (#211): a card with no ring says why, under the zoom — the one
      // surface both a hover and a finger's tap (#201) reach (handWhy)
      const why = handWhy(p, i);
      if (why) copy.insertAdjacentHTML('beforeend', `<div class="zoomhang handwhy">${esc(why)}</div>`);
    }
  } else if (src.dataset['cslot'] !== undefined) {
    // CT-551/report #364: a cache thumb on the table wears its chip beside the
    // card (regionCacheHtml), not in it — the zoom puts the same chip on the
    // copy, so the ⏳ count, waiting, ✓ free or ⚡ turn survives the hover
    const [p, i] = src.dataset['cslot'].split(':').map(Number) as [Seat, number];
    if (cacheOf(p)[i]) badges = [cacheChip(p, i)];
  } else if (src.dataset['prevstack'] !== undefined) {
    const id = Number(src.dataset['prevstack']);
    const sit = stackItemById(id);
    mods = sit?.mods ?? [];
    // #188: the stack card's chips, unfolded as dice like a unit's
    if (sit) badges = stackBadges(sit, h.state);
    // the zoom is drawn over the strip's caption, so it carries its own: this
    // card's verb, name, who and targets — and, on a Franken-card, whose text
    // it is (zoom.ts keeps a `.zoomhang` on screen)
    const rows = visualStack();
    const row = rows.find(r => r.item.id === id);
    if (row) {
      const cap = rowCaption(row, rows, { mySeat: NET ? NET.seat : null, names: h.state.players.map(p => p.name) });
      copy.insertAdjacentHTML('beforeend',
        `<div class="zoomhang ${captionClass(cap)}">${captionBody(cap, effectFace(row.item, h.state)?.from)}</div>`);
    }
  }
  // the table's own small strips (fieldMods) are in the copy: the zoom hangs
  // its own, at its own size, below
  copy.querySelector(':scope > .fieldmods')?.remove();
  copy.classList.remove('modded');
  if (!u && src.dataset['act'] === 'token') {
    const tok = h.state.entities[Number(src.dataset['id'])];
    if (tok) mods = modsOf(tok).map(modSource);
  }
  const strip = copy.querySelector('.badges');
  // the damage marker is a die too — a red one, first
  const dmg = copy.querySelector('.dmg');
  const dice = (dmg ? `<span class="badge dmg">${dmg.innerHTML}</span>` : '')
    + (badges ? badges.map(badgeSpan).join('') : strip ? strip.innerHTML : '');
  strip?.remove();
  dmg?.remove();
  if (dice) copy.insertAdjacentHTML('beforeend', `<div class="zoomdice">${dice}</div>`);
  if (!mods.length) return;
  copy.classList.add('zoommodded');
  copy.insertAdjacentHTML('beforeend', `<div class="zoommods">${modStripsHtml(mods)}</div>`);
  // how far the strips hang below the card, as a fraction of its height
  return { extraH: modStrips(mods).reduce((n, m) => n + (m.peek ?? MOD_PEEK_FALLBACK), 0) };
}
setZoomDecorator((src, copy) => {
  const r = decorateZoom(src, copy);
  markZoomOwner(src, copy);
  if (readMenuArmed) hangReadMenu(src, copy);
  const panel = zoomPanelHtml(src);
  return { ...(r ?? {}), ...(panel ? { panel } : {}) };
});

/**
 * BOARD ROUND 8, CHECKPOINT 4 — THE CURRENT-TEXT PANEL BESIDE EVERY ZOOM
 * (owner, 2026-10-29). The rail used to hold "an explicit view of the exact
 * text of the card, including shared attributes, granted abilities, full graft
 * effects and a breakdown of the power/defense"; the rail went in round 8 and
 * the box went with it. It comes back beside the zoom, ALWAYS — an unchanged
 * unit too, "so that players know where to look and what it means" (the
 * round's first plan said "only when it adds something"; this supersedes it).
 *
 * The same builders the rail used (focusHtmlFor), without the art the zoom
 * already shows: a live entity's box and its mods' names; the ability on the
 * stack; a hand card's live X and its printed box; any other face its printed
 * box. Not a resource (the resource window is its read) or a card back.
 */
function zoomPanelHtml(src: HTMLElement): string | null {
  if (!inGame || !h.state) return null;
  if (src.classList.contains('rescard') || src.dataset['act'] === 'res') return null;
  const ref = src.dataset['previd'] ?? (src.dataset['act'] === 'token' ? src.dataset['id'] : undefined);
  const u = ref !== undefined ? h.state.entities[Number(ref)] : undefined;
  if (u) {
    if (faceOf(u) === HIDDEN_CARD) return null;
    const box = entityTextBox(q(), u);
    return `${textBoxHtml(box)}${modNamesHtml(modsUnnamedBy(box, modsOf(u)))}`;
  }
  if (src.dataset['prevstack'] !== undefined) return previewStackHtml(Number(src.dataset['prevstack']), { noFace: true }) || null;
  const name = src.dataset['prev'];
  if (!name || name === HIDDEN_CARD) return null;
  const xrows = src.dataset['act'] === 'hand' ? xPreviewFor(name, Number(src.dataset['p']) as Seat) : null;
  return `${xrows ? xRowsHtml(name, xrows) : ''}${textBoxHtml(printedTextBox(name))}`;
}

/* BOARD ROUND 8 — A FINGER'S CARD MENU. The rail drew the card menu (details
 * & rulings, Ask the judge, auto-yield, propose a fix) under the card a tap
 * put there: the iPad's right-click (2026-09-05). The rail is gone, so the
 * menu hangs under the READ a tap opens instead — a hand or cache card's
 * (#201, tapOnlyReads), or any card whose tap moved nothing (the click
 * listener above) — the same list the right-click opens (cardMenuForEl). The
 * zoom layer takes no pointer events, so its entries are pressed the way
 * CT-408's button is: ui/touch.ts asks tapgo.ts zoomHangHit when the finger
 * that landed on one lifts, and hands it to zoomGo above. Only a TAP's read
 * carries it: a held peek ends when the finger lifts, so there would be no
 * second touch to press anything with. Pinned by test/273 and test/715. */
let readMenuArmed = false;
/** the entries the read on screen offers; `data-zmi` indexes into it */
let readMenuItems: MenuItem[] = [];

/** the card menu a right-click on `t` opens — null for a card back, which
 * offers the table's menu instead (CR D6.15/BL-20; the contextmenu handler) */
function cardMenuForEl(t: HTMLElement): MenuItem[] | null {
  const id = t.dataset['previd'] !== undefined ? Number(t.dataset['previd']) : undefined;
  // CR D6.8: the face, as the right-click names it
  const en = id !== undefined ? h.state.entities[id] : undefined;
  const name = id !== undefined ? (en && faceOf(en)) : t.dataset['prev'];
  if (!name || name === HIDDEN_CARD) return null;
  const sid = t.dataset['act'] === 'stackitem' ? Number(t.dataset['id'])
    : t.dataset['prevstack'] !== undefined ? Number(t.dataset['prevstack']) : undefined;
  return cardMenuItems(name, id, sid);
}

/** the entries, as the read hangs them under the card (pure markup) */
function readMenuHtml(items: readonly MenuItem[]): string {
  return `<div class="zoommenu">${items.map((it, i) =>
    `<span class="zmi" data-zmi="${i}">${iconizeText(it.label)}</span>`).join('')}</div>`;
}

/** hang the menu under the read: inside the hang the copy already has (a hand
 * card's why, a stack card's caption, CT-408's button), so the two stack
 * instead of overlapping — every hang sits at the same spot under the card */
function hangReadMenu(src: HTMLElement, copy: HTMLElement): void {
  const t = src.closest('[data-prev], [data-previd], [data-prevstack]') as HTMLElement | null
    ?? src.querySelector<HTMLElement>('[data-prev], [data-previd], [data-prevstack]');
  const items = t ? cardMenuForEl(t) : null;
  readMenuItems = items ?? [];
  if (!items?.length) return;
  const hang = copy.querySelector<HTMLElement>(':scope > .zoomhang');
  if (hang) hang.insertAdjacentHTML('beforeend', readMenuHtml(items));
  else copy.insertAdjacentHTML('beforeend', `<div class="zoomhang zoommenuhang">${readMenuHtml(items)}</div>`);
}

/** open a finger's read on `el` with the card menu under it (tapRead) */
function menuRead(el: Element | null, at: { x: number; y: number }): boolean {
  readMenuArmed = true;
  try { return tapRead(el, at); } finally { readMenuArmed = false; }
}
// a scroll moves the card out from under its zoom — except the rail's own
window.addEventListener('scroll', e => {
  const t = e.target;
  if (t instanceof Element && t.closest('.side')) return;
  zoomOff();
  resSumOff();
}, { passive: true, capture: true });
// a click, a scroll or a keypress means the player is doing something else
document.addEventListener('pointerdown', hideHoverTip, { passive: true });
document.addEventListener('keydown', hideHoverTip);
/*
 * CR D6.17 — WHY THIS ONE IS NOT `hideHoverTip` BARE.
 *
 * It used to be, and the tooltip then never appeared on the first landing on a
 * card. Measured in headless Chrome: 0 of 4 units, not intermittent. The
 * owner's "I often have to move my mouse several times to get it to show up"
 * is the workaround, not a description of flakiness — a second mouseover on a
 * card whose focus key has not changed takes the `key === hoverKey` early
 * return in `armHoverTip`, and so is the first arm that nothing cancels.
 *
 * The cause: ONE mouseover does both jobs. It arms the 550ms dwell, and then
 * `showFocus` → `paintFocus(fresh)` → `scrollFocusToBottom` assigns
 * `#preview.scrollTop` — three milliseconds later a `scroll` event fires,
 * capture-phase reaches `window` (capture reaches the window even though
 * `scroll` on an element does not bubble), and the timer is cleared. The
 * deferred `img.onload` re-drops in `scrollFocusToBottom` fire more of them,
 * later, which is where the appearance of randomness came from.
 *
 * A scroll hides the tip because the player is doing something else, and
 * concretely because the card the tip describes has moved out from under the
 * cursor. So ask exactly that: a scroll in a container that does not CONTAIN
 * the hovered card cannot have moved it, and is not the player walking away
 * from it either — the side rail scrolling is the client talking to itself.
 * A document-level scroll (`e.target` is the document, not an Element) moves
 * everything and still hides.
 */
window.addEventListener('scroll', e => {
  // the RULE is in ui/inspect.ts, where test/199 can reach it; this line is
  // the wiring, and the browser is what proves the wiring
  const t = e.target;
  if (scrollHidesHoverTip(t instanceof Element ? t : null, hoverEl)) hideHoverTip();
}, { passive: true, capture: true });

// Autoplay policy: samples can only be warmed once the page has seen a
// gesture. Any click or key anywhere counts, and priming is a no-op after the
// first, so this costs one branch per event forever after.
document.addEventListener('pointerdown', primeAudio, { passive: true });
document.addEventListener('keydown', primeAudio);

/* ── Report D2 (2026-10-16): the "Yes, activate" bar is MODAL ─────────────
 *
 * Discord: "When you are asked a safety question … it should not be possible
 * to do anything else but answer that question. We had it twice that we
 * wanted to choose a target because we did not notice the safety question and
 * ended up (casting / activating) the thing we wanted to choose as a target
 * instead." The owner's ruling: "The only ways to say "yes, activate" should
 * be clicking the SAME unit/thing again or clicking the Yes or hitting enter.
 * Otherwise, it should do nothing." Its No button and Escape still cancel.
 *
 * So while it is on screen every input path asks `actBarUp()` first — the
 * click listener (`actBarClick`), drag (`dragPlanFor`), the right-click menu
 * and the hotkeys — and a refused input nudges the bar so it is noticed.
 *
 * ONLY this bar. The done-planning, pass and end-deployment bars are left as
 * they were: the resource, cached card or token each one names is how you
 * answer its "go back and do it", so a click on the board is their Go back.
 */
let actNudge = 0;
/** the bar is up and on screen (a playback paints over it) */
function actBarUp(): boolean {
  return inGame && !!ui.confirmAct && !playbackNow;
}
/** an input the bar refused: say so on the bar (two alternating classes, so
 * every refusal restarts the animation) */
function nudgeAct(): void { actNudge++; render(); }
/** "Yes, activate" — the button, Enter, or the same unit clicked again */
function confirmActivation(): void {
  const a = ui.confirmAct;
  ui.confirmAct = null;
  if (a) {
    act({ type: 'activateAbility', seat: a.seat, entityId: a.entityId,
      abilityIndex: a.abilityIndex, ...(a.via ? { via: a.via } : {}) });
  }
}
/** spec 27: the multiplayer board's own buttons; true when this took the click */
function tableButton(btn: HTMLElement): boolean {
  const b = btn.dataset['btn'];
  if (!b || !b.startsWith('t') || !['tfocus', 'tcarry', 'tdrop', 'tlock', 'tready', 'tstart', 'tstage', 'tagain', 'tagainjoin', 'tresclose', 'tresopen'].includes(b)) return false;
  if (b === 'tagain') { NET?.sendMsg({ t: 'table', op: 'again' }); return true; }
  if (b === 'tagainjoin') {
    if (tableAgainRoom) location.search = `?ws=1&room=${encodeURIComponent(tableAgainRoom.room)}&mode=${encodeURIComponent(tableAgainRoom.mode)}`;
    return true;
  }
  if (b === 'tresclose') { if (h?.state) tbl.shutResults(h.state); render(); return true; }
  if (b === 'tresopen') { tbl.openResults(); render(); return true; }
  if (b === 'tstage') { if (h?.state) tbl.openStage(h.state); render(); return true; }
  if (b === 'tready') { uiError = ''; NET?.sendMsg({ t: 'table', op: 'ready', on: btn.dataset['on'] === '1' }); return true; }
  if (b === 'tstart') { uiError = ''; NET?.sendMsg({ t: 'table', op: 'start' }); return true; }
  if (!NET || !h.state) return true;
  const me = NET.seat;
  if (b === 'tfocus') { tbl.pickFocus(Number(btn.dataset['p']), h.state); render(); return true; }
  if (b === 'tcarry') { tbl.carry(Number(btn.dataset['id'])); render(); return true; }
  if (b === 'tdrop') {
    const id = tbl.carried();
    if (id !== null) tbl.setIntent(h.state, me, id, Number(btn.dataset['to']));
    render();
    return true;
  }
  if (b === 'tlock') { act(tbl.intentsAction(h.state, me)); return true; }
  return true;
}

/** a click while the bar is up; true when this took it */
function actBarClick(target: HTMLElement): boolean {
  if (!actBarUp()) return false;
  const btn = target.closest('[data-btn]') as HTMLElement | null;
  const b = btn?.dataset['btn'];
  if (b === 'actconfirm' || b === 'actcancel') return false;   // the bar's own two answers
  // the nearest [data-act], as handleAction reads it — a hand card or a slot
  // inside the unit's area is not the unit
  const t = btn ? null : target.closest('[data-act]') as HTMLElement | null;
  if (t?.dataset['act'] === 'unit' && Number(t.dataset['id']) === ui.confirmAct!.entityId) {
    confirmActivation();
    render();
    return true;
  }
  nudgeAct();
  return true;
}

/** this click put away a held CT-408 button — a handler that skips its
 * repaint must repaint after all, or the button stays drawn */
let tapGoDropped = false;

// spec 27: drag a unit into a neighbour's region to attack it
tbl.installIntentDrag(() => (tbl.isTableGame(h?.state) ? h.state : null), () => NET?.seat ?? null, () => render());

document.addEventListener('click', e => {
  tipClick(e.target as Element);   // a pinned info tip drops on any other click
  if (actBarClick(e.target as HTMLElement)) return;
  const btn = (e.target as HTMLElement).closest('[data-btn]') as HTMLElement | null;
  // CT-408: a held cast or activation lasts until the next click that is not its button
  tapGoDropped = !!ui.tapGo && btn?.dataset['btn'] !== 'tapgo';
  if (tapGoDropped) ui.tapGo = null;
  if (btn) { handleButton(btn, e as MouseEvent); return; }
  // outside a game (home screen / kicked screen) a stray click must not
  // trigger the game render() — it would paint a board over the UI.
  if (!inGame) return;
  // …and nor may it in a WAITING room (the constructed deck lobby, CR D8.2's card
  // lobby): there is no board to deselect, and the repaint rebuilt the page
  // under the pointer — so clicking into the card search or the deck-link box
  // lost focus the moment it was given (owner, 2026-09-18). The draft lobby's
  // own controls are all buttons and are handled above.
  if (NET?.waiting) { if (roomClickedAway()) renderWaiting(); return; }
  const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!t) {
    // A click INSIDE a dialog that hit nothing clickable is not a board click:
    // repainting here rebuilt the dialog under the pointer, which blurred the
    // text box you had just clicked into and threw the list back to the top
    // (owner, 2026-09-05: "clicking anywhere resets the scroll and focus").
    // A click on the SCRIM — the overlay itself, outside its box — closes the
    // topmost dialog, the same rung Escape would take.
    const target = e.target as HTMLElement;
    const scrim = target.closest('.overlay') as HTMLElement | null;
    if (scrim) {
      if (target === scrim) { ui.menu = null; closeTopOverlay(); render(); }
      return;
    }
    ui.menu = null; render(); return;
  }
  handleAction(t, e as MouseEvent);
});

/** Back to the home screen from anywhere: the page reloads on the bare path,
 * which drops the room, the replay, the watch — whatever the query held. */
function goHome(): void {
  location.href = location.pathname;
}

/** What the home screen's buttons (pages/home.ts handleHomeButton) borrow
 * from here: the error line, which the board shares, and the repaints. */
const HOME_HOST: HomeButtonHost = {
  rerender: () => renderHome(),
  setError: msg => { uiError = msg; },
  get importRepaint() { return NET ? render : renderHome; },
};

/** The waiting rooms' buttons: bring the deck or the card, leave, copy the
 * share link. (The home screen's are pages/home.ts handleHomeButton, since
 * BL-63.) Nothing here repaints the BOARD — each one sends, navigates away or
 * copies — so the caller stops when one of these claims the click. */

function handleRoomButton(b: string | undefined, btn: HTMLElement): boolean {
  if (b === 'deckjoin') { roomChange.endChange(); NET?.sendJoin(true); return true; }
  if (b === 'singlejoin') { roomChange.endChange(); if (NET) { NET.singleArmed = true; NET.sendJoin(); } return true; }
  if (b === 'room-change') {
    if (NET) roomChange.startChange(NET.room, { deck: chosenDeck(), card: sc.chosen() });
    renderWaiting();
    return true;
  }
  if (b === 'room-keep') {
    // the picker moved the browser's choice; put back the one that is in, so
    // a reconnect's join and the next room open on it
    const kept = NET ? roomChange.changing(NET.room) : null;
    roomChange.endChange();
    if (kept?.deck) chooseDeck(kept.deck);
    if (kept?.card) sc.choose(kept.card);
    renderWaiting();
    return true;
  }
  if (b === 'gohome') { goHome(); return true; }
  if (b === 'copylink') {
    // both clipboard paths and no repaint — see copyText in ui/util.ts
    copyText(btn.dataset['link']!, document.querySelector('.sharelink'), btn);
    return true;
  }
  return false;
}

/** A board button's handler. The click handler repaints the board after every
 * one of these — the one decision a handler owns is whether that repaint is
 * wanted. `'no-repaint'` says it is not: either the reply to a send will paint
 * (undo, the judge, a bug report) or the handler painted by hand. Everything
 * else mutates and lets the shared render() show the result. */
type BtnHandler = (btn: HTMLElement, e: MouseEvent) => void | 'no-repaint';

/**
 * CR D2.2: arm one of the two standing promises.
 *
 * [59] the pass that arms the chip is the one going out for THIS state — the
 * latch (UiState.sentFor, set by NetBackend.do) is what stops the chip's own
 * auto-pass adding a second one on the very next paint.
 *
 * CR D1.3, D2.2: what "this window looked like" is ONE definition (ui/battle.ts
 * armSnapshot), taken here and NOWHERE ELSE. The earlier version re-took it at every window
 * the chip declined; that made the baseline a running diff and left the scope
 * unbounded, which is exactly what stopped "pass through the stack" from being
 * expressible. The mode rides on the same arm, so a release can never be asked
 * of a promise that was not made.
 */
function armPass(mode: PassMode): void {
  ui.passMode = mode;
  const snap = armSnapshot(h.state, NET ? NET.legal : []);
  ui.autopassStack = snap.armedStack;
  ui.autopassSig = snap.armedSig;
  ui.autopassItems = snap.armedItems;
  ui.autopassOpts = snap.armedOpts;
  ui.autopassPhase = snap.armedPhase;
  ui.autopassRound = snap.armedRound;
  // the server hears the arm BEFORE the pass that follows it, so the clock is
  // already stopped for the window that pass opens
  syncPassAll();
}

/** Pass / Pass through stack / Pass all: the one pass that costs something
 * asks first, whichever button started it. */
function passClick(mode: 'pass' | PassMode): void {
  const s = h.state;
  // C5, rewritten for [66]: "The UI is reminding me I have unused tokens at
  // EVERY chance it has… It should just be right at the end before moving to
  // Regroup." The guard used to fire on any pass while a castable token was
  // in hand, which during a busy battle is every window — so it stopped being
  // information and became a second click on the Pass button.
  //
  // Regroup is the ONLY step that erases spell tokens (CR 506.2), so the pass that
  // reaches it is the only pass that costs anything. passEndsBattlePhase
  // (ui/battle.ts) derives that from the engine's own transition and is
  // tested there.
  if (s.priority !== null && passEndsBattlePhase(s, s.priority)
    && castableTokenCount(s.priority) > 0) {
    ui.confirmPass = mode;
    return;
  }
  if (mode !== 'pass') armPass(mode);
  act({ type: 'passPriority', seat: s.priority! });
}

/** The seat declaring an attack now: in a shared region every attacker declares
 *  its own formation, so it is yours while yours is still open. */
function atkSeat(): Seat {
  const b = h.state.battle!;
  if (!b.attackers) return b.attacker;
  // a player only ever declares their own formation, never another attacker's
  if (NET && !bothSeats()) return NET.seat;
  const open = b.attackers.filter(x => !b.declared?.includes(x));
  return open[0] ?? b.attacker;
}

/** CR D1.3a: the plan being built holds only units this declaration can take — a unit
 *  left in it from an earlier battle (or since lost) is dropped before it is sent or added to */
function pruneFormation(): void {
  const ok = new Set(formationCandidates(h.state, atkSeat()));
  ui.columns = ui.columns.map(c => (c ? c.filter(id => ok.has(id)) : c));
  ui.backOnly = ui.backOnly.filter(id => ok.has(id));
}

/** CR 903.4: is `seat` building an attacking formation now? In a shared region
 *  every attacker is, until theirs is declared. */
function declaringNow(seat: Seat): boolean {
  const b = h.state.phase === 'battle' ? h.state.battle : null;
  if (!b || b.step !== 'declare') return false;
  return b.attackers ? b.attackers.includes(seat) && !b.declared?.includes(seat) : b.attacker === seat;
}

/** [69] send the attack that has been built, riders and all */
function declareBuiltAttack(): void {
  const s = h.state;
  if (!s.battle || s.battle.step !== 'declare') return;   // the window moved
  pruneFormation();
  const cols = ui.columns.filter(c => c.length);
  act({ type: 'declareAttack', seat: atkSeat(), columns: cols, spellTokens: ui.spellTokens.slice() });
  // CT-554 / report #375: sending is not landing. act() only puts the intent
  // on the wire, so the plan stays drawn until a state says the declare step
  // is over (dropLandedAttack) — clearing it here showed the attackers back
  // in In Play until the server answered, and lost the plan on a refusal.
  if (!uiError) { ui.carrying = null; ui.attackSent = declareKey(); }
}

/** which declare step this is: '' outside one. A round-2 (counter)attack's
 * declare step has another key than the round-1 one before it. */
function declareKey(): string {
  const s = h.state, b = s.battle;
  return b?.step === 'declare' ? `${s.turn}:${b.round}:${b.attacker}:${b.region}` : '';
}

/** CT-554: the sent attack LANDED (its declare step is over, or the battle
 * is) — only now drop the formation that produced it. Runs before the
 * counterattack prefill and ensureBlockKeys, so neither ever starts from an
 * attack plan that has already been declared. */
function dropLandedAttack(): void {
  if (!ui.attackSent || ui.attackSent === declareKey()) return;
  ui.attackSent = '';
  ui.columns = []; ui.backOnly = []; ui.spellTokens = []; ui.rideAnswered = false;
}

/** CT-298: put every sent spell token a counterattack owes into the ride list
 * (ui/battle.ts ridableTokens — in round 2 exactly the sent ones still here) */
function addOwedRiders(): void {
  const b = h.state.battle;
  if (!b) return;
  for (const id of ridableTokens(h.state, atkSeat())) if (!ui.spellTokens.includes(id)) ui.spellTokens.push(id);
}

/** [67] send the block declaration that has been built, riders and all */
function declareBuiltBlocks(): void {
  const s = h.state;
  if (!s.battle || s.battle.step !== 'blocks') return;   // the window moved
  const blocks = blockPlan();
  // the bar disables the button, and Enter honours `disabled` — this is
  // the belt to that braces, so no path can send a declaration the engine has
  // already told us it will refuse.
  const duty = blockPlanIssue(s, s.battle!.defender, blocks);
  if (duty) { uiError = duty; render(); return; }
  // CR 610.3: one list on the board, two fields in the action. splitCounterattack
  // (ui/battle.ts) is the only place that split is made, so the log line and
  // the reachability ledger see the tokens the player actually picked.
  const { send, spellTokens } = splitCounterattack(s, ui.send);
  // [77] …and the same question about EVERY other block rule, asked before
  // the action goes anywhere. A refusal now keeps the parts of the plan the
  // engine would take and clears only the units it named — the whole of
  // ledger #77. blockVerdict (ui/battle.ts) is a read of the engine's own
  // validator, exactly as blockPlanIssue is; it never invents a rule.
  const verdict = blockVerdict(s, s.battle!.defender, blocks, send, spellTokens);
  if (verdict) {
    ui.blockRefusal = verdict;
    ({ columns: ui.columns, left: ui.blockLeft } = buildOfPlan(verdict.keep.blocks));
    ui.backOnly = pruneBackOnly(ui.columns, ui.backOnly);
    ui.send = [...verdict.keep.send, ...verdict.keep.spellTokens];
    ui.carrying = null;
    // the reason belongs NEXT TO the units it is about, not in the generic
    // error slot at the far end of the bar — blockRefusalHtml prints it
    uiError = '';
    playCue('error');
    render();
    return;
  }
  ui.blockRefusal = null;
  act({ type: 'declareBlocks', seat: s.battle!.defender, blocks, send, spellTokens });
  if (!uiError) {
    // [77] over a socket the refusal has not arrived yet, so the plan is
    // held until an authoritative state says the declaration LANDED
    // (ensureBlockKeys). Hotseat has already applied it, so it goes now.
    if (NET) ui.blockSent = true;
    else { ui.columns = []; ui.blockLeft = 0; ui.backOnly = []; ui.send = []; ui.spellTokens = []; ui.rideAnswered = false; ui.counterAnswered = false; }
    ui.carrying = null;
  }
}

/** Confirm on the block bar: the questions it may ask, in order, then the declaration */
function confirmBuiltBlocks(): void {
  const s = h.state;
  const def = s.battle!.defender;
  // #281/#292 (owner, 2026-10-27): blockers set, units left over, none sent —
  // ask once whether any counterattack before the declaration goes. It comes
  // first, because the units it sends are what the ride question is about.
  if (shouldAskCounter(s, def, ui.columns.flat(), ui.send, ui.counterAnswered)) {
    ui.confirmCounter = def; return;
  }
  // [67] the counterattack's own ride question, gated by shouldAskSend —
  // which stays silent when there are no tokens, when the player has already
  // picked some, and (the rule, not politeness) when no UNIT is being sent,
  // because "they always need a unit to take them with them".
  if (shouldAskSend(s, def, ui.send, ui.rideAnswered)) {
    ui.confirmRide = def; return;
  }
  declareBuiltBlocks();
}

/** the memory aid: forget one card, or the whole strip. Decision logic is in
 * ui/inspect.ts — this only reads the live look and stores the answer. */
function forgetSeen(what: 'card' | 'all' | 'restore', i = 0): void {
  const seen = NET ? h.state.seenHand?.[NET.seat] : null;
  seenDrop = what === 'all' ? dismissSeenHand(seen)
    : what === 'restore' ? restoreSeenHand(seen, seenDrop)
      : dismissSeenCard(seen, seenDrop, i);
  saveSeenDrop();
}

/** Every board button by its data-btn name. The home screen's are
 * handleHomeButton (pages/home.ts), the waiting rooms' handleRoomButton; the
 * acct-/pg-/lobby- families dispatch to their own modules before this table is
 * consulted (handleButton). */
const BOARD_BTNS: Record<string, BtnHandler> = {
  settingsmenu: () => { settingsOpen = !settingsOpen; },
  // board round 8: a tap (or a click) on a player's name or the phase icons
  // pins the window a hover shows — no hover-only information (test/273)
  infotip: btn => { tipToggle(btn, tipFor); return 'no-repaint'; },
  // a finger opens (or closes) an invader pile with its count (invaderPileHtml)
  pilefan: btn => {
    const k = btn.dataset['pile'] ?? '';
    if (openPiles.has(k)) openPiles.delete(k); else openPiles.add(k);
  },
  pickhide: () => { pickHidden = true; },
  pickshow: () => { pickHidden = false; },
  pspick: psButton, pshide: psButton, psshow: psButton, psconfirm: psButton, pspile: psButton,
  cachespent: btn => {
    const p = Number(btn.dataset['p']) as Seat;
    if (showSpentCache.has(p)) showSpentCache.delete(p); else showSpentCache.add(p);
  },
  motiontoggle: () => { setMotionOn(!motionOn()); motionReset(); flashReset(); },
  // the captured frame is meaningless across a layout flip: every card moves
  soundtoggle: () => {
    const on = !soundOn();
    setSoundOn(on);
    // switching it ON plays the quietest cue as an audition: you find out both
    // that it works and how loud it is, without waiting for a phase to turn.
    if (on) { primeAudio(); playCue('priority'); }
  },
  undo: () => { NET?.undo(); return 'no-repaint'; },
  doneplan: btn => {
    const s = h.state;
    const p = Number(btn.dataset['p']) as Seat;
    const pl = s.players[p]!;
    const dormant = pl.resources.filter(r => r.state === 'dormant').length;
    // guard against accidentally skipping activations (playtest feedback: a
    // dormant board looks deceptively "ready")
    if (pl.activationsLeft > 0 && dormant > 0) ui.confirmDone = p;
    else act({ type: 'donePlanning', seat: p });
  },
  doneplanconfirm: btn => {
    ui.confirmDone = null;
    act({ type: 'donePlanning', seat: Number(btn.dataset['p']) });
  },
  doneplancancel: () => { ui.confirmDone = null; },
  donehaste: btn => {
    const seat = Number(btn.dataset['p']) as Seat;
    if (idleWithPlays(seat)) ui.confirmHaste = seat;
    else act({ type: 'doneHaste', seat });
  },
  hastecancel: () => { ui.confirmHaste = null; },
  hasteconfirm: () => {
    const seat = ui.confirmHaste;
    ui.confirmHaste = null;
    if (seat !== null) act({ type: 'doneHaste', seat });
  },
  pass: () => passClick('pass'),
  // CR D2.2: the owner's three buttons. `passall` keeps its handle because a
  // saved keybinding, a report and the ledger all name it.
  passstack: () => passClick('stack'),
  passall: () => passClick('all'),
  passcancel: () => { ui.confirmPass = null; },
  // CR 703.2a / CT-253: the hold toggle beside Pass (see holdPriorityButton)
  holdprio: () => { holdToggle = !holdToggle; },
  // CR D2.8/BL-30 — and neither of these is a rules event: one re-sends the
  // interrupted intent, the other drops the question and leaves the same
  // target pick open, which is what "rechoose targets" means when nothing has
  // been sent yet.
  allycancel: () => { ui.confirmTarget = null; },
  allyconfirm: () => {
    // ⚠ THE FLAG STAYS SET ACROSS THE `act`, and that is what lets the answer
    // through: the guard at act()'s door skips exactly the choice that is
    // already being confirmed (`!== a.choice`), so clearing it first would
    // simply re-ask the same question and the button would do nothing at all.
    // Measured, not reasoned about — that was this handler's first shape.
    const i = ui.confirmTarget;
    if (i !== null && h.state.decision) act({ type: 'decide', seat: h.state.decision.seat, choice: i });
    ui.confirmTarget = null;
  },
  passconfirm: () => {
    const mode = ui.confirmPass;
    ui.confirmPass = null;
    if (mode) {
      if (mode !== 'pass') armPass(mode);
      act({ type: 'passPriority', seat: h.state.priority! });
    }
  },
  // CR D5.4: an auto-pass is SCHEDULED now rather than sent on the spot, so
  // switching either of them off has to reach into the wait as well — the
  // whole point of the stop button is that this window becomes yours again.
  // BL-18: one ✕ for both promises, always on screen while either is armed.
  passallstop: () => { ui.passMode = null; cancelAutoPass(); syncPassAll(); },
  // CR D5.5/CT-28: jump to the live state. flushPace() renders on its own, and
  // the handler table's trailing render() is harmless on top of it.
  // CT-78: a moment you have already read is a moment you can put away
  glimpseclose: () => { dismissNotice(); },
  // CR D7.4a: the tokens are gone either way, so this only puts the notice away
  tokenlossclose: () => { tokenLossUp = null; },
  noticeclose: () => { barNotices = []; barNoticesUnder = null; },
  autopasstoggle: () => {
    localStorage.setItem('algoAutopass', localStorage.getItem('algoAutopass') === '1' ? '' : '1');
    cancelAutoPass();
  },
  // CR D2.5b. No `cancelAutoPass()` companion: the haste answer is not scheduled,
  // it has already gone out by the time this bar can be clicked. Turning the
  // bluff ON therefore governs the NEXT haste step, which is the only one it
  // can — and turning it OFF mid-step readies you on the very next paint.
  bluffhastetoggle: () => {
    localStorage.setItem('algoBluffHaste', bluffHasteOn() ? '' : '1');
  },
  'pg-reopen': () => { postGameHidden = false; },
  'trio-ok': () => { pendingTrio = null; },
  // the playback (2026-10-03): skip to its next stop, go on from one (report
  // #198), or watch it again
  playskip: () => { skipPacing(); },
  playagain: () => { NET?.watchAgain(); },
  donedeploy: btn => {
    // playtest: don't let a paid-for prophecy or a glimpsed card die in the
    // cache because deployment is the one step you click through fast.
    const seat = Number(btn.dataset['p']) as Seat;
    if (deployNeedsConfirm(seat)) ui.confirmDeploy = seat;
    else act({ type: 'doneDeploying', seat });
  },
  deploycancel: () => { ui.confirmDeploy = null; },
  deployconfirm: () => {
    const seat = ui.confirmDeploy;
    ui.confirmDeploy = null;
    if (seat !== null) act({ type: 'doneDeploying', seat });
  },
  actcancel: () => { ui.confirmAct = null; },
  // CT-408: the button a finger's tap left on a spell token or a resource
  tapgo: () => {
    const go = ui.tapGo;
    ui.tapGo = null;
    if (go && tapGoLive(go, legalFor(go.action.seat))) act(go.action);
  },
  actconfirm: () => { confirmActivation(); },
  skipattack: () => {
    if (myCounterPool()) return;   // CT-298: a living counterattack cannot be declined
    act({ type: 'declareAttack', seat: atkSeat(), columns: [] });
    ui.columns = []; ui.backOnly = []; ui.carrying = null; ui.spellTokens = []; ui.rideAnswered = false;
  },
  attackall: () => {
    // one click for the whole army: every eligible unit fronts its own
    // column (still adjustable before "Attack!"; playtest: 100 token clicks)
    // [127] CR D1.3a: "every eligible unit" is the same eligibility the ring and
    // the click use — ui/battle.ts formationCandidates. This used to re-derive
    // the region and the pool here and forgot {Alluring} while doing it, so
    // one click could build an attack the engine refuses whole.
    pruneFormation();
    const placed = new Set(ui.columns.flat());
    for (const id of formationCandidates(h.state, atkSeat())) {
      if (placed.has(id)) continue;
      // CT-192: a counterattack's emptied columns stay drawn — fill those
      // first (an ordinary build has none, so this is the old push)
      let ci = 0;
      while (ui.columns[ci]?.length) ci++;
      ui.columns[ci] = [id];
    }
    // CT-298: in a counterattack "everything" includes the sent spell tokens,
    // which must ride along (owner, 2026-10-16)
    if (myCounterPool()) addOwedRiders();
    ui.carrying = null;
  },
  // report #196: "counter attack with remaining" — every unit not already
  // blocking or sent, that the engine would take as a counterattacker
  // (ui/battle.ts sendableRest). Still adjustable before Confirm.
  sendrest: () => {
    const s = h.state;
    ui.send.push(...sendableRest(s, s.battle!.defender, [...ui.columns.flat(), ...ui.send]));
    ui.carrying = null;
  },
  // CT-192: a whole counterattack in one click — the shape REPLACES the build
  // (it is a shape of every sent unit), and is still adjustable before
  // "Attack!". ui/battle.ts counterShapes only offers formations the engine
  // takes.
  countershape: btn => {
    const pool = myCounterPool();
    const shape = pool ? counterShapes(pool).find(sh => sh.key === btn.dataset['shape']) : undefined;
    if (!shape) return;
    ui.columns = shape.columns.map(c => [...c]);
    ui.backOnly = [];
    addOwedRiders();   // CT-298: a whole counterattack carries its sent tokens too
    ui.carrying = null;
  },
  confirmattack: () => {
    // [69] the last thing between the formation and the declaration: if tokens
    // COULD ride along and none were picked, ask once. shouldAskRide
    // (ui/battle.ts) is the judgement — it says no when there are no tokens (so
    // this is never modal noise) and no once the question has been answered for
    // this attack (so Attack! is not a two-click button from then on).
    const s = h.state;
    const atk = atkSeat();
    if (shouldAskRide(s, atk, ui.spellTokens, ui.rideAnswered)) {
      ui.confirmRide = atk; return;
    }
    declareBuiltAttack();
  },
  // "Bring none" is the explicit answer the report asked for — it must be a
  // CHOICE the player makes, not the silent default that produced ten
  // token-less attacks in GETD. On the block side "none" means dropping the
  // tokens back out of the send list, leaving the counterattackers behind.
  ridenone: () => {
    const s = h.state;
    ui.rideAnswered = true; ui.confirmRide = null;
    if (s.battle?.step === 'blocks') {
      ui.send = splitCounterattack(s, ui.send).send;
      declareBuiltBlocks();
    } else { ui.spellTokens = []; declareBuiltAttack(); }
  },
  rideconfirm: () => {
    ui.rideAnswered = true; ui.confirmRide = null;
    if (h.state.battle?.step === 'blocks') declareBuiltBlocks(); else declareBuiltAttack();
  },
  // every token that may ride goes, and the declaration with them
  rideall: () => {
    const s = h.state;
    const seat = ui.confirmRide;
    ui.rideAnswered = true; ui.confirmRide = null;
    if (seat === null) return;
    if (s.battle?.step === 'blocks') {
      for (const id of sendableTokens(s, seat)) if (!ui.send.includes(id)) ui.send.push(id);
      declareBuiltBlocks();
    } else { ui.spellTokens = ridableTokens(s, seat); declareBuiltAttack(); }
  },
  ridecancel: () => { ui.confirmRide = null; },   // back to building, unanswered
  confirmblocks: () => { confirmBuiltBlocks(); },
  // the counterattack question's chips: each is one leftover unit, in or out
  // of the send list — the same list the board's send box shows
  countertoggle: btn => {
    const id = Number(btn.dataset['id']) as EntityId;
    const at = ui.send.indexOf(id);
    if (at >= 0) ui.send.splice(at, 1); else ui.send.push(id);
  },
  counterall: () => {
    const s = h.state;
    ui.send.push(...sendableRest(s, s.battle!.defender, [...ui.columns.flat(), ...ui.send]));
  },
  // "No counterattack" is an answer, and goes on to declare exactly the blocks
  // that were built; "Counterattack" goes on through the ride question
  counternone: () => {
    const s = h.state;
    ui.send = ui.send.filter(id => s.entities[id]?.kind === 'spellToken');
    ui.counterAnswered = true; ui.confirmCounter = null;
    confirmBuiltBlocks();
  },
  counterconfirm: () => {
    ui.counterAnswered = true; ui.confirmCounter = null;
    confirmBuiltBlocks();
  },
  countercancel: () => { ui.confirmCounter = null; },   // back to blocking, unanswered
  draftcommit: btn => {
    if (!ui.draftPack) return;
    keepDraftHandOrder(Number(btn.dataset['p']) as Seat);
    act({ type: 'draftCommit', seat: Number(btn.dataset['p']) as Seat, packIndices: ui.draftPack.slice() });
    if (!uiError) { ui.draftPack = null; }
  },
  bottomcommit: btn => {
    act({ type: 'bottomCards', seat: Number(btn.dataset['p']) as Seat, handIndices: ui.bottomPick.slice() });
    if (!uiError) { ui.bottomPick = []; ui.bottomFor = ''; }
  },
  decide: btn => { ui.boardPick = null; act({ type: 'decide', seat: h.state.decision!.seat, choice: Number(btn.dataset['i']) }); },
  boardpickback: () => { ui.boardPick = null; },
  // BL-25/CR D7.2 — the stepper. NONE of these three answers the decision: the
  // owner asked for All to jump the count "without auto submitting", and the
  // whole reason is that a unit with a lot of counters is exactly where you
  // want to see the number before you spend them. ui/inspect.ts says so in
  // the type (CounterStepperAction.submit is the literal false).
  // a counter cost built on the board: the dials move, only Pay answers
  ctrsub: btn => { ui.ctrSplit = stepSplit(h.state.decision, ui.ctrSplit, Number(btn.dataset['id']) as EntityId, 'sub'); },
  ctradd: btn => { ui.ctrSplit = stepSplit(h.state.decision, ui.ctrSplit, Number(btn.dataset['id']) as EntityId, 'add'); },
  ctrtog: btn => { ui.ctrSplit = stepSplit(h.state.decision, ui.ctrSplit, Number(btn.dataset['id']) as EntityId, 'toggle'); },
  ctrfill: () => { ui.ctrSplit = fillSplit(h.state.decision, ui.ctrSplit, true); },
  ctrnone: () => { ui.ctrSplit = fillSplit(h.state.decision, ui.ctrSplit, false); },
  ctrpay: () => {
    const dec = h.state.decision;
    const choice = splitChoice(dec, ui.ctrSplit);
    if (dec && choice) act({ type: 'decide', seat: dec.seat, choice });
  },
  ctrup: () => { ui.counterCount = counterStepperCount(h.state.decision, ui.counterCount, 'up').count; },
  ctrdown: () => { ui.counterCount = counterStepperCount(h.state.decision, ui.counterCount, 'down').count; },
  ctrall: () => { ui.counterCount = counterStepperCount(h.state.decision, ui.counterCount, 'all').count; },
  // the 'amount' shape (an effect that asks HOW MANY) has no unit to click,
  // so its confirm is a button — and it is the ONLY one of the four that acts
  ctrtake: () => {
    const dec = h.state.decision;
    const i = dec ? counterAmountIndex(dec, counterStepper(dec, ui.counterCount).count) : -1;
    if (i >= 0) act({ type: 'decide', seat: dec!.seat, choice: i });
  },
  // CT-34/CR D7.2e — the damage-split ticker. As with the counter stepper, −/+/All
  // move the dial and NOTHING ELSE: assigning combat damage is irreversible,
  // so the number is read before it is spent (StepperAction.submit is the
  // literal false). asgtake and asgdefault are the only two that act.
  asgup: () => { ui.assignCount = assignSplitStep(h.state.decision, h.state, ui.assignCount, 'up').count; },
  asgdown: () => { ui.assignCount = assignSplitStep(h.state.decision, h.state, ui.assignCount, 'down').count; },
  asgall: () => { ui.assignCount = assignSplitStep(h.state.decision, h.state, ui.assignCount, 'all').count; },
  asgtake: () => {
    const dec = h.state.decision;
    const sub = assignSplitSubmit(dec, assignSplitStepper(dec, h.state, ui.assignCount).count);
    if (sub.ok && sub.index >= 0) act({ type: 'decide', seat: dec!.seat, choice: sub.index });
    else if (sub.why) uiError = sub.why;
  },
  asgdefault: () => {
    const dec = h.state.decision;
    const i = assignSplitStepper(dec, h.state, ui.assignCount).defaultIndex;
    if (i >= 0) act({ type: 'decide', seat: dec!.seat, choice: i });
  },
  // CR D7.2, D7.2a — the numeric entry. −/+ and the quick picks MOVE the number and
  // nothing else, the same ruling the other two steppers carry in their types;
  // `numtake` is the only one that answers, and what it sends is the VALUE,
  // never an index, because that is what `kind: 'number'` means.
  // CR D7.2: `numDec()`, not `h.state.decision` — the same six handlers now serve
  // CR D7.2a's numeric question AND a variable cost's ramp, which is the whole
  // point of dressing the ramp as a numeric question instead of writing a
  // second stepper. Only `numtake` can tell them apart, and only because what
  // it SPENDS the number on differs.
  numup: () => { ui.numberCount = stepNumberEntry(numDec(), numberCount(), 'up').count; },
  numdown: () => { ui.numberCount = stepNumberEntry(numDec(), numberCount(), 'down').count; },
  numup10: () => { ui.numberCount = stepNumberEntry(numDec(), numberCount(), 'up10').count; },
  numdown10: () => { ui.numberCount = stepNumberEntry(numDec(), numberCount(), 'down10').count; },
  numquick: btn => {
    ui.numberCount = numberEntry(numDec(), Number(btn.dataset['n'])).value;
  },
  numtake: () => {
    if (ui.rampTo !== null) return;   // a ramp is already spending; one click, one run
    const dec = h.state.decision;
    // the typed box wins when it holds anything — it is the affordance that
    // makes an unbounded range reachable, and the dial is only its shortcut
    const box = (document.getElementById('num-entry') as HTMLInputElement | null)?.value ?? '';
    const want = box.trim() === '' ? numberCount() : Number(box);
    const sub = numberEntrySubmit(numDec(), want);
    if (!sub.ok) { if (sub.why) uiError = sub.why; return; }
    // CR D7.2b: a ramp's answer is not one `decide` carrying the value — it is one
    // `decide` per point, walked by startCostRamp against the engine's loop.
    if (costRamp(dec).active) startCostRamp(sub.choice);
    else act({ type: 'decide', seat: dec!.seat, choice: sub.choice });
  },
  /* BL-47: a click ADDS to the order and never sends — "✓ Confirm order" does.
   * The last one left is placed by itself (setOrderPicks). */
  orderpick: btn => {
    const dec = h.state.decision;
    if (!dec || dec.kind !== 'orderTriggers') return;
    const i = Number(btn.dataset['i']);
    const picks = orderPicks(dec);
    if (picks.includes(i)) return;
    setOrderPicks(dec, [...picks, i]);
  },
  /* BL-47: clicking a numbered pick takes it back — and every pick after it,
   * because those were placed relative to it. Clicking the auto-placed last one
   * changes nothing: it is placed again, there being nowhere else for it. */
  orderunpick: btn => {
    const dec = h.state.decision;
    if (!dec || dec.kind !== 'orderTriggers') return;
    const picks = orderPicks(dec);
    const at = picks.indexOf(Number(btn.dataset['i']));
    if (at >= 0) setOrderPicks(dec, picks.slice(0, at));
  },
  /* BL-47: "↺ Start over" — Escape is its shortcut */
  orderreset: () => { clearOrderPicks(); },
  /* BL-47: the one send, exactly the decide the last click used to make. The
   * picks stay on screen until the server answers (gcStaleUi drops them when
   * the question goes), and act()'s [59] latch stops a second Enter. */
  orderconfirm: () => {
    const dec = h.state.decision;
    if (!dec || dec.kind !== 'orderTriggers') return;
    const choice = orderPicks(dec).slice();
    if (choice.length !== dec.options.length) return;
    act({ type: 'decide', seat: dec.seat, choice });
  },
  /* #126: "an 'auto stack triggers' button that you can press when it doesn't
   * matter what order they go on the stack in." The identity permutation —
   * the order the game listed them in — sent as an ordinary answer.
   *
   * ⚠ IT IS A CLICK AND ONLY EVER A CLICK. `ui.orderAutoFor` is not a
   * preference and is not remembered past this decision id; it is the same
   * one-send-per-question latch every other automatic send in this file uses
   * ([59]), so a repaint between the click and the server's reply cannot fire
   * a second one. There is deliberately no "always do this" anywhere: BL-18
   * asks for every shortcut the client takes for you to be suppressible, and
   * the cheapest way to honour that is to take none. */
  orderauto: () => {
    const dec = h.state.decision;
    if (!dec || dec.kind !== 'orderTriggers') return;
    if (ui.orderAutoFor === dec.id || orderPicks(dec).length) return;
    ui.orderAutoFor = dec.id;
    act({ type: 'decide', seat: dec.seat, choice: dec.options.map((_o, i) => i) });
  },
  /* #124: show the whole nameable pool instead of what is on the board. The
   * options never changed — this only widens what the menu is DRAWING. */
  decsearchall: () => { ui.decSearchAll = !ui.decSearchAll; },
  /* #125: story ⇄ everything. A reading preference, so it lives in
   * localStorage next to the other per-browser ones and survives a reload. */
  logmode: () => {
    localStorage.setItem('algoLogVerbose', logVerbose() ? '0' : '1');
  },
  // CT-124: the modal's own Close. Opening is the bare-table right-click menu
  // (ui/inspect.ts boardMenuEntries) and Escape closes it too.
  logclose: () => { logOpen = false; },
  binopen: btn => { binView = Number(btn.dataset['p']) as Seat; },
  // CT-82(b)/CR D6.16: the region-bin thumb of a card that is usable RIGHT NOW —
  // playable (CR 405.9), prophesiable (CR 803.7c) or applicable as a mod (#4). It
  // hands to `handleBinClick`, the dialog's own handler, so the panel and the
  // dialog can never come to do different things with the same card.
  //
  // CT-381 (report #201: on touch, a tap only reads): a FINGER's tap on a live
  // thumb opens the bin, as a tap on any other thumb in this panel does — the
  // dialog is where a finger reads the card full size and uses it (binuse).
  // No bin card is ever an option of a question (ui/boardpick.ts has no bin
  // spelling), so there is no pick to let through here.
  binplay: (btn, e) => {
    const p = Number(btn.dataset['p']) as Seat;
    if (!pointerCanHover()) { ui.menu = null; binView = p; return; }
    handleBinClick(p, Number(btn.dataset['i']), e);
  },
  // CT-381: the bin dialog's button under a usable card — the finger's route,
  // since a tap on the card itself only reads it. Any pointer may press it.
  binuse: (btn, e) => {
    handleBinClick(Number(btn.dataset['p']) as Seat, Number(btn.dataset['i']), e);
  },
  binclose: () => { binView = null; },
  seendrop: btn => forgetSeen('card', Number(btn.dataset['i'])),
  seenhideall: () => forgetSeen('all'),
  seenrestore: () => forgetSeen('restore'),
  erasedclose: () => { erasedView = null; },
  concedeno: () => { concedeAsk = null; concedeMatchAsk = false; },
  // docs/22 §5.5: the match, through the socket (server/match.ts concedeMatch)
  concedematchyes: () => { concedeAsk = null; concedeMatchAsk = false; NET?.sendMsg({ t: 'concedeMatch' }, true); },
  concedeyes: () => {
    const seat = concedeAsk;
    concedeAsk = null;
    if (seat !== null) act({ type: 'concede', seat });
  },
  // CR D6.6: the cache is public — either seat's zone opens for either player
  cacheopen: btn => { cacheView = Number(btn.dataset['p']) as Seat; },
  // CT-64/CR D6.16: the region-cache thumb of a card that is playable RIGHT NOW.
  // It hands to `handleCacheClick` — the dialog's own handler — so the panel
  // and the dialog can never come to play different cards, and so a cached
  // card that needs a menu (two modes, a mod) still gets the same menu here.
  cacheplay: (btn, e) => {
    const p = Number(btn.dataset['p']) as Seat, i = Number(btn.dataset['i']);
    if (tapOnlyReads(btn, cachePickKey(p, i), e)) return;   // #201
    handleCacheClick(p, i, e);
  },
  cacheclose: () => { cacheView = null; },
  helpopen: () => { helpOpen = true; focusRulesSearch(); },
  helpclose: () => { helpOpen = false; },
  // the overlay's own tabs (rules / how to use the interface) and jump bar;
  // the search box is not a button — ui/rules.ts wires it by delegation
  helptab: btn => { setHelpTab(btn.dataset['tab']); focusRulesSearch(); },
  helpjump: btn => { jumpToSection(btn.dataset['sec']); return 'no-repaint'; },
  // the comprehensive rules: a rule, a section or the contents (crgo), and Back
  crgo: btn => { handleCrButton(btn); },
  crback: btn => { handleCrButton(btn); },
  judgeopen: () => { judgeOpen = true; },
  judgeclose: () => { judgeOpen = false; },
  inspectclose: () => { inspect = null; },
  inspectjudge: btn => {
    const name = btn.dataset['name'] ?? inspect?.name ?? '';
    inspect = null;
    judgeOpen = true;
    judgeDraft = `I have a question about ${name}. `;
  },
  judgeask: () => {
    const inp = document.getElementById('judge-q') as HTMLInputElement | null;
    const question = inp?.value.trim();
    if (question && !judgeBusy) { if (inp) inp.value = ''; judgeDraft = ''; askJudge(question); return 'no-repaint'; }
  },
  modcancel: () => { ui.modding = null; },
  castcancel: () => { startCastCancel(); },
  /* BL-47: one step back inside an ordered Burst — exactly one undo, and only
   * while the cast is still the player's own pre-commit chain. NET.undo latches
   * this state, so a double click cannot send a second. */
  burstundo: () => {
    if (!NET || !cancelableCast() || !burstPicked() || ui.cancelling) return;
    if (ui.sentFor === h.state.actionCount) return;
    NET.undo();
  },
  // BL-19: the one-click start-again, on the attack bar and the block bar
  // alike. resetFormation is the whole of it — and the repaint that
  // handleButton does next republishes the now-empty formation.
  clearform: () => { resetFormation(); },
  // [77] "…give a notice as well as a 'Reset blockers?' button". The explicit
  // start-again, offered BESIDE the surviving plan rather than done to it.
  resetblocks: () => { resetFormation(); },
  // the rail's Report: the form is ui/report.ts's own layer; this hands it
  // the room and the seat, which is what makes an in-game report replayable
  // CR D8.1: a Learn to Play game or a challenge run has no room on the server,
  // so it never names a room code that is not one — it sends the game itself
  // (report round 2026-10-23: it used to send the note alone)
  reportopen: () => {
    const run = chrun.currentRun(), solo = learn.currentSolo();
    openReport(run ? { solo: chrun.reportAttachment(run) }
      : solo ? { solo: learn.reportAttachment(solo.server) }
      : { room: NET?.room, seat: NET?.seat ?? null });
    return 'no-repaint';
  },
  menuitem: btn => { const it = ui.menu!.items[Number(btn.dataset['i'])]!; ui.menu = null; it.go(); },
  menuclose: () => { ui.menu = null; },
  // the rail's ☰ button IS a right-click on bare table, for the screens that
  // have no right click; the menu drops from the button instead of the cursor
  tablemenu: btn => {
    const r = btn.getBoundingClientRect();
    // board round 8: the ☰ is in the toolbar at the window's right edge, so
    // the menu opens to its LEFT, level with it, at its own natural width —
    // placed by its left edge it was squashed against the window's edge
    const strip = btn.closest('.toolbar')?.getBoundingClientRect();
    ui.menu = strip
      ? { x: strip.left - 6, y: r.top, items: boardMenuItems(), right: strip.left - 6 }
      : { x: r.left, y: r.bottom + 4, items: boardMenuItems() };
  },
};

/** what ui/match.ts may do through this page (docs/22 §5.8) */
function matchActions(): mt.MatchActions {
  const repaint = (): void => { if (NET) render(); else renderHome(); };
  return {
    lobby: () => NET?.waiting?.match ?? null,
    seat: () => NET?.seat ?? 0,
    send: msg => NET?.sendMsg(msg, true),
    // CT-518: `pick` — only this button registers a deck into a match room
    register: id => { if (NET) { NET.ccDeck = id; NET.sendJoin(true); } },
    decks: () => (acct.token() ? dk.competitiveDecks() : null),
    fail: msg => { uiError = msg; repaint(); },
    rerender: repaint,
  };
}

function handleButton(btn: HTMLElement, e: MouseEvent): void {
  if (tableButton(btn)) return;
  // spec 27: the ready-up room's own buttons
  const room = NET?.waiting;
  if (isRoom(room) && roomButton(btn, room, m => NET?.sendMsg(m))) { uiError = ''; renderWaiting(); return; }
  // Pages with no other way in (owner, 2026-10-04: an installed web app has no
  // address bar, so every page must be reachable by a button). The profile
  // offers both; the home header offers the league while one is visible.
  if (btn.dataset['btn'] === 'nav-league') { acct.leaveScreen(); lg.openLeague(); return; }
  if (btn.dataset['btn'] === 'nav-challenge') { acct.leaveScreen(); chal.openChallenge(); return; }
  if (btn.dataset['btn'] === 'nav-admin') { acct.leaveScreen(); admin.openAdmin(); return; }
  if (btn.dataset['btn'] === 'nav-crreview') { acct.leaveScreen(); crr.openReview(); return; }
  if (btn.dataset['btn'] === 'nav-judging') { acct.leaveScreen(); jr.openJudgeReview(); return; }
  if (btn.dataset['btn'] === 'nav-cardeditor') { acct.leaveScreen(); ce.openCardEditor(); return; }
  if (btn.dataset['btn'] === 'cards-edit') { ce.openCardEditor(btn.dataset['card'], 'Cards'); return; }
  // Storybook opens in a new window; this page stays where it is
  if (btn.dataset['btn'] === 'nav-storybook') { void openStorybook(); return; }
  // the rules review page owns everything prefixed cr-
  if (crr.handleButton(btn)) return;
  // accounts own everything prefixed acct- (sign-in, profile, friends)
  if (mm.handleButton(btn)) return;
  if (acct.handleButton(btn)) return;
  // and the deck collection everything prefixed deck- (NB: the older picker
  // buttons below are `deckimporturl`/`deckjoin`, with no hyphen)
  if (dk.handleButton(btn)) return;
  // and the tabletop deck builder everything prefixed tt-
  if (tt.handleButton(btn)) return;
  // and a shared table's page everything prefixed collab- (docs/26)
  if (co.handleButton(btn)) return;
  // and the card browser everything prefixed cards-
  if (cb.handleButton(btn)) return;
  // and the metagame page everything prefixed meta-
  if (meta.handleButton(btn)) return;
  if (lg.handleButton(btn)) return;
  if (chal.handleButton(btn)) return;
  // docs/25: a cube event everything prefixed cube-
  if (cube.handleButton(btn)) return;
  // CR D8.2: and the single card picker everything prefixed sc- (home + waiting room)
  if (sc.handleButton(btn)) { if (NET) render(); else renderHome(); return; }
  // and the admin dashboard everything prefixed admin-
  if (admin.handleButton(btn)) return;
  // BL-17: and the judges' review everything prefixed jr-
  if (jr.handleButton(btn)) return;
  if (ce.handleButton(btn)) return;
  // docs/22: and a Competitive match everything prefixed cc- (home card,
  // waiting room, between screen)
  if (mt.handleMatchButton(btn, matchActions())) return;
  // docs/25 §8: a cube match's ways out (Leave / Home, the post-game Home and New match) go back to its event
  {
    const out = btn.dataset['btn'];
    if ((out === 'gohome' || (postGame && (out === 'pg-home' || out === 'pg-newmatch'))) && cube.leaveFor(NET?.match?.cube?.event)) return;
  }
  // and the post-game screen everything prefixed pg-
  if (postGame && pg.handlePostGameButton(btn, {
    over: postGame,
    send: msg => NET!.sendMsg(msg),
    rerender: render,
    dismiss: () => { postGameHidden = true; render(); },
    dispute: () => openDispute({ send: note => NET?.dispute(note) ?? false }),
  })) return;
  // and the scenario runner everything prefixed scn- (CR D8.4)
  if (NET && scn.handleButton(btn, { room: NET.room, seat: NET.seat, rerender: render })) return;
  // and the draft lobby everything prefixed lobby-
  if (NET?.waiting?.trio && lob.handleLobbyButton(btn, {
    lobby: NET.waiting.trio,
    send: msg => NET!.sendMsg(msg),
    rerender: renderWaiting,
  })) return;
  const b = btn.dataset['btn'];
  if (handleHomeButton(b, btn, HOME_HOST) || handleRoomButton(b, btn)) return;
  // a board button: the table's handler mutates, the repaint is shared — and a
  // name the table does not know still repaints (a stray data-btn closes a menu)
  // …except when this click put away a finger's held Cast or Activate button
  // (CT-408): only a paint takes it off the board, or it stays drawn and dead
  // (CT-561: an info tip, undo, a help jump or the judge send skipped it)
  if (BOARD_BTNS[b ?? '']?.(btn, e) === 'no-repaint' && !tapGoDropped) return;
  render();
}

function handleAction(t: HTMLElement, e: MouseEvent): void {
  const kind = t.dataset['act'];
  const s = h.state;

  if (kind === 'draftcard') {
    if (!ui.draftPack) return;
    const i = Number(t.dataset['i']);
    const at = ui.draftPack.indexOf(i);
    if (at >= 0) { ui.draftPack.splice(at, 1); ui.draftHand = [...ui.draftHand.filter(j => j !== i), i]; }
    else { ui.draftPack.push(i); ui.draftHand = ui.draftHand.filter(j => j !== i); }
    render();
    return;
  }

  if (kind === 'bottomcard') {
    const i = Number(t.dataset['i']);
    const at = ui.bottomPick.indexOf(i);
    if (at >= 0) ui.bottomPick.splice(at, 1);
    else if (ui.bottomPick.length < q().bottomRequired(bottomSeat() ?? 0)) ui.bottomPick.push(i);
    render();
    return;
  }

  if (kind === 'res') {
    const p = Number(t.dataset['p']) as Seat, i = Number(t.dataset['i']);
    const opts = legalFor(p).filter(a =>
      (a.type === 'activateResource' && a.index === i) ||
      (a.type === 'exchangePrismite' && a.index === i));
    // #63: the exchange list DEFAULTS to your deck's elements, with the rest
    // behind an expander. prismiteClickPlan (ui/inspect.ts) owns the judgement
    // — including the auto-fire, which counts LEGAL actions and never the
    // filtered display: an active prismite offers seven exchanges and no
    // activate, so a mono-element deck counting the short list would have its
    // prismite silently spent with no menu at all.
    const openRes = (expanded: boolean): void => {
      const plan = prismiteClickPlan(s, p, opts, expanded);
      if (plan.kind === 'none') return;
      // CT-408 (owner): on touch the tap reads, and a button on it activates —
      // except activating in the resource step, which a tap just does (CT-555)
      if (plan.kind === 'auto' && !tapActsAtOnce(s, plan.action) && tapToGo(t, resGoKey(p, i), plan.action, e)) return;
      if (plan.kind === 'auto') { act(plan.action); return; }
      // CR 106.8d: a Shard has no element, so no icon (only the seven do)
      const isShard = (a: Action): boolean => a.type === 'exchangePrismite' && a.element === 'shard';
      const items: MenuItem[] = plan.actions.map(a => ({
        label: a.type === 'activateResource' ? 'Activate'
          : isShard(a) ? 'Exchange → Shard' : `Exchange → ${(a as { element: string }).element}`,
        icon: a.type === 'exchangePrismite' && !isShard(a) ? (a as { element: string }).element : undefined,
        go: () => { act(a); render(); },
      }));
      if (plan.more) items.push({
        label: plan.hidden ? `more elements… (${plan.hidden})` : 'more…',
        go: () => { openRes(true); render(); },
      });
      ui.menu = { x: e.clientX, y: e.clientY, items };
    };
    openRes(false);
  }

  if (kind === 'player') {
    // a tap that targets nobody opens the life list a mouse gets by hovering
    // (report #380; no hover-only information) — a live pick keeps the tap.
    // Except when this very click put away a finger's held Cast or Activate
    // button (CT-408: the click handler drops ui.tapGo): only a paint takes
    // that off the board, or it stays drawn and dead (676 caught it).
    if (!pickOnBoard(`player:${Number(t.dataset['p'])}`) && !pointerCanHover()) {
      tipToggle(t, tipFor);
      if (tapGoDropped) render();
      return;
    }
  }

  if (kind === 'stackitem') {
    const id = Number(t.dataset['id']);
    if (pickOnBoard(`stack:${id}`)) { /* answered the open question */ }
    // CR 723.4: a stack item is the second KIND of mod host — clicking a glowing
    // spell finishes the placement exactly as clicking a glowing unit does.
    // modHostCache.stack is the engine's own answer (hostStack), so a spell
    // that is not a legal host takes no click at all.
    else if (ui.modding && modHostCache.stack.has(id)) {
      const m = ui.modding;
      ui.modding = null;
      applyMod(m, { stack: id }, e);
    }
  }

  // a mod's badge on its host: "erase one of my mods" (Slag Spewer). The
  // badge only carries data-act="mod" while it answers the open question, so
  // this is never reached by a click meant for the unit underneath.
  if (kind === 'mod') {
    pickOnBoard(`mod:${Number(t.dataset['id'])}`);
    render();
    return;
  }

  if (kind === 'token') {
    // a spell token is a unit-kinded target like any other: the question first
    if (pickOnBoard(`unit:${Number(t.dataset['id'])}`)) { render(); return; }
    const tok = s.entities[Number(t.dataset['id'])];
    // CR 721.4a: a mod in flight lands on a glowing spell token exactly as it lands
    // on a glowing unit. Checked FIRST and against modHostCache.tokens — the
    // engine's own offer — so a token that is not a legal host takes no click,
    // and a placement in progress is never mistaken for "cast this token".
    if (tok && ui.modding && (modHostCache.tokens?.has(tok.id) ?? false)) {
      const m = ui.modding;
      ui.modding = null;
      applyMod(m, { unit: tok.id }, e);
      render();
      return;
    }
    if (tok && (!NET || tok.controller === NET.seat)) {
      // C1: during formation building a click toggles ride-along / send
      const mode = tokenToggleMode(tok);
      if (mode === 'ride') {
        const at = ui.spellTokens.indexOf(tok.id);
        if (at >= 0) ui.spellTokens.splice(at, 1); else ui.spellTokens.push(tok.id);
      } else if (mode === 'send') {
        const at = ui.send.indexOf(tok.id);
        if (at >= 0) ui.send.splice(at, 1); else ui.send.push(tok.id);
      } else {
        // CR D1.2h: always ordered — the caster picks the burst's resolve order,
        // and the token clicked is the first pick (owner, report #322)
        const cast: Action = { type: 'castSpellToken', seat: tok.controller, entityId: tok.id, ordered: true, firstPick: true };
        // CT-408 (owner): on touch the tap reads, and a Cast button on it casts
        if (tapToGo(t, tokenGoKey(tok.id), cast, e)) { render(); return; }
        act(cast);
      }
    }
  }

  if (kind === 'unit') {
    const id = Number(t.dataset['id']);
    // every spelling of "this option is unit N" — targets, sacrifices, recalls,
    // counter picks (BL-25: the stepper's amount), a mod through its host
    if (pickOnBoard(`unit:${id}`)) { render(); return; }
    if (ui.modding) {
      const m = ui.modding;
      ui.modding = null;
      applyMod(m, { unit: id }, e);
      render();
      return;
    }
    const u = s.entities[id];
    const b = s.battle;
    if (!bothSeats() && u && u.controller !== NET!.seat) return;   // one seat per screen manipulates only its own units
    // CR D2.1: both option-pick routes above have already been tried and missed,
    // so an open question this unit IS part of can never reach here. What is
    // left is "may its controller act at all", and that turns on
    // whose question it is (CR D2.1a, D2.1b) — see `decisionFreezes`.
    if (u && !decisionFreezes(u.controller)) {
      // UZRG: the formation branch used to be tested FIRST, so during your own
      // declare (or block) step every click on your own unit picked it up for a
      // column and the ability branch below was unreachable — a {Battle}-timed
      // ability on a unit you are also attacking with had no input path at all.
      // The two are one LIST now (ui/inspect.ts unitClickOptions): one entry
      // means do it, more than one means ask.
      // [127] CR D1.3a: the CLICK and the RING answer the same question, from the
      // same predicate. A unit the engine would refuse from this declaration
      // has no formation entry at all, so it is not picked up and cannot reach
      // a column — and its {Battle} ability, if it has one, still fires the
      // ability branch below, which was the whole point of making these a list.
      const inFormation = !!b && canJoinFormation(s, id)
        // …and a unit already IN the plan must stay clickable to come back
        // OUT of it, whatever the board has since done to it
        || (ui.columns.some(c => c.includes(id)) || ui.send.includes(id));
      const role: FormationRole | null = inFormation && b ? {
        step: b.step === 'declare' ? 'attack' : 'block',
        placed: ui.columns.some(c => c.includes(id)) || ui.send.includes(id),
        carrying: ui.carrying === id,
      } : null;
      const takeFormation = (): void => {
        if (!role || !b) return;
        if (role.placed) {
          // nothing collapses while the formation is being built: the unit
          // behind this one stays in the back row until Done (ui/formation.ts)
          const out = takeOutOfBuild(ui.columns, id, ui.backOnly);
          // CT-192: a counterattack's columns are drawn up front and keep
          // their places; an ordinary attack closes the emptied one up
          const compact = b.step === 'declare' && !myCounterPool();
          ui.columns = out.columns.filter(c => compact ? c.length > 0 : true);
          ui.backOnly = out.backOnly;
          ui.send = ui.send.filter(x => x !== id);
        } else {
          ui.carrying = (ui.carrying === id ? null : id);
        }
      };
      // playtest: a single ability used to fire on a bare click, so clicking a
      // unit you meant to BLOCK with instead paid its "Sacrifice me:" cost and
      // deleted it. Anything that spends something you cannot get back, and
      // that will not stop to ask for a target, now asks first.
      const take = (o: UnitClickOption): void => {
        if (o.kind === 'formation') { takeFormation(); return; }
        const a = o.action!;
        if (needsConfirm(u, a)) {
          actNudge = 0;
          ui.confirmAct = {
            seat: u.controller, entityId: id, abilityIndex: a.abilityIndex,
            ...(a.via ? { via: a.via } : {}),
            label: o.label, unit: u.card,
          };
        } else act(a);
      };
      const opts = unitClickOptions(s, u, legalFor(u.controller), role);
      if (opts.length === 1) take(opts[0]!);
      else if (opts.length > 1) {
        ui.menu = {
          x: e.clientX, y: e.clientY,
          items: opts.map(o => ({ label: o.label, go: () => { take(o); render(); } })),
        };
      }
    }
  }

  if (kind === 'slot' && ui.carrying !== null) {
    const ci = Number(t.dataset['ci']);
    // playtest: the column used to offer one slot at a time and just push, so
    // the ORDER you clicked units in was the order they stood in — "I was
    // forced to do creature B as a blocker before creature A". Both rows are
    // live now and the row you click is the row you get: dropping into the
    // front of an occupied column pushes the sitting unit to the back.
    const row = Number(t.dataset['row']) || 0;
    dropCarried(ci, row);
  }
  // #107/CT-94: the board half of a formation placement question. The choice
  // is the option INDEX the target was drawn from — ui/fslot.ts carries it
  // through untouched — so this is the same `decide` the bar's button sends.
  if (kind === 'fslot') {
    const dec = s.decision;
    if (dec) { act({ type: 'decide', seat: dec.seat, choice: Number(t.dataset['i']) }); render(); return; }
  }
  if (kind === 'sendslot' && ui.carrying !== null) {
    ui.send.push(ui.carrying);
    ui.carrying = null;
  }

  if (kind === 'hand') {
    const p = Number(t.dataset['p']) as Seat, i = Number(t.dataset['i']);
    if (tapOnlyReads(t, `hand:${p}:${i}`, e)) { render(); return; }
    handleHandClick(p, i, e);
  }
  if (kind === 'bin') {
    // CT-381: the bin was the one zone #201's gate missed. No bin card is ever
    // a question's option (no bin spelling in ui/boardpick.ts), so no pick key.
    const p = Number(t.dataset['p']) as Seat, i = Number(t.dataset['i']);
    if (tapOnlyReads(t, null, e)) { render(); return; }
    handleBinClick(p, i, e);
  }
  if (kind === 'cache') {
    const p = Number(t.dataset['p']) as Seat, i = Number(t.dataset['i']);
    if (tapOnlyReads(t, cachePickKey(p, i), e)) { render(); return; }
    handleCacheClick(p, i, e);
  }
  render();
}

/**
 * Report #201 (owner, 2026-10-08, filed "gamebreaking"): *"the game forced me
 * to play my card in battle when I was just trying to look at it … at the very
 * least for mobile we need a better way to distinguish casting or playing a
 * card vs trying to read or look at it."* The owner's answer: ON TOUCH, A TAP
 * ONLY READS; DRAG PLAYS.
 *
 * So a finger's tap on a card in your hand, cache or bin (CT-381) opens the zoom (ui/touch.ts
 * tapRead) and does nothing else — no play, no recycle menu, no mod. It is the
 * last pointer's TYPE that decides (pointerCanHover), never the device: a
 * laptop with a touch screen still plays on a mouse click. A drag still plays,
 * because its drop calls handleHandClick / handleCacheClick DIRECTLY and never
 * comes through here; and the rail's buttons (railMenuHtml) are buttons.
 *
 * The one tap that still acts: the card is an OPTION of the question being
 * asked (a discard cost, Mindburn, a {Modular} mod from hand). That is
 * answering, not playing, and the board is where it is answered (ui/boardpick.ts)
 * — `pickable` is the same test the click handlers ask first.
 */
function tapOnlyReads(el: HTMLElement, pickKey: string | null, e: MouseEvent): boolean {
  if (pointerCanHover()) return false;
  if (pickKey !== null && h.state?.decision && pickable(pickKey)) return false;
  ui.menu = null;
  menuRead(el, { x: e.clientX, y: e.clientY });
  return true;
}

/** CT-408: a finger's tap on a spell token or a resource reads it (as
 * tapOnlyReads) and holds back `action` behind a button on that element
 * (ui/tapgo.ts). True when the tap was taken. */
function tapToGo(el: HTMLElement, key: string, action: Action, e: MouseEvent): boolean {
  if (pointerCanHover()) return false;
  // armed BEFORE the read, so the zoom's decorator hangs the button under it
  ui.tapGo = { key, action, label: tapGoLabel(action) };
  return tapOnlyReads(el, null, e);
}

/** the board-pick key a cached card answers to, if it can be one at all
 * (a card cached before uids existed cannot be a target — handleCacheClick) */
function cachePickKey(p: Seat, i: number): string | null {
  const uid = cacheOf(p)[i]?.uid;
  return uid === undefined ? null : `cache:${p}:${uid}`;
}

/**
 * CT-288 / CT-371: why hand card `i` has no offer right now, as one short
 * sentence, or '' — for a card that is offered, one that answers the open
 * question, a seat this screen does not play, or the replay viewer. Said under
 * the zoom (the decorator), on a click on the dark card (handleHandClick's
 * toast) and in the classic board's hover box (hoverTipHtml).
 */
function handWhy(p: Seat, i: number): string {
  const n = h.state.players[p]?.hand[i];
  if (!n || n === HIDDEN_CARD) return '';
  const mine = !replayActive() && (bothSeats() || NET?.seat === p);
  return !mine || handOffers(legalFor(p), i).length || pickable(`hand:${p}:${i}`) ? ''
    : handBlockLine(handBlockReason(q(), p, i, legalFor(p)));
}

function handleHandClick(p: Seat, i: number, e: MouseEvent, opts: { noMods?: boolean } = {}): void {
  if (!bothSeats() && p !== NET!.seat) return;   // can't act from the opponent's hand
  const s = h.state;
  const name = s.players[p]!.hand[i];
  // A hand card CAN be a decision option — "discard a card" costs, Mindburn,
  // a {Modular} mod from hand — though no TargetRef names one (ui/boardpick.ts
  // reads the other spellings). The question is offered the click first.
  if (name && name !== HIDDEN_CARD && pickOnBoard(`hand:${p}:${i}`)) return;
  // CR D2.1: `decisionFreezes`, not a bare `s.decision`: past the question, the
  // gate is only "may this seat act at all" — which is a question
  // about WHOSE question it is. It used to be answered wrong in the most
  // misleading way available: the card kept its green `playable` ring
  // (handHtml reads legalFor, which was never gated) and then ate the click.
  if (!name || name === HIDDEN_CARD || decisionFreezes(p)) return;

  // during an open draft step the hand is drafted from the panel, not recycled
  if (s.mode === 'draft' && s.draftDone && !s.draftDone[p]) return;
  if (s.phase === 'planning' && !s.planningDone[p]) {
    // a draft's trio first, and in constructed only the elements in YOUR deck
    // (#63) — with every one of the seven still one click away, because an
    // off-element resource is a real play whatever the deck holds (BL-44, the
    // owner: "it's technically legal to make a Fire resource, even if you don't
    // have any Fire cards").
    const openRecycle = (expanded: boolean): void => {
      // CR D6.14b (#168), the owner's layout. The main menu: this deck's elements,
      // then a Prismite, then the expander. The expander holds only what the
      // main menu does not — the other elements of the game, then a Shard
      // (legal, almost never wanted). The expander shows in every game, since
      // the Shard is always behind it; "more…" when no element is hidden.
      const { show, hidden } = resourceMenuElements(s, p, ALL_ELEMENTS, false);
      const recycleTo = (el: ResourceKind, label: string, icon?: string): MenuItem => ({
        label, icon,
        go: () => { act({ type: 'recycleForResource', seat: p, handIndex: i, element: el }); render(); },
      });
      const elementItem = (el: import('../engine/src/types.ts').Element): MenuItem => recycleTo(el, `Recycle → ${el} resource`, el);
      // No icon on either: only the seven elements have one.
      const items: MenuItem[] = expanded
        ? [...hidden.map(elementItem), recycleTo('shard', 'Recycle → Shard')]
        : [...show.map(elementItem), recycleTo('prismite', 'Recycle → Prismite'), {
          label: hidden.length ? `more elements… (${hidden.length})` : 'more…',
          go: () => { openRecycle(true); render(); },
        }];
      ui.menu = { x: e.clientX, y: e.clientY, items };
    };
    openRecycle(false);
    render();
    return;
  }

  const legal = legalFor(p);
  const playActions = legal.filter(a => a.type === 'playCard' && a.handIndex === i);
  const modActions = legal.filter(a => (a.type === 'augment' || a.type === 'graft') && a.from === 'hand' && a.index === i);
  const prophesyActions = legal.filter(a => a.type === 'prophesy' && a.from === 'hand' && a.index === i);
  const items: MenuItem[] = [];
  for (const a of playActions) {
    const mode = a.type === 'playCard' ? a.mode : undefined;
    // CR 111.12: "1 Discard me" is a whole alternative play mode like Ambush — pay
    // the cost line, discard the card, which TRASHES it and fires its own
    // "when I am trashed" trigger (Dropslime, Nothyr, Sacrifice Dude).
    const label = mode === 'ambush' ? `Ambush with ${name}`
      : mode === 'discardMe' ? discardMeLabel(name)
      // CR 504.7: an erase-funded haste play (Writhing Host) — the cost is said
      // on the button, before the click, because the erase is not undoable
      : a.type === 'playCard' && a.eraseGrant ? `Play ${name} as if it had [Haste] — erases the grantor from your bin`
      : `Play ${name}`;
    items.push({ label, go: () => { act(a); render(); } });
  }
  // CR 803.7b, 504.9: prophesying is a deployment action, plus the haste step for a
  // banner whose condition ends in [Haste]; legalActions already knows that,
  // and which cards may come from the bin, so this just renders it.
  // [08b] …and it never fires on the click that revealed it: it spends mana
  // and takes the card out of your hand for good, with no target decision
  // anywhere in it to walk you back.
  for (const a of prophesyActions) {
    items.push({ label: prophesyLabel(name), confirm: actionNeedsMenu(a), go: () => { act(a); render(); } });
  }
  // a drag onto the table plays; a drag onto a host is the mod (see dragCardPlan)
  if (!opts.noMods) items.push(...modMenuItems(p, 'hand', i, name, modActions));
  // CT-371: a dark card's click used to do nothing at all; it says why
  if (!items.length) { const why = handWhy(p, i); if (why) noteBar(why); }
  offer(items, e);
}

/** a plain mana amount as the bracketed WORD the cards print ([two]), so
 * iconizeText swaps in the real cost icon; big/odd numbers stay as digits */
const MANA_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const manaTok = (n: number): string => `[${MANA_WORDS[n] ?? n}]`;

/** CR 803.7: the prophesy menu entry. The banner cost is a PLAIN number — no
 * affinity pips — and the condition is what the payment actually buys. */
function prophesyLabel(name: string): string {
  let mana: number | undefined;
  let condition = '';
  try {
    const pr = getCard(name).prophecy;
    if (pr) { mana = pr.mana; condition = pr.condition; }
  } catch { /* not a registry card */ }
  return `Prophesy ${name}${mana === undefined ? '' : ` for ${manaTok(mana)}`} — cache it` +
    (condition ? `, free once “${condition}”` : '');
}

/** CR 111.12: the "Discard me" cost line, spelled out (it is a cost, not an effect).
 * A cost with affinity pips (Nothyr's `2 [d]`) has to stay in DIGITS — the
 * spelled-out `[two]` form only iconizes on its own, `[twod]` matches nothing. */
function discardMeLabel(name: string): string {
  let cost = '';
  try {
    const dm = getCard(name).discardMe;
    if (dm) cost = ` for [${dm.cost ? `${dm.mana}${dm.cost}` : MANA_WORDS[dm.mana] ?? dm.mana}]`;
  } catch { /* not a registry card */ }
  return `Discard ${name}${cost} — pay and trash it (fires its own trashed trigger)`;
}

/** Clicking a bin card — from the DIALOG's `data-act="bin"` entry or, since
 * CT-82(b)/CR D6.16, from the region panel's `data-btn="binplay"` thumb. One
 * handler for both so the two surfaces can never come to play different cards,
 * and so a bin card that needs a menu still gets the same menu either way.
 * (`binView = null` inside the menu items is a no-op when the dialog was never
 * open, which is exactly what the panel route wants.) */
function handleBinClick(p: Seat, i: number, e: MouseEvent): void {
  const legal = legalFor(p);
  // CR 803.7c: Angel of Anguish prints "I can be prophesied from your bin" — the
  // bin is a prophesy source too, so a bin card can offer both.
  const proph = legal.filter(a => a.type === 'prophesy' && a.from === 'bin' && a.index === i);
  const mods = legal.filter(a => (a.type === 'augment' || a.type === 'graft') && a.from === 'bin' && a.index === i);
  // CR 405.9: playing a card straight out of the bin (Abyssal Evocation's
  // grant, or the card's own line — Trench Stalker)
  const plays = legal.filter(a => a.type === 'playFromBin' && a.binIndex === i);
  if (plays.length || proph.length) {
    const name = h.state.players[p]!.bin[i] ?? '?';
    const items: MenuItem[] = [
      ...plays.map(a => ({ label: `Play ${name} from your bin`,
        go: () => { binView = null; act(a); render(); } })),
      // [08b] same rule as the hand: never on the revealing click
      ...(proph.length ? [{ label: prophesyLabel(name), confirm: actionNeedsMenu(proph[0]!),
        go: () => { binView = null; act(proph[0]!); render(); } }] : []),
      ...modMenuItems(p, 'bin', i, name, mods, { close: () => { binView = null; } }),
    ];
    offer(items, e);
  } else {
    if (mods.length) binView = null;   // close the bin dialog so the host pick is visible
    startModding(p, 'bin', i, mods, e);
  }
}

/** CR 403.3c, 803.7h, 403.3a: clicking a cached card — play it (free via a fulfilled
 * prophecy, or for its mana via a live glimpse), or apply it as a mod. Cached
 * cards in EITHER cache are also legal targets (Prismatic Observer).
 * CR 702.2d: every mode the hand's click offers — Ambush, the haste grants, and in
 * a battle window the {Virus} augment onto a unit or a spell on the stack
 * (the mod items below; report #195). */
function handleCacheClick(p: Seat, i: number, e: MouseEvent, opts: { noMods?: boolean } = {}): void {
  const s = h.state;
  const cc = cacheOf(p)[i];
  if (!cc) return;
  if (s.decision) {
    // a cached card IS a legal target (Prismatic Observer), so the option-pick
    // is tried first and wins — `cc.uid === undefined` means cached before
    // uids existed, i.e. untargetable, and it simply cannot be one.
    if (cc.uid !== undefined && pickOnBoard(`cache:${p}:${cc.uid}`)) return;
    // CR D2.1: it is not an option. Then this is an ordinary click, and whether
    // it is allowed is the CR D2.1b question of whose decision is open — not the
    // old "any decision at all".
    if (decisionFreezes(p)) return;
  }
  if (!bothSeats() && p !== NET!.seat) return;   // I can look at their cache, not play from it
  const via = q().cachePermission(p, i);
  const plays = legalFor(p).filter(a => a.type === 'playCached' && a.index === i);
  const proph = legalFor(p).filter(a => a.type === 'prophesy' && a.from === 'cache' && a.index === i);
  const mods = cacheModActions(p, i);
  const items: MenuItem[] = [];
  // CR 403.3c: the cache plays like the hand for every mode, so the release comes
  // in the hand's shapes too — the Ambush mode and the CR 504.7 erase-funded haste
  // play — each priced the cache's way (free off a fulfilled prophecy, mana
  // with the affinity waived off a glimpse), and the tag says which.
  const price = via === 'prophecy' ? 'FREE (fulfilled prophecy; ignores affinity)'
    : 'pay its mana (glimpse; ignores affinity)';
  for (const a of plays) {
    const mode = a.type === 'playCached' ? a.mode : undefined;
    const erase = a.type === 'playCached' && a.eraseGrant;
    items.push({
      label: mode === 'ambush'
        ? `Ambush with ${cc.card} — ${via === 'prophecy' ? price : 'pay its ambush mana (glimpse; ignores affinity)'}`
        : erase ? `Play ${cc.card} as if it had [Haste] — erases the grantor from your bin; ${price}`
          : `Play ${cc.card} — ${price}`,
      go: () => { cacheView = null; act(a); render(); },
    });
  }
  // CR 801.9h: a glimpsed card may be prophesied as if it were in your hand —
  // [08b] and, as from the hand, never on the click that revealed it
  for (const a of proph) {
    items.push({ label: prophesyLabel(cc.card), confirm: actionNeedsMenu(a),
      go: () => { cacheView = null; act(a); render(); } });
  }
  // CR 803.7k, 403.3c: the mod is priced exactly as the play above it is — free off a
  // fulfilled prophecy, the card's mana off a live glimpse, affinity waived
  // either way. The tag says which, because it is the one thing the board
  // does not show.
  const suffix = via === 'prophecy' ? ' — free'
    : via === 'glimpse' ? ' — pay its mana, ignoring affinity' : '';
  if (!opts.noMods) items.push(...modMenuItems(p, 'cache', i, cc.card, mods,
    { close: () => { cacheView = null; }, suffix }));
  offer(items, e);
}

/** the common tail: exactly one thing to offer just happens; more open a menu
 * at the cursor (the caller's render() paints it) */
function offer(items: MenuItem[], e: MouseEvent): void {
  // [08b] planOffer (ui/inspect.ts) owns the judgement, including the one an
  // item can override: a `confirm` item never fires on the click that revealed
  // it, however alone it is on the list.
  const plan = planOffer(items);
  if (plan.kind === 'go') items[plan.index]!.go();
  else if (plan.kind === 'menu') ui.menu = { x: e.clientX, y: e.clientY, items };
}

/** The augment/graft menu entries for a mod-source card. Hand, bin and cache
 * share them, differing only in the zone, an optional dialog to close first
 * (so the host pick is visible), and the cache's price tag (CR 803.7k, 403.3b, 403.3c: the
 * permission that lets you play a cached card is the one that lets you mod
 * with it, at the same price). */
function modMenuItems(p: Seat, from: ModZone, i: number, name: string, mods: Action[],
  opts: { close?: () => void; suffix?: string } = {}): { label: string; go: () => void }[] {
  const start = (mode: 'augment' | 'graft') => (): void => {
    opts.close?.();
    ui.modding = { seat: p, from, index: i, mode };
    render();
  };
  const sfx = opts.suffix ?? '';
  const items: { label: string; go: () => void }[] = [];
  if (mods.some(a => a.type === 'augment')) {
    // CR 723.4: name the hosts the engine is actually offering — a virus in a
    // battle window can go onto a spell on the stack, and an entry that says
    // "a unit" is how that ruling stayed invisible.
    const what = modHostPhrase(modHosts(mods, { from, index: i, mode: 'augment' }, h.state));
    items.push({ label: `Augment a ${what} with ${name}${sfx}`, go: start('augment') });
  }
  if (mods.some(a => a.type === 'graft')) items.push({ label: `Graft ${name} under a unit${sfx}`, go: start('graft') });
  return items;
}

function startModding(p: Seat, from: ModZone, i: number, legal: Action[], e: MouseEvent): void {
  const modes: ('augment' | 'graft')[] = [];
  if (legal.some(a => a.type === 'augment')) modes.push('augment');
  if (legal.some(a => a.type === 'graft')) modes.push('graft');
  if (!modes.length) return;
  if (modes.length === 1) { ui.modding = { seat: p, from, index: i, mode: modes[0]! }; return; }
  ui.menu = {
    x: e.clientX, y: e.clientY,
    items: modes.map(mode => ({ label: `${mode} with this card`, go: () => { ui.modding = { seat: p, from, index: i, mode }; render(); } })),
  };
}

/** the two kinds of host a mod can land on: a unit in play, or (CR 723.4) a spell
 * on the stack. `Action.augment` carries exactly one of them. */
type ModHost = { unit: EntityId } | { stack: number };

function applyMod(m: NonNullable<UiState['modding']>, host: ModHost, e: MouseEvent): void {
  // CR 723.4: a virus onto a SPELL. Only augment ever offers a stack host (a graft
  // wants a graft-cause unit's stack, which a spell has not got), so there is
  // no position menu to open here — it goes on the stack above its host.
  if ('stack' in host) {
    act({ type: 'augment', seat: m.seat, from: m.from, index: m.index, hostStack: host.stack });
    return;
  }
  const hostId = host.unit;
  if (m.mode === 'augment') {
    act({ type: 'augment', seat: m.seat, from: m.from, index: m.index, hostId });
    return;
  }
  const hostEnt = h.state.entities[hostId];
  const nMods = hostEnt?.mods.length ?? 0;
  if (nMods === 0) {
    act({ type: 'graft', seat: m.seat, from: m.from, index: m.index, hostId, position: 0 });
    return;
  }
  // choose the insert position (below the base, anywhere in the stack)
  ui.menu = {
    x: e.clientX, y: e.clientY,
    items: Array.from({ length: nMods + 1 }, (_, pos) => ({
      label: pos === 0 ? 'Insert directly under the base card' : `Insert below mod #${pos}`,
      go: () => { act({ type: 'graft', seat: m.seat, from: m.from, index: m.index, hostId, position: pos }); render(); },
    })),
  };
}

/**
 * ?demo — jump into a mid-battle with a spell on the stack. Reached by URL
 * only (the screenshot rigs): the home screen stopped offering it on
 * 2026-09-05 — see renderHome.
 *
 * ⚠ THIS IS THE LAST SOCKET-FREE ROUTE, AND THAT IS LOAD-BEARING. The art base
 * path in ui/assets.ts (247 §5 counts its NAME across ui/*.ts, comments
 * included, so this does not spell it) has to resolve over `file://` as well
 * as over HTTP, and the
 * only reason anybody would ever notice it had stopped is opening
 * ui/index.html straight off disk — which is what this route is for now that
 * hotseat is gone. `test/247-asset-paths.test.ts` is the guard; its prose
 * names this route. A `FakeSocket` needs no network, so the page still works
 * with nothing running.
 *
 * The board is BUILT by a Harness here — it is not a pure action log (it
 * spawns units through `E`, pushes resources and sets initiative directly), so
 * it cannot be replayed from one — and then served as a single frame. The
 * Harness never reaches the backend slot.
 */
/** spec 27: `?demo=ffa` — four seats, Bo and Dee both attacking seat 0's region,
 * at the block step, so the shared-region board can be looked at without a server */
function demoFfa(): void {
  const hh = new Harness(11, ['You', 'Bo', 'Cy', 'Dee']);
  resetUi();
  const allDone = (): void => {
    for (const p of hh.state.players) if (hh.state.phase === 'planning' && !hh.state.planningDone[p.seat]) hh.do({ type: 'donePlanning', seat: p.seat });
    for (const p of hh.state.players) if (hh.state.phase === 'planning' && hh.state.hasteDone && !hh.state.hasteDone[p.seat]) hh.do({ type: 'doneHaste', seat: p.seat });
  };
  allDone();
  for (const p of hh.state.players) if (hh.state.intents?.[p.seat] === null) hh.do({ type: 'declareIntents', seat: p.seat, sends: [] });
  const e = new E(hh.state);
  const sp = (seat: Seat, n: string): number => e.spawnUnit(seat, n, e.homeRegion(seat)).id;
  sp(0, 'The Foretold'); sp(0, 'Crumbling Ancient'); sp(0, 'Slink');
  const bo = [sp(1, 'Ambling Mountaintop'), sp(1, 'Bumblecrab')];
  const dee = [sp(3, 'Carapace Devourer'), sp(3, 'Tidal Menace'), sp(3, 'Resonant Form')];
  sp(2, 'Whispering Mantid');
  e.settle();
  hh.state = e.s;
  while (hh.state.phase === 'deploy') hh.do({ type: 'doneDeploying', seat: hh.state.deployDone!.findIndex(d => !d) as Seat });
  hh.state.initiative = 2;
  allDone();
  hh.do({ type: 'declareIntents', seat: 1, sends: bo.map(id => ({ id, to: 0 })) });
  hh.do({ type: 'declareIntents', seat: 3, sends: dee.map(id => ({ id, to: 0 })) });
  hh.do({ type: 'declareIntents', seat: 2, sends: [] });
  hh.do({ type: 'declareIntents', seat: 0, sends: [] });
  hh.do({ type: 'declareAttack', seat: 3, columns: [[dee[0]!, dee[2]!], [dee[1]!]] });
  hh.do({ type: 'declareAttack', seat: 1, columns: [[bo[0]!], [bo[1]!]] });
  while (hh.state.battle?.step === 'attackWindow') hh.do({ type: 'passPriority', seat: hh.state.priority! });
  serveStaticBoard(hh.state, hh.log);
}

function demoBattle(): void {
  // the ONE Harness left in the browser client, local to this function and
  // never reachable from the backend slot
  const h = new Harness(7);
  resetUi();
  // NB: h.do() replaces h.state — always read it fresh
  /* CR D6.17 (found while verifying #110 in a browser, not part of it): the haste
   * step is OFFERED UNCONDITIONALLY (CR 504.5), so `donePlanning` no longer
   * lands in the battle phase and `h.state.battle!.attacker` threw a TypeError
   * that left ?demo painting nothing at all — the Practice demo button on the
   * home screen was dead. Decline the step before declaring, exactly the order
   * `test/util.ts toDeployment` uses, and declare the second round only if
   * there IS one. Both are true whether or not the step is engaged, so this
   * does not re-break when the rule moves again. */
  const skipHaste = (): void => {
    for (const seat of [0, 1] as Seat[]) {
      if (h.state.phase === 'planning' && h.state.hasteDone && !h.state.hasteDone[seat]) {
        h.do({ type: 'doneHaste', seat });
      }
    }
  };
  h.do({ type: 'donePlanning', seat: 0 });
  h.do({ type: 'donePlanning', seat: 1 });
  skipHaste();
  h.do({ type: 'declareAttack', seat: h.state.battle!.attacker, columns: [] });
  if (h.state.phase === 'battle') {
    h.do({ type: 'declareAttack', seat: h.state.battle!.attacker, columns: [] });
  }
  const A = h.state.initiative as Seat, D = (1 - A) as Seat;
  const e = new E(h.state);
  const whale = e.spawnUnit(A, 'Good Whale', e.homeRegion(A));
  const sky = e.spawnUnit(A, 'Ephemeral Skywalker', e.homeRegion(A));
  e.spawnUnit(D, 'Rune Channeler', e.homeRegion(D));
  e.spawnUnit(D, 'Curio Drifter', e.homeRegion(D));
  for (let i = 0; i < 4; i++) h.state.players[A]!.resources.push({ kind: 'fire', state: 'open' });
  for (let i = 0; i < 5; i++) h.state.players[D]!.resources.push({ kind: 'water', state: 'open' });
  h.do({ type: 'doneDeploying', seat: h.state.deployPlayer! });
  h.do({ type: 'doneDeploying', seat: h.state.deployPlayer! });
  h.state.initiative = A;
  h.do({ type: 'donePlanning', seat: 0 });
  h.do({ type: 'donePlanning', seat: 1 });
  skipHaste();                      // and again on the way into the real battle
  h.do({ type: 'declareAttack', seat: A, columns: [[whale.id], [sky.id]] });
  h.do({ type: 'passPriority', seat: A });
  h.state.players[D]!.hand.push('Jelly');
  h.do({ type: 'playCard', seat: D, handIndex: h.state.players[D]!.hand.length - 1 });
  const dec = h.state.decision!;
  const idx = dec.options.findIndex(o => JSON.stringify(o.value) === JSON.stringify({ unit: whale.id }));
  h.do({ type: 'decide', seat: dec.seat, choice: idx });
  serveStaticBoard(h.state, h.log);
}

/**
 * Put ONE board in front of the client and answer nothing else.
 *
 * The smallest possible server: it exists because the browser client has
 * exactly one way in — `NetBackend` over `openSocket` — and `?demo` has a board
 * to show and no game to play. `spectating` empties `legal` and tells the
 * viewer nothing here is clickable, which is the truth about a still frame.
 */
function serveStaticBoard(state: GameState, log: string[]): void {
  liveSession = false;
  const server = {
    sock: null as FakeSocket | null,
    receive(): void {
      this.sock?.deliver({
        t: 'watching', room: 'DEMO', view: state, log,
        names: [state.players[0]!.name, state.players[1]!.name], peers: [true, true],
      });
    },
  };
  openSocket = () => {
    server.sock = new FakeSocket(server);
    return server.sock as unknown as WebSocket;
  };
  NET = new NetBackend('DEMO', 0, undefined, undefined, undefined, true);
  h = NET;
}

// ── bootstrap: home screen by default; ?ws=1&room=… network game,
//    ?replay=CODE a finished game, ?demo a scripted mid-battle ───────────
document.addEventListener('keydown', e => {
  // D3: Ctrl+Z in a text box is the box's own undo, and with the report (or
  // any other layer) up it is not aimed at the game at all
  if (inputOwned(e)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && NET) {
    e.preventDefault();
    NET.undo();
  }
});

/* ── CT-183: full control, held ─────────────────────────────────────────
 *
 * Registered here and not in the hotkey block below, because that block opens
 * `if (e.ctrlKey || e.metaKey) return;` — it exists to keep game hotkeys off
 * browser chords, which is the right rule for Space and Enter and exactly the
 * wrong one for the key this feature IS. See `setFullControl` for (a), (b)
 * and (c); this is only the wiring.
 *
 * The `inGame` gate lives one level down in `setFullControl`, because it is
 * about what the hold DOES rather than about which keys are heard — see there.
 */
document.addEventListener('keydown', e => {
  if (e.key === 'Control') {
    // `repeat` is the OS auto-repeat of the held key; it is not a fresh press,
    // so it must not clear a chord latch set by the key pressed in between.
    // D3: and Control pressed for a chord in a text box (Ctrl+Enter sends the
    // report) or over a layer is not a hold for the game — taking it as one
    // dropped an armed Pass all. Dropping full control below stays unguarded:
    // letting go is always safe.
    if (!ctrlIsChord && !inputOwned(e)) setFullControl(true);
    return;
  }
  // (c): Control is being used as a modifier — this is Ctrl+Z, or the
  // browser's own. Not a request for full control, and latched so the rest of
  // the hold cannot decay back into one.
  if (e.ctrlKey || e.metaKey) { ctrlIsChord = true; setFullControl(false); }
});
document.addEventListener('keyup', e => {
  if (e.key === 'Control') releaseFullControl();
});
// (b): the browser stops sending keyup the moment the window loses focus, so
// these three are the only thing between a held key and a stuck-on state.
window.addEventListener('blur', releaseFullControl);
window.addEventListener('pagehide', releaseFullControl);
document.addEventListener('visibilitychange', () => {
  if (document.hidden !== false) releaseFullControl();
});

// ── #3 hotkeys: Space = pass, Enter = primary confirm, Esc = cancel ────
/** primary "done/confirm" buttons Enter may trigger, most specific first —
 * presence in the DOM ⇒ the action is legal right now (render() guarantees) */
const ENTER_BTNS = [
  '[data-btn="passconfirm"]', '[data-btn="doneplanconfirm"]',
  // BL-47: the trigger order, once every trigger has its place
  '[data-btn="orderconfirm"]',
  // [69] "Bring none" is deliberately NOT here: Enter is how the token-less
  // attack got sent ten times in GETD, and the whole point of this bar is that
  // declining is a choice somebody makes, not a key they were already holding.
  '[data-btn="rideconfirm"]',
  // #281/#292: the same for "No counterattack" — Enter sends the counterattack
  // once units are picked, and never declines it by reflex
  '[data-btn="counterconfirm"]',
  '[data-btn="confirmattack"]', '[data-btn="confirmblocks"]', '[data-btn="draftcommit"]',
  '[data-btn="bottomcommit"]',
  '[data-btn="donedeploy"]', '[data-btn="doneplan"]', '[data-btn="donehaste"]',
];
/** Close the topmost dialog, in the order they stack — one rung per call,
 * true when something closed. Escape and a click on a dialog's scrim are the
 * same gesture, so they share this list; each rung clears exactly the state
 * its own dismiss button clears, never a second opinion about what dismissing
 * means (CT-135: the three report/post-game/trio rungs sit above the reveal
 * because they are painted above it). */
function closeTopOverlay(): boolean {
  if (inspect) { inspect = null; return true; }
  if (judgeOpen) { judgeOpen = false; return true; }
  if (helpOpen) { helpOpen = false; return true; }
  if (logOpen) { logOpen = false; return true; }
  if (binView !== null) { binView = null; return true; }
  if (erasedView !== null) { erasedView = null; return true; }
  if (concedeAsk !== null) { concedeAsk = null; concedeMatchAsk = false; return true; }
  if (cacheView !== null) { cacheView = null; return true; }
  if (postGame && !postGameHidden) { postGameHidden = true; return true; }
  if (pendingTrio) { pendingTrio = null; return true; }
  // the pick dialog is the lowest: dismissing it only HIDES it (the step is
  // still open — see pickModalHtml)
  if (pickSetOpen()) { ps.pickSetButton(pickSetDec(), 'pshide', 0, h.state.actionCount); return true; }
  if (pickOpen()) { pickHidden = true; return true; }
  // the ride-along dialog: putting it away is its Go back, back to the attack being built
  if (ui.confirmRide !== null) { ui.confirmRide = null; return true; }
  return false;
}

/** is the event's target a box being typed in? */
function typingIn(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || !!el.isContentEditable);
}
/** CT-135: every overlay a hotkey must not reach through — THE list (269 reads
 * it here). `withPick` false leaves out the two pick dialogs: those are the
 * game's own question, which Enter answers — the hotkeys' Enter branch is the
 * one caller that asks. D3: and the moment just after a sent report closes. */
function overlaysUp(withPick = true): boolean {
  const overlayUp = isReportOpen() || isRevealsOpen() || amend.isAmendOpen() || judgeOpen || helpOpen || logOpen || !!inspect
    || binView !== null || erasedView !== null || concedeAsk !== null || cacheView !== null || !!ui.menu
    || !!pendingTrio || (!!postGame && !postGameHidden) || replayActive() || reportJustSent()
    || (withPick && (pickOpen() || pickSetOpen() || ui.confirmRide !== null));
  return overlayUp;
}
/**
 * Report D3 (2026-10-16): is this key someone else's? A text box has it, a
 * layer over the game is open (the report, the judge, help, the log, the
 * inspector, any dialog, a menu, a replay), or the "Yes, activate" bar is
 * asking (D2 — it answers to Enter and Escape only, in the hotkeys below).
 * EVERY game keydown handler returns on it: 457 is the census. The hotkey
 * handler below is the one that reads its parts separately, because it is
 * also where Escape closes those layers and Enter answers the pick dialog.
 */
function inputOwned(e: KeyboardEvent): boolean {
  // CT-291: the pick dialogs too. Enter answers them (the hotkeys' own branch),
  // but a Ctrl+Z pressed over a draft or bottom pick is not aimed at the board
  // underneath it any more than one over the report is.
  return typingIn(e.target) || (inGame && (overlaysUp() || actBarUp()));
}

document.addEventListener('keydown', e => {
  // the card browser is a pre-game page, so its keys are handled before the
  // in-game guard below turns everything else off
  if (!ce.screen() && cb.handleKey(e)) return;
  if (!inGame) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.repeat) return;   // held key must not machine-gun actions
  const el = e.target as HTMLElement | null;
  const inField = typingIn(el);

  if (e.key === 'Escape') {
    // close whatever is on top first; game-state cancels only come after every
    // overlay is gone — and never while typing (the field just blurs/closes)
    if (inField) el!.blur();
    if (ui.menu) { ui.menu = null; render(); return; }
    if (closeTopOverlay()) { render(); return; }
    if (inField) return;
    // the "are you sure?" bars — Esc is their "Go back" (the doneplan one
    // advertises it on the button; the ride-along dialog's rung is in closeTopOverlay)
    if (ui.confirmCounter !== null) { ui.confirmCounter = null; render(); return; }
    if (ui.confirmDone !== null) { ui.confirmDone = null; render(); return; }
    // CR D2.8/BL-30 — ABOVE the others because it is the innermost: it stands in
    // front of a target pick that is itself in front of a cast, and Escape
    // takes one layer at a time. Press it again and `canCancelNow` below takes
    // the whole cast back, which is the "picks cleared" the entry asks for.
    if (ui.confirmTarget !== null) { ui.confirmTarget = null; render(); return; }
    if (ui.confirmPass !== null) { ui.confirmPass = null; render(); return; }
    if (ui.confirmDeploy !== null) { ui.confirmDeploy = null; render(); return; }
    if (ui.confirmHaste !== null) { ui.confirmHaste = null; render(); return; }
    if (ui.confirmAct) { ui.confirmAct = null; render(); return; }
    if (ui.tapGo) { ui.tapGo = null; render(); return; }
    if (ui.modding) { ui.modding = null; render(); return; }
    // BL-47: Escape is "↺ Start over" on a trigger order being built
    if (h.state.decision && orderPicks(h.state.decision).length) { clearOrderPicks(); render(); return; }
    if (canCancelNow()) { startCastCancel(); render(); return; }
    if (ui.carrying !== null) { ui.carrying = null; render(); return; }
    // BL-19: Esc is the Clear button's shortcut, so it must do the Clear
    // button's job — the same reset, and the same repaint-and-republish
    if (hasBuild(ui)) { resetFormation(); render(); return; }
    return;
  }

  if (inField) return;   // never fire game hotkeys while typing
  // CT-135 — EVERY OVERLAY IN THE RENDER LIST BELONGS HERE. Three did not:
  // the deploy/haste interstitial (gone since 2026-10-03, for the playback —
  // it went up MID-GAME over a board that may be offering priority, so Space
  // found [data-btn="pass"] behind it and passed), `pendingTrio` and `postGame`.
  // 269 derives this list from renderNow's own slots and names any that are
  // missing. `postGameHidden` is part of the gate on purpose: dismissing the
  // result screen puts the board back, and the hotkeys with it.
  // isReportOpen: the report form is a layer of its own (ui/report.ts) with
  // its own Escape; it is not on the ladder, but a hotkey must not reach the
  // board underneath it either
  // BL-38: …and a replay owns Space, the arrows and Escape outright. There is
  // no priority to pass in a spectator view, but the board's handler does not
  // know that, and "Space did something on the board" is not a thing a replay
  // may ever do.
  const overlayUp = overlaysUp();

  // 2026-10-03: a playback is showing — the board offers nothing to act on
  // (every frame's `legal` is empty), so the keys that act are free, and
  // Space, Enter and Escape all mean "skip" — to the next stop, and from a
  // stop, on (report #198)
  if (playbackNow && !overlayUp && [' ', 'Enter', 'Escape'].includes(e.key)) {
    e.preventDefault();
    skipPacing();
    return;
  }

  // CR D5.5/CT-28: S skips the pacing. Deliberately a bare letter and not Enter
  // or Space: those two are how game actions are confirmed, and the whole
  // promise of the skip is that it only ever moves the SCREEN forward.
  if (e.key === 's' || e.key === 'S') {
    // CR D5.5: every paced queue, not only the update backlog — during a cascade
    // the update queue is empty and the beats are the whole of the wait
    if (overlayUp || !pacedAhead()) return;
    e.preventDefault();
    skipPacing();
    return;
  }

  // owner, 2026-09-27: click a unit, then a number, and it goes into that
  // column — the front if it is free, else the back. A full column keeps it
  // in your hand, so the next number can try another.
  if (/^[1-9]$/.test(e.key) && !overlayUp) {
    if (actBarUp()) { e.preventDefault(); nudgeAct(); return; }   // D2: the bar asks first
    const ci = Number(e.key) - 1;
    if (ci >= numberableColumns()) return;
    const row = forwardRow(ui.columns[ci + ui.blockLeft], ui.backOnly);
    if (row === null) return;
    e.preventDefault();
    dropCarried(ci, row);
    render();
    return;
  }

  if (e.key === ' ') {
    if (overlayUp) return;
    if (actBarUp()) { e.preventDefault(); nudgeAct(); return; }   // D2: Space is not a yes
    const btn = document.querySelector('[data-btn="pass"], [data-btn="passconfirm"]') as HTMLButtonElement | null;
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }   // consumed: no page scroll
    return;
  }

  if (e.key === 'Enter') {
    // overlays swallow Enter so it cannot confirm game actions behind them
    // …and the pick dialog, when it is the only thing up, IS the game action
    // Enter confirms (Keep / Put on the bottom)
    // (Enter confirms the ride-along dialog's picks the same way)
    if (overlayUp && !((pickOpen() || ui.confirmRide !== null) && !ui.menu
      && !document.querySelector('.overlay:not(.pickover):not(.rideover)'))) return;
    // D3: …and that exception reads the DOM for `.overlay`, which the report's
    // scrim is not — every layer that is not a pick dialog swallows Enter here
    if (overlaysUp(false)) return;
    // D2 (owner): Enter is one of the three ways to say "Yes, activate"
    if (actBarUp()) { e.preventDefault(); confirmActivation(); render(); return; }
    for (const sel of ENTER_BTNS) {
      const btn = document.querySelector(sel) as HTMLButtonElement | null;
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); return; }
    }
    return;
  }
});

/**
 * CR D6.15 (BL-20) — the two things THE BOARD offers on a right-click of BARE
 * TABLE: view a player's erased pile, and concede.
 *
 * ⚠ THIS NARROWED, AND THE NARROWING REVERSES AN EARLIER RULING, which hung these on every
 * card menu as well, in as many words — *"so you never have to hunt for bare
 * table"* — because the original playtest asks were that neither was reachable
 * AT ALL ("We need a way to right click -> concede match :(", "I dont think
 * there's currently a way to view erased cards"). The owner has since decided
 * the opposite, 2026-08-25: *"I was referring to the concede and view erased
 * menu items. Those are for ONLY when right clicking the field. Righclicking a
 * card should only show things related to that card."*
 *
 * ⚠ WHAT MUST NOT COME BACK is the ORIGINAL complaint. Both entries stay
 * reachable from bare table, and `216-menu-scoping.test.ts` §2 is that claim.
 * Making them unreachable again would be a worse bug than the one being fixed.
 */
function boardMenuItems(): MenuItem[] {
  // [30]/[31] WHICH entries there are, and what they are called, is decided in
  // ui/inspect.ts (boardMenuEntries) where it is tested. This hangs the two
  // behaviours on them — and note that neither one ACTS: concede opens the
  // confirmation (concedeHtml), it never concedes.
  const bestOf3 = !!NET && !NET.spectating && NET.match?.bestOf === 3 && (NET.match.phase === 'game' || NET.match.phase === 'between');
  const spectating = !!NET?.spectating;
  // the way home, wherever there is no live seat to play (ui/inspect.ts says why)
  // #324: a game lost on time is over though its state is not (gameIsOver)
  const over = gameIsOver();
  const home = !NET || spectating || over;
  const toEvent = !!cube.backTo(NET?.match?.cube?.event);   // docs/25 §8
  return boardMenuEntries(h.state, NET ? NET.seat : null, { fixes: !!NET && amend.fixesOn(), reveals: revealCount(), bestOf3, spectating, home, over }).map(entry => ({
    label: entry.kind === 'home' && toEvent ? '↩ Back to the event' : entry.label,
    confirm: entry.confirm,
    go: entry.kind === 'home' && toEvent
      ? (): void => { cube.leaveFor(NET?.match?.cube?.event); }
      : entry.kind === 'log'
      ? (): void => { logOpen = true; render(); }
      : entry.kind === 'erased'
        ? (): void => { erasedView = entry.seat; render(); }
        : entry.kind === 'fix'
          ? (): void => { amend.openFix(); }
          : entry.kind === 'reveals'
            ? (): void => { openReveals(); }
          : entry.kind === 'home'
            ? (): void => { goHome(); }
          : entry.kind === 'concedeMatch'
            ? (): void => { concedeAsk = entry.seat; concedeMatchAsk = true; render(); }
          : (): void => { concedeAsk = entry.seat; concedeMatchAsk = false; render(); },
  }));
}

/** the concede confirmation — irreversible, so it is never one click */
let concedeAsk: Seat | null = null;
/** docs/22 §5.5: …and it is the whole Competitive match, not this game */
let concedeMatchAsk = false;
function concedeHtml(): string {
  if (concedeAsk === null) return '';
  const name = h.state.players[concedeAsk]!.name;
  // a test-mode game is nobody's record: leaving it is closing it, and the
  // words say so (owner, 2026-09-05); the action underneath is the same concede
  const title = concedeMatchAsk ? 'Concede the match?' : h.state.sandbox ? 'Leave the match?' : 'Concede the game?';
  const body = concedeMatchAsk
    // docs/22 §5.5: a Competitive Best of 3's "Concede match" — its own button,
    // because it is a socket message and not the game's concede action
    ? `<h3>${title}</h3>
      <p>${esc(name)} loses the match. This cannot be undone.</p>
      <button data-btn="concedematchyes">Concede match</button>
      <button data-btn="concedeno">Keep playing</button>`
    : h.state.sandbox
    ? `<h3>${title}</h3>
      <p>This is a test game — nothing is recorded. Leaving closes it.</p>
      <button data-btn="concedeyes">Leave</button>
      <button data-btn="concedeno">Stay</button>`
    : `<h3>${title}</h3>
      <p>${esc(name)} loses this game. This cannot be undone.</p>
      <button data-btn="concedeyes">Concede</button>
      <button data-btn="concedeno">Keep playing</button>`;
  return `<div class="overlay mainonly"><div class="overlaybox" role="dialog" aria-label="${title}">${body}</div></div>`;
}

// right-click any card (board, hand, bin, preview, reveal) → inspector menu
document.addEventListener('contextmenu', e => {
  if (!inGame) return;   // never paint game UI over the home screen
  // D2: no menu (its entries act) while "Yes, activate" is asking
  if (actBarUp()) { e.preventDefault(); nudgeAct(); return; }
  const t = (e.target as HTMLElement).closest('[data-prev], [data-previd]') as HTMLElement | null;
  if (!t) {
    // bare table: the board menu on its own
    const bare = boardMenuItems();
    if (!bare.length) return;
    e.preventDefault();
    ui.menu = { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY, items: bare };
    render();
    return;
  }
  e.preventDefault();
  const id = t.dataset['previd'] !== undefined ? Number(t.dataset['previd']) : undefined;
  const me = e as MouseEvent;
  // CR D6.8: the FACE. The card under the cursor now DRAWS as the copied card, so
  // "📖 … details" opening the cardboard's page would name a card that is not
  // on screen — and the rulings you want are the ones for what it currently
  // is. The physical card is still named, in the box this dialog itself shows.
  const en0 = id !== undefined ? h.state.entities[id] : undefined;
  const name = id !== undefined ? (en0 && faceOf(en0)) : t.dataset['prev'];
  if (!name || name === HIDDEN_CARD) {
    // CR D6.15/BL-20 — THE DELIBERATE CALL THE ENTRY ASKED FOR, and the one place
    // this rule does not simply mean "fewer entries". A card BACK is a card
    // you cannot read: there are no card things to offer about it, so there is
    // no scope to confuse, and falling through to the TABLE's own menu is what
    // keeps right-clicking the opponent's hand from being a dead click. That
    // was the third bullet of the entry's done-when, and this is the answer:
    // an unreadable card is not a card, for menu purposes.
    ui.menu = { x: me.clientX, y: me.clientY, items: boardMenuItems() };
    render();
    return;
  }
  const sid = t.dataset['act'] === 'stackitem' ? Number(t.dataset['id']) : undefined;
  ui.menu = { x: me.clientX, y: me.clientY, items: cardMenuItems(name, id, sid) };
  render();
});

/** BL-46: which fix a card's menu would preselect — the unit, or the first of
 * your own copies of the card (hand, then cache, then bin) — or null */
function fixPresetFor(name: string, id: EntityId | undefined): amend.FixPreset | null {
  if (!NET) return null;
  const en = id !== undefined ? h.state.entities[id] : undefined;
  if (en && en.kind === 'unit') return { kind: 'unit', id: en.id };
  if (en) return null;   // a mod, a token on the stack: not a v1 fix
  const p = h.state.players[NET.seat];
  if (!p) return null;
  const inHand = p.hand.indexOf(name);
  if (inHand >= 0) return { kind: 'move', from: 'hand', index: inHand };
  const inCache = (p.cache ?? []).findIndex(c => c.card === name);
  if (inCache >= 0) return { kind: 'move', from: 'cache', index: inCache };
  const inBin = p.bin.lastIndexOf(name);
  if (inBin >= 0) return { kind: 'move', from: 'bin', index: inBin };
  return null;
}

/**
 * The card menu — what a right-click on a readable card offers. Built here
 * and offered from TWO places: the right-click itself, and (iPad, 2026-09-05)
 * the focus rail, under the card's text, because a touch screen has no right
 * click and Safari fires no contextmenu on a long press: *"there's no way to
 * open the right click menus at all. It'd probably make sense to put those in
 * the right hand column … down under its actual text."* One list, so the two
 * cannot drift — and CR D6.15/BL-20's scoping (card things only, no field entries)
 * holds in the rail because it is the same list.
 *
 * `id` is the entity under the cursor (a unit, a mod), `sid` the stack item
 * when the card IS one — the auto-yield entry keys off whichever is there.
 */
function cardMenuItems(name: string, id: EntityId | undefined, sid: number | undefined): MenuItem[] {
  const items: MenuItem[] = [
    { label: `📖 ${name} — details, attributes & rulings`, go: () => openInspector(name, id) },
    { label: `⚖ Ask the judge about ${name}`, go: () => {
        judgeOpen = true;
        judgeDraft = `I have a question about ${name}. `;
        render();
      } },
  ];
  // #2: auto-yield toggle — on units, and on TRIGGER items on the stack
  // (keyed by the trigger's source entity id; net games only, stored per room)
  if (NET) {
    let yid: EntityId | undefined;
    let yname = name;
    const en = id !== undefined ? h.state.entities[id] : undefined;
    if (en && en.kind === 'unit') yid = en.id;
    else if (sid !== undefined) {
      const it = stackItemById(sid);
      if (it && it.kind === 'triggered' && it.sourceId !== undefined) {
        yid = it.sourceId;
        yname = h.state.entities[it.sourceId]?.card ?? it.card ?? name;
      }
    }
    // BL-18: full control does not offer an auto-yield, because it would not
    // honour one — planAutoPass hands `autoPassDecision` an empty yield set.
    if (yid !== undefined && !fullControlOn()) {
      const on = yieldMap.has(yid);
      const target = yid;
      items.push({
        label: on ? `⏩ Stop auto-yielding to ${yname}'s triggers`
                  : `⏩ Auto-yield to ${yname}'s triggers`,
        go: () => {
          if (on) yieldMap.delete(target); else yieldMap.set(target, yname);
          saveYield();
          render();
        },
      });
    }
  }
  // BL-46 — "Propose: move this card" (owner, 2026-10-16): a fix about THIS
  // card, the dialog opened with it chosen. A unit on the board (anyone's —
  // it is public), or one of YOUR cards in hand, cache or bin; never a card in
  // the opponent's hidden zones. Touch reaches it too: the rail's card menu is
  // this same list.
  const preset = NET && amend.fixesOn() ? fixPresetFor(name, id) : null;
  if (preset) items.push({ label: '🛠 Propose: move this card', go: () => amend.openFix(preset) });
  // CR D6.15/BL-20: card things only. `boardMenuItems()` is NOT appended here —
  // concede and "view erased" are field entries and belong to a right-click of
  // bare table, which still offers them.
  return items;
}

// the ghost cards the motion layer flies need the same art resolution the
// board uses (registry image overrides included) — except a card this client
// may not see, which has no art and flies as a card back
initAnim({ art: (name: string) => (name === HIDDEN_CARD ? '' : art(name)) });

const params = new URLSearchParams(location.search);
/** false on the home screen — the game click-fallback must not fire there */
// BL-38: `?replay=` belongs here for exactly the reason the next comment
// gives. It was missed first time round, and the symptom is precise: the
// replay opens, the board paints, and then the profile fetch lands a moment
// later and paints the HOME SCREEN over it — until the first ▶, whose own
// push repaints the board. A fake DOM cannot see it (nothing resolves there);
// a real browser shows it every time.
const inGame = (params.has('room') && !!params.get('room')!.trim()) || params.has('demo')
  || params.get('learn') === 'play' || !!params.get('replay') || !!params.get('question')
  || params.get('challenge') === 'play' || params.get('challenge') === 'watch';
// accounts: fetch the profile behind the stored token, and give the module a
// way to repaint. In a game the repaint is a no-op — a profile push arriving
// mid-game must never paint the home screen over the board.
acct.initAccounts({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// …except the deck page, which a constructed WAITING ROOM opens too ("My
// decks →"): there its Return to Lobby must paint the room again, or the
// player is stuck on the deck page until they reload (found 2026-11-02).
// renderNow paints the waiting room while NET.waiting. test/908.
dk.initDecks({ app: $app, rerender: () => { if (!inGame) renderHome(); else if (NET?.waiting) render(); } });
tt.initTabletop({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// a reload on `?table=<deck id>` comes back to the table (docs/19)
tt.registerTableResolver('deck', dk.tabletopHostFor);
tt.registerTableResolver('challenge', chal.tabletopHostFor);
// docs/26 — a shared deck table, at ?collab=<code>: the builder on a session the server holds
co.initCollab({
  app: $app, rerender: () => { if (!inGame) renderHome(); },
  hostBase: dk.sharedTableBase, adopt: dk.adoptShared, adoptReply: dk.adoptReply,
});
cb.initCards({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
meta.initMeta({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
lg.initLeague({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
chal.initChallenge({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// docs/25 — a cube draft event, at ?cube=<CODE> (or ?cube=1, my events)
cube.initCube({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// BL-16: the operator dashboard, at ?admin=1 or from an admin's own profile.
// Every route it calls 404s to a non-admin, so this costs a signed-out browser
// one refused fetch and nothing else.
admin.initAdmin({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// BL-17: the judges' review of the rules bot's answers, at ?judging=1 or from a
// judge's or the owner's profile; its routes 404 to anybody else
jr.initJudgeReview({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
ce.initCardEditor({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// the rules review page, at ?crreview=1 or from a judge's or admin's profile
crr.initCrReview({ app: $app, rerender: () => { if (!inGame) renderHome(); } });
// BL-01 — the matchmaking queue. Its page (pages/queue.ts) borrows the home
// screen's deck picker rather than growing a second one: which decks are
// offered for constructed is a rule with one home (deckPickerHtml), and a queue
// that offered a different set would be a second answer to the same question.
mm.initQueue({
  app: $app,
  rerender: () => { if (!inGame) renderHome(); },
  chosenDeck: savedDeck,
  token: acct.token,
  rating: (mode: string) => acct.currentUser()?.profile.rating?.[mode] ?? null,
  // BL-42: the queue minted a guest account mid-flow. Adopt it as the login —
  // it is one — so the post-game screen can offer to keep it.
  onGuest: acct.adoptToken,
});
// BL-15: the unofficial notice, the shop links and the legal pages. Paints
// outside #app and owns its own clicks (data-legal, never data-btn), so
// render()'s innerHTML wipe cannot touch it and nothing here has to know.
installLegal();
// the Report form: its own layer beside #app, on every page — the pill off
// the board, the rail button on it (ui/report.ts)
installReport(reportOpenChanged);
// the bell, the invite popup and the waiting room's friends panel — a layer
// beside #app on every page that is not a board (ui/inbox.ts)
// the app frame's toolbar (pages/frame.ts): who is signed in, and the bell's count
setChromeSource(() => ({ signedIn: !!acct.currentUser(), alerts: inboxUnread(), alertsOpen: inboxListOpen() }));
// a newer bundle waits while a reload would interrupt a seated player's game
// or lose a form, the deck table, a challenge run or a half-typed box
installBuildCheck({
  busy: () => {
    const el = document.activeElement as HTMLInputElement | null;
    const playing = !!NET && NET.joined && !NET.spectating && !NET.waiting && !!h.state && !gameIsOver();
    return playing || isReportOpen() || amend.isAmendOpen() || tt.tableOpen() !== null || params.get('challenge') === 'play'
      || ((el?.tagName === 'TEXTAREA' || el?.tagName === 'INPUT') && !!el.value);
  },
});
installInbox({
  token: acct.token,
  authHeaders: () => acct.authHeaders(),
  room: () => (NET?.waiting ? NET.room : null),
  quiet: () => inGame && !NET?.waiting,
  friendsChanged: acct.reloadMe,
  tz: () => acct.currentUser()?.availability?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  // from a waiting room (a game page) the League page is a navigation away;
  // anywhere else it is the screen, opened the way its nav button opens it
  openLeague: season => {
    if (inGame) { location.search = `?league=${encodeURIComponent(season || '1')}`; return; }
    acct.leaveScreen();
    lg.openLeague(season || undefined);
  },
  playLeague: lg.playMatch,
  leagueChanged: lg.refresh,
});
// the Players tab reads who is playing what off the inbox's poll
acct.setLiveFriends(() => shareFriends().friends);
onShareFriends(acct.liveFriendsChanged);
// a room made from a friend's Play invites them once this seat is in it
if (params.get('invite') && params.get('room') && params.get('watch') !== '1') inviteOnArrival(params.get('room')!.trim(), params.get('invite')!);
// docs/22 §5.4: the sideboarding countdown, patched in place once a second
mt.installCountdown();
// BL-46: the agreed-fix dialog and the bar the other seat answers on — a layer
// of its own beside #app, like the report form (ui/amend.ts)
amend.installAmend({
  send: msg => NET?.sendMsg(msg, true),
  view: () => (NET && inGame && NET.joined && !NET.waiting ? { state: h.state, seat: NET.seat, names: NET.names } : null),
  openChanged: reportOpenChanged,
  proposalChanged: () => { if (autoPassTimer !== null) { cancelAutoPass(); ui.autoAt = -1; } },
  castPending: () => cancelableCast(),
});
// the rules review page's selection chip, comment composer and sheet (ui/crlayer.ts)
installCrLayer();
// tablets and foldables (2026-09-27): html.touch, the one-shot click swallow
// a peek or a drag needs, and the taps that stand in for Ctrl and hover
// (ui/touch.ts)
installTouch({
  toggleFullControl: () => setFullControl(!fullControlHeld),
  // a held finger on an info block's resources gets the resource window, as
  // a hovering mouse does (the mouseover listener above)
  peekResources: el => {
    if (!resSumRow(el)) return false;
    zoomOff();
    resSumAt(el, resSumFor);
    return true;
  },
  peekResourcesEnd: resSumOff,
  zoomGo: hit => {
    // board round 8: an entry of the card menu under a finger's read
    const i = hit.dataset['zmi'];
    if (i !== undefined) { readMenuItems[Number(i)]?.go(); render(); return; }
    BOARD_BTNS['tapgo']?.(document.body, new MouseEvent('click')); render();
  },
});
// drag to play and to build formations (ui/drag.ts); the plans are above,
// beside dropCarried, and every drop is a click route
installDrag({
  sourceOf: dragSourceOf,
  plan: dragPlanFor,
  started: () => { peekEnd(); zoomOff(); resSumOff(); hideHoverTip(); setHoverArrows(null); },
  ended: () => { if (dragPaintPending) render(); },
});
// zoom in on a card (BL-77): a middle press, or a held button or finger, on
// anything that wears `data-zoom` — on every page, not only the tabletops
installPressZoom();
// docs/22 §5.4: the Competitive sideboarding table drags too — its drop is
// the tap's own move (ui/match.ts moveCopy)
mt.installSideboardTable(matchActions);
// the ? rules overlay off the board — home, cards, decks, metagame, account —
// as its own layer, opened by any [data-help] (ui/helplayer.ts)
installHelpLayer();
// report #224: this game's past reveals, off the table menu (ui/reveallog.ts)
installRevealsLayer({
  name: seat => h.state.players[seat]?.name ?? '',
  mySeat: () => (NET ? NET.seat : null),
  card: n => cardHtml(n),
});
// BL-38: the replay transport. A layer for the usual reason — renderNow()
// writes over #app on every frame and would wipe the controls with it.
installReplayBar();
// CR D8.1 — Learn to Play: the menu (opened by any [data-learn]) and the lesson
// window, both layers beside #app. The window only has lessons to show in a
// `?learn=play` game; off the board it is the reader the menu opens.
installLearnMenu();
installLessonLayer({
  get lessons() { const cur = learn.currentSolo(); return cur ? gameLessons(!!cur.progress.tips) : []; },
  ctx: () => (learn.currentSolo() && NET?.joined && NET.state
    ? { state: NET.state, legal: NET.legal, seat: NET.seat } : null),
  seen: () => (learn.currentSolo()?.progress ?? learn.loadProgress())?.seen ?? [],
  markSeen: id => {
    const p = learn.currentSolo()?.progress ?? learn.loadProgress();
    if (p && !p.seen.includes(id)) { p.seen.push(id); learn.saveProgress(p); }
  },
  // CR D8.1, first playtest: "sign in (or play as a guest) to ask the judge" makes
  // no sense to someone learning the game. A learner with no session is given
  // a guest one — the queue's own move (BL-42), an ordinary account unnamed.
  judge: async (q, context) => {
    if (!acct.token()) {
      try {
        const out = await (await fetch('/api/auth/guest', { method: 'POST' })).json() as { ok?: boolean; token?: string };
        if (out.ok && out.token) acct.adoptToken(out.token);
      } catch { /* answered below */ }
    }
    if (!acct.token()) return { answer: 'The judge is not available right now — try again in a moment.', cards: [], failed: true };
    const r = await judgeRequest(q, context);
    return { answer: r.answer, cards: r.cards.map(c => c.title), ...(r.ok ? {} : { failed: true }) };
  },
  endActions: c => [
    ...(c.state.winner !== c.seat ? [{ btn: 'learn-rewind', label: '↺ Rewind this turn' }] : []),
    { btn: 'learn-new', label: 'New game', primary: true },
    { btn: 'learn-home', label: 'Home' },
  ],
  onAction: btn => {
    const cur = learn.currentSolo();
    if (btn === 'learn-rewind' && cur && NET?.state) {
      cur.progress.seen = cur.progress.seen.filter(id => id !== 'end');
      closeLesson();
      cur.server.rewindToTurn(NET.state.turn);
    } else if (btn === 'learn-new' && cur) {
      location.search = `?learn=play&el=${cur.progress.element}&new=1${cur.progress.tips ? '&tips=1' : ''}`;
    } else if (btn === 'learn-home') {
      location.href = location.pathname;
    }
  },
});
// docs/21 — a weekly challenge run's meter and end panel: a layer beside #app
installChallengeLayerHere();
// a background tab's title flashes when the game wants you (ui/tabalert.ts)
installTabAlert();
if (params.has('room') && params.get('room')!.trim()) {
  const room = params.get('room')!.toUpperCase().trim();
  const sp = params.get('seat');
  const seat: Seat | null = sp === '0' ? 0 : sp === '1' ? 1 : null;
  const urlEls = params.get('els')?.split(',').map(s => s.trim()).filter(Boolean);
  // BL-29: `?watch=1` on a room link opens it as a SPECTATOR — no seat, the
  // whole board, nothing clickable. The seat parameter is ignored on purpose:
  // a watch link that also asked for a seat would be two requests at once.
  NET = new NetBackend(room, seat, params.get('mode') ?? undefined,
    urlEls?.length ? urlEls : undefined, params.get('clock') ?? undefined,
    params.get('watch') === '1');
  h = NET;
  loadYield();       // #2: per-room auto-yield choices survive a refresh
  loadSeenDrop();    // …and so do the cards you have crossed off the hand aid
  renderConnecting();
} else if (params.get('learn') === 'play') {
  // CR D8.1 — Learn to Play: a NetBackend whose "server" is the SoloServer in this
  // page. Everything from here on is the ordinary NET path, bot hidden and all.
  const solo = learn.startSolo(params.get('el'), {
    fresh: params.get('new') === '1',
    tips: params.get('tips') === '1',   // BL-11: the client tips only (a new game; a resumed one keeps its kind)
    onBotStuck: why => noteBar(`the Tutorial Bot got stuck: ${why}`, { log: true }),
  });
  // a reload continues this game rather than dealing another
  if (params.get('new') === '1') history.replaceState(null, '', `?learn=play&el=${solo.progress.element}`);
  openSocket = () => solo.server.socket() as unknown as WebSocket;
  NET = new NetBackend('LEARN', 0);
  h = NET;
  connectingLine = 'Setting up your lesson…';   // in this page: no server to connect to
  renderConnecting();
} else if (params.get('challenge') === 'play') {
  // docs/21 — a weekly challenge run: the Learn to Play room with the
  // challenge's deal and the dummy. No saved run (a stale link): the page.
  const run = chrun.startRun(params.get('id'), { onBotStuck: why => noteBar(`the dummy got stuck: ${why}`, { log: true }) });
  if (!run) {
    location.search = '?challenge';
  } else {
    openSocket = () => run.server.socket() as unknown as WebSocket;
    NET = new NetBackend('CHALLENGE', 0);
    h = NET;
    connectingLine = 'Setting up the challenge…';
    renderConnecting();
  }
} else if (params.get('challenge') === 'watch') {
  // docs/21 — watch a closed week's run: the BL-38 replay viewer, dealt the
  // challenge's game. The run names its challenge; the calendar has its deal.
  const runId = params.get('run') ?? '';
  connectingLine = 'Loading the run…';
  renderConnecting();
  void (async () => {
    try {
      const [run, cal] = await Promise.all([
        fetch(`/api/challenge/run/${encodeURIComponent(runId)}`, { headers: acct.authHeaders(false) }).then(r => r.json()),
        fetch('/api/challenge', { headers: acct.authHeaders(false) }).then(r => r.json()),
      ]) as [{ challengeId?: string; name?: string; deck?: CardName[]; actions?: Action[] } & Partial<Pick<ReplayMeta, 'verdict' | 'partedAt' | 'refusedAt' | 'cardsChanged'>>,
        { current?: ChallengeDef | null; past?: ChallengeDef[] }];
      const def = [...(cal.current ? [cal.current] : []), ...(cal.past ?? [])].find(c => c.id === run.challengeId);
      if (!def || !run.deck || !run.actions) throw new Error('no such run');
      const rs = new ReplayServer({
        seed: def.seed, mode: 'constructed', names: [run.name ?? 'Player', 'Dummy'], actions: run.actions,
        decks: [run.deck, [...DUMMY_DECK]], lesson: challengeDeal(def),
      }, 0, true);
      liveSession = false;
      openSocket = () => rs.socket() as unknown as WebSocket;
      NET = new NetBackend(def.title, 0, undefined, undefined, undefined, true);
      h = NET;
      // the server's verdict (server/challenge-resim.ts): this engine's walk
      // against the fingerprints the verifier recorded. A run that has none,
      // or a server that sent none, is UNVERIFIED — never "as recorded" on
      // the strength of nothing (it once was, hard-coded, and a run whose
      // rules had changed played a different game under the green badge)
      const verdict = run.verdict === 'as-recorded' || run.verdict === 'reconstruction' ? run.verdict : 'unverified';
      const partedAt = typeof run.partedAt === 'number' ? run.partedAt : null;
      openReplay(rs, {
        code: def.title, verdict: verdict === 'reconstruction' && partedAt === null ? 'unverified' : verdict, forked: false,
        partedAt, refusedAt: typeof run.refusedAt === 'number' ? run.refusedAt : null,
        exitTo: `?challenge=1&board=${encodeURIComponent(def.id)}`,
        ...(run.cardsChanged ? { cardsChanged: run.cardsChanged } : {}),
      });
    } catch {
      uiError = 'that run cannot be watched';
      render();
    }
  })();
} else if (params.get('replay')) {
  /* BL-38 — WATCH A FINISHED GAME BACK.
   *
   * `?replay=CODE[&seat=N&at=K]`. The third user of the `openSocket` seam: the
   * saved log is driven through a ReplayServer in this page, which speaks the
   * spectator protocol, so NetBackend and the whole board renderer treat it as
   * a live room somebody is watching. `spectating` is what empties `legal` and
   * makes the board unclickable — a replay must not offer an affordance.
   *
   * `&at=K` opens at an action index, which is what every playtest report has
   * been stamping since the 🐛 button existed (`actionIndex`, server/main.ts).
   *
   * The fetch is what gates this: the route is 404 unless you played the game
   * or hold the admin flag, so there is nothing to check here.
   */
  type ReplayPayload = Partial<ReplayMeta> & {
    ok?: boolean; file?: unknown; mySeat?: Seat | null; asAdmin?: boolean;
  };
  const code = params.get('replay')!.toUpperCase().trim();
  connectingLine = 'Loading the replay…';
  renderConnecting();
  void (async () => {
    let r: ReplayPayload | null = null;
    try {
      const res = await fetch(`/api/replay/${encodeURIComponent(code)}`, { headers: acct.authHeaders(false) });
      r = res.ok ? await res.json() as ReplayPayload : null;
    } catch { r = null; }
    if (!r?.ok || !r.file) {
      uiError = `no replay for ${code} — either it is not a game you played, or there is no such game`;
      render();
      return;
    }
    const meta: ReplayMeta = {
      code, verdict: r.verdict ?? 'unverified', forked: !!r.forked,
      partedAt: r.partedAt ?? null, refusedAt: r.refusedAt ?? null,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.cardsChanged ? { cardsChanged: r.cardsChanged } : {}),
    };
    // the seat you played; an admin did not play it and opens omniscient,
    // which is what they came for (Bena, 2026-09-23)
    // (spec 27: a table's seat is any of its seats)
    const seat: Seat = typeof r.mySeat === 'number' && r.mySeat > 0 ? r.mySeat : 0;
    if (meta.verdict === 'unreplayable') {
      // nothing to drive: the file never recorded its own deal. The bar says
      // so rather than the page simply failing to open.
      liveSession = false;
      openReplay(new ReplayServer({ seed: 0, actions: [] }, 0, true), meta);
      uiError = '';
      render();
      return;
    }
    let rs: ReplayServer;
    try {
      rs = new ReplayServer(r.file as ConstructorParameters<typeof ReplayServer>[0], seat, !!r.asAdmin);
    } catch (err) {
      uiError = `this game cannot be replayed in the browser: ${err instanceof Error ? err.message : String(err)}`;
      render();
      return;
    }
    liveSession = false;   // a finished game: nobody is connected to it
    openSocket = () => rs.socket() as unknown as WebSocket;
    NET = new NetBackend(code, seat, undefined, undefined, undefined, true);
    h = NET;
    openReplay(rs, meta);
    const at = Number(params.get('at'));
    if (Number.isFinite(at) && at > 0) rs.seek(at);
  })();
} else if (params.get('question')) {
  /* THE RULES QUESTION BOARD — `?question=<id>` (ui/questions.ts).
   *
   * A staged board, walked by the replay viewer: the same read-only spectator
   * board, transport and card zoom, with the question above the transport.
   * Nothing is fetched, so it needs no account and no server room — the link
   * is the whole of it. It opens on the question's chosen moment, both hands
   * showing: a question is about the board, not about a seat.
   */
  const q = questionById(params.get('question'));
  if (!q) {
    // the join screen's error, with its way home — never a board for nothing
    uiError = 'There is no rules question at that link. It may have been renamed or answered.';
    renderConnecting();
  } else {
    const staged = stageQuestion(q);
    const rs = new ReplayServer(staged.file, 0, true, staged.dealt);
    liveSession = false;
    openSocket = () => rs.socket() as unknown as WebSocket;
    NET = new NetBackend(QUESTION_ROOM, 0, undefined, undefined, undefined, true);
    h = NET;
    connectingLine = 'Setting up the board…';
    renderConnecting();
    openReplay(rs, {
      code: 'Rules question', verdict: 'staged', forked: false, partedAt: null, refusedAt: null,
      question: {
        id: q.id, title: q.title, asked: q.asked, readings: q.readings, client: q.client,
        cards: q.cards.map(n => ({ name: n, html: iconizeText(getCard(n).text ?? '') })),
        marks: staged.marks,
        link: questionUrl(location.origin, q.id),
      },
    });
    rs.seek(staged.opens);
  }
} else if (params.get('demo') === 'ffa') {
  demoFfa();
  render();
} else if (params.has('demo')) {
  demoBattle();
  render();
} else {
  // BL-01: `?queue=1` lands straight on the queue screen. That is where the
  // post-game screen's "Find a game" button goes — the same
  // navigate-by-query-string move every other transition here makes.
  /* BL-42 — the queue deep links.
   *
   *   ?queue=1                    just open the screen (the post-game button)
   *   ?queue=draft&vs=<id>        JOIN THAT PERSON'S GAME — what the Discord
   *                               announcement links to, so "click and join"
   *                               is one click and not four
   *
   * The `vs` form goes straight in: no account needed for draft (the queue
   * mints a guest), and the server answers with a plain error if that game has
   * since gone rather than leaving them on a spinner. */
  const qParam = params.get('queue');
  if (qParam === '1') {
    mm.openQueue();
  } else if (qParam === 'draft' || qParam === 'constructed') {
    mm.openQueue();
    mm.joinFromLink(qParam, params.get('ranked') !== '0', params.get('vs'));
  }
  renderHome();
  // the shareable ways into the help: `?rules` (the reference), `?rules=book`,
  // `?rules=cr` (`&at=608.2b` for one rule), `?rules=tutorial` — each a link
  // with its own preview (server/linkpreview.ts) — and `?learn`, the Learn to
  // Play menu (`?learn=play` is the game, above)
  if (params.has('rules')) {
    setCrAt(params.get('at'));
    openHelp(params.get('rules') || 'rules');
  } else if (params.has('learn')) {
    openLearnMenu();
  }
}

// BL-06 — the second of test mode's two lines (see the import above). Every
// callback is a read of state main.ts already holds; nothing here is new
// machinery, and ui/sandbox.ts owns the rest of the feature.
installSandbox({
  state: () => (h ? h.state : null),
  seat: () => (NET ? NET.seat : null),
  room: () => (NET ? NET.room : null),
  act,
});

/** docs/21: the challenge run's layer, and what its buttons do. Rewind and
 * retry stay on the board; give up and the end panel go to the page. */
function installChallengeLayerHere(): void {
  chrun.installChallengeLayer({
    home: () => { location.href = location.pathname; },
    page: () => { location.search = '?challenge'; },
    signIn: () => { location.search = '?challenge=1&signin=1'; },
    rewind: run => { if (NET?.state) run.server.rewindToTurn(NET.state.turn); },
    retry: run => {
      chrun.freshRun(run.def, run.deck);
      location.search = `?challenge=play&id=${encodeURIComponent(run.def.id)}`;
    },
  });
}
