#!/bin/sh
# Writes tools/blood/BLOOD_NOTICES.md, the licences of the Blood library that every binary compiles
# in, from the toolchain that workspace.blood pins. With --check it only compares.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
notices=$repository/tools/blood/BLOOD_NOTICES.md
version=$(sed -n 's/^ *toolchain: "\(.*\)".*$/\1/p' "$repository/workspace.blood")
toolchain=$HOME/.blood/toolchains/v$version

usage() {
  echo "usage: notices.sh [--check]" >&2
  exit 2
}

case "$#:${1:-}" in
  0:) check=false ;;
  1:--check) check=true ;;
  *) usage ;;
esac

for file in LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt; do
  if [ ! -s "$toolchain/$file" ]; then
    echo "error: $toolchain/$file is missing or empty; install Blood $version first" >&2
    exit 1
  fi
done

written=$(mktemp "${TMPDIR:-/tmp}/blood-notices.XXXXXX")
trap 'rm -f "$written"' EXIT
{
  echo "# Licences of Blood $version"
  echo
  echo "The binary in this package is written in Blood and compiles in parts of Blood's library. This file holds the licence of Blood, its third-party notices and the Unicode licence, as Blood $version ships them. Not every part that they name is in the binary."
  echo
  echo "## LICENSE"
  echo
  cat "$toolchain/LICENSE"
  echo
  cat "$toolchain/THIRD-PARTY-NOTICES.md"
  echo
  echo "## UNICODE-LICENSE.txt"
  echo
  cat "$toolchain/UNICODE-LICENSE.txt"
} >"$written"

if [ "$check" = false ]; then
  cat "$written" >"$notices"
  echo "wrote $notices"
  exit 0
fi

if ! cmp -s "$written" "$notices"; then
  echo "error: $notices does not hold the licences of Blood $version; run 'sh tools/blood/notices.sh'" >&2
  exit 1
fi
echo "ok: $notices holds the licences of Blood $version"
