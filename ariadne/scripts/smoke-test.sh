#!/bin/sh
# Starts a build of Ariadne on this machine and looks at what it answers for itself.
#
#   sh ariadne/scripts/smoke-test.sh <program> [<argument>...]
#
# The words start Ariadne: the path of a binary, or an emulator with its options before that path. The
# script needs jq. Ariadne gets a home of its own and no other variables than PATH and TMPDIR.
set -eu

[ $# -gt 0 ] || { echo "usage: smoke-test.sh <program> [<argument>...]" >&2; exit 2; }

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$here/package.blood")
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ariadne smoke.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
mkdir "$scratch/home" "$scratch/project"

fail() {
  echo "error: $1" >&2
  exit 1
}

case $1 in
  */*) program=$(CDPATH= cd -- "$(dirname -- "$1")" && pwd)/$(basename -- "$1"); shift; set -- "$program" "$@" ;;
esac
last=
for word in "$@"; do last=$word; done
case $last in
  /*) ;;
  */*) fail "name the binary by its whole path" ;;
esac

ari() {
  (cd "$scratch/project" && exec env -i HOME="$scratch/home" PATH="$PATH" TMPDIR="$scratch" "$@")
}

[ "$(ari "$@" --version)" = "Ariadne $version" ] || fail "--version does not say Ariadne $version"
ari "$@" --version --json | jq -e --arg version "$version" '.version == $version and .bin == "ari"' > /dev/null || fail "--version --json is not the document of ari $version"
ari "$@" --help | grep -q '^  ari \[' || fail "--help shows no usage"
ari "$@" --help --json | jq -e --arg version "$version" '.version == $version' > /dev/null || fail "--help --json does not describe ari $version"

status=0
ari "$@" no-such-command --json > "$scratch/said" 2> /dev/null || status=$?
[ "$status" -ne 0 ] || fail "an unknown command ended with 0"
jq -e ".error._tag and .error.message" "$scratch/said" > /dev/null || fail "an unknown command gave no JSON failure"

[ -z "$(ls -A "$scratch/home" "$scratch/project" | grep -v ':$')" ] || fail "answering for itself left files behind"
echo "smoke-test: ok, Ariadne $version"
