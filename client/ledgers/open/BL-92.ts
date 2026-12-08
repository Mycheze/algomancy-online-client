import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-92',
  slug: 'compact-room-settings',
  title: 'The ready-up room fits the window: the host\'s settings shrink to a tweak, not a second form',
  area: 'client',
  size: 'M',
  track: 'qol',
  said:
    'Owner, report #459 (2026-12-08, page "room"): "The UI on the \\"Room setup\\" page has a scroll section '
    + 'that can be avoided. Most of the settings can be drastically reduced in size, especially since most are '
    + 'set in the main home page, it\'s mostly for tweaking/fixing something."',
  means:
    'The ready-up room (client/ui/pages/room.ts roomHtml, spec client/docs/27-multiplayer.md §15) puts the '
    + 'host\'s settings, their element or deck choice and Ready/Start in one side column that scrolls '
    + '(`section.rmside data-scroll="room-side"`). settingsHtml draws up to nine full-width segmented rows '
    + 'for the host — Game, Format, the format\'s numbers, Rules, Clock, Sets, Elements, Best of, Cards — '
    + 'while the home\'s Play card already sets Rules, Sets, Format, Clock, Elements and Best of '
    + '(ui/pages/home.ts). A guest already sees the settings as one line of chips. The room should fit the '
    + 'window with no scrolling column, the settings taking a fraction of the space they take now.',
  doneWhen: [
    'The ready-up room, as host and as guest, in a draft and a constructed room, fits 1440x900 and 1024x768 with no scrolling side column',
    'Every setting the host can change in the room today can still be changed there',
    'The owner has seen it and approved it',
  ],
  decided: [
    'Default shape, unless the owner says otherwise when he sees it: the host sees the settings as the guest does, one line of chips, with one Change button that opens the full rows over the room; the element or deck choice and Ready/Start keep the column.',
    'No phone layouts (owner 2026-11-03, BL-57).',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/ui/pages/room.ts',
    'client/ui/room.ts',
    'client/ui/styles/',
    'client/server/e2e/ui-shots-states.mjs',
  ],
} satisfies BacklogTicket;
