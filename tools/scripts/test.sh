#!/bin/sh
# Runs the tests of the tools, the workflows and the documents.
#
#   sh tools/scripts/test.sh [<name>...]    for example: test.sh release-units documents
#
# They need git, jq, node, npm, perl, ruby and `npm ci`, and no toolchain of Blood.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ $# -eq 0 ]; then
  for file in "$here"/*-tests.sh; do set -- "$@" "$(basename -- "$file" -tests.sh)"; done
fi

failed=
for name in "$@"; do
  [ -f "$here/$name-tests.sh" ] || { echo "error: there is no $here/$name-tests.sh" >&2; exit 2; }
  sh "$here/$name-tests.sh" || failed="$failed $name"
done
[ -z "$failed" ] || { echo "test.sh: failed:$failed" >&2; exit 1; }
echo "test.sh: ok"
