import type { CardTicket } from '../tickets.ts';

export default {
  id: 584, area: "client", severity: "minor",
  cards: [],
  title: "A unit played in deployment has no line in the log until it spawns",
  detail: "Report #447, the owner (mycheze): \"Things that happen on \\\"play\\\" seem to happen on the resolution. The stack should function 100% identically during deployment as it does during all other phases.\" CR 703.7: \"Otherwise that stack works exactly as the battle stack does\". In battle a unit's play is logged as it goes on the stack (\"Animated Spark → stack.\", the stackPushed line) and its resolution later (\"mycheze spawns Animated Spark.\"). In deployment the stackPushed message is blanked (engine.ts pushItem: no window, so no line) and a unit's cardPlayed is signal-only, so the first and only line a deployment unit play gets is the spawn at resolution. A spell played in deployment does get its line (\"mycheze plays Delver of Mysteries → stack.\", spellPlayed). So the log of a deployment reads as if a unit were played at its resolution.",
  evidence: "CT-581's work run, 2026-12-01. NPVQ replayed on bf564984: actions [34], [35], [54]-[56] (unit plays in deployment) emit cardPlayed, stackFlash, stackPushed with no message, then 'spawned' \"mycheze spawns Nectar Ridge Oracle.\"; [207] (Delver of Mysteries, a spell unit) logs \"mycheze plays Delver of Mysteries → stack.\" first. The same run fixed the visual half (a deployment play under its own play trigger now waits beneath it on the strip and resolves after it).",
  fix: "Give a unit play outside battle the line a battle play has as it goes on the stack, worded for a stack nobody may respond to (e.g. \"mycheze plays Animated Spark.\"), from one place in the engine, hidden from the opponent until the deployment reveal like the rest. It changes event messages in every deployment, so 800's golden moves for every entry with a deployment unit play: measure as 800's header says and re-bless only those (CR 703.7 cited), and run the log censuses (244, 256) and the playback tests (360).",
  proof: null,
  verify: "Play a unit in deployment and read the game log: a line should name the play before \"<you> spawns <unit>.\", as \"<unit> → stack.\" does in battle.",
  reportId: 447,
} satisfies CardTicket;
