#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest init: %s\n' "$1" >&2
  exit 1
}

wait_for() {
  limit=$1
  shift
  waited=0
  until "$@"; do
    waited=$((waited + 1))
    [ "$waited" -le "$limit" ] || return 1
    sleep 1
  done
}

has_config() {
  [ -f "$HYDRA_RUN_DIR/jit" ]
}

docker_answers() {
  docker info >/dev/null 2>&1
}

umask 077
mkdir -p "$HYDRA_RUN_DIR"
chmod 0711 "$HYDRA_RUN_DIR"
[ ! -e "$HYDRA_RUN_DIR/jit" ] || fail "a runner configuration arrived before the guest was ready"

if [ "$HYDRA_DOCKER" = 1 ]; then
  dockerd --group docker >"$HYDRA_RUN_DIR/dockerd.log" 2>&1 &
  wait_for "$HYDRA_DOCKER_WAIT_SECONDS" docker_answers || fail "dockerd did not answer within $HYDRA_DOCKER_WAIT_SECONDS s"
fi

printf '%s\n' "$$" >"$HYDRA_RUN_DIR/ready.new"
mv -f "$HYDRA_RUN_DIR/ready.new" "$HYDRA_RUN_DIR/ready"

wait_for "$HYDRA_JIT_WAIT_SECONDS" has_config || fail "no runner configuration arrived within $HYDRA_JIT_WAIT_SECONDS s"
rm -f "$HYDRA_RUN_DIR/ready"
jit=
IFS= read -r jit <"$HYDRA_RUN_DIR/jit" || :
rm -f "$HYDRA_RUN_DIR/jit"
[ -n "$jit" ] || fail "the runner configuration is empty"

ACTIONS_RUNNER_INPUT_JITCONFIG=$jit HOME=$HYDRA_RUNNER_HOME USER=$HYDRA_RUNNER_USER LOGNAME=$HYDRA_RUNNER_USER \
  setpriv --reuid="$HYDRA_RUNNER_UID" --regid="$HYDRA_RUNNER_GID" --init-groups --inh-caps=-all --no-new-privs -- \
  "$HYDRA_RUNNER_DIR/bin/Runner.Listener" run &
runner=$!
jit=
trap 'kill -TERM "$runner" 2>/dev/null || :' TERM INT HUP

while :; do
  status=0
  wait "$runner" || status=$?
  kill -0 "$runner" 2>/dev/null || break
done
exit "$status"
