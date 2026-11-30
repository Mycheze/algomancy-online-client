import type { CardTicket } from '../tickets.ts';

export default {
  id: 578, area: "engine", severity: "major",
  cards: ["Fireball", "Poison", "Crystal"],
  title: "a Burst group cannot be cast in part: the caster may not play some tokens and let the rest be erased",
  detail: "Report #441 (Yagamino, YPXQ, bug, medium), its first half: \"you can chose to play olny one fireball and let the other erased\". The designer settled exactly this case. Rules-questions, 2025-08-12, thegr8h0b0 asked: \"if someone had a The Silent on the field and I cast my 5 Fireballs, but only had 6 untapped resources, how would this work? Would I be *forced* to pay for as many spells as I could or would I be unable to cast any Fireballs because when casting one I have to cast all of them and I can't pay the cost for all of them?\"; calebgannon (message 1404919325013311550): \"You can decide not to play some fireballs and the ones you don't play will be erased\" (also data/rulings/generated_rulings.jsonl, not outdated). The engine does the opposite: CR 803.5 says \"It is all or nothing\", an owner call (2026-10-01, register@72de434) that the designer's answer outranks, and apply.ts spellTokenGroup/spellTokenBill/canPaySpellToken price and cast the whole same-name group or nothing.",
  evidence: "YPXQ fetched 2026-11-30, replays FAITHFUL 263/263. Before action 233 (the report's index) Yagamino holds four Fireball 1 tokens (ids 117, 118, 122, 123) in battle region 1 with 12 open mana; under two Stasis Sentry augments each costs [6] (see CT-579), so the group's bill is [24] and legalActions offers no castSpellToken at all — not even one or two Fireballs, which 12 mana would pay for. The tokens sit unplayed through the battle.",
  fix: "Let the caster choose which tokens of the Burst group to play (at least one), price only those, and erase the rest of the group at the same moment (CR 405.7-style erase, announced). Offer the cast whenever at least one token is affordable. Record calebgannon's quote in CR 803.5's sources.designer, drop the owner's \"all or nothing\" call it replaces, re-word 803.5 (and 702.7b/304.11g if they need it), re-verify and re-render through engine/scripts/cr. Keep 803.5d's ordering for the tokens chosen. Guard titled CT-578 / #441: four Fireballs, mana for two, cast two, the other two are erased.",
  proof: null,
  verify: "With four Fireball tokens in the battle region and mana for only two (or a cost raise that prices the whole group out), the cast is offered, lets you pick which to play, and erases the others.",
  reportId: 441,
} satisfies CardTicket;
