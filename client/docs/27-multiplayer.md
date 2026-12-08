# 27 — Multiplayer: free-for-all and team games (3+ players)

Tickets: `ledgers/open/BL-07.ts` (multiplayer) and `BL-08.ts` (large-table pacing). Their `decided`
lines stand: owner 2026-08-25, "Start with 3 and 4. If it all works we can look into doing larger
tables", and teams means 2v2 first.

Owner's request 2026-11-29: add games of more than two players to the client, on the base game,
with a Casual and a Competitive rules set, where Casual lets everyone take their planning, haste
and deployment at once so a table of four plays about as fast as a table of two.

This doc is the **rules spec**: what a multiplayer game is, step by step, for each setup and each
rules set, with the source for every rule. The engine, server and UI plan is §14, and builds on it.
Decisions the printed rules and the designer leave open are marked **(Q n)** and collected in §13.
All of them were settled by the owner on 2026-11-29.

## 0. Scope

| | v1 | later | not planned |
|---|---|---|---|
| **Setups** | 1v1 (unchanged), free-for-all 3 and 4 players, split teams 2v2 | FFA 5 to 6, teams 3v3 | joint-player teams ("two-headed giant"), archenemy |
| **Formats** | live draft, constructed | team draft, cube draft feeding an FFA pod | |
| **Rules sets** | Casual, Competitive | | |
| **Seats** | humans, bots (friendlybot) to fill a table | | |

Joint-player teams are "in effect a 1v1 game with more players" (Manual p.6): one shared region and
life total, two hands. They reuse almost nothing in this doc and almost everything in 1v1, so they
are a separate small project once seats can share a side. Archenemy has two different printed
descriptions (Manual p.6, Rulebook 2023 p.1) and no designer ruling; it waits for the owner.

## 1. Sources

In order of authority, as `data/rules/README.md` ranks them:

1. **Manual** pp.6 (formats, setups), 11 (elements by player count, seating), 19 (regions,
   neighbours, elimination), 20–21 (battle, initiative, timing, region order), 27 (the turn, FFA vs
   teams), 30–31 (priority), 36–38 (multiplayer: FFA, three in a region, multiplayer priority,
   simultaneous turns, intent cards, team games, team battle).
2. **Designer rulings** from the Discord export, by id in `data/corpus/algomancy_corpus.jsonl`
   (`ruling:discord-<n>`). These settle most of what the books leave open; they are cited inline.
3. **Rulebook 2023** pp.1, 4–6 (FFA vs team turn, attacking through allies, intent cards).
4. **The-Rules-of-Algomancy.md** (older, used only where nothing above speaks).

The comprehensive rules already transcribe the printed multiplayer rules in unit U22 (`formats.ffa.*`,
`formats.teams.*`, `formats.intent.*`) and U01/U09/U10 (`concepts.ending.continues`,
`turn.battle.region-order.*`, `combat.regions.*`), every one marked `untested` under
`formats.general.digital-scope`. This doc is the bridge from those records to an engine that
executes them. When it lands, `digital-scope` is rewritten and those records gain tests (§14.7).

## 2. Vocabulary

- **Seat**: a player's fixed place at the table, numbered 0..n-1 **clockwise**.
- **Left / right**: a player's left neighbour is the next living seat clockwise; right is the next
  counter-clockwise. (Manual p.21: regions resolve "clockwise starting to the left of the initiative
  player".) The UI may draw this either way round; the engine only knows clockwise.
- **Ring**: the living seats in clockwise order. An eliminated seat leaves the ring, and its two
  neighbours become neighbours (Manual p.19).
- **Region**: each player has one, their **home region**. During battle a player can also be
  **present** in a region they attacked into.
- **Present**: a player is present in a region during battle if it is their home region and someone
  attacked it, or they sent at least one attacker into it. Once present they stay present for the
  rest of the battle phase, even if every unit they sent is removed (Manual p.19). A player who
  neither attacked nor was attacked is in no region during battle (ruling discord-353).
- **IP / IT / NIT**: the initiative player; in team games the initiative team and non-initiative team
  (the team of the initiative player has the initiative, Manual p.38).
- **Side**: who a player fights for. In FFA every player is their own side. In teams, a team is a
  side. "Opponent" means a player of another side; "teammate" a player of the same side.

## 3. The table

- **Seating.** FFA: any order (the room randomises it). Teams: alternating, ABAB or ABABAB, so every
  player starts between two opponents (Manual p.11, p.38).
- **Neighbours.** A player may attack only their left and right neighbours (rulings discord-608,
  -643, -745). In a 3-player FFA both neighbours are the other two players. A farther player can
  only be met in a region both attacked into (discord-608).
- **Teams: attacking through allies.** After eliminations two teammates can become neighbours. A
  player then attacks, in that direction, the nearest living opponent past their teammates
  (Rulebook 2023 p.5). They do not enter the teammate's region. **(Q 15)**
- **Same target.** Two players may both attack the same opponent, in FFA or teams (discord-513).
- **Initiative** is passed at the end of every turn to the next living player clockwise (Manual
  p.26); in teams, to the next living player clockwise **on the other team**, so the teams always
  alternate (`formats.teams.initiative.alternates`; owner, Q 14).
- **Starting life** 30 each; no change for player count (Manual p.6).

## 4. The turn at a glance

The turn is global, as in 1v1. What changes is who acts when.

| step | FFA, Casual | FFA, Competitive | Teams, Casual | Teams, Competitive |
|---|---|---|---|---|
| refresh, draw, draft | all at once | all at once | all at once | all at once |
| resource step | all at once, hidden | one player at a time, clockwise from IP, open | all at once; hidden from opponents, open to teammates | IT together, then NIT together |
| haste step | all at once, hidden | clockwise from IP | as resource step | IT, then NIT |
| attack declaration | **intents**, all at once, hidden until all lock | intents (same) | IT declares; then NIT declares blocks + counterattacks | same as Casual |
| battle regions | **parallel rounds** (§7.3) | one region at a time, clockwise from IP's left | parallel rounds | one region at a time |
| regroup | global | global | global | global |
| deployment | all at once, hidden | clockwise from IP, open | all at once; hidden from opponents | IT together, then NIT together |
| end of turn | global | global | global | global |

Where each line comes from:

- FFA simultaneous phases are the printed **default**, and one-at-a-time clockwise from the IP is the
  printed option for learners and competitive play (Manual p.36, discord-439). So Casual FFA *is*
  printed FFA; Competitive FFA is the printed competitive variant.
- Teams in the printed rules act IT first, then NIT, teammates "in any order they wish" (Manual
  p.38). Competitive keeps that. Casual extends the client's existing 1v1 house rule
  (`annexd.general.initiative-order`, `annexd.general.hidden-segment`) to every player: nobody waits
  and nobody sees an opponent's plays until the barrier.
- FFA attacks are always simultaneous with intents (Manual p.37). Teams battle is always
  attack-then-counterattack (Manual p.38). Neither rules set changes those.
- Parallel battle rounds are printed as an option "when players become comfortable" (Manual p.21,
  discord-333) and change the order regions resolve in (§7.3), so they belong to Casual only.

**Why Casual is so much faster.** The sequential steps scale with the player count; the
simultaneous ones do not. At four players, Competitive FFA has four resource steps, four haste
steps and four deployments back to back where Casual has one of each. Battle is the other half:
with everyone attacking left, strict order resolves 4 regions one after another, parallel rounds
resolve them in 2 (6 players: 6 vs 2). See §7.3.

## 5. Planning, regroup, deployment

Unchanged from 1v1 except for who acts when (§4) and these:

- **Hidden segments** (Casual) end at a barrier when every living player is done, then each player
  sees a recap of what everyone else did (`annexd.general.hidden-segment.barrier`). In teams,
  teammates see each other's plays live **(Q 10)**.
- **Competitive one-at-a-time** steps show each player's plays to everyone as they happen. A player
  passes the step to the next player clockwise by finishing. The resource step, haste step and
  deployment are each taken around the whole ring before the next begins **(Q 13)**.
- **Deployment is always local.** Each player is alone in their own region in deployment (Manual
  p.26), so "each opponent" effects there find nobody, exactly as in 1v1 today.
- **Regroup** returns every unit home, ends formations, erases spell tokens, resets damage and
  temporary changes, for every player at once (Manual p.26).

## 6. Free-for-all battle

### 6.1 Declaring attacks: intents

Every living player at once gives each of their units, and each spell token they want to move,
an intent: **left**, **right** or **stay** (Manual p.37, Rulebook 2023 p.5). Nobody sees anyone
else's intents until every player has locked theirs; then all are revealed and every attack
happens at once.

- A spell token can only travel with units: it may take a direction only if at least one of the
  player's units also takes it (Rulebook 2023 p.4).
- Physical intent cards let a player group units or bluff with copies (Manual p.37). Digitally every
  unit's choice is already hidden, so there is nothing to bluff with; the client offers per-unit
  and "everything" shortcuts and no card objects.
- There is no priority window before attacks in FFA and only one declaration per turn. So an
  effect that stops a unit attacking, or makes an attacker unable to attack, does nothing to this
  turn's attacks once they are declared; such effects can still force blocks (Tempest Wrangler
  discord-582, Alluring discord-585). A unit an opponent steals during battle stops attacking and can
  block, but cannot attack until next turn (Download, discord-627).
- If a player's intents send nothing anywhere, they stay home and block if attacked.

### 6.2 Regions in battle

After the reveal every region that was attacked has a battle. A region with no attackers has none
(Manual p.20). A player can be present in up to three regions (home, left, right) and is only ever
interacting in one at a time (discord-333).

### 6.3 Steps in one region (Manual p.36)

1. **Attack formations.** Each attacker present sets their attacking units into formation. With two
   attackers in one region, both set their formations at once, hidden from each other until both
   are set **(Q 6)**.
2. Priority window.
3. **Blocks.** The defender sets a blocking formation against each attacking formation. Against two
   attackers that is two separate blocking formations, and the two attacking formations are not
   adjacent to each other (discord-396) **(Q 7)**.
4. Priority window.
5. **Combat damage**: every unit in formation deals combat damage at the same time. Unblocked
   columns damage the defender. The two attackers' units never fight each other.
6. **After combat**: the last priority window in the region before regroup.

All three players in a three-player region can interact with each other and each other's units
(Manual p.36). Symmetric effects get strong there (the Manual's own example is Maw of Damnation).

### 6.4 No counterattack

FFA has one declaration and no counterattack (Manual p.36). The 1v1 attack/counterattack flow
does not exist in FFA. Units that stayed home only block.

### 6.5 Down to two players

When an FFA table narrows to two players the game switches to the 1v1 rules: initiative,
attack-then-counterattack, no intents (discord-557: "Officially it switches to the 1v1 rules").
The switch happens at the start of the next turn, never mid-battle **(Q 3)**.

## 7. Region order, priority and parallel rounds

### 7.1 Region order (both setups)

Regions resolve one at a time, clockwise, starting with the region to the left of the IP, so the
IP's region resolves last (Manual p.21, `turn.battle.region-order.clockwise`). Once players begin
interacting in a region, every step of battle there finishes before they interact anywhere else.
While a region resolves, units in every other region are treated as if they do not exist
(`turn.battle.region-order.others-absent`, Manual p.21 example).

In teams the order is per phase: all NIT regions (phase 1) clockwise from the IP, then all IT
regions (phase 2) clockwise from the IP (Manual p.38).

### 7.2 Priority in a region

- **FFA.** Priority goes around the players present, clockwise, instead of back and forth. The IP
  gets it first if present; otherwise the present player nearest the IP clockwise (Manual p.30,
  p.36). After a player acts, the others get a chance to respond, going around again; a window
  closes when every present player passes in succession with nothing new, then the top of the stack
  resolves and a new round of priority starts from the IP-nearest player (Manual p.30–31).
- **Teams.** Teammates share priority: the team receives and passes it as one, and its present
  members act in any order (Manual p.30, p.38). The IT team goes first, then NIT. Digitally a team
  has passed when every present teammate has passed since the last action; any action by either
  reopens it for both **(Q 11)**.
- The stack works as in 1v1 (Manual p.36).

### 7.3 Parallel rounds (Casual only)

Regions that have no present player in common can resolve at the same time (Manual p.21,
discord-333). The client schedules them by walking the regions in the §7.1 order and putting each in
the earliest **round** that holds no region sharing a player with it. A round's regions run side by
side; the next round starts when all of them are done.

This **reorders** regions that share a player. Example, four players, everyone attacks left, IP is
seat 0: the strict order is regions 1, 2, 3, 0. Rounds are {1, 3} then {2, 0}, so seat 3 fights in
its home region 3 before its attack in region 2 resolves. Life totals, eliminations and "until end of
turn" effects can then come out differently. The printed rules allow it; it is still a different
game from the strict order, which is why only Casual uses it. Competitive is strictly sequential.

A shared deck (live draft) is one more thing two parallel regions share: if both draw from it, the
server's arrival order decides who draws which card. The deck is hidden and shuffled, so this is
fair, and the replay records the order.

## 8. Team battle

The 1v1 structure across several regions (Manual p.38):

**Phase 1 (NIT regions)**
1. The IT declares all its attacks at once, into one or more NIT regions. Teammates plan together
   and see each other's plan; the team locks when every IT player has locked.
2. A priority window in each NIT region that was attacked, in region order (§7.1).
3. The NIT declares all its blocks and counterattacks at once, across all its regions. A NIT player
   may counterattack either neighbour; counterattackers leave their region and are treated as not
   existing until phase 1 ends (Manual p.20). The NIT may attack even if the IT did not (Manual p.20
   note).
4. Each NIT region finishes its battle (priority, combat damage, after combat), in region order.

**Phase 2 (IT regions)**
1. The NIT's counterattackers set their formations in the IT regions.
2. Priority, 3. IT blocks, 4. priority, 5. combat damage, 6. after combat, region by region.

Teams rules that differ from FFA:
- A teammate cannot block for, or cast spells to defend, a teammate in that teammate's home region;
  they are not present there. They can help in a region they both attacked into (discord-656).
- "Each opponent" never includes a teammate; "each player" and "each other player" do, when the
  teammate is present (e.g. Growing Plague).
- Team draft passing to the nearest teammate (`formats.draft.team-draft.pass`) applies only to the
  team-draft format, which is not in v1. A live draft in a team game passes clockwise as usual.

## 9. Elimination and winning

- A player at 0 life is eliminated when life is checked, as in 1v1
  (`concepts.ending.elimination.immediate`): after the effect or combat damage sub-step finishes.
- **Elimination is immediate, mid-battle too** (discord-564, -651: "players die immediately and all
  their units get erased"). Everything they control is erased, in every region: units at home,
  attackers elsewhere, spell tokens, resources. Attacks they declared that have not resolved do not
  happen. A region whose defender is gone has no battle; the attackers there wait for regroup.
  (The designer's own house rule, everyone lives until regroup, is not official) **(Q 5)**.
- Cards the eliminated player owns but another player controls stay with their controller
  **(Q 17)**.
- The ring closes: the eliminated player's neighbours become neighbours (Manual p.19).
- If the eliminated player held the initiative, and two or more sides are still in the game, it
  passes at once to the next player in initiative order, as it would at end of turn (owner, Q 14).
- **Their pack** is recycled, as the 2023 Rulebook and the current CR say (`zones.pack.eliminated`;
  owner, Q 1). The designer's 2025 answer (discord-618) has it removed from the game instead.
- **Winning.** FFA: the last living player wins. Teams: a team wins when every opponent is
  eliminated (Manual p.6). The game ends the moment that is true, even mid-battle.
- **Simultaneous eliminations.** If every remaining player (FFA) or every remaining player of
  every team reaches 0 together, the highest life total wins, as in 1v1
  (`concepts.ending.elimination.simultaneous`); equal highest totals draw **(Q 4)**.
- **Running out of shared deck** ends the game; the highest life total wins
  (`concepts.ending.deck-out.shared-deck`) **(Q 20)**. In constructed, a player who must draw from
  an empty deck and recycle pile is eliminated and the game continues.
- **Conceding** eliminates the player; the game continues for the others
  (`concepts.ending.concede`). A disconnected player is conceded after a grace period (§12).

## 10. Drafting with more players

- **Elements** for a live draft: 3 for 2–3 players, 4 for 4–6 (Manual p.11). The room picks by
  player count; casual rooms may still customise (`formats.draft.custom.*`).
- **Deck floor.** The current floor (`formats.draft.custom.floor`, 64 for the standard game) is per
  table of two: 2 × (hand 6 + two packs 20 + three turns of draws 6). It scales to
  **n × (hand + 2 × pack + 3 × draws)**: 96 at three players, 128 at four, 192 at six.
- **Packs** pass clockwise to the next living player. After each cycle of N+1 turns every pack is
  recycled and new ones dealt (`zones.pack.refresh`), N being the number of players. After an
  elimination, N becomes the number of living players and the cycle counts from the last refresh
  **(Q 2)**.

## 11. Card text in multiplayer

**Everything is region-locked, with no exceptions** (owner 2026-11-29;
`combat.regions.definition.every-effect-local`). No effect, static ability, count or choice ever
sees a player, unit, card or event outside the region it happens in. Where a card below needs a
ruling, the ruling is only ever about the players *present in that region*. So most cards need
nothing new: "each opponent" means each opponent present in this region. What changes is that a
region can now hold two opponents, or a teammate. Of the 536 card rows, the ones that say
"opponent", "each player", "other player" or "team" (about 70) fall into four groups:

- **"target opponent" / "an opponent"** (Channel Through, Interdiction Rift, Divine Foresight,
  Dreamfloat Drifter, Mindspore Fiend, Mindwarp Sporefrog, Ralph, Big Glimpse Card, Stellarspore
  Harvester, Rebalance, Uglk): with one opponent present today the client may not ask. With two it
  must: a target is always asked (`annexd.general.player-decides.forced-target`), and a non-target
  "an opponent" is a choice made on resolution.
- **"each opponent" / "each player" / "each other player"**: works as written once "opponent" means
  "present player of another side". About 45 cards.
- **The Mighty Doot**: "for every 3 life *an* opponent has more than you" is a static ability with no
  moment to choose. It counts the opponent **present in its region** with the most life (Q 16), and
  none at all where no opponent is present (deployment, an unattacked home region).
- **The Silent**: "each spell their *team* has previously played in this battle". In FFA and 1v1 a
  team is one player (`formats.teams.team-text`). In teams it counts both teammates' spells.

And three rulings already given for FFA (§6.1): Tempest Wrangler and Alluring cannot stop declared
attacks; a stolen attacker stops attacking (Download). Temporal Rift ends the battle of its own region and
nothing else; other regions' attacks, blocks and counterattacks go on (Q 18; the designer's 1v1
ruling is still open in Discord, raq-1353986897902567424).

No card refers to left, right, neighbours or the initiative.

## 12. Digital conventions (proposed Annex D additions)

These are the client's choices where the table has nothing to say. None changes what is legal.

- **What each seat sees.** Hands, packs and deck are hidden from everyone else, as now. Casual hidden
  segments hide each player's plays from opponents until the barrier. FFA intents are hidden until
  every player has locked. Teammates see each other's board plays at once, and each other's hands
  (owner, Q 10): a teammate's hand is not drawn open on the board (there is no room); their hand
  pile shows its cards face up to you and opens on click like a bin or cache. Spectators see what a non-player sees.
- **Waiting is visible.** Every step shows who is still acting ("Waiting on Ana, Bo"), and in a
  parallel round, which regions are still resolving.
- **Clocks.** A table of four cannot be held up by one player. A per-player turn clock (a bank of
  time plus a per-decision increment) is proposed for multiplayer rooms; a player whose bank runs out
  passes, then after a second strike in the same game is conceded. **(Q 19)**
- **Disconnects.** A disconnected player's decisions wait for a grace period (proposed 90 s), then
  are auto-passed / auto-locked with their current plan; after the grace period expires a second
  time, the player is conceded and the game goes on.
- **Fast defaults (owner 2026-11-29).** In a multiplayer game every seat starts with **auto-pass on
  and bluff haste off**, whatever their saved 1v1 preference. The toggles still work, and **holding
  Ctrl (full control) overrides both** for that window, as it does in 1v1 today. More than that: a
  seat that cannot take any game action at that moment is **not given priority at all**. If the
  engine's only legal action for that seat is to pass and the seat is not holding full control, the
  server passes for it at once, with no round trip, and priority moves on. The same goes for the
  haste step: a seat with nothing playable is readied through it at once. "Cannot act" is read off
  the engine's legal-action list, the one place legality is decided
  (`annexd.general.one-opinion`), so this never removes an option a player has
  (`annexd.general.not-rules.warn-not-refuse`). The cost is the tell that bluff haste exists to
  hide: a seat that is skipped instantly had nothing to play. At a table of four that trade is worth
  it; a player who wants to bluff holds Ctrl or turns bluff haste on.
- **Region focus.** A player present in several regions is shown the one resolving now; the others
  are visible but marked as not existing for this battle.

## 13. Questions for the owner

All settled by the owner on 2026-11-29: Q1, Q9, Q10 and Q14 in his own words, the rest by taking
the recommendation ("Go with your recommendations on all of those").

| # | question | options | recommend |
|---|---|---|---|
| 1 | An eliminated player's current pack | removed from game (designer 2025-08, discord-618) · recycled (Rulebook 2023, current CR `zones.pack.eliminated`) | **Settled, owner 2026-11-29: recycled.** "Recycled is fine" |
| 2 | Pack refresh cycle after an elimination | N+1 with N = starting players · N = living players, counting from the last refresh | **Settled:** living, so every remaining player still sees their first pack twice |
| 3 | FFA down to 2 players | switch to 1v1 rules next turn (designer "officially") · stay FFA (designer: also valid) | **Settled:** switch, next turn, no room option |
| 4 | Everyone left reaches 0 at once (3+ players) | highest life wins, equal highest draw · all draw | **Settled:** highest wins, equal highest draw, as 1v1 |
| 5 | Elimination timing | immediate (official) · live until regroup (designer's house rule) | **Settled:** immediate |
| 6 | Two attackers in one region: who sets formation first | both at once, hidden · clockwise from IP, open | **Settled:** both at once, hidden, mirrors intents |
| 7 | Defender vs two attacking formations | two separate blocking formations (designer) · one combined (designer: also valid) | **Settled:** separate |
| 8 | Two teammates attacking the same enemy | one formation each · one combined team formation | **Settled:** one each: each controls their own units |
| 9 | Parallel rounds in Competitive | off (strict order) · on | **Settled, owner 2026-11-29: off.** "that's literally the definition of competitive rules set" |
| 10 | Teammates see each other's hands | yes · no | **Settled, owner 2026-11-29: yes**, shown face up and opened on click like a bin/cache, "We'll mostly be space limited" |
| 11 | Team priority pass | team passes when every present teammate has passed · any one teammate passes for the team | **Settled:** every present teammate |
| 12 | Casual teams deployment | all at once (house rule extended) · IT then NIT | **Settled:** all at once |
| 13 | Competitive one-at-a-time steps | each step around the ring in turn · each player takes resource+haste back to back | **Settled:** each step around the ring |
| 14 | Initiative after eliminations in teams | next living player clockwise · next living player of the other team | **Settled, owner 2026-11-29**: at end of turn it goes to the next *team* clockwise. If the initiative player dies, it goes to the next player in initiative order, as long as 2+ teams remain and no one has won |
| 15 | Attacking through allies (teams) | allowed (Rulebook 2023) · not (Manual silent) | **Settled:** allowed, else a player can be left with no one to attack |
| 16 | The Mighty Doot with two opponents present | count the opponent with the most life · the least · controller chooses on each change | **Settled:** most life ("an opponent" is satisfied by any; read as the best one) |
| 17 | Cards the eliminated player owns but does not control | stay with the controller · leave with the owner | **Settled:** stay: the designer said their *units* are erased, i.e. what they control |
| 18 | Temporal Rift in teams | follow the 1v1 ruling region by region · wait for the designer | **Settled:** region by region, like every other effect (§11: everything is region-locked) |
| 19 | Turn clocks in multiplayer rooms | on by default · off by default · host chooses | **Settled:** host chooses, on by default |
| 20 | Shared deck runs out, tied highest life | draw among the tied · initiative player loses if among them (1v1) | **Settled:** draw among the tied |

## 14. Implementation plan

From a survey of the tree on 2026-11-29. Line numbers drift; the names are the anchor.

### 14.1 Where two players are assumed today

Less than it looks. Most per-seat state is already arrays (`players`, `regions`, `planningDone`,
`hasteDone`, `deployDone`, ...), entities carry `region`, `Region.presentSeats` exists, card code
reaches opponents through region-local `seatsHere()` helpers, `packCycle(turn, players)` already
takes a count, and Casual's hidden simultaneous segments (`hiddenSegment`, `deploySnapshot`,
`viewFor(state, seat, frozenOpp)`) are exactly the N-player Casual pattern working at N = 2. What is
two-player:

| where | what | size |
|---|---|---|
| `engine.ts` `other(seat) = 1 - seat`, `.nit` | ~76 `other(` calls outside tests, 14 `.nit` | mechanical, but each call needs a meaning: *the* opponent, *next* seat, or *each* opponent |
| `apply.ts` `createGame(names: [string,string])`, `regions: [0,1].map` | creation | small |
| `engine.ts` `seatsHere()` = `[initiative, nit].filter(...)` | priority order in a region | small, load-bearing |
| `engine.ts` `openPriority` / `passPriority` (`passes < 2`, `other(item.controller)`) | priority is back-and-forth | medium |
| `BattleState` (one `region`, one `attacker`, one `defender`, `battleRound: 0\|1\|2`) | one battle at a time, rounds hard-wired | **the big one** |
| `engine.ts` `checkLifeTotals` (`const [a,b] = down`), deck-out, concede | game ends at first loss | medium |
| `server/rooms.ts` `Room`: ~15 two-tuples, `seatSlot(): 0\|1` | seats | mechanical, large |
| `server/view.ts` `viewFor`: one `opp`, one frozen snapshot | redaction | medium, security-critical |
| `server/queue.ts` `pairUp` | matchmaking forms pairs | leave alone (§14.4) |
| `ui/main.ts` `topSeat`/`botSeat`, `ui/layout.ts` two interlocking L regions | board | **the other big one** |

### 14.2 Engine

- **`engine/src/table.ts`** (new, pure): `setup` (`'1v1' | 'ffa' | 'teams'` + team of each seat),
  `ring(state)`, `leftOf`, `rightOf`, `sideOf`, `opponentsOf(seat)`, `teammatesOf(seat)`,
  `actingOrder(state)` (ring from the IP, or IT then NIT), `nextInitiative(state)`. Every rule in
  §3 and §9 about who is next lives here and nowhere else.
- **`other()` asserts two players.** Keep the function, make it throw when the game has more than two
  living seats, then convert call sites one by one. The fuzzer at 3 and 4 seats finds every one
  missed. 1v1 code paths (the counterattack, FFA-down-to-two) keep calling it legitimately.
- **Elimination.** `PlayerState.eliminated`, `winner: Seat | null` widened to a result (winning seats or
  draw). `checkLifeTotals` collects everyone at 0, eliminates them (erase what they control, close the
  ring, drop their pack, pass the initiative if they held it), and ends the game only when one side
  is left.
- **Battle as a queue of region battles.** `BattleState` becomes a list of `RegionBattle { region,
  defender, attackers: Seat[], formations per attacker, blocks per formation, step, priority }` plus
  the battle-level step (`intents` for FFA; `itDeclare` / `nitDeclare` for teams and 1v1). The 1v1
  flow is the teams flow with one seat per side: round 1 is "NIT regions", round 2 "IT regions".
  First cut runs one `RegionBattle` at a time in §7.1 order; parallel rounds (§7.3) come later
  because they turn `priority` from one global value into one per active region.
- **Intents** (FFA): a hidden commit step on the existing hidden-segment machinery; the reveal moves
  every attacker at once and sets `presentSeats`.
- **Priority ring**: `passes` becomes "seats (or sides) that passed since the last action"; next =
  next present seat clockwise; a team side passes when all its present members have.
- **Sequential (Competitive) steps** iterate `actingOrder()` instead of `[initiative, other]`.
- **Cards**: the region-local helpers already do the right thing. Fix the three leftovers the survey
  found (`cards/helpers.ts` `[seat, 1 - seat]`, one `other(`/`.nit` in `batch-hybrids-ld-a.ts`, the
  flagged case in `batch-fire-a.ts`), add the opponent chooser for the ~11 "target opponent / an
  opponent" cards (§11), Doot per Q 16, The Silent per team.
- **Draft**: pass over the ring, the deck floor from §10, elements by count.

### 14.3 Server

- `Room` tuples become arrays sized by seat count; `seatSlot` returns any seat. Mostly mechanical,
  but rooms.ts is long and the clock, rematch and auto-pass logic all sit in those tuples.
- `viewFor` hides every other seat's hand, keeps a frozen snapshot per other seat for hidden segments,
  hides intents until reveal, and shows teammates per Q 10. The redaction tests get 3- and 4-seat
  cases: this is where a leak would be.
- Eliminated players stay connected as spectators of their own game.
- Disconnect / clock handling per §12.
- **Fast defaults** (§12): multiplayer rooms seed every seat's auto-pass on and bluff haste off; the
  priority loop skips a seat whose legal list is only `pass` unless that seat reports full control
  (the room already carries each seat's auto-pass and full-control state, `room.autoPass`,
  `autoPassPlan` in `ui/passrelease.ts`). The skip must be decided on the server: a client round
  trip per seat per window is exactly the wait it removes.

### 14.4 Lobby

Multiplayer starts as **host-made tables**, not matchmaking: the host picks setup (FFA / 2v2), seats
(3 or 4), format (live draft / constructed), rules set (Casual / Competitive) and clocks; players join
by link or code; bots (a legal-move `BotPolicy` from `ui/bot.ts`, server-side) fill empty seats so a
solo player and the fuzzer can play. League, ranked and the queue stay 1v1.

### 14.5 UI

Designed on 2026-11-29 as a canvas of 14 mock screens at 1440 × 900 (private to the owner:
https://claude.ai/artifact/Hhx4Mgcm9JcyJKLiJUL24v). What it settles:

- **Three modes.** *Table* (planning, haste, deployment, regroup): one seat panel per opponent across
  the top (~290 px), your region below exactly as in 1v1 (In Play, info line, action bar, hand).
  *Intents* (FFA): your In Play splits into ◀ / stay / ▶ lanes, each under the panel it attacks;
  across gets no lane. *Battle*: panels shrink to a 40 px seat strip plus a 40 px region-order strip,
  and the region being fought in fills the middle as the **stage**.
- **Panels sit where the players sit**: left neighbour top-left, across top-centre, right neighbour
  top-right; three players get two half-width panels. A panel holds life, hand/bin/cache counts,
  resources, units at 54 px, and one status chip (deciding, locked, done, acting now, priority,
  passed, skipped, disconnected, out). **Open** shows the region full size as a read-only sheet.
- **The stage is the defender's view, turned 180° for attackers and onlookers** (today's 1v1 rule),
  one lane per attacker. As defender your left neighbour's attack is the left lane.
- **Table compass** in the info line: seats clockwise, you ringed, initiative circled.
- **Region-order strip**: numbered chips in resolution order, Casual rounds grouped, chips are tabs
  while several battles are live; the attack map (shown ~3 s after the reveal) sits behind a button.
- **Teams**: the teammate sits across; ally ring, hand face up (opens like a bin), their attack
  plan shown live as ghosts in your lanes. Teams take a warm and a cool colour pair.
- **Competitive**: the acting player's panel widens and shows plays live; an order track replaces
  the waiting list.
- **Elimination**: a tombstone where they sat for the rest of the turn, panels re-flow, the new
  neighbour is tagged; the out player stays as a spectator; game over lists placings.
- **Two seats paint exactly today's board.**
- **5–6 players later**: neighbours keep full panels, everyone else becomes a seat chip.

New parts: `seatPanelHtml`/`seatChipHtml`, `compassHtml`, `regionOrderHtml`, `stageHtml` (today's
`battleHtml` grown to N lanes), `intentLanesHtml`, `priorityRingHtml`, `attackMapHtml`,
`peekSheetHtml`, a per-seat recap; one CSS piece; `--rgn2`/`--rgn3` and the team pairs as tokens;
new `[data-fit]` zones on the same 46 px floor.

### 14.5a What was built (2026-11-29, first playable)

The owner's review of the canvas changed two things, and the build follows them: attacks are declared
by **moving units into the expanded regions of your neighbours** (not a separate lane box), and players
who do not matter right now **collapse to a small info panel** that a click expands.

- **Top half.** Outside a battle the top half is split between every living opponent, one column
  each, clockwise from your left, so you see what each has in play at once. During a battle it is
  the region being fought in (`ui/table.ts` `tableFocus`), on the 1v1 regions board, so formations,
  blocks, the stack, targeting and the inspector work unchanged.
- **Seat strip.** Every other player is one line above the board, clockwise from your left: name,
  where they sit (left / across / right), initiative, life, hand, units, open resources, and one
  status (planning, deploying, locked, attacking, defending, priority, not in this battle, out).
  Click one to bring their board into the top half.
- **Declaring attacks.** The top half becomes your two neighbours' regions side by side, each a drop
  zone showing their units; below, what stays home. Drag a unit up, or click it then click the
  region, or use its ◀ • ▶ arrows. A spell token goes only where a unit goes. "Lock attacks" in the
  prompt bar; the bar names who is still deciding.
- **Shared regions.** Both attackers' columns stand in one line, each labelled with its owner; the
  defender blocks column by column. No counterattack zone in free-for-all.
- **Entry: the ready-up room** (§15). There is no separate mode: every casual room made from the home
  page opens it, and two players become a duel, three or four a free-for-all. Bots are not offered to
  players; the test link (`/?room=new&table=4&bots=3&mode=draft`) still opens a table with them, and
  `?demo=ffa` shows a fixed shared-region position with no server.
- **Undo in hidden steps.** While a hidden step is open (planning, haste, deploy, intents) a player
  may take back their own last move there; the table replays the step without it and the other
  players' moves stand. Once the step closes, nothing is taken back.

Not yet built from the canvas: the region-order strip, the attack-map overlay, the priority ring
widget, parallel rounds (Casual), clocks, teams, the elimination tombstone.

### 14.5b QA ledger (2026-11-29, hardening round)

Every weak spot the QA brief (`27a-multiplayer-qa-brief.md`) listed, and what became of it. Checked
by playing whole games in real browsers (Playwright, one browser context per player, the owner's
flow: home → Create room → `/?room=CODE` → Ready → Start), by the engine fuzzer, and by tests.

**Found and fixed** (each with a test in `server/test/1711-table-hardening.test.ts` unless named):

- **Names.** A player who joined by link had no way to give a name and played as "Player",
  "Player 2". The ready-up room now has a name box; a duel started from it carries the name too.
- **Who a player is.** A reload or a second tab was matched by name, so "Player 2" could never get
  back in, and two people of one name could take each other's seat. The ready-up room now hands
  each browser a private seat key (`algoSeatKey:<code>` in localStorage); the room and the table it
  starts seat that key, then the account, then (no key) the name. A second tab takes the seat over
  and the first is told so.
- **A restart ended every table.** Tables were memory only, and every deploy restarts the server.
  They are saved to `var/tables/<code>.json` (`statepaths.ts tablesDir`) on every push and replayed
  at boot: board, every seat's log, what is still held, the hidden step and its undo. The steward's
  quiet-server check now counts `var/tables` too. Neither the table nor the ready-up sweep was
  ever scheduled; both are.
- **One player could hold the table forever.** Spec §12's disconnect rule is built: away for 90 s,
  the table makes their moves (pass, done, everything home, no blocks); away 90 s more, they are
  conceded and the game goes on. The seat strip says "away".
- **The log came out of order.** The move that closed a hidden step (the last "done") was held from
  the other seats until the *next* step closed, so "End of turn" and the next turn's header turned up
  in the middle of the next turn. The closing move is the barrier and now reaches everyone at once.
- **The second attacker in a shared region could not attack.** Their Attack! stayed disabled (the
  bar counted the first attacker's units as theirs to place), dragging their own units was refused,
  and a click could build a formation for another seat. Every declare check now asks one question,
  "is this seat forming up now?" (`ui/main.ts declaringNow`), and a player only ever declares their
  own formation. Found by playing battles through the buttons, not by injected moves.
- **A formation left over from an earlier battle.** On staging, late in a game that had come down
  to two players, an Attack! carried a unit that was not the attacker's and was refused. The cause
  was not pinned down; the declaration now drops anything the engine would not take from this
  formation before it is sent or added to (`ui/main.ts pruneFormation`).
- **Asked to declare attacks with nothing to send.** A seat with no unit at home is locked for
  (engine `forcedAction`, CR 905.2).
- **Constructed ready-up room had no deck picker.** A guest who joined by link could not bring a
  deck and so could never ready. The picker is in the room.
- **Layout.** In the three-column top half the resources were clipped out of sight; the left
  column's units sat at its right edge; on a phone the seat strip lost every life total. Fixed.
- **End and elimination.** The game-over bar lists every placing; a player who is out is told so
  and that they can watch to the end. The draft banner no longer says "your opponent drafts the
  rest" at a table.

**The owner's second staging playtest** (relayed by the parent session), and what became of it:

- **"The game absolutely CANNOT soft lock."** Three guards, each structural rather than per-bug:
  at a table every action leaves under the player's own seat (`ui/main.ts act`), so a builder
  that read the wrong seat can no longer produce a dead click; whenever the server refuses a move,
  or the table has waited 30 s on a player with moves open, the bar offers **Let the game choose
  this move**, and the server makes a plain legal move for that seat (`table.ts tableAutoMove`,
  the same stand-in an away player gets); and server test 1711 plays 3- and 4-seat tables with
  players ganging up (so regions are shared) and asserts at every step that someone can move and
  that the stand-in always lands. The engine fuzzer already fails on a stuck state or a refused
  legal move. One real engine lock was found on the way: in a shared region the declaration
  demanded a lured unit that the formation rules refuse, so no legal declaration existed; a lured
  unit is no longer owed to the formation.
- **Spell tokens on the shared-region declare** are not lost: the intents reveal moves every sent
  token into the region (`engine.ts revealIntents`); the declaration has nothing left to move.
- **One unit, no choice:** an attacker who brought one unit (or none left) into a shared region is
  formed up automatically (`apply.ts forcedAction`); no units at home skips the attack choice.
- **Doubled top bar:** the seat strip lists only opponents the board is not already showing; an
  opponent on screen carries where they sit, the initiative and their status in their own box.
- **Attacks board:** no ◀ • ▶ buttons. Click or drag a unit, click or drop it on a region; what is
  left at home stays. Your attackers stand at the foot of the region, under what defends it, and
  the defender's spell tokens are shown there too, larger.
- **The battle takes the board:** at a table the In Play that is not being fought in folds to a
  band with a "Show … region" button.
- **Borders:** each opponent is one box in their colour (info line and In Play joined), no left edge.
- **Dragging:** drag-to-attack checked in a real browser; it works. The owner's "lots of features"
  was not specific enough to find more; worth naming the ones that failed.
- The ready-up room redesign belongs to the parent session.

**The owner's third playtest** (Gember and the owner, relayed by the parent session):

- **Priority to a player not in the battle** (engine): after anything resolved, priority restarted
  at the initiative player wherever they were; and once a knockout left two at the table mid-battle,
  the two-player rule handed priority to both living players. A battle that began at a table now
  keeps the table's priority to its end, among the players present (CR 903.6, spec Q3). Engine test
  1701 plays 3/4-seat draft tables and checks every priority window: 1,307 bad states before, none.
- **Empty packs after a knockout** (engine): the knocked-out seat's recycled, empty pack kept
  travelling. Packs now pass among the living, and the cycle counts the living from the last refresh
  (spec Q2; `stateCycle`). 1701 checks no living player is ever handed an empty pack.
- **"Gember can reply" after Gember died** (ui/nextstep.ts): the note named seat `1 − you`. At a
  table it names the other players present in the region; "End Turn" waits only on the living.
- **A server soft lock the gate turned up** (e2e test-table, 2 humans and 2 bots, one run in
  several): a bot ahead of the seat being asked a question made a move that would disturb it; the
  engine's refusal escaped `settle`, so nothing moved the table again and every later move hit the
  same refusal. `settle` now asks the question's seat first and drops a refused automatic move
  for another; it never stops on one.
- **"Let the game decide" removed**, button and server op. The own-seat re-addressing and the
  1711 invariant tests (someone can always move; the away stand-in always lands) stay.
- **Wording:** "Declare intent", "Intent declared", status "declared".
- **Your life while declaring attacks** is in the home panel's header.
- **Shared-region formations** are grouped per attacker, apart, headed in the attacker's colour.
- **Own units missing / drag not working when declaring**: the fold from the last round hid your
  home region in a table battle down to two players, where you attack from home. The fold is only
  for free-for-all battles now. Dragging from the tray into a slot checked in a browser.
- **Mobile:** a tap on the attacks board picks up or puts down (no zoom first: one tap, not three).
  On a phone your own resources had a 0-px column in the info line (a duel too): the phase strip
  leaves the line at phone width and the resources take one tap again.
- **Other boards in a battle:** clicking a player not in the battle now shows their board, with
  "Back to the battle".
- **iPad:** a free-for-all battle spans the board's width and takes most of its height. The battle
  planner still sizes cards for the duel's half-width fight (ui/fit.ts planBattleBoard); not done.
- **Results:** a panel with placings, life, who knocked out whom (engine `outBy`), Rematch (opens a
  ready-up room and asks everyone at the table into it), Look at the board, Home.
- **A finished table counted for nothing** ("no games played"). It is now recorded, for each
  signed-in player, in its own file (`var/table-history.jsonl`, `server/table-history.ts`), read by
  no 1v1 fold. What counts where: the account's home line and profile show free-for-all games
  beside the duel record ("3W–1L · 2 free-for-all"), and the profile's Games tab lists each table
  with your placing, who was there and who knocked you out. 1v1 wins/losses, streaks, ratings,
  the ladder and leaderboard, deck win–loss, trio history and card stats do not count a table.
  There is no replay of a table yet (its save is deleted an hour after the game ends).
- **Not reproduced:** a knocked-out player being booted. Conceding, being knocked out, watching on
  and reloading all kept the player at the table with "You are out · 3rd". Need the exact moment.
- **Not built:** "Propose a fix" at a table. The agreed-fix flow is built on a room's two seats;
  a table needs every living player to agree, which is its own piece of work.

**The next round** (2026-12-01, brief `27b-multiplayer-next-round.md`). Checked with three and four real
browsers through the ready-up room (home → Create room → names, picks, Ready → Start), moves made through
each page's own socket, and with tables of one browser and bots:

- **Battles you are not in are seen.** A battle move the table makes by itself (a bot, a stand-in, the
  fast defaults' passes) is a frame for every person at the table (`server/table.ts noteFrame`), sent
  with the next push as the duel's hidden-step playback (`ui/main.ts playbackSteps`, step `battle`): a
  board per move, each region's battle opening with its §16 moment, no stop to confirm, Skip as ever.
  A player's own move alone is just the update. A battle is never a hidden step, so a frame is the
  seat's plain view. Server test 1712. Live, three browsers: every browser saw the moment and the
  playback for every region battle of the game, its own and the others'.
- **Propose a fix at a table** (`server/table-fix.ts`): every other living person must agree (a bot
  has no say, so a table of one person and bots takes no fixes; a player who is out has no say). An
  edit lands as an `amend` action, whose seat checks now take any seat at a table. A rewind cuts the
  log and deals and replays the table; it is offered only at a board everyone saw (outside a hidden
  step, or a hidden step's first board), labelled with that move's public line. A move made while a
  fix waits drops it. A fix reaches every seat at once, inside a hidden step too (it was first held
  back from the others like a private move), and no one player's take-back reaches past it. Live,
  three browsers: menu → dialog → "Ask everyone else to agree"; the bars read "Waiting for Bo, Cy",
  then "You agreed … Waiting for Cy"; the second yes landed it, one log line. Server test 1713.
- **Table replays.** A finished table keeps its file (`var/table-replays/<code>.json`,
  `table.ts keepReplay`); `/api/replay/<code>` serves it to its players and an admin, `unverified`
  (a table records no fingerprints), and the browser viewer deals it with `createTable`. "Watch it
  again" on the results (signed in), "watch" on the profile's table rows. Server test 1714.
- **A concede froze the game** (engine): a player who left was marked done in every step taken at
  once, but the step was never closed, so when they were the last one it waited on (two players done
  planning, the third concedes) nobody had a legal move. `E.closeStepsLeft` closes it as their own
  "done" would have: resource step, haste, deployment, intents. Engine test 1702.
- **The fuzzer at 3 and 4 seats** (400 games, shared and draft) found one engine crash: a resolution
  that stops for a question is replayed from its boundary with what it made renumbered one higher, so
  an answer naming one of those (Tides of the Cosmos playing The World Shepherd as a Virus onto the
  Umbral Decay it had just put on the stack) named nothing. The answer keeps its place in the list,
  and the replay takes that place when the id is gone (`engine.ts replayedAnswer`). Not a table bug;
  four seats made it likely. Engine test 1703.
- **Tablets.** A table battle's open In Play stands at the band the planner gives its units (a thin
  one when empty) and the fight takes the rest (`--lmpband`); a seat not in the battle being fought
  tucks its hand dock under 900 px (nothing in it can be played there); the counterattack tray stands
  beside the columns when that makes the cards larger. Measured in live table battles on touch
  browsers at Safari's real heights: 1024×690 43 px (it was 40 and cut off), 1180×740 61 px (44),
  1366×950 100 px (79–91); portrait 66–100 px; nothing clipped at any size. Outside a battle the split
  top half wraps each opponent's line on a tablet so their resources stay in view (they were cut to
  "5 m").
- **Small things:** the battle bar said "invaded by Cy then Cy" (it means "then Cy's region"); the
  moment's arrow could pass under the table disc; avatars of players sharing an initial (every
  "Bot …") were all "B"; a player knocked out while intents were open was told "Intent declared", and
  one knocked out mid-battle "Waiting for Cy…" — both now "You are out".
- **The hunt, whole games in real browsers through the ready-up room:** four players Competitive draft
  and three Casual draft to the end, and Rematch offered to every seat; three Casual with the moment
  checked at every region battle; three- and four-seat tables with bots at the six tablet sizes.
  Every WebSocket message each seat received, frames included, scanned for other seats' hands, any
  deck, undeclared intents, pending formations and the seed: nothing. No page errors. Not re-run this
  round: constructed through the room, each element method live (server test 1720 covers them), a
  real iPad.
- **"Booted" after a knockout, still not reproduced.** Tried, three people through the ready-up room
  and one with bots: conceded in planning, in deployment, with intents open and mid-battle; the host
  knocked out mid-battle; a reload after; the same seat at phone size; offline with the socket closed
  for 100 s (past the 90 s grace) while the others played on, then back; to the end of the game. Every
  time the player kept their seat and watched to the results. The concede freeze above is the closest
  thing found: the game stopping dead for everyone could read as being thrown out. Not tried: a
  knockout by combat damage itself (a concede mid-battle stood in for it), a signed-in player, a real
  iPad.

**Shown to be fine** (how):

- **Redaction.** Every WebSocket frame each seat received, in 3- and 4-player Casual games, checked
  for other seats' hands, dormant resources, packs, deck order, seed, locked intents, pending
  formations, other seats' stack items outside battle, and other seats' moves showing inside a
  hidden step: nothing. (Competitive is one-player-at-a-time in the open, by design.)
- **Region lock and "opponent" text.** Player targets are the seats present in the region
  (`engine.ts pushPlayerTargets`), so "target opponent" with two opponents present offers both,
  and none outside the region. "Each opponent" handlers are region-scoped. Not new code.
- **Undo** is a replay of the step's moves from its snapshot (1710), and survives a restart (1711).
- **Reload** in the ready-up room, mid-draft, and after a server restart: every player back in their
  own seat with their own board.
- **The 2-player handoff** still deals the ordinary duel, both players in the right seats.
- **A fifth joiner** is told the room is full; a joiner after the start is told it began without them.
- **Whole games**: 3 players draft Casual, 3 constructed Casual, 4 draft Casual, 3 draft
  Competitive, and 3 and 4 draft Casual with every battle move made through the board's own
  buttons and the players ganging up so two attackers share a region, each to a winner with attacks into shared regions and eliminations. Fuzzer: 160
  games at 3 and 4 seats (shared and draft), every one to game over, no refused move.

**Still not built:** spectating a table; teams; parallel rounds; clocks; editing custom rules
inside the room; the region-order strip, attack map, priority ring and elimination tombstone. (Rematch,
the record of finished tables and their replays are built.)

### 14.6 Order of work

Each step lands green on `npm --prefix client run check`, 1v1 unchanged.

1. **Answers to §13** and this doc settled. *(now)*
2. **Seat-count generalisation, no behaviour change**: `table.ts`, N-seat `createGame`, `seatsHere`
   in ring order, `other()` asserting. All 1v1 tests stay green.
3. **Elimination, ring, initiative, win/draw** for N seats; Competitive one-at-a-time over the ring;
   N-player draft. A 3-seat game can be played to the end with nobody ever attacking.
4. **FFA battle**: intents, region queue (sequential), multi-attacker regions, priority ring, FFA
   down to two. Fuzzer clean at 3 and 4 seats (BL-07's bar).
5. **Server**: N-seat rooms, redaction, tables lobby, server-side bots.
6. **UI**: seat panels, battle region view, intents, order strip. Then playable on staging.
7. **Teams 2v2**: sides, team priority, phase 1 / phase 2 across regions, teammate visibility.
8. **Pacing (BL-08)**: instrument a 4-seat game first, then parallel rounds for Casual and clocks.
9. **CR**: rewrite `formats.general.digital-scope`, record the owner's answers in the records they
   settle (`sources.owner`), the §12 conventions as Annex D records, and tests for the U22 records
   that are no longer untestable.

Steps 2 and 3 are most of the engine risk and touch the most files; 4 and 6 are most of the new
code. Every step after 2 can be shown on staging as it lands.

## 15. The ready-up room

Owner, 2026-11-29: the room "feels totally unloved … it should be more thought out and better designed so
that it's easy to invite people, to choose colors or decks or change things. The host also needs to have
more control … The host should really choose the room settings, then the joinee just goes along with it."
The design went through a canvas the owner approved the same day (the Artifact "Ready-up room").

- **Who decides.** The host (the room's creator) owns the settings: Format (Draft | Constructed), Rules
  (Casual | Competitive), Clock (duels only: tables have no clock yet), Elements (draft), Best of
  (constructed duels), and the home page's custom rules, shown and not editable here. A guest sees what was
  chosen as chips, and so does the host: the home's Play card has already set the room, so the host's
  Change opens the full settings over the table, as a tweak, and the side column fits the window with
  no scrolling (owner, report #459). Any change by the host unreadies everyone, so nobody starts on settings they did not
  see. The host's Start is their ready; the others press Ready, which locks their choice until they press
  it again.
- **The elements.** Three for two or three players, four for four (§10), unless custom rules say
  otherwise. The host picks the method, each player makes their own part of it, and the elements are
  settled once, at Start (`server/elements.ts`):
  - **One each**: everyone names one, blind; a repeat counts once; the rest are drawn.
  - **Ranked vote**: everyone names a top three, scored 3, 2, 1; the other four share last place; the
    highest totals are in, ties drawn (owner: "you pick your top 3, then the rest are equally weighted
    below").
  - **Host picks**: the host taps them, and they are shown face up on the table at once.
  - **Random**, and **Something new**: the elements this table played least in its last 30 draft games
    (owner: "just make a basic calculation … to give some variety to people or groups who often play
    together").
- **The table.** You sit at the bottom, the next seat clockwise on your left, as on the board; each
  player is ringed in their seat's colour. While there is room an open seat is drawn, and it is the
  invite: friends with their status and an Invite button (signed in), the code and Copy link. Alone, the
  table's centre is the code. The host can Make host, Remove (that player cannot come back), Shuffle seats,
  and drag one player onto another to swap them. If the host leaves, the next player clockwise stands in
  until they return.
- **Duels only:** a Best of 3 or Competitive constructed match (it needs everyone signed in) and custom
  rules seat two; the open seat closes.
- **Beta.** Once a third player is in the room, a banner over the table says multiplayer is in beta, bugs are
  likely, and asks for reports with the 📝 button (owner, 2026-12-02, launching it). A duel's room has none.
- **Start.** Two players: each player's own join is replayed into an ordinary two-player room carrying the
  room's settings and settled elements, dealt at once (`rooms.ts settleReservation`), so the duel is the
  one it always was, a match included. Three or four: a table.

## 16. Who is fighting, and whose cards are whose

Owner, 2026-11-30, after a playtest: "it's very hard to track who's combat it is, who's units are who's and
what's going on." The design canvas "Battle clarity" offered three frames; the owner picked the owner
marking (C, "but only have it show the name when hovered") and asked for the rest "as it is, but keep it
simple" to judge on staging. Everything keys to each player's seat colour, `--rgn0..3`
(`ui/battleclarity.ts`, `styles/board/51-battle-clarity.css`):

- **Whose card.** At a table every unit and stack item glows in its controller's colour. Hovered, its zoom
  wears the same glow and a tab with the controller's name. A duel is unchanged.
- **The battle bar** over the board: whose region is being fought in, who invades it, which regions come
  next this turn, and every player's life (yours ringed; players not in this battle dimmed).
- **The moment between battles**: when a battle moves to a new region, about two seconds of the table from
  above, the defender lit, an arrow from each invader, and one line ("Cy's region · Bo and you invade").
  A click ends it. Every region battle reaches every screen now, the ones a player is not in as a
  playback (§14.5b, the next round), so the moment fires for each; the playback holds on a new region
  long enough for it. Checked live with three browsers.
- **Who is who**: an avatar is a player's initial, or, where two share one, the initials of their words
  or their first two letters ("BA", "BB" for Bot Ash and Bot Brine).


## 17. A room's format: where the decks come from (owner's request 2026-12-02)

The home page's Draft and Constructed tabs each gain a **Format** row, one more row over the ones they had:
Draft is **Live Draft** (the default, the game's own draft) | Winston | Winchester | Housman | Grid; Constructed
is **Prebuilt** (the deck you bring) | **Sealed Deck**. Create room makes the same ready-up room as ever
(§15): people join by code or invite, the host sets the room there, and the format is one of its settings
(`RoomSettings.format`, `mode` following it). Cube draft (Alternate modes, docs/25) stays the only
tournament; every room here is one game, a duel or a 3–4 player free-for-all.

A **pool format** (Sealed and the four turn drafts) makes the decks in the room after the host's Start:

1. The elements are settled as §15 says, and the cube is those elements' deck cards, one copy each. How many
   elements is the host's **Colors** setting (2–5, default 3, as a live draft). When one copy is too few for
   the format's numbers, the cube holds two of each (the copy cap); when even that is too few, Start says so.
2. `drafting` (turn drafts): the format's state machine (`server/cube-turns.ts`, rules from Lucky Paper;
   Winston the classic three face-down piles) runs in the room. Each player's screen is the cube draft's
   pick screen with the format's layout in the pack's place (`ui/pages/turndraft.ts`). A turn has a clock
   (Off / 30 s / 1 m / 2 m); when it runs out, or for a player who has left, the move is made with the bots'
   score. Every pick is private: no player is shown another's picks. Winston and Winchester take whole piles,
   so a pool can end short of a deck; the cube's undealt cards (at random) make it up to 30. Sealed skips
   this: each player is dealt their own pool (45 / 60 / 75 / 90).
3. `building`: each player builds from their pool in the cube builder (Suggest, Submit deck) against the
   build clock (5 / 10 / 15 / 20 m). A deck is ≥ 30 from the pool, the copy cap; no sideboard (one game).
   A refused deck is said in the builder.
   When the clock runs out, a player's deck not in is their suggested one.
4. Every deck in: the room deals the game as a constructed game with those decks — two players replayed into
   a room, three or four at a table — exactly as a Prebuilt room's Start does.

Nobody new sits down once a pool format starts (a reload takes its seat back). Back on the pick screen or
the builder ("Room") shows the room page with where it stands and the way back.

| format | players | the host's numbers |
|---|---|---|
| Grid | 2–3 | grids (18) |
| Winston | 2 | cards each (45) |
| Winchester | 2–4 | cards each (45), piles (4) |
| Housman | 2–4 | rounds (9), exchanges (3) |
| Sealed | 2–4 | pool size (60) |

Wire: the creating join carries `format`; `{t:'table', op:'act', action}` (a turn), `op:'build', main`,
`op:'suggest'` → `{t:'roomsuggest', main}`. The room view adds `stage`, `turn`, `pool`, `built`, `buildUntil`.
Tests: server 1740, UI 1741.
