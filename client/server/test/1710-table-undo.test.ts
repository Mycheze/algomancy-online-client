/* Spec 27: undo at a multiplayer table, inside a hidden step (owner, 2026-11-29:
 * "Undo should still be possible during sync phases"). A player takes back
 * their own last move; the other players' moves stand; outside a hidden step,
 * or with no move of theirs in it, there is nothing to take back. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { legalActions } from '../../engine/src/apply.ts';
import { createTableRecord, joinTable, setTableHooks, tableAction, tableUndo } from '../table.ts';

setTableHooks({ send: () => {}, boot: () => 'test', build: () => null });
// a table saves itself as it goes: never into var/
process.env['ALGO_TABLES_DIR'] = mkdtempSync(join(tmpdir(), 'algo-tables-'));
process.env['ALGO_TABLE_HISTORY_FILE'] = join(process.env['ALGO_TABLES_DIR'], 'history.jsonl');
const sock = (): WebSocket => ({ readyState: 1 }) as unknown as WebSocket;

test('spec 27: a player takes back their own move in the hidden planning step; the others\' stand', () => {
  const t = createTableRecord({ code: 'UNDO', seed: 9, size: 3, bots: 0, mode: 'shared' });
  const ws = [sock(), sock(), sock()];
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  assert.ok(t.state, 'the table dealt');
  assert.equal(t.segKey, 'plan', 'the resource step is a hidden step');
  const activate = (seat: number) => legalActions(t.state!, seat).find(a => a.type === 'activateResource')!;
  tableAction(ws[0]!, activate(0));
  tableAction(ws[1]!, activate(1));
  const open = (seat: number) => t.state!.players[seat]!.resources.filter(r => r.state !== 'dormant').length;
  assert.equal(open(0), 1);
  assert.equal(open(1), 1);
  tableUndo(ws[0]!);
  assert.equal(open(0), 0, 'P0\'s activation is taken back');
  assert.equal(open(1), 1, 'P1\'s stands');
  assert.throws(() => tableUndo(ws[2]!), /not moved/, 'P2 has nothing of theirs to take back');
});

test('spec 27: once the hidden step has closed there is nothing to take back', () => {
  const t = createTableRecord({ code: 'UND2', seed: 10, size: 3, bots: 0, mode: 'shared' });
  const ws = [sock(), sock(), sock()];
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  for (let seat = 0; seat < 3; seat++) tableAction(ws[seat]!, { type: 'donePlanning', seat });
  assert.notEqual(t.state!.planningDone, null);
  assert.throws(() => tableUndo(ws[0]!));
});
