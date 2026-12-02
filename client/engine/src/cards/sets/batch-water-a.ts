/* batch-water-a — owned by one card-scripting agent; see sets/index.ts for
 * ordering rules. Cards are scripted here from printed.json data (never
 * hand-copied); printed text quoted in comments for review.
 *
 * Graft markers: [Switch] = unbounded graft, [Switch1] = bounded (once/turn).
 *
 * Rules referenced: CR 109.3a, 109.3b (conditions at event time, amounts at resolution),
 * CR 704.6, 704.6b (fizzle vs partial), CR 111.9 (mid-resolution payments via ctx.choose),
 * CR 803.4 (bounded budgets per card), CR 601.1a (regions exclusive — listeners are
 * region-scoped), CR 505.6 ("this battle" counters are per region-battle),
 * CR 803.6 (ambush details).
 *
 * GLIMPSE (Celestial Purge / Oracle of Foretelling / Premonition) is REAL as
 * of the Light & Dark expansion: E.glimpse (CR 801.9) reveals the top N, caches
 * exactly ONE of the glimpser's choice and recycles the other N-1 to the
 * bottom of the deck; the cached card is playable until end of turn — pay the
 * mana, ignore affinity, obey timing. It replaced a pre-cache approximation
 * that put the kept card permanently into HAND instead of the cache.
 *
 * PARKED (needs engine primitives that do not exist; subsets implemented):
 *  - Dreadspawn Horror: NO LONGER parked. The self-static (-1/-1 per card in
 *    the controller's hand, computed live in effStats) covers BOTH forms —
 *    mod-carried statics anchor on the host (E.anchored), so the same def
 *    donates correctly (un-parked 2026-08-18). This entry outlived it.
 *  - Lurking Slimebeast: NO LONGER parked. The oracle file once spelled its
 *    Ambush cost as the word "[three_blue]", which the extractor could not
 *    read; it is "[3b]" at source now, so the Ambush mode is real and needs
 *    nothing from this file.
 *  - Amphivore: NO LONGER parked (the 2026-08-23 ruling, CR 722.7). This note used to say
 *    bounded grafts "correctly run once" and targeted grafts could not
 *    collect extra targets. The ruling says the opposite on both counts
 *    ("Any Bounded Grafts will be repeated"; costs are paid thrice), and
 *    composeParts now materializes the copies as separate parts, each with
 *    its own targets and [cost] — see EffectDef.graftCopies.
 */
import type { CardName, EffectPart, Entity, EntityId, FormationSpot, Seat, StackItem, TargetRef } from '../../types.ts';
import type { E, InlineCostAsk } from '../../engine.ts';
import { ambushEffect, card, getCard, isGraftMultiplier, isSpellEffect, playedKind, requiresTargets, specForSlot, unitRestrict, type EffectCtx, type EffectDef, type ResolvedTarget } from '../dsl.ts';
import { selfOf, isEnt, isUnitCard, inlineMode, eraseFromPlay, perSeatRows } from './helpers.ts';

// ─────────────────────────── shared helpers ───────────────────────────

/**
 * Play a card as part of an effect's resolution — Hooba-Pon's and Insidious
 * Invitation's "play a unit from hand", Tides of the Cosmos' "play them now",
 * Spell Excavation's bin play.
 *
 * ── CR 701.4: THIS IS A REAL PLAY, AND A REAL PLAY GOES ON THE STACK ─────────
 *
 * It used to run the played card's effect IN PLACE, inside the resolution that
 * played it, so nobody ever held priority between "you play it" and "it
 * resolves" (divergence inventory §2a, RESPONSE WINDOW MID-RESOLUTION). It
 * does not any more, wherever there is a priority regime to hand a window to:
 * the card is built into a `StackItem`, everything about the play that has to
 * be DECLARED is declared here (its target CR 702.3c, its mode CR 702.5 and — Hooba-Pon —
 * the formation spot it is played into, CR 702.3e), and `E.commitItem(…, 'push')`
 * puts it on the stack exactly as `playAtTiming` does for a card played out of
 * a hand. The outer resolution finishes, `finishResolutionTail` hands out
 * priority, and the played card is sitting there: respondable, negatable,
 * visible, with its cost already paid.
 *
 * ⚠ WHERE IT STILL RESOLVES IN PLACE, and why that is not an approximation.
 * `then` is chosen by the same rule `playAtTiming` uses: **battle pushes,
 * everything else resolves.** Outside a battle priority window there is nobody
 * to hand priority to — deployment and the haste step are hidden simultaneous
 * segments with no response windows at all, and between combat sub-steps
 * triggers are special actions with no priority. Pushing there would be
 * worse than wrong: nothing drains a planning-phase stack, and
 * `pumpCombatDamage` refuses to run while the stack is non-empty, so an item
 * pushed in either place would strand the game. `inlinePlayGoesToStack` is
 * that gate and it is deliberately narrow.
 *
 * ⚠ HOW THIS CANNOT REPRODUCE THE RESOLVE-SNAPSHOT HAZARD. A `'resolve'`
 * suspension carries a whole-`GameState` snapshot and `E.resumeResolve` does
 * `this.s = snap`, so anything a SECOND seat landed while that question was
 * open would be erased by the answer (130-seat-aware-gate §3). Nothing here is
 * ever exposed to that, and the reason is structural rather than defensive:
 * **the window opens only after the resolution has completely finished.** The
 * questions below are asked through `ctx.choose`, which rides the OUTER
 * suspension, and while any of them is open `apply()` refuses every action
 * from both seats (`decisionBlocks`: a battle decision is never inside a
 * hidden segment, and a live resolve-snapshot blocks the other seat even in
 * one). Priority is handed out by `finishResolutionTail`, which runs after
 * `resolveItem` has RETURNED — after the last suspension was answered and
 * cleared. There is no instant at which a snapshot is live and somebody else
 * may act, so nothing done in the window can be rewound by an answer. No gate
 * in `apply.ts` had to change for this, and none should be relaxed for it.
 *
 * `seat` is who is doing the playing (Insidious Invitation walks every seat in
 * turn); it defaults to the effect's controller. `outcome` is:
 *  · `'stacked'` — CR 701.4's path. The card is ON THE STACK and the ENGINE owns
 *    everything from here: its resolution, its CR 704.6 fizzle, and where its card
 *    goes afterwards (`dischargeItem` — a bin, an "Erase me.", or the CR 704.2c
 *    Unstable erase). A caller must not bin it, place it or erase it.
 *  · `'unit'` (a plain unit body), `'ok'` (a spell, or a spell unit whose
 *    spell part resolved) or `'fizzled'` (a targeted spell with no candidates
 *    — the body never arrives): the in-place path, unchanged.
 * `unit` is the spawned body when there is one, so a caller that has somewhere
 * to put it (Hooba-Pon's formation) can. Never set on `'stacked'`, where the
 * body does not exist yet and the spot was declared with the play instead.
 *
 * It lives in THIS file, not helpers.ts, because it is card behaviour rather
 * than a shared idiom, and in the water-A batch because index.ts imports this
 * module before batch-water-b — the importing direction that leaves
 * registration order (= deck order) untouched.
 */
export type InlinePlay = {
  /** `'cached'` — CR 803.7n: played as a Prophecy, the card went to the cache;
   * like `'stacked'`, the caller must not bin it */
  outcome: 'unit' | 'ok' | 'fizzled' | 'stacked' | 'cached';
  unit?: Entity;
  /**
   * CR 406.4a: the resolving effect raised **"Erase me."** (`ctx.eraseSelf()`).
   * There is still no stack item to flag — `playInline` is the whole point of
   * not making one — so the request is RECORDED here and the CALLER, which is
   * the thing that decides where the card goes, honours it by erasing instead
   * of binning. That mirrors `E.dischargeItem`, where the same flag rides
   * `StackItem.eraseSelf` and the same single site reads it.
   *
   * Never true on `'fizzled'`: a fizzle means `eff.run` never ran, so nothing
   * could have raised it (the same reason a negated spell never self-erases).
   */
  eraseSelf?: boolean;
};

/**
 * CR 701.4a — the zone a mid-resolution play came OUT of, which is the whole of
 * what Proph and Stalwart Sentinel read ("when you play a card from anywhere
 * other than your hand"). Owner, answering round-32 Q3: *"Those cards are
 * still cast. It matters WHERE they come from. If the card originates in the
 * hand, it's played from the hand. If it originates from the cache or bin or
 * somewhere else, it's not played from the hand."*
 *
 * It is a REQUIRED field of `InlinePlayOpts` below, and `opts` is a REQUIRED
 * parameter of `playInline`, on purpose: a play always comes out of somewhere,
 * so the compiler — not a hand-typed list of the three cards that call it
 * today — is what makes the fourth caller answer the question. That is the
 * guard, and 241-played-from-zone.test.ts is the second one.
 *
 * ⚠ `'deck'` IS THE "SOMEWHERE ELSE" THE RULING REACHES AND NOTHING HAD A NAME
 * FOR. Tides of the Cosmos plays off the REVEALED TOP OF THE DECK — a fifth
 * zone, and by the ruling above emphatically not the hand. `types.ts` and
 * `spawnUnit`'s opts both carried `'hand' | 'cache' | 'bin'` and were simply
 * narrower than the game is; both are widened now and the local cast that
 * bridged the gap (`engineZone`) is deleted. Every consumer of the field is a
 * passthrough (`...(item.from ? { from: item.from } : {})`) or an `=== 'hand'`
 * compare, so widening the union changed no behaviour — it only stopped the
 * type lying about which zones exist.
 */
export type InlinePlayZone = 'hand' | 'cache' | 'bin' | 'deck';


/** What a caller may ask a mid-resolution play to carry onto its stack item. */
export type InlinePlayOpts = {
  /**
   * CR 701.4a: WHERE this play originated. Required — see `InlinePlayZone`.
   * Carried onto the stack item (`StackItem.from`) on the push path and
   * onto the hand-rolled 'spellPlayed' / the body's 'spawned' on the in-place
   * path, so a mid-resolution play answers "from anywhere other than your
   * hand" the same way an ordinary cast does.
   */
  from: InlinePlayZone;
  /**
   * CR 803.8c: the play makes the card {Unstable} — Spell Excavation's bin play,
   * *"it will be erased, not binned"*. On the stack that is a STAMP, read by
   * the one predicate every stack exit shares (`E.itemIsUnstable`), so the
   * erase happens at `dischargeItem` on resolution, on a fizzle (CR 704.6) and on a
   * NEGATION alike. That last one is new and is the point: an excavated spell
   * answered by Dematerialize is now erased rather than falling into a bin the
   * card says it never reaches.
   */
  unstable?: boolean;
  /**
   * CR 702.3e: the card is played INTO the player's formation (Hooba-Pon's "into an
   * open position in my formation"), so WHERE is part of the play and is
   * declared here, before anyone may respond — never afterwards, which is what
   * `E.placeInFormation` is for and why the two are different rules.
   */
  intoFormation?: boolean;
  /**
   * CR 701.2c — RAQ "[Solved] Tides of Cosmos - all you need to know.", point 3:
   * *"Tides allows you to play Viruses/Ambushes/Prophecy."* The alternative
   * MODE the card is played in, on the push path only (a battle window, the
   * only place an Ambush or a battle Virus exists). Absent = the plain play.
   * The caller offers a mode only when `inlineModes` lists it.
   */
  mode?: InlineMode;
  /**
   * CR 102.5a (CT-245): the card's OWNER, when the seat playing it is somebody
   * else — Wake the Dead plays out of "any bin", and a card raised out of the
   * opponent's bin is borrowed, not naturalised (CARD-TODO #17). Absent = the
   * player owns it. Carried onto the stack item (`StackItem.owner`) and from
   * there onto the body. CR 102.4 / CT-233: also a card taken out of a hand
   * where another player owned it (Hooba-Pon, Insidious Invitation).
   */
  owner?: Seat;
};

/**
 * CR 702.4e, 702.4a: can `seat` pay `name`'s bracketed additional cost right now — the
 * gate a mid-resolution play shares with an ordinary cast (`castable`), so a
 * card whose [cost] cannot be paid is never offered. `inHand`: the card is
 * still in the hand being read, and it cannot discard ITSELF to pay its own
 * "[Discard two cards]" (castable's reserve of 1).
 */
export const inlineCostPayable = (g: E, seat: Seat, name: string, region: number, inHand: boolean): boolean => {
  const cost = getCard(name).spellEffect?.castCost;
  return !cost || g.canPayCastCost(seat, cost, region, inHand ? 1 : 0);
};

/**
 * CR 110.7 (CT-308, report #238) — can every REQUIRED target of `name` be filled
 * right now, with distinct targets? The gate a mid-resolution play shares with
 * an ordinary cast (`castable`'s `requiredSlotsFillable`), so a card that
 * could not be played from hand for want of a target is never offered.
 * Caleb, on Tidal Reversion under Tides of the Cosmos (RAQ thread
 * 1410252965276684418): *"You can't play it if one player doesn't have a
 * valid target, but it will still resolve if one of the selected targets is
 * removed."*
 *
 * Judged at X = 0, the only X a mid-resolution play is ever declared with:
 * nothing here sizes X from mana (CR 107.4a — Tides plays an X card at X = 0),
 * and a VARIABLE cost's X ("[Sacrifice X units]") only sizes an "up to X"
 * spec, which requires nothing.
 */
export const inlineTargetsFillable = (g: E, seat: Seat, name: string, region: number): boolean => {
  const t = getCard(name).spellEffect?.targets;
  return !t || !requiresTargets(t) || g.requiredSlotsFillable(t, region, seat, undefined, [0]);
};

/**
 * CR 702.3c (CT-308) — how a mid-resolution play asks one target slot: the
 * resolving effect's `ctx.choose`, keyed per part and per slot, fed the cast
 * window's own decision (`E.collectInlineTargets`).
 *
 * ONE carve-out, for saved games: a question with exactly ONE option is a
 * forced move and is answered without asking. The inline path always
 * answered its lone candidate itself; asking now would put a decision into
 * every recorded game whose free play had a single legal target, and the
 * next recorded action would be refused against it. It never hides a choice:
 * an "up to" slot, or any slot once its minimum is met, carries the "no more
 * targets" stop and so has two options.
 */
const inlineTargetAsk = (ctx: EffectCtx, key: string): InlineCostAsk => (pi, slot, d) =>
  d.options.length === 1 ? d.options[0]!.value : ctx.choose(`${key}:t${pi}.${slot}`, { ...d, kind: 'targets' });

/** CR 701.2c: the alternative ways a card can be played mid-resolution */
export type InlineMode = 'virus' | 'ambush' | 'prophecy';

/** CR 701.2c: what `seat` could play `name` as, right now, besides the plain play —
 * a Virus needs a unit to go on, an Ambush an ally to swap with, a Prophecy
 * only its printed banner. Free plays ignore timing and the mode's own cost
 * line ("you still look at 'main' cost of the card"), so neither is read. */
export const inlineModes = (g: E, name: string, region: number, seat: Seat): InlineMode[] => {
  const c = getCard(name);
  const out: InlineMode[] = [];
  if (c.virus && virusHosts(g, region).length) out.push('virus');
  if (c.ambush && g.targetCandidates(specForSlot(ambushEffect(name).targets!, 0), region, undefined, seat).length) out.push('ambush');
  if (c.prophecy) out.push('prophecy');
  return out;
};

/** CR 701.2c, 723.2, 723.4, 721.4a: the hosts a Virus played mid-resolution may go
 * on — EXACTLY the hosts a Virus applied from hand in the battle may go on
 * (`E.battleVirusHosts`): every unit in the battle region, either side (a Virus
 * may augment an enemy), then the spells on that region's stack, then the
 * spell tokens standing in play there, narrowed by CR 110.12 (Gatekeeper of
 * Souls, CT-331) because applying a Virus targets its host (CR 110.10a).
 *
 * CT-416: the stack spells and spell tokens are hosts here too. The RAQ write-up of Tides
 * (1396955380000755795): "Tides allows you to play Ambushes/Prophecy and apply
 * Viruses"; Caleb, asked whether Tides can put a Virus on an enemy unit: "So,
 * I want it to be yes" (1356456406206775407). A Virus Tides plays is applied
 * as a Virus, and nothing narrows where a Virus may go when Tides is what
 * plays it. The item Tides resolves cannot be a host (CR 723.4d): it has left
 * the stack. */
const virusHosts = (g: E, region: number): TargetRef[] => g.battleVirusHosts(region);

/**
 * CR 701.2c: play `name` in an alternative mode, mid-resolution, on the push path.
 * Each one is what its own action does from a hand, minus the payment (the
 * play is free) and minus the timing gate (Tides ignores timing):
 *  · Virus — the augment item `doAugment` builds, aimed at a unit chosen here,
 *    on the stack above everything (CR 701.2: applying a mod is not playing).
 *  · Ambush — the 'ambush' item `doAmbush` builds, its ally chosen here (CR 110.1a).
 *  · Prophecy — the card is cached with its banner's condition (CR 803.7), as
 *    `doProphesy` does; nothing reaches the stack.
 */
const playInlineMode = (
  g: E, ctx: EffectCtx, name: string, key: string, seat: Seat, mode: InlineMode, from: InlinePlayZone,
  owner: Seat | undefined,
): InlinePlay => {
  const c = getCard(name);
  // CR 102.4, 102.5a (CT-367): `owner` is the card's owner, when somebody else's
  // card is played. Every item and cache entry a mode builds carries it, as the
  // plain play's does (declareInlinePlay); absent when the player owns it.
  if (mode === 'prophecy') {
    const banner = c.prophecy!;
    const ev = g.ev('prophesied',
      `${g.pname(seat)} prophesies ${name} (via ${ctx.sourceName}), for free.`,
      { seat, card: name, from, mana: 0, cost: '', condition: banner.condition });
    g.fireEvent('prophesied', ev);
    g.cacheCard(seat, name, from === 'deck' ? 'deck' : 'effect', { prophecy: banner.condition, owner });
    return { outcome: 'cached' };
  }
  if (mode === 'virus') {
    const hosts = virusHosts(g, ctx.region);
    // a unit host keeps its old option value (the bare id); a spell on the stack
    // is offered as its { stack } ref (CT-416)
    const allUnits = hosts.every(r => 'unit' in r && g.entity(r.unit)?.kind === 'unit');
    const picked = (hosts.length === 1 ? hosts[0]! : (() => {
      const v = ctx.choose(`${key}:host`, {
        kind: 'electricPath', seat,
        prompt: allUnits
          ? `${ctx.sourceName}: which unit does ${name} augment as a Virus?`
          : `${ctx.sourceName}: what does ${name} augment as a Virus?`,
        options: hosts.map(r => ({ label: g.targetLabel(r), value: 'unit' in r ? r.unit : r })),
      });
      return typeof v === 'number' ? { unit: v } : v as TargetRef;
    })()) as TargetRef;
    if ('stack' in picked) {
      // CR 723.4: onto a spell on the stack, as `doAugment`'s stack branch builds it
      const target = g.s.stack.find(it => it.id === picked.stack)!;
      const item: StackItem = {
        id: g.s.nextId++, kind: 'virus', card: name,
        label: `${name} (Virus augment on ${target.label})`, controller: seat,
        region: target.region, negated: false, parts: [], hostStack: target.id,
        ...(owner !== undefined && owner !== seat ? { owner } : {}),
      };
      const ev = g.ev('targeted', `${name} targets ${target.label} on the stack.`,
        { item: target.id, region: target.region });
      g.fireEvent('targeted', ev);
      g.pushItem(item);
      return { outcome: 'stacked' };
    }
    // a unit, or (CR 721.4a, CT-407) a spell token in play
    const host = g.entity((picked as { unit: EntityId }).unit)!;
    const item: StackItem = {
      id: g.s.nextId++, kind: 'virus', card: name,
      label: `${name} (Virus augment on ${host.card})`, controller: seat,
      region: host.region, negated: false, parts: [], hostId: host.id,
      ...(owner !== undefined && owner !== seat ? { owner } : {}),
    };
    const ev = g.ev('targeted', `${name} targets ${host.card}.`, { unit: host.id, region: host.region });
    g.fireEvent('targeted', ev);
    g.pushItem(item);
    return { outcome: 'stacked' };
  }
  const spec = specForSlot(ambushEffect(name).targets!, 0);
  const cands = g.targetCandidates(spec, ctx.region, undefined, seat);
  const target = (cands.length === 1 ? cands[0]! : ctx.choose(`${key}:ambush`, {
    kind: 'electricPath', seat, prompt: `${ctx.sourceName}: which ally does ${name} ambush?`,
    options: cands.map(t => ({ label: g.targetLabel(t), value: t })),
  })) as TargetRef;
  const item: StackItem = {
    id: g.s.nextId++, kind: 'ambush', card: name, label: `${name} (Ambush)`,
    controller: seat, region: ctx.region, negated: false,
    parts: [{ effectKey: `ambush:${name}`, targets: [target] }], from,
    ...(owner !== undefined && owner !== seat ? { owner } : {}),
  };
  g.commitItem(item, 'push');
  return { outcome: 'stacked' };
};

/**
 * CR 701.4 — is there a priority window to hand this play to?
 *
 * The same test `playAtTiming` makes, written once: a card played during
 * BATTLE goes on the stack ('push'), and a card played anywhere else resolves
 * where it stands ('resolve'). `priority !== null` and the damage-step
 * exclusion are the two ways a battle can be running with no window open — a
 * combat sub-step (CR 608.3a: triggers there are special actions) and the interval
 * `advanceBattleStep` nulls priority in. Pushing in either would strand the
 * item: `pumpCombatDamage` will not run with a non-empty stack, and nothing
 * outside `settle`'s deployment drain resolves one.
 */
export const inlinePlayGoesToStack = (g: E): boolean =>
  g.s.phase === 'battle' && g.s.priority !== null && !g.s.battle?.damageStep;

/**
 * CR 702.1, 702.3 — DECLARE a card played by an effect: build its item and settle
 * everything the play has to settle before anybody may see it — X and the
 * other variable costs (CR 702.3a), its targets (CR 702.3c), its mode (CR 702.5),
 * the formation spot it is played into (CR 702.3e — the caller's, or the
 * played card's own, CR 602.7), the fixed bracketed costs (CR 702.4e), the
 * played card's own "as I am played" naming (CR 702.3g), its {Modular} mods
 * (CR 702.3b) and the as-you-play options other cards offer (CR 702.3g). ONE function for BOTH branches of `playInline` (CT-332):
 * the in-place branch used to hand-roll its own declaration and skipped the
 * bracketed costs entirely, so a "[Sacrifice a unit]" spell played where
 * nobody could respond was played free of the sacrifice.
 *
 * Everything asked here is asked with `ctx.choose`, so it rides the OUTER
 * resolution's suspension — no nested `'cast'` suspension, which
 * `GameState.decision`'s single slot could not hold anyway. That is also what
 * keeps CR 702.3's rule true for a mid-resolution play: X, mode, target and
 * formation spot are all fixed before the opponent sees the item, so nobody
 * responds to an undeclared spell.
 *
 * `pushed`: the push branch declares the formation spot with the play; the
 * in-place branch leaves it to the caller's `E.placeInFormation` after the
 * spawn, as it always did — nobody can respond in between, so the two are the
 * same moment at the table. Only the push branch asks the {Modular} mods
 * (CR 702.3b) and the as-you-play options (CR 702.3g): both need the stack item.
 */
const declareInlinePlay = (
  g: E, ctx: EffectCtx, name: string, key: string, seat: Seat, opts: InlinePlayOpts, pushed: boolean,
): StackItem => {
  const def = getCard(name);
  const eff = def.spellEffect;
  const parts: EffectPart[] = eff ? [{ effectKey: `spell:${name}`, targets: [] }] : [];
  const part = parts[0];
  // The item exists before its questions so its costs can be paid against it
  // (CR 702.4e); its id is still taken LAST — see below.
  const item: StackItem = {
    id: -1, kind: playedKind(def), card: name, label: name,
    controller: seat, region: ctx.region, negated: false, parts,
    ...(opts.unstable ? { unstable: true } : {}),
    // CR 102.5a (CT-245): a card played out of SOMEBODY ELSE's zone (Wake the
    // Dead's "any bin") stays its owner's card; the body it becomes says so.
    ...(opts.owner !== undefined && opts.owner !== seat ? { owner: opts.owner } : {}),
    // CR 701.4a: the zone this play came out of, exactly where `doPlayCard` and
    // `doPlayCached` put it. `commitItem` copies it onto 'spellPlayed' and
    // 'cardPlayed'; `resolveItem` / `afterParts` hand it to `spawnUnit`, which
    // copies it onto 'spawned'. Set once here, and the whole `from` pipeline (CR 410.6) —
    // both play events AND the body's arrival — carries it for free.
    from: opts.from,
  };
  // CR 702.4e: "Any additional [cost] of the card must be paid." The cast window's
  // own collector, asked through this resolution's chooser. A VARIABLE cost
  // first (it sizes the spell, as in collectTargets), the fixed ones after
  // everything is declared (CR 702.3a, 702.3f).
  const ask = (which: string): InlineCostAsk => (pi, step, d) =>
    ctx.choose(`${key}:${which}${pi}.${step}`, { ...d, kind: 'targets' });
  g.collectInlineCastCosts(item, 'variable', ask('xcost'));
  // CR 111.13a: no mana X is asked — every effect that plays a spell plays it for
  // free, and a free X spell is played with X = 0.
  // CR 702.3b, 724.1: a {Modular} card played by an effect is offered its
  // mods, before the targets as from a hand. On the push branch only: a graft
  // mod is an extra part, and the in-place branch runs the card's own part alone.
  // the kind kept as asked: these stages ask 'targets', 'payOrDecline' and
  // 'electricPath', every one of them a kind `ctx.choose` takes
  const asked = (which: string): InlineCostAsk => (pi, step, d) =>
    ctx.choose(`${key}:${which}${pi}.${step}`, d as Parameters<EffectCtx['choose']>[1]);
  if (pushed) g.collectInlineModular(item, asked('mod'));
  if (eff?.targets && part) {
    // CR 702.3c: declared as the card is played, like every other target — by the
    // cast window's own collector (CT-308), so every slot, kind and count a
    // play from hand asks is asked here too. An empty candidate list is NOT
    // special-cased into an early bin — on the push branch the item is pushed
    // with no target and `resolveItem`'s CR 704.6 branch fizzles it.
    g.collectInlineTargets(item, inlineTargetAsk(ctx, key));
  }
  if (eff && part) {
    // CR 702.5: the modal half, declared before the item is respondable — which is
    // what collectModes does for a card played from a hand.
    const mode = inlineMode(g, ctx, eff, `${key}:mode`, { card: name, targets: part.targets });
    if (mode !== undefined) part.mode = mode;
  }
  let spot: FormationSpot | undefined;
  // CR 602.6f (CT-250): a source that left play remembering its formation
  // still names it, even when nobody is left standing in it
  const remembered = ctx.sourceId !== undefined && g.remembersFormation(ctx.sourceId);
  // CR 602.6e: "my formation" is the one the SOURCE stands in, which after Organic
  // Exchange can be the other seat's line (owner, 2026-10-22: "Source's
  // formation") — the same grid E.placeInFormation reads. With no source the
  // play joins the player's own formation.
  const fseat = ctx.sourceId === undefined ? seat : g.formationSeatOf(ctx.sourceId);
  if (pushed && opts.intoFormation && fseat !== null && (def.kind === 'unit' || def.kind === 'spellUnit')) {
    const slots = g.formationSlots(fseat, remembered);
    if (slots.length) {
      // BL-24: kind 'formationSlot', never 'electricPath' — an electricPath's
      // numeric values are entity ids by contract (CR 802.17) and the client pings
      // them on the board. These are placements. Same kind, and the same
      // opaque `FormationSpot` values, that CR 702.3e's own cast-window ask uses.
      spot = (slots.length === 1 ? slots[0]!.spot : ctx.choose(`${key}:spot`, {
        kind: 'formationSlot', seat,
        prompt: `${ctx.sourceName}: where does ${name} join the formation?`,
        // #107: `spot` alongside `value` — one display payload for every
        // formation ask, so the client can draw the drop target on the line.
        options: slots.map(s => ({ label: s.label, value: s.spot, spot: s.spot })),
      })) as FormationSpot;
    }
  }
  if (spot) {
    item.formationSpot = spot;
    if (remembered) item.formationRemembered = true;
    if (fseat !== null && fseat !== seat) item.formationSeat = fseat;
  } else if (!opts.intoFormation && def.kind === 'unit' && def.playsIntoFormation) {
    // CR 602.7 (CT-564): the PLAYED card's own "You may play me into an open spot
    // in your formation" (Tiderunner Initiate, Trench Stalker) — part of how
    // the card is played whoever made the play, so it is asked here exactly as
    // `E.collectFormationSpot` asks it for a play from hand: the player's own
    // open spots, "stay out of formation" always on the menu (the text says
    // *may*), and nothing asked with no formation (CR 602.7c). Asked on BOTH
    // branches — no caller places a card it did not promise a spot to, so the
    // in-place branch hands the answer to `spawnUnit` itself. A caller that
    // already promises a spot (Hooba-Pon's `intoFormation`) asks that one only.
    const slots = g.formationSlots(seat);
    if (slots.length) {
      // #107: `spot` beside `value` on every option, as at every formation ask
      const out: FormationSpot = { kind: 'out' };
      const options = [
        ...slots.map(s => ({ label: s.label, value: s.spot, spot: s.spot })),
        { label: 'stay out of formation', value: out, spot: out },
      ];
      const own = ctx.choose(`${key}:ownSpot`, {
        kind: 'formationSlot', seat,
        prompt: `${name}: which open spot in your formation is it played into?`,
        options,
      }) as FormationSpot;
      if (own.kind !== 'out') item.formationSpot = own;
    }
  }
  g.collectInlineCastCosts(item, 'fixed', ask('cost'));
  // CR 702.3g (CT-564): "As I am played, name a card" (The Everywhere) is the
  // played card's own question, and a card played by an effect is PLAYED
  // (CR 701.4) — the stage `E.collectAsPlayedNaming` asks for a play from hand,
  // at the same point (after the costs), announced the same way. The answer
  // rides the item to `resolveItem`, or the in-place branch's `spawnUnit`.
  const naming = def.kind === 'unit' ? def.namesAsPlayed : undefined;
  if (naming) {
    const named = ctx.choose(`${key}:named`, {
      kind: 'payOrDecline', seat, prompt: naming.prompt, options: naming.options(g, item),
    }) as CardName;
    g.applyAsPlayedNaming(item, named);
  }
  // CR 112.14c (CT-332): the printed "[Gain N debt]" line (Hyper Beam) is a cost
  // of the PLAY, which `playAtTiming` pays beside the mana — so a free play,
  // which waives the mana and nothing else, still pays it. It is not a
  // `castCost`, which is why neither branch ever saw it.
  if (def.gainDebt) {
    g.ev('info', `${g.pname(seat)} gains ${def.gainDebt} debt — the [cost] of ${name}.`, { seat, card: name });
    g.gainDebt(seat, def.gainDebt);
  }
  // CR 702.3g: LAST, as in the cast window — "As you play a nonunit spell,
  // you may sacrifice me" (Maelstrom Charger) hears a play by an effect too.
  // `commitItem` puts the copies above the pushed item; the in-place branch has
  // no stack for a copy to go on, so it is asked on the push branch only.
  if (pushed) g.collectInlineAsYouPlay(item, asked('ayp'));
  // The id is taken LAST, after every question: `ctx.choose` throws, the suspension rewinds
  // `nextId` to the part boundary and the part replays from the top, so an id
  // spent before a question is spent again on every attempt.
  item.id = g.s.nextId++;
  return item;
};

/**
 * CR 702.3's push path: declare the play, then put it on the stack.
 *
 * NOT hand-rolled past the choke point: `E.commitItem` fires 'spellPlayed' and
 * CR 108.1a's 'cardPlayed', bumps the two `spellsPlayed:` ledgers, dispatches
 * 'targeted' and pushes.
 */
const pushInlinePlay = (
  g: E, ctx: EffectCtx, name: string, key: string, seat: Seat, opts: InlinePlayOpts,
): InlinePlay => {
  if (opts.mode) return playInlineMode(g, ctx, name, key, seat, opts.mode, opts.from, opts.owner);
  g.commitItem(declareInlinePlay(g, ctx, name, key, seat, opts, true), 'push');
  return { outcome: 'stacked' };
};

/**
 * CR 701.4, 108.1a — the IN-PLACE branch: a card played by an effect where nobody
 * can respond (outside a battle priority window — see `inlinePlayGoesToStack`).
 *
 * CT-143 asked whether this branch should exist at all. It should, and for the
 * reason every no-stack play from a hand exists: CR 701.4 puts a mid-resolution
 * play on the stack DURING BATTLE, and outside a window there is nobody to
 * hand priority to and nothing to drain a pushed item. What it must not be is
 * a LESSER play. So it is the same play as the push branch in everything but
 * the last step — the same declaration (`declareInlinePlay`, CT-332) and the
 * same announcement (`commitItem(…, 'announce')`: 'targeted', the spell
 * ledgers, 'spellPlayed' with its CR 706.13 item and `offStack` snapshot, and
 * CR 108.1a's 'cardPlayed' — which this branch never fired, so the wide
 * watchers were deaf to it) — and then it resolves where it stands, through
 * the outer resolution's chooser, exactly as `commitItem(…, 'resolve')`
 * resolves a haste-step play.
 *
 * ⚠ No card reaches this today: every caller of `playInline` can only run
 * inside a battle priority window (169 §6b is the census). 556 drives it
 * directly.
 */
const playInlineInPlace = (
  g: E, ctx: EffectCtx, name: string, key: string, seat: Seat, opts: InlinePlayOpts,
): InlinePlay => {
  const def = getCard(name);
  const item = declareInlinePlay(g, ctx, name, key, seat, opts, false);
  g.commitItem(item, 'announce');
  // CR 102.5a: the body is its owner's card whoever plays it (Wake the Dead's "any bin")
  const owner = item.owner ?? seat;
  if (def.kind === 'unit') {
    // CR 701.4a: the zone goes on the spawn too — Proph and Stalwart Sentinel
    // listen there for a unit. CR 111.10k rides along: `spawnUnit` spends the
    // Deferral Drone charge exactly when `opts.from !== undefined`.
    // CT-564: and what the play declared about the body — the spot its own
    // "play me into an open spot" chose, and The Everywhere's name — exactly
    // the fields `resolveItem`'s unit arm hands over on the push branch.
    return { outcome: 'unit', unit: g.spawnUnit(seat, name, ctx.region, {
      from: opts.from, owner,
      ...(item.formationSpot ? { spot: item.formationSpot } : {}),
      ...(item.named !== undefined ? { named: item.named } : {}),
    }) };
  }
  const eff = def.spellEffect;
  const part = item.parts[0];
  let eraseSelf = false;
  if (eff && part) {
    const targets = part.targets.map(r => g.resolveTargetRef(r)).filter((r): r is ResolvedTarget => r !== null);
    // CR 704.6: a part that declared nothing although it required something does
    // not run, exactly as at `resolveParts`
    // (silent here, as it always was: each caller says what a fizzle meant for it)
    if (eff.targets && (part.targets.length ? !targets.length : g.requiredTargetsOf(item, part, eff.targets) > 0)) {
      return { outcome: 'fizzled' };
    }
    eff.run(g, {
      controller: seat, sourceName: name, region: ctx.region,
      targets, event: null,
      ...(part.mode !== undefined ? { mode: part.mode } : {}),
      // CR 702.6b: a variable cast cost defines X, as at `resolveParts`
      ...(part.costPaid?.x !== undefined ? { x: part.costPaid.x } : {}),
      ...(part.costPaid ? { costPaid: part.costPaid } : {}),
      // CR 406.4a: an in-place run has no stack item to flag — but "Erase me."
      // is a printed sentence (Collect Remains, Suspend, Temporal Rift).
      // Record it; the caller honours it.
      eraseSelf: () => { eraseSelf = true; },
      choose: (k, d) => ctx.choose(`${key}:${k}`, d),
    });
  }
  if (def.kind === 'spellUnit') {
    // CR 701.4a: the body carries the zone too — the same shape `afterParts` uses
    // for an ordinary spell-unit cast. It does NOT double-count: the play was
    // announced on 'spellPlayed' above, and both readers drop a 'spawned'
    // whose card is not kind 'unit'.
    return { outcome: 'ok', unit: g.spawnUnit(seat, name, ctx.region, { from: opts.from, owner }), eraseSelf };
  }
  return { outcome: 'ok', eraseSelf };
};

export const playInline = (
  g: E, ctx: EffectCtx, name: string, key: string, seat: Seat = ctx.controller,
  opts: InlinePlayOpts,
): InlinePlay => inlinePlayGoesToStack(g)
  ? pushInlinePlay(g, ctx, name, key, seat, opts)
  : playInlineInPlace(g, ctx, name, key, seat, opts);

/** Glimpse N for a seat (CR 801.9) — reveal the top N, cache exactly ONE of the
 * glimpser's choice and recycle the rest to the bottom of the deck; until end
 * of turn the cached card may be played as if in hand, ignoring affinity but
 * still paying the mana and still obeying timing. N > 1 raises the choose-one
 * decision inside E.glimpse, so this CAN suspend. */
function glimpse(g: E, seat: Seat, n: number): void {
  g.glimpse(seat, n);
}

/** life a seat lost in this region's battle — the engine's per-battle ledger
 * (E.loseLife bumps battleCounter `lifeLost:<seat>`; reset per battle, CR 505.6) */
const lifeLostThisBattle = (g: E, region: number, seat: Seat): number =>
  g.battleCounter(region, `lifeLost:${seat}`);

// ───────────────────────────── the cards ──────────────────────────────

// "When my column deals combat damage to an opponent, [Switch1][Switch1]
// [Switch1] (Trigger three copies of this graft ability as one single
// trigger)." — b/4 2/5 Frog Beast Unit. The cause is bounded (once/turn, CR 722.5).
// CR 722.7: a graft MULTIPLIER — `graftCopies: 3` makes composeParts materialize
// every other attached graft three times in the one composite (G1 → G2 → G1
// → G2 → G1 → G2). Per the ruling this card is named in ("Amphivore / Lost
// Guardian. Bounded Grafts and Ralph explained", 2025-03-21) bounded grafts
// ARE repeated, targeted grafts pick a target per copy, and a "[cost]:
// effect" graft pays its cost three times or not at all.
//
// CR 608.9a — "MY COLUMN DEALS COMBAT DAMAGE TO AN OPPONENT" is the ONE shared
// engine predicate now, `E.columnDealtCombatDamage`, on the 'face' channel
// alone ("to an opponent" is what excludes the unit channels). This card used
// to hand-roll the reconstruction and was the last copy carrying neither of
// the two gates the shared one has: CR 608.9a's sub-step gate (it fired on a
// {Swift} column's hit while standing in a normal column) and CR 608.9a's power
// gate (a 0-power column "connected"). Measured before the fix, it also fired
// off a second column's hit while its own {Piercing} pool was absorbed whole
// by the blockers — that is the attribution the shared predicate added, and it is why the
// predicate is asked rather than re-derived here.
const amphivoreEcho: EffectDef = {
  graftCopies: 3,
  run: (g, ctx) => {
    const self = selfOf(g, ctx);
    const others = self ? self.mods.filter(id => {
      const m = g.entity(id);
      // CR 201.2: NOT a card-name exclusion — the grafts this multiplier has
      // nothing to do with are the OTHER MULTIPLIERS (composeParts never
      // multiplies a multiplier), whatever they are called. A second copy
      // of this very card grafted here is one of them; a different multiplier
      // grafted alongside is too.
      return m && m.appliedAs === 'graft' && !isGraftMultiplier(m.card);
    }).length : 0;
    if (!others) g.ev('info', `${ctx.sourceName}: no other graft is attached — there is nothing to triple.`);
    else g.ev('info', `${ctx.sourceName}: 3 copies of each grafted ability (${others} graft${others === 1 ? '' : 's'}), one single trigger.`);
  },
};
card('Amphivore', {
  abilities: [{
    // CR 608.8a: the face channel's carrier is 'combatFaceDamage', which fires for
    // a hit a replacement consumed as well as one that cost life.
    type: 'triggered', events: ['combatFaceDamage'], bounded: true, graftCause: true,
    label: 'trigger three copies of the grafted abilities (one single trigger)',
    when: (g, self, ev) => g.columnDealtCombatDamage(self, ev, ['face']),
    effect: amphivoreEcho,
  }],
  // grafted elsewhere, Amphivore contributes its tripling to the host's cause
  graftEffect: { bounded: true, effect: amphivoreEcho },
});

// "[Switch1] Look at target player's hand. You may choose a card from it and
// recycle that card. If you do, that player draws a card." — bb/3 4/2
// {Battle} {Feeble} Spell Unit. The hand is revealed as an info event; the
// caster picks via ctx.choose (or declines).
const brippEffect: EffectDef = {
  // CR 110.3c: "target player" — the player-only kind, either seat, yourself
  // included. This said 'any', the DAMAGE kind, which also offered every unit
  // in the region; playtest UFAB aimed it at one and the spell was spent on a
  // hand that does not exist.
  targets: { what: 'player', prompt: "Bripp: look at target player's hand" },
  run: (g, ctx) => {
    const t = ctx.targets[0];
    if (!t || !('player' in t)) return;
    const who = t.player;
    const hand = g.player(who).hand;
    // CR 402.2a: "LOOK AT target player's hand" — a PRIVATE look. The line that
    // NAMES the cards is tagged `privateTo` the looker
    // (server/view.ts::visibleToSeat drops it for every other seat);
    // E.revealHandTo below writes the public "X looks at Y's hand", which is
    // deliberately careful not to name anything. Same class and same
    // one-argument fix as Divine Foresight (batch-light-a). Untagged, this put
    // the whole hand in the SHARED log — and Bripp is also a bounded GRAFT, so
    // the same line rode every carrier it was ever grafted onto.
    g.ev('info', `Bripp reveals ${g.pname(who)}'s hand: ${hand.join(', ') || '(empty)'}.`,
      { privateTo: ctx.controller });
    // the looker keeps what they saw (client-side note-taking strip)
    g.revealHandTo(ctx.controller, who);   // CT-263: logged for the caster's own hand too
    if (!hand.length) return;
    const pick = ctx.choose('brippPick', {
      kind: 'payOrDecline', seat: ctx.controller,
      prompt: `Bripp: recycle a card from ${g.pname(who)}'s hand? (they then draw)`,
      options: [{ label: 'decline', value: -1 }, ...hand.map((name, i) => ({ label: name, value: i, card: name }))],
    }) as number;
    if (pick < 0 || hand[pick] === undefined) {
      g.ev('info', 'Bripp: nothing is recycled.');
      return;
    }
    const name = g.takeFromHand(who, pick)!.card;   // CT-233: the choke point; the deck resets ownership
    g.recycleToBottom(who, name);
    // CR D6.5b (the secondary leak, same card). This card went out of a HIDDEN
    // hand and onto the HIDDEN bottom of a deck — `viewFor` maps every entry
    // of both zones to HIDDEN_CARD — and nothing Bripp prints says "reveal".
    // So the NAME rides a private line and the public line says a card moved
    // without saying which; `E.draw`'s own "Y draws 1." then completes the
    // public story. The looker is the seat that gets the name because the
    // looker CHOSE it; the owner needs no log line to be told what left their
    // own hand, which the state channel shows them in full.
    //
    // NOT routed through `redactEvent`'s `recycle` arm, which was the obvious
    // alternative: that arm keys on `ev.type === 'recycle'` and rewrites the
    // message to "…recycles a card for a dormant resource" — the RESOURCE-STEP
    // recycle, the wrong reason here — and it blurs for every seat but the
    // card's OWNER, which is precisely the one seat that does not need it
    // while hiding it from the one that chose it. `E.recycleToBottom` emits no
    // event at all, so there is no `recycle` event to piggyback on either: it
    // would have to be minted, and that arm would then be serving two
    // unrelated causes.
    //
    // ⚠ In strict 1v1 the leak is only REALISED on a self-target — "target
    // player" includes yourself (see the targeting comment above), and
    // otherwise the audience {looker, owner} happens to be both seats. Fixed
    // unconditionally anyway: a `who === ctx.controller ? private : public`
    // test is a denylist, and it rots
    // the moment a third seat can watch.
    g.ev('info', `Bripp recycles ${name} from ${g.pname(who)}'s hand.`,
      { privateTo: ctx.controller });
    g.ev('info', `Bripp recycles a card from ${g.pname(who)}'s hand; they draw.`);
    g.draw(who, 1);
  },
};
card('Bripp', {
  spellEffect: brippEffect,
  graftEffect: { bounded: true, effect: brippEffect },
});

// "Erase target unit. Its controller Glimpses 3." — bb/1 {Battle} Cosmic
// Spell. Erase = remove from the game entirely: no bin, no 'died' trigger and
// (CR 801.2c) no trash; its mods are erased with it. The Glimpse is real (CR 801.9d) and
// goes to the ERASED unit's controller — a consolation the opponent usually
// gets.
//
// CR 801.6a: it DOES fire 'despawned' — "not a death, but it is a despawn"
// — and reaches that by going through the engine choke point. ⚠ The
// divergence inventory listed Celestial Purge as a THIRD hand-rolled erase
// beside helpers.ts and batch-hybrids-ld-a. It never was one: it has always
// CALLED the helpers copy, which is now a shim over `E.eraseFromPlay`.
card('Celestial Purge', {
  spellEffect: {
    targets: { what: 'unit', prompt: 'Celestial Purge: erase target unit (its controller Glimpses 3)' },
    run: (g, ctx) => {
      const t = ctx.targets[0];
      if (!isEnt(t) || !g.entity(t.id)) return;
      const who = t.controller;
      eraseFromPlay(g, t);
      glimpse(g, who, 3);
    },
  },
});

// "Recall all other spell effects and spell units. (Negate them and put them
// into their controller's hands.)" — bb/2 {Battle} Cosmic Maelstrom Spell.
//
// TWO SWEEPS, and the owner's ruling of 2026-08-29 (reports #119 + #121) is what makes
// the second one exist:
//
//   > "It returns all spell effects on the stack (anything currently on the
//   > stack with type spell goes to the owners hand) and recalls all spell
//   > units *from the board*."
//
//  1. THE STACK. Every other stack item that is a spell effect
//     (`isSpellEffect`: spell / spellUnit / spellToken) leaves the stack; real
//     cards go to their controller's hand, spell tokens are erased.
//     Triggered/activated abilities, viruses, {Battle} units and AMBUSHES stay
//     — none is a spell (report #218: "anything currently on the stack with
//     type spell", and an Ambush is a unit card — _passer, Caleb deferring:
//     "From 'not spell' you can have Triggered/Activated ability, Ambush or
//     units"). The Ambush stays and resolves after the Reversal.
//  2. THE BOARD. Every printed **Spell Unit** standing in this region is
//     recalled to its CONTROLLER's hand. This half did not exist until the owner's 2026-08-29 ruling —
//     the card iterated `g.s.stack` and nothing else, and `recallKinds` is a
//     set of STACK ITEM kinds, so a Jelly on the table was never even looked
//     at (card-todo #114, room YFUE).
//
// ⚠ THE TWO HALVES ASK DIFFERENT QUESTIONS OF DIFFERENT THINGS. On the stack,
// `kind: 'spellUnit'` is the ITEM's kind. In play a spell unit is an ordinary
// `kind: 'unit'` entity — the spell-ness is a fact about the CARD — so the
// board half must ask the registry (`g.card(name).kind`), never the entity.
// Deriving it that way is also what keeps this correct when the pool grows: at
// the time of writing there are 14 printed Spell Units and none of them is
// named here.
//
// CR 601.1c: "all" is "all in this region", so the board half is `unitsIn(region)`.
// The STACK half is deliberately NOT region-scoped — there is one stack, and
// narrowing it would be a new rule rather than this one.
//
// The same ruling also settles the OTHER half of report #119, and it is a non-change: the
// owner believed a castability restriction was stopping this card being cast
// with no spell effect on the stack. There is none, and there never was —
// `legalActions` offers it in every priority window the caster can pay for.
// What actually gated the reported moment was CR 608.3a: the trigger it wanted to
// respond to fired inside the COMBAT DAMAGE STEP, where no one gets priority
// at all. See test/229-cosmic-and-control.test.ts §3.
card('Cosmic Reversal', {
  spellEffect: {
    run: (g, ctx) => {
      // removeFromStack() is the bare primitive — the item leaves the
      // stack and the CALLER says where its card goes. This used to rebuild
      // g.s.stack from a `keep` array because that primitive did not exist.
      const here = g.stackIn(ctx.region);   // CT-234 (CR 601.2a): this region's stack
      const considered = here.length;
      let recalled = 0;
      for (const it of here) {
        if (!isSpellEffect(it.kind)) continue;   // CR 700.1a
        const item = g.removeFromStack(it.id);
        if (!item) continue;
        recalled++;
        if (item.kind === 'spellToken') {
          // CR 801.7d: through the hand, then erased — hand-entry watchers hear it
          g.recallSpellTokenItem(item, 'Cosmic Reversal');
        } else {
          // CR 402.4: off the STACK and into a hand — `from: 'stack'`
          // CR 102.4 / CT-344: still its owner's card in its controller's hand
          g.toHand(item.controller, item.card!, 'stack', item.owner !== undefined ? { owner: item.owner } : {});
          g.ev('info', `Cosmic Reversal recalls ${item.label} to ${g.pname(item.controller)}'s hand.`);
        }
      }
      // THE BOARD. Snapshot first: `recall` deletes entities (and
      // bins their mods), and one recall can take another entity with it, so
      // the id is re-looked-up before each one rather than trusted.
      // CR 710.1a / CT-219: the FACE — a Borrower of Forms mimicking a unit is not
      // a spell unit (RAQ "Borrower of Forms"), whatever its printed card says
      const onBoard = g.unitsIn(ctx.region).filter(u => g.faceDef(u).kind === 'spellUnit');
      let bounced = 0;
      for (const u of onBoard) {
        const live = g.entity(u.id);
        if (!live) continue;
        bounced++;
        // "put them into their CONTROLLER's hands" — printed, and the same
        // answer CR 405.3 gives for a stolen unit's bin. `recall` defaults to the
        // owner, so the redirect is stated rather than inherited.
        g.recall(live, { to: live.controller, verb: 'recalled by Cosmic Reversal to' });
      }
      // card-todo #114's second half: a player could not audit this sweep from
      // the log. The old line named only the stack, so a Cosmic Reversal cast
      // FOR the spell units on the board reported "there is no other spell
      // effect on the stack" and said nothing about the half it was cast for.
      // Both halves now report what they looked at, whether or not they found
      // anything.
      g.ev('info',
        `Cosmic Reversal sweeps ${considered} other stack item(s) — recalls ${recalled}`
        + ` — and ${onBoard.length} spell unit(s) in play — recalls ${bounced}.`);
      if (!recalled && !bounced) {
        g.ev('info', 'Cosmic Reversal: no other spell effect on the stack and no spell unit in play — nothing is recalled.');
      }
    },
  },
});

// "[Augment] I gain -1/-1 for each card in your hand." — bb/2 7/5 Alien
// Horror {Virus} Unit. Text-box [Augment], live when played normally: a
// self-affecting static whose dp/dt are computed live from the controller's
// hand size (raw hand array — statics must never call effStats, reentrancy
// guard). At 5+ cards in hand its toughness hits 0 and it dies at the next
// death check. The static is HOST-ANCHORED when mod-carried, so the same def
// covers the unit form and the augment-donated form alike (un-parked
// 2026-08-18); `augmentable: true` is what keeps the Virus mode open. (The
// "still PARKED … inert augmentText entry below" sentence that used to sit
// here was left behind by that unpark, and described an entry that no longer
// exists.)
card('Dreadspawn Horror', {
  augmentable: true,
  // CR 721.1: printed INSIDE the [Augment] box, so it radiates from a unit in
  // play AND from an augment mod. Body text does neither when the card is a mod.
  augmentBox: {
    statics: [{
      affects: (g, self, t) => t.id === self.id,
      dp: (g, self) => -g.player(self.controller).hand.length,
      dt: (g, self) => -g.player(self.controller).hand.length,
    }],
  },
});

// "[Augment] When I attack or block, you and target opponent each draw a
// card." — b/2 2/2 {Flying} Cloud Sprite Unit. Text-box [Augment]; live when
// played normally (Manual Q&A). Targeted trigger; the 'opponent' kind offers
// the other seats and nothing else, so the draw always has someone to go to.
card('Dreamfloat Drifter', {
  augmentText: [{
    type: 'triggered', events: ['attacked', 'blocked'], self: true,
    label: 'you and target opponent each draw a card',
    effect: {
      // CR 110.3c: "target opponent" — a player, and not you
      targets: { what: 'opponent', prompt: 'Dreamfloat Drifter: target opponent (you both draw)' },
      run: (g, ctx) => {
        g.draw(ctx.controller, 1);
        const t = ctx.targets[0];
        if (t && 'player' in (t as object) && (t as { player: Seat }).player !== ctx.controller) {
          g.draw((t as { player: Seat }).player, 1);
        }
      },
    },
  }],
});

// "After combat, if a player lost life in this battle, create a copy of me."
// — b/4 3/2 Mimic Horror Unit. The condition is checked at event time (CR 109.3a)
// against the engine's per-battle life-loss ledger (E.loseLife → battleCounter
// `lifeLost:<seat>`; CR 505.6: per-region battle scope). "Create" = a token copy
// (erased on leaving play, survives regroup); the copy carries the same
// abilities.
card('Echo of Despair', {
  abilities: [
    {
      type: 'triggered', events: ['afterCombat'],
      label: 'create a copy of me (a player lost life this battle)',
      when: (g, _self, ev) => {
        const region = ev.data?.region as number | undefined;
        if (region === undefined) return false;
        // CR 101.6: no behaviour change (a seat that is not here lost no life
        // HERE, so it already contributed nothing) — but the rule is that a
        // card asks the region, and an exception nobody can see is how the
        // rule stops being one.
        return g.seatsHere(region).some(s => lifeLostThisBattle(g, region, s) > 0);
      },
      effect: {
        creates: ['Echo of Despair'],
        run: (g, ctx) => {
          // CR 714.6: a copy of me is made from my last-known state if I am gone
          const self = selfOf(g, ctx);
          const lk = self ? undefined : g.lastKnownOf(ctx.sourceId);
          if (!self && !lk) {
            g.ev('info', 'Echo of Despair: the original is gone — there is nothing to copy.');
            return;
          }
          // CR 710.5, 710.7a / report 270: "me" is the unit that HAS this text,
          // as it currently is — its face. An Ancient One beside an Echo has
          // the sentence, so its copy is an Ancient One (the designer: "3
          // Ancient Ones are created"); a Borrower wearing an Echo is an Echo.
          // The name used to be hardcoded, so the Ancient One made Echoes.
          g.spawnUnit(ctx.controller, self ? g.nameOf(self) : lk!.face, ctx.region, { token: true });
        },
      },
    },
  ],
});

// "Recall target unit in your bin. (Put it into your hand.)" — bb/4 4/2
// Fish Horror Spell Unit. CR 110.1a: a real cast-time target ('binCard'), and a
// REQUIRED one (CR 110.7): with no unit in your bin it is not castable, body and
// all: the 4/2 is never cast for the body alone. The
// owner, 2026-10-16, ruled it is not castable without a target ("Unless a card
// says 'up to', it must have targets in order to be cast").
card('Eldritch Reclaimer', {
  spellEffect: {
    targets: {
      what: 'binCard',
      prompt: 'Eldritch Reclaimer: recall target unit in your bin',
      restrict: (_g, t) => {
        if (!('binCard' in t)) return false;
        const k = getCard(t.binCard.card).kind;
        return k === 'unit' || k === 'spellUnit';
      },
    },
    run: (g, ctx) => {
      const t = ctx.targets[0];
      if (!t || !('binCard' in t) || t.binCard.index === -1) {
        g.ev('info', 'Eldritch Reclaimer: no unit in the bin.');
        return;
      }
      const bin = g.player(ctx.controller).bin;
      const name = bin[t.binCard.index];
      if (name === undefined) return;
      const took = g.takeFromBin(ctx.controller, t.binCard.index, 'recalled');   // CR 405.7
      g.toHand(ctx.controller, name, 'bin', { owner: took!.owner });             // CR 402.4; CR 102.4
      g.ev('info', `${name} is recalled from ${g.pname(ctx.controller)}'s bin to their hand.`);
    },
  },
});

// "The controller of target enemy effect may pay [x]. If they do, you draw a
// card. Otherwise, negate that effect. X can't be zero." — b/X {Battle} Ice
// Spell. X is chosen and paid AT CAST (CR 107.2a); "X can't be zero" → xMin 1, so
// the cast is illegal with no open mana. CR 702.5a: the target's controller's
// ransom payment stays a mid-resolution decision, skipped (→ negated) when
// they cannot pay X.
card('Frosted Denial', {
  xMin: 1,   // "X can't be zero."
  spellEffect: {
    // CR 110.3a: "target ENEMY effect" — your own effects were being offered and
    // then refused at resolution
    targets: {
      what: 'stackEffect', prompt: 'Frosted Denial: target enemy effect (its controller may pay X)',
      restrict: (g, t, ctx) => 'stack' in t
        && g.s.stack.find(i => i.id === t.stack)?.controller !== ctx.ally,
    },
    run: (g, ctx) => {
      const t = ctx.targets[0];
      if (!t || !('stack' in (t as object))) return;
      const item = g.s.stack.find(i => i.id === (t as { stack: number }).stack);
      if (!item) {
        g.ev('info', 'Frosted Denial: the targeted effect has already left the stack — no ransom, no negate.');
        return;
      }
      // "enemy" is the slot's restriction, judged once as this began to resolve
      // (CR 704.5a, CT-232) — not tested again here
      const me = ctx.controller;
      const x = ctx.x ?? 0;
      if (x < 1) { g.ev('info', "Frosted Denial: X can't be zero — no effect."); return; }
      const opp = item.controller;
      let paid = false;
      if (g.openMana(opp) >= x) {
        paid = ctx.choose('fdPay', {
          kind: 'payOrDecline', seat: opp,
          prompt: `Frosted Denial: pay ${x} to save ${item.label}? (else it is negated)`,
          options: [{ label: `pay ${x}`, value: 1 }, { label: 'decline', value: 0 }],
        }) as number === 1;
      }
      if (paid) {
        g.payMana(opp, x);
        g.ev('info', `${g.pname(opp)} pays ${x} — ${item.label} survives.`);
        g.draw(me, 1);
      } else {
        g.negate(item.id);
      }
    },
  },
});

// "Whenever one or more other cards enter your hand during battle, [Switch]
// I gain +4/+4 and flying until regroup." — bb/3 0/4 Eel Unit. Flying via
// E.addTempAttr (until regroup).
//
// THE HAND-ENTRY RULING (CR 402.4) CLOSED THE ESCALATION THIS BLOCK USED TO CARRY. A recall and a draw
// were the only two channels there were; every other route into a hand was a
// bare `hand.push` that announced nothing, so half this sentence was dead.
// `E.toHand` is now the one hand-entry point and fires 'handEntered' — ONCE
// per move, however many cards moved, which is what "one or more" asks for —
// and this card listens on that ALONE. Keeping 'draw' or 'despawned' beside
// it would double-fire, because both of those routes go through `toHand` now.
//
// "YOUR hand" is the DESTINATION, and `handEntered`'s `seat` is the hand that
// was entered — never the card's owner and never the mover. That distinction
// was won the hard way on the old 'despawned' path, where `seat` was the
// recalled unit's CONTROLLER (leftPlayFacts) and the destination hand was
// stamped separately as `hand`: reading `seat` was wrong in both directions
// once owner ≠ controller (Ralph, Corrupting Blight, Hush Mush, Organic
// Exchange, Rebalance, Stellarspore Harvester, Mindspore Fiend all produce
// it). One field, one meaning, and that whole class is gone.
// "OTHER" excludes the carrier's own card via `ev.data.unit`, which `toHand`
// stamps on the recall route. (Rider of the Tides and Xenopod Progenitor
// print "a player's hand" and are right to ignore `seat` entirely.)
// CR 410.5b (ruled 2026-08-22): a recalled TOKEN visits the hand too, so it counts here —
// Caleb was asked this about Rider of the Tides ("Oh dang yeah it should also
// trigger it", 2025-04-24). A CACHED unit still does not: it goes to the
// cache, not a hand, and never reaches `toHand`.
// The event carries no region (like 'draw'), so the when() pins the listener
// to the battle region itself (CR 601.1d).
const galeriderSurge: EffectDef = {
  run: (g, ctx) => {
    const self = selfOf(g, ctx);
    if (!self) { g.ev('info', 'Galerider Eel: the carrier is gone — no +4/+4 and no flying.'); return; }
    g.addTemp(self, 4, 4);
    g.addTempAttr(self, 'Flying');
  },
};
card('Galerider Eel', {
  abilities: [{
    type: 'triggered', events: ['handEntered'], graftCause: true,
    label: 'I gain +4/+4 and flying until regroup',
    when: (g, self, ev) =>
      g.s.phase === 'battle' && g.s.battle?.region === self.region
      && ev.data?.seat === self.controller      // "YOUR hand" — the destination
      && ev.data?.unit !== self.id,             // "OTHER cards"
    effect: galeriderSurge,
  }],
  graftEffect: { bounded: false, effect: galeriderSurge },
});

// "[Augment] When I attack or block, you may play a unit from your hand into
// an open position in my formation. (You still pay the cost.)" — bb/2 2/2.
// Text-box [Augment], live when played normally. The unit is paid for
// (canPayCard/payCard), spawns into the battle region, and CR 602.6 asks the
// controller WHICH open position — "an open position in my formation" names a
// kind of slot, not a particular one, so it is the same choice every other
// "in my formation" card now makes.
//
// "A UNIT" INCLUDES A SPELL UNIT, and the RAQ that says so is about THIS CARD:
// "[Solved] Spell Units played when you can 'play a unit from hand'" — *"Q: If
// you decide to use Hooba-Pon Effect to play Spell-Unit, does that units
// 'spell' part happens? A: Yes, the spell part happens and if it resolves, the
// unit will spawn into formation"*, and *"Q: Does that count as 'playing a
// spell' for some triggers? A: Yes."* (CR 303.6;
// the same ruling is why Dispatch Courier and Writhing Host both read
// `kind === 'unit' || kind === 'spellUnit'`.) This used to filter the hand on
// `getCard(name).kind === 'unit'` alone, so a spell unit could not even be
// offered — half the printed noun, and the half the designer was asked about.
// It now goes through `playInline`: the spell part resolves, 'spellPlayed'
// fires, and the body — if the spell part did not fizzle — takes the slot.
// A fizzled spell unit spawns nothing and its card is binned, exactly as a
// fizzled spell unit played normally is.
card('Hooba-Pon', {
  augmentText: [{
    type: 'triggered', events: ['attacked', 'blocked'], self: true,
    label: 'you may play a unit from your hand into an open formation position',
    effect: {
      run: (g, ctx) => {
        // CR 714.4: a dead Hooba-Pon remembers its formation (RAQ, Dead Unit) —
        // `src` is the referent whether it is alive or not
        const src = ctx.sourceId;
        const b = g.s.battle;
        if (src === undefined || !b) { g.ev('info', 'Hooba-Pon: no formation to play into.'); return; }
        // CR 602.6e, AND IT IS AHEAD OF THE PAY QUESTION ON PURPOSE. "An open
        // position in MY formation" is read off the source at resolution, and
        // a Hooba-Pon that is not standing in a formation names none. Asked
        // after the pay question instead, a player would be charged a card's
        // full cost for a play that cannot happen — the money is spent inside
        // `payCard` below, and nothing gives it back.
        if (g.formationSeatOf(src) === null) {
          g.ev('info', 'Hooba-Pon: I am not in a formation — nothing is played.');
          return;
        }
        if (!g.myFormationSlots(src).length) {
          g.ev('info', 'Hooba-Pon: there is no open position in the formation — nothing is played.');
          return;
        }
        const seat = ctx.controller;
        const hand = g.player(seat).hand;
        const options: { label: string; value: number; card?: string }[] = [{ label: 'decline', value: -1 }];
        hand.forEach((name, i) => {
          // CR 702.4e: the additional [cost] too, or the play would skip it
          // CR 110.7 (CT-308): and its required targets, or the play could not be made
          if (isUnitCard(name) && g.canPayCard(seat, name) && inlineCostPayable(g, seat, name, ctx.region, true)
            && inlineTargetsFillable(g, seat, name, ctx.region)) {
            options.push({ label: name, value: i, card: name });
          }
        });
        if (options.length === 1) {
          g.ev('info', 'Hooba-Pon: no unit in hand you can pay for — nothing is played.');
          return;
        }
        const pick = ctx.choose('hoobaPlay', {
          kind: 'payOrDecline', seat,
          prompt: 'Hooba-Pon: play a unit from your hand into an open position in my formation? (you pay its cost)',
          options,
        }) as number;
        const name = pick >= 0 ? hand[pick] : undefined;
        if (name === undefined) { g.ev('info', 'Hooba-Pon: declined — nothing is played.'); return; }
        const owner = g.takeFromHand(seat, pick)!.owner;   // CT-233: the choke point
        g.payCard(seat, name);
        // CR 702.3e `intoFormation`: in battle this play goes on the stack, so
        // "into an open position in my formation" is declared WITH the play
        // (CR 602.7's `formationSpot`, taken atomically with the spawn) rather than
        // chosen afterwards — the same distinction `E.placeInFormation`'s own
        // note draws, and the same UFAB report: a card played into the line was
        // never in the region to be answered.
        // CR 701.4a `from: 'hand'`: "play a unit FROM YOUR HAND" — the card is
        // spliced out of `hand` seven lines up, so the printed noun and the
        // code agree. Proph and Stalwart Sentinel therefore stay QUIET on a
        // Hooba-Pon play, which is a fire they were never owed and could not
        // previously decline (the marker was blank, so they read neither).
        const played = playInline(g, ctx, name, 'hoobaPlay', seat, { intoFormation: true, from: 'hand', owner });
        if (played.unit) {
          g.placeInFormation(played.unit, ctx, { key: 'hoobaPonSlot', source: 'Hooba-Pon', sourceId: src });
        } else if (played.outcome === 'fizzled') {
          // a spell unit whose spell part found no target: no body, and the
          // card is binned like any fizzled spell unit.
          // CR 406.4b: no `eraseSelf` check here, and that is not an oversight —
          // this branch is reached only on `outcome: 'fizzled'`, where the
          // effect never ran and so cannot have asked to be erased. (The menu
          // is `isUnitCard`-filtered anyway, and none of the three "Erase me."
          // cards is a unit or a spell unit.)
          g.toBin(seat, name, 'stack', owner);   // CT-233: still its owner's card
          g.ev('info', `Hooba-Pon: ${name}'s spell part fizzled — no body joins the formation.`);
        }
      },
    },
  }],
});

// "Draw a card. [Switch1] Starting with you, players may play a unit from
// hand as if it were [Battle]. (The unit's costs still need to be paid.)"
// — b/1 {Battle} Bedlam Occult Spell. The [Switch1] sentence is the bounded
// graftable effect; each player in turn (caster first) may pay for and play
// one unit-kind card from hand, spawning into the effect's region.
//
// "A UNIT" INCLUDES A SPELL UNIT — the same RAQ Hooba-Pon is quoted under
// ("[Solved] Spell Units played when you can 'play a unit from hand'"), and the
// same reading Dispatch Courier and Writhing Host already take. This used to
// filter on `kind === 'unit'` alone; the spell part now happens through
// `playInline` and the body follows it into the region, which is what the
// designer answered.
const insidiousInvite: EffectDef = {
  run: (g, ctx) => {
    // CR 601.4c: it offers to the seats present HERE — controller first, so the
    // caster is always asked before anybody else
    const seats: Seat[] = [ctx.controller,
      ...g.seatsHere(ctx.region).filter(s => s !== ctx.controller)];
    for (const seat of seats) {
      const hand = g.player(seat).hand;
      const options: { label: string; value: number; card?: string }[] = [{ label: 'decline', value: -1 }];
      hand.forEach((name, i) => {
        // CR 702.4e: the additional [cost] too, or the play would skip it
        // CR 110.7 (CT-308): and its required targets, or the play could not be made
        if (isUnitCard(name) && g.canPayCard(seat, name) && inlineCostPayable(g, seat, name, ctx.region, true)
          && inlineTargetsFillable(g, seat, name, ctx.region)) {
          options.push({ label: name, value: i, card: name });
        }
      });
      if (options.length === 1) {
        g.ev('info', `Insidious Invitation: ${g.pname(seat)} has no unit they can pay for.`);
        continue;
      }
      const pick = ctx.choose(`invite:${seat}`, {
        kind: 'payOrDecline', seat,
        info: 'hidden',   // CR 102.3b: a card in hand
        prompt: 'Insidious Invitation: play a unit from your hand as if it were [Battle]? (costs still paid)',
        options,
      }) as number;
      const name = pick >= 0 ? hand[pick] : undefined;
      if (name === undefined) {
        g.ev('info', `Insidious Invitation: ${g.pname(seat)} declines.`);
        continue;
      }
      const owner = g.takeFromHand(seat, pick)!.owner;   // CT-233: the choke point
      g.payCard(seat, name);
      // CR 701.4a `from: 'hand'`: "players may play a unit FROM HAND". Same read as
      // Hooba-Pon — and note the zone is the PLAYING SEAT's hand, not the
      // caster's, which is why it is set per seat inside the loop.
      const played = playInline(g, ctx, name, `invite:${seat}`, seat, { from: 'hand', owner });
      if (played.outcome === 'fizzled') {
        // CR 406.4b: 'fizzled' means the effect never ran, so `played.eraseSelf`
        // cannot be set here — same confirmation as Hooba-Pon above.
        g.toBin(seat, name, 'stack', owner);   // a fizzled spell unit: no body, card to bin (CT-233: with its owner)
        g.ev('info', `Insidious Invitation: ${name}'s spell part fizzled — no body arrives.`);
      }
    }
  },
};
card('Insidious Invitation', {
  spellEffect: {
    run: (g, ctx) => {
      g.draw(ctx.controller, 1);
      insidiousInvite.run(g, ctx);
    },
  },
  graftEffect: { bounded: true, effect: insidiousInvite },
});

// "[Battle] Ambush [3b]" — bb/4 8/3 Slime Beast Unit. No behaviour of its
// own: the whole card is the printed body plus CR 803.6's Ambush mode, which the
// engine generates from printed.ambush (3 mana at one water pip). The generated mode is the
// standard one — "Recall target ally, put me into their position in play".
card('Lurking Slimebeast', {});

// "When I attack, [Switch1] Recall up to one target unit with 5 or less
// defense." — bbb/4 5/3 Kraken Unit. Bounded graft cause (CR 722.5). The
// "5 or less defense" is the slot's `restrict` (CR 110.3a), judged when the
// target is chosen and ONCE more as the item begins to resolve (CR 704.5,
// markIllegalTargets). The run does not test it again: CR 704.5a, an earlier
// part of the same item (a graft composite growing the unit) cannot switch a
// later part's target off (CT-232; 554 sweeps the pool for the shape).
const krakenRecall: EffectDef = {
  // CR 110.3a: "with 5 or less defense" is a targeting restriction.
  targets: {
    // CR 110.1c: "up to one" — declaring none is legal, so min is 0, not the
    // default 1. Without it an attacking Kraken was forced to recall
    // something whenever any unit in reach was legal, including your own.
    what: 'unit', prompt: 'Minor Kraken: recall up to one target unit with 5 or less defense',
    min: 0,
    restrict: unitRestrict((g, u) => g.effStats(u)[1] <= 5),
  },
  run: (g, ctx) => {
    const t = ctx.targets[0];
    if (!isEnt(t) || !g.entity(t.id)) {
      // CR 110.1c: "up to one" — none declared (or the pick died first) still
      // announces, per 65-effect-conformance.
      g.ev('info', 'Minor Kraken recalls nothing.');
      return;
    }
    g.recall(t);
  },
};
card('Minor Kraken', {
  abilities: [{
    type: 'triggered', events: ['attacked'], self: true, bounded: true, graftCause: true,
    label: 'recall up to one target unit with 5 or less defense',
    effect: krakenRecall,
  }],
  graftEffect: { bounded: true, effect: krakenRecall },
});

// "[Battle] Ambush [4bb] … At the end of turn, if you took no actions during
// deployment, [Switch1] Create a 3/3 unit." — bb/3 2/4 Arcane Lizard Unit.
// The Ambush mode is engine-level (printed.ambush, CR 803.6). Report #86: "you
// took no actions" is a REDUCER fact — deployment is simultaneous, so the old
// event bookkeeping here (spawned/spellPlayed/modApplied gated on
// `deployPlayer`, a derived initiative marker) could not tell whose action it
// was and misfired both ways. The reducer now stamps `deployActed[seat]` for
// every deployment action except Done and `decide` (owner's ruling: plays,
// mods and ability activations all count), and this trigger just reads it at
// end of turn — after deployment ended, before the next one zeroes the flag.
card('Mirage Walker', {
  abilities: [
    {
      type: 'triggered', events: ['endOfTurn'], bounded: true, graftCause: true,
      label: 'create a 3/3 unit (you took no actions during deployment)',
      when: (g, self) => !(g.s.deployActed?.[self.controller] ?? false),
      effect: {
        creates: ['Unit Token'],
        run: (g, ctx) => { g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [3, 3] }); },
      },
    },
  ],
  graftEffect: {
    bounded: true,
    effect: { creates: ['Unit Token'], run: (g, ctx) => { g.spawnUnit(ctx.controller, 'Unit Token', ctx.region, { token: true, tokenStats: [3, 3] }); } },
  },
});

// "Negate target spell effect if its cost is less than or equal to the
// greatest amount of life lost by a player in this battle." — b/2 2/1
// {Battle} Sprite Horror Spell Unit. Cost = printed mana (a token's is 0; an
// X spell's is its X). Life lost read at resolution from the engine's
// per-battle ledger (E.loseLife → battleCounter `lifeLost:<seat>`; CR 107.8 amount,
// CR 505.6 region scope).
//
// The owner's ruling (CR 202.3) CONFIRMS THIS READING and makes it the pool-wide one: *"Pips aren't
// a relevant part of looking at the cost of a card in Algomancy. And paying X
// replaces the letter X on the printed card temporarily."* `item.x` is the
// paid X and it is the whole cost — not the pips, not pips-plus-X. This card
// was the only one already right; nothing here changes.
card('Null Drone', {
  spellEffect: {
    targets: { what: 'stackSpell', prompt: 'Null Drone: negate target spell effect (cost ≤ greatest life lost this battle)' },
    run: (g, ctx) => {
      const t = ctx.targets[0];
      if (!t || !('stack' in (t as object))) return;
      const item = g.s.stack.find(i => i.id === (t as { stack: number }).stack);
      if (!item || !item.card) {
        g.ev('info', 'Null Drone: the targeted spell effect has already left the stack — nothing is negated.');
        return;
      }
      const m = getCard(item.card).mana;
      const cost = m === 'X' ? (item.x ?? 0) : m;
      const lost = Math.max(0, ...g.seatsHere(ctx.region).map(s => lifeLostThisBattle(g, ctx.region, s)));
      if (cost <= lost) g.negate(item.id);
      else g.ev('info', `Null Drone: ${item.label} costs ${cost} > ${lost} life lost — not negated.`);
    },
  },
  // #85: the negate threshold is "the GREATEST life lost by A player", so the
  // useful preview is both seats AND the max it actually takes — a player
  // holding this needs to know the ceiling before committing the cast, and the
  // ceiling is invisible on the board. Three rows, not one.
  xPreviewRows: (g, seat, region) => [
    ...perSeatRows(g, seat, s2 => lifeLostThisBattle(g, region, s2)),
    { label: 'greatest — the cost it can negate up to',
      x: Math.max(0, ...g.seatsHere(region).map(s => lifeLostThisBattle(g, region, s))) },
  ],
});

// "Glimpse 5" — b/3 4/1 Polyform Oracle Spell Unit. CR 801.9: five are revealed,
// ONE is cached (playable this turn ignoring affinity) and four are recycled;
// the body still spawns.
card('Oracle of Foretelling', {
  spellEffect: { run: (g, ctx) => glimpse(g, ctx.controller, 5) },
});

// "[Switch1] Target unit gains -1/-1 until regroup for each card in your
// hand." — b/1 {Battle} Mystic Spell. CR 107.8: the amount is the caster's hand
// size at RESOLUTION. Bounded graft ([Switch1], CR 722.5).
const overwhelmShrink: EffectDef = {
  targets: { what: 'unit', prompt: 'Overwhelm: target unit gains -1/-1 for each card in your hand' },
  run: (g, ctx) => {
    const t = ctx.targets[0];
    if (!isEnt(t) || !g.entity(t.id)) {
      g.ev('info', 'Overwhelm: the target is gone — nothing is shrunk.');
      return;
    }
    const n = g.player(ctx.controller).hand.length;
    if (n <= 0) { g.ev('info', 'Overwhelm: your hand is empty — -0/-0, nothing changes.'); return; }
    g.addTemp(t, -n, -n);
  },
};
card('Overwhelm', {
  spellEffect: overwhelmShrink,
  graftEffect: { bounded: true, effect: overwhelmShrink },
});

// "Glimpse X, where X is your [b]." — b/1 {Battle} Mystic Spell. X = water
// affinity at resolution (CR 107.8); expended resources still count, prismites
// don't (CR 105.4a, 105.5). Glimpse is real (CR 801.9).
card('Premonition', {
  spellEffect: {
    run: (g, ctx) => {
      const x = g.affinity(ctx.controller, 'water');
      if (x <= 0) { g.ev('info', 'Premonition: no water affinity — Glimpse 0.'); return; }
      glimpse(g, ctx.controller, x);
    },
  },
  // UI preview (#5): the Glimpse depth if it resolved right now
  xPreview: (g, seat) => g.affinity(seat, 'water'),
});

// "[Switch1] Target unit gains +1/+1 and piercing until regroup." — b/1
// {Battle} Druid Spell. Bounded graft. Piercing via E.addTempAttr (until
// regroup, cleared with the temp stats).
const protectiveBuff: EffectDef = {
  targets: { what: 'unit', prompt: 'Protective Adaptations: target unit gains +1/+1 and piercing until regroup' },
  run: (g, ctx) => {
    const t = ctx.targets[0];
    if (isEnt(t) && g.entity(t.id)) { g.addTemp(t, 1, 1); g.addTempAttr(t, 'Piercing'); }
  },
};
card('Protective Adaptations', {
  spellEffect: protectiveBuff,
  graftEffect: { bounded: true, effect: protectiveBuff },
});
