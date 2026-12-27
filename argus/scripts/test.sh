#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}

cd "$here"
mkdir -p .build
"$blood" build -o .build/argus
"$blood" build argus.lock_racer.main -o .build/lock-racer
"$blood" build argus.signal_runner.main -o .build/signal-runner
ARGUS_BIN="$here/.build/argus" BLOOD_TEST_TIMEOUT_MS="${BLOOD_TEST_TIMEOUT_MS:-300000}" "$blood" test argus --all-reaching "$@"
