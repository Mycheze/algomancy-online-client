/* Per-seat redaction (docs/04 §6 viewFor, docs/03 hidden information).
 *
 * The engine state is fully authoritative and contains hidden information:
 * both hands, the shared deck order, and each player's face-down (dormant)
 * resource elements. Never send the raw state to a client — the client is
 * untrusted by construction. viewFor(state, seat) returns the slice `seat` is
 * allowed to see; redactEvent blurs log lines that would leak the same.
 *
 * What is hidden from a seat (everything else is public):
 *  - the OPPONENT's hand contents        -> count only (card backs)
 *  - the shared deck contents & order    -> count only (deck order is derivable
 *                                           from the seed, so we also drop it)
 *  - the OPPONENT's DORMANT resources     -> element hidden (they are face-down)
 *  - the seed / rngState                 -> dropped (deck order derivation)
 *  - a decision (+ its options/suspension) that belongs to the other seat.
 *    CR D6.4: the FACT that a seat owes an answer is public even so, and rides as
 *    `pendingAsk` — the asking seat plus, at most, an entity id the receiving
 *    seat already holds. Never the question. See `PendingAsk`.
 *  - CR 703.7: the OPPONENT's STACK ITEMS, inside a hidden simultaneous segment
 *    only (see viewFor). Outside one — i.e. in battle — the stack is public.
 *
 * Public (sent as-is): bins, life, in-play entities (units/tokens/mods),
 * formations/battle, the battle stack, phase/turn, and each seat's own
 * everything.
 */
import { packCycle } from '../engine/src/engine.ts';
import type { Action, EarlierPick, EngineEvent, EntityId, GameState, Seat, StateFrame } from '../engine/src/types.ts';
import { decisionBlocks, hiddenSegment, legalActions } from '../engine/src/apply.ts';
import type { PlaybackFrame } from '../shared/protocol.ts';

/** Placeholder card name for a hidden card (opponent hand / deck). The client
 * renders any card by this exact name as a face-down back. */
export const HIDDEN_CARD = '__HIDDEN__';

/** The opposing seat. Shared: main.ts and rooms.ts flip seats constantly. */
export const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

/** Draft-mode pack metadata for the pack `seat` is currently looking at
 * (additive; present in the view only while the draft step is open, i.e.
 * draftDone !== null — after the packs pass, packs[seat] is next turn's pack
 * and describing it would mislead). */
export interface PackInfo {
  /** 1-based deal serial of this physical pack (which dealt pack this is) */
  packNumber: number;
  /** cards dealt into it (10, unless the deck ran short) */
  originalSize: number;
  /** cards in it right now (the commit invariant conserves size, so this
   * normally equals originalSize — kept for the UI and for future rules) */
  remaining: number;
  /** hand↔pack merges already committed on this pack since it was dealt —
   * how picked-over it is (your own commit counts once you've made it) */
  picksMade: number;
  /** looks this pack gets in total before it is recycled (N+1 — 3 in 1v1) */
  picksTotal: number;
  /** what becomes of this pack after your current commit — see
   * engine.ts packCycle, which is the single source of this schedule.
   * 'recycled' is the one the UI used to get wrong: on the cycle's final
   * look the leftovers go to the bottom of the deck, NOT to your opponent. */
  after: 'returns' | 'others' | 'recycled';
}

/**
 * CR D6.4 — THAT A SEAT OWES AN ANSWER IS PUBLIC; WHAT IS BEING CHOSEN IS NOT.
 *
 * Playtest report #117: *"opponent's should see the same effect like thing on
 * the stack that's lightly flashing to indicate when an opponent is choosing
 * targets for a trigger (like here with the Alluring trigger). Show me that
 * Rashi is choosing that."*
 *
 * Measured against the report's own example — a real {Alluring} on-attack
 * trigger — the other seat's view at that instant held `decision: null`,
 * `stack: []`, `resolving: null` and an empty legal list. The {Alluring} target
 * is chosen while the trigger is being PUT ON the stack, so there is nothing on
 * the stack to flash on either screen, and the decision is nulled below before
 * it reaches anyone. The client could say "waiting" and nothing more, because
 * nothing more ever arrived.
 *
 * ⚠ THIS IS DELIBERATELY THE SMALLEST POSSIBLE THING. Two fields, and the
 * second one is an ENTITY ID THE SEAT ALREADY HOLDS — the client reads the name
 * off its own `entities` map. No prompt, no options, no candidate targets, no
 * decision kind, not even the card name as a string: a stub that narrows what
 * the opponent is about to pick is worse than no stub at all, and the cheapest
 * way to be sure of that is for the stub to carry no value the receiving seat
 * did not already have. `server/e2e/test-pending-ask.ts` asserts exactly that, by
 * walking the stub's leaves against the rest of the same seat's view rather
 * than against a list of fields somebody remembered to check.
 */
export interface PendingAsk {
  /** the seat that owes an answer */
  seat: Seat;
  /**
   * The entity whose ability raised the question — present only when it is
   * ALREADY in this seat's redacted view.
   *
   * `StackItem.sourceId` is set for `triggered` and `activated` items and for
   * nothing else, which is the natural half of the gate: a spell being cast out
   * of a hand has no source entity, so a card nobody can see can never be named
   * here. The other half is the lookup against `v.entities` — the map as this
   * seat actually receives it — so "already public" is measured against the
   * redaction rather than argued about.
   */
  source?: EntityId;
}

/**
 * CR 102.3b — the choices already made in the effect that is asking now, for
 * the seat that is NOT being asked (the asked seat has them on its own
 * `decision.earlier`). The owner, 2026-11-01: "So the INT player picks their
 * thing and, if it's open information, it should be highlighted and clear what
 * they've chosen, then NIT picks their thing."
 *
 * The engine decides what is open (`EarlierPick`): a hidden pick is stored as
 * `{ seat, open: false }` and nothing more. `publicPicks` reduces every hidden
 * entry to exactly that again on the way out, so a pick the engine ever filled
 * in by mistake still cannot reach the wire.
 */
export type SeatView = GameState & { packInfo?: PackInfo; pendingAsk?: PendingAsk; earlierPicks?: EarlierPick[] };

function publicPicks(picks: EarlierPick[] | undefined): EarlierPick[] | null {
  if (!picks?.length) return null;
  return picks.map(p => (p.open && p.option ? p : { seat: p.seat, open: false }));
}

/**
 * The stub, or null when there is nothing publishable.
 *
 * `frozenOpp` gates the whole thing, and it is the SAME gate the deployment-stack redaction (CR 703.7) uses for the
 * stack a few lines up — for the same reason and with no second opinion about
 * it. Inside a hidden simultaneous segment the opponent's half of the world is
 * served from the segment-start snapshot; "they are being asked something about
 * their Blightmound" is a live readout of activity behind that freeze, which is
 * the one thing the freeze exists to prevent. Outside a segment the stack is
 * public and so is this.
 */
function pendingAskFor(v: SeatView, seat: Seat, frozenOpp?: GameState | null): PendingAsk | null {
  const asker = v.decision?.seat;
  if (asker === undefined || asker === seat || frozenOpp) return null;
  const ask: PendingAsk = { seat: asker };
  const susp = v.suspension;
  const source = susp?.type === 'cast' || susp?.type === 'resolve' || susp?.type === 'subject'
    ? susp.item.sourceId
    : susp?.type === 'payTrigger' ? susp.trigger.sourceId : undefined;
  // the lookup IS the "already public" test: `v.entities` here is the map this
  // seat receives, after every redaction above has run on it
  if (source !== undefined && v.entities[source]) ask.source = source;
  return ask;
}

/** The redacted GameState that `seat` is allowed to receive.
 *
 * `frozenOpp`: inside a HIDDEN SIMULTANEOUS SEGMENT (the resource step, the
 * haste step, deployment — see rooms.ts segmentKey), each seat's view of the
 * opponent is served from the segment-start snapshot, so the opponent's live
 * moves stay invisible until both players are done and main.ts flushes the
 * held events as the reveal. The caller passes null outside a segment, which
 * is the ONLY gate: testing the phase here as well would silently disable the
 * planning freeze. */
/**
 * BL-29 — THE SPECTATOR VIEW, and it is deliberately not a redaction at all.
 *
 * The entry's one blocking question was whether a spectator sees the game
 * seat-by-seat with each side's hidden information still hidden — which is
 * what `viewFor` below already produces — or an omniscient broadcast showing
 * both hands. The owner, 2026-09-01: *"Just omniscient and live is fine for
 * now."*
 *
 * ⚠ SO THIS BYPASSES `viewFor`, WHICH THE ENTRY'S OWN NOTE WARNS AGAINST:
 * *"Do NOT build a spectator view that bypasses viewFor() — that is how a
 * redaction hole gets in through a door the leak tests do not watch."* The
 * warning is right and the exception is the owner's, so the mitigation is that
 * this is the ONLY such door and it is nailed shut on the other side: a
 * watcher is not in `conns`, so it has no seat, so nothing it sends can be an
 * action — and `server/e2e/test-spectate.ts` drives exactly that. The danger a
 * redaction bypass normally carries is a PLAYER receiving it; the guard is
 * that a socket is a watcher or a seat and can never be both.
 *
 * "for now" is the owner's own hedge and belongs in the code: a delayed or
 * seat-redacted broadcast is a change to THIS function and nothing else.
 */
export function spectatorView(state: GameState): SeatView {
  const v = structuredClone(state) as SeatView;
  // omniscient about the present, never the future: the seed and RNG state
  // would predict every shuffle to come, and the board needs neither
  v.seed = 0;
  v.rngState = 0;
  return v;
}

/**
 * `oppHidden` (CT-334): how many of the OTHER seat's actions the open hidden
 * step holds from `seat` — rooms.ts `hiddenActionsFrom`. Read only with a
 * frozen board, and taken off `actionCount`, which otherwise ticked once for
 * every hidden play the opponent made: a client reading the wire could count
 * them. Your own actions still move it (the client's send latch and pick
 * chains wait on exactly that), and the reveal moves it the rest of the way.
 */
export function viewFor(state: GameState, seat: Seat, frozenOpp?: GameState | null, oppHidden = 0): SeatView {
  const v = structuredClone(state) as SeatView;

  if (frozenOpp) {
    // CT-334: the count as if the opponent had not moved since the step opened
    v.actionCount = Math.max(0, state.actionCount - Math.max(0, oppHidden));
    let oppAddedAll = 0;
    // every other seat is frozen as the segment began (in 1v1, the one opponent)
    for (const o of state.players.map(p => p.seat).filter(x => x !== seat)) {
    // a name is cosmetic and never hidden — and renameSeat() writes it
    // OUTSIDE the action log, so the snapshot (turn 1's is taken at room
    // creation, before anyone has typed one) can hold a stale placeholder.
    // The live name wins over the frozen slot.
    const liveName = v.players[o]!.name;
    const liveOppHand = v.players[o]!.hand.length;
    // the opponent's half of the world, exactly as the segment began
    v.players[o] = structuredClone(frozenOpp.players[o]!);
    v.players[o]!.name = liveName;
    for (const key of Object.keys(v.entities)) {
      if (v.entities[Number(key)]!.controller === o) delete v.entities[Number(key)];
    }
    for (const [key, en] of Object.entries(frozenOpp.entities)) {
      if (en.controller === o) v.entities[Number(key)] = structuredClone(en);
    }
    // THE RECYCLE PILE is the back door out of the freeze: a recycle puts the
    // card past the mark, so a live PILE count is a live readout of how many
    // resources the opponent has just made — the very thing the resource step
    // is meant to hide. Constructed piles and decks are per-seat, so the
    // opponent's are simply served frozen.
    //
    // ⚠ THE RECYCLE MARK (CR 408.2) MOVED THIS ARITHMETIC, and moving it was not optional. Before the
    // mark, a recycle grew `sharedDeck` and the subtraction below was applied
    // to the deck. CR 408.2 sends the card to `sharedRecycled` instead — so the
    // deck count stopped moving during the resource step and the PILE count
    // started. Left where it was, the guard would have gone on subtracting
    // from a number that no longer changes while the number that does change
    // was served live: the leak would have been wide open with every existing
    // test still green, because they all measured the deck.
    if (v.decks && frozenOpp.decks?.[o]) v.decks[o] = [...frozenOpp.decks[o]];
    if (v.recycled && frozenOpp.recycled?.[o]) v.recycled[o] = [...frozenOpp.recycled[o]];
    oppAddedAll += Math.max(0, frozenOpp.players[o]!.hand.length - liveOppHand);
    }
    // The shared pile is both players' at once and cannot just be frozen (your
    // OWN recycles must still show up in it). In the RESOURCE step the
    // arithmetic is exact instead: the only way a hand shrinks there is past
    // the mark (a draft merge conserves hand size, and nothing draws), so
    // subtract the opponent's own contribution back out.
    if (frozenOpp.phase === 'planning' && !frozenOpp.hasteDone) {
      const oppAdded = oppAddedAll;
      if (oppAdded && v.sharedRecycled) {
        v.sharedRecycled = v.sharedRecycled.slice(0, Math.max(0, v.sharedRecycled.length - oppAdded));
      }
    } else {
      // CR D6.1b: THE HASTE STEP AND DEPLOYMENT get no such arithmetic, because
      // there is no such invariant: a glimpse takes N off the deck and puts
      // N−1 past the mark, a draw takes one, a reshuffle turns the pile over —
      // and any of them may be the opponent's. Served live, the shared counts
      // would tick down under a glimpse the event channel is holding for the
      // recap (report #192: the reveal itself was the leak, and these two
      // numbers were the quieter copy of it). So both are served as the step
      // began, for both seats alike. The price is that your OWN deck-moving
      // play in the step also shows on the counts only at the reveal — you
      // know what you did, and a count that moved for one seat and not the
      // other would be the same tell again. (The per-seat constructed piles
      // need none of this: the opponent's are frozen just above, and your own
      // are only yours.)
      v.sharedDeck = [...frozenOpp.sharedDeck];
      // (a pile that did not exist yet when the step opened was empty then)
      if (v.sharedRecycled) v.sharedRecycled = [...(frozenOpp.sharedRecycled ?? [])];
    }
    // done-flags stay live and public — planningDone / draftDone / bottomDone
    // / deployDone all read off `state`, not the freeze. "They are finished" is
    // exactly what you can see across a table. (hasteDone is the ONE
    // exception, and it is redacted below rather than here: the freeze is not
    // where it belongs, because it must be hidden whether or not a segment
    // snapshot exists.)
    //
    // CR 703.7: THE STACK IS PUBLIC IN BATTLE AND ONLY IN BATTLE. A battle
    // stack is public because it exists to be responded to; a HIDDEN
    // SIMULTANEOUS SEGMENT has no responses and no priority, and everything
    // else about the opponent's half of it is already served frozen (their
    // entities, their resources, their held log lines). Until start-of-deployment triggers were put on the stack, nothing
    // ever sat on the stack inside a segment, so this had nothing to redact
    // and did not exist. Now a start-of-deployment trigger does sit there
    // while its controller is being asked something — carrying its label, its
    // region and its declared targets/subjects — and a live `v.stack` would
    // be a live readout of what your opponent is doing behind the freeze,
    // which is the one thing the freeze is for. Same rule and same reason as
    // `E.beginResolving`, which publishes `s.resolving` in the battle phase
    // only.
    //
    // Dropped rather than frozen: the segment snapshot's own stack is empty by
    // construction (a segment begins at a phase boundary, and settle() drains
    // the deployment stack before any action can end), so "serve it from the
    // freeze" and "serve nothing" are the same array. Your OWN items stay —
    // you may see what you are being asked about.
    //
    // This line is a RULE (CR 703.7) rather than a redaction, and it was already
    // written the right way. The owner: deployment's stack "is an isolated
    // stack just for the person in that region. No one else cares about it or
    // interacts with it." Filtering to `it.controller === seat` is exactly
    // that sentence, and it now also covers deployment PLAYS, which reach the
    // stack for the first time under that ruling.
    v.stack = v.stack.filter(it => it.controller === seat);
  }

  /* CR D2.5d: WHO IS READY IN THE HASTE STEP IS NOT PUBLIC WHILE THE STEP IS OPEN.
   *
   * The haste step is unconditional (CR 504.5) precisely because `hasteDone` is served
   * live and public: a step that appeared only when somebody COULD act was a
   * readout of a hidden hand. The ruling that made it so recorded the debt that left — "an
   * always-open window is a tax on every turn unless passing through it is
   * cheap" — and auto-readying (CR D2.5) pays it: a client with nothing legal in the step but
   * `doneHaste` readies itself the moment the step opens.
   *
   * ⚠ THAT MOVES THE LEAK FROM THE STEP'S PRESENCE TO ITS TIMING. `ready ✓`
   * appearing on the opponent's side within milliseconds says exactly what the
   * old skipped step said — "they hold nothing hasteable" — and it says it
   * about a hand this same function redacts to `__HIDDEN__` four lines down.
   * The bluff toggle would then protect only the player who found it, and
   * everyone else would be leaking by default. So the per-seat readiness of
   * the OTHER seat is simply not served while the step is open.
   *
   * WHAT IS STILL PUBLIC, and it is the part that matters: THE STEP'S END. It
   * ends by `hasteDone` going null (engine.ts startBattlePhase), which no seat
   * masks, and the phase moves on with the segment reveal. The only thing lost
   * is the interval between one seat finishing and the other — during which
   * the finished seat's `legalHasteActions` is already empty, so they could
   * not act on it anyway and nothing about the board is being hidden.
   *
   * Your OWN flag is untouched: you must be able to see that you are done.
   * (Symmetric by construction — every seat is served the same shape, so the
   * redaction cannot itself be a tell.) */
  if (v.hasteDone) v.hasteDone = v.hasteDone.map((done, s) => (s === seat ? done : false));

  /* docs/22 §3.3 — CR D6.6e's "one line in server/view.ts", for Competitive
   * Constructed only: the opponent's DECK ELEMENTS are not sent. Between games
   * of a match a sideboard can change them, and the entry would tell the other
   * player that it had (and which way). Your own stays — the resource menus
   * lead with it. Every other mode is unchanged: D6.6e is still open there.
   * The deck's SIZE stays public, as a deck's height is at a table. */
  if (v.sequential && v.deckElements) v.deckElements = v.deckElements.map((els, s) => (s === seat ? els : []));

  // CT-242: a graft waiting on its host's "when I become targeted" trigger is a
  // card out of its applier's hand and not yet on the board — a deployment (or
  // haste-step) mod, so it is that seat's business only, like their stack half.
  // CR 905.2: another seat's intents are hidden until all have locked; that they locked is not
  if (v.intents) v.intents = v.intents.map((p, s) => (s === seat || !p ? p : { sends: [], hidden: true }));
  // spec Q6: a formation set in a shared region stays hidden until every attacker has set theirs
  if (v.battle?.pendingCols) {
    const mine = v.battle.pendingCols[seat];
    v.battle.pendingCols = mine ? { [seat]: mine } : {};
  }

  if (v.pendingMods) {
    const mine = v.pendingMods.filter(g => g.seat === seat);
    if (mine.length) v.pendingMods = mine; else delete v.pendingMods;
  }

  // deck order is hidden (and derivable from the seed) — send a count only.
  // Constructed per-player decks too: even your OWN deck's order is hidden.
  v.sharedDeck = v.sharedDeck.map(() => HIDDEN_CARD);
  if (v.decks) v.decks = v.decks.map(d => d.map(() => HIDDEN_CARD));
  // CR 408.2c: the recycle pile is a deck, not a bin. The owner, 2026-09-16, on
  // what the client shows: "you see how many cards are actually left in the
  // deck, plus recycled (but can't look at the cards still)". So the COUNT
  // goes over the wire — the client draws it beside the deck — and the
  // contents are redacted exactly as the deck's are. It matters more here
  // than for the deck: a recycle pile is cards players PUT there and would
  // otherwise remember, which is the whole reason the mark exists.
  if (v.sharedRecycled) v.sharedRecycled = v.sharedRecycled.map(() => HIDDEN_CARD);
  if (v.recycled) v.recycled = v.recycled.map(d => d.map(() => HIDDEN_CARD));

  // packs are face-down (Manual p.17: "packs may only be interacted with and
  // looked at during the draft step, and players may not look at the packs of
  // other players") — a seat sees their OWN pack only while their draft step
  // is open (uncommitted); counts are always public.
  const draftOpen = state.mode === 'draft' && state.phase === 'planning'
    && state.draftDone !== null && !state.draftDone[seat];
  v.packs = state.packs.map((pack, s) =>
    s === seat && draftOpen ? [...pack] : pack.map(() => HIDDEN_CARD));
  // seed/rngState would let a client reconstruct the deck order.
  v.seed = 0;
  v.rngState = 0;

  for (const p of v.players) {
    if (p.seat !== seat) {
      // opponent hand -> card backs (count preserved for layout)
      p.hand = p.hand.map(() => HIDDEN_CARD);
      // CR 102.4 / CT-233: a foreign-owned HAND entry names a card and its slot,
      // which is exactly what the card backs hide. Bin entries are public, as
      // the bin is.
      if (p.foreign) {
        const pub = p.foreign.filter(f => f.zone !== 'hand');
        if (pub.length) p.foreign = pub; else delete p.foreign;
      }
      // opponent DORMANT resources are face-down: hide the element. Open and
      // expended resources are public (they have been turned face-up).
      p.resources = p.resources.map(r =>
        r.state === 'dormant' ? { ...r, kind: 'hidden' as unknown as typeof r.kind } : r,
      );
    }
  }

  // a pending decision (and the suspension carrying its private options) is
  // only ever shown to the seat that must answer it.
  //
  // CR D6.4: but THAT one is owed is public, and — when the question came from an
  // ability of something already on this seat's board — so is what it came
  // from. `pendingAsk` is that, and only that. Built BEFORE the decision is
  // nulled, because it is derived from it.
  if (v.decision && v.decision.seat !== seat) {
    const ask = pendingAskFor(v, seat, frozenOpp);
    if (ask) v.pendingAsk = ask;
    // CR 102.3b: the waiting seat sees the open picks made so far — its own
    // among them — and, with `pendingAsk`, whose turn it is to pick. Not inside
    // a hidden simultaneous segment, for the reason `pendingAskFor` gives.
    const earlier = frozenOpp ? null : publicPicks(v.decision.earlier);
    if (earlier) v.earlierPicks = earlier;
    v.decision = null;
    v.suspension = null;
  } else if (v.decision?.earlier) {
    const earlier = publicPicks(v.decision.earlier);
    if (earlier) v.decision.earlier = earlier; else delete v.decision.earlier;
  }

  // A 'resolve' suspension carries a WHOLE unredacted state snapshot —
  // the world as it stood at the boundary of the part being resolved, which
  // the engine rewinds to when the answer arrives. It is engine-internal, and
  // it holds both hands and the deck order, so it never leaves the server —
  // not even to the seat that owns the decision.
  //
  // Its `answers` go the same way. One effect that asks EACH player in turn
  // (Rockfall, General Smof, Death Greeter) is one suspension re-run with every
  // answer so far, so when the second seat is asked, `answers` holds the
  // first seat's pick before anything is committed — e.g. `{ '0:rf:0': 2 }`,
  // unit 2. Nothing on screen reads it (no client code touches `answers`; the
  // engine resumes from the room's own state, never from a view), so it is
  // emptied for every seat rather than filtered by owner. What the second
  // chooser IS told (CR 102.3b: an open pick, or that a hidden one was made)
  // travels as `decision.earlier` / `earlierPicks` above, classified by the
  // engine — never as the raw answer map.
  // server/test/779-each-player-pick-stays-private.test.ts.
  //
  // CT-472: `pendingKey` and `shown` go too, for the same reason — engine
  // bookkeeping no client reads. `pendingKey` is a card-written tag
  // (`0:sac:1`, `0:pick:2:1`, `0:keep:57#3`): an audit of every ctx.choose key
  // in the pool (2026-11-05) found none built from an answer, but its
  // counters (a loop index, the helper sequence `#n`) follow the part's
  // control flow, and the next card's key could carry a pick outright.
  // `shown` counts every event the part has emitted so far, including lines
  // `privateTo` another seat. Neither is needed to resume: the engine reads
  // both off the room's own state.
  if (v.suspension?.type === 'resolve') {
    delete v.suspension.snapshot;
    v.suspension.answers = {};
    v.suspension.pendingKey = '';
    delete v.suspension.shown;
  }

  // draft mode: identify the pack this seat is looking at (additive field —
  // older clients ignore it). Only while the draft step is running: once the
  // packs pass, packs[seat] belongs to NEXT turn's look.
  if (state.mode === 'draft' && state.draftDone !== null) {
    const meta = state.packMeta?.[seat];
    if (meta) {
      const cyc = packCycle(state.turn, state.players.length);
      v.packInfo = {
        packNumber: meta.serial,
        originalSize: meta.originalSize,
        remaining: state.packs[seat]!.length,
        picksMade: meta.commits,
        picksTotal: cyc.total,
        after: cyc.after,
      };
    }
  }

  return v;
}

/** Blur a single event's rendered message for `seat`. Returns a copy; the
 * original (authoritative) event is kept server-side untouched. */
export function redactEvent(ev: EngineEvent, seat: Seat, names: string[]): EngineEvent {
  // recycle names the card that went past the (hidden) mark.
  //
  // ⚠ THE RESHUFFLE (CR 408.2b) ADDED A SECOND 'recycle' EVENT AND IT MUST NOT BE REWRITTEN. The
  // reshuffle announcement ("X's deck is out — the 14 recycled cards are
  // shuffled into a new deck") carries `reshuffled: true`, names no card, and
  // is PUBLIC — a deck turning over is something everyone at the table sees.
  // Without this guard the branch below replaced that whole sentence with
  // "X recycles a card for a dormant resource", which is not a redaction of it
  // but a different and false statement.
  if (ev.type === 'recycle' && !ev.data?.['reshuffled']
      && typeof ev.data?.['seat'] === 'number' && ev.data['seat'] !== seat) {
    const who = names[ev.data['seat'] as number] ?? 'Opponent';
    return { ...ev, msg: `${who} recycles a card for a dormant resource.` };
  }
  // CR D6.5: `handEntered` NAMED THE OPPONENT'S INCOMING CARDS, IN EVERY PHASE.
  //
  // `E.toHand` emits `{ seat, from, cards: names, card: names[0], n }`
  // for every route a card takes into a hand — a draw, a bin recursion, a
  // recall, an uncache, a pull off the stack, a card taken out of a hand. The
  // STATE channel redacts an opponent's hand to `HIDDEN_CARD` (see `viewFor`,
  // and this file's own header says so at the top: "the OPPONENT's hand
  // contents -> count only"). The EVENT channel did not, and `sendUpdate`
  // ships raw event objects filtered only by `visibleToSeat` — which gates on
  // `data.privateTo`, a field `handEntered` never carried. So the same update
  // that hid nine card backs also carried the two names that had just gone in.
  //
  // `msg` is '' (an empty line never reaches the log), which is exactly why it
  // went unnoticed for a week: nothing was VISIBLE. But the client parses
  // `data.cards[]` deliberately — `ui/inspect.ts::namesInEvents` feeds
  // `growCardLedger` from it — so the names were not merely on the wire, they
  // were being read.
  //
  // Redacted rather than tagged `privateTo`, and that choice is load-bearing:
  // `toHand` DISPATCHES `handEntered` to card listeners inside a battle
  // (Rider of the Tides, Xenopod Progenitor, Galerider Eel all print "whenever
  // a card enters a player's hand during battle"), so suppressing the event
  // engine-side would silently break three cards. The count stays — hand SIZE
  // is already public from the card backs — and only the names go.
  if (ev.type === 'handEntered' && typeof ev.data?.['seat'] === 'number'
      && ev.data['seat'] !== seat) {
    const { cards: _cards, card: _card, ...rest } = ev.data as Record<string, unknown>;
    return { ...ev, data: rest };
  }
  return ev;
}

/**
 * Is this event's line for `seat` to read at all?
 *
 * An event tagged `data.privateTo` belongs to ONE seat, permanently — not
 * "held until the reveal" the way a hidden segment's events are (heldEvents,
 * which empties at the barrier). Playtest VEAV: "I was able to see in the
 * deployment recap that 'Rashi undid an action.' No need to show that to the
 * other person, it's just confusing, since you can't see what they undid."
 * The undo note rode the reveal because holding it was all the server could
 * do; this is the seam that lets it simply not be theirs.
 *
 * There used to be a third case, the old exemption from the hold for a
 * `glimpsed` reveal ("now"). The 2026-10-04 ruling removed it (CR D6.2, D6.2c): a glimpse is not private, so this returns true for it, and inside a hidden step it is held
 * like everything else and reaches the other seat at the barrier, in the
 * recap. Two channels, independent: `privateTo` is "never yours", the hold is
 * "not yet".
 */
export function visibleToSeat(ev: EngineEvent, seat: Seat): boolean {
  const to = ev.data?.['privateTo'];
  return typeof to !== 'number' || to === seat;
}

/** Redacted log lines for `seat` from the full event history. Events with an
 * empty message ('stackFlash', a signal for the client's visual stack) are not
 * log lines and are dropped here, exactly as the hotseat Harness drops them. */
export function redactLog(events: EngineEvent[], seat: Seat, names: string[]): string[] {
  return events.filter(e => e.msg && visibleToSeat(e, seat)).map(e => redactEvent(e, seat, names).msg);
}

/* ── Moved here from rooms.ts for Learn to Play (CR D8.1) ─────────────────────────────────────
 * The hidden-segment rules a seat's PUSH is built from, pure, so the Learn to
 * Play client (ui/solo.ts) — which runs a game in the browser against the
 * Tutorial Bot and must hide the bot's half exactly as a room would — reads
 * the same copy the server does. The reasoning stays in rooms.ts, beside the
 * room machinery it is about: CR D2.1b, D2.1c (`legalForSeat`).
 *
 * History: the old live-reveal exemption (`escapesHold`) lived here too — a one-entry set that let a
 * `glimpsed` reveal out of the hidden hold live. It is deleted, not emptied:
 * every hidden-step runner (rooms.ts, ui/solo.ts, ui/replayserver.ts) now holds
 * an action's events whole, and a seam left behind would be one line from
 * leaking again. rooms.ts's glimpse-hold block (CR D6.2) has the history;
 * server/test/203-reveal-waits-for-the-barrier.test.ts is the guard. */

/** `ask` is how the list is built: rooms.ts passes its per-board memo. A
 * browser runner edits its state in place in tests, so the default stays the
 * engine's own function. */
export function legalForSeat(
  state: GameState, seat: Seat, _segKey?: string | null,
  ask: (s: GameState, seat: Seat) => Action[] = legalActions,
): Action[] {
  // everything the engine is now seat-aware about, and every case where the
  // block is simply correct (your own question; battle): ask it directly
  if (!decisionBlocks(state, seat)) return ask(state, seat);
  if (!state.decision || state.decision.seat === seat) return ask(state, seat);
  if (hiddenSegment(state) === null) return ask(state, seat);
  // what is left is case 3 alone: offer, and let the queue make it true
  return legalActions({ ...state, decision: null, suspension: null }, seat);
}

/* ── 2026-10-03: THE PLAYBACK — the opponent's hidden step, one action at a time ──
 *
 * The owner: the "Your opponent's deployment" modal "tries to just list out
 * what they did. But it's really hard to parse … I've basically started just
 * ignoring it and then looking at their board and what changed." And the ask:
 * "'replay' their board, one action at a time, like a little movie". Then, of
 * the end of turn that follows in the same breath: make it "happen more
 * slowly/clearly so that it's easy to track and follow".
 *
 * Both come down to the same missing thing. A hidden step closes on ONE action
 * — the last "done", which for deployment also runs the end of turn and the
 * next turn's start — so a seat was sent the finished board and a list of what
 * had happened behind the freeze. Here is the board IN BETWEEN, as frames the
 * client plays in order before it lands on the real update:
 *
 *   · one frame per opponent action held in the step: the viewer's own half as
 *     it stood when the step closed, and the opponent's half as that action
 *     left it. `viewFor(preClose, seat, frozenOpp)` is exactly the composition
 *     a seat was shown all through the step, with the freeze moved forward one
 *     action at a time — so a frame can say nothing the freeze did not already
 *     hide, and nothing the reveal does not then say anyway.
 *   · one frame per resolution in the closing action (E.frames): the end of
 *     turn's triggers, the end of the haste step's. The step is over, so these
 *     are plain views, no freeze.
 *
 * ONE builder, because three things run a hidden step: the room (main.ts
 * sendReveal), Learn to Play (ui/solo.ts) and nothing else that needs it — a
 * replay steps every action anyway. `redact` is the caller's own event
 * redactor (it knows the names), applied to every slice handed out.
 */

/** one held opponent action: the board it left and its held events */
export interface HeldFrame { state: GameState; events: EngineEvent[] }
/** the action that closed the step: the board before it, its own events, and
 * the board after each of its resolutions */
export interface SegmentClose { before: GameState; events: EngineEvent[]; frames: StateFrame[] }
/** what one seat is sent per step of the playback */
export type { PlaybackFrame };

export function playbackFrames(o: {
  seat: Seat;
  held: readonly HeldFrame[];
  /** everything public since the barrier, the closing action's events first */
  tail: readonly EngineEvent[];
  close: SegmentClose;
  redact: (evs: EngineEvent[]) => EngineEvent[];
}): { frames: PlaybackFrame[]; rest: EngineEvent[] } {
  const frames: PlaybackFrame[] = [];
  /** the lines of skipped steps, told with the next frame so none is lost */
  const carry: EngineEvent[] = [];
  for (const f of o.held) {
    const events = o.redact([...f.events]);
    // a step with nothing to show is not a step: "is done deploying" is a
    // `phase` line and moves nothing on the board (its line still reaches the
    // log, with the next frame's events)
    if (!events.some(e => e.msg && e.type !== 'phase')) { carry.push(...events); continue; }
    if (carry.length) { events.unshift(...carry); carry.length = 0; }
    frames.push({ view: viewFor(o.close.before, o.seat, f.state), events, kind: 'opp' });
  }
  // the closing action's resolutions, cut at its own frames. `at` counts its
  // own events; where they sit in the tail is found by identity, and a tail
  // that does not hold them (cannot happen; a guard, not a branch) gets none.
  const base = o.close.events.length ? o.tail.indexOf(o.close.events[0]!) : -1;
  let from = 0;
  if (base >= 0) {
    for (const f of o.close.frames) {
      const to = base + f.at;
      frames.push({ view: viewFor(f.state, o.seat, null), events: [...carry.splice(0), ...o.redact(o.tail.slice(from, to))], kind: 'tail' });
      from = to;
    }
  }
  return { frames, rest: [...carry, ...o.redact(o.tail.slice(from))] };
}
