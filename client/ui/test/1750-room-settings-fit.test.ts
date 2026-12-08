/* 1750 — THE READY-UP ROOM FITS: THE HOST'S SETTINGS ARE CHIPS, CHANGE OPENS THEM.
 * The home's Play card already sets the room, so the side column shows the settings
 * as one line of chips for everyone, and the host's Change opens the full rows in a
 * dialog over the table; the column keeps only the chips, the player's choice and
 * the one button.
 *
 * §1 closed, the host's column has the chips and Change, and no setting rows
 * §2 open, every row is in the dialog over the table, none in the column
 * §3 every setting the host could change in the room is still in the dialog
 * §4 Change opens it, Done closes it, and a guest never has it
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
const store = new Map<string, string>();
g['localStorage'] ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
g['location'] ??= { origin: 'http://x', search: '', pathname: '/', hash: '' };
g['document'] ??= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
g['fetch'] = async () => ({ json: async () => ({ decks: [] }) });

const { handleRoomButton, roomView } = await import('../room.ts');
const { roomHtml } = await import('../pages/room.ts');
type Wire = Parameters<typeof roomView>[0];

const P = (name: string, o: Partial<Wire['players'][number]> = {}): Wire['players'][number] =>
  ({ name, fav: null, ready: false, you: false, host: false, signedIn: false, done: false, ...o });
const wire = (settings: Partial<Wire['settings']> = {}, host = true): Wire => ({
  pregame: true, code: 'QJEY', custom: false, capacity: 4, elements: 3, host, blocked: null,
  settings: { mode: 'draft', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [], ...settings },
  players: host ? [P('Ana', { you: true, host: true }), P('Bo')] : [P('Ana', { host: true }), P('Bo', { you: true })],
  mine: { choice: {}, deckId: null, deckName: null }, named: false,
});
const html = (w: Wire, settingsOpen = false): string => roomHtml({ ...roomView(w, ''), settingsOpen });
/** the side column's markup, and the table's */
const side = (h: string): string => h.slice(h.indexOf('<section class="rmside"'));
const table = (h: string): string => h.slice(h.indexOf('<section class="rmtable"'), h.indexOf('<section class="rmside"'));
const keys = (h: string): string[] => [...new Set([...h.matchAll(/data-key="([^"]+)"/g)].map(m => m[1]!))];
const chips = (h: string): string[] => [...h.matchAll(/<span class="rmchip">([^<]+)<\/span>/g)].map(m => m[1]!);

test('BL-92 §1 closed, the host sees the settings as chips with one Change button, and no rows (#459)', () => {
  const h = html(wire());
  assert.deepEqual(chips(side(h)), ['Draft', 'Casual', 'No clock', 'One element each']);
  assert.match(side(h), /data-btn="room-settings"[^>]*aria-expanded="false"|aria-expanded="false"[^>]*data-btn="room-settings"/);
  assert.doesNotMatch(h, /data-btn="room-set"|class="rmrow|rmsetdlg/, 'no setting rows until Change');
  assert.deepEqual(chips(side(html(wire({}, false)))), chips(side(h)), 'the host and a guest read the same chips');
});

test('BL-92 §2 open, the rows are in a dialog over the table and none is in the side column', () => {
  const h = html(wire(), true);
  assert.match(table(h), /<div class="rmsetdlg" role="dialog"/);
  assert.ok((table(h).match(/data-btn="room-set"/g) ?? []).length > 10, 'the rows are over the table');
  assert.doesNotMatch(side(h), /data-btn="room-set"|class="rmrow/, 'and the column keeps only the chips');
  assert.match(side(h), /aria-expanded="true"/);
  assert.match(table(h), /data-btn="room-settings-close"/, 'Done and Close');
});

test('BL-92 §3 every setting the host can change in the room is still there', () => {
  assert.deepEqual(keys(html(wire(), true)).sort(), ['cardSet', 'clock', 'format', 'method', 'mode', 'rules']);
  assert.deepEqual(keys(html(wire({ format: 'grid' }), true)).sort(),
    ['buildMin', 'cardSet', 'clock', 'format', 'method', 'mode', 'poolColors', 'rules', 'table.grids', 'table.turnSec']);
  assert.deepEqual(keys(html(wire({ mode: 'constructed', format: 'prebuilt' }), true)).sort(), ['bestOf', 'clock', 'format', 'mode', 'rules']);
});

test('BL-92 §4 Change opens the settings, Done closes them, and a guest never has them', () => {
  const btn = (b: string): HTMLElement => ({ dataset: { btn: b } }) as unknown as HTMLElement;
  const send = (): void => { throw new Error('opening the settings sends nothing'); };
  assert.equal(roomView(wire(), '').settingsOpen, false);
  assert.ok(handleRoomButton(btn('room-settings'), wire(), send));
  assert.equal(roomView(wire(), '').settingsOpen, true);
  assert.equal(roomView(wire({}, false), '').settingsOpen, false, 'a guest');
  assert.ok(handleRoomButton(btn('room-settings-close'), wire(), send));
  assert.equal(roomView(wire(), '').settingsOpen, false);
});
