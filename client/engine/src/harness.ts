/* Stateful convenience wrapper over the pure engine, for tests and the
 * hotseat UI. Keeps the current state, the accumulated log, and the action
 * log (seed + actions = the whole game). No I/O here either.
 */
import type { Action, CardName, Decision, EngineEvent, GameMode, GameRules, GameState, Seat, StateFrame } from './types.ts';
import { apply, createGame, createTable, legalActions } from './apply.ts';
import { E } from './engine.ts';

export class Harness {
  state: GameState;
  /** THE HOTSEAT FIREHOSE — every seat's lines in one array, in order.
   *
   * ⚠ CT-84 (see 174-secrecy-is-seat-aware): there are no seats in here and no `visibleToSeat` near it,
   * so `log` cannot answer "who was allowed to read this?" and an assertion
   * written against it is unfalsifiable as a secrecy claim. It stays flat
   * because the hotseat UI has exactly one screen and genuinely wants that.
   * A test that cares who saw a line uses `test/util.ts::logFor(h, seat)`,
   * which runs `h.events` through server/view.ts's production redactor —
   * it cannot live on this class, because engine/src must not import server/. */
  log: string[] = [];
  /** EventType per LOG LINE, index-aligned with `log`. Not the same list as
   * `events`: an event with an empty message ('stackFlash' — a signal for the
   * client, not a line for the reader) is absorbed but never logged, so the
   * two arrays drifted apart the moment such an event existed. */
  logTypes: (EngineEvent['type'] | undefined)[] = [];
  events: EngineEvent[] = [];
  actions: Action[] = [];

  seed: number;

  constructor(seed: number, names?: string[], mode?: GameMode, draftElements?: import('./types.ts').Element[], decks?: CardName[][], deal?: import('./draftdeal.ts').DraftDeal, lesson?: import('./lessondeal.ts').LessonDeal,
    /** Competitive Constructed (doc 22 §3.1): createGame's `rules` */
    rules?: GameRules) {
    this.seed = seed;
    const r = names && names.length > 2
      ? createTable(seed, names, mode, draftElements, decks, deal, rules)
      : createGame(seed, names as [string, string] | undefined, mode, draftElements, decks as [CardName[], CardName[]] | undefined, deal, lesson, rules);
    this.state = r.state;
    this.absorb(r.events);
  }

  private absorb(events: EngineEvent[]): void {
    this.events.push(...events);
    for (const ev of events) {
      if (!ev.msg) continue;   // a signal-only event is not a log line
      this.log.push(ev.msg);
      this.logTypes.push(ev.type);
    }
  }

  /** the board after each resolution of the last `do`, when it asked for them
   * (apply's `frames` — rules-inert; ui/solo.ts's playback) */
  lastFrames: StateFrame[] = [];

  /** apply an action; throws IllegalAction on a bad one (state unchanged) */
  do(action: Action, opts: { frames?: boolean } = {}): EngineEvent[] {
    const r = apply(this.state, action, opts);
    this.state = r.state;
    this.actions.push(action);
    this.absorb(r.events);
    this.lastFrames = r.frames ?? [];
    return r.events;
  }

  legal(seat: Seat): Action[] { return legalActions(this.state, seat); }
  get decision(): Decision | null { return this.state.decision; }
  /** a query-only E over the current state (do not mutate through it) */
  get q(): E { return new E(this.state); }
}
