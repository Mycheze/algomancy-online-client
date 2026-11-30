/* Spec 27, the multiplayer table under QA: what a seat is told and when, and what the
 * table does for a seat with nothing to decide. In-process, as 1710. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { legalActions } from '../../engine/src/apply.ts';
import type { Action } from '../../engine/src/types.ts';
import { createTableRecord, joinTable, setTableHooks, tableAction, type Table } from '../table.ts';

setTableHooks({ send: () => {}, boot: () => 'test', build: () => null });
// a table saves itself as it goes: never into var/
process.env['ALGO_TABLES_DIR'] = mkdtempSync(join(tmpdir(), 'algo-tables-'));
process.env['ALGO_TABLE_HISTORY_FILE'] = join(process.env['ALGO_TABLES_DIR'], 'history.jsonl');
const sock = (): WebSocket => ({ readyState: 1 }) as unknown as WebSocket;

/** a plain player: makes a resource a turn, and (if `plays`) plays what it can */
function grow(t: Table, seat: number, legal: Action[], plays = true): Action {
  const p = t.state!.players[seat]!;
  return legal.find(x => x.type === 'activateResource')
    ?? (p.resources.length < t.state!.turn + 2 ? legal.find(x => x.type === 'recycleForResource') : undefined)
    ?? (plays ? legal.find(x => x.type === 'playCard') : undefined)
    ?? legal.find(x => /^done|pass/.test(x.type)) ?? legal[0]!;
}

function deal(code: string, seed: number, size = 3): { t: Table; ws: WebSocket[] } {
  const t = createTableRecord({ code, seed, size, bots: 0, mode: 'shared' });
  const ws = Array.from({ length: size }, sock);
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  return { t, ws };
}

test('spec 27: the move that closes a hidden step reaches every seat at once, after what was held', () => {
  const { t, ws } = deal('LOG1', 21);
  const act = (seat: number, type: Action['type']) => tableAction(ws[seat]!, legalActions(t.state!, seat).find(a => a.type === type)!);
  act(0, 'activateResource');
  const p0line = t.seats[0]!.log.at(-1)!;
  assert.ok(!t.seats[1]!.log.includes(p0line), 'P0\'s activation is held from P1 inside the step');
  for (const seat of [0, 1, 2]) act(seat, 'donePlanning');
  assert.ok(t.seats[1]!.log.includes(p0line), 'and revealed at the barrier');
  assert.equal(t.state!.phase, 'deploy', 'turn 1 has no battle to fight: on to deployment');
  act(0, 'doneDeploying');
  act(1, 'doneDeploying');
  // the last one done ends the turn and opens the next turn's hidden resource step at once
  act(2, 'doneDeploying');
  assert.equal(t.state!.turn, 2);
  assert.notEqual(t.segKey, null, 'turn 2 opens on a hidden step');
  for (const seat of [0, 1, 2]) {
    const log = t.seats[seat]!.log;
    assert.ok(log.some(l => l.startsWith('— Turn 2')), `seat ${seat} hears that turn 2 has begun`);
    assert.ok(log.indexOf('P2 is done deploying.') < log.findIndex(l => l.startsWith('— Turn 2')), `seat ${seat}: in order`);
  }
});

test('spec 27: every seat\'s log tells one story: the same lines in the same order once a step is over', () => {
  const { t, ws } = deal('LOG2', 22);
  for (let guard = 0; guard < 400 && t.state!.turn < 3 && t.state!.phase !== 'gameover'; guard++) {
    const seat = [0, 1, 2].find(x => legalActions(t.state!, x).some(a => a.type !== 'concede'));
    if (seat === undefined) break;
    const legal = legalActions(t.state!, seat).filter(a => a.type !== 'concede');
    const a = legal.find(x => x.type === 'activateResource') ?? legal.find(x => x.type === 'playCard')
      ?? legal.find(x => /^done|pass/.test(x.type)) ?? legal[0]!;
    tableAction(ws[seat]!, a);
    if (t.segKey !== null) continue;
    // outside a hidden step nothing is held, so every seat has heard everything; the turn headers
    // and step lines (no seat's own) must stand in one order for all
    const shared = (seat: number) => t.seats[seat]!.log.filter(l => /^— Turn|step|Deployment|Regroup|End of turn/.test(l));
    assert.deepEqual(shared(1), shared(0), `seat 1's log runs as seat 0's (turn ${t.state!.turn})`);
    assert.deepEqual(shared(2), shared(0), `seat 2's log runs as seat 0's (turn ${t.state!.turn})`);
  }
  assert.ok(t.state!.turn >= 2, 'the table got past its first turn');
});

test('spec 27 fast defaults: a seat with no unit at home is not asked to declare attacks', () => {
  const { t, ws } = deal('INT1', 23);
  let asked = 0;
  for (let guard = 0; guard < 1500 && t.state!.turn < 6 && t.state!.phase !== 'gameover'; guard++) {
    const s = t.state!;
    if (s.intents) {
      for (let seat = 0; seat < 3; seat++) {
        const home = s.regions.findIndex(r => r.owner === seat);
        const units = Object.values(s.entities).filter(u => u.kind === 'unit' && u.controller === seat && u.region === home && !u.absent && !u.allured);
        const offered = legalActions(s, seat).some(a => a.type === 'declareIntents');
        if (!units.length) assert.ok(!offered, `turn ${s.turn}: seat ${seat} has no unit and is still asked to declare`);
        if (offered) asked++;
      }
    }
    const seat = [0, 1, 2].find(x => legalActions(s, x).some(a => a.type !== 'concede'));
    if (seat === undefined) break;
    const legal = legalActions(s, seat).filter(a => a.type !== 'concede');
    tableAction(ws[seat]!, grow(t, seat, legal));
  }
  assert.ok(asked > 0, 'a seat with units was asked');
});

// ── the ready-up room: who a player is ─────────────────────────────────────

test('spec 27: a ready-up room seats a reload by its key, and two people of one name stay two', async () => {
  const { openPregame, joinPregame, pregameView, renamePregame } = await import('../pregame.ts');
  const pg = openPregame('KEY1', { mode: 'draft', competitive: false, clock: null });
  const a = sock(), b = sock(), c = sock();
  const pa = joinPregame(pg, a, 'Player', null, null, '{}', null);
  const pb = joinPregame(pg, b, 'Player', null, null, '{}', null);
  assert.deepEqual(pg.players.map(p => p.name), ['Player', 'Player 2'], 'one name, shown apart');
  assert.notEqual(pa.key, pb.key);
  // the second Player reloads while the first is still connected: their key, not the name, decides
  (b as { readyState: number }).readyState = 3;
  const again = joinPregame(pg, c, 'Player', null, null, '{}', null, pb.key);
  assert.equal(again, pb, 'the reload takes back its own place');
  assert.equal(pg.players.length, 2, 'and is not seated twice');
  assert.equal((pregameView(pg, c) as { key?: string }).key, pb.key, 'the view hands the key back to its own browser only');
  assert.notEqual((pregameView(pg, a) as { key?: string }).key, pb.key);
  renamePregame(c, 'Gember');
  assert.deepEqual(pg.players.map(p => p.name), ['Player', 'Gember'], 'a name typed in the room is the name shown');
});

test('spec 27: a table started from a ready-up room seats a reload by its key, not its name', () => {
  const t = createTableRecord({ code: 'KEY2', seed: 31, size: 3, bots: 0, mode: 'shared' });
  const ws = [sock(), sock(), sock()];
  const keys = ['a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24)];
  ws.forEach((w, i) => joinTable(t, w, i === 0 ? 'Ana' : `Player${i === 2 ? ' 2' : ''}`, null, null, null, keys[i]!));
  assert.ok(t.state);
  // "Player 2" reloads; their browser still asks for the name "Player"
  const back = sock();
  assert.equal(joinTable(t, back, 'Player', null, null, null, keys[2]!), 2, 'their own seat, though the name they ask for is another seat\'s');
  assert.throws(() => joinTable(t, sock(), 'Player', null, null, null, 'd'.repeat(24)), /already started/, 'a stranger with that name is not seated');
});

// ── a restart ───────────────────────────────────────────────────────────────

test('spec 27: a table survives a restart: replayed from its file, every seat\'s board, log and hidden step as they were', async () => {
  const { readFileSync } = await import('node:fs');
  const { restoreTable } = await import('../table.ts');
  const { t, ws } = deal('SAVE', 41);
  for (let guard = 0; guard < 400 && t.state!.turn < 3; guard++) {
    const seat = [0, 1, 2].find(x => legalActions(t.state!, x).some(a => a.type !== 'concede'))!;
    tableAction(ws[seat]!, grow(t, seat, legalActions(t.state!, seat).filter(a => a.type !== 'concede')));
  }
  // stop inside a hidden step with one seat's move held from the others
  const seat = [0, 1, 2].find(x => legalActions(t.state!, x).some(a => a.type === 'activateResource' || a.type === 'recycleForResource'));
  if (seat !== undefined) tableAction(ws[seat]!, legalActions(t.state!, seat).find(a => a.type === 'activateResource' || a.type === 'recycleForResource')!);
  const saved = JSON.parse(readFileSync(join(process.env['ALGO_TABLES_DIR']!, 'SAVE.json'), 'utf8'));
  const back = restoreTable(saved);
  assert.deepEqual(back.state, t.state, 'the same board');
  assert.equal(back.segKey, t.segKey, 'the same hidden step');
  assert.deepEqual(back.seats.map(s => s.log), t.seats.map(s => s.log), 'every seat\'s log');
  assert.deepEqual(back.seats.map(s => s.held.length), t.seats.map(s => s.held.length), 'what is still held, held');
  assert.deepEqual(back.segActions, t.segActions, 'an undo after the restart has the same moves to take back');
});

// ── a player who leaves ─────────────────────────────────────────────────────

test('spec 27 §12: a player gone past the grace period is played for, then conceded; three are not held by one', async () => {
  const { tickTables, tableSocketClosed, AWAY_GRACE_MS } = await import('../table.ts');
  const { t, ws } = deal('AWAY', 51);
  tableSocketClosed(ws[2]!);
  assert.ok(t.seats[2]!.awaySince, 'P2 is away');
  for (const seat of [0, 1]) tableAction(ws[seat]!, { type: 'donePlanning', seat });
  assert.equal(t.state!.phase, 'planning', 'the table waits on P2 inside the grace period');
  tickTables(Date.now() + AWAY_GRACE_MS / 2);
  assert.equal(t.state!.phase, 'planning', 'still waiting, half way through it');
  tickTables(Date.now() + AWAY_GRACE_MS + 1000);
  assert.notEqual(t.state!.phase, 'planning', 'past it, P2\'s planning is finished for them');
  assert.ok(!t.state!.players[2]!.out, 'and P2 is still in the game');
  // P2 comes back: they play on, nobody plays for them
  joinTable(t, sock(), 'P2', null);
  assert.ok(!t.seats[2]!.standIn && t.seats[2]!.awaySince === undefined, 'back, and playing for themselves');
  tableSocketClosed(t.seats[2]!.socket!);
  tickTables(Date.now() + 2 * AWAY_GRACE_MS + 1000);
  assert.ok(t.state!.players[2]!.out, 'gone for the grace period twice over: conceded');
  assert.notEqual(t.state!.phase, 'gameover', 'and the game goes on for the other two');
});

// ── soft locks ──────────────────────────────────────────────────────────────

/** a table played by players who gang up on the weakest (so regions are shared), every seat
 * sometimes making the move the table would make for it while it is away */
async function playOut(code: string, seed: number, size: number, each: (t: Table) => void): Promise<Table> {
  const { standInMove } = await import('../table.ts');
  const t = createTableRecord({ code, seed, size, bots: 0, mode: 'shared' });
  const ws = Array.from({ length: size }, sock);
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  let r = seed;
  const rand = (): number => { r = (r * 1664525 + 1013904223) >>> 0; return r / 0x100000000; };
  for (let guard = 0; guard < 3000 && t.state!.phase !== 'gameover' && t.state!.turn <= 10; guard++) {
    each(t);
    const s = t.state!;
    const movers = s.players.map(p => p.seat).filter(x => legalActions(s, x).some(a => a.type !== 'concede'));
    assert.ok(movers.length, `turn ${s.turn} ${s.phase} ${s.battle?.step ?? ''}: the game is waiting on nobody`);
    const seat = movers[Math.floor(rand() * movers.length)]!;
    // the move the table makes for a player who is away must always be accepted
    if (rand() < 0.15) { tableAction(ws[seat]!, standInMove(legalActions(s, seat).filter(a => a.type !== 'concede'))); continue; }
    const legal = legalActions(s, seat).filter(a => a.type !== 'concede');
    const live = s.players.filter(p => !p.out && p.seat !== seat).sort((a, z) => a.life - z.life);
    const gang = legal.filter(a => a.type === 'declareIntents' && a.sends.length && a.sends.every(x => x.to === live[0]?.seat));
    const a = gang.sort((x, y) => (y as { sends: unknown[] }).sends.length - (x as { sends: unknown[] }).sends.length)[0]
      ?? legal.find(x => x.type === 'declareAttack') ?? grow(t, seat, legal);
    tableAction(ws[seat]!, a);
  }
  assert.ok(t.state!.phase === 'gameover' || t.state!.turn > 10, 'the table played on to the end or ten turns');
  return t;
}

test('spec 27: no soft lock — someone can always move, and the stand-in for an away player always lands', async () => {
  let shared = 0;
  for (const [i, size] of [[0, 3], [1, 4], [2, 3], [3, 4]] as const) {
    await playOut(`LOCK${i}`, 60 + i, size, t => { if ((t.state!.battle?.attackers?.length ?? 0) > 1) shared++; });
  }
  assert.ok(shared > 0, 'positive control: regions were shared along the way');
});

test('CR 903.4: an attacker who brought one unit into a shared region is not asked to form it up', async () => {
  for (const [i, size] of [[0, 3], [1, 4]] as const) {
    await playOut(`ONE${i}`, 70 + i, size, t => {
      const s = t.state!, b = s.battle;
      if (!b?.attackers || b.step !== 'declare') return;
      for (const x of b.attackers) {
        if (b.declared?.includes(x)) continue;
        const mine: unknown[] = Object.values(s.entities).filter(u => u.kind === 'unit' && u.controller === x && u.region === b.region && !u.allured);
        if (mine.length <= 1) { assert.ok(!legalActions(s, x).some(a => a.type === 'declareAttack'), `seat ${x} is asked to form up ${mine.length} unit`); }
      }
    });
  }
});

// ── the record ──────────────────────────────────────────────────────────────

test('spec 27: a finished table is recorded for its signed-in players, apart from every 1v1 number', async () => {
  const { tablesFor, resetTableHistory } = await import('../table-history.ts');
  const { readFileSync } = await import('node:fs');
  const t = createTableRecord({ code: 'REC1', seed: 81, size: 3, bots: 0, mode: 'shared' });
  const ws = [sock(), sock(), sock()];
  joinTable(t, ws[0]!, 'Ana', 'u-ana');
  joinTable(t, ws[1]!, 'Bo', 'u-bo');
  joinTable(t, ws[2]!, 'Guest', null);
  // two concede: the third wins, and the game is over
  tableAction(ws[2]!, { type: 'concede', seat: 2 });
  assert.notEqual(t.state!.phase, 'gameover', 'one out of three: the game goes on');
  tableAction(ws[1]!, { type: 'concede', seat: 1 });
  assert.equal(t.state!.phase, 'gameover');
  const ana = tablesFor('u-ana'), bo = tablesFor('u-bo');
  assert.deepEqual([ana.games, ana.wins, bo.games, bo.wins], [1, 1, 1, 0], 'a game played for each account; the winner\'s win');
  assert.equal(ana.recent[0]!.place, 1);
  assert.equal(bo.recent[0]!.place, 2);
  assert.deepEqual(bo.recent[0]!.players.map(p => p.name), ['Ana', 'Bo', 'Guest'], 'everyone at the table, by placing');
  // a restart replays the end: it is not recorded twice
  const { restoreTable } = await import('../table.ts');
  restoreTable(JSON.parse(readFileSync(join(process.env['ALGO_TABLES_DIR']!, 'REC1.json'), 'utf8')));
  resetTableHistory();
  assert.equal(tablesFor('u-ana').games, 1, 'once, from the file too');
  // and the 1v1 record never sees it: the table writes only its own file
  const src = readFileSync(new URL('../table.ts', import.meta.url), 'utf8') + readFileSync(new URL('../table-history.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from '\.\/accounts\.ts'|recordGame|historyFile\(/, 'no rating, ladder, deck, trio or card-stats fold can count a table');
});
