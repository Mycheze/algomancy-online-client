#!/usr/bin/env bash
# The steward's runner — ONE tick of the night worker, on the home box.
#
# systemd (steward/systemd/algomancy-steward.timer) runs this a few minutes
# after the last run ended, forever. Each tick:
#
#   1. mechanics, any hour, no Claude:  a deploy that was waiting for a quiet
#      server; branches the owner approved (steward-approved/*) → rebase, gate,
#      master, deploy; one card edit from the card editor (STEWARD_CARD_EDITS=1):
#      apply → gate → master, or the steward's inbox
#   2. inside the night window only:    fetch reports → build the queue → one
#      fresh `claude -p` running the steward skill on ONE item → read its
#      verdict → run the full gate HERE → apply steward/policy.mjs → ship
#      (master + deploy when no one is in a game) or stage (steward/<item>)
#
# The model proposes; this script disposes. Claude never pushes, deploys or
# restarts anything — it cannot (its ssh for git is a guard that refuses, and
# its settings deny ssh/scp/push), and it does not need to.
#
# Config: ~/.config/algomancy-steward/env (see steward/README.md).
# State:  ~/algomancy-steward/state  (journal, handoffs, answers, queue, flags)
#
# ⚠ systemd runs a COPY of this file (~/algomancy-steward/bin/run-once.sh,
# refreshed from the clone at the start of every tick), because a run resets the
# clone to origin/master and bash reads a script as it executes it.

set -uo pipefail

ROOT="${STEWARD_ROOT:-$HOME/algomancy-steward}"
REPO="$ROOT/repo"
STATE="$ROOT/state"
LOGS="$ROOT/logs"
BIN="$ROOT/bin"
CONF="${STEWARD_CONF:-$HOME/.config/algomancy-steward/env}"
mkdir -p "$STATE"/{handoffs,answers,redgate,outcomes,inbox,handoffs/done,answers/done} "$LOGS" "$BIN"
# the agent's only writable state (outcome.json, handoffs/, notes); $STATE is the runner's. Made every
# tick, which is the whole migration: nothing in $STATE moves.
OUTBOX="$ROOT/outbox"; mkdir -p "$OUTBOX/handoffs"

[ -f "$CONF" ] && { set -a; . "$CONF"; set +a; }
: "${STEWARD_TZ:=Europe/Prague}"
: "${STEWARD_WINDOW:=23-08}"          # local hours [start,end) in which Claude may run, or "always"
: "${STEWARD_SUMMARY_HOUR:=8}"        # the morning summary posts at the first tick from this local hour
: "${STEWARD_MODE:=dry}"              # dry = never touch master, a branch or the VPS (work goes to refs/steward-dry/*); live = for real
: "${STEWARD_MODEL:=opus}"
: "${STEWARD_RUN_HOURS:=4}"           # one item's hard cap
: "${STEWARD_GATE_MIN:=120}"
: "${STEWARD_CARDEDIT_MIN:=240}"      # the card edit's apply job: four scan readers over every scan, ~14 min on the laptop
: "${STEWARD_IDLE_MIN:=10}"           # a game file touched this recently = someone is playing
# TEST SEAMS, and nothing else: steward/test-runner.sh swaps in a stub Claude and a stub gate
: "${STEWARD_CLAUDE_BIN:=claude}"
: "${STEWARD_GATE_CMD:=npm --prefix $REPO/client run check}"
: "${STEWARD_FETCH_CMD:=node $REPO/client/engine/scripts/fetch-reports.mjs}"
# …and for the card editor's step: how a var/card-edits file comes down, and the apply job
: "${STEWARD_CARDEDIT_FETCH:=bash $REPO/steward/vps-fetch.sh}"
: "${STEWARD_CARDEDIT_APPLY:=$REPO/.venv/bin/python $REPO/bot/pipeline/apply_card_edit.py}"
VPS=algomancy-vps
VREPO=/home/bena/Documents/Algomancy
SITE=https://algomancy.online
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"

# What a child that runs agent-written code (the agent, the gate) may see: these, LC_*, and what the
# call adds. The config's secrets and the ssh agent stay with the runner. Tests set their own ALGO_*;
# the two knobs here are the only ones they read from outside, and NODE_OPTIONS is extended by check.mjs.
SAFE_ENV=(PATH HOME USER LOGNAME SHELL LANG LANGUAGE TERM TMPDIR TZ NODE_OPTIONS ALGO_TEST_WAIT_MS ALGO_TEST_STARTUP_MS)
scrubbed() { # [NAME=value …] cmd …
  local -a e=(); local n
  for n in "${SAFE_ENV[@]}" $(compgen -v LC_); do [ -n "${!n+x}" ] && e+=("$n=${!n}"); done
  env -i "${e[@]}" "$@"
}

# The fence (STEWARD_SANDBOX=bwrap; unset = `scrubbed` alone, as before). The agent and the gate see
# /usr and /etc read-only, an EMPTY /home but for the toolchain, their own processes only (not the
# runner's /proc/*/environ), no /sys (the cap files are bena's), no /run/user (the session bus starts
# units). They write the clone (the gate: not .git) and a private /tmp; the agent also the outbox, and
# it alone has the network. STEWARD_FENCE_RO = more read-only paths (a toolchain elsewhere, e.g. nvm).
fenced() { # agent|gate [NAME=value …] cmd …
  local role="$1" d r; shift
  [ -n "${STEWARD_SANDBOX:-}" ] || { scrubbed "$@"; return; }
  [ "$STEWARD_SANDBOX" = bwrap ] || { echo "unknown STEWARD_SANDBOX=$STEWARD_SANDBOX" >&2; return 97; }
  local -a e=() b=(--unshare-all --die-with-parent --new-session --ro-bind /usr /usr --ro-bind /etc /etc --proc /proc
    --dev /dev --tmpfs /tmp --tmpfs /var/tmp --tmpfs /run --tmpfs /home --dir "$HOME")
  while [[ "${1:-}" == [A-Za-z_]*=* ]]; do e+=("$1"); shift; done
  for d in bin sbin lib lib32 lib64 libx32; do
    if [ -L "/$d" ]; then b+=(--symlink "$(readlink "/$d")" "/$d"); elif [ -d "/$d" ]; then b+=(--ro-bind "/$d" "/$d"); fi
  done
  for d in "$HOME"/{.local/node,.local/bin,.local/share/claude,.local/share/uv,.gitconfig,.config/git} ${STEWARD_FENCE_RO:-}; do
    b+=(--ro-bind-try "$d" "$d"); done
  b+=(--bind "$REPO" "$REPO" --ro-bind "$BIN" "$BIN" --chdir "$REPO")
  for d in "$REPO"/client/*/node_modules "$REPO"/.venv; do [ -e "$d" ] && r=$(readlink -f "$d") && b+=(--ro-bind "$r" "$r"); done
  # a --reference clone (the test runner's) borrows its objects from another checkout
  while read -r d; do [[ "$d" == /*/objects ]] && b+=(--ro-bind-try "$d" "$d"); done < <(cat "$REPO/.git/objects/info/alternates" 2>/dev/null)
  if [ "$role" = agent ]; then
    r=$(readlink -f /etc/resolv.conf); [[ "$r" == /run/* ]] && b+=(--ro-bind-try "${r%/*}" "${r%/*}")
    b+=(--share-net --ro-bind "$REPO/.git/config" "$REPO/.git/config" --ro-bind-try "$REPO/.git/info" "$REPO/.git/info"
      --ro-bind-try "$REPO/.git/hooks" "$REPO/.git/hooks" --ro-bind "$STATE" "$STATE" --ro-bind "$LOGS" "$LOGS" --bind "$OUTBOX" "$OUTBOX")
    # the read-only fetch key (steward/README.md): the VPS answers it with one allowed file and nothing else
    [ -n "${STEWARD_FETCH_KEY:-}" ] && b+=(--ro-bind "$STEWARD_FETCH_KEY" "$STEWARD_FETCH_KEY"
      --ro-bind "$STEWARD_FETCH_KEY.known_hosts" "$STEWARD_FETCH_KEY.known_hosts")
  # the gate: .git read-only but for worktrees/ (the replay tool's tests check a game out at its own commit)
  else mkdir -p "$REPO/.git/worktrees"; b+=(--ro-bind "$REPO/.git" "$REPO/.git" --bind "$REPO/.git/worktrees" "$REPO/.git/worktrees"); fi
  scrubbed "${e[@]}" TMPDIR=/tmp PYTHONPYCACHEPREFIX=/tmp/pyc DISABLE_AUTOUPDATER=1 bwrap "${b[@]}" -- "$@" 9>&-
}
# Never unfenced when the fence is asked for: a fence that cannot hide the config, or cannot run node
# and git, pauses the steward and says so.
fence_check() {
  [ -n "${STEWARD_SANDBOX:-}" ] && [ ! -f "$STATE/paused" ] || return 0   # paused: said once, nothing runs anyway
  local r err
  for r in agent gate; do
    err=$(fenced $r sh -c '! test -e "$1" && ! test -e "$HOME/.ssh" && { ! test -L "$3" || "$3" -c 0; } &&
      for c in node npm git "$2"; do command -v "$c" >/dev/null || exit 1; done' _ "$CONF" "$STEWARD_CLAUDE_BIN" "$REPO/.venv/bin/python" 2>&1) && continue
    err="${err:-the config or ~/.ssh is visible inside, or node, npm, git, claude or the venv python is missing}"
    log "FENCE BROKEN ($r): $err"; notify "⚠ the steward's fence is broken, so it is paused and nothing ran unfenced: $r: $err"
    touch "$STATE/paused"; return 1
  done
}

TS="$(date -u +%Y%m%dT%H%M%SZ)"
log() { echo "[$(date -u +%FT%TZ)] $*" | tee -a "$LOGS/runner.log" >&2; }

# one JSON row per event, the agent's queue reads the last word per item
journal() { # journal item outcome [key=value …]   (values are strings; json= for raw JSON)
  local item="$1" outcome="$2"; shift 2
  local args=(--arg ts "$(date -u +%FT%TZ)" --arg item "$item" --arg outcome "$outcome")
  local expr='{ts:$ts,item:$item,outcome:$outcome}'
  for kv in "$@"; do
    local k="${kv%%=*}" v="${kv#*=}"
    if [[ "$k" == json_* ]]; then k="${k#json_}"; args+=(--argjson "$k" "$v"); else args+=(--arg "$k" "$v"); fi
    expr="$expr + {$k:\$$k}"
  done
  jq -cn "${args[@]}" "$expr" >> "$STATE/journal.jsonl"
}

# the owner hears through the #steward forum's night log (steward/discord.mjs); the webhook is the fallback
discord() { STEWARD_REPO="$REPO" STEWARD_STATE="$STATE" node "$BIN/discord.mjs" "$@"; }
notify() {
  discord log "🛠 $*" 2>>"$LOGS/runner.log" && return 0
  [ -n "${STEWARD_WEBHOOK:-}" ] || return 0
  jq -cn --arg c "🛠 steward: $*" '{content:$c[0:1900]}' \
    | curl -fsS -m 15 -H 'content-type: application/json' -d @- "$STEWARD_WEBHOOK" >/dev/null || true
}

slug() { echo "$1" | sed -E 's/^#/report-/; s/[^A-Za-z0-9._-]+/-/g; s/^-+|-+$//g' | cut -c1-60; }

# no hooks: the agent can write .git/hooks, and the runner's git runs with the runner's keys
g() { git -C "$REPO" -c core.hooksPath=/dev/null "$@"; }

in_hours() { # start end → is the local hour in [start,end)?
  local h start=$1 end=$2; h=$((10#$(TZ="$STEWARD_TZ" date +%H)))
  if [ "$start" -le "$end" ]; then [ "$h" -ge "$start" ] && [ "$h" -lt "$end" ]
  else [ "$h" -ge "$start" ] || [ "$h" -lt "$end" ]; fi
}
# "always" (owner, 2026-11-04: the plan's limit became one weekly budget, so the
# nightly window no longer protects anything; he pauses it from Discord when he
# wants the quota for himself)
in_window() { [ "$STEWARD_WINDOW" = always ] && return 0; in_hours $((10#${STEWARD_WINDOW%-*})) $((10#${STEWARD_WINDOW#*-})); }

# ── trusted copies ──────────────────────────────────────────────────────────
# The agent works in $REPO and may edit anything there, steward/ included. So
# the code that JUDGES its work never runs from the tree it just left: policy.mjs
# comes from origin/master, extracted before the agent starts. (run-once.sh
# itself is extracted from origin/master by the unit's ExecStartPre.)
trust() {
  # one commit per tick, held in memory: trust runs again after the agent, which can write $BIN and refs
  TRUSTED="${TRUSTED:-$(g rev-parse origin/master)}"
  g show "$TRUSTED:steward/policy.mjs" > "$BIN/policy.mjs" || { log "cannot extract policy.mjs from origin/master"; exit 1; }
  # the owner's channel: it decides what an owner message means, so it is judged code too.
  # fetch-file.mjs first: discord.mjs imports it (the links he sends are downloaded on arrival)
  g show "$TRUSTED:steward/fetch-file.mjs" > "$BIN/fetch-file.mjs" 2>/dev/null || rm -f "$BIN/fetch-file.mjs"
  g show "$TRUSTED:steward/discord.mjs" > "$BIN/discord.mjs" 2>/dev/null || rm -f "$BIN/discord.mjs"
  # the exit trap runs this copy
  [ -f "$BIN/thermal.sh" ] && g show "$TRUSTED:steward/thermal.sh" > "$BIN/thermal.sh" && chmod +x "$BIN/thermal.sh"
  # git over ssh for the agent AND the gate (which runs the agent's tests): a refusal, every tick
  cat > "$BIN/git-ssh-guard" <<'EOF'
#!/bin/sh
echo "steward: no git network access inside a run (the runner fetched just before you started: origin/* is current; push is the runner's job)" >&2; exit 1
EOF
  chmod +x "$BIN/git-ssh-guard"
}

# ── the owner's replies on Discord → the same actions as steward/review.sh ──
discord_sync() {
  [ -f "$BIN/discord.mjs" ] || return 0
  local acts verb item why approved=0
  acts=$(discord sync 2>>"$LOGS/runner.log") || log "discord sync failed (see the lines above)"
  [ -n "$acts" ] || return 0
  while read -r verb item why; do
    case "$verb" in
      approve)
        if [ "$STEWARD_MODE" = live ]; then
          # forced and atomic (BL-71): a re-approval replaces a stale approved tip, and a refused
          # update never deletes the staged branch it was copying
          # (an "approve protected" after a plain approve has no staged branch left: its row is the act)
          g rev-parse -q --verify "origin/steward/$item" >/dev/null \
            && g push -q --atomic origin "+refs/remotes/origin/steward/$item:refs/heads/steward-approved/$item" ":refs/heads/steward/$item" && approved=1
        else log "DRY: would approve $item"; fi
        journal "$item" approved by=owner via=discord note="$why"; log "approved on Discord: $item${why:+ ($why)}" ;;
      reject|retry)
        if [ "$STEWARD_MODE" = live ] && g rev-parse -q --verify "origin/steward/$item" >/dev/null; then
          g push -q origin "refs/remotes/origin/steward/$item:refs/archive/steward/$item" ":refs/heads/steward/$item"
        fi
        mv -f "$STATE/handoffs/$item.md" "$STATE/handoffs/done/" 2>/dev/null; rm -f "$STATE/redgate/$item.json"
        journal "$item" "$([ "$verb" = retry ] && echo rejected-retry || echo rejected)" note="$why" by=owner via=discord
        log "$verb on Discord: $item — $why" ;;
      pause)  touch "$STATE/paused"; log "paused from Discord" ;;
      resume) rm -f "$STATE/paused" "$STATE/backoff-until"; log "resumed from Discord" ;;
    esac
  done <<<"$acts"
  [ $approved = 1 ] && g fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*'
  return 0
}

# a staged branch the owner must look at always has a handoff — it is what the
# Discord post (and review.sh status) is made from
ensure_handoff() { # item needs [detail]
  local f="$STATE/handoffs/$(slug "$1").md"
  [ -f "$f" ] && return 0
  local title summary row
  title=$(jq -r '.title // empty' "$STATE/outcome.json" 2>/dev/null)
  summary=$(jq -r '.summary // empty' "$STATE/outcome.json" 2>/dev/null)
  # the re-gate has no outcome.json of its own: the item's write-up is its last journal
  # row with a summary (2026-11-05: CT-427 and CT-429 were posted as "staged branch"
  # with nothing under "What I found")
  if [ -z "$title$summary" ]; then
    # the item's own write-up, not a later repair's ("the branch went red in …")
    row=$(jq -sc --arg i "$(slug "$1")" 'map(select(.item == $i and (.summary // "") != "")) | (map(select((.title // "") | test("repair"; "i") | not)) | last) // last' "$STATE/journal.jsonl" 2>/dev/null)
    title=$(jq -r '.title // empty' <<<"${row:-null}"); summary=$(jq -r '.summary // empty' <<<"${row:-null}")
  fi
  printf '# %s — %s\n\n**Needs from you:** %s\n\n## In short\n%s\n\n## Details\nBranch `steward/%s`.%s\n' \
    "$1" "${title:-a staged change}" "$2" "${summary:-(the worker left no write-up — reply **reject** and it will be redone)}" "$(slug "$1")" "${3:+ $3}" > "$f"
}
policy() { (cd "$REPO" && node "$BIN/policy.mjs" "$@"); }

# ── master's own gate ───────────────────────────────────────────────────────
# $STATE/master-gate.json = {sha, rc, log, failures[]} for the last master sha
# gated. A red master turns every branch red, so the queue puts `fix-master`
# first and holds repairs until it is green (2026-11-03: one hand-written path
# in steward/ made every one of the night's six gates red).
MG="$STATE/master-gate.json"
mg_record() { # sha rc log
  local fails='[]'
  [ "$2" != 0 ] && [ -f "$3" ] && fails=$(grep -E '^not ok' "$3" | sed -E 's/^not ok [0-9]+ - //' | head -20 | jq -Rsc 'split("\n")|map(select(length>0))')
  jq -cn --arg s "$1" --argjson rc "$2" --arg l "$3" --argjson f "$fails" --arg ts "$(date -u +%FT%TZ)" \
    '{sha:$s,rc:$rc,log:$l,failures:$f,ts:$ts}' > "$MG"
}
mg_red_at() { [ -f "$MG" ] && [ "$(jq -r .sha "$MG")" = "$1" ] && [ "$(jq -r .rc "$MG")" != 0 ]; }
mg_green_at() { [ -f "$MG" ] && [ "$(jq -r .sha "$MG")" = "$1" ] && [ "$(jq -r .rc "$MG")" = 0 ]; }

master_gate() { # make $MG describe origin/master; 0 = green
  local sha glog rc; sha=$(g rev-parse origin/master)
  if [ -f "$MG" ] && [ "$(jq -r .sha "$MG")" = "$sha" ]; then mg_green_at "$sha"; return; fi
  clean_tree origin/master
  governor_on || return 1
  deps
  glog=$(gate master); rc=$?
  mg_record "$sha" "$rc" "$glog"
  if [ $rc -ne 0 ]; then
    log "master $(g rev-parse --short "$sha") is RED: $(jq -r '.failures|join(" | ")' "$MG" | cut -c1-300)"
    journal master master-red sha="$sha" gate="$glog"
    notify "master $(g rev-parse --short "$sha") is red on its own gate — fix-master goes first tonight: $(jq -r '.failures[0] // "see the log"' "$MG")"
    return 1
  fi
  log "master $(g rev-parse --short "$sha") is green"
  # a fix-master the owner (or a ship) resolved: the next red master may be offered again
  local last; last=$(jq -r 'select(.item=="fix-master")|.outcome' "$STATE/journal.jsonl" 2>/dev/null | tail -1)
  [ -n "$last" ] && [ "$last" != resolved ] && journal fix-master resolved sha="$sha"
  return 0
}

# ── master the runner did not push: put it live ─────────────────────────────
# The owner's own pushes (cloud sessions among them) cannot reach the VPS, so a
# master that is green on its own gate here and ahead of the box goes out through
# try_deploy: the idle wait, the health check, the rollback. A rolled-back commit
# is never retried; the next master is. A box that is not behind is left alone.
deploy_master() {
  local sha vh pol why n f
  sha=$(g rev-parse origin/master)
  mg_green_at "$sha" || return 0
  # once per master: is the game server older than the code it serves? Then it restarts, quietly
  if [ "$(cat "$STATE/game-checked-sha" 2>/dev/null)" != "$sha" ]; then
    f=$(vps "$(game_stale_cmd "$VREPO")" 2>/dev/null) || { log "deploy-master: VPS unreachable, will retry"; return 0; }
    echo "$sha" > "$STATE/game-checked-sha"
    if [ "$f" = STALE ]; then
      log "deploy-master: the game server started before the code it serves last changed — restarting it"
      want_deploy true false "the game server was older than the code on the box"
    fi
  fi
  for f in "$VH" "$STATE/rolled-back-sha" "$STATE/master-deploy-queued"; do
    [ "$(cat "$f" 2>/dev/null)" = "$sha" ] && return 0
  done
  vh=$(vps "git -C $VREPO rev-parse HEAD" 2>/dev/null) || { log "deploy-master: VPS unreachable, will retry"; return 0; }
  echo "$vh" > "$VH"
  [ "$vh" = "$sha" ] && return 0
  if ! g merge-base --is-ancestor "$vh" "$sha" 2>/dev/null; then
    echo "$sha" > "$STATE/master-deploy-queued"
    log "deploy-master: the VPS is on $vh, not behind master $(g rev-parse --short "$sha") — left alone"; return 0
  fi
  pol=$(policy "$vh" "$sha") || { log "deploy-master: the policy could not run"; return 0; }
  echo "$sha" > "$STATE/master-deploy-queued"
  if [ "$(jq -r .deploy.needed <<<"$pol")" != true ]; then
    log "deploy-master: master $(g rev-parse --short "$sha") changes nothing the box serves"; return 0
  fi
  n=$(g rev-list --count "$vh..$sha")
  why="master $(g rev-parse --short "$sha") ($n commit$([ "$n" = 1 ] || echo s), last: $(g log -1 --format=%s "$sha" | cut -c1-80))"
  log "deploy-master: $why"
  want_deploy "$(jq .deploy.restartGame <<<"$pol")" "$(jq .deploy.restartBot <<<"$pol")" "$why"
}

# ── the fetched report snapshot belongs to triage alone ─────────────────────
# fetch-reports writes the server's new rows into client/ledgers/*.snapshot.jsonl.
# Committed by any other item (the runner's own "uncommitted work" commit swept
# them in on 2026-11-03), they turn ledgers/tickets.test red on that branch.
restore_fetched() { # item start_sha
  [ "$1" = triage ] && return 0
  [ -s "$STATE/fetched.txt" ] || return 0
  local f changed=0
  while read -r f; do
    [ -n "$f" ] || continue
    if ! g diff --quiet "$2" -- "$f" 2>/dev/null; then g checkout -q "$2" -- "$f" && changed=1; fi
  done < "$STATE/fetched.txt"
  if [ $changed = 1 ] && ! g diff --cached --quiet; then
    g commit -qm "steward: the fetched report snapshot goes back to master's" \
      -m "Only a triage run settles new report rows; on any other branch they turn ledgers/tickets.test red."
  fi
}

# ── red only because master was: re-gate, no Claude ─────────────────────────
# A redgate entry with masterRed=true was gated while master's own gate was red.
# Once master is green it gets one mechanical rebase + gate; green → it goes
# where the agent meant it to (ship through the policy, or stage); still red →
# masterRed is cleared and the agent's repair line takes over.
regate_master_red() {
  local f item sha intent glog rc pol
  for f in "$STATE"/redgate/*.json; do
    [ -e "$f" ] || continue
    [ "$(jq -r '.masterRed // false' "$f")" = true ] || continue
    item=$(jq -r .item "$f"); sha=$(jq -r '.sha // empty' "$f"); intent=$(jq -r '.intent // "stage"' "$f")
    # an owner answer the worker has not read yet may change the work: never ship over it
    # (2026-11-04: his CT-428 reply added a case the branch had to be checked against)
    [ -f "$STATE/answers/$(slug "$item").md" ] && intent=stage
    [ -n "$sha" ] || sha=$(g rev-parse -q --verify "$(jq -r .branch "$f")") || { jq '.masterRed=false' "$f" > "$f.t" && mv "$f.t" "$f"; continue; }
    governor_on || return 0
    log "re-gating $item (red while master was red) on green master"
    clean_tree "$sha"
    if ! g rebase -q origin/master >/dev/null 2>&1; then
      g rebase --abort; jq '.masterRed=false' "$f" > "$f.t" && mv "$f.t" "$f"; log "$item: rebase conflicts — left for a repair"; continue
    fi
    glog=$(gate "$(slug "$item")-regate"); rc=$?
    if [ $rc -ne 0 ]; then
      jq --arg l "$glog" --arg s "$(g rev-parse HEAD)" '.masterRed=false | .log=$l | .sha=$s' "$f" > "$f.t" && mv "$f.t" "$f"
      journal "$(slug "$item")" gate-red branch="$(jq -r .branch "$f")" gate="$glog" note="still red on a green master — a repair is queued"
      continue
    fi
    rm -f "$f"
    pol=$(policy origin/master HEAD)
    local final branch=""
    if [ "$intent" = ship ] && [ "$(jq -r .verdict <<<"$pol")" = ship ] && ship_head "$item" >/dev/null; then
      final=shipped
      [ "$STEWARD_MODE" = live ] && g push -q origin ":refs/heads/steward/$(slug "$item")" 2>/dev/null
      # it is on master: whatever its handoff asked of the owner is answered
      mv -f "$STATE/handoffs/$(slug "$item").md" "$STATE/handoffs/done/" 2>/dev/null
    else
      branch=$(stage_head "$item"); final=staged
      rm -f "$STATE/outcome.json"   # ensure_handoff must not borrow tonight's verdict for an older branch
      ensure_handoff "$item" "OK to put this live? Reply **approve**, or say what to change." "Re-gated green once master was. $(jq -r '.reasons|join("; ")' <<<"$pol")"
    fi
    [ "$STEWARD_MODE" != live ] && final="dry-$final"
    journal "$(slug "$item")" "$final" branch="$branch" gate="$glog" policy="$(jq -r '.reasons|join("; ")' <<<"$pol")" sha="$(g rev-parse --short HEAD)" note="re-gated green once master was"
    notify "$item → $final (re-gated once master went green)${branch:+ (branch $branch)}"
  done
}

# seconds until the window closes (for the run's timeout)
window_left() {
  [ "$STEWARD_WINDOW" = always ] && { echo 999999; return; }
  local end=$((10#${STEWARD_WINDOW#*-})) now endts
  now=$(date +%s)
  endts=$(TZ="$STEWARD_TZ" date -d "today $end:00" +%s)
  [ "$endts" -le "$now" ] && endts=$(TZ="$STEWARD_TZ" date -d "tomorrow $end:00" +%s)
  echo $((endts - now))
}

clean_tree() { # back to a pristine detached origin/master; ignored files (node_modules, .venv, var) survive
  g rebase --abort >/dev/null 2>&1; g merge --abort >/dev/null 2>&1
  g checkout -q --detach "${1:-origin/master}" && g reset -q --hard && g clean -fdq
}

# keep deps in step with the lockfiles
deps() {
  # bot/pipeline/requirements.txt too (2026-11-06): without PyMuPDF and numpy the worker could not
  # rebuild the bot's corpus or re-read a card scan, so a card update shipped half done
  local h; h=$(cat "$REPO"/client/engine/package-lock.json "$REPO"/client/server/package-lock.json "$REPO"/bot/requirements.txt "$REPO"/bot/pipeline/requirements.txt | sha1sum | cut -c1-12)
  [ "$(cat "$STATE/.deps" 2>/dev/null)" = "$h" ] && return 0
  log "deps changed → npm ci / pip install"
  npm --prefix "$REPO/client/engine" ci --no-audit --no-fund >>"$LOGS/deps.log" 2>&1 \
    && npm --prefix "$REPO/client/server" ci --no-audit --no-fund >>"$LOGS/deps.log" 2>&1 \
    && VIRTUAL_ENV="$REPO/.venv" uv pip install -q -r "$REPO/bot/requirements.txt" -r "$REPO/bot/pipeline/requirements.txt" >>"$LOGS/deps.log" 2>&1 \
    && echo "$h" > "$STATE/.deps"
}

# the whole gate, here, once. echoes the log path; returns its exit status
gate() {
  local tag="$1" glog="$LOGS/gate-$TS-$1.log" rc
  log "gate ($tag) → $glog"
  # agent-written code: no secrets, no ssh agent, and git over ssh refuses (a rail, not a sandbox)
  fenced gate GIT_SSH_COMMAND="$BIN/git-ssh-guard" npm --prefix "$REPO/client/ui" run build >/dev/null 2>&1
  fenced gate GIT_SSH_COMMAND="$BIN/git-ssh-guard" timeout "$((STEWARD_GATE_MIN * 60))" bash -c "$STEWARD_GATE_CMD" >"$glog" 2>&1; rc=$?
  echo "EXIT $rc" >>"$glog"
  log "gate ($tag) EXIT $rc"
  echo "$glog"; return $rc
}

# ── deploy ─────────────────────────────────────────────────────────────────
vps() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$VPS" "$@"; }
VH="$STATE/vps-head"   # the commit the VPS was last seen on: a cache, so a quiet tick needs no ssh

# restart each unit and prove it took: the restart must succeed and the unit come back as a NEW
# process (systemd gives every start a fresh InvocationID). An old process still answering passes
# any health check, which is how a deploy once rebuilt the page and left the old game server up.
# Prints why, and fails, on the first unit that did not restart.
restart_units() { # unit...
  local u before after
  for u in "$@"; do
    before=$(vps "systemctl show -p InvocationID --value $u") || { echo "could not read $u before restarting it"; return 1; }
    vps "sudo -n systemctl restart $u" >/dev/null 2>&1 || { echo "the restart of $u was refused or failed"; return 1; }
    after=$(vps "systemctl show -p InvocationID --value $u") || { echo "could not read $u after restarting it"; return 1; }
    if [ -z "$after" ] || [ "$after" = "$before" ]; then echo "$u is still the process from before the restart"; return 1; fi
  done
}

# the box-side test for a game server older than its code: the last commit to anything it reads
# (policy.mjs restartGame's paths) is newer than the unit's last start. Prints STALE or nothing.
game_stale_cmd() { # repo
  printf '%s' "s=\$(date -d \"\$(systemctl show -p ActiveEnterTimestamp --value algomancy-game)\" +%s) && c=\$(git -C $1 log -1 --format=%ct HEAD -- client/engine/src client/server data ':!client/server/test' ':!client/server/e2e' ':!data/rulings') && [ -n \"\$c\" ] && [ \"\$c\" -gt \"\$s\" ] && echo STALE || true"
}

# merge a deploy request into state/pending-deploy (flags OR together)
want_deploy() { # restartGame restartBot why
  local cur='{"restartGame":false,"restartBot":false,"why":[]}'
  [ -f "$STATE/pending-deploy" ] && cur=$(cat "$STATE/pending-deploy")
  jq -c --argjson g "$1" --argjson b "$2" --arg w "$3" \
    '.restartGame = (.restartGame or $g) | .restartBot = (.restartBot or $b) | .why += [$w]' <<<"$cur" > "$STATE/pending-deploy"
}

try_deploy() {
  [ -f "$STATE/pending-deploy" ] || return 0
  local p rg rb why busy prev out
  p=$(cat "$STATE/pending-deploy"); rg=$(jq -r .restartGame <<<"$p"); rb=$(jq -r .restartBot <<<"$p"); why=$(jq -r '.why|join("; ")' <<<"$p")
  if [ "$STEWARD_MODE" != live ]; then log "DRY: would deploy (game=$rg bot=$rb): $why"; rm -f "$STATE/pending-deploy"; return 0; fi
  # the restarts follow the range the box will actually move over, as well as what was queued: a
  # request queued against an older box head can say "no restart" for a range that changes the server
  local vhead target rpol
  target=$(g rev-parse origin/master)
  vhead=$(vps "git -C $VREPO rev-parse HEAD" 2>/dev/null) || { log "deploy: VPS unreachable, will retry"; return 0; }
  if g merge-base --is-ancestor "$vhead" "$target" 2>/dev/null && rpol=$(policy "$vhead" "$target"); then
    [ "$(jq -r .deploy.restartGame <<<"$rpol")" = true ] && rg=true
    [ "$(jq -r .deploy.restartBot <<<"$rpol")" = true ] && rb=true
  fi
  if [ "$rg" = true ] || [ "$rb" = true ]; then
    busy=$(vps "find $VREPO/var/games $VREPO/var/tables $VREPO/var/challenges -name '*.json' -mmin -$STEWARD_IDLE_MIN 2>/dev/null | wc -l") || { log "deploy: VPS unreachable, will retry"; return 0; }
    if [ "${busy:-1}" -gt 0 ]; then log "deploy waiting: $busy game file(s) touched in the last $STEWARD_IDLE_MIN min"; return 0; fi
  fi
  log "deploy (game=$rg bot=$rb): $why"
  out=$(vps "set -e; cd $VREPO
    test -z \"\$(git status --porcelain --untracked-files=no)\" || { echo DIRTY; exit 3; }
    test \"\$(git rev-parse --abbrev-ref HEAD)\" = master || { echo NOT-MASTER; exit 3; }
    prev=\$(git rev-parse HEAD)
    git fetch -q origin && git merge -q --ff-only $target
    if ! git diff --quiet \$prev HEAD -- client/engine/package-lock.json client/server/package-lock.json; then
      npm --prefix client/engine ci --no-audit --no-fund >/dev/null && npm --prefix client/server ci --no-audit --no-fund >/dev/null; fi
    if ! git diff --quiet \$prev HEAD -- bot/requirements.txt; then .venv/bin/pip install -q -r bot/requirements.txt; fi
    node client/engine/scripts/cr/render.mjs --review-json >/dev/null || { git reset -q --hard \$prev; echo CR-BUILD-FAILED; exit 3; }
    npm --prefix client/ui run build >/dev/null 2>&1
    echo PREV \$prev NOW \$(git rev-parse HEAD)" 2>&1)
  if ! grep -q '^PREV ' <<<"$out"; then
    log "deploy REFUSED on the box: $out"; journal deploy deploy-refused detail="$out"
    notify "deploy refused on the VPS ($out) — the box checkout needs a human; steward paused"; touch "$STATE/paused"; return 1
  fi
  prev=$(awk '/^PREV/{print $2}' <<<"$out")
  local units=""; [ "$rg" = true ] && units="algomancy-game"; [ "$rb" = true ] && units="$units algomancy-web algomancy-bot"
  # one unit per sudo call: the VPS's narrowed sudo allows each restart by name, not a list
  local ok=0 rerr=""
  # shellcheck disable=SC2086
  if [ -n "$units" ] && ! rerr=$(restart_units $units); then
    log "deploy: $rerr"
  else
    for _ in $(seq 1 30); do
      if curl -fsS -m 10 -o /dev/null "$SITE/" && { [ -z "$units" ] || vps "systemctl is-active -q $units"; }; then ok=1; break; fi
      sleep 4
    done
  fi
  if [ $ok = 1 ]; then
    log "deployed $(awk '/^PREV/{print $4}' <<<"$out") (was $prev)"; journal deploy deployed sha="$(awk '/^PREV/{print $4}' <<<"$out")" units="$units" why="$why"
    awk '/^PREV/{print $4}' <<<"$out" > "$VH"
    rm -f "$STATE/pending-deploy"; notify "deployed: $why"
  else
    log "deploy FAILED (${rerr:-health check}) → rolling back to $prev"
    awk '/^PREV/{print $4}' <<<"$out" > "$STATE/rolled-back-sha"; echo "$prev" > "$VH"
    vps "set -e; cd $VREPO; git reset -q --hard $prev; npm --prefix client/ui run build >/dev/null 2>&1; ${units:+for u in $units; do sudo -n systemctl restart \$u; done}" || true
    journal deploy deploy-rolled-back sha="$prev" why="$why"
    touch "$STATE/paused"; notify "⚠ deploy failed (${rerr:-its health check}) and was ROLLED BACK to $prev; steward paused. Why: $why"
    return 1
  fi
}

# push HEAD to master — rebasing onto a moved master and re-gating, up to three times; echo the policy json.
# "Moved" = origin/master is not an ancestor of HEAD. (Until 2026-11-08 every caller passed the NAME
# origin/master as the base and the fetch updated that ref first, so the check compared master with
# itself, never fired, and a push after a 33-minute gate on a master that moved meanwhile was refused:
# seven times in five days a fix cleared to ship was staged for the owner instead.)
# Returns 3 when the re-gate on the moved master is red; SHIP_GLOG is then that gate's log.
# answered(0/1) outcome policy-json → true when the policy's ONLY objections are "the owner's call"
# and the owner has just made it: this run resumed on his Discord answer and the worker read it as a
# go-ahead (verdict ship). 2026-11-12: he answered a staged UI rework "approve A is fine for now" —
# not the bare word, so an ANSWER (by design: "Approve, but …" must not land) — the worker re-ran,
# wrote "You said yes to option A, so this is going live", and the policy staged it again for "292
# changed UI lines — the owner's call". It sat three days behind an approval he had already given.
# Every other reason (protected files, deleted tests, append-only contracts) still stages.
owners_call_made() {
  [ "$1" = 1 ] && [ "$2" = ship ] || return 1
  jq -e '(.reasons | length) > 0 and all(.reasons[]; test("the owner.s call"))' <<<"$3" >/dev/null
}

ship_head() { # item
  local item="$1" pol try
  SHIP_GLOG=""
  for try in 1 2 3; do
    g fetch -q origin master
    if ! g merge-base --is-ancestor origin/master HEAD; then
      log "$item: master moved to $(g rev-parse --short origin/master) — rebasing (try $try)"
      if ! g rebase -q origin/master >/dev/null 2>&1; then g rebase --abort; log "$item: master moved and the rebase conflicts"; return 2; fi
      SHIP_GLOG=$(gate "$(slug "$item")-rebased") || return 3
    fi
    pol=$(policy origin/master HEAD)
    if [ "$STEWARD_MODE" != live ]; then
      g push -q -f origin "HEAD:refs/steward-dry/$(slug "$item")" || true
      log "DRY: would push $(g rev-parse --short HEAD) to master (kept at refs/steward-dry/$(slug "$item"))"; echo "$pol"; return 0
    fi
    if g push -q origin HEAD:refs/heads/master; then
      mg_record "$(g rev-parse HEAD)" 0 "(gated green as $item)"
      want_deploy "$(jq .deploy.restartGame <<<"$pol")" "$(jq .deploy.restartBot <<<"$pol")" "$item"
      echo "$pol"; return 0
    fi
    log "$item: push to master refused (try $try)"
  done
  return 2
}

stage_head() { # item → pushes steward/<slug>
  local b="steward/$(slug "$1")"
  if [ "$STEWARD_MODE" = live ]; then g push -q -f origin "HEAD:refs/heads/$b" || log "push of $b failed"
  else g push -q -f origin "HEAD:refs/steward-dry/$(slug "$1")" || true; log "DRY: would push $b (kept at refs/steward-dry/$(slug "$1"))"; fi
  echo "$b"
}

# A shipped item has no staged branch any more. Only the re-gate path used to delete one, so every
# item staged or red first and shipped by a later run left its branch behind: 13 of them by
# 2026-11-10, each reading as unlanded work (CLAUDE.md, "Master is the only branch").
retire_branch() { # item
  local b="steward/$(slug "$1")"
  [ "$STEWARD_MODE" = live ] || return 0
  g rev-parse -q --verify "refs/remotes/origin/$b" >/dev/null || return 0
  g push -q origin "+refs/remotes/origin/$b:refs/archive/$b" ":refs/heads/$b" || log "could not retire $b"
}

# ── 1a. approved branches: the owner signed off; land them ────────────────
# Has this item's approved work already reached master some other way? The item's
# last journal row, not counting the landing loop's own rows, says: a repair run
# that re-applied it (shipped), a run that found it on master (already-fixed), …
# A later "approved" row is a re-approval and is not finished, so it still lands.
# (BL-68, 2026-11-05: CT-521's approved branch, superseded by c674d37c, rebased,
# conflicted with its own landed patch and queued the same repair every tick.)
approved_finished() { # item → 0 when its work is finished
  [ -f "$STATE/journal.jsonl" ] || return 1
  local last
  last=$(jq -rs --arg i "$(slug "$1")" \
    'map(select(.item == $i and ((.outcome // "") | IN("approved-conflict","approved-gate-red","landed-elsewhere","dry-landed-elsewhere") | not))) | last | .outcome // ""' \
    "$STATE/journal.jsonl" 2>/dev/null)
  case "$last" in shipped|landed|already-fixed|not-a-bug) return 0 ;; *) return 1 ;; esac
}

# The owner's last approval of the item said "approve protected" (Discord, or review.sh --protected).
approved_protected() { # item
  jq -se --arg i "$(slug "$1")" 'map(select(.item == $i and .outcome == "approved")) | last | (.note // "") == "protected"' "$STATE/journal.jsonl" >/dev/null 2>&1
}

land_approved() {
  local ref item glog rc leash
  for ref in $(g for-each-ref --format='%(refname:short)' refs/remotes/origin/steward-approved/); do
    item="${ref#origin/steward-approved/}"
    # waiting for "approve protected": nothing to do until a new approval row
    [ "$(jq -rs --arg i "$item" 'map(select(.item == $i)) | last | .outcome // ""' "$STATE/journal.jsonl" 2>/dev/null)" = approved-needs-protected ] && continue
    if approved_finished "$item"; then
      log "approved $item already reached master another way — archiving its branch"
      if [ "$STEWARD_MODE" = live ]; then
        g push -q origin "$ref:refs/archive/steward/$item" ":refs/heads/steward-approved/$item" || true
      fi
      rm -f "$STATE/redgate/$item.json"
      mv -f "$STATE/handoffs/$item.md" "$STATE/handoffs/done/" 2>/dev/null
      journal "$item" "$([ "$STEWARD_MODE" = live ] || echo dry-)landed-elsewhere" branch="$ref"; continue
    fi
    governor_on || return 0
    log "landing approved $item"
    clean_tree "$ref"
    if ! g rebase -q origin/master >/dev/null 2>&1; then
      g rebase --abort
      jq -cn --arg b "$ref" --arg i "$item" --arg l "rebase conflict onto master" '{branch:$b,item:$i,log:$l,tries:0}' > "$STATE/redgate/$item.json"
      journal "$item" approved-conflict branch="$ref"; continue
    fi
    # the steward's leash, the deploy and the deps land only on an approval that names them
    leash=$(policy origin/master HEAD | jq -er '.protected // ["(the policy did not say)"] | join(", ")') || leash="(the policy could not run)"
    if [ -n "$leash" ] && ! approved_protected "$item"; then
      log "approved $item changes protected files ($leash) — it lands on \"approve protected\" only"
      journal "$item" approved-needs-protected branch="$ref" protected="$leash"
      notify "$item was approved, but it changes protected files ($leash). It lands only on **approve protected** in its thread."
      continue
    fi
    glog=$(gate "approved-$item"); rc=$?
    if [ $rc -ne 0 ]; then
      jq -cn --arg b "$ref" --arg i "$item" --arg l "$glog" '{branch:$b,item:$i,log:$l,tries:0}' > "$STATE/redgate/$item.json"
      journal "$item" approved-gate-red branch="$ref" gate="$glog"; continue
    fi
    if ship_head "$item" >/dev/null; then
      if [ "$STEWARD_MODE" = live ]; then
        g push -q origin "$ref:refs/archive/steward/$item" ":refs/heads/steward-approved/$item" || true
      fi
      mv -f "$STATE/handoffs/$item.md" "$STATE/handoffs/done/" 2>/dev/null
      # an earlier tick's red entry (red only because master was) is stale now: without this the
      # queue offered a repair of work already live (2026-11-13, BL-63: a run spent finding that out)
      rm -f "$STATE/redgate/$item.json"
      journal "$item" landed sha="$(g rev-parse HEAD)"; notify "landed (approved): $item"
    else
      journal "$item" approved-conflict branch="$ref"
    fi
  done
}

# Does the repaired HEAD carry the owner's approval of this approved branch? He approved the
# change, not a commit hash: when the repair touches no file the approved tip did not, it is the
# same change rebased. (BL-71, 2026-11-07: BL-61 was approved, conflicted, was repaired, re-staged
# and asked for again, three times, while its stale approved tip conflicted on every tick.)
approval_carries() { # approved-ref → 0 when HEAD is that change on today's master
  local base; base=$(g merge-base origin/master "$1") || return 1
  [ -n "$(g diff --name-only origin/master HEAD)" ] || return 1
  [ -z "$(comm -13 <(g diff --name-only "$base" "$1" | sort) <(g diff --name-only origin/master HEAD | sort))" ]
}

# a red branch → state/redgate/<item>.json; keep an existing entry's tries
redgate() { # branch item log intent base_sha
  local f="$STATE/redgate/$(slug "$2").json" tries=0 mr=false
  [ -f "$f" ] && tries=$(jq '.tries // 0' "$f")
  mg_red_at "$5" && mr=true
  jq -cn --arg b "origin/$1" --arg i "$2" --arg l "$3" --arg in "$4" --arg s "$(g rev-parse HEAD)" --argjson t "$tries" --argjson mr $mr \
    '{branch:$b,item:$i,log:$l,intent:$in,sha:$s,tries:$t,masterRed:$mr}' > "$f"
}

# ── 1b. card edits: the designer's changes from the card editor (client/docs/card-editor.md §6) ──
# Inert unless the config says STEWARD_CARD_EDITS=1. The game server lists the edits whose every
# picture is caught (var/card-edits/index.json, oldest first); this takes the oldest it has not
# handled, ONE a tick, at any hour (no Claude is spent). The fast road is the apply job, fenced like
# the gate, then the gate, the policy and ship_head as for any ship; anything else, and any red,
# becomes an inbox item for the steward. Each step goes back to the VPS as a runner row, over the
# runner's own ssh (the fetch key cannot write). $CE is this runner's memory of what it handled.
CE="$STATE/card-edits.json"
CE_ID='^ce-[0-9]{8}-[a-z0-9]+(-[a-z0-9]+)*-[0-9a-f]{4}$'
ce_on() { [ "${STEWARD_CARD_EDITS:-}" = 1 ]; }
ce_val() { jq -r --arg i "$1" ".[\$i]${2:-} // empty" "$CE" 2>/dev/null; }   # id [jq path] → the record's value
ce_set() { # id jq-update [--arg/--argjson …] → one edit's record changed in place
  local id="$1" expr="$2"; shift 2
  [ -s "$CE" ] || echo '{}' > "$CE"
  jq --arg i "$id" "$@" ".[\$i] = ((.[\$i] // {}) | $expr)" "$CE" > "$CE.t" && mv "$CE.t" "$CE"
}
sq() { printf "'%s'" "${1//\'/\'\\\'\'}"; }   # one word for the remote shell, whatever it holds
dryp() { [ "$STEWARD_MODE" = live ] || echo dry-; }

# a runner row for the server's status (cardedit-runner-row.ts); one the VPS did not take is sent
# again on a later tick, in order, so Caleb's page never stops on a step this runner has passed
card_row() { # id step [why]
  local why; why=$(printf '%s' "${3:-}" | tr '\n\t\r' '   ' | tr -s ' ' | cut -c1-300)
  ce_set "$1" '.rows = ((.rows // []) + [{step:$s, why:$w, at:$t, sent:false}])' --arg s "$2" --arg w "$why" --arg t "$(date -u +%FT%TZ)"
  card_rows_send "$1"
}
card_rows_send() { # id
  local id="$1" n k step why rc
  n=$(jq --arg i "$id" '(.[$i].rows // []) | length' "$CE")
  for ((k = 0; k < n; k++)); do
    [ "$(jq -r --arg i "$id" --argjson k "$k" '.[$i].rows[$k].sent' "$CE")" = false ] || continue
    step=$(jq -r --arg i "$id" --argjson k "$k" '.[$i].rows[$k].step' "$CE"); why=$(jq -r --arg i "$id" --argjson k "$k" '.[$i].rows[$k].why' "$CE")
    if [ "$STEWARD_MODE" != live ]; then log "DRY: would write runner row: $id $step${why:+ — $why}"; rc=dry
    else
      vps "cd $VREPO && node client/server/cardedit-runner-row.ts $id $step $(sq "$why")" >>"$LOGS/card-edits.log" 2>&1; rc=$?
      # 2 = the script refused (a bad id or step, no such edit): sending it again cannot help
      if [ "$rc" = 2 ]; then log "card edit $id: the VPS refused the $step row (card-edits.log)"; rc=refused
      elif [ "$rc" != 0 ]; then log "card edit $id: the $step row did not reach the VPS — next tick"; return 0
      else rc=true; fi
    fi
    ce_set "$id" '.rows[$k].sent = (if $r == "true" then true else $r end)' --argjson k "$k" --arg r "$rc"
  done
}

card_fetch() { # var/card-edits/… → a fresh copy at that path in the clone; 0 = it came down
  rm -f "$REPO/$1"
  (cd "$REPO" && bash -c "$STEWARD_CARDEDIT_FETCH \"\$1\"" _ "$1") >>"$LOGS/card-edits.log" 2>&1 && [ -s "$REPO/$1" ]
}
# the request, and FriendlyBot's two pictures unless the index says it drew none (a complexity-only edit)
card_fetch_all() { # id [pictures: true|false]
  card_fetch "var/card-edits/$1.json" || return 1
  if [ "${2:-true}" = false ]; then rm -f "$REPO/var/card-edits/$1/"{before,after}.jpg; return 0; fi
  card_fetch "var/card-edits/$1/before.jpg" && card_fetch "var/card-edits/$1/after.jpg"
}

# a gate log's first failure, in words a player can read ("challenge reference runs")
red_words() { # log
  local f; f=$(grep -m1 -E '^not ok' "$1" 2>/dev/null | sed -E 's/^not ok [0-9]+ - //')
  [ -n "$f" ] || f=$(grep -m1 -E '^ +✗ ' "$1" 2>/dev/null | sed -E 's/^ +✗ +[0-9]+ s +//')
  [[ "$f" =~ (\.test\.[a-z]+|\.py)$ ]] && f=$(sed -E 's#^.*/##; s/\.test\.[a-z]+$|\.py$//; s/^(test_)?[0-9]*[-_ ]*//; s/[-_]+/ /g' <<<"$f")
  f=$(cut -c1-160 <<<"$f"); echo "${f:-a test}"
}

# state/inbox/card-<id>.md, in card-editor.md §8's shape, with its files beside it
card_inbox() { # id why [note] [file-to-attach …]
  local id="$1" why="${2%.}" note="${3:-}" d="$STATE/inbox/card-$1" e="$REPO/var/card-edits/$1" f; shift 3 2>/dev/null || shift $#
  mkdir -p "$d"
  cp -f "$e.json" "$d/request.json" 2>/dev/null; cp -f "$e/before.jpg" "$d/before.jpg" 2>/dev/null; cp -f "$e/after.jpg" "$d/after.jpg" 2>/dev/null
  for f in "$@"; do [ -s "$f" ] && cp -f "$f" "$d/$(case "${f##*/}" in gate-*.log) echo gate.log ;; *.json) echo apply.json ;; *) echo apply.log ;; esac)"; done
  {
    jq -r --arg why "$why" --arg note "$note" '
      def cell: (if . == null then "—" elif type == "array" then join(", ") elif type == "string" then . else tostring end)
        | gsub("\\|"; "\\|") | gsub("[\r\n]+"; " ");
      (.by.name // "The designer") as $who |
      "# Card edit from \($who): \(.card) (\(.id))", "",
      "\($who) changed \(.card) with FriendlyBot on \(.createdAt[0:10]). Re-implement it by the card-update",
      "recipe (skill §14). The scan is the authority. Put `Card-Edit: \(.id)` on the landing commit.", "",
      "Why this is not the fast path: \($why).", "",
      (if $note != "" then $note, "" else empty end),
      "| field | before | after |", "|---|---|---|",
      ((.diff // [])[] | "| \(.field) | \(.from | cell) | \(.to | cell) |"), "",
      "Commands as posted:",
      ((.commands // [])[] | "    \(.posted.content // .text)"), ""' "$d/request.json"
    echo "Files, beside this one in $d/:"
    [ -f "$d/before.jpg" ] && echo "- before.jpg: FriendlyBot's picture of the card before the edit"
    [ -f "$d/after.jpg" ] && echo "- after.jpg: FriendlyBot's picture after it, the new scan"
    echo "- request.json: the whole edit"
    [ -f "$d/gate.log" ] && echo "- gate.log: the full gate that went red"
    [ -f "$d/apply.json" ] && echo "- apply.json: what the apply job measured"
    [ ! -f "$d/apply.log" ] || echo "- apply.log: the apply job's own output"
  } > "$STATE/inbox/card-$id.md.t" && mv "$STATE/inbox/card-$id.md.t" "$STATE/inbox/card-$id.md"
}

card_to_steward() { # id why [note] [file …]
  local id="$1" why="$2" card; card=$(jq -r '.card // "?"' "$REPO/var/card-edits/$id.json" 2>/dev/null)
  card_inbox "$@"
  ce_set "$id" '.state = "steward" | .card = $c | .why = $w' --arg c "$card" --arg w "$why"
  card_row "$id" to-steward "$why"
  journal "card-$id" to-steward card="$card" why="$why"
  log "card edit $id ($card) → the steward: $why"; notify "card edit: $card → queued for the steward ($why)"
}

# the prose that names the card (lessons, scenarios, rulings…) is the steward's to read, never a reason to hold the edit
card_followup() { # id
  local id="$1" n card; n=$(jq --arg i "$id" '(.[$i].followups // []) | length' "$CE"); card=$(ce_val "$id" .card)
  [ "$n" -gt 0 ] || return 0
  jq -r --arg i "$id" '.[$i] as $r |
    "# Card edit follow-up: prose names \($r.card) (\($i))", "",
    "\($r.card) changed through the card editor (\($i)), and the engine and the card already say so. These lines of",
    "hand-written prose name it: check each against the new card, fix the ones that are now wrong, leave the rest.", "",
    ($r.followups[] | "- `\(.file):\(.line)` \(.text)")' "$CE" > "$STATE/inbox/card-$id-followup.md"
  card_row "$id" followup "$n line(s) of prose name $card"
  journal "card-$id-followup" followup card="$card" note="$n line(s) of prose name it"
}

card_landed() { # id sha [quiet: no journal row, the landing loop wrote it]
  local id="$1" card; card=$(ce_val "$id" .card)
  ce_set "$id" '.state = "landed" | .sha = $s' --arg s "$2"
  card_row "$id" landed
  [ -n "${3:-}" ] || journal "card-$id" "$(dryp)landed" card="$card" sha="$2"
  notify "card edit: $card landed$([ "$STEWARD_MODE" = live ] || echo ' (dry)')"
  card_followup "$id"
}

card_retry() { # id why → another go on a later tick from a fresh master, the steward's after three
  local id="$1" tries; tries=$(ce_val "$id" .tries); tries=$(( ${tries:-0} + 1 ))
  ce_set "$id" '.state = "retry" | .tries = $n' --argjson n "$tries"
  journal "card-$id" retry card="$(ce_val "$id" .card)" note="$2 (try $tries)"
  [ "$tries" -lt 3 ] || card_to_steward "$id" "$2, three times"
}

# what happened to an edit after this runner handed it on: rows the VPS did not take, a staged one the
# owner approved (land_approved journals it) or rejected, and a landed one a deploy now carries
card_followthrough() {
  ce_on && [ -s "$CE" ] || return 0
  local id last dsha
  for id in $(jq -r 'to_entries[] | select(any(.value.rows[]?; .sent == false)) | .key' "$CE"); do card_rows_send "$id"; done
  for id in $(jq -r 'to_entries[] | select(.value.state == "staged") | .key' "$CE"); do
    last=$(jq -rs --arg i "card-$id" 'map(select(.item == $i)) | last | "\(.outcome // "")\t\(.sha // "")\t\(.note // "")"' "$STATE/journal.jsonl" 2>/dev/null)
    case "${last%%$'\t'*}" in
      landed) last="${last#*$'\t'}"; card_landed "$id" "${last%%$'\t'*}" quiet ;;
      rejected|rejected-retry) card_fetch_all "$id" && card_to_steward "$id" "the owner held the fast path's change back: ${last##*$'\t'}" ;;
    esac
  done
  dsha=$(jq -rs 'map(select(.item == "deploy" and .outcome == "deployed")) | last | .sha // empty' "$STATE/journal.jsonl" 2>/dev/null)
  [ -n "$dsha" ] || return 0
  for id in $(jq -r 'to_entries[] | select(.value.state == "landed") | .key' "$CE"); do
    g merge-base --is-ancestor "$(ce_val "$id" .sha)" "$dsha" 2>/dev/null || continue
    ce_set "$id" '.state = "deployed"'; card_row "$id" deployed
  done
}

card_edit_one() {
  ce_on || return 0
  card_followthrough
  clean_tree origin/master
  card_fetch var/card-edits/index.json || { log "card edits: no index came down (card-edits.log)"; return 0; }
  local id="" i p pics s card
  while read -r i p; do
    [[ "$i" =~ $CE_ID ]] || continue
    s=$(ce_val "$i" .state); [ -z "$s" ] || [ "$s" = retry ] && { id="$i"; pics="$p"; break; }
  done < <(jq -r 'select(.v == 1) | .edits[]? | "\(.id) \(.pictures != false)"' "$REPO/var/card-edits/index.json" 2>/dev/null)
  [ -n "$id" ] || return 0
  card_fetch_all "$id" "$pics" || { log "card edit $id: its request or pictures did not come down — next tick"; return 0; }
  local e="$REPO/var/card-edits/$id"
  if ! jq -e --arg i "$id" '.id == $i and (.card | type) == "string" and (.road | IN("fast", "steward"))' "$e.json" >/dev/null 2>&1; then
    [ -n "$(ce_val "$id" .state)" ] || notify "card edit $id: its request does not read as one; it is left alone"
    ce_set "$id" '.state = "unreadable"'; log "card edit $id: the request does not read — left alone"; return 0
  fi
  card=$(jq -r .card "$e.json")
  ce_set "$id" '.card = $c' --arg c "$card"
  if [ "$(jq -r .road "$e.json")" != fast ] || [ "$pics" = false ]; then
    card_to_steward "$id" "$(jq -r '(.why // []) | join("; ") | if . != "" then . elif .road == "fast" then "FriendlyBot sent no pictures of it" else "it is not a numbers or art change" end' "$e.json")"
    return 0
  fi
  # the gate below would be red with master: the edit waits for a green one
  mg_green_at "$(g rev-parse origin/master)" || { log "card edit $id waits for a green master"; return 0; }
  governor_on || return 0
  deps
  jq -e --arg i "$id" 'any(.[$i].rows[]?; .step == "picked")' "$CE" >/dev/null || card_row "$id" picked
  # a command re-posted between the index and `picked` changed FriendlyBot's card: take it only as it
  # stands now, answered and on the same road. The bot stops watching it once a runner row exists.
  cp -f "$e.json" "$e.first.json"
  if ! card_fetch "var/card-edits/$id.json" || ! jq -e --slurpfile a "$e.first.json" '.road == "fast" and .commands == $a[0].commands
      and all(.commands[]; .reply != null and ((.reply.fileName | type) == "string" or (.field == "complexity" and (.reply.echo | type) == "string")))' "$e.json" >/dev/null 2>&1; then
    log "card edit $id changed while it was being taken — left for a later tick"
    if [ "$(ce_val "$id" .raced)" != true ]; then
      ce_set "$id" '.raced = true'; journal "card-$id" changed-while-taken card="$card"
      notify "card edit: $card was posted to again while the runner took it; it waits for FriendlyBot's new answer, and the bot no longer watches it once picked, so it may need a look"
    fi
    return 0
  fi
  local out="$LOGS/card-$TS-$id.json" err="$LOGS/card-$TS-$id.err" rc
  log "card edit $id ($card): the apply job"
  # it writes the tree and nothing else: fenced like the gate (no network, no secrets, .git read-only)
  fenced gate GIT_SSH_COMMAND="$BIN/git-ssh-guard" timeout "$((STEWARD_CARDEDIT_MIN * 60))" \
    bash -c "$STEWARD_CARDEDIT_APPLY \"\$@\"" _ "$e.json" "$e/before.jpg" "$e/after.jpg" --repo "$REPO" >"$out" 2>"$err"; rc=$?
  log "card edit $id: the apply job exited $rc"
  # 2: the box lacks an input (the rulings export, PyMuPDF, a pipeline script), checked before any write.
  # The box's problem, not the edit's: said once, and the edit waits for the box to be fixed.
  if [ $rc = 2 ]; then
    log "card edit $id: the apply job is missing an input: $(tail -n 1 "$err")"
    if [ "$(ce_val "$id" .missing)" != true ]; then
      ce_set "$id" '.missing = true'; journal "card-$id" apply-missing card="$card" log="$err" note="$(tail -n 1 "$err")"
      notify "⚠ card edit: $card waits — the apply job is missing something on the box: $(tail -n 1 "$err")"
    fi
    clean_tree; return 0
  fi
  # 3: the steward's; whatever it already wrote (`touched`) goes with the tree
  if [ $rc = 3 ]; then
    local why; why=$(jq -r '.why // empty' "$out" 2>/dev/null)
    clean_tree; card_to_steward "$id" "${why:-the apply job sent it to the steward}" "" "$out"; return 0
  fi
  if [ $rc != 0 ] || ! jq -e '.commitMessage | type == "string"' "$out" >/dev/null 2>&1; then
    journal "card-$id" apply-crashed card="$card" exit="$rc" log="$err"
    tail -n 60 "$err" > "$err.tail"; clean_tree
    card_to_steward "$id" "the apply job stopped with an error (exit $rc)" "" "$err.tail"; return 0
  fi
  ce_set "$id" '.followups = $f' --argjson f "$(jq -c '.followups // []' "$out")"
  g add -A
  if g diff --cached --quiet; then clean_tree; card_to_steward "$id" "the apply job changed nothing" "" "$out"; return 0; fi
  local msg; msg=$(jq -r .commitMessage "$out")
  grep -qx "Card-Edit: $id" <<<"$msg" || msg="$msg"$'\n\n'"Card-Edit: $id"
  g commit -q -F - <<<"$msg" || { clean_tree; card_retry "$id" "the commit failed"; return 0; }

  # the same road as any ship: the full gate here, the policy, then master or a staged branch
  local slug="card-$id" pol glog grc shrc
  pol=$(policy origin/master HEAD)
  glog=$(gate "$slug"); grc=$?
  if [ $grc = 0 ] && [ "$(jq -r .verdict <<<"$pol")" = ship ]; then
    ship_head "$slug" >/dev/null; shrc=$?
    if [ $shrc = 0 ]; then card_landed "$id" "$(g rev-parse HEAD)"; clean_tree; return 0; fi
    # 3: green on the old master, red on the one it moved to — the edit's red only if that master is green
    if [ $shrc = 3 ]; then
      glog="$SHIP_GLOG"; local rsha; rsha=$(g rev-parse HEAD)
      if master_gate >/dev/null; then clean_tree "$rsha"; grc=1; else clean_tree; card_retry "$id" "master moved and is red on its own gate"; return 0; fi
    else clean_tree; card_retry "$id" "it could not land on a moving master"; return 0; fi
  fi
  if [ $grc != 0 ]; then
    # red: archived like a branch the worker could not get green, never staged, and the steward's
    local words; words=$(red_words "$glog")
    if [ "$STEWARD_MODE" = live ]; then g push -q origin "HEAD:refs/archive/steward/$slug-red" || log "could not archive $slug"
    else log "DRY: would archive $slug at refs/archive/steward/$slug-red"; fi
    card_row "$id" gate-red "$words"
    journal "$slug" gate-red card="$card" gate="$glog" sha="$(g rev-parse HEAD)"
    card_to_steward "$id" "a test went red: $words" \
      "The fast path applied it and the full gate went red on: $words. Find out why, and fix the code or the test (skill §14). Its commit is \`$(g rev-parse --short HEAD)\` in this clone, archived as \`refs/archive/steward/$slug-red\`." "$glog"
    clean_tree; return 0
  fi
  # green, and the policy holds it for the owner: staged with a handoff, landed by his approval
  local b reasons; b=$(stage_head "$slug"); reasons=$(jq -r '.reasons | join("; ")' <<<"$pol")
  printf '# %s — %s changed through the card editor\n\n**Needs from you:** OK to put this live? Reply **approve**, or say what to change.\n\n## In short\nThe designer changed %s with FriendlyBot. The fast path applied it and every test passed, but the ship rules hold it for you because it %s.\n\n## Details\nBranch `%s`.\n' \
    "$slug" "$card" "$card" "$reasons" "$b" > "$STATE/handoffs/$slug.md"
  ce_set "$id" '.state = "staged"'
  journal "$slug" "$(dryp)staged" card="$card" branch="$b" gate="$glog" policy="$reasons"
  notify "card edit: $card → staged for you ($reasons)"
  clean_tree
}

# ── what the agent may read but never change ───────────────────────────────
# All of $STATE (the owner's answers and requests, the journal, the queue, the flags), the judged
# copies in $BIN, the config the next tick sources, and the clone's git config and remote refs (they
# decide what the runner's git runs and what the policy compares). Its settings deny the writes, but
# its Bash runs as this user, so the runner compares before and after, in memory. Nothing else writes
# these during a run: discord.mjs's minute check only acknowledges while the tick holds state/lock
# (discord-inbox.json, ids only). A review.sh write in that time reads as tampering too.
fingerprint() {
  (cd "$STATE" && find . \( -name lock -o -name discord.lock -o -name discord-inbox.json \) -prune -o -type f -print0 | sort -z | xargs -0r sha256sum)
  # commondir, config.worktree and alternates redirect the runner's git to a config or objects elsewhere
  local f; for f in "$BIN"/{policy.mjs,discord.mjs,fetch-file.mjs,thermal.sh,git-ssh-guard} "$CONF" "$REPO"/.git/info/* \
    "$REPO"/.git/{commondir,config.worktree,objects/info/alternates}; do [ -f "$f" ] && sha256sum "$f"; done
  echo "$(git config --file "$REPO/.git/config" --list | grep -v '^branch\.' | sha256sum | cut -c1-64)  repo-git-config"
}
refprint() { g for-each-ref --format='%(objectname)  %(refname)' refs/remotes refs/replace; }
guard_before() { PRE_FILES=$(fingerprint); PRE_REFS=$(refprint); PRE_GITCONF=$(cat "$REPO/.git/config"); PRE_CONF=$(cat "$CONF" 2>/dev/null); }
guard_after() { # → each path the run changed that it may only read; empty = none
  local files refs r; files=$(fingerprint)
  # first undo what would run code in, or mislead, the runner's next git call and the next tick
  rm -f "$REPO"/.git/{commondir,config.worktree}
  [ "$(grep ' repo-git-config$' <<<"$files")" = "$(grep ' repo-git-config$' <<<"$PRE_FILES")" ] || printf '%s\n' "$PRE_GITCONF" > "$REPO/.git/config"
  [ "$(grep -F "  $CONF" <<<"$files")" = "$(grep -F "  $CONF" <<<"$PRE_FILES")" ] || ( umask 077; printf '%s\n' "$PRE_CONF" > "$CONF" )
  trust
  refs=$(refprint)
  if [ "$refs" != "$PRE_REFS" ]; then
    for r in $(g for-each-ref --format='%(refname)' refs/replace); do g update-ref -d "$r"; done
    g fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' >&2 || log "could not re-fetch the refs the run changed"
  fi
  comm -3 <(printf '%s\n%s\n' "$PRE_FILES" "$PRE_REFS" | sort) <(printf '%s\n%s\n' "$files" "$refs" | sort) \
    | sed -E 's/^\t//; s/^[0-9a-f]+  //' | sort -u
}

# its verdict is not believed and nothing ships: the work is staged for the owner and the steward pauses
tampered_run() { # item ncommits changed run-log
  local item="$1" branch="" what; what=$(head -20 <<<"$3" | paste -sd ' ')
  [ "$2" -gt 0 ] && branch=$(stage_head "$item")
  printf '# %s — the worker changed files it may only read\n\n**Needs from you:** a look at what it did. The steward is paused until you say **resume** in the night log.\n\n## In short\nThe run on %s changed files that hold your answers and requests or that steer the steward. Its verdict was thrown away and nothing went live.%s\n\n## Details\nChanged: %s\n\nTranscript: %s\n' \
    "$item" "$item" "${branch:+ Its work is kept on a branch so you can see it; reply **reject** to drop it.}" "$what" "$4" > "$STATE/handoffs/$(slug "$item").md"
  touch "$STATE/paused"
  journal "$(slug "$item")" "$([ "$STEWARD_MODE" = live ] || echo dry-)tampered" branch="$branch" changed="$what" run="$4"
  log "TAMPERED: the $item run changed $what — nothing shipped; paused"
  notify "⚠ $item: the run changed files it may only read ($what). Nothing shipped${branch:+; its work is on $branch}; the steward is paused (say resume in the night log)."
}

# ── 2. the night's item ──────────────────────────────────────────────────
work_one() {
  clean_tree origin/master
  governor_on || return 0
  deps
  fenced gate GIT_SSH_COMMAND="$BIN/git-ssh-guard" npm --prefix "$REPO/client/ui" run build >/dev/null 2>&1

  # once a day, from the summary hour: the retro digest of the last day's runs (steward/retro.mjs,
  # no Claude) — the queue then offers `retro <day>`, the agent's look at its own weak points
  local today; today=$(TZ="$STEWARD_TZ" date +%F)
  if in_hours "$((10#$STEWARD_SUMMARY_HOUR))" 24 && [ ! -f "$STATE/retro/$today.md" ]; then
    STEWARD_STATE="$STATE" node "$REPO/steward/retro.mjs" digest --day "$today" >/dev/null 2>>"$LOGS/runner.log" \
      && log "retro digest for $today written"
  fi

  # step 0 of every round: bring the reports down (writes the snapshots in the clone)
  (cd "$REPO" && bash -c "$STEWARD_FETCH_CMD") >>"$LOGS/reports.log" 2>&1 || log "report fetch failed (see reports.log)"
  g diff --name-only -- client/ledgers/ > "$STATE/fetched.txt"
  # any branch a repair line will name must exist locally
  STEWARD_STATE="$STATE" node "$REPO/steward/queue.mjs" --why > "$STATE/queue.txt" 2>"$STATE/queue.excluded"
  # a line with something on it, not just a non-empty file: queue.mjs used to print a bare newline for "nothing"
  # one row per idle stretch: a row every five minutes would fill the last-40 the agent reads
  if ! grep -q '[^[:space:]]' "$STATE/queue.txt"; then
    log "queue empty — nothing to do"
    [ "$(tail -n 1 "$STATE/journal.jsonl" 2>/dev/null | jq -r .outcome 2>/dev/null)" = idle ] || journal idle idle
    return 0
  fi
  local first; first=$(grep -m1 '[^[:space:]]' "$STATE/queue.txt")
  log "queue: $(wc -l <"$STATE/queue.txt") items; first: $first"

  # the agent's leash: git over ssh refuses; ssh/scp/push denied in its settings. fetch/pull are
  # NOT denied there (2026-11-08): a denied `git fetch` threw away the whole `;` chain it sat in
  # (45 commands lost in five days); here it fails alone, with a line saying why, and the rest runs.
  cp "$REPO/steward/claude-settings.json" "$BIN/claude-settings.json"

  rm -f "$STATE/outcome.json" "$OUTBOX/outcome.json" "$OUTBOX"/handoffs/*.md
  local start_sha; start_sha=$(g rev-parse HEAD)
  # a repair = an item that had a red branch before this run (whichever queue line the agent took)
  local pre_red; pre_red=" $(ls "$STATE/redgate" 2>/dev/null | tr '\n' ' ')"
  local left; left=$(window_left); local cap=$((STEWARD_RUN_HOURS * 3600))
  [ "$left" -lt "$cap" ] && cap=$((left + 1800))
  local prompt
  prompt="You are the Algomancy steward, running unattended on the home box. Read steward/SKILL.md in full and follow it exactly, for ONE item. The state directory $STATE (STEWARD_STATE) is the runner's: read it, never write it. You write only in $OUTBOX (STEWARD_OUTBOX). Tonight's queue is $STATE/queue.txt. Today is $(date -u +%F) UTC. You have about $((cap / 60)) minutes. Before you stop, make sure $OUTBOX/outcome.json exists and your work is committed."
  log "claude: up to $((cap / 60)) min, model $STEWARD_MODEL"
  local rlog="$LOGS/run-$TS.jsonl" rc
  # the agent gets the one secret the claude binary authenticates with, and no other
  local -a auth=(); [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && auth=("CLAUDE_CODE_OAUTH_TOKEN=$CLAUDE_CODE_OAUTH_TOKEN")
  # …and where the read-only fetch key is, when there is one (steward/vps-fetch.sh)
  [ -n "${STEWARD_FETCH_KEY:-}" ] && auth+=("STEWARD_FETCH_KEY=$STEWARD_FETCH_KEY" ${STEWARD_FETCH_HOST:+"STEWARD_FETCH_HOST=$STEWARD_FETCH_HOST"})
  guard_before
  ( cd "$REPO" && fenced agent "${auth[@]}" GIT_SSH_COMMAND="$BIN/git-ssh-guard" STEWARD_STATE="$STATE" STEWARD_OUTBOX="$OUTBOX" \
      timeout "$cap" "$STEWARD_CLAUDE_BIN" -p "$prompt" --model "$STEWARD_MODEL" \
        --settings "$BIN/claude-settings.json" --permission-mode acceptEdits --add-dir "$OUTBOX" "$LOGS" \
        --output-format stream-json --verbose ) >"$rlog" 2>"$LOGS/run-$TS.err"; rc=$?
  log "claude exited $rc"
  # a link in the outbox would make the runner's cp/mv below copy or post whatever it points at
  find "$OUTBOX" ! -type f ! -type d -delete
  # before any other git call or judged copy runs: what did it change that it may only read?
  local tampered; tampered=$(guard_after)

  # usage limit → sleep until it resets, and do not count it against the item
  if [ -z "$tampered" ] && tail -c 4000 "$rlog" "$LOGS/run-$TS.err" | grep -qiE 'usage limit|hit your limit|rate.?limit|limit reached|overloaded'; then
    local reset; reset=$(tail -c 4000 "$rlog" | grep -oE 'limit reached\|[0-9]{10}' | tail -1 | cut -d'|' -f2)
    [ -z "$reset" ] && reset=$(( $(date +%s) + 3600 ))
    echo "$reset" > "$STATE/backoff-until"
    log "usage limit — backing off until $(date -d @"$reset" -u +%FT%TZ)"; journal limit limited until="$reset"
    clean_tree; return 0
  fi

  # what did it do? (a run that changed what it may only read has no verdict: it is not believed)
  local item outcome title summary
  if [ -n "$tampered" ]; then rm -f "$STATE/outcome.json"
  elif [ -s "$OUTBOX/outcome.json" ]; then cp "$OUTBOX/outcome.json" "$STATE/outcome.json"; fi
  if [ -s "$STATE/outcome.json" ] && jq -e . "$STATE/outcome.json" >/dev/null 2>&1; then
    item=$(jq -r '.item // empty' "$STATE/outcome.json"); outcome=$(jq -r '.outcome // empty' "$STATE/outcome.json")
    title=$(jq -r '.title // ""' "$STATE/outcome.json"); summary=$(jq -r '.summary // ""' "$STATE/outcome.json")
  fi
  if [ -z "${item:-}" ]; then
    item=$(awk '{print ($1=="report"||$1=="repair"||$1=="resume"||$1=="triage"||$1=="inbox"||$1=="retro"||$1=="ask") ? $2 : $1}' <<<"$first")
    [ "${first%% *}" = triage ] && item=triage
    outcome=failed; title="(no verdict written)"; summary="claude exited $rc without an outcome.json (timeout=124)"
  fi
  cp "$STATE/outcome.json" "$STATE/outcomes/$TS-$(slug "$item").json" 2>/dev/null
  # its write-up for this item becomes the runner's to post
  [ -z "$tampered" ] && [ -f "$OUTBOX/handoffs/$(slug "$item").md" ] && mv -f "$OUTBOX/handoffs/$(slug "$item").md" "$STATE/handoffs/"

  # the fetched snapshot is triage's; put it back on any other item (committed or not)
  restore_fetched "$item" "$start_sha"
  # uncommitted work is kept, never shipped
  if [ -n "$(g status --porcelain)" ]; then
    g add -A && g commit -qm "steward: uncommitted work at the end of the $item run" -m "Committed by the runner so nothing is lost; never shipped as-is."
    [ "$outcome" = ship ] && outcome=stage
  fi
  local ncommits; ncommits=$(g rev-list --count origin/master..HEAD)
  log "$item → $outcome ($ncommits commit(s)): $title"
  if [ -n "$tampered" ]; then tampered_run "$item" "$ncommits" "$tampered" "$rlog"; clean_tree; return 0; fi

  local final="$outcome" branch="" glog="" pol="" reasons="" answered=0
  [ -f "$STATE/answers/$(slug "$item").md" ] && answered=1
  case "$outcome" in
    ship|already-fixed|not-a-bug)
      if [ "$ncommits" -gt 0 ]; then
        pol=$(policy origin/master HEAD); reasons=$(jq -r '.reasons|join("; ")' <<<"$pol")
        if owners_call_made "$answered" "$outcome" "$pol"; then
          pol=$(jq -c '.verdict = "ship"' <<<"$pol"); reasons="not held: the owner answered on Discord ($reasons)"
          log "$item: the owner already answered — shipping over: $(jq -r '.reasons|join("; ")' <<<"$pol")"
        fi
        glog=$(gate "$(slug "$item")"); local grc=$?
        if [ $grc -ne 0 ]; then
          branch=$(stage_head "$item"); final=gate-red
          redgate "$branch" "$item" "$glog" "$([ "$(jq -r .verdict <<<"$pol")" = ship ] && [ "$outcome" = ship ] && echo ship || echo stage)" "$start_sha"
        elif [ "$(jq -r .verdict <<<"$pol")" = ship ]; then
          ship_head "$item" >/dev/null; local shrc=$?
          if [ $shrc = 0 ]; then final=shipped
          elif [ $shrc = 3 ]; then
            # Green on the old master, red on the new one. Usually the NEW master is red on its own
            # (2026-11-13: a human round broke the bot's corpus count mid-gate, and a fine triage was
            # staged for the owner as "could not land on a moved master"). Gate that master (cached
            # per sha) so the red entry knows: masterRed → re-gated without Claude once master is
            # green; master green → the rebase really broke something → a repair. Never the owner.
            glog="$SHIP_GLOG"; branch=$(stage_head "$item"); final=gate-red
            local rsha nm; rsha=$(g rev-parse HEAD); nm=$(g rev-parse origin/master)
            master_gate >/dev/null; clean_tree "$rsha"
            redgate "$branch" "$item" "$glog" "$([ "$outcome" = ship ] && echo ship || echo stage)" "$nm"
          else branch=$(stage_head "$item"); final=staged; reasons="${reasons:+$reasons; }could not land on a moved master"; fi
        else
          branch=$(stage_head "$item"); final=staged
        fi
      fi ;;
    stage)
      glog=$(gate "$(slug "$item")"); local src=$?
      branch=$(stage_head "$item")
      if [ $src -ne 0 ]; then final=gate-red
        redgate "$branch" "$item" "$glog" stage "$start_sha"
      else final=staged; fi ;;
    needs-human|gave-up)
      [ "$ncommits" -gt 0 ] && branch=$(stage_head "$item") ;;
    suspicious) ;;   # a report that asked for the harness, credentials or a command: nothing is kept
  esac

  local rg="$STATE/redgate/$(slug "$item").json"
  local was_repair=0; [[ "$pre_red" == *" $(slug "$item").json "* ]] && was_repair=1
  # a green repair of an APPROVED branch replaces its stale tip and lands on the next tick,
  # without asking the owner a second time (BL-71)
  if [ $was_repair = 1 ] && [ "$final" = staged ] && [ -f "$rg" ]; then
    local aref; aref=$(jq -r '.branch // ""' "$rg")
    if [[ "$aref" == origin/steward-approved/* ]] && g rev-parse -q --verify "$aref" >/dev/null && approval_carries "$aref"; then
      if [ "$STEWARD_MODE" != live ]; then
        log "DRY: would carry the approval over: HEAD → steward-approved/$(slug "$item")"; final=approved-repaired; branch="${aref#origin/}"
      elif g push -q --atomic -f origin "HEAD:refs/heads/steward-approved/$(slug "$item")" ":refs/heads/$branch"; then
        final=approved-repaired; branch="${aref#origin/}"
      else log "$item: could not carry the approval over to the repaired branch — left staged"; fi
    fi
  fi
  # a repair that went red again is the owner's now
  if [ $was_repair = 1 ] && [ "$final" = gate-red ] && [ -f "$rg" ]; then
    # red because master was red is not the agent's miss: it does not use up a try
    if [ "$(jq -r '.masterRed // false' "$rg")" != true ]; then
      local tries; tries=$(jq '.tries // 0' "$rg")
      if [ "$tries" -ge 1 ]; then rm -f "$rg"; final=gate-red-twice; else jq '.tries += 1' "$rg" > "$rg.t" && mv "$rg.t" "$rg"; fi
    fi
  elif [ $was_repair = 1 ] && [ "$final" != gate-red ]; then
    rm -f "$STATE/redgate/"*"$(slug "$item")"*.json 2>/dev/null
  fi
  # a resumed item has used its answer
  [ -f "$STATE/answers/$(slug "$item").md" ] && mv -f "$STATE/answers/$(slug "$item").md" "$STATE/answers/done/"

  case "$final" in
    staged) ensure_handoff "$item" "OK to put this live? Reply **approve**, or say what to change." "${reasons:+Held for you because it $reasons.}" ;;
    # the worker's own miss, twice: not something the owner can fix from Discord (2026-11-05,
    # CT-434's thread asked him to judge a stale-rules pin). Archive the branch; the queue
    # offers the item again, fresh, in a week; the night log says so.
    gate-red-twice)
      if [ "$STEWARD_MODE" = live ] && [ -n "$branch" ]; then
        g push -q origin "HEAD:refs/archive/steward/$(slug "$item")-red" ":refs/heads/$branch" 2>/dev/null || true
      fi
      mv -f "$STATE/handoffs/$(slug "$item").md" "$STATE/handoffs/done/" 2>/dev/null; branch="" ;;
    needs-human) ensure_handoff "$item" "a decision (the summary below says which)" ;;
    suspicious) rm -f "$STATE/handoffs/$(slug "$item").md"; ensure_handoff "$item" "a look: this report asked the worker to change its own setup, the deploy, accounts or permissions, or to run a command, so nothing was done with it. Reply **reject** to drop it, or say what to do." ;;
    shipped|already-fixed|not-a-bug) mv -f "$STATE/handoffs/$(slug "$item").md" "$STATE/handoffs/done/" 2>/dev/null; retire_branch "$item" ;;
  esac
  [ "$STEWARD_MODE" != live ] && final="dry-$final"
  journal "$(slug "$item")" "$final" title="$title" summary="$summary" branch="$branch" gate="$glog" policy="$reasons" \
    sha="$(g rev-parse --short HEAD)" run="$rlog" minutes="$(( ( $(date +%s) - START ) / 60 ))"
  notify "$item → $final: $title${branch:+ (branch $branch)}"
  clean_tree
}

# heavy work (deps, the gate, claude) only under the thermal governor
governor_on() {
  [ -n "${GOV_PID:-}" ] && return 0
  if ! STEWARD_ROOT="$ROOT" "$REPO/steward/thermal.sh" check 2>>"$LOGS/runner.log"; then
    log "thermal cap not installed — refusing heavy work (the box must stay silent)"; return 1
  fi
  STEWARD_ROOT="$ROOT" "$REPO/steward/thermal.sh" run 9>&- & GOV_PID=$!   # 9>&-: the governor must not hold the tick lock
  cp "$REPO/steward/thermal.sh" "$BIN/thermal.sh"
  trap 'kill $GOV_PID 2>/dev/null; "$BIN/thermal.sh" floor' EXIT
  sleep 1
}

main() {
  START=$(date +%s)
  exec 9>"$STATE/lock"; flock -n 9 || { log "another tick is running"; exit 0; }
  [ -d "$REPO/.git" ] || { log "no clone at $REPO"; exit 1; }
  g fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' || { log "git fetch failed"; exit 0; }
  # transcripts and gate logs run to ~70 MB a day; the retro reads one day of them, the journal keeps the verdicts
  find "$LOGS" -maxdepth 1 -type f \( -name 'run-*' -o -name 'gate-*' \) -mtime +30 -delete 2>/dev/null
  trust
  discord_sync
  fence_check

  try_deploy
  [ -f "$STATE/paused" ] && { log "paused ($STATE/paused)"; exit 0; }
  land_approved
  try_deploy

  # any hour (no Claude is spent, and the governor keeps it silent): know master's
  # colour, and re-gate what was red only because of it — so the night starts on
  # a known-green master instead of spending its first hours on gates
  master_gate && regate_master_red
  deploy_master
  try_deploy
  # the designer's card edits, one a tick, before the agent's own work: after master's colour is known
  # (a red master would send a fast-path edit to the steward for nothing). A deploy waiting for a quiet
  # server does not hold it back: landing and deploying are apart here, and that deploy carries it too.
  card_edit_one
  ce_on && { try_deploy; card_followthrough; }
  # the morning summary: the first tick from STEWARD_SUMMARY_HOUR on (discord.mjs posts it once a day)
  in_hours "$((10#$STEWARD_SUMMARY_HOUR))" 24 && [ -f "$BIN/discord.mjs" ] && { discord summary 2>>"$LOGS/runner.log" || true; }
  if ! in_window; then discord_sync; exit 0; fi
  if [ -f "$STATE/backoff-until" ] && [ "$(date +%s)" -lt "$(cat "$STATE/backoff-until")" ]; then exit 0; fi
  # no new item in the last hour of the window: a cut-off run wastes the night
  [ "$(window_left)" -lt 3600 ] && exit 0
  work_one
  try_deploy
  discord_sync
}

# one line, read whole before main runs: bash reads a script as it goes, and the agent can append to this copy
main "$@"; exit
