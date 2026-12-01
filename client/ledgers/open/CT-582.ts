import type { CardTicket } from '../tickets.ts';

export default {
  id: 582, area: "client", severity: "minor",
  cards: [],
  title: "A modded card's text panel names each augment twice: above its ability and again in a list at the bottom",
  detail: "Report #449, the owner (mycheze), NPVQ: \"When something is augmented, it says the source card several times in the card view. It says it above teh added ability AND in a list at the bottom of the card. Just above the ablity is fine. No need to also do a full list of the augmented cards at the end. It just takes up space\". The panel beside the card zoom is the entity's text box followed by a second list of every mod by name.",
  evidence: "Triage 2026-12-01. NPVQ replays FAITHFUL; at the report (action 137) mycheze's Resonant Form carried Animated Spark as an augment. client/ui/main.ts zoomPanelHtml returns textBoxHtml(entityTextBox(q(), u)) followed by modNamesHtml(modsOf(u)), the `.modnames` list ('augmented <name>' / 'grafted <name>', each with a hover preview). client/ui/cardtext.ts entityTextBox already gives every augment its own section with from: m.card (origin 'augment'), an attribute-only augment included ('[Augment] Grants {X}.'), so for augments the list repeats names the box already shows. Grafts differ: an active graft is COMPOSED into the printed box (from: the host's face), so the bottom list may be the only place a composed graft is named. No test references modNamesHtml or .modnames.",
  fix: "Drop the bottom list for mods the text box already names (every augment, and an inactive graft, which has its own section). Keep a composed graft named somewhere, either a single line in the box or the list cut to grafts only. Keep the hover preview of a mod's scan reachable from the section's name if that is cheap. Guard: a ui test rendering the panel for an augmented unit finds each augment's name exactly once.",
  proof: null,
  verify: "Zoom a unit carrying an augment: the augment's name appears once, above the ability it adds, and there is no list of mods under the text.",
  reportId: 449,
} satisfies CardTicket;
