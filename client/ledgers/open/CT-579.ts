import type { CardTicket } from '../tickets.ts';

export default {
  id: 579, area: "card", severity: "major",
  cards: ["Stasis Sentry"],
  title: "two Stasis Sentries raise a spell's cost twice: a Fireball costs 6 instead of 3",
  detail: "Report #441 (Yagamino, YPXQ, bug, medium), its second half: \"duplicates of Statis dont stack\". Stasis Sentry prints \"[Augment] Spells with base cost [three] or less have a base cost of [three] to play during battle.\" It SETS a base cost, so a second Sentry sets it to three again and changes nothing. The engine implements it as an additive delta (batch-hybrids-fwe.ts, Stasis Sentry's costMods: `3 - base`), and E.manaToPlay sums every CostMod's delta, so each Sentry in the region adds its own raise: a spell token (base 0) costs [3] under one Sentry and [6] under two; Wildfire at X = 1 would cost [5]. Stasis Sentry is the only card in the pool that prints \"have a base cost of\".",
  evidence: "YPXQ fetched 2026-11-30, replays FAITHFUL. Before action 233, two Stasis Sentry augment mods of invi's (ids 68 on 23, 126 on 105) are in battle region 1, and E.manaToPlay(1, 'Fireball', {region: 1, purpose: 'play'}) returns 6.",
  fix: "Make the raise a floor, not a sum: however many Sentries are in the region, a spell whose base cost is three or less costs as if its base cost were three (CR 107.5, 111.10i), and other modifiers (The Silent's tax) still apply on top. E.g. apply Stasis's delta once per region rather than once per holder. Guard titled CT-579 / #441: two Sentries, a Fireball 1 costs [3]; Wildfire X = 1 costs [3].",
  proof: null,
  verify: "Put two Stasis Sentries (in play or as augments) in a battle region: a Fireball token there costs [3], not [6].",
  reportId: 441,
} satisfies CardTicket;
