/* Spec 27 §16: who is fighting, and whose cards are whose, at a table. A unit
 * and a stack item carry their controller's seat colour and name; the battle
 * bar says whose region is fought in, who invades, what comes next and
 * everyone's life; the moment between battles lights the defender and draws an
 * arrow from each invader. A duel is untouched. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GameState, Seat } from '../../engine/src/types.ts';
import { avatarMarks, battleBarHtml, momentHtml, ownerAttrs } from '../battleclarity.ts';

const table = (o: Partial<GameState> = {}): GameState => ({
  turn: 3, phase: 'battle',
  players: [{ name: 'Ana', life: 18 }, { name: 'Bo', life: 22 }, { name: 'Cy', life: 14 }, { name: 'Dee', life: 25 }],
  regions: [{ owner: 0 }, { owner: 1 }, { owner: 2 }, { owner: 3 }],
  battle: { region: 2, defender: 2, attacker: 1, attackers: [1, 0] },
  battleQueue: [2, 0],
  ...o,
} as unknown as GameState);

test('spec 27 §16: a unit at a table carries its controller\'s seat and name; a duel carries nothing', () => {
  assert.equal(ownerAttrs(table(), 1 as Seat, 0 as Seat), ' data-own="1" data-ownname="Bo"');
  assert.equal(ownerAttrs(table(), 0 as Seat, 0 as Seat), ' data-own="0" data-ownname="You"');
  const duel = table({ players: [{ name: 'Ana' }, { name: 'Bo' }] as GameState['players'] });
  assert.equal(ownerAttrs(duel, 1 as Seat, 0 as Seat), '');
});

test('spec 27 §16: the battle bar names the defender, the invaders, what comes next, and every life', () => {
  const html = battleBarHtml(table(), 0 as Seat);
  assert.match(html, /data-own="2"[^>]*>Cy&#39;s region/);
  assert.match(html, /invaded by[\s\S]*data-own="1"[^>]*>Bo[\s\S]*data-own="0"[^>]*>You/);
  assert.match(html, /then[\s\S]*data-own="0"[^>]*>your region/, 'your region comes next');
  // the next region is named as a region, never as a player (it read "invaded by Bo then Bo")
  assert.match(battleBarHtml(table({ battleQueue: [2, 1] }), 0 as Seat), /then[\s\S]*data-own="1"[^>]*>Bo&#39;s</);
  assert.equal((html.match(/class="bclife/g) ?? []).length, 4);
  assert.match(html, /class="bclife away" data-own="3"/, 'Dee is not in this battle');
  assert.match(html, /class="bclife me" data-own="0"[\s\S]*?<b>18<\/b>/, 'your own life is on the bar');
  assert.match(html, /style="--own: var\(--rgn2\);"/, 'each chip carries its seat colour');
  assert.doesNotMatch(battleBarHtml(table({ phase: 'planning', battle: null } as Partial<GameState>), 0 as Seat), /invaded/,
    'outside a battle: the lives alone');
});

test('spec 27 §16: the moment lights the defender and draws one arrow per invader', () => {
  const html = momentHtml(table(), 0 as Seat);
  assert.match(html, /class="bcseat def" data-own="2"/);
  assert.equal((html.match(/class="bcseat inv/g) ?? []).length, 2);
  assert.equal((html.match(/class="bcarrow"/g) ?? []).length, 2);
  assert.match(html, /Cy&#39;s region/);
  assert.match(html, /Bo<\/b> and <b data-own="0"[^>]*>you<\/b> invade/);
  assert.match(html, /1 more after this/);
  assert.match(momentHtml(table({ battleQueue: [2] }), 0 as Seat), /Last battle this turn/);
});

test('spec 27 §16: avatars that share an initial are told apart', () => {
  assert.deepEqual(avatarMarks(['Ana', 'Bo', 'Cy']), ['A', 'B', 'C']);
  assert.deepEqual(avatarMarks(['Ana', 'Bot Ash', 'Bot Brine', 'Bot Cinder']), ['A', 'BA', 'BB', 'BC']);
  assert.deepEqual(avatarMarks(['Bo', 'Ben', 'Cy']), ['BO', 'BE', 'C']);
  const marks = avatarMarks(['Sam', 'Sam', 'Sue']);
  assert.equal(new Set(marks.slice(1)).size, 2, 'Sue is not mistaken for a Sam');
});
