import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-86',
  slug: 'challenge-card-step-keeps-two',
  title: 'Weekly Challenge: the draw step keeps 2 cards and puts back only what was drawn beyond 2',
  area: 'engine',
  size: 'M',
  track: 'qol',
  said:
    'When playing a challenge, you "need" to just put extra crap in your deck to have enough cards to draw since '
    + 'you draw 4, recycle 2 in the draw step. FOR CHALLENGES ONLY, make it so that you "keep 2 cards in hand" and '
    + 'recycle 1 for each beyond 2 that you draw. That way, if you find a solution that uses the minor number of '
    + 'cards, you don\'t just have to endlessly recycle them and fill your deck with other crap',
  means:
    'Report #438, the owner\'s request, 2026-11-29. A challenge seats the player on the real constructed card '
    + 'step (challenge.ts challengeDeal: cardStep [\'constructed\', \'lesson\']), so each turn '
    + 'engine.ts startConstructedDraw draws 4 and asks for 2 put on the bottom, however few cards the deck holds: '
    + 'a lean deck cycles its own cards back under and the player pads it with cards the run never uses. The ask, '
    + 'for challenges only: the card step still draws up to 4, the player keeps 2, and puts back one card for '
    + 'each card drawn beyond 2 (drew 4 → put back 2, as today; drew 3 → 1; drew 2 or fewer → none). '
    + 'Constructed games, lessons and drafts are unchanged.',
  doneWhen: [
    'In a challenge, a draw step that draws N cards asks the player to put back max(0, N − 2), and none when N ≤ 2',
    'Constructed, lesson and draft card steps are unchanged',
    'Stored challenge runs (reference solutions and players\' runs on past and live weeks) still verify to the score they were stamped with, or the weeks the change applies to are named',
    'A test fails if a challenge seat drawing 3 is asked to put back 2 again',
  ],
  asks: [
    'Which weeks it applies to. Every stored run replays its actions on the live engine (verifyRun, Watch, the re-sim); a run whose deck drew fewer than 4 in some turn made put-back choices this change removes. Either a new rule every week from a named date on (stamped in the deal, so older weeks keep the old step), or all weeks with the stored runs re-verified — the default is the first.',
  ],
  deps: [],
  touches: [
    'client/engine/src/engine.ts',
    'client/engine/src/lessondeal.ts',
    'client/engine/src/challenge.ts',
    'client/docs/21-weekly-challenges.md',
  ],
  notes: 'Filed in triage 2026-11-29 from report #438. Related: BL-87 (filler cards for a challenge deck, done 2026-12-02), the same pain from the other side.',
} satisfies BacklogTicket;
