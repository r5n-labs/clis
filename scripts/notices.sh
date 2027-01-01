#!/bin/sh
# Writes scripts/BLOOD_NOTICES.md, the licences of the Blood library that every binary compiles
# in, from the toolchain that workspace.blood pins. With --check it only compares.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
notices=$repository/scripts/BLOOD_NOTICES.md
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
  echo "The binary in this package is written in Blood and compiles in parts of Blood's library. This file holds the licence of Blood, its third-party notices and the Unicode licence, as Blood $version ships them. The static Linux binary also links musl 1.2.4; its licence is below. Not every part that they name is in the binary."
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
  echo
  echo "## musl 1.2.4 — MIT License"
  echo
  echo "The static Linux binaries link musl 1.2.4, the C library that Ubuntu 24.04 ships as musl-dev. Its COPYRIGHT file reads:"
  echo
  echo '```text'
  echo 'musl libc'
  echo 'Copyright © 2005-2020 Rich Felker, et al.'
  echo
  echo 'Permission is hereby granted, free of charge, to any person obtaining a copy'
  echo 'of this software and associated documentation files (the "Software"), to deal'
  echo 'in the Software without restriction, including without limitation the rights'
  echo 'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell'
  echo 'copies of the Software, and to permit persons to whom the Software is'
  echo 'furnished to do so, subject to the following conditions:'
  echo
  echo 'The above copyright notice and this permission notice shall be included in all'
  echo 'copies or substantial portions of the Software.'
  echo
  echo 'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR'
  echo 'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,'
  echo 'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE'
  echo 'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER'
  echo 'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,'
  echo 'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE'
  echo 'SOFTWARE.'
  echo '```'
  echo
  echo "Source: <https://musl.libc.org/> (musl 1.2.4, COPYRIGHT)."
} >"$written"

if [ "$check" = false ]; then
  cat "$written" >"$notices"
  echo "wrote $notices"
  exit 0
fi

if ! cmp -s "$written" "$notices"; then
  echo "error: $notices does not hold the licences of Blood $version; run 'sh scripts/notices.sh'" >&2
  exit 1
fi
echo "ok: $notices holds the licences of Blood $version"
