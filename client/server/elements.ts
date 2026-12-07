/* How a ready-up room's elements are decided, for two to four players (spec
 * 27 §10: three elements for two or three players, four for four).
 *
 * Pure, like trio.ts: choices, a history and a seeded RNG in, the elements
 * out. The host picks the method; every player's part of it is a choice made
 * in the room before they ready up.
 */
import type { Element } from '../engine/src/types.ts';
import { ALL_ELEMENTS } from '../engine/src/apply.ts';
import { rngShuffle } from '../engine/src/rng.ts';
import { inOrder, setElements, type TrioHistoryRow } from './trio.ts';
import type { CardSet } from '../shared/protocol.ts';

export type ElementMethod = 'pick' | 'rank' | 'host' | 'random' | 'new';
export const ELEMENT_METHODS: readonly ElementMethod[] = ['pick', 'rank', 'host', 'random', 'new'];
/** a ranked vote names this many, most wanted first; the rest share last place */
export const TOP_N = 3;
/** "Something new" looks back over this many of the table's games */
export const NEW_WINDOW = 30;

/** one player's part: one element ('pick') or their top three in order ('rank') */
export interface ElementChoice { pick?: Element; top?: Element[] }

export const isElement = (v: unknown): v is Element => ALL_ELEMENTS.includes(v as Element);
export const elementCount = (players: number): number => (players >= 4 ? 4 : 3);
export const isMethod = (v: unknown): v is ElementMethod => ELEMENT_METHODS.includes(v as ElementMethod);

/** a choice off the wire, cleaned: unknown and repeated elements dropped */
export function cleanChoice(raw: unknown): ElementChoice {
  const r = raw && typeof raw === 'object' ? raw as { pick?: unknown; top?: unknown } : {};
  const top = Array.isArray(r.top) ? [...new Set(r.top.filter(isElement))].slice(0, TOP_N) : undefined;
  return { ...(isElement(r.pick) ? { pick: r.pick } : {}), ...(top ? { top } : {}) };
}

/** has this player done their part of `method` */
export function choiceDone(method: ElementMethod, c: ElementChoice): boolean {
  if (method === 'pick') return !!c.pick;
  if (method === 'rank') return (c.top?.length ?? 0) === TOP_N;
  return true;
}

export interface ResolveElements {
  method: ElementMethod;
  /** the players' choices, in seat order */
  choices: ElementChoice[];
  /** method 'host': the host's elements */
  hostEls: Element[];
  /** the table's recent draft games, any order, for 'new' */
  history: readonly TrioHistoryRow[];
  count: number;
  rng: number;
  /** the sets the elements come from (absent: all) */
  cardSet?: CardSet;
}

/** draw `n` of `pool` at random */
function draw(pool: readonly Element[], n: number, rng: number): [Element[], number] {
  const [shuffled, next] = rngShuffle(pool, rng);
  return [shuffled.slice(0, n), next];
}

/** the `count` best of a score (higher wins), ties broken at random */
function best(pool: readonly Element[], score: (e: Element) => number, count: number, rng: number): Element[] {
  const [shuffled] = rngShuffle(pool, rng);
  return shuffled.sort((a, b) => score(b) - score(a)).slice(0, count);
}

export function resolveElements(input: ResolveElements): Element[] {
  const { method, choices, count, rng } = input;
  const pool = setElements(input.cardSet, count);
  const ok = (v: unknown): v is Element => isElement(v) && pool.includes(v);
  if (method === 'host' && input.hostEls.length === count && input.hostEls.every(ok)) return inOrder(input.hostEls);
  if (method === 'pick') {
    const picked = [...new Set(choices.map(c => c.pick).filter(ok))].slice(0, count);
    const [drawn] = draw(pool.filter(e => !picked.includes(e)), count - picked.length, rng);
    return inOrder([...picked, ...drawn]);
  }
  if (method === 'rank') {
    // a Borda count over the top three: first 3, second 2, third 1, the other four 0
    const points = new Map<Element, number>();
    for (const c of choices) (c.top ?? []).forEach((e, i) => points.set(e, (points.get(e) ?? 0) + TOP_N - i));
    return inOrder(best(pool, e => points.get(e) ?? 0, count, rng));
  }
  if (method === 'new') {
    // the elements this table has played least lately
    const recent = [...input.history].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, NEW_WINDOW);
    const plays = new Map<Element, number>();
    for (const row of recent) for (const e of row.els) if (isElement(e)) plays.set(e, (plays.get(e) ?? 0) + 1);
    return inOrder(best(pool, e => -(plays.get(e) ?? 0), count, rng));
  }
  return inOrder(draw(pool, count, rng)[0]);
}
