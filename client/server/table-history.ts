/* SPEC 27: THE RECORD OF FINISHED MULTIPLAYER TABLES.
 *
 * A table game is recorded here and nowhere else. The 1v1 history (accounts.ts
 * RecordedGame) is two seats throughout, and every fold built on it — ratings,
 * the ladder, deck win–loss, trio history, card stats — would misread a table:
 * none of them sees these rows. What a table game does count for is the
 * account's games played and its recent games, through `tablesFor`.
 *
 * Append-only JSON lines (statepaths.ts tableHistoryFile), one per finished
 * table that had at least one signed-in player; read once at boot.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GameMode } from '../engine/src/types.ts';
import { tableHistoryFile, tableReplaysDir } from './statepaths.ts';

export interface TableSeatRow {
  name: string;
  /** the account at this seat, or null for a guest */
  user: string | null;
  place: number | null;
  life: number;
  /** the seats that knocked this one out (engine `outBy`), when it fell in a battle */
  outBy?: number[];
}

export interface TableRecord {
  code: string;
  playedAt: string;
  mode: GameMode;
  competitive: boolean;
  turns: number;
  /** the winning seat, or null for a draw */
  winner: number | null;
  seats: TableSeatRow[];
}

/** what an account is shown of one table it played: its own placing and who was there */
export interface TableRow {
  code: string; playedAt: string; mode: GameMode; competitive: boolean; turns: number;
  place: number | null; size: number;
  players: { name: string; place: number | null; you: boolean }[];
  /** the names of who knocked this account out, when it fell in a battle */
  outBy: string[];
  /** the table was kept to be watched again (table.ts keepReplay) */
  replay?: true;
}

let rows: TableRecord[] | null = null;

function load(): TableRecord[] {
  if (rows) return rows;
  rows = [];
  const file = tableHistoryFile();
  if (!existsSync(file)) return rows;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line) as TableRecord); } catch { /* a torn last line: skipped */ }
  }
  return rows;
}

/** record a finished table once; a table nobody was signed in at leaves nothing */
export function recordTableGame(rec: TableRecord): boolean {
  if (!rec.seats.some(s => s.user)) return false;
  const all = load();
  if (all.some(r => r.code === rec.code && r.playedAt === rec.playedAt)) return false;
  all.push(rec);
  try {
    mkdirSync(dirname(tableHistoryFile()), { recursive: true });
    appendFileSync(tableHistoryFile(), JSON.stringify(rec) + '\n');
  } catch (err) { console.error('[table] could not record a finished table:', err); }
  return true;
}

/** an account's table games, newest first: how many, how many won, and the recent ones */
export function tablesFor(userId: string, limit = 25): { games: number; wins: number; recent: TableRow[] } {
  const mine = load().filter(r => r.seats.some(s => s.user === userId))
    .sort((a, z) => z.playedAt.localeCompare(a.playedAt));
  const seatOf = (r: TableRecord): number => r.seats.findIndex(s => s.user === userId);
  return {
    games: mine.length,
    wins: mine.filter(r => r.winner !== null && seatOf(r) === r.winner).length,
    recent: mine.slice(0, limit).map(r => {
      const me = seatOf(r);
      return {
        code: r.code, playedAt: r.playedAt, mode: r.mode, competitive: r.competitive, turns: r.turns,
        place: r.seats[me]!.place, size: r.seats.length,
        players: r.seats.map((s, i) => ({ name: s.name, place: s.place, you: i === me }))
          .sort((a, z) => (a.place ?? 99) - (z.place ?? 99)),
        outBy: (r.seats[me]!.outBy ?? []).map(i => r.seats[i]?.name ?? '').filter(Boolean),
        ...(existsSync(join(tableReplaysDir(), `${r.code}.json`)) ? { replay: true as const } : {}),
      };
    }),
  };
}

/** tests: forget what was read, so the next read comes from the file again */
export function resetTableHistory(): void { rows = null; }
