#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest accept: %s\n' "$1" >&2
  exit 1
}

[ "$(id -u)" -eq 0 ] || exec sudo -n "$0"
umask 077
"${0%/*}/ready" >/dev/null 2>&1 || fail "the guest is not waiting for a runner configuration"

line=
IFS= read -r line || [ -n "$line" ] || fail "standard input holds no runner configuration"
[ -n "$line" ] || fail "the runner configuration is empty"
case $line in
  *[!A-Za-z0-9+/=]*) fail "the runner configuration is not one line of base64" ;;
esac
extra=
if IFS= read -r extra || [ -n "$extra" ]; then
  fail "standard input holds more than one line"
fi

staged="$HYDRA_RUN_DIR/jit.$$"
rm -f "$staged"
(
  set -C
  printf '%s\n' "$line" >"$staged"
) || fail "could not stage the runner configuration"
line=
chmod 0600 "$staged"
chown "$HYDRA_RUNNER_UID:$HYDRA_RUNNER_GID" "$staged"
if ! ln "$staged" "$HYDRA_RUN_DIR/jit" 2>/dev/null; then
  rm -f "$staged"
  fail "the guest already holds a runner configuration"
fi
rm -f "$staged"

if [ "$HYDRA_OS" = macos ]; then
  launchctl kickstart "gui/$HYDRA_RUNNER_UID/$HYDRA_SERVICE" >/dev/null || fail "the runner did not start"
else
  systemctl start --no-block "$HYDRA_SERVICE" || fail "the runner did not start"
fi
