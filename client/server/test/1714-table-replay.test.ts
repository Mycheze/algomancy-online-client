/* Spec 27: a finished table is kept to be watched again, and the browser's replay viewer
 * (ui/replayserver.ts) deals it and walks it to the same end. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import type { Action } from '../../engine/src/types.ts';
import { createTableRecord, joinTable, readTableReplay, setTableHooks, tableAction } from '../table.ts';
import { ReplayServer } from '../../ui/replayserver.ts';

const dir = mkdtempSync(join(tmpdir(), 'algo-tables-'));
process.env['ALGO_TABLES_DIR'] = dir;
process.env['ALGO_TABLE_HISTORY_FILE'] = join(dir, 'history.jsonl');
process.env['ALGO_TABLE_REPLAYS_DIR'] = join(dir, 'replays');
setTableHooks({ send: () => {}, boot: () => 'test', build: () => null });

test('spec 27: a finished table keeps its replay, and the replay ends where the game did', () => {
  const t = createTableRecord({ code: 'RPL1', seed: 51, size: 3, bots: 2, mode: 'shared' });
  const ws = { readyState: 1 } as unknown as WebSocket;
  joinTable(t, ws, 'Ana', 'acct-ana');
  const me = t.seats.findIndex(s => !s.bot);
  assert.equal(readTableReplay('RPL1'), null, 'nothing is kept while the game is on');
  // out at once: the bots play the rest to the end inside the same settle
  tableAction(ws, { type: 'concede', seat: me } as Action);
  assert.equal(t.state!.phase, 'gameover');
  assert.ok(existsSync(join(dir, 'replays', 'RPL1.json')));
  const file = readTableReplay('rpl1')!;
  assert.deepEqual(file.users, t.seats.map(s => (s.bot ? null : s.user)));
  assert.equal(file.actions.length, t.actions.length);
  const rs = new ReplayServer(file, me, false);
  rs.seek(rs.total);
  assert.equal(rs.refused, null, 'every move replays');
  const v = rs.view();
  assert.equal(v.phase, 'gameover');
  assert.equal(v.winner, t.state!.winner);
  assert.deepEqual(v.players.map(p => p.place), t.state!.players.map(p => p.place));
  // the seat's own view: the other hands stay hidden in a replay of your own game
  assert.ok(v.players.every((p, i) => i === me || p.hand.every(c => c === '__HIDDEN__')));
});
