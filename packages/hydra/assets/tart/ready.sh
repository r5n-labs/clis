#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest ready: %s\n' "$1" >&2
  exit 1
}

mounted() {
  [ "$(df -P "$1" 2>/dev/null | awk 'NR == 2 { print $NF }')" = "$1" ]
}

mounted "$HYDRA_RUN_DIR" || fail "the runner's RAM disk is not mounted"
[ -f "$HYDRA_RUN_DIR/mounted" ] || fail "the RAM disks are not ready"
if [ "$HYDRA_SECRET_BEARING" = 1 ]; then
  mounted "$HYDRA_RUNNER_HOME" || fail "the runner's home is not on a RAM disk"
  mounted "$HYDRA_RUNNER_DIR/_work/_temp" || fail "the runner's temporary directory is not on a RAM disk"
fi
for marker in jit started exit; do
  [ ! -e "$HYDRA_RUN_DIR/$marker" ] || fail "the guest has already taken a runner configuration"
done
if [ "$HYDRA_OS" = macos ]; then
  launchctl print "gui/$HYDRA_RUNNER_UID/$HYDRA_SERVICE" >/dev/null 2>&1 || fail "the runner's desktop session is not up"
else
  systemctl cat "$HYDRA_SERVICE" >/dev/null 2>&1 || fail "the runner service is not installed"
fi
