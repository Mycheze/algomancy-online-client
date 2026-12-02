/* Spec 27, a multiplayer table end to end (run: node test-table.ts): one
 * player creates a four-seat table with two bots, a second joins by its code,
 * the game deals, and both humans play legal moves until it is over. Checked
 * the whole way: every seat sees four players, nobody else's hand, nobody
 * else's locked intents, and the game ends with a winner and placings. */
import type { Action, Seat } from '../../engine/src/types.ts';
import { spawnServer } from './test-util.ts';

let failures = 0;
function ok(cond: unknown, label: string): void {
  if (cond) console.log(`  ✓ ${label}`);
  else { console.error(`  ✗ ${label}`); failures++; }
}

interface Msg { t: string; seat?: Seat; view?: any; legal?: Action[]; log?: string[]; waiting?: any; room?: string; msg?: string }

class Client {
  ws: WebSocket;
  seat: Seat | null = null;
  view: any = null;
  legal: Action[] = [];
  msgs: Msg[] = [];
  errors: string[] = [];
  leaks: string[] = [];
  /** the table's pushes this seat has read: one per move that landed anywhere */
  pushes = 0;
  private inbox: Promise<void> = Promise.resolve();
  /** each seat reads its messages in order but after its own delay, as two browsers on two
   *  networks would, so the loop below cannot lean on one seat hearing a move first */
  constructor(port: number, lagMs: number) {
    this.ws = new WebSocket(`ws://localhost:${port}`);
    this.ws.addEventListener('message', ev => {
      const m = JSON.parse(String((ev as MessageEvent).data)) as Msg;
      this.inbox = this.inbox.then(() => sleep(Math.floor(jitter() * lagMs))).then(() => this.onMsg(m));
    });
  }
  open(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise(res => this.ws.addEventListener('open', () => res(), { once: true }));
  }
  private onMsg(m: Msg): void {
    this.msgs.push(m);
    if (m.t === 'error' && m.msg) this.errors.push(m.msg);
    if (m.seat !== undefined) this.seat = m.seat;
    if (m.legal) this.legal = m.legal;
    if (m.view) {
      this.pushes++;
      this.view = m.view;
      const me = this.seat!;
      for (const p of m.view.players) {
        if (p.seat === me) continue;
        if (p.hand.some((c: string) => c !== '__HIDDEN__')) this.leaks.push(`seat ${me} saw seat ${p.seat}'s hand`);
      }
      (m.view.intents ?? []).forEach((plan: any, s: number) => {
        if (s !== me && plan && (plan.sends.length || !plan.hidden)) this.leaks.push(`seat ${me} saw seat ${s}'s intents`);
      });
    }
  }
  send(obj: unknown): void { this.ws.send(JSON.stringify(obj)); }
}

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
async function until(cond: () => boolean, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) return false; await sleep(5); }
  return true;
}

let rng = 12345;
const rand = (): number => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 0x100000000; };
let lag = 777;
const jitter = (): number => { lag = (lag * 1664525 + 1013904223) >>> 0; return lag / 0x100000000; };

/** a human's move: anything legal but conceding, a little biased to move on */
function choose(legal: Action[]): Action | null {
  const xs = legal.filter(a => a.type !== 'concede');
  if (!xs.length) return null;
  const onward = xs.filter(a => ['donePlanning', 'doneHaste', 'doneDeploying', 'passPriority'].includes(a.type));
  if (onward.length && rand() < 0.5) return onward[0]!;
  return xs[Math.floor(rand() * xs.length)]!;
}

async function main(): Promise<void> {
  const srv = await spawnServer();
  try {
    // Ana plays signed in, so the finished table is recorded on her account (table-history.ts)
    const base = `http://localhost:${srv.port}`;
    const reg = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'Ana', password: 'a good password' }) })).json() as { ok?: boolean; token?: string };
    ok(reg.ok && reg.token, 'Ana has an account');
    const a = new Client(srv.port, 3), b = new Client(srv.port, 12);
    await a.open(); await b.open();
    a.send({ t: 'join', room: '', seat: null, name: 'Ana', token: reg.token, on: false, mode: 'shared', table: { size: 4, bots: 2 } });
    ok(await until(() => a.msgs.some(m => m.t === 'joined' && m.waiting?.table)), 'the creator sits at a waiting table');
    const code = a.msgs.find(m => m.t === 'joined')!.room!;
    ok(/^[A-Z0-9]{4,}$/.test(code), `the table has a code (${code})`);
    b.send({ t: 'join', room: code, seat: null, name: 'Bo', on: false });
    ok(await until(() => !!a.view && !!b.view), 'the second player fills the table and it deals');
    ok(a.view.players.length === 4 && b.view.players.length === 4, 'four players at the table');
    ok(a.seat !== b.seat, `the humans hold different seats (${a.seat}, ${b.seat})`);

    let moves = 0;
    const end = Date.now() + 120_000;
    while (Date.now() < end && a.view.phase !== 'gameover') {
      let moved = false;
      for (const c of [a, b]) {
        if (c.view?.phase === 'gameover' || c.view?.players[c.seat!]?.out) continue;
        const act = choose(c.legal);
        if (!act) continue;
        // a move is answered by a refusal to its sender or by one push to every seat (table.ts
        // pushAll); the next move waits for both humans' pushes, so neither picks off a stale board
        const pushed = [a.pushes, b.pushes], refused = c.errors.length;
        c.send({ t: 'action', action: act });
        moved = true;
        moves++;
        await until(() => c.errors.length > refused || (a.pushes > pushed[0]! && b.pushes > pushed[1]!), 10_000);
      }
      if (!moved) await sleep(20);
    }
    ok(a.view.phase === 'gameover', `the game finished (${moves} human moves)`);
    const placed = a.view.players.filter((p: any) => p.place);
    ok(placed.length === 4, 'every seat has a placing');
    ok(a.view.players.some((p: any) => p.place === 1), 'someone won');
    ok(a.leaks.length === 0 && b.leaks.length === 0, `no hidden information reached the wrong seat (${[...a.leaks, ...b.leaks].slice(0, 3).join('; ')})`);
    const refused = [...a.errors, ...b.errors];
    ok(refused.length === 0, `no legal move was refused (${refused.slice(0, 3).join('; ')})`);
    const me = await (await fetch(base + '/api/me', { headers: { authorization: `Bearer ${reg.token}` } })).json() as
      { me?: { tables?: { games: number; recent: { place: number | null; size: number }[] }; history?: unknown[] } };
    ok(me.me?.tables?.games === 1, `the finished table is a game played on Ana's account (${me.me?.tables?.games})`);
    ok(me.me?.tables?.recent[0]?.size === 4 && !!me.me?.tables?.recent[0]?.place, 'with her placing at a table of four');
    ok((me.me?.history ?? []).length === 0, 'and it is not a 1v1 history row');
    a.ws.close(); b.ws.close();
  } finally {
    await srv.stop();
  }
  if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
  console.log('test-table: all passed');
}

main().catch(err => { console.error(err); process.exit(1); });
