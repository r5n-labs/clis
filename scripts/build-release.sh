#!/bin/sh
set -eu

if [ $# -ne 2 ]; then
  echo "usage: build-release.sh <unit> <output>" >&2
  exit 2
fi

unit=$1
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

out=$2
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
"$blood" build --release --opt s --lto full -o "$out"
size=$(wc -c < "$out" | tr -d ' ')
if [ "$size" -gt "$budget" ]; then
  echo "error: $out is $size bytes, over the $budget-byte budget" >&2
  exit 1
fi
echo "$out: $size bytes (budget $budget)"
