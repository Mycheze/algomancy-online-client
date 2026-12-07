/**
 * 1743 — no open ticket is left out of the steward's queue in silence: a BL with open asks is offered
 * as `ask BL-n` (its run puts them to the owner), every other BL left out says why under --why, and
 * the owner's own settled reports are announced in the night log.
 *
 * The queue runs over a FIXTURE tree: a copy of steward/queue.mjs beside its own open tickets.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STEWARD = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'steward');
const runner = readFileSync(join(STEWARD, 'run-once.sh'), 'utf8');

const TICKETS: Record<string, string> = {
  'BL-901': `{ id: 'BL-901', size: 'S', title: 'ready' }`,
  'BL-902': `{ id: 'BL-902', size: 'S', title: 'asks one', asks: ['Blue or green?'] }`,
  'BL-903': `{ id: 'BL-903', size: 'M', title: 'asks, held', asks: ['LATER'] }`,
  'BL-904': `{ id: 'BL-904', size: 'XL', title: 'too big' }`,
  'BL-905': `{ id: 'BL-905', size: 'S', title: 'waits on a dep', deps: ['BL-904'] }`,
  'BL-906': `{ id: 'BL-906', size: 'S', title: 'asks, deps open', asks: ['Which?'], deps: ['BL-904'] }`,
};

function fixtureRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'steward-1743-repo-'));
  mkdirSync(join(root, 'steward'));
  copyFileSync(join(STEWARD, 'queue.mjs'), join(root, 'steward', 'queue.mjs'));
  writeFileSync(join(root, 'steward', 'hold.txt'), 'BL-903  owner: later\n');
  const open = join(root, 'client', 'ledgers', 'open');
  mkdirSync(open, { recursive: true });
  for (const [id, body] of Object.entries(TICKETS)) writeFileSync(join(open, `${id}.ts`), `export default ${body};\n`);
  writeFileSync(join(root, 'client', 'ledgers', 'settled.jsonl'), '');
  execFileSync('bash', ['-c', 'git init -q && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m base'], { cwd: root });
  return root;
}
const FIXTURE = fixtureRepo();
after(() => rmSync(FIXTURE, { recursive: true, force: true }));

function queue(rows: object[] = [], answers: string[] = [], repo = FIXTURE): { lines: string[]; excluded: string } {
  const dir = mkdtempSync(join(tmpdir(), 'steward-1743-'));
  try {
    writeFileSync(join(dir, 'journal.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    mkdirSync(join(dir, 'answers'));
    for (const a of answers) writeFileSync(join(dir, 'answers', `${a}.md`), 'Blue.\n');
    const r = spawnSync(process.execPath, [join(repo, 'steward', 'queue.mjs'), '--why'], {
      encoding: 'utf8', env: { ...process.env, STEWARD_STATE: dir },
    });
    assert.equal(r.status, 0, r.stderr);
    return { lines: r.stdout.split('\n').filter(l => l.trim()), excluded: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const firstWord = (l: string) => l.split(/\s+/)[0]!;

test('BL-90: a BL with open asks is offered as an ask, after the ready work', () => {
  const { lines } = queue();
  const ready = lines.findIndex(l => l.startsWith('BL-901 '));
  const ask = lines.findIndex(l => l.startsWith('ask BL-902 '));
  assert.ok(ready >= 0 && ask > ready, `queue: ${lines.join(' / ')}`);
  assert.match(lines[ask]!, /Blue or green\?/, 'the line carries the ask itself');
  assert.ok(lines.some(l => l.startsWith('ask BL-906 ')), 'an open dep does not stop the question being asked');
  assert.ok(!lines.some(l => /\bBL-902\b/.test(l) && !l.startsWith('ask ')), 'a BL with asks is never offered as ready work');
});

test('BL-90: every BL the queue leaves out is named in --why with its reason', () => {
  const { lines, excluded } = queue();
  for (const id of Object.keys(TICKETS)) {
    const offered = lines.some(l => new RegExp(`^(ask )?${id}\\s`).test(l));
    assert.ok(offered || new RegExp(`${id}: `).test(excluded), `${id} is neither offered nor explained`);
  }
  assert.match(excluded, /BL-903: held/);
  assert.match(excluded, /BL-904: XL/);
  assert.match(excluded, /BL-905: waits on BL-904/);
});

test('BL-90: an ask waiting on the owner is not asked again; his answer becomes a resume, not a second ask', () => {
  const waiting = queue([{ ts: new Date().toISOString(), item: 'BL-902', outcome: 'needs-human' }]);
  assert.ok(!waiting.lines.some(l => /BL-902/.test(l)), waiting.lines.join(' / '));
  assert.match(waiting.excluded, /BL-902: waiting on the owner/);
  const answered = queue([{ ts: new Date().toISOString(), item: 'BL-902', outcome: 'needs-human' }], ['BL-902']);
  assert.deepEqual(answered.lines.filter(l => /BL-902/.test(l)).map(firstWord), ['resume']);
});

test('BL-90: the runner reads the item of an ask line as the BL, as the queue and the skill name it', () => {
  const awk = /item=\$\(awk '(\{print[^']*\})' <<<"\$first"\)/.exec(runner);
  assert.ok(awk, 'run-once.sh parses the first queue line with awk');
  const item = execFileSync('awk', [awk[1]!], { input: 'ask BL-902  [S] asks one — asks: Blue or green?\n', encoding: 'utf8' }).trim();
  assert.equal(item, 'BL-902');
});

test('BL-90: the live queue offers or explains every open BL', () => {
  const live = join(STEWARD, '..');
  const { lines, excluded } = queue([], [], live);
  const dir = join(live, 'client', 'ledgers', 'open');
  for (const f of readdirSync(dir).filter(f => /^BL-\d+\.ts$/.test(f))) {
    const id = f.replace(/\.ts$/, '');
    const offered = lines.some(l => new RegExp(`^(ask )?${id}\\s`).test(l));
    assert.ok(offered || new RegExp(`${id}: `).test(excluded), `${id} is neither offered nor explained`);
  }
});

test('BL-90: the owner\'s own settled reports are announced once each, in his words', async () => {
  for (const k of ['STEWARD_DISCORD_TOKEN', 'STEWARD_DISCORD_FORUM', 'STEWARD_DISCORD_OWNER']) delete process.env[k];
  const { ownerReportNews } = await import(pathToFileURL(join(STEWARD, 'discord.mjs')).href);
  const owner = { name: 'o', owner: true }, player = { name: 'p' };
  const snapshot = [
    { ts: '2026-12-01T10:00:00Z', note: 'The arrow is hidden', by: owner },
    { ts: '2026-12-01T11:00:00Z', note: 'A player report', by: player },
    { ts: '2026-12-01T12:00:00Z', note: 'Still filed', by: owner },
    { ts: '2026-12-01T13:00:00Z', note: 'Rules say no', by: owner },
  ].map(r => JSON.stringify(r)).join('\n') + '\n';
  const settled = [
    { id: '#0', as: 'ticket', to: ['CT-1'] }, { id: '#0', as: 'fixed', to: ['CT-1'] },
    { id: '#1', as: 'fixed', to: ['CT-2'] },
    { id: '#2', as: 'ticket', to: ['CT-3'] },
    { id: '#3', as: 'by-design', note: 'the card says so' },
  ].map(r => JSON.stringify(r)).join('\n');
  const news = ownerReportNews(snapshot, settled, new Set(), (id: string) => (id === 'CT-1' ? 'the arrow loops over the top' : ''));
  assert.deepEqual(news.map((n: { key: string }) => n.key), ['#0:fixed', '#3:by-design']);
  assert.match(news[0].line, /The arrow is hidden/);
  assert.match(news[0].line, /fixed.*the arrow loops over the top/);
  assert.match(news[1].line, /the card says so/);
  assert.deepEqual(ownerReportNews(snapshot, settled, new Set(['#0:fixed', '#3:by-design'])), [], 'said once');
});
