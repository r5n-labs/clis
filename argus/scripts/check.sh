#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}

cd "$here"
"$blood" check
findings=$("$blood" lint 2>&1) || { printf '%s\n' "$findings"; exit 1; }
printf '%s\n' "$findings"
printf '%s\n' "$findings" | tail -n 1 | grep -qx 'ok: 0 lint findings'
