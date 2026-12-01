/* CR D5.4 / CT-28: HOW FAST THE TABLE IS ALLOWED TO MOVE.
 *
 * Playtest #94 (SMVJ): *"We need a 'max speed' that the gamestate can
 * resolve/put things onto the stack. When someone has auto pass on and has
 * nothing left to do, it's impossible to keep up with what's going on
 * currently. Things should go onto the stack and then resolve at a max speed
 * of 1 thing per second, I think."*
 *
 * WHY THIS IS NOT IN THE ENGINE
 *
 * The engine is a PURE reducer. A delay inside it would make every test and
 * every replay time-dependent, and `server/replay-room.ts` — the forensics
 * tool that pushes a saved action log through the current engine — would stop
 * being a straight-line function of the log. So the ceiling is a CLIENT
 * concern, and it goes exactly where the client already puts pacing: a queue
 * with the clock passed in (ui/flash.ts does the same for stack beats).
 *
 * WHAT WAS ALREADY THERE, AND WHY IT WAS NOT ENOUGH
 *
 * ui/flash.ts paces the story WITHIN one server batch: a combat damage step
 * arrives as one `update` and is let out one stage at a time. But a resolving
 * stack is not one batch — it is one server `update` PER RESOLUTION, and each
 * new batch REPLACES the beat queue by design (see queueBeats). With auto-pass
 * on at both seats, those updates arrive back to back at machine speed, every
 * one of them cancelling the explanation of the one before. The missing knob
 * is BETWEEN batches, which is this file.
 *
 * THE ONE THING THIS MUST NEVER DO
 *
 * Hold back a state the player has to act on. The gate below (`holdable`) is
 * the whole safety argument, and it is deliberately conservative: an update is
 * eligible to be held ONLY when the player is not being asked anything — no
 * decision of theirs in the view, no legal action at all, or auto-pass armed
 * (which is the player having said, out loud, "do not ask me about these
 * windows"). Everything else surfaces at once — and surfacing is a FLUSH, not
 * a jump-the-queue: an urgent update drags the whole backlog onto the screen
 * ahead of itself, in order, so the client can never be showing a state older
 * than the one it is asking the player about.
 *
 * Time is a plain millisecond reading passed in, never read here, so a test
 * can drain a whole queue without a clock. Same rule as ui/flash.ts.
 */

import type { StackItem } from '../engine/src/types.ts';

/** The ceiling, in milliseconds: the owner's "1 thing per second". ONE named
 * constant — the interval is not to be spelled out anywhere else. */
export const PACE_MS = 1000;

/**
 * The tempo of a SAME-SOURCE RUN: three per second instead of one.
 *
 * The owner, 2026-09-28: *"When a stack of triggers from the same source are
 * auto-resolving, they can resolve 3x per second, rather than just the 1 as
 * normal. This just makes those moments when something triggers 9 times go
 * slightly faster."* Nine copies of one trigger tell the story once; the
 * second to ninth are the same sentence again.
 *
 * Derived from PACE_MS rather than typed, for CR D5.4's reason: one tempo, and
 * this is a fraction of it. Used at the three places the client spaces a
 * resolution — between flashed items (ui/flash.ts queueFlashes), between held
 * updates (`pace` below) and before an automatic pass (ui/main.ts
 * sendAutoPass) — and ONLY when the two things being spaced share a source
 * (`sameSource`). Nothing the player has to answer is ever held, so nothing
 * they answer gets faster.
 */
export const PACE_SAME_SOURCE_MS = Math.round(PACE_MS / 3);

/** Two stack items from the same source. An item with no `sourceId` (a spell,
 * a card played) is never the same source as anything, itself included. */
export const sameSource = (a: StackItem | undefined, b: StackItem | undefined): boolean =>
  !!a && !!b && a.sourceId !== undefined && a.sourceId === b.sourceId;

/**
 * Is the next resolution of this stack part of a same-source run? True when
 * the top item (the one a pass resolves) and the item beneath it (the one that
 * becomes the top) share a source. The top is the END of the array (the
 * engine pushes and resolves there).
 *
 * Asked of the stack BEFORE the step being spaced: the view the player is
 * looking at while they wait. A lone trigger is not a run, and the last item
 * of a run resolves at the ordinary tempo, so the run reads as "several of
 * these, quickly, and then the game moves on".
 */
export function sameSourceTop(stack: readonly StackItem[] | undefined): boolean {
  if (!stack || stack.length < 2) return false;
  return sameSource(stack[stack.length - 1], stack[stack.length - 2]);
}

/**
 * How far behind the server the queue is ever allowed to fall, expressed in
 * paced items. Past it the spacing collapses and the backlog arrives together
 * rather than drifting further from the table it is supposed to be explaining
 * — the same bounded-lag rule (and the same reason) as flash.ts MAX_LEAD_MS.
 */
export const PACE_MAX_HELD = 12;

/** one queued item and the clock reading it surfaces at. `stop`: it does not
 * surface on the clock at all — the player lets it out (`paceGo`), report
 * #198's "wait for the user to press space/enter". */
export interface Paced<T> { item: T; at: number; stop?: true }

/**
 * Everything the hold decision looks at. All five come off the arriving
 * message and the local UI; none of them is wall-clock.
 */
export interface PaceGate {
  /** this update is the echo of something THIS client sent — never delayed,
   * or the throttle would be adding latency to the player's own input */
  mine: boolean;
  /** the view carries a decision. server/view.ts redacts a decision that is
   * not yours to null, so a decision the client can see is always MINE */
  askedOfMe: boolean;
  /** how many legal actions the server published for this seat */
  legal: number;
  /**
   * This window is going to be answered without asking the player: the
   * Pass-all chip is armed, or the auto-pass PREFERENCE is on and passing is
   * the only legal action. Either way they have said these windows are not to
   * be put to them, so holding one costs them nothing and buys a readable
   * second per resolution where `sendAutoPass` gave them 280ms — which is the
   * whole ask. The caller decides which of the two it is (ui/main.ts); the
   * preference alone is deliberately not enough, because it does not fire on a
   * window that offers a real choice.
   */
  autoPassArmed: boolean;
  /** the game is decided — the post-game screen is not something to pace */
  over: boolean;
}

/**
 * May this update wait its turn?
 *
 * The negative form is the one that matters: this returns false — surface it
 * NOW — for every state the player could possibly act on. That is the answer
 * to "the throttle must never leave the client behind the server when it is
 * that player's turn to act": a state that is the player's turn has either a
 * decision of theirs or a non-empty legal list, and the only way a non-empty
 * legal list is held is when the player has themselves armed auto-pass.
 */
export function holdable(g: PaceGate): boolean {
  if (g.mine || g.askedOfMe || g.over) return false;
  return g.legal === 0 || g.autoPassArmed;
}

/**
 * The queue, plus the one piece of history it cannot do without.
 *
 * ⚠ `last` is not bookkeeping — it is the whole rate limit. A queue that
 * remembers only what is still WAITING paces nothing in the case this exists
 * for: server updates that arrive a few hundred ms apart empty the queue
 * between arrivals, so every one of them finds it empty and goes straight out.
 * (Caught in a real browser against a real two-seat game, not by the unit
 * tests, which enqueued a burst before draining and so never emptied it. The
 * tests below now cover the drip as well as the burst.)
 *
 * Spacing is measured from the last RELEASE, so the ceiling is a real
 * "1 per second", not "1 per second within a burst".
 */
export interface PaceQueue<T> {
  /** items still waiting, in arrival order */
  queue: Paced<T>[];
  /** the `at` of the most recently released item — the floor the next held
   * one is spaced from. Starts at -Infinity so the first arrival of a session
   * is never delayed. */
  last: number;
}

export const emptyPace = <T>(): PaceQueue<T> => ({ queue: [], last: -Infinity });

/**
 * Fold one arriving update into the queue.
 *
 * `hold: false` (i.e. `!holdable(...)`) does not jump the queue — it COLLAPSES
 * it: everything already waiting is re-stamped `now` and this item lands
 * behind it. Order is preserved, the backlog is spent, and the client is
 * showing the newest state by the end of the same drain.
 *
 * `hold: true` lines up one PACE_MS behind whatever went out (or is due to go
 * out) last, clamped so the queue can never run more than PACE_MAX_HELD
 * intervals behind the table.
 */
export function pace<T>(
  q: PaceQueue<T>, item: T, now: number, hold: boolean,
  /** the spacing behind the previous item: PACE_MS, or PACE_SAME_SOURCE_MS
   * when this update continues a same-source run (the caller asks
   * `sameSourceTop` of the view before it). The lag cap below is unchanged. */
  gap: number = PACE_MS,
): PaceQueue<T> {
  if (!hold) {
    return { queue: [...q.queue.map(p => ({ item: p.item, at: now })), { item, at: now }], last: q.last };
  }
  const tail = q.queue[q.queue.length - 1];
  const floor = tail ? tail.at : q.last;
  const at = Math.min(Math.max(now, floor + gap), now + PACE_MS * PACE_MAX_HELD);
  return { queue: [...q.queue, { item, at }], last: q.last };
}

/** Everything whose moment has come, in order, and what is left waiting.
 * `at` is non-decreasing by construction, so this is a prefix — taken as one
 * explicitly, because releasing out of order would reorder game states.
 *
 * The floor moves to the last released item's own `at`, not to `now`: timer
 * jitter must not let the cadence drift slower and slower. */
export function paceDue<T>(q: PaceQueue<T>, now: number): { out: T[]; rest: PaceQueue<T> } {
  let i = 0;
  while (i < q.queue.length && q.queue[i]!.at <= now && !q.queue[i]!.stop) i++;
  const gone = q.queue.slice(0, i);
  return {
    out: gone.map(p => p.item),
    rest: { queue: q.queue.slice(i), last: gone.length ? gone[gone.length - 1]!.at : q.last },
  };
}

/** The skip / fast-forward affordance: everything, right now, in one step.
 * A player who does not want the pacing is not held hostage by it, and a
 * player who has already read it can jump straight to the live state.
 *
 * The floor is left where it was rather than advanced to the skipped items'
 * future moments: the player has just said "stop making me wait", and holding
 * the next arrival for a second they already declined would be the throttle
 * arguing with them. */
export function paceFlush<T>(q: PaceQueue<T>): { out: T[]; rest: PaceQueue<T> } {
  return { out: q.queue.map(p => p.item), rest: { queue: [], last: q.last } };
}

/** The next clock reading at which something surfaces — what the client sets
 * its timer for. null when nothing is waiting. */
export function paceWake<T>(q: PaceQueue<T>, now: number): number | null {
  for (const p of q.queue) {
    if (p.stop) return null;   // nothing behind a stop is the clock's to let out
    if (p.at > now) return p.at;
  }
  return null;
}

/** How many updates are still being held — what the skip chip counts. A stop
 * holds everything from it on, whatever their clock readings say. */
export function paceHeld<T>(q: PaceQueue<T>, now: number): number {
  const stop = q.queue.findIndex(p => p.stop);
  return q.queue.reduce((n, p, i) => (p.at > now || (stop !== -1 && i >= stop) ? n + 1 : n), 0);
}

/* ── 2026-10-03: THE PLAYBACK — a hidden step, played back a frame at a time ──
 *
 * The owner, of the "Your opponent's deployment" modal: "I've basically
 * started just ignoring it and then looking at their board and what changed …
 * the better idea might just be to 'replay' their board, one action at a
 * time, like a little movie". The server now sends the board after each of
 * their actions (server/view.ts playbackFrames); these two put those boards
 * on this queue, which is already the client's one place for "let the table
 * move at a pace a person can follow".
 *
 * ⚠ THE ONE PLACE THIS BENDS THE RULE ABOVE. `holdable` says an update the
 * player can act on is never held. A playback's LAST message is exactly such
 * an update (the next turn's planning), and it is held behind the frames on
 * purpose: the frames are the whole point, and an update that collapsed the
 * queue would end the playback a frame in. It is bounded (one step per frame)
 * and always skippable (the ⏭ chip, Space) — the modal it replaces held the
 * table for as long as nobody pressed Continue.
 */

/** Queue a playback: whatever was already waiting goes first, at once (it is
 * older than the step that just closed), then `items` at `now` and then each
 * `gaps[i]` after the one before. Not clamped by PACE_MAX_HELD: that bound is
 * about falling behind the server, and a playback is behind it on purpose. */
export function paceSequence<T>(
  q: PaceQueue<T>, items: readonly T[], gaps: readonly number[], now: number,
  /** report #198: the indexes that wait for the player (`playbackStopsOf`) */
  stops: readonly number[] = [],
): PaceQueue<T> {
  const queue: Paced<T>[] = q.queue.map(p => ({ item: p.item, at: now }));
  let at = now;
  items.forEach((item, i) => {
    if (i > 0) at += gaps[i] ?? PACE_MS;
    queue.push({ item, at, ...(stops.includes(i) ? { stop: true as const } : {}) });
  });
  return { queue, last: q.last };
}

/* ── Report #198: THE PLAYBACK STOPS AND WAITS ──
 *
 * The owner (UTVU, 2026-10-06): "The last 'tick' after deployment should
 * actually just wait for the user to press space/enter to confirm they saw
 * the deployment recap. Then proceed to EOT (if effects, wait to confirm
 * again) then draw step and planning." Settled the same round: Skip jumps to
 * the NEXT stop and waits there, not to the live board — Space, Space… always
 * lands on the next turn with nothing missed — and the haste step's playback
 * stops the same way.
 *
 * A stop is a queued item that the clock never lets out (`paceDue` and
 * `paceWake` both halt at it). Everything behind it stays queued behind it —
 * an arrival included (`paceBehind`), so the CR D5.4b exemption above still holds
 * while the player sits on a stop.
 */

/** Which steps of a playback wait for the player: the first end-of-turn frame,
 * when the opponent's own frames come before it (the end of "their
 * deployment"), and the hand-over (the end of whatever played last). A
 * playback of nothing but the hand-over has nothing to confirm. `kinds` is
 * one entry per step; the last is the hand-over's and is not read. */
export function playbackStopsOf(kinds: readonly ('opp' | 'tail' | 'battle' | undefined)[]): number[] {
  const last = kinds.length - 1;
  // spec 27 §16: a table's battle plays through to the live board; the player may be next to act
  if (last < 1 || kinds.includes('battle')) return [];
  const firstTail = kinds.findIndex(k => k === 'tail');
  return [...(firstTail > 0 && kinds[firstTail - 1] === 'opp' ? [firstTail] : []), last];
}

/** Is the queue waiting for the player — a stop at its head? */
export const paceStopped = <T>(q: PaceQueue<T>): boolean => !!q.queue[0]?.stop;

/** Skip, while a playback runs: everything up to the next stop, now, and the
 * stop left waiting. With no stop queued it is `paceFlush`. */
export function paceToStop<T>(q: PaceQueue<T>): { out: T[]; rest: PaceQueue<T> } {
  const stop = q.queue.findIndex(p => p.stop);
  if (stop === -1) return paceFlush(q);
  return { out: q.queue.slice(0, stop).map(p => p.item), rest: { queue: q.queue.slice(stop), last: q.last } };
}

/** The player has confirmed: the stop at the head surfaces NOW and everything
 * behind it keeps its spacing from it, moved by the same amount — so the next
 * part plays at its own pace however long the player sat on the stop. */
export function paceGo<T>(q: PaceQueue<T>, now: number): PaceQueue<T> {
  const head = q.queue[0];
  if (!head?.stop) return q;
  const shift = now - head.at;
  return {
    queue: q.queue.map((p, i) => ({ item: p.item, at: p.at + shift, ...(i > 0 && p.stop ? { stop: true as const } : {}) })),
    last: q.last,
  };
}

/** The pause before a playback hands over: the gap in front of its LAST
 * message (the real update — the next turn's draw, the draft pack — or for a
 * "watch again" the board as it stood). Report #193, the owner: "a slightly
 * longer delay before going right to the next turn and putting the drawn
 * cards/pack on screen. Just to make it easier to follow and process." One
 * beat more than a frame gets; derived, not typed — the one tempo again. The
 * server's clock-hold backstop (server/playback-budget.ts) adds the same. */
export const PLAYBACK_END_MS = 2 * PACE_MS;

/** The gap before each step of a playback, off each step's stack beats
 * (ui/flash.ts flashBatches of its events — passed in, since flash.ts imports
 * this module). A step waits as long as the step before it has beats to tell,
 * one tempo each — a Flame Juggle that sets off a trigger is two beats, and
 * the next frame waiting for one second only would put its Fireballs down in
 * the middle of the end of turn (2026-10-03 rig). A repeat of the play before
 * it, one beat each, goes at the same-source tempo (`samePlay` — the owner's
 * three a second for a run of copies). The LAST step, the hand-over, waits for
 * the frame before it to finish its beats and then PLAYBACK_END_MS on top of
 * the last one, in place of the plain tempo. */
export function playbackGapsOf(beats: readonly (readonly (readonly StackItem[])[])[]): number[] {
  const last = beats.length - 1;
  return beats.map((here, i) => {
    if (i === 0) return 0;
    const prev = beats[i - 1]!;
    if (i === last) return Math.max(0, prev.length - 1) * PACE_MS + PLAYBACK_END_MS;
    if (prev.length === 1 && here.length === 1 && samePlay(prev[0]![0], here[0]![0])) return PACE_SAME_SOURCE_MS;
    return Math.max(1, prev.length) * PACE_MS;
  });
}

/** While a playback is still on the queue, an arrival waits BEHIND it — even
 * one the player could act on (see the ⚠ above). In the next turn's planning
 * the opponent's own moves refresh this seat's view; any one of them would
 * otherwise collapse the queue and cut the playback off after its first frame. */
export function paceBehind<T>(q: PaceQueue<T>, item: T, now: number): PaceQueue<T> {
  const tail = q.queue[q.queue.length - 1];
  return { queue: [...q.queue, { item, at: Math.max(now, tail ? tail.at : now) }], last: q.last };
}

/** Two plays of the same card by the same seat, in a row: a playback steps
 * through those at the same-source tempo (three a second) — the owner's choice
 * for a run of copies, which tell the story once. Abilities are not plays. */
export const samePlay = (a: StackItem | undefined, b: StackItem | undefined): boolean =>
  !!a && !!b && !!a.card && a.card === b.card && a.controller === b.controller
  && a.sourceId === undefined && b.sourceId === undefined
  && a.kind !== 'triggered' && a.kind !== 'activated';
