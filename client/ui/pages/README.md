# `client/ui/pages/` — the non-game pages

Where the client's pages live under the page contract (`client/docs/23-design-system.md` § Target structure,
Phase 4). Started 2026-11-03 by moving the home screen, the waiting rooms, the deck picker and the connecting screen
out of `main.ts`; the same day's wave 2 brought the front door, the account pages, the card pages, the league, the
weekly challenge and Learn to Play here, and BL-65 (2026-11-04) the deck screens (the Decks page, the builder).
**Still outside:** the rules review, How to play / the help layer, the lesson window, the public CR sheet, and the replay bar —
the table below says where each one is and how hard it is.

**The usual shape.** A page's old module (`client/ui/<name>.ts`) keeps its STATE, its fetches, its clicks and any
in-place patches, and gains one snapshot export (`queueSnapshot()`, `panelSnapshot()`, `state()` …) the page's view
reads. The drawing lives here. Other modules import the old module, not the page, so nothing outside had to change.
A page module imports from its controller with `import type` only, so the runtime graph stays controller → page.

## The page contract

A page module `pages/<page>.ts` exports three things:

| | what | rules |
|---|---|---|
| `<page>View(state?)` | gathers everything the page shows into a plain object | the ONLY place that reads module state, `localStorage`, the account, other modules. Markup another module draws (the account bar, the league banner…) comes in as a string **slot**, gathered here in the order the page used to call it — some of those fetch while drawing |
| `<page>Html(view)` | draws the view | **pure**: no `document`, `window`, `localStorage`, `location`, `fetch`, timers, no other module's namespace (`acct.`, `dk.` …), none of its own `let` state. Test 962 reads every exported `…Html` under `pages/` and fails on any of them |
| `paint<Page>(app, …, rerender)` | `app.innerHTML = <page>Html(<page>View(…))`, then the wiring (listeners, polls, caret carry) | the only part that touches the DOM |

And the rules that keep a conversion invisible:

- **`data-btn` names never change** (nor `data-help`, `data-learn`, `data-report`, `data-inbox`, `data-legal`, …). The click
  handlers, the tutorial and ~150 ui-driver tests find buttons by them.
- **Class names that tests read from markup never change** unless the test changes in the same commit, with the reason.
- **A move is not a rewrite.** Copy the template byte for byte; replace only the expressions. Prove it twice: the
  markup through `test/ui-driver.ts` before and after (byte-identical), and `ui-shots` (0 differences).
- **No import from `main.ts`** — importing it boots the client. State that main.ts and a page both need goes in a small
  shared module (`pages/caret.ts` is the example) or is passed in.
- **Import order is boot order.** `main.ts` imports `pages/*` LAST, and a page imports only modules main.ts already
  imported above it, so nothing is evaluated earlier than it was.
- A page gets a DOM-free test of its `…Html` (960–962 are the pattern: made-up views, `<!--SLOT:x-->` markers for the
  slots, and the `data-btn` names asserted) and a Storybook story (`client/storybook/stories/pages/<page>.stories.ts`,
  `_page.ts` holds the frame and stand-in slots). Test 992 fails on a `pages/*.ts` that exports an `…Html` and has
  neither.
- **Draw with the components** (`../components/README.md`): a page never writes a `ui-` class by hand (test 995), and
  never a colour literal (test 993) — a colour is a token in `styles/tokens.css`, read through `var(--…)`. A page that
  needs something a component cannot do yet asks for a variant (add it there, with a story and a test) rather than
  copying the component's markup.

## Drawing a page in the app frame (2026-11-04)

Every page after the home is redesigned the same way (client/docs/24-redesign/: one window, no page scroll,
everything a button). The first three were the card browser, the metagame (+ card stats, a shared deck) and
matchmaking; the rest follow the same recipe:

1. The page's `…View` adds `chrome: frameChromeView()`; its `…Html` returns `frameHtml({ page, title, back, chrome,
   mainHtml, … })` from `frame.ts`. `page` is the page's old root class (report.ts names the page by it); `back` keeps
   the page's own close button's `data-btn`. Its `paint…` calls `paintFrame(app, html)` instead of `app.innerHTML =`.
2. The old page-box rule on that class (a `max-width`, `margin: 0 auto`, a padding) must not reach the shell root: drop it,
   or scope it `:not(.apppage)` if another page still borrows the class (`.metapage` is the challenge page's too).
3. No page scroll. Either the page is short and the shell's main region holds it, or it passes `fill: true` and lays out
   its own regions: a `.framebar` of filters fixed at the top, then a region with `flex: 1; min-height: 0` that scrolls.
   Every region that scrolls carries `data-scroll="<key>"` — the key names what is scrolled (give another tab another key).
   A list is ONE surface (`.framelist`), its rows flat inside it with hairlines — not a box per row.
4. A choice of a few is `segmented()`, a form row is `settingRow()`, a pinned card goes in `<div class="cbside" data-scroll=…>`
   (the frame's side panel; a drawer under 1100px). Tabs between sibling views go in the toolbar's centre (`centerHtml`).
5. Add the page to `FRAME_PAGES` in `client/server/e2e/ui-shots-states.mjs`: ui-shots then fails any of its states that
   scrolls at desktop or tablet (1012, 1041).

## What is here now

| file | exports | what (and the module that keeps the state) |
|---|---|---|
| `frame.ts` | `frameHtml`, `paintFrame`, `frameChromeView`, `setChromeSource`, `toolsHtml`, `TOOL_NAMES`, `PAGE_TOOLS`, `CLIENT_INFO`, `scrollsIn`/`restoreScrolls` | **the app frame** every page after the home is drawn in (2026-11-04): the contained app shell with one toolbar — Home/Back + title · the page's tabs · its tools \| Rules Alerts Report — and a slim bottom bar with the client's notice (267). Its root carries `apppage`, which hides the floating pill, bell and footer (1020). The five toolbar tools are defined here once; the home draws them too. `paintFrame` puts every `[data-scroll]` region back where it was after a repaint. The chrome (signed in? unread?) comes from the source main.ts sets at boot, so the module imports no state. Pages in it: cards, meta (+ card stats), queue, signin, profile, admin, league, challenge, waiting, lobby, match, connecting, decks, the builder (`bleed`: its main region edge to edge); the rules reader (ui/rules.ts) and the sheets (learn, legal) borrow its look |
| `home.ts` | `homeView`, `homeHtml`, `paintHome`, `saveHomeName`; the home's own state `homeMode`/`setHomeMode`, `homeFormat`/`setHomeFormat`, `openSheet`/`openHomeSheet`/`closeHomeSheet` | the home screen (client/docs/24-redesign/, 2026-11-03): the app shell, a toolbar, the Play card (Draft \| Constructed), League · Challenge · Matchmaking beside it, a bottom bar, and the sheets (Join a room, Custom rules, Import, Single Card Duel, the client info, Updates). `main.ts renderHome()` is still the **router** (which page owns `#app`) and calls `paintHome` when none does |
| `waiting.ts` | `constructedWaitingView/Html`, `singleWaitingView/Html`, `paintWaiting` | the waiting rooms, **in the app frame** (2026-11-04, via `lobby.ts` roomFrameHtml): constructed + constructed league, Single Card Duel; dispatches the draft trio lobby and the Competitive match room |
| `deckpicker.ts` | `deckPickerView`, `deckPickerHtml`, `deckPicker`, `wireDeckPicker`, `importDeck` | the constructed deck picker (home, waiting room, queue) with its state |
| `clockpick.ts` | `clockPickView`, `clockPickHtml`, `chosenClockMs`, `CLOCK_*` | BL-26's clock banks and picker. Engine test 279 locks `CLOCK_DEFAULT_BY_MODE` to the server's copy by reading this file |
| `connecting.ts` | `connectingHtml`, `kickedHtml` | "Connecting to the server…" and a refused join, **in the app frame** like the rooms it leads to (root keeps `joinscreen`: report.ts names it "join"), and the **kicked** notice a tab is left with when another connection takes its seat (`kickedHtml`, still the old join-screen card) |
| `caret.ts` | `caretIn`, `restoreCaret` | the caret carry, shared with the board's `snapshotViewport` (not a page; no `…Html`) |
| `room.ts` | `roomHtml`, `seatSpots` | the ready-up room every casual room opens in (spec 27 §15, 2026-11-29): the table with its seats, the host's settings or a guest's chips, the player's element or deck choice, Ready / Start. `ui/room.ts`: the invite popover and seat menu, `room-` clicks, the host's seat drag; `roomView`, `paintRoom` |
| `queue.ts` | `queueView`, `queueHtml`, `paintQueue`, `queueStripView`, `queueStripHtml`, `queueGlanceHtml` | the matchmaking queue, its home strip and the new home's Matchmaking card body (docs/24). `ui/queue.ts`: socket, counts poll, the 1s tick (`tickInPlace`), `queue-` clicks; snapshot `queueSnapshot()` |
| `lobby.ts` | `lobbyView`, `lobbyHtml`, `revealHtml`, `roomFrameHtml`, `roomSection` | the draft trio lobby and the trio reveal (an overlay on the dealt board, not in the frame). `roomFrameHtml` is **every pre-deal room's frame** (2026-11-04): Leave (`gohome`) + the kind of room and its code as the title, the room as ONE card of `roomSection`s with hairlines, who is ready in a footer band (`roomsec--foot`), the deal line under it. `ui/lobby.ts`: the un-submitted pick/ranking, `lobby-` clicks; snapshot `lobbyLocals()` |
| `customrules.ts` | `customRulesView`, `customRulesHtml` | the Custom rules panel (Live draft card). `ui/customrulespanel.ts`: rules + storage, verdict, `cr-` clicks, `wirePanel` (in-place typing patches); snapshot `panelSnapshot()` |
| `singlecard.ts` | `singleCardPickerView`, `singleCardPickerHtml` | the Single Card Duel card picker. `ui/singlecard.ts`: the pick, `sc-` clicks, `wire`; snapshot `pickerSnapshot()` |
| `postgame.ts` | `postGameView`, `postGameHtml` | the post-game screen (drawn over the board by main.ts). `ui/postgame.ts`: wire types, `pg-` clicks, the helpers server test 363 imports |
| `match.ts` | `competitiveCardView/Html`, `yourMatchesView/Html`, `matchRoomView`, `matchRoomHtml`, `paintMatchRoom`, `matchResultHtml` | Competitive Constructed: the home card, "Your matches", the match room. `ui/match.ts`: the draft, best-of, the Your-matches fetch, `cc-` clicks, the countdown; snapshot `matchState()` | The room's registration, pause and ended screens are drawn in the frame (`roomFrameHtml`, root `ccpage`) since 2026-11-04; the between-games sideboarding table too (BL-65): the builder's table (`table.ts` tableHtml, no pool, no menu), root `ccsbtable ccpage`.
| `signin.ts` | `signinView`, `signinHtml`, `paintSignin`, `identityBarView`, `identityBarHtml` | sign-in / register **in the app frame** (2026-11-04: one card, the heading as the toolbar's title, the frame's Back = `acct-close`) and the identity bar (a home slot, drawn as it was). State in `ui/account.ts` |
| `profile.ts` | `profileView`, `profileHtml`, `paintProfile`, `gameRowsHtml`, `profileTabFor`; the shared pieces `badgeChipsHtml`, `trophyChip(s)Html`, `gameElementsHtml`, `modeName` … | the profile, **redesigned 2026-11-07**: Overview · Achievements · Games · Players · Settings, a segmented control in the toolbar's centre; each tab flat surfaces (`.pfsurface`) of hairline sections (`.pfsec`), every growing region its own scroll (`data-scroll="acct-…"`). Settings holds the account forms, the table's toggles and the accessible colours (`ui/prefs.ts`). CSS `styles/pages/53-profile.css`. State, fetches and clicks in `ui/account.ts`, which re-exports the shared pieces |
| `admin.ts` | `adminView`, `adminHtml`, `paintAdmin` (+ state and clicks, the whole module) | Admin (Reports · Accounts · Games · Live rooms · Challenges), **in the app frame** since 2026-11-04: the tabs a segmented control in the toolbar's centre, Refresh the page's tool, each tab's table one surface that scrolls by itself (`data-scroll="admin-<tab>"`). `paintAdmin` sets `#app`'s className and uses the frame's `scrollsIn`/`restoreScrolls` directly |
| `judgereview.ts` | `judgeReviewView`, `judgeReviewHtml`, `paintJudgeReview` (+ state and clicks, the whole module, as admin.ts) | Judge review (`?judging=1`, BL-17, 2026-11-08): the rules bot's answers with the judges' flags, in the app frame — a segmented filter in the toolbar's centre, Refresh the page's tool, the answers one `.framelist` (`data-scroll="jr-<filter>"`) |
| `report.ts` | `reportLayerHtml`, `reportDialogHtml`, `reportPillHtml`, the label tables | the report pill and dialog (+ dispute). State, sending and keys in `ui/report.ts` |
| `inbox.ts` | `inboxLayerHtml`, `inboxListHtml`, `inviteRowsHtml`, `roomFriendsHtml`, `roomFriendsBodyHtml` | the bell, its list, the invite popups, the invites as rows (the new home's Join sheet), the waiting room's friends panel. State, poll and clicks in `ui/inbox.ts`, which also exports the home's `inboxUnread`, `inviteCount`, `inviteRowsHtml()`, `onInboxChange` |
| `cards.ts` | `cardsView`, `cardsHtml`, `paintCards`, `facets`, `CHUNK` | the card browser (`?cards`, `?card=`). State, fetches, URL, clicks and keys in `ui/cards.ts` |
| `meta.ts` | `metaView`, `metaHtml`, `paintMeta`, `metaTabsHtml`, `metaRowHtml`, `artFor` | metagame list, shared deck, card duel ladder; hosts card stats. State in `ui/meta.ts` |
| `cardstats.ts` | `cardStatsView`, `cardStatsHtml`, `paintCardStats`, `COLS`, `colsFor` | the card stats tab. State in `ui/cardstats.ts` |
| `league.ts` | `leagueView`, `leagueHtml`, `leagueSections`/`LEAGUE_SECTIONS`, `leagueBannerHtml`, `leagueNavHtml`, `leagueGlanceView/Html`, `leagueJoinView`/`leagueJoinRowsHtml`, `paintLeague` + `LeagueHooks`, the season types and formatting | the league page, its home banner and header button, the new home's League card body and Join-sheet rows (`ui/league.ts` homeGlanceHtml, joinRowsHtml, joinCount, hasLeague). `paintLeague` paints and wires the availability grid and the time code, writing `ui/league.ts`'s state only through the `LeagueHooks` it lends (2026-11-13, the pages/meta.ts MetaHooks shape). State, fetches and `handleButton` in `ui/league.ts`. **In the app frame** (2026-11-04): the seasons a rail on the left (`lg-season`, another season's Play in its row), the season's parts the toolbar's tabs (`lg-section`: Season · Availability · Standings · Time code · Organizer), each part its own scroll |
| `challenge.ts` | `challengePageView`, `challengePageHtml`, `challengeHomeView`, `challengeHomeCardHtml`, `challengeNavHtml`, `challengeGlanceHtml`, `paintChallengePage` | the weekly challenge page, its home card and header button, the new home's Challenge card body (`ui/challenge.ts` homeGlanceHtml, hasChallenge). State, fetches, clicks, the tabletop host and whether to paint at all (not while the tabletop is up) in `ui/challenge.ts`; the builder is `ui/challengebuild.ts` `builderHtml` (already pure). **In the app frame** (2026-11-04): two columns that scroll — the week, your runs and the past weeks on the left, the leaderboard on the right (a past week's in this week's place, with a way back). The deck is built on the builder (`builder.ts`, BL-65): the challenge is a `TableHost` in `ui/challenge.ts` |
| `challengerun.ts` | `runMeterHtml`, `runEndHtml`, `scoreHtml` | a challenge run's meter and end panels. `ui/challengerun.ts` gathers (`runMeterView`, `runEndView`) |
| `statcell.ts` | `statCell`, `StatCellOpts` | one number in a `.statgrid` (the value over its label, an optional hover): the league's season card, a deck's stats and a challenge score all draw it here (not a page; no state) |
| `decks.ts` | `decksView`, `decksHtml`, `paintDecks`, `deckBoxView`/`deckBoxHtml`, `deckPreviewView`/`deckPreviewHtml`, `decksSheetHtml`, `deckInfoView`/`deckInfoHtml`, `deckInfoButtonHtml`, `deckPill`, `deckProblems`, `sortDecks`, `cardArt`, the deck types | **the Decks page** (BL-65, 2026-11-04), in the app frame (root `deckpage`): a shelf of deck boxes (sort, Import, + New deck, "n of 20") and the chosen deck's preview (Edit on the table, Play, Duplicate · Share · Export · Delete, the list by cost, Side and Maybe, legality, Games), its sheets on the side (import, share, export, delete, games, a card). `deckPreviewHtml(v, { readOnly })` is also the shared deck's left column (`meta.ts`). The builder's Deck info sheet is drawn here too. State, saving, fetches and every `deck-` click in `ui/decks.ts` |
| `builder.ts` | `builderView`, `builderHtml`, `builderLoadingHtml`, `paintBuilder`, `placeMenu`, `CARET_IDS` | **the builder** (BL-65), in the app frame (root `ttpage`, `bleed` + `fill`): the toolbar (title ✎, count pill → What's wrong, the host's tools, Undo · Redo · Stats), the note row, the pool band, the divider, the table, the stats strip, and its sheets (What's wrong, Stats + sample hand, More filters, Details). The controller is `ui/tabletop.ts` (state, `place()` — the one door — history, the drag provider); the hosts are `ui/decks.ts`, `ui/challenge.ts` |
| `table.ts` | `tableHtml`, `tableMenuHtml`, `TableView`/`TableMenu`/`TableRail` | the table every deck screen draws (BL-65): the row of piles (`piletable.ts` pileHtml), the rail (Sideboard n/7 with its empty slot, the hatched Maybe — "Not in the deck"), the card menu as a popover outside the isolated region. The builder and the Competitive sideboarding table (`match.ts`) both draw it |
| `pool.ts` | `poolHtml`, `poolResultsHtml`, `poolChipsHtml`, `POOL_TARGET_LABEL`, the pool types | the builder's pool band: the search, the chips (cost, element, kind: OR inside a group, AND between, `cardsearch.ts` withPoolGroup), More filters, the Add to: Deck · Side · Maybe switch, the results (a tap adds one copy, `tt-add`, `data-tt-src="binder\|<name>"`; the band is the drop zone that takes a card out). `paintPool` in `ui/tabletop.ts` repaints only the results and chips while you type |
| `cardfilters.ts` | `facets`, `SECTIONS`, `chipHtml`, `filterRailHtml`, `syntaxHelpHtml`, `CARDS_BTNS`, `POOL_BTNS`, `FilterBtns` | the card filters, out of `cards.ts` (BL-65) so the Cards page and the builder's More filters sheet draw the same rail; the button names are a parameter (`cards-*` / `tt-*`). `cards.ts` re-exports `facets` |
| `deckstats.ts` | `deckStatsHtml`, `statsStripHtml`, `sampleHandHtml` | a deck's numbers (BL-65): the full stats panel (the builder's Stats sheet; `ui/decks.ts` re-exports it for `meta.ts`), the builder's one-line strip (curve by element, the element split, units/spells, average cost) and the sample opening hand (the engine's constructed deal, `sampleOpeningHand`) |
| `cube.ts` | `cubeView`, `cubeHtml`, `paintCube` + `CubeHooks`, `cubeJoinRowsHtml`; the New-event form's pure helpers (`defaultForm`, `formConfig`, `formFromConfig`, `formPool`, `packMath`, `parseList`, `untilText`) | **the cube draft event page** (docs/25 §10, 2026-11-14), in the app frame (root `cubepage`, `fill`): my events + New event (a side sheet with every setting, all buttons), and an event by phase — lobby (seats, settings, share link and code), building (who has a deck in), playing (Standings · Round/Schedule · Matches · Players in the toolbar, Your match beside them, the host's pairings and result sheets), done. The draft is the pick screen (`cubedraft.ts`), painted instead of this by the controller. Countdowns carry `data-cube-until` and are ticked in place. State, the room-less socket, fetches and every `cube-` click in `ui/cube.ts`; the Join sheet's "Your cube events" is its slot |
| `cubedraft.ts` | `cubeDraftView`, `cubeDraftHtml`, `cubePackHtml`, `cubeSeatsHtml`, `cubeDraftTitleHtml`, `cubeDraftClockHtml`, `packFit`, `tileFit`, `clockText`, `URGENT_MS` | **the cube draft pick screen** (docs/25 §4, §10, §13, 2026-11-14): the BUILDER (`builder.ts`) with the current pack in the pool band's place — `ui/cubedraft.ts` is a tabletop host whose `band` is `cubePackHtml` — and the deck table below it, the builder's own (piles, + Pile, Re-sort, Sideboard, Maybe), each pick landing in the main deck by cost; toolbar "Pack 2 · Pick 5", the direction and the clock (red at ≤10 s); the table strip of seats and waiting packs in the band's bar. Tap reserves, tap again or Confirm picks, a drop on the table picks. The band's height is the player's (`algoCubePackSplit`; `packFit` only the first time), the tiles fit it (`tileFit`). A push patches the seats strip, the title and the band in place; the table is redrawn only when my picks change. State, the clock interval and the auto-reserve in `ui/cubedraft.ts`; the layout helpers in `ui/cubearrange.ts`; the drafted-pool builder host in `ui/cubebuild.ts` |
| `collab.ts` | `collabStartHtml`, `collabToolHtml`, `collabSheetHtml`, `collabPageHtml`, `collabMarksHtml` | **a shared deck table** (docs/26): the builder's Build together button, the Together button (its people as dots) and its side sheet (the link, who is at the table with the host's Remove, friends to invite, the host's End or a guest's Save a copy / Leave), the page a `?collab=` link shows before its table is up (joining, signed out, over), and everyone else's pointer and held card (`#collabmarks`, a fixed layer beside `#app`). The table itself is the builder. State, the room-less socket and every `tt-collab-` / `collab-` click in `ui/collab.ts` |
| `cardeditor.ts` | `cardEditorView`, `cardEditorHtml`, `cardEditorPartHtml`, `paintCardEditor`, `patchCardEditor`, `liveRoad`, the card-edit wire types | **the card editor** (client/docs/card-editor.md §2), in the app frame (root `cepage`, `fill`): Edit \| My edits in the toolbar's centre. Edit: the picker (ui/cardsearch.ts), the scan, the form in Caleb's notation (ui/cardnotation.ts), the preview through ui/cardtext.ts, the road line from the server's own functions; an edit in progress shows its commands and status instead. My edits: one `.framelist` beside the opened edit. `patchCardEditor` redraws the live parts in place while he types. State, fetches, clicks and the 5 s poll (only while an edit is on screen) in `ui/cardeditor.ts`; it sits over the card browser its Edit button opens it from |
| `learn.ts` | `learnMenuView`, `learnMenuHtml` | the Learn to Play menu, a **sheet** (components/sheet.ts) since 2026-11-04 whose root keeps the layer's `learnscrim` id and class. The layer, clicks and keys in `ui/learnmenu.ts`, which closes on the sheet's `data-sheet-dismiss`. (The legal pages are a sheet too: `ui/legal.ts` `legalPageHtml`, test 1072.) |

**The home's buttons are `home.ts`'s** since BL-63 (2026-11-13): `handleHomeButton` (`eltoggle`, `elrandom`, `clockpick`,
`newgame`, `joincode`, `deckimporturl/text`, the `cr-` rows, the `home-*` switches), with the element pick they write
(`homePick()`; it was main.ts's `ui.homeEls`/`ui.homeFixedTrio`). main.ts lends them its `uiError` and its repaints as a
`HomeButtonHost` (test 1239). **Still in `main.ts`, on purpose:** `handleRoomButton`, the waiting rooms' `deckjoin`,
`singlejoin`, `gohome`, `copylink`: they drive the connection (`NET`). (The **kicked** notice, written
inline in `NetBackend`'s message handler until 2026-11-12, is `connecting.ts` `kickedHtml` now: BL-63, test 1234.)

## Every non-game page and screen

Tangle: **easy** = a pure `…Html` exists or the page is one template; **medium** = module state or fetches to pull
into a view, one module; **hard** = many module globals, fetch/poll during render, DOM work interleaved with markup, or
shared with the board. CSS is under `client/ui/styles/` (`pages/` unless it says `board/` or `shared/`). "Driver tests"
are the ui-driver tests (`test/ui-driver.ts` `home()`/`client()`/`replay()`) that put the page on screen; tests that
import a pure renderer or read source are not listed. ui-shots states are `page__state` in
`client/server/e2e/ui-shots-states.mjs`; *cc* marks states that exist only on a fixture built with `--cc`.

### Front door and play flow

| page / screen | code now | CSS | driver tests | ui-shots states | tangle |
|---|---|---|---|---|---|
| **Home** | `pages/home.ts` homeView/homeHtml/paintHome; router `main.ts` renderHome; buttons `pages/home.ts` handleHomeButton (incl. `home-mode`, `home-format`, `home-els`, `home-sheet`, `home-sheet-close`) | 06-home, the components (app shell, icon button, segmented, sheet), 18-draft-lobby (Custom rules), 33-single-card-duel, 07-lobby (picker), 47-competitive-match, board/13 (`.clockpick`), shared/10-element-chips | 366, 839, 1011 (and 610/634/732 start here); 960 and 1010 are DOM-free | home__signed-out, home__signed-in, home__constructed, home__competitive, home__pick-now, home__join-open, home__info-open, home__updates-open, home__customrules-open, home__bell-open, home__cc-your-matches *cc* — all `noScroll` (1012) | **easy** now (split done, the buttons too: BL-63) |
| Deck picker (home, waiting room, queue) | `pages/deckpicker.ts` | 07-lobby (`.deckselect`, `.deckinfo`, `.deckimport`, `.deckpaste`, `.deckmsg`) | 366 (on home), 254 (waiting room) | home__*, waiting__constructed, queue__constructed | **easy** (split done) |
| Clock picker | `pages/clockpick.ts` (`look: 'segmented'` is the home's Clock row) | board/13-playtest-round4-clocks-report (`.clockpick`) | 366 | home__signed-in, home__constructed | **easy** (split done) |
| Custom rules panel (the home's Custom rules sheet) | `pages/customrules.ts` customRulesView/Html (`bare`: no fold, for the sheet); state + clicks + `wirePanel` in `customrulespanel.ts` | 18-draft-lobby (`.customrules`), 10-element-chips | 366, 298 | home__customrules-open | **easy (done)** |
| Single Card Duel sheet + card picker | `pages/home.ts` (the sheet); `pages/singlecard.ts` singleCardPickerView/Html; the pick + clicks in `singlecard.ts` | 33-single-card-duel, 34-cardstats (`.scwarn`) | 1011 | — | **easy (done)** |
| Competitive (the Play card's format) + "Your matches" (the Join sheet) | `pages/match.ts` competitiveCardView, ccDeckSelectHtml, yourMatchesView/Html (competitiveCardHtml, the old card, is kept for its story); `match.ts` keeps `bestOf`/`pickId`/`mine` and the fetch (`loadMyMatches`) | 47-competitive-match | 839 | home__competitive, home__cc-your-matches *cc* | **easy (done)** |
| Recent updates (the home's Updates sheet) | `updates.ts` updatesHtml/wireUpdates (`UPDATES` is the deploy list, edited every round; drawn by `pages/home.ts` in its Updates sheet) | 06-home (`.upd*`) | — (323 is DOM-free) | home__updates-open | **easy**: already `(list, seen) => string`, with a story (`stories/pages/updates.stories.ts`) |
| Matchmaking queue page + home strip | `pages/queue.ts` queueView/Html, paintQueue, queueStripView/Html; socket, counts poll, the 1s in-place tick and clicks in `queue.ts` | 30-queue, 04-joinscreen | — | queue__picker, queue__constructed, queue__signed-out | **easy (done)** |
| Connecting / refused join | `pages/connecting.ts` connectingHtml; `main.ts` renderConnecting | 04-joinscreen (`.joinscreen`, `.joinerr`) | 254 | — (a socket screen) | **easy** (done) |
| Kicked ("another connection took over") | `pages/connecting.ts` kickedHtml (the old join-screen card, not the frame); painted by `main.ts` NetBackend's `m.t === 'kicked'` branch, which stops reconnecting first | 04-joinscreen | 70, 355, 1234 | — | **easy (done**, 2026-11-12) |
| Constructed / constructed-league waiting room | `pages/waiting.ts` constructedWaitingView/Html, paintWaiting | 18-draft-lobby (`.lobbypage`, `.lobbyseat`, `.seatdot`, `.lockedin`), 07-lobby, board/05 (`.sharelink`) | 254, 356 | waiting__constructed | **easy** (done) |
| Single Card Duel waiting room | `pages/waiting.ts` singleWaitingView/Html | 18-draft-lobby, 33-single-card-duel (`.scdraw`) | — | — (needs a room with `single` armed) | **easy** (done) |
| Draft trio lobby + trio reveal | `pages/lobby.ts` lobbyView/Html, revealHtml; `lobby.ts` lobbyLocals, handleLobbyButton | 18-draft-lobby, 07-lobby, 10-element-chips | 269 | — | **easy (done)** |
| Competitive match room: game 1 registration, between games, pause | `pages/match.ts` matchRoomView/Html, paintMatchRoom, matchResultHtml (via `pages/waiting.ts` paintWaiting); `match.ts` handleMatchButton. Between games the page is the **sideboarding table** (root `ccsbtable ccpage`, in the frame since BL-65): the builder's table (`pages/table.ts` tableHtml — the deck as piles by cost, the sideboard in the rail), a tap or a drag (`match.ts` sideboardDrag, a ui/drag.ts provider) moves a copy across through one `moveCopy`, and Undo (`cc-undo`) sends exactly what a tap would | 47-competitive-match, 24-tabletop + 52-builder (the table), shared/38-drag | 834, 835, 836, 837, 838, 973, 1060, 1061, 1062, 1063, 1129 | match__registration *cc*, match__between-paused *cc* (the live table has no state: its window is 120 s) | **easy (done)**; its buttons are still hand-written (834–839 pin their markup) |
| Post-game (game over, rematch, Bo3 continue) | `pages/postgame.ts` postGameView/Html; `postgame.ts` handlePostGameButton | 19-postgame | 521, 638, 838 | — (over a finished board) | **easy (done)** |
| Replay viewer bar | `replaybar.ts` (9 `let`s, keys installed globally) | board/36-replaybar | 320, 321, 508 | — | **medium**: keys fire while typing (inventory bug 9) |
| Draft pick / bottom-two / pick-set dialogs, concede, judge box | `main.ts` (board half), `pickset.ts` pickSetHtml | board/* | many | — | out of scope (board) — listed so nobody looks for them here |

### Account, decks, cards

| page / screen | code now | CSS | driver tests | ui-shots states | tangle |
|---|---|---|---|---|---|
| Sign-in / register | `pages/signin.ts` signinView/Html, paintSignin (state in `account.ts`) | 17-accounts | 839 | auth__sign-up, auth__log-in | **done, in the frame** (2026-11-04) |
| Profile (Stats · Achievements · Ladder · Friends · Decks · History) | `pages/profile.ts` profileView/Html, paintProfile; the identity bar is `pages/signin.ts` identityBarHtml (`account.ts` barHtml gathers the slot); state, fetches and clicks in `account.ts` | 17-accounts, 28-metagame (`.acctpage` overrides) | 610, 634, 732 | profile__stats, profile__achievements, profile__ladder, profile__friends, profile__decks, profile__history | **done, in the frame** (2026-11-04). The cards are still `<section class="acctcard">`, not `panel()` (decks, league, challenge and meta borrow the class: the frame's rules are scoped to `.acctpage.apppage`) |
| Decks page (shelf, preview, sheets: import · share · export · delete · games · a card) | `pages/decks.ts` decksView/Html, paintDecks; state, saving, fetches and `deck-` clicks in `decks.ts` | 51-decks-shelf, 23-decks (`.dktile`/`.dkstack`: the shared deck), 26-deckstrip-curve-affinity (the stats panel) | 214, 830, 908, 1050, 1051, 1116, 1117, 1118 | decks__shelf, decks__selected, decks__maybe, decks__card-focus, decks__import, decks__share, decks__export, decks__delete, decks__games, decks__signed-out, decks__not-legal, decks__cc-deck *cc* — all `noScroll`, and shot at portrait (1134) | **done, in the frame** (BL-65, 2026-11-04) |
| Builder (pool over the table, rail, card menu, sheets: Deck info · Stats · What's wrong · More filters · Details) | `pages/builder.ts`, `pages/table.ts`, `pages/pool.ts`; `tabletop.ts` the controller (`place()`, history, the drag provider); hosts in `decks.ts` (a deck) and `challenge.ts` (the weekly challenge) | 52-builder, 24-tabletop (piles, cards, menu), 26-deckstrip-curve-affinity (the challenge's deck strip), shared/38-drag | 535, 536, 537, 538, 540, 541, 542, 831, 1106, 1107, 1108, 1109, 1124, 1133 | builder__deck, builder__deck-info, builder__stats, builder__whats-wrong, builder__more-filters, builder__card-menu, builder__maybe, builder__cc-sideboard *cc*, challenge__builder, challenge__builder-import — all `noScroll`, and shot at portrait (1134) | **done, in the frame** (BL-65). Its drag provider registers on import; the table region is `isolation: isolate`, so its cards sit under every sheet |
| Card browser (`?cards`) | `pages/cards.ts` cardsView/Html, paintCards; state, fetches, URL, clicks and keys in `cards.ts` | 27-cards, 28-metagame | — | cards__browse, cards__search, cards__syntax, cards__list-view, cards__text-view, cards__pinned | **easy (done)** |
| Metagame: published decks, shared deck `?deck=`, card duel ladder | `pages/meta.ts` metaView/Html, paintMeta; state in `meta.ts` | 28-metagame | — | meta__decks, meta__shared-deck (also at portrait), meta__card-ladder | **easy (done)**; its headers keep their own markup (the Back button sits by the title, not at the edge — an owner call) |
| Card stats (`?cardstats`) | `pages/cardstats.ts` cardStatsView/Html, paintCardStats; state in `cardstats.ts` | 34-cardstats, 28-metagame | — | cardstats__cards, cardstats__elements, cardstats__highlights, cardstats__game, cardstats__card | **easy (done)** |

### League, challenge, admin, learning, rules

| page / screen | code now | CSS | driver tests | ui-shots states | tangle |
|---|---|---|---|---|---|
| League (season, entry, availability, matches, standings, organizer) | `pages/league.ts` leagueView/Html, leagueBannerHtml, leagueNavHtml; paintLeague (the grid + time-code wiring, through `LeagueHooks`); state and clicks in `league.ts`; `leaguenotes.ts` (the bell's) | 44-league | 610 | league__announced, league__signup, league__running, league__final, league__finished, league__signed-out, league__organizer, league__suggest-time | **done** (view/html/paint split, 2026-11-13) |
| Weekly challenge (page, boards, past weeks, builder, run meter, end dialogs, watch) | `pages/challenge.ts` challengePageView/Html, challengeHomeView/HomeCardHtml/NavHtml, paintChallengePage; `pages/challengerun.ts` runMeterHtml/runEndHtml/scoreHtml; `challengebuild.ts` builderHtml; state + tabletop host in `challenge.ts` | 46-challenge, 44-league (`.chmeter`) | 505, 508, 540, 592, 598, 612, 648 | challenge__page, challenge__signed-out, challenge__board-leanest, challenge__board-purest, challenge__board-overall, challenge__past-week, challenge__builder, challenge__builder-import | **done** (view/html/paint split, 2026-11-13) |
| Admin (Reports · Accounts · Games · Live rooms · Challenges) | `pages/admin.ts` adminView/Html, paintAdmin (the whole module: state and clicks too) | 31-admin | — | admin__refused, admin__reports, admin__accounts, admin__games, admin__rooms, admin__challenges | **done** |
| Judge review (`?judging=1`) | `pages/judgereview.ts` judgeReviewView/Html, paintJudgeReview (the whole module: state and clicks too) | 55-judgereview | — | — (not in ui-shots yet) | **done** |
| How to play (Rules · Rulebook · Comprehensive rules · Interface), off-board help layer | `rules.ts` rulesBoxHtml/helpBoxHtml (pure); `helplayer.ts` | board/11-hotfixes-help-judge-overlays | — (299 is DOM-free) | rules__rules, rules__search, rules__rulebook, rules__cr, rules__interface | **easy**: the renderers are pure; its CSS lives in a board piece |
| Learn to Play menu | `pages/learn.ts` learnMenuView/Html; the layer, clicks and keys in `learnmenu.ts` (`menuHtml` kept, 307 drives it) | 32-learn | — | learn__menu, learn__lessons | **done** |
| Lesson window | `lessonlayer.ts` windowHtml/pageHtml (exported) | 32-learn, board/43-toolbar | — | — (it is a game) | **medium**: 9 `let`s; drawn over a board |
| Rules review (`?crreview`) | `crreview.ts` renderScreen (37 `let`s, polling) | 45-crreview | — | crreview__doc, crreview__annexD, crreview__disc, crreview__oq, crreview__comments | **hard**: ~30 module globals plus polling; owns every `cr-` button |
| Public CR sheet / link previews | `crlayer.ts` | 45-crreview (`.crscrim`) | — | — | **medium** |
| Question board (`?question=`) | `questions.ts` + the replay route in `main.ts` | board/* | 528 | — | out of scope (a replayed board) |
| Scenario tester, test mode | `scenario.ts` panelHtml; `sandbox.ts` (injects its own CSS) | board/22-scenario-strip; injected | 713; 275 | — | out of scope (in-game panels) |

### On every page

| page / screen | code now | CSS | driver tests | ui-shots states | tangle |
|---|---|---|---|---|---|
| Legal footer + About / AI / Privacy / Terms | `legal.ts` footHtml (pure), installLegal | `pages/48-legal.css` (the last piece; no longer injected) | — | legal__about, legal__ai, legal__privacy, legal__terms | **easy**: the CSS is in `styles/`; the markup could move here as is |
| Report pill + dialog (+ dispute) | markup `pages/report.ts` reportLayerHtml/DialogHtml/PillHtml; state, sending and keys in `report.ts` | shared/13-report-and-inbox | 287, 521, 592 | report__dialog, report__bug | **done** |
| Bell, notification list, invite popups, room friends | markup `pages/inbox.ts` inboxLayerHtml/ListHtml, roomFriendsHtml/BodyHtml; state, poll and clicks in `inbox.ts` | shared/13-report-and-inbox | 839 | home__bell-open | **done** |
| Toasts, tab-title alert, info tip | `toast.ts`, `tabalert.ts`, `infotip.ts`, `main.ts` | board/29-cost-toasts, board/42-zoom-ressum-infotip | many (board) | — | out of scope (board primitives) |

## The ui-shots *cc* states

The shared fixture (`var/ds-shots/fixture`) predates Competitive Constructed. `node client/server/e2e/ui-fixture.ts
--out <dir> --cc` builds one that also has a deck with a sideboard and two swap presets ("Ember Rush (Competitive)")
and a Best of three paused between games 1 and 2. The *cc* states above are added only when `fixture.json` has a
`cc` block, after every other state, so the shared fixture's runs are unchanged.
