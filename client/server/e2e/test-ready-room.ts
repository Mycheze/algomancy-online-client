/* The ready-up room over the wire (spec 27 §15; run: node test-ready-room.ts).
 * A browser's join to a code the home page minted opens it; the host sets the
 * room and a guest cannot; a friend is invited into it and sits down; two
 * players start a room dealt at once with no second lobby, three a table. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mintRoom, spawnServer } from './test-util.ts';

const SCRATCH = mkdtempSync(join(tmpdir(), 'algo-ready-room-'));
let failures = 0;
function ok(cond: unknown, label: string): void {
  if (cond) console.log(`  ✓ ${label}`);
  else { console.error(`  ✗ ${label}`); failures++; }
}

const server = await spawnServer({ ALGO_ACCOUNTS_FILE: join(SCRATCH, 'accounts.json'), ALGO_GAMES_DIR: join(SCRATCH, 'games'), ALGO_ISSUES_FILE: join(SCRATCH, 'issues.jsonl') });
const base = `http://localhost:${server.port}`;
type J = Record<string, any>;
const post = async (path: string, body: unknown, token?: string): Promise<J> =>
  (await fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })).json() as Promise<J>;
const inbox = async (token: string, room = ''): Promise<J> =>
  (await fetch(`${base}/api/inbox${room ? `?room=${room}` : ''}`, { headers: { authorization: `Bearer ${token}` } })).json() as Promise<J>;
const settle = (ms = 400): Promise<void> => new Promise(r => setTimeout(r, ms));

class Client {
  ws = new WebSocket(`ws://localhost:${server.port}`);
  msgs: J[] = [];
  async open(): Promise<void> {
    await new Promise<void>(res => {
      this.ws.addEventListener('message', ev => this.msgs.push(JSON.parse(String((ev as MessageEvent).data))));
      this.ws.addEventListener('open', () => res(), { once: true });
    });
  }
  send(o: unknown): void { this.ws.send(JSON.stringify(o)); }
  last(t: string): J | undefined { return [...this.msgs].reverse().find(m => m['t'] === t); }
  room(): J | undefined { return [...this.msgs].reverse().find(m => (m['t'] === 'joined' || m['t'] === 'update') && m['waiting']?.pregame)?.['waiting']; }
  close(): void { this.ws.close(); }
}
const sockets: Client[] = [];
const join1 = async (code: string, name: string, extra: J = {}): Promise<Client> => {
  const c = new Client(); sockets.push(c); await c.open();
  c.send({ t: 'join', room: code, name, pregame: true, ...extra });
  await settle();
  return c;
};

try {
  const ben = String((await post('/api/auth/register', { username: 'Ben', password: 'hunter22' }))['token']);
  const rashi = String((await post('/api/auth/register', { username: 'Rashi', password: 'hunter22' }))['token']);
  await post('/api/friends/request', { username: 'Rashi' }, ben);
  const rashiId = String(((await post('/api/friends/request', { username: 'Ben' }, rashi))['me'] as J)['id']);

  console.log('\n[§1 the room opens, the host sets it]');
  const code = await mintRoom(server.port);
  const host = await join1(code, 'ignored', { token: ben, mode: 'draft', clock: 3600000 });
  let r = host.room();
  ok(r && r.code === code && r.host === true, 'the creator is the host of a ready-up room');
  ok(r?.players?.[0]?.name === 'Ben', 'a signed-in player is shown by their account name');
  host.send({ t: 'table', op: 'set', key: 'method', value: 'host' });
  await settle();
  ok(host.room()?.settings?.method === 'host', 'the host changes the element method');

  console.log('\n[§2 a friend is invited into it]');
  await inbox(rashi);
  const sent = await post('/api/invite', { to: rashiId, room: code }, ben);
  ok(sent['ok'] === true, `the host invites a friend (${JSON.stringify(sent)})`);
  const waiting = (await inbox(rashi))['invites'] as J[];
  ok(waiting.length === 1 && waiting[0]!['room'] === code, 'the friend\'s inbox holds the invite to this room');
  const friend = await join1(code, 'ignored', { token: rashi });
  r = friend.room();
  ok(r?.players?.length === 2 && r.host === false, 'the friend sits down as a guest');
  ok(((await inbox(rashi))['invites'] as J[]).length === 0, 'and the invite is gone');
  friend.send({ t: 'table', op: 'set', key: 'rules', value: 'competitive' });
  await settle();
  ok(/only the host/.test(friend.last('error')?.['msg'] ?? ''), 'a guest cannot change a setting');

  console.log('\n[§3 two players: the room is dealt at once]');
  host.send({ t: 'table', op: 'hostels', els: ['fire', 'water', 'dark'] });
  await settle();
  friend.send({ t: 'table', op: 'ready', on: true });
  await settle();
  ok(host.room()?.blocked === null, `the host may start (${host.room()?.blocked})`);
  host.send({ t: 'table', op: 'start' });
  await settle(900);
  const dealt = [...friend.msgs].reverse().find(m => m['t'] === 'joined' && !m['waiting']);
  ok(!!dealt, 'the guest is sent a dealt game, not a second lobby');
  ok(dealt && JSON.stringify([...(dealt['view']?.elements ?? [])].sort()) === JSON.stringify(['dark', 'fire', 'water']),
    `with the host's elements (${JSON.stringify(dealt?.['view']?.elements)})`);

  console.log('\n[§4 three players: a table]');
  const code3 = await mintRoom(server.port);
  const a = await join1(code3, 'Ana', { mode: 'draft' });
  const b = await join1(code3, 'Bo');
  const c = await join1(code3, 'Cy');
  for (const [i, x] of [a, b, c].entries()) x.send({ t: 'table', op: 'choose', choice: { pick: ['fire', 'wood', 'metal'][i] } });
  await settle();
  b.send({ t: 'table', op: 'ready', on: true }); c.send({ t: 'table', op: 'ready', on: true });
  await settle();
  ok(a.room()?.players?.length === 3 && a.room()?.blocked === null, 'three are here and ready');
  a.send({ t: 'table', op: 'start' });
  await settle(900);
  const tableView = [...c.msgs].reverse().find(m => (m['t'] === 'joined' || m['t'] === 'update') && m['view']?.players?.length === 3);
  ok(!!tableView, 'the third player is dealt into a three-seat game');

  console.log('\n[§5 a deck chosen on the home page arrives with its name]');
  const defaults = ((await (await fetch(`${base}/api/deck/defaults`)).json()) as J)['decks'] as J[];
  const pick = defaults.find(d => !(d['problems'] as unknown[]).length)!;
  const code5 = await mintRoom(server.port);
  const d = await join1(code5, 'Dee', { mode: 'constructed', deck: pick['cards'], deckName: pick['name'], deckId: 'not-a-saved-id' });
  const mine = d.room()?.mine;
  ok(mine?.deckName === pick['name'], `the room holds the deck by its own name, not the player's (${JSON.stringify(mine?.deckName)})`);
  ok(d.room()?.players?.[0]?.done === true, 'and counts the player as having a deck');
} finally {
  for (const s of sockets) s.close();
  await server.stop();
  rmSync(SCRATCH, { recursive: true, force: true });
}
if (failures) { console.error(`\n${failures} failed`); process.exit(1); }
console.log('\nall ready-up room checks passed');
