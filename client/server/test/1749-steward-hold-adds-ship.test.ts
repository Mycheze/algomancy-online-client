/**
 * 1749 — the owner's "later" goes on the steward's hold list without his approval.
 *
 * policy.mjs protects every file under steward/, but a line ADDED to steward/hold.txt for a
 * ticket only makes the steward do less: that ships. Removing or editing a line lifts a hold, and
 * a line that holds anything but a ticket (an inbox item, triage, fix-master) silences the
 * runner itself: both still stage, and both are named for "approve protected".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const POLICY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'steward', 'policy.mjs');

const BASE = '# Items the steward must leave alone.\nCT-346  owner: leave open\nBL-03  owner: later\n';

/** a throwaway repo: hold.txt as `BASE`, then one commit writing it as `after` (plus `extra` files) */
function policyOn(after: string | null, extra: Record<string, string> = {}): { verdict: string; reasons: string[]; protected: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'steward-1749-'));
  try {
    const g = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
    g('init', '-q', '-b', 'master');
    g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
    mkdirSync(join(dir, 'steward'), { recursive: true });
    writeFileSync(join(dir, 'steward/hold.txt'), BASE);
    g('add', '-A'); g('commit', '-qm', 'base');
    if (after === null) g('rm', '-q', 'steward/hold.txt');
    else writeFileSync(join(dir, 'steward/hold.txt'), after);
    for (const [p, body] of Object.entries(extra)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), body); }
    g('add', '-A'); g('commit', '-qm', 'change');
    const r = spawnSync('node', [POLICY, 'HEAD~1', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('1749 a hold line added for a ticket ships, and is not named for approve protected (BL-91)', () => {
  const p = policyOn(BASE + 'BL-53  owner: later — "no one needs it yet" (2026-12-08)\n');
  assert.equal(p.verdict, 'ship', p.reasons.join('\n'));
  assert.deepEqual(p.protected, []);
});

test('1749 so do two added holds with a comment and a blank line between them', () => {
  const p = policyOn(BASE + '\n# the owner, 2026-12-08\nCT-600  owner: later\nBL-99  owner: later\n');
  assert.equal(p.verdict, 'ship', p.reasons.join('\n'));
});

test('1749 a removed hold stays protected (BL-91)', () => {
  const p = policyOn(BASE.replace('BL-03  owner: later\n', ''));
  assert.equal(p.verdict, 'stage');
  assert.match(p.reasons.join('\n'), /protected files \(steward\/hold\.txt\)/);
  assert.deepEqual(p.protected, ['steward/hold.txt']);
});

test('1749 an edited hold line stays protected', () => {
  assert.equal(policyOn(BASE.replace('BL-03  owner: later', 'BL-04  owner: later')).verdict, 'stage');
});

test('1749 the file deleted stays protected', () => {
  assert.equal(policyOn(null).verdict, 'stage');
});

test('1749 an added line that holds anything but a ticket stays protected', () => {
  for (const line of ['fix-master  quiet', 'triage  quiet', 'inbox-1579395430620332063  done', 'BL-91', 'retro-2026-12-09  skip']) {
    assert.equal(policyOn(BASE + line + '\n').verdict, 'stage', line);
  }
});

test('1749 any other steward/ file beside an added hold stays protected', () => {
  const p = policyOn(BASE + 'BL-53  owner: later\n', { 'steward/queue.mjs': '// x\n' });
  assert.equal(p.verdict, 'stage');
  assert.deepEqual(p.protected, ['steward/queue.mjs']);
});
