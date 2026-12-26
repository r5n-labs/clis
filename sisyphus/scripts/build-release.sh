#!/bin/sh
set -eu

exec sh "$(dirname -- "$0")/../../tools/blood/build-release.sh" sisyphus "$@"
