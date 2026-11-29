/* THE MULTIPLAYER BOARD'S OWN PIECES (spec client/docs/27-multiplayer.md §14.5).
 *
 * A table game draws the regions board for you and ONE opponent at a time,
 * the one in focus, and every other player as a small info panel in the seat
 * strip above it; a click on a panel brings that player's board into the top
 * half (owner, 2026-11-29: "regions/players that don't matter … can be
 * entirely collapsed down to just a small little info panel for the player
 * which can be clicked to expand their board"). Battle chooses the focus
 * itself: the region being fought in.
 *
 * Declaring attacks (CR 905.2) swaps the top half for your two neighbours'
 * regions, side by side, and you move your units INTO the one you attack
 * (owner: "those opponents should have their regions expanded so you
 * physically drag or move your units into that area"): drag a unit there, or
 * click it and then click the region.
 *
 * Pure HTML builders over the redacted view; main.ts owns the paint and the
 * clicks, and calls back here with the state it has.
 */
import type { Entity, EntityId, GameState, Seat } from '../engine/src/types.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** a table game: three or more seats */
export function isTableGame(s: GameState | null | undefined): boolean {
  return !!s && s.players.length > 2;
}

/** the seats still in, clockwise from `from` */
function ring(s: GameState, from: Seat): Seat[] {
  const n = s.players.length;
  const out: Seat[] = [];
  for (let i = 0; i < n; i++) { const x = ((from + i) % n) as Seat; if (!s.players[x]!.out) out.push(x); }
  return out;
}
export function leftOf(s: GameState, seat: Seat): Seat { return ring(s, seat).filter(x => x !== seat)[0] ?? seat; }
export function rightOf(s: GameState, seat: Seat): Seat { const r = ring(s, seat).filter(x => x !== seat); return r[r.length - 1] ?? seat; }

/** every other player still in, clockwise from your left */
export function opponentsInOrder(s: GameState, me: Seat): Seat[] {
  return ring(s, leftOf(s, me)).filter(p => p !== me);
}

// ── focus ────────────────────────────────────────────────────────────────

let picked: Seat | null = null;
export function pickFocus(seat: Seat): void { picked = seat; }

/** whose board is in the top half: the battle's region when one is being
 * fought, else the player last clicked, else your left neighbour */
export function tableFocus(s: GameState, me: Seat): Seat {
  const b = s.phase === 'battle' ? s.battle : null;
  if (b) {
    if (b.defender !== me) return b.defender;
    const atk = b.attackers ?? [b.attacker];
    return picked !== null && atk.includes(picked) ? picked : atk[0]!;
  }
  if (picked !== null && picked !== me && !s.players[picked]?.out) return picked;
  return leftOf(s, me);
}

/** the battle whose folded region was opened by its player (one battle at a time) */
let openedFor = '';
const stageKey = (s: GameState): string => `${s.turn}:${s.battle?.region ?? ''}`;
export function stageOpen(s: GameState): boolean { return openedFor === stageKey(s); }
export function openStage(s: GameState): void { openedFor = stageKey(s); }

// ── the seat strip ───────────────────────────────────────────────────────

/** a seat's region colour, for the pieces drawn in it (the board's --rgn0…3) */
const seatVar = (p: Seat): string => `--seat: var(--rgn${p})`;

function where(s: GameState, me: Seat, p: Seat): string {
  const l = leftOf(s, me), r = rightOf(s, me);
  if (p === l && p === r) return 'neighbour';
  if (p === l) return '◀ your left';
  if (p === r) return 'your right ▶';
  return 'across';
}

function status(s: GameState, p: Seat): { txt: string; cls: string } {
  const pl = s.players[p]!;
  if (pl.out) return { txt: `out${pl.place ? ` · ${ordinal(pl.place)}` : ''}`, cls: 'out' };
  if (s.phase === 'gameover') return { txt: pl.place === 1 ? 'winner' : ordinal(pl.place ?? 0), cls: pl.place === 1 ? 'done' : 'wait' };
  if (s.phase === 'planning') {
    if (s.draftDone && !s.draftDone[p]) return { txt: 'drafting', cls: 'wait' };
    if (s.bottomDone && !s.bottomDone[p]) return { txt: 'drawing', cls: 'wait' };
    if (s.hasteDone) return { txt: 'haste', cls: 'wait' };
    return s.planningDone[p] ? { txt: 'done', cls: 'done' } : { txt: 'planning', cls: 'wait' };
  }
  if (s.phase === 'deploy') return s.deployDone?.[p] ? { txt: 'done', cls: 'done' } : { txt: 'deploying', cls: 'wait' };
  if (s.phase === 'battle') {
    if (s.intents) return s.intents[p] ? { txt: 'locked', cls: 'lock' } : { txt: 'deciding', cls: 'wait' };
    const b = s.battle;
    if (s.priority === p) return { txt: 'priority', cls: 'pri' };
    if (b?.defender === p) return { txt: 'defending', cls: 'wait' };
    if ((b?.attackers ?? (b ? [b.attacker] : [])).includes(p)) return { txt: 'attacking', cls: 'wait' };
    return { txt: 'not in this battle', cls: 'quiet' };
  }
  return { txt: '', cls: 'wait' };
}

/** spec §12: a player whose connection has gone is waited on for a while, then played for */
function seatStatus(s: GameState, p: Seat, here: readonly boolean[]): { txt: string; cls: string } {
  const pl = s.players[p]!;
  return here[p] === false && !pl.out && s.phase !== 'gameover' ? { txt: `away · ${status(s, p).txt}`, cls: 'away' } : status(s, p);
}

/** what the seat strip would have said about a player who is on screen instead: where they
 *  sit, the initiative, and what they are doing — for the head of their own column or region */
export function seatHeadHtml(s: GameState, me: Seat, p: Seat, here: readonly boolean[] = []): string {
  const st = seatStatus(s, p, here);
  const ip = s.initiative === p ? '<span class="mpip" title="Initiative">initiative</span>' : '';
  return `<span class="mphead" style="${seatVar(p)}"><span class="mpwhere">${where(s, me, p)}</span>${ip}<span class="mpst ${st.cls}">${esc(st.txt)}</span></span>`;
}

export function ordinal(n: number): string { return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`; }

/** CR 900.4b: one panel per other player, clockwise from your left, the one in focus lit */
export function seatStripHtml(s: GameState, me: Seat, focus: Seat, here: readonly boolean[] = [], shown: readonly Seat[] = []): string {
  // a player already on screen is not repeated here: the strip is for the ones who are not
  const others = ring(s, leftOf(s, me)).filter(p => p !== me && !shown.includes(p));
  const outs = s.players.filter(p => p.out && p.seat !== me).map(p => p.seat);
  if (!others.length && !outs.length) return '';
  const chip = (p: Seat): string => {
    const pl = s.players[p]!;
    const st = seatStatus(s, p, here);
    const units = Object.values(s.entities).filter(u => u.kind === 'unit' && u.controller === p && !u.absent).length;
    const open = pl.resources.filter(r => r.state === 'open').length;
    const ip = s.initiative === p ? '<span class="mpip" title="Initiative">initiative</span>' : '';
    return `<button class="mpseat${p === focus ? ' on' : ''}${pl.out ? ' gone' : ''}" style="${seatVar(p)}" data-btn="tfocus" data-p="${p}"
        aria-pressed="${p === focus}" title="${pl.out ? '' : 'Show their board'}">
      <span class="mpdot"></span><span class="mpname">${esc(pl.name)}</span>
      <span class="mpwhere">${pl.out ? '' : where(s, me, p)}</span>${ip}
      <span class="mplife">♥ ${pl.life}</span>
      <span class="mpcount">${pl.hand.length} in hand · ${units} unit${units === 1 ? '' : 's'} · ${open} open</span>
      <span class="mpst ${st.cls}">${esc(st.txt)}</span>
    </button>`;
  };
  return `<div class="mpstrip" role="group" aria-label="The other players">${[...others, ...outs].map(chip).join('')}</div>`;
}

/** spec 27 §9: everyone's placing, first to last, you marked */
export function placingsHtml(s: GameState, me: Seat): string {
  const rows = s.players.filter(p => p.place).sort((a, z) => a.place! - z.place!);
  return `<span class="mpplaces">${rows.map(p => `<span class="mpplace${p.seat === me ? ' me' : ''}" style="${seatVar(p.seat)}">${ordinal(p.place!)} ${esc(p.name)}${p.seat === me ? ' (you)' : ''}</span>`).join('')}</span>`;
}

/** how long a table may wait on you before the bar offers to make the move for you */
const WAIT_HELP_MS = 30_000;
let waitKey = '', waitSince = 0, waitShown = false;
/**
 * Spec 27: has this seat been the one the table waits on, with the same moves open, for long
 * enough that its screen may be the problem? `edge` is true only the first time it turns true,
 * so the caller repaints once.
 */
export function waitedLong(s: GameState, legal: readonly { type: string }[], edge = false): boolean {
  const live = legal.filter(a => a.type !== 'concede');
  const key = live.length ? `${s.actionCount}:${live.length}` : '';
  if (key !== waitKey) { waitKey = key; waitSince = Date.now(); waitShown = false; }
  const long = !!key && Date.now() - waitSince >= WAIT_HELP_MS;
  if (!edge) return long;
  if (long && !waitShown) { waitShown = true; return true; }
  return false;
}

/** the opponents the board itself shows right now, so the strip need not repeat them: both
 *  neighbours while declaring, everyone in the split top half, else the board in focus */
export function onScreen(s: GameState, me: Seat, focus: Seat, declaring: boolean): Seat[] {
  if (declaring) return [leftOf(s, me), rightOf(s, me)];
  const b = s.phase === 'battle' || s.phase === 'gameover' ? s.battle : null;
  const others = opponentsInOrder(s, me);
  return others.length > 1 && !b ? others : [focus];
}

// ── intents: moving units into a neighbour's region ──────────────────────

const plan = new Map<EntityId, Seat>();
let carrying: EntityId | null = null;
let planTurn = -1;

/** the intents step is open and this seat has not locked */
export function intentsOpen(s: GameState, me: Seat): boolean {
  return s.phase === 'battle' && !!s.intents && s.intents[me] === null && !s.players[me]!.out;
}

function mine(s: GameState, me: Seat): Entity[] {
  const home = s.regions.findIndex(r => r.owner === me);
  return Object.values(s.entities)
    .filter(u => (u.kind === 'unit' || u.kind === 'spellToken') && u.controller === me && u.region === home && !u.absent)
    .sort((a, z) => (a.kind === z.kind ? a.id - z.id : a.kind === 'unit' ? -1 : 1));
}

/** keep the plan to this turn's own units, and tokens only where a unit goes (CR 604.2c) */
function tidy(s: GameState, me: Seat): void {
  if (planTurn !== s.turn) { plan.clear(); carrying = null; planTurn = s.turn; }
  const ids = new Set(mine(s, me).map(u => u.id));
  for (const id of [...plan.keys()]) if (!ids.has(id)) plan.delete(id);
  for (const [id, to] of [...plan]) {
    if (s.entities[id]?.kind !== 'spellToken') continue;
    const escort = [...plan].some(([u, t]) => t === to && s.entities[u]?.kind === 'unit');
    if (!escort) plan.delete(id);
  }
}

/** move unit `id` to attack `to`, or home (`to` null) */
export function setIntent(s: GameState, me: Seat, id: EntityId, to: Seat | null): void {
  if (to === null || to === me) plan.delete(id); else plan.set(id, to);
  carrying = null;
  tidy(s, me);
}
export function carry(id: EntityId | null): void { carrying = carrying === id ? null : id; }
export function carried(): EntityId | null { return carrying; }

export function intentsAction(s: GameState, me: Seat): { type: 'declareIntents'; seat: Seat; sends: { id: EntityId; to: Seat }[] } {
  tidy(s, me);
  return { type: 'declareIntents', seat: me, sends: [...plan].map(([id, to]) => ({ id, to })) };
}

/** a one-line summary of the plan, for the prompt bar */
export function intentsSummary(s: GameState, me: Seat): string {
  tidy(s, me);
  const by = new Map<Seat, number>();
  for (const [id, to] of plan) if (s.entities[id]?.kind === 'unit') by.set(to, (by.get(to) ?? 0) + 1);
  if (!by.size) return 'Everything stays home.';
  return [...by].map(([to, n]) => `${n} unit${n === 1 ? '' : 's'} at ${esc(s.players[to]!.name)}`).join(', ') + '.';
}

/** who the table is waiting on right now, by name (not `me`) */
export function waitingOn(s: GameState, me: Seat): string[] {
  const live = s.players.filter(p => !p.out && p.seat !== me);
  const b = s.battle;
  let who: number[] = [];
  if (s.phase === 'planning') {
    who = live.filter(p => (s.draftDone && !s.draftDone[p.seat]) || (s.bottomDone && !s.bottomDone[p.seat])
      || (!s.hasteDone && !s.planningDone[p.seat])).map(p => p.seat);
  } else if (s.phase === 'deploy') who = live.filter(p => !s.deployDone?.[p.seat]).map(p => p.seat);
  else if (s.phase === 'battle' && s.intents) who = live.filter(p => !s.intents![p.seat]).map(p => p.seat);
  else if (b?.step === 'declare') who = (b.attackers ?? [b.attacker]).filter(x => x !== me && !b.declared?.includes(x));
  else if (b?.step === 'blocks') who = b.defender === me ? [] : [b.defender];
  else if (s.priority !== null && s.priority !== me) who = [s.priority];
  return who.map(x => s.players[x]!.name);
}

/** everyone still deciding, for the prompt bar */
export function deciding(s: GameState, me: Seat): string[] {
  return (s.intents ?? []).map((p, x) => (!p && x !== me && !s.players[x]!.out ? s.players[x]!.name : null))
    .filter((x): x is string => !!x);
}

/**
 * The top half while you declare: each neighbour's region as a drop zone,
 * their units small for reading, your attackers large where you sent them;
 * below it, your own region with what stays home.
 */
export function intentsBoardHtml(s: GameState, me: Seat, card: (u: Entity, carriedNow: boolean) => string, here: readonly boolean[] = []): string {
  tidy(s, me);
  const L = leftOf(s, me), R = rightOf(s, me);
  const targets = L === R ? [L] : [L, R];
  // what defends there: their units and their spell tokens, read before you commit
  const theirs = (p: Seat): string => Object.values(s.entities)
    .filter(u => (u.kind === 'unit' || u.kind === 'spellToken') && u.controller === p && !u.absent
      && u.region === s.regions.findIndex(r => r.owner === p))
    .sort((a, z) => (a.kind === z.kind ? a.id - z.id : a.kind === 'unit' ? -1 : 1))
    .map(u => `<div class="mpmini">${card(u, false)}</div>`).join('');
  // pick a unit up (click or drag), put it down in a region; staying home is doing nothing
  const unit = (u: Entity): string =>
    `<div class="mpunit${carrying === u.id ? ' carrying' : ''}" draggable="true" data-btn="tcarry" data-id="${u.id}"
      title="${carrying === u.id ? 'now click a region to send it there' : 'click, then click a region (or drag it there)'}">${card(u, carrying === u.id)}</div>`;
  const zone = (p: Seat): string => {
    const sent = mine(s, me).filter(u => plan.get(u.id) === p);
    const pow = sent.filter(u => u.kind === 'unit').length;
    return `<section class="mpzone${carrying !== null ? ' armed' : ''}" style="${seatVar(p)}" data-btn="tdrop" data-to="${p}" aria-label="Attack ${esc(s.players[p]!.name)}">
      <div class="mpzonehead"><span class="mpdot"></span><b>${p === L ? '◀ ' : ''}${esc(s.players[p]!.name)}${p === R && L !== R ? ' ▶' : ''}</b>
        ${seatHeadHtml(s, me, p, here)}<span class="mpzonemeta">♥ ${s.players[p]!.life} · ${pow ? `${pow} of yours attacking here` : carrying !== null ? 'click to attack here' : 'drop units here to attack'}</span></div>
      <div class="mptheirs">${theirs(p) || '<span class="mpempty">nothing in play</span>'}</div>
      <div class="mpsent">${sent.map(unit).join('')}</div>
    </section>`;
  };
  const home = mine(s, me).filter(u => !plan.has(u.id));
  return `<div class="mpintents">
    <div class="mpzones">${targets.map(zone).join('')}</div>
    <section class="mphome${carrying !== null ? ' armed' : ''}" style="${seatVar(me)}" data-btn="tdrop" data-to="${me}" aria-label="Stay home">
      <div class="mpzonehead"><b>Stays home and blocks</b><span class="mpzonemeta">${carrying !== null ? 'click here to keep it home' : 'click a unit, then a region above (or drag it there); anything left here stays home'}</span></div>
      <div class="mpsent">${home.map(unit).join('') || `<span class="mpempty">${mine(s, me).length ? 'everything is attacking' : 'you have no units to attack with'}</span>`}</div>
    </section>
  </div>`;
}

/** drag a unit between the zones; `changed` repaints */
export function installIntentDrag(getState: () => GameState | null, me: () => Seat | null, changed: () => void): void {
  document.addEventListener('dragstart', e => {
    const el = (e.target as HTMLElement).closest?.('.mpunit') as HTMLElement | null;
    if (!el || !e.dataTransfer) return;
    e.dataTransfer.setData('text/plain', el.dataset['id'] ?? '');
    e.dataTransfer.effectAllowed = 'move';
  });
  document.addEventListener('dragover', e => {
    if ((e.target as HTMLElement).closest?.('[data-btn="tdrop"]')) e.preventDefault();
  });
  document.addEventListener('drop', e => {
    const zone = (e.target as HTMLElement).closest?.('[data-btn="tdrop"]') as HTMLElement | null;
    const s = getState(), seat = me();
    if (!zone || !s || seat === null) return;
    e.preventDefault();
    const id = Number(e.dataTransfer?.getData('text/plain'));
    if (!Number.isFinite(id) || !s.entities[id]) return;
    setIntent(s, seat, id, Number(zone.dataset['to']));
    changed();
  });
}

// ── the waiting table ─────────────────────────────────────────────────────

export interface TableLobby {
  table: true; code: string; size: number; mode: string; competitive: boolean;
  seats: { name: string; bot: boolean; here: boolean }[]; host: boolean;
}

export function isTableLobby(w: unknown): w is TableLobby {
  return !!w && typeof w === 'object' && (w as { table?: unknown }).table === true;
}

export function tableLobbyHtml(w: TableLobby): string {
  const link = `${location.origin}/?room=${encodeURIComponent(w.code)}`;
  const rows = Array.from({ length: w.size }, (_, i) => {
    const s = w.seats[i];
    return `<li class="mplobbyseat${s ? '' : ' open'}">${s ? `${esc(s.name)}${s.bot ? ' <span class="mptag">bot</span>' : ''}${!s.bot && !s.here ? ' <span class="mptag">away</span>' : ''}` : 'open seat'}</li>`;
  }).join('');
  return `<div class="mplobby">
    <h2>Free-for-all table · ${w.size} players</h2>
    <p class="mplobbysub">${w.mode === 'draft' ? 'Live draft' : 'Shared deck'} · ${w.competitive ? 'Competitive' : 'Casual'} rules</p>
    <p>Table code <b class="mpcode">${esc(w.code)}</b> — share <a href="${esc(link)}">${esc(link)}</a></p>
    <ol class="mplobbyseats">${rows}</ol>
    <p class="mplobbysub">Waiting for every seat to fill.</p>
  </div>`;
}

// ── the ready-up room (server/pregame.ts) ─────────────────────────────────

export interface PregameView {
  pregame: true; code: string; mode: string; competitive: boolean; max: number;
  players: { name: string; ready: boolean; you: boolean; deck?: boolean }[];
  host: boolean; blocked: string | null;
  /** this browser's seat key (server/pregame.ts), and whether its name may be changed here */
  key?: string; named?: boolean; asked?: string;
}

const KEY = (code: string): string => `algoSeatKey:${code.toUpperCase()}`;
/** the seat key a ready-up room gave this browser: a reload, or the table it starts, takes it back */
export function rememberKey(code: string, key: string): void {
  try { localStorage.setItem(KEY(code), key); } catch { /* private window: a reload is seated by name */ }
}
export function seatKey(code: string): string | null {
  try { return code ? localStorage.getItem(KEY(code)) : null; } catch { return null; }
}

export function isPregame(w: unknown): w is PregameView {
  return !!w && typeof w === 'object' && (w as { pregame?: unknown }).pregame === true;
}

/** spec 27: the room before it starts — two players make a duel, three or four a free-for-all */
export function pregameHtml(w: PregameView, err = '', deckPicker = ''): string {
  const link = `${location.origin}/?room=${encodeURIComponent(w.code)}`;
  const me = w.players.find(p => p.you);
  const n = w.players.length;
  const kind = n <= 2 ? 'a duel' : `a ${n}-player free-for-all`;
  const rows = Array.from({ length: w.max }, (_, i) => {
    const p = w.players[i];
    if (!p) return `<li class="mplobbyseat open">open seat</li>`;
    const deck = p.deck === false ? ' <span class="mptag">no deck yet</span>' : '';
    return `<li class="mplobbyseat${p.ready ? ' ready' : ''}">${esc(p.name)}${p.you ? ' <span class="mptag">you</span>' : ''}${i === 0 ? ' <span class="mptag">host</span>' : ''}${deck}
      <span class="mpready">${p.ready ? 'ready ✓' : 'not ready'}</span></li>`;
  }).join('');
  const readyBtn = me
    ? `<button class="btn${me.ready ? '' : ' primary'}" data-btn="tready" data-on="${me.ready ? '0' : '1'}">${me.ready ? 'Not ready' : 'Ready'}</button>`
    : '';
  const nameBox = me && w.named !== false
    ? `<label class="mpname-in">Your name <input id="tname" maxlength="24" value="${esc(w.asked ?? me.name)}" autocomplete="off">
        <button class="btn" data-btn="tname">Change</button></label>`
    : '';
  const start = w.host
    ? `<button class="btn primary" data-btn="tstart"${w.blocked ? ' disabled' : ''} title="${esc(w.blocked ?? '')}">Start ${kind}</button>`
    : `<span class="mplobbysub">${w.blocked ? esc(w.blocked[0]!.toUpperCase() + w.blocked.slice(1)) + '.' : 'Waiting for the host to start.'}</span>`;
  return `<div class="mplobby">
    <h2>Room ${esc(w.code)}</h2>
    <p class="mplobbysub">${w.mode === 'constructed' ? 'Constructed' : 'Live draft'} · ${w.competitive ? 'Competitive' : 'Casual'} rules ·
      two players make a duel, three or four a free-for-all</p>
    <p>Share <a href="${esc(link)}">${esc(link)}</a> or the code <b class="mpcode">${esc(w.code)}</b></p>
    <ol class="mplobbyseats">${rows}</ol>
    ${nameBox}
    ${deckPicker && me ? `<div class="mpdeck">${deckPicker}
      <button class="btn${me.deck ? '' : ' primary'}" data-btn="tdeck">${me.deck ? 'Bring this deck instead' : 'Bring this deck'}</button></div>` : ''}
    <div class="mplobbybar">${readyBtn}${start}</div>
    ${err ? `<p class="mplobbyerr">${esc(err)}</p>` : ''}
  </div>`;
}
