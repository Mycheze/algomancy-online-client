import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-87',
  slug: 'challenge-dummy-cards',
  title: 'Weekly Challenge: face-down filler cards a deck can carry that never count against the score',
  area: 'client',
  size: 'L',
  track: 'feature',
  said:
    'In the challenges, there should be a way to add "dummy" cards to your deck before you finish building. These '
    + 'are basically face down cards (they can appear as the card back) which can be recycled and discarded like '
    + 'regular cards, but cannot be played or anything. They don\'t add to the counts for additional cards or '
    + 'anything in the final tallies. There are some strategies or things that just need X dummy cards in the deck, '
    + 'but you currently have to fill your deck with additional random crap that you don\'t know how it counts '
    + 'against your score.',
  means:
    'Report #439, the owner\'s feature request, 2026-11-29. A challenge deck has no minimum size; a run is scored '
    + 'on the cards it USES (docs/21 "What counts as used": played, cast, put under a unit, or spent or recycled '
    + 'as a cost — so a padding card recycled for a cost counts today). The ask: the challenge deck builder offers '
    + 'a "dummy" card, any number of copies, shown as the card back; in the game it can be recycled and discarded '
    + 'like a card, cannot be played, cast, augmented or grafted, and never counts toward cards, extra copies or '
    + 'elements in the score, whatever it is used for. Report #451 (2026-12-02, the owner again): dummy cards '
    + '"don\'t count as cards and only function as \"game objects\"", so a challenge can be done with as few cards '
    + 'as possible. Settled from those words: a dummy card has no element (recycled, it pays no affinity), and '
    + 'whether it is a registry card or a deck-only placeholder is the work run\'s engineering choice.',
  doneWhen: [
    'The challenge deck builder can add N dummy cards; the deck shows them as card backs',
    'In a challenge game a dummy card can be recycled and discarded, and no action plays, casts or attaches it',
    'A run\'s score is the same with or without its dummy cards, however they were spent',
    'The server\'s verifyRun accepts and scores a deck with dummy cards the same way the browser does',
    'A test fails if a dummy card recycled for a cost starts counting in the score',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/engine/src/challenge.ts',
    'client/ui/challengebuild.ts',
    'client/docs/21-weekly-challenges.md',
  ],
  notes: 'Filed in triage 2026-11-29 from report #439. Related: BL-86 (a lean deck\'s card step). '
    + 'Its two open asks kept it out of the steward queue (queue.mjs skips a BL with asks) until 2026-12-02.',
} satisfies BacklogTicket;
