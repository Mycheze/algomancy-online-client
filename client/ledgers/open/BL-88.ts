import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-88',
  slug: 'el-deck-counts-pips',
  title: 'Deck builder search: el:deck also fits a card\'s pips inside the deck\'s',
  area: 'client',
  size: 'S',
  track: 'qol',
  said:
    'el:deck should also count pips, and not show cards with more pips than already in deck',
  means:
    'Reports #452 and #453, two minutes apart, from invi (a player, not the owner) on the deck page. '
    + 'el:deck (ui/cardsearch.ts elementMatch, the `deck` branch) compares element SETS only: a card fits '
    + 'when every element it has is one the deck has. Pips are ignored, so a deck whose fire cards are all '
    + 'single-pip still shows Emberflame Enlightener (three fire pips). The ask: a card fits only when, for '
    + 'each element, its pips are no more than the most pips any one card in the deck already has in that '
    + 'element (a deck with an FF card can play FF, not FFF). #452 says el:deck showed only single-pip cards '
    + 'though the deck had two-pip fire cards. Triage could not reproduce that: a fire deck of three one-pip '
    + 'and three two-pip cards (Aberrant Populace, Abyssal Evocation, Arc Lightning, All-Consuming Blaze, '
    + 'Animated Spark, Bloodwind Revenant) gets 54 hits, one-, two- and three-pip mixed in alphabetical order '
    + 'within the first page. Untested readings: the deck page in collection mode (`h.owned` narrows the pool '
    + 'to owned cards), or a deck mixing elements. With pips counted, #452\'s case is a doneWhen below.',
  doneWhen: [
    'el:deck on a fire deck whose fire cards have at most two fire pips shows its one- and two-pip fire cards and no three-pip ones',
    'A card with no element still fits any deck; a card with an element the deck lacks still does not fit',
    '-el:deck shows exactly the cards el:deck leaves out',
    'The filter help on the card filters page and the search key help say el:deck counts pips',
  ],
  decided: [
    'Pips fit per element against the deck card with the most pips in that element, not the deck\'s total pips — "more pips than already in deck" reads as more than any card there needs.',
    'Only `el:deck` (the `:` form) changes; `el=deck`, `el>=deck` keep comparing element sets as written.',
  ],
  deps: [],
  touches: [
    'client/ui/cardsearch.ts',
    'client/ui/pages/cardfilters.ts',
  ],
  notes: 'Filed in triage 2026-12-03 from reports #452 and #453.',
} satisfies BacklogTicket;
