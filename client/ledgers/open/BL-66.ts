import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-66',
  slug: 'pages-redesign-ux-pass',
  title: 'The redesigned pages: the owner\'s UX changes',
  area: 'client',
  size: 'M',
  track: 'qol',
  said:
    'Everything I want to change is minor and specifically about changing UX (but we\'ll do that later) (2026-11-04)',
  means:
    'After clicking through the pages redesign on the dev server, the owner has small UX changes to make '
    + 'to the redesigned pages. They are not listed yet: ask for them when this is picked up.',
  doneWhen: [
    'Every change on the owner\'s list is made and he has seen it',
  ],
  decided: [],
  asks: [
    'Which UX changes on the redesigned pages (cards, metagame, matchmaking, decks, league, rooms, account, admin) '
    + 'do you still want? List them, or say "none" and this ticket closes.',
  ],
  deps: [],
  touches: [
    'client/ui/pages/frame.ts',
    'client/ui/styles/pages/49-frame.css',
  ],
  notes:
    'Put to the owner 2026-12-07. Page requests he sent one by one since 2026-11-04 are already live and are not this list: '
    + 'metagame back button, copied deck shows at once and opens, full deck description, deck sharing to a friend, '
    + 'badge icons, the league time-code composer, the draft room invite screen, replay from the end of game, '
    + 'sign-in from the create-account form, el:deck and pip-count filters.',
} satisfies BacklogTicket;
