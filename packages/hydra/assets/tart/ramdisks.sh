#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf 'hydra-guest ramdisks: %s\n' "$1" >&2
  exit 1
}

ramdisk() {
  target=$1
  mib=$2
  mkdir -p "$target"
  if [ "$HYDRA_OS" = macos ]; then
    device=$(hdiutil attach -nomount "ram://$((mib * 2048))" | awk 'NR == 1 { print $1 }')
    [ -n "$device" ] || fail "hdiutil made no RAM disk for $target"
    newfs_hfs -v hydra "$device" >/dev/null
    mount -t hfs -o nobrowse,nodev,nosuid "$device" "$target"
  else
    mount -t tmpfs -o "size=${mib}m,mode=0700,nodev,nosuid" tmpfs "$target"
  fi
  chown "$HYDRA_RUNNER_UID:$HYDRA_RUNNER_GID" "$target"
  chmod 0700 "$target"
}

umask 077
ramdisk "$HYDRA_RUN_DIR" "$HYDRA_RAM_RUN_MIB"
if [ "$HYDRA_SECRET_BEARING" = 1 ]; then
  ramdisk "$HYDRA_RUNNER_HOME" "$HYDRA_RAM_HOME_MIB"
  ditto "$HYDRA_HOME_SKELETON" "$HYDRA_RUNNER_HOME" 2>/dev/null || cp -Rp "$HYDRA_HOME_SKELETON/." "$HYDRA_RUNNER_HOME"
  chown -R "$HYDRA_RUNNER_UID:$HYDRA_RUNNER_GID" "$HYDRA_RUNNER_HOME"
  ramdisk "$HYDRA_RUNNER_DIR/_work/_temp" "$HYDRA_RAM_TEMP_MIB"
fi
: >"$HYDRA_RUN_DIR/mounted"
