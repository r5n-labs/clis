#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest runner: %s\n' "$1" >&2
  printf '%s\n' 1 >"$HYDRA_RUN_DIR/exit"
  exit 1
}

umask 077
(set -C && : >"$HYDRA_RUN_DIR/started") 2>/dev/null || fail "this guest has already started a runner"
jit=
IFS= read -r jit <"$HYDRA_RUN_DIR/jit" || :
rm -f "$HYDRA_RUN_DIR/jit"
[ -n "$jit" ] || fail "the runner configuration is empty"

status=0
ACTIONS_RUNNER_INPUT_JITCONFIG=$jit HOME=$HYDRA_RUNNER_HOME "$HYDRA_RUNNER_DIR/bin/Runner.Listener" run || status=$?
printf '%s\n' "$status" >"$HYDRA_RUN_DIR/exit.new"
mv -f "$HYDRA_RUN_DIR/exit.new" "$HYDRA_RUN_DIR/exit"
exit "$status"
