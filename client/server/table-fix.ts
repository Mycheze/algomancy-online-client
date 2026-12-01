/* Spec 27: "Propose a fix" at a table. The duel's agreed fix (rooms.ts proposeFix)
 * is built on a room's two seats; a table's needs every other living player's yes.
 *
 *   EDIT    an `amend` action, landed through the table's one door (table.ts landFix),
 *           so the save, the replay and every seat's log carry it.
 *   REWIND  the log is cut and the table dealt again and replayed (table.ts rewindTable).
 *
 * A cut is only ever offered at a board every seat saw (outside a hidden step) or at
 * the start of the hidden step that is open, so neither its label nor the board it
 * goes back to tells anyone what was hidden from them.
 */
import { apply, forcedAction, hiddenSegment, IllegalAction, legalActions } from '../engine/src/apply.ts';
import { amendProblem, amendText } from '../engine/src/amend.ts';
import type { Action, GameState } from '../engine/src/types.ts';
import { FIX_COOLDOWN_MS, FIX_PROPOSAL_MS, FIX_REASON_MAX, sanitizeEdit, type ProposalView, type RewindOption } from './rooms.ts';
import { landFix, openingBoard, rewindTable, type Table, type TableProposal } from './table.ts';
import { redactEvent, visibleToSeat } from './view.ts';

/** how far back a rewind looks, in logged actions, and how many cuts it offers */
const WINDOW = 80;
const CUTS = 6;

let seq = 0;

/** the players whose yes a fix from `seat` needs: every other living person at the table */
export function agreersFor(t: Table, seat: number): number[] {
  const s = t.state;
  if (!s) return [];
  return t.seats.map((_, i) => i).filter(i => i !== seat && !t.seats[i]!.bot && !s.players[i]?.out);
}

/** why this table takes no fixes now, or null */
export function tableFixesRefusal(t: Table): string | null {
  if (!t.state) return 'the game has not started';
  if (t.state.phase === 'gameover') return 'the game is over';
  return null;
}

/** why `seat` cannot make an edit right now, or null */
function editTiming(t: Table): string | null {
  return t.state?.decision ? 'no edits while a decision is pending — a rewind still works' : null;
}

/** what `seat` is told of the fix in hand: the proposal and its cooldown, or undefined for no fixes */
export function tableFixInfo(t: Table, seat: number, now = Date.now()): { proposal?: ProposalView; cooldown?: number } | undefined {
  if (tableFixesRefusal(t) !== null) return undefined;
  const p = t.proposal;
  const cool = (t.fixCooldown?.[seat] ?? 0) - now;
  const waitingOn = p ? agreersFor(t, p.seat).filter(i => !p.agreed.includes(i)).map(i => t.seats[i]!.name) : [];
  return {
    ...(p ? { proposal: {
      id: p.id, seat: p.seat, kind: p.kind, what: p.what, reason: p.reason, ...(p.takeBack ? { takeBack: true as const } : {}),
      left: Math.max(0, p.expires - now), waitingOn, ...(p.agreed.includes(seat) ? { agreed: true as const } : {}),
    } } : {}),
    ...(cool > 0 ? { cooldown: cool } : {}),
  };
}

/** the board before each of the last WINDOW actions, and the board now */
function tail(t: Table): { lo: number; states: GameState[] } {
  const lo = Math.max(0, t.actions.length - WINDOW);
  let state = dealt(t);
  const states: GameState[] = [];
  for (let i = 0; i < t.actions.length; i++) {
    if (i >= lo) states.push(state);
    state = apply(state, t.actions[i]!).state;
  }
  states.push(state);
  return { lo, states };
}

/** the opening board, kept the first time a rewind is asked about (the engine never mutates a state) */
const opening = new WeakMap<Table, GameState>();
function dealt(t: Table): GameState {
  let s = opening.get(t);
  if (!s) { s = openingBoard(t); opening.set(t, s); }
  return s;
}

interface Cut { to: number; label: string; takes: string | null }

/**
 * Where a rewind may go back to: before each of the last few moves a player chose (not a
 * forced step, not a pass that was all a seat could do) made at a board everyone saw, and the
 * start of the hidden step that is open. Each is labelled with that move's public log line.
 */
export function tableCuts(t: Table, seat: number): Cut[] {
  if (tableFixesRefusal(t) !== null || !t.actions.length) return [];
  const { lo, states } = tail(t);
  const at = (i: number): GameState => states[i - lo]!;
  const len = t.actions.length;
  const names = t.seats.map(s => s.name);
  const chosen = (i: number): boolean => {
    const a = t.actions[i]!;
    if (a.type === 'amend') return false;
    const f = forcedAction(at(i));
    if (f && JSON.stringify(f) === JSON.stringify(a)) return false;
    return legalActions(at(i), a.seat).filter(x => x.type !== 'concede').length > 1;
  };
  const takes = (to: number): string | null => {
    let n = 0;
    for (let i = to; i < len; i++) if (chosen(i)) n++;
    return n ? `${n} move${n === 1 ? '' : 's'}` : null;
  };
  const cuts: Cut[] = [];
  const segNow = hiddenSegment(at(len));
  if (segNow !== null) {
    let start = len;
    while (start > lo && hiddenSegment(at(start - 1)) === segNow && at(start - 1).turn === at(len).turn) start--;
    if (start < len && start > lo) cuts.push({ to: start, label: `Back to the start of this step (${stepWords(at(start))})`, takes: takes(start) });
  }
  for (let i = len - 1; i >= lo && cuts.length < CUTS; i--) {
    // the start of an earlier step: the board everyone was shown when it opened
    const seg = hiddenSegment(at(i));
    if (i > lo && seg !== null && (seg !== hiddenSegment(at(i - 1)) || at(i).turn !== at(i - 1).turn)
      && !(segNow === seg && at(i).turn === at(len).turn) && !cuts.some(c => c.to === i)) {
      cuts.push({ to: i, label: `Back to the start of ${stepWords(at(i))}`, takes: takes(i) });
      continue;
    }
    if (seg !== null || !chosen(i)) continue;
    let line = '';
    try {
      const evs = apply(at(i), t.actions[i]!).events.filter(e => e.msg && visibleToSeat(e, seat));
      line = evs.length ? redactEvent(evs[0]!, seat, names).msg : '';
    } catch { continue; }
    cuts.push({ to: i, label: `Before ${line ? line.replace(/[.\s]+$/, '') : moveWords(t.actions[i]!, seat, names)}`, takes: takes(i) });
  }
  return cuts;
}

/** a move with no log line of its own (a pass), in words */
function moveWords(a: Action, seat: number, names: readonly string[]): string {
  const who = a.seat === seat ? 'you' : names[a.seat] ?? 'a player';
  const verb: Partial<Record<Action['type'], [string, string]>> = {
    passPriority: ['passed', 'passed'], declareBlocks: ['blocked', 'blocked'], declareAttack: ['attacked', 'attacked'],
  };
  const v = verb[a.type];
  return v ? `${who} ${a.seat === seat ? v[0] : v[1]}` : `${a.seat === seat ? 'your' : `${who}'s`} move`;
}

/** a hidden step, as a rewind's label names it */
function stepWords(s: GameState): string {
  const seg = hiddenSegment(s);
  const what = seg === 'plan' ? 'planning' : seg === 'haste' ? 'the haste step' : seg === 'deploy' ? 'deployment'
    : s.phase === 'battle' ? 'the attack declarations' : s.phase;
  return `turn ${s.turn}, ${what}`;
}

export type FixOutcome = { ok: true } | { ok: false; why: string };

/** `seat` proposes a fix; the caller tells the table */
export function proposeTableFix(t: Table, seat: number, req: { edit?: unknown; rewind?: unknown; reason?: unknown; takeBack?: unknown }, now = Date.now()): FixOutcome {
  const no = tableFixesRefusal(t);
  if (no !== null) return { ok: false, why: no };
  if (t.state!.players[seat]?.out) return { ok: false, why: 'you are out of this game' };
  const need = agreersFor(t, seat);
  if (!need.length) return { ok: false, why: 'there is nobody else at the table to agree' };
  const away = need.filter(i => !t.seats[i]!.socket);
  if (away.length) return { ok: false, why: `${away.map(i => t.seats[i]!.name).join(', ')} ${away.length === 1 ? 'is' : 'are'} not here to agree` };
  if (t.proposal) return { ok: false, why: 'a fix is already waiting for an answer' };
  const cool = (t.fixCooldown?.[seat] ?? 0) - now;
  if (cool > 0) return { ok: false, why: `your last fix was declined — wait ${Math.ceil(cool / 1000)}s` };
  const reason = typeof req.reason === 'string' ? req.reason.trim().slice(0, FIX_REASON_MAX) : '';
  const takeBack = req.takeBack === true;
  if (!takeBack && reason.length < 3) return { ok: false, why: 'say what went wrong — it is filed as a bug report' };
  let p: Pick<TableProposal, 'kind' | 'edit' | 'to' | 'what'>;
  if (req.rewind !== undefined) {
    const cut = tableCuts(t, seat).find(c => c.to === req.rewind);
    if (!cut) return { ok: false, why: 'that rewind is not on offer any more — open the fix again' };
    p = { kind: 'rewind', to: cut.to, what: `rewind: ${cut.label.charAt(0).toLowerCase()}${cut.label.slice(1)}${cut.takes ? ` (takes back ${cut.takes})` : ''}` };
  } else {
    const edit = sanitizeEdit(req.edit, t.seats.length);
    if (!edit) return { ok: false, why: 'that is not a fix this version knows' };
    const timing = editTiming(t);
    if (timing !== null) return { ok: false, why: timing };
    const problem = amendProblem(t.state!, seat, edit);
    if (problem !== null) return { ok: false, why: problem };
    try { apply(t.state!, { type: 'amend', seat, by: need[0]!, edit }); }
    catch (err) {
      if (err instanceof IllegalAction) return { ok: false, why: err.message };
      throw err;
    }
    p = { kind: 'edit', edit, what: amendText(t.state!, seat, edit) };
  }
  t.proposal = { ...p, id: ++seq, seat, reason, ...(takeBack ? { takeBack: true as const } : {}),
    at: t.actions.length, expires: now + FIX_PROPOSAL_MS, agreed: [] };
  return { ok: true };
}

/**
 * An answer to the open proposal: any other living player agrees or declines, the proposer
 * cancels. `applied` once the last yes is in and the fix has landed.
 */
export function answerTableFix(t: Table, seat: number, op: 'accept' | 'decline' | 'cancel', id: unknown, now = Date.now()):
  { ok: true; how: 'agreed' | 'applied' | 'declined' | 'cancelled'; proposal: TableProposal } | { ok: false; why: string } {
  const p = t.proposal;
  if (!p || p.id !== id) return { ok: false, why: 'that fix is no longer waiting for an answer' };
  const need = agreersFor(t, p.seat);
  if (op === 'cancel' ? seat !== p.seat : !need.includes(seat)) {
    return { ok: false, why: op === 'cancel' ? 'only the player who proposed it can cancel it' : 'the other players answer your proposal' };
  }
  if (now > p.expires) { t.proposal = null; return { ok: false, why: 'that fix ran out of time' }; }
  if (op !== 'accept') {
    t.proposal = null;
    if (op === 'decline') (t.fixCooldown ??= t.seats.map(() => 0))[p.seat] = now + FIX_COOLDOWN_MS;
    return { ok: true, how: op === 'decline' ? 'declined' : 'cancelled', proposal: p };
  }
  if (t.actions.length !== p.at) { t.proposal = null; return { ok: false, why: 'the board moved since it was proposed' }; }
  if (!p.agreed.includes(seat)) p.agreed.push(seat);
  if (need.some(i => !p.agreed.includes(i))) return { ok: true, how: 'agreed', proposal: p };
  t.proposal = null;
  const names = t.seats.map(s => s.name);
  const line = `🛠 Agreed fix: ${p.what} — proposed by ${names[p.seat]}, agreed by ${need.map(i => names[i]).join(', ')}.`;
  // an edit's line is the engine's own (apply.ts doAmend); a rewind's is this one
  if (p.kind === 'edit') {
    landFix(t, { type: 'amend', seat: p.seat, by: seat, edit: p.edit! } as Action);
  } else {
    rewindTable(t, p.to!, line);
  }
  return { ok: true, how: 'applied', proposal: p };
}

/** the sweep: a proposal past its time is dropped. True if one was. */
export function tableProposalExpired(t: Table, now = Date.now()): boolean {
  if (!t.proposal || now <= t.proposal.expires) return false;
  t.proposal = null;
  return true;
}

/** the options a seat's dialog is drawn from */
export function tableFixOptions(t: Table, seat: number): { why: string } | { rewinds: RewindOption[]; editWhy: string | null } {
  const no = tableFixesRefusal(t);
  if (no !== null) return { why: no };
  return { rewinds: tableCuts(t, seat), editWhy: editTiming(t) };
}
