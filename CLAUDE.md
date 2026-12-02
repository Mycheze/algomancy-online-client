# Algomancy — repo guide

Three things live here. Keep them straight and most of this repo explains itself.

| | what | language |
|---|---|---|
| `data/` | the **shared** card, rules and corpus data. No code. Both halves read it. | JSON / md / images |
| `bot/` | the **RAG rules bot** — a Discord bot and a FastAPI web app that answer rules questions | Python, ~11k lines |
| `client/` | the **digital client** — a rules-enforcing online Algomancy game | TypeScript, ~200k lines |

The repo began as the bot and grew the client inside it. The client is now ~20×
the size, but the two are peers: they share `data/`, and — since the Discord
integration — a little HTTP.

**The two halves talk, both ways, over loopback.** The game server proxies
`/api/cardinfo` and `/api/judge` to `bot/app.py` on :8000 (the in-game card
inspector and the judge box). The bot reads `/api/cardsearch`, `/api/bot/*` and
`/api/players` off the game server on :5000, and polls `/api/bot/events` there
for queue events. All of it is gated on `ALGO_BOT_TOKEN`; unset means the
integration is absent rather than broken, on both sides. See `.env.example`.

## Where things are

```
data/           cards/ (528 scans + the oracle JSON) · icons/ · rules/ · corpus/ · rulings/
data/comprehensive-rules/  the UNOFFICIAL numbered rules of what the client enforces, built by
                client/engine/scripts/cr/ — its README is the pipeline's contract
bot/            the runtime modules · app.py (web) · bot.py (Discord) · cogs/ · web/ · test/
bot/pipeline/   the scripts that BUILD data/ — run by hand, never on a request path
client/engine/  src/ (the rules reducer) · test/ · scripts/ — the engine, and only the engine
client/ui/      the whole browser client (~26k lines). It imports the engine; it is not in it.
client/ui/styles/      the stylesheet's pieces; index.css is their order = the cascade (tokens → base → components → pages)
client/ui/pages/       the non-game pages: view → pure …Html → paint, one module each (its README is the contract)
client/ui/components/  the design system's `ui-` components: pure props → HTML string, a story and a test each
client/storybook/      Storybook for the components and pages (own package; the gate only typechecks its stories)
client/server/  the WebSocket game server · test/ (in-process) · e2e/ (spawns the real server)
client/ledgers/ every work queue: open/ (one file per open ticket), settled.jsonl, the snapshots, the derived queues
client/docs/    the specs — and a test fixture directory, see below
steward/        the unattended night worker on the home box (its README is the contract)
var/            ALL mutable runtime state: the bot's logs, saved games, the account
                store, playtest reports, card verdicts. Gitignored whole. Never commit
                anything under it; back it up, because none of it can be rebuilt.
```

## Paths are named once. Do not spell them again.

Every location lives in exactly one of three modules. If you are about to write
`../../data/cards` or `Path(__file__).parent / "data" / "rules"`, stop and
import it instead:

- `bot/paths.py` — every path the Python side uses
- `client/engine/scripts/paths.mjs` — every path the node scripts and tests use
- `client/ui/assets.ts` — the browser's asset **URLs** (not paths)

⚠ `ART_BASE` in `assets.ts` is relative and its **depth is load-bearing twice** —
it must resolve correctly both over HTTP (where the excess `..` clamps to the
route the server serves) and over `file://` (where it walks two real
directories to the repo root, which is the only reason the no-server `?demo`
board shows card art). It has already changed once, when `ui/` left `engine/`. Change
it again and the served client keeps working while `file://` silently breaks.
`client/engine/test/247-asset-paths.test.ts` is the only thing that notices.
Read it before touching that string.

## Generated vs canonical — never hand-edit a generated file

| file | |
|---|---|
| `data/cards/AlgomancyCards-OracleText.json` | **canonical** — the card transcription (Caleb's base set, our Light & Dark). It is Caleb Gannon's work, used with permission: `data/NOTICE.md` (the code is MIT, `LICENSE`; the data is not). A wrong field is fixed **here, in place**, with the reason in the commit message, then `npm run extract`. There is no patch layer any more (removed 2026-09-20). |
| `client/engine/src/cards/printed.json` | **generated** by `npm run extract`. The engine's trusted pool. |
| `client/engine/src/cards/catalogue.json` | **generated**. Browse data. **Nothing in `client/engine/src/` may import it.** |
| `data/cards/complexity-overrides.json` | **generated** by `bot/pipeline/classify_complexity.py`, which reads the Simple/Complex glyph off every scan. The other direction: the Python side feeds the client. `npm run extract` applies it to `catalogue.json` for the oracle rows that say `Common` (all of Light & Dark) and fails on a stale entry. |
| `data/cards/mod_anchors.json` | **generated** by `bot/pipeline/build_anchors.py` |
| `data/cards/text-boxes.json` | **generated** by `bot/pipeline/read_text_boxes.py`: where each scan's type bar (the rules box) starts, found off the Simple/Complex diamond with `classify_complexity.py`'s matcher. `npm run extract` carries it into `catalogue.json` as `textTop`; the card zoom greys the rules box from there on a unit whose abilities are off. |
| `data/cards/card-faces.json` | **generated** by `bot/pipeline/read_card_faces.py`, which reads the cost orb's pips, the alternative-cost banner and the timing glyph off every scan and reports where they contradict the oracle. A REPORT: nothing consumes it, a human reads it. It found eleven wrong cards on 2026-09-20 — all ten printed banners had lost their affinity pips and two had lost the whole banner. Symbols are the one thing the transcription got wrong, and no text-only check can see it. |
| `data/corpus/algomancy_corpus.jsonl` | **generated** by `bot/pipeline/build_corpus.py`. Committed on purpose: its hash is part of the bot's engine version. |
| `data/comprehensive-rules/Algomancy-Comprehensive-Rules.json` | **generated** by `client/engine/scripts/cr/`, and the one edition committed (409 proves it is a fresh render). A wrong rule is fixed in its record (`rules/*.json`), re-verified and re-rendered — never in the output. It is what the judge bot's corpus (`bot/pipeline/build_cr.py`) is chunked from. The other editions (`.md` `.html` `.txt`, Annex D, `discrepancies.md`, `owner-questions.md`, `changelog.md`) are **not committed** since 2026-11-15: `cr:render` writes them to the gitignored `build/editions/`, and the game server renders them in-process for `/comprehensive-rules` and every download. |
| `data/comprehensive-rules/ledger.json` | **committed reviewed state, append-only**: rule key → number. A number is allocated once, never moved or reused; a removed rule is a tombstone. Only the cr scripts write it. |
| `data/comprehensive-rules/verdicts/` | **committed reviewed state**: decisions nothing can rebuild. Edit only through the cr scripts. Frozen history: the R-numbers in them refer to the retired register (`verdicts/README.md`). |
| `client/ui/styles/` | **canonical**: the stylesheet, as pieces. `styles/index.css` lists them in cascade order, one `@import` each, and **the order is load-bearing**: the pieces were cut word for word from the old single `style.css`, which was a changelog of overrides. A new piece goes in `index.css` exactly once (test 920). Tests read the CSS only through `client/ui/test/read-styles.ts` (test 910). The design-system plan that is reshaping these files is `client/docs/23-design-system.md`. |
| `client/ui/bundle.css` | **generated** by `npm --prefix client/ui run build` (`ui/scripts/build-css.mjs`), gitignored like `bundle.js`: the pieces concatenated byte for byte. It is never built with esbuild, which would re-print the CSS. **There is no `style.css` any more** (2026-11). |

## Things that are not what they look like

- **`client/docs/` is a test fixture directory.** Tests read `13-assessment.md`
  and `questions-round*.md` off disk. Renaming or restructuring them breaks the
  suite.
- **The comprehensive rules are the engine's spec** (`data/comprehensive-rules/`,
  its README is the contract). Code cites them as `CR 608.2b`, and
  `184-ruling-register.test.ts` fails on a CR number that names no live rule. An
  owner decision goes into the record it settles — `sources.owner {quote, from:
  "comment <id>", adopted}` — then re-verify and re-render; there is no separate
  register. **A judge at level 2 or 3 outranks the owner** (he is level 1): their
  call goes in `sources.judge {quote, by, level, adopted, from: "report #N"}` and
  replaces the owner call it contradicts. Most of the CR is the owner's guesses
  made while building; a judge saying otherwise is the correction, not a
  dispute. The R-ruling register (`client/docs/digital-rules.md`, `R1`–`R350`)
  was retired on 2026-10-11 and is archived at `refs/archive/r-register-final`;
  184 fails on any `R<n>` citation that comes back.
- **`client/ledgers/` holds every work queue** — `open/CT-n.ts` and
  `open/BL-n.ts`, one file per open ticket (card and engine work; everything
  else), deleted when it closes; `settled.jsonl`, every settled report, ticket and
  verdict, append-only (`merge=union`), last row per id wins; and the derived
  queues. `tickets.ts` reads them, `tickets.test.ts` holds the locks, and
  `npm --prefix client/ledgers run ready` prints the open work and the next free
  ids. A test claims a ticket by carrying its id (`CT-563`, `#388`) in its title;
  nothing in a ledger names a test. The old TS ledgers are archived at
  `refs/archive/ledgers-2026-11`. `engine/test/` holds only `*.test.ts` and its harnesses — and only the ENGINE's
  tests since 2026-09-03: the ui-only ones are in `client/ui/test/`, the
  server-only ones in `client/server/test/`, and the scripts that spawn the real
  server in `client/server/e2e/` (moved out of the package root 2026-09-20).
- **`client/ui/` is the entire browser client.** It was `engine/ui/` until the
  reorg, which is why older commits and comments put it there.
- **`client/engine/src/cards/sets/index.ts` is append-only.** Import order =
  registration order = deck order, and replays depend on it. Never reorder.
  `150-registration-order.test.ts` enforces it.

## The gates

```bash
npm --prefix client run check     # typecheck + every suite + the UI bundle + the bot's tests
```

That one command fans out to engine, ui, server and ledgers, and
`153-typecheck-reach.test.ts` proves every project it names reaches a real `tsc`.

- It takes **~7 minutes on the dev laptop. Run it in the background with a
  redirect**, never in the foreground. `check` is `client/scripts/check.mjs`: it
  runs the steps of the `check:serial` && chain (the definition — add a step
  THERE) up to three suites at a time, prints each suite's output whole, ends
  with one ✓/✗ line per step, and loads `scripts/ts-cache.mjs` into every node
  process so each .ts file is type-stripped once, not once per test file.
  `npm run check:serial` is the old one-after-another chain (~12½ min).
- **Never run two at once.** Every suite already fills the CPUs, and the
  server tests' reply timeouts are what go red under the extra load.
- Python: `.venv/bin/python bot/test/run_all.py` runs every `bot/test/test_*.py`
  script and fails if any does; `run_all.py slash` runs one. Standalone scripts, not
  pytest — each prints its own pass line. They point `ALGO_VAR_DIR` at a
  throwaway directory (`bot/test/_scratch_var.py`, imported first): the suite
  used to append to the deployment's own logs.
  `npm run check` reaches them last, as `test:py`. It did not until 2026-09-03,
  and that is how the puzzle command stayed broken from July to September and
  how every draft button and every queue match could raise for a day with all
  the scripts green — nothing ran them, and they constructed everything and
  clicked nothing. They click now.

## Comments

A comment says what the code cannot: an invariant, and why it holds. Present tense, one
to three lines, and it cites the rule that decides it (`CR 608.2b`) when one does.

The story goes in the commit message, not the file: what broke, when, who reported it,
what was tried first, what the code used to do. So no dates, no ticket or report numbers,
no "was X until…", no "found while…", and no restating what the next line plainly does.
If a comment needs a paragraph, the code needs a better name or a smaller function.

Two kinds of comment are load-bearing and stay word for word: a line a rules record
quotes (`cr:check` fails without it), and a `CR <number>` citation — the number stays, the
words around it may be tightened.

## Working in this tree

- **Other sessions edit this repo live.** Check `git worktree list` if the tree
  looks strange. Never revert a shared file with `cp` or `git checkout` — undo
  your own change with a targeted edit. A typecheck failing on identifiers you
  have never seen is someone else's half-written work, not yours; `git diff
  --stat` tells them apart.
- Land anything large from a worktree, then `git push origin <branch>:master`.
- **Cloud sessions** (claude.ai/code) cannot reach the VPS or the home box: no
  ssh, HTTPS to `algomancy.online` only. They work on their `claude/…` branch and
  reach master only by a merged PR or when the owner says to push. To SHOW the
  owner work before that, force-push it to `staging` (below). A green master
  then deploys itself: the steward gates it and puts it live (`steward/README.md`,
  "Master the owner pushed"). Never try to deploy from one.
- **The steward pushes too.** `steward/run-once.sh` on the home box lands its own
  fixes on master at night and stages the rest as `steward/<item>` branches (with
  `staging`, the only branches besides master that may exist). Review them with `steward/review.sh`.
- **`staging` is scratch, and the one other branch everyone may push.** It is
  what https://staging.algomancy.online runs (unlisted, on a copy of
  production's data, `deploy/README.md` § Staging). A cloud session shows the
  owner its work with `git push -f origin HEAD:staging`, standing permission,
  no need to ask; it is live within a minute. Overwrite it freely. Never merge
  FROM it, never base work on it, and never delete it.
- **Master is the only branch** (besides `staging`, above). Rounds used to leave their branch behind after
  landing — 76 of them by 2026-09-20, every one already on master (rebased, so
  the stale tip was no longer an ancestor and each read as "1 ahead" of work
  nobody had merged). They were verified landed and pruned. The old tips are
  kept at `refs/archive/<name>`, which `git branch` and `git tag` do not show;
  `git for-each-ref refs/archive/` lists them and
  `var/records/restore-pruned-branches-2026-09-20.sh` puts any of them back.
  **Delete your branch once it is on master** — a branch that outlives its
  round reads as unlanded work to everyone who comes after.
- **Never `pkill -f` or `pgrep -f` the services.** Both match the killing shell's
  own command line — over SSH that includes the pattern, so the lookup kills the
  script running it. List with `ps -eo pid,cmd | grep …`, then `kill <literal pids>`.

## Deploy

The server is the VPS `algomancy-vps` — an ssh alias on the dev machine and
the box's own hostname, public name `https://algomancy.online`
behind Caddy (`deploy/Caddyfile`; `algomancyonline.com` and the pre-2026-09-14
`algomancy.benslanguagelab.com` redirect to it). **Not** the dev laptop, and since
2026-09-05 not `benshomeserver.local` either (that box still runs the game
server and web app for the LAN, and no Discord bot — one token, one bot).
Same repo path. All three services are systemd units — `algomancy-game`
(:5000, loopback behind Caddy), `algomancy-web` (:8000, loopback),
`algomancy-bot` — and the unit files live in `deploy/`, with
`deploy/README.md` as the install recipe from a blank Ubuntu image up. The game server was a
hand-started `run-server.sh` loop until 2026-09-03; that script is gone, and
starting anything with `setsid nohup` beside its unit duplicates it. Secrets
come from the gitignored `.env` (and `client/server/tester.env`) through
`EnvironmentFile=`, never from the command line. A push to master needs no
hand deploy: the steward deploys a master that is green on its gate and ahead
of the box, once no one is in a game. A client-only change needs no
restart — rebuild the bundle and the next page load has it (the page reloads
itself when it reconnects to a restarted server). Logs are in the journal, not
`var/logs/`.

`var/` is backed up by `deploy/backup-var.sh` on `algomancy-backup.timer`,
daily, fourteen kept; the home box pulls the tarballs nightly (see
`deploy/README.md` § Backups). Before 2026-09-03 nothing backed it up at all.

The UI bundle is `npm --prefix client/ui run build` (it was
`--prefix client/engine run build:ui` before the reorg).

**Every push players can see gets an update line.** The home page shows a
"Recent updates" list, `UPDATES` in `client/ui/updates.ts`. Before you commit
the round, add its entry at the **top** of that array — in the same commit, so
it deploys with the change it describes:

```ts
{ date: '<the day it goes live, YYYY-MM-DD>', kind: 'new' | 'fix' | 'change',
  text: 'One or two plain sentences, a short tweet — what a player will notice.' },
```

Write for a player, not for this repo: what changed at the table, not how (no
rule numbers, ticket ids or file names — `323-recent-updates.test.ts` fails
on `CR 608.2b`, `BL-45`, `CT-12`, `#163`, and on anything over 240 characters or out
of date order). Three unrelated visible changes can be three entries. A push
with nothing a player can see — tests, ledgers, deploy scripts, docs — gets
none.

**One feature is one entry, however many rounds built it.** The list is what
players see on the live site, so it is written for master, not for `staging`:
a push to `staging` adds no line. Work that reaches master after several
staging rounds lands with one line per thing a player would notice (a new
mode, a new screen), dated the day it goes live, never a line per round of
fixes to something they never saw.
