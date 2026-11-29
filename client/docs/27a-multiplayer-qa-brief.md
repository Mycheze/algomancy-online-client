# Multiplayer (3+ players): QA and hardening brief

This is the opening prompt for a fresh session. Paste everything below the line into a new
session (or after `/clear`), on branch `claude/stoic-lovelace-2708qn`.

The owner's verdict on the first staging build: "There seem to be a lot of foundational things
wrong." Your job is to find them before the owner does. Do not resubmit until a three- and a
four-player game can each be played start to finish, by people clicking in real browsers, with
nothing confusing, stuck, leaked or wrong.

---

You are picking up the 3+ player free-for-all feature of the Algomancy online client. It is
built and on staging, but the owner says a lot of foundational things are wrong. Your job is
deep QA and hardening, not new features. Find every issue, fix it at the root, prove each fix
with a test, and only then resubmit it to the owner.

**Owner's notes from staging (filled in by the owner, may be empty):**

> _(paste what you saw here)_

## Ground rules

- Work on `claude/stoic-lovelace-2708qn`. Never push to master. Show work with
  `git push -f origin HEAD:staging` (standing permission). It is live at
  https://staging.algomancy.online within about a minute.
- Read `CLAUDE.md` first, all of it. It covers the gates, the comment style, the update line,
  the CR citations and the generated files you must not hand-edit.
- `npm --prefix client run check` is the gate (~7 min). Run it in the background with a
  redirect, and never run two at once. Green before every push to staging.
- 1v1 must not change: `createGame` stays byte-identical (the 800 drift guard). 3+ seats go
  through `createTable`.
- Owner decisions are settled. Do not reopen them; they are in `client/docs/27-multiplayer.md`
  §13 and below:
  - Casual: planning, haste and deploy are simultaneous. Competitive: the printed order, with
    parallel rounds off.
  - Initiative passes to the next team clockwise. If the initiative player is eliminated, it
    goes to the next player in initiative order while 2+ teams remain.
  - An eliminated player's pack is recycled.
  - Teammates see each other's hand face up, clickable like the bin or cache.
  - Multiplayer defaults to auto-pass on and bluff haste off; holding Ctrl (full control)
    overrides both. A seat that cannot act is never given priority; the server passes for it.
  - **Everything is region-locked**, not just Temporal Rift.
  - Attacks are declared by dragging units into the opponents' expanded regions. Players who
    do not matter right now collapse to a small clickable info panel.
  - No bots facing players. They stay in the backend for tests only.
  - No separate mode: a room made from the home page opens a ready-up room. Two players start
    the normal 1v1; three or four start a free-for-all.
  - Undo works in the simultaneous steps.
  - Outside a battle, the top of the screen is split so each opponent's board shows at once.

## Read first

1. `client/docs/27-multiplayer.md`: the spec. §13 holds the decisions, §14.5 the UI design and
   §14.5a what was actually built and what was not.
2. `git log --oneline master..HEAD` and the commit messages: what each round did and why.
3. The code:
   - **Engine:** `client/engine/src/engine.ts` (seat ring helpers `ring` / `living` / `ffa` /
     `leftOf`; `startIntents`, `declareIntents`, `revealIntents`, `nextRegionBattle`,
     `knockOut`, `vacate`, `endMulti`, `placeFinal`; the multi-attacker battle helpers
     `attackingSeats` / `colAttacker` / `sameLane`). Also `client/engine/src/apply.ts`
     (`createTable`, `legalIntentActions`, `formationPool`) and `client/engine/src/types.ts`.
   - **Server:** `client/server/table.ts` (Table: join / reclaim, `tableAction`, `land`,
     `tableUndo` by replay, `settle` / `autoMove`, the hidden-segment snapshot in `deliver`),
     `client/server/pregame.ts` (the ready-up room), the pregame and table routing in
     `client/server/main.ts` (`tableMessage`, `startPregame`, `madeAtHome`), and
     `client/server/view.ts` (`viewFor` redaction).
   - **UI:** `client/ui/table.ts` (seat strip, focus, intents board and drag, lobby, pregame),
     the `tableGame` / `foe()` / `lboardHtml(... splitTop)` paths in `client/ui/main.ts`,
     `client/ui/battle.ts`, and `client/ui/styles/board/50-multiplayer.css`.
   - **Tests:** `client/engine/test/1700-multiplayer-ffa.test.ts`,
     `client/server/test/1710-table-undo.test.ts`, `client/server/e2e/test-table.ts`, and
     `client/engine/test/fuzz.ts` (it takes a `seats` parameter).

## Known weak spots (where the last session would look first)

These are honest suspicions, not a complete list. Confirm or kill each one.

- **Tables are not persisted.** A server restart, which the steward does on deploy, may drop
  every live table. 1v1 rooms survive a restart; check what tables do and fix it to match.
- **Region lock in free-for-all.** Do targeting, "each opponent", "all units", auras and
  triggers stay inside their region with three attackers' columns in one region? Read the
  rules records on region locking and test real cards, not just the plumbing.
- **Card text that says "opponent" / "your opponent"** with two or three opponents: who is
  chosen, and is that a legal, deterministic, visible choice?
- **Redaction.** With 3 to 4 seats, can any client see another seat's hand, locked intents,
  pending columns, deck order, or the snapshot taken during a hidden step? Diff the raw
  WebSocket frames per seat, not just what the UI renders.
- **Undo by replay.** Is it deterministic (RNG, draws, triggers)? Does it rebuild logs and held
  messages correctly, and does it misbehave with three players undoing at once?
- **The ready-up room:** the host leaving, refreshing or disconnecting; a fifth joiner; joining
  after start; a constructed room's deck pick; two tabs in one browser; logged in versus logged
  out; a spectator link; the 2-player handoff (it re-emits the joins into a normal Room, which
  is a hack worth checking hard).
- **Reconnect mid-game:** a reload during planning, during intents, mid-battle with priority
  and while eliminated.
- **The battle UI:** two or three attackers in one region; blocking column by column;
  formations; the stack and priority ring with 3+ seats; the inspector and targeting on a
  split top half; which board is shown when, and whether it jumps around.
- **Elimination and the end:** deck-out, life to zero, a simultaneous double knockout, FFA
  down to two switching to the 1v1 flow, placings, the result screen, rematch, the stats and
  ladder folds (should 3+ games be excluded?), replays and the replay viewer.
- **Competitive mode** at 3 and 4: the sequential order, initiative passing, elimination of
  the initiative player.
- **Auto-pass / fast defaults:** is anyone ever waiting on a seat that has nothing to do? Is
  the Ctrl override visible and working?
- **Layout:** 4 players at 1440×900, 1280×720 and a phone width; long names; a seat strip
  showing three opponents; the split top with three columns.
- **Draft at 3 to 4:** pack passing direction, pack sizes ("leave exactly 10"), the recycled
  pack of an eliminated player.

## How to QA

1. **Run it locally** on a throwaway state directory so nothing touches `var/`: set
   `ALGO_VAR_DIR` (and the other `ALGO_*_FILE` / `_DIR` variables `client/server/main.ts`
   reads) to a scratch directory, `PORT=5077`, then `node main.ts` from `client/server`, in
   the background with output to a log file. A piped stdout that nobody reads fills up and
   hangs the server.
2. **Drive real browsers with Playwright** (preinstalled; `require('playwright')`). One
   browser context per player (contexts do not share localStorage, so they are separate
   people). The flow the owner uses: home → Create room → the others open `/?room=CODE` →
   everyone clicks Ready (`[data-btn="tready"]`) → the host clicks Start
   (`[data-btn="tstart"]`). Lock intents with `[data-btn="tlock"]`. Screenshot every player
   at every phase and LOOK at the screenshots. Record every WebSocket frame tagged
   `"t":"error"` and every `pageerror`.
3. **Play whole games, not rounds:** at 3 and at 4 seats, Casual and Competitive, draft and
   constructed, to a winner, at least once with real attacks into shared regions and at least
   once with an elimination mid-game. A driver that only clicks the first button proves
   nothing past turn one; make choices that cause battles.
4. **Fuzz the engine** at 3 and 4 seats over many seeds (`fuzz.ts` with `seats`) and the server
   with bots (`/?room=new&table=4&bots=3&mode=draft` is the test link).
5. **Read your own frames as an attacker would:** for each seat, dump what it received and
   check it for anything it should not know.
6. **Each bug:** reproduce it in a failing test first (engine, server unit or e2e), fix it at
   the root, and keep the test. Prefer one deep fix over three patches.
7. **Keep a running ledger** of what you checked and what you found in
   `client/docs/27-multiplayer.md` §14.5a (what is built, what is not), so the next reader
   knows the true state.

## Done means

- Every weak spot above is either fixed with a test or shown to be fine (say how).
- A real-browser 3-player and 4-player game played to the end on staging, with screenshots.
- The full check is green, the branch is pushed, staging is updated, and `client/ui/updates.ts`
  has a player-facing line if players will notice the change.
- A short report for the owner: what was wrong, what was fixed, what is still not built, and
  exactly what to try on staging (with how many browsers, logged in or not).
