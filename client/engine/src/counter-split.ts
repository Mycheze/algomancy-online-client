/* A counter cost answered in one go: how many +1/+1 counters come off each unit.
 *
 * The engine asks a counter cost one unit at a time and re-asks after each pick
 * (CR 702.6b). A `decide` whose `choice` is an ARRAY on such a decision is the
 * whole split at once: `choice[i]` counters off the i-th unit of
 * `counterSplitUnits(dec)`. apply.ts plays it out as the same single picks, in
 * that order, so a split and the clicks it stands for reach the same state.
 */
import type { EntityId } from './types.ts';

type DecisionLike = { readonly options: readonly { value: unknown }[] };

/** the unit and amount a counter-pick option names, or null */
export function counterPick(v: unknown): { unit: EntityId; n: number } | null {
  if (!v || typeof v !== 'object' || !('counterFrom' in (v as object))) return null;
  const id = (v as { counterFrom: unknown }).counterFrom;
  if (typeof id !== 'number' || !Number.isFinite(id)) return null;
  const raw = (v as { n?: unknown }).n;
  const n = typeof raw === 'number' ? Math.floor(raw) : 1;
  return Number.isFinite(n) && n >= 1 ? { unit: id as EntityId, n } : null;
}

/** is this decision a counter cost's pick (one option per unit and amount)? */
export function isCounterPick(dec: DecisionLike | null | undefined): boolean {
  return !!dec?.options.some(o => counterPick(o.value));
}

/** the units a counter pick offers, in menu order: the order a split names them */
export function counterSplitUnits(dec: DecisionLike | null | undefined): EntityId[] {
  const seen = new Set<EntityId>();
  for (const o of dec?.options ?? []) {
    const p = counterPick(o.value);
    if (p) seen.add(p.unit);
  }
  return [...seen];
}

/** the most each offered unit can give to this pick, in menu order */
export function counterSplitCaps(dec: DecisionLike | null | undefined): number[] {
  const most = new Map<EntityId, number>();
  for (const o of dec?.options ?? []) {
    const p = counterPick(o.value);
    if (p) most.set(p.unit, Math.max(most.get(p.unit) ?? 0, p.n));
  }
  return counterSplitUnits(dec).map(u => most.get(u) ?? 0);
}

/** the option that takes exactly `n` counters off `unit`, or -1 */
export function counterPickOption(dec: DecisionLike, unit: EntityId, n: number): number {
  return dec.options.findIndex(o => { const p = counterPick(o.value); return !!p && p.unit === unit && p.n === n; });
}

/** the variable cost's "that's enough" stop, or -1 */
export function counterStopOption(dec: DecisionLike): number {
  return dec.options.findIndex(o =>
    !!o.value && typeof o.value === 'object' && 'doneCost' in (o.value as object));
}
