/* 1373 — "HOST A CUBE DRAFT" OPENS THE NEW EVENT FORM (owner, 2026-11-14: "Clicking it then brings
 * up the settings and everything is normal from there"). Signed in (a stored token); the real
 * ui/main.ts, the real home handler, the real cube page (ui/cube.ts).
 *
 * §1 Format on Cube, then Host: the cube page owns #app with its New cube event form open
 * §2 from there it is the cube page as ever: the form's ✕ leaves the event list
 * §3 Format on Grid, then Host: the form opens on Grid; Constructed's Sealed Deck opens it on Sealed
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as unknown as Record<string, unknown>;
g['__UI_DRIVER_SEARCH'] = '';
g['__UI_DRIVER_STORE'] = { algoToken: 'tok1' };
g['__UI_DRIVER_FETCH'] = () => new Promise(() => {});
const { home } = await import('./ui-driver.ts');
const ui = home();

test('1373 §1 Host a Cube draft opens the New event form', () => {
  let html = ui.html();
  assert.match(html, /homepage"/, 'positive control: the home');
  assert.doesNotMatch(html, /cubepage/);
  html = ui.click({ btn: 'home-dformat', v: 'cube' });
  html = ui.click({ btn: 'home-cube-host' });
  assert.match(html, /class="[^"]*cubepage"/, 'the cube page owns #app');
  assert.match(html, /<div class="ui-sheet [^"]*" id="cube-form"/, 'the form is open');
  assert.match(html, /New cube event/);
});

test('1373 §2 then it is the cube page as ever', () => {
  const html = ui.click({ btn: 'cube-sheet-close' });
  assert.doesNotMatch(html, /id="cube-form"/);
  assert.match(html, /data-btn="cube-new"[^>]*>New event</, 'the event list, with its own New event');
});

test('1373 §3 the form opens on the format it was hosted from', () => {
  let html = ui.click({ btn: 'cube-close' });
  assert.match(html, /homepage"/, 'home again');
  ui.click({ btn: 'home-dformat', v: 'grid' });
  html = ui.click({ btn: 'home-cube-host', format: 'grid' });
  assert.match(html, /id="cube-form"/);
  assert.match(html, /class="ui-segmented__option on"[^>]*data-k="format" data-v="grid">Grid</, 'Grid is chosen');
  assert.match(html, /Two or three players/);
  html = ui.click({ btn: 'cube-close' });
  ui.click({ btn: 'home-mode', mode: 'constructed' });
  ui.click({ btn: 'home-cformat', v: 'sealed' });
  html = ui.click({ btn: 'home-cube-host', format: 'sealed' });
  assert.match(html, /class="ui-segmented__option on"[^>]*data-k="format" data-v="sealed">Sealed</, 'Sealed is chosen');
});
