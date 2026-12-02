#!/usr/bin/env bash
# run-once.sh's restart_units, against a stand-in VPS: a deploy counts a unit as restarted only when
# the restart succeeded AND the unit is a new process. Runs anywhere (no box, no ssh):
#
#   bash steward/test-restart.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
pass=0; fail=0
ok()  { echo "  ✓ $*"; pass=$((pass + 1)); }
bad() { echo "  ✗ $*"; fail=$((fail + 1)); }

# the function under test, read out of the runner itself
eval "$(sed -n '/^restart_units() {/,/^}/p' "$HERE/run-once.sh")"
declare -F restart_units >/dev/null || { echo "restart_units is not in run-once.sh"; exit 1; }

# the stand-in VPS: each unit's InvocationID lives in a file; MODE says how a restart behaves
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
MODE=ok
vps() {
  local c="$*" u
  case "$c" in
    "systemctl show -p InvocationID --value "*) u=${c##* }; cat "$D/$u" 2>/dev/null || echo "id-0" ;;
    "sudo -n systemctl restart "*)
      u=${c##* }
      case "$MODE" in
        ok) echo "id-$RANDOM$RANDOM" > "$D/$u" ;;
        refused) echo "sudo: a password is required" >&2; return 1 ;;
        silent) : ;;   # exits 0 and restarts nothing: the old process stays up
        second) [ "$u" = algomancy-web ] && return 1; echo "id-$RANDOM$RANDOM" > "$D/$u" ;;
      esac ;;
    *) echo "unexpected: $c" >&2; return 2 ;;
  esac
}

MODE=ok
if out=$(restart_units algomancy-game); then ok "a restart that brings the unit back as a new process passes"; else bad "a good restart failed: $out"; fi

MODE=refused
if out=$(restart_units algomancy-game); then bad "a refused restart passed"
else [[ "$out" == *"algomancy-game was refused or failed"* ]] && ok "a refused restart fails, and says which unit" || bad "refused: '$out'"; fi

MODE=silent
if out=$(restart_units algomancy-game); then bad "a restart that left the old process up passed"
else [[ "$out" == *"still the process from before"* ]] && ok "a restart that left the old process up fails (the old game server answering is not a deploy)" || bad "silent: '$out'"; fi

MODE=second
if out=$(restart_units algomancy-game algomancy-web algomancy-bot); then bad "a failure on the second unit passed"
else [[ "$out" == *"algomancy-web"* ]] && ok "each unit is proved on its own: the second one failing fails the deploy" || bad "second: '$out'"; fi

# the box-side stale check, run for real against this checkout's history with a stand-in systemctl
eval "$(sed -n '/^game_stale_cmd() {/,/^}/p' "$HERE/run-once.sh")"
REPO=$(cd "$HERE/.." && pwd)
mkdir -p "$D/bin"
stale_at() { # the unit's start, as systemd prints it
  printf '#!/bin/sh\necho "%s"\n' "$1" > "$D/bin/systemctl"; chmod +x "$D/bin/systemctl"
  PATH="$D/bin:$PATH" bash -c "$(game_stale_cmd "$REPO")"
}
last=$(git -C "$REPO" log -1 --format=%ct HEAD -- client/engine/src client/server data ':!client/server/test' ':!client/server/e2e' ':!data/rulings')
[ "$(stale_at "$(date -u -d "@$((last - 3600))" '+%a %Y-%m-%d %H:%M:%S UTC')")" = STALE ] \
  && ok "a game server started before the code it serves last changed is stale" || bad "an hour-old start was not stale"
[ -z "$(stale_at "$(date -u -d "@$((last + 60))" '+%a %Y-%m-%d %H:%M:%S UTC')")" ] \
  && ok "one started after the last change is not" || bad "a fresh start was called stale"

echo "test-restart: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
