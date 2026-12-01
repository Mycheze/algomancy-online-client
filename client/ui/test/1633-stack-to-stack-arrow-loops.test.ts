/* CT-583 / #450 — "When an effect on the stack is targeting another effect on
 * the stack, the arrow that gets drawn is impossible to actually see since it's
 * covered by other effects … loop around/off the card so that it's more visible."
 *
 * The stack window is a row of overlapping cards, so a centre-to-centre line
 * between two of its items is a short stroke across their art. An arrow whose
 * two ends are both in the window loops over the window's top edge instead and
 * comes straight down into the part of the target its neighbour leaves showing.
 *
 * The boxes below are the stack window's shape at the usual card width (--cw
 * 56px: cards 58.8 x 82, advancing 30.8px each, the top card raised 8px).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowGeometry, loopGeometry, stackSliver, setBaseArrows, clearArrows, LOOP_RISE } from '../anim.ts';
import type { ArrowBox, ArrowGeometry } from '../anim.ts';

const W = 58.8, H = 82, STEP = 30.8;
const WIN: ArrowBox = { left: 600, top: 400, width: 24 + W + 2 * STEP, height: 16 + H + 40 };
const card = (i: number, top = false): ArrowBox =>
  ({ left: WIN.left + 12 + i * STEP, top: WIN.top + 16 - (top ? 8 : 0), width: W, height: H });
const ROW = [card(0), card(1), card(2, true)];

/** points along the drawn curve (the tail to the head's tip) */
function samples(g: ArrowGeometry): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, s = 1 - t;
    if (g.c2x === undefined) {
      out.push([s * s * g.x1 + 2 * s * t * g.cx + t * t * g.tx, s * s * g.y1 + 2 * s * t * g.cy + t * t * g.ty]);
    } else {
      out.push([
        s ** 3 * g.x1 + 3 * s * s * t * g.cx + 3 * s * t * t * g.c2x + t ** 3 * g.tx,
        s ** 3 * g.y1 + 3 * s * s * t * g.cy + 3 * s * t * t * g.c2y! + t ** 3 * g.ty,
      ]);
    }
  }
  return out;
}
const inside = (p: [number, number], b: ArrowBox): boolean =>
  p[0] >= b.left && p[0] <= b.left + b.width && p[1] >= b.top && p[1] <= b.top + b.height;

test('CT-583: a straight arrow between two stack items never leaves the window (the report)', () => {
  const g = arrowGeometry(ROW[2]!, stackSliver(ROW[1]!, ROW[2]!.left))!;
  assert.ok(g, 'the two are far enough apart to get an arrow at all');
  assert.ok(samples(g).every(p => inside(p, WIN)), 'every point of it is over the stacked cards');
});

test('CT-583: a stack-to-stack arrow loops above the window and drops onto the target #450', () => {
  const from = stackSliver(ROW[2]!), to = stackSliver(ROW[0]!, ROW[1]!.left);
  const g = loopGeometry(from, to, WIN.top);
  const pts = samples(g);
  const peak = Math.min(...pts.map(p => p[1]));
  assert.ok(Math.abs(peak - (WIN.top - LOOP_RISE)) < 1, `it peaks LOOP_RISE over the window's top edge (${peak})`);
  assert.ok(pts.some(p => !inside(p, WIN)), 'the loop leaves the window');
  assert.deepEqual([g.ux, g.uy], [0, 1], 'the head comes straight down');
  assert.ok(g.ty < to.top + to.height / 2 && g.ty > to.top, 'and stops on the target, short of its centre');
  assert.ok(g.ly < WIN.top, 'a label sits on the loop, over the window');
});

test('CT-583: the head lands on the part of a buried item its neighbour leaves showing', () => {
  const s = stackSliver(ROW[0]!, ROW[1]!.left);
  assert.ok(Math.abs(s.width - STEP) < 1e-6,'a buried card shows its left edge up to the next card');
  assert.ok(s.left + s.width / 2 < ROW[1]!.left, 'its centre is clear of the neighbour');
  assert.deepEqual(stackSliver(ROW[2]!), ROW[2], 'the top card shows whole');
});

test('CT-583: a window at the top of the screen keeps its loop on screen', () => {
  const g = loopGeometry(card(2), card(0), 10);
  assert.ok(Math.min(...samples(g).map(p => p[1])) >= 5, 'the loop does not run off the top');
});

/* ── the paint: which arrows take the loop ──────────────────────────────── */

class Fake {
  attrs = new Map<string, string>();
  kids: Fake[] = [];
  parent: Fake | null = null;
  nextElementSibling: Fake | null = null;
  cls: string[];
  box: ArrowBox;
  constructor(cls: string[] = [], box: ArrowBox = { left: 0, top: 0, width: 0, height: 0 }) {
    this.cls = cls; this.box = box;
  }
  classList = {
    contains: (c: string) => this.cls.includes(c),
    toggle: () => {}, remove: () => {}, add: () => {},
  };
  getBoundingClientRect() { const b = this.box; return { ...b, right: b.left + b.width, bottom: b.top + b.height }; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  appendChild(k: Fake) { this.kids.push(k); k.parent = this; return k; }
  replaceChildren() { this.kids = []; }
  get childElementCount() { return this.kids.length; }
  closest(sel: string): Fake | null {
    for (let e: Fake | null = this; e; e = e.parent) if (e.cls.includes(sel.replace(/^\./, ''))) return e;
    return null;
  }
  contains(o: Fake): boolean { for (let e: Fake | null = o; e; e = e.parent) if (e === this) return true; return false; }
}

const win = new Fake(['stackboard'], WIN);
const items = ROW.map(b => win.appendChild(new Fake(['stackcard'], b)));
items.forEach((e, i) => { e.nextElementSibling = items[i + 1] ?? null; });
const unit = new Fake(['card'], { left: 100, top: 300, width: W, height: H });
const bySel = new Map<string, Fake>([['#s0', items[0]!], ['#s1', items[1]!], ['#s2', items[2]!], ['#u', unit]]);
let svg: Fake | null = null;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  innerWidth: 1600, innerHeight: 900,
  localStorage: { getItem: () => null, setItem: () => {} },
  addEventListener: () => {},
  requestAnimationFrame: () => 0,
  NodeFilter: { SHOW_TEXT: 4 },
  document: {
    body: { appendChild: (e: Fake) => { svg = e; return e; } },
    createElementNS: () => new Fake(),
    querySelector: (s: string) => bySel.get(s) ?? null,
    createTreeWalker: () => ({ nextNode: () => null }),
  },
});
const pathOf = (): string => svg!.kids[0]!.kids[0]!.attrs.get('d')!;

test('CT-583: the paint loops an arrow from one stack item to another #450', () => {
  setBaseArrows([{ from: ['#s2'], to: ['#s0'], cls: 'tgt' }]);
  const d = pathOf();
  assert.match(d, / C /, `drawn as the loop: ${d}`);
  const ys = d.split(/[ MC]+/).filter(Boolean).map(Number).filter((_, i) => i % 2 === 1);
  assert.ok(Math.min(...ys) < WIN.top, 'its control points sit above the window');
  clearArrows();
});

test('CT-583: an arrow from a unit into the stack keeps its plain bow', () => {
  setBaseArrows([{ from: ['#u'], to: ['#s1'], cls: 'src' }]);
  assert.match(pathOf(), / Q /, 'one end off the stack is an ordinary arrow');
  clearArrows();
});
