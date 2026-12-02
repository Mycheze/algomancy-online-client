/**
 * BL-21 — WHAT YOUR OPPONENT DID, READ AT A GLANCE.
 *
 * The owner, 2026-08-25:
 *
 *   "I mean when you see what your opponent did, it's very hard to actually
 *    read. It's getting overly cluttered and verbose and doesn't actually show
 *    the mods they do, that sort of thing. After dismissing it, there's also a
 *    weird flurry of their stack and abilities, which is weird and rudundant
 *    there."
 *
 * Three complaints. This module answers the first two; the third is a hold in
 * `ui/main.ts` and has nothing to do with what the surface says.
 *
 * ── ⚠ THE MEASUREMENT, because the first complaint is worse than it sounds ──
 *
 * A deployment of two Good Whales with a Hooba-Lin augmented onto the first
 * one produced exactly ONE row on screen:
 *
 *   Good Whale | Player 2 spawns Good Whale, Hooba-Lin targets Good Whale,
 *                Hooba-Lin augments Good Whale (Player 2's) — it is now
 *                Unstable, Player 2 spawns Good Whale.
 *
 * That is not merely verbose, it is WRONG: the last clause is a DIFFERENT Good
 * Whale, folded into the first one's row. And Hooba-Lin — the mod he is asking
 * to see — has no scan anywhere on the surface.
 *
 * Both come from the same cause. The old grouping ran `findCardName` over the
 * message PROSE and grouped consecutive messages that produced the same name,
 * and `findCardName` returns the LONGEST card name in the string. So a
 * two-word host ("Good Whale") outranks a one-word mod ("Hooba-Lin") in every
 * message that mentions both, and two units with the same card name are one
 * group by construction.
 *
 * ── SO THIS READS THE STRUCTURE, NOT THE PROSE ────────────────────────
 *
 * Every event the reveal carries already says who it is about, in `data`, and
 * it survives redaction to the opponent intact — measured, not assumed:
 *
 *   spawned     { seat, unit, region, card, from }
 *   targeted    { unit, region }
 *   modApplied  { host, mod, appliedAs }
 *
 * `unit`/`host` is the row, `mod` is the chip on it. Two Good Whales are two
 * different entity ids and therefore two rows, whatever they are called; a mod
 * is named by `data.mod` and cannot be outranked by anything.
 *
 * ⚠ THE PROSE FALLBACK IS STILL HERE AND MUST STAY. Not every line carries a
 * subject: a SPELL has no entity to be about, so "Rashi plays Biotoxicity."
 * carries none — and dropping the prose key would have taken the spell's own
 * scan off the surface. A line with no subject and no card name at all becomes
 * a `note`, which is still shown. **A reveal that silently drops what it does
 * not understand is worse than a verbose one**, because the failure is
 * invisible: you cannot tell a segment where nothing happened from one this
 * module could not read. `217-reveal-rows.test.ts` §4 is that claim, over
 * every event type the engine can emit.
 *
 * ── ⚠ AND THE OLDER REPORT THIS MUST NOT UNDO ─────────────────────────
 *
 * This is the SECOND time the owner has complained about this surface. Round 8,
 * with a screenshot of one Biotoxicity filling the whole interstitial:
 *
 *   "single cards create 5, full sized entries […] it's good to show the full
 *    chain of events, but they don't need to take up so much space."
 *
 * `groupReveal` was that fix, and it over-corrected into folding everything
 * that shared a name into ONE row — which is the bug being fixed now. So the
 * rule here has to satisfy both reports at once, and one row per entity does
 * NOT: a spell that makes three tokens makes three entities, and three
 * full-sized rows is round 8, filed again.
 *
 * The rule that satisfies both: **a row is one entity, and then adjacent rows
 * for the SAME CARD merge — unless one of them carries a mod.** A mod is what
 * makes a copy individual; without one, two copies of a card side by side are
 * one beat and are counted rather than repeated. Three Poison tokens collapse
 * to "Poison ×3"; a Good Whale wearing Hooba-Lin never merges with the plain
 * Good Whale deployed after it, because the chip would then appear to be on
 * both. `217` §2 holds the new rule and re-runs round 8's own fixture.
 */
import { findCardName } from './inspect.ts';
import type { CardName, EngineEvent, EntityId } from '../engine/src/types.ts';

/** one card on the reveal surface: a scan, its mods, and whatever else was
 * said about it */
export interface RevealRow {
  /** the card to draw a scan of */
  card: CardName;
  /** the entities this row stands for. Empty when the row came from prose (a
   * spell, which is not an entity) — `id` below is what the surface hovers. */
  ids: EntityId[];
  /** how many things it stands for: 1, or the size of a merged run */
  count: number;
  /** mods applied to it during the segment — the thing the report
   * asked for by name, on the card it was applied to */
  mods: { card: CardName; how: string }[];
  /** the lines about this card that the scan and the chips do not already
   * say. `times` collapses a RUN of the same message — an effect that fires
   * once per target narrates itself once per target, and three identical
   * sentences in a row are the verbosity being removed, not a shorter form of
   * it. (This is `ui/inspect.ts::joinMessages`'s rule, kept when the prose
   * grouping around it was deleted.) */
  lines: { text: string; times: number }[];
}

/** the entity a row's scan should preview, if it has one */
export const rowId = (row: RevealRow): EntityId | undefined => row.ids[0];

export interface RevealView {
  rows: RevealRow[];
  /** every line that belongs to no card on the board — kept, never dropped */
  notes: string[];
}

/**
 * WHICH ENTITY an event is about, or null. `unit` and `host` are the two
 * spellings the engine uses for "the thing this happened to"; nothing else is
 * guessed at, and a type that starts carrying a third lands in `notes` rather
 * than being silently mis-filed.
 */
function subjectOf(ev: EngineEvent): EntityId | null {
  const d = ev.data;
  if (!d) return null;
  for (const key of ['unit', 'host'] as const) {
    const v = d[key];
    if (typeof v === 'number') return v as EntityId;
  }
  return null;
}

/**
 * The lines a row does NOT need to print, because the row already SHOWS them:
 *
 *   · `modApplied`  — the chip names the mod, the host and how it was applied,
 *                     so the sentence saying the same thing is pure repetition.
 *   · `stackPushed` — "X → stack." The row IS the card; that it went via the
 *                     stack is plumbing, the same curtain the log panel draws
 *                     (`LOG_PLUMBING` in ui/main.ts).
 *   · `resolved`    — "Resolving X:" — the third mention of the same card on
 *                     its way off the stack. The effect lines that follow are
 *                     the whole point, and they stay.
 *
 * So a play reads as ONE beat: the card, then what it did — "plays X" over
 * "did Y" — instead of plays / onto the stack / resolving / did Y. The owner's
 * words (2026-09-05): it "can be shortcut to just 'Plays X and does Y' rather
 * than spelling every tiny thing out."
 *
 * Everything else keeps its line, and `spawned` DELIBERATELY does — its text
 * carries things the scan does not, the token counter count among them
 * ("creates a Poison 1"), and trading a real fact for one less line is not a
 * readability win. This is a rule about EVENT TYPES, not about wording: no
 * message is parsed, edited or matched against, so a rephrasing upstream
 * cannot turn it into a silent drop. (The one exception is the `→ stack`
 * suffix on a `spellPlayed` line, trimmed by `playLine` below — a suffix,
 * not a match, and the line survives whatever else it says.)
 */
const SHOWN_BY_THE_ROW = new Set(['modApplied', 'stackPushed', 'resolved', 'targeted']);

/* ── the summary, not the log ─────────────────────────────────────────
 *
 * The owner, 2026-09-05, on eleven "pays 1 life — the cost of Flesh Tithe" /
 * "loses 1 life (Flesh Tithe (cost)) → 17." pairs in a row: "That's
 * unreadable. It can't just be a log. It has to be 'mycheze played Flesh
 * Tithe (X = 11). mycheze lost 11 life → 8 life remaining'." So three folds,
 * all on STRUCTURE first and wording second:
 *
 *   1. a run of `lifeLost` events for one seat from one source is one loss
 *      (their `n`s summed, the last one's total kept), and the "pays N life —
 *      the cost of X" line that narrates each instalment is dropped once the
 *      loss says it;
 *   2. "X: X = 11 (…)" folds into the play line as "(X = 11)";
 *   3. the whole surface reads in the past tense, because it is what the
 *      opponent DID while you could not see — `pastTense` below is a small,
 *      pinned verb table applied to the verb after the actor, never a rewrite
 *      of the sentence.
 */

const PAY_LIFE = /^(.+?) pays (\d+) life — the cost of (.+)\.$/;
const LOST_LIFE = /^(.+?) loses (\d+) life \((.+)\) → (-?\d+)\.$/;

/** the life-cost fold — a pre-pass over the events, before any row exists */
export function foldLifeRuns(events: readonly EngineEvent[]): EngineEvent[] {
  const out: EngineEvent[] = [];
  let i = 0;
  while (i < events.length) {
    const ev = events[i]!;
    const seat = ev.type === 'lifeLost' ? ev.data?.['seat'] : undefined;
    const why = ev.type === 'lifeLost' ? ev.data?.['why'] : undefined;
    const payOf = ev.type === 'info' ? PAY_LIFE.exec(ev.msg) : null;
    if (!(typeof seat === 'number' && typeof why === 'string') && !payOf) { out.push(ev); i++; continue; }
    // the run: lifeLost events sharing (seat, why), and the pay lines for that
    // same source, in any interleaving
    const source = payOf ? payOf[3]! : (why as string).replace(/ \(cost\)$/, '');
    let j = i, total = 0, last: EngineEvent | null = null, losses = 0;
    for (; j < events.length; j++) {
      const e = events[j]!;
      if (e.type === 'lifeLost' && e.data?.['why'] === `${source} (cost)` || (e.type === 'lifeLost' && e.data?.['why'] === why && seat !== undefined && e.data?.['seat'] === seat)) {
        total += Number(e.data?.['n'] ?? 0); last = e; losses++; continue;
      }
      if (e.type === 'info' && PAY_LIFE.exec(e.msg)?.[3] === source) continue;
      break;
    }
    if (!last) { out.push(ev); i++; continue; }          // pay lines with no loss behind them: keep as they were
    if (losses === 1 && j === i + 1) { out.push(last); i = j; continue; }
    const m = LOST_LIFE.exec(last.msg);
    out.push({
      ...last,
      msg: m ? `${m[1]} loses ${total} life (${m[3]}) → ${m[4]}.` : last.msg,
      data: { ...(last.data ?? {}), n: total, folded: losses },
    } as EngineEvent);
    i = j;
  }
  return out;
}

/** present → past for the verb right after the actor. A TABLE plus one rule,
 *  not a conjugator: the regular verbs are listed in the present and made past
 *  by the rule, the irregular ones are spelled out, and a verb in neither is
 *  left alone. (Listed in the PRESENT on purpose: ui/test/244 reads any quoted
 *  past form that is also an EventType name as this file consuming that
 *  event, comments included.) */
const REGULAR = new Set(['plays', 'gains', 'spawns', 'creates', 'recycles', 'augments', 'grafts',
  'activates', 'sacrifices', 'recalls', 'erases', 'deletes', 'negates', 'discards', 'reveals',
  'returns', 'receives', 'attacks', 'blocks', 'targets', 'triggers', 'enters', 'caches',
  'trashes', 'releases', 'moves']);
const IRREGULAR: Readonly<Record<string, string>> = {
  loses: 'lost', draws: 'drew', deals: 'dealt', dies: 'died', casts: 'cast', pays: 'paid',
  chooses: 'chose', puts: 'put', takes: 'took', gets: 'got', becomes: 'became', leaves: 'left', wins: 'won',
};
const pastOf = (w: string): string | null =>
  IRREGULAR[w] ?? (REGULAR.has(w) ? w.replace(/s$/, '').replace(/e$/, '') + 'ed' : null);
export function pastTense(text: string): string {
  // "<actor> <verb> …" — the actor is one or more words ("Fight: Grox") up to
  // the first word the table knows; a sentence with no such word is untouched
  const words = text.split(' ');
  for (let i = 1; i < words.length; i++) {
    const past = pastOf(words[i]!);
    if (past) { words[i] = past; return words.join(' '); }
  }
  // "<thing> is <participle> …" — "Hooba-God is released from …"
  const was = /^(.+?) is (\w+ed) /.exec(text);
  if (was) return `${was[1]} was ${was[2]} ${text.slice(was[0].length)}`;
  return text;
}

/** the row-level rewrites: "(X = N)" onto the play line, the loss line in
 *  the summary's words, the cost's own card name not repeated on its row */
function summaryLine(row: RevealRow | null, text: string): string | null {
  const x = /^(.+?): X = (\d+) \(/.exec(text);
  if (x && row) {
    const play = row.lines.find(l => new RegExp(` played ${escapeRe(x[1]!)}\\.$`).test(l.text));
    if (play) { play.text = play.text.replace(/\.$/, ` (X = ${x[2]}).`); return null; }
  }
  const lost = LOST_LIFE.exec(text);
  if (lost) {
    const why = row && lost[3] === `${row.card} (cost)` ? '' : ` (${lost[3]})`;
    return `${lost[1]} loses ${lost[2]} life${why} → ${lost[4]} life remaining.`;
  }
  return text;
}
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** the `spellPlayed` line without its " → stack" tail — `stackPushed` is
 *  already curtained above, and this is the same fact spelled inline */
const playLine = (ev: EngineEvent): string =>
  ev.type === 'spellPlayed' || ev.type === 'cardPlayed'
    ? ev.msg.replace(/\s*→\s*stack\.?$/u, '.')
    : ev.msg;

/**
 * Build the surface. `cardOf` names an entity — `ui/main.ts` passes the live
 * state's lookup, and it is a parameter so this module never imports one.
 *
 * Rows come out in the order their card first appeared, which is the order the
 * opponent did things in.
 */
export function revealView(
  events: readonly EngineEvent[],
  cardOf: (id: EntityId) => CardName | null,
): RevealView {
  const raw: RevealRow[] = [];
  const notes: string[] = [];
  /** the row the walk is currently adding to, and the key that opened it. A
   * RUN, not a lookup: the chain has to stay in the order it happened, so a
   * card that comes back later is a new beat (round 8's own rule). */
  let key: string | null = null;
  events = foldLifeRuns(events);

  const open = (k: string, card: CardName, id?: EntityId): RevealRow => {
    const row: RevealRow = { card, ids: id === undefined ? [] : [id], count: 1, mods: [], lines: [] };
    raw.push(row);
    key = k;
    return row;
  };
  const current = (k: string): RevealRow | null => (key === k ? raw[raw.length - 1]! : null);

  for (const ev of events) {
    // A MOD IS A FACT ABOUT ITS HOST — the one thing the report named. It can
    // reach back to a row already closed (the host was deployed, something
    // else happened, then the mod landed), so this is a search, not a peek at
    // the current row.
    if (ev.type === 'modApplied' && typeof ev.data?.['mod'] === 'number') {
      const host = subjectOf(ev);
      const modCard = cardOf(ev.data['mod'] as EntityId);
      const row = host === null ? null : (raw.find(r => r.ids.includes(host)) ?? openFor(host));
      if (row && modCard) {
        const how = typeof ev.data['appliedAs'] === 'string' ? ev.data['appliedAs'] : 'augment';
        row.mods.push({ card: modCard, how });
        continue;
      }
      // could not place it — fall through, so the LINE is still shown
    }
    if (!ev.msg) continue;                       // signal-only (stackFlash)
    // a unit's play line names no entity yet; its row is opened by its spawn,
    // which says the same thing, so the play does not open a second row
    if (ev.type === 'cardPlayed') continue;

    const id = subjectOf(ev);
    let row: RevealRow | null = null;
    if (id !== null) {
      const card = cardOf(id);
      // the entity is gone (it died inside the segment, or was never ours to
      // see): no scan to draw, so fall through to the prose key rather than
      // opening a row with a blank picture
      if (card) row = current(`e${id}`) ?? open(`e${id}`, card, id);
    }
    if (!row) {
      const named = findCardName(ev.msg);
      // a SPELL is not an entity, so this is the only way its scan reaches the
      // surface at all
      if (named) row = current(`c${named}`) ?? open(`c${named}`, named);
    }
    if (!row) { key = null; notes.push(pastTense(summaryLine(null, ev.msg) ?? ev.msg)); continue; }
    if (SHOWN_BY_THE_ROW.has(ev.type)) continue;
    const said = summaryLine(row, playLine(ev));
    if (said === null) continue;                 // folded into a line the row already has
    const text = pastTense(said);
    const last = row.lines[row.lines.length - 1];
    if (last && last.text === text) last.times++;
    else row.lines.push({ text, times: 1 });
  }

  /** a mod naming a host no row covers still has to be shown SOMEWHERE */
  function openFor(host: EntityId): RevealRow | null {
    const card = cardOf(host);
    return card ? open(`e${host}`, card, host) : null;
  }

  return { rows: mergeRuns(raw), notes };
}

/**
 * Round 8's rule, restated on entities: adjacent rows for the SAME CARD are
 * one beat and are counted, not repeated.
 *
 * ⚠ A ROW CARRYING A MOD NEVER MERGES, in either direction. The chip is drawn
 * on the row, so merging a modded copy with a plain one would put the mod
 * visually on both — which is the misinformation this whole change exists to
 * remove, arriving by a different door.
 */
function mergeRuns(rows: readonly RevealRow[]): RevealRow[] {
  const out: RevealRow[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.card === row.card && !prev.mods.length && !row.mods.length) {
      prev.count += row.count;
      prev.ids.push(...row.ids);
      for (const l of row.lines) {
        const last = prev.lines[prev.lines.length - 1];
        if (last && last.text === l.text) last.times += l.times;
        else prev.lines.push({ ...l });
      }
      continue;
    }
    out.push(row);
  }
  return out;
}

/**
 * Does this reveal say anything at all?
 *
 * `ui/main.ts` used to decide by scanning the messages for "is done
 * deploying", which is a phrase test: it fails the moment the line is
 * rephrased, and it cannot see a reveal whose only content is a MOD (whose
 * line the row now absorbs). Asking the built view instead is the same
 * judgement made against what will actually be on screen.
 */
export function revealWorthShowing(view: RevealView): boolean {
  if (view.rows.length) return true;
  return view.notes.some(m => !/is done (deploying|hasting)/i.test(m));
}

/* ── CT-78 / report #104: A REVEAL THE OPPONENT *NOTICES* ────────────────
 *
 * The owner: *"Glimpse is supposed to REVEAL the cards, but opponents cannot
 * see them right now."*
 *
 * ⚠ THE REPORTED MOMENT IS NOT BROKEN, AND THAT WAS ESTABLISHED BY LOOKING.
 * The glimpse investigation drove a restored game in a real browser as the opponent seat and found
 * the names really do arrive, really do render, and are inspectable. (Two later rulings
 * then made them arrive IMMEDIATELY even inside a hidden segment; the owner reversed
 * that on report #192 — inside a hidden step a glimpse now waits for the recap (CR D6.2)
 * and pops in the playback frame of the action that made it.) So this is not a
 * delivery bug, which is exactly why it was easy to close the report and leave
 * the complaint standing.
 *
 * The gap is ATTENTION, not information. The glimpser gets N full card SCANS
 * in a decision modal; the opponent gets ONE LINE OF PROSE in an 80-line log.
 * Both are "the reveal", and only one of them looks like one.
 *
 * ── ⚠ THE DESIGN CALL: THE GAME STATE KEEPS NO RECORD OF A REVEAL ──────
 *
 * `E.glimpse` writes NO structured record into `GameState` — only the
 * transient `glimpsed` event, which inside a hidden step is held for the
 * barrier like every other event (CR D6.2), just as CR 403.2's public cache is held by
 * the frozen STATE channel. So there is nothing for a client to re-render from
 * a fresh view; what it was sent, it has to keep itself.
 *
 * It used to be a MOMENT that expired after a few seconds. Report #224
 * (owner, 2026-10-18): it stays until the viewer dismisses it or a newer
 * reveal takes its place, and every reveal this seat was sent can be looked
 * at again from the table menu. Both read one record the CLIENT keeps, of the
 * events it was sent (ui/reveallog.ts) — so a refresh keeps them too, and
 * nothing in it was not already on this screen.
 */

/** what the non-glimpsing seat is shown, or null when this batch has none */
export interface GlimpseNotice {
  /** whose deck the cards came off. For a glimpse, the seat that looked —
   * never the viewer. For a card's reveal it CAN be the viewer: Big Glimpse
   * Card's caster is shown their own seven, because the opponent holds the
   * split modal and the caster has only the pile labels. */
  seat: number;
  cards: CardName[];
  /** CT-302: the card that revealed them, when it was not a Glimpse — the
   * headline names it ("revealed 8 — Tides of the Cosmos"). Absent for a
   * glimpse, which the headline already names by its keyword. */
  source?: string;
}

/**
 * The glimpse in this batch that the VIEWER did not make.
 *
 * ⚠ `mySeat` is a gate, not a filter, and it points the other way from the
 * obvious one: the glimpser already has a modal full of these scans and does
 * not need a second copy, so their own glimpse is skipped. Everything the
 * server chose to send us about someone ELSE's is worth a surface — and what
 * it chose is already the whole of the privacy decision (`visibleToSeat`,
 * `redactEvent`, and CR D6.2's hold, which keeps a hidden step's glimpse for the
 * recap — whose playback frame is where this then runs). Nothing here re-decides it; a client
 * that filtered on its own opinion of what is public would be a second,
 * quieter redactor, and this repo has shipped two information leaks that way.
 *
 * The LAST such glimpse in the batch wins: two in one batch is a cascade, and
 * the newest is the one the board is now sitting on.
 *
 * ── CT-302 / report #219: A REVEAL IS NOT ONLY A GLIMPSE ──────────────
 *
 * Tides of the Cosmos ("Reveal the top eight cards of the deck") and Big
 * Glimpse Card ("Reveal the top 7 cards of the deck") are public reveals that
 * are not the Glimpse keyword, and this notice keyed on `glimpsed` alone — so
 * their opponent read eight names in a log line and saw no card. They emit
 * `revealed` now, and it is drawn the same way. The skip is the same idea,
 * said by the event rather than guessed from it: the seat to leave out is the
 * one whose decision already shows these scans — `chooser` on a `revealed`
 * (absent when nobody is asked, so then nobody is left out), the glimpser on
 * a `glimpsed`.
 */
export function glimpseNotice(
  events: readonly EngineEvent[], mySeat: number | null,
): GlimpseNotice | null {
  let out: GlimpseNotice | null = null;
  for (const r of revealRecords(events)) {
    // whose modal already holds these scans: the glimpser, or a reveal's chooser
    if (r.shownTo !== undefined && r.shownTo === mySeat) continue;
    out = { seat: r.seat, cards: r.cards, ...(r.source ? { source: r.source } : {}) };
  }
  return out;
}

/** one reveal as the batch carried it, before the viewer is asked about */
export interface RevealRecord extends GlimpseNotice {
  /** the seat whose own decision already shows these scans (the glimpser; a
   * reveal's chooser), or undefined when nobody was asked */
  shownTo?: number;
}

/**
 * EVERY reveal with cards in this batch, in order — the viewer's own
 * included. `glimpseNotice` is the subset worth a pop-up; the table menu's
 * past reveals (report #224) are all of them, because a player re-reading
 * what they glimpsed two turns ago is reading their own. Same rule as
 * glimpseNotice about privacy: whatever the server sent is what there is.
 */
export function revealRecords(events: readonly EngineEvent[]): RevealRecord[] {
  const out: RevealRecord[] = [];
  for (const ev of events) {
    if (ev.type !== 'glimpsed' && ev.type !== 'revealed') continue;
    const seat = ev.data?.['seat'];
    const cards = ev.data?.['cards'];
    if (typeof seat !== 'number') continue;
    // "glimpses 3 — the deck is empty" carries no cards and is not a reveal
    if (!Array.isArray(cards) || !cards.length) continue;
    const shownTo = ev.type === 'glimpsed' ? seat : ev.data?.['chooser'];
    const source = ev.type === 'revealed' ? ev.data?.['source'] : undefined;
    out.push({
      seat, cards: cards as CardName[],
      ...(typeof source === 'string' ? { source } : {}),
      ...(typeof shownTo === 'number' ? { shownTo } : {}),
    });
  }
  return out;
}

/**
 * The notice's headline. A glimpse reads as it always has ("Rashi glimpsed
 * 3"); a card's reveal names the card. Either says "You" when the deck was
 * the viewer's own (Big Glimpse Card's caster; the viewer's own glimpse in the
 * past reveals). `who` is the deck owner's name.
 */
export function glimpseHeadline(n: GlimpseNotice, who: string, mySeat: number | null): string {
  const by = n.seat === mySeat ? 'You' : who;
  if (!n.source) return `${by} glimpsed ${n.cards.length}`;
  return `${by} revealed ${n.cards.length} — ${n.source}`;
}

