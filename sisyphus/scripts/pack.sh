#!/bin/sh
set -eu

exec sh "$(dirname -- "$0")/../../tools/blood/pack.sh" sisyphus "$@"
