/* DOM-free logic for the VISUAL stack: what belongs on it right now.
 *
 * The real stack (GameState.stack) is only half the story. An item nobody may
 * respond to — a haste-step card, anything played during deployment, an
 * activation outside battle, a trigger between combat sub-steps — never
 * touches `state.stack` at all: engine.ts commitItem() resolves it on the
 * spot. On screen that is no journey at all, which is exactly the playtest
 * complaint ("they happen and resolve instantly so it's very hard to track").
 *
 * So the engine hands the client a snapshot of every such item as a
 * 'stackFlash' event (rules-inert, no log line), and this module decides when
 * each one is on the visual stack and when it has had its beat. Same split as
 * ui/motion.ts and ui/sfx.ts: the arithmetic is pure and tested here, the DOM
 * layer just draws whatever `stackRows()` returns.
 *
 * The same idea also covers NARRATIVE BEATS, not just stack items (CR D5.4) — see the
 * second half of this file. A combat damage step is not a stack item and gets
 * no 'stackFlash', but it has exactly the same problem, and it gets the same
 * treatment out of the same three knobs.
 *
 * Time is a plain millisecond reading (Date.now()) passed in, never read here
 * — so a test can run a whole flash queue without a clock.
 */
import { PACE_MAX_HELD, PACE_MS, PACE_SAME_SOURCE_MS, samePlay, sameSource } from './pace.ts';
import type { CardName, EngineEvent, EventType, Seat, StackItem } from '../engine/src/types.ts';
import type { Census, Slot } from './motion.ts';

/*
 * ── CR D5.4: ONE TEMPO FOR THE WHOLE CLIENT ─────────────────────────────
 *
 * The owner, 2026-08-29:
 *
 *   "Sometimes, when no players have more actions they can take, the game
 *    instantly resolves everything and it's impossible to follow. Even during
 *    times like that, there should be a max speed. We should see all the
 *    triggers go onto the stack (in the right order, all at once) and then
 *    slowly resolve. Think about it from a human's perspective, especially
 *    someone who's learning the game and wants to see how things generally
 *    work and follow along."
 *
 * ⚠ THIS IS THE SECOND TIME HE HAS ASKED, and the first answer was only half
 * built. Report #94 (SMVJ) said *"We need a 'max speed' that the gamestate can
 * resolve/put things onto the stack […] at a max speed of 1 thing per second"*,
 * and `ui/pace.ts` was built for it (CR D5.4) — which throttles updates BETWEEN server
 * batches, at `PACE_MS` = 1 second, exactly as asked.
 *
 * But a cascade nobody can respond to is not several batches. `engine.ts`
 * `settle()` drains the whole thing inside ONE action (CR 507.5: outside battle
 * there are no priority windows, so the stack is drained at the settle point,
 * top down), and `pumpCombatDamage` runs Swift → normal → Sluggish in one
 * `while` loop. The client receives ONE update. `pace.ts` has nothing to space
 * out, and the WITHIN-batch pacing here was the only thing left running —
 * at 280ms a beat, three and a half times faster than the ceiling the same
 * owner had already asked for, and then giving up entirely 2.2 seconds in.
 *
 * That is the whole bug: two queues that pace the same table, holding two
 * different opinions about how fast a human reads, and the faster one owns
 * exactly the case the slower one cannot reach.
 *
 * So the tempo is now ONE number, imported. `ui/pace.ts` already declared
 * itself the home of it ("ONE named constant — the interval is not to be
 * spelled out anywhere else"); this file was the place that spelled it out
 * again.
 */

/** how long one flashed item sits on the visual stack. The ask was "at least
 * a second so that it doesn't happen too fast" — long enough to read the art
 * and the name. It must stay >= the gap below, or a beat would vanish before
 * its successor arrived and a cascade would flicker instead of hand over. */
export const HOLD_MS = 1200;
/**
 * The gap between two BEATS of one batch — CR D6.7's groups, not items, so a
 * batch that is simultaneous in the rules still arrives together ("all the
 * triggers go onto the stack, in the right order, all at once") and it is the
 * RESOLUTION that is paced ("and then slowly resolve").
 *
 * ⚠ It is the client-wide ceiling, not a number of its own. It was 280ms.
 */
export const STAGGER_MS = PACE_MS;
/**
 * How far behind the board the queue may run before the spacing collapses and
 * the rest of the batch arrives together.
 *
 * ⚠ EXPRESSED IN BEATS, NOT IN MILLISECONDS, and that is the fix rather than a
 * tidy-up. It was a flat 2200ms — which, once the gap is a full second, binds
 * after TWO beats and hands a long cascade straight back to the instant
 * resolution this exists to prevent. The bound is a real one and stays; it is
 * the same bound, and now the same arithmetic, as `pace.ts`'s own
 * `PACE_MAX_HELD` clamp on the update queue.
 */
export const MAX_LEAD_MS = PACE_MS * PACE_MAX_HELD;

export interface Flash {
  /** the item exactly as it stood a moment before it resolved */
  item: StackItem;
  /** clock reading at which it appears on the visual stack */
  at: number;
  /** clock reading at which it leaves again */
  until: number;
  /** CR D6.12 / CT-142: it did not resolve — it fizzled. See `fizzledIds`. */
  fizzled?: boolean;
  /**
   * CR 704.6: this beat was reconstructed from `seen` because the item has LEFT
   * the stack — the client's `s<id>` key really was in the census a render ago
   * and really is gone now, and the CARD is really travelling (to a bin, to
   * the erased pile, out of existence).
   *
   * That is the whole question `censusFlashes` asks, and it used to ask it as
   * `!item.negated` — true only while negation was the one way an item could
   * leave without resolving. A fizzled item leaves the same way, so a phantom
   * slot for it would keep its key alive across the diff, `stack>bin` would
   * never pair, and the card would pop into the bin instead of flying there.
   */
  detached?: boolean;
  /**
   * What this item's resolution put on the table, as motion keys (ui/motion.ts):
   * the unit it spawned (`e<id>`), the token a trigger made, the spell's own
   * copy in the bin. See `resultKeys`.
   *
   * Owner, 2026-10-03, on a deployed unit: the card "flashes in weird ways,
   * seems to move to weird areas". It was in three places at once — standing on
   * the board already, flying from the hand to the stack, and sitting in the
   * window as "just resolved" — because the beat replays an item the state has
   * already finished with. These keys are held off the board (main.ts
   * `censusWithFlashes`, ui/anim.ts `holdDeferred`) until the beat ends, and
   * then the card flies from the stack to them: ONE journey, hand → stack →
   * board, which is the owner's choice for a play nobody can respond to.
   */
  results?: string[];
  /**
   * Report #203 (HPTR): what this item's resolution did to life totals — the
   * other kind of result. See `lifeResults`. Held off the life meter, the
   * life flash and the life cue until the beat ends, exactly as `results` are
   * held off the board.
   */
  life?: LifeResult[];
  /**
   * CR 703.7: the item was pushed, then something went on above it and resolved
   * first — a deployment play under its own play trigger. Until this reading it
   * is shown waiting, as the same play is in battle; see `waitBeneath`.
   */
  resolvesAt?: number;
}

/** one seat's life moving as part of a beat's resolution */
export interface LifeResult { seat: number; delta: number }

/** the stack id a `resolved` heading or a `stackFlash` snapshot is about —
 * where one item's resolution window opens (and the previous one's closes) */
const windowIdOf = (ev: EngineEvent): unknown =>
  ev.type === 'resolved' ? ev.data?.['id']
    : ev.type === 'stackFlash' ? (ev.data?.['item'] as StackItem | undefined)?.id
      : undefined;

/** a census slot as far as `resultKeys` needs one */
export interface BornSlot { key: string; zone: string; seat: number; card: string }

/**
 * The motion keys item `id`'s resolution produced, read off the batch that
 * carried it — the `results` of its beat.
 *
 * ⚠ STRUCTURE, NOT NAMES, wherever the engine gives structure. An item's
 * resolution runs from its own `stackFlash` or `resolved {id}` to the next
 * item's (engine.ts: a unit has no `resolved` heading and goes straight to the
 * `spawned` that is the unit), and every `spawned {unit}` or
 * `tokenCreated {id}` inside it is this item's doing — the unit a play
 * deployed, the token a trigger made. A spell going to the bin has no event at
 * all (`toBin(…, 'stack')` is silent by design), so that one IS by name: the
 * first bin slot born in this batch for the item's controller and card, not
 * already claimed by another beat (`taken`).
 *
 * Only keys in `born` count — a key that was already on screen before the
 * batch is something the player has seen, and is never taken off the board.
 */
export function resultKeys(
  events: readonly EngineEvent[], item: StackItem,
  born: readonly BornSlot[], taken: Set<string> = new Set(),
): string[] {
  const bornKeys = new Set(born.map(b => b.key));
  const out: string[] = [];
  const take = (key: string): void => { if (bornKeys.has(key) && !taken.has(key)) { out.push(key); taken.add(key); } };
  // the item's own window opens at its snapshot or its `resolved` heading and
  // closes at the next item's. (A UNIT has no heading: engine.ts goes straight
  // from its `stackFlash` to the `spawned` that is the unit.)
  let open = false;
  for (const ev of events) {
    if (ev.type === 'resolved' || ev.type === 'stackFlash') { open = windowIdOf(ev) === item.id; continue; }
    if (!open) continue;
    // a unit is `spawned {unit}`; a spell token is `tokenCreated {id}`
    const made = ev.type === 'spawned' ? ev.data?.['unit'] : ev.type === 'tokenCreated' ? ev.data?.['id'] : undefined;
    if (typeof made === 'number') take(`e${made}`);
  }
  // …and when a resolution was not contiguous (a deployment push drains at the
  // settle point, after whatever else the action queued), a unit play is still
  // recognisable: the one `spawned` of its own card for its own controller
  if (!out.length && item.card && (item.kind === 'unit' || item.kind === 'spellUnit' || item.kind === 'ambush')) {
    for (const ev of events) {
      if (ev.type !== 'spawned' || ev.data?.['card'] !== item.card || ev.data?.['seat'] !== item.controller) continue;
      const unit = ev.data?.['unit'];
      if (typeof unit === 'number') { take(`e${unit}`); if (out.length) break; }
    }
  }
  // A SPELL's own copy goes to the bin as well as whatever it made (Flame
  // Juggle: three Fireballs AND the Juggle) — otherwise the copy sat in the bin
  // while the card was still on the strip. A unit's bin copy is a different
  // fact (it died) and is never claimed for the play that deployed it.
  if (item.card && (!out.length || item.kind === 'spell')) {
    const bin = born.find(b => b.zone === 'bin' && b.seat === item.controller && b.card === item.card && !taken.has(b.key));
    if (bin) { out.push(bin.key); taken.add(bin.key); }
  }
  return out;
}

/** every result still held off the board at `now`: its beat is waiting or
 * showing. A beat's results come back the moment it ends — that render is the
 * one in which the card flies from the stack to them. */
export function deferredKeys(list: readonly Flash[], now: number): Set<string> {
  const out = new Set<string>();
  for (const f of list) if (now < f.until) for (const k of f.results ?? []) out.add(k);
  return out;
}

/** results whose beat has just ended, mapped to the beat's stack key — so a
 * result that does not share the beat's card (a trigger's token) still flies
 * from the stack, as its `origin` (ui/motion.ts) */
export function landedResults(list: readonly Flash[], now: number): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of list) if (now >= f.until) for (const k of f.results ?? []) out.set(k, `s${f.item.id}`);
  return out;
}

/**
 * Report #203 (HPTR, 2026-10-11), owner: *"The lifegain and sound effect from
 * Iyngstra happen before the effect visually hits the stack, which just feels
 * a bit weird."*
 *
 * The same bug `results` fixed for units, on the life meter: the beat replays
 * a trigger the state has already finished with, and the total (and its flash
 * and its cue, ui/main.ts soundPass) moved at the click. So a life change
 * inside a beat's resolution is that beat's result too, and waits for it.
 *
 * The window is `resultKeys`'s — from the item's own `stackFlash` / `resolved`
 * to the next item's — and it ALSO closes at anything a resolution never
 * spans: a phase or turn line, a combat damage step, another item pushed onto
 * the real stack, a negation or a fizzle. A change outside every window — a
 * cost, combat damage, rot at the start of deployment — belongs to no beat and
 * is shown at once, as before. When in doubt the window closes: a change shown
 * a beat early is the old behaviour, one held that no beat caused would be new
 * and wrong.
 */
const LIFE_WINDOW_ENDS: ReadonlySet<EventType> = new Set<EventType>([
  'phase', 'turn', 'combatDamage', 'afterCombat', 'negated', 'fizzled',
]);

/** the life totals item `id`'s resolution moved, net per seat, read off the
 * batch that carried it */
export function lifeResults(events: readonly EngineEvent[], item: StackItem): LifeResult[] {
  const by = new Map<number, number>();
  let open = false;
  for (const ev of events) {
    if (ev.type === 'resolved' || ev.type === 'stackFlash') { open = windowIdOf(ev) === item.id; continue; }
    if (!open) continue;
    // an unrespondable item announces its own push between its snapshot and
    // its heading (engine.ts commitItem); anybody else's push is a new act
    if (ev.type === 'stackPushed') { if (ev.data?.['id'] !== item.id) open = false; continue; }
    if (LIFE_WINDOW_ENDS.has(ev.type)) { open = false; continue; }
    if (ev.type !== 'lifeGained' && ev.type !== 'lifeLost') continue;
    const seat = ev.data?.['seat'], n = ev.data?.['n'];
    if (typeof seat !== 'number' || typeof n !== 'number' || !n) continue;
    by.set(seat, (by.get(seat) ?? 0) + (ev.type === 'lifeGained' ? n : -n));
  }
  return [...by].filter(([, d]) => d !== 0).map(([seat, delta]) => ({ seat, delta }));
}

/** how much of each seat's life total is still held back at `now`: the net
 * change of every beat waiting or showing. A beat's change comes back the
 * moment it ends — the same moment its unit lands (`deferredKeys`). */
export function heldLife(list: readonly Flash[], now: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const f of list) {
    if (now >= f.until) continue;
    for (const r of f.life ?? []) out.set(r.seat, (out.get(r.seat) ?? 0) + r.delta);
  }
  return out;
}

/** the life totals the table SHOWS: the state's, less what a beat still holds */
export const shownLife = (life: readonly number[], held: ReadonlyMap<number, number>): number[] =>
  life.map((v, seat) => v - (held.get(seat) ?? 0));

/**
 * CR 704.4: the stack ids a batch of events removed from the stack WITHOUT
 * resolving, in order.
 *
 * The 'negated' event is the engine's marker for "this item left the stack and
 * did nothing" — `E.negate()` fires it, and Dream Lapse fires it for a recall,
 * which is the same fact about the item even though the card goes somewhere
 * else. It carries only `{ id }`: the item itself is detached and dropped, so
 * a client that wants to draw the thing that just got answered has to have
 * kept its own copy (see `negatedFlashItems`).
 */
export function negatedIds(events: readonly EngineEvent[]): number[] {
  const out: number[] = [];
  for (const ev of events) {
    if (ev.type !== 'negated') continue;
    const id = ev.data?.['id'];
    if (typeof id === 'number') out.push(id);
  }
  return out;
}

/**
 * Snapshots of the items a batch of events negated, for their beat.
 *
 * Before negation took an item off at once (CR 704.4), negating set `item.negated = true` and LEFT the item on the
 * stack, so it sat there greyed out until a later priority round popped it —
 * slow, but you could see that your spell had been answered. CR 704.4 removes it
 * the instant the negation resolves, which is the right rule and costs the
 * player the only picture they had of it.
 *
 * That is precisely the problem this module already exists to solve (docs/11):
 * an item the rules stack no longer holds still gets a beat on the VISUAL
 * stack. The engine hands over its own `structuredClone` for the items that
 * never reached the stack at all; a negated item DID reach it, and was on this
 * client's screen a render ago, so the snapshot comes from `seen` — the
 * client's memory of what it last drew. Remembering what you drew is not
 * inventing state: an id that is missing simply gets no beat, never a wrong one.
 *
 * `negated` is stamped on the COPY, exactly as `E.negate()` stamps its own
 * detached copy, and it is what the board greys. Nothing in `GameState` ever
 * carries it any more — so this is the one and only source of a negated item
 * anywhere in the client, and deleting it would take the grey-out with it.
 */
export function negatedFlashItems(
  events: readonly EngineEvent[], seen: ReadonlyMap<number, StackItem>,
): StackItem[] {
  const out: StackItem[] = [];
  for (const id of negatedIds(events)) {
    const item = seen.get(id);
    if (item) out.push({ ...item, negated: true });
  }
  return out;
}

/**
 * CR D6.12 / CT-142 — the stack ids a batch of events took off the stack because
 * the item FIZZLED: it reached its resolution and had nothing left to do.
 *
 * `negated` and `fizzled` are the same SHAPE of fact — "this item left the
 * stack and did nothing" — and the engine emits them the same way, `{ id }`
 * and nothing else (engine.ts's two fizzle sites). They are not the same fact:
 * a negation is something an opponent DID, a fizzle is something that happened
 * TO the item, and the client used to call the second one "resolved", which is
 * the opposite of the truth about it.
 */
export function fizzledIds(events: readonly EngineEvent[]): number[] {
  const out: number[] = [];
  for (const ev of events) {
    if (ev.type !== 'fizzled') continue;
    const id = ev.data?.['id'];
    if (typeof id === 'number') out.push(id);
  }
  return out;
}

/**
 * Snapshots of the items a batch of events fizzled, for their beat — the same
 * `seen` reconstruction `negatedFlashItems` does, and for the same reason.
 *
 * ⚠ THE TWO PATHS ARE NOT THE SAME, which is why this only covers one of them.
 * An item that fizzles on the REAL stack emits no `stackFlash` — nothing
 * snapshotted it, so before the fizzle label (CR D6.12) it simply vanished from the strip with no
 * beat at all. An item nobody could respond to emits `stackFlash` FIRST
 * (engine.ts commitItem) and then fizzles inside the same batch, so the engine
 * has already handed over a copy and this must NOT hand over a second one.
 * `flashBatches` skips an id it has already drawn; the fizzled MARK is stamped
 * on the queue entry either way (`queueFlashes`), because the label is about
 * what happened, not about where the copy came from.
 *
 * Nothing is stamped on the item itself: `StackItem.negated` is an engine
 * field and there is no `fizzled` beside it. A fizzle is a fact about a BEAT,
 * so it rides on `Flash` and `StackRow` — the client's own model — and
 * `rowState` is the one place that reads it.
 */
function fizzledFlashItems(
  events: readonly EngineEvent[], seen: ReadonlyMap<number, StackItem>,
): StackItem[] {
  const out: StackItem[] = [];
  for (const id of fizzledIds(events)) {
    const item = seen.get(id);
    if (item) out.push({ ...item });
  }
  return out;
}

/** every 'stackFlash' payload in one batch of engine events, in order */
export function flashItems(events: readonly EngineEvent[]): StackItem[] {
  const out: StackItem[] = [];
  for (const ev of events) {
    if (ev.type !== 'stackFlash') continue;
    const item = ev.data?.['item'] as StackItem | undefined;
    if (item && typeof item.id === 'number') out.push(item);
  }
  return out;
}

/**
 * CR D6.7 — playtest report #105 (GYSR, 2026-08-25): *"All triggers from death
 * (and after combat) should go onto the stack VISUALLY at the same time. The
 * Geode's trigger did, but not visually."*
 *
 * ONE BATCH IS ONE BEAT. `queueFlashes` used to stamp every item of an
 * arriving batch STAGGER_MS apart, unconditionally, which draws a death sweep
 * — several triggers queued together and drained back to back — as several
 * separate things happening one after another. It is ONE thing happening, and
 * the screen said otherwise.
 *
 * The instructive counterpart is report #53 (*"damage and all effects happened
 * instantly"*), which asked for the opposite. So the rule here is neither
 * "stage more" nor "stage less": **a batch that is simultaneous in the rules
 * must LOOK simultaneous, and a sequence must look sequential.** Both halves
 * fall out of the same fixture — a Swift sub-step's death and the normal
 * sub-step's two deaths arrive in ONE server update and must be TWO beats, the
 * second of which shows two cards at once.
 *
 * ── HOW A BATCH IS RECOGNISED ────────────────────────────────────────
 *
 * A trigger that is QUEUED (`triggered`) leaves the queue exactly one of two
 * ways: onto the real stack (`stackPushed`), or — nobody may respond to it —
 * resolving on the spot (`stackFlash`). Everything queued before the drain
 * starts is simultaneous; anything queued after it has started is the next
 * generation. That is the whole test, and it is legible in the event ORDER
 * with no engine change at all. From the real corpus (SMVJ, one action each):
 *
 *     died · triggered · FLASH(12) · resolved                    ← one beat
 *     died · triggered · died · triggered · FLASH(14) · FLASH(16)
 *                                             ← one LATER beat, two cards
 *
 * ⚠ POSITIVE EVIDENCE ONLY. A flash joins its neighbours only when THIS batch
 * carries the `triggered` marker that put it in the queue — `armed` below is
 * that unspent-marker count. Three consequences, all wanted:
 *
 *   · a spell, a unit or an activation is never grouped. It is not a trigger,
 *     and a deployment reveal of six cards stays the six beats docs/11 asked
 *     for.
 *   · a trigger whose marker arrived in an EARLIER update gets its own beat.
 *     That is GYSR's own moment: three death triggers were queued together at
 *     action 135 and each stopped on a decision, so each reached the client in
 *     an update of its own. They were not simultaneous ON THE WIRE and no
 *     pacing rule can honestly make them so.
 *   · a batch this module can read nothing about behaves exactly as it did
 *     before the grouping rule (CR D6.7).
 *
 * CR 704.4's negated items are appended after, one group each, exactly as before:
 * they are not trigger drains and nothing here knows whether two negations
 * were one act.
 */
export function flashBatches(
  events: readonly EngineEvent[], remembered: ReadonlyMap<number, StackItem> = new Map(),
): StackItem[][] {
  const groups: StackItem[][] = [];
  let cur: StackItem[] = [];
  /** triggers queued in this batch that have not yet left the queue */
  let armed = 0;
  const close = (): void => { if (cur.length) { groups.push(cur); cur = []; } };
  for (const ev of events) {
    if (ev.type === 'triggered') {
      // a new arrival in the queue AFTER this generation began draining ends
      // it: that is a cascade, and a cascade is a sequence
      close();
      armed++;
      continue;
    }
    if (ev.type === 'stackPushed') { if (armed > 0) armed--; continue; }
    if (ev.type !== 'stackFlash') continue;
    const item = ev.data?.['item'] as StackItem | undefined;
    if (!item || typeof item.id !== 'number') continue;
    if (item.kind !== 'triggered' || armed === 0) { close(); groups.push([item]); continue; }
    armed--;
    cur.push(item);
  }
  close();
  for (const item of negatedFlashItems(events, remembered)) groups.push([item]);
  // CR D6.12: …and the same for a fizzle, EXCEPT that the engine may already have
  // snapshotted this one (an unrespondable item flashes and then fizzles in
  // one batch). Drawing it twice would put two copies of the spell on the
  // strip, which is the bug `stackRows` guards against one layer down.
  const drawn = new Set(groups.flat().map(i => i.id));
  for (const item of fizzledFlashItems(events, remembered)) {
    if (!drawn.has(item.id)) { drawn.add(item.id); groups.push([item]); }
  }
  return groups;
}

/**
 * Fold one action's events into the queue.
 *
 * New arrivals line up BEHIND whatever is already pending, so two clicks in
 * quick succession read as two beats rather than one pile — up to MAX_LEAD_MS,
 * after which they land together instead of drifting further from the board
 * they are supposed to be explaining.
 *
 * CR D6.7: the unit of spacing is a `flashBatches` GROUP, not an item. Everything
 * inside one group shares an arrival; groups are STAGGER_MS apart, as items
 * used to be.
 */
export function queueFlashes(
  existing: readonly Flash[], events: readonly EngineEvent[], now: number,
  remembered: ReadonlyMap<number, StackItem> = new Map(),
  /** the census slots this batch created (ui/main.ts absorbFlashes). Empty —
   * a beat replayed later, behind the reveal — means no beat holds anything
   * off the board: what is on screen already stays there. */
  born: readonly BornSlot[] = [],
  /** this batch is one step on from the board on screen (report #203). False
   * — a resync, a wholesale arrival — holds no life change back: the total
   * on screen was never the one before this batch, and holding would move
   * it backwards. */
  step: boolean = born.length > 0,
): Flash[] {
  // two sources, one queue: items that never reached the stack (the engine's
  // own snapshots) and items CR 704.4 took OFF it without resolving (ours)
  const groups = flashBatches(events, remembered);
  const taken = new Set<string>();
  if (!groups.length) return existing as Flash[];
  // CR D6.12: which of these beats is a fizzle, and which had to be dug out of the
  // client's own memory. Both are read off the SAME batch the groups came
  // from, so nothing here has to be threaded through `flashBatches` — an item
  // the engine snapshotted is in `flashItems`, and one that was not is a beat
  // this module reconstructed and whose card is on its way somewhere.
  const fizzled = new Set(fizzledIds(events));
  const snapshotted = new Set(flashItems(events).map(i => i.id));
  const out = existing.slice();
  const seen = new Set(out.map(f => f.item.id));
  let at = now;
  // a repeat of the play just before it — the same card, the same seat — is
  // the same-source tempo (2026-10-03: a playback of three Fireballs steps
  // three a second, and the strip must keep up with the board it explains)
  const lastIn = out.reduce<Flash | null>((m, f) => (m && m.at >= f.at ? m : f), null);
  for (const f of out) {
    const repeat = f === lastIn && samePlay(f.item, groups[0]?.[0]);
    at = Math.max(at, f.at + (repeat ? PACE_SAME_SOURCE_MS : STAGGER_MS));
  }
  for (const group of groups) {
    // a resync must not replay a beat — and a group whose every item has
    // already had one must not spend a stagger step either
    const fresh = group.filter(i => !seen.has(i.id));
    if (!fresh.length) continue;
    at = Math.min(at, now + MAX_LEAD_MS);
    /**
     * CR D5.4a — ONE ARRIVAL, N DEPARTURES. The owner's sentence is the spec:
     * *"We should see all the triggers go onto the stack (in the right order,
     * all at once) and then slowly resolve."*
     *
     * A group is simultaneous in the rules (CR D6.7), so every item of it SHARES
     * an arrival — that is the "all at once", and it was already true. What
     * was not is the second half: the group also shared a DEPARTURE, so three
     * simultaneous triggers appeared together and then vanished together, and
     * the resolution nobody could respond to was never shown at all.
     *
     * They leave one tempo-step apart instead, in the order they resolved
     * (`stackFlash` fires AT the resolution, so event order is resolution
     * order). The stack visibly drains, which is the thing a person learning
     * the game is trying to watch.
     */
    //
    // …except a SAME-SOURCE RUN (owner, 2026-09-28): consecutive items that
    // share a `sourceId` leave PACE_SAME_SOURCE_MS apart, three a second, so
    // nine copies of one trigger drain in under three seconds rather than
    // nine. Items with no source never count as one. A mixed group spaces
    // exactly as before: every gap is STAGGER_MS.
    let off = 0;
    fresh.forEach((item, i) => {
      if (i > 0) off += sameSource(fresh[i - 1], item) ? PACE_SAME_SOURCE_MS : STAGGER_MS;
      seen.add(item.id);
      // CR D6.12: a negation is never also a fizzle — an item that left the stack
      // because someone answered it never reached the resolution that could
      // fizzle — so the two marks are exclusive at the source, not just at the
      // renderer. `rowState` relies on that.
      const fizz = fizzled.has(item.id) && !item.negated;
      const detached = item.negated || (fizz && !snapshotted.has(item.id));
      // a beat whose card is really travelling (CR D6.12) already makes its own
      // journey off the strip — nothing of it waits for the beat to end
      const results = detached || !born.length ? [] : resultKeys(events, item, born, taken);
      const life = detached || !step ? [] : lifeResults(events, item);
      out.push({
        item, at, until: at + HOLD_MS + off,
        fizzled: fizz,
        detached,
        ...(results.length ? { results } : {}),
        ...(life.length ? { life } : {}),
      });
    });
    // …and the next group starts once this one has finished draining, or the
    // two would overlap and the sequence would read as a pile again (for a
    // group with no same-source run this is STAGGER_MS × its length, as it was)
    at += off + STAGGER_MS;
  }
  waitBeneath(out.slice(existing.length), events);
  return out;
}

/** where an item's resolution is in the batch: its `resolved` heading, or for a
 * unit (which has none) the `spawned` of its own card; Infinity when the batch
 * does not resolve it */
function resolutionIndex(events: readonly EngineEvent[], item: StackItem, from: number): number {
  const heading = events.findIndex(e => e.type === 'resolved' && e.data?.['id'] === item.id);
  if (heading >= 0) return heading;
  if (item.kind === 'unit' || item.kind === 'spellUnit' || item.kind === 'ambush') {
    for (let i = from + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === 'spawned' && e.data?.['card'] === item.card && e.data?.['seat'] === item.controller) return i;
    }
  }
  return Infinity;
}

/**
 * CR 703.7: a deployment stack resolves top first, exactly as the battle stack
 * does, so an item that something pushed above it outlasts that item on the
 * strip: it waits (`resolvesAt`) until everything above has left, then resolves,
 * and its results land then. Everything the batch pushes after that resolution
 * moves back with it. Timing only: arrivals and grouping are untouched.
 */
function waitBeneath(added: Flash[], events: readonly EngineEvent[]): void {
  const pushedAt = new Map<number, number>();
  events.forEach((e, i) => {
    const id = e.type === 'stackFlash' ? (e.data?.['item'] as StackItem | undefined)?.id : undefined;
    if (typeof id === 'number' && !pushedAt.has(id)) pushedAt.set(id, i);
  });
  const timed = added.flatMap(f => {
    const push = pushedAt.get(f.item.id);
    return push === undefined ? [] : [{ f, push, res: resolutionIndex(events, f.item, push) }];
  }).sort((a, b) => a.res - b.res);
  for (const t of timed) {
    if (t.res === Infinity) continue;
    const above = timed.filter(u => u.push > t.push && u.res < t.res);
    if (!above.length) continue;
    const clear = Math.max(...above.map(u => u.f.until));
    t.f.resolvesAt = clear;
    const delta = clear + STAGGER_MS - t.f.until;
    if (delta <= 0) continue;
    t.f.until += delta;
    for (const u of timed) {
      if (u.push <= t.res) continue;
      u.f.at += delta;
      u.f.until += delta;
      if (u.f.resolvesAt !== undefined) u.f.resolvesAt += delta;
    }
  }
}

/** the flashes on the visual stack at `now` */
export const visibleFlashes = (list: readonly Flash[], now: number): Flash[] =>
  list.filter(f => f.at <= now && now < f.until);

/** the queue with everything that has had its beat dropped */
export const pruneFlashes = (list: readonly Flash[], now: number): Flash[] =>
  list.filter(f => now < f.until);

/**
 * CR D5.5 — THE ESCAPE HATCH, which the ⏭ chip did not previously reach.
 *
 * `paceskip` flushed `ui/pace.ts`'s update queue and nothing else, because
 * before this change the beat queues emptied themselves inside 2.2 seconds and
 * there was nothing worth skipping. Now a cascade can legitimately hold the
 * table for a dozen beats, so the player must be able to end it — a ceiling
 * you cannot opt out of is not a courtesy, it is a wait.
 *
 * Skipping drops the pending beats outright rather than replaying them fast:
 * the board underneath is ALREADY the live state (a beat is a replay for the
 * eye, never a state), so there is nothing to catch up to.
 */
export const flushFlashes = (): Flash[] => [];

/** how many beats are still to come — what the ⏭ chip counts, so it can offer
 * itself during a cascade and not only during an update backlog */
export const pendingFlashes = (list: readonly Flash[], now: number): number =>
  list.reduce((n, f) => (f.at > now ? n + 1 : n), 0);

/** The next clock reading at which the visible set changes — what the client
 * schedules its next repaint for. null when the queue is spent. */
export function nextFlashWake(list: readonly Flash[], now: number): number | null {
  let best: number | null = null;
  for (const f of list) {
    for (const t of [f.at, f.until]) {
      if (t > now && (best === null || t < best)) best = t;
    }
  }
  return best;
}

/** one card-shaped thing on the visual stack, bottom of the stack first */
export interface StackRow {
  item: StackItem;
  /** true: it has already resolved and is being replayed for the eye */
  flashing: boolean;
  /** true: the real top of the real stack — the thing that resolves next */
  top: boolean;
  /**
   * CR D6.3: true for the ONE item that is resolving right now — off `state.stack`
   * (nobody may respond to it, negate it or target it any more) but not
   * finished, because its resolution stopped on a mid-resolution choice.
   *
   * It is neither `flashing` (that is a replay of something already over) nor
   * `top` (that is the next item still WAITING). Those three are mutually
   * exclusive by construction and the board paints all three differently:
   * purple "resolved", red "answered", pending "resolving".
   */
  resolving: boolean;
  /** CR D6.12 / CT-142: this beat is a FIZZLE — it left the stack at its own
   * resolution with nothing left to do. Never true unless `flashing` is. */
  fizzled: boolean;
  /** CR 704.6: the beat was reconstructed from `seen`, so the card itself is
   * really travelling. See `Flash.detached` and `censusFlashes`. */
  detached: boolean;
  /** CR 703.7: a beat whose item is still beneath one pushed above it
   * (`Flash.resolvesAt`) — shown waiting, not resolved */
  waiting?: boolean;
  /** a beat's arrival time (`Flash.at`). The strip is rebuilt on every paint,
   * so its arrival animation is drawn with a negative delay of `now - at` —
   * a repaint carries on where the animation was instead of starting it again
   * (2026-10-03 rig: three to six paints per click, each one a fresh drop-in). */
  at?: number;
}

/**
 * CR D6.12 / CT-142 — WHAT ONE ROW IS, as one word, computed in ONE place.
 *
 * The board used to spell the question out at each of the three places that
 * asked it (`stackBoardHtml`'s marks, its chip, and `stackCaption`), as nested
 * ternaries over `resolving` / `flashing` / `negated`. Report CT-142: a FIZZLE
 * is none of those, so it fell through the last branch and the strip said
 * "resolved" about a spell that had just done nothing — the client asserting
 * the opposite of the truth.
 *
 * Adding a fourth state to three separate ternaries is how they drift, and
 * "the states are mutually exclusive" is not a property three ternaries can
 * have — it is a property of a function with one return. So this is that
 * function, every caller reads it, and a new state is added here once.
 *
 *   resolving  CR D6.12 — off the stack, past every response window, NOT finished
 *   answered   CR 704.4 — an opponent negated it (or recalled it: same fact)
 *   fizzled    CR D6.12 — it resolved into nothing: no legal target left, or the
 *              host it was riding has gone
 *   resolved   it did what it said
 *   waiting    it is still on the stack with its turn to come
 */
export type RowState = 'resolving' | 'answered' | 'fizzled' | 'resolved' | 'waiting';

export function rowState(row: StackRow): RowState {
  if (row.resolving) return 'resolving';
  if (!row.flashing || row.waiting) return 'waiting';
  if (row.item.negated) return 'answered';
  if (row.fizzled) return 'fizzled';
  return 'resolved';
}

/**
 * The visual stack: what is really on it, then whatever is having its beat,
 * and — last, because it is the thing actually happening — whatever is
 * resolving.
 *
 * A flash sits ABOVE the real items because that is where it would have gone
 * had the rules given it a stop, and only the real top of the real stack wears
 * the "resolves next" mark, because a flash resolves next to nothing.
 *
 * The `resolving` item goes RIGHTMOST — on top of the pile, overlapped by
 * nothing. It came off the top of the stack a moment ago, so it outranks
 * everything still waiting; and it is the only row whose chip must stay
 * legible whatever else is on the strip, because it is the answer to "why has
 * nothing happened yet?". A beat is a courtesy; this is the state.
 *
 * Passing `resolving` is optional so an older saved state — or a caller that
 * only cares about the queue arithmetic — behaves exactly as before.
 */
export function stackRows(
  stack: readonly StackItem[], flashes: readonly Flash[], now: number,
  resolving: StackItem | null = null,
): StackRow[] {
  const rows: StackRow[] = stack.map((item, i) => ({
    item, flashing: false, top: i === stack.length - 1, resolving: false,
    fizzled: false, detached: false,
  }));
  // ONE CARD PER ID, the same rule the `resolving` fold applies below.
  // Every push onto a stack with no response window now flashes (see
  // `E.pushItem`), which is the only way the reader gets a beat for an item
  // that is pushed and drained inside one action. In the one case where the
  // drain stopped on a decision the item is ALSO a live row, and drawing both
  // would read as two copies of the spell — which is exactly the objection
  // once raised against flashing a deployment trigger at all. The live row
  // wins: it is the real thing, still standing there.
  const live = new Set(stack.map(i => i.id));
  for (const f of visibleFlashes(flashes, now)) {
    if (live.has(f.item.id)) continue;
    rows.push({
      item: f.item, flashing: true, top: false, resolving: false,
      fizzled: !!f.fizzled, detached: !!f.detached,
      ...(f.resolvesAt !== undefined && now < f.resolvesAt ? { waiting: true } : {}),
      at: f.at,
    });
  }
  if (!resolving) return rows;
  // one card per id, always: an item cannot be both waiting and resolving, but
  // a resync could hand us a stale beat for the very item that is now resolving
  // and drawing it twice would read as two copies of the spell.
  const out = rows.filter(r => r.item.id !== resolving.id);
  out.push({
    item: resolving, flashing: false, top: false, resolving: true,
    fizzled: false, detached: false,
  });
  return out;
}

/** the row the caption under the strip is about, or null on an empty strip.
 *
 * What is HAPPENING beats what is next: a resolving item is the reason the
 * board has not changed yet, so it leads even over the top of the stack. */
export function leadRow(rows: readonly StackRow[]): StackRow | null {
  return rows.find(r => r.resolving) ?? rows.find(r => r.top) ?? rows[rows.length - 1] ?? null;
}

/** the one line of prose under the strip: what is happening to the lead item */
export interface StackCaption {
  row: StackRow;
  /** the small uppercase verb chip ("resolves next", "Alice is resolving…") */
  verb: string;
  /** the controller's name for the trailing "by" clause, or null when `verb`
   * has already named them and repeating it would just be noise */
  by: string | null;
  /** CR D6.12: the lead item is mid-resolution. The caption must read as IN
   * PROGRESS — the whole playtest complaint was that a half-done effect looked
   * finished — so the board paints this row and this caption differently from
   * both "just resolved" and "was answered". */
  pending: boolean;
}

/**
 * CR D6.3: "Opponent is resolving [effect]", and the equivalents.
 *
 * `mySeat` is the seat this screen belongs to, or null where the screen has
 * none — a spectator, a replay, or a test client driving both seats. Naming the controller is the whole point of the report
 * — "to my opponent, it looks like something already resolved" — so the
 * resolving verbs carry the name and drop the trailing `by`.
 *
 * Your OWN resolution says only "resolving now": the prompt bar directly above
 * is already asking you the question in your own name, and a second copy of
 * your name on the table is clutter. What the caption adds that the prompt bar
 * cannot is WHICH card the question belongs to, and the card is right there.
 */
export function stackCaption(
  rows: readonly StackRow[],
  opts: { mySeat?: Seat | null; names?: readonly string[] } = {},
): StackCaption | null {
  const row = leadRow(rows);
  return row ? rowCaption(row, rows, opts) : null;
}

const ordinal = (n: number): string =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/**
 * The same caption for ANY row — what the hover zoom hangs under a stack card
 * (owner, 2026-09-30: the zoom covered the caption under the strip). On the
 * lead row it is word for word the strip's caption; on a card further down it
 * says where that card stands: "resolves 3rd" counts from the top, the way
 * the strip resolves.
 */
export function rowCaption(
  row: StackRow, rows: readonly StackRow[],
  opts: { mySeat?: Seat | null; names?: readonly string[] } = {},
): StackCaption {
  const name = opts.names?.[row.item.controller] ?? '';
  const state = rowState(row);
  if (state === 'resolving') {
    const mine = opts.mySeat !== null && opts.mySeat !== undefined && row.item.controller === opts.mySeat;
    return { row, verb: mine ? 'resolving now' : `${name} is resolving`, by: null, pending: true };
  }
  // CR D6.12: one word per state, off the one classifier — the caption cannot hold
  // a different opinion from the chip above it about the same row.
  const VERB: Record<Exclude<RowState, 'resolving' | 'waiting'>, string> = {
    // owner, 2026-09-30: "I don't like saying ANSWERED. That's giving a
    // judgement. Fizzled is much more neutral … sometimes things just fizzle."
    // A negated item did nothing, exactly as a fizzled one did: same words.
    answered: 'fizzled — it did nothing', fizzled: 'fizzled — it did nothing', resolved: 'just resolved',
  };
  // how many waiting rows sit above this one — 0 is the top, which goes next
  const waiting = rows.filter(r => rowState(r) === 'waiting');
  const above = waiting.length - 1 - waiting.indexOf(row);
  const verb = state === 'waiting'
    // a lone item says nothing at all: "on the stack" told a player standing
    // in front of the stack where it was (owner, 2026-09-30: remove it)
    ? (above > 0 ? `resolves ${ordinal(above + 1)}` : rows.length > 1 ? 'resolves next' : '')
    : VERB[state];
  return { row, verb, by: name || null, pending: false };
}

/**
 * The beats that also belong in the MOTION census as phantom stack slots.
 *
 * A normal flash is an item that never touched `state.stack`, so its `s<id>`
 * key is born in the after-census and the card visibly flies onto the stack
 * (docs/11). A NEGATED beat is the mirror image: its key was really there a
 * frame ago and is really gone now, and its card is really travelling — to a
 * bin under CR 704.4a, or out of existence. Handing the census a phantom would keep
 * that key alive across the diff, `stack>bin` would never pair, and the card
 * would pop into the bin instead of flying there.
 *
 * So the ghost stays on the strip and the card still makes its journey. The
 * board underneath is final either way — the beat is explanation, not a gate.
 *
 * A RESOLVING row is a phantom for the opposite reason. Its `s<id>` key
 * really was in the census one render ago and is really gone from `state.stack`
 * now — but the card has gone NOWHERE, it is mid-resolution and still drawn on
 * the strip. Without the phantom the diff would see the key vanish and fly the
 * card off to a destination that does not exist yet. With it, the card sits
 * still until the resolution actually finishes, and only then flies to the bin.
 *
 * CR 704.6: `!item.negated` was the way this asked "has the card LEFT?", and it
 * was right only while negation was the one way to leave without resolving. A
 * FIZZLED item leaves exactly the same way and its card makes exactly the same
 * journey, so the question is now asked of the beat (`detached`) rather than
 * of one of the two answers to it. The negated check stays beside it: an
 * older queue entry carries no `detached` flag and must still behave.
 */
export const censusFlashes = (rows: readonly StackRow[]): StackRow[] =>
  rows.filter(r => r.resolving || (r.flashing && !r.item.negated && !r.detached));

/**
 * The motion census with the visual stack folded in — what `ui/main.ts`
 * diffs from paint to paint.
 *
 *  · every beat that is a card ON the strip (`censusFlashes`) is a phantom
 *    `s<id>` slot, so the card flies onto the stack and off it again;
 *  · 2026-10-03: what a beat's resolution put on the table (`Flash.results`)
 *    is NOT in the census while the beat is waiting or showing — and is drawn
 *    hidden (ui/anim.ts holdDeferred) — so the unit is never on the board and
 *    on the stack at once. The paint at which the beat ends is the one where
 *    the phantom leaves and the result arrives: one journey, stack → board.
 *    A result that does not share the beat's card (the token a trigger made)
 *    carries the beat's key as its `origin`, so it flies from the stack too.
 *
 * `hold` is motionOn(): without flights there is no journey to keep in order.
 * `now` must be the SAME reading `rows` was taken at, or a paint landing on a
 * beat's last millisecond could drop the phantom and keep the result hidden.
 *
 * Phantoms go FIRST, because the pairing in diffCensus is greedy and stable: a
 * haste card that goes hand → (stack) → bin has two equally plausible
 * destinations born in the same render, and the stack is the one worth
 * watching.
 */
export function beatCensus(
  base: Census, rows: readonly StackRow[], flashes: readonly Flash[], now: number,
  hold: boolean, cardOf: (id: number) => CardName | undefined,
): Census {
  const held = hold ? deferredKeys(flashes, now) : new Set<string>();
  const landed = landedResults(flashes, now);
  // report #203: the player slot's signature is what pulses the identity row
  // (ui/motion.ts diffCensus) — it reads the life the table SHOWS, or the row
  // would pulse at the click while the number waits for the beat
  const lifeHeld = heldLife(flashes, now);
  const slots = base.slots
    .filter(sl => !held.has(sl.key))
    .map(sl => (landed.has(sl.key) ? { ...sl, origin: landed.get(sl.key)! } : sl))
    .map(sl => {
      const d = sl.zone === 'player' ? lifeHeld.get(sl.seat) ?? 0 : 0;
      if (!d || sl.sig === undefined) return sl;
      const [life, ...rest] = sl.sig.split(':');
      return { ...sl, sig: [Number(life) - d, ...rest].join(':'),
        ...(sl.vitality !== undefined ? { vitality: sl.vitality - d } : {}) };
    });
  const phantom: Slot[] = censusFlashes(rows).map(r => ({
    key: `s${r.item.id}`, zone: 'stack', seat: r.item.controller,
    // same fallback ui/motion.ts census() uses for a real stack slot: an
    // ability has no card of its own, so it is drawn as its source's
    card: r.item.card ?? (r.item.sourceId !== undefined ? cardOf(r.item.sourceId) : undefined) ?? '',
    anchor: '@stack',
    ...(r.item.sourceId !== undefined ? { origin: `e${r.item.sourceId}` } : {}),
  }));
  return { ...base, slots: [...phantom, ...slots] };
}

// ── CR D5.4: narrative beats — a combat step told one stage at a time ─────
//
// Playtest UFAB: "Neither of us had anything to do during the end of that
// combat, but damage and all effects happened instantly. We should have been
// able to see, much slower, what happened and how much damage went through."
//
// The engine runs a whole damage step in ONE synchronous pump (engine.ts
// pumpCombatDamage: Swift → normal → Sluggish → after, checkDeaths between
// each), the server sends it as one batch and drains the forced steps into
// the same batch, and the client appends every line and paints once. With
// nothing to answer, an entire combat is a single frame.
//
// This is the same complaint docs/11 answered for unrespondable stack items,
// so it gets the same answer and the same three knobs: hold the story back and
// let it out a beat at a time. What is staged is the STORY — the log lines and
// a pulse on what the stage is about. THE BOARD UNDERNEATH IS FINAL AND
// CLICKABLE THE INSTANT render() RETURNS, exactly as docs/11 promises; a beat
// explains, it never gates input, and the whole queue is bounded by
// MAX_LEAD_MS so the log can never be more than 2.2s behind the table.
//
// Grouping is done WITHOUT any engine change. The damage events carry no
// sub-step tag, but the pump's own shape is legible in the event order:
// checkDeaths runs after every sub-step, so a batch reads as alternating runs
// of "damage landed" and "and then things died", and the header and
// 'afterCombat' bracket the whole thing. A run boundary is therefore just a
// change of event flavour, which is what `combatStages` reads.

/** events that say damage/life/counters LANDED */
const STRIKE_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'combatDamage', 'damage', 'lifeLost', 'lifeGained',
  'countersChanged', 'statChanged', 'rotGained', 'debtGained',
]);
/** events that say what the strike COST — deaths and the tidy-up after them */
const FALLOUT_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'died', 'despawned', 'erased', 'trashed', 'info',
]);

/** which half of the story a stage tells */
export type BeatKind = 'strike' | 'fallout' | 'after';

/** one stage of a batch: a run of consecutive log lines and what they are about */
export interface BeatStage {
  kind: BeatKind;
  /** how many of the batch's LOG LINES (events with a message) it releases */
  lines: number;
  /** ui/motion.ts keys the stage is about, for the pulse that draws the eye */
  keys: string[];
}

/** a stage with the clock reading it is told at */
export interface Beat extends BeatStage {
  at: number;
  /** the client has played this one (set by ui/main.ts when it paints it) */
  fired?: boolean;
}

/**
 * The motion keys one event is about: the unit it hit, or the player it hit.
 *
 * It is exported for the log-only census (CR D7.4). It is the client's own answer to "does this announcement
 * pulse anything on the board?", and `test/244-log-is-not-the-only-surface`
 * derives the log-only inventory by asking it rather than by keeping a second
 * copy of the rule — so widening the rule here narrows that inventory, which
 * is the direction the ruling wants and the direction a hand-typed list would
 * have missed.
 */
export function beatKeys(ev: EngineEvent): string[] {
  const d = ev.data ?? {};
  const out: string[] = [];
  const unit = d['unit'];
  if (typeof unit === 'number') out.push(`e${unit}`);
  const seat = d['seat'];
  if (typeof seat === 'number') {
    if (ev.type === 'lifeLost' || ev.type === 'lifeGained'
      || ev.type === 'rotGained' || ev.type === 'debtGained') out.push(`@life:${seat}`);
    // a death's own `e<id>` is already off the board — the bin is where the
    // card actually went, and it is the thing still on screen to pulse
    if (ev.type === 'died' || ev.type === 'trashed') out.push(`@bin:${seat}`);
  }
  return out;
}

/**
 * Cut one action's events into the stages of a combat damage step, or [] when
 * the batch is not one (or is too small to be worth telling slowly).
 *
 * Only log-line events are counted, because lines are the unit the client
 * holds back — a signal-only 'stackFlash' is not in the log and must not shift
 * the arithmetic by one.
 *
 * Everything BEFORE the 'combatDamage' header is left out of the queue
 * entirely: it belongs to whatever the player just did, it is already on
 * screen, and holding it would be rewriting history rather than pacing it.
 *
 * Anything the pump did not emit itself — a trigger going on the stack, a
 * phase line from the server's forced-step drain — ends the staging: from
 * there to the end of the batch is one final 'after' stage. That is the honest
 * degradation. Nothing is ever lost, only grouped more coarsely.
 */
export function combatStages(events: readonly EngineEvent[]): BeatStage[] {
  const lines = events.filter(e => e.msg);
  const head = lines.findIndex(e => e.type === 'combatDamage');
  if (head < 0) return [];
  const stages: BeatStage[] = [];
  let cur: BeatStage = { kind: 'strike', lines: 0, keys: [] };
  stages.push(cur);
  const open = (kind: BeatKind): void => { cur = { kind, lines: 0, keys: [] }; stages.push(cur); };
  for (let i = head; i < lines.length; i++) {
    const ev = lines[i]!;
    const t = ev.type;
    if (cur.kind !== 'after') {
      if (t === 'afterCombat' || (!STRIKE_TYPES.has(t) && !FALLOUT_TYPES.has(t))) open('after');
      else if (cur.kind === 'fallout' && STRIKE_TYPES.has(t)) open('strike');
      else if (cur.kind === 'strike' && FALLOUT_TYPES.has(t)) open('fallout');
    }
    cur.lines++;
    for (const k of beatKeys(ev)) if (!cur.keys.includes(k)) cur.keys.push(k);
  }
  // one stage is not a sequence: there is nothing to pace, so pace nothing.
  // Nor is a combat in which nothing landed — an unblocked attack into an
  // empty board is a bare header and an 'afterCombat', and making the player
  // wait a beat to be told nothing happened is the opposite of the ask.
  const told = stages.reduce((n, s) => (s.kind === 'after' ? n : n + s.lines), 0);
  return stages.length > 1 && told > 1 ? stages : [];
}

/**
 * Stamp the stages with the moments they are told at.
 *
 * The first stage is told NOW — the board is already final under it and the
 * player must never wait to be told anything about a move they can already
 * see. The rest walk forward one HOLD_MS apart, squeezed towards STAGGER_MS
 * when there are enough of them that the staircase would otherwise run past
 * MAX_LEAD_MS, and hard-clamped there whatever happens. Same three knobs, same
 * meanings, as the flash queue above.
 *
 * A new batch REPLACES the queue rather than lining up behind it (the flash
 * queue's rule): the lines a superseded stage was holding are already in the
 * log the new batch was appended to, so making the player wait for them now
 * would hold the newest events hostage to the oldest.
 */
export function queueBeats(stages: readonly BeatStage[], now: number): Beat[] {
  if (stages.length < 2) return [];
  const gap = Math.max(STAGGER_MS, Math.min(HOLD_MS, MAX_LEAD_MS / (stages.length - 1)));
  return stages.map((s, i) => ({ ...s, at: now + Math.min(i * gap, MAX_LEAD_MS) }));
}

/** how many log lines at the TAIL of the log have not been told yet */
export const heldLines = (beats: readonly Beat[], now: number): number =>
  beats.reduce((n, b) => (b.at > now ? n + b.lines : n), 0);

/**
 * CR D5.5 — the same escape hatch for the NARRATIVE beats.
 *
 * ⚠ NOT the same implementation as `flushFlashes`, and the difference matters:
 * a beat is holding back real LOG LINES, so dropping the queue would drop the
 * story. Every beat is brought forward to `now` instead, which releases its
 * lines on the next paint. Nothing is lost — the player asked to stop waiting,
 * not to stop being told.
 */
export const flushBeats = (beats: readonly Beat[], now: number): Beat[] =>
  beats.map(b => (b.at > now ? { ...b, at: now } : b));

/** the beats whose moment has come and which the client has not played yet */
export const dueBeats = (beats: readonly Beat[], now: number): Beat[] =>
  beats.filter(b => !b.fired && b.at <= now);

/** the next clock reading at which the log says something new, or null */
export function nextBeatWake(beats: readonly Beat[], now: number): number | null {
  let best: number | null = null;
  for (const b of beats) if (b.at > now && (best === null || b.at < best)) best = b.at;
  return best;
}
