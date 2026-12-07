/* DOM-free shaping for the battle panel's columns.
 *
 * Same split the motion and sound layers use (ui/motion.ts, ui/sfx.ts): the
 * decisions live here and are unit-tested, ui/main.ts only paints them. Both
 * functions came out of playtest DEYK, and both are the kind of off-by-a-lane
 * arithmetic that is invisible in a screenshot and obvious in a test.
 */
import type { EntityId } from '../engine/src/types.ts';

/** a formation column: 0-2 units, front row first */
export type Col = readonly EntityId[];

/** the game's own limit — front row and back row, and that is all */
export const MAX_ROWS = 2;

/**
 * Everything the battle panel can be holding while a declaration is being
 * built, and nothing that is not part of it.
 *
 * One shape for all three declarations, because from the player's side they
 * are one interaction: pick a unit up, put it down somewhere. Attacking fills
 * `columns` (my line, left to right). Blocking fills `columns` too — but keyed
 * by the ATTACKER's column, sparse, see `publishCols` — and `send` with the
 * counterattackers going back the other way. `spellTokens` is [69]'s
 * ride-along on the attack side; the block side keeps its riders in `send`,
 * which `splitCounterattack` separates out at declaration time.
 *
 * `ui.columns` in ui/main.ts is a possibly-sparse array, so every reader here
 * has to survive a hole — never assume `columns[i]` is an array.
 */
export interface Build {
  /** my attack line, or my blockers keyed by attacker column (sparse) */
  columns: EntityId[][];
  /** units put in a back slot with nobody in front yet — see `rowsOf` */
  backOnly: EntityId[];
  /** counterattackers sent back, and the spell tokens riding with them */
  send: EntityId[];
  /** [69] spell tokens riding along with the attack being built */
  spellTokens: EntityId[];
  /** the unit picked up and not yet put down */
  carrying: EntityId | null;
  /** [69] whether the ride-along question has been answered for THIS build */
  rideAnswered: boolean;
}

/**
 * Is there any assignment here worth offering to clear?
 *
 * `carrying` deliberately does not count. A carried unit has not been assigned
 * to anything yet, and Esc drops it by its own earlier rule — a build that is
 * nothing but a unit in hand has nothing to reset.
 *
 * This exists because the two prompt bars each hand-rolled the question and
 * each got a different answer: the attack bar asked about `columns` and
 * `spellTokens`, the block bar about `columns` and `send`, and the Esc key
 * about all three. Three readings of "is anything built" is two too many —
 * whichever one is wrong hides the Clear button from a player who has
 * something to clear.
 */
export function hasBuild(b: Build): boolean {
  return b.columns.some(c => !!c && c.length > 0)
    || b.send.length > 0 || b.spellTokens.length > 0;
}

/**
 * The build a "Clear" leaves behind: a completely empty one.
 *
 * BL-19, straight from the owner — *"reset blocks"*. Un-assigning a six-blocker
 * line one column at a time is the whole complaint, and it is the same
 * complaint on an attack formation and on a counterattack send, so all three
 * share this.
 *
 * It is a fresh object every call, and that matters twice over: the caller
 * copies these arrays into `ui`, so two clears must not end up aliasing one
 * array, and the emptied `columns` must be a NEW array rather than the old one
 * truncated — the old one is what `rekeyBuild` may still be holding as
 * `before`.
 *
 * **Emptying is the whole of it.** Do not be tempted to normalise, compact or
 * re-index on the way through: `columns` is sparse ON PURPOSE and the index is
 * the meaning (`publishCols`), so a clear that "tidies up" is a clear that
 * teaches the next assignment to lie. `[]` has no indices to get wrong, which
 * is exactly why a reset is the safe operation on this array and a compaction
 * is not.
 *
 * Purely local, and it has to stay that way — nothing here declares, sends or
 * commits anything. The one thing the caller still owes is a re-publish:
 * `publishCols` of a cleared build is `[]`, and until that empty payload goes
 * out the opponent's live preview keeps showing a formation that no longer
 * exists.
 */
export function clearBuild(): Build {
  return { columns: [], backOnly: [], send: [], spellTokens: [], carrying: null, rideAnswered: false };
}

/**
 * The columns to publish to the opponent while you build a formation.
 *
 * THE INDEX IS THE MEANING. While blocking, `columns[ci]` is the blockers you
 * have assigned to the ATTACKER's column ci, so the array is sparse by design:
 * blocking columns 2, 6 and 8 of an eight-wide attack leaves five holes.
 * Compacting them out — which the client used to do — slides every block left,
 * and the attacker watches three blockers pile onto the wrong three columns.
 * It corrected itself the instant blocks were declared, because a declaration
 * is a map keyed by column index, which is exactly what the live preview was
 * throwing away.
 *
 * Holes are preserved as empty columns; only the trailing ones are dropped,
 * since nothing is left of them to misplace.
 */
export function publishCols(columns: readonly (Col | undefined)[]): EntityId[][] {
  const out = Array.from(columns, c => [...(c ?? [])]);
  while (out.length && !out[out.length - 1]!.length) out.pop();
  return out;
}

/**
 * How many rows one half of the battle line must reserve.
 *
 * Every column's front row sits on one shared line, so the halves are a fixed
 * height across the whole battle — but that height is the DEEPEST column in
 * play, not a hardcoded two. A battle of one-unit columns stops reserving a
 * second row nobody is standing in, which is most of them: "the fact that, at
 * every point during attacks, you can see the whole column, including the back
 * row (which might be totally empty) takes up space."
 *
 * `building` is the exception the same report asks for — "all the needed slots
 * in the formation should be shown when there's a choice to be made". While
 * the slots are yours to click, all of them are drawn.
 */
export function halfRows(cols: readonly (Col | undefined)[], building = false): number {
  if (building) return MAX_ROWS;
  // clamped: the engine already refuses a third unit in a column, and a
  // layout that trusts state it did not validate is a layout that can be
  // blown open by one bad column
  return Math.min(MAX_ROWS, cols.reduce((m, c) => Math.max(m, c?.length ?? 0), 0));
}

/**
 * The two rows of a column being built, as the player sees them: `[front,
 * back]`, either of them possibly empty.
 *
 * The owner, 2026-09-25: *"When you're building a formation, let players put
 * things into the back column, even if there isn't a front unit yet … as soon
 * as you hit "done", anything that's in the back without a front unit will
 * collapse inwards properly."* So a build can hold a unit in a back slot with
 * nobody in front of it, and the engine never can.
 *
 * The column itself stays in the engine's shape — front first, no gaps — so
 * everything that reads a build (the declaration, `publishCols`, `rekeyBuild`,
 * `blockPlan`) sees the COLLAPSED column and needs no change: Done sends
 * exactly what the engine would collapse it to. `backOnly` names the units the
 * player put in a back slot with no one in front, and only the builder reads
 * it. It means something only for a column holding exactly that one unit.
 */
export function rowsOf(col: Col | undefined, backOnly: readonly EntityId[]): [EntityId | undefined, EntityId | undefined] {
  const c = col ?? [];
  if (c.length === 1 && backOnly.includes(c[0]!)) return [undefined, c[0]];
  return [c[0], c[1]];
}

/**
 * The row a unit goes to when it is sent to a column by NUMBER (owner,
 * 2026-09-27: "Click a unit then a number key to quick add that unit to that
 * number column (default to adding it as forward as possible, so front first,
 * then back)"): the front row if nobody stands there, else the back row if
 * nobody stands there, else null — the column is full.
 */
export function forwardRow(col: Col | undefined, backOnly: readonly EntityId[]): 0 | 1 | null {
  const [front, back] = rowsOf(col, backOnly);
  return front === undefined ? 0 : back === undefined ? 1 : null;
}

/** a build column after a drop, and the back-only list that goes with it */
export interface Dropped {
  col: EntityId[];
  backOnly: EntityId[];
}

/**
 * Drop the unit you are carrying into row `row` of one column.
 *
 * Playtest BRDM (2026-08-20): *"Sometimes the system wants you to block in a
 * specific order. I was forced to do creature B as a blocker before creature A
 * despite it being pointless."* The column offered ONE open slot at a time and
 * the drop was an append, so the order you clicked units in was the order they
 * ended up standing in.
 *
 * So the row you click is the row you get — including the BACK row of a
 * column with no front yet (2026-09-25, see `rowsOf`). Dropping into an
 * occupied row moves the unit standing there to the other row rather than
 * refusing: into the front of `[A]` gives `[you, A]`, into the back of a
 * back-only `[A]` brings A forward and puts you behind it.
 *
 * A full column takes no more: `MAX_ROWS` is the game's own limit and the
 * engine refuses a third unit, so the client must not build one either. The
 * caller drops what it was carrying either way — a click on a full column is
 * an answered click, not a swallowed one.
 */
export function dropIntoRow(col: Col | undefined, row: number, id: EntityId,
  backOnly: readonly EntityId[] = []): Dropped {
  const c = col ?? [];
  let [front, back] = rowsOf(c, backOnly);
  const others = backOnly.filter(x => !c.includes(x));
  if (front !== undefined && back !== undefined) return { col: [...c], backOnly: [...backOnly] };
  if (row >= 1) {
    if (back !== undefined) front = back;          // the sitting unit comes forward
    back = id;
  } else {
    if (front !== undefined) back = front;         // the sitting unit goes back
    front = id;
  }
  const out = [front, back].filter((x): x is EntityId => x !== undefined);
  return { col: out, backOnly: front === undefined ? [...others, back!] : others };
}

/**
 * Take `id` back out of the build. Nothing collapses while the formation is
 * being built: the unit behind it stays in the back row (it becomes back-only)
 * until Done. Columns keep their places, emptied ones included — dropping
 * those is the caller's decision, because a block build is keyed by index.
 */
export function takeOutOfBuild(columns: readonly (Col | undefined)[], id: EntityId,
  backOnly: readonly EntityId[]): { columns: EntityId[][]; backOnly: EntityId[] } {
  const next = backOnly.filter(x => x !== id);
  const out = Array.from(columns, c => {
    const col = c ?? [];
    if (col.length === 2 && col[0] === id) next.push(col[1]!);
    return col.filter(x => x !== id);
  });
  return { columns: out, backOnly: next };
}

/**
 * Move a unit already in the build to row `row` of column `ci` in one step —
 * a drag from one slot to another (ui/drag.ts). It is the click pair a player
 * would otherwise make, take it out (`takeOutOfBuild`) and drop it in
 * (`dropIntoRow`), with one difference the pair cannot have: the emptied
 * column is dropped only AFTER the drop, so `ci` still means the column the
 * player let go over. (Take-out-then-compact first would slide every column
 * past the emptied one left by one, and the unit would land a column early.)
 * `compact` is the declare step's rule (an attack has no empty columns); a
 * block build keeps its holes, because there the index is the meaning.
 *
 * Null when the target column is full without the unit — the move is refused
 * and the build stays as it was, rather than the unit being dropped out.
 */
export function moveInBuild(columns: readonly (Col | undefined)[], backOnly: readonly EntityId[],
  id: EntityId, ci: number, row: number, compact: boolean): { columns: EntityId[][]; backOnly: EntityId[] } | null {
  const out = takeOutOfBuild(columns, id, backOnly);
  const [front, back] = rowsOf(out.columns[ci], out.backOnly);
  if (front !== undefined && back !== undefined) return null;
  const dropped = dropIntoRow(out.columns[ci], row, id, out.backOnly);
  const cols: EntityId[][] = Array.from({ length: Math.max(out.columns.length, ci + 1) }, (_, i) => out.columns[i] ?? []);
  cols[ci] = dropped.col;
  return { columns: compact ? cols.filter(c => c.length > 0) : cols, backOnly: dropped.backOnly };
}

/**
 * Trade the places of two units already in the build — a drag of one onto the
 * other. Each takes the other's column and row, back-only state included, so
 * no column changes size: a full column swaps as readily as a half-empty one,
 * and a block build's indices (the attackers they answer) stay where they are.
 */
export function swapInBuild(columns: readonly (Col | undefined)[], backOnly: readonly EntityId[],
  a: EntityId, b: EntityId): { columns: EntityId[][]; backOnly: EntityId[] } {
  const other = (x: EntityId): EntityId => x === a ? b : x === b ? a : x;
  return {
    columns: Array.from(columns, c => (c ?? []).map(other)),
    backOnly: backOnly.map(other),
  };
}

/**
 * The back-only list with every stale name dropped: a unit counts only while
 * it stands alone in a column. Run after anything that rebuilds `columns`
 * without going through the two functions above (a refused block plan, a
 * re-key), so a unit that has since gained a front cannot drift back.
 */
export function pruneBackOnly(columns: readonly (Col | undefined)[], backOnly: readonly EntityId[]): EntityId[] {
  return backOnly.filter(id => columns.some(c => !!c && c.length === 1 && c[0] === id));
}

/** what a re-key did to an in-progress block preview */
export interface Rekeyed {
  /** the preview, re-keyed onto the attacking line as it stands NOW */
  columns: EntityId[][];
  /** blockers whose attacking column left the line — unplaced again, and the
   * one thing the player has to be told about */
  dropped: EntityId[];
  /** true when any key moved or any blocker came loose — nothing to repaint
   * or republish otherwise */
  changed: boolean;
}

/**
 * Carry an in-progress block preview across a CR 602.5 collapse or a
 * left-insert (CR 603.5a).
 *
 * THE INDEX IS THE MEANING (see `publishCols`) — and the close-up rule (CR 602.5) makes that a hazard
 * rather than a convention, because the attacking line's indices are still
 * MOVING during the `blocks` step. When the last unit in a column dies the
 * columns beside it close in ("HOLD THE LINE": *only* before blocks are
 * declared, which is exactly this window), and every key at or right of the
 * hole shifts left by one. A left-insert (CR 603.5a) shifts them the other way. The
 * defender is mid-click through both.
 *
 * **The keys are re-keyed by WHO IS STANDING IN THE COLUMN, never by index
 * arithmetic off a length delta.** Two reasons, and the second is the one that
 * decided it:
 *
 * - A length delta is not a reliable signal. One action can collapse a column
 *   AND place a unit at the right-hand end (CR 602.6 resolves placements on the
 *   same death that empties a column), so the line can shift a full lane with
 *   `columns.length` unchanged between two paints. And the converse: a
 *   plain right-hand append changes the length while shifting NOTHING, so a
 *   length trigger would throw the player's work away for free.
 * - The player never chose "column 3". They chose *that Whale*. Following the
 *   attacker preserves what they actually meant, so a remap cannot silently
 *   move a blocker somewhere they did not point at — the failure mode that
 *   makes remapping-by-index worse than losing the work.
 *
 * The one case with no honest answer is a column that is **gone** — every
 * attacker in it died, so there is nothing left for those blockers to answer.
 * Their work cannot be preserved without inventing a choice, so they are
 * handed back unplaced and reported in `dropped`; the caller says so out loud.
 * That is the only part that is a re-seed, and it is the smallest part that
 * can be.
 *
 * Resync-proof by construction: entity ids survive the JSON the server pushes,
 * and `building` state does not — so a rule written in ids keeps working
 * across exactly the reload that a rule written in indices cannot see.
 *
 * @param before the attacking line as it stood when `build` was last keyed
 * @param after  the attacking line now
 * @param build  my in-progress blockers, keyed to `before`
 */
export function rekeyBuild(
  before: readonly (Col | undefined)[],
  after: readonly (Col | undefined)[],
  build: readonly (Col | undefined)[],
): Rekeyed {
  // where every attacker stands NOW. First column wins: a unit is in exactly
  // one column, and a malformed line must not be able to steer the re-key.
  const at = new Map<EntityId, number>();
  after.forEach((col, ci) => (col ?? []).forEach(id => { if (!at.has(id)) at.set(id, ci); }));
  const columns: EntityId[][] = [];
  const dropped: EntityId[] = [];
  const taken = new Set<number>();
  let changed = false;
  build.forEach((col, ci) => {
    if (!col || !col.length) return;
    const was = before[ci] ?? [];
    let to = -1;
    for (const id of was) {
      const j = at.get(id);
      if (j !== undefined) { to = j; break; }
    }
    // A column with nobody in it cannot be identified — but it also cannot
    // exist here, since an emptied column collapses in this very window. Left
    // where it is rather than dropped, so the unreachable case fails quiet.
    if (to === -1 && !was.length && ci < after.length) to = ci;
    // CR 606.4: a side-block (built past the attack's end) has no attacker to
    // follow; it keeps its distance from the right end of the line
    if (to === -1 && ci >= before.length) to = after.length + (ci - before.length);
    // two old columns landing on one new one is likewise impossible (a unit
    // stands in one column); if it happens the second loses rather than
    // overwriting the first
    if (to === -1 || taken.has(to)) { dropped.push(...col); changed = true; return; }
    taken.add(to);
    if (to !== ci) changed = true;
    columns[to] = [...col];
  });
  // holes are lanes, not absences — publishCols says why
  for (let i = 0; i < columns.length; i++) columns[i] ??= [];
  return { columns, dropped, changed };
}

/* CR 606.4a — LEFT SIDE-BLOCKS IN THE BUILD.
 *
 * A block build is keyed by the attacker's column, and a side-block to the
 * LEFT of the attack has a negative key: `-1` just left of column 1, `-2`
 * left of that (engine `declareBlocks`). An array cannot hold a negative
 * index, so the build keeps its left side-blocks at its FRONT — `left` of
 * them, outermost first — and key `k` lives at index `k + left`. Everything
 * that only asks "is this unit in the build" (take out, move, the ring, the
 * region panel) reads the array exactly as before; only the readers that turn
 * an index into a key go through these. Outside the block step `left` is 0
 * and every one of these is the identity.
 */

/** where key `ci` lives in the build, opening left columns as far out as it
 * needs. Opening never moves a unit's KEY: the new columns go in front and
 * `left` grows by the same amount. */
export function openLeft(columns: readonly (Col | undefined)[], left: number, ci: number):
  { columns: EntityId[][]; left: number; index: number } {
  const more = Math.max(0, -(ci + left));
  const out: EntityId[][] = Array.from({ length: more }, () => []);
  // holes stay holes — publishCols and planOfBuild read one as an empty lane
  columns.forEach((c, i) => { if (c) out[more + i] = [...c]; });
  out.length = more + columns.length;
  return { columns: out, left: left + more, index: ci + left + more };
}

/** the declaration a build stands for: every non-empty column, keyed by the
 * attacker's column — left side-blocks negative */
export function planOfBuild(columns: readonly (Col | undefined)[], left: number): Record<number, EntityId[]> {
  const blocks: Record<number, EntityId[]> = {};
  columns.forEach((col, i) => { if (col && col.length) blocks[i - left] = [...col]; });
  return blocks;
}

/** `planOfBuild`'s inverse — the build for a declaration (a refused one's
 * kept part, ledger #77). Holes are empty lanes. */
export function buildOfPlan(blocks: Record<number, readonly EntityId[]>): { columns: EntityId[][]; left: number } {
  const keys = Object.keys(blocks).map(Number);
  if (!keys.length) return { columns: [], left: 0 };
  const left = Math.max(0, -Math.min(...keys));
  const columns: EntityId[][] = Array.from({ length: Math.max(...keys) + left + 1 }, () => []);
  for (const k of keys) columns[k + left] = [...(blocks[k] ?? [])];
  return { columns, left };
}

/** how far out to the left the build reaches: the distance of the outermost
 * left side-block that holds a unit (0 = none) */
export function leftReach(columns: readonly (Col | undefined)[], left: number): number {
  for (let i = 0; i < left; i++) if (columns[i]?.length) return left - i;
  return 0;
}

/** the left side-blocks as their own list, nearest the attack first — `[0]`
 * is key -1 — with the empty outer ones dropped: what the opponent is sent
 * (`publishCols` shape, so its holes are lanes too) */
export function leftCols(columns: readonly (Col | undefined)[], left: number): EntityId[][] {
  return publishCols(Array.from({ length: left }, (_, j) => columns[left - 1 - j]));
}
