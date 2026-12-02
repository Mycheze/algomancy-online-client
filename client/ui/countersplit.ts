/* A counter cost paid off the board: a dial on every unit the cost can take
 * counters from, the total in the bar, one Pay.
 *
 * The engine asks a counter cost one unit at a time (CR 702.6b). This client
 * builds the whole split on screen first and answers it with ONE `decide`
 * whose choice is the per-unit counts (engine/src/counter-split.ts), so the
 * number on each unit is what gets paid and nothing leaves until Pay.
 *
 * Pure: every judgement is here and tested (ui/test/1629); main.ts draws it.
 */
import { counterSplitCaps, counterSplitUnits, counterStopOption } from '../engine/src/counter-split.ts';
import type { EntityId } from '../engine/src/types.ts';

export interface SplitDecisionLike {
  id: number;
  prompt: string;
  options: readonly { label: string; value: unknown; warning?: string }[];
}

/** what the player has dialled, and for which question */
export interface SplitDraft { dec: number; counts: Record<number, number> }

export interface CounterSplitView {
  active: boolean;
  units: EntityId[];
  /** the most each unit can give, aligned with `units` */
  caps: number[];
  /** the dialled amount on each unit, aligned with `units`, clamped to its cap */
  counts: number[];
  /** counters taken by this split */
  total: number;
  /** X before this split (a variable cost re-asked mid-way) */
  soFar: number;
  /** a variable cost (X): any total is legal down to `min` */
  variable: boolean;
  /** the least the split may take: a fixed cost's remainder, or 1 when the
   * variable cost cannot stop at nothing (its stop is not on the menu) */
  min: number;
  /** a fixed cost's exact remainder, or null */
  owed: number | null;
  canPay: boolean;
  /** the Pay button's words */
  payLabel: string;
  /** why Pay is off, or the engine's warning on what it would do */
  note: string;
}

const NONE: CounterSplitView = {
  active: false, units: [], caps: [], counts: [], total: 0, soFar: 0,
  variable: false, min: 0, owed: null, canPay: false, payLabel: '', note: '',
};

/** the draft for this question: a new decision starts every dial at 0 */
export function draftFor(dec: SplitDecisionLike | null | undefined, draft: SplitDraft | null): SplitDraft {
  return dec && draft && draft.dec === dec.id ? draft : { dec: dec?.id ?? -1, counts: {} };
}

export function counterSplitView(dec: SplitDecisionLike | null | undefined, draft: SplitDraft | null): CounterSplitView {
  const units = counterSplitUnits(dec);
  if (!dec || !units.length) return NONE;
  const caps = counterSplitCaps(dec);
  const d = draftFor(dec, draft);
  const counts = units.map((u, i) => Math.max(0, Math.min(caps[i]!, Math.floor(d.counts[u] ?? 0))));
  const total = counts.reduce((a, b) => a + b, 0);
  const so = /X = (\d+) so far/.exec(dec.prompt);
  const variable = !!so;
  const soFar = so ? Number(so[1]) : 0;
  const stop = counterStopOption(dec);
  // "(k of n)": a fixed cost's k-th pick of n, so n - k + 1 are still owed
  const of = /\((\d+) of (\d+)\)/.exec(dec.prompt);
  const owed = variable ? null : of ? Number(of[2]) - Number(of[1]) + 1 : null;
  const min = variable ? (stop >= 0 ? 0 : 1) : owed ?? 1;
  const canPay = owed !== null ? total === owed : total >= min;
  const x = soFar + total;
  const payLabel = variable ? `Pay X = ${x}` : owed !== null ? `Pay ${total} of ${owed}` : `Pay ${total}`;
  const warn = variable && x === 0 && stop >= 0 ? dec.options[stop]!.warning ?? '' : '';
  const note = canPay ? warn
    : owed !== null ? `take exactly ${owed}`
    : `take at least ${min}`;
  return { active: true, units, caps, counts, total, soFar, variable, min, owed, canPay, payLabel, note };
}

export type SplitStep = 'add' | 'sub' | 'toggle';

/** one press on a unit's dial: ±1, or the die itself toggles all and none */
export function stepSplit(
  dec: SplitDecisionLike | null | undefined, draft: SplitDraft | null, unit: EntityId, step: SplitStep,
): SplitDraft {
  const v = counterSplitView(dec, draft);
  const d = draftFor(dec, draft);
  const i = v.units.indexOf(unit);
  if (i < 0) return d;
  const cap = v.caps[i]!, now = v.counts[i]!;
  const next = step === 'add' ? Math.min(cap, now + 1)
    : step === 'sub' ? Math.max(0, now - 1)
    : now >= cap ? 0 : cap;
  return { dec: d.dec, counts: { ...d.counts, [unit]: next } };
}

/** the bar's All (every unit's whole stack) and None */
export function fillSplit(dec: SplitDecisionLike | null | undefined, draft: SplitDraft | null, all: boolean): SplitDraft {
  const v = counterSplitView(dec, draft);
  const d = draftFor(dec, draft);
  return { dec: d.dec, counts: Object.fromEntries(v.units.map((u, i) => [u, all ? v.caps[i]! : 0])) };
}

/** the `decide` choice that pays this split, or null when Pay is off */
export function splitChoice(dec: SplitDecisionLike | null | undefined, draft: SplitDraft | null): number[] | null {
  const v = counterSplitView(dec, draft);
  return v.active && v.canPay ? v.counts : null;
}

/** what a unit becomes once its counters come off: +1/+1 each (CR 111.2) */
export function afterRemoval(p: number, t: number, damage: number, n: number): { p: number; t: number; dies: boolean } {
  return { p: p - n, t: t - n, dies: n > 0 && t - n <= damage };
}
