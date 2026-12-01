/* Spec 27: "Propose a fix" at a table: a fix lands only once every other living player agrees
 * (server/table-fix.ts), as an `amend` action or as a cut of the log. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { apply, hiddenSegment, legalActions } from '../../engine/src/apply.ts';
import type { Action } from '../../engine/src/types.ts';
import { createTableRecord, joinTable, openingBoard, setTableHooks, tableAction, tableUndo, type Table } from '../table.ts';
import { answerTableFix, proposeTableFix, tableCuts, tableFixInfo } from '../table-fix.ts';

process.env['ALGO_TABLES_DIR'] = mkdtempSync(join(tmpdir(), 'algo-tables-'));
process.env['ALGO_TABLE_HISTORY_FILE'] = join(process.env['ALGO_TABLES_DIR'], 'history.jsonl');
const inbox = new Map<WebSocket, { t: string; rewound?: boolean }[]>();
setTableHooks({ send: (ws, obj) => inbox.get(ws)?.push(obj as { t: string }), boot: () => 'test', build: () => null });
const sock = (): WebSocket => { const w = { readyState: 1 } as unknown as WebSocket; inbox.set(w, []); return w; };

function deal(code: string, seed: number, size = 3, bots = 0): { t: Table; ws: WebSocket[] } {
  const t = createTableRecord({ code, seed, size, bots, mode: 'shared' });
  const ws = Array.from({ length: size - bots }, sock);
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  return { t, ws };
}
function step(t: Table, ws: WebSocket[]): boolean {
  const seat = ws.findIndex((_, x) => legalActions(t.state!, x).some(a => a.type !== 'concede'));
  if (seat === -1) return false;
  const legal = legalActions(t.state!, seat).filter(a => a.type !== 'concede');
  const a = legal.find(x => x.type === 'activateResource') ?? legal.find(x => x.type === 'playCard')
    ?? legal.find(x => /^done|pass/.test(x.type)) ?? legal[0]!;
  tableAction(ws[seat]!, a);
  return true;
}

test('spec 27: an edit at a table needs every other living player\'s yes', () => {
  const { t } = deal('FIX1', 41);
  const before = t.state!.players[2]!.life;
  assert.deepEqual(proposeTableFix(t, 0, { edit: { kind: 'life', target: 2, life: before - 3 }, reason: 'combat damage was skipped' }), { ok: true });
  const id = t.proposal!.id;
  assert.deepEqual(tableFixInfo(t, 1)!.proposal!.waitingOn, ['P1', 'P2']);
  const one = answerTableFix(t, 1, 'accept', id);
  assert.ok(one.ok && one.how === 'agreed');
  assert.equal(t.state!.players[2]!.life, before, 'one yes is not enough');
  assert.equal(tableFixInfo(t, 1)!.proposal!.agreed, true);
  assert.deepEqual(tableFixInfo(t, 0)!.proposal!.waitingOn, ['P2']);
  const two = answerTableFix(t, 2, 'accept', id);
  assert.ok(two.ok && two.how === 'applied');
  assert.equal(t.state!.players[2]!.life, before - 3);
  assert.equal(t.actions.at(-1)!.type, 'amend', 'the fix is logged like any action, so a restart replays it');
  for (const s of t.seats) {
    assert.equal(s.log.filter(l => l.startsWith('🛠 Agreed fix')).length, 1, 'one line for one fix');
    assert.ok(s.log.some(l => l.startsWith('🛠 Agreed fix') && l.includes('agreed by everyone at the table')));
  }
});

test('spec 27: one no ends it, the proposer waits, and only the proposer withdraws', () => {
  const { t } = deal('FIX2', 42);
  proposeTableFix(t, 1, { edit: { kind: 'drawCards', target: 1, n: 1 }, reason: 'my draw never happened' });
  const id = t.proposal!.id;
  assert.equal(answerTableFix(t, 0, 'cancel', id).ok, false);
  assert.equal(answerTableFix(t, 1, 'accept', id).ok, false, 'the proposer does not agree with themselves');
  const no = answerTableFix(t, 2, 'decline', id);
  assert.ok(no.ok && no.how === 'declined');
  assert.equal(t.proposal, null);
  const again = proposeTableFix(t, 1, { edit: { kind: 'drawCards', target: 1, n: 1 }, reason: 'my draw never happened' });
  assert.ok(!again.ok && /wait/.test(again.why));
});

test('spec 27: a player who is out has no say, and a table of bots cannot agree to anything', () => {
  const { t, ws } = deal('FIX3', 43);
  tableAction(ws[2]!, { type: 'concede', seat: 2 } as Action);
  assert.ok(t.state!.players[2]!.out);
  proposeTableFix(t, 0, { edit: { kind: 'drawCards', target: 0, n: 1 }, reason: 'testing the agreement' });
  assert.equal(answerTableFix(t, 2, 'accept', t.proposal!.id).ok, false, 'the knocked-out seat cannot answer');
  const yes = answerTableFix(t, 1, 'accept', t.proposal!.id);
  assert.ok(yes.ok && yes.how === 'applied', 'the one living player is everyone');
  const bots = deal('FIX4', 44, 3, 2);
  const lone = proposeTableFix(bots.t, 0, { edit: { kind: 'drawCards', target: 0, n: 1 }, reason: 'testing the agreement' });
  assert.ok(!lone.ok && /nobody else/.test(lone.why));
});

test('spec 27: a rewind at a table cuts the log, rebuilds every seat and is offered only at a board everyone saw', () => {
  const { t, ws } = deal('FIX5', 45);
  for (let i = 0; i < 60 && t.state!.turn < 3; i++) if (!step(t, ws)) break;
  const cuts = tableCuts(t, 0);
  assert.ok(cuts.length > 0, 'something to go back to');
  // re-deal and replay, to read the board each cut goes back to
  let s = openingBoard(t);
  const boards = [s];
  for (const a of t.actions) { s = apply(s, a).state; boards.push(s); }
  for (const c of cuts) {
    // a hidden step's first board is the one its barrier showed everyone
    const seg = hiddenSegment(boards[c.to]!);
    const stepStart = c.to > 0 && (seg !== hiddenSegment(boards[c.to - 1]!) || boards[c.to]!.turn !== boards[c.to - 1]!.turn);
    assert.ok(seg === null || stepStart, `cut ${c.label} is at a public board`);
    assert.ok(!/__HIDDEN__/.test(c.label));
  }
  const cut = cuts.at(-1)!;
  proposeTableFix(t, 0, { rewind: cut.to, reason: 'the engine skipped my resource', takeBack: false });
  inbox.forEach(m => { m.length = 0; });
  answerTableFix(t, 1, 'accept', t.proposal!.id);
  const out = answerTableFix(t, 2, 'accept', t.proposal!.id);
  assert.ok(out.ok && out.how === 'applied');
  assert.ok(t.actions.length >= cut.to, 'the log was cut (and the table moved on by itself from there)');
  for (const w of ws) assert.ok(inbox.get(w)!.some(m => m.t === 'joined' && m.rewound), 'every seat gets the board afresh');
  for (const s2 of t.seats) assert.ok(s2.log.at(-1) !== undefined && s2.log.some(l => l.startsWith('🛠 Agreed fix: rewind')));
  // the table plays on
  for (let i = 0; i < 20; i++) if (!step(t, ws)) break;
});

test('spec 27: a move made while a fix waits drops the fix', () => {
  const { t, ws } = deal('FIX6', 46);
  proposeTableFix(t, 0, { edit: { kind: 'drawCards', target: 0, n: 1 }, reason: 'testing the agreement' });
  step(t, ws);
  assert.equal(t.proposal, null);
});

test('spec 27: a fix made inside a hidden step reaches everyone at once, and no take-back reaches past it', () => {
  const { t, ws } = deal('FIX7', 47);
  assert.notEqual(t.segKey, null, 'turn 1 opens on a hidden step');
  const act = legalActions(t.state!, 0).find(a => a.type === 'activateResource')!;
  tableAction(ws[0]!, act);
  proposeTableFix(t, 0, { edit: { kind: 'drawCards', target: 0, n: 1 }, reason: 'my draw never happened' });
  answerTableFix(t, 1, 'accept', t.proposal!.id);
  answerTableFix(t, 2, 'accept', t.proposal!.id);
  for (const s of t.seats) assert.equal(s.log.filter(l => l.startsWith('🛠 Agreed fix')).length, 1, 'every seat has the line now');
  assert.throws(() => tableUndo(ws[0]!), /agreed fix stands/);
});
