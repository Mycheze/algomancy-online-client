/* Core state / action / event / decision types for the Algomancy engine.
 *
 * Design contract (docs/04 §1):
 *   apply(state, action) -> { state, events, pendingDecisions }  — pure, no I/O.
 *   RNG state lives in GameState; seed + action log replays the whole game.
 *
 * 1v1 is the implemented format, but seats, regions and battle state are
 * arrays/indices so FFA and teams extend the model instead of rewriting it.
 */

export type Seat = number; // 0 | 1 in 1v1
export type EntityId = number;
export type CardName = string;

export type Element = 'fire' | 'water' | 'earth' | 'wood' | 'metal' | 'light' | 'dark';
/** 'shard': Manual p.18 — no affinity, still expendable for mana; granted
 * free when an element resource is activated at ≥3 affinity of its element */
export type ResourceKind = Element | 'prismite' | 'shard';

export type Phase = 'planning' | 'battle' | 'regroup' | 'deploy' | 'gameover';

/* ── RUNTIME COPIES OF THE TURN-STRUCTURE UNIONS ──────────────────────────
 *
 * A TS union is erased at runtime, so nothing outside the compiler can ask
 * "what are the phases?" — the comprehensive-rules export
 * (data/comprehensive-rules/) has to enumerate them, and a document that
 * hand-copies a list goes stale the day the engine grows a member. These
 * arrays are that list, and each is PROVEN equal to its union by
 * `EnumArraysAreExhaustive` below: `satisfies` keeps every array entry a
 * member, and the `Exhaustive<Exclude<…>>` row fails to compile when the
 * union gains a member the array lacks. test/410-enum-exports checks what the
 * compiler cannot (no duplicates). Read-only, used by no rule: adding one
 * changes no behaviour. In the engine's own order where it has one (phases
 * run in this order in a turn; battle steps in this order in a battle).
 */

/** every Phase, in turn order ('gameover' last: it is where a game stops) */
export const PHASES = ['planning', 'battle', 'regroup', 'deploy', 'gameover'] as const satisfies readonly Phase[];

/** 'shared' = the constructed-ish default (shared deck, draw 2, no packs);
 * 'draft' = live draft (Manual p.16-17): per-player 10-card packs, a draft
 * step each planning phase, clockwise passing, N+1-turn pack refresh;
 * 'constructed' = real constructed (Manual "Constructed"): per-player decks
 * brought to the game (30+ cards, max 2 copies), draw phase = draw 4 then
 * put 2 back on the bottom of your own deck. */
export type GameMode = 'shared' | 'draft' | 'constructed';

/**
 * Competitive Constructed (doc 22 §3.1): what a game is dealt with beyond its
 * mode. `createGame`'s eighth argument; absent on every other game, so every
 * deal that existed before CC is dealt by exactly the path it always was.
 */
export interface GameRules {
  /** CC: the printed initiative-first order for the resource, haste and
   * deploy steps (CR 501.4, 507.3) instead of the client's simultaneous house
   * rule (Annex D1.5). Constructed or draft — Competitive is the rules set on
   * both (owner, report #356). Stamped on the state as `sequential`. */
  sequential?: true;
  /** CC games 2-3: the seat the previous game's loser chose to take the
   * initiative. The initiative roll is still DRAWN (and ignored), so the RNG
   * stream, and with it every shuffle, is the same function of the seed. */
  initiative?: Seat;
}

export type Attr =
  | 'Flying' | 'Deadly' | 'Swift' | 'Sluggish' | 'Tough' | 'Balanced'
  | 'Inverted' | 'Unaware' | 'Powerful' | 'Vulnerable' | 'Feeble' | 'Evasive'
  | 'Sneaky' | 'Alluring' | 'Piercing' | 'Electric' | 'Poisonous' | 'Resonant'
  | 'Thieving' | 'Reaping'
  // Light & Dark
  | 'Blessed' | 'Afflicting' | 'Lethal' | 'Pure' | 'Modular';

export interface ResourceState {
  kind: ResourceKind;
  state: 'dormant' | 'open' | 'expended';
}

/**
 * CR 803.7, 803.7g: a prophecy riding on a cached card — either the printed banner
 * paid for with the `prophesy` action, or one GRANTED by another card's rules
 * text ("It gains 'Prophecy — One Battle Passes'").
 *
 * `turn`/`battles` are the forward-counting anchors: CR 803.7e says a condition
 * counts from the moment of prophesying, never backwards, so the stamps are
 * taken when the card is cached and every counting condition reads the delta.
 */
export interface CachedProphecy {
  /** the condition as printed/granted, kept verbatim for the log and the UI */
  condition: string;
  /** the normalised, machine-readable form the condition table matches on
   * (see engine.ts normalizeProphecy / PROPHECY_RULES) */
  norm: string;
  // CR 504.9a: there is deliberately NO release-timing field here. A trailing
  // "[Haste]" on the banner (Divine Intervention) marks the PROPHESY window —
  // it is the printed exception to CR 803.7b's deployment-only rule and is consumed
  // by E.mayProphesy, before there is a cache entry to record it on. The
  // RELEASE is always at the card's printed timing (E.cachedTiming): CR 803.7i plays
  // a fulfilled card "as if it were in your hand". A copy of the marker here
  // could only be read by something asking the wrong question, and for a year
  // one was.
  /** CR 803.7e: the turn this was prophesied on ("Two Turns Pass" = turn + 2) */
  turn: number;
  /** CR 803.7e: battles completed before this was prophesied ("One Battle Passes") */
  battles: number;
  /** CR 803.7e: regroups completed before this was prophesied ("One Regroup
   * Passes", Waxen Witness since the designer's 2026-11-08 printing). Stamped
   * ONLY on a prophecy whose condition counts regroups, so every other cache
   * entry — and every saved game — keeps its exact shape. The count itself is
   * not state: one regroup closes every turn's battle phase, so it is derived
   * from the turn and phase (E.regroupsCompleted). */
  regroups?: number;
  /** CR 803.7e, 803.7m: deaths THIS SEAT had witnessed before it prophesied ("13 Units
   * Die", Vengeance) — snapshotted from `deathsSeen[seat]`, so it is the
   * controller's count and nobody else's. Optional and additive: a state
   * cached before this existed simply counts from zero, which can only ever
   * fulfil EARLIER, never later — a stale save is generous, not broken. */
  deaths?: number;
  /** CR 803.7g: fulfilment LATCHES — once true it never goes back to false, even if
   * the state that fulfilled it goes away. */
  fulfilled?: boolean;
}

/**
 * CR 403.1: one card sitting in a player's cache — "a neutral zone like the hand
 * and bin" (Caleb 2024-02-25). A bare CardName would not do: the zone carries
 * per-card metadata, because being in the cache is NOT by itself permission to
 * play the card. Permission comes from a fulfilled `prophecy` (free, ignoring
 * affinity) or from a glimpse-style `playableUntilTurn` stamp (pay the mana,
 * ignore affinity). A card with neither just sits there, indefinitely.
 *
 * The cache is PUBLIC information (CR 403.2), so nothing here is ever redacted.
 */
export interface CachedCard {
  card: CardName;
  /** A stable handle for TARGETING this entry (Prismatic Observer's "Recall up
   * to one target cached card"). Stamped from nextId when the card is cached,
   * because a cache INDEX is not stable: entries shift as cards are played,
   * grafted or recalled out of the zone, and a target has to be able to vanish
   * between cast and resolution. Optional/additive like the zone itself — an
   * entry from a state cached before this existed simply cannot be targeted. */
  uid?: number;
  /** CR 803.7: the prophecy attached as the card was cached, if any */
  prophecy?: CachedProphecy;
  /** CR 801.9i (glimpse): the last turn on which this may be played from cache.
   * Stored as a turn STAMP rather than cleared at end of turn — expiry is then
   * a comparison, so no cleanup pass can go missing on replay and the card
   * correctly stays in the cache, inert, afterwards. */
  playableUntilTurn?: number;
  /** CR 102.4 / CT-233: whose card this is, when that is NOT the cache's own
   * seat (a stolen unit cached into the thief's cache). Optional/additive:
   * absent = the cache's seat owns it, which is what every older state means. */
  owner?: Seat;
}

/**
 * CR 102.4 / CT-233 — a card in a player's own HAND or BIN that another player
 * owns. Owner ruling 2026-10-22: "The original owner holds while the card is
 * in a player's own hand, bin or cache; once it enters a shared pack, deck or
 * recycle pile, whoever takes it out owns it."
 *
 * A hand and a bin are bare `CardName[]` (read by name by the replay
 * signature, the zone delta, the views and most of the pool), so ownership is
 * a SIDE TABLE rather than a new element type: one entry per foreign-owned
 * card, keyed by its position and checked against the card name there. It is
 * empty in practically every game (only a theft or a take from another hand
 * makes one) and absent when empty, so an older state means exactly what it
 * meant before — every card owned by the seat whose zone it is in. Kept by
 * `E.takeFromHand` / `E.removeFromBin` (the choke points) and read through
 * `E.zoneOwner`, never raw. An entry whose name no longer matches its slot
 * is ignored, so a stray splice can lose an owner but never invent one.
 */
export interface ForeignCard {
  zone: 'hand' | 'bin';
  at: number;
  card: CardName;
  owner: Seat;
}

export interface PlayerState {
  seat: Seat;
  name: string;
  life: number;
  hand: CardName[];
  bin: CardName[];
  resources: ResourceState[];
  activationsLeft: number;
  /** CR 112.13 (Light & Dark): rot counters on the PLAYER. At the start of every
   * deployment you take damage equal to this; it never decays. Additive and
   * optional (like packMeta) so games serialized before the expansion still
   * load — read it through E.rot(seat), never raw. */
  rot?: number;
  /** CR 112.14 (Light & Dark): debt counters on the PLAYER. Paid off 1 mana each at
   * the very end of your resource step; the remainder carries over. Additive
   * and optional like `rot` — read it through E.debt(seat). */
  debt?: number;
  /** CR 403.1 (Light & Dark): the CACHE — a fourth zone beside hand, bin and deck.
   * Public information, so no server-side redaction applies to it. Additive
   * and optional like `rot`/`debt` so pre-expansion saved games still load —
   * read it through E.cache(seat), never raw. */
  cache?: CachedCard[];
  /** CR 407.1, 407.1a: every card erased out of this player's zones, in the order it went.
   * Erasing takes a card OUT OF THE GAME — it is not a zone anyone plays
   * from — but the pile is public information and players need to be able to
   * look at it ("there's currently no way to view erased cards"). Additive
   * and optional like `rot`/`debt`; read it through E.erased(seat). */
  erased?: CardName[];
  /** CR 102.4 / CT-233: the foreign-owned cards in this player's hand and bin
   * (see ForeignCard). Additive and optional; read through E.zoneOwner. */
  foreign?: ForeignCard[];
  /** CR 104.3 (multiplayer): the player is out of the game. Their seat stays in
   * `players` so seat numbers never move; everything else skips it. Absent = in. */
  out?: boolean;
  /** their placing, 1 = winner, set as they go out (and for the winner at game over) */
  place?: number;
  /** spec 27: who knocked them out — the other side of the battle they fell in; absent for a
   *  concede, a deck-out, or a fall outside a battle */
  outBy?: Seat[];
}

/**
 * Every place the engine keeps a CARD, measured off the state (2026-10-10),
 * not off a rulebook. There was no Zone type before this: each mover spells
 * the subset it accepts inline (`from: 'hand' | 'bin' | 'cache'`, …), and
 * `EnumArraysAreExhaustive` below proves every such field in this file names
 * only members of this list. Where each one lives:
 *
 *   deck     `sharedDeck` ('shared'/'draft'), `decks[seat]` ('constructed')
 *   hand     `PlayerState.hand`
 *   cache    `PlayerState.cache` (Light & Dark)
 *   bin      `PlayerState.bin`
 *   play     `entities` — units, spell tokens, and the mods slid under them
 *   stack    `stack`
 *   recycle  `sharedRecycled` / `recycled[seat]`: the pile behind the deck's
 *            mark, shuffled in when the deck runs out
 *   erased   `PlayerState.erased`: out of the game, but a public pile
 *   pack     `packs[seat]`, 'draft' only
 *
 * NOT zones, though the movers' unions spell them beside the zones: 'sandbox'
 * (the test-mode spawner, an origin with no pile) and 'effect' (a card an
 * effect conjures into the cache). A resource is not a zone either: a
 * recycled card goes to `recycle`, and the resource is a `ResourceState`, not
 * a card. Trashing is an event on the way into the bin, not a place.
 */
export const ZONES = ['deck', 'hand', 'cache', 'bin', 'play', 'stack', 'recycle', 'erased', 'pack'] as const;
export type Zone = (typeof ZONES)[number];

export interface Region {
  owner: Seat;
  /** seats currently physically in this region (attackers enter, regroup returns them) */
  presentSeats: Seat[];
}

/** A unit, spell token, or mod card slid under a unit. */
export interface Entity {
  id: EntityId;
  card: CardName;
  owner: Seat;
  controller: Seat;
  kind: 'unit' | 'spellToken' | 'mod';
  region: number;
  damage: number;
  /** net counters: +1/+1 and -1/-1 cancel pairwise (Manual) */
  counters: number;
  tempPower: number;
  tempToughness: number;
  /** attributes granted "until regroup" (cleared with temp stats, CR 506.2 step 3) */
  tempAttrs?: Attr[];
  /** CR 712.2: when each `tempAttrs` entry was granted, index for index — a
   * stripper takes only what was there before it (timestamps). Absent on a
   * state saved before grants carried a time, which reads as "oldest": stripped, as before. */
  tempAttrsAt?: Stamp[];
  /**
   * CR 113.2b: the entity's timestamp, when it arrived inside a hidden
   * simultaneous step (the haste step, deployment): those arrivals are ordered
   * by initiative, not by the clock (`E.stampOf`). Absent everywhere else, where
   * the timestamp is `[id, ∞]`. Never cleared: it is when the entity arrived.
   */
  stampAt?: Stamp;
  /**
   * CR 803.8d {Unstable}, as an until-regroup STAMP rather than a derivation.
   *
   * A modded card is Unstable because it has mods (CR 803.8e) — that is derived and
   * needs no field. This is the OTHER way in: "you may play spells from your
   * bin. If you do, they gain {p}unstable until regroup" (Abyssal Evocation,
   * Spell Excavation). The card SAYS "gain … until regroup", so it has to
   * survive the permission lapsing and even the card being played again, which
   * a derivation cannot do.
   *
   * ⚠ Not an `Attr` — {Unstable} is absent from the Attr union on purpose (it
   * is a bin REPLACEMENT, not a combat attribute), so it cannot ride tempAttrs
   * and needs its own flag. Cleared in the CR 506.2 step-3 sweep beside
   * `suppressed`, which is what makes "until regroup" free.
   */
  unstable?: boolean;
  /**
   * "Until regroup, prevent all damage that would be dealt to target
   * unit" (Phytochemical Protection). The value is the CARD that put the
   * shield up, exactly as `suppressed` names the card that switched a layer
   * off — the log line has to say what stopped the damage.
   *
   * A field on the ENTITY rather than a radiating `StaticMod` because the
   * shield belongs to a resolved SPELL with no permanent behind it: there is
   * nothing in play for a static to hang on. Cleared in the CR 506.2 step-3 sweep
   * beside `suppressed` and `unstable`, which is what makes "until regroup"
   * free. Additive/optional — states serialized before the field existed read as unshielded.
   *
   * ⚠ Prevention is NOT the REPLACEMENT hooks' semantics (CR 708.11). Caleb ruled
   * (2024-10-24) that replacing damage does not unmake it, so {Lethal} still
   * kills through a Blightsea Polyp. Prevention DOES unmake it — RAQ "[Solved]
   * Poisonous vs 'Whenever I am dealt damage' vs Phytochemical Protection":
   * "damage is dealt in the form of -1/-1 counters, which means if there is
   * not damage being dealt, then no counters are placed", and "Jollyglop
   * doesn't trigger". Read `E.preventUnitDamage`, never this raw.
   */
  damageShield?: CardName;
  /** CR 708.8b: the seat whose effect set `damageShield` — the player who PUTS
   * the "+1/+1 counter for each damage prevented" (Phytochemical Protection).
   * Cleared with the shield at regroup. */
  damageShieldBy?: Seat;
  /**
   * damage prevented by `damageShield` that has not yet been paid out as
   * +1/+1 counters ("Put a +1/+1 counter on it for each damage prevented this
   * way"). Held rather than paid on the spot because both commit loops mark a
   * whole batch of damage before checking any deaths — `addCounters` runs
   * `checkDeaths`, and paying mid-loop would kill a unit that the rest of the
   * batch is still being dealt to, which is exactly what CR 112.8 makes simultaneous.
   * `E.settleDamagePrevention()` drains it at the end of each commit.
   */
  shieldPending?: number;
  /** ordered mod stack; index 0 sits directly under the base card */
  mods: EntityId[];
  /** for kind 'mod': the host entity */
  modOf?: EntityId;
  /** how a mod was applied: augments grant attrs/text, grafts join the cause */
  appliedAs?: 'augment' | 'graft';
  /**
   * CR 102.4 / CT-343: for kind 'mod', the player who APPLIED it, when that is
   * not its `owner`. A mod's `owner` is whose CARD it is (CR 102.4: a stolen card
   * in the thief's hand, bin or cache is still its owner's, and so is the mod
   * made of it); who applied it is a different fact ("you applied an augment",
   * Morphic Mentor). Optional/additive: absent = the owner applied it, which is
   * what `owner` meant on every mod before the two were split. Read through
   * `E.appliedBy`, never raw.
   */
  appliedBy?: Seat;
  /** spell token X value */
  x?: number;
  /** counterattacker sent during round-1 blocks: "treated as if it doesn't exist" */
  absent?: boolean;
  /** per-turn uses of bounded ([Switch1]/[once]) abilities, keyed by ability key (CR 803.4: per card) */
  budgets: Record<string, number>;
  /**
   * CR 712.6: the card this entity has NAMED — "[Augment] As I am played or
   * modded, name a card. My last named card loses all abilities. {i}(As long as
   * I am in its region)." (The Everywhere; until the 2026-11-06 errata the
   * naming was "During [Haste]").
   *
   * A STRING and not a budget, because `budgets` is numeric-only and what has
   * to be remembered here is a CardName. It is the anchor's memory, written by
   * two roads: the name chosen AS THE CARD IS PLAYED rides the stack item
   * (`StackItem.named`) and `E.spawnUnit` stamps it on the body as it enters;
   * the name chosen when the anchor is MODDED is written by the naming trigger,
   * which for text donated by an [Augment] fires with the HOST as `sourceId`
   * (E.queueTrigger passes `host.id`) — the same entity `staticsFor` picks as
   * the static's anchor. So one field serves both the played-normally and the
   * donated case, exactly as it does for Transmogrifant.
   *
   * ⚠ NOT cleared by the CR 506.2 step-3 regroup sweep, deliberately. "My LAST
   * named card" is a MEMORY, not an until-regroup effect: the duration clause
   * is "(as long as I am in their region)", which the StaticMod's own region
   * scope evaluates live, every time it is asked. Wiping the name at regroup
   * would make the card re-name-or-forget every turn, which is not what it
   * prints. A later naming simply overwrites this (that is "last").
   *
   * Read through `E.nameOf(entity)` rather than comparing `Entity.card`
   * directly — see that method for why (a copy-NAME layer is a known future
   * change and this is its one hook).
   *
   * Additive/optional, so states serialized before the field still load.
   */
  named?: CardName;
  /**
   * CR 107.9 — the life total this entity PREDICTED during [Haste] (Prediction
   * Prophet: "During [Haste], predict your life total. At the start of
   * deployment, if your life total is exactly that much, create a 5/5 unit").
   * A prediction is said out loud, so it is PUBLIC: viewFor sends it to both
   * seats and the board wears it as a chip (Discord, relayed by the owner: *"The
   * prediction made with a card like Prediction Prophet is public information
   * and needs to be displayed on the card so all can see."*).
   *
   * It used to be `budgets.predictedLife`, stored +1 so that 0 could be told
   * from absent; a real optional field needs no such trick. `turn` is the turn
   * it was made in, and the prediction only counts — and only shows — in that
   * turn: `budgets` were wiped by E.startTurn, so a prediction never outlived
   * its turn, and the stamp keeps that without a sweep. The start-of-deployment
   * check deletes it once it has been read.
   *
   * Additive/optional, so states serialized before the field still load.
   */
  predicted?: { life: number; turn: number };
  /**
   * CR 710.9, 201.4 — this physical card is TURNED OVER. `card` is the BACK
   * face it is currently showing; this is the FRONT face printed on the other
   * side of the same piece of cardboard.
   *
   * The owner (2026-08-25), asked what happens to a transformed Scholar of the
   * Void when it leaves play: *"Turns back over. In all zones, other than
   * play, it exists as the front side. And the back is NOT a token."* So a
   * transform is no longer the permanent, total identity change the original transform reading assumed
   * (see `copies`' note, which said so): PLAY is the only zone where the back
   * face exists at all, and the card that reaches a bin, a hand, a cache or
   * the erased pile is the front one.
   *
   * That makes "which side is up" a fact about the ENTITY — it lives here
   * rather than in a registry lookup, so the engine never has to know which
   * cards have back faces, a GRANTED transform would work with no new data,
   * and the pairing survives serialization. Written only by
   * `E.transformFace`, cleared only by `E.revertFace`, which every leave-play
   * route runs (`E.leavePlay`, `E.disposeToBin`, `E.eraseFromPlay`).
   *
   * Additive/optional, so states serialized before the field still load — and
   * a state saved mid-transform under the old code reads as "not turned over",
   * which is the behaviour from before the transform ruling rather than a crash.
   */
  frontFace?: CardName;
  /** unit token (erased on leaving play, survives regroup) */
  token?: boolean;
  tokenStats?: [number, number];
  /**
   * LAYER 2 of the Manual's six-layer stat model: "base stats, which can be
   * changed to be different from what's printed". Set until regroup by cards
   * that rewrite the base rather than adjust it — Formless ("becomes a base
   * 4/4"), Body Swap ("exchange the BASE stats of two target units").
   *
   * The CONTINUOUS half of layer 2 lives on StaticMod (`baseP`/`baseT`,
   * radiating like any other static — Aberrant Statweaver). Never read either
   * raw: E.baseStatsOf is the one authority and resolves both together.
   *
   * Additive/optional so older serialized states still load. Cleared with the
   * other until-regroup changes (CR 506.2 step 3), and read only through
   * E.baseStatsOf — layer 3 (counters, temp deltas, static projections) then
   * applies ON TOP, which is the whole reason this cannot be a delta: two
   * base-setting effects on one unit must not stack (playtest 2026-08-20,
   * Formless on a Body-Swapped Bloated Manablub made it a 6/9).
   */
  baseSet?: [number, number];
  /**
   * When `baseSet` was stamped, as a tick of the global `nextId` clock. Layer
   * 2 resolves LAST-WINS, so a rewrite needs a timestamp to be compared with
   * the continuous base-setters (whose timestamp is the id of the entity
   * carrying the text — the same clock). Undefined on a state serialized
   * before the field, which reads as "oldest" and so loses to a live static.
   */
  baseSetSeq?: number;
  /** CR 113.2, 113.2b / CT-341: `baseSet`'s layer timestamp (E.stampNow, taken
   * as `baseSetSeq` is), which orders a hidden step by initiative rather than
   * by click. Layer 2 sorts by it; absent (a state saved before it) it reads
   * as `[baseSetSeq, ∞]`, the clock order it always had. */
  baseSetAt?: Stamp;
  /** the game turn this entity ARRIVED in play (GameState.turn at spawn time).
   * Additive/optional so states serialized before it still load — read it
   * through E.spawnedTurn(u), which answers undefined for an entity that
   * predates the field. Behind "erase all units that spawned this turn"
   * (Banishment) and "if I spawned this turn …". Mods carry it too; the field
   * is stamped by newEntity, so it is simply "when this entity was made". */
  spawnedTurn?: number;
  /**
   * CR 712.1, the until-regroup half of the SUPPRESSION layer: this unit's own
   * attribute layer and/or ability layer is switched off, and the value is the
   * card that switched it off (the text box names the culprit). "Loses all
   * attributes and abilities until regroup" — Suppression Field, Formless's
   * attribute half.
   *
   * The other half of CR 712.1 is CONTINUOUS and lives on StaticMod
   * (`suppressAttrs` / `suppressAbilities`, radiating like any other static —
   * Monke, Transmogrifant). Never read either raw: E.suppressionOf(e) is the
   * one authority and unions both halves.
   *
   * Additive/optional, so states serialized before the layer existed still
   * load. Cleared with the other until-regroup changes (CR 506.2 step 3).
   */
  suppressed?: {
    attrs?: CardName; abilities?: CardName;
    /** CR 712.2: WHEN each half was stripped. Stripping is a layer applied in
     * timestamp order: it takes what the unit had at this moment, and anything
     * granted after it still applies. Absent on a state saved before strips carried a time, which reads
     * as "latest" — everything stripped, the old veto. */
    attrsAt?: Stamp; abilitiesAt?: Stamp;
  };
  /**
   * CR 109.8: rules text GRANTED to this unit until regroup — "Your units gain
   * 'When I die, create a Robot 3.' until regroup" (Reforge the Dead). A grant
   * is a REFERENCE to an authored ability on some card, not a copy of it, so
   * it stays serializable and replays bit-identically; fireEvent scans these
   * alongside the unit's own lists, and the composed effect key
   * (`ability:<card>#<i>`) resolves through the registry exactly as a printed
   * one does.
   *
   * Additive/optional; cleared at regroup with everything else temporary.
   */
  granted?: GrantedText[];
  /**
   * CR 709.4a — THE COPY LAYER (layer 0). The faces this entity is WEARING, oldest
   * first. Empty/absent is the overwhelmingly common case: the entity simply
   * is its own card.
   *
   * ⚠ `Entity.card` is NEVER rewritten by a copy. CR 201.5's split identity: a
   * copy changes the GAME name (statics, "name a card", targeting by name, the
   * text box) but not the PHYSICAL card, which is what bins, what is erased and
   * what belongs to a deck. A Borrower of Forms that became a Good Whale and
   * then died puts **Borrower of Forms** in the bin. That is why this is an
   * indirection in front of the identity rather than a mutation of it — and it
   * is the one thing a transform could get away with mutating, because a
   * transform is permanent and total while a copy reverts (Apex Prime) and is
   * re-evaluated continuously (Ancient One).
   *
   * Read through `E.facesOf` / `E.faceName` / `E.faceDef` / `E.facesWith`;
   * never read raw. Additive/optional so older serialized states still load,
   * and pure data so `seed + actions` replays bit-identically.
   */
  copies?: CopyRef[];
  /**
   * CR 802.15e, 802.15f {Alluring}: this unit has been LURED — an Alluring column's on-attack
   * trigger resolved naming it. Two effects, with two different lifetimes:
   *
   *  - **it cannot attack** for the rest of this battle phase. That is the
   *    presence of the field itself, whatever round stamped it: it may not be
   *    sent out as a counterattacker at block time and it may not be declared
   *    as an attacker in round 2. It survives the allurer's death (Caleb:
   *    *"You can't attack but you can block other things"*).
   *  - **it must block those attack columns if able**, but only in the round
   *    that lured it — `round` is `BattleState.round`, and a mark from an
   *    earlier round carries only the can't-attack half.
   *
   * `columns` is a LIST because two Alluring columns may name the same unit
   * (Alluring does not stack within one column, but two columns are two
   * triggers). Blocking any one of them discharges all of them — a unit
   * cannot block twice, and "if able" is the whole of the compulsion.
   *
   * The entries are attack-column INDICES, which are the column's identity
   * (CR 603.5a), so they are re-keyed by `E.rekeyColumns` with `BattleState.blocks`
   * and drop out when their column ceases to exist — which is exactly how the
   * must-block duty dies with the column.
   *
   * Additive/optional; cleared at regroup with everything else temporary.
   */
  allured?: { round: number; columns: number[] };
}

/**
 * CR 109.8: one granted ability on an entity. `card`/`via`/`index` address the
 * authored ability (dsl.ts's registry — the GRANTING card usually carries the
 * granted ability in its own `abilities` list, where nothing else can ever
 * fire it: a spell is never a unit in play). `text` is the clause as the
 * granting card prints it, for the text box; `from` names the granter.
 */
/**
 * CR 113.2 — A LAYER TIMESTAMP: `[major, minor]`, compared major first.
 *
 * `major` is the shared `nextId` clock (the one layer 2 and the copy layer
 * already sort by). An ENTITY's timestamp is `[its id, ∞]` — it arrived when
 * the clock read its id, after anything stamped at that reading and before
 * anything stamped later. A one-shot stamp is `[nextId, ++layerTick]`, which
 * orders it without taking an id. Only finite stamps are ever STORED (∞ does
 * not survive JSON), so entity timestamps are derived, never saved.
 */
export type Stamp = [number, number];

export interface GrantedText {
  card: CardName;
  via: 'ability' | 'augment';
  index: number;
  text: string;
  from: CardName;
  /** CR 712.2: when it was granted (a stripper takes only older text) */
  at?: Stamp;
}

/**
 * CR 710.1, 710.7: which half of a card a copied FACE contributes. A face that carries
 * `name` is a whole-identity replacement — the entity's game name, type line,
 * printed numbers and printed text all become the copied card's — and only
 * such a face may ever be `facesOf()[0]`.
 *
 * Ancient One's continuous projection is the ADDITIVE case: it contributes
 * `statics` / `activated` / `triggered` / `behavior` and NOTHING else, which is
 * why "I have all abilities of adjacent allies" never changes the Ancient One's
 * name or makes it a 3/3.
 *
 * `behavior` (CR 710.7) is the CATCH-ALL for every remaining channel a card can
 * radiate from play — `costMods`, `effectAttrs`, `amountMods`,
 * `modPermissions`, `playPermissions`, `mustBeTargeted` and the seven
 * `replace*` hooks. The owner, on Ancient One: *"it basically just copies the
 * whole text box of adjacent allies"*, and the ONE stated exclusion is
 * attributes, which is why `attrs` stayed a facet of its own instead of being
 * folded in here.
 */
export type CopyFacet =
  'name' | 'stats' | 'attrs' | 'statics' | 'activated' | 'triggered' | 'behavior';

/**
 * CR 710.1: one face worn by an entity — the serializable half of the copy layer.
 *
 * `seq` is a tick of the shared `nextId` clock, so two copies applied to the
 * same unit resolve LAST-WINS exactly the way `baseSet`/`baseSetSeq` does
 * against a continuous base-setter. Nothing here is an entity id and nothing
 * here is derived, so a state carrying copies replays bit-identically.
 */
export interface CopyRef {
  /** the card whose face is worn — resolved through the registry by NAME, so
   * a copy of a copy chains through this field (MTG's "copiable values"). */
  card: CardName;
  facets: CopyFacet[];
  /** 'regroup' is swept by CR 506.2 step 3 (Apex Prime); 'permanent' never lapses
   * (Borrower of Forms — "I BECOME an exact copy", and the live test that
   * pins it says so). */
  until: 'regroup' | 'permanent';
  /** the card that caused the copy, for the log and the text box */
  from: CardName;
  seq: number;
  /** CR 113.2, 113.2b / CT-341: the face's layer timestamp (E.stampNow, taken
   * as `seq` is), which orders a hidden step by initiative rather than by
   * click. The copy layer sorts by it; absent (a state saved before it) it
   * reads as `[seq, ∞]`, the clock order it always had. */
  at?: Stamp;
  /**
   * LAYER 1 OVERRIDE — this face's "printed" numbers, when they are not the
   * copied card's printed numbers.
   *
   * Only Borrower of Forms sets it, and only because its reminder text says
   * so verbatim: "(I copy all stat changes, counters, card text and mods)".
   * The stat CHANGES are copied, so the face is snapshotted at the target's
   * base stats (layers 1-2) rather than at the card's printed pair. Everything
   * else leaves it undefined and reads the real printed numbers, which is what
   * makes CR 802.9a {Unaware} read the copied face correctly.
   */
  printedStats?: [number, number];
  /**
   * CR 710.2 / CT-219 — the copied MODS, in the source's order: "I copy all stat
   * changes, counters, card text and mods". No mod ENTITIES are cloned
   * (`Entity.mods` stays untouched); the copy carries what they are, and
   * `E.composeParts` runs a copied GRAFT as part of the copied graft cause's
   * composite — RAQ "Borrower of Forms": "it inherits all of the combined
   * text", and a graft added to the copy later goes "only 'underneath'
   * original copied grafts".
   *
   * ⚠ CT-225 REVERSES the earlier copy ruling's Unstable half. The owner had
   * ruled "Inherit the mods text, but it IS Unstable … the copy is still
   * considered modded"; the RAQ write-up (the authority, owner 2026-10-09)
   * says a freshly resolved copy of a modded unit is NOT Unstable. So there
   * is no `modded` flag any more: the copy inherits the text and is not itself
   * modded. It becomes Unstable the ordinary way, when a real mod is applied.
   */
  mods?: { card: CardName; appliedAs: 'augment' | 'graft' }[];
  /**
   * The copied mods as the text box names them ("Graxxlid (augmented)") —
   * DISPLAY only. What the copied mods DO is read off `mods`: a copied graft
   * runs in `E.composeParts` (CR 722.8), and a copied augment's [Augment] box is
   * the copy's own text through `E.copiedAugments` (CR 710.2a).
   */
  modText?: string[];
}

/**
 * CR 303.11 — the whole BODY a spell unit enters play wearing, when it is not the
 * body its own card prints. Borrower of Forms is the only card that has one:
 * *"Erase target unit. I become an exact copy of that unit."*
 *
 * Everything here has to be in place BEFORE the `spawned` event fires, because
 * that event is the only moment the rest of the board gets to look. The face
 * carries the name, the text and the layer-1 numbers (`CopyRef.printedStats`);
 * the three numbers beside it are the parts of *"I copy all stat changes,
 * counters, card text and mods"* that are facts about the UNIT rather than
 * about its identity, and so cannot ride a face.
 *
 * Plain serializable data, for `StackItem`'s suspension reason: it is prepared while
 * the spell part runs and read a moment later in `E.afterParts`, with a
 * possible suspension and a structuredClone in between.
 */
export interface SpawnFace {
  copy: CopyRef;
  /** the copied unit's +1/+1 counters — real counters, put on the body */
  counters?: number;
  tempPower?: number;
  tempToughness?: number;
}

// ── battle ────────────────────────────────────────────────────────────

export type BattleStep =
  | 'declare' | 'attackWindow' | 'blocks' | 'blockWindow' | 'damageWindow' | 'afterWindow';

/** every BattleStep, in the order a battle round walks them */
export const BATTLE_STEPS = [
  'declare', 'attackWindow', 'blocks', 'blockWindow', 'damageWindow', 'afterWindow',
] as const satisfies readonly BattleStep[];

/** The combat-damage sub-steps, in the order they strike: [Swift] first, then
 * normal damage, then {Sluggish}. Named here, from the array, so the inline
 * `'Swift' | 'normal' | 'Sluggish'` unions it replaced cannot drift from the
 * order the engine runs them in. `'after'` (the after-combat tail the pump
 * resumes into) is NOT a sub-step and stays spelled where it is used. */
export const DAMAGE_SUBSTEPS = ['Swift', 'normal', 'Sluggish'] as const;
export type DamageSubStep = (typeof DAMAGE_SUBSTEPS)[number];

/** an FFA attack plan: for each unit or spell token sent, the seat it attacks */
export interface IntentPlan { sends: { id: EntityId; to: Seat }[]; /** in another seat's view: locked, contents hidden */ hidden?: true }

export interface BattleState {
  /** round 1: IT attacks into NIT's region; round 2: NIT (counter)attacks IT's region */
  round: 1 | 2;
  /** multiplayer (CR 903.5): every seat attacking in this region, in clockwise
   * order from the initiative player; absent in 1v1, where `attacker` is the one */
  attackers?: Seat[];
  /** multiplayer: who owns each attacking column, parallel to `columns`. One
   * attacker's columns are one formation, never adjacent to another's (CR 903.5a) */
  colOwner?: Seat[];
  /** multiplayer: attackers who have set their formation in the declare step */
  declared?: Seat[];
  /** multiplayer: formations set but not yet shown, until every attacker has set theirs (spec Q6) */
  pendingCols?: Record<number, EntityId[][]>;
  attacker: Seat;
  defender: Seat;
  region: number;
  step: BattleStep;
  /**
   * attacking columns, each [frontId, backId?].
   *
   * CR 602.5a: an entry may legitimately be EMPTY — a permanent "hole" in the line.
   * The Manual ("HOLD THE LINE"): an emptied column's neighbours close in to
   * fill the gap ONLY before blocks are declared; after blocks, columns never
   * move. So a column index is stable for the whole of combat, and mutable
   * only in the attack/block steps — where `E.repairFormation()` (a gap
   * closing) and `E.placeInFormation()` (a column opened on the left) are the
   * only two things allowed to change it, both through `E.rekeyColumns`.
   * Never cache a column index across either.
   */
  columns: EntityId[][];
  /** colIdx -> blocking column [frontId, backId?]. Key presence = sticky "blocked" flag.
   * CR 603.5a: the index is the ATTACK column's identity, and `repairFormation()` is
   * the only thing allowed to change it — atomically, for every entry at once.
   * CR 606.4: a SIDE-BLOCK (a blocker where no attacker is) is keyed at an empty
   * attacking column that `doDeclareBlocks` opens for it, so the defending
   * grid and the attacking grid stay one index space. */
  blocks: Record<number, EntityId[]>;
  /** units NIT sent out at block time — they attack in round 2 (1v1 battle, Manual p.20-21) */
  sentAttackers: EntityId[];
  /** round 2 after a round-1 battle: only these ids may attack (null = unrestricted) */
  attackerPool: EntityId[] | null;
  /** an attack was declared (gates "after combat" triggers) */
  happened: boolean;
  /** combat damage in progress: the next sub-step to run ('after' = run the
   * after-combat tail). Survives suspension: settle() resumes the pump once
   * decisions drain.
   *
   * ⚠ THE COMMENT HERE USED TO SAY triggers fired by a sub-step
   * "resolve IMMEDIATELY (special actions, no priority — R3) before the next sub-step".
   * That was the pre-trigger-hold engine, and it had already been wrong
   * for three weeks when report #165 found it. What is true now is in two places:
   * CR 608.9b holds the trigger queue across an UNSPLIT damage step (one batch,
   * drained after combat, respondable), and CR 608.3b hands priority over BETWEEN
   * sub-steps when the step is split — see `damageSubs` below. */
  damageStep?: DamageSubStep | 'after' | null;
  /** CR 608.3d: the sub-steps that actually have a column striking in them, fixed
   * ONCE when the damage step opens. Two or more of them means the step is
   * SPLIT: each is a real step, and priority is offered at every boundary
   * between two of them. Fixed once on purpose — a Swift unit dying in the
   * Swift sub-step must not retroactively make the battle unsplit and strand
   * the triggers its own death queued. Absent in states saved before split steps had windows,
   * which reads as "not split": the old behaviour, for an old game. */
  damageSubs?: DamageSubStep[];
  /** CR 608.3b: while `step` is 'damageWindow', the sub-step the pump resumes into
   * once both players pass and the stack is empty. */
  pendingSub?: DamageSubStep | 'after' | null;
  /** CR 608.6a (elective split): per-strike assignment plans for the sub-step
   * currently collecting or assigning, keyed `${sub}:atk|blk:${colIdx}`.
   * Filled one `decide` at a time while the pump is suspended (see the
   * 'combatAssign' suspension); consumed by the sub-step's assignment and
   * cleared before its commit. Absent in every state saved before the elective split existed —
   * and in any combat with no real split choice — which reads as "no
   * elections recorded": exactly right for both. */
  assignPlans?: Record<string, AssignPlan> | null;
  /**
   * CR 608.2e — which combat-damage sub-steps each column has STRUCK in this
   * battle, keyed `atk:${ci}` / `blk:${ci}`. The RAQ ("Swift/Normal/Sluggish"):
   * *"If a column dealt swift damage, it won't deal normal damage. If a column
   * dealt normal damage it won't deal sluggish damage"* — and the mark stays
   * with the COLUMN, through its Swift unit leaving, through it being emptied
   * and refilled. Re-keyed by `E.rekeyColumns` with `blocks`; a new battle
   * round starts without it. Absent in states saved before the struck mark existed: no column
   * has struck, the old behaviour.
   */
  struck?: Record<string, DamageSubStep[]>;
  /**
   * CR 606.4 — the attacking-column indices `doDeclareBlocks` opened EMPTY so a
   * side-block had a column to stand in (re-keyed by `E.rekeyColumns`). Only
   * the log reads it: a CR 602.5a hole's blockers "have nothing to fight" because
   * their attackers left; a side-block never had any.
   */
  sideCols?: number[];
}

/** CR 608.6a: one strike's recorded elective-split answers. `picks` are the chosen
 * pool amounts in ask order (front-to-back over the victims that carried a
 * real choice — with two-unit columns that is only ever the front); `def`
 * short-circuits the walk with the default front-to-back share instead. */
export interface AssignPlan { picks: number[]; def?: boolean }

// ── the stack ─────────────────────────────────────────────────────────

/** CR 403.6: a card sitting in someone's cache, addressed by its stable `uid`
 * (CachedCard.uid) rather than by index. The cache is PUBLIC information, so
 * BOTH players' caches are legal targets. */
export interface CachedRef { seat: Seat; uid: number }

/** CR 405.6: a card in a bin. A bin holds plain card NAMES, so two copies of one
 * card there are genuinely indistinguishable — the card name plus which copy
 * IS the whole identity, and no uid is needed (contrast CachedRef, whose
 * entries carry prophecies).
 *
 * `nth` is the 0-based occurrence among entries with that name, and exists so
 * a two-target spell can reach both copies of one card ("Recall up to two target
 * units in your bin"). CR 405.6b / CT-380: a ref names ONE copy and follows it.
 * This used to say a ref whose copy had left "simply slides to whichever copies
 * remain", because copies are interchangeable — and they are not: a copy can be
 * another player's card (CT-233's foreign table), and CR 405.6b says the effect
 * then finds nothing. `E.removeFromBin` re-indexes every live ref as a copy
 * leaves (`E.reindexBinRefs`): the leaving copy's refs become `nth: -1` (gone),
 * later copies' refs move down one. */
export interface BinRef { seat: Seat; card: CardName; nth?: number }

/**
 * CR 110.3d: a FORMATION — one player's whole side of the current battle's grid.
 *
 * RULED 2026-08-25 (owner): "target formation" is THE WHOLE SIDE — a player's
 * entire formation in that region, every unit arrayed there. Not a column.
 *
 * The formation is named by the SEAT that owns it (attacking columns for the
 * battle's attacker, blocking columns for its defender) rather than by a grid
 * snapshot, because the grid moves under it: CR 602.5 lets columns close up and
 * open while the battle runs, so a ref naming a column index would quietly
 * become a different formation between cast and resolution.
 *
 * It exists because Galactic Germination prints "Create a 1/1 unit for each
 * unit in target formation" and had no way to say so — it targeted a UNIT and
 * took the grid side containing it. That COUNTED right (and still does: making it a real target changes no count) but lied about everything else: nothing could redirect it
 * as a formation, nothing could read it as one, and the log said it had
 * targeted a unit.
 */
export type TargetRef =
  | { unit: EntityId }
  | { player: Seat }
  | { stack: number }
  | { cached: CachedRef }
  | { bin: BinRef }
  | { formation: Seat };

/**
 * One sub-effect of a stack item with its declared targets.
 * A plain spell has one part; a graft composite has base + one per graft mod,
 * top-to-bottom — the whole item resolves as ONE ability (Manual p.33).
 */
/**
 * CR 714.1 (CT-209) — A SOURCE'S LAST-KNOWN STATE.
 *
 * RAQ "[Solved] Dead Unit Effect on Stack", _passer: an effect "will remain on
 * stack and will try to resolve", Bellowing Boulder "will remember his last
 * state when it comes to resolving his effect", and "his effect will check BB
 * 'state/last known state' on resolution". Taken the instant a unit leaves
 * play, onto every stack item and waiting trigger whose source it is.
 */
export interface LastKnown {
  id: EntityId;
  /** the printed card, and the face it was showing (CR 201.5) */
  card: CardName;
  face: CardName;
  controller: Seat;
  region: number;
  /** its live attributes, column-shared ones included (CR 712.8a) */
  attrs: string[];
  power: number;
  defense: number;
  /** the formation it was standing in — "remember they were in formation" */
  formationSeat: Seat | null;
}

export interface EffectPart {
  /** registry lookup: which EffectDef runs (see cards/dsl.ts resolveEffectKey) */
  effectKey: string;
  targets: TargetRef[];
  /**
   * CR 704.5 (CT-208): the target slots found ILLEGAL as the item began to
   * resolve — still in play, but no longer something that slot may name (an
   * Ambush's ally stolen in response, a unit grown past "5 or less defense").
   * Judged once, by `E.markIllegalTargets`, and kept ON THE PART for the same
   * reason as `refundBudget`: a suspended resolution replays out of the item
   * and the verdict must be the one taken when resolution began, not a
   * fresh one after earlier parts have changed the board.
   */
  invalid?: number[];
  /** multi-target spec: the caster said "done" before reaching the max */
  targetsDone?: boolean;
  /** the mod entity this part came from (bounded budget bookkeeping, CR 109.9k) */
  fromMod?: EntityId;
  /** CR 109.9k: the augment MOD whose [Augment] text this base part is, when
   * that text is bounded. Its use is kept on the mod under the part's own
   * effectKey, so two copies of one [Augment] on a host have a use each. */
  budgetOn?: EntityId;
  /** CR 109.9k / CT-342: the budget key this part's use is kept under when it
   * is NOT `effectKey` — a copy's second copied box of one name
   * (`augment:<card>#<n>@<k>`, `graft:<card>@<k>`), an Ancient One's borrowed
   * text (`ao:…`). Refunds read it; `sameTrigger` ignores it. */
  budgetKey?: string;
  /** skip at resolution (bounded graft effect already used this turn, or a
   * cast-time [cost] on a Modular graft part that was unpayable — CR 724.4c) */
  spent?: boolean;
  /**
   * CARD-TODO #18 — this part's run said "I did nothing; give the [once] back".
   *
   * A `bounded` ability reserves its budget at COMPOSITION time (see
   * `E.composeParts`), which is also the re-entrancy guard and has to stay
   * there. But composition happens before the run has any chance to discover
   * that it can do nothing, so a trigger that was never even ASKED — Hexbane
   * Shiitake during the end-of-turn window — burnt its `[once]` anyway.
   *
   * RULED 2026-08-23 (owner): DECLINING NEVER SPENDS IT. Saying no to a "you
   * may" leaves the budget intact and the same trigger may ask again later the
   * same turn. `EffectCtx.refundBudget()` raises this flag and
   * `E.settleBudgetRefund` pays it out once the part has FINISHED.
   *
   * NARROWED THE SAME DAY by the designer (CR 109.9b): the reason the budget survives is
   * that the ability was DECLINED, not that it "did nothing". A bounded use is
   * spent by being activated or put on the stack, "regardless of if that
   * ability resolves or doesn't" — so a fizzle, a negation, and a run that was
   * used and found nothing to work on all SPEND it. This flag is for the one
   * shape CR 109.9b keeps: the player was offered the ability and refused, or no
   * offer could be made at all. 94-bounded-uses.test.ts guards both sides.
   *
   * ON THE PART, exactly like `StackItem.eraseSelf` and for the same reason: a
   * part can suspend mid-resolution and be replayed out of the serialised
   * suspension. `item` — and therefore `item.parts` — is what the
   * suspension carries, so the flag survives the round trip; and because the suspension
   * rolls the world back to the part BOUNDARY, a replay starts with the flag
   * clear and re-raises it only if it reaches the same branch again. That is
   * what makes the refund idempotent: it is paid once, after the last replay,
   * and a run that ends up doing something never raises it at all.
   *
   * "Emitted no event" is deliberately NOT the test. CARD-TODO #3's sweep gave
   * every one of these bail-out branches an announcement, which was the whole
   * point of it, so an event-count heuristic would refund nothing.
   */
  refunded?: boolean;
  /** receipt of the part's cast-time [cost] payment (CR 111.4): what was paid,
   * snapshotted at payment so the resolution can read it (e.g. Volatile
   * Toxicity's "X is the defense of the sacrificed unit"). One key per
   * CastCost kind; its PRESENCE is also how collectCastCosts knows the cost
   * is already settled and must not be charged twice on a replay. */
  costPaid?: {
    sacrificed?: { card: CardName; power: number; defense: number };
    /** 'payLife': the life actually paid (CR 111.4) */
    life?: number;
    /** 'gainDebt': the debt actually taken */
    debt?: number;
    /** 'discardCard': the cards discarded, in the order they were chosen */
    discarded?: CardName[];
    /**
     * 'sacrificeUnits': every unit sacrificed, snapshotted at payment.
     *
     * `counters` is `Entity.counters` RAW, and that is the ruling rather than
     * an implementation shortcut: counters NET (+1/+1 and -1/-1 cancel
     * pairwise — "if I have +1/+1 and -1/-1 on the 2 cards, what's the total
     * number?" → "0, they cancel out") and a temporary buff is not a counter
     * at all ("oh, no those are not counters"), so it cannot be reconstructed
     * from `effStats`. Deformant's "the total number of counters on us" reads
     * exactly this, summed over the list.
     *
     * `unit` is the entity id, so a resolution can tell WHICH unit each
     * receipt belongs to. Both are snapshots: the units are already dead by
     * the time the effect runs, and re-reading the board would find nothing.
     */
    sacrificedUnits?: {
      unit: EntityId; card: CardName; power: number; defense: number; counters: number;
    }[];
    /** 'removeCounters': how many +1/+1 counters came off, and from where */
    counters?: { unit: EntityId; card: CardName; n: number }[];
    /** 'eraseBin': the cards erased out of the bin, in the order chosen */
    erased?: CardName[];
    /** 'payMana': the mana actually paid for a printed "[x]" — which
     * under CR 705.3b IS what the ability cost, and (for `n: 'X'`) is its X. */
    mana?: number;
    /** CR 111.2 'recallUnit': the ally recalled to pay the cost, snapshotted at
     * payment — it is in a hand, not on the board, by the time this resolves. */
    recalled?: { unit: EntityId; card: CardName }[];
    /** CR 111.2 'eraseMod': the mod erased off the source to pay the cost. The
     * entity is GONE, so the receipt is the only record the resolution has. */
    erasedMods?: { mod: EntityId; card: CardName }[];
    /** CR 702.6b: a VARIABLE cast cost ('X') defines the spell's X — the number of
     * units actually paid. Read by the effect as ctx.x, which prefers this
     * over the item-wide mana X so a grafted rider paying its own variable
     * cost cannot collide with its carrier's. */
    x?: number;
    /** the payer said "that's enough" — the idempotence guard for a
     * variable cost, whose receipt is otherwise indistinguishable from a
     * partially-paid one across a replay. */
    xDone?: boolean;
  };
  /** {Modular}: the mods riding on this item, mirrored onto every part so the
   * resolution can read them out of EffectCtx (they are also on the item, for
   * the stack display) */
  mods?: CardName[];
  /**
   * CR 702.5 — a MODAL effect's chosen half ("[Put a -1/-1 counter on each enemy
   * or put a +1/+1 counter on each of your units]"), picked in the CAST
   * window by `E.collectModes` and read back at resolution as `ctx.mode`.
   *
   * Every caster-facing mode used to be a mid-resolution `ctx.choose`, which
   * meant the item sat on the stack with its mode UNKNOWN: the opponent spent
   * a card responding to a Burgeon whose half had not been declared, the
   * response resolved, and only then was the caster asked — with the option
   * labels recomputed off the post-response stats. That is free information
   * the opponent paid for. A mode is part of DECLARING the effect, exactly as
   * X, mods, targets and bracketed costs are (CR 702.3).
   *
   * ON THE PART, not the item, for the same reason `costPaid` is: a graft
   * composite can carry two modal parts (a Burgeon grafted onto a Burgeon),
   * and `part` is what the suspension carries. Its PRESENCE is the
   * idempotence guard — collectTargets re-runs from the top after every
   * answered decision — so a mode with nothing to choose between is recorded
   * as `null` rather than left undefined.
   *
   * NOT for a mode somebody ELSE picks. CR 702.5a's "unless its controller pays"
   * (Abduct) is the OPPONENT's decision, made when the effect reaches them;
   * CR 205.3b puts payment inside resolution. Nor for a
   * replacement-effect mode (Cosmic Conspirator), which is raised before the
   * thing it is about exists.
   *
   * ⚠ CR 205.3a leaves no room for the one carve-out that used to stand here — "each opponent
   * discards a [unit or spell]" (Void Memory), filed as the OPPONENT's pick
   * under CR 704.1a's not-a-target rule. A printed bracket is never theirs: the
   * owner of the effect picks the half, at cast, no exceptions. What CR 702.5a and
   * CR 205.3a, 205.3b actually divide is *bracket vs. no bracket*, not *caster vs.
   * opponent* — Abduct's ransom is unbracketed prose ("unless its controller
   * pays"), and the bracket is the marker for the thing the owner declares.
   */
  mode?: unknown;
  /**
   * CR 706.12: the entity this part acts on WITHOUT targeting it (`EffectDef.subject`),
   * chosen by `E.resolveStackAt` as the item begins to resolve and read back
   * as `ctx.subject`. `undefined` = not chosen yet (the idempotence guard);
   * `null` = there was nothing to choose from. Never set on the way to the
   * stack (report round 2026-10-16: the Wraith does not target, so nothing
   * is declared for it and nothing can fizzle it).
   */
  subject?: EntityId | null;
}

/**
 * CR 602.7a — an open spot in a formation, named in a way that SURVIVES the board
 * moving. A play-time placement is chosen at cast and taken at resolution, and
 * between the two a column can collapse (CR 602.5), widen, or lose the unit the
 * spot was measured against (CR 704.6b, 704.5). An index into a slot list would quietly
 * become a different slot; each of these is re-derived against a freshly
 * computed `E.formationSlots` and simply fails to match when it is gone.
 *
 *  · `end`    — a new column at the left or right end of the attacking line
 *  · `behind` — the back slot of the column that unit is standing in, alone
 *  · `hole`   — the front slot of an emptied column (a CR 602.5a hole)
 *  · `out`    — the printed "you MAY": played, but not into the formation
 */
export type FormationSpot =
  | { kind: 'out' }
  | { kind: 'end'; end: 'left' | 'right' }
  | { kind: 'behind'; unit: EntityId }
  | { kind: 'hole'; column: number }
  /** CR 607.2: in front of an UNBLOCKED attacking column, which this blocks
   * (`column` is the ATTACK column index). Only ever offered to the defender,
   * after blocks are declared. */
  | { kind: 'block'; column: number };

export interface StackItem {
  id: number;
  /** CR 803.5d: set only while this {Burst} token is being AIMED in an ordered
   * cast — the rest of the burst, so a target suspension resumes the burst
   * rather than committing this one item. Removed before the item commits. */
  burstRest?: { region: number; aimed: StackItem[]; remaining: EntityId[]; askLast?: true };
  kind: 'unit' | 'spell' | 'spellUnit' | 'spellToken' | 'virus' | 'triggered' | 'activated' | 'ambush';
  card?: CardName;
  label: string;
  controller: Seat;
  region: number;
  x?: number;
  negated: boolean;
  /** CR 722.6a: a graft composite whose grafted [cost] cannot be paid. Graft 101
   * point 11: "the whole Graft Effect won't go on the stack" — every part is
   * spent and `E.commitItem` never pushes or resolves it. */
  withheld?: true;
  parts: EffectPart[];
  /** CR 724.3 + {Modular}: mods applied to this card AS IT WAS PLAYED (Spellbind).
   * They are an additional CAST COST — paid before the item reaches the stack
   * — so they ride on the stack with the spell and a copy would copy them
   * (Caleb 2025-02-07). A graftable mod also contributes its [Switch] effect
   * as an extra part, exactly like a graft under a unit's graft cause.
   *
   * CR 724.2: ANY card may be applied, not just a graftable one (owner ruling,
   * 2026-08-23). A mod's type-line [Augment] attributes are donated to the
   * resolving effect via `E.stackModAttrs`; its text-box [Augment] abilities
   * donate nothing, because a spell has no body for them to live on. A card
   * with neither rides along inertly, which is legal and deliberate.
   *
   * Anything in this list makes the carrier {Unstable}: `payModularMod` stamps
   * `unstable` below, and the pile is ERASED rather than binned (Manual p.35 —
   * "even though mods can be applied from the bin, they are generally only
   * able to be applied once"). */
  mods?: { card: CardName; from: 'hand' | 'bin' }[];
  /** {Modular}: the caster said "no more mods" (or had none to offer) — the
   * cast-time collector is resumable, so it needs the stop flag in state. */
  modsDone?: boolean;
  /** CR 410.6: the ZONE this card was played out of. Set by doPlayCard ('hand'),
   * doPlayCached ('cache') and any future play-from-bin action, and carried
   * into the 'spellPlayed' / 'spawned' events so "when you play a card from
   * anywhere other than your hand" (Proph, Stalwart Sentinel) is a field read
   * rather than a log scan. Absent on items that are not a play (triggers,
   * activations, spell copies). */
  // CR 701.4a: `'deck'` joined the union. Tides of the Cosmos plays off the REVEALED
  // TOP OF THE DECK, and the owner's ruling is about where a play originates —
  // *"If it originates from the cache or bin or somewhere else, it's not played
  // from the hand."* Forcing that into one of the other three would make Proph
  // and Stalwart Sentinel read a lie rather than a blank.
  // CR 410.6a: `'play'` joined it. A spell TOKEN is cast from where it stands in
  // play — RAQ "[Solved] Spell Tokens vs Hand": *"Spell tokens are not in
  // hand … Playing spell token like Fireball will trigger Stalwart Sentinel."*
  // A spell token's cast was already a play (CR 702.7a); until then it carried no zone, and both
  // "from anywhere other than your hand" watchers read the blank as silence.
  from?: 'hand' | 'cache' | 'bin' | 'deck' | 'play';
  /** CR 602.7: for a card whose text is "you may PLAY me into an open spot in your
   * formation" (CardBehavior.playsIntoFormation) — WHERE it is being played,
   * chosen at cast like every other part of how a card is played (CR 702.3) and
   * taken at resolution, atomically with the spawn. Absent on every other
   * item, and absent even on this one when the caster has no formation to join
   * (nothing is asked). Contrast CR 602.6, where placement is an EFFECT resolving
   * and is chosen then. */
  formationSpot?: FormationSpot;
  /**
   * CR 702.3g — "As I am played, name a card" (The Everywhere,
   * `CardBehavior.namesAsPlayed`): the name the player chose while playing this
   * card, in the cast window. It is part of the play, so it rides the item onto
   * the stack (the opponent responds to a play whose name is already declared)
   * and `resolveItem` hands it to `E.spawnUnit`, which writes it to
   * `Entity.named` before the 'spawned' event exists. '' is "name no card".
   * Also the stage's idempotence guard: `collectTargets` re-runs from the top
   * after every answered decision. Absent on every other item.
   */
  named?: CardName;
  /** CR 602.6f — `formationSpot` names a slot of a formation the play's SOURCE
   * only remembers (it left play; CT-250, a dead Hooba-Pon), so the spot is
   * matched against that formation even when nobody is left standing in it.
   * Optional and additive: absent on every item saved before it existed. */
  formationRemembered?: true;
  /** CR 602.6e — WHOSE grid `formationSpot` names, when that is not the item's
   * controller's: "my formation" is the formation the play's SOURCE stands in,
   * and after Organic Exchange that can be the other seat's line (owner,
   * 2026-10-22: "Source's formation"). Optional and additive: absent means the
   * controller's grid, which is what every older item meant. */
  formationSeat?: Seat;
  /** CR 705.3: non-mana ACTIVATION costs that carry a CHOICE (which card to
   * discard, which unit to sacrifice), still to be paid. Collected in the cast
   * window — before the item reaches the stack — so nobody may respond between
   * an activation's cost and its effect. Atoms are popped as they are paid;
   * the list is deleted when it empties.
   *
   * CR 111.10: 'playSacrifice' is not an activation's cost but an IMPOSED
   * additional cast cost on the PLAY itself — "Cards your opponents play
   * during battle gain '[Sacrifice a unit]'" (Vengeance, CostMod.sacrifice).
   * Attached by playAtTiming with `n` = the summed count, paid by the paying
   * player's own picks through the same collector, mandatory once the play
   * is declared (castability already gated on it being payable). */
  pendingCosts?: {
    kind: 'discard' | 'sacrificeOther' | 'discardOrSacrifice' | 'playSacrifice';
    n: number;
    /** CR 111.2 (`AbilityCost.sacrificeNontoken`): "another NONTOKEN unit" —
     * narrows which units this atom may name, and what payability asks about. */
    nontoken?: true;
    /** CR 111.2 / CT-281: a 'discardOrSacrifice' atom whose printed line has no
     * "another" (`AbilityCost.another` unset) — the source may be sacrificed
     * to pay. Absent (every atom saved before it existed) = the source is
     * left out, as it always was. */
    orSource?: true;
  }[];
  /** CR 111.7: the choice-free half of an activation cost (mana, life, debt,
   * sacrifice-self), carried on the item so it can be charged AFTER the
   * ability's targets are chosen rather than at the moment of activation.
   * Deleted the instant it is paid, which is also the idempotence guard —
   * collectTargets re-runs from the top after every answered decision. */
  activationCost?: import('./cards/dsl.ts').AbilityCost;
  /** CR 111.4: receipt of the item-level activation costs above */
  paidCosts?: { discarded?: CardName[]; sacrificed?: CardName[] };
  /** CR 723.4: viruses augmented onto this item WHILE IT SAT ON THE STACK
   * (Caleb 2025-04-06: "In Battle, can you augment a spell with a virus …
   * Yes. This notably only works with attributes."). Only the donated
   * `augmentAttrs` do anything — a spell has no body for a static or a
   * triggered ability to live on (Caleb 2025-04-24). Distinct from `mods`,
   * which is the {Modular} CAST COST paid on the way to the stack: these were
   * applied afterwards, as a response, by either player. A carrier is MODDED,
   * so it is {Unstable} and its card never reaches a bin (CR 803.8f).
   *
   * `by` is who APPLIED it, which is not the item's controller when you virus
   * an enemy spell: the erased pile it lands in (CR 723.4b, zones follow the
   * player) and the applier of the mod it becomes on a spell unit's body.
   * `owner` (CR 102.4 / CT-343) is whose CARD it is, when that is not `by` — a
   * foreign-owned card applied out of the applier's own hand, bin or cache.
   * Optional/additive: absent = `by` owns it, as every older entry meant. */
  augments?: { card: CardName; by: Seat; owner?: Seat }[];
  /**
   * CR 803.8c, 724.5: this card is {Unstable}. A STAMP, not a derivation, and TWO
   * cards write it:
   *
   *  · CR 803.8c — it was played from a zone that makes it Unstable (today, out of a
   *    bin under Abyssal Evocation). It rides onto the spawned body of a spell
   *    UNIT played this way (Entity.unstable), which is the edge Spell
   *    Excavation's own note left open.
   *  · CR 724.5 — a {Modular} mod was applied to it as it was played. Stamped in
   *    `payModularMod`, at CAST, before the item ever reaches the stack: a
   *    modded card is Unstable (Manual p.35), and stamping at the moment of
   *    modding means every exit — resolution, CR 704.6 fizzle, negation — reads one
   *    flag rather than re-deriving the same fact three times.
   *
   * `augments` (CR 803.8f) is the THIRD way in and is derived rather than stamped,
   * so `dischargeItem` and `negate` check both this flag and that list.
   */
  unstable?: boolean;
  /**
   * CR 102.5a (CT-245): the card's OWNER, present only when it is not the
   * controller — a card an effect plays out of another player's zone (Wake the
   * Dead's "any bin"). The body it resolves into is spawned with this owner
   * (and dies to its CONTROLLER's bin, CR 400.4). Optional and additive: an
   * item without it is owned by its controller, which every older item was.
   * CR 102.4 / CT-233: the same field carries a card played out of a hand,
   * bin or cache where another player owned it, and a card that goes to a bin
   * off the stack keeps it there (PlayerState.foreign). CR 102.4 / CT-343: on a
   * kind 'virus' item, the owner of the Virus card, which the mod it becomes
   * keeps (Entity.owner) while its controller is the applier.
   */
  owner?: Seat;
  /**
   * CR 710.8 — this item is a COPY of a spell (Earthbound Replicator, Maelstrom
   * Charger), not the spell itself. It is a real stack item: respondable,
   * negatable, targetable as an effect.
   *
   * RAQ "[Solved] Earthbound Replicator. No, it's not infinity" (_passer):
   * *"Copy is new spell effect on stack"* and *"Copy spell is not a token."*
   * — hence a genuine `StackItem` of the ORIGINAL's kind carrying this flag,
   * rather than a reused `spellToken` kind.
   *
   * WHAT THE FLAG BUYS, and it is one thing: **a copy has no card.** The card
   * is still the original's, sitting on the stack underneath it (or already in
   * a bin). So every disposal path has to be told that this item's `card`
   * names what it is a copy OF and is not an object it may move:
   * `dischargeItem` bins nothing, `negate` bins nothing, `itemIsUnstable`
   * cannot erase a card that does not exist, `disposeItemMods` does not erase
   * the ORIGINAL's mods a second time, and `EffectCtx.eraseSelf()` — "Erase
   * me." on Suspend / Temporal Rift — correctly does nothing at all.
   *
   * IT IS ALSO NOT PLAYED, which is the other half of the same RAQ: *"He
   * copies only PLAYED non-unit Spells. This means targeting him with copy he
   * created is possible, but he won't make 2nd copy, since 1st copy wasn't
   * 'played'. Sorry. No infinite loop there."* So a copy fires no
   * `spellPlayed` and no `cardPlayed`, bumps no `spellsPlayed:` ledger and
   * spends no play discount — `E.pushSpellCopy` bypasses `commitItem` and
   * pushes. It DOES dispatch `targeted` for its own targets: a copy that
   * points at your unit is targeting it, whoever put it there.
   */
  copy?: boolean;
  /**
   * CR 702.3g — the answers to every AS-YOU-PLAY option offered against this play
   * (`CardBehavior.asYouPlay`; Maelstrom Charger is the only card printing one
   * today). Collected in the cast window, LAST, by `E.collectAsYouPlay`.
   *
   * ON THE ITEM for `formationSpot`'s and `mode`'s reason: the collector is
   * resumable — `collectTargets` re-runs from the top after every answered
   * decision — so where it had got to has to be serializable state and not a
   * local. `asked` is the idempotence guard and holds `${anchorId}:${face}`
   * keys, NOT card names: an Ancient One projecting a Charger's face is a
   * second, separate offer made by a different body (RAQ: *"This works with
   * Ancient One adjacent to Maelstrom Charger"*), and one anchor can in
   * principle carry two faces that both print an option.
   *
   * `copies` is what the accepted options BOUGHT: one entry per copy owed,
   * materialised by `E.pushSpellCopy` only once the original is on the stack,
   * so the copy lands ABOVE it (RAQ: *"above original spell effect"*) and
   * resolves first. `aim`/`targets` are the printed "you may choose new
   * targets for the copy", asked in this same window so that the opponent's
   * first response window sees a fully declared copy (CR 710.8a).
   *
   * ⚠ NOT cloned onto a copy by `pushSpellCopy`: these are facts about a PLAY,
   * and a copy is not played.
   */
  asYouPlay?: {
    asked: string[];
    copies: {
      /** the anchor that paid — for the log, and it may be dead by now */
      by: EntityId;
      /** the face the option was printed on (Ancient One projects it) */
      via: CardName;
      /** undefined = not yet asked; 'keep' = the original's targets ride */
      aim?: 'keep' | 'new';
      targets?: TargetRef[];
      done?: boolean;
    }[];
  };
  /**
   * The printed "Erase me." clause — Collect Remains,
   * Suspend, Temporal Rift.
   *
   * A resolving spell is disposed of by `E.dischargeItem` AFTER its effect has
   * run, so a self-erase cannot erase a card that is still on the stack: it has
   * to REDIRECT that disposal. This is the redirect. `EffectCtx.eraseSelf()`
   * raises it while the effect resolves, and `dischargeItem` sends the card to
   * the erased pile (CR 407.1) instead of the bin.
   *
   * ON THE ITEM, not on a field of the engine, because the whole game is
   * `seed + actions` and a resolution can suspend mid-part: the flag has
   * to survive being structuredCloned into the suspension and replayed out of
   * it, and anything living outside GameState would not.
   *
   * NOT `unstable`, which is next door and looks like the same thing. CR 803.8k's
   * Unstable is a STAMP on the object — a virus rode it, or it was played out
   * of a bin — and it therefore survives negation and fizzling, which is
   * exactly why `dischargeItem` erases a negated carrier. "Erase me" is an
   * INSTRUCTION in the effect text, so it only exists once the effect has
   * actually resolved. Two different reasons, two different log lines.
   */
  eraseSelf?: boolean;
  /**
   * CR 708.9: what this item's resolution has created so far, for the
   * replacements that act on "each unique token you created" — the unique
   * tokens each Automaton of Abundance has copied (keyed by the holder and
   * face), and the order answers given for the creation (CR 708.4a). The
   * effect is the batch, not the part: Caleb, RQ 1358924537160536247, an
   * Omniwield Evoker grafted with three creators makes one creation. Written
   * when a part finishes, so a part that suspends and replays starts from
   * what the parts before it left. Optional and additive; absent = nothing yet.
   */
  tokenMemo?: { copied: Record<string, string[]>; order: Record<string, string> };
  /**
   * CR 713.3a (owner, 2026-11-13, report #390): the deaths this item's finished
   * parts have DECIDED (a {Deadly} hit, the collapsed and Pure readings) and not
   * yet disposed — nothing dies while an effect resolves, so they wait for the
   * one check `resolveParts` runs once the whole item has resolved. Written when
   * a part finishes, like `tokenMemo`, so a suspension carries them; absent =
   * none. A unit that has left play by then (a later part recalled it) is skipped.
   */
  doomed?: { unit: EntityId; msg: string; data?: Record<string, unknown> }[];
  /**
   * CR 802.21b, 713.3a: the item's KILL DIFF — the units in play (id, controller)
   * when it began to resolve, and the source's attributes then — kept only
   * when those attributes carry a kill rider ({Reaping}, {Afflicting}); absent
   * when they do not. One diff for the whole item, closed after its one death
   * check, so a kill an earlier part caused is still this effect's kill.
   */
  killDiff?: { before: [EntityId, Seat][]; attrs: string[] };
  /**
   * CR 303.10 — "…gains control of me" on a SPELL UNIT: the seat the body ENTERS
   * under. `afterParts` spawns it as this seat's unit and keeps `controller`
   * (the caster) as its OWNER, which is exactly CR 102.5's owner≠controller split.
   *
   * The same shape as `eraseSelf` directly above, raised by
   * `EffectCtx.spawnUnder()` while the spell part runs, and ON THE ITEM for
   * the same suspension reason: a part may suspend mid-resolution and be replayed out
   * of the serialised suspension, and `item` is what the suspension carries.
   *
   * WHY IT IS NOT A HANDOVER. Hush Mush used to spawn under its caster and
   * change hands from its own `spawned` trigger. That intermediate state is
   * observable — every "whenever another ally spawns" watcher the CASTER
   * controls fires on a body that was never meant to be theirs (report #96,
   * Flourishing Flora). One spell resolution, one controller: the body has to
   * arrive already theirs, so there is no window to observe.
   *
   * Absent on every item whose body enters under its own controller, which is
   * all of them but this one. Per ITEM, so two copies resolving in one region
   * cannot share an answer.
   */
  spawnUnder?: Seat;
  /**
   * CR 303.11 — *"I become an exact copy of that unit."* on a SPELL UNIT (Borrower
   * of Forms): the BODY the spell unit enters play wearing.
   *
   * `spawnUnder` directly above answers "whose is it?"; this answers "what is
   * it?", and for exactly the same reason and in exactly the same place. The
   * body is spawned by `afterParts`, after every part has run, so an effect
   * cannot reach it; raised by `EffectCtx.spawnWearing()` while the spell part
   * runs, and ON THE ITEM so it survives a suspension round trip.
   *
   * WHY IT IS NOT A TRIGGER. Borrower of Forms used to park the copied face on
   * a per-REGION ledger (`copyParks`) with the copied numbers on `bof:*`
   * battle counters, and claim both from the body's own `spawned` trigger. The
   * body therefore ENTERED as a plain 2/2 Borrower of Forms and became the
   * copy a whole resolution later: the textbook CR 109.3a case, Nectar Ridge
   * Oracle's *"when an ally with greater defense than power spawns"*, read the
   * wrong body, and the caster was asked to order the copy trigger against
   * every other ally-spawn trigger it raced. One spell resolution, one body.
   *
   * The ledger was also a COLLISION: keyed by region and not by caster, two
   * Borrowers resolving in one region before the first's trigger resolved shared
   * one slot — the second ate the first's face and both sets of copied
   * counters, and the first body stayed a Borrower of Forms for good. Per ITEM,
   * that cannot be expressed.
   */
  spawnWearing?: SpawnFace;
  /** triggered/activated: source entity (may be gone by resolution) */
  sourceId?: EntityId;
  /** CR 720.6d: carried over from PendingTrigger — the MOD ENTITY whose donated
   * [Augment] text is resolving, so "my other Augments" can exclude exactly
   * one entity (itself) by id rather than by card name. */
  selfModId?: EntityId;
  /** virus: host target */
  hostId?: EntityId;
  /** CR 723.4: virus — the STACK ITEM this virus is being augmented onto, when its
   * host is a spell rather than a unit. Exactly one of hostId / hostStack. */
  hostStack?: number;
  /** CR 109.3a, 109.3b event snapshot for triggered abilities (amounts still read live state) */
  event?: EngineEvent | null;
  /** CR 714.1: the source's last-known state, stamped when it left play (CT-209) */
  lastKnown?: LastKnown;
}

/** CR 110.10a: the part index a Virus item's HOST answers to in the target-slot
 * questions (`targetSlots`, `slotCandidates`, `canFillSlot`, `setSlotTarget`).
 * A Virus item carries no parts — its one target is `hostId` / `hostStack` —
 * so the host is slot (HOST_SLOT, 0). */
export const HOST_SLOT = -1;

// ── decisions (docs/04 decision-point model) ──────────────────────────

export type DecisionKind =
  | 'targets'        // choose a target for a part of a pending cast/trigger
  | 'orderTriggers'  // order your simultaneous triggers (CR 706.5)
  | 'electricPath'   // choose next unit for electric excess (CR 802.17) — options are RAW ENTITY IDS
  | 'formationSlot'  // CR 602.6, 602.7: which open formation slot a unit joins (values are NOT entity ids)
  | 'payOrDecline'   // "unless its controller pays [x]" (CR 111.9)
  | 'mode'           // which half of a modal effect (CR 702.5, EffectPart.mode)
  | 'assignDamage'   // CR 608.6a: elective combat-damage split over a column's victims
  | 'number';        // CR D7.2a: TYPE A NUMBER — `choice` IS the value, not an index
  // (graft insert position rides on the graft ACTION itself, not a decision)

/** every DecisionKind (see PHASES for why a runtime copy exists) */
export const DECISION_KINDS = [
  'targets', 'orderTriggers', 'electricPath', 'formationSlot', 'payOrDecline', 'mode', 'assignDamage', 'number',
] as const satisfies readonly DecisionKind[];

/**
 * CR D7.2a — the range a `kind: 'number'` decision will accept.
 *
 * ⚠ THIS KIND CHANGES WHAT `Action.choice` MEANS, and that is exactly why it
 * is a kind of its own. For every other DecisionKind `choice` is an INDEX into
 * `options`; for `'number'` it is **the number itself**, and `options` is
 * EMPTY so that no caller can read an index out of it by habit. A decision
 * kind is a CONTRACT about what its values mean, and the last time one was
 * reused loosely — `electricPath`, whose values are raw entity ids, beside
 * `formationSlot`, whose values are slot indexes — the client pinged the wrong
 * units and it read to the player as "placement isn't working".
 *
 * WHY it exists: "Predict your life total" (Prediction Prophet) takes ANY
 * number. An option list is finite, so the menu ran `0 … life + 5` and a
 * prediction further above where you stand could not be entered at all. The
 * owner's standing steer (2026-08-24) is that cards are literal and open —
 * *"Don't assume that cards are limited, they're designed to be open ended…
 * It's not on rails"* — so an arbitrary cap is precisely the narrowing that
 * steer forbids, and the answer is a real numeric entry, not a bigger guess.
 *
 * `legalActions` cannot enumerate an unbounded range, so — exactly as
 * `pickOrder` already does for permutations — it offers REPRESENTATIVES and
 * `apply()` validates any value in range the client builds.
 */
export interface NumericEntry {
  /** smallest accepted value (inclusive) */
  min: number;
  /** largest accepted value (inclusive), or `null` for "no ceiling at all" */
  max: number | null;
  /** where a client's dial starts, and the value the prompt is anchored on
   * ("where you stand now"). Always inside [min, max]. */
  suggest: number;
  /** how the client labels the suggestion, when it is worth naming */
  suggestLabel?: string;
}

export interface DecisionOption {
  label: string;
  /** payload the UI/fuzzer sends back as the choice */
  value: unknown;
  /** when the option IS a card (hand looks, deck tops, bin picks), its name —
   * the client renders the real scan instead of a text label */
  card?: CardName;
  /** CR D7.1: this option is LEGAL but is a known trap — taking it makes the
   * effect a guaranteed no-op. The text is already appended to `label`, so a
   * client that ignores this field still shows the warning; the field exists
   * so a client that cares can STYLE it as a warning rather than as prose.
   * Never a prohibition: the option is offered and may be taken. */
  warning?: string;
  /**
   * CR D2.8 / BL-30 — this option is LEGAL and probably a MISCLICK: the client
   * should ask before taking it. The text is the question to ask.
   *
   * The owner, 2026-08-26: *"there are many cards in the game that you can
   * TECHNICALLY point at several of your own units (Fight, Organic Exchange).
   * We shouldn't stop that from happening, they're legal targets, but it might
   * be nice to add a small warning … (Did you mean to target allies with this
   * spell? Yes or No, rechoose targets)."*
   *
   * ⚠ A SECOND FIELD RATHER THAN A SECOND MEANING FOR `warning`, and the two
   * are genuinely different questions. CR D7.1's warning says *this will do
   * nothing* — a fact about the effect, shown as prose beside an option a
   * player may well want anyway. This says *you may have clicked the wrong
   * thing* — a guess about the PLAYER, which is only worth making if something
   * interrupts them. Folding them together would have put a confirm dialogue
   * in front of every CR D7.1 option that has never needed one.
   *
   * ⚠ AND IT IS NOT APPENDED TO `label`, which is where the warning's label convention had
   * to be broken. `server/rooms.ts::referenceKey` records a `decide` by its
   * chosen options' LABELS, so text moved into a label re-keys every saved
   * game holding that decision and replay-room.ts reports the cosmetic change as
   * divergence — the same trap `count` documents two fields up. The client is
   * the only reader and reads this field.
   *
   * NEVER A PROHIBITION. The option is offered, it is legal, and answering
   * "yes" resolves it exactly as it would have resolved without this field.
   */
  confirm?: string;
  /** CT-307: what the `confirm` is about, when it is not BL-30's misclick
   * guess. 'noop' — the pick is legal and the effect will do nothing with it
   * (a change-the-targets card aimed at an effect with nothing to change). The
   * client words its buttons by it; absent means the BL-30 ally question. */
  confirmWhy?: 'noop';
  /** HOW MANY objects this one option stands for. Only set where the menu
   * deliberately collapses indistinguishable copies into a single row — today
   * that is the bin (CR 405.6: a bin holds bare card names, so `{erase: name}`
   * names the card and two rows reading "The Foretold" would be the same
   * option twice).
   *
   * The count is NOT in `label`, and that is deliberate: `referenceKey`
   * (server/rooms.ts) records a `decide` by its chosen options' labels, so
   * moving the count into the label would re-key every saved game holding one
   * of these decisions and report cosmetic drift as replay divergence.
   *
   * Playtest report DWYV/2026-08-27: a two-card bin drew ONE scan with nothing
   * saying so, which reads as "there is one card here". The owner picked twice
   * to make it register, paid X = 2 on a scenario built to test X = 1, and the
   * branch under test never ran. */
  count?: number;
  /**
   * Report #107 — WHERE on the board this option puts a unit, for a
   * `kind: 'formationSlot'` decision. DISPLAY ONLY: the client draws a drop
   * target on the line instead of a button in the top bar, because with only
   * `label` prose it could not do that even in principle — the data was not
   * there.
   *
   * ⚠ THE ANSWER NAMESPACE IS UNCHANGED AND MUST STAY UNCHANGED. CR 602.6's
   * `placeInFormation` is still answered by the option's INTEGER INDEX
   * (`value`), which is what `server/rooms.ts` `referenceKey` and the replay-room.ts
   * forensic stack key every saved game's `decide` on. Nothing may read this
   * field to RESOLVE an answer; it is a second, redundant spelling of the same
   * option, carried so a client can point at it. (CR 702.3e's own ask already sends
   * the spot as its `value`; there it is set to the same thing, so every
   * formation ask has one payload shape.)
   */
  spot?: FormationSpot;
}

/**
 * CR 102.3a, 102.3b: one choice ALREADY MADE in the effect that is asking now —
 * the earlier players' picks when an effect has each player choose in turn.
 *
 * Owner, 2026-11-01 (the rules channel's answer): "Hidden information stays
 * hidden (all you know is that your opponent made a choice), but open
 * information is known by both players for the choice."
 *
 * So the engine classifies, and the classification is the card's: a question
 * declares `info: 'open'` (dsl.ts `EffectCtx.choose`) when what it picks among
 * is open information — units in play, a bin, a public cost — and anything
 * else is hidden. A HIDDEN pick is recorded as `{ seat, open: false }` and
 * NOTHING ELSE: the option is never copied into the state, so no view of it,
 * redacted or not, can carry what was picked. Display only — nothing may read
 * this to resolve an answer.
 */
export interface EarlierPick {
  /** who made the choice */
  seat: Seat;
  /** CR 102.3b: open information — `option` says what was picked */
  open: boolean;
  /** the option picked — present only when `open` */
  option?: DecisionOption;
  /** the question's kind, so a client can place `option` on the board */
  kind?: DecisionKind;
}

export interface Decision {
  id: number;
  seat: Seat;
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  /** CR 102.3b: the choices already made in this same effect, in the order they
   * were made (see `EarlierPick`). Absent when this is the effect's first. */
  earlier?: EarlierPick[];
  /** multi-pick decisions (orderTriggers) expect an array of option indices */
  pickOrder?: boolean;
  /** BL-25/CR D7.2: this decision takes COUNTERS off something, and this is the
   * most one pick of it may take — the number a client's quantity stepper
   * maxes out at and its "All" button jumps to. Set by the engine (never
   * recomputed client-side: `E.counterPickMax` reads the same `counterPool`
   * the payability check does, so the two cannot drift). Absent on every
   * decision that is not about a quantity of counters. */
  counterMax?: number;
  /** CR D7.2a: present on exactly the `kind: 'number'` decisions, and on nothing
   * else. See `NumericEntry` — it is the whole question, because `options` is
   * empty and `choice` is the value. */
  numeric?: NumericEntry;
  /** "Choose up to two with total cost [8] or less" (Wake the Dead, Tides of
   * the Cosmos): this question is one pick of a small SET the card asks for
   * one at a time. See `PickSetHint`. Absent on every other decision. */
  pickSet?: PickSetHint;
  /** "Choose a pile" (Big Glimpse Card's caster, CT-549 / report #360): the
   * cards in each pile, `piles[i]` being what option `i` takes. DISPLAY ONLY —
   * the client draws the piles as cards with a button under each, and the
   * answer is still option `i`'s index, so the log is unchanged. Present only
   * when it has exactly one entry per option. Absent on every other decision. */
  piles?: CardName[][];
}

/**
 * The owner, 2026-09-28: Wake the Dead should be a picker that shows both bins
 * and collects the whole set at once, not a menu per pick.
 *
 * DISPLAY ONLY. The engine still asks one question per pick and every answer
 * is still an option INDEX, so the action log and every saved game are
 * unchanged — the client collects the set, then answers the questions in a
 * row. Nothing may read this to RESOLVE an answer; `options` is the question.
 */
export interface PickSetHint {
  /** the mana still to spend on THIS pick (the card's cap less the picks made).
   * Absent when the set has no mana cap — Big Glimpse Card's split (CT-539),
   * where only `max` limits it. */
  budget?: number;
  /** how many of the set are already chosen */
  picked: number;
  /** the most the set may hold */
  max: number;
  /** how the client lays the options out: 'bins' splits them by the bin they
   * sit in (option value `"<seat>:<binIndex>"`), 'reveal' is one row, 'split'
   * is two piles — the chosen cards are pile 1, every other card pile 2
   * (Big Glimpse Card, CT-539: the player moves cards between them freely) */
  group: 'bins' | 'reveal' | 'split';
}

/** Why the engine is paused, and how to resume. All serializable data. */
export type Suspension =
  | {
      /** collecting cast-time decisions for a stack-item-under-construction:
       * choose X (stage 'x'), apply a {Modular} mod (stage 'mods'), pay a
       * part's [cost] (stage 'cost'), or — the default, stage absent — pick a
       * target (CR 702.3: X, mods and bracketed costs are all chosen and paid AT
       * CAST, before the item reaches the stack) */
      type: 'cast';
      item: StackItem;
      partIndex: number;
      targetIndex: number;
      /** what to do once every part has targets */
      then: 'push' | 'resolve';
      /** rest of a multi-item cast chain (Burst tokens) */
      moreItems: StackItem[];
      /** 'itemCost' (CR 705.3): an ITEM-level activation cost that carries a choice
       * (StackItem.pendingCosts), as opposed to 'cost', which is a PART's
       * bracketed [cast cost] (EffectDef.castCost).
       * 'formation' (CR 702.3e): WHERE a "play me into an open spot in your
       * formation" card is being played — part of the play, so part of the
       * cast window, and the answer rides on the item as `formationSpot`.
       * 'mode' (CR 702.5): WHICH HALF of a modal effect ("[… or …]"), answered
       * onto `parts[partIndex].mode` — declared before the item reaches the
       * stack so the opponent can see what they are responding to.
       * 'asYouPlay' (CR 109.6): a cost-shaped, NON-STACK, optional decision that
       * ANOTHER card in play offers while this one is being played ("As you
       * play a nonunit spell, you may sacrifice me…" — Maelstrom Charger).
       * The LAST stage of the window, so everything else about the play is
       * declared before it is asked; the answers land on
       * `StackItem.asYouPlay`, and `E.applyAsYouPlay` reads them back.
       * 'asPlayed' (CR 702.3g): a choice the card BEING PLAYED offers as it is
       * played ("As I am played, name a card" — The Everywhere,
       * `CardBehavior.namesAsPlayed`); the answer lands on `StackItem.named`. */
      stage?: 'x' | 'mods' | 'cost' | 'itemCost' | 'formation' | 'mode' | 'asYouPlay' | 'asPlayed';
    }
  | {
      /** CR 803.5d: an ordered {Burst} cast — which of the group's REMAINING tokens
       * resolves next. `aimed` are the ones already picked and aimed, in
       * resolve order; the decision's options are `{ unit: id }` for the
       * tokens still on the board. */
      type: 'burstPick';
      seat: Seat;
      region: number;
      then: 'push' | 'resolve';
      aimed: StackItem[];
      remaining: EntityId[];
      /** set by a `firstPick` cast: the last token is asked for too, never
       * placed for the caster (owner, report #322) */
      askLast?: true;
    }
  | {
      /** CR 706.12: which entity an UNTARGETED effect acts on (`EffectDef.subject`),
       * asked as `item` — still on top of its stack — begins to resolve. Raised
       * before anything in the resolution happens, so it carries no snapshot
       * and rewinds nothing: the other seat may act through it in deployment
       * (CR 507.5a). doDecide records the answer on the stack item with this
       * id and resolves it. */
      type: 'subject';
      item: StackItem;
      partIndex: number;
    }
  | {
      /** ordering simultaneous triggers for one seat (CR 706.5) */
      type: 'orderTriggers';
      seat: Seat;
    }
  | {
      /** CR 708.4a: WHICH replacement effect applies next, where two or more
       * apply to one event and the order changes the outcome (two Oorblaks,
       * two Counter Thieves, Skittering Blight beside another rot
       * replacement). Raised from a SEAM — a combat-damage sub-step
       * (`scope: 'combat'`) or the start-of-deployment rot step (`'rot'`) —
       * that runs outside any resolving part. The seam REWINDS the world to
       * its own start before it suspends, so this carries no snapshot and the
       * state on the table is the one from before the damage: doDecide records
       * the answer in `GameState.replaceOrders[key]` and re-runs the seam,
       * which finds it and goes on (the same from-scratch re-entry as
       * 'combatAssign'). Inside a resolving part the question is a plain
       * `ctx.choose` ('resolve') instead. */
      type: 'replaceOrder';
      scope: 'combat' | 'rot';
      seat: Seat;
      key: string;
    }
  | {
      /** CR 608.6h: collecting one striking column's ELECTIVE damage split, one
       * victim at a time, before the sub-step assigns anything. `key` names
       * the strike (`${sub}:atk:${ci}` / `${sub}:blk:${ci}`) in
       * `BattleState.assignPlans`; the `decide` answer lands there and the
       * damage pump re-runs the collection pass, which either asks about the
       * next victim or finds every plan complete and lets the sub-step
       * assign. Same discipline as 'orderTriggers': the suspension is raised
       * BEFORE anything is mutated, so the replay is a from-scratch re-entry,
       * not a rollback. */
      type: 'combatAssign';
      seat: Seat;
      key: string;
    }
  | {
      /** CR 111.10g, 111.10h: Crevice Lurker's pay-to-trigger gate — `trigger` has been
       * taken off the triggerQueue and waits on its controller's
       * payOrDecline answer: pay `tax` and it goes to the stack, decline and
       * it simply does not happen (its bounded [once] handed back,
       * CR 109.9b). Plain serializable data like every arm here, so the
       * pending question survives a JSON round-trip and a replay. */
      type: 'payTrigger';
      trigger: PendingTrigger;
      tax: number;
    }
  | {
      /** mid-resolution choice (CR 802.17 electric, CR 704.1a payments): replay item.parts[partIndex]
       * with answers filled in until it completes without suspending */
      type: 'resolve';
      item: StackItem;
      partIndex: number;
      answers: Record<string, unknown>;
      pendingKey: string;
      /**
       * The rest of a multi-item cast chain ({Burst} tokens) and the `then`
       * `castChain` was running it with. castChain keeps the unstarted items in
       * a local, and a PartChoice thrown out of the FIRST item's resolution
       * abandons that local — so without these two the chain's tail was simply
       * lost. Carried from commitItem → resolveItem → resolveParts onto the
       * suspension, and doDecide's resolve branch runs `castChain(moreItems,
       * then)` once the resumed item has finished, exactly where castChain's
       * loop would have picked up.
       *
       * Optional: a suspension saved before these existed has neither and
       * resumes exactly as it always did (the item alone); and a 'resolve'
       * suspension raised from OUTSIDE a chain (resolveTop, a trigger resolving
       * inline in settle) carries none either.
       */
      then?: 'push' | 'resolve';
      moreItems?: StackItem[];
      /**
       * The state the replay restarts FROM, kept here instead of being
       * applied the instant the part suspends.
       *
       * `ctx.choose` is not a coroutine: it throws, and the part is re-run from
       * the top with the recorded `answers`. That needs the world back at the
       * part boundary, and until playtest round 15 the rollback happened AT
       * THE SUSPENSION — which meant the state published while a player was
       * being asked something showed NOTHING of the resolution so far. "During
       * the resolution of Insidious Invitation, I should have seen what my
       * opponent played … I couldn't see anything until I declined" (UFAB,
       * 2026-08-22): the caster's unit was not in play and the draw had not
       * happened, because both had just been rolled back.
       *
       * So the rollback moved to RESUME (E.resumeResolve). The state that sits
       * on the table while the question is open is the real, partly-resolved
       * one; this snapshot is what the engine quietly rewinds to the moment the
       * answer arrives. Engine-internal and completely unredacted — server/
       * view.ts strips it before any client sees a suspension.
       *
       * Optional: a suspension serialized before round 15 simply has no
       * snapshot, and E.resumeResolve replays from wherever it is — exactly the
       * old behaviour, which is what those states were saved under.
       */
      snapshot?: GameState;
      /**
       * How many events THIS part has already emitted onto the table. The
       * replay deterministically re-emits every one of them before it reaches
       * the answered choice, so resolveParts drops that many from the front of
       * the replay's output and the log never doubles.
       */
      shown?: number;
    };

// ── events ────────────────────────────────────────────────────────────

export type EventType =
  | 'phase' | 'turn' | 'draw' | 'draft' | 'recycle' | 'resourceActivated'
  | 'spawned' | 'died' | 'despawned' | 'erased' | 'eliminated' | 'intentsRevealed'
  | 'spellPlayed' | 'stackPushed' | 'resolved' | 'negated' | 'fizzled'
  // CR 108.1a: "when a CARD is played". `spellPlayed` is the NARROW event and keeps
  // its exact meaning (spell / spell unit / spell token); `cardPlayed` is the
  // wide one and fires ALONGSIDE it for the kinds that are a CARD being
  // played — spell, spell unit, {Battle} unit and Ambush. NOT a spell token
  // ("Tokens are NOT cards", owner 2026-08-24) and NOT a mod application
  // (CR 701.2a). Signal-only: `msg` is '' because every play already announces
  // itself on `spellPlayed`/`spawned`, so this adds no log line.
  | 'cardPlayed'
  | 'triggered' | 'targeted' | 'modApplied' | 'grafted'
  | 'attackDeclared' | 'blocksDeclared' | 'attacked' | 'blocked'
  | 'combatDamage' | 'afterCombat'
  // CR 608.8a: ONE SEAT'S FACE DAMAGE FROM ONE COMBAT SUB-STEP — the event every
  // "when my column deals combat damage to a player" clause is really about.
  // `lifeLost` used to stand in for it and could not: a hit the rot hooks
  // REPLACE (Blightsea Polyp's "as 1 rot") costs no life, so no `lifeLost`
  // fires at all, and Caleb ruled 2024-10-24 that a replaced hit still counts
  // as DEALT. Emitted per victim seat per sub-step whenever any of the
  // attacker's columns dealt face damage, replaced or not, with
  // `{ seat, by, n, why: 'combat', hits }` — `hits` is engine.ts's
  // `FaceDamageHit[]` breakdown and `n` is the damage DEALT, which is not the
  // life lost. Signal-only (`msg` is ''): the loss, or the replacement, has
  // already announced itself.
  | 'combatFaceDamage'
  | 'damage' | 'lifeLost' | 'lifeGained' | 'tokenCreated' | 'statChanged' | 'countersChanged'
  // Light & Dark player counters and the trash zone-change (CR 112.15, 801.2)
  | 'rotGained' | 'debtGained' | 'debtPaid' | 'trashed'
  // CR 112.15: the two player counters going the OTHER way (Burn the Blight,
  // "Remove all counters from units and players"). Fired by E.loseRot /
  // E.loseDebt with `{ seat, n, total }` — `n` is how much actually went,
  // after the clamp at zero — so a card watching a player's counters can see
  // them leave as well as arrive. NOT scaled by an AmountMod: the owner ruled
  // that "Resonater says 'put on'", and a removal is not putting on.
  | 'rotLost' | 'debtLost'
  // CR 708.8: counters REMOVED from a unit (Burn the Blight, Sarcophage, Celestial
  // Fluxmorph, a "[Remove X +1/+1 counters]" cost, the FROM side of a move).
  // Fired by `E.removeCounters` with `{ unit, n, removed, total, by? }` — `n`
  // signed as on 'countersChanged'. A separate event so that no "when counters
  // are PUT on" listener (Blightshell, Custodian, Mycelion) hears a removal.
  | 'countersRemoved'
  // CR 402.4, 706.6a: ONE OR MORE CARDS ENTERED A HAND. Fired by `E.toHand` — the one
  // hand-entry point every route in the tree now goes through (a draw, a
  // recall out of play, a bin recursion, a pull off the stack, an uncache,
  // and a card taken out of an opponent's hand) — with
  // `data: { seat, from, cards, card, n }`, plus `unit` when the move is a
  // recall (so "one or more OTHER cards" can exclude the carrier) and `token`
  // for CR 410.5b's hand window. `seat` is the hand that was ENTERED, never the
  // card's owner and never the mover.
  //
  // ⚠ A MULTI-CARD MOVE IS ONE EVENT, exactly as a multi-card 'draw' is
  // (`n` carries the count), because the three cards that read it print
  // "whenever ONE OR MORE other cards enter a player's hand".
  //
  // Signal-only (`msg` is ''): every call site already announces itself in its
  // own words. Dispatched only during battle, for the reason `draw` gives.
  | 'handEntered'
  // Light & Dark cache zone (CR 403.1, 801.9, 803.7). 'prophecyFulfilled' and 'glimpsed' are
  // LOG-ONLY: they are emitted from sweep points (startTurn, endBattleRound)
  // that are not inside a settle() window, so they deliberately do not fire
  // triggers. 'cached' and 'prophesied' do dispatch to listeners.
  | 'cached' | 'prophesied' | 'prophecyFulfilled' | 'glimpsed'
  // CT-302 / report #219: cards off the top of a deck REVEALED by a card that
  // is not the Glimpse keyword (Tides of the Cosmos "Reveal the top eight
  // cards of the deck", Big Glimpse Card "Reveal the top 7 cards of the
  // deck"). Same shape as 'glimpsed' plus the card that did it:
  // `{ seat, n, cards, source, chooser? }` — `seat` is whose deck, `chooser`
  // the seat whose decision already shows these cards as scans (so the client
  // does not pop a second copy at them); absent when nobody is asked. The
  // message is the log line the site always printed, unchanged. PUBLIC, by
  // analogy with CR 402.2a (a revealed hand "shows it to every player") and
  // CR D6.2c (glimpsed cards are public). LOG-ONLY like 'glimpsed': `E.ev`
  // dispatches nothing, so no card hears it. Inside a hidden step it is held
  // for the recap like every other event (CR D6.2). Emitted by the card's own
  // `g.ev` (a literal message, so the log census in ui/test/244 reads it).
  | 'revealed'
  // CR 504.6, 507.4: the two turn-structure seams that had no dispatched event. Both are
  // fired inside a proper settle() window, so they DO trigger cards.
  // 'endOfHaste' fires while hasteDone still describes the step that is
  // closing (before it is nulled and before the CR 803.7g prophecy sweep reads the
  // mana tally); 'startOfDeployment' fires AFTER CR 507.4's rot damage has settled.
  | 'endOfHaste' | 'startOfDeployment'
  // CR 112.13d: a card's `replaceRotDamage` hook consumed a player's rot damage.
  // Fired by E.replaceRotDamage the moment a hook returns true, INSIDE
  // rotDamage()'s settle() window, so the replacement can put a real triggered
  // effect on the stack instead of having to finish inline: the hook's
  // signature has no EffectCtx and no ctx.choose, which is exactly why
  // "put that many -1/-1 counters on TARGET unit instead" (Beyond, Codex
  // Incarnate) had nowhere to ask its question. `data` carries `seat` (who
  // would have taken it), `n` (how much was replaced), `card`, and `unit` —
  // the ANCHOR entity, so a `self: true` listener on the replacing card
  // matches and nobody else's does.
  | 'rotReplaced'
  // CR 405.7: a card LEFT a player's bin. Fired by E.removeFromBin — the ONE choke
  // point every bin removal in the tree goes through — with
  // `data: { seat, card, reason }` (`seat` = the bin's owner, `reason` a short
  // verb like 'recalled'/'erased'/'cached'/'modded' (an augment or graft
  // applied out of the bin) for anyone reading the event
  // stream). A bulk sweep (Finality, Reality Siphoner, Zephyrzoa) fires it
  // once PER CARD, back-to-front. `msg` is '' on purpose: every removal site
  // already announces itself in its own words, so this is a signal-only event
  // (the harness keeps empty messages out of the game log — the stackFlash
  // precedent).
  | 'leftBin'
  // a unit (or a spell token) CHANGED CONTROLLER. Fired by
  // `E.giveControl` — the one control-change primitive every card routes
  // through (CT-38) — with `data: { unit, card, from, to, region }`, where
  // `region` is where the unit stands AFTER the move, so the CR 601.1d scoping in
  // fireEvent hands it to both present seats' listeners and to nobody else.
  // It carries the log line the primitive used to emit as plain `info`, so
  // this is not a signal-only event: the message is unchanged.
  //
  // ⚠ It fires only when something really changed hands. The two "nothing
  // changes hands" branches (the unit is gone, or the seat already controls
  // it) still emit `info` and dispatch nothing, because no controller changed.
  // Nothing in the pool listens for this YET — it was added WITH CT-38's three
  // fixes, which is what makes it testable rather than untested surface.
  | 'controlChanged'
  | 'regroup' | 'endOfTurn' | 'gameOver' | 'info'
  // CLIENT-ONLY, and the one event with no log line of its own (msg is ''):
  // an item that resolved with no response window ever gets to sit on the
  // stack, so the client would never see it there. This carries the whole
  // StackItem, snapshotted the instant before it resolves, so ui/flash.ts can
  // put it on the visual stack for a beat. Nothing in the rules reads it, and
  // the empty message keeps it out of the game log (harness.ts / view.ts).
  | 'stackFlash';

/** Engine events double as the game log: every one carries a rendered message. */
export interface EngineEvent {
  type: EventType;
  msg: string;
  data?: Record<string, unknown>;
}

// ── actions ───────────────────────────────────────────────────────────

/**
 * WHICH ability list an `activateAbility` addresses — the other half of
 * `abilityIndex`, which indexes into whatever this names.
 *
 *   undefined                the unit's own `abilities`, read off its IDENTITY
 *                            face (CR 710.1): the copied card when it is wearing
 *                            one, its own card when it is not.
 *   'augment'                the same face's text-box [Augment] clause, which
 *                            is live when the card is played normally.
 *   { mod }                  text donated by that augment mod. A mod is never
 *                            copied, so this arm always means the mod's own
 *                            physical card.
 *   { face }                 CR 710.7: a face that is NOT the identity one — one
 *                            being projected onto the unit right now ("I have
 *                            all abilities of adjacent allies", Ancient One).
 *                            `text: 'augment'` selects that face's
 *                            `augmentText` instead of its `abilities`, which
 *                            is how a neighbour's augment-donated ability is
 *                            addressed at all. CR 710.2a: `{ face, text: 'augment' }`
 *                            also names an augment mod a COPY copied (Borrower
 *                            of Forms) — no entity exists to put in `{ mod }`,
 *                            so the mod's card name is the address.
 *   { face, text?, copy: k } CR 109.9k, 710.2d, 710.7 / CT-342: the k-th
 *                            (k >= 1) box of that name and text the unit has —
 *                            a second Ancient One neighbour's, a second
 *                            augment on one neighbour, a second augment a copy
 *                            copied. Each box has its own [once]
 *                            (`<prefix>:<card>#<n>@<k>`, see
 *                            `E.activatedBoxes`); without `copy` the address
 *                            means box 0, exactly as before the field
 *                            existed.
 *
 * ⚠ ADDITIVE, and it has to stay that way: the first three arms are byte for
 * byte what they always were, so an action log recorded before the `{ face }`
 * arm existed still parses and still replays identically. Nothing that was
 * previously expressible changed shape, and `text` is omitted for the common
 * `abilities` case so a new log stays minimal too.
 *
 * `pushActivatedOptions` (the offer) and `activationSource` (the accept) in
 * apply.ts BOTH derive this from `E.facesWith(u, 'activated')` (and, CR 710.2a,
 * `E.copiedAugments(u, 'activated')`) and must keep
 * agreeing — the fuzzer's "legalActions lied" invariant is the guard.
 */
export type ActivateVia =
  | 'augment'
  | { mod: EntityId }
  | { face: CardName; text?: 'ability' | 'augment'; copy?: number };

/**
 * CR 703.2a / CT-253 — KEEP PRIORITY, AS A PROPERTY OF THE ACTION.
 *
 * The Manual (p.30): a player who acts may keep priority and take further
 * actions before passing. Owner, 2026-10-22: follow the Manual, with the
 * client passing for you as before unless you ask to hold ("auto-pass, hold
 * to keep" — Ctrl, or the hold toggle on the battle bar).
 *
 * So the ask rides on the action itself. ABSENT (every action logged before
 * 2026-10-22, and every action sent without the ask): priority goes to the
 * other seat after a push exactly as it always did, so an old log replays
 * byte for byte. `true`: the actor's own non-trigger items pushed by this
 * action keep priority with the actor (`E.pushItem`), who must act again or
 * pass. A cast that suspends for its targets keeps the ask until it lands
 * (`GameState.holdPriority`). Accepted only on the action types in
 * apply.ts's `HOLD_PRIORITY_ACTIONS`, and only in battle: anywhere else it is
 * refused. The owner, 2026-10-22: "you CANNOT hold priority during
 * Deployment. The stack technically only exists for triggers during
 * deployment" (CR 507.5, 703.7).
 *
 * NOT in `legalActions`: it is an option every listed action takes, never a
 * second copy of each one.
 */
export interface HoldPriorityAsk { holdPriority?: true }

export type Action = ActionBody & HoldPriorityAsk;

type ActionBody =
  | { type: 'recycleForResource'; seat: Seat; handIndex: number; element: ResourceKind }
  | { type: 'activateResource'; seat: Seat; index: number }
  /** planning: swap an ACTIVE Prismite for a resource of any element, or a
   * Shard (CR 106.8a, 106.8d) — never another Prismite */
  | { type: 'exchangePrismite'; seat: Seat; index: number; element: ResourceKind }
  | { type: 'donePlanning'; seat: Seat }
  /** draft step (mode 'draft'): commit the hand↔pack merge. packIndices are
   * indices into the merged pile hand.concat(pack) — exactly pack.length of
   * them (normally 10) go back to the pack; the rest become the new hand. */
  | { type: 'draftCommit'; seat: Seat; packIndices: number[] }
  /** haste step (between planning and battle): done playing haste cards */
  | { type: 'doneHaste'; seat: Seat }
  /** constructed draw phase (Manual: "draw 4 cards, then select 2 cards from
   * their hand and put them on the bottom of the deck in any order"): the
   * chosen hand indices go to the bottom of YOUR deck in the order given */
  | { type: 'bottomCards'; seat: Seat; handIndices: number[] }
  /** mode 'ambush': play a [Battle] Ambush card during battle (recall target
   * ally, take their position) paying printed.ambush instead of the card cost.
   * mode 'discardMe' (CR 111.12): pay the printed "1 Discard me" cost line and
   * discard the card from hand — which TRASHES it, firing its own "when I am
   * trashed" trigger (Dropslime, Nothyr).
   * `eraseGrant` (CR 504.7): this haste-step play is funded by a grantor card in
   * the seat's OWN bin ("play a unit as if it had [Haste] by erasing me as an
   * additional cost" — Writhing Host). No bin index rides on the action:
   * every grantor is a fungible copy of one card, so apply re-finds the first
   * (E.binHasteGrantorIndex) and erases it when the play's costs are paid —
   * a stale index cannot desync a replay. */
  | { type: 'playCard'; seat: Seat; handIndex: number; mode?: 'ambush' | 'discardMe'; eraseGrant?: boolean }
  /** Prophesy: cache a card with a printed prophecy banner, paying the banner's
   * cost — mana spent, affinity required (CR 803.7d) — during deployment, or the
   * haste step for a [Haste] banner (CR 803.7b). `from` is 'hand' unless
   * the card itself says otherwise ("I can be prophesied from your bin" —
   * Angel of Anguish, CardBehavior.prophesyFromBin), or 'cache' for a card
   * under a live glimpse permission (CR 803.7c: "as if it was in your hand"). */
  | { type: 'prophesy'; seat: Seat; from: 'hand' | 'bin' | 'cache'; index: number }
  /**
   * CR 405.9: play a spell out of your OWN bin, under a permission granted this
   * battle ("In this battle, you may play spells from your bin" — Abyssal
   * Evocation). Its own variant, following `prophesy`'s precedent, rather than
   * a loosened `playCard`: `playCard` means "out of your hand" everywhere in
   * the engine, replay corpus included, and widening it would silently
   * re-index every saved game's hand plays.
   */
  | { type: 'playFromBin'; seat: Seat; binIndex: number }
  /** CR 803.7h, 403.3a, 403.3c: play a card out of your cache. Legal only with permission — a
   * fulfilled prophecy (free, ignoring affinity) or a glimpse-style
   * play-until-end-of-turn stamp (pay the mana, ignore affinity). Normal
   * TIMING still applies: it is played "as if it were in your hand".
   *
   * CR 403.3b: the cache plays like the hand for EVERY play mode, so the hand's
   * alternative modes ride here as OPTIONAL fields — additive only, because
   * `playCard` means "out of your hand" in every saved log and must never be
   * re-indexed or reinterpreted. Absent = the plain release every log written
   * before the cache gained the hand's modes holds, which therefore replays unchanged.
   *  - `mode: 'ambush'` — the [Battle] Ambush mode (playCard's `mode` twin).
   *    "Discard me" has no twin: discarding is a HAND action (CR 403.4).
   *  - `eraseGrant` — the CR 504.7 erase-funded haste-step play (playCard's twin).
   * The CR 803.2b haste GRANT needs no field: a plain release already goes through
   * `playAtTiming`, which asks `E.mayPlayAtHaste` with `from: 'cache'`. */
  | { type: 'playCached'; seat: Seat; index: number; mode?: 'ambush'; eraseGrant?: boolean }
  /** `ordered` (CR 803.5d): the caster chooses the {Burst} group's RESOLVE order,
   * one token at a time, aiming each as it is picked — first picked resolves
   * first. Absent = the older fixed entity-id order, which is what every
   * action logged before 2026-10-01 replays as. The client always sends it.
   * `firstPick` (with `ordered`; owner, report #322, 2026-11-03): the token
   * clicked to cast the group IS the first pick, and every later pick is
   * asked — the last one too. Absent = the 2026-10-01 flow (first pick asked,
   * the last one placed), which every ordered action logged before it replays as. */
  | { type: 'castSpellToken'; seat: Seat; entityId: EntityId; ordered?: boolean; firstPick?: boolean }
  /** see ActivateVia. abilityIndex indexes the resolved list. */
  | { type: 'activateAbility'; seat: Seat; entityId: EntityId; abilityIndex: number; via?: ActivateVia }
  // CR 507.2: 'cache' is a legal mod source — "you CAN augment or graft from cache"
  // (Caleb 2024-12-02), paying the mod's normal cost; a FULFILLED prophecy on
  // the cached card makes it free instead (Caleb 2024-12-03).
  // CR 723.4: `hostStack` aims a Virus at a SPELL ON THE STACK instead of a unit.
  // Exactly one of the two is given; the virus goes on the stack above its
  // host and resolves first, like any other response.
  | { type: 'augment'; seat: Seat; from: 'hand' | 'bin' | 'cache'; index: number; hostId?: EntityId; hostStack?: number }
  | {
      type: 'graft'; seat: Seat; from: 'hand' | 'bin' | 'cache'; index: number; hostId: EntityId;
      /** insert position in the host's mod stack: 0 = directly under the base … mods.length */
      position: number;
    }
  | { type: 'declareAttack'; seat: Seat; columns: EntityId[][]; spellTokens?: EntityId[] }
  /** CR 905.2 (free-for-all): this seat's attacks, committed hidden; `sends` lists
   * each unit or spell token that attacks and the neighbour it attacks */
  | { type: 'declareIntents'; seat: Seat; sends: { id: EntityId; to: Seat }[] }
  | {
      type: 'declareBlocks'; seat: Seat; blocks: Record<number, EntityId[]>;
      /** counterattackers sent out with the block declaration (1v1 battle rule) */
      send?: EntityId[];
      /**
       * CR 610.3 — the spell tokens riding out WITH those counterattackers, named
       * in the same field, with the same meaning, as `declareAttack`'s.
       *
       * Playtest report #67 (game GETD, 2026-08-22): *"What happened to
       * Rashi's Poison tokens here? She just wanted to bring them with her
       * attackers but they somehow went onto the stack"*. `declareAttack` has
       * always had this field and `declareBlocks` had not, so the client had
       * nowhere to put them and the only remaining use for a token was to cast
       * it where it stood — which is action 94 of that game, three Poison 1s
       * fired into a region everything had just left.
       *
       * Optional, and the two lists are simply concatenated on the way in, so
       * every saved game that put a token in `send` (which `apply` has always
       * accepted, even though nothing ever offered it) replays unchanged.
       */
      spellTokens?: EntityId[];
    }
  | { type: 'passPriority'; seat: Seat }
  | { type: 'doneDeploying'; seat: Seat }
  | { type: 'decide'; seat: Seat; choice: number | number[] }
  /** CR 104.4: give up. A real action so it lands in the log, replays with the
   * game, and reaches the result record the same way a lethal blow does.
   * Deliberately NOT in legalActions — it is never a move to consider, only
   * one to choose, and the fuzzer must never wander into it. */
  | { type: 'concede'; seat: Seat }
  /* ── BL-06: THE FOUR TEST-MODE CHEATS ───────────────────────────────────
   *
   * They are ACTIONS, and that is the whole design. The engine is a pure
   * reducer and replay/undo/the fuzzer all rest on that; a sandbox that
   * reached in and mutated a room's state out of band would break replay for
   * the one mode most likely to be used to reproduce a bug report. In the log
   * they rebuild with the game like anything else.
   *
   * ⚠ Every one of them is refused unless `GameState.sandbox` is true, and
   * that flag is set at DEAL TIME (server/scenarios.ts `dealSandbox`) — never
   * by an action. So no sequence of actions can turn an ordinary game into a
   * sandbox, and a log full of these replayed against a normal deal is refused
   * from the first one rather than quietly rewriting somebody's game.
   *
   * Like `concede`, none of them is in `legalActions`: they are never a move
   * to consider, and the fuzzer must never wander into them. */
  /** put any registered card into your hand, your board, or your bin. `to:
   * 'play'` needs a card with a body — a spell has none, and is refused by
   * name rather than spawned as an empty one. */
  | { type: 'sandboxSpawn'; seat: Seat; card: CardName; to: 'hand' | 'play' | 'bin' }
  /**
   * SET your open mana pool: `pool[kind]` open resources of each kind, and
   * nothing else.
   *
   * A set rather than an add, and the pool is REBUILT in a canonical kind
   * order (apply.ts `SANDBOX_KINDS`) rather than in the order the record's own
   * keys happen to arrive in. `PlayerState.resources` is indexed by
   * `activateResource` / `exchangePrismite`, so its order is part of the
   * board: deriving it from a fixed list makes the same action produce the
   * same array whatever a client's JSON did with the key order.
   */
  | { type: 'sandboxResources'; seat: Seat; pool: Partial<Record<ResourceKind, number>> }
  /** set a life total (a sandbox is dealt on 1000, and this is how you get
   * back there — or down to 3 to watch something lethal land) */
  | { type: 'sandboxLife'; seat: Seat; life: number }
  /**
   * Close the step the table is waiting on, FOR BOTH SEATS, until the phase
   * moves — so a solo sandbox can walk into deployment or into battle without
   * a second player and without a legal play to make.
   *
   * ⚠ It does NOT assign `phase`. server/scenarios.ts's `Scenario.prologue`
   * records why: "`GameState.phase` is not a knob, it is the consequence of
   * the actions taken to reach it, and assigning it directly would leave
   * `battle`, `priority`, `hasteDone` and the segment key describing a game
   * that never happened." This takes the real step-closing actions instead,
   * chosen out of each seat's own `legalActions`, so every trigger and every
   * end-of-step really runs. It stops the moment a decision opens: a question
   * is the human's to answer, not a step to skip.
   */
  | { type: 'sandboxAdvance'; seat: Seat }
  /**
   * BL-46 — AN AGREED FIX ("Beta: propose a fix"). One seat proposed an edit
   * to the board, the other agreed, and the server logged it as this action.
   *
   * The owner, 2026-10-16: *"Assuming both players agree, it doesn't change
   * anything in the game. it'll only be used to solve broken engine/game
   * issues"* — the case was a draw that did not happen, twice, in a game
   * that "would have been 100% normal if they could have just given
   * themselves a card".
   *
   * An ACTION, for BL-06's reason: replay, undo, the restore and the record
   * all rest on "seed + actions reproduces this game", and an edit made out of
   * band would break exactly the game somebody is most likely to replay.
   *
   * ⚠ THE GATE IS THE SERVER, NOT THE ENGINE, and the difference from the
   * sandbox is deliberate. The engine must ACCEPT a logged amend on every
   * replay of an ordinary game, so it cannot refuse one by the kind of room.
   * What stops a client minting one is that server/main.ts refuses any
   * `amend` arriving on a socket's `action` message: the only thing that
   * builds one is the server's own accept path, after the OTHER seat agreed
   * (server/test/486 is the negative test). `seat` is the proposer — whose
   * cards a `move` names — and `by` the seat that agreed.
   *
   * Like `concede` and the sandbox cheats, never in `legalActions`.
   */
  | { type: 'amend'; seat: Seat; by: Seat; edit: AmendEdit };

/**
 * BL-46 — what an agreed fix may change (the owner's v1 list, 2026-10-16):
 * either seat's life, either seat draws N, one of the PROPOSER's own cards
 * moved between hand / bin / cache / deck top / deck bottom, a unit taken off
 * the board. Every edit is QUIET (no triggers fire for it). Adding a card from
 * nothing and putting one onto the board are not in v1.
 *
 * `card` rides with each index or id as a check: the edit names the card the
 * proposer was looking at, and the engine refuses it if that is no longer
 * what sits there.
 */
export type AmendEdit =
  | { kind: 'life'; target: Seat; life: number }
  | { kind: 'drawCards'; target: Seat; n: number }
  | { kind: 'move'; from: AmendSource; index: number; card: CardName; to: AmendDest }
  | { kind: 'unit'; id: EntityId; card: CardName; to: AmendUnitDest };
export type AmendSource = 'hand' | 'bin' | 'cache';
export type AmendDest = 'hand' | 'bin' | 'cache' | 'deckTop' | 'deckBottom';
export type AmendUnitDest = 'hand' | 'bin' | 'deckBottom';
export const AMEND_SOURCES = ['hand', 'bin', 'cache'] as const satisfies readonly AmendSource[];
export const AMEND_DESTS = ['hand', 'bin', 'cache', 'deckTop', 'deckBottom'] as const satisfies readonly AmendDest[];
export const AMEND_UNIT_DESTS = ['hand', 'bin', 'deckBottom'] as const satisfies readonly AmendUnitDest[];

// ── the whole game ────────────────────────────────────────────────────

/** The shape of a stored GameState: a live room resumes from one (server/rooms.ts).
 * Bump it when a field is renamed, changes meaning, or a required one is added —
 * not for an optional field whose absence reads as the old behaviour. */
export const STATE_SCHEMA = 1;

export interface GameState {
  /**
   * BL-06 — this game was dealt as a TEST-MODE SANDBOX, and the four
   * `sandbox*` actions are legal in it.
   *
   * Set once, at the deal (server/scenarios.ts `dealSandbox`), and never by an
   * action: a room's state is a function of `(seed, mode, els, decks, deal id,
   * actions)`, so a sandbox is a property of the DEAL the way a scenario board
   * is. Every deal site routes through `dealScenario`, so the flag comes back
   * on a rebuild, a forensic replay and a stats fold alike — which is what
   * lets a sandbox game replay like any other game.
   *
   * Additive/optional: absent on every state serialized before it existed, and
   * absent on every ordinary game.
   */
  sandbox?: true;
  seed: number;
  rngState: number;
  actionCount: number;
  turn: number;
  phase: Phase;
  /** end-of-turn is in progress: EOT triggers ran, the turn flip is pending.
   * Lets a mid-EOT decision suspension resume into the turn flip (settle()
   * finishes it) instead of stranding the game — found by the fuzzer. */
  turnEnding?: boolean;
  initiative: Seat;
  /** null while the game goes on, and in a drawn game (phase 'gameover', CR 104.1b) */
  winner: Seat | null;
  nextId: number;
  /** CR 113.2: the minor half of a `Stamp`, ticked by every one-shot timestamp
   * (a strip, a temporary grant). Never an entity id, so stamping moves no
   * id a saved game's actions refer to. Absent = 0. */
  layerTick?: number;
  /**
   * CR 113.2b: the hidden simultaneous step the timestamp clock is in, opened
   * by the first stamp taken in it (`E.stampSegment`). Every stamp taken in it
   * has major `base` (the clock when it opened) and a minor above `t0` that puts
   * the initiative player's stamps before the other player's, whatever order
   * they were made in; `hi` is the highest minor handed out. Absent outside one.
   */
  stampSeg?: { key: string; base: number; t0: number; hi: number; int: Seat };
  mode: GameMode;
  /** multiplayer setup (spec 27): 'ffa' at three or more seats. Absent = a
   * two-player game, which runs exactly as it always has. */
  setup?: 'ffa';
  /** CR 905.2 (FFA intents): each living seat's committed attack plan for this
   * turn's battle, null while still deciding. Present only during the intents
   * step. The server hides every other seat's plan until all have locked. */
  intents?: (IntentPlan | null)[] | null;
  /** CR 505.4a (multiplayer): the region battles still to fight this battle phase,
   * in resolution order (clockwise from the initiative player's left). */
  battleQueue?: number[];
  /** the order seats went out, first out first (multiplayer placings) */
  outOrder?: Seat[];
  /** the elements in this game (draft: the trio) — what a draft deals and what the
   * resource menus lead with. NOT a limit on resources: any of the seven may be
   * recycled or exchanged into (BL-44, `offElements` in apply.ts); the menus keep
   * the ones outside this list behind "more…" */
  elements: Element[];
  /**
   * CR D6.14b, mode 'constructed' ONLY: the elements each seat's DECK is built from —
   * `deckElements[seat]` is the union of `getCard(n).factions` over that seat's
   * decklist, in the canonical `ALL_ELEMENTS` order.
   *
   * ⚠ THIS IS A PRESENTATION HINT, NOT A RULE. Ledger #63 (GETD, 2026-08-22):
   * "In constructed, the resource options from recycling and prismites should
   * be limited just to the elements that are in your deck. No need to put the
   * whole list for every single game when they're not relevant." — and it is a
   * MENU complaint, so it gets a menu answer. `legalActions` still offers all
   * seven, `doRecycleForResource` and `doExchangePrismite` still accept all
   * seven, and every saved game therefore still replays: nothing that was legal
   * became illegal.
   *
   * That restraint is load-bearing, not caution — BL-44, the owner, 2026-09-19:
   * *"it's technically legal to make a Fire resource, even if you don't have
   * any Fire cards in the deck […] we should be faithful to the game."* Making
   * an off-element resource is a legal play in its own right, whatever is in
   * the deck, so the client should DEFAULT the menu to this list and keep the
   * other elements reachable.
   *
   * ⚠ THIS USED TO CITE REAP THE DUE — "mono-light and scales off DARK
   * affinity, so a mono-light deck running it must still be able to take dark
   * resources or the card is blank". That was never true of the card: the
   * oracle file mis-transcribed its light pip as [d] and the example inherited
   * the error (corrected at source 2026-09-20; see
   * 309-element-identity.test.ts). The BEHAVIOUR was right for the reason
   * above and has not changed; only the example was wrong.
   *
   * Absent in 'shared' and 'draft': shared plays all seven, and draft already
   * narrows `elements` to its trio, so a second narrowing would be noise. A
   * client reading this must fall back to `elements` when it is undefined.
   *
   * Additive/optional — states serialized before the field existed simply lack it.
   *
   * ⚠ OPEN, and shipped the conservative way: is a constructed deck's element
   * identity PUBLIC at game start? Right now this field is not redacted, so
   * BOTH seats can read both entries. See CR D6.6e (still open); one line in
   * server/view.ts makes it owner-only if the owner rules it private.
   */
  deckElements?: Element[][];
  sharedDeck: CardName[];
  /** mode 'constructed': decks[seat] = that seat's own deck (top = index 0).
   * Absent in 'shared'/'draft', where sharedDeck is the one deck. */
  decks?: CardName[][];
  /**
   * CR D8.2, mode 'constructed' ONLY: a SINGLE CARD DUEL — both decks are thirty
   * copies of one card. The owner, 2026-09-18: *"there's no need to do the
   * draft step at all in this game since it's irrelevant to put cards on
   * bottom. Better to just draw two cards and go right to resources."* So the
   * turn's card step is shared's flat draw of 2 (Worldbender replaces it the
   * same way), and the constructed draw-4/bottom-2 never runs.
   *
   * Set by `createGame` off the decks themselves, not passed in: two
   * single-card decks can only be a duel (`checkDeck` refuses one anywhere
   * else), and deriving it means no deal site can forget it. Absent on every
   * other game, including every one saved before Single Card Duel existed.
   */
  singleCard?: true;
  /**
   * CR 901.9a, Competitive Constructed (doc 22 §3): the resource, haste and deploy steps
   * are taken by the initiative player first and then by the other player
   * (CR 501.4, 507.3), each watching the other live, instead of at once and
   * hidden (Annex D1.5). Stamped by `createGame` from `GameRules.sequential`,
   * constructed only; from then on the engine reads THIS, never the options.
   * Absent on every other game, including every one saved before CC existed.
   */
  sequential?: true;
  /**
   * CR 408.2 — THE RECYCLE PILE: everything that has been recycled since the deck
   * was last shuffled, waiting behind the mark.
   *
   * Recycling does not put a card on the bottom of the live deck. The
   * original end of the library is MARKED, recycled cards go past the mark,
   * and when the deck runs out the pile is shuffled and becomes the new deck
   * (with a fresh, empty pile behind a new mark). The owner, 2026-09-16:
   * *"This removes the need to try and remember (or worry about) what you
   * recycled and in what order."*
   *
   * Shaped exactly like the two fields above, and read through the same
   * seat-to-zone door: `E.recycleOf(seat)` is `E.deckOf(seat)`'s twin.
   * `sharedRecycled` is the communal pile in 'shared' and 'draft';
   * `recycled[seat]` is a seat's own in 'constructed'.
   *
   * Both are OPTIONAL and both are absent in every state serialized before
   * the recycle pile existed, which reads as "nothing recycled yet" — exactly right for an old
   * game, and what lets an older room file restore and replay.
   *
   * The contents are secret like a deck's and are redacted by the same two
   * lines in `server/view.ts`; the COUNT is public, and is the second number
   * the client shows beside the deck.
   */
  sharedRecycled?: CardName[];
  /** mode 'constructed': recycled[seat] = that seat's own pile. See
   *  `sharedRecycled` — this is the same zone, per seat. */
  recycled?: CardName[][];
  /** mode 'constructed': non-null while the draw phase's bottoming runs;
   * bottomDone[seat] = that seat has put their 2 cards back this turn.
   * Cleared (null) once everyone is done. Mirrors draftDone. */
  bottomDone?: boolean[] | null;
  /** cards each seat owes the draw phase that is running: absent = 2. Set only
   * by a card step that keeps what it draws up to a count (`cardStepKeep`). */
  bottomOwed?: number[];
  /** BL-43, mode 'draft' ONLY: the parts of a custom deal that play reads after
   * the deal itself — pack size (at every deal and refresh) and draws per turn.
   * The rest of the deal (elements, opening hand, life, the excluded cards) is
   * spent inside createGame and deliberately NOT carried here: a view is cloned
   * on every push, and a hundred excluded names would ride along each time.
   * Absent on every standard game and on every state from before BL-43. */
  draftDeal?: { packSize: number; draftDraw: number };
  /** CR D8.1, mode 'constructed' ONLY: a Learn to Play game's per-turn rules —
   * draws per seat (replacing the draw-4/bottom-2 step) and the Shard income.
   * The rest of the lesson deal (hands, stacking, prismites, life) is spent in
   * createGame. Absent on every other game. */
  lesson?: import('./lessondeal.ts').LessonRules;
  /** mode 'draft': packs[seat] = that seat's face-down pack (normally 10 cards;
   * viewable only by its holder during their draft step). Empty in 'shared'. */
  packs: CardName[][];
  /** mode 'draft': non-null while the draft step runs; draftDone[seat] = that
   * seat has committed their hand↔pack merge this turn. Cleared (null) once
   * everyone commits and the packs pass. Always null in 'shared'. */
  draftDone: boolean[] | null;
  /** mode 'draft' (additive; optional so older serialized states still load):
   * packMeta[seat] = identity of the PHYSICAL pack currently in packs[seat].
   * Stamped at deal time and travelling with the pack when packs pass.
   * serial = 1-based deal order across the whole game (generation g of a
   * 2-player game deals serials 2g-1 and 2g, initiative player first);
   * originalSize = cards dealt into it; commits = how many hand↔pack merges
   * have been committed on this pack since it was dealt. */
  packMeta?: ({ serial: number; originalSize: number; commits: number } | null)[];
  /** spec 27 Q2: once a draft table loses a player, the pack cycle is N+1 turns for the N still
   *  living, counted from this turn (the last refresh). Absent: the cycle counts every seat from turn 1. */
  packCycleFrom?: number;
  /** running counter behind packMeta serials (additive) */
  packSerial?: number;
  /** seenHand[viewer] = the opponent's hand as `viewer` last SAW it (a hand-
   * reveal effect like Bripp), with the turn it happened — honest note-taking
   * so nobody needs pen and paper. Cleared when the owner's hand next mixes
   * unknowably (their draft-step merge). null = never seen / stale.
   *
   * CT-174(b) / report #156: `pending` is the seat whose hand this was taken
   * from, present only while the REVEALING MOMENT is still running. Every
   * hand-reveal in the pool but two goes on to move a card out of that hand
   * (a discard, a recycle, a cache, a take), and the snapshot is taken before
   * it — so the list told the looker to remember a card that is already gone.
   * `E.settleSeenHands` reconciles once, at the first safe point after the
   * moment ends, and deletes this field. Absent = already reconciled, and
   * NOTHING may touch `cards` after that: a snapshot that kept tracking the
   * hand would leak every later discard and play the looker never saw. */
  seenHand: ({ turn: number; cards: CardName[]; pending?: Seat } | null)[];
  players: PlayerState[];
  regions: Region[];
  entities: Record<EntityId, Entity>;
  stack: StackItem[];
  battle: BattleState | null;
  /** 0 = not in battle phase, else which battle round */
  battleRound: 0 | 1 | 2;
  /** per-seat counters reset each battle PHASE ("second ally death this battle") */
  battleCounters: Record<string, number>[];
  /* DELETED (CR 303.11): `copyParks`, the per-region slot Borrower of Forms parked a
   * prepared face in between its spell resolution and its body's own spawn
   * trigger. There is no gap to relay across any more: the face rides the
   * spell's own `StackItem.spawnWearing` and is worn AS the body spawns. The
   * slot was keyed by region rather than by caster, so it was a collision as
   * well as a window — see `StackItem.spawnWearing`. */
  priority: Seat | null;
  passes: number;
  /** CR 703.2a / CT-253: the seat whose action in progress asked to keep
   * priority (`Action.holdPriority`). Set only in battle, and only for the
   * length of one action — including a cast suspended for its targets, which
   * is why it is state and not a field of the call. Cleared once the action
   * has nothing pending. Optional/additive: absent in every older save. */
  holdPriority?: Seat;
  /** CR 703.2b: the seat whose action in progress just had its pass made for
   * it, so a trigger that action sets off can hand priority back to it. Same
   * lifetime as `holdPriority`: cleared once the action has nothing pending.
   * Optional/additive: absent in every older save and at every action's end. */
  autoPassed?: Seat;
  planningDone: boolean[];
  /** haste step (Manual p.18): non-null while it runs; true = done playing
   * haste cards. Skipped entirely when nobody has a legal haste play. */
  hasteDone: boolean[] | null;
  /** CR 504.6: the END-OF-HASTE window is in progress — the 'endOfHaste' event has
   * fired and whatever it triggered is still draining. The phase flip into
   * battle waits for it (E.finishHasteEnd, called from settle()), exactly the
   * way `turnEnding` defers the turn flip: a trigger that suspends on a
   * decision would otherwise strand the game between the haste step and the
   * battle phase. Additive/optional. */
  hasteEnding?: boolean;
  /** CR 110.11 (CT-242, D-U03-14): deployment mods — grafts and augments — taken
   * and paid for whose HOST's "when I become targeted" trigger has not resolved
   * yet. Designer (RAQ Graft 101 point 5): "if you try to Graft something
   * underneath the Mohruung, he will trigger first"; the owner (2026-10-22):
   * the trigger RESOLVES first, then the mod attaches, for a deployment augment
   * too. So the mod attaches only once the targeted triggers are off the stack
   * (E.finishPendingMods, called from settle()), the way `hasteEnding` defers
   * the phase flip. Normally empty again within the same action; it outlives
   * one only while a decision those triggers raised is open. `position` is a
   * graft's insertion point. Additive/optional. */
  pendingMods?: { seat: Seat; host: EntityId; card: CardName; appliedAs: 'graft' | 'augment'; position?: number;
    /** CR 102.4 / CT-343: the card's owner, when not `seat` (optional/additive) */
    owner?: Seat }[];
  /** CR 507.4: the START-OF-DEPLOYMENT opening is in progress — the rot damage
   * (and anything it queued) is still draining, and the 'startOfDeployment'
   * event has NOT fired yet. The event waits for it (E.finishDeployStart,
   * called from settle()), exactly the way `hasteEnding` defers the phase flip
   * and `turnEnding` the turn flip.
   *
   * This exists because CR 112.13d gives the rot REPLACEMENT a target to choose:
   * Beyond, Codex Incarnate queues a triggered effect from inside
   * E.rotDamage(), and the decision that effect raises suspends out of
   * startDeployment() entirely. Before this flag the resumed decision landed
   * in doDecide's collectTargets/commitItem/settle path, which knows nothing
   * about the rest of startDeployment — so 'startOfDeployment' was never fired
   * and every "At the start of deployment, …" card on the board (Scholar of
   * the Void, Xzydris, Prediction Prophet, Invasive Species) silently missed
   * its turn. Additive/optional. */
  deployStarting?: boolean;
  /** CR 803.7: mana each seat has spent DURING the current haste step, behind
   * Tithe Enforcer's "End [Haste] with used mana" prophecy. Zeroed when the
   * haste step opens and again once the end-of-haste fulfilment sweep has
   * read it, so it is nonzero only inside its own window. Additive/optional
   * (pre-expansion states read as 0). */
  hasteManaSpent?: number[];
  /**
   * CR 504.7a: grant-funded plays each seat has made in the current haste step —
   * cards played there under a `PlayPermission` despite a printed timing that
   * is not [Haste] ("[Augment] Each turn, you may play a unit during the mana
   * step as if it had [Haste]", Dispatch Courier).
   *
   * A sibling of `hasteManaSpent` on purpose: same shape, same per-seat
   * lifetime, zeroed by the same `startHasteStep`. A PLAY is not an ability
   * activation, so `Entity.budgets` never sees one and the printed "Each turn"
   * has nowhere else to live; the haste step happens exactly once a turn, so
   * "per haste step" and "each turn" are the same window here.
   *
   * Additive/optional — states serialized before the field existed read as 0, and no saved
   * game replays differently for it (nothing that was legal became illegal).
   */
  hastePlaysUsed?: number[];
  /**
   * CR 707.10 (CT-255): the GRANTORS spent this deployment by a play out of a
   * bin under a `PlayPermission.playFromBinAtDeploy` — one entry per play, the
   * id of the holder (the unit, or the mod whose [Augment] box donates it) whose
   * printed "one unit" paid for it (The Bonesculptor's "each deployment",
   * Gridxlan's "during deployment"). A play is not an ability activation, so
   * `Entity.budgets` never sees it; the sibling of `hastePlaysUsed`, keyed per
   * grantor because two grantors can permit different cards. Cleared by
   * `startDeployment`. Additive/optional — an older state reads as empty.
   */
  deployBinPlayGrants?: EntityId[];
  /**
   * CR 111.10k: mana off the NEXT card each seat plays this PHASE — Deferral Drone's
   * "[once] Gain 4 debt: The next card you play this phase costs [3] less".
   *
   * Read "this turn" here until the 2026-09-21 errata narrowed it. Cleared by
   * `E.expireNextPlayDiscount`, called from all four `s.phase = …`
   * transitions — planning, battle, regroup, deploy — and NOT from startTurn
   * any more, since a turn begins by entering planning.
   *
   * A PLAYER-side charge, deliberately, and NOT a radiating `CostMod`. The
   * ability has RESOLVED and the 4 debt is paid, so the source leaving play
   * cannot take the charge back (owner's ruling, 2026-08-23: *"you paid for
   * it"* — sacrificing the Drone in response used to evaporate a charge the
   * player had already bought). A CostMod radiates from an anchor and dies
   * with it, which is exactly the behaviour the ruling rejects; the spend half
   * could not stay card-side either, since a dead Drone would leave the charge
   * unspendable.
   *
   * On `GameState` rather than `PlayerState`, following the two existing
   * per-seat-per-turn charges: `hasteManaSpent` (CR 803.7) and `hastePlaysUsed`
   * (CR 504.7a) are both top-level arrays. `PlayerState` is the redaction-sensitive
   * object — server/view.ts swaps `players[opponent]` wholesale for the
   * segment-start snapshot inside a hidden simultaneous segment and rewrites
   * hand/resources on top — so bookkeeping that must read live for the acting
   * seat belongs beside its siblings, not inside it.
   *
   * CONSEQUENCE, named in CR 111.10k: a `CostMod` is region-scoped (CR 111.10); a per-seat
   * charge is not. A seat acting in two regions in one turn now gets the
   * discount wherever they play. "The next card YOU play" is player-scoped,
   * and CR 601.1a exists to stop information crossing regions rather than to fence a
   * player's own resolved bookkeeping.
   *
   * Zeroed by `E.startTurn` beside the `Entity.budgets` wipe. Additive/
   * optional — states serialized before the discount field read as 0.
   */
  nextPlayDiscount?: number[];
  /**
   * CR 109.9m: the [once]/[Switch1] budgets of ZONE-dispatched standing
   * permissions ("If I am in your bin, …"). The engine anchors a zone trigger
   * (CR 400.5) on a throwaway stand-in whose `Entity.budgets` dies with the call,
   * so a bounded standing permission keeps its reservation here, keyed
   * `${seat}:${prefix}:${card}#${abilityIndex}`: the copies in one zone get one
   * firing (CR 400.5a), so they get one use. A `self` zone trigger ("When I leave
   * your bin", Rotling) is one card's own event and is not kept here: each card
   * that leaves has its own use.
   *
   * Written by composeParts (stand-in branch), refunded by refundPart
   * (sourceId -1 branch, so CR 109.9b holds from a zone), cleared by E.startTurn
   * beside the Entity.budgets wipe. Additive/optional — states serialized
   * before zone budgets were added read as empty.
   */
  zoneBudgets?: Record<string, number>;
  /** CR 803.7e: battle ROUNDS completed so far this game — the forward anchor for
   * "One Battle Passes". In 1v1 both the initiative battle and the
   * counterattack battle tick it (Caleb 2024-09-24). Additive/optional. */
  battlesCompleted?: number;
  /** CR 803.7m: per seat, the unit deaths that seat WITNESSED — a death counts for
   * you only if you were present in the region it happened in
   * (`Region.presentSeats`). Not a global tally: the two seats disagree, and
   * they are meant to. See CR 803.7m; Vengeance's "13 Units Die" reads this.
   *
   * Counted at the single point that fires 'died', so it counts exactly what
   * every "when I die" card in the pool hears — sacrifices and Unstable
   * erasures included, because those fire 'died' too (CR 803.8i). */
  deathsSeen?: number[];
  /** deployment is SIMULTANEOUS (house rule; regions can't interact anyway):
   * per-seat done flags, null outside the deploy phase. The server keeps each
   * player's deploy actions hidden from the other until both are done. */
  deployDone: boolean[] | null;
  /** derived convenience: the initiative-ordered first seat still deploying
   * (null when deployment is over). Kept for sequential drivers/tests. */
  deployPlayer: Seat | null;
  /** Report #86 (room EGCW, 2026-08-23) / CARD-TODO 22: has this seat taken
   * ANY action during the current turn's deployment other than hitting Done?
   * Owner's ruling (2026-08-23): "the idea is that YOU did something during
   * deployment other than just hitting Done" — plays, mods, grafts and
   * ability activations all count. It lives on GameState because the acting
   * seat is a REDUCER fact: deployment is simultaneous, `deployPlayer` above
   * is only a derived initiative marker, and card-level event bookkeeping
   * cannot tell WHOSE action fired an event (that was the bug — Mirage Walker
   * read `deployPlayer` and misfired both ways). Stamped at the dispatch
   * choke point in apply.ts; zeroed by startDeployment; `decide` never stamps
   * (a pending decision was raised by an action that already did). End-of-turn
   * triggers read it after deployment ends and before the NEXT deployment
   * zeroes it. Additive/optional so pre-fix saved games load — absent reads
   * as "did not act". */
  deployActed?: boolean[];
  /** triggers waiting to be ordered/targeted/stacked, in collection order */
  triggerQueue: PendingTrigger[];
  /** seats whose current trigger batch is already ordered (reset on new arrivals) */
  triggerOrderedSeats: Seat[];
  suspension: Suspension | null;
  decision: Decision | null;
  /**
   * CR 708.4a: the answers to the replacement-order questions of the seam now
   * running (a combat-damage sub-step or the rot step), keyed
   * `${seam}#${n}` — the n-th question that seam asks, which is deterministic
   * because the seam re-runs from its start — each the index of the chosen
   * donor in that question's timestamp-ordered list. Written by doDecide's
   * 'replaceOrder' branch, read as the seam replays, deleted when the seam
   * completes. Absent everywhere else, and in every state saved before the
   * question existed: "nothing chosen", which is right for both.
   */
  replaceOrders?: Record<string, number> | null;
  /** The highest decision id ever issued. Decision ids come off `nextId`,
   * which a resolution replay rewinds to the part boundary — so without a
   * high-water mark the second question of a multi-step resolution can be
   * handed an id the first one already used, and ui/sfx.ts (which reads a
   * changed id as "a new question") would fall silent. Additive/optional. */
  decisionHigh?: number;
  /** CR D6.3: the item that is RESOLVING RIGHT NOW — off the stack (nobody may
   * respond to it or negate it any more) but not yet finished, because its
   * resolution suspended on a mid-resolution choice. Null the rest of the
   * time, which is almost always: resolution is synchronous unless somebody
   * has to answer something.
   *
   * The client reads THIS to say "Opponent is resolving X" instead of showing
   * the stack silently empty while its controller picks. Deliberately NOT a
   * member of `stack`: everything that reads `s.stack` — negation, CR 700.1's
   * "target effect" candidates, "negate all OTHER effects" sweeps, the
   * stack-empty gates in settle()/passPriority — must keep seeing exactly the
   * items still WAITING to resolve.
   *
   * Battle phase only (see E.resolveTop / E.commitItem): outside battle,
   * resolution happens inside a hidden simultaneous segment (resource step,
   * haste step, deployment) whose whole point is that the opponent cannot see
   * you act, and server/view.ts does not redact this field.
   *
   * Aliased to `suspension.item` for a 'resolve' suspension — ONE object, so a
   * structuredClone at the apply() boundary keeps them in step. Additive and
   * optional: an older saved state reads as "nothing is resolving". */
  resolving?: StackItem | null;
}

export interface PendingTrigger {
  sourceId: EntityId;
  sourceCard: CardName;
  controller: Seat;
  abilityIndex: number;
  label: string;
  /** graft composition computed at fire time: base part + graft parts (no targets yet) */
  parts: EffectPart[];
  /** CR 714.9a: the region the trigger's SOURCE was in when it fired. Needed because
   * a source can be gone by the time the trigger resolves — every "when I die"
   * trigger is exactly that case — and the fallback (the controller's action
   * region) is not the region the unit died in. Optional/additive: a state
   * serialized before this existed falls back to the old behaviour. */
  region?: number;
  /** CR 720.6d: the MOD ENTITY whose donated [Augment] text queued this trigger,
   * when it was donated by one. `sourceId` names the HOST — "my" on a mod's
   * text means the host — so without this the text has no way to name the one
   * entity it must exclude from "my OTHER Augments" (Rotbeast), and every
   * implementation fell back to filtering by card NAME, which wrongly excludes
   * a second copy too. Absent for a card's own text and for granted text: no
   * mod carries those, so nothing is excluded. */
  selfModId?: EntityId;
  event: EngineEvent | null;
  /** CR 714.1: the source's last-known state, if it left play while this waited */
  lastKnown?: LastKnown;
  /** CR 706.5, 706.3a / CT-535: queued (stack mode only) while a batch of
   * triggers was being put on the stack — a batch member's cost discarded a
   * card, its target set off "when I become targeted". It waits for the whole
   * batch, then is ordered with the other late ones and put on top. Set by
   * E.enqueueTrigger, cleared as the late ones become the next batch; absent
   * in every other state. */
  late?: true;
}

/**
 * A snapshot of the board at a moment worth SHOWING, taken while one action
 * ran — `apply(…, { frames: true })` only. Rules-inert: the engine never reads
 * one back, so a game with them is the same game without them.
 *
 * `at` is how many of the action's `events` had happened by then, so the
 * events from the previous frame's `at` up to this one are what changed the
 * board into this. See `E.markFrame`.
 */
export interface StateFrame { at: number; state: GameState }

export interface ApplyResult {
  state: GameState;
  events: EngineEvent[];
  pendingDecisions: Decision[];
  /** only when asked for (`apply`'s `opts.frames`) */
  frames?: StateFrame[];
}

/* ── THE PROOF THAT THE RUNTIME ARRAYS ARE THE UNIONS ─────────────────────
 *
 * A row compiles only when its argument is `never`. `Exclude<Union, Array>`
 * is never exactly when the array has every member of the union; the array's
 * own `satisfies` gives the other direction. So a member added to Phase,
 * BattleStep or DecisionKind without its array entry is a type error HERE,
 * naming the missing member. Zones have no union to equal, so their rows are
 * one-way: every zone-valued field in this file must name zones and nothing
 * else (the movers in engine.ts are checked by test/410-enum-exports). */
type Exhaustive<T extends never> = T;
export type EnumArraysAreExhaustive = [
  Exhaustive<Exclude<Phase, (typeof PHASES)[number]>>,
  Exhaustive<Exclude<BattleStep, (typeof BATTLE_STEPS)[number]>>,
  Exhaustive<Exclude<DecisionKind, (typeof DECISION_KINDS)[number]>>,
  Exhaustive<Exclude<NonNullable<StackItem['from']>, Zone>>,
  Exhaustive<Exclude<NonNullable<StackItem['mods']>[number]['from'], Zone>>,
  Exhaustive<Exclude<Extract<Action, { type: 'prophesy' | 'augment' | 'graft' }>['from'], Zone>>,
  Exhaustive<Exclude<Extract<Action, { type: 'sandboxSpawn' }>['to'], Zone>>,
];
/** BL-46: the same proof for the agreed-fix destination lists (kept out of
 * the tuple above, whose width `410-enum-exports` pins) */
export type AmendArraysAreExhaustive = [
  Exhaustive<Exclude<AmendSource, (typeof AMEND_SOURCES)[number]>>,
  Exhaustive<Exclude<AmendDest, (typeof AMEND_DESTS)[number]>>,
  Exhaustive<Exclude<AmendUnitDest, (typeof AMEND_UNIT_DESTS)[number]>>,
];
