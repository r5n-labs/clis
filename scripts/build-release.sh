#!/bin/sh
set -eu

usage() {
  echo "usage: build-release.sh <unit> <output> [--static]" >&2
  exit 2
}

static=false
case "$#:${3:-}" in
  2:) ;;
  3:--static) static=true ;;
  *) usage ;;
esac
unit=$1
out=$2

target=
if [ "$static" = true ]; then
  case "$(uname -s) $(uname -m)" in
    "Linux x86_64")
      target=x86_64-unknown-linux-musl
      ;;
    "Linux aarch64" | "Linux arm64")
      target=aarch64-unknown-linux-musl
      ;;
    *)
      echo "error: --static builds the static musl program on Linux only, not on $(uname -s) $(uname -m)" >&2
      exit 1
      ;;
  esac
fi

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
here=$(CDPATH= cd -- "$repository/pkg/$unit" && pwd)
. "$here/release.conf"
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
pinned=$(sed -n 's/^ *toolchain: *"\(.*\)" *$/\1/p' "$repository/workspace.blood")
found=$("$blood" --version | awk '{ print $2 }')
if [ "$found" != "$pinned" ]; then
  echo "error: $bin is built with Blood $pinned, but $blood is $found" >&2
  exit 1
fi

case $out in
  /*) ;;
  *) out=$(pwd)/$out ;;
esac
mkdir -p "$(dirname -- "$out")"
if [ "$(uname -s) $(uname -m)" = "Linux x86_64" ]; then
  export BLOOD_CPU=generic
fi
cd "$here"
# `s` plans an argus review in a fifth less time than `z`, for about a third more bytes; `3` gains little more.
set -- build --release --opt s --lto full -o "$out"
if [ "$static" = true ]; then set -- "$@" --target "$target"; fi
"$blood" "$@"
size=$(wc -c < "$out" | tr -d ' ')
if [ "$size" -gt "$budget" ]; then
  echo "error: $out is $size bytes, over the $budget-byte budget" >&2
  exit 1
fi
echo "$out: $size bytes (budget $budget)"
