/* Free-for-all at three and four seats (spec client/docs/27-multiplayer.md):
 * the ring, the intents step, region order, two attackers in one region,
 * priority round the table, elimination, and the switch to 1v1 at two. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from '../src/harness.ts';
import { E } from '../src/engine.ts';
import { IllegalAction } from '../src/apply.ts';
import type { Seat } from '../src/types.ts';
import { ent, spawn } from './util.ts';

const FOUR = ['Ana', 'Bo', 'Cy', 'Dee'];

function eng(h: Harness): E { return new E(h.state); }

/** every living seat finishes planning and haste, so the battle phase opens */
function toBattle(h: Harness): void {
  for (const p of h.state.players) if (!p.out && h.state.planningDone[p.seat] === false) h.do({ type: 'donePlanning', seat: p.seat });
  for (const p of h.state.players) {
    if (h.state.phase === 'planning' && h.state.hasteDone && !h.state.hasteDone[p.seat]) h.do({ type: 'doneHaste', seat: p.seat });
  }
}

/** nobody attacks: every living seat locks an empty plan */
function allStay(h: Harness): void {
  for (const p of h.state.players) if (!p.out && h.state.intents?.[p.seat] === null) h.do({ type: 'declareIntents', seat: p.seat, sends: [] });
}

function toDeploy(h: Harness): void { toBattle(h); allStay(h); }

/** deployment done for everyone, into the next turn's battle with initiative `ip` */
function nextBattle(h: Harness, ip?: Seat): void {
  while (h.state.phase === 'deploy') h.do({ type: 'doneDeploying', seat: h.state.deployPlayer ?? h.state.deployDone!.findIndex(d => !d) });
  if (ip !== undefined) h.state.initiative = ip;
  toBattle(h);
}

function passRound(h: Harness): void {
  const start = h.state.battle?.step;
  for (let i = 0; i < 6 && h.state.battle?.step === start && h.state.priority !== null; i++) {
    h.do({ type: 'passPriority', seat: h.state.priority });
  }
}

test('CR 900.4b: four seats sit in a ring; left is clockwise, and the initiative goes round it', () => {
  const h = new Harness(7, FOUR);
  const e = eng(h);
  assert.equal(h.state.setup, 'ffa');
  assert.equal(h.state.players.length, 4);
  assert.equal(h.state.regions.length, 4);
  assert.equal(e.leftOf(0), 1);
  assert.equal(e.rightOf(0), 3);
  assert.equal(e.leftOf(3), 0);
  const ip = h.state.initiative;
  toDeploy(h);
  nextBattle(h);
  assert.equal(h.state.initiative, (ip + 1) % 4, 'the initiative passes to the next seat clockwise');
});

test('CR 905.2: intents are locked one by one and revealed together; battles go clockwise from the IP\'s left', () => {
  const h = new Harness(11, FOUR);
  toDeploy(h);
  const anaA = spawn(h, 0, 'Curio Drifter');
  const anaB = spawn(h, 0, 'Rune Channeler');
  const cyA = spawn(h, 2, 'Curio Drifter');
  const deeA = spawn(h, 3, 'Rune Channeler');
  nextBattle(h, 2);
  assert.ok(h.state.intents, 'the intents step is open');
  assert.equal(h.state.battle, null);
  // Ana attacks Bo (her left) with both; Cy attacks Bo (his right); Dee attacks Ana (her left)
  h.do({ type: 'declareIntents', seat: 0, sends: [{ id: anaA, to: 1 }, { id: anaB, to: 1 }] });
  assert.equal(ent(h, anaA)!.region, h.state.regions.findIndex(r => r.owner === 0), 'nothing moves until all have locked');
  assert.throws(() => h.do({ type: 'declareIntents', seat: 2, sends: [{ id: cyA, to: 0 }] }), IllegalAction,
    'Cy cannot attack Ana, who sits across');
  h.do({ type: 'declareIntents', seat: 2, sends: [{ id: cyA, to: 1 }] });
  h.do({ type: 'declareIntents', seat: 3, sends: [{ id: deeA, to: 0 }] });
  h.do({ type: 'declareIntents', seat: 1, sends: [] });
  assert.equal(h.state.intents, null);
  assert.equal(ent(h, anaA)!.region, 1, 'Ana\'s units are in Bo\'s region');
  // IP is Cy (2): the order starts at Dee's region (3), then Ana's (0), Bo's (1), Cy's (2)
  const b = h.state.battle!;
  assert.equal(b.defender, 0, 'Ana\'s region is fought first');
  assert.deepEqual(b.attackers, [3]);
  assert.deepEqual(h.state.battleQueue, [1], 'then Bo\'s region');
});

test('CR 903.5: two attackers in one region keep two formations; blocks and damage follow each column', () => {
  const h = new Harness(13, FOUR);
  toDeploy(h);
  const anaA = spawn(h, 0, 'The Foretold');     // 3/3, no text
  const anaB = spawn(h, 0, 'The Foretold');
  const cyA = spawn(h, 2, 'The Foretold');
  const boB = spawn(h, 1, 'The Foretold');
  nextBattle(h, 1);                               // Bo has the initiative
  h.do({ type: 'declareIntents', seat: 0, sends: [{ id: anaA, to: 1 }, { id: anaB, to: 1 }] });
  h.do({ type: 'declareIntents', seat: 2, sends: [{ id: cyA, to: 1 }] });
  h.do({ type: 'declareIntents', seat: 1, sends: [] });
  h.do({ type: 'declareIntents', seat: 3, sends: [] });
  let b = h.state.battle!;
  assert.equal(b.defender, 1);
  assert.deepEqual(b.attackers, [2, 0], 'attackers in clockwise order from the IP (Bo): Cy, then Ana');
  // every unit brought must be in the formation
  assert.throws(() => h.do({ type: 'declareAttack', seat: 0, columns: [[anaA]] }), IllegalAction);
  h.do({ type: 'declareAttack', seat: 0, columns: [[anaA], [anaB]] });
  assert.equal(h.state.battle!.columns.length, 0, 'Ana\'s formation stays hidden until Cy has set his');
  h.do({ type: 'declareAttack', seat: 2, columns: [[cyA]] });
  b = h.state.battle!;
  assert.deepEqual(b.colOwner, [2, 0, 0]);
  assert.deepEqual(b.columns, [[cyA], [anaA], [anaB]]);
  const e = eng(h);
  assert.deepEqual(e.adjacentInFormation(anaA).map(u => u.id), [anaB], 'Ana\'s columns are adjacent to each other only');
  assert.deepEqual(e.adjacentInFormation(cyA).map(u => u.id), [], 'not across to Ana\'s formation');
  // CR 903.6: priority round the three present, from the IP (Bo) clockwise: Bo, Cy, Ana
  assert.equal(h.state.priority, 1);
  h.do({ type: 'passPriority', seat: 1 });
  assert.equal(h.state.priority, 2);
  h.do({ type: 'passPriority', seat: 2 });
  assert.equal(h.state.priority, 0);
  h.do({ type: 'passPriority', seat: 0 });
  assert.equal(h.state.battle!.step, 'blocks', 'three passes close the window');
  assert.throws(() => h.do({ type: 'declareBlocks', seat: 1, blocks: {}, send: [boB] }), IllegalAction,
    'no counterattack in free-for-all');
  h.do({ type: 'declareBlocks', seat: 1, blocks: { 1: [boB] } });   // Bo blocks Ana's first column
  passRound(h);
  // damage: Cy's 3 and Ana's unblocked 3 to Bo; Ana's blocked 3/3 and Bo's blocker trade
  assert.equal(h.state.players[1]!.life, 30 - 3 - 3);
  assert.ok(!ent(h, anaA), 'Ana\'s blocked unit died to Bo\'s blocker');
  assert.ok(!ent(h, boB), 'and took Bo\'s blocker with it');
  assert.ok(ent(h, anaB) && ent(h, cyA), 'the unblocked attackers live');
  assert.equal(h.state.players[0]!.life, 30, 'blockers never hit a player');
});

test('CR 104.3: a player at 0 is out, their board erased, and the game goes on until one is left', () => {
  const h = new Harness(17, ['Ana', 'Bo', 'Cy']);
  toDeploy(h);
  const boU = spawn(h, 1, 'Curio Drifter');
  const cyU = spawn(h, 2, 'Rune Channeler');
  nextBattle(h, 0);
  allStay(h);
  // deployment: Bo falls
  const e = eng(h);
  e.loseLife(1, 30, 'test');
  h.state = e.s;
  assert.ok(h.state.players[1]!.out, 'Bo is out');
  assert.equal(h.state.players[1]!.place, 3);
  assert.ok(!ent(h, boU), 'his units are erased');
  assert.ok(ent(h, cyU));
  assert.equal(h.state.phase, 'deploy', 'the game goes on');
  const e2 = eng(h);
  assert.equal(e2.leftOf(0), 2, 'the ring closes: Cy is now Ana\'s left');
  assert.equal(e2.ffa, false, 'two left: 1v1 rules from here (spec Q3)');
  e2.s.phase = h.state.phase;
  try { e2.loseLife(0, 30, 'test'); } catch { /* GameEnded */ }
  assert.equal(e2.s.phase, 'gameover');
  assert.equal(e2.s.winner, 2);
  assert.equal(e2.s.players[2]!.place, 1);
  assert.equal(e2.s.players[0]!.place, 2);
});

test('spec Q3: at two players left the battle is the 1v1 attack and counterattack', () => {
  const h = new Harness(19, ['Ana', 'Bo', 'Cy']);
  toDeploy(h);
  const e = eng(h);
  e.loseLife(1, 30, 'test');
  h.state = e.s;
  nextBattle(h);
  assert.equal(h.state.intents ?? null, null, 'no intents step at two players');
  const b = h.state.battle!;
  assert.equal(b.attackers, undefined);
  assert.equal(b.attacker, h.state.initiative);
  assert.notEqual(b.defender, 1, 'the player who is out never defends');
});

test('CR 903.7a: Competitive steps go round the ring one player at a time', () => {
  const units = ['Ephemeral Skywalker', 'Curio Drifter', 'Dune Drifter', 'Rampart Guardian', 'Child of Aether',
    'Tidepool Terror', 'Whispering Mantid', 'Chitin Shredder', 'Crumbling Ancient', 'Slink', 'Resonant Form',
    'Noxious Sporefiend', 'Ambling Mountaintop', 'Bumblecrab', 'Carapace Devourer'];
  const decks = [0, 1, 2].map(() => [...units, ...units]);
  const h = new Harness(23, ['Ana', 'Bo', 'Cy'], 'constructed', undefined, decks, undefined, undefined, { sequential: true });
  for (const p of h.state.players) {
    if (h.state.bottomDone?.[p.seat] === false) {
      h.do({ type: 'bottomCards', seat: p.seat, handIndices: [0, 1] } as never);
    }
  }
  const ip = h.state.initiative, second = (ip + 1) % 3, third = (ip + 2) % 3;
  assert.throws(() => h.do({ type: 'donePlanning', seat: second }), IllegalAction, 'second waits for the IP');
  h.do({ type: 'donePlanning', seat: ip });
  assert.throws(() => h.do({ type: 'donePlanning', seat: third }), IllegalAction, 'third waits for second');
  h.do({ type: 'donePlanning', seat: second });
  h.do({ type: 'donePlanning', seat: third });
  assert.ok(h.state.hasteDone, 'all three done: the haste step');
});

test('CR 604.2c: a spell token travels only with a unit going the same way', () => {
  const h = new Harness(29, ['Ana', 'Bo', 'Cy']);
  toDeploy(h);
  const u = spawn(h, 0, 'Curio Drifter');
  nextBattle(h, 0);
  const e = eng(h);
  const tok = e.createSpellToken(0, 'Luminous Arc', 1, e.homeRegion(0)).id;
  h.state = e.s;
  assert.throws(() => h.do({ type: 'declareIntents', seat: 0, sends: [{ id: tok, to: 1 }] }), IllegalAction,
    'a token alone cannot attack');
  assert.throws(() => h.do({ type: 'declareIntents', seat: 0, sends: [{ id: u, to: 2 }, { id: tok, to: 1 }] }), IllegalAction,
    'nor go a different way from the units');
  h.do({ type: 'declareIntents', seat: 0, sends: [{ id: u, to: 2 }, { id: tok, to: 2 }] });
  assert.equal(h.state.intents![0]!.sends.length, 2, 'Ana attacks Cy, her right in a three-player ring, token riding');
});

test('spec 27: random legal games at three and four seats run to a winner', async () => {
  const { fuzzGame } = await import('./fuzz.ts');
  for (const [seats, mode, seed] of [[3, 'shared', 1], [3, 'draft', 2], [4, 'shared', 3], [4, 'draft', 4]] as const) {
    const r = fuzzGame(seed, 4000, mode, undefined, undefined, seats);
    assert.ok(r.finished, `${seats} seats ${mode} seed ${seed} finished`);
    assert.equal(r.state.players.filter(p => p.place === 1).length, 1, 'one winner');
    assert.equal(r.state.players.filter(p => p.out).length, seats - 1, 'everyone else is out');
  }
});
