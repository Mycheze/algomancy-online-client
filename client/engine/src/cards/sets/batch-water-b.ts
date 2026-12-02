/* batch-water-b — owned by one card-scripting agent; see sets/index.ts for
 * ordering rules. Cards are being scripted here from printed.json data
 * (never hand-copied); printed text quoted in comments for review.
 *
 * Graft markers: [Switch] = unbounded graft, [Switch1] = bounded (once/turn).
 *
 * Rulings referenced: CR 109.3a, 109.3b (conditions at event time, amounts at resolution),
 * CR 803.4 (bounded budgets per card), CR 601.4d ("each player/opponent" reads the
 * event region's present seats), CR 505.6 ("this battle" counters are per
 * region-battle).
 *
 * ⚠ NEEDS ESCALATION — "a card enters a hand" is HALF IMPLEMENTED (2026-08-24).
 *   CLOSED (CR 402.4). Rider of the Tides and Xenopod Progenitor here, and
 *   Galerider Eel in batch-water-a, all print "whenever (one or more other)
 *   cards enter a player's hand during battle". They used to listen on
 *   'despawned' (with `to: 'hand'`, CR 714.9) and 'draw' — a RECALL and a DRAW —
 *   and a card moved into a hand any OTHER way fired nothing, because nothing
 *   in the engine announced it: `player(seat).hand.push(name)` was a bare
 *   array write. The count in this note used to read "~9 card files"; it was
 *   18 sites across 11, and Rippleback Skulker (this batch!), Eldritch
 *   Reclaimer, Delver of Mysteries, Reclaimer of Secrets, Bioremediation and
 *   Collect Remains were only six of them. Several are {Battle}-timed, so the
 *   silence was in the exact window these three cards ask about.
 *   `E.toHand(seat, cards, from)` is now the ONE hand-entry point — it pushes
 *   AND fires 'handEntered' ONCE per move, however many cards moved — and all
 *   three cards listen on that event ALONE. Dropping 'draw' and 'despawned'
 *   is the load-bearing half of the rewire, not tidying: a draw and a recall
 *   both go through `toHand` now, so keeping either would fire these cards
 *   TWICE for one card entering one hand. 152-hand-entry guards both halves,
 *   and sweeps the pool so a new card cannot reintroduce a raw push.
 *
 * NOTHING IN THIS BATCH IS PARKED.
 *  - Water Resource: this header used to list it as parked on (a) resource
 *    cards modelled as playable resources and (b) a dispatched
 *    'resourceActivated' trigger. Corrected 2026-08-23: neither was ever
 *    needed. "When I activate, if you have at least [b][b][b], create a Shard"
 *    is the MANUAL p.18 general rule, reprinted on the physical card as
 *    reminder text — implemented in `apply.ts::maybeGrantShard` for all seven
 *    elements and verified on the real activateResource path (test/15-water-b,
 *    and the conformance sweep in test/12-fire-a). Registered as printed data
 *    only, which is the CORRECT definition: the face owns no behaviour.
 *    ⚠ Do not "implement" it — printed.json carries Resource faces for only
 *    fire, water and earth, so routing a seven-element rule through them would
 *    silently drop the bonus for wood, metal, light and dark. CR 106.7c.
 */
import type { Entity, Seat } from '../../types.ts';
import type { E } from '../../engine.ts';
import { card, isEntityTarget, getCard, type EffectCtx, type EffectDef } from '../dsl.ts';
import { selfOf, isEnt, manaOf, chooseUnit, perSeatRows, lifeLostIn, doubleStats } from './helpers.ts';
// `playInline` lives in batch-water-a (Hooba-Pon and Insidious Invitation need
// it too). index.ts imports that module first, so importing it here cannot
// disturb registration order — see the note on `playInline` itself.
import { inlineCostPayable, inlineModes, inlinePlayGoesToStack, inlineTargetsFillable, playInline, type InlineMode } from './batch-water-a.ts';
// CR 709.7: "double a stat" is one shared solver — Burgeon and Surly Stalker print
// the same verb and must give the same answer under {Tough}/{Balanced}.

// ─────────────────────────── shared helpers ───────────────────────────

/** present seats of a region, initiative player first (stable order) */
/** CR 601.4c: `E.seatsHere` is the one answer for the whole pool. SIX files had
 * grown their own copy of this and they did NOT agree — most ordered it
 * initiative-first, batch-hybrids-ld-a took `presentSeats` raw. */
const presentSeats = (g: E, region: number): Seat[] => g.seatsHere(region);

/** "Each player recalls a unit" (CR 601.4d: the region's present seats; each
 * player picks their own). All picks are gathered before any recall. */
const planEachPlayerRecall = (g: E, ctx: EffectCtx, tag: string): Entity[] => {
  const picks: Entity[] = [];
  for (const seat of presentSeats(g, ctx.region)) {
    const u = chooseUnit(g, ctx, `${tag}:${seat}`, seat,
      g.unitsOf(seat, ctx.region), `${ctx.sourceName}: choose a unit to recall`);
    if (u) picks.push(u);
  }
  return picks;
};

// ────────────────────────────── the cards ──────────────────────────────

// "Delete target unit. If you do, put it and all of its mods into your bin."
// bb/4 — {Battle} Maelstrom Spell. Overrides the normal destinations: a
// nontoken victim goes to the CASTER's bin (not its owner's), and a modded
// victim's card + mods land in the caster's bin instead of being erased
// (Unstable). destroy() is still used so death triggers / battle counters /
// formation cleanup all behave; BOTH cases are redirected AT SOURCE, with
// destroy()'s `binTo` and (CR 803.8m) `keepBinned`. A token victim — and a token
// MOD — is simply erased (there is no card to move).
//
// CR 801.2e (trashing) is satisfied by `destroy(u, verb, { binTo })`, which routes
// the single bin push AND the single trash attribution at the caster in one
// decision — a card is trashed by the owner of the bin it enters:
//
//  - unmodded victim, whoever owns it: destroy({ binTo: caster }) puts the card
//    in the CASTER's bin and fires exactly one trashed(caster). No reroute.
//    (Rerouting after the fact was impossible: destroy() fires 'trashed'
//    synchronously — queueing its triggers and bumping the per-battle ledger —
//    before card code regains control, and a compensating second
//    trashed(caster) would double-count the ledger and double-fire "when I am
//    trashed".)
//  - modded victim: `keepBinned` (CR 803.8m). destroy() now bins the body AND every
//    nontoken mod in the CASTER's bin and trashes each one there, which is
//    exactly the move this card describes — so all the card's text has left to
//    say is "and they STAY": the Unstable sweep does not run. This branch used
//    to be a second, hand-rolled `toBin` per card, because destroy() erased
//    everything and fired no trash at all; under CR 803.8m that would have binned
//    and trashed every one of them TWICE.
//  - token victim: a token DOES enter a bin (CR 410.5a), so destroy({ binTo: caster }) already bins it in the caster's name — without trashing it — and lets the state-based sweep erase it. Nothing left to do —
//    hence the early return, which is now about not double-binning rather than
//    about tokens being exempt. `keepBinned` deliberately does not spare a
//    token: this card moves CARDS into a bin, and a token has none.
//  - token MOD: still erased. A mod has no card of its own to bin.
card('Pull Under', {
  spellEffect: {
    targets: { what: 'unit', prompt: 'Pull Under: delete target unit — it and its mods go to your bin' },
    run: (g, ctx) => {
      const t = ctx.targets[0];
      if (!isEnt(t)) return;
      const u = g.entity(t.id);
      if (!u) {
        g.ev('info', 'Pull Under: the target is gone — nothing is deleted.');
        return;
      }
      const wasToken = !!u.token;
      const name = u.card;
      // CR 410.4c: a token MOD has no card of its own — it is erased with the body,
      // exactly as recall()/cacheUnit() erase one, and never trashed.
      const modCards = u.mods
        .map(id => g.entity(id))
        .filter((m): m is Entity => !!m && !m.token)
        .map(m => m.card);
      g.destroy(u, 'is deleted', { binTo: ctx.controller, keepBinned: true });
      if (wasToken) return;   // CR 410.5a: destroy() already binned and erased it (a token is not trashed)
      g.ev('info', `Pull Under: ${name}${modCards.length ? ` and ${modCards.length} mod(s)` : ''} → ${g.pname(ctx.controller)}'s bin.`);
    },
  },
});

// "[Switch1] Each player recalls one of their units and loses 2 life." — b/1, {Battle}
// Maelstrom Spell. "Each player" = the region's present seats (CR 601.4d); each
// player picks their own unit (auto when only one). The life loss is
// unconditional per player — a player with no unit to recall still loses 2.
const recallSpellEffect: EffectDef = {
  run: (g, ctx) => {
    const picks = planEachPlayerRecall(g, ctx, 'rc');
    const seats = presentSeats(g, ctx.region);
    // CR D7.3/CT-74/CT-81. HALF-SILENT, which is why no sweep could see it: the
    // life loss below is unconditional and always speaks, so the run is never
    // WHOLLY silent and `65-effect-conformance` — which convicts only a run
    // that emits nothing AT ALL — is structurally blind to it forever. The
    // recall clause promised something and delivered nothing without saying so.
    if (!picks.length) g.ev('info', 'Recall: nobody here has a unit to recall.');
    for (const u of picks) g.recall(u);
    for (const seat of seats) g.loseLife(seat, 2, ctx.sourceName);
  },
};
card('Recall', {
  spellEffect: recallSpellEffect,
  graftEffect: { bounded: true, effect: recallSpellEffect },
});

// "[Augment] Whenever a card enters a player's hand during battle, I gain
// +2/+2 until regroup." — b/1 2/2 Fish Unit. Text-box [Augment].
//
// CR 402.4: ONE listener, on 'handEntered' — the event `E.toHand` fires, and
// `E.toHand` is now the only way a card reaches a hand. That covers the recall
// (a token recall included: CR 410.5b's hand window is a real entry, and Caleb was
// asked about THIS card — "Oh dang yeah it should also trigger it"), the
// battle draw, and the fourteen bin/stack/cache/hand routes that used to be
// silent. "A player's hand" carries no ownership clause, so either seat's
// hand counts and no `seat` check belongs here.
//
// ⚠ It listened on 'despawned' + 'draw' before. Keeping either alongside
// 'handEntered' would DOUBLE-FIRE, because a recall and a draw both go
// through `toHand` now. The event carries no region (like 'draw'), so the
// when() still pins the listener to the battle region itself (CR 101.6).
card('Rider of the Tides', {
  augmentText: [{
    type: 'triggered', events: ['handEntered'],
    label: 'I gain +2/+2 until regroup (a card entered a hand)',
    when: (g, self) =>
      g.s.phase === 'battle' && g.s.battle?.region === self.region,
    effect: {
      run: (g, ctx) => {
        const self = selfOf(g, ctx);
        // the carrier can be gone by resolution — CR 410.5b's hand window makes this
        // reachable in one more way, since a token recall now fires the trigger
        if (!self) { g.ev('info', 'Rider of the Tides: the carrier is gone — no +2/+2.'); return; }
        g.addTemp(self, 2, 2);
      },
    },
  }],
});

// "[Augment] Whenever my column deals combat damage to a player, put target
// card from that player's bin into your hand." — b/2 2/1 {Evasive}. Text-box
// [Augment]. The bin card is a declared target, chosen as the trigger goes on the stack (CR 706.2).
//
// CR 608.9a — "my column deals combat damage to a player" is the ONE shared engine
// predicate, `E.columnDealtCombatDamage`, on the 'face' channel (the clause is
// narrowed to a player, so no unit channel). The reconstruction that used to
// live here — in a column with power, and it reaches the player (attacking and
// unblocked, or {Piercing}) — carried this comment's own ⚠ approximation, "a
// Piercing column whose overflow was fully absorbed can misfire", and it did:
// measured, a fully-absorbed column claimed a second column's hit and took a
// card off that player's bin for damage it never dealt. The event now carries
// the per-column breakdown, so the predicate asks instead of re-deriving, and
// this copy also picks up CR 608.9a's sub-step gate, which it never had.
card('Rippleback Skulker', {
  augmentText: [{
    type: 'triggered', events: ['combatFaceDamage'],   // CR 608.8a
    label: "put target card from that player's bin into your hand",
    when: (g, self, ev) => g.columnDealtCombatDamage(self, ev, ['face']),
    effect: {
      // CR 110.1a: "target card from that player's bin" is a DECLARED target,
      // chosen as the trigger goes on the stack. "That player" is the one the
      // column just damaged, which only the EVENT knows — so the restriction
      // reads `tc.event`, the same snapshot run() sees as ctx.event. The kind
      // is 'anyBinCard' (it reaches a bin that is not mine) narrowed by the
      // restriction to exactly the victim's. REQUIRED (CR 110.7): the text has no
      // "may" and no "up to", so a card is taken whenever that bin holds one —
      // the owner, 2026-10-16: "If a trigger doesn't have the 'up to' caviat, it
      // MUST have targets (unless there are no legal ones)". No "No targets" is
      // offered beside a bin with a card in it.
      targets: {
        what: 'anyBinCard',
        prompt: "Rippleback Skulker: put target card from that player's bin into your hand",
        restrict: (_g, t, tc) => 'binCard' in t && t.binCard.seat === tc.event?.data?.seat,
      },
      run: (g, ctx) => {
        const t = ctx.targets[0];
        if (!t || !('binCard' in t) || t.binCard.index === -1) {
          g.ev('info', 'Rippleback Skulker: no bin card is targeted (or it has left) — nothing is taken.');
          return;
        }
        const took = g.takeFromBin(t.binCard.seat, t.binCard.index, 'recalled');   // CR 405.7
        if (took !== undefined) {
          const taken = took.card;
          // CR 402.4; CR 102.4 / CT-344: out of that player's bin, still its owner's card
          g.toHand(ctx.controller, taken, 'bin', { owner: took.owner });
          g.ev('info', `Rippleback Skulker: ${taken} → ${g.pname(ctx.controller)}'s hand.`);
        }
      },
    },
  }],
});

// "When the second nontoken spell is played in this battle, [Switch1] Each
// player recalls a unit." — b/3 2/3. The engine keeps no global spells-played
// counter, so the listener maintains a per-INSTANCE battle counter (CR 505.6: per
// region-battle, reset at battle-phase start), bumped inside when() — which
// fireEvent evaluates exactly once per event per listener, so the count is
// exact even with multiple Shellcasters in play. Condition at event time
// (CR 109.3a); [Switch1] bounded (CR 722.5); the recall effect is the bounded graft.
const eachPlayerRecalls: EffectDef = {
  run: (g, ctx) => {
    const picks = planEachPlayerRecall(g, ctx, 'ssc');
    // CR D7.3/CT-74: `planEachPlayerRecall` skips a seat with nothing to recall,
    // so with every present seat empty it returns [] and this ran to
    // completion emitting nothing. ONE object, TWO conformance labels
    // (`ability:Seabed Shellcaster#0` and `graft:Seabed Shellcaster`) — one
    // repair closes both, which is the double-counting trap CT-70 paid for.
    if (!picks.length) {
      g.ev('info', 'Seabed Shellcaster: nobody here has a unit to recall.');
      return;
    }
    for (const u of picks) g.recall(u);
  },
};
card('Seabed Shellcaster', {
  abilities: [{
    type: 'triggered', events: ['spellPlayed'], bounded: true, graftCause: true,
    label: 'each player recalls a unit (second nontoken spell this battle)',
    when: (g, self, ev) =>
      g.s.phase === 'battle' &&
      !ev.data?.token &&
      g.bumpBattleCounter((ev.data?.region as number | undefined) ?? self.region, `sscSpells:${self.id}`) === 2,
    effect: eachPlayerRecalls,
  }],
  graftEffect: { bounded: true, effect: eachPlayerRecalls },
});

// "[Augment] After combat, you may recall target ally. If you do, each
// opponent loses 2 life." — bb/2 3/2 Spirit Unit. Text-box [Augment]. The
// "you may" is answered at the target step (CT-309, the owner 2026-10-21:
// "You get the option to target something OR can decline and it doesn't
// happen"): no target is the decline, and a target is the yes — nothing more
// is asked at resolution. "Each opponent" region-scoped (CR 601.4d).
card('Shoreline Specter', {
  augmentText: [{
    type: 'triggered', events: ['afterCombat'],
    label: 'you may recall target ally — each opponent loses 2 life',
    effect: {
      targets: { what: 'allyUnit', may: true, prompt: 'Shoreline Specter: you may recall target ally (each opponent then loses 2 life)' },
      run: (g, ctx) => {
        if (!ctx.targets.length) { g.ev('info', 'Shoreline Specter: declined — no recall, no life loss.'); return; }
        const t = ctx.targets[0];
        if (!isEnt(t) || !g.entity(t.id)) {
          g.ev('info', 'Shoreline Specter: the target ally is gone — nothing is recalled.');
          return;
        }
        const u = g.entity(t.id)!;
        const opponents = presentSeats(g, ctx.region).filter(s => s !== ctx.controller);
        g.recall(u);
        // CR D7.3/CT-81(b): the recall above always speaks, so no silence sweep
        // could ever convict this — and the prompt the player just answered
        // said "(each opponent loses 2 life)". With no opponent here (CR 601.4d: a
        // home region out of battle lists only its owner) that half simply did
        // not happen, and the player was told nothing.
        if (!opponents.length) {
          g.ev('info', 'Shoreline Specter: no opponent is present here — nobody loses 2 life.');
        }
        for (const s of opponents) g.loseLife(s, 2, 'Shoreline Specter');
      },
    },
  }],
});

// "[Switch1] Create an X/X unit, where X is the life target player lost in
// this battle." — b/2, {Battle} Occult Horror Spell. X reads the engine's
// per-battle life-loss ledger (E.loseLife bumps battleCounter
// `lifeLost:<seat>`; reset per battle, CR 505.6; amount at resolution, CR 107.8).
const soulSiphonMake: EffectDef = {
  // CR 110.1a: "target player" is a DECLARED target, chosen as the item goes on the
  // stack. CR 110.3c's 'player' kind is the one with no ownership clause — the card
  // says "target player", not "target opponent", so aiming it at YOURSELF is
  // legal (and is what you do when you are the one who has been bled).
  targets: { what: 'player', prompt: 'Soul Siphon: target player (X = the life they lost this battle)' },
  creates: ['Unit Token'],
  run: (g, ctx) => {
    const t = ctx.targets[0];
    if (!t || !('player' in t)) return;
    const seat = t.player;
    const x = g.battleCounter(ctx.region, `lifeLost:${seat}`);   // engine ledger (loseLife)
    if (x > 0) g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [x, x] });
    else g.ev('info', 'Soul Siphon: X = 0 — no unit created.');
  },
};
card('Soul Siphon', {
  spellEffect: soulSiphonMake,
  graftEffect: { bounded: true, effect: soulSiphonMake },
  // #85, the card that prompted the report: X is the life the DECLARED TARGET
  // player lost, so it has one value per player and a single-number xPreview
  // could not say it. Both rows are public — `lifeLost` is bumped by a visible
  // loseLife event, and only during battle, which has no hidden segment.
  xPreviewRows: (g, seat, region) => perSeatRows(g, seat, s => lifeLostIn(g, region, s)),
});

// "[Switch1] Create an 8/8 unit." — bbb/7 2/2 {Battle} Alien Spell Unit. The
// spell part makes the 8/8; the 2/2 body then spawns (spellUnit). Bounded
// graft shares the effect.
const makeEightEight: EffectDef = {
  creates: ['Unit Token'],
  run: (g, ctx) => {
    g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [8, 8] });
  },
};
card('Spawntender', {
  spellEffect: makeEightEight,
  graftEffect: { bounded: true, effect: makeEightEight },
});

// "You may play target spell from your bin until regroup. It gains unstable
// until regroup. (If it would enter a bin, erase it instead.)" — bb/1,
// {Battle} Arcane Spell.
//
// CR 405.9: "UNTIL REGROUP" IS A REAL WINDOW NOW. This card used to play the
// chosen spell IMMEDIATELY, inline, as part of its own resolution — the whole
// printed permission collapsed to "right now". Three printed words were lost
// with it: you could not hold the spell for a better moment, you could not
// decline after seeing what the Excavation drew out, and — the one that
// mattered most — an inline play has no `playAtTiming`, so a DEPLOY-timing
// spell in the bin was castable in the middle of a battle. CR 702.2a rules the
// opposite: **a bin-play grant does not waive printed timing.**
//
// What it does instead is grant, and the grant is CR 405.9's mechanism with the
// card's own two differences printed on it: ONE named card (`E.grantBinCardPlay`
// / `useBinCardPlay` — "target spell" is singular) and a window that runs to
// REGROUP rather than to the end of this region's battle. Everything after
// that is the ordinary `playFromBin` road: the player picks their own moment
// in their own priority window, `playAtTiming` applies the printed timing,
// `payCard` takes the cost then and not now, the item goes on the STACK where
// it can be responded to and negated, and the bin grant's `viaGrant` stamp (CR 803.8c) is what
// carries "{Unstable} until regroup … erase it instead of binning it".
// The card no longer erases anything by hand: `dischargeItem` does it, on the
// real erased pile (CR 407.1), because the item is really {Unstable}.
/**
 * The restriction Spell Excavation aims under (CR 110.3a: asked at CAST, as part of
 * what makes a target legal).
 *
 * This is narrowed to what the printed noun and CR 702.2a between them allow:
 * a SPELL (kind spell/spellUnit — the "tokens are spells" ruling (CR 302.3) cannot apply,
 * a token is never in a bin), whose PRINTED TIMING can still be met before the
 * window closes. The window ends at regroup and regroup ends the battle phase,
 * so a card that is not {Battle}-timed could never be played under this grant
 * at all — offering it would be granting a permission that is dead on arrival,
 * which is the same filter `pushBinPlays` already applies to Abyssal Evocation's blanket grant.
 *
 * ⚠ WHAT IS DELIBERATELY NOT ASKED ANY MORE: affordability, and "can it find a
 * target". Both were right for an immediate play and are wrong for a window —
 * you pay when you play, which is later, and the target is picked then too. So
 * this no longer probes `targetCandidates` about ANOTHER card's spec, and the
 * `probing` re-entrancy guard that nesting needed is gone with it: with no
 * nested query, a Spell Excavation in the bin cannot recurse into its own
 * restriction. (That guard was real — see 60-cast-time-targets — and it is the
 * hazard, not the guard, that has been removed.)
 */
const excavatable = (n: string): boolean => {
  const d = getCard(n);
  if (d.kind !== 'spell' && d.kind !== 'spellUnit') return false;
  return d.timing === 'battle';                   // CR 702.2a: timing is not waived
};
card('Spell Excavation', {
  spellEffect: {
    // CR 110.1a: "target spell from your bin" is a DECLARED target, chosen as the
    // Excavation goes on the stack (CR 110.3's 'binCard'), not a mid-resolution
    // pick. The target is REQUIRED (CR 110.7): the "You may" is about playing the
    // spell later, not about choosing one now — the owner, 2026-10-16: "Unless a
    // card says 'up to', it must have targets in order to be cast." No battle
    // spell in your bin, no Spell Excavation.
    targets: {
      what: 'binCard',
      prompt: 'Spell Excavation: you may play target spell from your bin until regroup '
        + '(it will be erased, not binned)',
      restrict: (g, t, tc) => 'binCard' in t && tc.ally !== undefined
        && excavatable(t.binCard.card),
    },
    run: (g, ctx) => {
      const bin = g.player(ctx.controller).bin;
      const t = ctx.targets[0];
      if (!t || !('binCard' in t) || t.binCard.index === -1) {
        g.ev('info', 'Spell Excavation: no bin spell is targeted (or it has left) — nothing is played.');
        return;
      }
      const name = bin[t.binCard.index];
      if (name === undefined || !excavatable(name)) {
        g.ev('info', 'Spell Excavation: that spell can no longer be played from the bin — nothing happens.');
        return;
      }
      // ⚠ This card used to call `playInline` here, and the mid-resolution stack fix taught
      // that call to push a real StackItem so the play could be answered. The call site was then removed altogether — "you MAY play it until regroup"
      // is a GRANT, not a play — so `doPlayFromBin` now carries the stack, the
      // cost, the printed timing, the {Unstable} stamp and the CR 407.1 erase in
      // their ordinary places. That inline stack work still serves the other three
      // mid-resolution plays (Hooba-Pon, Insidious Invitation, Tides).
      // CR 405.9: the grant, not the play. It stays live until regroup, across
      // both battle rounds and both regions — see E.grantBinCardPlay — and
      // `doPlayFromBin` is what honours it, with the printed timing, the
      // stack, the cost and the {Unstable} stamp all in their ordinary places.
      g.grantBinCardPlay(ctx.controller, name);
      g.ev('info', `Spell Excavation: ${g.pname(ctx.controller)} may play ${name} from their bin `
        + 'until regroup — it will be Unstable (erased instead of binned).',
        { seat: ctx.controller, card: name });
    },
  },
});

// "When I attack or block alone, [Switch1] Double my power and defense until
// regroup." — bb/4 4/4 {Battle} Manatee Unit. "Alone" = the only living unit
// in my whole formation grid (attackers when attacking, blockers when
// blocking — the CR 604.3d Sneaky reading), checked at event time (CR 109.3a). The DOUBLE
// is read at RESOLUTION (CR 109.3b).
//
// CR 709.7: this was `addTemp(+p, +t)` off `effStats`, which is the layer-4 number
// written back in at layer 3 — so a {Tough} or {Balanced} Stalker had the
// doubling doubled again on the way out. Unlike Burgeon's targets it prints no
// stat-layer attribute of its own, so one has to be handed to it; the cheapest
// door is not a virus at all but CR 802.1c COLUMN SHARING — attack in a column with
// Rampart Guardian (a printed {Tough} 0/4) and the Stalker is {Tough} too,
// "in all situations". A {Virus} augment (Rampart Guardian, Child of Aether)
// is the other.
// `doubleStats` (batch-wood-a.ts, shared with Burgeon, which prints the same
// verb) solves for the layer-3 delta that makes the BOARD read twice what it
// read — the promise the card actually makes — and does both stats together
// because {Balanced} couples them.
const doubleSelf: EffectDef = {
  run: (g, ctx) => {
    const self = selfOf(g, ctx);
    if (!self) return;
    doubleStats(g, self, 'both');
  },
};
card('Surly Stalker', {
  abilities: [{
    type: 'triggered', events: ['attacked', 'blocked'], self: true,
    bounded: true, graftCause: true,
    label: 'double my power and defense until regroup (attacking/blocking alone)',
    when: (g, self, ev) => {
      const b = g.s.battle;
      if (!b) return false;
      const grid = ev.type === 'attacked' ? b.columns : Object.values(b.blocks);
      const alive = grid.flat().filter(id => g.entity(id));
      return alive.length === 1 && alive[0] === self.id;
    },
    effect: doubleSelf,
  }],
  graftEffect: { bounded: true, effect: doubleSelf },
});

// "[Augment] {Haste} {Alluring} Eel Unit" — b/1 1/3. Type-line [Augment]
// grants {Alluring}; printed.augmentAttrs carries it, and printed.attrs keeps
// it live when played normally ({Haste}: playable in the haste step, CR 803.2).
card('Tempest Wrangler', {});

// "{Haste} Lizard Fish Beast Unit" — b/3 7/2 vanilla haste beater (CR 803.2).
card('Tidal Menace', {});

// "For each player, recall target unit that player controls." — bb/2,
// {Battle} Mystic Spell. CR 110.1a: BOTH units are declared targets, chosen
// as the spell goes on the stack — `count: 2, min: 0` with a one-per-
// CONTROLLER restriction, spelled out six lines below. (The "⚠ the engine's
// cast-time targeting holds one target per part, so the CASTER picks both
// units mid-resolution" line that used to sit here contradicted it.)
// Region-scoped (CR 101.6).
card('Tidal Reversion', {
  spellEffect: {
    // CR 110.1a: "recall target unit that player controls" is a DECLARED target —
    // one per player, all chosen as the spell goes on the stack rather than
    // mid-resolution. Expressed as two unrestricted-`what` slots with a
    // one-per-CONTROLLER restriction rather than ['allyUnit','enemyUnit'], so
    // the caster may name either player's unit first.
    // CR 110.7: min 2. It was min 0 so that an empty board on one side would not
    // stop the spell; Caleb ruled the opposite ("You can't play it if one
    // player doesn't have a valid target, but it will still resolve if one of
    // the selected targets is removed"), so both are required at cast and the
    // run below still recalls whichever is left.
    targets: {
      what: 'unit', count: 2, min: 2,
      symmetric: true,
      prompt: 'Tidal Reversion: recall target unit (one per player)',
      restrict: (_g, t, tc) => !isEntityTarget(t)
        || !(tc.chosen ?? []).some(c => isEntityTarget(c) && c.controller === t.controller),
    },
    run: (g, ctx) => {
      if (!ctx.targets.some(isEntityTarget)) {
        g.ev('info', 'Tidal Reversion: no unit is targeted — nothing is recalled.');
        return;
      }
      for (const t of ctx.targets) {
        if (!isEntityTarget(t)) continue;
        const u = g.entity(t.id);
        if (u) g.recall(u);
      }
    },
  },
});

// "When a player is dealt combat damage, [Switch1] Create a 2/2 unit." —
// bb/3 1/4. Fires on 'lifeLost' with why 'combat' (ANY player; the event is
// region-scoped in battle, CR 101.6). Bounded (CR 109.9); the 2/2 is the bounded graft.
// The 2/2 is created where the SOURCE is (CR 601.5: ctx.region). This card WAS
// the withdrawn home-region rule's rationale — "a token minted while Tidelurker attacks must be home to
// block the counterattack" — and the source-region ruling (now CR 601.5) withdrew it: the 2/2 minted mid-attack
// stands in the enemy region, in no column, blocks nothing, and walks home at
// regroup. The designer confirmed the power cut.
const makeTwoTwo: EffectDef = {
  creates: ['Unit Token'],
  run: (g, ctx) => {
    g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [2, 2] });
  },
};
card('Tidelurker', {
  abilities: [{
    type: 'triggered', events: ['lifeLost'], bounded: true, graftCause: true,
    label: 'create a 2/2 unit (a player was dealt combat damage)',
    when: (g, self, ev) => ev.data?.why === 'combat',
    effect: makeTwoTwo,
  }],
  graftEffect: { bounded: true, effect: makeTwoTwo },
});

// "You may play me into an open spot in your formation." — b/1 2/2 {Battle}
// Fish Unit.
//
// Rewritten 2026-08-22 (playtest UFAB): the whole card is one engine
// flag. `playsIntoFormation` makes the spot part of the CAST — asked in the
// same window as X, mods, targets and costs (CR 702.3), and taken at resolution
// atomically with the spawn, so the unit's first appearance anywhere is
// already standing in the line.
//
// It used to be a triggered ability on its own `spawned` event, calling CR 602.6's
// `E.placeInFormation` when the trigger resolved. That read the printed words
// as an effect, and the report is what it cost: *"Tiderunner Initiate should
// never have entered the Invader's zone. It gets played directly into the
// formation, not as a trigger that happens when it enters."* Playing it
// spawned a unit into the region with no column — which is precisely what the
// client draws as the invader's zone — stacked a trigger, and handed the
// opponent a priority window; in the reported game Good Whale and Tidal
// Reversion used it to recall the Initiate before it ever reached the line.
//
// CR 602.6 keeps `placeInFormation` for what it was written for: an EFFECT that
// creates a unit in a formation (Hooba-Bot/Lin/God/Pon). Those units really
// are made and then placed. This one is played into a spot.
card('Tiderunner Initiate', { playsIntoFormation: true });

// "Reveal the top eight cards of the deck. Choose up to two of them with
// total cost 8 or less. You may play them now, for free. Recycle the rest."
// — bbb/8, {Battle} Cosmic Spell. Picks are sequential ("Done" stops early);
// free plays go through playInline (units spawn, spells resolve immediately —
// ⚠ see playInline; a played spell is then binned as usual). The rest recycle
// to the bottom in revealed order.
//
// CR 107.3a: an X card among the eight counts as cost 0 against the [8] budget
// — no X has been paid for a card sitting in a deck, so it has no cost, and
// the standing steer takes the reading that lets more things happen (the card
// is choosable, and plays for free at X = 0 like any other free release,
// CR 202.6). `manaOf` is the right read here.
/**
 * Can Tides of the Cosmos offer this revealed card at all? Two things the
 * RAQ says it cannot play, whatever the budget:
 *  · CR 107.4a — point 6: "Any spells with X cost can only be played with X=0 …
 *    you CANNOT play Frosted Denial from Tides of Cosmos." A card that prints
 *    "X can't be zero" (`xMin` above 0) has no legal free play.
 *  · CR 702.4e — point 5: "Any additional [cost] of the card must be paid. That
 *    means you CANNOT use Volatile Toxicity on Towering Colossus from same
 *    Tides." A card whose bracketed cost cannot be paid right now — before
 *    either pick is on the stack, so the other revealed card is never a payer
 *    — is not offered. (Paid as it is played, through `playInline`.)
 *  · CR 110.7 (CT-308, report #238) — Caleb, on this very card and Tidal
 *    Reversion: "You can't play it if one player doesn't have a valid target".
 *    A card whose REQUIRED targets cannot all be filled is not offered — the
 *    gate a play from hand passes (`castable`), at the X = 0 a free play has.
 */
const tidesCanPlay = (g: E, name: string, region: number, seat: Seat): boolean => {
  const c = getCard(name);
  if (c.kind === 'object') return false;   // a game object is never played
  if (c.mana === 'X' && (c.xMin ?? 0) > 0) return false;
  return inlineCostPayable(g, seat, name, region, false) && inlineTargetsFillable(g, seat, name, region);
};

card('Tides of the Cosmos', {
  spellEffect: {
    run: (g, ctx) => {
      // CR 408.2b (report #268): eight off a short deck reach the mark, and the
      // recycle pile is shuffled in under what is left — `revealTop` does it
      const top = g.revealTop(ctx.controller, 8);
      if (!top.length) {
        g.ev('info', 'Tides of the Cosmos: the deck is empty — nothing is revealed.');
        return;
      }
      // CT-302 / report #219: the eight are PUBLIC, so the reveal is a typed
      // event the other seat's client can draw as cards (ui/reveal.ts), with
      // the same log line. The caster is the `chooser` only when the first
      // pick below will actually be asked — the same filter, read once here
      // before anything moves — or the caster would see the eight nowhere.
      const asked = top.some(n => manaOf(n) <= 8 && tidesCanPlay(g, n, ctx.region, ctx.controller));
      g.ev('revealed', `Tides of the Cosmos reveals: ${top.join(', ')}.`, {
        seat: ctx.controller, n: top.length, cards: top, source: 'Tides of the Cosmos',
        ...(asked ? { chooser: ctx.controller } : {}),
      });
      const picks: number[] = [];
      let budget = 8;
      for (let k = 0; k < 2; k++) {
        const opts = top
          .map((n, i) => ({ label: `${n} [${manaOf(n)}]`, value: i, card: n }))
          .filter(o => !picks.includes(o.value) && manaOf(top[o.value]!) <= budget
            && tidesCanPlay(g, top[o.value]!, ctx.region, ctx.controller));
        if (!opts.length) break;
        const pick = ctx.choose(`pick${k}`, {
          kind: 'electricPath', seat: ctx.controller,
          prompt: `Tides of the Cosmos: play a revealed card for free (${budget} total cost left), or Done`,
          options: [...opts, { label: 'Done', value: -1 }],
          // the client's reveal picker (display only). The kind stays
          // 'electricPath' although these values are deck positions, not
          // entity ids: `referenceKey` (server/rooms.ts) records a decide by
          // its KIND, so a new kind re-keys every saved game that holds this
          // question. The client pings no option of a pick-set decision.
          pickSet: { budget, picked: k, max: 2, group: 'reveal' },
        }) as number;
        if (pick < 0) break;
        picks.push(pick);
        budget -= manaOf(top[pick]!);
      }
      // commit: remove the revealed cards, play the picks, recycle the rest
      g.takeTop(ctx.controller, top.length);
      for (const i of picks) {
        const name = top[i]!;
        g.ev('info', `Tides of the Cosmos: ${g.pname(ctx.controller)} plays ${name} for free.`);
        // CR 701.4a `from: 'deck'` — THE FIFTH ZONE, and the one the owner's ruling
        // reached without naming: *"If it originates from the cache or bin or
        // somewhere else, it's not played from the hand."* These eight cards
        // were revealed off the TOP OF THE DECK and are played from there;
        // none of them was ever in a hand. So Proph and Stalwart Sentinel DO
        // fire on a Tides play — the only one of the three mid-resolution
        // players that feeds them. See `InlinePlayZone` for why the engine's
        // own union does not carry 'deck' yet.
        // CR 701.2c, 803.6j — RAQ point 3: "Tides allows you to play Viruses/Ambushes/
        // Prophecy (you still look at 'main' cost of the card, even if you
        // used it as Ambush/Prophecy)". Asked here, as each card is played,
        // and only when a mode is actually open — so a pick with no
        // alternative raises no new question and an old game replays as it
        // was. Only on the push path: an Ambush and a battle Virus exist only
        // in a battle window, and Tides is a {Battle} card.
        const modes = inlinePlayGoesToStack(g) ? inlineModes(g, name, ctx.region, ctx.controller) : [];
        const mode = modes.length ? ctx.choose(`mode${i}`, {
          kind: 'electricPath', seat: ctx.controller,
          prompt: `Tides of the Cosmos: how do you play ${name}?`,
          options: [{ label: `Play ${name}`, value: 'play' }, ...modes.map(m => ({
            label: m === 'virus' ? `${name} as a Virus (augment a unit)`
              : m === 'ambush' ? `${name} as an Ambush` : `Prophesy ${name} (cache it with its prophecy)`,
            value: m,
          }))],
        }) as 'play' | InlineMode : 'play';
        const r = playInline(g, ctx, name, `play${i}`, ctx.controller,
          { from: 'deck', ...(mode !== 'play' ? { mode } : {}) });
        // a played spell card is binned as normal; a fizzled spell unit never
        // spawns and is binned too; units stay in play
        //
        // ⚠ CR 701.4: NONE of that is this card's business once the play is on the
        // stack. `'stacked'` means `E.dischargeItem` owns the disposal — and it
        // reaches the SAME two destinations by the same two rules (the CR 406.4a
        // "Erase me." branch and `toBin(…, 'stack')`, i.e. CR 405.4a's pinned
        // not-a-trash), so the answer below is unchanged and only the hand
        // that gives it moved.
        const kind = getCard(name).kind;
        if (r.outcome !== 'stacked' && r.outcome !== 'cached'
          && (kind === 'spell' || (kind === 'spellUnit' && r.outcome === 'fizzled'))) {
          if (r.eraseSelf) {
            // CR 406.4a: the spell printed "Erase me." and said so as it
            // resolved. Same shape (and same log sentence) as the eraseSelf
            // branch of E.dischargeItem — no bin, so CR 801.2c never comes up, and
            // the 'erased' event is what files it on the public pile (CR 407.1).
            g.ev('erased', `${name} erases itself — it does not go to a bin.`,
              { seat: ctx.controller, card: name });
          } else {
            // CR 405.4a: through the choke point, not a raw `bin.push`.
            //
            // ⚠ THE `from` IS THE RULES QUESTION, and it is 'stack' — NOT a
            // trash. The card was PLAYED and it RESOLVED; `playInline` skips
            // the stack for engine reasons (there is no priority window to
            // open on a free mid-resolution play), and the stack clause (CR 801.2b) is
            // not really about the zone, it is the old trashing ruling's own sentence *"a spell or
            // ability going to the bin AFTER RESOLVING does not [trash]"*. The
            // zone is how that is normally detected, not what it means.
            //
            // Reading it the other way ('deck', the zone the card physically
            // left) would trash it, and then the SAME spell would trash when
            // Tides played it and not trash when it was cast from hand — two
            // routes to "play a spell", two answers. That is precisely the bug
            // class that was closed when the trashing rule (CR 801.2) was made to key on the
            // destination rather than on the object.
            //
            // It also matches the pool: the other two `playInline` callers
            // that dispose of a card (Hooba-Pon, Insidious Invitation) already
            // pass 'stack' for a fizzled spell unit. All four sites agree.
            g.toBin(ctx.controller, name, 'stack');
          }
        }
      }
      for (let i = 0; i < top.length; i++) {
        if (!picks.includes(i)) g.recycleToBottom(ctx.controller, top[i]!);
      }
    },
  },
});

// "Each player recalls two of their units. If four or more units were recalled this
// way, repeat this." — b/4, {Battle} Bedlam Maelstrom Spell. Per iteration
// each present player recalls two of their units (all of them when they have
// two or fewer — no choice needed then); 4+ recalls repeat the whole thing.
// Terminates naturally (recalled units leave play); iteration cap as a belt.
card('Upheaval', {
  spellEffect: {
    run: (g, ctx) => {
      for (let iter = 0; iter < 20; iter++) {
        const picks: Entity[] = [];
        for (const seat of presentSeats(g, ctx.region)) {
          const pool = g.unitsOf(seat, ctx.region);
          if (pool.length <= 2) { picks.push(...pool); continue; }
          const chosen: Entity[] = [];
          for (let k = 0; k < 2; k++) {
            const u = chooseUnit(g, ctx, `up${iter}:${seat}:${k}`, seat,
              pool.filter(x => !chosen.includes(x)),
              `Upheaval: choose a unit to recall (${2 - k} to go)`);
            if (u) chosen.push(u);
          }
          picks.push(...chosen);
        }
        // CR D7.3/CT-74: every present seat can be here with no unit to recall —
        // the pools are all empty, `picks` comes back empty and the iteration
        // broke out in silence.
        if (!picks.length) {
          g.ev('info', iter === 0
            ? 'Upheaval: nobody here has a unit to recall.'
            : 'Upheaval: no units are left here to recall — it stops.');
          break;
        }
        for (const u of picks) g.recall(u);
        if (picks.length < 4) break;
        g.ev('info', `Upheaval: ${picks.length} units recalled — repeat.`);
      }
    },
  },
});

// "[zero]: [Switch1] Recall me." — bb/3 4/3 Cloud Spirit Unit. A zero-mana
// activated ability; the [Switch1] recall is the bounded graft (on a host it
// recalls the host). Bounded once per turn (CR 109.9).
const recallSelf: EffectDef = {
  run: (g, ctx) => {
    const self = selfOf(g, ctx);
    // test/65: on a host, or once the body is already gone, there is nothing to
    // recall — and saying so is the difference between a rule and a bug
    if (!self) {
      g.ev('info', `${ctx.sourceName}: there is nothing left to recall — nothing happens.`);
      return;
    }
    g.recall(self);
  },
};
card('Vaporweave Eidolon', {
  abilities: [{
    type: 'activated', cost: { mana: 0 }, bounded: true, graftCause: true,
    label: '[zero]: recall me',
    effect: recallSelf,
  }],
  graftEffect: { bounded: true, effect: recallSelf },
});

// "When I activate, if you have at least [b][b][b], create a Shard.
// (It spawns dormant.)" — b/0 2/0, [b] Water Resource. NOT PARKED: that
// sentence is the Manual p.18 general rule reprinted as reminder text, live in
// apply.ts::maybeGrantShard for all seven elements. Bare is CORRECT — the face
// owns no behaviour. ⚠ Adding it here would double the bonus for water and,
// once the rule moved off maybeGrantShard, delete it for the four elements
// with no printed face. CR 106.7c; guarded by test/12-fire-a's sweep.
// (Note: printed.kind is 'unit', so the shared deck legally contains it;
// played, its 0 toughness kills it immediately — harmless.)
card('Water Resource', {});

// "[Augment] Whenever one or more other cards enter a player's hand during
// battle, you may pay [one] to create a 2/2 unit." — b/5 3/3. Text-box
// [Augment]. Same channel as Rider of the Tides, and the same rewire (CR 402.4) onto
// 'handEntered' alone (see that card for why keeping 'draw'/'despawned' would
// double-fire).
//
// "ONE OR MORE" IS WHY THE EVENT IS PER-MOVE AND NOT PER-CARD: Zephyrzoa
// recalling a fourteen-card bin is ONE firing, exactly as a two-card draw
// always was. "OTHER" excludes the carrier's own card — `ev.data.unit` is the
// recalled entity, stamped by `toHand`'s `from: 'play'` route.
// The [one] payment is a mid-resolution pay-or-decline (CR 111.9), skipped outright
// when the controller cannot pay.
card('Xenopod Progenitor', {
  augmentText: [{
    type: 'triggered', events: ['handEntered'],
    label: 'you may pay [one] to create a 2/2 unit (a card entered a hand)',
    when: (g, self, ev) =>
      g.s.phase === 'battle' && g.s.battle?.region === self.region
      && ev.data?.unit !== self.id,
    effect: {
      creates: ['Unit Token'],
      run: (g, ctx) => {
        if (g.openMana(ctx.controller) < 1) {
          g.ev('info', 'Xenopod Progenitor: no open mana to pay [1] — no unit.');
          return;
        }
        const pay = ctx.choose('pay', {
          kind: 'payOrDecline', seat: ctx.controller,
          prompt: 'Xenopod Progenitor: pay [1] to create a 2/2 unit?',
          options: [
            { label: 'Pay [1] — create a 2/2 unit', value: true },
            { label: 'Decline', value: false },
          ],
        });
        if (!pay) { g.ev('info', 'Xenopod Progenitor: the [1] is declined — no unit.'); return; }
        g.payMana(ctx.controller, 1);
        g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [2, 2] });
      },
    },
  }],
});
