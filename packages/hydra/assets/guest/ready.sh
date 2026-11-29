#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest ready: %s\n' "$1" >&2
  exit 1
}

[ -f "$HYDRA_RUN_DIR/ready" ] || fail "the guest is not waiting for a runner configuration"
pid=
IFS= read -r pid <"$HYDRA_RUN_DIR/ready" || :
case $pid in
  '' | *[!0-9]*) fail "the guest init left no process id" ;;
esac
kill -0 "$pid" 2>/dev/null || fail "the guest init is not running"
