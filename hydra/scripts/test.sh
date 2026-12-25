#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}

cd "$here"
mkdir -p .build
"$blood" build -o .build/hydra
HYDRA_BIN="$here/.build/hydra" BLOOD_TEST_TIMEOUT_MS="${BLOOD_TEST_TIMEOUT_MS:-300000}" "$blood" test hydra "$@"
