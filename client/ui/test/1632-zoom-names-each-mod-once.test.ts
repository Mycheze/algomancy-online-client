/* The card zoom's panel names each mod once.
 *
 * The text box already gives every augment (and a graft with no cause to join)
 * its own line, tagged with the mod's name. The list of mods under the box
 * keeps only what the box does not name: a graft folded into the composed
 * ability, and a mod that donates no text.
 *
 * Seeds 163200-163299.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../../engine/src/cards/sets/index.ts';
import { Harness } from '../../engine/src/harness.ts';
import { E } from '../../engine/src/engine.ts';
import type { Entity } from '../../engine/src/types.ts';
import { entityTextBox, modsUnnamedBy } from '../cardtext.ts';
import { spawn, toDeployment, withE } from '../../engine/test/util.ts';

const MAIN = readFileSync(fileURLToPath(new URL('../main.ts', import.meta.url)), 'utf8');

const modsOf = (h: Harness, u: Entity): Entity[] =>
  u.mods.map(id => h.state.entities[id]).filter((m): m is Entity => !!m);

test('#449 CT-582: an augmented unit\'s zoom names the augment above its ability and lists it nowhere else', () => {
  const h = new Harness(163200);
  toDeployment(h);
  const A = h.state.deployPlayer!;
  const host = spawn(h, A, 'Resonant Form');
  withE(h, e => {
    e.attachMod(e.entity(host)!, 'Animated Spark', A, 'augment');
    e.attachMod(e.entity(host)!, 'Animated Spark', A, 'augment');
  });
  const u = h.state.entities[host]!;
  const box = entityTextBox(new E(h.state), u);
  assert.equal(box.lines.filter(l => l.origin === 'augment' && l.from === 'Animated Spark').length, 2,
    'each augment has its own tagged line');
  assert.deepEqual(modsUnnamedBy(box, modsOf(h, u)).map(m => m.card), [],
    'no augment is listed a second time under the box');
});

test('CT-582: a graft folded into the composed ability is still named under the box', () => {
  const h = new Harness(163201);
  toDeployment(h);
  const A = h.state.deployPlayer!;
  const host = spawn(h, A, 'Ignis Sprite');            // a graft cause
  withE(h, e => {
    e.attachMod(e.entity(host)!, 'Foretell', A, 'graft');
    e.attachMod(e.entity(host)!, 'Animated Spark', A, 'augment');
  });
  const u = h.state.entities[host]!;
  const box = entityTextBox(new E(h.state), u);
  assert.ok(box.lines.some(l => l.composed), 'the graft is composed into the printed ability');
  assert.deepEqual(modsUnnamedBy(box, modsOf(h, u)).map(m => m.card), ['Foretell'],
    'the composed line does not name its graft, so the list does; the augment is named once, on its line');
});

test('CT-582: the zoom panel lists only the mods its box does not name', () => {
  assert.match(MAIN, /function zoomPanelHtml[\s\S]{0,900}modNamesHtml\(modsUnnamedBy\(box, modsOf\(u\)\)\)/);
});
