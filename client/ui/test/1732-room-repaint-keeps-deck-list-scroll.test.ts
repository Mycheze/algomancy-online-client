/* 1732 — THE READY-UP ROOM KEEPS ITS SCROLL THROUGH A REPAINT. The room repaints
 * whole on every pick and on every push from the server (another player readying),
 * so its own scrolling regions — the deck list, the invite's friends — must be put
 * back where they were (pages/frame.ts paintFrame), or a deck picked below the fold
 * throws the list back to its first row.
 *
 * §1 paintRoom, driven into a stand-in #app, leaves the deck list where it was
 * §2 every region of the room that scrolls by itself carries a data-scroll key
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readStyles } from './read-styles.ts';

const g = globalThis as Record<string, unknown>;
const store = new Map<string, string>();
g['localStorage'] ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
g['location'] ??= { origin: 'http://x', search: '', pathname: '/', hash: '' };
g['document'] ??= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
const DECKS = Array.from({ length: 14 }, (_, i) => ({ name: `Deck ${i}`, cards: ['Fireball'], problems: [] as string[] }));
g['fetch'] = async () => ({ json: async () => ({ decks: DECKS }) });

const { paintRoom, roomView } = await import('../room.ts');
const { roomHtml } = await import('../pages/room.ts');
type Wire = Parameters<typeof paintRoom>[1];

const wire: Wire = {
  pregame: true, code: 'QXRT', custom: false, capacity: 2, elements: 3, host: false, blocked: 'waiting for everyone to ready up',
  settings: { mode: 'constructed', rules: 'casual', clock: null, method: 'pick', bestOf: 1, hostEls: [] },
  players: [{ name: 'Ana', fav: null, ready: false, you: false, host: true, signedIn: false, done: false },
    { name: 'Bo', fav: null, ready: false, you: true, host: false, signedIn: false, done: false }],
  mine: { choice: {}, deckId: null, deckName: null }, named: false,
};

type Region = { scrollTop: number; scrollLeft: number; dataset: Record<string, string> };

/** a stand-in #app: every innerHTML write rebuilds its regions at the top, as a browser does */
function appOf() {
  let html = '';
  let regions = new Map<string, Region>();
  const a = {
    writes: 0,
    classList: { remove() {} },
    addEventListener() {},
    get innerHTML() { return html; },
    set innerHTML(v: string) {
      html = v; a.writes++;
      regions = new Map([...v.matchAll(/data-scroll="([^"]+)"/g)].map(m => [m[1]!, { scrollTop: 0, scrollLeft: 0, dataset: { scroll: m[1]! } }]));
    },
    region: (k: string) => regions.get(k),
    querySelectorAll(sel: string) { return sel === '[data-scroll]' ? [...regions.values()] : []; },
    querySelector(sel: string) { return regions.get(/^\[data-scroll="(.+)"\]$/.exec(sel)?.[1] ?? '') ?? null; },
  };
  return a;
}

test('BL-89, #454 §1 picking a deck far down the room\'s list repaints the room with the list where it was', async () => {
  const app = appOf();
  let repaints = 0;
  const rerender = (): void => { repaints++; paintRoom(app as unknown as HTMLElement, wire, '', () => {}, rerender); };
  rerender();
  await new Promise(r => setTimeout(r, 0));   // the bundled decks arrive and the room repaints with them
  assert.ok(repaints >= 2, 'non-vacuous: the decks arrived and repainted the room');
  assert.equal((app.innerHTML.match(/data-btn="room-deck"/g) ?? []).length, DECKS.length, 'the list holds every deck');
  app.region('room-decks')!.scrollTop = 640;
  const before = app.writes;
  rerender();   // a deck picked, or another player readying: the whole room again
  assert.ok(app.writes > before, 'non-vacuous: the room was rebuilt');
  assert.equal(app.region('room-decks')!.scrollTop, 640, 'the deck list stays where it was scrolled');
});

test('BL-89 §2 every region of the room that scrolls by itself carries a data-scroll key', () => {
  const css = readStyles();
  const scrolls = [...css.matchAll(/\.roompage \.(rm[\w-]+)\s*\{[^}]*overflow(?:-y)?:\s*auto/g)].map(m => m[1]!);
  assert.ok(scrolls.includes('rmdecks'), `non-vacuous: the deck list scrolls (${scrolls.join(', ')})`);
  const html = roomHtml({ ...roomView(wire, ''), signedIn: true, inviteOpen: true, friendsHtml: '<p>friends</p>' })
    + roomHtml({ ...roomView(wire, ''), room: { ...wire, host: true }, settingsOpen: true });
  for (const cls of scrolls) {
    assert.match(html, new RegExp(`class="${cls}"[^>]*data-scroll="|data-scroll="[^"]+"[^>]*class="${cls}"`), `.${cls} scrolls, so a repaint must carry it: give it a data-scroll key`);
  }
});
