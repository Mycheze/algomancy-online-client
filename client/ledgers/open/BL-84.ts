import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-84',
  slug: 'pass-all-ends-with-the-battle',
  title: 'Pass all lets go when the second battle of the turn starts',
  area: 'client',
  size: 'S',
  track: 'qol',
  said:
    '"Pass All" should reset once the next battle step is entered. I should use it to be able to say '
    + '"Done with things in the first battle, let\'s go to the second"',
  means:
    'Report #436, the owner, room BARZ (action 194), on the pass buttons. Pass all is scoped to the PHASE it was '
    + 'armed in (ui/passrelease.ts passAllRelease: `s.phase !== arm.armedPhase` → \'phase\'), and both battles of a '
    + 'turn — round 1, the attack, and round 2, the counterattack (BattleState.round in engine/src/types.ts) — are '
    + 'one \'battle\' phase, so Pass all clicked in the first battle keeps passing through the whole second one. '
    + 'He wants it to end when the next battle starts, so it says "I am done with this battle". The arm needs the '
    + 'round it was armed in (beside armedPhase: ui/battle.ts, ui/main.ts autopassPhase, server/rooms.ts\'s arm '
    + 'parse and its settlePassAll, which asks the same passAllRelease), and the release fires when the round '
    + 'changes. This changes CR D2.2d ("Pass all passes for the player until the phase it was clicked in ends"), '
    + 'record annexd.auto-pass.pass-buttons.all in data/comprehensive-rules/rules/U23.json: its sources.owner gets '
    + 'this report as the newer owner call, through the cr scripts. The token stop (D2.2e, the pass that would '
    + 'erase castable spell tokens) stays where it is.',
  doneWhen: [
    'Pass all clicked during the first battle stops passing when the second battle (the counterattack) begins; the player gets priority there',
    'Pass all clicked during the second battle still passes to the end of the battle phase, and still stops for castable spell tokens',
    'The server\'s clock hold for Pass all lets go at the same moment as the client\'s',
    'The comprehensive rule for Pass all says it ends with the battle it was clicked in',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/ui/passrelease.ts',
    'client/ui/battle.ts',
    'client/ui/main.ts',
    'client/server/rooms.ts',
    'data/comprehensive-rules/rules/U23.json',
  ],
  notes: 'Filed in triage 2026-11-28 from report #436.',
} satisfies BacklogTicket;
