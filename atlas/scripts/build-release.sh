#!/bin/sh
set -eu

if [ $# -ne 1 ]; then
  echo "usage: build-release.sh <output>" >&2
  exit 2
fi

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
pinned=$(sed -n 's/^ *toolchain: *"\(.*\)" *$/\1/p' "$here/package.blood")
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
cd "$here"
"$blood" build --release --opt z --lto full -o "$out"
