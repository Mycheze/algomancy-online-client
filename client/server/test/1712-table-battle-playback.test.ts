/* Spec 27 §16: a battle the table moves on by itself (bots, stand-ins, the fast defaults' passes)
 * reaches every person at the table as a playback, a board per move, and never as a jump. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { legalActions } from '../../engine/src/apply.ts';
import type { Action, GameState } from '../../engine/src/types.ts';
import type { PlaybackFrame } from '../../shared/protocol.ts';
import { HIDDEN_CARD } from '../view.ts';
import { createTableRecord, joinTable, setTableHooks, tableAction, type Table } from '../table.ts';

process.env['ALGO_TABLES_DIR'] = mkdtempSync(join(tmpdir(), 'algo-tables-'));
process.env['ALGO_TABLE_HISTORY_FILE'] = join(process.env['ALGO_TABLES_DIR'], 'history.jsonl');

interface Sent { t: string; view?: GameState; frames?: PlaybackFrame[]; step?: string }
const inbox = new Map<WebSocket, Sent[]>();
setTableHooks({ send: (ws, obj) => inbox.get(ws)?.push(obj as Sent), boot: () => 'test', build: () => null });
const sock = (): WebSocket => { const w = { readyState: 1 } as unknown as WebSocket; inbox.set(w, []); return w; };

/** the human: grows, plays what it can, sends everything at the weakest neighbour, blocks nothing */
function human(t: Table, seat: number, legal: Action[]): Action {
  const p = t.state!.players[seat]!;
  const intents = legal.filter(a => a.type === 'declareIntents') as Extract<Action, { type: 'declareIntents' }>[];
  if (intents.length) return intents.sort((a, b) => b.sends.length - a.sends.length)[0]!;
  return legal.find(x => x.type === 'activateResource')
    ?? (p.resources.length < t.state!.turn + 2 ? legal.find(x => x.type === 'recycleForResource') : undefined)
    ?? legal.find(x => x.type === 'playCard')
    ?? legal.find(x => x.type === 'declareAttack')
    ?? legal.find(x => /^done|pass/.test(x.type)) ?? legal[0]!;
}

test('spec 27 §16: a battle fought without you is played back to you, every region of it', () => {
  let regionsSeen = 0, playbacks = 0;
  for (const seed of [31, 32, 33, 34]) {
    const t = createTableRecord({ code: `PB${seed}`, seed, size: 3, bots: 2, mode: 'shared' });
    const ws = sock();
    joinTable(t, ws, 'Me', null);
    const me = t.seats.findIndex(s => !s.bot);
    for (let guard = 0; guard < 600 && t.state!.phase !== 'gameover' && t.state!.turn < 9; guard++) {
      const legal = legalActions(t.state!, me).filter(a => a.type !== 'concede');
      if (!legal.length) break;
      inbox.get(ws)!.length = 0;
      tableAction(ws, human(t, me, legal));
      for (const m of inbox.get(ws)!) {
        if (!m.frames) continue;
        playbacks++;
        assert.equal(m.step, 'battle');
        assert.ok(m.frames.every(f => f.kind === 'battle'));
        // a frame is the seat's own view: no other hand, no deck order
        for (const f of m.frames) {
          f.view.players.forEach((p, i) => { if (i !== me) assert.ok(p.hand.every(c => c === HIDDEN_CARD), 'no other hand'); });
          assert.ok(f.events.some(e => e.msg), 'a frame tells what happened');
          // nobody else's formation still being set, nor their undeclared intents (CR 905.2)
          assert.ok(Object.keys(f.view.battle?.pendingCols ?? {}).every(k => Number(k) === me), 'no other pending formation');
          assert.ok((f.view.intents ?? []).every((p, i) => i === me || !p || (p as { hidden?: boolean }).hidden || p.sends.length === 0),
            'no other intent');
        }
        const regions = new Set(m.frames.filter(f => f.view.battle).map(f => f.view.battle!.region));
        regionsSeen += regions.size;
      }
    }
  }
  assert.ok(playbacks > 0, 'battles the bots moved on were played back');
  assert.ok(regionsSeen > 1, 'more than one region was shown');
});

test('spec 27 §16: your own move alone is the update, not a playback', () => {
  const t = createTableRecord({ code: 'PBOWN', seed: 35, size: 3, bots: 0, mode: 'shared' });
  const ws = [sock(), sock(), sock()];
  ws.forEach((w, i) => joinTable(t, w, `P${i}`, null));
  for (let guard = 0; guard < 300 && t.state!.turn < 4; guard++) {
    const seat = [0, 1, 2].find(x => legalActions(t.state!, x).some(a => a.type !== 'concede'));
    if (seat === undefined) break;
    inbox.get(ws[seat]!)!.length = 0;
    const was = t.state!.phase;
    tableAction(ws[seat]!, human(t, seat, legalActions(t.state!, seat).filter(a => a.type !== 'concede')));
    if (was !== 'battle' && t.state!.phase !== 'battle') assert.ok(inbox.get(ws[seat]!)!.every(m => !m.frames), 'outside a battle nothing is played back');
  }
});
