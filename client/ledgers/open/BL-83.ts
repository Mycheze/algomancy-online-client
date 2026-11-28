import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-83',
  slug: 'draft-elements-badge-triangle',
  title: 'The draft\'s elements badge centres its odd icon: three read as a triangle',
  area: 'client',
  size: 'S',
  track: 'qol',
  said:
    'When drafting, the badge that shows the "elements" in the game has the elements in a sort of "2x2" pattern. '
    + 'But it looks a bit odd since there are only three. It\'d look better if it was two along the top with the 3rd '
    + 'element "middle aligned" below, in a triangle shape.',
  means:
    'Report #434, the owner, room BARZ, on the game toolbar. The badge is toolGameHtml() in ui/main.ts, its '
    + 'icons in <span class="tbels">; the CSS (styles/board/43-toolbar.css) lays them out as a grid of two '
    + '16px columns, so a three-element draft leaves the third icon alone in the left cell and the right one '
    + 'empty. The last odd icon should sit centred under the pair. A custom deal can have 2 to 7 elements '
    + '(DEAL_BOUNDS in engine/src/draftdeal.ts), so the fix is any odd count: a wrapping, centred row two '
    + 'icons wide (flex-wrap + justify-content: center), not a three-only rule.',
  doneWhen: [
    'A three-element draft shows two icons on top and the third centred below them',
    'Any odd count (5, 7 in a custom deal) centres its last icon the same way; even counts are unchanged',
    'A ui test pins the layout through readStyles()',
  ],
  asks: [],
  deps: [],
  touches: [
    'client/ui/styles/board/43-toolbar.css',
    'client/ui/main.ts',
  ],
  notes: 'Filed in triage 2026-11-28 from report #434.',
} satisfies BacklogTicket;
