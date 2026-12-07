/* The public reducer: apply(state, action) -> { state, events, pendingDecisions }
 * plus legalActions(state, seat) and createGame(seed).
 *
 * apply() clones the state, dispatches through E, and catches the control
 * signals. It never mutates its input; on IllegalAction it throws and the
 * caller keeps the old state.
 */
import type {
  Action, ActivateVia, AmendEdit, ApplyResult, CardName, Decision, EffectPart, Element, EngineEvent, Entity,
  EntityId, FormationSpot, GameMode, GameRules, GameState, ResourceKind, Seat, StackItem, TargetRef,
} from './types.ts';
import { ACTIVATIONS_PER_TURN, E, GameEnded, IllegalAction, PICKED, STACK_VIRUS_HOSTS, Suspended, hiddenSegment, nthUseKey, other, planningStep, type ChainRest, type CostOpts } from './engine.ts';
import {
  affinityPips, ambushEffect, canonicalCardName, costAmount, effectByKey, getCard, graftCauseIndex, isAugment, isGraftable,
  isObjectCard, playedKind, registerSynthetic, requiresTargets, specForSlot, type AbilityCost, type ActivatedAbility, type CardDef,
  type EffectDef,
} from './cards/dsl.ts';
import { DECK_LIST, createsOf } from './cards/registry.ts';
import { dealSummary, draftPool, sanitizeDraftDeal, type DraftDeal } from './draftdeal.ts';
import { checkLessonDeck, sanitizeLessonDeal, type LessonDeal } from './lessondeal.ts';
import { rngShuffle, rngNext } from './rng.ts';
import { amendProblem, amendText } from './amend.ts';
import { counterPickOption, counterSplitCaps, counterSplitUnits, counterStopOption, isCounterPick } from './counter-split.ts';

export { IllegalAction };


// ── game creation ─────────────────────────────────────────────────────

export const ALL_ELEMENTS: Element[] = ['fire', 'water', 'earth', 'wood', 'metal', 'light', 'dark'];

/** the default trio when none is chosen (the first fully-scripted one) */
export const DRAFT_TRIO: Element[] = ['fire', 'water', 'earth'];

/** The elements a draft of `count` is played with when none are chosen. Three
 * is DRAFT_TRIO, as it always was; two is fire+wood, the pair the rulebook's
 * Quick Start suggests for a first game (BL-43); anything else is the first
 * `count` in canonical order. */
export function defaultElements(count = 3): Element[] {
  if (count === 3) return [...DRAFT_TRIO];
  if (count === 2) return ['fire', 'wood'];
  return ALL_ELEMENTS.slice(0, count);
}

/** BL-44: the elements a resource may be made of that this game does not deal —
 * in a draft, the ones outside its trio; everywhere else none (`elements` is all
 * seven). Any element resource is legal (CR 105.9a's reasoning, owner 2026-09-19:
 * "it's technically legal to make a Fire resource, even if you don't have any Fire
 * cards in the deck"); these are offered after everything else so the menus keep
 * them behind "more…". */
export function offElements(s: Pick<GameState, 'elements'>): Element[] {
  return ALL_ELEMENTS.filter(el => !s.elements.includes(el));
}

/** Sanitize a requested draft element set: exactly `count` distinct real
 * elements (3 unless a custom deal says otherwise), in canonical order —
 * anything else falls back to defaultElements(count). */
export function sanitizeTrio(els: unknown, count = 3): Element[] {
  if (!Array.isArray(els)) return defaultElements(count);
  const picked = ALL_ELEMENTS.filter(e => els.includes(e));
  return picked.length === count ? picked : defaultElements(count);
}

/** Constructed deck rules (Manual: min 30 cards, max 2 copies) against the
 * scripted pool. Returns the cleaned list or a human-readable error.
 *
 * The cleaned list is in CANONICAL names, position for position: a deck saved
 * or pasted under a card's other name (registerAlias — "Counter Theif", the
 * printed spelling of Counter Thief, or a card renamed upstream) is the same
 * deck, and the copy cap counts the two spellings as one card. Positions never
 * move, so a stored deck still shuffles into exactly the game it dealt. */
export function checkDeck(cards: unknown): { ok: true; cards: CardName[] } | { ok: false; error: string } {
  if (!Array.isArray(cards) || cards.some(c => typeof c !== 'string')) {
    return { ok: false, error: 'a deck must be a list of card names' };
  }
  const list = (cards as CardName[]).map(canonicalCardName);
  const pool = new Set(DECK_LIST);
  const unknown = [...new Set(list.filter(n => !pool.has(n)))];
  if (unknown.length) {
    return { ok: false, error: `not in the scripted pool: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` (+${unknown.length - 5} more)` : ''}` };
  }
  if (list.length < 30) return { ok: false, error: `a constructed deck needs at least 30 cards (got ${list.length})` };
  const counts = new Map<string, number>();
  for (const n of list) counts.set(n, (counts.get(n) ?? 0) + 1);
  const over = [...counts.entries()].filter(([, c]) => c > 2).map(([n]) => n);
  if (over.length) return { ok: false, error: `max 2 copies of each card: ${over.slice(0, 5).join(', ')}` };
  return { ok: true, cards: [...list] };
}

/**
 * CR D8.2 — SINGLE CARD DUEL: the goofy format where a deck is thirty copies of
 * ONE card. Not a rule change: a constructed game with a deck `checkDeck`
 * would refuse on the copy cap and nothing else, so everything after the deal
 * is ordinary constructed play.
 *
 * Which ROOMS may use such a deck is the server's call (`Room.single`) — the
 * engine accepts one from anybody, which cannot change a single game that
 * already exists: every deck recorded before Single Card Duel existed passed `checkDeck`.
 */
export const SINGLE_CARD_COPIES = 30;

/** the thirty-card deck for `name`, or the reason there is none */
export function checkSingleCard(name: unknown): { ok: true; cards: CardName[] } | { ok: false; error: string } {
  if (typeof name !== 'string' || !name) return { ok: false, error: 'pick a card' };
  const card = canonicalCardName(name);   // an alias is the same card (see checkDeck)
  if (!DECK_LIST.includes(card)) return { ok: false, error: `not a card you can put in a deck: ${name}` };
  return { ok: true, cards: Array.from({ length: SINGLE_CARD_COPIES }, () => card) };
}

/**
 * CR D8.2d, D8.2c — can a deck of nothing but `name` ever put a unit on the table? A unit
 * card can, and so can anything that creates a unit token — read off the
 * DECLARED `creates` (registry.ts `createsOf`, which the conformance pass
 * keeps honest), never the printed text.
 *
 * Two duellists whose cards both fail this can never enter each other's
 * region, so the game is a DRAW before it is dealt (the owner, 2026-09-18) —
 * the server's `setRoomDeck` asks, and the picker warns about a card that fails.
 */
export function makesUnits(name: string): boolean {
  const isUnit = (n: string): boolean => {
    const k = getCard(n).kind;
    return k === 'unit' || k === 'spellUnit';
  };
  return isUnit(name) || createsOf(name).some(isUnit);
}

/** Is this list a single-card deck? — exactly thirty of one deck card */
export function checkSingleDeck(cards: unknown): { ok: true; cards: CardName[] } | { ok: false; error: string } {
  if (!Array.isArray(cards) || cards.length !== SINGLE_CARD_COPIES
    || cards.some(c => typeof c !== 'string' || canonicalCardName(c) !== canonicalCardName(cards[0]))) {
    return { ok: false, error: `a single-card deck is ${SINGLE_CARD_COPIES} copies of one card` };
  }
  return checkSingleCard(cards[0]);
}

/** the most seats a table may have (spec 27 §0: 3 and 4 first, up to 6 later) */
export const MAX_SEATS = 6;

export function createGame(
  seed: number,
  names: [string, string] = ['Player 1', 'Player 2'],
  mode: GameMode = 'shared',
  draftElements?: Element[],
  /** mode 'constructed': each seat's deck list (validate with checkDeck first) */
  decks?: [CardName[], CardName[]],
  deal?: DraftDeal,
  lessonDeal?: LessonDeal,
  rules?: GameRules,
): ApplyResult {
  return buildGame(seed, names, mode, draftElements, decks, deal, lessonDeal, rules);
}

/**
 * A table of three to six players (spec 27): free-for-all. The same deal as
 * `createGame`, one region, hand and deck per seat; no lesson deals.
 */
export function createTable(
  seed: number,
  names: string[],
  mode: GameMode = 'shared',
  draftElements?: Element[],
  decks?: CardName[][],
  deal?: DraftDeal,
  rules?: GameRules,
): ApplyResult {
  if (names.length < 3) throw new Error('a table has three or more players; use createGame for two');
  return buildGame(seed, names, mode, draftElements, decks, deal, undefined, rules);
}

function buildGame(
  seed: number,
  names: string[],
  mode: GameMode,
  draftElements?: Element[],
  /** mode 'constructed': each seat's deck list (validate with checkDeck first) */
  decks?: CardName[][],
  /** BL-43, mode 'draft' only: a custom deal, already resolved. Absent — or
   * equal to the defaults with nothing excluded — is the standard game, dealt
   * by exactly the path every game before BL-43 took. Ignored in other modes. */
  deal?: DraftDeal,
  /** CR D8.1, mode 'constructed' only: a Learn to Play deal (lessondeal.ts) —
   * per-seat hands, draws, stacked decks and Shard income. */
  lessonDeal?: LessonDeal,
  /** Competitive (doc 22 §3.1): the printed initiative-first step order
   * (constructed or draft), and a match's games 2-3 chosen initiative
   * (constructed only).
   * Absent (or empty) is every other game, dealt by exactly the path every
   * game before CC took: the same RNG draws, the same state, byte for byte
   * (800 holds it there). */
  rules?: GameRules,
): ApplyResult {
  let rngState = seed >>> 0;
  const draftDeal = mode === 'draft' ? sanitizeDraftDeal(deal) : undefined;
  if (lessonDeal && mode !== 'constructed') throw new Error('a lesson deal needs constructed mode');
  if (rules?.sequential !== undefined && rules.sequential !== true) throw new Error('rules.sequential is true or absent');
  const seats = names.length;
  if (seats < 2 || seats > MAX_SEATS) throw new Error(`a game has 2 to ${MAX_SEATS} players`);
  if (seats > 2 && lessonDeal) throw new Error('a lesson is a two-player game');
  if (rules?.initiative !== undefined && !(Number.isInteger(rules.initiative) && rules.initiative >= 0 && rules.initiative < seats)) throw new Error('rules.initiative is a seat');
  const ruled = rules?.sequential === true || rules?.initiative !== undefined;
  // report #356 (owner, 2026-11-08): Competitive is the rules SET, on Draft as
  // on Constructed — so the in-turn steps take a draft game too. A chosen
  // initiative is a match's games 2-3, and a match is constructed.
  if (rules?.sequential && mode !== 'constructed' && mode !== 'draft') throw new Error('the Competitive rules need constructed or draft mode');
  if (rules?.initiative !== undefined && mode !== 'constructed') throw new Error('a chosen initiative needs constructed mode');
  if (ruled && lessonDeal) throw new Error('a lesson deal takes no Competitive rules');
  const lesson = lessonDeal ? sanitizeLessonDeal(lessonDeal) : undefined;
  const elementCount = draftDeal?.elements ?? 3;
  const trio = sanitizeTrio(draftElements ?? defaultElements(elementCount), elementCount);
  const deckCards: CardName[] = [];
  if (mode === 'draft') {
    // the physical live-draft deck: one copy of each card of the chosen trio
    // (54 per element + 5 per hybrid pair = 177 for a trio), less whatever a
    // custom deal left out
    deckCards.push(...draftPool(trio, draftDeal));
  } else if (mode !== 'constructed') {
    for (const n of DECK_LIST) deckCards.push(n, n);
  }
  let deck: CardName[];
  [deck, rngState] = rngShuffle(deckCards, rngState);
  // constructed: per-player decks, each shuffled with the seeded RNG (seat 0
  // first — deterministic, so replay = seed + decks + actions)
  let seatDecks: CardName[][] | undefined;
  /** CR D6.14b: constructed only — each seat's deck ELEMENT IDENTITY, for the client
   * to default its resource menu to (ledger #63). Computed off the decklist as
   * given, BEFORE the shuffle, because it is a property of the deck and not of
   * the order it happens to be in. Same `getCard(n).factions` idiom
   * `registry.ts`'s `draftDeckList` uses, and ordered by ALL_ELEMENTS so two
   * identical decks always produce the identical array (replay determinism). */
  let deckElements: Element[][] | undefined;
  let singleCard = false;
  if (mode === 'constructed') {
    if (seats > 2) { if (!decks || decks.length !== seats) throw new Error('constructed mode needs a deck per player'); }
    else if (!decks || decks.length !== 2) throw new Error('constructed mode needs a deck per player');
    for (const d of decks) {
      // CR D8.2: a single-card deck is the one other shape a constructed deck may take
      const check = lesson ? checkLessonDeck(d) : checkDeck(d);
      if (!check.ok && !checkSingleDeck(d).ok) throw new Error(check.error);
    }
    // canonical names, position for position (see checkDeck): a deck stored
    // under a card's alias deals the same game, and the state only ever holds
    // the name the registry is keyed by
    decks = decks.map(d => d.map(canonicalCardName));
    // CR D8.2a: two single-card decks are a duel, and a duel skips the bottoming
    singleCard = !lesson && decks.every(d => checkSingleDeck(d).ok);
    deckElements = decks.map(d => {
      const seen = new Set<string>();
      for (const n of d) for (const f of getCard(n).factions ?? []) seen.add(f);
      return ALL_ELEMENTS.filter(el => seen.has(el));
    });
    seatDecks = [];
    for (const [seat, d] of decks.entries()) {
      let shuffled: CardName[];
      [shuffled, rngState] = rngShuffle(d, rngState);
      // CR D8.1: a stacked lesson deck is dealt as given; the shuffle still runs
      // so the RNG stream does not depend on which seat is stacked
      seatDecks.push(lesson?.stacked[seat] ? [...d] : shuffled);
    }
  }
  // drawn whatever decides the initiative: a chosen seat (CC games 2-3) must
  // not move the RNG stream, so every later draw is the seed's as it always was
  let initRoll: number;
  [initRoll, rngState] = rngNext(rngState);

  const state: GameState = {
    seed, rngState, actionCount: 0, turn: 0, phase: 'planning',
    initiative: lesson?.initiative ?? (initRoll < 0.5 ? 0 : 1), winner: null, nextId: 1,
    mode, packs: names.map(() => []), draftDone: null, seenHand: names.map(() => null),
    ...(seats > 2 ? { setup: 'ffa' as const } : {}),
    elements: mode === 'draft' ? trio : [...ALL_ELEMENTS],
    sharedDeck: deck,
    // CR D6.14b: absent outside constructed — shared plays all seven and draft has
    // already narrowed `elements` to its trio, so a client falls back to
    // `elements` when this is undefined.
    ...(deckElements ? { deckElements } : {}),
    ...(seatDecks ? { decks: seatDecks, bottomDone: null } : {}),
    ...(singleCard ? { singleCard: true as const } : {}),
    // Competitive Constructed: absent on every other game (doc 22 §3.1)
    ...(rules?.sequential ? { sequential: true as const } : {}),
    ...(draftDeal ? { draftDeal: { packSize: draftDeal.packSize, draftDraw: draftDeal.draftDraw } } : {}),
    ...(lesson ? { lesson: {
      drawPerTurn: lesson.drawPerTurn, shardsPerTurn: lesson.shardsPerTurn, firstShardTurn: lesson.firstShardTurn, shardState: lesson.shardState,
      // absent unless a seat plays the real constructed card step (a Weekly Challenge)
      ...(lesson.cardStep ? { cardStep: lesson.cardStep } : {}),
      // absent unless the deal lifts the activation cap (a challenge emblem)
      ...(lesson.activations ? { activations: lesson.activations } : {}),
      // absent unless the constructed card step keeps what it draws up to a count
      ...(lesson.cardStepKeep !== undefined ? { cardStepKeep: lesson.cardStepKeep } : {}),
    } } : {}),
    players: names.map((name, seat) => ({
      seat, name, life: lesson?.startingLife[seat] ?? draftDeal?.startingLife ?? 30, hand: [], bin: [],
      // starting Prismites are dealt face-down (Manual: "they start dormant");
      // they typically receive turn 1's two activations
      resources: Array.from({ length: lesson?.prismites[seat] ?? 2 }, () => ({ kind: 'prismite' as const, state: 'dormant' as const })),
      activationsLeft: lesson?.activations?.[seat] ?? ACTIVATIONS_PER_TURN,
      // Light & Dark player counters (CR 112.15) and the cache zone (CR 403.1).
      // Optional on the type so pre-expansion saved games still load; new
      // games start them explicitly.
      rot: 0, debt: 0, cache: [],
    })),
    regions: [0, 1].map(owner => ({ owner, presentSeats: [owner] })),
    entities: {}, stack: [], battle: null, battleRound: 0,
    battleCounters: names.map(() => ({})), priority: null, passes: 0,
    planningDone: names.map(() => false), hasteDone: null, deployDone: null, deployPlayer: null,
    // CR 803.7 forward-counting anchors for prophecy conditions (additive)
    hasteManaSpent: names.map(() => 0), battlesCompleted: 0, deathsSeen: names.map(() => 0),
    triggerQueue: [], triggerOrderedSeats: [], suspension: null, decision: null,
    resolving: null,
  };
  // Competitive Constructed games 2-3: the seat the previous game's loser chose
  // (never with a lesson deal, refused above). The roll above was still drawn.
  if (seats > 2) {
    // CR 900.4b: one region per seat; the initiative roll spread over every seat
    state.regions = names.map((_, owner) => ({ owner, presentSeats: [owner] }));
    state.initiative = Math.min(seats - 1, Math.floor(initRoll * seats));
  }
  if (rules?.initiative !== undefined) state.initiative = rules.initiative;
  const e = new E(state);
  if (mode === 'draft') {
    // Manual p.16: opening hand (4) is dealt together with turn 1's draws (2),
    // then each player gets a pack of 10 — clockwise from initiative. A custom
    // deal (BL-43) says so once in the log, and sets the hand and pack sizes.
    if (draftDeal) e.ev('draft', `Custom rules: ${dealSummary(draftDeal)}.`);
    for (const seat of e.dealOrder()) e.draw(seat, draftDeal?.openingHand ?? 6, true);
    e.dealPacks();
  } else if (lesson) {
    // the opening hand is the deal's, per seat, whatever the card step; a seat
    // on the constructed card step is dealt the constructed 4 by its deal
    // (challenge.ts) and gets turn 1's draw-4/bottom-2 from startTurn
    // a challenge deal (a seat on the constructed card step) says nothing:
    // its progress meter says it's a challenge, as a duel's chip does
    if (!lesson.cardStep?.includes('constructed')) e.ev('info', 'Learn to Play: a lesson game.');
    for (const seat of [0, 1] as Seat[]) e.draw(seat, lesson.openingHand[seat]!, true);
  } else if (mode === 'constructed') {
    // opening hand 4 (like draft); turn 1's draw phase (draw 4, bottom 2)
    // comes with startTurn, netting the same 6-card start. CR D8.2a: a duel's
    // turn draws a flat 2 instead, which nets the same 6. (No log line: the
    // topbar's chip says it's a duel, and 244 counts every log-only announcement.)
    if (seats > 2) { for (const seat of e.dealOrder()) e.draw(seat, 4, true); }
    else for (const seat of [0, 1]) e.draw(seat, 4, true);
  } else {
    for (const seat of seats > 2 ? e.dealOrder() : [0, 1]) e.draw(seat, 5, true);
  }
  e.startTurn();
  return { state: e.s, events: e.events, pendingDecisions: [] };
}

// ── the reducer ───────────────────────────────────────────────────────

/* ── CR D2.1: THE SEAT-AWARE DECISION GATE ───────────────────────────────────
 *
 * CARD-TODO #44, the half the server-side concurrency fix could not reach. Playtest #98: *"Rashi's start
 * of combat (doing all her Wraith triggers) doesn't need to take away from
 * what I'm doing in Deployment."* The server fix for CT-32 settled that entirely in server/rooms.ts
 * — which left hotseat, the `Harness`, and therefore the whole engine test
 * suite still frozen, because they go through `apply()` directly.
 *
 * The rule, in one sentence: **a decision belonging to another seat stops you
 * only where the engine cannot prove it is none of your business — outside a
 * hidden simultaneous segment, or where answering it will rewind the world
 * past anything you did.**
 *
 * It is TWO gates, and only both together are safe. `GameState.decision` is a
 * single slot (types.ts) and `E.suspend` overwrites it unconditionally, so a
 * permissive gate alone would let one seat's action silently destroy the
 * other's open question — a freeze traded for lost state, which is worse.
 *
 *   BEFORE (`decisionBlocks`, below)  a static "may this seat act at all".
 *   AFTER  (`pendingFingerprint`)     the action is applied to the draft and
 *                                     the other seat's pending question is
 *                                     compared byte for byte. Changed by so
 *                                     much as a field? The draft is thrown
 *                                     away whole and the action is refused
 *                                     with `disturbs`, so the server parks it.
 *
 * The after-gate is only sound because `apply()` works on a `structuredClone`
 * and returns a NEW state: a caller that never sees the draft cannot be hurt
 * by one that is discarded. That is the whole reason the check may be made
 * after the fact rather than predicted, and predicting it is not possible —
 * whether a play suspends depends on the card, its targets and the board.
 */

/** Which hidden simultaneous segment is this state in, if any? Defined in
 * engine.ts (the timestamp clock reads it too, CR 113.2b) and re-exported here,
 * where every caller has always imported it from. */
export { hiddenSegment, planningStep };

/**
 * CR D2.1 — does the open decision (if any) stop `seat` from acting?
 *
 * Three ways it does, and each is a different rule:
 *
 *  1. **It is yours.** Your own question gates your own input, exactly as
 *     before the seat-aware gate. You must answer it (or concede — CR 104.4a).
 *  2. **You are not inside a hidden simultaneous segment.** In battle,
 *     priority is sequential and an opponent mid-resolution genuinely does
 *     hold the game; the gate there is the rule working, not a bug.
 *  3. **The answer will rewind the world.** ⚠ THE ONE THE TICKET DID NOT
 *     KNOW ABOUT. A mid-resolution ('resolve') suspension carries a
 *     `snapshot` of the whole GameState taken at the part boundary, and
 *     `E.resumeResolve` does `this.s = snap`, carrying forward only
 *     `actionCount`, `decisionHigh` and the seat names. Anything the OTHER
 *     seat did between the question and the answer is therefore ERASED — the
 *     unit they deployed, the mana they spent, the card that left their hand.
 *     Letting them act into that window would not freeze them; it would show
 *     them a move that later un-happened, which is the worse failure.
 *     Snapshot-carrying suspensions keep the full gate, and server/rooms.ts's
 *     deferral queue is what makes that invisible to an online player.
 *
 * Note what is NOT here: the SHAPE of the acting seat's action. That cannot be
 * decided in advance (see the block above); it is decided after the fact, by
 * `pendingFingerprint` in `apply()`.
 */
export function decisionBlocks(s: GameState, seat: Seat): boolean {
  const dec = s.decision;
  if (!dec) return false;
  if (dec.seat === seat) return true;
  if (hiddenSegment(s) === null) return true;
  if (s.suspension?.type === 'resolve' && s.suspension.snapshot) return true;
  // CR 708.4a, 507.4: a replacement-order question from the rot step is asked
  // BEFORE anyone may deploy — the step it belongs to has rewound to its start
  // and no rot has been dealt yet — so the other seat waits for it rather than
  // deploying ahead of its own rot. Nothing hidden is in it: the rot, the
  // cards that replace it and the units they stand on are all public. (A
  // combat question is in battle, where every question already blocks.)
  if (s.suspension?.type === 'replaceOrder') return true;
  return false;
}

/**
 * Everything the OTHER seat's pending question will read when it is answered.
 * Two states with the same fingerprint answer that question identically, so
 * an action that leaves it unchanged is invisible to the seat being asked.
 *
 * Derived per suspension arm from what `doDecide` actually touches, not from
 * a guess:
 *
 *   'cast'          reads `sus.item` / `sus.partIndex` / the decision options,
 *                   all carried ON the suspension. Covered by the pair.
 *   'payTrigger'    reads `sus.trigger` and `sus.tax`. Same.
 *   'subject'       reads `sus.item` (by id, off the stack) and the options;
 *                   the copy on the suspension is in the pair, and the other
 *                   seat cannot reach the asking seat's stack (CR D2.1d).
 *   'orderTriggers' ⚠ reads `s.triggerQueue` LIVE — `mine = queue.filter(t =>
 *                   t.controller === sus.seat)` — and then insists
 *                   `choice.length === mine.length`. An action that queues one
 *                   more trigger while the ordering question is open makes it
 *                   PERMANENTLY unanswerable (`IllegalAction.unanswerable`
 *                   on every reply, whatever its shape),
 *                   so the queue joins the fingerprint for this arm. The whole
 *                   queue, not just the asking seat's slice: `triggerOrderedSeats`
 *                   is shared bookkeeping and a batch that grew under an
 *                   ordering question is not the batch that was asked about.
 *   'combatAssign'  battle-only, so `decisionBlocks` never lets anything past
 *                   it in the first place.
 *   'replaceOrder'  blocks both seats (see `decisionBlocks`), so never here.
 *   'resolve'       likewise excluded, for the snapshot reason above.
 *
 * Cheap by construction: it is only ever computed on the path `decisionBlocks`
 * has already let through, which is exactly the path where `s.suspension`
 * carries no GameState snapshot.
 */
function pendingFingerprint(s: GameState): string {
  const sus = s.suspension;
  return JSON.stringify([
    s.decision, sus,
    // the acting seat may not end the segment out from under a question either
    // (the last `donePlanning` / `doneHaste` / `doneDeploying` runs the step's
    // end and the next step's start): the answer would land in a phase its
    // asker never saw. The step's NAME (identical to `hiddenSegment` outside
    // Competitive Constructed, where no step is hidden but each still ends).
    planningStep(s),
    sus?.type === 'orderTriggers' ? s.triggerQueue : null,
  ]);
}

export function apply(
  state: GameState, action: Action,
  /** `frames`: also return the board after each resolution (E.frames) — for
   * a client playing the action back. Rules-inert. */
  opts: { frames?: boolean } = {},
): ApplyResult {
  if (state.phase === 'gameover') throw new IllegalAction('the game is over');
  // CR D2.1d: only on the path the seat-aware gate deliberately opens. A concede
  // is exempt — it ends the game, so there is no later answer to protect.
  const guard = state.decision && action.type !== 'concede'
    && !decisionBlocks(state, action.seat) ? pendingFingerprint(state) : null;
  const draft = structuredClone(state);
  draft.actionCount++;
  const e = new E(draft);
  if (opts.frames) e.frames = [];
  try {
    dispatch(e, action);
    stateBasedBackstop(e);
  } catch (sig) {
    if (!(sig instanceof Suspended) && !(sig instanceof GameEnded)) throw sig;
  }
  // CR 703.2a / CT-253: the ask to keep priority lasts one action — through
  // its own suspensions, and no further (nor past the end of the battle)
  if (e.s.holdPriority !== undefined && (e.s.decision === null || e.s.phase !== 'battle')) delete e.s.holdPriority;
  if (e.s.autoPassed !== undefined && (e.s.decision === null || e.s.phase !== 'battle')) delete e.s.autoPassed;
  if (guard !== null && e.s.phase !== 'gameover' && pendingFingerprint(e.s) !== guard) {
    // The draft is discarded by throwing: the caller keeps `state`, so the
    // clobbered decision never existed. This is the ONLY thing standing
    // between CR D2.1b's permissive gate and one seat's action destroying the
    // other's open question in a slot that holds exactly one.
    const err = new IllegalAction(
      `that would disturb the decision pending for ${e.pname(state.decision!.seat)}`
      + ' — it lands once they have answered');
    err.disturbs = true;
    throw err;
  }
  return {
    state: e.s,
    events: e.events,
    pendingDecisions: e.s.decision ? [e.s.decision] : [],
    ...(e.frames ? { frames: e.frames } : {}),
  };
}

/**
 * CR 713.3 — NO ACTION ENDS WITH A DEAD UNIT STANDING.
 *
 * `checkDeaths` runs inside `settle()`, and most actions reach a settle — but
 * not every route that changes a unit's defense does. The turn flip is the one
 * that bit: `finishTurnEnd` runs at the FOOT of a settle pass, after that
 * pass's death check, and `startTurn` then deals the turn's draws. Dreadspawn
 * Horror ("-1/-1 for each card in your hand") went to 2/0 on the draw and
 * stood through the whole draft and planning step, until a play from hand
 * lifted it back to 3/1 (report #197, room SGSZ action 98). The same hole is
 * under every planning action that does not settle (recycle, activate, draft).
 *
 * So the check runs here, once, after every action that completed: if any
 * unit is lethal the action ends at a full safe point, which kills it and
 * resolves whatever its death triggers. An action that SUSPENDED is still
 * mid-resolution, which is not a safe point — its own settle covers it once
 * the answer lands. Nothing lethal → nothing runs, so a game where no unit
 * was ever left standing dead replays exactly as before.
 */
function stateBasedBackstop(e: E): void {
  if (e.s.phase === 'gameover') return;
  if (!Object.values(e.s.entities).some(u => e.isLethal(u))) return;
  e.settle();
}

/** Replay = seed + action log (docs/04 §1; constructed also needs the decks).
 * `events` deliberately stays the CREATION events, not an accumulation —
 * callers only read `.state` (server/rooms.ts rebuild() accumulates its own
 * full history when it needs one). */
export function replay(seed: number, actions: Action[], names?: [string, string], mode?: GameMode, draftElements?: Element[], decks?: [CardName[], CardName[]], deal?: DraftDeal, lessonDeal?: LessonDeal, rules?: GameRules): ApplyResult {
  let r = createGame(seed, names, mode, draftElements, decks, deal, lessonDeal, rules);
  for (const a of actions) r = { ...apply(r.state, a), events: r.events };
  return r;
}

// ── dispatch ──────────────────────────────────────────────────────────

/**
 * CR 703.2a / CT-253 — the action types that may carry `holdPriority`: every
 * one that can put the actor's OWN non-trigger item on a battle stack (a play,
 * a cached or binned play, a spell token, an activation, a mod, and the
 * `decide` that completes a cast suspended for its targets, X or costs).
 * 568-hold-priority measures it: across fuzzed games, every action that left
 * priority with the other seat after pushing its actor's item is one of these.
 * Anything else carrying the field is refused — it would mean nothing.
 */
export const HOLD_PRIORITY_ACTIONS: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'playCard', 'playCached', 'playFromBin', 'castSpellToken', 'activateAbility',
  'augment', 'graft', 'decide',
]);

/** `a` with the keep-priority ask added, when its type can carry one (the
 * client's one door for it, which sends it in battle only); anything else
 * comes back unchanged. */
export function withHoldPriority(a: Action): Action {
  return HOLD_PRIORITY_ACTIONS.has(a.type) ? { ...a, holdPriority: true } : a;
}

function dispatch(e: E, action: Action): void {
  // CR 507.5a: whose crank turn this is. Set before ANY of the gates below, because
  // a refused action must still leave the field consistent with the draft it
  // was refused on — and set unconditionally, because `decide` is the one
  // action that is allowed through a foreign question and is exactly the case
  // the seat-aware settle has to tell apart. See `E.acting`.
  e.acting = action.seat;
  // CR 104.4a: conceding is the one thing you may always do — including while the
  // pending decision is the reason you want to stop.
  // CR D2.1b: `decisionBlocks`, not a bare `e.s.decision` — a question that is not
  // yours, inside a hidden simultaneous segment, is not your business and must
  // not freeze you. See its doc block for the three ways it still does block,
  // and apply()'s after-gate for what stops you clobbering it.
  if (decisionBlocks(e.s, action.seat) && action.type !== 'decide' && action.type !== 'concede') {
    e.illegal(`a decision is pending for ${e.pname(e.s.decision!.seat)}`);
  }
  // CR 703.2a / CT-253: the ask to keep priority (types.ts HoldPriorityAsk).
  // BATTLE ONLY, and refused anywhere else rather than ignored, so no client
  // can log a meaningless one. The owner, 2026-10-22: "you CANNOT hold priority
  // during Deployment. The stack technically only exists for triggers during
  // deployment, you can't do any 'on the stack' shenanigans." (CT-185 dropped.)
  if (action.holdPriority !== undefined) {
    if (action.holdPriority !== true || !HOLD_PRIORITY_ACTIONS.has(action.type)) {
      e.illegal('only an action that puts something on the stack can keep priority');
    }
    if (e.s.phase !== 'battle') e.illegal('priority can be kept only in battle');
    e.s.holdPriority = action.seat;
  }
  // Report #86 / CARD-TODO 22: during deployment, ANY action a seat takes
  // other than hitting Done marks that seat as having acted (owner's ruling:
  // plays, mods and ability activations all count — "the idea is that YOU did
  // something during deployment other than just hitting Done"). `decide` does
  // not stamp: it answers a question raised by an action that already did.
  // Stamped HERE, before the switch, so no per-action-type site can be missed;
  // an action that turns out to be illegal throws, and the caller discards the
  // whole draft, stamp included. (`??=`: a pre-fix save has no field — R note
  // in types.ts.)
  // (BL-46: an agreed fix is not the seat acting — and is refused in deploy anyway)
  if (e.s.phase === 'deploy' && action.type !== 'doneDeploying' && action.type !== 'decide' && action.type !== 'amend') {
    (e.s.deployActed ??= e.s.players.map(() => false))[action.seat] = true;
  }
  const object = objectCardOf(e.s, action);
  if (object) e.illegal(`${object} cannot be played`);
  switch (action.type) {
    case 'recycleForResource': return doRecycle(e, action.seat, action.handIndex, action.element);
    case 'activateResource': return doActivateResource(e, action.seat, action.index);
    case 'exchangePrismite': return doExchangePrismite(e, action.seat, action.index, action.element);
    case 'donePlanning': return doDonePlanning(e, action.seat);
    case 'draftCommit': return doDraftCommit(e, action.seat, action.packIndices);
    case 'doneHaste': return doDoneHaste(e, action.seat);
    case 'bottomCards': return doBottomCards(e, action.seat, action.handIndices);
    case 'playCard': return doPlayCard(e, action.seat, action.handIndex, action.mode, action.eraseGrant);
    case 'prophesy': return doProphesy(e, action.seat, action.from, action.index);
    case 'playCached': return doPlayCached(e, action.seat, action.index, action.mode, action.eraseGrant);
    case 'playFromBin': return doPlayFromBin(e, action.seat, action.binIndex);
    case 'castSpellToken': return doCastSpellToken(e, action.seat, action.entityId, action.ordered === true, action.firstPick === true);
    case 'concede': return doConcede(e, action.seat);
    case 'activateAbility': return doActivateAbility(e, action.seat, action.entityId, action.abilityIndex, action.via);
    case 'augment': return doAugment(e, action.seat, action.from, action.index, action.hostId, action.hostStack);
    case 'graft': return doGraft(e, action.seat, action.from, action.index, action.hostId, action.position);
    case 'declareAttack': return doDeclareAttack(e, action.seat, action.columns, action.spellTokens ?? []);
    case 'declareIntents': e.declareIntents(action.seat, action.sends); e.settle(); return;
    case 'declareBlocks':
      // CR 610.3: the tokens ride out with the counterattackers, so they are the
      // same list to everything downstream — `send` has always carried them,
      // `spellTokens` is the field the client can SEE (types.ts).
      return doDeclareBlocks(e, action.seat, action.blocks,
        [...(action.send ?? []), ...(action.spellTokens ?? [])]);
    case 'passPriority': return e.passPriority(action.seat);
    case 'doneDeploying': return doDoneDeploying(e, action.seat);
    case 'decide': return doDecide(e, action.seat, action.choice);
    // BL-06 — the test-mode cheats. Each one refuses outright outside a
    // sandbox deal (needSandbox); see the block above legalActions().
    case 'sandboxSpawn': return doSandboxSpawn(e, action.seat, action.card, action.to);
    case 'sandboxResources': return doSandboxResources(e, action.seat, action.pool);
    case 'sandboxLife': return doSandboxLife(e, action.seat, action.life);
    case 'sandboxAdvance': return doSandboxAdvance(e, action.seat);
    // BL-46 — an agreed fix. Only the server builds one (see types.ts).
    case 'amend': return doAmend(e, action.seat, action.by, action.edit);
    // a type the switch does not know must be refused, not silently recorded:
    // the action log's whole contract is "seed + actions reproduces this game",
    // and a no-op entry from a buggy client would pollute it forever
    default: return e.illegal(`unknown action type ${String((action as { type?: unknown }).type)}`);
  }
}

// ── planning ──────────────────────────────────────────────────────────

/** Draft step (mode 'draft', Manual p.16-17): commit the hand↔pack merge.
 * The merged pile is hand.concat(pack); the player names which pile indices
 * go back to the pack — exactly as many as the pack held (the leave-exactly-10
 * invariant), so hand size is conserved. */
function doDraftCommit(e: E, seat: Seat, packIndices: number[]): void {
  e.need(e.s.mode === 'draft', 'not a draft game');
  e.need(e.s.phase === 'planning' && e.s.draftDone !== null, 'not the draft step');
  e.need(!e.s.draftDone[seat], 'you already finished drafting');
  const p = e.player(seat);
  const pack = e.s.packs[seat]!;
  const pile = [...p.hand, ...pack];
  e.need(Array.isArray(packIndices) && packIndices.length === pack.length,
    `you must leave exactly ${pack.length} cards in the pack`);
  const seen = new Set<number>();
  for (const i of packIndices) {
    e.need(Number.isInteger(i) && i >= 0 && i < pile.length && !seen.has(i),
      'bad pack selection');
    seen.add(i);
  }
  e.s.packs[seat] = packIndices.map(i => pile[i]!);
  p.hand = pile.filter((_, i) => !seen.has(i));
  // CT-233: a hand card that stays in the hand keeps its owner; one passed in
  // the pack entered a shared zone, and whoever takes it out owns it
  const keptAt: number[] = [];
  for (let i = 0, k = 0; i < pile.length; i++) if (!seen.has(i)) keptAt[i] = k++;
  e.reindexForeign(seat, 'hand', old => keptAt[old] ?? -1);
  // pack identity bookkeeping (additive): one more merge committed on this pack
  const meta = e.s.packMeta?.[seat];
  if (meta) meta.commits++;
  // this hand just mixed with a pack — anything the opponent SAW of it is stale
  e.s.seenHand.forEach((_, looker) => { if (looker !== seat) e.s.seenHand[looker] = null; });
  e.s.draftDone[seat] = true;
  e.ev('draft', `${e.pname(seat)} finishes drafting and passes their pack.`, { seat });
  if (e.s.draftDone.every(Boolean)) e.passPacks();
}

/** Constructed draw phase: put exactly `bottomRequired` cards (2, fewer only
 * when the hand is shorter) on the bottom of your own deck, in the order given. */
function doBottomCards(e: E, seat: Seat, handIndices: number[]): void {
  e.need(e.s.mode === 'constructed', 'not a constructed game');
  e.need(e.bottomPending(seat), 'not your draw phase');
  const p = e.player(seat);
  const required = e.bottomRequired(seat);
  e.need(Array.isArray(handIndices) && handIndices.length === required,
    `select exactly ${required} cards to put back`);
  const seen = new Set<number>();
  for (const i of handIndices) {
    e.need(Number.isInteger(i) && i >= 0 && i < p.hand.length && !seen.has(i), 'bad card selection');
    seen.add(i);
  }
  const putBack = handIndices.map(i => p.hand[i]!);
  const oldLen = p.hand.length;
  p.hand = p.hand.filter((_, i) => !seen.has(i));
  // CT-233: the deck is a shared zone for ownership — the put-back cards' owner resets
  const keptAt: number[] = [];
  for (let i = 0, k = 0; i < oldLen; i++) if (!seen.has(i)) keptAt[i] = k++;
  e.reindexForeign(seat, 'hand', old => keptAt[old] ?? -1);
  for (const name of putBack) e.recycleToBottom(seat, name);
  e.s.bottomDone![seat] = true;
  e.ev('draw', `${e.pname(seat)} puts ${putBack.length} card${putBack.length === 1 ? '' : 's'} on the bottom of their deck.`, { seat, n: putBack.length });
  if (e.s.bottomDone!.every(Boolean)) e.s.bottomDone = null;
}

function doRecycle(e: E, seat: Seat, handIndex: number, element: ResourceKind): void {
  e.need(e.s.phase === 'planning' && !e.s.planningDone[seat], 'not your planning');
  // Competitive Constructed (CR 501.4, 501.4a): E.planning adds the initiative-first
  // order; in every other game it is exactly the line above
  e.need(e.planning(seat), 'not your planning');
  e.need(!e.draftPending(seat), 'finish drafting first');
  e.need(!e.bottomPending(seat), 'finish your draw phase first');
  // CR 106.6a: a Prismite or a Shard is a resource too — "Yep you can grab
  // prismites. If you meant shards technically yes you could" (Caleb
  // 2025-05-09). Any game can make either, whatever its elements.
  // BL-44: and any of the seven elements, in a draft too — "it's technically
  // legal to make a Fire resource, even if you don't have any Fire cards in the
  // deck […] we should allow any color element to be made via the more menu"
  // (owner, 2026-09-19). `elements` narrows what a draft DEALS, not what it may make.
  e.need(element === 'prismite' || element === 'shard' || (ALL_ELEMENTS as string[]).includes(element),
    'not an element');
  const card = e.player(seat).hand[handIndex];
  e.need(card !== undefined, 'no such card in hand');
  e.takeFromHand(seat, handIndex);   // CT-233: the choke point; the recycle pile resets ownership
  e.recycleToBottom(seat, card);
  e.player(seat).resources.push({ kind: element, state: 'dormant' });
  e.ev('recycle', `${e.pname(seat)} recycles ${card} for a dormant resource.`, { seat });
}

function doActivateResource(e: E, seat: Seat, index: number): void {
  e.need(e.s.phase === 'planning' && !e.s.planningDone[seat], 'not your planning');
  // Competitive Constructed (CR 501.4, 501.4a): E.planning adds the initiative-first
  // order; in every other game it is exactly the line above
  e.need(e.planning(seat), 'not your planning');
  e.need(!e.draftPending(seat), 'finish drafting first');
  e.need(!e.bottomPending(seat), 'finish your draw phase first');
  const r = e.player(seat).resources[index];
  e.need(r && r.state === 'dormant', 'not a dormant resource');
  e.need(e.player(seat).activationsLeft > 0, `max ${e.s.lesson?.activations?.[seat] ?? ACTIVATIONS_PER_TURN} activations per turn`);
  r.state = 'open';
  e.player(seat).activationsLeft--;
  e.ev('resourceActivated', `${e.pname(seat)} activates a ${r.kind} resource.`, { seat, kind: r.kind });
  maybeGrantShard(e, seat, r.kind);
}

/** Manual p.18 (Shards and Affinity Bonuses): "The elemental resources can
 * provide free Shards when they are activated if the player has at least
 * three affinity towards that resource." The shard arrives dormant like any
 * created resource and gives no affinity — mana only. Caleb, asked whether
 * the bonus is once or repeatable: "Every time" — so this is unbounded.
 *
 * The resource being activated counts toward its own three: `r.state` is set
 * to 'open' before this is called, so activating your 3rd fire pays out.
 *
 * THIS IS THE ONLY IMPLEMENTATION, and it is general — it fires for all seven
 * elements. The `[element] Resource` card FACES print the same sentence as
 * reminder text, but only three of the seven exist in printed.json (fire,
 * water, earth), so routing the rule through card definitions would silently
 * drop the bonus for wood/metal/light/dark. Do not "implement" those faces;
 * the conformance sweep in `12-fire-a.test.ts` fails loudly if anyone does.
 *
 * TWO CALLERS (CR 106.8c): a plain activation, and a prismite being spent —
 * whose printed text ends "then activate it", so the bonus is owed there too.
 * (This comment used to say there was ONE CALLER, on the old ruling that an exchange is not an
 * activation, which the owner reversed on playtest report #92.) */
function maybeGrantShard(e: E, seat: Seat, kind: ResourceKind): void {
  if (kind === 'prismite' || kind === 'shard') return;
  if (e.affinity(seat, kind) < 3) return;
  e.player(seat).resources.push({ kind: 'shard', state: 'dormant' });
  e.ev('resourceActivated',
    `${e.pname(seat)} has ${e.affinity(seat, kind)} ${kind} affinity — a free Shard appears (dormant).`,
    { seat, kind: 'shard' });
}

function doExchangePrismite(e: E, seat: Seat, index: number, element: ResourceKind): void {
  e.need(e.s.phase === 'planning' && !e.s.planningDone[seat], 'not your planning');
  // Competitive Constructed (CR 501.4, 501.4a): E.planning adds the initiative-first
  // order; in every other game it is exactly the line above
  e.need(e.planning(seat), 'not your planning');
  e.need(!e.draftPending(seat), 'finish drafting first');
  e.need(!e.bottomPending(seat), 'finish your draw phase first');
  // CR 106.8d / CT-237: the printed Prismite reads "Create a NON-PRISMITE
  // resource" — any element (BL-44: a draft's trio included, as recycling),
  // or a Shard; never another Prismite
  e.need(element === 'shard' || (ALL_ELEMENTS as string[]).includes(element),
    'a Prismite becomes an element resource or a Shard');
  const r = e.player(seat).resources[index];
  e.need(r && r.kind === 'prismite', 'not a prismite');
  // only ACTIVE (face-up) prismites can be exchanged (Manual p.18) — the
  // new resource keeps the prismite's state (expended stays expended)
  e.need(r.state !== 'dormant', 'a dormant prismite cannot be exchanged');
  r.kind = element;
  e.ev('resourceActivated', `${e.pname(seat)} exchanges a Prismite for a ${element === 'shard' ? 'Shard' : `${element} resource`}.`, { seat, kind: element });
  // CR 106.8c — THE AFFINITY SHARD IS OWED. This is the reversal of the earlier exchange ruling, and the
  // card's own text is the argument (owner, playtest report #92):
  //
  //   "Erase me: Create a non-prismite resource, THEN ACTIVATE IT. Do this
  //    only during the resource step. (This does not use one of your activations
  //    for turn.)"
  //
  // So the second half of a prismite's line IS an activation of the new
  // resource, and the Manual p.18 bonus pays out on activating your third of
  // an element however that activation came about. The earlier ruling read the operation as
  // an EXCHANGE — a later mutation of an already-activated resource — and
  // reasoned from that model rather than from the card. The engine had
  // already disagreed with itself: the line above fires a 'resourceActivated'
  // event, so every listener in the game has always seen this as an
  // activation, and only the shard check was carved out.
  //
  // Caleb's fetchland line still holds and is not in tension: it is about the
  // ACTIVATION ALLOWANCE ("doesn't take an additional land drop"), which is
  // the reminder's "does not use one of your activations for turn" — and the
  // allowance is charged in doActivateResource, not here.
  maybeGrantShard(e, seat, element);
}

/**
 * CR 104.4, 104.4a: concede. The one action with no timing, no priority and no phase — a
 * player may give up whenever the game is still going, including while a
 * decision they do not want to answer is pending. It ends the game exactly as
 * a lethal blow does (winner set, phase 'gameover', a 'gameOver' event), so
 * everything downstream — the post-game screen, the stats record, the replay —
 * needs no special case for it.
 */
function doConcede(e: E, seat: Seat): void {
  e.need(e.s.phase !== 'gameover', 'the game is already over');
  e.ev('info', `${e.pname(seat)} concedes.`, { seat });
  e.concede(seat);
  e.closeStepsLeft();
}

function doDonePlanning(e: E, seat: Seat): void {
  e.need(e.s.phase === 'planning' && !e.s.planningDone[seat], 'not your planning');
  // Competitive Constructed (CR 501.4, 501.4a): E.planning adds the initiative-first
  // order; in every other game it is exactly the line above
  e.need(e.planning(seat), 'not your planning');
  e.need(!e.draftPending(seat), 'finish drafting first');
  e.need(!e.bottomPending(seat), 'finish your draw phase first');
  // CR 502.4a: debt is paid HERE — the last thing in the resource step. planningDone
  // is set first on purpose: every resource action (recycleForResource,
  // activateResource, exchangePrismite) requires !planningDone[seat], so by
  // the time the mana leaves it is structurally impossible to activate more.
  e.s.planningDone[seat] = true;
  e.payDebt(seat);
  if (e.s.planningDone.every(Boolean)) e.startHasteStep();
}

function doDoneHaste(e: E, seat: Seat): void {
  e.need(e.s.phase === 'planning' && e.s.hasteDone !== null, 'not the haste step');
  e.need(!e.s.hasteDone![seat], 'you already finished the haste step');
  // Competitive Constructed (CR 501.4): the initiative player's haste step comes
  // first. Implied by the two lines above in every other game.
  e.need(e.hasting(seat), 'the initiative player takes the haste step first');
  e.s.hasteDone![seat] = true;
  if (e.s.hasteDone!.every(Boolean)) e.startBattlePhase();
}

// ── playing cards ─────────────────────────────────────────────────────

function timingAllowsDeploy(c: CardDef): boolean { return c.timing === 'deploy' || c.timing === 'haste'; }

/** targeted casts need at least one candidate up front; a spell with a
 * bracketed cast cost (CR 702.4a) needs the cost to be payable — the cost is
 * part of casting, so with nothing to sacrifice / discard, too little life, or
 * (CR 111.6b) not enough life to SURVIVE paying, the cast is ILLEGAL. A printed
 * "[Gain N debt]" line (Printed.gainDebt, Hyper Beam) is a real cast cost too,
 * and one that is always payable. */
function castable(e: E, c: CardDef, region: number, seat: Seat, from: 'hand' | 'cache' | 'bin' = 'hand',
  fixedX?: number): boolean {
  // the card is still in the hand this check reads, and a spell cannot discard
  // ITSELF to pay its own [Discard a card] cost
  const reserve = from === 'hand' ? 1 : 0;
  if (c.gainDebt !== undefined && !e.canPayCastCost(seat, { kind: 'gainDebt', n: c.gainDebt }, region, reserve)) return false;
  const eff = c.spellEffect;
  if (!eff) return true;
  if (eff.castCost && !e.canPayCastCost(seat, eff.castCost, region, reserve)) return false;
  // an "up to N" spec (min 0) may legally be cast at nothing. CR 110.3: each
  // slot is judged by its own kind and restriction. CR 110.7: EVERY required slot
  // (below `min`), not just the first — Fight with no second unit and Tidal
  // Reversion with one side empty are not castable (RAQ, Target requirements).
  // CR 702.3a, 702.3c (report #211): …judged at an X the play could actually be
  // declared with, because X is chosen before the targets.
  if (eff.targets && requiresTargets(eff.targets)
    && !e.requiredSlotsFillable(eff.targets, region, seat, undefined, castXChoices(e, c, region, seat, reserve, fixedX))) {
    return false;
  }
  return true;
}

/**
 * CR 702.3a, 107.2a — the X values a play of `c` could be declared with, or
 * `undefined` for a play that has no X. Report #211: Abduct ("target unit with
 * cost [x] or less") was gated with NO X, so its restriction read X as 0 and
 * a {Battle} window with only cost-1 attackers never offered it — the gate
 * must ask "is there an X I could pay at which every required target exists?".
 *
 *  - `fixedX`: the X is not chosen at all (CR 702.6c: a free prophecy release
 *    casts an X spell at X = 0), so that is the only one;
 *  - a VARIABLE bracketed cost sizes the targets itself (collectPartTargets
 *    reads `costPaid.x` first), so its payable sizes;
 *  - a mana X: `E.manaXChoices`, the very list `collectX` builds its menu from.
 */
function castXChoices(e: E, c: CardDef, region: number, seat: Seat, handReserve: number,
  fixedX?: number): number[] | undefined {
  const cc = c.spellEffect?.castCost;
  if (cc && costAmount(cc) === null) return e.variableCostXChoices(seat, cc, region, handReserve);
  if (fixedX !== undefined) return [fixedX];
  if (c.mana === 'X') return e.manaXChoices(seat, c.name, region);
  return undefined;
}

/** CR 803.7d: the prophecy banner's cost — <mana> with <pips> affinity, exactly
 * like Ambush below. An old ruling said the banner was "plain mana, no affinity" and
 * that was simply false: every one of the ten printed banners carries pips,
 * and the claim had been read off a transcription that lost all ten of them.
 *
 * Shared by `doProphesy` and `pushProphesies` for the same reason
 * `mayProphesy` is: an offer and a refusal that compute affordability
 * separately drift, and the one that drifts is always the offer. */
function canPayProphecy(e: E, seat: Seat, banner: { cost: string; mana: number }): boolean {
  if (e.openMana(seat) < banner.mana) return false;
  for (const [el, n] of Object.entries(affinityPips(banner.cost))) {
    if (e.affinity(seat, el) < n) return false;
  }
  return true;
}

/** the [Battle] Ambush alternative cost: <mana> with <pips> affinity */
function canPayAmbush(e: E, seat: Seat, c: CardDef): boolean {
  if (!c.ambush) return false;
  if (e.openMana(seat) < c.ambush.mana) return false;
  for (const [el, n] of Object.entries(affinityPips(c.ambush.cost))) {
    if (e.affinity(seat, el) < n) return false;
  }
  return true;
}

/** CR 803.6i: the Ambush line's bill out of a SOURCE — the hand pays it in
 * full (`canPayAmbush`), a glimpsed cache entry pays its mana ignoring the
 * pips, a fulfilled prophecy pays nothing. Shared by `doAmbush` and the offer
 * (`pushSourcePlays`), so the two cannot disagree about a price.
 *
 * CR 111.10e (CT-243, owner 2026-10-22): an Ambush is a card played, so it
 * also owes the IMPOSED additional costs a hand cast owes ("Cards played
 * during battle gain [Pay 2 life]", Arbiter of Armistice; Vengeance's
 * "[Sacrifice a unit]"), gated by the SAME predicate `canPayCard` asks,
 * against the battle region the Ambush is played into. A free release
 * skips the gate exactly as `sourceAffordable` does for a hand-mode play. */
function ambushAffordable(e: E, seat: Seat, c: CardDef, price: SourcePrice, region: number): boolean {
  if (!c.ambush) return false;
  if (price.free) return true;
  if (!e.canPayImposedPlayCosts(seat, c.name, { region })) return false;
  if (price.ignoreAffinity) return e.openMana(seat) >= c.ambush.mana;
  return canPayAmbush(e, seat, c);
}

/** CR 111.10: the imposed "[Sacrifice a unit]" additional cost (Vengeance) as the
 * cast window's pendingCosts atom — counted at the moment of playing, against
 * the region the card is played into. One builder for every play route that
 * owes it: a hand-mode play (`playAtTiming`'s mkItem) and an Ambush (CT-243). */
function imposedSacrifice(e: E, seat: Seat, name: CardName, region: number): Pick<StackItem, 'pendingCosts'> {
  const sacs = e.unitsToPlay(seat, name, { region });
  return sacs > 0 ? { pendingCosts: [{ kind: 'playSacrifice', n: sacs }] } : {};
}

function baseItem(e: E, c: CardDef, seat: Seat, region: number,
  from?: 'hand' | 'cache' | 'bin', unstable = false, fixedX?: number): StackItem {
  const parts: EffectPart[] = c.spellEffect ? [{ effectKey: `spell:${c.name}`, targets: [] }] : [];
  return {
    id: e.s.nextId++, kind: playedKind(c), card: c.name, label: c.name,
    controller: seat, region, negated: false, parts,
    // CR 702.6c: a FREE release (fulfilled prophecy) casts an X spell for X = 0 —
    // "for free" waives the whole mana cost, X included, so there is no X
    // to choose and collectX has nothing to ask (Bena 2026-08-23, the Magic
    // rule). An X that is a bracketed additional cost is not this X.
    ...(fixedX !== undefined ? { x: fixedX } : {}),
    // CR 410.6: the zone this card is being played out of, carried into the
    // 'spellPlayed' / 'spawned' events (Proph, Stalwart Sentinel)
    ...(from ? { from } : {}),
    // CR 803.8c: "If you do, they gain {p}unstable until regroup." A STAMP taken at
    // the moment of playing, not a property of the zone — the card is Unstable
    // even after the permission that let it out of the bin has lapsed.
    ...(unstable ? { unstable: true } : {}),
  };
}

/**
 * The phase/timing gate every "play this card" shares, whatever zone the card
 * comes from. `timing` is the timing the card is played AT — the card's
 * printed timing on every route, cache releases included (CR 803.7i: a
 * fulfilled prophecy is played "as if it were in your hand", so it is free,
 * not early). It is still a parameter because a CR 803.2b haste GRANT and the CR 504.7
 * erase-funded route widen the window without changing the printed timing.
 * `take` pulls the card out of its zone and `pay` pays for it; both run only
 * once the play is known to be legal.
 */
function playAtTiming(
  e: E, seat: Seat, c: CardDef, timing: CardDef['timing'],
  take: () => Seat | void, pay: () => void, from: 'hand' | 'cache' | 'bin',
  unstable = false, fixedX?: number,
  // CR 504.7: this play is funded by ERASING the grantor at `index` in seat's own
  // bin (Writhing Host). Only doPlayCard's haste-step route ever passes it —
  // it gates on the haste step being live — so the other branches never see
  // one; the erase is paid in the planning branch with the play's other costs.
  binErase?: { index: number },
): void {
  const canCast = (region: number) => castable(e, c, region, seat, from, fixedX);
  /** CR 112.14c: the printed "[Gain N debt]" bracketed line (Hyper Beam) is a real
   * additional CAST cost — taken here, with the rest of the payment, before
   * the item exists. A negated Hyper Beam therefore still cost its caster the
   * debt, which is the whole point of a cost. It applies on every route into
   * play, cache releases included: a fulfilled prophecy waives the MANA, not
   * a separate bracketed cost. */
  const payAll = () => {
    pay();
    if (c.gainDebt) {
      e.ev('info', `${e.pname(seat)} gains ${c.gainDebt} debt — the [cost] of ${c.name}.`, { seat, card: c.name });
      e.gainDebt(seat, c.gainDebt);
    }
  };
  /** CR 111.10: an imposed "[Sacrifice a unit]" additional cost radiating from a
   * CostMod (Vengeance). Counted at the moment of playing, against the region
   * the card is played into — fixed then, like the rest of the bill — and
   * attached as a pendingCosts atom so the cast window collects it: the PAYER
   * picks the units, before the item reaches the stack, atomically with the
   * play's other costs (canPayCard already gated the play on the count).
   * Deliberately HERE and not in baseItem: a spell token never reaches this
   * function (its cast is priced in `doCastSpellToken`, CR 702.7a), and Vengeance
   * prints "Cards", which a token is not (CR 304.2). An Ambush is a card played
   * (CR 111.10e), so `doAmbush` attaches the same atom through the same
   * builder (CT-243). */
  /** CR 102.4 / CT-233: `take` returns the owner the card had in its zone, and
   * the item carries it when that is not the player playing it. */
  let owner: Seat | undefined;
  const takeCard = (): void => { const o = take(); if (typeof o === 'number' && o !== seat) owner = o; };
  const mkItem = (region: number): StackItem =>
    ({ ...baseItem(e, c, seat, region, from, unstable, fixedX), ...imposedSacrifice(e, seat, c.name, region),
      ...(owner !== undefined ? { owner } : {}) });
  if (e.s.phase === 'planning') {
    // haste step (CR 504.2, 504.3): only haste cards, resolving immediately
    e.need(e.hasting(seat), 'not your haste step');
    const region = e.homeRegion(seat);
    // CR 803.2b: the printed timing is the default, and a PlayPermission granted by
    // a unit in this region can widen it ("Each turn, you may play a unit
    // during the haste step as if it had [Haste]" — Dispatch Courier). Gate 3
    // of three; `E.mayPlayAtHaste` is the shared predicate all three call, and
    // it refuses a {Battle} card whatever the grant says (RAQ "[Solved]
    // Dispatch Courier vs Battle Timing").
    // An erase-funded play (Writhing Host, CR 504.7) is its own route — it never
    // draws on the CR 504.7a allowance, so a Courier's free budget is not consulted
    // and not charged for it.
    const granted = timing !== 'haste' && !binErase && e.mayPlayAtHaste({ seat, card: c, from, region });
    e.need(timing === 'haste' || granted || binErase !== undefined, 'only haste cards during the haste step');
    e.need(canCast(region), 'no legal targets or an unpayable [cost]');
    takeCard();
    payAll();
    // charged only once the play is known to be legal and paid for — an
    // illegal attempt must not eat the turn's allowance
    if (granted) {
      e.chargeHastePlay(seat);
      e.ev('info', `${c.name} is played during the haste step as if it had [Haste].`,
        { seat, card: c.name });
    }
    // CR 504.7: the grant's price — the grantor leaves the BIN for the ERASED
    // pile, paid here with the play's other costs (never before the play is
    // known to be legal, so a refused play cannot touch the bin). The
    // 'erased' event is what routes the card into the public erased pile
    // (E.ev's CR 407.1 hook).
    if (binErase) {
      // CR 405.7: the exit goes through THE choke point, so 'leftBin' fires for
      // the grantor. The 'erased' ANNOUNCE below is still what feeds the CR 407.1
      // public pile — once; removeFromBin itself never touches the pile.
      const grantor = e.removeFromBin(seat, binErase.index, 'erased')!;
      e.ev('erased',
        `${grantor} is erased from ${e.pname(seat)}'s bin — ${c.name} is played as if it had [Haste].`,
        { seat, card: grantor });
    }
    e.castChain([mkItem(region)], 'resolve');
  } else if (e.s.phase === 'deploy') {
    e.need(e.deploying(seat), 'not your deployment');
    e.need(timing === 'deploy' || timing === 'haste', 'battle cards can only be played during battle');
    const region = e.homeRegion(seat);
    e.need(canCast(region), 'no legal targets or an unpayable [cost]');
    takeCard();
    payAll();
    /**
     * CR 507.5: `'push'` — A DEPLOYMENT PLAY GOES ON A STACK, like any other play.
     *
     * The owner, 2026-09-01: *"It does get the stack. But it's an isolated
     * stack just for the person in that region … the two players are,
     * essentially, playing different games during deployment … So it's very
     * rare to matter, which is why I've never noticed before that it's not
     * using the stack. But it does need to."*
     *
     * ⚠ THIS LINE SAID `'resolve'` UNTIL DEPLOYMENT GOT ITS STACK (CR 507.5), AND THE COMMENT THAT DEFENDED
     * IT WAS HALF RIGHT. Routing the play through the stack was tried for
     * CT-176 and reverted on a real measurement: `settle()` refused to drain
     * while ANY decision was open (the decision gate), and deployment is
     * SIMULTANEOUS, so one seat's pending question froze the other seat's play
     * — measured on saved game DQVZ, where Ben's Eldritch Dreamtender waited
     * behind Rashi's Floral Singularity X question and spawned in the wrong
     * order; 14 engine tests failed. What was wrong was not the stack. It was
     * using THE stack, one shared object behind one shared gate, where the
     * rule is one stack PER PLAYER. `E.deployIsolate` / `E.settleDeploySeat`
     * are that gate made seat-aware, and they land BEFORE this line for
     * exactly that reason.
     *
     * The default is unchanged and that is the point: battle spells cannot be
     * played in deployment and triggers are automatic, so the stack normally
     * drains itself at the very next safe point. What it buys is that a play
     * is now an ITEM while its own play-triggers are being built — which is
     * what lets Earthbound Replicator's copy sit ABOVE the original and
     * resolve first (RAQ "above original spell effect"), the divergence CT-176
     * could only paper over with an `offStack` snapshot.
     */
    e.castChain([mkItem(region)], 'push');
    e.settle();
  } else if (e.s.phase === 'battle') {
    e.need(e.s.priority === seat, 'you do not have priority');
    e.need(timing === 'battle', 'only battle cards can be played now');
    const region = e.s.battle!.region;
    e.need(canCast(region), 'no legal targets or an unpayable [cost]');
    takeCard();
    payAll();
    e.castChain([mkItem(region)], 'push');
    e.settle();
  } else {
    e.illegal('cards are played during deployment or battle');
  }
}

function doPlayCard(e: E, seat: Seat, handIndex: number, mode?: 'ambush' | 'discardMe', eraseGrant?: boolean): void {
  e.need(e.player(seat).hand[handIndex] !== undefined, 'no such card in hand');
  doPlayFrom(e, seat, 'hand', handIndex, mode, eraseGrant);
}

/**
 * CR 403.3b: THE ONE PLAY PATH for a card out of the hand OR the cache — every mode
 * (the plain play, [Battle] Ambush, "Discard me", the CR 702.2d haste grant, the
 * CR 504.7 erase-funded play) for both zones. `doPlayCard` and `doPlayCached` are
 * the two action shapes' front doors and nothing more.
 *
 * Owner, report #195 (2026-10-04): *"The cache functions 100% like the hand
 * except for the fact that it's not considered your 'hand'. This issue has
 * come up a bunch and I need it to stop being an issue."* It came up because
 * every mode had its own hand-only copy of this function; one copy per mode
 * is how a mode got left behind each time a cache route was added.
 *
 * What the zone still decides, each derived from card data or from CR 403.3a, 403.3c and
 * never from a name list:
 *  - PERMISSION and PRICE: `sourcePrice`. A cache entry with no live
 *    permission (expired glimpse, unfulfilled prophecy) is no source at all;
 *    a fulfilled prophecy plays FREE, a glimpse pays the mana ignoring
 *    affinity (CR 803.7h, 403.3c). The hand pays in full.
 *  - "Discard me" is hand-only: discarding is a hand action, and a cached
 *    card is not in your hand (CR 403.4).
 *  - "I can't be played from your hand" (Calming Force, CR 402.6) is read
 *    exactly as printed: it refuses the HAND, so it does not refuse the cache.
 */
function doPlayFrom(e: E, seat: Seat, from: 'hand' | 'cache', index: number,
  mode?: 'ambush' | 'discardMe', eraseGrant?: boolean): void {
  const name = zonePeek(e, seat, from, index)!;
  const c = e.card(name);
  const cc = from === 'cache' ? e.cache(seat)[index]! : undefined;
  // CR 403.3a: permission first. Always granted for the hand; the cache's is the
  // same predicate the mod path and every offer loop read.
  const price = sourcePrice(e, seat, from, index);
  e.need(price, 'you have no permission to play that cached card');
  if (mode === 'ambush') return doAmbush(e, seat, from, index, c, price!);
  if (mode === 'discardMe') {
    e.need(from === 'hand', 'discarding is a hand action — a cached card cannot be discarded');
    return doDiscardMe(e, seat, index, c);
  }
  // a cache release names no other mode (the hand's shape keeps its old
  // leniency: a logged playCard is never reinterpreted)
  e.need(from === 'hand' || mode === undefined, 'no such play mode');
  // CR 702.2b: "I can't be played from your hand" (Calming Force). Checked here and
  // nowhere near playAtTiming, because it is about the ZONE, not the timing —
  // and the two alternative play MODES above are deliberately upstream of it:
  // Ambush and "Discard me" are their own printed play modes with their own
  // cost lines, and no card yet prints both this restriction and one of them.
  // CR 402.6: the zone it names is the HAND, so a cached copy is playable.
  if (from === 'hand') e.need(!c.noPlayFromHand, `${c.name} can't be played from your hand`);
  e.need(sourceAffordable(e, seat, name, price!), 'cannot pay for that');
  // CR 504.7: a play funded by ERASING a bin grantor (Writhing Host). The haste
  // step is the only window the grant opens, so anything else is refused up
  // front and playAtTiming's other branches never see a grantor. The action
  // carries no bin index — the grantor is re-found here, at apply time,
  // through the SAME predicate the offer used (fungible copies; see
  // E.binHasteGrantorIndex), so a stale index cannot desync a replay.
  let binErase: { index: number } | undefined;
  if (eraseGrant) {
    e.need(e.s.phase === 'planning' && e.s.hasteDone !== null, 'that grant is a haste-step play');
    const gi = e.binHasteGrantorIndex({ seat, card: c, from, region: e.homeRegion(seat) });
    e.need(gi >= 0, 'no card in your bin grants that play');
    binErase = { index: gi };
  }
  const free = price!.free;
  playAtTiming(e, seat, c, c.timing,   // = E.cachedTiming for a cache entry: printed, always
    () => zoneTake(e, seat, from, index),
    () => {
      if (!cc) {
        e.payCard(seat, name);
      } else if (free) {
        e.ev('info', `${cc.card} is released from ${e.pname(seat)}'s cache for FREE (prophecy fulfilled: ${cc.prophecy!.condition})`
          + (c.mana === 'X' ? ' — an X spell released for free is played for X = 0.' : '.'));
      } else {
        e.payCard(seat, cc.card);
        e.ev('info', `${cc.card} is played from ${e.pname(seat)}'s cache, ignoring affinity.`);
      }
    },
    from, false,
    // CR 702.6c: free waives the mana cost entirely — X included (see baseItem)
    free && c.mana === 'X' ? 0 : undefined,
    binErase);
}

/**
 * CR 803.7: prophesy — cache a card with a printed prophecy banner, paying the
 * banner's cost. DEPLOYMENT ONLY (Caleb 2025-05-09: "Only during deployment").
 * The cost is mana PLUS affinity, like every other cost in the game: an earlier reading said otherwise for a year on the strength of a transcription in which all ten
 * printed banners had lost their pips (Bena 2026-09-20). The mana is
 * spent and the affinity merely required, so this still pays through
 * payMana() — `canPayProphecy` is what gates the pips.
 *
 * CR 504.9: a banner whose condition prints a trailing [Haste] marker may ALSO be
 * prophesied during the haste step — the printed exception, derived from the
 * condition text. Gate 2 of two; `E.mayProphesy` is the predicate this and
 * `pushProphesies` both call, so the offer and the refusal cannot drift.
 *
 * The source zone is 'hand' unless the card itself grants otherwise — "I can
 * be prophesied from your bin" (Angel of Anguish, CardBehavior.prophesyFromBin).
 * No card may be prophesied from the bin without that text.
 *
 * CR 803.7c: …or 'cache', for a cached card under a LIVE GLIMPSE permission. A
 * glimpse lets you play the card "as if it was in your hand", and from the hand
 * it could be prophesied (Bena 2026-10-01, report on room FXAE: a glimpsed
 * Vengeance could not be). The card does not move: the prophecy is attached to
 * the entry where it stands, so nothing is cached a second time (no second
 * 'cached' event), and the glimpse stamp is spent — the hand-like permission
 * was what paid for the prophecy. Fulfilment counts forward from now, as it
 * does from the hand (makeProphecy snapshots the counters).
 */
function doProphesy(e: E, seat: Seat, from: 'hand' | 'bin' | 'cache', index: number): void {
  if (from === 'cache') return doProphesyFromCache(e, seat, index);
  const zone = from === 'bin' ? e.player(seat).bin : e.player(seat).hand;
  const name = zone[index];
  e.need(name !== undefined, `no such card in ${from}`);
  const c = e.card(name);
  const banner = c.prophecy;
  e.need(banner, 'that card has no prophecy banner');
  e.need(e.mayProphesy(seat, c), 'prophesying is a deployment action');
  e.need(from === 'hand' || c.prophesyFromBin, 'that card cannot be prophesied from your bin');
  e.need(canPayProphecy(e, seat, banner), 'cannot pay the prophecy cost');
  // CR 405.7; CR 102.4 / CT-344: out through the choke points, with the owner the
  // card had there (the hand was a raw splice, which left the foreign-owner
  // table's positions stale)
  const owner = from === 'bin'
    ? e.takeFromBin(seat, index, 'prophesied')!.owner
    : e.takeFromHand(seat, index)!.owner;
  // CR 803.7d: the MANA is spent, the affinity is only required — the same shape
  // every other cost in the game has, and the reason this is still payMana().
  e.payMana(seat, banner.mana);
  const ev = e.ev('prophesied',
    `${e.pname(seat)} prophesies ${name} from ${from} for [${banner.mana}${banner.cost}].`,
    { seat, card: name, from, mana: banner.mana, cost: banner.cost, condition: banner.condition });
  e.fireEvent('prophesied', ev);
  e.cacheCard(seat, name, from, { prophecy: banner.condition, owner });
  e.settle();
}

/** CR 403.8: prophesy a GLIMPSED card where it stands in the cache. */
function doProphesyFromCache(e: E, seat: Seat, index: number): void {
  const cc = e.cache(seat)[index];
  e.need(cc !== undefined, 'no such cached card');
  const c = e.card(cc.card);
  const banner = c.prophecy;
  e.need(banner, 'that card has no prophecy banner');
  e.need(e.mayProphesy(seat, c), 'prophesying is a deployment action');
  e.need(e.cachePermission(seat, index) === 'glimpse', 'only a glimpsed card may be prophesied from the cache');
  e.need(canPayProphecy(e, seat, banner), 'cannot pay the prophecy cost');
  e.payMana(seat, banner.mana);
  const ev = e.ev('prophesied',
    `${e.pname(seat)} prophesies ${cc.card} from cache for [${banner.mana}${banner.cost}].`,
    { seat, card: cc.card, from: 'cache', mana: banner.mana, cost: banner.cost, condition: banner.condition });
  e.fireEvent('prophesied', ev);
  // the same entry, so its uid (a target handle) survives
  cc.prophecy = e.makeProphecy(banner.condition, seat);
  delete cc.playableUntilTurn;
  e.settle();
}

/**
 * CR 803.7h, 403.3a, 403.3c: play a card out of your cache. Permission is the whole point — a
 * cached card with neither a fulfilled prophecy nor a live glimpse stamp
 * cannot be played at all (Caleb 2024-12-03).
 *
 *  - via a fulfilled prophecy: FREE, and "for free" also ignores affinity
 *    (Caleb 2024-10-28).
 *  - via glimpse: pay the mana cost (Caleb 2023-08-13), ignore affinity.
 *
 * In both cases normal TIMING applies — the card is played "as if it were in
 * your hand", so a unit still needs deployment and a {Battle} spell still
 * needs battle (Caleb 2025-12-28). CR 504.9a: a trailing [Haste] on the banner is
 * NOT an exception to that; it widens the PROPHESY window (E.mayProphesy).
 * This paragraph used to say both things, two lines apart.
 *
 * CR 403.3b: and every MODE the hand has, through `doPlayFrom` — the same function
 * `doPlayCard` calls. `mode: 'ambush'` and `eraseGrant` are the optional
 * fields that carry the hand's alternative modes onto this action shape.
 */
function doPlayCached(e: E, seat: Seat, index: number, mode?: 'ambush', eraseGrant?: boolean): void {
  e.need(e.cache(seat)[index] !== undefined, 'no such cached card');
  doPlayFrom(e, seat, 'cache', index, mode, eraseGrant);
}

/** CR 405.9: the cards a bin-play permission reaches. "You may play SPELLS from
 * your bin" — a spell UNIT is one too: playing it casts the spell and then
 * spawns the body, which is why `isSpellCard` in batch-fire-a reads the same
 * way. Units, resources and anything else stay where they are. */
function binPlayable(c: CardDef): boolean {
  return c.kind === 'spell' || c.kind === 'spellUnit';
}

/**
 * CR 405.9: play a spell out of your own BIN, under a permission granted this
 * battle ("In this battle, you may play spells from your bin. If you do, they
 * gain {p}unstable until regroup." — Abyssal Evocation).
 *
 * Modelled on `doPlayCached`, which is THE "play from a non-hand zone gated on
 * a permission" function — same shape, down to needing the permission before
 * anything else happens. The `bin` arm of `castable` / `baseItem` /
 * `playAtTiming` / `StackItem.from` was pre-wired with no callers; this is the
 * caller.
 *
 * ⚠ TIMING IS RESTRICTIVE, and deliberately: `playAtTiming` applies the card's
 * PRINTED timing, so only {Battle} spells in your bin are playable and a bin
 * full of deploy-timing spells is inert under this card. That is CR 403.3d's
 * answer to the analogous CACHE question — "normal TIMING applies — the card
 * is played 'as if it were in your hand' … (Caleb 2025-12-28)" — applied here
 * because nothing says otherwise. The permissive reading would need an
 * explicit override; CR 702.2a gives none (a permission never waives timing).
 */
function doPlayFromBin(e: E, seat: Seat, binIndex: number): void {
  const name = e.player(seat).bin[binIndex];
  e.need(name !== undefined, 'no such card in your bin');
  const c = e.card(name);
  // "IN THIS BATTLE": no battle, no blanket bin permission — which is also why the
  // grant's region comes from the battle rather than from the seat's home.
  const region = e.s.battle?.region;
  const viaBlanket = region !== undefined && e.mayPlaySpellsFromBin(seat, region) && binPlayable(c);
  // The SINGLE-CARD grant (CR 405.9), "until regroup" (Spell Excavation). Same
  // permission layer, same {Unstable} clause, same printed timing — it differs
  // from Abyssal Evocation's blanket grant only in naming one card and in outliving this
  // region's battle. See E.mayPlayCardFromBin.
  const viaCard = region !== undefined && !viaBlanket
    && e.mayPlayCardFromBin(seat, region, name) && binPlayable(c);
  const viaGrant = viaBlanket || viaCard;
  // CR 405.9: `playsFromBin` is the card's OWN printed permission (Trench
  // Stalker) — no grant needed, and printed timing then does the gating
  // through playAtTiming (a {Battle} card still needs battle, exactly as it
  // would from the cache, CR 403.3d).
  // CR 707.10 (CT-255): a STANDING deployment permission granted by a unit in play
  // ("You may play one unit with no abilities from your bin each deployment" —
  // The Bonesculptor). Not an ability: nothing about it reaches the stack, so it
  // cannot be answered or negated; only the unit it lets you play goes on the
  // (deployment) stack, as any play does (CR 507.5).
  const viaDeploy = !viaGrant && !c.playsFromBin
    && e.mayPlayFromBinAtDeploy({ seat, card: c, from: 'bin', region: e.homeRegion(seat) });
  if (viaDeploy) {
    e.need(e.canPayCard(seat, name), 'cannot pay for that');
    // "each deployment" says WHEN, so the window is deployment whatever the card's
    // printed timing — the permission widens it, as a CR 803.2b grant widens the
    // haste step (the activated-ability model this replaced offered the same set)
    playAtTiming(e, seat, c, 'deploy',
      () => e.takeFromBin(seat, binIndex, 'played')?.owner,   // CR 405.7; CR 102.4 / CT-344
      () => {
        // which grantor pays is chosen against the bin as it now is (this card
        // already taken): the cards still waiting for a grant
        e.chargeDeployBinPlay({ seat, card: c, from: 'bin', region: e.homeRegion(seat) });
        e.payCard(seat, name);
        e.ev('info', `${name} is played from ${e.pname(seat)}'s bin.`, { seat, card: name });
      },
      'bin');
    return;
  }
  e.need(viaGrant || !!c.playsFromBin, 'you have no permission to play cards from your bin');
  e.need(e.canPayCard(seat, name), 'cannot pay for that');
  playAtTiming(e, seat, c, c.timing,
    () => e.takeFromBin(seat, binIndex, 'played')?.owner,   // CR 405.7; CT-233: with its owner
    () => {
      e.payCard(seat, name);
      // "target spell" is singular — spend the grant as the play
      // commits, so a second copy of the same name still in the bin is not
      // carried along by a permission that named one card.
      if (viaCard) e.useBinCardPlay(seat, name);
      // {Unstable} on a bin play (CR 405.9a): the stamp is the GRANTING card's own text
      // ("If you do, they gain {p}unstable until regroup" — Abyssal
      // Evocation / Spell Excavation), NOT a fact about bins. The Manual's
      // blanket Unstable rule is about MODDED cards (p.35). A card playing
      // itself out under its own `playsFromBin` line prints no such clause,
      // so it arrives stable — documented in CR 405.9a.
      e.ev('info', viaGrant
        ? `${name} is played from ${e.pname(seat)}'s bin — it is Unstable until regroup.`
        : `${name} is played from ${e.pname(seat)}'s bin — its own text allows it.`,
        { seat, card: name });
    },
    'bin', viaGrant);
}

/** [Battle] Ambush (Manual p.40): play the unit during battle as an effect —
 * "Recall target ally, put me into their position in play." Pays the ambush
 * cost, uses the stack, negatable; fizzles → the ambusher is binned (CR 803.6f).
 *
 * CR 403.3b: out of the hand OR the cache. From the cache it is priced by
 * `sourcePrice` exactly as every other cache play is: a fulfilled prophecy
 * ambushes FREE, a glimpse pays the ambush line's mana ignoring its affinity. */
function doAmbush(e: E, seat: Seat, from: 'hand' | 'cache', index: number, c: CardDef, price: SourcePrice): void {
  e.need(c.ambush, 'that card has no Ambush mode');
  e.need(e.s.phase === 'battle', 'Ambush is played during battle');
  e.need(e.s.priority === seat, 'you do not have priority');
  const region = e.s.battle!.region;
  e.need(ambushAffordable(e, seat, c, price, region), 'cannot pay the ambush cost');
  const item: StackItem = {
    id: e.s.nextId++, kind: 'ambush', card: c.name,
    label: `${c.name} (Ambush)`, controller: seat, region,
    negated: false, parts: [{ effectKey: `ambush:${c.name}`, targets: [] }],
    from,   // CR 410.6: an Ambush is the card being played, out of the zone it is in
    // CR 111.10e (CT-243): an imposed "[Sacrifice a unit]" rides into the cast
    // window exactly as it does for a hand cast
    ...imposedSacrifice(e, seat, c.name, region),
  };
  // ASK THE SPEC THE EFFECT WILL ACTUALLY USE. This used to hand-build
  // `{ what: 'allyUnit', prompt: '' }`, which agrees with `ambushEffect()`'s
  // generated spec only because that spec has no `restrict` today. The restriction seam's
  // (CR 110.3) whole shape is that the candidate menu, `castable` and `canFillSlot` must
  // ask ONE predicate; a fourth copy of the question that happens to agree is
  // the seam, not the exception to it.
  e.need(e.targetCandidates(specForSlot(ambushEffect(c.name).targets!, 0),
    region, undefined, seat).length > 0, 'no ally to ambush');
  const owner = zoneTake(e, seat, from, index);   // never a bare hand.splice
  if (owner !== seat) item.owner = owner;          // CR 102.4 / CT-233
  if (price.free) {
    e.ev('info', `${c.name} ambushes out of ${e.pname(seat)}'s cache for FREE — its prophecy is fulfilled.`,
      { seat, card: c.name });
  } else {
    e.payMana(seat, c.ambush!.mana);
    // CR 111.10e, 111.10d (CT-243): the imposed LIFE cost, charged with the Ambush
    // mana and through the same payer `payCard` uses. A free release pays
    // neither, as a free hand-mode release from the cache pays neither.
    e.payPlayLife(seat, c.name, { region });
    if (price.ignoreAffinity) {
      e.ev('info', `${c.name} ambushes out of ${e.pname(seat)}'s cache, ignoring affinity.`,
        { seat, card: c.name });
    }
  }
  e.castChain([item], 'push');
  e.settle();
}

/** the printed "Discard me" cost line: <mana> at <pips> affinity */
function canPayDiscardMe(e: E, seat: Seat, c: CardDef): boolean {
  if (!c.discardMe) return false;
  if (e.openMana(seat) < c.discardMe.mana) return false;
  for (const [el, n] of Object.entries(affinityPips(c.discardMe.cost))) {
    if (e.affinity(seat, el) < n) return false;
  }
  return true;
}

/**
 * CR 111.12: the "Discard me" play mode (Dropslime's "1 Discard me", Nothyr's
 * "2 [d] Discard Me. {Battle}") — pay the printed cost line, discard the card
 * from your hand, and the resulting TRASH fires the card's own "when I am
 * trashed" trigger. Modelled on Ambush (doAmbush): an alternative cost and an
 * alternative mode of the same playCard action.
 *
 * Nothing goes on the stack: the discard is the whole action, and what reaches
 * the stack (in battle) or resolves immediately (in deployment) is the trash
 * TRIGGER, through the ordinary trigger machinery.
 *
 * CR 111.12a — TIMING. Discarding is not playing: the card never goes to the
 * stack, never spawns, and the only thing that reaches anyone is its own
 * "when I am trashed" trigger. So the mode is available at INSTANT SPEED —
 * during battle, whenever you hold priority — as well as during your own
 * deployment. A printed {Battle} marker on the discard line (Nothyr) still
 * restricts it to battle; nothing restricts it to deployment.
 *
 * Bena, playtest PEMC: "I can't discard Sacrifice Dude at instant speed. It
 * has to work like that, otherwise the alternate cost doesn't make sense
 * (since you don't have opponent's during deployment)." Exactly so — Sacrifice
 * Dude's payoff is "each opponent sacrifices a nontoken unit", and in
 * deployment the opponent is not in your region at all (CR 601.4d), so the
 * deployment-only reading made the mode unusable on its own card.
 */
function doDiscardMe(e: E, seat: Seat, handIndex: number, c: CardDef): void {
  e.need(c.discardMe, 'that card has no "Discard me" mode');
  e.need(canPayDiscardMe(e, seat, c), 'cannot pay the discard cost');
  if (e.s.phase === 'battle') {
    e.need(e.s.priority === seat, 'you do not have priority');
  } else {
    // a {Battle}-marked discard line is a battle action and nothing else
    e.need((c.discardMe!.timing ?? c.timing) !== 'battle', 'that mode is a battle action');
    e.need(e.deploying(seat), 'not your deployment');
  }
  e.payMana(seat, c.discardMe!.mana);
  e.ev('info', `${e.pname(seat)} pays [${c.discardMe!.mana}${c.discardMe!.cost}] to discard ${c.name}.`,
    { seat, card: c.name });
  e.discardFromHand(seat, handIndex);   // trashes it → fires its own trashed trigger
  e.settle();
}

/**
 * CR 803.5, 304.11g: Burst casts your burst tokens OF THE SAME NAME in this region
 * at once, in deterministic id order; those the caster does not play are erased. Playtest VEAV: "the game is trying to
 * force me to cast my Fireball here, but Burst only applies to spell tokens
 * with the same NAME — I should be allowed to play Poison, let it resolve,
 * then play Fireball." Sourced: "a player must play all burst spells they
 * control OF THE SAME TYPE at the same time" (The Rules of Algomancy,
 * §spell tokens). This used to sweep every burst token you controlled here,
 * which fused a Poison and a Fireball into one uninterruptible group.
 *
 * Shared by the cast and its offer (CR 702.7a), so the group that is priced is the
 * group that is cast.
 */
function spellTokenGroup(e: E, seat: Seat, tok: Entity): Entity[] {
  return e.card(tok.card).burst
    ? e.tokensOf(seat, tok.region).filter(t => t.card === tok.card).sort((a, z) => a.id - z.id)
    : [tok];
}

/**
 * CR 702.7a — what casting a spell-token group costs `seat` right now. The owner,
 * 2026-09-28, asked "Should casting a spell token count as playing a spell?":
 * *"Yes, taxed + counted."* So a token is priced by `E.manaToPlay` at
 * `purpose: 'play'`, exactly as a spell card is, and pays every modifier whose
 * printed noun is "spell(s)" (The Silent, Tranquility, Stasis Sentry) and none
 * whose noun is "card(s)" (Arbiter of Armistice, Vengeance, Deferral Drone —
 * a token is not a card, CR 304.2). The modifiers themselves decide which; this
 * only asks.
 *
 * Every token of the group is priced HERE, before any of them commits — a
 * {Burst} group is one cast, and a per-token price read after the first commit
 * would see The Silent's counter already bumped by its own group. The mana is
 * the SUM; the life is one entry per token (CR 111.10d, charged per play).
 *
 * The token's X is its SIZE, not a cost: it is never passed as `opts.x`
 * (CostOpts.x is the chosen X of an X-COST card). A token's printed mana is 0,
 * so what it costs is exactly what the modifier layer adds. No affinity check:
 * a token has no cost line to read pips off (its `cost` field is the colour of
 * its frame), and nothing here decided otherwise.
 *
 * The one thing NOT consulted is CR 111.10's sacrifice channel. Its only card,
 * Vengeance, prints "Cards", so it asks nothing of a token; if a
 * "spells gain [Sacrifice …]" card ever appears, this is where it would be
 * gated and `collectItemCosts` where it would be paid.
 */
function spellTokenBill(e: E, seat: Seat, group: Entity[], region: number): { mana: number; life: number[] } {
  let mana = 0;
  const life: number[] = [];
  for (const t of group) {
    mana += e.manaToPlay(seat, t.card, { region, purpose: 'play' });
    life.push(e.lifeToPlay(seat, t.card, { region, purpose: 'play' }));
  }
  return { mana, life };
}

/** CR 702.7a, 803.5: can `seat` pay for `n` tokens of `card` in `region`? Every
 * token of a {Burst} group shares its name, so `n` of them cost `n` times one. */
function canPayTokens(e: E, seat: Seat, card: CardName, region: number, n: number): boolean {
  const mana = e.manaToPlay(seat, card, { region, purpose: 'play' });
  const life = e.lifeToPlay(seat, card, { region, purpose: 'play' });
  return e.openMana(seat) >= mana * n && e.canPayLife(seat, life * n);
}

/** CR 702.7a, 803.5: can `seat` cast `tok` in `region` — that is, pay for that one
 * token? The rest of its {Burst} group need not be affordable: what is not
 * played is erased. The offer side of `doCastSpellToken`'s refusal. */
function canPaySpellToken(e: E, seat: Seat, tok: Entity, region: number): boolean {
  return canPayTokens(e, seat, tok.card, region, 1);
}

/** CR 702.7a: pay the bill of the tokens actually cast — mana once, life per token */
function payTokenBill(e: E, seat: Seat, name: CardName, bill: { mana: number; life: number[] }): void {
  e.need(e.openMana(seat) >= bill.mana, `cannot pay [${bill.mana}] to cast ${name}`);
  e.need(e.canPayLife(seat, bill.life.reduce((n, l) => n + l, 0)), `cannot pay the life to cast ${name}`);
  if (bill.mana > 0) {
    e.payMana(seat, bill.mana);
    e.ev('info', `${e.pname(seat)} pays [${bill.mana}] to cast ${bill.life.length > 1 ? `${bill.life.length} ${name} tokens` : name}.`,
      { seat, card: name, mana: bill.mana });
  }
  // CR 111.10d's life half, by the path `payCard` uses for a spell card: charged in
  // the same breath as the mana, before anything reaches the stack. One charge
  // per token, since each is its own play.
  for (const life of bill.life) {
    if (life <= 0) continue;
    e.ev('info', `${e.pname(seat)} pays ${life} life to cast ${name}.`);
    e.loseLife(seat, life, `${name} (added cost)`);
  }
}

/** CR 803.5: the tokens of a {Burst} group its caster did not play are erased as the
 * group is cast. A spell token is not a card, so it never reaches the erased pile;
 * a mod riding it does (CR 506.2h), as at regroup. */
function eraseUnplayedBurst(e: E, seat: Seat, name: CardName, played: number, ids: EntityId[]): void {
  if (!ids.length) return;
  const toks = ids.map(id => e.entity(id)).filter((t): t is Entity => !!t);
  const mods = toks.flatMap(t => t.mods.map(id => e.entity(id)).filter((m): m is Entity => !!m));
  // `cards` names only the mods: the chosen erase is not the regroup loss the client warns about
  e.ev('erased',
    `${e.pname(seat)} plays ${played} of ${played + toks.length} ${name} tokens; the rest are erased: `
    + `${toks.map(t => `${t.card} ${t.x ?? ''}`.trimEnd()).join(', ')}`
    + `${mods.length ? `, with ${mods.length} mod(s) on them` : ''}.`,
    { seat, ids: toks.map(t => t.id), cards: mods.map(m => m.card) });
  for (const m of mods) delete e.s.entities[m.id];
  for (const t of toks) delete e.s.entities[t.id];
}

function doCastSpellToken(e: E, seat: Seat, entityId: EntityId, ordered = false, firstPick = false): void {
  const tok = e.entity(entityId);
  e.need(tok && tok.kind === 'spellToken' && tok.controller === seat, 'not your spell token');
  const c = e.card(tok.card);
  let region: number;
  let then: 'push' | 'resolve';
  if (e.s.phase === 'battle') {
    e.need(e.s.priority === seat, 'you do not have priority');
    e.need(tok.region === e.s.battle!.region, 'spell tokens are castable only in their region');
    region = e.s.battle!.region;
    then = 'push';
  } else if (e.s.phase === 'deploy') {
    e.need(e.deploying(seat), 'not your deployment');
    e.need(timingAllowsDeploy(c), 'battle spell tokens can only be cast during battle');
    e.need(tok.region === e.homeRegion(seat), 'spell tokens are castable only in their region');
    region = tok.region;
    // CR 703.7 (owner 2026-10-25): the deployment stack works exactly as the
    // battle stack does — see doActivateAbility
    then = 'push';
  } else {
    e.illegal('spell tokens are cast during battle or deployment');
  }
  const group = spellTokenGroup(e, seat, tok);
  // CR 702.7a: casting a spell token IS playing a spell, so it pays what the cost
  // layer says a spell costs. CR 803.5: the caster plays as many of a {Burst}
  // group as they choose, at least the one cast, and the rest are erased.
  e.need(canPaySpellToken(e, seat, tok, region), `cannot pay to cast ${c.name}`);
  // CR 803.5d: the caster orders the burst, and may stop — see burstStep
  // `firstPick` (owner, report #322): the token clicked is the first pick, and
  // the last one is asked for rather than placed
  if (ordered && group.length > 1) {
    burstStep(e, seat, region, then, [], group.map(t => t.id), firstPick ? entityId : undefined, firstPick);
    e.settle();
    return;
  }
  // Unordered: the whole group when it can be paid for, else as many as can,
  // the token cast first. Every token is priced before any of them commits, so
  // no commit below can bump a counter (The Silent's) between one price and the next.
  let n = group.length;
  while (n > 1 && !canPayTokens(e, seat, tok.card, region, n)) n--;
  const play = n === group.length ? group : [tok, ...group.filter(t => t !== tok)].slice(0, n);
  payTokenBill(e, seat, c.name, spellTokenBill(e, seat, play, region));
  eraseUnplayedBurst(e, seat, c.name, play.length, group.filter(t => !play.includes(t)).map(t => t.id));
  e.castChain(play.map(t => spellTokenItem(e, seat, region, t)), then);
  e.settle();
}

/** one spell token, off the board and into a stack item */
function spellTokenItem(e: E, seat: Seat, region: number, t: Entity): StackItem {
  // CR 721.4a: an augment applied in DEPLOYMENT rides the token onto the stack, as
  // the `item.augments` already built for the battle-time version (CR 723.4). Doing
  // it this way rather than teaching resolution about the entity's `mods` is
  // what buys the whole rule for free: `EffectCtx.grantedAttrs`,
  // `E.itemAttrs` and `dischargeItem`'s Unstable erase all read `augments`
  // and none of them has to know where the virus was applied. It also
  // enforces "you can only do this with attributes" by construction —
  // `stackAugmentAttrs` unions `augmentAttrs` and reads nothing else, so a
  // text-only augment donates exactly nothing.
  const riding = t.mods
    .map(id => e.entity(id))
    .filter((m): m is Entity => !!m && m.appliedAs === 'augment');
  delete e.s.entities[t.id];
  for (const m of riding) delete e.s.entities[m.id];
  const item = baseItem(e, e.card(t.card), seat, region);
  item.kind = 'spellToken';
  // CR 410.6a: cast from PLAY — not from the hand, so "when you play a unit or
  // spell from anywhere other than your hand" (Stalwart Sentinel, Proph)
  // hears it (RAQ "[Solved] Spell Tokens vs Hand", point 1). It is still not a
  // CARD (CR 304.2): 'cardPlayed' is not fired for a token at all.
  item.from = 'play';
  item.x = t.x;
  item.label = `${t.card} ${t.x ?? ''}`.trim();
  // CR 102.4 / CT-343: `by` is who APPLIED each one, and `owner` rides along when
  // the card is somebody else's (it was `m.owner`, read as the applier)
  if (riding.length) {
    item.augments = riding.map(m => {
      const by = e.appliedBy(m);
      return { card: m.card, by, ...(m.owner !== by ? { owner: m.owner } : {}) };
    });
  }
  return item;
}

/**
 * CR 803.5d — THE CASTER ORDERS A {BURST}. Owner, 2026-10-01 (report FXAE a86):
 * "it needs to do the same thing as stacking triggers where you click them in
 * the order you want them to resolve NOT in the order you want to put them on
 * the stack". The tokens played still go on at once, before anyone may respond
 * (CR 803.5, 304.11g) — and the caster may stop after any pick, the rest erased.
 *
 * One token at a time: which resolves next (a `burstPick` decision, answered
 * on the board — skipped when one is left), then that token's targets.
 * With `askLast` (a `firstPick` cast — owner, report #322, 2026-11-03: "it
 * should automatically just assume the one you clicked is the first one
 * you're casting. And the final one shouldn't be automatically selected") the
 * clicked token arrives as `picked`, and the last one is asked for too. Once
 * every token is aimed the group is committed through the ordinary castChain:
 * REVERSED onto the stack in battle, so the first pick is on top and resolves
 * first; in pick order when there is no stack ('resolve'), where commit order
 * IS resolve order. A target suspension carries the rest of the burst on the
 * item (`burstRest`), and doDecide resumes here rather than committing it.
 */
function burstStep(e: E, seat: Seat, region: number, then: 'push' | 'resolve',
  aimed: StackItem[], remaining: EntityId[], picked?: EntityId, askLast = false): void {
  while (remaining.length) {
    const first = e.entity(picked ?? remaining[0]!)!;
    // CR 803.5: a token the caster cannot also pay for is not played, and is erased
    if (!canPayTokens(e, seat, first.card, region, aimed.length + 1)) break;
    // the token the caster just picked, else the only one left, else ask
    const id = picked ?? remaining[0]!;
    if (picked === undefined && (remaining.length > 1 || askLast)) {
      e.suspend({ type: 'burstPick', seat, region, then, aimed, remaining, ...(askLast ? { askLast: true as const } : {}) }, {
        seat, kind: 'targets',
        prompt: `${first.card}: pick the one that resolves ${ORDINALS[aimed.length] ?? `#${aimed.length + 1}`}`,
        options: [
          ...remaining.map(r => {
            const t = e.entity(r)!;
            return { label: `${t.card}${t.x !== undefined ? ` ${t.x}` : ''}`, value: { unit: r }, card: t.card };
          }),
          // CR 803.5: once one is played the caster may stop; the rest are erased
          ...(aimed.length ? [{ label: `Play only ${aimed.length} — erase the other ${remaining.length}`, value: { stopBurst: true } }] : []),
        ],
      });
    }
    const rest = remaining.filter(r => r !== id);
    const item = spellTokenItem(e, seat, region, e.entity(id)!);
    item.burstRest = { region, aimed, remaining: rest, ...(askLast ? { askLast: true as const } : {}) };
    e.collectTargets(item, then, []);   // may suspend; doDecide comes back here
    delete item.burstRest;
    aimed = [...aimed, item];
    remaining = rest;
    picked = undefined;
  }
  commitBurst(e, seat, region, then, aimed, remaining);
}

/** CR 803.5, 702.7a: an ordered {Burst} is paid for once every token played is
 * aimed — only those — and the tokens left unpicked are erased as it is cast. */
function commitBurst(e: E, seat: Seat, region: number, then: 'push' | 'resolve',
  aimed: StackItem[], remaining: EntityId[]): void {
  e.need(aimed.length > 0, 'a burst plays at least one token');
  const name = aimed[0]!.card!;
  payTokenBill(e, seat, name, {
    mana: e.manaToPlay(seat, name, { region, purpose: 'play' }) * aimed.length,
    life: aimed.map(() => e.lifeToPlay(seat, name, { region, purpose: 'play' })),
  });
  eraseUnplayedBurst(e, seat, name, aimed.length, remaining);
  e.castChain(then === 'push' ? [...aimed].reverse() : aimed, then);
}
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

/**
 * Resolve which ability list an activateAbility action refers to (see
 * `ActivateVia`) — the ACCEPT side of `pushActivatedOptions`.
 *
 * CR 710.1: both sides read `E.facesWith(u, 'activated')` and both decide
 * "is this the identity face?" with `E.faceName(u)`, so the offer and the
 * accept cannot drift. A face the unit is not wearing is REFUSED here rather
 * than silently resolved off the physical card, which is what would turn a
 * stale action log into a different game.
 *
 * `viaCard` is the card the budget and the effect key are keyed on, and it
 * is always a FACE (or a mod's own card) — never `Entity.card`. That is what
 * keeps two faces' [once] abilities in two budgets instead of one.
 */
/** the augment mod `via` addresses, if it addresses one */
function viaMod(via?: ActivateVia): EntityId | undefined {
  return via && typeof via === 'object' && 'mod' in via ? via.mod : undefined;
}

/** CR 109.9k, 710.2d / CT-342: which same-name copied box `via` addresses —
 * 0 (the old, field-less address) unless it names a later one */
function viaCopy(via?: ActivateVia): number {
  return via && typeof via === 'object' && 'face' in via ? via.copy ?? 0 : 0;
}

/** CR 113.2: when the activated text `via` addresses arrived on its unit — an
 * augment mod's at the mod's arrival, everything else printed (the oldest) */
function viaStamp(e: E, via?: ActivateVia): import('./types.ts').Stamp {
  return via && typeof via === 'object' && 'mod' in via ? e.stampOf(via.mod) : E.PRINTED;
}

function activationSource(e: E, u: Entity, via?: ActivateVia):
  { list: ReturnType<typeof getCard>['abilities']; prefix: 'ability' | 'augment'; viaCard?: CardName; copyNth?: number } {
  if (via === undefined || via === 'augment') {
    // the unit's OWN text — off the identity face, which is the copied card
    // when it is wearing one (Apex Prime, Borrower of Forms)
    const face = e.faceName(u);
    e.need(e.facesWith(u, 'activated').includes(face), 'that unit has no abilities of its own');
    return via === undefined
      // viaCard stays undefined so composeParts falls through to faceName(u) —
      // the same card, and the same budget key, by the shorter road
      ? { list: getCard(face).abilities, prefix: 'ability' }
      : { list: getCard(face).augmentText, prefix: 'augment', viaCard: face };
  }
  if ('face' in via) {
    if (via.copy !== undefined) {
      // CR 109.9k, 710.2d, 710.7 / CT-342: the k-th box of that name and text —
      // a second neighbour's, a second copied mod's — with its own use, exactly
      // what E.activatedBoxes numbered for the offer
      const text = via.text ?? 'ability';
      e.need(Number.isInteger(via.copy) && via.copy >= 1
        && e.activatedBoxes(u).some(b => !b.own && b.card === via.face && b.text === text && b.nth === via.copy),
      'that unit does not have that ability');
      const def = getCard(via.face);
      return text === 'augment'
        ? { list: def.augmentText, prefix: 'augment', viaCard: via.face, copyNth: via.copy }
        : { list: def.abilities, prefix: 'ability', viaCard: via.face, copyNth: via.copy };
    }
    // CR 710.2a: a copy's copied augment mod is addressed as `{ face, text: 'augment' }`
    // too — its [Augment] text is the copy's own, keyed on the mod's card
    // CR 721.1c / CT-349: a face borrowed off a neighbour's MOD is its
    // [Augment] text only, so its body list is not addressable
    e.need(e.faceEntries(u, 'activated').some(f => f.card === via.face && (via.text === 'augment' || !f.box))
      || (via.text === 'augment' && e.copiedAugments(u, 'activated').includes(via.face)),
    'that unit does not have that ability');
    const def = getCard(via.face);
    return via.text === 'augment'
      ? { list: def.augmentText, prefix: 'augment', viaCard: via.face }
      : { list: def.abilities, prefix: 'ability', viaCard: via.face };
  }
  const mod = e.entity(via.mod);
  e.need(mod && mod.appliedAs === 'augment' && mod.modOf === u.id, 'no such augment on that unit');
  return { list: getCard(mod.card).augmentText, prefix: 'augment', viaCard: mod.card };
}

/**
 * CR 111.6: every non-mana activation cost an ability can carry, checked as a
 * GATE — an ability whose cost cannot be paid is neither offered nor accepted.
 * `u` is the source, excluded from a "sacrifice another" count.
 */
function canPayAbilityCost(e: E, seat: Seat, cost: AbilityCost, u: Entity, region: number, taxCard: CardName): boolean {
  // CR 111.6, 111.10f: the ability-cost tax (Crevice Lurker) is part of the mana gate —
  // an activation that cannot pay printed + tax is neither offered
  // (pushActivatedOptions) nor accepted (doActivateAbility), exactly like a
  // card play that cannot pay a taxed cost (CR 111.10, 111.6). `taxCard` is the card
  // the ability is printed on (the face, or the donating mod's card) — the
  // same identity E.payActivationCost later taxes as `item.card`.
  if (e.openMana(seat) < (cost.mana ?? 0) + e.abilityTax(seat, taxCard, region, 'activate').total) return false;
  if (cost.life !== undefined && !e.canPayLife(seat, cost.life)) return false;
  if (cost.discard !== undefined && e.player(seat).hand.length < cost.discard) return false;
  if (cost.sacrificeOther !== undefined
    && e.unitsOf(seat, region)
      .filter(o => o.id !== u.id && (!cost.sacrificeNontoken || !o.token))   // CR 111.2
      .length < cost.sacrificeOther) return false;
  if (cost.discardOrSacrifice !== undefined) {
    // CR 111.2 / CT-281: "a nontoken unit" includes the source; "another" does not
    const sacs = e.unitsOf(seat, region).filter(o => (!cost.another || o.id !== u.id) && !o.token).length;
    if (e.player(seat).hand.length + sacs < cost.discardOrSacrifice) return false;
  }
  return true;
}

/**
 * CR 705.3a: everything other than the activation cost that decides whether an
 * ability can be used at all. Three gates, one predicate, called from both
 * `legalActions` (do not offer it) and `doActivateAbility` (refuse it):
 *
 *  - CR 111.7b: a printed precondition — "Activate this ability only if …";
 *  - CR 705.3a: a bracketed [cost] on the EFFECT that cannot be paid;
 *  - CR 705.3a: a mandatory target with nothing legal to aim at.
 *
 * All three used to be discovered halfway through: you paid the mana, the
 * ability went on the stack, and the part was silently skipped at resolution.
 * An ability you cannot use is not offered and is refused, exactly like a spell
 * you cannot cast.
 */
function abilityUnusable(
  e: E, seat: Seat,
  ab: { effect: EffectDef; usableWhen?: ActivatedAbility['usableWhen']; cost?: AbilityCost; graftCause?: boolean },
  u: Entity, region: number, taxCard: CardName, carrier: Entity = u,
): string | null {
  // CR 111.7b first: the precondition is about the source, and a self-sacrificing
  // ability's cost would otherwise remove the thing the condition asks about
  if (ab.usableWhen && !ab.usableWhen(e, u, seat)) {
    return 'that ability cannot be activated right now';
  }
  const eff = ab.effect;
  // CR 111.6a: the ability's OWN fixed mana + CR 111.10f's activation tax are reserved,
  // because a variable "[x]" castCost is collected before either is charged —
  // so "can you pay [x]" must mean "…on top of what you already owe".
  const manaReserve = ab.cost
    ? (ab.cost.mana ?? 0) + e.abilityTax(seat, taxCard, region, 'activate').total
    : 0;
  if (eff.castCost && !e.canPayCastCost(seat, eff.castCost, region, 0, u.id, manaReserve)) {
    return 'that ability has nothing it can be used on';
  }
  const graft = graftCostUnpayable(e, seat, ab, u, region, manaReserve, carrier);
  if (graft) return graft;
  // CR 110.7, judged at an X the activation could be declared with (CR 702.3a,
  // report #211): an ability's X is its variable bracketed cost, collected
  // before its targets — the same seam castable() had, with no card on it yet.
  const xs = eff.castCost && costAmount(eff.castCost) === null
    ? e.variableCostXChoices(seat, eff.castCost, region, 0, u.id, manaReserve)
    : undefined;
  if (eff.targets && requiresTargets(eff.targets)
    && !e.requiredSlotsFillable(eff.targets, region, seat, u.id, xs)) {   // CR 110.7
    return 'that ability has nothing it can be used on';
  }
  return null;
}

/**
 * CR 111.15 / CT-216 — Graft 101 point 11: a grafted "[cost]: effect" is not
 * optional, and "if you can't pay it … the whole Graft Effect won't go on the
 * stack". For an ACTIVATED graft cause that is decided at the gate, before its
 * own activation cost is spent on an effect that cannot happen. A bounded
 * graft already spent this turn is skipped by the composite, so it owes
 * nothing — which is why `doActivateAbility` asks this BEFORE `composeParts`
 * reserves this activation's own graft budgets.
 */
function graftCostUnpayable(e: E, seat: Seat, ab: { graftCause?: boolean }, u: Entity, region: number,
  manaReserve: number, carrier: Entity = u): string | null {
  if (!ab.graftCause) return null;
  // CR 722.4, 710.7 / report 271: the grafts that would JOIN this firing — the
  // carrier's (an Ancient One's borrowed cause brings its neighbour's), each
  // skipped when its use is spent. CR 722.8, 710.2a / CT-352: and the grafts a
  // copy copied, which have no mod entity but are paid (and withheld) at push
  // exactly as real ones are (E.gateGraftCosts) — so they gate the offer too.
  for (const j of e.graftsJoining(u, carrier)) {
    if (j.bounded && (j.on.budgets[j.key] ?? 0) > 0) continue;
    const cc = effectByKey(j.part.effectKey).castCost;
    if (cc && costAmount(cc) !== null && !e.canPayCastCost(seat, cc, region, 0, u.id, manaReserve)) {
      return `${j.card}'s grafted cost cannot be paid`;
    }
  }
  return null;
}

/**
 * CR 722.4, 710.7 / report 271 — whose grafts join the activated graft cause
 * `via` addresses. A projected face's own text ({ face }, the default 'ability'
 * text) is the neighbour's an Ancient One borrowed it from — "this effect
 * includes modifications such as grafted … abilities" — so it brings THAT
 * unit's grafts. Everything else is the unit's own.
 */
function viaCarrier(e: E, u: Entity, via?: ActivateVia): Entity {
  if (via && typeof via === 'object' && 'face' in via && (via.text ?? 'ability') === 'ability') {
    return e.projectedCarrier(u, via.face, via.copy ?? 0) ?? u;
  }
  return u;
}

function doActivateAbility(e: E, seat: Seat, entityId: EntityId, abilityIndex: number, via?: ActivateVia): void {
  const u = e.entity(entityId);
  e.need(u && u.kind === 'unit' && u.controller === seat && !u.absent, 'not your unit');
  const { list, prefix, viaCard, copyNth } = activationSource(e, u, via);
  const ability = list?.[abilityIndex];
  e.need(ability && ability.type === 'activated', 'no such activated ability');
  // CR 712.1a, 712.2: stripped text has no activated abilities to activate — and a
  // stripper takes only text that arrived before it (a mod attached after
  // Suppression Field still works)
  e.need(!E.strippedBy(viaStamp(e, via), e.strippersOf(u, 'abilities')), 'that unit has lost its abilities');
  // CR 712.4: the offer above skips a NARROWLY suppressed ability, so the accept
  // has to as well or `legalActions lied` fires the moment a card names one.
  e.need(!e.abilityIsSuppressed(u, ability!, viaStamp(e, via)), 'that ability has been switched off');
  let region: number;
  let then: 'push' | 'resolve';
  if (e.s.phase === 'battle') {
    e.need(e.s.priority === seat, 'you do not have priority');
    e.need(u.region === e.s.battle!.region, 'that unit is in another region');
    // CR 705.2: a printed {Battle}/{Deployment} marker on the ABILITY (Grox,
    // Cadaverous Cultivator) — enforced here, at activation, not at resolution
    e.need(ability.timing !== 'deploy', 'that ability is a deployment ability');
    region = u.region; then = 'push';
  } else if (e.s.phase === 'deploy') {
    e.need(e.deploying(seat), 'not your deployment');
    e.need(u.region === e.homeRegion(seat), 'that unit is in another region');
    e.need(ability.timing !== 'battle', 'that ability can only be activated during battle');
    /**
     * CR 703.7 — `'push'`: AN ACTIVATION IN DEPLOYMENT GOES ON THE STACK, as a
     * deployment play already does (doPlayFrom).
     *
     * The owner, 2026-10-25: *"The stack needs to function exactly identically
     * to battle. The only difference is that players do not get priority to put
     * anything new onto the stack unless its empty."* This said `'resolve'`, so
     * the ability resolved inside the action, before anything its own cost had
     * triggered was put on the stack: Lilbot sacrificing Seer of Empty Spaces
     * resolved Lilbot's Glimpse 2 and only then Seer's death trigger, the reverse
     * of battle (invi, room ZAKG, 2026-10-24). Pushed, the trigger lands on top
     * and resolves first, and settle() drains the rest of the stack top down.
     */
    region = u.region; then = 'push';
  } else {
    e.illegal('abilities are activated during battle or deployment');
  }
  const cost = ability.cost;
  e.need(canPayAbilityCost(e, seat, cost, u, region, viaCard ?? e.faceName(u)), 'cannot pay the activation cost');
  // CR 722.6a: a grafted [cost] that cannot be paid — asked before composeParts
  // spends this activation's bounded graft budgets
  const carrier = viaCarrier(e, u, via);
  const graftGate = graftCostUnpayable(e, seat, ability, u, region,
    (cost.mana ?? 0) + e.abilityTax(seat, viaCard ?? e.faceName(u), region, 'activate').total, carrier);
  e.need(!graftGate, graftGate ?? '');
  // compose BEFORE paying costs: a spent bounded cause makes this illegal
  const parts = e.composeParts(u, abilityIndex, prefix, viaCard, viaMod(via), copyNth, carrier);
  e.need(parts, 'that ability was already used this turn');
  // CR 705.3a: …and only then, whether the effect has anything to spend itself on
  const unusable = abilityUnusable(e, seat, ability, u, region, viaCard ?? e.faceName(u), carrier);
  e.need(!unusable, unusable ?? '');
  // CR 710.1: the log and the stack row name the FACE — the card this unit
  // currently IS. For anything not wearing a copy that is `u.card` verbatim,
  // so every existing label is unchanged.
  const faceCard = e.faceName(u);
  const srcCard = viaCard ?? faceCard;
  const item: StackItem = {
    id: e.s.nextId++, kind: 'activated', card: srcCard,
    label: `${srcCard === faceCard ? faceCard : `${srcCard} (on ${faceCard})`}: ${ability.label}`,
    controller: seat, region,
    negated: false, parts, sourceId: u.id, event: null,
  };
  // CR 111.7: NOTHING is charged here. Every part of the cost rides on the item and
  // is paid inside the cast window, AFTER the ability's targets are chosen —
  // still before the item reaches the stack, so nobody may respond between
  // cost and effect. This used to pay mana/life/debt and run
  // `e.destroy(u, 'is sacrificed')` right here, which meant a "Sacrifice me:"
  // ability ate its own unit the instant you clicked it, before you had seen
  // the target list and with no way back if you had misclicked mid-battle.
  item.activationCost = cost;
  const pending: NonNullable<StackItem['pendingCosts']> = [];
  if (cost.discard) pending.push({ kind: 'discard', n: cost.discard });
  if (cost.sacrificeOther) {
    pending.push({
      kind: 'sacrificeOther', n: cost.sacrificeOther,
      ...(cost.sacrificeNontoken ? { nontoken: true as const } : {}),   // CR 111.2
    });
  }
  if (cost.discardOrSacrifice) {
    pending.push({
      kind: 'discardOrSacrifice', n: cost.discardOrSacrifice,
      ...(cost.another ? {} : { orSource: true as const }),   // CR 111.2 / CT-281
    });
  }
  if (pending.length) item.pendingCosts = pending;
  e.castChain([item], then);
  e.settle();
}

// ── mods ──────────────────────────────────────────────────────────────

/** CR 507.2: the three zones a mod can be applied from. The cache is one of them —
 * "you can augment or graft from cache" (Caleb 2024-12-02) — but it holds
 * CachedCard records rather than bare names, so the zone access goes through
 * these two helpers instead of indexing PlayerState directly. */
type ModZone = 'hand' | 'bin' | 'cache';

function zonePeek(e: E, seat: Seat, from: ModZone, index: number): CardName | undefined {
  return from === 'cache' ? e.cache(seat)[index]?.card : e.player(seat)[from][index];
}

function zoneTake(e: E, seat: Seat, from: ModZone, index: number): Seat {
  // CR 102.4 / CT-233: returns the OWNER the card had in that zone
  if (from === 'cache') return e.uncache(seat, index)?.owner ?? seat;
  // CR 405.7: a bin exit goes through THE choke point so 'leftBin' fires — the
  // old direct `[from].splice` here bypassed it (CARD-TODO #26). This comment
  // used to add "which no reachable card noticed, because Rotling carries no
  // mod symbol". That was true of the CODE and false of the CARD: Rotling
  // prints [Switch1], so it is graftable, and the literal-reading audit gave
  // it the graftEffect it always should have had. Grafting a Rotling out of
  // your bin is now the exact reachable case this line exists for — it hears
  // its own exit and offers the pay-[1]. A defensive fix that acquired a real
  // caller within the day.
  if (from === 'bin') return e.takeFromBin(seat, index, 'modded')?.owner ?? seat;
  return e.takeFromHand(seat, index)?.owner ?? seat;   // the hand choke point
}

/** CR 403.3c: what using a card out of a source costs — `free` waives the
 * mana entirely, `ignoreAffinity` waives the pips only. Hand and bin get
 * neither. It prices a PLAY (every mode) and a MOD alike. */
interface SourcePrice { free: boolean; ignoreAffinity: boolean }

/**
 * CR 403.3b, 403.3c: may `seat` use the card at `from`/`index` — play it in any mode,
 * or apply it as a mod — and at what price? `null` is the refusal — there is
 * no such thing as a play or a mod you may make but cannot price.
 *
 * It was `modPrice` until the cache gained every hand mode (403.3b), when it became the one permission-and-price
 * predicate for the PLAY path too (`doPlayFrom`, `doAmbush`, every offer loop
 * via `sources`), so a cache entry's two verbs — play and mod — read one gate.
 *
 * ⚠ THE CACHE IS GATED ON THE SAME PERMISSION AS A PLAY. Being in the cache
 * is not permission to do ANYTHING with a card (CR 403.3); the permission is a
 * fulfilled prophecy or a live glimpse stamp, and it governs the mod exactly
 * as it governs the play:
 *
 *   prophecy  FREE, affinity ignored — "yes you can graft or augment for free
 *             if the prophecy is completed" (Caleb 2024-12-03). It was paid
 *             for once already, at the banner.
 *   glimpse   the card's own cost, affinity ignored — the same bill CR 801.9e sets
 *             for the play, because the glimpse says "as if it were in your
 *             hand ignoring affinity" and says it about the card, not about
 *             one verb. Owner, 2026-09-20: *"You can graft with glimpsed
 *             cards and the written text of 'ignoring affinity' still holds
 *             true."* Only on the glimpse turn.
 *   null      an expired glimpse or an unfulfilled prophecy. Inert.
 *
 * ── WHAT THIS LINE USED TO SAY ────────────────────────────────────────
 *
 * `from === 'cache' && cachePermission === 'prophecy'`, as a FREE test only,
 * with no permission test anywhere — so every cache entry was moddable
 * forever, at the normal price, and a glimpsed card you failed to play stayed
 * a live graft for the rest of the game. 340 of the 495 cards in the pool
 * carry a graft symbol or an augment grant, so that was most of every glimpse.
 * Reported in Discord, 2026-09-20: *"once the glimpse expires, that card
 * should be gone gone gone."*
 *
 * The comment that stood here cited *"Caleb 2024-12-02"* — `lordofkaranda`
 * asking "Can you Augment/Graft from cache?" and Caleb answering "Yes" — and
 * read the Yes as unconditional. The very next day it was asked precisely:
 * *"if I prophecise a card, I pay its cost, and then I can graft/augment as
 * if it was in bin? If the prophecy completes can I graft/augment for free
 * instead of playing the card?"* → **"Oh, no you can't do that. You can only
 * play cached cards that allow you to play them (like glimpse). But yes you
 * can graft or augment for free if the prophecy is completed"** (Caleb
 * 2024-12-03). The "Yes" is about the ZONE being reachable; the permission
 * question is answered the other way. `doPlayCached` got that correction;
 * this path never did.
 */
function sourcePrice(e: E, seat: Seat, from: ModZone, index: number): SourcePrice | null {
  if (from !== 'cache') return { free: false, ignoreAffinity: false };
  const via = e.cachePermission(seat, index);
  if (!via) return null;
  return via === 'prophecy'
    ? { free: true, ignoreAffinity: true }
    : { free: false, ignoreAffinity: true };
}

/** CR 403.3c: can `seat` actually pay `price` for `name`'s own cost line?
 * Through `canPayManaOnly` when the affinity is waived, `canPayCard`
 * otherwise, and nothing when it is free — ONE function for the play and the
 * mod, so the cache's two verbs can never disagree about what a card costs.
 * `opts` carries the mod's `purpose: 'mod'` (CR 701.2b). */
function sourceAffordable(e: E, seat: Seat, name: CardName, price: SourcePrice, opts: CostOpts = {}): boolean {
  if (price.free) return true;
  return price.ignoreAffinity
    ? e.canPayManaOnly(seat, name, opts)
    : e.canPayCard(seat, name, opts);
}

/** CR 720.4b: `sourceAffordable` for a MOD — priced at `purpose: 'mod'`
 * throughout (CR 701.2b: applying a mod is not playing). */
function modAffordable(e: E, seat: Seat, name: CardName, price: SourcePrice): boolean {
  return sourceAffordable(e, seat, name, price, { purpose: 'mod' });
}

/** CR 403.3b: one card a seat could use out of a source zone, with its CR 403.3c price. */
interface Source { from: ModZone; index: number; name: CardName; price: SourcePrice }

/**
 * CR 403.3b: THE SEAM. Every card `seat` may use out of `zones`, in zone order and
 * then index order, each with its `sourcePrice`. A cache entry with no live
 * permission (an expired glimpse, an unfulfilled prophecy) is simply not
 * yielded, so no offer loop can forget to ask (CR 403.3a). Every offer loop that
 * walks the hand walks it through here — the plays (`pushSourcePlays`), the
 * battle augments, the deployment and haste mods — which is what makes "the
 * cache plays like the hand" one fact instead of one fact per mode.
 */
function sources(e: E, seat: Seat, zones: readonly ModZone[]): Source[] {
  const out: Source[] = [];
  for (const from of zones) {
    const names = from === 'cache' ? e.cache(seat).map(cc => cc.card) : e.player(seat)[from];
    names.forEach((name, index) => {
      const price = sourcePrice(e, seat, from, index);
      if (price) out.push({ from, index, name, price });
    });
  }
  return out;
}

/** CR 403.3b: the hand and the hand-like zone — the cache, under a live permission. */
function handLikeSources(e: E, seat: Seat, only?: 'hand' | 'cache'): (Source & { from: 'hand' | 'cache' })[] {
  return sources(e, seat, only ? [only] : ['hand', 'cache']) as (Source & { from: 'hand' | 'cache' })[];
}

/**
 * CR 723.5: may `seat` apply `c` as an augment during battle, out of `from`?
 *
 * THE ONE PREDICATE. `doAugment` and `legalActions` both call it and neither
 * has its own copy — the fuzzer's "legalActions lied" check has already caught
 * that class of split once, and a permission grows a second implementation
 * faster than most things.
 *
 * The base rule is the printed one: a {Virus}, from hand — or from the cache
 * under a live permission, which plays like the hand (CR 723.2a) — and nothing
 * else. The permission itself is `sourcePrice`'s job and both callers ask it
 * first; this line only says which ZONES a printed Virus reaches.
 * On top of that sits CR 720.2b's opt-in permission layer, which today is Rook
 * ("[Augment] You may augment cards from hand and bin during battle as if they
 * were [Virus]") and which the designer is explicit must be opt-in — asked
 * whether an ordinary card grants it, calebgannon: "It shouldn't" … "If it
 * said 'as if it was in your hand' then it could work" → `$card rook` → "Does
 * do that". Rook still sees `from: 'cache'` and still says no: the card
 * prints "hand and bin", and CR 723.5b keeps a card's own zone words exactly.
 *
 * CR 723.2a / report #195 (game KEMX, action 105): this line said
 * `from === 'hand'` alone, so a glimpsed Möbius's Corruption sat in the cache
 * through a whole battle window with its Virus unofferable — while the same
 * card in hand would have been offered. The owner: "The cache functions 100%
 * like the hand except for the fact that it's not considered your 'hand'."
 */
function battleAugmentAllowed(e: E, seat: Seat, c: CardDef, from: ModZone, region: number): boolean {
  if (c.virus && (from === 'hand' || from === 'cache')) return true;
  return e.mayAugmentInBattle({ seat, card: c, from, region });
}

/**
 * The Rook rule's HASTE-timing sibling: may `seat` apply `c` as a mod (augment OR graft)
 * during the haste step — "[Augment] You can apply other mods during
 * [Haste] as if it was deployment" (Slurpr, CR 504.8a)?
 *
 * THE ONE PREDICATE, exactly as `battleAugmentAllowed` is for the battle
 * window: `doAugment`, `doGraft` and `pushHasteMods` (the legalActions offer)
 * all call this and none has its own copy.
 *
 * ⚠ Making the haste step unconditional (504.5) removed a FOURTH caller and, with it, this predicate's most
 * dangerous job. `E.startHasteStep`'s `canHaste` used to ask it whether the
 * haste step should happen at all — via `E.hasHasteModAvailable`, a copy of
 * `pushMods` kept in step BY HAND — so a board with a Slurpr and a hand of
 * nothing but mods would, if that copy ever fell behind, skip the step
 * outright and make the other three gates unreachable: playtest report #74
 * (the haste play allowance) in mod form. The step is now unconditional, so
 * the question is never asked and the hand-maintained copy is gone. Every
 * remaining caller is about the OFFER, where being wrong is visible.
 *
 * There is NO base case, unlike the battle window's {Virus}: nothing is
 * printed as haste-timed modding, so the whole permission is the grant.
 *
 * The window test is here rather than in the engine gatherer because it is
 * about the STEP, not about the permission: outside the haste step there is
 * nothing to widen, and the deploy and battle branches answer for themselves.
 */
function hasteModAllowed(e: E, seat: Seat, c: CardDef, from: ModZone,
  kind: 'augment' | 'graft'): boolean {
  // the CR 504 haste step, and this seat may act in it (E.hasting)
  if (!e.hasting(seat)) return false;
  // CR 101.6: the grantor has to be in the region the modding happens in, which
  // during the haste step is always this seat's home region.
  return e.mayApplyModAtHaste({ seat, card: c, from, region: e.homeRegion(seat), kind });
}


/** CR 110.10a, 110.12, 723.2, 723.4 (CT-331, CT-407): every host a battle-window
 * Virus may be applied to in `region` right now — `E.battleVirusHosts`, where
 * the list and its reasons live (CT-416 moved it there so Tides of the Cosmos
 * reads the same list). */
function battleVirusHosts(e: E, region: number): TargetRef[] {
  return e.battleVirusHosts(region);
}
const virusHostOk = (e: E, region: number, host: TargetRef): boolean => {
  const key = JSON.stringify(host);
  return battleVirusHosts(e, region).some(r => JSON.stringify(r) === key);
};

/**
 * CR 723.2a: pay for a battle-window Virus augment and say how, exactly as the
 * deployment branch says it. Both battle branches of `doAugment` (a unit host,
 * a spell on the stack) call this, so the cache's "ignoring affinity" line —
 * the one thing a player cannot read off the board — cannot be said in one
 * and forgotten in the other. Hand and bin pay in full and log nothing extra,
 * which is why a log from before the cache gained this route replays byte for
 * byte.
 */
function payBattleAugment(e: E, seat: Seat, name: CardName, price: SourcePrice): void {
  if (price.free) {
    e.ev('info', `${name} augments for FREE — its prophecy is fulfilled.`);
    return;
  }
  e.payCard(seat, name, { purpose: 'mod' });
  if (price.ignoreAffinity) {
    e.ev('info', `${name} augments out of ${e.pname(seat)}'s cache, ignoring affinity.`);
  }
}

function doAugment(e: E, seat: Seat, from: ModZone, index: number,
  hostId?: EntityId, hostStack?: number): void {
  const name = zonePeek(e, seat, from, index);
  e.need(name !== undefined, `no such card in ${from}`);
  const c = e.card(name);
  e.need(isAugment(name), 'that card is not an augment');
  // CR 720.5a: the cache's permission gate, BEFORE the price — an expired glimpse
  // or an unfulfilled prophecy is not a cheaper augment, it is no augment.
  const price = sourcePrice(e, seat, from, index);
  e.need(price, 'you have no permission to use that cached card');
  const free = price!.free;
  // CR 701.2b: applying a mod is not PLAYING, so a "spells cost more to play"
  // modifier must not tax it — the cost is looked up with purpose 'mod'.
  e.need(modAffordable(e, seat, name, price!), 'cannot pay for that');

  // CR 723.4: a Virus onto a SPELL ON THE STACK ("It's perfectly legal in the game
  // to put the powerful guy onto a giant fireball you're casting"; Caleb
  // 2025-04-06 confirms it, attributes only).
  if (hostStack !== undefined) {
    e.need(hostId === undefined, 'name one host, not two');
    e.need(e.s.phase === 'battle', 'a spell on the stack can only be augmented during battle');
    // CR 723.5: the permission layer, and the ONE predicate legalActions also uses.
    // A later ruling CLOSED the ⚠ OPEN flag that stood here (CR 723.5a). It said: Rook
    // says "as if they were [Virus]", and CR 723.4 is what a Virus may do to a
    // spell on the stack, so the permissive reading unlocks this branch too
    // and that is what ships — but if the owner ruled the permission was only
    // about hand-and-bin TIMING, this line would go back to
    // `c.virus && from === 'hand'`. The owner ruled the permissive way,
    // verbatim: *"(a) yes it does. and for (b) yes it can also go to an enemy.
    // That's the whole point of the card."* The line stays as it is; the two
    // halves are guarded in 136-triggers-and-modes.
    e.need(battleAugmentAllowed(e, seat, c, from, e.s.battle!.region),
      'only Virus cards can augment from hand during battle');
    e.need(e.s.priority === seat, 'you do not have priority');
    const target = e.s.stack.find(it => it.id === hostStack);
    // CR 703.6: `s.stack` and nothing else — an item that is RESOLVING has left the
    // stack and is past being responded to, exactly as it is past negation.
    e.need(target !== undefined && STACK_VIRUS_HOSTS.has(target.kind),
      'no such spell on the stack');
    e.need(target!.region === e.s.battle!.region, 'that spell is in another region');
    e.need(virusHostOk(e, target!.region, { stack: hostStack }),
      'Gatekeeper of Souls must be targeted if able (CR 110.12)');
    // CR 723.5b: zoneTake, NOT hand.splice. Once the battle window can be entered
    // from the bin, a hardcoded `hand.splice(index)` deletes an unrelated card
    // out of the hand and leaves the bin card in place — the single most
    // dangerous line in this change, in both branches.
    const owner = zoneTake(e, seat, from, index);   // CR 102.4 / CT-343: whose card it is
    // CR 701.2, 701.2b: a Virus augment is a mod. CR 720.4b: and a free one is free here too
    // — a fulfilled prophecy's Virus out of the cache (CR 403.3c) reaches this with
    // `free` set, and the price must not depend on which branch.
    payBattleAugment(e, seat, name, price!);
    const item: StackItem = {
      id: e.s.nextId++, kind: 'virus', card: name,
      label: `${name} (Virus augment on ${target!.label})`, controller: seat,
      region: target!.region, negated: false, parts: [], hostStack,
      ...(owner !== seat ? { owner } : {}),
    };
    // CR 110.11's "when I become targeted" listeners all read `data.unit`; there is
    // no unit here, so they correctly do not match. The event is still fired
    // and logged so the targeting is public and auditable.
    const ev = e.ev('targeted', `${name} targets ${target!.label} on the stack.`,
      { item: hostStack, region: target!.region });
    e.fireEvent('targeted', ev);
    // CR 723.3: applying a mod is not playing, and this is a response — it goes on
    // the stack ABOVE its host and therefore resolves first, with no
    // special-casing: pushItem hands priority to the other player.
    e.pushItem(item);
    e.settle();
    return;
  }

  const host = e.entity(hostId!);
  // CR 504.8a (haste sibling): "as if it was deployment" — Slurpr. Computed ONCE,
  // here, because it is read three times below: it opens the deploy branch,
  // it stands in for that branch's `deploying(seat)` test, and it carries the
  // CR 721.4a spell-token host with it (the grant is "as if it was DEPLOYMENT", so
  // the deployment branch runs verbatim and every other refusal in it still
  // refuses — paying at `purpose: 'mod'`, the host being in your own region).
  const hasteMod = hasteModAllowed(e, seat, c, from, 'augment');
  // CR 721.4a — the deployment half the stack-Virus ruling left out. Caleb, rules-questions 2025-03-06, answering
  // "can i augment my spells during deployment?":
  //
  //   "You can augment spells during deployment but currently that would only
  //    be possible with spell tokens. Also you can only do this with
  //    attributes." (and immediately after: "Mostly, deadly, piercing and
  //    powerful are impacted by this. Especially deadly")
  //
  // A spell token in play is an `Entity` with `kind: 'spellToken'`, and this
  // line has always demanded a unit, so the stack-Virus ruling first listed the whole half as
  // "⚠ Not in scope". It came into scope for DEPLOYMENT first, on the reading
  // that during battle a token is a spell you cast, and the host you want is the
  // stack item the `hostStack` branch above already reaches.
  //
  // CR 721.4a / CT-407: and in BATTLE too, for a Virus — a token standing in play
  // in the battle's region, either player's, exactly as a battle Virus reaches a
  // unit (owner 2026-10-24, "Yes, allow it"). `virusHostOk` below is what limits
  // it to the battle region and to CR 110.12.
  const tokenHost = host?.kind === 'spellToken'
    && (((e.s.phase === 'deploy' || hasteMod) && host.controller === seat) || e.s.phase === 'battle');
  e.need(host && (host.kind === 'unit' || tokenHost) && !host.absent,
    tokenHost ? 'no such spell token' : 'no such unit');

  if (e.s.phase === 'battle') {
    // Virus: an augment playable from hand — or a live cache (CR 723.2a) — during
    // battle, on the stack, plus CR 723.5's opt-in permission layer (Rook), through
    // the one predicate.
    e.need(battleAugmentAllowed(e, seat, c, from, e.s.battle!.region),
      'only Virus cards can augment from hand during battle');
    e.need(e.s.priority === seat, 'you do not have priority');
    e.need(host.region === e.s.battle!.region, 'that unit is in another region');
    e.need(virusHostOk(e, host.region, { unit: host.id }),
      'Gatekeeper of Souls must be targeted if able (CR 110.12)');
    const owner = zoneTake(e, seat, from, index);   // CR 102.4 / CT-343: whose card it is
    payBattleAugment(e, seat, name, price!);   // CR 701.2b, 723.2a, as above
    const item: StackItem = {
      id: e.s.nextId++, kind: 'virus', card: name,
      label: `${name} (Virus augment on ${host.card})`, controller: seat,
      region: host.region, negated: false, parts: [], hostId: host.id,
      ...(owner !== seat ? { owner } : {}),
    };
    const ev = e.ev('targeted', `${name} targets ${host.card}.`, { unit: host.id, region: host.region });
    e.fireEvent('targeted', ev);
    e.pushItem(item);
    e.settle();
  } else if (e.s.phase === 'deploy' || hasteMod) {
    // the ONLY line the haste grant changes: the phase test. Everything below
    // is the deployment branch verbatim.
    e.need(hasteMod || e.deploying(seat), 'not your deployment');
    e.need(host.region === e.homeRegion(seat), 'you can only mod units in your region');
    const owner = zoneTake(e, seat, from, index);   // CR 102.4 / CT-343: whose card it is
    const owned = owner !== seat ? { owner } : {};
    if (free) e.ev('info', `${name} augments for FREE — its prophecy is fulfilled.`);
    else e.payCard(seat, name, { purpose: 'mod' });
    // CR 801.9g: the glimpse waiver is the one thing a player cannot read off the
    // board, so it is said out loud the same way the play path says it.
    if (!free && price!.ignoreAffinity) {
      e.ev('info', `${name} augments out of ${e.pname(seat)}'s cache, ignoring affinity.`);
    }
    const ev = e.ev('targeted', `${name} targets ${host.card}.`, { unit: host.id, region: host.region });
    const queued = e.s.triggerQueue.length;
    e.fireEvent('targeted', ev);
    // CR 110.11 (D-U03-14, owner 2026-10-22): as for a graft (doGraft) — when the
    // targeting triggered anything (Mohruung), it RESOLVES first and the augment
    // attaches after (E.finishPendingMods). A spell-token host keeps the old
    // path: nothing listens for one, and its line below is said at once.
    if (!tokenHost && e.s.triggerQueue.length > queued) {
      (e.s.pendingMods ??= []).push({ seat, host: host.id, card: name, appliedAs: 'augment', ...owned });
    } else {
      e.attachMod(host, name, seat, 'augment', undefined, owned);
    }
    // CR 721.4a: "you can only do this with attributes" — the same restriction CR 721.4b
    // enforces on the stack, said out loud HERE because this is the moment the
    // player commits the card. A text-only augment (Graxxlid, Skybreaker) is
    // still a legal thing to do and still does nothing to a spell; the log
    // says which of the two just happened rather than leaving the player to
    // discover it when the token resolves for the same damage as before.
    if (tokenHost) {
      const granted = c.augmentAttrs;
      e.ev('info', `${name} augments ${host.card} ${host.x ?? ''}`.trimEnd()
        + (granted.length
          ? ` — the spell gains {${granted.join('} {')}} when it is played.`
          : ' — but a spell can only gain ATTRIBUTES, and this grants none, so nothing changes.'),
        { unit: host.id, card: name, seat });
    }
    e.settle();
  } else {
    e.illegal('modding is a deployment action (or a battle Virus)');
  }
}

function doGraft(e: E, seat: Seat, from: ModZone, index: number, hostId: EntityId, position: number): void {
  // ⚠ THE TIMING GATE MOVED DOWN. It used to be this function's first line,
  // and it cannot be any more: the Slurpr grant (CR 504.8a) asks the granting card
  // about the CardDef being applied ("other mods" is a per-card question), so
  // the zone lookup has to happen first. The refusal is otherwise unchanged —
  // same test, same message, still before anything is taken or paid.
  const name = zonePeek(e, seat, from, index);
  e.need(name !== undefined, `no such card in ${from}`);
  e.need(isGraftable(name), 'that card has no graft symbol');
  // CR 504.8a (haste sibling): "you can apply other MODS during [Haste] as if it was
  // deployment" — a "mod" is an augment OR a graft (CR 701.2), so Slurpr opens this
  // door too. "As if it was deployment" means every line below still applies.
  e.need(e.deploying(seat) || hasteModAllowed(e, seat, e.card(name!), from, 'graft'),
    'grafting is a deployment action');
  const host = e.entity(hostId);
  e.need(host && host.kind === 'unit' && !host.absent, 'no such unit');
  e.need(host.region === e.homeRegion(seat), 'you can only mod units in your region');
  // both cards must carry the graft symbol: the host needs its own graft cause
  e.need(graftCauseIndex(e.faceName(host)) >= 0, 'the target has no graft cause');   // CR 710.1: the face
  // CR 720.5a: permission first — see `sourcePrice`. The cache is gated on exactly
  // what a play from it is gated on, and this is the line whose absence let an
  // expired glimpse stay a live graft for the rest of the game.
  const price = sourcePrice(e, seat, from, index);
  e.need(price, 'you have no permission to use that cached card');
  const free = price!.free;
  e.need(modAffordable(e, seat, name, price!), 'cannot pay for that');  // CR 701.2b
  // new grafts insert anywhere below the base card, never reorder the rest
  e.need(Number.isInteger(position) && position >= 0 && position <= host.mods.length, 'bad graft position');
  const owner = zoneTake(e, seat, from, index);   // CR 102.4 / CT-343: whose card it is
  const owned = owner !== seat ? { owner } : {};
  if (free) e.ev('info', `${name} grafts for FREE — its prophecy is fulfilled.`);
  else e.payCard(seat, name, { purpose: 'mod' });
  if (!free && price!.ignoreAffinity) {   // CR 801.9g, as in doAugment
    e.ev('info', `${name} grafts out of ${e.pname(seat)}'s cache, ignoring affinity.`);
  }
  const ev = e.ev('targeted', `${name} targets ${host.card}.`, { unit: host.id, region: host.region });
  const queued = e.s.triggerQueue.length;
  e.fireEvent('targeted', ev);   // grafting is targeting (Graft 101 §5)
  // CR 110.11 (CT-242): "if you try to Graft something underneath the Mohruung,
  // he will trigger first" — when the targeting triggered anything, the graft
  // waits until those triggers have resolved (E.finishPendingMods). With
  // nothing triggered it attaches at once, exactly as before.
  if (e.s.triggerQueue.length > queued) {
    (e.s.pendingMods ??= []).push({ seat, host: host.id, card: name, appliedAs: 'graft', position, ...owned });
  } else {
    e.attachMod(host, name, seat, 'graft', position, owned);
  }
  e.settle();
}

// ── combat declarations ───────────────────────────────────────────────

/**
 * CR 610.4b — the units a counterattack OWES its formation: every unit sent at
 * block time that is still here to attack. `null` when this declaration is not
 * a counterattack at all (round 1, or a round 2 whose first round had no
 * battle — CR 610.4d — which is a fresh attack from home, any subset or none).
 *
 * The owner, 2026-10-16: "if you decide to counterattack with something, it
 * MUST be put into formation, you cannot change your mind and leave a unit off
 * to the side/not attacking in the new region. But you don't decide the shape
 * of that formation until the attack step of the second battle." So the pool
 * is a commitment and the shape is the only choice left. A sent unit that died
 * on arrival (CR 610.2e) owes nothing; nor does one that cannot attack
 * (CR 802.15e, lured) — the same filter the eligibility check has always used.
 * Spell tokens are not in it: they ride, they are not in formation (CR 610.3),
 * and the owner's ruling is about units.
 */
export function counterattackersOwed(e: E, seat: Seat): EntityId[] | null {
  const b = e.s.battle;
  if (!b || b.round !== 2 || b.attackerPool === null || seat !== b.attacker) return null;
  const pool = b.attackerPool;
  return e.unitsOf(seat, b.region).filter(u => pool.includes(u.id) && !u.allured).map(u => u.id);
}

/**
 * CR 610.3, CR 610.4b — the spell tokens a counterattack OWES: every token sent
 * at block time that is still here. The owner, 2026-10-16: "counterattacking
 * wiht spell tokens is the same as attacking with them. You gotta take them
 * with you THEN or never have access to them in the other region." So a sent
 * token is committed exactly as a sent unit is. A token rides with the whole
 * formation (the declaration carries one list, not a unit per token), so there
 * is no further choice about it. `null` when this is not a counterattack.
 */
export function counterTokensOwed(e: E, seat: Seat): EntityId[] | null {
  const b = e.s.battle;
  if (!b || b.round !== 2 || b.attackerPool === null || seat !== b.attacker) return null;
  const pool = b.attackerPool;
  return e.tokensOf(seat, b.region).filter(t => pool.includes(t.id)).map(t => t.id);
}

function validFormation(e: E, seat: Seat, columns: EntityId[][], fromRegion: number, pool: EntityId[] | null): void {
  const used = new Set<EntityId>();
  for (const col of columns) {
    e.need(col.length >= 1 && col.length <= 2, 'columns hold 1-2 units');
    for (const id of col) {
      const u = e.entity(id);
      e.need(u && u.kind === 'unit' && u.controller === seat && !u.absent, 'not your unit');
      e.need(u.region === fromRegion, 'that unit is in another region');
      e.need(!used.has(id), 'a unit can only be in one column');
      e.need(!pool || pool.includes(id), 'only units sent at block time may counterattack');
      // CR 802.15j {Alluring}: a lured unit cannot attack for the rest of this battle
      // phase — the half of the attribute that survives the allurer's death
      e.need(!u.allured, `Alluring: ${u.card} was lured and cannot attack this battle`);
      used.add(id);
    }
  }
}

/**
 * CR 604.2c — may this spell token ride out with a formation leaving `fromRegion`?
 *
 * "Yes, spell tokens can move into other regions on attack/counter-attack
 * step. But they always need a unit to take them with them" (lofavreel,
 * rules-questions 2023-08-19), and Caleb himself: "you can only play spell
 * tokens in the region they are in (or you can bring them into enemy regions
 * during an attack, if they were created in your own region)" (2025-04-21).
 *
 * ONE helper for both declarations, deliberately: an attack and a
 * counterattack are the same movement seen from the two sides of the table
 * ("if your opponent declares a counter attack they create a formation and
 * move those units + some/all spell tokens to your region" — tecera,
 * 2025-12-23), and the whole of playtest report #67 is the two of them having
 * been allowed to disagree. The "needs a unit to take it" half is enforced at
 * each call site, because that is where the units are.
 */
function needRidingToken(e: E, seat: Seat, id: EntityId, fromRegion: number): void {
  const t = e.entity(id);
  e.need(t && t.kind === 'spellToken' && t.controller === seat && !t.absent
    && t.region === fromRegion, 'not your spell token');
}

/** CR 903.4 (free-for-all): the units an attacker brought into this region */
function formationPool(e: E, seat: Seat): EntityId[] {
  const b = e.s.battle!;
  // CR 802.15e: a lured unit cannot attack, so it is not owed to the formation
  return e.unitsOf(seat, b.region).filter(u => !u.allured).map(u => u.id);
}

/**
 * CR 903.4, Manual p.36 step 1: in a free-for-all region each attacker sets the
 * units they brought into a formation — every one of them, as a counterattack
 * does. With two attackers both set theirs before either is shown (spec Q6);
 * the formations stay separate, side by side, in clockwise order.
 */
function doDeclareFormation(e: E, seat: Seat, columns: EntityId[][]): void {
  const b = e.s.battle!;
  e.need(e.s.phase === 'battle' && b.step === 'declare' && b.attackers!.includes(seat)
    && !b.declared!.includes(seat), 'not your attack step');
  const pool = formationPool(e, seat);
  if (pool.length) {
    e.need(columns.length > 0, 'set every unit you brought into a formation');
    validFormation(e, seat, columns, b.region, pool);
    const placed = new Set(columns.flat());
    e.need(pool.every(id => placed.has(id)), 'every unit you brought must be in the formation');
  } else e.need(!columns.length, 'you have no units here');
  (b.pendingCols ??= {})[seat] = columns.map(c => c.slice());
  b.declared!.push(seat);
  if (b.declared!.length < b.attackers!.length) {
    e.ev('info', `${e.pname(seat)} has set their formation.`, { seat, region: b.region });
    return;
  }
  b.columns = [];
  b.colOwner = [];
  for (const x of b.attackers!) {
    for (const col of b.pendingCols[x] ?? []) { b.columns.push(col); b.colOwner.push(x); }
  }
  delete b.pendingCols;
  b.happened = true;
  if (!b.columns.length) e.ev('info', 'Every attacker here is gone.');
  for (const x of b.attackers!) {
    const n = b.colOwner.filter(o => o === x).length;
    if (!n) continue;
    const ev = e.ev('attackDeclared', `${e.pname(x)} attacks with ${n} column(s).`, { seat: x, region: b.region });
    e.fireEvent('attackDeclared', ev);
    queueAlluringTriggers(e, x, ev);
  }
  b.columns.forEach((col, ci) => {
    for (const id of col) {
      const u = e.entity(id);
      if (!u) continue;
      const uev = e.ev('attacked', `${u.card} attacks.`, { unit: id, region: b.region, seat: b.colOwner![ci]! });
      e.fireEvent('attacked', uev);
    }
  });
  e.openPriority('attackWindow');
  e.settle();
}

function doDeclareAttack(e: E, seat: Seat, columns: EntityId[][], spellTokens: EntityId[]): void {
  const b = e.s.battle;
  if (b?.attackers) { doDeclareFormation(e, seat, columns); return; }
  e.need(e.s.phase === 'battle' && b && b.step === 'declare' && seat === b.attacker, 'not your attack step');
  // CR 610.4b: a counterattack is committed at block time — every sent unit still
  // here goes into the formation, in whatever shape (owner, 2026-10-16). Checked
  // after the formation itself, so a unit that may not attack at all is refused
  // for THAT reason first.
  const needWholePool = (): void => {
    const owed = counterattackersOwed(e, seat);
    if (!owed || !owed.length) return;
    const placed = new Set(columns.flat());
    const missing = owed.filter(id => !placed.has(id)).map(id => e.entity(id)!.card);
    e.need(!missing.length,
      `every sent counterattacker must be put into the formation (missing: ${missing.join(', ')})`);
    // …and every sent spell token rides with it (owner, 2026-10-16: "You gotta
    // take them with you THEN or never have access to them in the other region")
    const riding = new Set(spellTokens);
    const left = (counterTokensOwed(e, seat) ?? []).filter(id => !riding.has(id)).map(id => e.entity(id)!.card);
    e.need(!left.length,
      `every spell token sent with the counterattack must ride along (missing: ${left.join(', ')})`);
  };
  if (!columns.length) needWholePool();
  if (!columns.length) {
    e.ev('info', `${e.pname(seat)} does not attack.`);
    e.endBattleRound();
    return;
  }
  // round 1: attack out of your home region. Round 2 after a real round-1
  // battle: only the counterattackers, already standing in the region. Round 2
  // when round 1 didn't happen (attackerPool null): a FRESH attack from home —
  // the units still have to travel (found live: "unit is in another region"
  // whenever the initiative player had nothing to attack with in round 1).
  const fromRegion = b.round === 1 || b.attackerPool === null ? e.homeRegion(seat) : b.region;
  validFormation(e, seat, columns, fromRegion, b.attackerPool);
  needWholePool();
  for (const id of spellTokens) {
    needRidingToken(e, seat, id, fromRegion);
    e.need(!b.attackerPool || b.attackerPool.includes(id), 'only tokens sent at block time may come along');
  }
  b.columns = columns.map(c => c.slice());
  b.happened = true;
  // attackers (and riding spell tokens, and the player) enter the region
  // (with their mods, CR 720.6 — report #342)
  for (const id of [...columns.flat(), ...spellTokens]) e.moveToRegion(e.entity(id)!, b.region);
  const present = e.s.regions[b.region]!.presentSeats;
  if (!present.includes(seat)) present.push(seat);
  const ev = e.ev('attackDeclared', `${e.pname(seat)} attacks with ${columns.length} column(s).`, { seat, region: b.region });
  e.fireEvent('attackDeclared', ev);
  // CR 802.15a, 802.15b: {Alluring} is an on-attack trigger that targets — one per Alluring
  // column, queued alongside the card triggers this same event just fired
  queueAlluringTriggers(e, seat, ev);
  for (const id of columns.flat()) {
    const u = e.entity(id);
    if (!u) continue;
    const uev = e.ev('attacked', `${u.card} attacks.`, { unit: id, region: b.region, seat });
    e.fireEvent('attacked', uev);
  }
  e.openPriority('attackWindow');
  e.settle();
}

/* ── CR 802.15a {Alluring} — an on-attack triggered ability that TARGETS ──────────
 *
 * The attribute reads: when a column with {Alluring} attacks, it targets ONE
 * enemy unit; that unit cannot attack, and must block THIS column this combat
 * if able. Caleb, asked "does alluring stop a whole enemy from attacking or a
 * single unit?" — *"single unit … meaning target unit controlled by an
 * opponent"*. The community summary he let stand: *"when your formation enters
 * enemy region, you can use Alluring to target 1 enemy unit. It won't be able
 * to 'counter-attack' into your region and will be forced to block column
 * which has Alluring unit."*
 *
 * It is a real triggered ability, on the real stack: *"'Alluring' effect goes
 * to stack and can be negated?" — "Yep!"*, and *"this would stop the trigger
 * if you kill the allurer while the effect is on the stack"*. Modelling it as
 * a trigger rather than as a block-time validator rule is what buys all of
 * that — negation, fizzling, the target-picking UI — for nothing.
 *
 * It does not stack (*"Nah alluring doesn't stack … It's just one attribute …
 * It's like how you can't gain flying flying"*), so it is ONE trigger per
 * Alluring COLUMN, not one per unit — and Alluring is shared to the column
 * like every other combat attribute (`E.colAttrs`).
 */

/** the synthetic card the Alluring trigger's effect hangs on.
 *
 * `EffectPart.effectKey` is a registry lookup, and there is deliberately no
 * back door: `effectByKey` resolves `ability:<card>#<i>` through `getCard`,
 * and CARD code (Divine Intervention, Gravitational Correction, Hexbane
 * Shiitake) calls it on the parts of an arbitrary stack item it is retargeting
 * — an Alluring trigger included, since it is a legal "target effect". A
 * rules-owned effect therefore has to be a registered card or those three
 * would throw on it.
 *
 * `kind: 'spellToken'` keeps it out of `DECK_LIST` (which takes only unit /
 * spell / spellUnit), and the two-word name appears in no card's printed text
 * and in no log line — the stack item carries the ALLURER's card name, not
 * this one — so the client's log scanner and token scanner never see it. Its
 * own `text` is the attribute written out as rules text, which is what
 * test/68's target conformance reads the declared kind off. */
const ALLURING_CARD = 'Alluring Attribute';
const ALLURING_KEY = `ability:${ALLURING_CARD}#0`;

/** The live {Alluring} attack column at index `ci`, or null.
 *
 * Asked at three moments — when the trigger is queued, when it resolves, and
 * when blocks are declared — because all three can disagree: the allurer can
 * die, be silenced (CR 712.1 switches the attribute layer off) or be blanked by a
 * {Pure} column-mate in between, and each of those genuinely ends the duty. */
function alluringColumn(e: E, ci: number): EntityId[] | null {
  const b = e.s.battle;
  if (!b) return null;
  const col = b.columns[ci];
  if (!col) return null;
  const live = col.filter(id => e.entity(id));
  if (!live.length) return null;
  // CR 802.15n {Pure}: a column that is itself Pure ignores its own other attributes
  // — Alluring included — so it compels nobody.
  if (e.pure(live)) return null;
  if (!e.colAttrs(live).has('Alluring')) return null;
  return live;
}

/**
 * CR 802.15g — could `u` discharge column `ci`'s Alluring duty **on its own**?
 *
 * This is the printed word "able", and it is a property of the UNIT and THAT
 * COLUMN only: region, controller, {Feeble}, {Flying}, CR 802.14's lone {Sneaky}
 * attacker, {Evasive}'s second blocker, and CR 802.25d's {Pure} exceptions to all of
 * them. It deliberately does NOT look at what the defender has done with `u`
 * elsewhere in the same declaration.
 *
 * That dependency was the UFAB bug (playtest 2026-08-22): the old rule
 * computed each duty's candidate pool AFTER subtracting the units the defender
 * had already committed to other columns, so committing every blocker
 * somewhere else manufactured the "nobody is able" excuse and the Alluring
 * column walked through unblocked for 6.
 */
function canBlockAlone(e: E, u: Entity, ci: number): boolean {
  const b = e.s.battle;
  const live = alluringColumn(e, ci);
  if (!b || !live) return false;
  if (u.kind !== 'unit' || u.absent || u.region !== b.region) return false;
  // CR 802.25d {Pure}: one Pure card in either column switches the attribute layer
  // off for that exchange — the blocker's own {Feeble} included.
  const pure = e.pure(live, [u.id]);
  const atkAttrs = pure ? new Set<string>() : e.colAttrs(live);
  const own = e.ownAttrs(u);
  if (own.has('Feeble') && !own.has('Pure')) return false;
  if (atkAttrs.has('Flying') && !own.has('Flying')) return false;
  // CR 802.14a: a LONE Sneaky attacker cannot be blocked at all, so nobody is able to
  // block it — except a Pure blocker, which sees through Sneaky (CR 802.14e).
  const atkUnits = b.columns.flat().filter(id => e.entity(id));
  if (atkUnits.length === 1 && e.colAttrs(atkUnits).has('Sneaky') && !e.pure(atkUnits, [u.id])) return false;
  // {Evasive} wants two blockers, so one unit alone cannot satisfy the column
  // — and this is the case the solved RAQ thread turns on.
  if (atkAttrs.has('Evasive')) return false;
  return true;
}

/** the Alluring duties `seat` is under right now, grouped by the lured unit */
function alluredUnits(e: E, seat: Seat): { u: Entity; cols: number[] }[] {
  const b = e.s.battle;
  if (!b) return [];
  const out: { u: Entity; cols: number[] }[] = [];
  for (const u of e.unitsOf(seat, b.region)) {
    if (u.allured?.round !== b.round) continue;      // an older round: can't-attack only
    const cols = u.allured.columns.filter(ci => alluringColumn(e, ci));
    if (cols.length) out.push({ u, cols });
  }
  return out;
}

/**
 * CR 606.2e — why a block declaration is illegal under {Alluring}, or null.
 *
 * Two clauses per duty, and every case in the solved RAQ thread falls out of
 * them (A is the lured unit, the column is Alluring+Evasive so it needs two):
 *
 *  - **If the column IS blocked, A must be among its blockers.** *"If another
 *    unit B wants to block the alluring column then suddenly A can and also
 *    has to."* So with three units A/B/C, A+B and A+C are legal and **B+C is
 *    not** — you do not get to send a substitute.
 *  - **If the column is NOT blocked, that is legal only if A could not have
 *    satisfied it alone.** With one unit A, A cannot cover an Evasive column
 *    by itself, so nothing compels it and it is free to block elsewhere; with
 *    two, the defender may block A+B or forgo the column, and those are the
 *    only two options. Plain (non-Evasive) Alluring collapses to "A must block
 *    it", which is the whole point of the attribute.
 *
 * Nobody is mind-controlled: *"Yeah they can not block. You don't get to mind
 * control the opponent 🙂"* — the compulsion never reaches past what ONE unit
 * can do on its own.
 *
 * ⚠ **Two duties on one unit.** Two Alluring columns may name the same unit,
 * and it cannot block both. Discharging either one excuses the rest — and the
 * "must be among its blockers" clause is waived for the excused ones too,
 * because otherwise a defender who does exactly what one duty demands is then
 * refused for the other, and some positions have no legal declaration at all.
 * That waiver is the ONLY place "able" is allowed to look at the rest of the
 * declaration, and it is bounded: only another ALLURING duty can excuse one.
 * Blocking a plain column, or being sent to counterattack, excuses nothing.
 * (Judgement call, 2026-08-22 — see CR 802.15k.)
 */
export function allureViolation(
  e: E, seat: Seat, blocks: Record<number, EntityId[]>,
): string | null {
  for (const { u, cols } of alluredUnits(e, seat)) {
    // discharged: it is blocking one of the columns that lured it
    if (cols.some(ci => (blocks[ci] ?? []).includes(u.id))) continue;
    for (const ci of cols) {
      const lure = e.entity(alluringColumn(e, ci)![0]!)?.card ?? 'that attacker';
      if ((blocks[ci] ?? []).length) {
        return `Alluring: ${lure} lured ${u.card}, so ${u.card} must be one of that column's blockers`;
      }
      if (canBlockAlone(e, u, ci)) {
        return `Alluring: ${u.card} was lured by ${lure} and must block that column`;
      }
    }
  }
  return null;
}

/**
 * CR 606.2f — the block assignment every Alluring duty on the board demands, and the
 * reason `legalActions` can always offer something at the block step.
 *
 * Alluring is compulsory and conjunctive across columns, so a declaration is
 * legal only if it answers every duty at once. `legalActions` offers a
 * representative set of declarations that vary ONE column at a time, which
 * cannot express that on its own: with two Alluring columns and two able
 * blockers, every single-column option left the other duty unmet, every option
 * was filtered out, and the game HUNG with no legal action for anyone (fuzz
 * seed 1993 — CR 606.2f). Every option is therefore built on top of this core, and
 * the bare core is always offered.
 *
 * Under the new model this is no search at all: each duty NAMES its unit, and
 * two duties can only collide by naming the same unit — in which case
 * discharging one excuses the others, so taking the first is right. Distinct
 * lured units have disjoint duty columns (one target per column), so the
 * assignments can never contend for a column either. The result is legal by
 * construction.
 */
export function compulsoryBlocks(e: E, seat: Seat): Record<number, EntityId[]> {
  const blocks: Record<number, EntityId[]> = {};
  for (const { u, cols } of alluredUnits(e, seat)) {
    const ci = cols.find(c => canBlockAlone(e, u, c));
    if (ci !== undefined) blocks[ci] = [u.id];
  }
  return blocks;
}

/**
 * CR 802.15a — the trigger, queued at the `attackDeclared` seam. One per Alluring
 * COLUMN (it does not stack), anchored on the unit in it that actually carries
 * the attribute so that killing THAT unit is what stops it.
 *
 * Queued by hand rather than through `E.fireEvent`, because there is no card
 * here: the label and the source card name are the ALLURER's, so the stack,
 * the log and the client's card scan all say which attacker is doing this.
 */
function queueAlluringTriggers(e: E, seat: Seat, ev: EngineEvent): void {
  const b = e.s.battle!;
  b.columns.forEach((_col, ci) => {
    const live = alluringColumn(e, ci);
    if (!live) return;
    const srcId = live.find(id => e.ownAttrs(e.entity(id)!).has('Alluring')) ?? live[0]!;
    const src = e.entity(srcId)!;
    e.enqueueTrigger({   // a fresh batch, or late (CR 706.5 / CT-535)
      sourceId: srcId, sourceCard: src.card, controller: seat, abilityIndex: 0,
      label: `${src.card}: {Alluring}`,
      parts: [{ effectKey: ALLURING_KEY, targets: [] }],
      region: b.region, event: ev,
    });
    e.ev('triggered', `Trigger: ${src.card} — {Alluring}.`, { unit: srcId, region: b.region });
  });
}

const ALLURING_EFFECT: EffectDef = {
  targets: {
    what: 'enemyUnit',
    prompt: '{Alluring}: target an enemy unit — it cannot attack, and must block this column if able',
  },
  run: (g, ctx) => {
    const b = g.s.battle;
    const src = ctx.sourceId !== undefined ? g.entity(ctx.sourceId) : undefined;
    const ci = b && src ? b.columns.findIndex(c => c.includes(src.id)) : -1;
    // Caleb: *"this would stop the trigger if you kill the allurer while the
    // effect is on the stack"*. The allurer has to still be attacking, and its
    // column has to still be Alluring, or there is no column to be lured to.
    // (Once it has RESOLVED the mark stands on its own — killing the allurer
    // then frees the block and leaves the can't-attack half: *"You can't
    // attack but you can block other things"*.)
    if (!b || !src || ci < 0 || !alluringColumn(g, ci)) {
      g.ev('info', `${ctx.sourceName}: the {Alluring} attacker is no longer in the line — nothing is lured.`);
      return;
    }
    const t = ctx.targets[0];
    if (!t || !('id' in (t as object))) {
      g.ev('info', `${ctx.sourceName}: nothing left to lure.`);
      return;
    }
    const u = t as Entity;
    if (!u.allured || u.allured.round !== b.round) u.allured = { round: b.round, columns: [] };
    if (!u.allured.columns.includes(ci)) u.allured.columns.push(ci);
    g.ev('info',
      `${u.card} is lured by ${src.card}: it cannot attack this battle, and must block that column if able.`,
      { unit: u.id, region: b.region });
  },
};

/**
 * CR 802.19a — the {Resonant} rider's effect. It hangs on this same rules-owned
 * card as ability #1, for the reason Alluring's does: a trigger on the real
 * stack needs an `effectKey` that resolves through `getCard`. One card for the
 * attribute triggers rather than a second synthetic, because a new card moves
 * the pool (150's hash, every 496 count, the art and audit sweeps) for no
 * behaviour at all. Queued by hand from `E.queueResonant` (combat commit and
 * effect damage alike) with the SOURCE's card name on the stack item, so the
 * stack, the log and the client's card scan all name the resonant unit.
 */
const RESONANT_EFFECT: EffectDef = {
  run: (g, ctx) => {
    const d = ctx.event?.data?.['resonant'] as { player: Seat; n: number } | undefined;
    if (!d || !(d.n > 0)) {
      // CR D7.4: on the source, so it is not a line only the log can show
      g.ev('info', `${ctx.sourceName}: {Resonant} — no damage was dealt, so there is nothing to pass on.`,
        { unit: ctx.sourceId });
      return;
    }
    // dealt BY THE SOURCE (ctx.sourceId / sourceName are the resonant unit's),
    // so its live attributes ({Powerful}) and allied modifiers (Conduit of
    // Pain) price it — CR 802.19e's order: add, then double
    g.dealEffectDamageAll(ctx, [{ target: { player: d.player }, n: d.n }]);
  },
};

registerSynthetic({
  name: ALLURING_CARD, cost: '', mana: 0, power: 0, toughness: 0,
  type: 'Attribute', kind: 'spellToken', timing: 'battle', attrs: [],
  virus: false, burst: false, augmentAttrs: [], image: '',
  // the attribute as printed rules text, so test/68's target conformance can
  // read the declared kind off it like it does for every real card
  text: "When my column attacks, target unit controlled by an opponent can't attack "
    + 'this battle, and must block my column this combat if able.',
}, {
  abilities: [{
    type: 'triggered', events: ['attackDeclared'], label: '{Alluring}',
    // never found by a scan: this card is never in play, and the trigger is
    // queued by hand from doDeclareAttack. The guard is belt-and-braces.
    when: () => false,
    effect: ALLURING_EFFECT,
  }, {
    // CR 802.19a: index 1 is {Resonant}'s rider — `RESONANT_KEY` in engine.ts names
    // it by index, so it must stay second. See RESONANT_EFFECT above.
    type: 'triggered', events: ['damage'], label: '{Resonant}',
    // never found by a scan: queued by hand from E.queueResonant
    when: () => false,
    effect: RESONANT_EFFECT,
  }],
});

/** the attacking units still in the formation (a dead or removed one has left it) */
function attackingUnits(e: E): EntityId[] {
  return (e.s.battle?.columns ?? []).flat().filter(id => e.entity(id));
}

/**
 * The Alluring judgement, widened to EVERY block-legality reason: WHY this block
 * declaration would be refused, or null.
 *
 * Playtest ledger #77 (WEHH, 2026-08-22): *"Trying to declare illegal blocks
 * entirely resets the board, which is really annoying. Instead, it should
 * reset only the 'affected' units and give a notice as well as a 'Reset
 * blockers?' button. That way, if there's a massive block, the player doesn't
 * have to entirely rebuild it for forgetting about a single thing."*
 *
 * The Alluring work already built the shape that answers this: `allureViolation` is a pure
 * predicate the CLIENT reads (ui/inspect.ts `blockPlanIssue`) so that a
 * compulsory block is NAMED up front instead of discovered by being refused.
 * The only reason that shape stopped at {Alluring} is that the rest of the
 * legality — Feeble, Flying, Evasive, lone Sneaky, one column per unit,
 * 1-2 per column, what may be sent — lived inside `doDeclareBlocks` as a run
 * of `e.need` calls that could only be reached by actually declaring.
 *
 * So the run of checks is lifted out here, VERBATIM and in the same order,
 * and `doDeclareBlocks` now calls it. Nothing about which blocks are legal
 * changes — this is a seam, not a rule. What it buys is that a client can ask
 * "would you take this?" of a plan it is holding, which is what makes it
 * possible to keep the parts that are fine and clear only the parts that are
 * not (ui/battle.ts `blockVerdict`).
 *
 * Returns the number of UNITS in `send` (as opposed to spell tokens riding
 * with them), which the declaration's log line needs and which is computed
 * here anyway.
 */
function checkBlocks(e: E, seat: Seat, blocks: Record<number, EntityId[]>, send: EntityId[]): number {
  const b = e.s.battle;
  e.need(e.s.phase === 'battle' && b && b.step === 'blocks' && seat === b.defender, 'not your block step');
  // CR 903.2: free-for-all has no counterattack
  e.need(!b.attackers || !send.length, 'there is no counterattack in free-for-all');
  const used = new Set<EntityId>();
  // CR 802.14a: a lone Sneaky attacker (the only attacking unit) cannot be blocked
  const atkUnits = attackingUnits(e);
  // CR 606.7: an attacking formation with no units left in it cannot be blocked —
  // not head-on and not to the side. The owner, 2026-10-16: "If there's no
  // attacking formation (everyone died or something), no blocking can occur.
  // It does still need to allow counter attackers, but you can't put something
  // in to block". Sending (below) is untouched.
  e.need(atkUnits.length > 0 || Object.keys(blocks).length === 0,
    'there is no attacking formation left to block');
  /**
   * CR 606.4 — SIDE-BLOCKS. The Manual: *"Units may even be placed blocking in
   * slots where attackers aren't, which can be beneficial for adjacency
   * matters cards."* Caleb, on the RAQ ("What is blocked?"): a side-blocking
   * column counts as blocked for Roving Quillback, and a defender may block
   * to the side with as many units as it likes, "each one of them … as a
   * separate column". A key past either end of the attack (negative = left of
   * column 1) is a side-block; `doDeclareBlocks` opens an empty attacking
   * column for it. Bounded by the declaration's own size, so a side-block
   * cannot leave a run of empty columns wider than the blocks around it.
   */
  const n = b.columns.length;
  const keys = Object.keys(blocks).map(Number);
  for (const ci of keys) {
    e.need(Number.isInteger(ci) && ci >= -keys.length && ci < n + keys.length, 'no such blocking column');
  }
  if (atkUnits.length === 1 && e.colAttrs(atkUnits).has('Sneaky')) {
    // CR 802.14e {Pure}: Sneaky is an attribute like any other, so a Pure blocker
    // sees straight through it — the interaction blinds both sides.
    // CR 606.4e: a side-block blocks nothing, so it is not blocking the Sneaky unit
    const blockingWith = Object.entries(blocks)
      .filter(([k]) => Number(k) >= 0 && Number(k) < n).flatMap(([, col]) => col);
    e.need(blockingWith.length === 0 || e.pure(atkUnits, blockingWith),
      'a lone Sneaky attacker cannot be blocked');
  }
  for (const [ciStr, col] of Object.entries(blocks)) {
    const ci = Number(ciStr);
    const atkCol = b.columns[ci];   // CR 606.4: undefined for a side-block
    e.need(col.length >= 1 && col.length <= 2, 'blocking columns hold 1-2 units');
    for (const id of col) {
      const u = e.entity(id);
      e.need(u && u.kind === 'unit' && u.controller === seat && !u.absent, 'not your unit');
      e.need(u.region === b.region, 'that unit is in another region');
      e.need(!used.has(id), 'a unit can only block in one column');
      // Feeble: can't block (own/augment attrs — a Feeble unit never joins a
      // blocking column). CR 802.12b: a Pure card ignores its OWN other attributes
      // too, so Pure+Feeble blocks.
      e.need(!e.ownAttrs(u).has('Feeble') || e.ownAttrs(u).has('Pure'),
        'Feeble units cannot block');
      used.add(id);
    }
    if (!atkCol) continue;   // CR 606.4e: a side-block faces nobody — no evasion to answer
    // CR 802.25d {Pure}: one Pure card in either column switches the attribute layer
    // off for this whole exchange, so neither evasion rule survives it.
    const pure = e.pure(atkCol, col);
    const atkAttrs = pure ? new Set<string>() : e.colAttrs(atkCol.filter(id => e.entity(id)));
    // Flying: only a flying column can block a flying column
    if (atkAttrs.has('Flying')) e.need(e.colAttrs(col).has('Flying'), 'only flying units can block flying units');
    // Evasive: requires two blockers
    if (atkAttrs.has('Evasive')) e.need(col.length >= 2, 'Evasive requires two blockers');
  }
  // counterattackers leave now and "don't exist" until round 2 (1v1 battle rule)
  e.need(b.round === 1 || send.length === 0, 'no counter-counterattacks');
  let sentUnits = 0;
  for (const id of send) {
    const t = e.entity(id);
    e.need(t && (t.kind === 'unit' || t.kind === 'spellToken') && t.controller === seat && !t.absent, 'cannot send that');
    // CR 610.3: a token riding a counterattack answers to exactly the question an
    // attack asks of a rider, from the one helper both declarations use. (A
    // unit keeps its own line below — a counterattacker leaves from the region
    // it is DEFENDING, which is `b.region` for both kinds.)
    if (t.kind === 'spellToken') needRidingToken(e, seat, id, b.region);
    e.need(t.region === b.region, 'that is in another region');
    e.need(!used.has(id), 'blockers cannot also be sent to attack');
    // CR 802.15e {Alluring}: "it won't be able to counter-attack into your region" —
    // going out as a counterattacker IS attacking, so a lured unit may not
    e.need(!t.allured, `Alluring: ${t.card} was lured and cannot counterattack`);
    used.add(id);
    if (t.kind === 'unit') sentUnits++;
  }
  // CR 610.3, and it is the oldest half of the rule: "they always need a unit to
  // take them with them" (lofavreel 2023-08-19) — "In order to move spell
  // tokens, you must have attacked opponent Region. In order to attack
  // opponent Region, you must send atleast 1 of your unit" (_passer
  // 2025-05-10). A counterattack of tokens alone is not a counterattack.
  e.need(send.length === 0 || sentUnits > 0, 'spell tokens travel only with units');

  // CR 802.15g {Alluring}: each lured unit must be among its column's blockers, and
  // may only leave that column unblocked when it could not have covered it
  // alone. Judged against the unit and the column ONLY — never against what
  // the defender did with it elsewhere (that was the UFAB bug).
  const allured = allureViolation(e, seat, blocks);
  e.need(!allured, allured ?? '');
  return sentUnits;
}

/**
 * `checkBlocks` as a value instead of a throw — the client-facing form.
 *
 * The state must be a CLONE: `E` is a mutator that only happens to be read
 * from here, the same reason `legalActions` and `blockPlanIssue` clone before
 * they look. Nothing in `checkBlocks` writes, but nothing in it promises not
 * to either, and a client asking a question must not be able to move the game.
 */
export function blockDeclarationIssue(
  e: E, seat: Seat, blocks: Record<number, EntityId[]>, send: EntityId[],
): string | null {
  try { checkBlocks(e, seat, blocks, send); return null; }
  catch (err) { if (err instanceof IllegalAction) return err.message || 'that block cannot be declared'; throw err; }
}

function doDeclareBlocks(e: E, seat: Seat, blocks: Record<number, EntityId[]>, send: EntityId[]): void {
  const b = e.s.battle!;
  const sentUnits = checkBlocks(e, seat, blocks, send);

  // CR 606.4: open an empty attacking column opposite every side-block, then key
  // the blocks into the widened line
  const keys = Object.keys(blocks).map(Number);
  const left = Math.max(0, -Math.min(0, ...keys));
  const right = Math.max(0, Math.max(b.columns.length - 1, ...keys) - (b.columns.length - 1));
  const side = keys.filter(k => k < 0 || k >= b.columns.length).length;
  e.openSideColumns(left, right);
  b.blocks = {};
  for (const [ciStr, col] of Object.entries(blocks)) b.blocks[Number(ciStr) + left] = col.slice();
  for (const id of send) e.entity(id)!.absent = true;
  b.sentAttackers = send.slice();
  const ev = e.ev('blocksDeclared',
    `${e.pname(seat)} blocks ${Object.keys(blocks).length} column(s)`
    + (side ? ` (${side} of them to the side)` : '') +
    // CR 610.3: the tokens are counted separately, because "3 counterattackers"
    // when one of them is a Poison is exactly the confusion report #67 opened
    // with. Identical wording to before whenever no token rides along.
    (send.length ? ` and sends ${sentUnits} counterattacker(s)`
      + (send.length > sentUnits ? ` with ${send.length - sentUnits} spell token(s)` : '') : '') + '.',
    { seat, region: b.region });
  e.fireEvent('blocksDeclared', ev);
  for (const col of Object.values(b.blocks)) {
    for (const id of col) {
      const u = e.entity(id);
      if (!u) continue;
      const uev = e.ev('blocked', `${u.card} blocks.`, { unit: id, region: b.region, seat });
      e.fireEvent('blocked', uev);
    }
  }
  e.openPriority('blockWindow');
  e.settle();
}

// ── deployment done / end of turn ─────────────────────────────────────

function doDoneDeploying(e: E, seat: Seat): void {
  e.need(e.deploying(seat), 'not your deployment');
  e.s.deployDone![seat] = true;
  e.ev('phase', `${e.pname(seat)} is done deploying.`);
  if (e.s.deployDone!.every(Boolean)) {
    e.s.deployDone = null;
    e.s.deployPlayer = null;
    e.endTurn();
    return;
  }
  // derived sequential marker: initiative-ordered first seat still deploying
  e.s.deployPlayer = e.ring().find(s => !e.s.deployDone![s]) ?? null;
}

// ── decisions ─────────────────────────────────────────────────────────

/**
 * CR D7.2a — the VALUE a `decide` answer names, and the one place that decides
 * whether `choice` is an index or the answer itself.
 *
 * For every DecisionKind but one, `choice` is an INDEX into `dec.options`.
 * `kind: 'number'` is the exception and says so in its own name: its `options`
 * is empty and `choice` IS the number (see `NumericEntry` in types.ts for why
 * an option list cannot express "any number"). Reading that distinction in one
 * function rather than at each `dec.options[choice]` site is deliberate — the
 * two encodings differ by nothing a type can catch, and the cautionary tale is
 * `electricPath`'s raw entity ids being read as `formationSlot`'s slot indexes
 * by a client that assumed one contract covered both.
 *
 * Only a 'resolve' suspension can be numeric today: `ctx.choose` is the only
 * door onto this kind, and it always suspends as 'resolve'. The other arms
 * build their own decisions with their own fixed kinds and keep the plain
 * index read.
 */
function decisionValue(e: E, dec: Decision, choice: number | number[]): unknown {
  if (dec.kind === 'number') {
    const num = dec.numeric;
    e.need(!!num, 'that numeric question carries no range');
    e.need(typeof choice === 'number' && Number.isInteger(choice),
      'a numeric answer must be a whole number');
    const n = choice as number;
    e.need(n >= num!.min, `the smallest legal answer is ${num!.min}`);
    e.need(num!.max === null || n <= num!.max, `the largest legal answer is ${num!.max}`);
    return n;
  }
  e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
  return dec.options[choice as number]!.value;
}

/** A counter cost's whole split in one answer (counter-split.ts): each unit's
 * share is the single pick the engine already asks for, played in menu order,
 * then the variable cost's stop. CR 702.6b: X is what came off, and nothing
 * else changes, so the split reaches the state its clicks would. */
function doCounterSplit(e: E, seat: Seat, counts: number[]): void {
  const first = e.s.decision!;
  const units = counterSplitUnits(first);
  const caps = counterSplitCaps(first);
  e.need(counts.length === units.length, 'a counter split names every unit offered');
  counts.forEach((c, i) => e.need(Number.isInteger(c) && c >= 0 && c <= caps[i]!, 'bad counter split'));
  const steps = units.map((u, i) => [u, counts[i]!] as const).filter(([, c]) => c > 0);
  const stillAsking = (): boolean => e.s.decision?.seat === seat && isCounterPick(e.s.decision);
  for (let k = 0; k <= steps.length; k++) {
    const last = k === steps.length;
    const dec = e.s.decision;
    e.need(dec && stillAsking(), 'the counter cost was paid before the split ran out');
    const idx = last ? counterStopOption(dec) : counterPickOption(dec, steps[k]![0], steps[k]![1]);
    // CR 702.6b: a fixed cost has no stop, and its last pick closes it
    e.need(idx >= 0, last ? 'the split does not pay the whole cost' : 'bad counter split');
    try {
      doDecide(e, seat, idx);
    } catch (sig) {
      if (!(sig instanceof Suspended) || last) throw sig;
      if (k + 1 < steps.length || stillAsking()) continue;
      throw sig;
    }
    if (last) return;
    // no new question: the cost closed itself (pool empty, or a fixed cost met)
    e.need(k + 1 === steps.length, 'the counter cost was paid before the split ran out');
    return;
  }
}

function doDecide(e: E, seat: Seat, choice: number | number[]): void {
  const dec = e.s.decision;
  const sus = e.s.suspension;
  e.need(dec && sus, 'no decision is pending');
  e.need(dec.seat === seat, 'not your decision');
  if (Array.isArray(choice) && isCounterPick(dec)) return doCounterSplit(e, seat, choice);
  e.s.decision = null;
  e.s.suspension = null;

  if (sus.type === 'cast') {
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    const val = dec.options[choice]!.value;
    if (sus.stage === 'x') {
      // cast-time X (CR 107.2a): store it, pay it — fixed before anyone responds.
      //
      // CR 202.5: what is paid is the WHOLE bill for this cast — "paying X
      // replaces the letter X on the printed card temporarily", so the chosen
      // X is the base cost and the CostMod layer prices it here rather than
      // against the printed floor. E.payCard charged nothing for the play
      // (see its X branch), and E.collectX only offered an X this seat can
      // pay for, so this cannot outrun the open mana.
      const x = val as number;
      sus.item.x = x;
      sus.item.label = `${sus.item.card} (X=${x})`;
      const bill = e.manaToPlay(sus.item.controller, sus.item.card!, { region: sus.item.region, x });
      e.payMana(sus.item.controller, bill);
      e.ev('info', `${e.pname(seat)} chooses X = ${x} for ${sus.item.card} and pays `
        + (bill === x ? 'it.' : `[${bill}] for it.`));
    } else if (sus.stage === 'mods') {
      // {Modular}: a mod applied as the card is played — an additional cast
      // cost, paid now, riding on the stack with the spell (CR 702.4)
      e.payModularMod(sus.item, val);
    } else if (sus.stage === 'cost') {
      // cast-time bracketed cost (CR 702.4): paid now, before the stack push
      e.payCastCost(sus.item, sus.partIndex, val);
    } else if (sus.stage === 'itemCost') {
      // CR 705.3: an activation cost that carries a choice — same window, same rule
      e.payItemCost(sus.item, val);
    } else if (sus.stage === 'formation') {
      // CR 602.7: WHERE this card is being played. Part of the play, so it is fixed
      // in the cast window with everything else; it is taken at resolution,
      // and re-derived there because the line may have moved (CR 602.7a).
      sus.item.formationSpot = val as FormationSpot;
    } else if (sus.stage === 'mode') {
      // CR 702.5: WHICH HALF of a modal effect. Declared here, in the cast window,
      // so it rides onto the stack with the item — the opponent responds to a
      // fully declared effect, not to a question that is still open.
      sus.item.parts[sus.partIndex]!.mode = val;
    } else if (sus.stage === 'asYouPlay') {
      // CR 705.6: a cost-shaped, NON-STACK option that ANOTHER card in play offers
      // as this one is played ("As you play a nonunit spell, you may sacrifice
      // me…" — Maelstrom Charger). Neither triggered nor activated, so it
      // reaches no stack and no ability gate; the answers land on
      // StackItem.asYouPlay and E.applyAsYouPlay pays for the accepted ones.
      e.applyAsYouPlay(sus.item, val, sus.partIndex);
    } else if (sus.stage === 'asPlayed') {
      // CR 702.3g: a choice the card BEING PLAYED offers ("As I am played, name a
      // card" — The Everywhere). Rides the item; spawnUnit puts it on the body.
      e.need(typeof val === 'string', 'bad naming');
      e.applyAsPlayedNaming(sus.item, val as CardName);
    } else {
      // CR 702.3c: a target slot (or the stop) — the one reader the inline
      // collector shares, `E.applyTargetAnswer`
      e.applyTargetAnswer(sus.item.parts[sus.partIndex]!, val);
    }
    let chain = sus.moreItems;
    e.collectTargets(sus.item, sus.then, chain);   // may suspend again
    if (sus.item.burstRest) {
      // CR 803.5d: this token is aimed — the burst goes on, it does not commit alone
      const k = sus.item.burstRest;
      delete sus.item.burstRest;
      burstStep(e, seat, k.region, sus.then, [...k.aimed, sus.item], k.remaining, undefined, k.askLast === true);
      e.settle();
      return;
    }
    e.commitItem(sus.item, sus.then, chain);   // a 'resolve' suspension carries chain too
    e.castChain(chain, sus.then);
    e.settle();
    return;
  }

  if (sus.type === 'burstPick') {
    // CR 803.5d: the next token of an ordered burst — it goes after `aimed`
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    const v = dec.options[choice]!.value as { unit: EntityId } | { stopBurst: true };
    if ('stopBurst' in v) {
      commitBurst(e, seat, sus.region, sus.then, sus.aimed, sus.remaining);
      e.settle();
      return;
    }
    e.need(sus.remaining.includes(v.unit), 'that token is not in this burst');
    burstStep(e, seat, sus.region, sus.then, sus.aimed, sus.remaining, v.unit, sus.askLast === true);
    e.settle();
    return;
  }

  if (sus.type === 'orderTriggers') {
    const mine = e.triggerBatchOf(sus.seat);   // CR 706.5 / CT-535: what was asked
    /**
     * CT-45 (see 143-replay-divergence) — THE ANSWER THAT CAN NEVER BE ACCEPTED.
     *
     * `processTriggerQueue` only raises this question when `mine.length >= 2`
     * and the triggers are not all `sameTrigger`. So a permutation of ≥2
     * distinguishable things is the ONLY thing that can answer it, under this
     * encoding or any past one: there has never been a scalar form of this
     * answer to be lenient about, because a scalar cannot name a permutation
     * of two. Playtest game ANBB action [125] is `decide seat 0 choice 0`
     * against exactly this question, and the tempting fix — read a bare `0` as
     * "the identity order" — would INVENT an ordering the player never picked
     * and carry the replay on over a board they never saw. For a tool whose
     * whole job is settling bug reports by replay, a fabricated answer is
     * strictly worse than a stopped run. So: refuse, and refuse in a way the
     * replay can name.
     *
     * Two of the three refusals below are `unanswerable` — no retry can fix
     * them, because the log and the engine disagree about what was asked:
     *   · not an array at all — a different KIND of question was answered;
     *   · right kind, wrong length — the trigger batch drifted under it (the
     *     hazard `pendingFingerprint` guards live, and cannot guard a log).
     * The third is an ordinary bad click (right length, junk indices): a live
     * caller retries and gets it right, so it carries no flag.
     */
    const dead = (why: string): IllegalAction => {
      const err = new IllegalAction(why);
      err.unanswerable = true;
      return err;
    };
    const got = JSON.stringify(choice);
    if (!Array.isArray(choice)) {
      throw dead(`ordering expects an array of ${mine.length} indices, got ${got}`
        + ' — this question can only be answered with a permutation');
    }
    if (choice.length !== mine.length) {
      throw dead(`ordering expects ${mine.length} indices, got ${choice.length} (${got})`
        + ' — the queued triggers are not the ones this answer was written for');
    }
    e.need(new Set(choice).size === mine.length
      && choice.every(i => Number.isInteger(i) && i >= 0 && i < mine.length), 'bad ordering');
    const reordered = choice.map(i => mine[i]!);
    let k = 0;
    const asked = new Set(mine);
    e.s.triggerQueue = e.s.triggerQueue.map(t => (asked.has(t) ? reordered[k++]! : t));
    e.s.triggerOrderedSeats.push(sus.seat);
    e.processTriggerQueue();
    e.settle();
    return;
  }

  if (sus.type === 'combatAssign') {
    // CR 608.6a: one elected amount (or the default-split shortcut) for one strike
    // of the current damage sub-step. Recorded onto the battle state; settle()
    // re-runs the damage pump, whose collection pass either asks about the
    // next victim or, with every plan complete, lets the sub-step assign.
    // NOTE `forcedAction` can never answer this: it returns null whenever a
    // decision is pending, so the election is always the player's own click —
    // the engine never decides for the player.
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    const val = dec.options[choice]!.value;
    const b = e.s.battle;
    e.need(!!b && !!b.damageStep, 'no combat damage in progress');
    const plans = (b!.assignPlans ??= {});
    const plan = (plans[sus.key] ??= { picks: [] });
    if (val === 'default') plan.def = true;
    else plan.picks.push(val as number);
    e.settle();
    return;
  }

  if (sus.type === 'replaceOrder') {
    // CR 708.4a: which replacement effect applies next (E.askReplacement). The
    // seam that asked rewound to its own start before suspending, so the
    // answer is recorded and the seam simply runs again — a combat sub-step
    // through the damage pump (settle() resumes it), the rot step directly,
    // followed by the start-of-deployment event it was holding (CR 507.4).
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    const v = dec.options[choice]!.value as { pick?: unknown } | null;
    e.need(typeof v?.pick === 'number', 'bad choice');
    (e.s.replaceOrders ??= {})[sus.key] = v!.pick as number;
    if (sus.scope === 'rot') {
      e.need(e.s.phase === 'deploy', 'the rot step is over');
      e.rotDamage();
      e.finishDeployStart();
      return;
    }
    e.need(!!e.s.battle?.damageStep, 'no combat damage in progress');
    e.settle();
    return;
  }

  if (sus.type === 'subject') {
    // CR 706.12: what an untargeted effect acts on, chosen as it begins to resolve
    // (E.askSubjects). The item is still on its stack; find it by id (a saved
    // or redacted state does not keep object identity), record the choice and
    // resolve it — resolveStackAt asks the next subject-bearing part, if any.
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    const i = e.s.stack.findIndex(it => it.id === sus.item.id);
    e.need(i !== -1, 'that effect is no longer on the stack');
    const id = dec.options[choice]!.value as EntityId;
    // a choice that left play in the meantime stays unmade, so it is asked again
    // from the board as it is now rather than handed to the effect dead
    if (e.entity(id)) e.s.stack[i]!.parts[sus.partIndex]!.subject = id;
    e.resolveStackAt(i);
    return;
  }

  if (sus.type === 'payTrigger') {
    // CR 111.10g: the pay-to-trigger gate's answer. THE PLAYER decided — the
    // engine never does (the zero-mana prevention happens before any
    // question is raised, in E.gateTaxedTrigger).
    e.need(typeof choice === 'number' && dec.options[choice], 'bad choice');
    e.resumeTriggerGate(sus.trigger, sus.tax, dec.options[choice]!.value === true);
    return;
  }

  // sus.type === 'resolve': fill the answer and replay the part.
  // The rollback to the part boundary happens HERE, not when the part
  // suspended — so the board everybody was looking at while this question was
  // open showed the resolution as far as it had actually got. `shown` is how
  // much of the part's log they were shown, which the replay must not repeat.
  // CR D7.2a: `decisionValue` — an index for every kind but 'number', where the
  // answer IS the number and `options` is empty.
  sus.answers[sus.pendingKey] = decisionValue(e, dec, choice);
  // …and, at a table, which option it was: the replay re-creates what the part made with ids one
  // higher (E.resumeResolve), so a picked id can name nothing by then; the place in the list still
  // does. A duel's state stays as its saved games recorded it (the 800 drift guard).
  if (e.s.players.length > 2 && dec.kind !== 'number' && typeof choice === 'number') {
    sus.answers[`${PICKED}${sus.pendingKey}`] = choice;
  }
  const shown = e.resumeResolve(sus);
  // the rest of the cast chain this item heads (a {Burst} token's siblings),
  // handed back to the replay so a SECOND question from the same item keeps
  // carrying it, and run below once the item is done
  const chain: ChainRest | undefined = sus.moreItems && sus.then
    ? { then: sus.then, moreItems: sus.moreItems } : undefined;
  e.resolveParts(sus.item, sus.partIndex, sus.answers, shown, chain);
  e.afterParts(sus.item);
  // CR D6.3: it has ACTUALLY resolved now — clear the marker (resolveParts throws
  // straight past this if the item still owes another choice, which is exactly
  // how it stays marked across a chain of mid-resolution decisions).
  e.endResolving(null);
  e.finishResolutionTail(sus.item);
  // castChain's loop, resumed: the item that suspended was `chain[0]` of some
  // cast; commitItem's own tail (endResolving + settle) has its counterpart
  // just above, and the items behind it are cast exactly as the loop would
  // have — each collecting its own targets, with the remainder riding along.
  if (chain?.moreItems.length) e.castChain(chain.moreItems, chain.then);
}

// ── forced actions ────────────────────────────────────────────────────

/** The action a player is FORCED to take because they literally have no
 * choice: "attack" with no eligible units, "declare blocks" with no units in
 * the region. The server and the local UI auto-submit these so nobody is
 * asked to confirm an empty board; they still go through apply() and into
 * the action log, so replays stay explicit. Returns null when someone has a
 * real decision to make. */
export function forcedAction(state: GameState): Action | null {
  // CR 905.2: a seat with no unit at home has nothing to send, so its plan is to stay home
  if (!state.decision && state.phase === 'battle' && state.intents) {
    const e = new E(structuredClone(state));   // queries only
    for (const p of state.players) {
      const only = legalIntentActions(e, p.seat);
      if (only.length === 1) return only[0]!;
    }
    return null;
  }
  if (state.decision || state.phase !== 'battle' || !state.battle) return null;
  const b = state.battle;
  const e = new E(structuredClone(state));   // queries only
  // CR 903.4: everything an attacker brought into a shared region must attack, so one unit
  // (or none left) is a formation with nothing to choose
  if (b.step === 'declare' && b.attackers) {
    for (const x of b.attackers) {
      if (b.declared?.includes(x)) continue;
      const pool = formationPool(e, x);
      if (pool.length <= 1) return { type: 'declareAttack', seat: x, columns: pool.map(id => [id]) };
    }
    return null;
  }
  if (b.step === 'declare') {
    const from = b.round === 1 || b.attackerPool === null ? e.homeRegion(b.attacker) : b.region;
    const eligible = e.unitsOf(b.attacker, from)
      // CR 802.15e: a lured unit cannot attack, so it is not eligible and cannot make
      // the difference between "no attack is possible" and a real choice
      .filter(u => (!b.attackerPool || b.attackerPool.includes(u.id)) && !u.allured);
    if (!eligible.length) return { type: 'declareAttack', seat: b.attacker, columns: [] };
    // CR D1.2c: a counterattack pool of exactly ONE unit has nothing left to
    // decide — the owner ruled on 2026-08-18 that "the player already committed
    // the unit at block time", and on 2026-10-16 that a sent unit "MUST be put
    // into formation" (so there is no decline to offer: CR 610.4b), and one unit
    // has one shape. Unless a spell token could ride along with it: whether
    // it comes is still a real choice, so the player is asked.
    // (This branch was removed 2026-08-24 because the decline was then still
    // offered; with the decline gone it is forced again.)
    // The sent spell tokens no longer make it a choice: they are owed too
    // (owner, 2026-10-16) and ride with the formation, so they come along.
    const owed = counterattackersOwed(e, b.attacker);
    if (owed && owed.length === 1) {
      const riders = counterTokensOwed(e, b.attacker) ?? [];
      return riders.length
        ? { type: 'declareAttack', seat: b.attacker, columns: [[owed[0]!]], spellTokens: riders }
        : { type: 'declareAttack', seat: b.attacker, columns: [[owed[0]!]] };
    }
  }
  if (b.step === 'blocks') {
    // CR 606: a defender with no unit in the region has nothing to declare.
    // CR 606.7: nor does one facing an EMPTY attacking formation (every attacker
    // gone before blocks) that cannot send a counterattacker — nothing can be
    // blocked, and in round 2 nothing can be sent.
    const mine = e.unitsOf(b.defender, b.region);
    // CR 903.2: no counterattack in free-for-all, so nothing to decide without a formation to block
    if (b.attackers && (!mine.length || !attackingUnits(e).length)) {
      return { type: 'declareBlocks', seat: b.defender, blocks: {} };
    }
    const canSend = b.round === 1 && mine.some(u => !u.allured);
    if (!mine.length || (!attackingUnits(e).length && !canSend)) {
      return { type: 'declareBlocks', seat: b.defender, blocks: {} };
    }
  }
  return null;
}

// ── BL-06: test mode ──────────────────────────────────────────────────
//
// A sandbox room lets you build a board out of nothing — any card into any
// zone, any mana, any life — and then play it under the ordinary rules. The
// cheat is in SETTING THE BOARD UP; nothing here touches how a card behaves
// afterwards, and that separation is the whole point of the mode.
//
// ── WHY THEY ARE ACTIONS ─────────────────────────────────────────────────
//
// The engine is a pure reducer and replay, undo and the fuzzer all rest on
// that. The first thing anybody will do with test mode is reproduce a bug and
// hand somebody else the room code, so the ONE mode that must replay perfectly
// is this one. Out-of-band state mutation would have broken exactly that. So
// each cheat is an ordinary logged action through this same `dispatch`, and a
// sandbox room rebuilds, replays, undoes, saves and diffs like any other.
//
// ── THE GATE ─────────────────────────────────────────────────────────────
//
// `GameState.sandbox` is set at the DEAL and never by an action (types.ts).
// `needSandbox` is therefore not a convenience check: it is the only thing
// standing between "a debug harness anybody can open" and "a client that can
// mint a 12/12 into a ranked game". It is also why none of these is in
// `legalActions` — the fuzzer must never wander into them, exactly as with
// `concede`.

/** Refuse outside a sandbox deal. THE security-shaped assertion of this
 * feature; `engine/test/274-sandbox.test.ts` §1 is its negative control. */
function needSandbox(e: E): void {
  e.need(e.s.sandbox === true,
    'test-mode actions are only legal in a sandbox room — this is an ordinary game');
}

/**
 * The canonical order a sandbox mana pool is rebuilt in.
 *
 * DERIVED from `ALL_ELEMENTS` rather than typed out, so an eighth element
 * would be mintable in test mode the day it registers — the standing rule is
 * derive, never enumerate, and a hand-listed pool is precisely the copy that
 * rots. The two non-element kinds are named after it because they are the
 * whole of the rest of `ResourceKind` and there is nowhere else to read them
 * from; a kind that stops existing fails the typecheck here.
 */
export const SANDBOX_KINDS: readonly ResourceKind[] = [...ALL_ELEMENTS, 'prismite', 'shard'];

/** the most of any one resource a sandbox will mint. Big enough for any cost
 * in the box several times over, small enough that a fat-fingered paste
 * cannot build a million-entry array inside a request. */
const SANDBOX_MAX_RESOURCES = 99;

/** Put any registered card into a zone. */
function doSandboxSpawn(e: E, seat: Seat, card: CardName, to: 'hand' | 'play' | 'bin'): void {
  needSandbox(e);
  e.need(typeof card === 'string' && !!card, 'no card named');
  // getCard throws a plain Error for an unknown name; a client typo must come
  // back as a refusal the player can read, not as a 500 with a stack
  let def: CardDef | null = null;
  try {
    def = getCard(card);
  } catch { /* unknown name — refused by name below */ }
  if (!def) throw new IllegalAction(`there is no card called "${card}"`);
  e.need(to === 'hand' || to === 'play' || to === 'bin', `no such zone '${String(to)}'`);
  if (to === 'hand') {
    // CR 402.4: `E.toHand`, never a bare push. Three cards print "whenever cards
    // enter a player's hand during battle", and a summon that bypassed the
    // primitive would be invisible to them — which is precisely the "and then
    // it behaves under normal rules" line failing quietly. `from: 'sandbox'`
    // because the card came from outside the game and no zone is a true answer.
    e.toHand(seat, def.name, 'sandbox');
    e.ev('info', `[test mode] ${e.pname(seat)} put ${def.name} into their hand`,
      { sandbox: 'spawn', card: def.name, to, seat });
    return;
  }
  if (to === 'bin') {
    // CR 400.2a, 801.2: through `E.toBin`, never a bare push — those are the only
    // places that know which ZONE a card reached the bin FROM, and both
    // {Unstable} and trashing turn on that question. `from: 'sandbox'` is a
    // non-trashing entry (see E.toBin): this is a card being PLACED, and
    // firing "when I am trashed" for a card that was never in play would be
    // the sandbox inventing an event. Playing it out of the bin afterwards
    // behaves normally.
    e.toBin(seat, def.name, 'sandbox');
    e.ev('info', `[test mode] ${e.pname(seat)} put ${def.name} into their bin`,
      { sandbox: 'spawn', card: def.name, to, seat });
    return;
  }
  // to === 'play'. A spell has no body; spawning one would leave a 0/0 named
  // after a card that never enters play, and the owner would report the
  // resulting nonsense as a rules bug. Refused BY NAME, and derived from the
  // printed kind rather than from a list of spell names.
  e.need(def.kind !== 'spell',
    `${def.name} is a spell — it has no body to put on the board. `
    + 'Put it in your hand and play it.');
  const u = e.spawnUnit(seat, def.name, e.homeRegion(seat),
    def.kind === 'spellToken' ? { token: true } : {});
  e.ev('info', `[test mode] ${e.pname(seat)} put ${def.name} onto the board`,
    { sandbox: 'spawn', card: def.name, to, seat, unit: u.id });
  // and from here it is an ordinary permanent: its spawn triggers are on the
  // queue, its statics are in the layers, and settle() runs them the way it
  // runs everything else
  e.settle();
}

/** SET the seat's open mana pool. See the action's own doc in types.ts for
 * why this rebuilds in `SANDBOX_KINDS` order rather than the record's. */
function doSandboxResources(e: E, seat: Seat, pool: Partial<Record<ResourceKind, number>>): void {
  needSandbox(e);
  e.need(!!pool && typeof pool === 'object' && !Array.isArray(pool), 'no resource pool given');
  const p = e.player(seat);
  const next: { kind: ResourceKind; state: 'open' }[] = [];
  const parts: string[] = [];
  for (const kind of SANDBOX_KINDS) {
    const raw = pool[kind];
    if (raw === undefined || raw === null) continue;
    e.need(typeof raw === 'number' && Number.isFinite(raw) && raw >= 0,
      `${kind}: ${String(raw)} is not a count`);
    const n = Math.min(Math.floor(raw), SANDBOX_MAX_RESOURCES);
    for (let i = 0; i < n; i++) next.push({ kind, state: 'open' });
    if (n) parts.push(`${n} ${kind}`);
  }
  // an unknown key is a client bug, and a silently-ignored one is a client bug
  // that takes a day to find
  for (const key of Object.keys(pool)) {
    e.need(SANDBOX_KINDS.includes(key as ResourceKind), `no such resource kind '${key}'`);
  }
  p.resources = next;
  // "an empty pool", not "nothing": `244-log-is-not-the-only-surface` sweeps
  // every engine announcement for the vocabulary of an ABSENCE, and this is a
  // change to the board rather than the report of a change that did not happen
  e.ev('info', `[test mode] ${e.pname(seat)} set their mana to ${parts.length ? parts.join(', ') : 'an empty pool'}`,
    { sandbox: 'resources', seat });
  // a static that counts resources (affinity is read off this array) sees the
  // new pool immediately
  e.settle();
}

/** the ceiling on a sandbox life total. 1000 is the dealt default (BL-06's own
 * words); the room to go above it is deliberate, and the cap only exists so a
 * pasted number cannot become an unreadable board. */
const SANDBOX_LIFE_MAX = 1_000_000;

/** Set a life total. */
function doSandboxLife(e: E, seat: Seat, life: number): void {
  needSandbox(e);
  e.need(typeof life === 'number' && Number.isFinite(life), 'life must be a number');
  const next = Math.max(0, Math.min(Math.floor(life), SANDBOX_LIFE_MAX));
  const p = e.player(seat);
  const was = p.life;
  p.life = next;
  e.ev('info', `[test mode] ${e.pname(seat)} set their life to ${next} (was ${was})`,
    { sandbox: 'life', seat, life: next });
  // NOT a special case: settle() is what notices a seat on zero, so setting a
  // life total to 0 ends the game exactly as a lethal blow does. The cheat is
  // in the setup, not in what the rules then make of it.
  e.settle();
}

/**
 * The step-closing action types `sandboxAdvance` will take on a seat's behalf,
 * most passive first.
 *
 * The same shape and the same reasoning as `server/scenarios.ts`'s
 * `PASSIVE_ORDER` — and deliberately a SHORTER list: that one drives a whole
 * opponent, this one only closes a step. Within a type it takes the FIRST
 * offer, which is not an accident of ordering: `legalActions` pushes
 * `declareAttack {columns: []}` and `declareBlocks {blocks: {}}` before any
 * real formation, so "the first one" IS the declining one.
 *
 * `decide` is NOT here, and that is the important omission. A pending decision
 * is a real question somebody is being asked; answering it for them is not
 * skipping a step, it is playing the game for them — and a sandbox exists to
 * let a human watch what the cards do.
 */
const SANDBOX_STEP_ORDER: readonly Action['type'][] = [
  'donePlanning', 'doneHaste', 'doneDeploying', 'declareAttack', 'declareBlocks', 'passPriority',
];

/** The step-closing move on offer right now, for either seat — seat 0 first,
 * so two runs from the same board always close the same one. */
function sandboxStepCloser(s: GameState): Action | undefined {
  for (const seat of [0, 1] as Seat[]) {
    const legal = legalActions(s, seat);
    if (!legal.length) continue;
    for (const type of SANDBOX_STEP_ORDER) {
      const hit = legal.find(a => a.type === type);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Walk the table to the next phase. See the action's doc in types.ts for why
 * this takes real actions instead of assigning `phase`. */
function doSandboxAdvance(e: E, seat: Seat): void {
  needSandbox(e);
  const from = e.s.phase, fromTurn = e.s.turn, fromRound = e.s.battleRound;
  // The cap is not decoration: `dispatch` re-entered on a state whose own
  // closer re-offers itself would spin inside a request. Twenty-four is far
  // more than the longest step chain (planning → haste → battle rounds →
  // deploy → end of turn) and small enough to notice.
  for (let step = 0; step < 24; step++) {
    // a real question stops the walk — the human answers it, and presses
    // again if they still want the phase to move
    if (e.s.decision || e.s.suspension) break;
    if (e.s.phase !== from || e.s.turn !== fromTurn || e.s.battleRound !== fromRound) break;
    const pick = sandboxStepCloser(e.s);
    if (!pick) break;
    // through `dispatch`, not around it: the pick came out of `legalActions`,
    // so it is a move that was really on offer, and it runs every trigger and
    // every end-of-step the same way the player pressing the button would
    dispatch(e, pick);
  }
  e.ev('info', `[test mode] ${e.pname(seat)} advanced the table to ${e.s.phase}`,
    { sandbox: 'advance', seat, phase: e.s.phase });
}

// ── BL-46: agreed fixes ───────────────────────────────────────────────
//
// One seat proposed an edit, the other agreed, and the server logged it.
// ⚠ NOT gated by the kind of room, unlike the sandbox: a replay of an ordinary
// game must accept the amends in its log. The gate is server/main.ts, which
// refuses an `amend` arriving on any socket (types.ts says why).
//
// QUIET, every one (owner, 2026-10-16, accepting the recommendation): nothing
// triggers on a fix — no draw or hand-entry dispatch, no trash, no 'leftBin',
// no 'died' or 'despawned'. A fix restores the board the rules should have
// produced; it is not an event of the game for cards to answer.

/** Apply an agreed fix. */
function doAmend(e: E, seat: Seat, by: Seat, edit: AmendEdit): void {
  if (e.s.players.length > 2) {
    // spec 27: a table's fix is agreed by every other living player, the last of whom is `by`
    // (server/table-fix.ts)
    e.need(Number.isInteger(seat) && !!e.s.players[seat], 'no such seat');
    e.need(by !== seat && !!e.s.players[by] && !e.s.players[by]!.out, 'a fix is agreed by the other players');
  } else {
    e.need(seat === 0 || seat === 1, 'no such seat');
    e.need(by === other(seat), 'a fix is agreed by the other player');
  }
  // the owner's timing: never while a question is open, for EITHER seat — the
  // answer re-runs a part from a snapshot the fix would not be in. The hidden
  // planning / haste / deploy steps were refused too at first, and the owner
  // lifted that the same day (2026-10-16): a turn with no battle is ALL hidden
  // steps, so an edit had nowhere to go, and a fix is public and agreed by
  // both players anyway. server/rooms.ts shows it to both seats at once.
  e.need(!e.s.decision && !e.s.suspension, 'no fixes while a decision is pending — answer it first');
  const problem = amendProblem(e.s, seat, edit);
  if (problem !== null) e.illegal(problem);
  // the sentence is read off the board BEFORE the change ("it was 9")
  const text = amendText(e.s, seat, edit);
  switch (edit.kind) {
    case 'life':
      // a SET, like the sandbox's, and never to zero (amendProblem): a fix
      // keeps a game going; ending one is a concede
      e.player(edit.target).life = edit.life;
      break;
    case 'drawCards':
      e.quietDraw(edit.target, edit.n);
      break;
    case 'move': {
      const card = edit.card;
      // CR 102.4 / CT-344: a move between the player's own hand, bin and cache
      // keeps the card's owner; the deck (shared) leaves it behind
      const owner = edit.from === 'hand' ? e.takeFromHand(seat, edit.index)?.owner
        : edit.from === 'bin' ? e.takeFromBin(seat, edit.index, 'an agreed fix', { quiet: true })?.owner
        : e.uncache(seat, edit.index)?.owner;
      if (edit.to === 'hand') e.toHand(seat, card, edit.from, { quiet: true, ...(owner !== undefined ? { owner } : {}) });
      else if (edit.to === 'bin') e.toBin(seat, card, 'amend', owner);
      // (from the cache to the cache was refused by amendProblem)
      else if (edit.to === 'cache') e.cacheCard(seat, card, edit.from as 'hand' | 'bin', { quiet: true, ...(owner !== undefined ? { owner } : {}) });
      else if (edit.to === 'deckTop') e.deckOf(seat).unshift(card);
      // CR 408.2: the bottom of a deck is past the mark, as for every card
      // that reaches it
      else e.recycleToBottom(seat, card);
      break;
    }
    case 'unit': {
      const u = e.s.entities[edit.id]!;
      const to = u.controller;   // CR 400.4: zones follow control
      e.quietLeavePlay(u);
      // a token has no card to put anywhere (CR 410.5): it is simply gone
      if (u.token) break;
      // CR 102.4 / CT-344: the card keeps its owner in the controller's hand or bin
      if (edit.to === 'hand') e.toHand(to, u.card, 'play', { unit: u.id, quiet: true, owner: u.owner });
      else if (edit.to === 'bin') e.toBin(to, u.card, 'amend', u.owner);
      else e.recycleToBottom(to, u.card);
      break;
    }
  }
  // spec 27: at a table everyone else still in the game said yes, not `by` alone
  const agreed = e.s.players.length > 2 ? 'everyone at the table' : e.pname(by);
  e.ev('info', `🛠 Agreed fix: ${text} — proposed by ${e.pname(seat)}, agreed by ${agreed}.`,
    { amend: edit.kind, seat, by });
}

/**
 * BL-46 — the same agreed fix, applied to a hidden step's FROZEN board.
 *
 * Inside a hidden simultaneous step each seat is shown the other's half of
 * the board as the step began (server/view.ts `viewFor`, the room's
 * `segSnapshot`). A fix is public — both players agreed to it in the open —
 * so it must show on that frozen half as well, or the opponent would not see
 * an edit they just agreed to until the barrier. This makes the frozen board
 * say what the fix said, and nothing else the step has done.
 *
 * Not `apply`: the frozen board is not the live one (hand indices, the deck
 * top and what is in play may all have moved since the step began), so the
 * edit is carried over by what it MEANT — the card by name, the unit by id
 * if the frozen board has it at all — and whatever the frozen board does not
 * have is only added where it goes. Display-only and deterministic: the room
 * calls it as the action lands and again on every rebuild (restart, undo).
 */
export function amendFrozen(frozen: GameState, action: Extract<Action, { type: 'amend' }>, before: GameState): GameState {
  const e = new E(structuredClone(frozen));
  const { seat, edit } = action;
  switch (edit.kind) {
    case 'life':
      e.player(edit.target).life = edit.life;
      break;
    case 'drawCards':
      e.quietDraw(edit.target, edit.n);
      break;
    case 'move': {
      const p = e.player(seat);
      let owner: Seat | undefined;   // CR 102.4 / CT-344, as in doAmend
      if (edit.from === 'hand') { const i = p.hand.indexOf(edit.card); if (i >= 0) owner = e.takeFromHand(seat, i)?.owner; }
      else if (edit.from === 'bin') { const i = p.bin.lastIndexOf(edit.card); if (i >= 0) owner = e.takeFromBin(seat, i, 'an agreed fix', { quiet: true })?.owner; }
      else { const i = e.cache(seat).findIndex(c => c.card === edit.card); if (i >= 0) owner = e.uncache(seat, i)?.owner; }
      const owned = owner !== undefined ? { owner } : {};
      if (edit.to === 'hand') e.toHand(seat, edit.card, edit.from, { quiet: true, ...owned });
      else if (edit.to === 'bin') e.toBin(seat, edit.card, 'amend', owner);
      else if (edit.to === 'cache') e.cacheCard(seat, edit.card, edit.from as 'hand' | 'bin', { quiet: true, ...owned });
      else if (edit.to === 'deckTop') e.deckOf(seat).unshift(edit.card);
      else e.recycleToBottom(seat, edit.card);
      break;
    }
    case 'unit': {
      const u = e.s.entities[edit.id];
      const known = !!u && u.card === edit.card;
      // the card goes to its controller's zone, read off the LIVE board the
      // fix was applied to (the frozen board may never have seen the unit)
      const to = before.entities[edit.id]?.controller ?? seat;
      if (known) e.quietLeavePlay(u!);
      if (known && u!.token) break;
      const owned = known ? { owner: u!.owner } : {};   // CR 102.4 / CT-344, as in doAmend
      if (edit.to === 'hand') e.toHand(to, edit.card, 'play', { quiet: true, ...owned });
      else if (edit.to === 'bin') e.toBin(to, edit.card, 'amend', known ? u!.owner : undefined);
      else e.recycleToBottom(to, edit.card);
      break;
    }
  }
  return e.s;
}

// ── legalActions ──────────────────────────────────────────────────────

/**
 * Every action returned is legal — UNLESS IT DISTURBS AN OPEN QUESTION OF
 * ANOTHER SEAT. That exception is real, deliberate, and exactly one item long;
 * it is named here because the fuzzer holds this list to its word and would
 * otherwise report it as "legalActions lied" (test/fuzz.ts).
 *
 * CT-47, the exception in full (see 143-replay-divergence): CR D2.1d's disturbance check runs the action
 * against a draft and, if the draft turns out to have moved something the OTHER
 * seat's pending decision will read, throws the whole draft away with
 * `IllegalAction.disturbs === true`. Whether a play suspends — and so whether
 * it disturbs — depends on the card, its targets and the board, and cannot be
 * known before it runs. So this list CANNOT exclude it up front, and the
 * honest thing is to say so rather than to claim a contract the code stopped
 * honouring. (The alternative, speculatively applying every candidate here and
 * filtering, is correct and far too expensive: `legalActions` is called on
 * every render.)
 *
 * Note the shape of the exception: it is "not YET", never "not ever". The
 * server parks such an action and lands it once the question is answered
 * (rooms.ts `deferrableRefusal`); a hotseat caller may simply retry. So a
 * caller may still treat this list as a menu — it just has to know that one
 * dish can come back "in a moment", and it can tell WHICH by the flag rather
 * than by matching on a message.
 *
 * For formation-shaped actions
 * (declareAttack / declareBlocks) the enumeration is representative, not
 * exhaustive — the UI builds formations interactively and the fuzzer has its
 * own generator; apply() validates whatever they produce.
 *
 * A dispatcher: the phase blocks are independent of each other and each
 * lives in its own `legal…Actions` function below. The ORDER actions are
 * pushed inside each is load-bearing — the UI and the fuzzer index into
 * this list — so a split must never reorder a push.
 */
/** The game object (kind 'object', the challenge's Dummy Card) an action would
 * play, cast or attach, or null. Such a card is never played: the dispatcher
 * refuses the action and `legalActions` never offers it. */
export function objectCardOf(state: GameState, a: Action): CardName | null {
  const p = state.players[a.seat];
  if (!p) return null;
  let name: CardName | undefined;
  switch (a.type) {
    case 'playCard': name = p.hand[a.handIndex]; break;
    case 'playCached': name = p.cache?.[a.index]?.card; break;
    case 'playFromBin': name = p.bin[a.binIndex]; break;
    case 'prophesy': case 'augment': case 'graft':
      name = a.from === 'hand' ? p.hand[a.index] : a.from === 'bin' ? p.bin[a.index] : p.cache?.[a.index]?.card;
      break;
    default: return null;
  }
  return name !== undefined && isObjectCard(name) ? name : null;
}

export function legalActions(state: GameState, seat: Seat): Action[] {
  const all = legalActionsAll(state, seat);
  return all.some(a => objectCardOf(state, a)) ? all.filter(a => !objectCardOf(state, a)) : all;
}

function legalActionsAll(state: GameState, seat: Seat): Action[] {
  const e = new E(structuredClone(state));   // E for queries only
  const s = e.s;
  if (s.phase === 'gameover') return [];
  // CR D2.1b: a decision empties your list only while it BLOCKS you. When it is
  // the other seat's question inside a hidden simultaneous segment, fall
  // through to your own options — offering an empty list is what drew the
  // client's "Waiting for X…" bar over a player who was free to keep
  // deploying (playtest #98). The branches below read neither `s.decision` nor
  // `s.suspension` on any path this reaches, which is why falling THROUGH and
  // the server's shadow-clone-with-decision-nulled produce the same list.
  if (s.decision && decisionBlocks(s, seat)) return legalDecisionActions(e, seat);
  if (s.phase === 'planning' && s.hasteDone) return legalHasteActions(e, seat);   // haste step (CR 504)
  if (s.phase === 'planning' && !s.planningDone[seat]) return legalPlanningActions(e, seat);
  if (s.phase === 'battle' && s.intents) return legalIntentActions(e, seat);
  if (s.phase === 'battle' && s.battle) return legalBattleActions(e, seat);
  // simultaneous deployment: EVERY not-yet-done seat gets its options (the
  // playtest bug: this still gated on the derived initiative-first
  // deployPlayer, so the other seat saw nothing playable until the first
  // finished — the engine accepted the plays, but they were never offered)
  if (e.deploying(seat)) return legalDeployActions(e, seat);
  return [];
}

/** a pending decision: only its seat may answer, and only from its options */
function legalDecisionActions(e: E, seat: Seat): Action[] {
  const dec = e.s.decision!;
  const out: Action[] = [];
  if (dec.seat !== seat) return out;
  if (dec.pickOrder) {
    // small sets: every ordering; large sets: a representative pair
    // (like formations, apply() validates ANY permutation the UI builds)
    const n = dec.options.length;
    if (n <= 4) {
      for (const perm of permutations(n)) out.push({ type: 'decide', seat, choice: perm });
    } else {
      const identity = Array.from({ length: n }, (_, i) => i);
      out.push({ type: 'decide', seat, choice: identity });
      out.push({ type: 'decide', seat, choice: [...identity].reverse() });
    }
  } else if (dec.kind === 'number') {
    // CR D7.2a: `choice` IS the value here, and the range can be unbounded — an
    // enumeration is impossible in principle, not merely large. So this offers
    // REPRESENTATIVES and `apply` validates any value the client builds, which
    // is precisely what the `pickOrder` branch above already does for
    // permutations ("apply() validates ANY permutation the UI builds").
    //
    // The list must never be EMPTY: a client reads an empty legal list as "no
    // question here is mine" and paints "waiting for the opponent" over a bar
    // it is the only one who can answer.
    const num = dec.numeric!;
    const above = num.suggest + 1;
    const reps = [num.min, num.suggest, num.max ?? above, above]
      .filter(n => n >= num.min && (num.max === null || n <= num.max));
    for (const n of [...new Set(reps)].sort((a, z) => a - z)) {
      out.push({ type: 'decide', seat, choice: n });
    }
  } else {
    dec.options.forEach((_, i) => out.push({ type: 'decide', seat, choice: i }));
  }
  return out;
}

/** the haste step (CR 504): done, or a haste-timed play from hand / cache */
function legalHasteActions(e: E, seat: Seat): Action[] {
  const out: Action[] = [];
  // E.hasting: in every game but Competitive Constructed exactly "not done yet"
  if (!e.hasting(seat)) return out;
  out.push({ type: 'doneHaste', seat });
  const home = e.homeRegion(seat);
  // CR 702.2d: the hand's plays, then the cache's, through ONE per-source offer —
  // the cache walk used to ask only `timing === 'haste'`, so a haste grant
  // (Dispatch Courier) or a CR 504.7 erase (Writhing Host) that `playAtTiming`
  // would have accepted for a cached card was never offered.
  pushPlays(e, seat, 'hand', 'haste', home, out);
  pushPlays(e, seat, 'cache', 'haste', home, out);
  // CR 504.9: a prophecy banner printing a trailing [Haste] marker may be
  // prophesied HERE as well as at deployment — the marker's whole meaning.
  // Pushed after the plays so no existing index into this list moves.
  pushProphesies(e, seat, out);
  // CR 504.8a (haste sibling), gate 2 of three: a mod applied "as if it was
  // deployment" (Slurpr). Pushed AFTER the plays, so no existing index into
  // this list moves.
  pushHasteMods(e, seat, home, out);
  return out;
}

/** planning: the draft merge / constructed bottoming gates first, then the
 * resource actions and donePlanning */
function legalPlanningActions(e: E, seat: Seat): Action[] {
  const s = e.s;
  const out: Action[] = [];
  const hand = e.player(seat).hand;
  // draft step first: nothing else until this seat commits their merge.
  // Options are representative (like formations): the no-op keep plus every
  // single hand↔pack swap; the UI builds arbitrary merges interactively and
  // apply() validates whatever it sends.
  if (e.draftPending(seat)) {
    const pack = s.packs[seat]!;
    const H = hand.length;
    const noop = Array.from({ length: pack.length }, (_, i) => H + i);
    out.push({ type: 'draftCommit', seat, packIndices: noop });
    for (let h = 0; h < H; h++) {
      for (let p = 0; p < pack.length; p++) {
        out.push({ type: 'draftCommit', seat, packIndices: noop.map((v, j) => (j === p ? h : v)) });
      }
    }
    return out;
  }
  // constructed draw phase: nothing else until the 2 cards go back. Every
  // pair (ordered pairs collapse to one representative; apply() accepts any
  // order) — hands are small, so full enumeration stays tiny.
  if (e.bottomPending(seat)) {
    const required = e.bottomRequired(seat);
    if (required <= 1) {
      out.push({ type: 'bottomCards', seat, handIndices: hand.map((_, i) => i).slice(0, required) });
      return out;
    }
    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        out.push({ type: 'bottomCards', seat, handIndices: [i, j] });
      }
    }
    return out;
  }
  // E.planning: in every game but Competitive Constructed exactly the
  // dispatcher's own test, so nothing returns here; in CC, a seat waiting for
  // the other to bottom, or for the initiative player's resource step, is
  // offered nothing (CR 501.4, 501.4a)
  if (!e.planning(seat)) return out;
  for (let i = 0; i < hand.length; i++) {
    for (const el of s.elements) out.push({ type: 'recycleForResource', seat, handIndex: i, element: el });
    // last, after the elements — appending keeps every element option at
    // the index it has always had
    out.push({ type: 'recycleForResource', seat, handIndex: i, element: 'prismite' });
    out.push({ type: 'recycleForResource', seat, handIndex: i, element: 'shard' });
    // BL-44: then the elements outside a draft's trio — legal, and appended so
    // every option above keeps its index (empty outside a draft: `elements` is all seven)
    for (const el of offElements(s)) out.push({ type: 'recycleForResource', seat, handIndex: i, element: el });
  }
  if (e.player(seat).activationsLeft > 0) {
    e.player(seat).resources.forEach((r, i) => {
      if (r.state === 'dormant') out.push({ type: 'activateResource', seat, index: i });
    });
  }
  e.player(seat).resources.forEach((r, i) => {
    if (r.kind === 'prismite' && r.state !== 'dormant') {
      for (const el of s.elements) out.push({ type: 'exchangePrismite', seat, index: i, element: el });
      // CR 106.8d / CT-237: and a Shard, a non-prismite resource — appended, so
      // every element option keeps the index it has always had
      out.push({ type: 'exchangePrismite', seat, index: i, element: 'shard' });
      // BL-44: then the elements outside a draft's trio, as recycling
      for (const el of offElements(s)) out.push({ type: 'exchangePrismite', seat, index: i, element: el });
    }
  });
  out.push({ type: 'donePlanning', seat });
  return out;
}

/** battle: one of three windows depending on the step and the seat */
function legalBattleActions(e: E, seat: Seat): Action[] {
  const s = e.s;
  const b = s.battle!;
  if (b.step === 'declare' && b.attackers) {
    return b.attackers.includes(seat) && !b.declared!.includes(seat) ? legalFormationActions(e, seat) : [];
  }
  if (b.step === 'declare' && seat === b.attacker) return legalDeclareAttackActions(e, seat);
  if (b.step === 'blocks' && seat === b.defender) return legalDeclareBlocksActions(e, seat);
  if (s.priority === seat) return legalBattlePriorityActions(e, seat);
  return [];
}

/** CR 903.4: representative formations of everything this attacker brought */
function legalFormationActions(e: E, seat: Seat): Action[] {
  const pool = formationPool(e, seat).filter(id => !e.entity(id)!.allured);
  if (!pool.length) return [{ type: 'declareAttack', seat, columns: [] }];
  const out: Action[] = [{ type: 'declareAttack', seat, columns: pool.map(id => [id]) }];
  if (pool.length > 1) out.push({ type: 'declareAttack', seat, columns: [[pool[0]!, pool[1]!], ...pool.slice(2).map(id => [id])] });
  return out;
}

/** CR 905.2: representative intent plans — stay home, everything one way, one unit each way */
function legalIntentActions(e: E, seat: Seat): Action[] {
  const s = e.s;
  if (!s.intents || s.intents[seat] !== null || e.player(seat).out) return [];
  const home = e.homeRegion(seat);
  const units = e.unitsOf(seat, home).filter(u => !u.allured);
  const tokens = Object.values(s.entities).filter(u => u.kind === 'spellToken' && u.controller === seat && u.region === home && !u.absent);
  const L = e.leftOf(seat), Rt = e.rightOf(seat);
  const out: Action[] = [{ type: 'declareIntents', seat, sends: [] }];
  for (const to of L === Rt ? [L] : [L, Rt]) {
    if (!units.length) break;
    out.push({ type: 'declareIntents', seat, sends: [...units, ...tokens].map(u => ({ id: u.id, to })) });
    out.push({ type: 'declareIntents', seat, sends: [{ id: units[0]!.id, to }] });
  }
  if (units.length > 1 && L !== Rt) {
    out.push({ type: 'declareIntents', seat, sends: [{ id: units[0]!.id, to: L }, { id: units[1]!.id, to: Rt }] });
  }
  return out;
}

/** the attacker's declare step: representative formations */
function legalDeclareAttackActions(e: E, seat: Seat): Action[] {
  const b = e.s.battle!;
  const out: Action[] = [];
  const fromRegion = b.round === 1 || b.attackerPool === null ? e.homeRegion(seat) : b.region;
  const mine = e.unitsOf(seat, fromRegion)
    .filter(u => (!b.attackerPool || b.attackerPool.includes(u.id)) && !u.allured);   // CR 604.2e
  const owed = counterattackersOwed(e, seat);
  if (owed && owed.length) {
    // CR 610.4b: a counterattack takes every sent unit — only the SHAPE is open.
    // Representative shapes: all in a line, and (with two or more) the first
    // two stacked in one column.
    // CR 610.3: and every sent spell token rides along with it
    const riders = counterTokensOwed(e, seat) ?? [];
    const withRiders = (columns: EntityId[][]): Action => riders.length
      ? { type: 'declareAttack', seat, columns, spellTokens: riders.slice() }
      : { type: 'declareAttack', seat, columns };
    out.push(withRiders(owed.map(id => [id])));
    if (owed.length > 1) {
      out.push(withRiders([[owed[0]!, owed[1]!], ...owed.slice(2).map(id => [id])]));
    }
    return out;
  }
  out.push({ type: 'declareAttack', seat, columns: [] });
  for (const u of mine) out.push({ type: 'declareAttack', seat, columns: [[u.id]] });
  if (mine.length > 1) out.push({ type: 'declareAttack', seat, columns: mine.map(u => [u.id]) });
  return out;
}

/** the defender's block step: representative block declarations on top of
 * the compulsory (Alluring) core, plus round-1 counterattack sends */
function legalDeclareBlocksActions(e: E, seat: Seat): Action[] {
  const b = e.s.battle!;
  const out: Action[] = [];
  // Alluring makes some of these illegal — filter at the end, from the one
  // predicate the validator uses, so the two can never drift (the fuzzer's
  // "legalActions lied" check is what caught them drifting)
  const legalBlock = (a: Action): boolean => a.type !== 'declareBlocks'
    || !allureViolation(e, seat, a.blocks);
  // CR 606.2f: Alluring duties are compulsory and must ALL be discharged at
  // once, which no single-column declaration can do once there are two
  // Alluring columns and two lured blockers. Every option below is
  // therefore built on top of the compulsory core, and the core alone is
  // always offered — it is legal by construction, so this list is never
  // empty.
  const core = compulsoryBlocks(e, seat);
  const spoken = new Set<EntityId>(Object.values(core).flat());
  const onCore = (blocks: Record<number, EntityId[]>): Record<number, EntityId[]> =>
    ({ ...core, ...blocks });
  out.push({ type: 'declareBlocks', seat, blocks: onCore({}) });
  const mine = e.unitsOf(seat, b.region);
  // Feeble can't block — unless it is also Pure, which ignores its own
  // other attributes (CR 802.12b)
  // a unit the compulsory core already spent is not free to be offered again
  const blockers = mine.filter(u =>
    !spoken.has(u.id) && (!e.ownAttrs(u).has('Feeble') || e.pure([u.id])));
  // CR 802.14: a lone Sneaky attacker cannot be blocked at all — CR 802.14e: except by
  // a Pure blocker, which is blind to Sneaky like every other attribute
  const atkUnits = b.columns.flat().filter(id => e.entity(id));
  const sneakyAlone = atkUnits.length === 1 && e.colAttrs(atkUnits).has('Sneaky');
  // Every pair below asks about the same units, so each is read once: on a big
  // board this enumeration was the longest single stall on the server
  const pureBlocker = new Map(blockers.map(u => [u.id, e.pure([u.id])]));
  const flying = new Map(blockers.map(u => [u.id, e.colAttrs([u.id]).has('Flying')]));
  b.columns.forEach((atkCol, ci) => {
    const live = atkCol.filter(id => e.entity(id));
    const rawAttrs = e.colAttrs(live);
    const pureAttacker = e.pure(live);
    const noAttrs = new Set<string>();
    // this exchange's attrs depend on WHO blocks, so they are resolved per
    // candidate column rather than once for the attacker
    const attrsWith = (ids: EntityId[]) =>
      pureAttacker || ids.some(id => pureBlocker.get(id)) ? noAttrs : rawAttrs;
    for (const u of blockers) {
      const atkAttrs = attrsWith([u.id]);
      if (sneakyAlone && atkAttrs.has('Sneaky')) continue;
      if (atkAttrs.has('Flying') && !flying.get(u.id)) continue;
      if (atkAttrs.has('Evasive')) continue;   // needs 2; single-blocker option invalid
      out.push({ type: 'declareBlocks', seat, blocks: onCore({ [ci]: [u.id] }) });
    }
    for (let i = 0; i < blockers.length; i++) {
      for (let j = i + 1; j < blockers.length; j++) {
        const pair = [blockers[i]!.id, blockers[j]!.id];
        const atkAttrs = attrsWith(pair);
        if (atkAttrs.has('Flying') && !pair.some(id => flying.get(id))) continue;   // the column's attrs are the union
        if (sneakyAlone && atkAttrs.has('Sneaky')) continue;
        out.push({ type: 'declareBlocks', seat, blocks: onCore({ [ci]: pair } ) });
      }
    }
  });
  // send options (round 1 only — no counter-counterattacks):
  // each single non-blocking unit, representative
  if (b.round === 1 && !b.attackers) {   // CR 903.2: no counterattack in free-for-all
    // CR 610.3: the tokens standing where the counterattack leaves from. A
    // token rides only WITH a unit ("they always need a unit to take them
    // with them"), so the rider is offered on top of each unit send rather
    // than on its own — which is also what makes every one of these legal
    // by construction, the way the fuzzer's "legalActions lied" check
    // insists.
    const riders = e.tokensOf(seat, b.region).map(t => t.id);
    for (const u of mine) {
      if (spoken.has(u.id)) continue;   // it is already blocking, compulsorily
      // CR 604.2e: a lured unit cannot counterattack — and sending anyone ELSE
      // away cannot change who is "able", so the core is reused verbatim
      if (u.allured) continue;
      out.push({ type: 'declareBlocks', seat, blocks: onCore({}), send: [u.id] });
      // playtest report #67, game GETD: the counterattack went out and
      // three Poison 1s stayed behind, because nothing — not the engine's
      // own enumeration, not the client — ever said they could come. One
      // representative rider per unit; the builder composes any subset and
      // apply() validates it, exactly as it does for a formation.
      if (riders.length) {
        out.push({
          type: 'declareBlocks', seat, blocks: onCore({}),
          send: [u.id], spellTokens: riders.slice(),
        });
      }
    }
  }
  return out.filter(legalBlock);
}

/** a battle priority window: pass, battle-timed plays, ambush, discardMe,
 * augments, cached / bin plays, spell tokens, activated abilities */
function legalBattlePriorityActions(e: E, seat: Seat): Action[] {
  const b = e.s.battle!;
  const out: Action[] = [];
  out.push({ type: 'passPriority', seat });
  pushPlays(e, seat, 'hand', 'battle', b.region, out);
  // CR 723.5: the battle AUGMENT window, hand, bin and (CR 723.2a) cache. It used to be
  // a `c.virus && from === 'hand'` clause inside the hand walk above; there
  // was no bin leg at all, which is why Rook's whole text was unreachable
  // even though bin-augmenting is fully plumbed for deployment.
  pushBattleAugments(e, seat, b.region, out);
  // CR 403.3b: the cache's plays — every mode the hand has, Ambush included —
  // where the old cache-only walk stood, so no existing index moves.
  pushPlays(e, seat, 'cache', 'battle', b.region, out);
  pushBinPlays(e, seat, b.region, out);   // CR 405.9
  for (const t of e.tokensOf(seat, b.region)) {
    // CR 702.7a: a token cast is a play and is priced; an unaffordable one is not offered
    if (canPaySpellToken(e, seat, t, b.region)) out.push({ type: 'castSpellToken', seat, entityId: t.id });
  }
  pushActivatedOptions(e, seat, b.region, out);
  return out;
}

/** the deployment phase (simultaneous — see the dispatcher's note) */
function legalDeployActions(e: E, seat: Seat): Action[] {
  const out: Action[] = [];
  const region = e.homeRegion(seat);
  out.push({ type: 'doneDeploying', seat });
  pushPlays(e, seat, 'hand', 'deploy', region, out);
  pushProphesies(e, seat, out);
  // CR 403.3d, 801.9e: releasing a permitted cached card at deployment timing — CR 403.3b:
  // through the same per-source offer as the hand
  pushPlays(e, seat, 'cache', 'deploy', region, out);
  // CR 507.2: mods may come from the cache as well as hand and bin
  pushMods(e, seat, region, out);
  pushDeployBinPlays(e, seat, region, out);   // CR 707.10 (CT-255)
  for (const t of e.tokensOf(seat, region)) {
    if (timingAllowsDeploy(getCard(t.card)) && canPaySpellToken(e, seat, t, region)) {   // CR 702.7a
      out.push({ type: 'castSpellToken', seat, entityId: t.id });
    }
  }
  pushActivatedOptions(e, seat, region, out);
  return out;
}

type PlayWindow = 'deploy' | 'battle' | 'haste';

/**
 * CR 403.3b: every play `seat` may make right now out of `from` ('hand' or
 * 'cache'), in `window`. The hand and the cache go through the SAME
 * `pushSourcePlays`; the two calls are separate only so each window keeps
 * its push ORDER (the UI and the fuzzer index into this list).
 */
function pushPlays(e: E, seat: Seat, from: 'hand' | 'cache', window: PlayWindow, region: number, out: Action[]): void {
  for (const src of handLikeSources(e, seat, from)) pushSourcePlays(e, seat, src, window, region, out);
}

/**
 * CR 403.3b: THE PER-SOURCE PLAY OFFER — every mode a card offers out of one
 * hand-like source, in one window. Before the cache gained every hand mode, the hand had a walk per window
 * and the cache had `pushCachedPlays`, which knew one mode (the plain release
 * at printed timing); every other mode was a hand-only clause, which is how
 * the cache kept losing modes (report #195 and the four before it).
 *
 * Mirrors `doPlayFrom` gate for gate — the fuzzer's "legalActions lied" check
 * holds the two to one answer:
 *  - permission and price: `src.price` (`sourcePrice`, CR 403.3a, 403.3c). A glimpse pays
 *    mana ignoring affinity, a fulfilled prophecy is free, the hand pays all.
 *  - timing: the card's PRINTED timing on both routes (CR 403.3d — a cached
 *    unit still needs deployment), widened in the haste step by a CR 702.2d grant
 *    or a CR 504.7 erase, asked with the real `from`.
 *  - CR 402.6 `noPlayFromHand` refuses the hand only; "Discard me" is hand-only.
 *  - `castable` with the real `from`: a hand card reserves itself against its
 *    own [Discard a card] cost, a cached one does not.
 */
function pushSourcePlays(e: E, seat: Seat, src: Source & { from: 'hand' | 'cache' }, window: PlayWindow,
  region: number, out: Action[]): void {
  const c = getCard(src.name);
  const hand = src.from === 'hand';
  const act = (extra: { mode?: 'ambush' | 'discardMe'; eraseGrant?: true } = {}): Action => hand
    ? { type: 'playCard', seat, handIndex: src.index, ...extra }
    : { type: 'playCached', seat, index: src.index, ...(extra as { mode?: 'ambush'; eraseGrant?: true }) };
  const playable = (!hand || !c.noPlayFromHand)                    // CR 402.6
    && sourceAffordable(e, seat, src.name, src.price)
    // CR 702.6c: a free release casts an X spell at X = 0 — the same fixedX doPlayFrom passes
    && castable(e, c, region, seat, src.from, src.price.free && c.mana === 'X' ? 0 : undefined);
  if (window === 'haste') {
    // CR 803.2b, gate 2 of three: the printed [Haste] timing OR a live grant. The
    // client's play affordance is built from this list, and a refusal the UI
    // still offers as a legal click is its own playtest report — so this must
    // route through the same `E.mayPlayAtHaste` that `playAtTiming` enforces.
    const timed = c.timing === 'haste'
      || e.mayPlayAtHaste({ seat, card: c, from: src.from, region });
    if (timed && playable) {
      out.push(act());
    } else if (playable
      // CR 504.7, gate 2 of three for the BIN grantor (Writhing Host), routed
      // through the same E.binHasteGrantorIndex that doPlayFrom enforces —
      // the fuzzer's "legalActions lied" check exists for this class of
      // split. Offered only when no free route exists: a CR 504.7a allowance
      // costs nothing, so erasing a grantor is never the default — but once
      // the free plays are spent, the erase-funded one appears.
      && e.binHasteGrantorIndex({ seat, card: c, from: src.from, region }) >= 0) {
      out.push(act({ eraseGrant: true }));
    }
    return;
  }
  if (window === 'deploy') {
    if (timingAllowsDeploy(c) && playable) out.push(act());
    // CR 207.8: the "Discard me" mode (Dropslime) — a deployment action unless
    // its own cost line carries a {Battle} marker. Hand-only (CR 403.4).
    if (hand && c.discardMe && (c.discardMe.timing ?? c.timing) !== 'battle' && canPayDiscardMe(e, seat, c)) {
      out.push(act({ mode: 'discardMe' }));
    }
    return;
  }
  // battle
  if (c.timing === 'battle' && playable) out.push(act());
  if (c.ambush && ambushAffordable(e, seat, c, src.price, region)  // as above
    && e.targetCandidates(specForSlot(ambushEffect(c.name).targets!, 0),
      region, undefined, seat).length > 0) {
    out.push(act({ mode: 'ambush' }));
  }
  // CR 207.8: a "Discard me" line whose own marker makes it battle timing (Nothyr)
  // CR 111.12a: discarding is not playing — every "Discard me" line works at
  // instant speed, whatever the card's own timing says. Hand-only (CR 403.4).
  if (hand && c.discardMe && canPayDiscardMe(e, seat, c)) {
    out.push(act({ mode: 'discardMe' }));
  }
}

/**
 * CR 707.10 (CT-255): every bin play a standing DEPLOYMENT permission offers
 * `seat` (The Bonesculptor, Gridxlan). Routed through the same `E.mayPlayFromBinAtDeploy`
 * `doPlayFromBin` enforces, with the same payment and `castable` gates — the
 * fuzzer's "legalActions lied" check holds the two to one answer.
 */
function pushDeployBinPlays(e: E, seat: Seat, region: number, out: Action[]): void {
  e.player(seat).bin.forEach((name, i) => {
    const c = getCard(name);
    if (c.playsFromBin) return;   // its own permission, at its own printed timing (CR 405.9)
    if (!e.mayPlayFromBinAtDeploy({ seat, card: c, from: 'bin', region })) return;
    if (!e.canPayCard(seat, name)) return;
    if (!castable(e, c, region, seat, 'bin')) return;
    out.push({ type: 'playFromBin', seat, binIndex: i });
  });
}

/**
 * CR 405.9: every legal bin play for `seat` right now. Shaped on the cache play offer (`pushSourcePlays`),
 * and routed through the SAME `E.mayPlaySpellsFromBin` predicate `doPlayFromBin`
 * enforces — the fuzzer asserts legalActions never offers what apply refuses,
 * and this class of split has already been caught once.
 */
function pushBinPlays(e: E, seat: Seat, region: number, out: Action[]): void {
  const grant = e.mayPlaySpellsFromBin(seat, region);   // CR 405.9, battle-scoped
  e.player(seat).bin.forEach((name, i) => {
    const c = getCard(name);
    // The blanket grant reaches SPELLS (CR 405.9); the single-card grant names
    // ONE card and runs until regroup (Spell Excavation); `playsFromBin` is the card's OWN
    // printed line ("…and played from your bin" — Trench Stalker) and needs
    // no grant. Same action, same doPlayFromBin gate — routed through the
    // SAME two predicates apply enforces, because a permission with two
    // implementations is how the fuzzer's "legalActions lied" check gets
    // tripped.
    if (!(((grant || e.mayPlayCardFromBin(seat, region, name)) && binPlayable(c))
      || c.playsFromBin)) return;
    // CR 702.2a: printed timing applies, so the battle window offers {Battle}
    // cards only (see doPlayFromBin's note).
    if (c.timing !== 'battle') return;
    if (!e.canPayCard(seat, name)) return;
    if (!castable(e, c, region, seat, 'bin')) return;
    out.push({ type: 'playFromBin', seat, binIndex: i });
  });
}

/**
 * CR 720.2b: every legal battle-window AUGMENT for `seat` — hand, bin and cache.
 *
 * Routes through `battleAugmentAllowed`, the SAME predicate `doAugment`
 * enforces — the fuzzer checks that `legalActions` never offers something
 * `apply` refuses, and a permission with two implementations is precisely how
 * that check gets tripped. The walk is `sources` (CR 403.3c), so a cache entry is
 * reached only under a live permission and priced by `sourcePrice` +
 * `modAffordable` — mana ignoring affinity for a glimpse, free for a
 * fulfilled prophecy — exactly as `doAugment` charges it.
 *
 * ⚠ WHAT THIS DOCSTRING USED TO SAY: "The cache is deliberately not walked:
 * no card grants a battle-window permission out of it." That forgot the BASE
 * case. A printed {Virus} in a live cache plays like one in hand, and the
 * walk's missing cache leg is report #195 (game KEMX): a glimpsed Möbius's
 * Corruption could not be augmented in battle. Rook's grant still names its
 * own zones ("hand and bin") and still refuses the cache in the card.
 *
 * The cache is walked LAST, so every hand and bin offer keeps its index.
 */
function pushBattleAugments(e: E, seat: Seat, region: number, out: Action[]): void {
  const hosts = battleVirusHosts(e, region);
  for (const src of sources(e, seat, ['hand', 'bin', 'cache'])) {
    if (!isAugment(src.name)) continue;
    const c = getCard(src.name);
    if (!battleAugmentAllowed(e, seat, c, src.from, region)) continue;
    if (!modAffordable(e, seat, src.name, src.price)) continue;
    // the units in the battle, then (CR 723.4) the spells on its stack — either
    // player's — narrowed by CR 110.12 exactly as doAugment narrows them
    for (const host of hosts) {
      if ('unit' in host) out.push({ type: 'augment', seat, from: src.from, index: src.index, hostId: host.unit });
      else if ('stack' in host) out.push({ type: 'augment', seat, from: src.from, index: src.index, hostStack: host.stack });
    }
  }
}

/**
 * CR 507.2: every mod `seat` may apply into `region` right now — augments and
 * grafts, out of hand, bin and cache.
 *
 * ONE walk, shared by the deployment offer and (through `gate`) by the CR 504.8a
 * haste-step offer, because "as if it was deployment" is exactly a claim that
 * the two lists are the same list. Extracted rather than copied for the reason
 * `battleAugmentAllowed` is one predicate: the fuzzer checks that legalActions
 * never offers what apply refuses, and a second copy of a mod-offer walk is
 * how that check gets tripped. The push ORDER is unchanged from the
 * deployment-only version — the UI and the fuzzer index into this list.
 *
 * `gate` is the per-card permission question. Deployment asks nothing (a mod
 * is a deployment action by default); the haste step asks the Slurpr grant (CR 504.8a)
 * about each card, since the grant is per-card by construction ("other mods").
 */
function pushMods(e: E, seat: Seat, region: number, out: Action[],
  gate: (c: CardDef, from: ModZone, kind: 'augment' | 'graft') => boolean = () => true): void {
  // CR 720.5a, 720.4b: THE SAME two predicates `doAugment`/`doGraft` enforce, in the
  // same order — permission, then price. `sourcePrice` (inside `sources`, the
  // CR 403.3a seam) is where a cache entry with no live permission is refused, so
  // it is refused in the offer too and the fuzzer's "legalActions lied" check
  // has one answer to compare.
  for (const { from, index: i, name, price } of sources(e, seat, ['hand', 'bin', 'cache'])) {
    if (!getCard(name) || !modAffordable(e, seat, name, price)) continue;
    const c = getCard(name);
    if (isAugment(name) && gate(c, from, 'augment')) {
      for (const host of e.unitsOf(seat, region)) out.push({ type: 'augment', seat, from, index: i, hostId: host.id });
      // CR 721.4a: and the spell tokens standing in the same region. This is the
      // line whose absence made the ruling invisible — the stack-Virus ruling shipped the
      // stack half and `legalActions` never offered it either, which is
      // precisely how it stayed unreachable for a whole round.
      for (const host of e.tokensOf(seat, region)) {
        out.push({ type: 'augment', seat, from, index: i, hostId: host.id });
      }
    }
    if (isGraftable(name) && gate(c, from, 'graft')) {
      for (const host of e.unitsOf(seat, region)) {
        if (graftCauseIndex(e.faceName(host)) < 0) continue;   // CR 710.1: the face, not the printed card
        for (let p = 0; p <= host.mods.length; p++) {
          out.push({ type: 'graft', seat, from, index: i, hostId: host.id, position: p });
        }
      }
    }
  }
}

/**
 * CR 504.8a (haste sibling), offer gate 2 of the three: every mod `seat` may apply
 * during the haste step. Shaped on `pushBattleAugments` and routed through
 * the SAME `hasteModAllowed` predicate `doAugment` and `doGraft` enforce.
 *
 * Hand, bin AND cache, for both kinds, because "as if it was deployment"
 * grants whatever deployment grants and deployment walks all three (CR 507.2).
 * Unlike Rook — which prints "from hand and bin" and so refuses the cache in
 * the CARD — Slurpr names no zone list at all.
 */
function pushHasteMods(e: E, seat: Seat, region: number, out: Action[]): void {
  pushMods(e, seat, region, out,
    (c, from, kind) => hasteModAllowed(e, seat, c, from, kind));
}

/**
 * CR 803.7b, gate 1 of two: every card `seat` may prophesy right now.
 *
 * The banner cost is plain mana — no affinity pips — so this checks openMana
 * rather than canPayCard. 'bin' only for a card that says it may be (Angel of
 * Anguish). The WINDOW is `E.mayProphesy`, the same predicate `doProphesy`
 * enforces: deployment, plus the haste step for a banner printing a trailing
 * [Haste] marker.
 */
function pushProphesies(e: E, seat: Seat, out: Action[]): void {
  for (const from of ['hand', 'bin'] as const) {
    e.player(seat)[from].forEach((name, i) => {
      const c = getCard(name);
      if (!c.prophecy) return;
      if (from === 'bin' && !c.prophesyFromBin) return;
      if (!canPayProphecy(e, seat, c.prophecy)) return;   // CR 803.7d: pips too
      if (!e.mayProphesy(seat, c)) return;
      out.push({ type: 'prophesy', seat, from, index: i });
    });
  }
  // CR 801.9h: a glimpsed card is in your hand for this purpose too
  e.cache(seat).forEach((cc, i) => {
    const c = getCard(cc.card);
    if (!c.prophecy) return;
    if (e.cachePermission(seat, i) !== 'glimpse') return;
    if (!canPayProphecy(e, seat, c.prophecy)) return;
    if (!e.mayProphesy(seat, c)) return;
    out.push({ type: 'prophesy', seat, from: 'cache', index: i });
  });
}

function pushActivatedOptions(e: E, seat: Seat, region: number, out: Action[]): void {
  const battle = e.s.phase === 'battle';
  for (const u of e.unitsOf(seat, region)) {
    const strips = e.strippersOf(u, 'abilities');              // CR 712.2
    const offer = (list: ReturnType<typeof getCard>['abilities'], prefix: 'ability' | 'augment',
      budgetCard: CardName, via?: ActivateVia) => {
      (list ?? []).forEach((ab, i) => {
        if (ab.type !== 'activated') return;
        // CR 705.2, 111.6: a per-ability {Battle}/{Deployment} marker, and the full
        // activation cost (life, discard, sacrifice-another, debt) as a gate
        if (ab.timing !== undefined && ab.timing !== (battle ? 'battle' : 'deploy')) return;
        if (!canPayAbilityCost(e, seat, ab.cost, u, region, budgetCard)) return;
        // CR 109.9k: a mod's [Augment] use is kept on the mod (E.composeParts)
        const holder = (viaMod(via) !== undefined ? e.entity(viaMod(via)!) : undefined) ?? u;
        if (ab.bounded && (holder.budgets[nthUseKey(`${prefix}:${budgetCard}#${i}`, viaCopy(via))] ?? 0) > 0) return;
        if (strips.length && E.strippedBy(viaStamp(e, via), strips)) return;      // CR 712.2
        if (e.abilityIsSuppressed(u, ab, viaStamp(e, via))) return;                 // CR 712.4
        if (abilityUnusable(e, seat, ab, u, region, budgetCard, viaCarrier(e, u, via))) return;   // CR 705.3a
        out.push({ type: 'activateAbility', seat, entityId: u.id, abilityIndex: i, ...(via ? { via } : {}) });
      });
    };
    // CR 710.1: the activated text comes off the FACES the unit is
    // wearing, not off `u.card`. `facesWith` puts the IDENTITY face first (the
    // copied card for Apex Prime / Borrower of Forms, the unit's own card
    // otherwise) and then whatever is being projected onto it right now
    // (Ancient One's adjacent allies, and the cards augmented onto them).
    //
    // The identity face keeps the two `via` shapes it has always had —
    // undefined and 'augment' — so a pre-copy-layer action log replays unchanged;
    // every other face is addressed by `{ face }`. `activationSource` resolves
    // the same list from the same call, and the two MUST agree action for
    // action: the fuzzer's "legalActions lied" invariant is the guard, and
    // this class of split has already been caught here once.
    //
    // CR 109.9k, 710.2d, 710.7 / CT-342: and ONE ACTIVATION PER SOURCE, each with
    // its own [once] — two Jollyglop neighbours of an Ancient One are two
    // (the owner, 2026-10-22: "each neighbour's copy of the ability is
    // separate, the same as two mods each having their own use"), and so are
    // two augments a copy copied. E.activatedBoxes numbers them: box 0 keeps the
    // address it always had (`{ face }` / `{ face, text: 'augment' }`, which
    // for a copy's copied mod is the mod's card name), box k adds `copy: k`.
    for (const b of e.activatedBoxes(u)) {
      const def = getCard(b.card);
      const list = b.text === 'ability' ? def.abilities : def.augmentText;
      const via: ActivateVia | undefined = b.own
        ? (b.text === 'ability' ? undefined : 'augment')
        : b.text === 'ability'
          ? (b.nth ? { face: b.card, copy: b.nth } : { face: b.card })
          : (b.nth ? { face: b.card, text: 'augment', copy: b.nth } : { face: b.card, text: 'augment' });
      // a card's own [Augment] text is active when played normally (Manual Q&A)
      offer(list, b.text, b.card, via);
    }
    // activated abilities donated by augment mods (controller of the unit controls its mods)
    for (const modId of u.mods) {
      const mod = e.entity(modId);
      if (mod && mod.appliedAs === 'augment') {
        offer(getCard(mod.card).augmentText, 'augment', mod.card, { mod: modId });
      }
    }
  }
}

function permutations(n: number): number[][] {
  if (n > 5) throw new Error('permutations() is for small sets — callers cap n');
  const out: number[][] = [];
  const rec = (acc: number[], rest: number[]) => {
    if (!rest.length) { out.push(acc); return; }
    for (let i = 0; i < rest.length; i++) rec([...acc, rest[i]!], rest.filter((_, j) => j !== i));
  };
  rec([], Array.from({ length: n }, (_, i) => i));
  return out;
}
