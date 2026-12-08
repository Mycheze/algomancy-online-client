import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-91',
  slug: 'steward-hold-ships',
  title: 'The steward: putting an item on hold when the owner says "later" should not need his approval',
  area: 'server',
  size: 'S',
  track: 'qol',
  said:
    'I don\'t want to manually approve all those things I can just approve … make sure the actual approval requests are important (2026-11-05)',
  means:
    'A "later" from the owner is recorded as a line in steward/hold.txt (the skill, "The ledgers"). Every file under '
    + 'steward/ is PROTECTED in steward/policy.mjs, so that one line stages the branch and the owner is asked to approve '
    + 'what he has just said. 2026-12-08, BL-53: he answered "No, mark this has \\"later\\". This was just an idea, but '
    + 'no one needs it yet", and the run that did exactly that came back staged for his yes (journal, 06:40). '
    + 'Adding a hold can only make the steward do less; removing one is the owner\'s. So a diff to steward/hold.txt that '
    + 'only ADDS lines could ship, while a removed or changed line stays protected. It is a change to the policy, '
    + 'so it needs his approval once (the retro of 2026-12-08 filed it rather than staging it beside a skill fix).',
  doneWhen: [
    'steward/policy.mjs lets a branch whose only steward/ change is lines added to hold.txt ship, and still stages one that removes or edits a line',
    'a scenario in steward/test-runner.sh (or a policy test) shows both cases',
  ],
  decided: [
    'Only additions ship: lifting a hold puts work back in the queue, which is the owner\'s call.',
  ],
  asks: [],
  deps: [],
  touches: [
    'steward/policy.mjs',
    'steward/test-runner.sh',
  ],
} satisfies BacklogTicket;
