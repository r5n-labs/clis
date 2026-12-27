#!/bin/sh
# Starts a build of Ariadne on this machine, looks at what it answers for itself, and lets it verify a
# small git repository.
#
#   sh ariadne/scripts/smoke-test.sh <program> [<argument>...]
#
# The words start Ariadne: the path of a binary, or an emulator with its options before that path. The
# script needs git and jq. Ariadne gets a home of its own and no other variables than PATH and TMPDIR.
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

in_git() {
  (cd "$scratch/project" && exec env -i HOME="$scratch/home" PATH="$PATH" GIT_CONFIG_NOSYSTEM=1 git -c user.name=smoke -c user.email=smoke@example.com "$@")
}

commit_all() {
  in_git add -A
  in_git commit -q -m "$1"
}

# What a verification must not change: the files outside git's own directory, the commits and the branches.
state() {
  (cd "$scratch" && find home project -name .git -prune -o -type f -exec cksum {} + | LC_ALL=C sort -k 3)
  in_git status --porcelain
  in_git for-each-ref
}

verify() {
  before=$(state)
  status=0
  ari "$@" verify --base "$base" --json > "$scratch/said" 2> "$scratch/progress" || status=$?
  [ "$(state)" = "$before" ] || fail "ari verify changed the project or its home"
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

in_git init -q
mkdir "$scratch/project/.ari"
echo '{ "requireTask": true }' > "$scratch/project/.ari/config.json"
commit_all "a project that asks for a task"
base=$(in_git rev-parse HEAD)

verify "$@"
[ "$status" -eq 0 ] || fail "ari verify ended with $status on a range without a change: $(cat "$scratch/progress")"
jq -e --arg base "$base" '.mode == "base" and .ref == $base and .failed == [] and .uncovered == []' "$scratch/said" > /dev/null || fail "ari verify found something in a range without a change"

echo change > "$scratch/project/change.txt"
commit_all "a change without a task"
change=$(in_git rev-parse HEAD)

verify "$@"
[ "$status" -eq 1 ] || fail "ari verify ended with $status on a change without a task: $(cat "$scratch/progress")"
jq -e --arg change "$change" '[.uncovered[] | [.commit, .path]] == [[$change, "change.txt"]]' "$scratch/said" > /dev/null || fail "ari verify does not name the change without a task"
echo "smoke-test: ok, Ariadne $version"
