/* The DOM half of the visual-clarification system: FLIP, card flights, and
 * targeting arrows. ui/motion.ts decides WHAT moved; nothing here knows a
 * thing about Algomancy.
 *
 * Two overlays live outside #app so render()'s innerHTML wipe cannot touch
 * them: a ghost layer (flying card scans) and an SVG arrow layer. Both are
 * pointer-events:none and purely decorative — the real DOM is already final
 * and clickable the instant render() returns, so an animation can never eat
 * an input or delay an action. That is the whole contract: motion explains
 * what the engine already did, it never gates it.
 *
 * Usage per render:
 *   const frame = captureFrame();      // BEFORE innerHTML
 *   ...re-render...
 *   playMotion(frame, diffCensus(before, after));
 */

/** every [data-anim] key and [data-animzone] anchor on screen, with its box */
export type Frame = Map<string, DOMRect>;

interface Deps { art(name: string): string }
let deps: Deps = { art: () => '' };
export function initAnim(d: Deps): void { deps = d; }

// ── the preference ────────────────────────────────────────────────────
const PREF = 'algoMotion';
const reduced = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** on by default, off by default for prefers-reduced-motion, always overridable */
/**
 * BL-38 — motion turned off FOR THE DURATION OF SOMETHING, without touching
 * what the viewer chose.
 *
 * A replay auto-advancing at ten actions a second is running the flights
 * (240–460 ms) five deep, which reads as noise rather than movement, so the
 * transport turns motion off while it plays. It must not do that by calling
 * `setMotionOn(false)`: that writes the PREFERENCE, and a viewer who navigates
 * away mid-playback instead of closing the bar would find their own setting
 * silently changed, permanently, by having watched a replay. Runtime state,
 * not storage.
 *
 * Deliberately only over `motionOn`. `clarityOn` — the arrows and the
 * unrespondable-effect beat — is information rather than decoration, and the
 * same rule that keeps prefers-reduced-motion off it keeps this off it.
 */
let suppressed = false;
export function suppressMotion(on: boolean): void { suppressed = on; }

export function motionOn(): boolean {
  if (suppressed) return false;
  const raw = localStorage.getItem(PREF);
  if (raw === '1') return true;
  if (raw === '0') return false;
  return !reduced();
}
export function setMotionOn(on: boolean): void { localStorage.setItem(PREF, on ? '1' : '0'); }
/** The CLARITY half of the feature — targeting arrows, which are static, and
 * the beat an unrespondable effect gets on the visual stack (ui/flash.ts),
 * which is information rather than decoration. prefers-reduced-motion has no
 * business turning either off; only an explicit "motion: off" hides them. (The
 * beat's own arrival animation IS dropped by the media query in style.css.) */
export function clarityOn(): boolean { return localStorage.getItem(PREF) !== '0'; }
const arrowsOn = clarityOn;

// ── tuning ────────────────────────────────────────────────────────────
const FLIP_MS = 200;
const FLY_MIN = 240, FLY_MAX = 460;
const STAGGER_MS = 45, STAGGER_MAX = 220;
/** a resolution chain can move a dozen cards at once; past this it stops
 * reading as "that card went there" and starts reading as confetti */
const MAX_FLIGHTS = 12;
const EASE = 'cubic-bezier(.35,.05,.2,1)';

// ── the overlay layers ────────────────────────────────────────────────
let ghostLayer: HTMLDivElement | null = null;
function ghosts(): HTMLDivElement {
  if (!ghostLayer) {
    ghostLayer = document.createElement('div');
    ghostLayer.className = 'animlayer';
    document.body.appendChild(ghostLayer);
  }
  return ghostLayer;
}

// ── measuring ─────────────────────────────────────────────────────────
/**
 * A MOD ON THE TABLE is a whole card tucked under its host, of which only the
 * strip at the foot shows (main.ts fieldMods). Its box for a flight is that
 * whole card — the strip's width, a scan tall, its foot on the strip's foot —
 * so a mod played onto a unit lands as a card sliding in under it, not as a
 * scan squeezed into a 15px band; and one taken off slides out from under.
 * The landing fades (`fly`), because the ghost is drawn OVER the host.
 */
const tucked = new WeakSet<DOMRect>();
function tuckedRect(el: HTMLElement): DOMRect {
  const r = el.getBoundingClientRect();
  const h = r.width * 25 / 18;            // the scans are 720x1000
  const t = new DOMRect(r.left, r.bottom - h, r.width, h);
  tucked.add(t);
  return t;
}

/** Snapshot every animatable box. Anchors are keyed '@<name>' so a slot key
 * and its zone anchor can share one lookup table. */
export function captureFrame(): Frame {
  const f: Frame = new Map();
  if (!motionOn()) return f;
  for (const el of document.querySelectorAll<HTMLElement>('[data-anim]')) {
    const k = el.dataset['anim']!;
    // a result held off the board is not on screen yet, whatever its box says:
    // measuring it would make its arrival look like a card already standing
    // there, and `fly` would never hide it for the landing
    if (deferred.has(k)) continue;
    if (!f.has(k)) f.set(k, el.closest('.fieldmods') ? tuckedRect(el) : el.getBoundingClientRect());
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-animzone]')) {
    const k = '@' + el.dataset['animzone']!;
    if (!f.has(k)) f.set(k, el.getBoundingClientRect());
  }
  return f;
}

const elFor = (key: string): HTMLElement | null =>
  key.startsWith('@')
    ? document.querySelector<HTMLElement>(`[data-animzone="${CSS.escape(key.slice(1))}"]`)
    : document.querySelector<HTMLElement>(`[data-anim="${CSS.escape(key)}"]`);

const centre = (r: DOMRect): [number, number] => [r.left + r.width / 2, r.top + r.height / 2];
/** laid out at all (a card with no art yet measures zero-height) */
const real = (r: DOMRect): boolean => r.width > 0 && r.height > 0;
const onScreen = (r: DOMRect): boolean => real(r) && r.bottom > -200 && r.top < innerHeight + 200;
/** The table is taller than the window, so one end of a flight is often
 * scrolled away. Rather than drop the animation — the far seat's hand is
 * exactly where the surprises come from — pin that end to the nearest edge, so
 * the card visibly flies IN from (or OUT towards) where it really is. */
const EDGE = 48;
const clampPt = (p: [number, number]): [number, number] => [
  Math.min(Math.max(p[0], EDGE), Math.max(EDGE, innerWidth - EDGE)),
  Math.min(Math.max(p[1], EDGE), Math.max(EDGE, innerHeight - EDGE)),
];

// ── the motion shape ui/motion.ts hands us ────────────────────────────
interface Move {
  card: string; from: string | null; fromAnchor: string | null;
  to: string | null; toAnchor: string | null; kind: 'move' | 'enter' | 'leave';
}
interface Pulse { key: string; anchor: string; kind: 'hurt' | 'buff' }
interface Motion { moves: Move[]; pulses: Pulse[] }

/** rect for a slot key, falling back to its zone anchor when the card itself
 * has no element (the bin mini only shows three; a mod is a badge) */
function rectOf(f: Frame, key: string | null, anchor: string | null): { r: DOMRect; exact: boolean } | null {
  if (key) { const r = f.get(key); if (r && real(r)) return { r, exact: true }; }
  if (anchor) { const r = f.get(anchor); if (r && real(r)) return { r, exact: false }; }
  return null;
}

/** longest first: a card crossing the whole table is the one worth watching */
const flightRank = (m: Move): number => (m.kind === 'move' ? 0 : m.kind === 'leave' ? 1 : 2);

/**
 * CT-82(d)/CR D6.7b — CR D6.7's rule, one layer down.
 *
 * The first fix for CR D6.7 was in `queueFlashes`: **a batch that is simultaneous in the rules must
 * look simultaneous, and a sequence must look sequential.** It fixed the beat
 * queue and nothing else, and a SECOND serialiser was still live here and
 * named nowhere: every flight of a render was stamped `i * STAGGER_MS` where
 * `i` is its INDEX IN THE ARRAY. That index carries no information at all —
 * the list has already been re-sorted by `flightRank`, so the order that sets
 * the delays is "moves before leaves before enters", not anything that
 * happened in the game. Four units dying at once and four triggers landing on
 * the stack in one update were drawn 45ms apart, one at a time, for the same
 * reason report #105 complained about the beats.
 *
 * THE UNIT OF SPACING IS A JOURNEY, NOT AN ITEM. Cards that left the same
 * place for the same place in one render are one thing happening and share a
 * beat; groups are `STAGGER_MS` apart, exactly as items used to be.
 *
 * **POSITIVE EVIDENCE ONLY**, CR D6.7b's last sentence held to literally: a
 * flight joins its neighbours only when BOTH ends of its journey are named
 * anchors. A move with an unnamed end (`leave` — erased, trashed; `enter` — a
 * token out of nowhere) is a batch the client can read nothing about, so it
 * keeps its own step and behaves exactly as it did before this existed.
 *
 * Pure, and exported, because `playMotion` needs a real DOM and this does not:
 * `test/176-nested-affordance-and-serialiser.test.ts` is the only channel this
 * decision has ever had.
 *
 * @param moves flights in the order they will be played
 * @returns the delay in ms for each, positionally
 */
export function flightDelays(
  moves: readonly { fromAnchor: string | null; toAnchor: string | null }[],
): number[] {
  const step = new Map<string, number>();
  let next = 0;
  return moves.map(mv => {
    const journey = mv.fromAnchor && mv.toAnchor ? `${mv.fromAnchor}>${mv.toAnchor}` : null;
    let at: number;
    if (journey === null) at = next++;
    else if (step.has(journey)) at = step.get(journey)!;
    else { at = next++; step.set(journey, at); }
    return Math.min(at * STAGGER_MS, STAGGER_MAX);
  });
}

/**
 * Slot keys whose real element is hidden because a ghost is still flying to
 * it, and how many flights are in the air for each.
 *
 * This has to be keyed rather than held as an element reference: one click can
 * re-render more than once (handleAction renders again after the handler that
 * already rendered), and the second pass throws away the very node the first
 * pass hid. Re-hiding by key after every render keeps the destination blank
 * until its card actually lands, instead of showing it twice.
 */
const inFlight = new Map<string, number>();

/**
 * Hide or show a slot's element AND everything that describes it.
 *
 * `[data-anim-follow="<key>"]` is the hook: the stack window's caption wears
 * its lead card's key, so it does not read "just resolved Sparkwraith" under
 * an empty window while the card is still in the air (2026-10-03 rig: half a
 * second of caption over nothing, on every play).
 */
function setShown(key: string, shown: boolean): void {
  const els = [elFor(key), ...document.querySelectorAll<HTMLElement>(`[data-anim-follow="${CSS.escape(key)}"]`)];
  for (const el of els) if (el) el.style.visibility = shown ? '' : 'hidden';
}
function holdHidden(key: string): void {
  inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
  setShown(key, false);
}
function releaseHidden(key: string, land: boolean): void {
  const n = (inFlight.get(key) ?? 1) - 1;
  if (n > 0) { inFlight.set(key, n); return; }
  inFlight.delete(key);
  if (deferred.has(key)) return;   // landed early, but its beat has not ended
  setShown(key, true);
  const el = elFor(key);
  if (el && land) flash(el, 'animland');
}

/**
 * Results held off the board until their stack beat ends (ui/flash.ts
 * `Flash.results`). Re-applied after every paint, like `inFlight`: the paint
 * rebuilds every node, so a hide on the old node means nothing.
 *
 * Only while motion is on. The hold exists so the card can make ONE journey —
 * hand, stack, board — and without the flights there is no journey to keep in
 * order; the beat on the strip still tells the story, over a board that is
 * already final, as it always did.
 */
let deferred: ReadonlySet<string> = new Set();
export function holdDeferred(keys: ReadonlySet<string>): void {
  deferred = motionOn() ? keys : new Set();
  for (const key of deferred) setShown(key, false);
}

/**
 * Play one render's worth of motion. `prev` is the frame captured before the
 * re-render; the post-render frame is measured here (one forced layout).
 */
export function playMotion(prev: Frame, m: Motion): void {
  if (!motionOn() || !prev.size) return;
  const next = captureFrame();
  // this render replaced the nodes a live flight was aiming at — hide the new
  // ones too, so the card is not on screen twice while it is still in the air
  for (const key of inFlight.keys()) setShown(key, false);

  // 1. FLIP — anything that kept its key but changed place slides there
  //    (a unit walking out of its region into an attack column).
  for (const [key, before] of prev) {
    if (key.startsWith('@')) continue;
    const after = next.get(key);
    if (!after || !onScreen(after) || !onScreen(before)) continue;
    const dx = before.left - after.left, dy = before.top - after.top;
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
    const el = elFor(key);
    if (!el) continue;
    const slide = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
      { duration: FLIP_MS, easing: EASE },
    );
    // the arrows were measured at the START of the slide (this render's
    // updateArrows): once it lands, measure again, or an arrow leaving the
    // card being played keeps pointing where it was (owner, 2026-09-30)
    slide?.finished?.then(() => repaintArrows(), () => {});
  }

  // 2. flights — cards that changed zone, so changed key
  const flights = [...m.moves].sort((a, b) => flightRank(a) - flightRank(b)).slice(0, MAX_FLIGHTS);
  // A new flight supersedes only the ghosts it CONFLICTS with — one leaving
  // the same card or landing on the same one. It used to wipe the whole layer
  // whenever anything moved, which cut a trigger's leap off its unit in half
  // because an unrelated card started its own trip (2026-10-03 rig: the ghost
  // vanished mid-air while its hide hold kept the stack card blank).
  const busy = new Set(flights.flatMap(f => [f.from, f.to]).filter((k): k is string => !!k));
  if (busy.size && ghostLayer) {
    for (const g of [...ghostLayer.children] as HTMLElement[]) {
      if (!busy.has(g.dataset['from'] ?? '') && !busy.has(g.dataset['to'] ?? '')) continue;
      for (const a of g.getAnimations()) a.cancel();   // `cancel` lands it: the hide is released
      g.remove();
    }
  }
  // CT-82(d)/CR D6.7b: one delay per flight, spaced by JOURNEY rather than by
  // array index — see `flightDelays`. Cards that made the same trip in this
  // render leave together.
  const delays = flightDelays(flights);
  flights.forEach((mv, i) => {
    const src = rectOf(prev, mv.from, mv.fromAnchor);
    const dst = rectOf(next, mv.to, mv.toAnchor);
    const delay = delays[i]!;

    if (mv.kind === 'enter' || !src) {
      // came from nowhere we can point at (spawned token, drawn-from-nothing):
      // pop it where it landed instead of flying a lie across the screen
      if (mv.to) pop(mv.to, delay);
      return;
    }
    fly(mv, src.r, dst, next.has(mv.to ?? ''), prev.has(mv.to ?? ''), delay);
  });

  // 3. pulses — same card, different numbers
  for (const p of m.pulses) {
    const el = elFor(p.key) ?? elFor(p.anchor);
    if (!el) continue;
    flash(el, p.kind === 'hurt' ? 'animhurt' : 'animbuff');
  }
}

/** one card scan flying from `src` to `dst` (or fading out, when dst is null) */
function fly(
  mv: Move, src: DOMRect, dst: { r: DOMRect; exact: boolean } | null,
  destFresh: boolean, destExisted: boolean, delay: number,
): void {
  const [sx, sy] = clampPt(centre(src));
  const g = document.createElement('div');
  g.className = 'animghost';
  if (mv.from) g.dataset['from'] = mv.from;
  if (mv.to) g.dataset['to'] = mv.to;
  g.style.left = `${sx - src.width / 2}px`;
  g.style.top = `${sy - src.height / 2}px`;
  g.style.width = `${src.width}px`;
  g.style.height = `${src.height}px`;
  // art() answers '' for a card this client is not allowed to see (the
  // opponent's face-down hand) — that flies as a card BACK, not a blank plate
  const src2 = mv.card ? deps.art(mv.card) : '';
  if (src2) {
    const img = document.createElement('img');
    img.src = src2;
    img.alt = '';
    img.addEventListener('error', () => { g.classList.add('noart'); img.remove(); });
    g.appendChild(img);
  } else {
    g.classList.add('back');
  }
  ghosts().appendChild(g);

  if (!dst) {                       // erased / trashed: shrink out in place
    g.animate(
      [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.5) rotate(-8deg)', opacity: 0 }],
      { duration: 300, delay, easing: 'ease-in', fill: 'both' },
    ).addEventListener('finish', () => g.remove());
    setTimeout(() => g.remove(), 300 + delay + 400);
    return;
  }

  const [tx, ty] = clampPt(centre(dst.r));
  const dx = tx - sx, dy = ty - sy;
  const dist = Math.hypot(dx, dy);
  // landing on a zone anchor (the bin mini, the deck counter) means "into that
  // pile" — shrink and fade. Landing on the card's real element means "it is
  // now that" — match its size and hand over at full opacity.
  // fit INSIDE the destination box rather than matching its width: a stack
  // row is wide and short, and a card scan that matched its width would
  // balloon to three times the size of the card that left the hand
  const scale = dst.exact
    ? Math.max(0.2, Math.min(2, Math.min(
      dst.r.width / (src.width || 1), dst.r.height / (src.height || 1))))
    : 0.45;
  const endOpacity = dst.exact ? (tucked.has(dst.r) ? 0.25 : 1) : 0.1;
  // a slight arc reads as travel; a straight slide reads as a glitch
  const arc = Math.min(70, dist * 0.16);
  const perp = dist > 1 ? [-dy / dist, dx / dist] : [0, 0];
  const duration = Math.max(FLY_MIN, Math.min(FLY_MAX, FLY_MIN + dist * 0.22));

  // hide the destination while the ghost is in the air, but only if it is a
  // brand-new element — never blank something the player was already reading
  const hideKey = destFresh && !destExisted && dst.exact ? mv.to : null;
  if (hideKey) holdHidden(hideKey);

  const anim = g.animate([
    { transform: 'translate(0px, 0px) scale(1)', opacity: 1, offset: 0 },
    {
      transform: `translate(${dx / 2 + perp[0]! * arc}px, ${dy / 2 + perp[1]! * arc}px) scale(${(1 + scale) / 2})`,
      opacity: 1, offset: 0.5,
    },
    { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: endOpacity, offset: 1 },
  ], { duration, delay, easing: EASE, fill: 'both' });

  let landed = false;
  const land = (arrived: boolean): void => {
    if (landed) return;
    landed = true;
    g.remove();
    if (hideKey) releaseHidden(hideKey, arrived);
  };
  anim.addEventListener('finish', () => land(true));
  // a cancelled animation (the next render superseded us) must still un-hide
  anim.addEventListener('cancel', () => land(false));
  // belt and braces: a ghost is a card scan floating over the table, so it
  // must never outlive its flight even if the frame callback never lands
  setTimeout(() => land(true), duration + delay + 400);
}

function pop(key: string, delay: number): void {
  const el = elFor(key);
  if (!el) return;
  el.animate(
    [{ transform: 'scale(.55)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
    { duration: 260, delay, easing: 'cubic-bezier(.2,1.3,.4,1)', fill: 'both' },
  );
}

/**
 * Pulse things the motion diff cannot see.
 *
 * `playMotion` pulses whatever CHANGED between two renders — which is exactly
 * once per batch, and a whole combat is one batch. The narrative beats
 * (ui/flash.ts) re-tell that batch a stage at a time, and each stage needs to
 * point at what it is about after the board has already finished moving. Same
 * keys as the census, same two keyframes, so a beat's pulse and the motion
 * layer's are indistinguishable — as they should be, they mean the same thing.
 *
 * Gated on `clarityOn()` rather than `motionOn()` for the reason docs/11
 * gives: an explicit "motion: off" deletes it, prefers-reduced-motion does not
 * silently delete the only chance to see what happened.
 */
export function pulseKeys(keys: readonly string[], kind: 'hurt' | 'buff' = 'hurt'): void {
  if (!clarityOn()) return;
  for (const key of keys) {
    const el = elFor(key);
    if (el) flash(el, kind === 'hurt' ? 'animhurt' : 'animbuff');
  }
}

/**
 * The life meter's own flash, and the number that says by how much.
 *
 * Owner, three reports over: *"it's too hard to see the life totals — it's
 * small and you can't tell when it changes"*. The motion layer has long pulsed the
 * identity row, but it pulses it with `.animhurt`, the same
 * box-shadow a unit wears when it takes two damage — and it folds life, rot
 * and debt into one `vitality` number, so a turn that cost you 3 life and
 * cleared 3 rot pulsed nothing at all. Life is the WIN CONDITION. It gets its
 * own two keyframes, on the pill itself rather than around it, and a rising
 * delta, because "you can't tell when it changes" is in practice "you can't
 * tell BY HOW MUCH" — the total is already on screen, so the only thing a
 * flash alone adds is that you should go and read it.
 *
 * BOTH seats, every change (the sound picks one per render — ui/sfx.ts
 * audibleLife): watching the number you are attacking move is the whole
 * feedback loop of an attack. `seat` is a
 * plain number because this module imports nothing — it knows animation keys
 * and rectangles, and never a single engine type.
 *
 * Gated on `clarityOn()`, not `motionOn()`, for the reason docs/11 gives and
 * pulseKeys repeats: an explicit "motion: off" deletes it,
 * prefers-reduced-motion does not silently delete the only evidence that the
 * game state moved. The delta's TRAVEL is dropped by the media query in
 * style.css; the delta itself still appears and still fades.
 */
export function flashLife(seat: number, delta: number): void {
  if (!clarityOn() || !delta) return;
  const el = elFor(`@life:${seat}`);
  if (!el) return;
  const dir = delta < 0 ? 'down' : 'up';
  flash(el, `life${dir}`);
  const tag = document.createElement('span');
  tag.className = `lifedelta ${dir}`;
  // U+2212 MINUS, not a hyphen: it sits at 19px beside a 26px total, and a
  // hyphen at that size reads as a dash between two numbers
  tag.textContent = delta < 0 ? `\u2212${-delta}` : `+${delta}`;
  el.appendChild(tag);
  // the next paint replaces $app wholesale and takes this with it; the timer
  // is for the case where no paint follows, which is most of them
  setTimeout(() => tag.remove(), LIFE_DELTA_MS);
}

/** how long the rising delta lives — matches @keyframes lifedelta */
const LIFE_DELTA_MS = 1100;

/** a CSS class worn just long enough to run its keyframes */
function flash(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;      // restart the animation if it is already wearing it
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 900);
}

// ── targeting arrows ──────────────────────────────────────────────────

/** one arrow: the first selector that resolves on each side wins, so a caller
 * can say "the unit's card, or failing that its region" without branching */
export interface ArrowSpec {
  from: string[];
  to: string[];
  /** 'tgt' (bright, what this aims at) · 'src' (dashed, what made it) ·
   * 'soft' (thin, the always-on top-of-stack hint) */
  cls?: 'tgt' | 'src' | 'soft';
  label?: string;
}

const SVGNS = 'http://www.w3.org/2000/svg';
let arrowLayer: SVGSVGElement | null = null;
let baseArrows: ArrowSpec[] = [];
let hoverArrows: ArrowSpec[] | null = null;
let arrowsWired = false;

function layer(): SVGSVGElement {
  if (!arrowLayer) {
    arrowLayer = document.createElementNS(SVGNS, 'svg') as SVGSVGElement;
    arrowLayer.setAttribute('class', 'arrowlayer');
    document.body.appendChild(arrowLayer);
  }
  if (!arrowsWired) {
    arrowsWired = true;
    // panels scroll independently, so listen in the capture phase
    addEventListener('scroll', () => paintArrows(), true);
    addEventListener('resize', () => paintArrows());
    // A card's height comes from its scan, so a board whose art has not
    // arrived yet measures as a stack of zero-height boxes and every arrow is
    // skipped as unresolvable. Repaint as the images land (capture phase —
    // `load` does not bubble).
    addEventListener('load', () => schedulePaint(), true);
  }
  return arrowLayer;
}

/** coalesce repaints into the next frame (many images land at once) */
let paintQueued = false;
function schedulePaint(): void {
  if (paintQueued) return;
  paintQueued = true;
  requestAnimationFrame(() => { paintQueued = false; paintArrows(); });
}

/** the arrows that stay up with no hover (the top stack item, a pending aim).
 * Paints now AND again next frame: base arrows are set during render, before
 * images/layout have settled, so the second pass re-measures the boxes the
 * first one drew against (the hover setters run on settled layout and skip it). */
export function setBaseArrows(specs: ArrowSpec[]): void { baseArrows = specs; paintArrows(); schedulePaint(); }
/** the arrows for whatever is hovered right now; null = back to base */
export function setHoverArrows(specs: ArrowSpec[] | null): void { hoverArrows = specs; paintArrows(); }
export function clearArrows(): void { baseArrows = []; hoverArrows = null; paintArrows(); }
/** re-measure and repaint the arrows that are up, for a layout that moved
 * without a render: the table shrinking as the prompt bar grows (its scans
 * load), which moves the card being played that the arrows leave from */
export function repaintArrows(): void { paintArrows(); schedulePaint(); }

const firstEl = (sels: string[]): HTMLElement | null => {
  for (const s of sels) {
    if (s.startsWith(ALL_OF)) continue;
    const el = document.querySelector<HTMLElement>(s);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
};

/** A selector starting with this names a target that is SEVERAL boxes — a
 * formation, which the battle panel draws as one half per column (RCPN,
 * 2026-09-26: "Targeting a formation points to the wrong place on the
 * board"). The arrow lands on the box round all of them. */
export const ALL_OF = '∪';

/** where an arrow ends: the first selector that finds something with a box —
 * one element, or for an ALL_OF selector every match and the box round them */
function targetOf(sels: string[]): { els: HTMLElement[]; box: ArrowBox } | null {
  for (const s of sels) {
    const found = s.startsWith(ALL_OF)
      ? [...document.querySelectorAll<HTMLElement>(s.slice(ALL_OF.length))]
      : [document.querySelector<HTMLElement>(s)].filter((e): e is HTMLElement => !!e);
    const els = found.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!els.length) continue;
    const rs = els.map(e => e.getBoundingClientRect());
    const left = Math.min(...rs.map(r => r.left)), top = Math.min(...rs.map(r => r.top));
    const right = Math.max(...rs.map(r => r.right)), bottom = Math.max(...rs.map(r => r.bottom));
    return { els, box: { left, top, width: right - left, height: bottom - top } };
  }
  return null;
}

/**
 * How far short of the destination CENTRE the arrowhead's tip stops.
 *
 * ZQPC, twice over: "can you make the arrows originate from and point to the
 * middle of the cards? Rather than from the side. It'd make it a little easier
 * to tell what's happening." This used to be an `edge()` helper that
 * deliberately did the opposite, so that arrows touched a card's border
 * instead of burying their heads in the art — which is exactly the ambiguity
 * being reported: on an overlapping stack or a tight column, a head resting on
 * a border belongs to either of two cards.
 *
 * So both ENDS are the centres now, and only the head is inset — just enough
 * that the triangle sits centred on the art rather than overshooting past the
 * middle, and no further. The arrow layer paints above the board with a drop
 * shadow, so a head over art stays readable.
 *
 * CR D6.18 (#133, "the arrow lands on top of the text it is pointing at"): art
 * stays readable under a head; TEXT does not. A card's middle is art, so this
 * inset is right for a card — but three destinations put their only label
 * dead centre (the life pill's total, a no-art card's NAME in `.artfallback`,
 * a no-art stack item's name in `.stackface`) and a fourth, the prompt bar,
 * is mostly text end to end. `headStop` below keeps the AIM at the centre and
 * moves only where the head STOPS, so the arrow now halts at the near edge of
 * the label instead of crossing it. It is measured, not listed by selector:
 * an endpoint with nothing legible near its middle — every card — is inset by
 * exactly HEAD_INSET and is not touched at all.
 */
export const HEAD_INSET = 7;

/** the head triangle's own footprint: how far back from the tip its base
 * sits, and how far to either side of the line that base reaches. `draw`
 * builds the triangle from these and `headStop` reasons about the band they
 * occupy, so the guard cannot drift from what is actually painted. */
export const HEAD_SIZE = 10;
export const HEAD_HALFWIDTH = 5.5;
/** CR D6.18: how far the tip may stop OUTSIDE the destination's border rather than
 * cover its label. A head that halts a few px short of a 24px-tall life pill
 * still unmistakably points at it; one that halts further away has stopped
 * pointing at anything. Nothing card-shaped ever reaches this — a card has no
 * text near its middle to clear. */
export const HEAD_SLACK = HEAD_SIZE;

/** the boxes arrow geometry needs — the DOMRect fields, and no more, so the
 * arithmetic can be checked without a browser */
export interface ArrowBox { left: number; top: number; width: number; height: number }
/** everything one arrow between two boxes is drawn from */
export interface ArrowGeometry {
  /** the tail: the SOURCE box's centre, where the dot sits */
  x1: number; y1: number;
  /** the DESTINATION box's centre — what the head is aimed at */
  x2: number; y2: number;
  /** the quadratic control point (the bow) — or, with c2x/c2y, a cubic's first */
  cx: number; cy: number;
  /** a cubic's second control point: set only on a loop (loopGeometry) */
  c2x?: number; c2y?: number;
  /** where the label goes */
  lx: number; ly: number;
  /** the head's tip: `inset` short of (x2,y2) along the final tangent */
  tx: number; ty: number;
  /** that tangent, normalised (the head triangle is built off it) */
  ux: number; uy: number;
  /** how far short of the destination centre the tip stopped: HEAD_INSET,
   * unless the destination centres a label the head would otherwise sit on
   * (CR D6.18 — see headStop) */
  inset: number;
  dist: number;
}

/**
 * How far the centre of `b` is from its border, measured back along -u — the
 * direction the arrow arrives FROM. Infinite for an axis the ray does not
 * travel along.
 */
export function borderDistance(b: ArrowBox, ux: number, uy: number): number {
  const hx = Math.abs(ux) < 1e-9 ? Infinity : (b.width / 2) / Math.abs(ux);
  const hy = Math.abs(uy) < 1e-9 ? Infinity : (b.height / 2) / Math.abs(uy);
  return Math.min(hx, hy);
}

/**
 * Where the ray running back from (cx,cy) along -u passes through `r`, grown
 * by `pad` on every side: the [enter, exit] distances from the centre, or
 * null when it misses (or is entirely on the far side, which the head never
 * reaches). `pad` is how far the head spreads sideways, so a rect the
 * triangle only clips still counts as crossed.
 */
function rayCrossing(
  cx: number, cy: number, ux: number, uy: number, r: ArrowBox, pad: number,
): [number, number] | null {
  const l = r.left - pad - cx, rt = r.left + r.width + pad - cx;
  const t = r.top - pad - cy, b = r.top + r.height + pad - cy;
  let lo = 0, hi = Infinity;
  // the point at distance d is (-ux*d, -uy*d); clip d against each axis' slab
  const slab = (min: number, max: number, k: number): void => {
    if (Math.abs(k) < 1e-9) { if (0 < min || 0 > max) { lo = 1; hi = 0; } return; }
    let a = min / -k, c = max / -k;
    if (a > c) { const s = a; a = c; c = s; }
    lo = Math.max(lo, a); hi = Math.min(hi, c);
  };
  slab(l, rt, ux); slab(t, b, uy);
  if (hi < lo || hi <= 0) return null;
  return [Math.max(lo, 0), hi];
}

/**
 * CR D6.18 — where the head STOPS: HEAD_INSET short of the destination's centre,
 * pushed further back only as far as it takes to clear the text `dest`
 * actually shows, and no further than HEAD_SLACK past that element's border.
 *
 * The aim never moves: (x2,y2) stays the destination's exact centre (ZQPC),
 * and an endpoint with no legible text near its middle — every card, a stack
 * item whose art is loaded — comes back HEAD_INSET, untouched. When the label
 * is too big to clear from inside the element at all, HEAD_INSET wins again:
 * pointing at the right thing beats parking somewhere it no longer points.
 */
export function headStop(
  dest: ArrowBox, text: readonly ArrowBox[], ux: number, uy: number,
): number {
  if (!text.length) return HEAD_INSET;
  const cx = dest.left + dest.width / 2, cy = dest.top + dest.height / 2;
  const crossings: [number, number][] = [];
  for (const r of text) {
    const iv = rayCrossing(cx, cy, ux, uy, r, HEAD_HALFWIDTH);
    if (iv) crossings.push(iv);
  }
  // the head occupies [d, d + HEAD_SIZE] back from the centre; step it past
  // anything it lands on, and again if that step put it onto something else
  let d = HEAD_INSET;
  for (let pass = 0; pass <= crossings.length; pass++) {
    let moved = false;
    for (const [enter, exit] of crossings) {
      if (exit > d && enter < d + HEAD_SIZE) { d = exit + 1; moved = true; }
    }
    if (!moved) break;
  }
  return d <= borderDistance(dest, ux, uy) + HEAD_SLACK ? d : HEAD_INSET;
}

/**
 * The arrow from box `a` to box `b`, or null when they are too close together
 * to point meaningfully.
 *
 * [26] Both ENDS are centres (see HEAD_INSET above). This is pulled out of
 * paintArrows purely so that sentence is a test rather than an eyeball: the
 * old `edge()` helper it replaced is easy to reintroduce by accident the next
 * time an arrowhead looks like it is burying itself in the art.
 */
export function arrowGeometry(
  a: ArrowBox, b: ArrowBox, destText: readonly ArrowBox[] = [],
): ArrowGeometry | null {
  // centre to centre (ZQPC) — the dot marks the source card's middle, the
  // head lands on the destination card's middle
  const [x1, y1] = centre(a as DOMRect);
  const [x2, y2] = centre(b as DOMRect);
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 8) return null;
  // bow every arrow the same way so two arrows between the same pair of
  // panels stay distinguishable instead of overlapping
  const bow = Math.min(90, dist * 0.18);
  const cx = (x1 + x2) / 2 - (dy / dist) * bow;
  const cy = (y1 + y2) / 2 + (dx / dist) * bow;
  // the head's tip, HEAD_INSET short of the destination centre along the
  // curve's final tangent (p2 - control) — the line stops there too, so no
  // stub of stroke pokes out ahead of the head
  const hx = x2 - cx, hy = y2 - cy, hl = Math.hypot(hx, hy) || 1;
  const ux = hx / hl, uy = hy / hl;
  // CR D6.18: HEAD_INSET, unless the destination shows a label at its middle that
  // the triangle would otherwise land on — then it stops at that label's edge
  const inset = headStop(b, destText, ux, uy);
  const lx = (x1 + x2) / 2 - (dy / dist) * bow * 0.75, ly = (y1 + y2) / 2 + (dx / dist) * bow * 0.75;
  return { x1, y1, x2, y2, cx, cy, lx, ly, tx: x2 - ux * inset, ty: y2 - uy * inset, ux, uy, inset, dist };
}

/** how far above the stack window's top edge a stack-to-stack loop peaks */
export const LOOP_RISE = 26;
/** the highest a loop may peak: inside the viewport, with room for its stroke */
const LOOP_MIN_Y = 6;

/**
 * The part of a stack card nothing covers. The row overlaps left to right with
 * the newest on top, so a buried card shows only its left edge, up to where its
 * right-hand neighbour starts.
 */
export function stackSliver(card: ArrowBox, nextLeft?: number): ArrowBox {
  if (nextLeft === undefined || nextLeft <= card.left || nextLeft >= card.left + card.width) return card;
  return { ...card, width: nextLeft - card.left };
}

/**
 * An arrow between two items of the stack window. A straight line between them
 * is a short stroke across the overlapping cards, lost in their art; this one
 * rises from the source, loops over the window's top edge (`ceiling`) and comes
 * straight down into the target, so its length and its head show.
 */
export function loopGeometry(
  a: ArrowBox, b: ArrowBox, ceiling: number, destText: readonly ArrowBox[] = [],
): ArrowGeometry {
  const [x1, y1] = centre(a as DOMRect);
  const [x2, y2] = centre(b as DOMRect);
  const peak = Math.max(LOOP_MIN_Y, ceiling - LOOP_RISE);
  // both control points at height c put the cubic's midpoint at `peak`
  const c = (8 * peak - y1 - y2) / 6;
  const ux = 0, uy = 1;
  const inset = headStop(b, destText, ux, uy);
  return {
    x1, y1, x2, y2, cx: x1, cy: c, c2x: x2, c2y: c,
    lx: (x1 + x2) / 2, ly: peak - 5,
    tx: x2, ty: y2 - inset, ux, uy, inset, dist: Math.hypot(x2 - x1, y2 - y1),
  };
}

/**
 * The boxes of the text a destination element actually SHOWS, in viewport
 * coordinates — what CR D6.18's head must not land on.
 *
 * "Actually shows" is a hit test, not a stylesheet read, and it is the whole
 * difference between the two stack items: `.stackface` carries the item's
 * name at `inset: 0` on EVERY stack card, but on one whose art has loaded the
 * scan is painted over it (z-index 1 vs 0) and there is nothing to read. Its
 * Range still measures. So each line is kept only when elementFromPoint at
 * its middle comes back to the text's own element — the arrow layer is
 * pointer-events:none, so it can never be what answers.
 */
function visibleTextBoxes(el: HTMLElement): ArrowBox[] {
  const out: ArrowBox[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walk.nextNode())) {
    if (!(n.nodeValue ?? '').trim()) continue;
    const owner = (n as Text).parentElement;
    if (!owner) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    // one rect per LINE box, so a wrapped name contributes each of its lines
    for (const r of range.getClientRects()) {
      if (r.width <= 0 || r.height <= 0) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(hit === owner || owner.contains(hit) || hit.contains(owner))) continue;
      out.push({ left: r.left, top: r.top, width: r.width, height: r.height });
      // a prompt bar is eight lines; nothing legitimate is a hundred, and a
      // paint runs on every scroll event
      if (out.length >= 24) return out;
    }
  }
  return out;
}

function paintArrows(): void {
  const svg = layer();
  svg.replaceChildren();
  if (!arrowsOn()) { svg.classList.remove('on'); return; }
  svg.setAttribute('viewBox', `0 0 ${innerWidth} ${innerHeight}`);
  // a hover set survives the re-render that destroyed the thing being hovered;
  // when none of it resolves any more, fall back to the base set rather than
  // showing nothing at all
  const drawn = draw(svg, hoverArrows ?? baseArrows);
  if (!drawn && hoverArrows) draw(svg, baseArrows);
  svg.classList.toggle('on', svg.childElementCount > 0);
}

/** a stack card's box, cut back to the part its right-hand neighbour leaves showing */
function sliverOf(el: HTMLElement): ArrowBox {
  const next = el.nextElementSibling;
  const nextLeft = next?.classList.contains('stackcard') ? next.getBoundingClientRect().left : undefined;
  return stackSliver(el.getBoundingClientRect(), nextLeft);
}

/** paint `specs` into `svg`; returns how many actually resolved */
function draw(svg: SVGSVGElement, specs: ArrowSpec[]): number {
  let n = 0;
  for (const spec of specs) {
    const a = firstEl(spec.from), b = targetOf(spec.to);
    if (!a || !b || b.els.includes(a)) continue;
    const text = b.els.flatMap(visibleTextBoxes).slice(0, 24);
    const win = a.closest<HTMLElement>('.stackboard');
    const geo = win && b.els.length === 1 && win.contains(b.els[0]!)
      ? loopGeometry(sliverOf(a), sliverOf(b.els[0]!), win.getBoundingClientRect().top, text)
      : arrowGeometry(a.getBoundingClientRect(), b.box, text);
    if (!geo) continue;
    const { x1, y1, cx, cy, c2x, c2y, lx, ly, tx, ty, ux, uy } = geo;
    const size = HEAD_SIZE;
    const cls = spec.cls ?? 'tgt';

    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', `arrow ${cls}`);

    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', c2x === undefined
      ? `M ${x1} ${y1} Q ${cx} ${cy} ${tx} ${ty}`
      : `M ${x1} ${y1} C ${cx} ${cy} ${c2x} ${c2y} ${tx} ${ty}`);
    g.appendChild(path);

    const dot = document.createElementNS(SVGNS, 'circle');
    dot.setAttribute('cx', String(x1)); dot.setAttribute('cy', String(y1));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('class', 'arrowdot');
    g.appendChild(dot);

    const head = document.createElementNS(SVGNS, 'path');
    head.setAttribute('class', 'arrowhead');
    head.setAttribute('d',
      `M ${tx} ${ty} L ${tx - ux * size - uy * HEAD_HALFWIDTH} ${ty - uy * size + ux * HEAD_HALFWIDTH}` +
      ` L ${tx - ux * size + uy * HEAD_HALFWIDTH} ${ty - uy * size - ux * HEAD_HALFWIDTH} Z`);
    g.appendChild(head);

    if (spec.label) {
      const t = document.createElementNS(SVGNS, 'text');
      t.setAttribute('class', 'arrowlabel');
      t.setAttribute('x', String(lx));
      t.setAttribute('y', String(ly));
      t.setAttribute('text-anchor', 'middle');
      t.textContent = spec.label;
      g.appendChild(t);
    }
    svg.appendChild(g);
    n++;
  }
  return n;
}
