import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-93',
  slug: 'idle-done-ignores-abilities',
  title: 'Done deploying asks "are you sure?" only over a card you could play, not over an activated ability',
  area: 'client',
  size: 'S',
  track: 'qol',
  said:
    'Owner, report #460 (2026-12-08, room TESD, action 185): "The UI said that \\"I didn\'t play anythihng, but '
    + 'could have\\" when all I had was an activated ablity. That shouldn\'t trigger the \\"are you sure you want '
    + 'to end deployment?\\""',
  means:
    'The idle-Done confirm (client/ui/main.ts idleWithPlays, used by deployNeedsConfirm and the haste step\'s '
    + 'confirm) counts every legal action outside NOT_A_PLAY as "could have played", and activateAbility is not '
    + 'in that set. In TESD the owner\'s Scavenging Sentry ("[Augment] Sacrifice another unit: Put a +1/+1 '
    + 'counter on me.") was on the board from turn 1, so legalActions offered seat 0 an activateAbility '
    + '(entityId 2, via augment) at every one of their Done-deploying presses from turn 2 to turn 6 '
    + '(actions 40, 59, 77, 110, 182; replayed clean on master) and the confirm fired each time with nothing '
    + 'else to play. An ability that is always available makes the confirm noise; it was built for a card '
    + 'left in hand or cache.',
  doneWhen: [
    'Done deploying and the haste step\'s Done ask first only when a card, mod, prophecy or resource play (or a playable cached card) is on offer — never over activated abilities alone',
    'A ui test pins both: an ability-only board passes Done without asking, a castable card still asks',
  ],
  decided: [
    'Both kinds of activated ability (via ability and via augment) stop counting, in deployment and the haste step alike: the owner named activated abilities, not one card; the haste confirm reads the same predicate. Activating one still counts as having acted.',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/ui/main.ts',
  ],
} satisfies BacklogTicket;
