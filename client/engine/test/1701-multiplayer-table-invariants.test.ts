/* Spec 27, what must hold in every state a table reaches. Played at 3 and 4 seats, draft,
 * by players who gang up (so regions are shared and players are knocked out mid-game):
 *  - priority in a battle only ever goes to a player present in that region (CR 903.6), also
 *    once a knockout leaves two at the table in the middle of a battle (spec Q3)
 *  - nobody is handed an empty pack to draft from: a knocked-out seat's pack is recycled
 *    and the packs pass among the living (CR 409.5, spec Q2)
 *  - a knocked-out seat has nothing to do */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, createTable, forcedAction, IllegalAction, legalActions } from '../src/apply.ts';
import type { Action, GameState } from '../src/types.ts';

function play(seats: number, seed: number, check: (s: GameState) => void): GameState {
  let { state } = createTable(seed, Array.from({ length: seats }, (_, i) => `P${i}`), 'draft');
  let r = seed * 7919;
  const rand = (): number => { r = (r * 1664525 + 1013904223) >>> 0; return r / 2 ** 32; };
  for (let i = 0; i < 4000 && state.phase !== 'gameover'; i++) {
    check(state);
    const s = state;
    const f = forcedAction(s);
    const all: Action[] = f ? [f] : s.players.flatMap(p => legalActions(s, p.seat)).filter(a => a.type !== 'concede');
    assert.ok(all.length, `seed ${seed}: nobody can move (${s.phase})`);
    const gang = all.filter(a => a.type === 'declareIntents' && a.sends.length);
    const a = gang.length && rand() < 0.8 ? gang[Math.floor(rand() * gang.length)]! : all[Math.floor(rand() * all.length)]!;
    try { state = apply(s, a).state; } catch (err) { if (!(err instanceof IllegalAction)) throw err; }
  }
  return state;
}

test('CR 903.6: in a table battle priority goes only to the players present in that region', () => {
  let windows = 0, knockouts = 0;
  for (const seats of [3, 4]) for (let seed = 1; seed <= 6; seed++) {
    const end = play(seats, seed, s => {
      const b = s.battle;
      if (s.phase !== 'battle' || !b || s.priority === null) return;
      windows++;
      const here = [b.defender, ...(b.attackers ?? [b.attacker])];
      assert.ok(here.includes(s.priority), `${seats} seats, seed ${seed}, turn ${s.turn}: ${s.players[s.priority]!.name} has priority in a battle they are not in`);
      assert.ok(!s.players[s.priority]!.out, 'and never a player who is out');
    });
    knockouts += end.players.filter(p => p.out).length;
  }
  assert.ok(windows > 100 && knockouts > 0, `positive control: ${windows} priority windows, ${knockouts} knockouts`);
});

test('CR 409.5, spec Q2: after a knockout nobody drafts from an empty pack', () => {
  let afterKnockout = 0;
  for (const seats of [3, 4]) for (let seed = 1; seed <= 6; seed++) {
    play(seats, seed, s => {
      for (const p of s.players) {
        if (p.out) { assert.ok(!legalActions(s, p.seat).some(a => a.type !== 'concede'), `${p.name} is out and still has moves`); continue; }
        if (s.phase !== 'planning' || !s.draftDone || s.draftDone[p.seat]) continue;
        if (s.players.some(x => x.out)) afterKnockout++;
        assert.ok(s.packs[p.seat]!.length > 0, `${seats} seats, seed ${seed}, turn ${s.turn}: ${p.name} is handed an empty pack`);
      }
    });
  }
  assert.ok(afterKnockout > 0, 'positive control: draft steps after a knockout were checked');
});
