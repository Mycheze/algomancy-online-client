# Multiplayer (3+ players): the next round

The opening brief for a fresh session (after `/clear`, or a new session on branch
`claude/stoic-lovelace-2708qn`). The owner: "work on all the still open items, and strengthen and
improve the multiplayer even more with another bug hunt." Send this session: **"Read
`client/docs/27b-multiplayer-next-round.md` and do what it says."**

You are the only session working on this now. The earlier QA session is archived, and everything it
did is on the branch.

---

## Where things stand (2026-12-01)

The branch and https://staging.algomancy.online are at `0f07e074` or later (`git log` is the truth). The
full check was green there. The owner and their friend Gember have played three- and four-player games on
staging. "It's working", with three rounds of playtest feedback since, each fixed.

Built and live on staging:

- **Three to four player free-for-all** (spec `client/docs/27-multiplayer.md`; §13 holds the owner's
  settled answers). Casual is simultaneous planning, haste and deploy; Competitive is the printed order.
  Everything is region-locked. Auto-pass is on and bluff haste is off by default; holding Ctrl overrides
  both. A seat that can't act never gets priority.
- **The ready-up room** (§15; `ui/pages/room.ts`, `ui/room.ts`, `server/pregame.ts`,
  `server/elements.ts`). Every casual room made from the home page opens it. Two players become a duel,
  three or four a table. The host owns the settings. There are five element methods, friend invites from
  the open seat, and a seat key so a reload reclaims your seat.
- **Battle clarity** (§16; `ui/battleclarity.ts`, `styles/board/51-battle-clarity.css`). Units and stack
  items glow in their controller's seat colour, and the zoom carries a name tab. A battle bar shows the
  defender, the invaders, the queue and every player's life. A two-second moment plays between region
  battles. The owner picked the glow from the design canvas and said: "I didn't really understand it… I
  need to see what's going on and see a real example in staging… keep it simple". **Expect feedback on
  this; it may change.**
- **The hardening rounds** (§14.5b is the QA ledger):
  - soft-lock invariants (server test 1711);
  - priority only to players in the battle (engine test 1701);
  - packs pass among the living after a knockout;
  - the results panel with Rematch;
  - tables saved across restarts;
  - leavers handled after 90 s plus 90 s;
  - finished tables recorded per signed-in player (`server/table-history.ts`, kept out of every 1v1 stat).

## The open items: do all of them

1. **Battles you're not in happen unseen.** When your seat has nothing to do, the server's settle loop
   resolves other players' region battles in one go, and your screen jumps to the result. The owner wants
   to follow what's going on. Build a way to see them: reuse the 1v1 hidden-step playback (`ui/main.ts`
   "THE PLAYBACK", `server/view.ts` `playbackFrames`) or pace the pushes per region, whichever is the
   honest fit. The §16 moment must then fire for every region battle, not only yours. Verify it live with
   three real browsers, not bots: bots fight server-side and never reach a screen.
2. **Propose a fix at tables** (owner: "We need to have 'Propose a fix' also work in this game mode").
   The agreed-fix flow is built on a room's two seats. Generalise the agreement to every living player at
   the table. Read how the duel does it first (search `proposal` and `fix` in `server/rooms.ts`,
   `server/main.ts` and the UI).
3. **Cards too small on iPad** (owner: "Cards, especially on iPad, are getting really small and cut off,
   despite there being plenty of space"). FFA battles now span the board, but `ui/fit.ts`
   `planBattleBoard` still sizes for the duel's half-width fight. Fix the sizing for tables at 1024×768,
   1180×820 and 1366×1024, in both orientations, and the split top half outside battles too.
   Screenshot-check each.
4. **"A player that gets knocked out should be able to view the game and shouldn't be booted."** The QA
   session couldn't reproduce it (concede, knockout, watching on and reloading all kept the player). Try
   harder: knocked out mid-battle, during a hidden step, by deck-out, as host, signed out, on a phone,
   followed by a reload, with the tab backgrounded past the 90 s grace. If you still can't reproduce it,
   say exactly what you tried.
5. **Table replays.** Tables save no replay (their save file is deleted an hour after the end), so a
   finished free-for-all can't be watched again. Build it the way duel replays work, or say why not.
6. **The between-battles moment and the battle bar, verified live.** They are only checked on the demo
   board and in rendered HTML. Check them in a real three-browser game once item 1 makes every battle
   visible, and fix what reads badly.
7. **Not built from the spec**, as one honest list. Build what is small and clearly right; leave the rest
   in the final report for the owner to choose:
   - clocks at tables (the room hides Clock at 3+ players);
   - Casual parallel rounds (§7.3);
   - editing custom rules inside the room;
   - teams (§8).

## Then the bug hunt

Play whole games to the end in real browsers on staging, through the ready-up room, never only with
bots. Cover:

- **Every shape:** 3 and 4 players, Casual and Competitive, draft and constructed.
- **Every element method.**
- **Rematch.**
- **Elimination:** a knockout mid-game, two at once, and a free-for-all that comes down to two players.
- **Gangs:** players ganging up so regions are shared, with counterattacks.
- **Cards:** spells and abilities targeting units in other regions (everything is region-locked: does
  the UI ever offer an illegal target?).
- **Leaving:** reloads and leavers.
- **Devices:** iPad and phone sizes, touch and mouse.

For every seat:

- **Hidden information:** diff the raw WebSocket frames for anything it shouldn't know (hands,
  locked intents, pending formations, deck order).
- **The waiting text:** check that "waiting on" names the right players at every step.

Also run the engine fuzzer at 3 and 4 seats over many seeds (`client/engine/test/fuzz.ts`, its `seats`
parameter) and keep test 1711's soft-lock invariants green.

Owner feedback from the playtests that should stay fixed (a regression is a bug):

- **Wording and buttons:** "Declare intent" (never "lock"); no "Let the game decide" button;
  no "your opponent" wording at a table.
- **Attack declaring:**
  - drag and drop works;
  - one tap picks a unit up on touch;
  - your own life shows;
  - each player's formation is grouped apart, with a gap.
- **Priority:** only players in the battle get it.
- **After a knockout:** no empty packs, and no "X can reply" for a dead player.
- **Layout:** no doubled top bar; no left-edge accent borders (full borders only).
- **The single unit:** it forms up by itself; with no units, the attack choice is skipped.

## Rules for this work

- **`CLAUDE.md` first, all of it:** the gate, comments, CR citations, generated files and update lines.
- **Each bug:** a failing test first, then a root-cause fix.
- **Before a push:** `npm --prefix client run check` green, in the background with a redirect, never
  two at once.
- **Pushing:** the branch first, then `git push -f origin HEAD:staging` from that commit (standing
  permission). Never push to master and never open a PR.
- **The two-player game must not change:** `createGame` is byte-identical (800 drift guard).
- **Settled decisions stay settled:** the owner's decisions in the spec and in this brief are not
  reopened. A real design choice that is new goes to the owner, with a recommendation.
- **Visible changes** get a line in `client/ui/updates.ts`, written for a player.
- **The spec:** keep §14.5b (the ledger) and §16 current with what was checked and built.
- **When done, report to the owner:**
  - what was wrong and what was fixed;
  - what is still not built, and why;
  - exactly what to try on staging (how many browsers, signed in or not).
