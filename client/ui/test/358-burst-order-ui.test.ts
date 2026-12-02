/* CR D1.2h, D6.9d in the client — the burst is ordered on the board (owner, 2026-10-01,
 * report FXAE a86), and every token wears its X as a die (same day).
 *
 *   §1 clicking a token sends the ORDERED cast, so the first question is which
 *      Fireball resolves first — answered by clicking a token on the board
 *   §2 the bar shows the order built so far: numbered, with each one's aim
 *   §3 a token's X is a die face across its art, not "X=3" in the corner
 *   §4 BL-47: "↶ Undo last pick" steps back ONE (a single undo, which the
 *      server takes — server/test/483), and Cancel reads "↺ Start over"
 *
 * Seeds 35810-35819.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../../engine/src/harness.ts';
import { E } from '../../engine/src/engine.ts';
import { pass, spawn, toDeployment, toNextBattle } from '../../engine/test/util.ts';
import { legalActions } from '../../engine/src/apply.ts';
import { viewFor } from '../../server/view.ts';
import type { Seat } from '../../engine/src/types.ts';

const { local, client } = await import('./ui-driver.ts');
const ui = local();

/** a battle where D holds priority with Fireball 1, 3 and 2 at home. D is
 * seat 0 — the seat this client plays — so the first seed from `seed` on
 * whose initiative is seat 1. */
function battle(seed: number): { h: Harness; A: Seat; D: Seat } {
  while (new Harness(seed).state.initiative !== 1) seed++;
  const h = new Harness(seed);
  toDeployment(h);
  const A = h.state.initiative, D = (1 - A) as Seat;
  const atk = spawn(h, A, 'Unit Token');
  toNextBattle(h, A);
  h.do({ type: 'declareAttack', seat: A, columns: [[atk]] });
  const e = new E(h.state);
  const r = e.homeRegion(D);
  e.createSpellToken(D, 'Fireball', 1, r);
  e.createSpellToken(D, 'Fireball', 3, r);
  e.createSpellToken(D, 'Fireball', 2, r);
  h.state = e.s;
  pass(h);
  return { h, A, D };
}
const tok = (D: Seat, x: number): number =>
  Object.values(ui.state().entities).find(t => t.kind === 'spellToken' && t.controller === D && t.x === x)!.id;

test('§1 clicking a Fireball makes it #1 (report #322), and the board answers which resolves next — the last one too #183 CT-528', () => {
  const { h, A, D } = battle(35810);
  ui.show(structuredClone(h.state));
  ui.click({ act: 'token', id: tok(D, 1) });
  assert.equal(ui.state().suspension?.type, 'cast', 'the clicked token is the first pick — no "which resolves first?"');
  let sus = ui.state().suspension;
  assert.equal(sus?.type === 'cast' ? sus.item.x : undefined, 1, 'and it is the 1 that was clicked being aimed');
  ui.click({ act: 'player', p: A });
  assert.equal(ui.state().suspension?.type, 'burstPick', 'then which resolves second');
  let html = ui.html();
  assert.match(html, /pick the one that resolves second/);
  for (const x of [2, 3]) {
    assert.match(html, new RegExp(`class="card[^"]*candidate[^"]*" data-act="token" data-id="${tok(D, x)}"`),
      `Fireball ${x} lights up on the board as an answer`);
  }
  ui.click({ act: 'token', id: tok(D, 3) });
  assert.equal(ui.state().suspension?.type, 'cast', 'the pick was taken; now it is aimed');
  sus = ui.state().suspension;
  assert.equal(sus?.type === 'cast' ? sus.item.x : undefined, 3, 'and it is the 3 being aimed');
  ui.click({ act: 'player', p: A });
  assert.equal(ui.state().suspension?.type, 'burstPick', 'the last one is asked for, not placed for you');
  html = ui.html();
  assert.match(html, /pick the one that resolves third/);
  assert.match(html, new RegExp(`class="card[^"]*candidate[^"]*" data-act="token" data-id="${tok(D, 2)}"`),
    'the last Fireball lights up, and a click on it is the answer');
  ui.click({ act: 'token', id: tok(D, 2) });
  sus = ui.state().suspension;
  assert.equal(sus?.type === 'cast' ? sus.item.x : undefined, 2, 'the 2 is aimed last');
});

test('§2 the bar numbers the order as it is built, with what each is aimed at', () => {
  const { h, A, D } = battle(35811);
  ui.show(structuredClone(h.state));
  ui.click({ act: 'token', id: tok(D, 2) });                     // #1: the 2, by the click that casts
  let html = ui.html();
  assert.match(html, /class="burststrip"/, 'the strip is up while #1 is aimed');
  assert.match(html, /bursttile now[\s\S]*?class="burstn">1</, 'the one being aimed is #1');
  ui.click({ act: 'player', p: A });                             // aim it
  html = ui.html();
  assert.match(html, new RegExp(`class="burstn">1</span>\\s*<span class="burstaim">→ ${ui.state().players[A]!.name}`),
    '#1 now says where it is going');
  assert.match(html, /2 more to order/);
});

test('§3 a token wears its X as a die face, not "X=n" in the stat corner', () => {
  const { h, D } = battle(35812);
  const html = ui.show(structuredClone(h.state));
  const at = html.indexOf(`data-act="token" data-id="${tok(D, 3)}"`);
  const card = html.slice(at, html.indexOf('data-act=', at + 10));
  assert.match(card, /class="xdie" title="X = 3"/, 'the die');
  assert.equal((card.match(/class="pip p\d"/g) ?? []).length, 3, 'three pips for 3');
  assert.doesNotMatch(card, /class="stats">X=/, 'and no "X=3" in the corner');
});

test('§4 Undo last pick sends one undo, only once a token is picked, and Cancel reads Start over BL-47', async () => {
  const { h, D } = battle(35813);
  const ids = (x: number): number =>
    Object.values(h.state.entities).find(t => t.kind === 'spellToken' && t.controller === D && t.x === x)!.id;
  h.do({ type: 'castSpellToken', seat: D, entityId: ids(1), ordered: true });
  assert.equal(h.state.suspension?.type, 'burstPick');
  const net = await client();
  const undos = (): number => net.sent().filter(m => m['t'] === 'undo').length;
  // the first question: nothing picked yet, so nothing to step back over
  let html = net.join(viewFor(h.state, D), D, legalActions(h.state, D));
  assert.ok(!net.has({ btn: 'burstundo' }), 'no Undo last pick before the first pick');
  assert.match(html, /data-btn="castcancel"[^>]*>↺ Start over/, 'Cancel is called Start over for a Burst');
  assert.doesNotMatch(html, /✕ Cancel/, 'and the old word is gone');
  // pick #1: now it is being aimed, and that pick can be taken back
  const pick = h.state.decision!.options.findIndex(o => (o.value as { unit: number }).unit === ids(3));
  h.do({ type: 'decide', seat: D, choice: pick });
  assert.equal(h.state.suspension?.type, 'cast');
  html = net.update(viewFor(h.state, D), legalActions(h.state, D));
  net.tick();
  net.sent();
  assert.ok(net.has({ btn: 'burstundo' }), 'Undo last pick is on the bar');
  net.click({ btn: 'burstundo' });
  assert.equal(undos(), 1, 'one click, one undo');
  net.click({ btn: 'burstundo' });
  assert.equal(undos(), 0, 'and a second click on the same state sends no second one');
});

test('§5 #322: while the clicked #1 is aimed there is no Undo last pick — the one step back is Start over', async () => {
  const { h, A, D } = battle(35814);
  const ids = (x: number): number =>
    Object.values(h.state.entities).find(t => t.kind === 'spellToken' && t.controller === D && t.x === x)!.id;
  h.do({ type: 'castSpellToken', seat: D, entityId: ids(1), ordered: true, firstPick: true });
  assert.equal(h.state.suspension?.type, 'cast');
  const net = await client();
  let html = net.join(viewFor(h.state, D), D, legalActions(h.state, D));
  assert.ok(!net.has({ btn: 'burstundo' }), 'nothing but the cast itself to take back');
  assert.match(html, /data-btn="castcancel"[^>]*>↺ Start over/, 'Start over is');
  const aim = h.state.decision!.options.findIndex(o => JSON.stringify(o.value) === JSON.stringify({ player: A }));
  h.do({ type: 'decide', seat: D, choice: aim });
  assert.equal(h.state.suspension?.type, 'burstPick');
  html = net.update(viewFor(h.state, D), legalActions(h.state, D));
  assert.ok(net.has({ btn: 'burstundo' }), 'once #1 is aimed, its aim can be taken back');
});

test('CT-578: after the first pick the bar offers to play only that one, and the click erases the rest', () => {
  const { h, A, D } = battle(35815);
  ui.show(structuredClone(h.state));
  ui.click({ act: 'token', id: tok(D, 3) });
  let html = ui.html();
  assert.equal(/Play only/.test(html), false, 'not while the first is being aimed: at least one is played');
  ui.click({ act: 'player', p: A });
  assert.equal(ui.state().suspension?.type, 'burstPick');
  const stop = ui.state().decision!.options.findIndex(o => /Play only 1/.test(o.label));
  assert.ok(stop >= 0, 'the engine offers the stop');
  html = ui.html();
  assert.match(html, new RegExp(`data-btn="decide" data-i="${stop}"[^>]*>[^<]*Play only 1 — erase the other 2`),
    'and the bar draws it as a button');
  ui.click({ btn: 'decide', i: stop });
  const s = ui.state();
  assert.deepEqual(s.stack.map(i => i.x), [3], 'the one picked is cast');
  assert.equal(Object.values(s.entities).filter(t => t.kind === 'spellToken' && t.controller === D).length, 0,
    'the other two are erased');
});
