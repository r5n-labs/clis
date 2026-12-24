#!/bin/sh
set -eu

if [ $# -ne 1 ]; then
  echo "usage: build-release.sh <output>" >&2
  exit 2
fi

budget=1572864
here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
pinned=$(sed -n 's/^ *toolchain: *"\(.*\)" *$/\1/p' "$here/../workspace.blood")
found=$("$blood" --version | awk '{ print $2 }')
if [ "$found" != "$pinned" ]; then
  echo "error: atlas is built with Blood $pinned, but $blood is $found" >&2
  exit 1
fi

out=$1
case $out in
  /*) ;;
  *) out=$(pwd)/$out ;;
esac
mkdir -p "$(dirname -- "$out")"
if [ "$(uname -s) $(uname -m)" = "Linux x86_64" ]; then
  export BLOOD_CPU=generic
fi
cd "$here"
"$blood" build --release --opt z --lto full -o "$out"
size=$(wc -c < "$out" | tr -d ' ')
if [ "$size" -gt "$budget" ]; then
  echo "error: $out is $size bytes, over the $budget-byte budget" >&2
  exit 1
fi
echo "$out: $size bytes (budget $budget)"
