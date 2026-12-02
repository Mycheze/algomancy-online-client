/* CR D7.4 / CT-134 — NOTHING SHOULD ONLY EXIST IN THE LOG.
 *
 * ── THE RULING (owner, answering the round-32 question sheet, Q7)
 *
 * *"I don't knwo what warning you're talking about, but no warnings should
 * only exist in the log. In fact, NOTHING should only exist in the log.
 * Everything should be clear in the UI. The log is for checking past things.
 * So this warning about spell tokens should be in the normal warning and
 * choice area, where all the normal buttons are."*
 *
 * The question he was answering: report #131 / the game-log ruling (now CR D6.15a) hid the game log behind a
 * right-click menu item, and the log had been the client's FALLBACK SURFACE —
 * where anything with no notice of its own ended up. CT-134 filed that cost.
 *
 * ── §1. THE PREMISE, AND HALF OF IT WAS WRONG
 *
 * CT-134 says the unused-spell-token warning "is only ever put on the log".
 * That is true of ONE of its two routes and false of the other, and this file
 * says so before it fixes anything:
 *
 *   - THE PASS. Report #66's actual warning — *"You're about to move to
 *     Regroup which will remove your Spell Tokens. Are you sure?"* — has been
 *     a `.promptbar` confirm since the regroup confirm (CR D2.6) shipped, armed by `passEndsBattlePhase` and
 *     fired on the pass that would reach Regroup and on no other window. It
 *     was never log-only. It is ALREADY in the normal warning and choice area,
 *     which is why the owner did not recognise the warning being described.
 *
 *   - THE DECLINE. A round-2 attacker who declines goes `doDeclareAttack` →
 *     `endBattleRound` → `startRegroup` with no priority window anywhere on
 *     the path, so there is no pass to hang a confirm on. The token-loss ruling
 *     (now CR D2.6a) announced the loss instead of preventing it (a declined round
 *     opens no window, CR 610.4e, and opening one was rejected), and that
 *     announcement went to the log
 *     and nowhere else. THAT is the log-only one, and it is a NOTICE rather
 *     than a warning: the tokens are already gone by the time anyone can be
 *     told. It still goes where the owner put it.
 *
 * ── §2/§3. THE SWEEP, WHICH IS THE POINT
 *
 * *"NOTHING should only exist in the log"* is a whole-client rule, so the
 * deliverable is a MEASUREMENT rather than a mass fix: what else is log-only,
 * how much of it is there, and which of it matters. It is DERIVED — every
 * announcement the engine makes is parsed out of `src/engine.ts` and
 * `src/apply.ts`, and each is asked whether the client shows it anywhere else.
 * A hand-typed list would stop covering new announcements the day somebody
 * added one, which is exactly the failure this ruling is about.
 *
 * ⚠ AND THE THIRD PREMISE WAS WRONG TOO: log-only is NOT cleanly computable at
 * the granularity of the event TYPE. §2 measures why — 49 of the 55 EventType
 * members announce something, and almost every one of them has a surface
 * SOMEWHERE, including 'erased', which is the type the spell-token loss uses.
 * The unit that works is the CALL SITE, and the reason is `info`: a catch-all
 * type with no colour in the log, no curtain, and no consumer, which carries
 * 35 of the 38 log-only announcements. §3 is that measurement.
 *
 * Seeds 2440-2449.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Harness } from '../../engine/src/harness.ts';
import { E } from '../../engine/src/engine.ts';
import { beatKeys } from '../flash.ts';
import { tokenLossNotice } from '../inspect.ts';
import { spawn, toDeployment, toNextBattle } from '../../engine/test/util.ts';
import { client } from './ui-driver.ts';
import type { EngineEvent, EntityId, EventType, GameState, Seat } from '../../engine/src/types.ts';

const ROOT = new URL('../../engine/', import.meta.url).pathname;
const read = (rel: string): string => readFileSync(ROOT + rel, 'utf8');

/** the real client, driven — see test/ui-driver.ts */
const ui = await client();

/* ── the fixture: the CT-55 position, reached through real actions ────── */

/**
 * A round-2 declare step with the ROUND-2 DEFENDER holding castable spell
 * tokens at home — the one state CR D2.6a is about. Copied in shape from
 * 165-token-loss-warning, which argues at length why it is reachable.
 */
function declinedOnTokens(seed: number): { h: Harness; loser: Seat; decliner: Seat; toks: EntityId[] } {
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.initiative as Seat, D = (1 - A) as Seat;
  spawn(h, A, 'Good Whale');
  spawn(h, D, 'Conduit of Pain');                 // D has a unit, so declining is a real choice
  toNextBattle(h, A);
  const e = new E(h.state);
  const toks = [
    e.createSpellToken(A, 'Fireball', 2, e.homeRegion(A)).id,
    e.createSpellToken(A, 'Poison', 1, e.homeRegion(A)).id,
  ];
  e.settle();
  // Round 1 is declined. It used to be fought, with D's unit sent to
  // counterattack and then the counterattack declined — which the owner ruled
  // out on 2026-10-16 (a sent unit "MUST be put into formation", CR 610.4b).
  // A round 2 after an unfought round 1 is a fresh attack, so it may still be
  // declined (CR 610.4d), and it is fought in the same region with the same
  // tokens in it.
  h.do({ type: 'declareAttack', seat: A, columns: [] });
  assert.equal(h.state.battleRound, 2, 'the fixture reached round 2');
  assert.equal(h.state.battle!.attackerPool, null, 'a fresh attack, which may be declined');
  assert.equal(h.state.battle!.attacker, D, 'and round 2 belongs to the non-initiative seat');
  return { h, loser: A, decliner: D, toks };
}

/**
 * Put a state (and optionally the batch that produced it) in front of the
 * client and return the markup.
 *
 * The pacing throttle (CR D5.4) holds arrivals once a session has a backlog, and a
 * held update paints nothing — which reads exactly like a notice that failed
 * to appear. So the pacing is flushed through the client's own skip key (S),
 * the way a player would.
 */
function show(state: GameState, events?: EngineEvent[]): string {
  ui.update(state, [], events ? { events } : {});
  return ui.key('s');
}
function seat(state: GameState, s: Seat): string {
  ui.join(state, s);
  return ui.key('s');
}

/* ── §1. the premise, checked before anything is claimed ──────────────── */

test('[CR D7.1c] the pass route was never log-only: report 66 warning is already a promptbar confirm CT-134', () => {
  const src = read('../ui/main.ts');
  // the bar itself, with the owner's own copy in it
  assert.match(src, /confirmBarHtml\('pass',[\s\S]{0,120}move to Regroup, which will remove your spell tokens/,
    'positive control: the #66 confirm is a real promptbar row, not a log line');
  // …and it is a member of the armed-confirm family, so it carries Go back /
  // Pass anyway like every other irreversible click in this client
  assert.match(src, /pass:\s*\{\s*cancel:\s*'passcancel'/, 'and it is one of the CONFIRM_BARS');
  // the negative half of the premise: it can only hang on a pass
  assert.match(src, /if \(ui\.confirmPass !== null\)/,
    'the confirm is gated on a pass being pending — which is what the decline route does not have');
});

test('[CR D7.4a] the decline route really did announce the loss to the log and to nothing else CT-134 CT-140', () => {
  const { h, loser, decliner, toks } = declinedOnTokens(2440);
  const at = h.log.length;
  const evs = h.do({ type: 'declareAttack', seat: decliner, columns: [] });

  // the loss happened, on a path with no priority window in it
  assert.equal(h.state.entities[toks[0]!], undefined, 'the tokens really did go');
  assert.equal(h.state.entities[toks[1]!], undefined);
  const line = h.log.slice(at).find(l => /unused spell token\(s\) to regroup/.test(l));
  assert.ok(line, 'CR D2.6a announces it');

  // ⚠ THE POINT: it is not in the CR 407.1 erased pile, so the erased dialog —
  // the one existing surface for an erase — cannot show it. That is the
  // engine's own deliberate choice (a spell token is not a card) and it is
  // what left this announcement with nowhere to go.
  assert.deepEqual(new E(h.state).erased(loser), [],
    'the tokens are NOT in the public erased pile, so erasedDialogHtml has nothing to draw');

  // and the client can pick it out of the batch by shape, not by prose
  const seen = tokenLossNotice(evs, loser);
  assert.ok(seen, 'tokenLossNotice finds it');
  assert.equal(seen.seat, loser);
  assert.equal(seen.n, 2);
  assert.equal(seen.msg, line);
});

test('[CR D7.4a] exactly one announcement in the engine has the erased-with-ids-and-no-cards shape', () => {
  // the predicate is a claim about the whole engine, so it is measured over
  // the whole engine rather than over the one call site it was written for.
  // A second erase with this shape would make the notice fire on the wrong
  // thing, and this is what would say so.
  const shaped = allSites().filter(s => s.type === 'erased'
    && s.keys.includes('seat') && s.keys.includes('ids')
    && !s.keys.includes('cards') && !s.keys.includes('card'));
  assert.equal(shaped.length, 1,
    `tokenLossNotice matches erased+seat+ids with no card names; the engine has ${shaped.length} of those:\n`
    + shaped.map(s => `  ${s.file}:${s.line} ${s.msg}`).join('\n'));
  assert.match(shaped[0]!.msg, /unused spell token/, 'and it is the token-loss announcement (CR D2.6a)');
});

test('[CR D7.4a] the loss is put in front of the player who lost it, in the promptbar area CT-134 CT-140', () => {
  const { h, loser, decliner } = declinedOnTokens(2441);
  const evs = h.do({ type: 'declareAttack', seat: decliner, columns: [] });

  // the client joins as the seat that lost them, then the batch arrives the
  // way the server sends one
  const before = seat(h.state, loser);
  assert.equal(/spell tokens lost/.test(before), false,
    'nothing is claimed before the batch that carries the loss arrives');
  const after = show(h.state, evs);

  assert.match(after, /class="promptbar pending"[\s\S]{0,400}spell tokens lost/,
    'the notice is a promptbar row — "the normal warning and choice area, where all the normal buttons are"');
  assert.match(after, /unused spell token\(s\) to regroup/, 'and it carries the engine own sentence');
  assert.equal(/class="glimpsenotice"[\s\S]{0,200}spell tokens lost/.test(after), false,
    'and it is NOT a corner toast — the owner named the bar, not a notification');
  assert.ok(ui.has({ btn: 'tokenlossclose' }), 'with a way to put it away');

  // …and it goes when it is put away
  const closed = ui.click({ btn: 'tokenlossclose' });
  assert.equal(/spell tokens lost/.test(closed), false, 'dismissed');
});

test('[CR D7.4a] a net client is not shown the opponent loss, and the notice goes stale at the next battle', () => {
  const { h, loser, decliner } = declinedOnTokens(2442);
  const evs = h.do({ type: 'declareAttack', seat: decliner, columns: [] });

  // the owner asked for this in front of the player who LOST the tokens
  assert.equal(tokenLossNotice(evs, decliner), null, 'not the other seat');
  assert.ok(tokenLossNotice(evs, loser), 'positive control: the losing seat does get it');
  // hotseat is one screen for both players and therefore has no viewer to
  // filter to — null means "whoever it was"
  assert.ok(tokenLossNotice(evs, null), 'and hotseat shows it whichever seat lost');

  seat(h.state, decliner);
  const opp = show(h.state, evs);
  assert.equal(/spell tokens lost/.test(opp), false, 'the decliner is not told about the tokens they burned');

  // staleness: the next battle is the next chance to have tokens, so a notice
  // about the last one has stopped being about anything
  seat(h.state, loser);
  assert.match(show(h.state, evs), /spell tokens lost/, 'up');
  const battling = structuredClone(h.state);
  battling.phase = 'battle';
  assert.equal(/spell tokens lost/.test(show(battling)), false,
    'and down again once a battle is running');
});

test('[CR D7.4a] an ordinary batch adds nothing to the prompt slot', () => {
  // the negative control the ui-driver note asks for: a surface that renders
  // unconditionally is a surface that cannot be measured. An update carrying
  // events that are NOT a token loss must leave the slot exactly as it was.
  const { h, loser, decliner } = declinedOnTokens(2443);
  // ⚠ AFTER the decline, so the state is out of the battle phase. Run against
  // the pre-decline fixture this whole test is vacuous: gcStaleUi drops the
  // notice on sight during a battle, so every batch below would have looked
  // clean whatever the predicate said. Caught by breaking the predicate and
  // watching nothing go red.
  h.do({ type: 'declareAttack', seat: decliner, columns: [] });
  assert.notEqual(h.state.phase, 'battle', 'positive control: the notice is allowed to stand here');
  seat(h.state, loser);
  const quiet = show(h.state, [
    { type: 'erased', msg: 'X is erased.', data: { seat: loser, cards: ['Grox'] } },
    { type: 'info', msg: 'something happened.', data: { ids: [1, 2] } },
    // …and the forward guard, which is the whole reason the CR 407.1 clause is in
    // the predicate rather than left out as unreachable: the day somebody adds
    // card names to a token erase, the erased DIALOG starts showing it and
    // this notice must stand down rather than say the same thing twice.
    { type: 'erased', msg: 'Y loses 1 unused spell token(s) to regroup: Fireball 1.',
      data: { seat: loser, ids: [99], cards: ['Fireball'] } },
    // and the other half of the shape: an erase that names a seat and nothing
    // else. There is no such call site today; the clause is here so that a
    // future one cannot raise a notice with nothing in it.
    { type: 'erased', msg: 'something of yours is erased.', data: { seat: loser } },
    { type: 'erased', msg: 'and nothing at all.', data: { seat: loser, ids: [] } },
  ]);
  assert.equal(/spell tokens lost/.test(quiet), false,
    'an erase WITH card names is the erased pile, and an info with ids is not this');
  assert.equal(tokenLossNotice([{ type: 'erased', msg: 'x', data: { seat: loser, ids: [1] } }], loser)?.n, 1,
    'positive control: strip the card names off that last one and the notice DOES fire');
});

/* ── the derivation the sweep is built on ─────────────────────────────── */

interface Site { file: string; line: number; type: string; msg: string; keys: string[] }

/** index just past the string/template literal that starts at `i` */
function skipString(s: string, i: number): number {
  const q = s[i]!;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
    if (q === '`' && s[j] === '$' && s[j + 1] === '{') j = skipBraces(s, j + 1) - 1;
  }
  return s.length;
}
/** index just past the {…} that starts at `i` */
function skipBraces(s: string, i: number): number {
  let d = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j]!;
    if (c === '\'' || c === '"' || c === '`') { j = skipString(s, j) - 1; continue; }
    if (c === '{') d++;
    else if (c === '}') { d--; if (!d) return j + 1; }
  }
  return s.length;
}
/**
 * The source with every comment blanked to spaces — same length, same lines.
 *
 * Not cosmetic. `ev()` call sites in this engine routinely carry a paragraph
 * of comment BETWEEN the message and the data object (the token-loss announcement's own does), and a
 * comment containing a comma splits the argument list in the wrong place —
 * which is how an earlier pass of this measurement read the token-loss announcement (CR D2.6a) as
 * having no `data` at all and left the ruling's own case out of its inventory.
 */
function stripComments(s: string): string {
  const out = s.split('');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\'' || c === '"' || c === '`') { i = skipString(s, i) - 1; continue; }
    if (c === '/' && s[i + 1] === '/') {
      const e = s.indexOf('\n', i), end = e < 0 ? s.length : e;
      for (let j = i; j < end; j++) out[j] = ' ';
      i = end - 1;
    } else if (c === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i) + 2;
      for (let j = i; j < e; j++) if (out[j] !== '\n') out[j] = ' ';
      i = e - 1;
    }
  }
  return out.join('');
}
/** the arguments of the call whose '(' is at `open`, split at top level */
function callArgs(s: string, open: number): string[] | null {
  const out: string[] = []; let d = 0, start = open + 1;
  for (let i = open; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\'' || c === '"' || c === '`') { i = skipString(s, i) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') {
      d--;
      if (d === 0) { out.push(s.slice(start, i)); return out; }
    } else if (c === ',' && d === 1) { out.push(s.slice(start, i)); start = i + 1; }
  }
  return null;
}
/** the literal prose of a message expression, each `${…}` hole collapsed to ~ */
function litText(a: string): string {
  let out = '';
  for (let i = 0; i < a.length; i++) {
    const c = a[i]!;
    if (c !== '\'' && c !== '"' && c !== '`') continue;
    const e = skipString(a, i);
    let body = a.slice(i + 1, e - 1);
    if (c === '`') {
      let b = '';
      for (let j = 0; j < body.length; j++) {
        if (body[j] === '$' && body[j + 1] === '{') { j = skipBraces(body, j + 1) - 1; b += '~'; }
        else b += body[j];
      }
      body = b;
    }
    out += ' ' + body;
    i = e - 1;
  }
  return out.replace(/\s+/g, ' ').trim();
}
/** the top-level keys of a `{ … }` data argument */
function dataKeys(a: string): string[] {
  const t = a.trim(); if (!t.startsWith('{')) return [];
  const keys: string[] = []; let d = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (c === '\'' || c === '"' || c === '`') { i = skipString(t, i) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') { d++; continue; }
    if (c === ')' || c === ']' || c === '}') { d--; continue; }
    if (d === 1 && /[a-zA-Z_$]/.test(c)) {
      const m = /^([a-zA-Z_$][\w$]*)\s*[:,}]/.exec(t.slice(i));
      if (m) keys.push(m[1]!);
      while (i < t.length && /[\w$]/.test(t[i]!)) i++;
      i--;
    }
  }
  return [...new Set(keys)];
}
/** every `ev('type', msg, data)` in one file */
function evSites(rel: string): Site[] {
  const s = stripComments(read(rel));
  const out: Site[] = [];
  for (const m of s.matchAll(/\bev\(/g)) {
    const args = callArgs(s, m.index! + m[0]!.length - 1);
    if (!args || args.length < 2) continue;
    const ty = /^\s*'([A-Za-z]+)'\s*$/.exec(args[0]!);
    if (!ty) continue;
    out.push({
      file: rel, line: s.slice(0, m.index).split('\n').length, type: ty[1]!,
      msg: litText(args[1]!), keys: args[2] ? dataKeys(args[2]) : [],
    });
  }
  return out;
}
/**
 * THE STRUCTURAL ANNOUNCEMENTS: `src/engine.ts` and `src/apply.ts` only.
 *
 * `src/cards/**` holds ~518 more `ev()` calls and they are a different animal —
 * per-card narration of a card doing the thing its own text says, next to the
 * card that is on screen saying it. The announcements the ruling is about are
 * the ones the GAME makes, about the rules, in nobody's card text.
 */
let SITES: Site[] | null = null;
function allSites(): Site[] {
  return SITES ??= [...evSites('src/engine.ts'), ...evSites('src/apply.ts')];
}

/* ── §2. the type-level sweep, and why it is the wrong unit ───────────── */

/**
 * The EventType union, read out of src/types.ts rather than retyped.
 *
 * Comments are blanked first and only `| 'name'` alternatives are taken. The
 * naive version — every quoted word in the block — reads THREE extra names off
 * the prose in there ('combat', 'recalled', 'modded'), which look exactly like
 * members that no `ev()` call site uses. That is the shape of a false ticket.
 */
function eventUnion(): string[] {
  const t = stripComments(read('src/types.ts'));
  const from = t.indexOf('export type EventType =');
  assert.ok(from > 0, 'src/types.ts still declares EventType as a union');
  const block = t.slice(from, t.indexOf(';', from));
  return [...new Set([...block.matchAll(/\|\s*'([A-Za-z]+)'/g)].map(m => m[1]!))];
}

test('[CR D7.4] the type-level question is answerable and gives the wrong answer', () => {
  const union = eventUnion();
  // 54 -> 55 on 2026-10-16: 'countersRemoved' (CR 708.8, report #210) — removing a
  // unit's counters is its own event, so no "counters are put on" listener hears it
  // 55 -> 56 on 2026-10-16: 'revealed' (CT-302, report #219) — a card's public
  // reveal off the top of a deck (Tides of the Cosmos, Big Glimpse Card), typed
  // so the other seat's client can draw the cards and not just the log line
  // 56 -> 58 on 2026-11-29: 'eliminated' and 'intentsRevealed' (spec 27, free-for-all):
  // a player going out, and each seat's attacks turning face up. Both are drawn —
  // the seat strip marks who is out, and the reveal moves the attackers on the board
  assert.equal(union.length, 58, `EventType has ${union.length} members: ${union.join(' ')}`);

  // an event with an empty message is never a log line (src/harness.ts absorb,
  // and NetBackend.applyUpdate follows the same rule), so ANNOUNCING is the
  // set of types that ever reach the log at all — over the WHOLE tree, cards
  // included, because a type is only silent if every one of its sites is
  const all = [...allSites(), ...evSites('src/cards/dsl.ts')];
  const cardSites = cardEvSites();
  const announcing = new Set([...all, ...cardSites].filter(s => s.msg).map(s => s.type));
  const silent = union.filter(u => !announcing.has(u));
  // 49 -> 50 on 2026-10-16: 'revealed' (CT-302) carries the card's log line
  // 50 -> 52 on 2026-11-29: the two free-for-all types above both carry log lines
  // 52 -> 53: 'cardPlayed' names a unit played outside the battle window (CR 703.7)
  assert.equal(announcing.size, 53, `${announcing.size} announcing types`);
  assert.deepEqual(silent.sort(), [
    'combatFaceDamage', 'grafted', 'handEntered', 'leftBin', 'stackFlash',
  ], 'the signal-only types, plus the one ("grafted") no ev() call site uses at all');

  // ⚠ AND HERE IS WHY THE TYPE IS THE WRONG UNIT. 'erased' is read by three
  // separate non-log surfaces — and none of them shows the erase this whole
  // ruling is about, because the token-loss announcement (CR D2.6a) deliberately keeps it out of the erased pile (CR 407.1)
  // those surfaces draw from. A type-level sweep scores 'erased' as surfaced
  // and loses the one case the owner asked about.
  const uiSays = uiConsumers();
  assert.ok(uiSays.get('erased')?.length,
    'positive control: some ui module really does read erased events');
  // toast.ts joined on 2026-08-30 when this scan stopped being a typed list —
  // it was a real consumer the old thirteen-name list could not have named.
  assert.deepEqual(uiSays.get('erased')?.sort(), ['flash.ts', 'inspect.ts', 'main.ts', 'toast.ts']);

  // the same measurement, said as a number: two thirds of the announcing types
  // have an event-driven consumer somewhere, which tells you nothing about
  // whether any GIVEN announcement of that type is visible
  const consumed = [...announcing].filter(t => uiSays.has(t));
  // 26 -> 27 on 2026-08-30: a fix gave 'fizzled' a consumer in ui/flash.ts
  // (CT-142 — the stack strip used to label a fizzled item "resolved"). That
  // is the direction this measurement is supposed to move, and it moving is
  // the point of pinning it.
  // 27 -> 28 on 2026-09-05: ui/reveal.ts now names 'stackPushed' and
  // 'resolved' as lines the deployment overlay's row already shows (the
  // owner's "Plays X and does Y rather than spelling every tiny thing out"),
  // which makes it a consumer of a type that had none. Same direction, same
  // reason for pinning it.
  // 28 -> 29 on 2026-09-05 (later the same day): ui/reveal.ts folds a run of
  // 'lifeLost' events into one sentence for the deployment summary, which
  // makes it a consumer of a type that had none. Same direction again.
  // 29 -> 31 on 2026-10-03: ui/flash.ts `resultKeys` reads 'spawned' and
  // 'tokenCreated' to find what a stack beat put on the table, so the unit or
  // token stays off the board until its card has flown there from the stack
  // (test/359). Same direction again.
  // 31 -> 32 on 2026-10-03 (later): the playback that replaced the deployment
  // modal captions each frame with what HAPPENED in it (ui/main.ts
  // playbackCaption), so it reads past the 'endOfTurn' heading to the line
  // about what a trigger did. Same direction.
  // 32 -> 33 on 2026-10-11: ui/flash.ts `lifeResults` reads 'lifeGained' (and
  // 'lifeLost', already consumed) inside a stack beat's window, so a life
  // change waits for the trigger that made it (report #203, test/445). Same
  // direction.
  // 33 -> 34 on 2026-10-16: ui/reveal.ts `glimpseNotice` draws a 'revealed'
  // event (CT-302, report #219: Tides of the Cosmos showed its opponent eight
  // names in the log and no card). The new type arrived WITH its surface.
  // 34 -> 35 on 2026-11-29: 'eliminated' (spec 27) is a word ui/rules.ts already
  // used, so the scan counts a consumer; the real surface is the seat strip's status.
  // 35 -> 36: 'cardPlayed' became announcing, and ui/reveal.ts already reads it
  // (its play line is left to the spawn row of the unit it plays).
  assert.equal(consumed.length, 36, `${consumed.length} announcing types have a ui consumer`);
});

/** every card file's `ev()` sites — only the TYPES are used, so this is cheap.
 * The directory is the list: a set file nobody remembered to add here is
 * exactly the blind spot this whole file is about. */
function cardEvSites(): Site[] {
  const files = readdirSync(ROOT + 'src/cards/sets').filter(f => f.endsWith('.ts'));
  assert.ok(files.length > 20, `positive control: the sets directory was read (${files.length} files)`);
  const out = files.flatMap(f => evSites(`src/cards/sets/${f}`));
  assert.ok(out.length > 100, `positive control: the card sets really were scanned (${out.length} sites)`);
  return out;
}

/** which ui module reads which event type, with main.ts's two LOG maps blanked
 * — a type named only in `LOG_EVENT_CLASS` or `LOG_PLUMBING` is named BY the
 * log renderer, which is the opposite of having another surface */
function uiConsumers(): Map<string, string[]> {
  const union = eventUnion();
  const out = new Map<string, string[]>();
  // ⚠ THIS WAS A HAND-TYPED LIST OF THIRTEEN FILENAMES until 2026-08-30, and
  // `cardEvSites` twelve lines up already says why that is wrong: "The directory
  // is the list: a set file nobody remembered to add here is exactly the blind
  // spot this whole file is about." The rule was applied to the CARD directory
  // and not to this one. `ui/toast.ts` (CR D7.4) was a real fourteenth consumer the
  // list could not know about, and nothing would have gone red — the measurement
  // would just have been quietly smaller than the truth, which is this file's own
  // subject one level up. The directory is the list here too.
  const uiFiles = readdirSync(ROOT + '../ui').filter(f => f.endsWith('.ts')).sort();
  assert.ok(uiFiles.length > 25,
    `positive control: the ui directory was read (${uiFiles.length} files)`);
  for (const f of uiFiles) {
    let t = read('../ui/' + f);
    // ⚠ AN EXCLUSION SET IS NOT A CONSUMER. A module that NAMES an event type in
    // order to say "this one is not mine" is the opposite of a surface for it, and
    // counting it makes this number say the client shows MORE than it does — the
    // direction a coverage number must never drift on its own. main.ts's two log
    // tables were always stripped for this reason; toast.ts's ZONE_CHANGE (CR D7.4)
    // is the same shape and is stripped for the same reason. Without this the
    // tally read 32 instead of 27, entirely from seventeen types toast.ts lists
    // to REJECT.
    const strip: Record<string, string[]> = {
      'main.ts': ['LOG_EVENT_CLASS', 'LOG_PLUMBING'],
      'toast.ts': ['ZONE_CHANGE'],
      // the privacy page's `covers` are account FIELD names; 'blocked' is one, not the combat event
      'legal.ts': ['STORED_ACCOUNT'],
    };
    for (const n of strip[f] ?? []) {
      const i = t.indexOf(`const ${n}`);
      // the declaration may close as `};`, `];` or `]);` — take whichever comes first
      const ends = ['\n};', '\n];', '\n]);'].map(e => t.indexOf(e, i)).filter(x => x > i);
      const j = ends.length ? Math.min(...ends) : -1;
      assert.ok(i > 0 && j > i, `${f} still declares ${n}`);
      t = t.slice(0, i) + ' '.repeat(j - i) + t.slice(j);
    }
    for (const ty of union) if (new RegExp(`'${ty}'`).test(t)) out.set(ty, [...(out.get(ty) ?? []), f]);
  }
  return out;
}

/* ── §3. the call-site sweep: the derived log-only inventory ──────────── */

/**
 * THE THREE SURFACES AN ANNOUNCEMENT CAN ALREADY HAVE, each read off the
 * client's own code rather than asserted:
 *
 *  (1) A PULSE. `ui/flash.ts::beatKeys` is the client's own answer to "what on
 *      the board is this event about?" — a unit id, or a life/bin badge. An
 *      empty answer is the client saying it has nothing to draw the eye to.
 *      Imported, not copied: widening the rule there narrows this inventory.
 *
 *  (2) THE ERASED PILE. `E.ev()` pushes an 'erased' event's `cards`/`card`
 *      onto the seat's public erased list when it carries a numeric `seat`,
 *      and `erasedDialogHtml` draws that list. So an erase WITH card names has
 *      a surface and an erase without them does not — the engine's own gate.
 *
 *  (3) A ZONE CHANGE. Some event types ARE an entity arriving in or leaving a
 *      zone the board draws. "The unit is gone from the board" is a surface
 *      for "the unit died", and this file is deliberately honest about that.
 *      'erased' is NOT in this set, and that is the CR D6.6c argument above: an
 *      erase is the one removal that leaves nothing behind to point at, which
 *      is why the erased dialog had to be built in the first place.
 */
const ZONE_CHANGE: ReadonlySet<string> = new Set<EventType>([
  'spawned', 'died', 'despawned', 'trashed', 'tokenCreated', 'controlChanged',
  'leftBin', 'cached', 'prophesied', 'handEntered', 'draw', 'recycle',
  'draft', 'spellPlayed', 'stackPushed', 'resolved', 'negated',
]);

/**
 * THE CLASSIFIER: does this sentence announce that something DID NOT HAPPEN?
 *
 * The whole inventory turns on one observation. An announcement of an ABSENCE
 * cannot have a board surface, because nothing changed on the board — there is
 * no card to fly, no counter to tick, no badge to appear. The player has to
 * INFER it, and the only place it is written down is the log. That is the
 * class the owner's rule is really about, and it is what separates it from the
 * routine bookkeeping the log exists for.
 */
const ABSENCE = new RegExp([
  'no ', 'not ', 'nothing', 'never', 'cannot', "can't", 'can no longer', 'declines?',
  'declined', 'skipped', 'prevented', 'unused', 'stays?', 'already', 'is spent',
  'does nothing', 'is not', 'are not', 'fizzl',
].map(w => `\\b${w}`).join('|'), 'i');

/** …and of those, the ones where the absence COST the player something they
 * had already paid for. The ranking axis the brief asks for: an irreversible
 * loss beats a piece of bookkeeping, every time. */
const COSTLY = /(skipped|does nothing|fizzl|is prevented|not copied|is spent|unused|no legal target|cannot be paid|can no longer be paid|is not gained|is not lost|nothing is paid|nothing is lured|no damage through)/i;

/** the derived inventory: structural announcements with no surface but the log */
function logOnly(): Site[] {
  return allSites().filter(s => {
    if (!s.msg) return false;                       // signal-only: not a log line either
    if (!ABSENCE.test(s.msg)) return false;         // it announces a change; the board has it
    if (ZONE_CHANGE.has(s.type)) return false;      // (3)
    if (s.type === 'erased' && s.keys.includes('seat')
      && (s.keys.includes('cards') || s.keys.includes('card'))) return false;   // (2)
    const data: Record<string, unknown> = {};
    for (const k of s.keys) data[k] = k === 'unit' || k === 'seat' ? 0 : true;
    return beatKeys({ type: s.type as EventType, msg: s.msg, data }).length === 0;   // (1)
  });
}

test('[CR D7.4] the derivation itself is alive: every filter it uses matches something and rejects something', () => {
  const sites = allSites();
  // 193 → 199 with BL-06's six test-mode announcements (apply.ts's `sandbox*`
  // handlers). 199 → 200 with the deployment-stack `stackFlash` in `E.pushItem` — a push
  // onto a stack with no response window now gets the round-8 beat back.
  // 200 → 201 with BL-43's "Custom rules: …" line in createGame — said once, at
  // the deal of a custom draft, and never on a standard game.
  // 201 → 203 with the round-39 pair: the sub-step boundary line (CR 608.3b; "Swift
  // damage is dealt — responses before normal damage", said only when {Swift}
  // or {Sluggish} splits the damage step) and the reshuffle line (CR 408.2b; "X's deck
  // is out — the N recycled cards are shuffled into a new deck"). Both are
  // events a player must SEE: one opens a priority window, the other is the
  // deck turning over.
  // 203 → 205 with the Learn to Play lesson deal (CR D8.1): "Learn to Play: a lesson game." at the
  // deal, and the per-turn Shard income line in startTurn — only in a lesson
  // game, and the learner must see the bot's economy tick.
  // 205 → 207 with the cache-mod pair: "<card> grafts/augments out of <player>'s
  // cache, ignoring affinity." The waiver is the one thing about a glimpse mod
  // that the board cannot show — the mana leaves the pool either way, and what
  // the player needs to know is that the pips they do not have were not
  // required — so it is said out loud, the same way the play path says it.
  // 207 → 208 with the 2026-09-21 Deferral Drone errata: the printed window
  // narrowed from "this turn" to "this phase", so an unspent discount now
  // EXPIRES where it used to survive, and `E.expireNextPlayDiscount` says so.
  // It is a tier-1 costly absence and carries a toast — see the stem below.
  // 256-cost-toasts reads this very number out of this file, so it is pinned
  // in exactly one place.
  // 208 → 210 with the token-cast pricing pair in doCastSpellToken: "<player> pays [n] to cast
  // <token>" and "<player> pays n life to cast <token>". A spell token is a
  // played spell now, so its cast is priced; the pair is the token-cast twin of
  // the existing "pays [n] to discard" line, said only when a tax applies.
  // 210 → 211 with the cache-prophecy line: "<player> prophesies <card> from cache for [n]" — the
  // cache twin of doProphesy's line, a 'prophesied' event like it.
  // 211 → 215 when the cache gained the hand's modes (report #195, the cache plays like the hand): two
  // pairs, the same kind as the cache-mod pair's. "<card> ambushes out of <player>'s cache
  // for FREE / ignoring affinity" in doAmbush, and "<card> augments for FREE /
  // out of <player>'s cache, ignoring affinity" in the battle branches of
  // doAugment (payBattleAugment). Said only for a cache source; the waiver is
  // what the board cannot show.
  // 215 → 216 with the mandatory-graft-cost rule (CR 722.6a; CT-216, RAQ "Graft 101" point 11): "<item>: the
  // grafted [cost] cannot be paid — the whole graft effect does not go on the
  // stack", said once by E.withholdComposite. It carries the host unit, so it
  // is not a log-only line.
  // 216 → 218 with CR 802.19a ({Resonant} is its source's trigger): "Trigger:
  // <source> — {Resonant}: n damage to <player>." in E.queueResonant, and the
  // rider's own "no damage was dealt" line in apply.ts. Both carry the source
  // unit, so neither joins the log-only inventory below.
  // 218 → 219 with the target re-check (CR 704.5; CT-208, RAQ "Valid targets becomes invalid"): "<item>:
  // <target> is not a legal target any more", said as resolution begins. It
  // carries the unit it is about, so it is not log-only either.
  // 219 → 220 with E.removeCounters (CR 708.8, report #210): "<unit> loses n
  // +1/+1 counter(s) (net t)." It carries the unit, so it is not log-only.
  // 220 → 219 with the Wraith ruling of report round 2026-10-16: an untargeted
  // effect's subject is chosen as it resolves and can no longer go stale, so
  // "<item>: a part fizzles (what it was aimed at is gone)" has no site.
  // 219 → 220 with BL-46's agreed fix (apply.ts doAmend): "🛠 Agreed fix: <what>
  // — proposed by X, agreed by Y." Public, said once per accepted edit; the
  // board shows the result and this says that the players chose it.
  // 220 → 221 with a spawn's counters as a placement (CR 707.5a, report #220):
  // E.spawnUnit's countersChanged, signal-only on the spawning body, and
  // "<unit> gets n +1/+1 counter(s) (net t)." when a Counter Thief takes them.
  // It carries the unit, so it is not log-only.
  // 221 → 222 with CT-296 (owner, 2026-10-22): "<column> is Lethal, but none of
  // its damage reached <player>." in E.commitPlayerDamage, said when a Lethal
  // hit was wholly redirected into Oorblak. It carries the seat, so it is not
  // log-only.
  // 222 → 223 with CT-242 (E.finishPendingMods): "<card>: its host left play
  // before it could attach — it goes to <player>'s bin." A graft that waited
  // on its host's targeted trigger, whose host that trigger removed. It says
  // where the card went (the bin moves), so it is not an absence either.
  // 223 → 225 with CT-341 and CT-260 (round 2026-10-22): "<unit> stays a copy
  // of <card>: that copy is the later one (CR 113.2b)." in E.wearCopy, and
  // "Pure: <unit> is read at p/t, without its stat attributes — it dies." in
  // the Pure death sweep. Both carry the unit, so neither is log-only.
  // 225 → 226 with CT-263 (owner 2026-10-22, "Log both"): E.revealHandTo's
  // "<seat> looks at their own hand." — the public half of a look at one's own
  // hand, which names no card. Nothing on the board shows a look, so this is
  // the surface it is meant for.
  // 226 → 229 with round B+C (2026-10-25): two game-over lines and a battle Virus on a
  // spell token. E.deckedOut's "the deck has run out" / "has to draw from an empty deck
  // and loses" (CR 104.5, CT-385) and the simultaneous-loss "Both players fell to 0 or
  // less" in the loss check (CR 104.1a, CT-409) both carry the winner, which the
  // game-over screen shows. "<virus> augments <spell token>" (CR 721.4a, CT-407) is the
  // battle twin of doAugment's deployment line.
  // 229 → 232 with the replacement-order round (2026-10-25, REPLACEMENT-ORDER): "<player>
  // applies <card> first." when the creator orders Automaton of Abundance and Cosmic
  // Conspirator (CR 708.4a; it carries the unit), the Conspirator's swap of an Automaton's
  // copy said as the copy is made at the batch's end (the same sentence as the swap of
  // the token itself, a second site), and the life loss priced in a chosen order
  // ("Arbiter of Vitality first, then Conduit of Pain: the 3 life … becomes 5", CR 708.6a,
  // which carries the seat whose life total moves).
  // 232 → 233 with CT-418 (owner 2026-10-25, "Check both at the end"): the game-over
  // E.judgeDeckOutWithLife says when a deck-out inside an effect is judged with
  // the life totals. It carries the winner, which the game-over screen shows.
  // 233 → 232 with CT-434 (CR 111.15: a grafted cost cannot be declined):
  // payCastCost's declineCost branch was unreachable and is deleted, and its
  // "the [cost] is declined" line with it.
  // 232 → 233 with The Everywhere's 2026-11-06 printing ("As I am played or
  // modded, name a card"): E.applyAsPlayedNaming says the name as the card is
  // played, before it reaches the stack (CR 702.3g). It carries the seat; the
  // name then shows on the unit's own text box once it is in play.
  // 233 → 230 with report #390 (owner 2026-11-13, "Any effect: all die at end"):
  // a decided death (Deadly, Pure, Unaware) now waits on the resolving item
  // (StackItem.doomed) across a suspension, so its announcement travels as a
  // message string, not a closure. The four literal Deadly/Pure/Unaware sites
  // became `msg:` fields, said by ONE `ev('info', d.msg, d.data)` in checkDeaths.
  // Nothing went quiet: every one of those lines is still printed before its death.
  // 230 → 231 with CT-565 (owner 2026-11-16, "make it a draw"): E.endInDraw's
  // game-over for two players on the same total at 0 or less (CR 104.1b). The
  // game-over screen shows the draw, so it is not log-only.
  // 231 → 242 with free-for-all (spec 27, 2026-11-29): elimination (out of the game,
  // conceded, out of cards), the multiplayer game-overs (deck run out, everyone fell
  // together, last one standing), the intents step (opened, locked, revealed, nobody
  // attacked), a region battle starting, and the last attacker gone. Each is drawn: the
  // seat strip, the intents board and the battle board carry them.
  // 242 → 243 with CT-578: a Burst cast in part erases the tokens left unplayed
  // (CR 803.5). It names the erased mods in `cards`, so the erased dialog has them.
  assert.equal(sites.length, 243,`the engine and apply make ${sites.length} announcements`);
  assert.ok(sites.some(s => s.keys.includes('unit')), 'positive control: sites with a unit key exist');
  assert.ok(sites.some(s => !s.keys.length), 'and sites with no data at all');
  assert.ok(sites.some(s => ABSENCE.test(s.msg)), 'positive control: ABSENCE matches');
  assert.ok(sites.some(s => s.msg && !ABSENCE.test(s.msg)), 'and rejects — it is not a tautology');
  // the pulse rule is imported, so prove the import is the live one
  assert.deepEqual(beatKeys({ type: 'died', msg: 'x', data: { unit: 7, seat: 1 } }), ['e7', '@bin:1']);
  assert.deepEqual(beatKeys({ type: 'erased', msg: 'x', data: { seat: 1, ids: [1] } }), [],
    'and that an erase with a seat and no unit pulses nothing — the whole reason the token-loss announcement (CR D2.6a) had nowhere to go');
  // and that the message parser really recovered prose, not code
  const spoken = sites.filter(s => s.msg).length;
  assert.ok(spoken > 180, `${spoken} of ${sites.length} sites yielded a message`);
});

test('[CR D7.4] the derived inventory of announcements that exist only in the log', () => {
  const inv = logOnly();
  const show = (l: Site[]): string => l.map(s => `  ${s.file}:${s.line} [${s.type}] ${s.msg}`).join('\n');
  // 38 → 39 with the Deferral Drone errata (see the site census above): a
  // charge expiring at a phase boundary is a loss the board cannot show, since
  // nothing on it draws a pending discount in the first place.
  // 39 → 38 with the Wraith ruling of 2026-10-16 (the site census above): the
  // stale-subject fizzle line is gone with the stale subject.
  // 38 → 37 with CT-434: the dead "the [cost] is declined" line is gone.
  // 37 → 38 with The Everywhere's 2026-11-06 printing: its as-played naming
  // line is log-only while the card is being played ("names no card" is the
  // ABSENCE half); once the unit is in play its text box carries the name.
  assert.equal(inv.length, 38,
    'the count moved — a new announcement with no surface, or one that gained one.\n'
    + 'THE INVENTORY AS MEASURED NOW:\n' + show(inv));

  // it is overwhelmingly ONE type, and that is the structural finding: 'info'
  // is the client's escape hatch. It has no colour in LOG_EVENT_CLASS, no row
  // in LOG_PLUMBING, and no consumer anywhere in ui/ except flash.ts's pacing.
  // Anything with nowhere to go becomes an 'info' line, and an 'info' line
  // with no unit and no seat is invisible everywhere but the log.
  const byType = new Map<string, number>();
  for (const s of inv) byType.set(s.type, (byType.get(s.type) ?? 0) + 1);
  // info 35 → 36 with the Deferral Drone errata, which is the finding above
  // repeating itself: a new structural announcement had nowhere to go and
  // became an 'info' line, exactly like the other thirty-five.
  // info 36 → 35 with the Wraith ruling of 2026-10-16 (see the count above).
  // info 35 → 34 with CT-434 (likewise).
  // info 34 → 35 with The Everywhere's as-played naming (likewise).
  assert.deepEqual([...byType].sort(), [['erased', 1], ['fizzled', 2], ['info', 35]]);
  assert.equal(read('../ui/main.ts').includes("info: 'ev-"), false,
    "'info' earns no colour in the log either — it is the plainest line the panel draws");
});

test('[CR D7.4] the ranked half: the announcements where the absence cost the player something', () => {
  const inv = logOnly();
  const costly = inv.filter(s => COSTLY.test(s.msg));
  const rest = inv.filter(s => !COSTLY.test(s.msg));
  // 20 → 21 with the Deferral Drone errata. It belongs in tier 1 and not in
  // the rest: the player PAID 4 debt for that charge, so losing it unspent is
  // an irreversible loss rather than bookkeeping — which is the axis this
  // ranking is on.
  // 21 → 20 with the Wraith ruling of 2026-10-16: "a part fizzles (what it was
  // aimed at is gone)" left the engine with the stale subject it reported.
  // 20 → 19 with CT-434: "the [cost] is declined" was a dead branch's line;
  // no cast-time cost can be declined (CR 111.15), so it is deleted.
  assert.equal(costly.length, 19, 'tier 1:\n' + costly.map(s => `  ${s.file}:${s.line} ${s.msg}`).join('\n'));
  // rest 18 → 19 with The Everywhere's as-played naming: a declaration, not a
  // loss — bookkeeping, not tier 1.
  assert.equal(rest.length, 19);

  /* THE TICKET LIST. Keyed on a stem of the sentence rather than a line
   * number, because engine.ts moves under this file every round. Every tier-1
   * member must match exactly one stem, so a NEW costly announcement fails
   * here by name instead of quietly joining a count. */
  const STEMS: [string, number][] = [
    ['discount is spent', 1],                                  // spent on a card: the player got the value
    // …and the other end of the same charge, new with the 2026-09-21 errata:
    // the phase ended and it was never spent. Two stems rather than one,
    // because they are opposite outcomes and only this one is a loss.
    ['discount goes unused', 1],
    // The stack-strip fix (now CR D6.12) took care of the LABEL half of this row: the strip says "fizzled" now, and
    // draws the item from `seen` the way it draws a negated one. The row stays
    // because `logOnly` is a per-SITE derivation off the event's own data keys
    // and a `fizzled` event still carries nothing but `{ id }` — which is
    // exactly §2's point about the type being the wrong unit, read backwards.
    ['~ fizzles (~)', 1],
    ['fizzles — all targets are gone', 1],
    ['a part fizzles (target gone)', 1],
    ['the [~] cost cannot be paid', 2],
    ['cost must be paid ~ times and cannot be', 1],
    ['part of the activation cost can no longer be paid', 1],
    ['imposed [sacrifice a unit] cost can no longer be paid', 1],
    ['there is no legal target for that', 1],
    ['is not copied', 1],
    ['the trigger is prevented', 1],
    ['declines to pay', 1],
    ['no damage through', 1],
    ['life (~) is not gained', 1],
    ['life (~) is not lost', 1],
    ['nothing is lured', 1],
    ['unused spell token(s) to regroup', 1],                   // FIXED THIS ROUND — CR D7.4a
  ];
  const unmatched = costly.filter(s => !STEMS.some(([stem]) => s.msg.includes(stem)));
  assert.deepEqual(unmatched, [],
    'an announcement that costs the player something and has no surface, and no ticket:\n'
    + unmatched.map(s => `  ${s.file}:${s.line} ${s.msg}`).join('\n'));
  for (const [stem, n] of STEMS) {
    assert.equal(costly.filter(s => s.msg.includes(stem)).length, n,
      `stem "${stem}" should match ${n} tier-1 announcement(s)`);
  }
});

test('[CR D7.4] one of the thirty-eight now has a surface, and the client really draws it CT-140', () => {
  // The measurement above counts the SOURCE, which still has 37 announcements
  // that would be log-only if nobody had built anything. This is the one that
  // no longer is — asserted against the client, not against the count, so the
  // two can never quietly agree with each other while both being wrong.
  const inv = logOnly();
  const promoted = inv.filter(s => /unused spell token\(s\) to regroup/.test(s.msg));
  assert.equal(promoted.length, 1, 'the ruling case is in the inventory it was derived from');

  const src = read('../ui/main.ts');
  assert.match(src, /function tokenLossBarHtml\(\)/, 'the CR D7.4a notice has a builder');
  // (owner 2026-11-03: the board toast goes; notices live in the action bar —
  // the prompt slot is the prompt with its notice line, promptWithNotice)
  assert.match(src, /\$\{tokenLossBarHtml\(\)\}\s*\n\s*\$\{promptWithNotice\(\)\}/,
    'and it is in the prompt slot, above the live question rather than instead of it');
  assert.match(src, /function promptWithNotice\(\): string \{\n\s*const prompt = promptHtml\(\);/, '…which is the live question');
  // ONE feed, since the hotseat client went: `absorbTokenLoss(evs)` used to sit
  // beside this in `act()`'s local-apply arm, which existed only because a
  // Harness could be the backend. Every event now arrives over the socket.
  assert.match(src, /absorbTokenLoss\(m\.events \?\? \[\]\)/, 'fed from the net batch');
  assert.doesNotMatch(src, /absorbTokenLoss\(evs\)/,
    'a second event feed is back in ui/main.ts — there is one server now, and a '
    + 'surface fed from two places is a surface that can disagree with itself');
  assert.match(src, /tokenLossUp = null;\s+\/\/ CR D7.4a/, 'and dropped by flashReset like every other moment');
});
