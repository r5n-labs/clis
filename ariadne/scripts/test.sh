#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}

cd "$here"
mkdir -p .build
"$blood" build -o .build/ari
"$blood" build ariadne.helper.main -o .build/helper
ARIADNE_BIN="$here/.build/ari" BLOOD_TEST_TIMEOUT_MS="${BLOOD_TEST_TIMEOUT_MS:-300000}" "$blood" test ariadne --all-reaching "$@"
