/* 1372 — THE DRAFT TAB'S FORMAT, DRIVEN (owner, 2026-12-02: "In the draft tab, there can be a 'Format'
 * selector. Live Draft is the default … next to it there can be alternate draft formats: Cube, Winston,
 * Houseman, Grid"). The real ui/main.ts and its real handler.
 *
 * §1 Live Draft first, Mode on Standard; Beginner is the old Mode row's Beginner — the same preset
 *    (Fire + Wood picked now, simple cards, packs of 5) and the same persistence (the custom rules' own key)
 * §2 a cube event format draws only its line and the button that hosts it; a repaint keeps it, the
 *    Constructed tab knows nothing of it, and the Draft tab comes back to it
 * §3 Live Draft again is the live draft's rows, its custom rules untouched
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as unknown as Record<string, unknown>;
g['__UI_DRIVER_SEARCH'] = '';
g['__UI_DRIVER_FETCH'] = () => new Promise(() => {});
const { home } = await import('./ui-driver.ts');
const crp = await import('../customrulespanel.ts');
const ui = home();
/** the option lit in a row */
const lit = (h: string, label: string): string | null =>
  new RegExp(`<div class="ui-setting-row__label">${label}</div>[^]*?class="ui-segmented__option on"[^>]*data-value="(\\w+)"`).exec(h)?.[1] ?? null;

test('1372 §1 Live Draft first; Beginner is the old Beginner', () => {
  let html = ui.html();
  assert.equal(lit(html, 'Format'), 'live', 'positive control: a first visit is Live Draft');
  assert.equal(lit(html, 'Mode'), 'standard');
  assert.equal(localStorage.getItem('algoCustomRules'), null);
  html = ui.click({ btn: 'cr-beginner', on: '1' });
  assert.equal(lit(html, 'Mode'), 'beginner');
  assert.ok(crp.beginnerOn());
  assert.match(html, /data-btn="home-els"[^>]*aria-pressed="true"[^>]*data-pick="now"/, 'the pair is picked now');
  assert.match(html, /class="elchip fire on"[^]*class="elchip wood on"|class="elchip wood on"[^]*class="elchip fire on"/);
  const kept = JSON.parse(localStorage.getItem('algoCustomRules') ?? 'null') as { elements: number; packSize: number; simpleOnly: boolean } | null;
  assert.deepEqual(kept && { e: kept.elements, p: kept.packSize, s: kept.simpleOnly }, { e: 2, p: 5, s: true }, 'remembered as it always was');
  assert.match(html, /data-btn="newgame"[^>]*data-els="1"[^>]*>Create custom room · Fire \+ Wood</);
});

test('1372 §2 a cube event format hosts its event', () => {
  let html = ui.click({ btn: 'home-dformat', v: 'grid' });
  assert.equal(lit(html, 'Format'), 'grid');
  assert.match(html, /data-btn="home-cube-host"[^>]*data-format="grid">Host a Grid draft</);
  assert.doesNotMatch(html, /data-btn="newgame"|data-btn="clockpick"|homemodehint/, 'the live draft\'s rows are not drawn');
  html = ui.click({ btn: 'home-dformat', v: 'cube' });
  assert.match(html, /data-format="draft">Host a Cube draft</);
  html = ui.click({ btn: 'home-mode', mode: 'draft' });
  assert.equal(lit(html, 'Format'), 'cube', 'a repaint keeps the format');
  html = ui.click({ btn: 'home-mode', mode: 'constructed' });
  assert.doesNotMatch(html, /home-dformat|home-cube-host/, 'the Constructed tab knows nothing of it');
  html = ui.click({ btn: 'home-mode', mode: 'draft' });
  assert.equal(lit(html, 'Format'), 'cube', 'and the Draft tab comes back to it');
});

test('1372 §3 Live Draft again', () => {
  const html = ui.click({ btn: 'home-dformat', v: 'live' });
  assert.equal(lit(html, 'Format'), 'live');
  assert.equal(lit(html, 'Mode'), 'beginner', 'the custom rules are as they were');
  assert.match(html, /data-btn="newgame"/);
  const std = ui.click({ btn: 'cr-beginner', on: '0' });
  assert.equal(lit(std, 'Mode'), 'standard');
  assert.equal(crp.activeRules(), null, 'Standard is the standard game');
  assert.match(std, /data-btn="newgame"[^>]*data-mode="draft">Create room</);
});
