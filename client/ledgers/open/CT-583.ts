import type { CardTicket } from '../tickets.ts';

export default {
  id: 583, area: "client", severity: "minor",
  cards: [],
  title: "An arrow from one stack item to another cannot be seen among the stacked cards",
  detail: "Report #450, the owner (mycheze), NPVQ: \"When an effect on the stack is targeting another effect on the stack, the arrow that gets drawn is impossible to actually see since it's covered by other effects. It would be better if it was forced to be drawn on top of the cards, so it's visible. And/or loop around/off the card so that it's more visible vertically as well\".",
  evidence: "Triage 2026-12-01. NPVQ replays FAITHFUL (294 actions). The report was filed at action 253 (turn 8 planning, stack empty), so it describes an earlier moment; the stack-aimed plays in the game are Flame Shield negating Arc Lightning and Fireball 3 (turn 5) and Gravitational Correction (X=0) changing Seismomancy's targets with six or more items stacked (turn 7). Hypothesis, not yet seen in a browser: client/ui/anim.ts draws every arrow as a line centre to centre (the ZQPC change), so between two items of the overlapping stack column it is a short, nearly vertical segment over the other items' art; the layer itself is above the stack (styles/board/15-anim-arrows.css .arrowlayer z-index 55, the stack 46), unless the stack window or a zoom sits higher at that moment. Check which: z-order, or a line too short and buried in overlapping art.",
  fix: "When both ends of an arrow are stack items, route it off the column: a curve that leaves the source's side, bows out past the stack's edge and comes back into the target, so its length and head sit outside the other items. Make sure the layer paints above whatever stack window is open. Guard: a ui test on the arrow geometry that a stack-to-stack arrow's path leaves the stack column's box.",
  proof: null,
  verify: "Cast something that targets a spell on the stack (a negate or Gravitational Correction) with three or more items stacked: the arrow to the targeted item is clearly visible, outside the other cards.",
  reportId: 450,
} satisfies CardTicket;
