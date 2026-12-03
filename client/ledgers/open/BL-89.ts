import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-89',
  slug: 'room-deck-list-keeps-its-scroll',
  title: 'Ready-up room: picking a deck far down the list throws the list back to the top',
  area: 'client',
  size: 'S',
  track: 'qol',
  said: 'deck selection in invite view jumps to the top of scrolling',
  means:
    'Report #454 (invi, 2026-12-03, page "room"): in a constructed casual room, the "Your deck" list '
    + '(pages/room.ts choiceHtml, `.rmdecks`) scrolls inside itself, and clicking a deck below the fold '
    + 'puts the list back at its first row. Read on master 283e8f60, not yet seen in a browser: the list '
    + 'already carries data-scroll="room-decks", the key paintFrame (pages/frame.ts) uses to put a '
    + 'scrolled region back after a repaint, but paintRoom (ui/room.ts) repaints with keepArt and '
    + 'app.innerHTML directly, never through paintFrame or scrollsIn/restoreScrolls. A deck click '
    + '(room-deck: chooseDeck, then a table op) and every push from the server (another player readying) '
    + 'repaint the room through renderWaiting (ui/main.ts), so the list is rebuilt at the top. The table '
    + 'lobby branch beside it in renderWaiting repaints the same way.',
  doneWhen: [
    'Picking a deck far down the room\'s deck list leaves the list where it was, with the new deck marked',
    'Another player readying or changing a setting does not move the deck list either',
    'A test fails if the room repaint stops carrying its scrolled regions',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/ui/room.ts',
    'client/ui/main.ts',
  ],
  notes: 'Filed in triage 2026-12-03 from report #454.',
} satisfies BacklogTicket;
