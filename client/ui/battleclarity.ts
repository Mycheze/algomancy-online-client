/* Spec 27 §16: who is fighting, and whose cards are whose, at a table of three
 * or more. Three pieces, all keyed to each player's seat colour (--rgn0..3):
 *
 *  - every unit and stack item at a table glows in its controller's colour,
 *    and names them when hovered (the owner's pick on the design canvas: the
 *    glow and name tab, the name only on hover);
 *  - the battle bar over the board: whose region is being fought in, who
 *    invades, which regions come next, and every player's life;
 *  - a short moment when a new region's battle starts: the table from above,
 *    the defender lit, an arrow from each invader. A click skips it.
 */
import type { GameState, Seat } from '../engine/src/types.ts';
import { isTableGame } from './table.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** a seat's colour on an element of the bar or the moment */
const own = (seat: Seat, style = ''): string => ` data-own="${seat % 4}" style="--own: var(--rgn${seat % 4});${style}"`;
const nameOf = (s: GameState, seat: Seat, me: Seat | null): string => (seat === me ? 'You' : s.players[seat]?.name ?? `Seat ${seat + 1}`);

/** the attributes that mark a card as `controller`'s at a table; '' in a duel */
export function ownerAttrs(s: GameState | null | undefined, controller: Seat, me: Seat | null): string {
  if (!s || !isTableGame(s)) return '';
  return ` data-own="${controller % 4}" data-ownname="${esc(nameOf(s, controller, me))}"`;
}

/** the card zoom of a table's unit or stack item wears its owner's glow and name tab */
export function markZoomOwner(src: HTMLElement, copy: HTMLElement): void {
  const ownSeat = src.dataset['own'], name = src.dataset['ownname'];
  if (ownSeat === undefined || !name) return;
  copy.style.setProperty('--own', `var(--rgn${ownSeat})`);
  copy.dataset['own'] = ownSeat;
  const tab = document.createElement('span');
  tab.className = 'bcowntab';
  tab.textContent = name;
  tab.style.setProperty('--own', `var(--rgn${ownSeat})`);
  copy.appendChild(tab);
}

/**
 * Each player's mark on an avatar: their initial, or, where two share one ("Bo" and "Ben",
 * every "Bot …"), the initials of their words, then their first two letters — whatever tells
 * them apart.
 */
export function avatarMarks(names: readonly string[]): string[] {
  const clean = names.map(n => (n || '?').trim() || '?');
  const ways: ((n: string) => string)[] = [
    n => n.charAt(0),
    n => n.split(/\s+/).filter(Boolean).map(w => w.charAt(0)).join('').slice(0, 2),
    n => n.replace(/\s+/g, '').slice(0, 2),
  ];
  const out = clean.map(n => ways[0]!(n).toUpperCase());
  for (const way of ways.slice(1)) {
    // everyone in a clash moves on together, so "Bo" and "Ben" become BO and BE, not BO and B
    const clashing = out.map((m, i) => out.some((x, j) => j !== i && x === m));
    clean.forEach((n, i) => { if (clashing[i]) out[i] = way(n).toUpperCase(); });
  }
  return out;
}

/** whose home region `region` is */
const ownerOfRegion = (s: GameState, region: number): Seat | null => (s.regions[region]?.owner ?? null) as Seat | null;

/** the battle bar: who defends, who invades, what comes next, and everyone's life */
export function battleBarHtml(s: GameState, me: Seat | null): string {
  if (!isTableGame(s)) return '';
  const b = s.phase === 'battle' ? s.battle : null;
  const chip = (seat: Seat, cls: string, label: string): string =>
    `<span class="bcchip ${cls}"${own(seat)}>${label}</span>`;
  let fight = '';
  if (b) {
    const def = ownerOfRegion(s, b.region) ?? b.defender;
    const invaders = (b.attackers ?? [b.attacker]).filter(x => x !== def);
    const next = (s.battleQueue ?? []).filter(r => r !== b.region).map(r => ownerOfRegion(s, r)).filter((x): x is Seat => x !== null);
    fight = `<span class="bcfight">${chip(def, 'def', `${esc(def === me ? 'Your' : `${nameOf(s, def, me)}'s`)} region`)}
      ${invaders.length ? `<span class="bcvs">invaded by</span>${invaders.map(x => chip(x, 'inv', esc(nameOf(s, x, me)))).join('')}` : ''}</span>
      ${next.length ? `<span class="bcnext">then ${next.map(x => chip(x, 'nx', esc(x === me ? 'your region' : `${nameOf(s, x, me)}'s`))).join('')}</span>` : ''}`;
  }
  const present = b ? new Set<number>([b.defender, ...(b.attackers ?? [b.attacker])]) : null;
  const marks = avatarMarks(s.players.map(p => p.name));
  const lives = s.players.map((p, i) => {
    const seat = i as Seat;
    const away = p.out || (present !== null && !present.has(seat));
    return `<span class="bclife${seat === me ? ' me' : ''}${away ? ' away' : ''}"${own(seat)} title=""${esc(nameOf(s, seat, me))}${p.out ? ' · out' : ''}">
      <span class="bcav">${esc(marks[i]!)}</span><b>${p.out ? '—' : p.life}</b></span>`;
  }).join('');
  return `<div class="bcbar">${fight}<span class="bclives" aria-label="Life">${lives}</span></div>`;
}

// ── the moment between battles ─────────────────────────────────────────────

/** how long the moment stands before it goes by itself */
export const MOMENT_MS = 2400;

let lastKey = '';
let hideTimer: ReturnType<typeof setTimeout> | null = null;

/** where seat `seat` sits on the little table, you at the bottom, then clockwise */
function spot(s: GameState, seat: Seat, me: Seat): { x: number; y: number } {
  const n = s.players.length;
  const k = ((seat - me) % n + n) % n;
  const a = (90 + (k * 360) / n) * Math.PI / 180;
  return { x: 50 + 38 * Math.cos(a), y: 50 + 38 * Math.sin(a) };
}

export function momentHtml(s: GameState, me: Seat): string {
  const b = s.battle!;
  const def = ownerOfRegion(s, b.region) ?? b.defender;
  const invaders = (b.attackers ?? [b.attacker]).filter(x => x !== def);
  const rest = (s.battleQueue ?? []).filter(r => r !== b.region).length;
  const d = spot(s, def, me);
  const marks = avatarMarks(s.players.map(p => p.name));
  const seats = s.players.map((p, i) => {
    const seat = i as Seat;
    const at = spot(s, seat, me);
    const role = seat === def ? ' def' : invaders.includes(seat) ? ' inv' : ' off';
    return `<span class="bcseat${role}${p.out ? ' out' : ''}"${own(seat, `left:${at.x.toFixed(1)}%;top:${at.y.toFixed(1)}%`)}>
      <span class="bcav">${esc(marks[i]!)}</span><span class="bcname">${esc(nameOf(s, seat, me))}</span></span>`;
  }).join('');
  const arrows = invaders.map((x, i) => {
    const a = spot(s, x, me);
    return `<line x1="${a.x}" y1="${a.y}" x2="${(a.x + (d.x - a.x) * 0.78).toFixed(1)}" y2="${(a.y + (d.y - a.y) * 0.78).toFixed(1)}" class="bcarrow"${own(x, `animation-delay:${200 + i * 120}ms`)} pathLength="1"/>`;
  }).join('');
  const who = invaders.map((x, i) => `<b${own(x)}>${esc(x === me && i > 0 ? 'you' : nameOf(s, x, me))}</b>`).join(' and ');
  return `<div class="bcmoment" role="dialog" aria-label="The next battle">
    <div class="bcmap"><svg viewBox="0 0 100 100" aria-hidden="true">${arrows}</svg>${seats}</div>
    <div class="bcwords">
      <span class="bcstep">${rest ? `${rest} more after this` : 'Last battle this turn'}</span>
      <span class="bcregion"${own(def)}>${esc(def === me ? 'Your' : `${nameOf(s, def, me)}'s`)} region</span>
      ${who ? `<span class="bcinv">${who} invade${invaders.length === 1 && invaders[0] !== me ? 's' : ''}</span>` : ''}
    </div>
  </div>`;
}

/**
 * After a paint: a battle that has just moved to a new region gets its moment.
 * Shown once per region per turn; a click anywhere, or 2.4 s, ends it.
 */
export function noteBattle(s: GameState | null | undefined, me: Seat | null): void {
  if (!s || me === null || !isTableGame(s) || s.phase !== 'battle' || !s.battle) { if (s && s.phase !== 'battle') lastKey = ''; return; }
  const key = `${s.turn}:${s.battle.region}`;
  if (key === lastKey) return;
  lastKey = key;
  if (typeof document === 'undefined') return;
  document.querySelector('.bcmoment')?.remove();
  const host = document.createElement('div');
  host.innerHTML = momentHtml(s, me);
  const el = host.firstElementChild as HTMLElement | null;
  if (!el) return;
  document.body.appendChild(el);
  const end = (): void => { el.classList.add('leaving'); setTimeout(() => el.remove(), 250); };
  el.addEventListener('pointerdown', end, { once: true });
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(end, MOMENT_MS);
}
