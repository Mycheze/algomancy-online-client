/* CR D8.1 — SOLO PLAY IN THE BROWSER: A ROOM WITH NO SERVER.
 *
 * Learn to Play is one learner against the Tutorial Bot, and the owner wants
 * the bot's hand hidden. The client already knows how to draw a game whose
 * other half is hidden — that is the whole NET path (NetBackend in main.ts):
 * redacted views, a frozen opponent inside the simultaneous steps, the reveal
 * at each barrier, paced opponent updates. So the tutorial does not get a
 * second renderer. It gets a second SERVER, small enough to run in the page,
 * that speaks the same messages over a socket-shaped object, and NetBackend
 * cannot tell the difference.
 *
 * What it reuses, rather than restates, from the real server:
 *   · `viewFor`, `redactEvent`, `visibleToSeat`, `redactLog` — the redactor
 *   · `legalForSeat`, `playbackFrames` — the hidden-segment rules (moved from
 *     server/rooms.ts to server/view.ts so both halves read one copy)
 *   · `hiddenSegment` — the segment key
 *
 * ⚠ ONE THING IT DOES DIFFERENTLY, ON PURPOSE. The server checks for a
 * segment boundary once per TICK, after the whole tick (the player's action,
 * forced drains, the scripted opponent) has run. Its scripted opponent only
 * ever passes, so that never mattered. This bot PLAYS: on the tick that opens
 * a deployment it immediately casts, and a snapshot taken after the tick would
 * already hold its unit — the freeze would show the learner exactly what it
 * exists to hide. So the boundary is checked after EVERY applied action.
 *
 * Deterministic end to end (the bot is, the engine is), so a saved game is
 * just its deal plus its action log, and undo is "replay without the last
 * learner action".
 *
 * The socket itself is `ui/fakesocket.ts` — it stopped being solo's the moment
 * BL-38's replay viewer needed the same seam.
 *
 * No DOM here. Messages cross on MICROTASKS, not timers: a background tab
 * throttles timers to once a second or slower, and every bot answer is several
 * hops — a long stack resolved with the tab in the background crawled to what
 * looked like a bot that had stopped passing (first playtest).
 */
import type { Action, CardName, EngineEvent, GameState, Seat } from '../engine/src/types.ts';
import { Harness } from '../engine/src/harness.ts';
import { forcedAction, hiddenSegment, IllegalAction } from '../engine/src/apply.ts';
import type { LessonDeal } from '../engine/src/lessondeal.ts';
import { legalForSeat, playbackFrames, redactEvent, redactLog, viewFor, visibleToSeat } from '../server/view.ts';
import type { HeldFrame, SegmentClose } from '../server/view.ts';
// CR D4.4: the undo floor — the room's own measurement of "you saw hidden cards"
import { lastSeen, SEEN_REFUSAL, seenBy, type Seen } from '../server/seen.ts';
import { fallbackMove, type BotPolicy } from './bot.ts';
// the socket half moved out when BL-38's replay viewer became its second user
import { FakeSocket } from './fakesocket.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

export const LEARNER: Seat = 0;
export const BOT: Seat = 1;

/** Everything needed to deal the game again. */
export interface SoloDeal {
  seed: number;
  names: [string, string];
  decks: [CardName[], CardName[]];
  lesson: LessonDeal;
}

/** who took each logged action: the Learner, the Bot, or a Forced step */
export type ActedBy = 'L' | 'B' | 'F';

export interface SoloSave {
  v: 1;
  deal: SoloDeal;
  actions: Action[];
  by: ActedBy[];
}

type SegKey = ReturnType<typeof hiddenSegment>;

export interface SoloHooks {
  /** after every change the learner is told about (a save point) */
  onChange?: (server: SoloServer) => void;
  /** the bot was refused or looped — a bug worth surfacing, never a hang */
  onBotStuck?: (why: string) => void;

  /* ── a weekly challenge runs in this room too (docs/21). Every one of these
   * is optional and Learn to Play passes none, so its room is exactly the room
   * it always was. The deal is already pluggable: it is the SoloDeal. */

  /** STRICT: every move the bot's seat makes is its policy's. It answers its
   * own forced steps (rather than the room taking them), and a move the engine
   * refuses waits for the learner instead of falling back to another — a
   * challenge's dummy, whose every action the server replays against
   * `dummyMove` and refuses if it differs. */
  strictBot?: boolean;
  /** the log is about to be replayed from the deal (load, undo, rewind):
   * forget anything folded over the old one */
  onReset?: (server: SoloServer) => void;
  /** every action applied to the game, either seat, in log order */
  onApplied?: (before: GameState, action: Action, after: GameState, events: readonly EngineEvent[]) => void;
}

export class SoloServer {
  readonly deal: SoloDeal;
  readonly policy: BotPolicy;
  private hooks: SoloHooks;
  private h!: Harness;
  private by: ActedBy[] = [];
  /** CR D4.3e: per action (parallel to `by`), what it showed each seat of the
   * hidden cards — server/seen.ts, the measurement the room takes */
  private seen: Seen[] = [];
  private segKey: SegKey = null;
  private segSnapshot: GameState | null = null;
  /** the bot's events inside the open hidden segment, parked for the reveal */
  private held: EngineEvent[] = [];
  /** events applied since the learner was last told */
  private fresh: EngineEvent[] = [];
  /** bot events a closed segment released since the learner was last told */
  private revealed: EngineEvent[] = [];
  private revealStep: SegKey = null;
  /** 2026-10-03, the playback (server/view.ts playbackFrames): the board after
   * each of the bot's held actions in the open step… */
  private heldFrames: HeldFrame[] = [];
  /** …and, once a step closes, what the closing update plays before it lands */
  private playback: { held: HeldFrame[]; close: SegmentClose; step: SegKey } | null = null;
  private sock: FakeSocket | null = null;
  /** BL-18: the learner's full-control switch, off the join and 'fullcontrol'
   * messages exactly as the server keeps it — while on, nothing here answers a
   * forced step that is the learner's. The bot's own forced steps still drain. */
  private fullControl = false;

  constructor(deal: SoloDeal, policy: BotPolicy, save?: Pick<SoloSave, 'actions' | 'by'>, hooks: SoloHooks = {}) {
    this.deal = deal;
    this.policy = policy;
    this.hooks = hooks;
    this.rebuild(save?.actions ?? [], save?.by ?? []);
  }

  // ── the game ────────────────────────────────────────────────────────

  get state(): GameState { return this.h.state; }
  get events(): readonly EngineEvent[] { return this.h.events; }
  get save(): SoloSave {
    return { v: 1, deal: this.deal, actions: [...this.h.actions], by: [...this.by] };
  }

  /** Deal afresh and replay `actions`, then let the bot catch up. `seen` is
   * the CR D4.4 record for a PREFIX of the log being replayed (an undo or a
   * rewind keeps a prefix, which shows exactly what it showed before);
   * without it — a save loaded from storage — every action is measured. */
  private rebuild(actions: Action[], by: ActedBy[], seen?: readonly Seen[]): void {
    this.hooks.onReset?.(this);
    const d = this.deal;
    this.h = new Harness(d.seed, d.names, 'constructed', undefined, d.decks, undefined, d.lesson);
    this.by = [];
    this.seen = [];
    this.openSegment();
    for (const [i, a] of actions.entries()) {
      try { this.applyOne(a, by[i] ?? (a.seat === BOT ? 'B' : 'L'), seen?.[i]); } catch { break; }
    }
    this.settle();
    this.fresh = []; this.revealed = []; this.revealStep = null; this.playback = null;
  }

  private openSegment(): void {
    this.segKey = hiddenSegment(this.h.state);
    this.segSnapshot = this.segKey ? structuredClone(this.h.state) : null;
    this.held = [];
    this.heldFrames = [];
  }

  /** One action, with the room's hold-and-reveal bookkeeping around it. */
  private applyOne(a: Action, who: ActedBy, known?: Seen): void {
    const holding = this.segKey !== null && hiddenSegment(this.h.state) === this.segKey;
    const before = this.h.state;
    // the closing action's resolutions are the playback's tail (E.frames)
    const evs = this.h.do(a, holding ? { frames: true } : {});   // throws IllegalAction, state untouched
    this.hooks.onApplied?.(before, a, this.h.state, evs);
    this.by.push(who);
    this.fresh.push(...evs);
    const now = hiddenSegment(this.h.state);
    // CR D4.3e, measured against the step's own frozen board, before it reopens.
    // Every phase, not just the hidden steps: this undo has no phase gate.
    this.seen.push(known ?? seenBy(before, a, this.h.state, evs,
      { frozen: this.segSnapshot, holding: holding && now === this.segKey, names: this.deal.names }));
    // the action that CLOSES the step is public, after the barrier — as the
    // room has it (server/rooms.ts applyToRoom): not held, not a frame
    if (holding && a.seat === BOT && now === this.segKey) {
      // CR D6.2d: all of it, a glimpse included — it waits for the recap
      this.held.push(...evs);
      if (evs.length) this.heldFrames.push({ state: structuredClone(this.h.state), events: [...evs] });
    }
    if (now !== this.segKey) {
      if (this.segKey && this.held.length) { this.revealed.push(...this.held); this.revealStep = this.segKey; }
      if (holding) this.playback = { held: this.heldFrames, close: { before, events: evs, frames: this.h.lastFrames }, step: this.segKey };
      this.openSegment();
    }
  }

  /** a forced step nobody has told us not to take for its seat */
  private forced(): Action | null {
    const f = forcedAction(this.h.state);
    if (f && f.seat === BOT && this.hooks.strictBot) return null;   // the policy's to answer
    return f && !(f.seat === LEARNER && this.fullControl) ? f : null;
  }

  /** Forced steps only (either seat's empty-board declarations). */
  private drainForced(): void {
    for (let guard = 0; guard < 16; guard++) {
      const f = this.forced();
      if (!f) return;
      this.applyOne(f, 'F');
    }
  }

  private tryBot(a: Action): boolean {
    try { this.applyOne(a, 'B'); return true; } catch { return false; }
  }

  /** Forced steps and the bot, until neither has anything to do. */
  private settle(): number {
    let moves = 0;
    for (let guard = 0; guard < 400; guard++) {
      if (this.h.state.phase === 'gameover') return moves;
      const f = this.forced();
      if (f) { this.applyOne(f, 'F'); moves++; continue; }
      const legal = legalForSeat(this.h.state, BOT);
      if (!legal.length) return moves;
      const a = this.policy.choose(this.h.state, BOT, legal);
      if (!a) return moves;
      if (this.tryBot(a)) { moves++; continue; }
      // a strict bot's refused move waits: the learner has a question open
      // that it may not disturb, and the next tick asks again
      if (this.hooks.strictBot) return moves;
      // ⚠ NEVER LEAVE THE GAME WITH NOBODY TO MOVE. The bot moves only inside
      // a learner's tick, so a refused bot move with nothing else tried is a
      // board the learner waits on forever. Report it, then fall back: the
      // most passive move, then anything the engine will take.
      this.hooks.onBotStuck?.(`${a.type} was refused`);
      const rest = [fallbackMove(legal), ...legal].filter((x): x is Action => !!x && x !== a);
      if (rest.some(x => this.tryBot(x))) { moves++; continue; }
      return moves;
    }
    this.hooks.onBotStuck?.('the bot hit its step cap');
    return moves;
  }

  // ── what the learner is shown ───────────────────────────────────────

  /** the learner's redacted view, the bot's half frozen inside a hidden step */
  view(): GameState { return viewFor(this.h.state, LEARNER, this.segSnapshot); }
  legal(): Action[] { return legalForSeat(this.h.state, LEARNER); }

  /** the whole log the learner may read (the open segment's bot lines held back) */
  log(): string[] {
    const held = new Set(this.held);
    return redactLog(this.h.events.filter(e => !held.has(e)), LEARNER, this.deal.names);
  }

  private redact(evs: EngineEvent[]): EngineEvent[] {
    return evs.filter(e => visibleToSeat(e, LEARNER)).map(e => redactEvent(e, LEARNER, this.deal.names));
  }

  /** Everything since the last push, as one 'update' — or null if nothing
   * happened and `always` is not set. (An action that emits no line still moves
   * the state — a pass hands priority on — so the actor is always answered, as
   * the server always answers.) */
  private takeUpdate(always = false): ServerMsg | null {
    if (!always && !this.fresh.length && !this.revealed.length) return null;
    const held = new Set(this.held);
    const revealed = new Set(this.revealed);
    const tail = this.fresh.filter(e => !held.has(e) && !revealed.has(e));
    // a haste or deploy close plays back (server/view.ts playbackFrames) —
    // exactly the room's message, so the client cannot tell the two apart
    const pb = this.playback && this.playback.step !== 'plan'
      ? playbackFrames({ seat: LEARNER, held: this.playback.held, tail, close: this.playback.close, redact: evs => this.redact(evs) })
      : null;
    const msg: ServerMsg = pb
      ? { t: 'update', view: this.view(), legal: this.legal(), peers: [true, true], step: this.playback!.step!, frames: pb.frames, events: pb.rest }
      : {
        t: 'update', view: this.view(), legal: this.legal(), peers: [true, true],
        events: this.redact([...this.revealed, ...tail]),
        ...(this.revealed.length ? { reveal: this.redact(this.revealed), step: this.revealStep! } : {}),
      };
    this.fresh = []; this.revealed = []; this.revealStep = null; this.playback = null;
    return msg;
  }

  // ── the wire ────────────────────────────────────────────────────────

  /** A socket-shaped object NetBackend can use in place of a WebSocket. */
  socket(): FakeSocket {
    this.sock = new FakeSocket(this);
    return this.sock;
  }

  /** A message from the client. Every kind is named here, answered or not,
   * so a new one does not compile until this room says what it does. */
  receive(raw: string): void {
    let m: ClientMsg;
    try { m = JSON.parse(raw) as ClientMsg; } catch { return; }
    switch (m.t) {
      case 'join':
        this.fullControl = m.on === true;
        this.settle();
        this.fresh = []; this.revealed = []; this.revealStep = null; this.playback = null;
        this.push({
          t: 'joined', seat: LEARNER, view: this.view(), log: this.log(), legal: this.legal(),
          peers: [true, true], names: this.deal.names,
        });
        return;
      case 'fullcontrol': this.fullControl = m.on === true; return;
      case 'action': if (m.action) this.act(m.action); return;
      case 'undo': return this.undo();
      // unanswered, as the client expects of a bot: no audience, no lobby, no
      // clock, no post-game, no fixes; the queue and cube have their own sockets
      case 'watch': case 'queue': case 'cube': case 'collab': case 'cc': case 'concedeMatch': case 'rematch':
      case 'dispute': case 'lobby': case 'building': case 'passall': case 'autopass':
      case 'reporthold': case 'playbackdone': case 'amend': case 'table':
        return;
      default: { const unhandled: never = m; return unhandled; }
    }
  }

  /** The learner acts; they are told, then the bot answers in its own push —
   * so its moves reach the client as the OPPONENT's update and are paced. */
  act(a: Action): void {
    if (a.seat !== LEARNER) return this.push({ t: 'error', msg: `you are seat ${LEARNER}, not seat ${a.seat}` });
    try {
      this.applyOne(a, 'L');
    } catch (err) {
      if (err instanceof IllegalAction) return this.push({ t: 'error', msg: err.message });
      throw err;
    }
    this.drainForced();
    this.push(this.takeUpdate(true)!);
    const moved = this.settle();
    const theirs = this.takeUpdate(moved > 0);
    if (theirs) this.push(theirs);
    this.hooks.onChange?.(this);
  }

  /** Take back the learner's most recent action, and everything after it. */
  undo(): void {
    const i = this.by.lastIndexOf('L');
    if (i < 0) return this.push({ t: 'error', msg: 'nothing of yours to undo' });
    // CR D4.4: the room's floor — an action that showed you hidden cards (a
    // draw, a glimpse, a look at the Bot's hand) stands, and so does
    // everything before it. Undo here truncates rather than splices, so the
    // floor is the whole of the check.
    if (i <= lastSeen(this.seen, LEARNER)) return this.push({ t: 'error', msg: SEEN_REFUSAL });
    this.rebuild(this.h.actions.slice(0, i), this.by.slice(0, i), this.seen.slice(0, i));
    this.push({ t: 'update', view: this.view(), legal: this.legal(), log: this.log(), peers: [true, true] });
    this.hooks.onChange?.(this);
  }

  /** Replay the game up to the moment turn `turn` began (the learner's
   * "rewind to the start of this turn" after a loss). */
  rewindToTurn(turn: number): void {
    const actions = this.h.actions, by = this.by;
    const probe = new Harness(this.deal.seed, this.deal.names, 'constructed', undefined, this.deal.decks, undefined, this.deal.lesson);
    let keep = 0;
    if (probe.state.turn < turn) {
      for (; keep < actions.length; keep++) {
        try { probe.do(actions[keep]!); } catch { break; }
        if (probe.state.turn >= turn) { keep++; break; }
      }
    }
    // (a rewind after a loss is a fresh attempt at the turn, not an undo, and
    // is deliberately not bound by CR D4.4; the kept prefix keeps its record)
    this.rebuild(actions.slice(0, keep), by.slice(0, keep), this.seen.slice(0, keep));
    this.push({ t: 'update', view: this.view(), legal: this.legal(), log: this.log(), peers: [true, true] });
    this.hooks.onChange?.(this);
  }

  private push(msg: ServerMsg): void { this.sock?.deliver(msg); }
}

