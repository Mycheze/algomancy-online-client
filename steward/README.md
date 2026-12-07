# steward/ — the night worker

An unattended Claude that works through the queues while the owner sleeps:
**one item per run, fresh context every run**, on the home box
(`benshomeserver.local`), never the VPS. It ships what is safe, stages what a
human should see, and writes up what needs a decision, so that a morning
review is a few minutes of `steward/review.sh`.

## The shape

```
 systemd user timer (home box), every 5 min after the last tick ends
   └─ run-once.sh  ── the RUNNER: deterministic bash, owns every side effect
        1. any hour   deploy that was waiting for a quiet server
                      land approved branches (steward-approved/*): rebase → full gate → master → deploy
                      gate master; green and ahead of the VPS → deploy (the owner's own pushes)
                      one card edit (STEWARD_CARD_EDITS=1): apply → full gate → master | the steward's inbox
        2. inside STEWARD_WINDOW (23-08 Prague, or "always"), unless paused / backing off:
                      fetch reports → queue.mjs → ONE `claude -p` (the steward skill)
                      → outcome.json → full gate HERE → policy.mjs → ship | stage
```

| file | what |
|---|---|
| `SKILL.md` | **the process** the agent follows: pick → prove it is real → how deep → rules due diligence → plan → fix → test and break → verdict |
| `run-once.sh` | the runner. The model proposes; this disposes. |
| `queue.mjs` | what may be picked, in order — `node steward/queue.mjs --why` |
| `policy.mjs` | may a diff ship unseen? `node steward/policy.mjs <base> <head>` |
| `hold.txt` | items the steward must leave alone (committed; edit freely) |
| `review.sh` | **the owner's end**, on the laptop |
| `vps-fetch.sh` | the agent's one read-only window onto the live server (game files); with `STEWARD_FETCH_KEY` it uses only the fetch key, answered by `deploy/steward-fetch.sh` |
| `fetch-file.mjs` | downloads an image/PDF the owner sent — `discord.mjs` fetches every link in his messages on arrival; the agent runs it by hand for anything else (curl/wget stay denied) |
| `retro.mjs` | the daily digest of the last day's runs, read off their own transcripts (denials, errors, loops, half-done) — the input to the `retro` item |
| `claude-settings.json` | the agent's permissions: no push, ssh, rsync, curl, sudo, kill, full gate; Monitor/TaskStop for waiting on long commands (this Claude Code has no Grep tool: Bash grep). `git fetch` is not denied there (a denial threw away the whole command chain) — the runner's `GIT_SSH_COMMAND` guard fails it with a message. The runner adds `--add-dir` for `state/` and `logs/`. The skill lives in `steward/` because Claude Code write-protects `.claude/` whatever the settings allow (`.claude/skills/steward/SKILL.md` is a symlink; 2026-11-08) |
| `thermal.sh` | the governor that keeps the box silent (see Install §4) |
| `systemd/` | the user units, and the one root unit (the CPU cap) |

### What ships without the owner (the owner's rule, 2026-11-03; sharpened 2026-11-05)

"Anything but UI flows", on a green full gate the runner ran itself. On
2026-11-05 he woke to ten approval threads, nearly all of them fixes he would
have waved through ("I don't want to manually approve all those things"), so
the line is now drawn at what actually needs him. A **flow** is a screen
added, removed or rebuilt; a fix inside an existing screen (a wording, a
clipped glow, an export that dropped the sideboard) ships. In code
(`policy.mjs`), a `ship` is downgraded to `stage` when the diff:

- adds or deletes a file under `client/ui/` or `client/storybook/` (tests,
  `updates.ts` and `does-lines.json` excepted), or changes more than 250 lines
  of them;
- touches `steward/`, `.claude/`, `deploy/`, `CLAUDE.md`, a `package.json` or
  lockfile, `.gitignore`, `requirements.txt` — except the steward skill's own
  text (`steward/SKILL.md`), which ships up to 150 changed lines, so the
  daily retro can improve the instructions by itself (owner, 2026-11-06);
- deletes a test, removes lines from an append-only file (`sets/index.ts`, the
  CR `ledger.json`, `client/ledgers/settled.jsonl`), or loses non-rules rows
  from the bot corpus (lost rulings);
- changes more than 600 lines outside tests, ledgers and generated rules.

The agent may choose `stage` itself only for the reasons in the skill's §8 (a
flow, a real choice no source settles, a big refactor, its own harness) — not
"wording players read", "no browser could look", a cosmetic A/B, or "someone
should try it on an iPad" (those ship, and go in the night log). A branch the
worker cannot get green twice is archived and retried in a week, never posted.
A deploy that restarts a service waits until no game or challenge
file on the VPS has been written for 10 minutes; a failed health check rolls
the box back to the previous commit and **pauses the steward**. Which services
restart is decided again at deploy time from the range the box actually moves
over (its head to master, the commit it is pinned to), not only from what was
queued. Each restart must be **proved**: the command succeeds and the unit comes
back as a new process (a fresh systemd InvocationID), or the deploy counts as
failed and rolls back. An old process still answering passes any health check,
so a deploy on 2026-12-02 rebuilt the page and left the old game server up
(`steward/test-restart.sh`, in the gate's `test:steward`). And once per master
the runner asks the box whether the game server started before the last commit
to anything it reads; if so it queues a game restart (quiet-server rules as
ever), so a server left stale by any route repairs itself.

A thread that does reach the owner opens on **Needs from you** (one question he
can answer in one reply) and **In short** (plain words: what players saw, what
changes, why it needs him, what yes and no do). No test numbers, file names,
rule numbers or commands; the technical record is the attached file.

### When master itself is red

A red master turns every branch red (the first night, 2026-11-03: one
hand-written path in `vps-fetch.sh`, six items, six red gates). So the runner
gates clean master whenever master moves, at any hour (no Claude is spent;
the governor keeps it silent), into `state/master-gate.json`. Red → a journal row, a webhook note, and
`fix-master` first in the queue; repairs wait. A branch that went red while
master was red is marked `masterRed` and, once master is green, re-gated by the
runner alone (rebase + gate, no Claude) and shipped or staged as the agent
meant — only a branch still red after that reaches the agent as a repair.

### Master the owner pushed

The owner's pushes to master (from the laptop or a cloud session, which cannot
reach the VPS) go live through the runner too. Once master's own gate is green
here, `deploy_master` asks the VPS which commit it is on; if it is behind, the
policy's deploy rules over that range choose the restarts, and the deploy goes
out like any other: after 10 quiet minutes, health-checked, rolled back and the
steward paused on a failure. A rolled-back commit is not retried
(`state/rolled-back-sha`); the next master is. A VPS that is not behind master
(a hand deploy of something else) is left alone. `state/vps-head` caches the
box's commit, so a quiet tick needs no ssh. Pausing the steward pauses this too.

The fetched report rows (`client/ledgers/*.snapshot.jsonl`) belong to the
triage item alone; on any other item the runner puts them back to master's
before it commits or gates.

The code that judges the agent never runs from the tree it worked in:
`policy.mjs` is extracted from `origin/master` at the start of each tick, and
the unit copies `run-once.sh` from `origin/master` too.

### The daily retro (2026-11-06)

Once a day, from the summary hour, the runner writes `state/retro/<day>.md`
(`retro.mjs`, no Claude): every run of the last day ranked by how much it
deserves a look — permission denials, tool errors, commands run over and over,
minutes and turns, a summary that admits stopping short, the owner's replies.
The queue then offers `retro retro-<day>` (after the owner's own asks), and the
agent follows the skill's §15: open the worst transcripts, name the cause, and
fix it in the skill (ships) or in `steward/` (staged for the owner). Why: on
2026-11-06 a card update shipped half done because the run could not download
the new scan; its transcript listed all three denied attempts, and nothing read it.

### Card updates

The designer's card changes reach us as a message in #steward ("Mindburn has a
new version", the scan attached or linked). The skill's §14 is the whole recipe
— scan into `data/cards/`, every field read off it, the scan readers re-run,
engine, tests, challenges, the bot's corpus, the update line — and a short
message is the whole brief. The scan is the authority; algomancer.cc is not
evidence (the bot's daily check against it was retired the same day).

### Card edits (the card editor)

Caleb can also change a card himself, from the client (`client/docs/card-editor.md`).
The game server keeps each request in `var/card-edits/` with FriendlyBot's before and
after pictures, and the runner takes one a tick, at any hour, before the agent's item
(`card_edit_one` in `run-once.sh`; off until the config says `STEWARD_CARD_EDITS=1`).
The request comes down through the fetch key (which can read `var/card-edits/index.json`,
`<id>.json` and `<id>/before|after.jpg`, nothing else there); every step goes back to
Caleb's page as a runner row, over the runner's own ssh. A numbers-or-art edit runs
the apply job (`bot/pipeline/apply_card_edit.py`, fenced like the gate) once master is green, is committed
with its `Card-Edit: <id>` trailer, and takes the same road as any ship: the full gate,
the policy, master, the deploy. Anything else, a picture check that fails, or a red
gate (the branch archived, never staged) becomes `state/inbox/card-<id>.md` with the
pictures and the log beside it, gets a thread in #steward like the owner's own asks,
and is worked by the skill's §14a. The runner's memory of what it handled is
`state/card-edits.json`. Turning it on needs the fetch key's script reinstalled on
the VPS (Install §6, the `sudo install` line), since that copy is root's.

### Rules questions

The skill makes the agent work the CR, the RAQ threads, the designer's Q&A,
the scan and the engine's analogous cards *before* asking, and apply the
"of course, you fool" test: if it can name the source that would make the
owner say "obviously", it is not a question. A real question arrives in the
handoff with both readings, their quoted evidence, and a Discord-ready
version to paste.

## The owner's morning — on Discord

The owner should not have to know a command (2026-11-04). Everything that
waits on him arrives as a post in **#steward**, a private forum in Ben's
Personal Server that only he and the bot can see (`steward/discord.mjs`):

- **one post per item** — only when he is genuinely needed (above): the question, the
  plain-words short version, the full write-up attached, and the "Discord-ready" question as a message of its own, so asking
  the wider server is a forward;
- **📓 night log** — every ship, stage, deploy and red as it happens, and a
  summary every morning (the first tick from 08:00 Prague, `STEWARD_SUMMARY_HOUR`).

- **the inbox** — a plain message of his in the channel (not in a thread) is a
  request, taken like a report: the bot opens a thread on it ("queued"), the
  queue offers it right after triage, and that thread is where the worker asks,
  shows a staged branch, or says it is done (state/inbox/). A ✅ and that
  thread come within a minute, whatever the worker is doing: their own timer
  (`algomancy-steward-inbox.timer`) checks the channel every minute, because the
  tick only reads it when it starts, and a tick can run for hours.

Every post that offers approve ends with a block the runner computes from the
branch itself (never the worker's write-up): the `git diff` totals, the
policy's reasons, and the changed files under `steward/`, `deploy/`,
`.claude/`, any `package.json`/lockfile, `requirements*.txt` and
`.env.example` (policy.mjs's `protected`). A branch that touches one lands
only on **approve protected** (`review.sh approve --protected`): a plain
approve is refused in the thread, and `land_approved` checks again after the
rebase (journal `approved-needs-protected` until he says it).

He replies in the post: **approve** · **reject** <why> · **retry** <why> · or
just answers in words, with screenshots if he likes (they are saved beside the
answer for the worker to look at). **pause** / **resume** in the night log.
Only his messages count (`STEWARD_DISCORD_OWNER`); a ✅ means it was taken.
The runner reads the replies at the start of every tick, any hour, so an
approval starts landing within minutes. `node steward/test-discord.mjs` runs
the whole loop against a fake Discord; the gate runs it with the two
selftests (`npm --prefix client run test:steward`). `test-runner.sh` is not in
the gate: it needs a git remote and the thermal cap, so it runs on the box
(or off it with `STEWARD_TEST_MAIN` and a scratch `STEWARD_TEST_REMOTE`).

Config on the box (`~/.config/algomancy-steward/env`): `STEWARD_DISCORD_TOKEN`
(the bot's token), `STEWARD_DISCORD_FORUM` (the forum's channel id),
`STEWARD_DISCORD_OWNER` (his user id). Unset = the old webhook, if any.

### The same from a terminal

```bash
steward/review.sh                 # what happened, what is waiting
steward/review.sh show CT-424     # the write-up, the commits, the policy's reasons
steward/review.sh try BL-56       # a worktree + the one command to run it locally
steward/review.sh approve CT-424 BL-56      # or: approve --all
steward/review.sh reject BL-58 "the green is on purpose — leave the commit button alone"
steward/review.sh answer CT-435 "one batch: they die together"
steward/review.sh pause | resume
```

A rejection's reason goes into the journal the agent reads at the start of
every run — write it as an instruction. `--retry` lets it have another go.

## Install (home box, once)

Done on 2026-11-03; kept here so it can be redone.

1. User-local toolchain, no sudo: Node at `~/.local/node` (the VPS's version),
   `uv` + Python 3.14, Claude Code (`curl -fsSL https://claude.ai/install.sh | bash`).
2. The worker's own clone: `git clone git@github-steward:Mycheze/algomancy-online-client.git ~/algomancy-steward/repo`
   — `github-steward` is an ssh alias in `~/.ssh/config` for the WRITE deploy
   key `~/.ssh/algomancy_steward` ("algomancy-steward" on GitHub; the box's
   other key is read-only). `npm ci` in `client/engine` and `client/server`,
   `uv venv --python 3.14 .venv && uv pip install -r bot/requirements.txt -r bot/pipeline/requirements.txt`
   (the runner keeps both in step; the pipeline half is what re-reads a card scan and rebuilds the corpus),
   then `steward/review.sh sync-rulings` from the laptop (the rulings export
   is gitignored and the rules due diligence needs it).
3. `claude setup-token` (interactive, on any machine) and put the token in
   `~/.config/algomancy-steward/env` (mode 600):
   ```
   CLAUDE_CODE_OAUTH_TOKEN=…
   STEWARD_MODE=live          # dry = do everything but push and deploy
   STEWARD_WINDOW=23-08        # or "always" — since 2026-11-04 the plan's limit is one weekly budget,
                               # so the owner runs it round the clock and types "pause" in the night log
                               # when he wants the quota for himself
   STEWARD_TZ=Europe/Prague
   STEWARD_WEBHOOK=           # optional: a Discord webhook URL for one line per event
   ```
4. **The one root step — the thermal cap.** The box is an i7-10750H laptop;
   one pinned core at turbo went 46 → 89 °C in 15 s on 2026-11-03. Pinning
   limits how much runs, not how hot a core gets, so `thermal.sh` holds the
   package under 55 °C by moving cpu5/cpu11's frequency ceiling, and the runner
   refuses heavy work if it cannot:
   ```bash
   sudo cp ~/algomancy-steward/repo/steward/systemd/algomancy-steward-cpucap.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now algomancy-steward-cpucap
   ```
5. Units:
   ```bash
   mkdir -p ~/.config/systemd/user ~/algomancy-steward/bin
   cp ~/algomancy-steward/repo/steward/systemd/* ~/.config/systemd/user/
   systemctl --user daemon-reload && systemctl --user enable --now algomancy-steward.timer algomancy-steward-inbox.timer
   ```
   (`loginctl enable-linger bena` is already on, so it runs with nobody logged in.)
6. **The fence** (2026-11-15; off until the config says `STEWARD_SANDBOX=bwrap`).
   On the home box:
   ```bash
   sudo apt install -y bubblewrap && bwrap --ro-bind / / true && echo bwrap works
   STEWARD_SANDBOX=bwrap ~/algomancy-steward/repo/steward/test-runner.sh     # every scenario, fenced; "fence" alone is the proof
   # the read-only fetch key, kept OUTSIDE ~/.ssh (the fence hides ~/.ssh and checks that it does)
   ssh-keygen -t ed25519 -N '' -C steward-fetch -f ~/algomancy-steward/fetch-key
   ssh-keyscan -t ed25519 algomancy.online > ~/algomancy-steward/fetch-key.known_hosts
   ssh-keygen -lf ~/algomancy-steward/fetch-key.known_hosts; ssh algomancy-vps ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub   # the same fingerprint
   # once this change is deployed (the VPS checkout has deploy/steward-fetch.sh); again after any change to it
   ssh algomancy-vps 'sudo install -m 755 -o root -g root ~/Documents/Algomancy/deploy/steward-fetch.sh /usr/local/bin/algomancy-steward-fetch'
   echo "command=\"/usr/local/bin/algomancy-steward-fetch\",restrict $(cat ~/algomancy-steward/fetch-key.pub)" | ssh algomancy-vps 'cat >> ~/.ssh/authorized_keys'
   K="-F /dev/null -i $HOME/algomancy-steward/fetch-key -o IdentitiesOnly=yes -o UserKnownHostsFile=$HOME/algomancy-steward/fetch-key.known_hosts"
   ssh $K bena@algomancy.online var/issues.jsonl | tail -c 200      # a report row
   ssh $K bena@algomancy.online var/accounts.json; ssh $K bena@algomancy.online   # both: steward-fetch: refusing
   printf 'STEWARD_SANDBOX=bwrap\nSTEWARD_FETCH_KEY=%s/algomancy-steward/fetch-key\n' "$HOME" >> ~/.config/algomancy-steward/env
   ```
   (`STEWARD_FETCH_HOST`, default `bena@algomancy.online`, if ssh to the VPS goes elsewhere.)
   Then `tail -f ~/algomancy-steward/logs/runner.log`. **A good tick** looks as
   before — `gate (master) EXIT 0`, `claude exited 0`, a normal verdict — and
   no `FENCE BROKEN`. **A failed one** says `FENCE BROKEN (agent|gate): bwrap: …`
   and `paused`, with the same line in the night log; a fence that runs but is
   too tight shows as `bwrap:` lines in `logs/run-*.err` or "Read-only file
   system" in `logs/run-*.jsonl`. **Rollback:** delete the `STEWARD_SANDBOX`
   line and say **resume** in the night log; the fetch key goes by deleting its
   line from the VPS's `~/.ssh/authorized_keys`. Known costs: claude no longer
   updates itself inside the fence (`claude update` by hand), the gate's
   `/tmp` is RAM inside `MemoryMax=8G`, and the type-strip cache starts cold
   every gate.

## Things that are not what they look like

- **`steward/*` and `steward-approved/*` are the only branches besides master
  that may exist.** They are pending review, not unlanded rounds. A landed or
  rejected one is archived at `refs/archive/steward/<item>` and deleted, as is
  one a later run shipped (2026-11-10) — and so
  is an approved one whose item already shipped another way (a repair run that
  re-applied it): the runner journals `landed-elsewhere` instead of rebasing it
  onto its own landed patch and queueing the same repair every tick (BL-68).
- **Shipping an item does not take it off the queue; closing it does.** One that
  shipped and is still open goes behind everything else, and after three ships
  in a day it is left until tomorrow. Without that, BL-10 (polish, open-ended on
  purpose) took 16 runs in a row on 2026-11-09/10. The first thing to raise if
  the owner wants more polish is `SHIP_LIMIT` in `queue.mjs`.
- **No ticket is parked in silence.** A BL with open `asks` is offered as
  `ask BL-N` after the ready work; its run puts the asks to the owner as a
  thread, and his reply resumes it. `queue.mjs --why` names every BL it leaves
  out and why (XL, an open dep, held, waiting on him). When one of the owner's
  own reports is settled on master, the night log says so in his words.
- **An approval is of the change, not of a commit.** When an approved branch
  conflicts with master, the repair run's green result replaces the approved
  tip (journal `approved-repaired`) and lands on the next tick — it is not
  staged and asked for again — as long as it touches no file the approved
  change did not; one that does is new work and goes back to the owner. An
  approval is a forced push, so a re-approval also replaces a stale tip (BL-71:
  BL-61 was approved once and asked for three times on 2026-11-07).
- **The agent never runs the full gate**; the runner does, once per item, on
  one pinned, frequency-governed core. The box must stay silent — that is the
  owner's one hard requirement for it — so the gate is slow there, and that is fine.
- **What the agent and the gate can reach.** Both start from an allow-listed
  environment (`SAFE_ENV` in `run-once.sh`: no Discord token, no ssh agent;
  only the agent gets the Claude token) with git over ssh refusing. Without
  the fence that is all: they run as `bena`, and the box's keys, the config
  file and every other process's environment are one `cat` away — rails, not a
  sandbox. With **`STEWARD_SANDBOX=bwrap`** in the config, both run inside
  bubblewrap (`fenced` in `run-once.sh`), and the UI build before the agent too:

  | | the agent | the gate (and the UI builds) |
  |---|---|---|
  | `/usr`, `/etc`, the toolchain in `~/.local` (node, claude, uv's Python), `~/.gitconfig` | read | read |
  | the rest of `/home` — `~/.ssh`, the config, `~/.claude*`, backups, other checkouts | **empty** | **empty** |
  | the clone | write (its `.git/config`, `info/`, `hooks/` read-only) | write, but `.git` read-only |
  | `node_modules`, `.venv` | read | read |
  | `state/`, `logs/` · `bin/` · `outbox/` | read · read · write | — · read · — |
  | `/tmp` | its own, empty | its own, empty |
  | processes, `/sys`, `/run/user` (the ssh agent, the session bus) | only its own · none · none | same |
  | network | yes (the Claude API) | **none** (loopback only) |
  | the fetch key (below) | read, when set | — |

  The fence is checked at the start of every tick: a fence that cannot hide
  the config or `~/.ssh`, or cannot run node, git and claude, logs `FENCE
  BROKEN`, says so in the night log and **pauses** — it never falls back to
  running unfenced. Still open under it: the agent shares the box's network,
  so it can reach services listening on the box's own loopback and abstract
  sockets; the runner's own steps (the report fetch, `retro.mjs`, the
  deploy's build on the VPS) run master's code unfenced; and the guard
  (`fingerprint`) and the denied commands in `claude-settings.json` stay, as
  the second line.
- **Game files come down through their own key.** `vps-fetch.sh` with
  `STEWARD_FETCH_KEY` set uses only that key, which the VPS answers with
  `deploy/steward-fetch.sh` (a forced command): one file from the allowed list
  (games, challenge runs, the report journals, card-edit requests) to stdout, nothing else — no
  shell, no `accounts.json`, no `.env`, no link out of `var/`. The VPS runs a
  root-owned copy in `/usr/local/bin`, not the checkout's, so no commit (the
  steward's or one you approved) changes what the key can read until you
  install it again; `deploy/` is protected besides. Unset, `vps-fetch.sh` uses
  `scp` and `~/.ssh/config` as before — which inside the fence do not exist.
- The worker keeps its state in `~/algomancy-steward/state`, outside the
  repo: `journal.jsonl` (append-only, one row per event, the agent's memory),
  `handoffs/`, `answers/`, `redgate/`, `outcomes/`, and the flags `paused`,
  `backoff-until`, `pending-deploy`. It is **the runner's**: the agent reads it
  and writes only `~/algomancy-steward/outbox` (`outcome.json`, `handoffs/`,
  notes, downloads), whose verdict and handoff the runner copies in after the
  run. The agent is not given `state/` with `--add-dir` and its settings deny
  edits there, in `bin/`, the clone's `.git/` and the config. Because its Bash
  still runs as the same user, the runner hashes `state/`, its judged copies in
  `bin/`, the config, the clone's git config and remote refs before the run and
  compares after: any change → the verdict is discarded, the work is staged,
  the journal says `tampered`, the steward pauses and the night log says why
  (the git config, config file and refs are put back first). While a tick holds
  `state/lock`, the inbox timer only acknowledges (✅ and the thread) and keeps
  ids in `state/discord-inbox.json`; the request is written from Discord after
  the tick. A `review.sh` write during a run reads as tampering too: resume.
