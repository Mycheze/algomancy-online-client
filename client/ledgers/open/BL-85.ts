import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-85',
  slug: 'formation-drag-swaps-across-columns',
  title: 'Building a formation, a unit dragged onto another unit swaps places with it, across columns too',
  area: 'client',
  size: 'S',
  track: 'qol',
  said:
    'When you\'re building a formation, dragging a unit on top of another unit should swap their positions. '
    + 'This already happens for a column, but it\'d be nice for it to also work across columns. "Oops, I\'d '
    + 'rather swap these dudes positions" becomes a single action, rather than removing one, moving the other, '
    + 'adding the other back in.',
  means:
    'Report #437, the owner\'s feature request, 2026-11-29. A drag between build slots goes through '
    + 'moveInBuild (ui/formation.ts), called from the board\'s drag drop (ui/main.ts, the `inCols` branch); '
    + 'a drop on a unit reads that unit\'s column and row (posOf). Probed on master 3abbd7a6: inside one '
    + 'column [A,B], A dragged to the back gives [B,A] — the swap he means. Across columns it never swaps: '
    + '[[A,B],[C,D]] with A dropped on C returns null (the target column is full, the drag is refused and A '
    + 'goes home); [[A],[C]] with A dropped on C gives [[A,C]] (A stacks in front of C, column 0 empties and '
    + 'compacts away). The ask: a placed unit dropped on another placed unit in a different column trades '
    + 'places with it — A takes C\'s column and row, C takes A\'s — in the attack build and in the block build '
    + '(where a column\'s index is the attacker it blocks, so the swap keeps both indices).',
  doneWhen: [
    'A placed unit dragged onto a placed unit in another column swaps column and row with it, full columns included',
    'The same in the block build, each blocker landing on the other\'s attacker column',
    'A drop on an empty slot, and a drag within one column, behave as they do today',
    'A test on moveInBuild (or its successor) fails if a cross-column drop on a unit stops swapping',
  ],
  decided: [
    'A unit dragged from hand (not yet placed) onto a placed unit in a full column is still refused, as today: he asked only about placed units (steward, 2026-12-07).',
  ],
  deps: [],
  touches: [
    'client/ui/formation.ts',
    'client/ui/main.ts',
  ],
  notes: 'Filed in triage 2026-11-29 from report #437.',
} satisfies BacklogTicket;
