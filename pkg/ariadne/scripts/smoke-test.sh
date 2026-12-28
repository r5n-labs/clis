#!/bin/sh
# Starts a build of Ariadne on this machine, looks at what it answers for itself, lets it verify a small
# git repository, installs it there with the hooks of an agent, and takes a task from its title to its end.
#
#   sh pkg/ariadne/scripts/smoke-test.sh <program> [<argument>...]
#
# The words start Ariadne: the path of a binary, or an emulator with its options before that path. The
# script needs git and jq. Ariadne gets a home of its own, looks for no newer release, and gets no other
# variables than PATH and TMPDIR.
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
  (cd "$scratch/project" && exec env -i HOME="$scratch/home" PATH="$PATH" TMPDIR="$scratch" ARI_UPDATE_CHECK=0 "$@")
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

# The hooks call `ari` from PATH, so this build stands there under that name, in the fixture only.
mkdir "$scratch/bin"
{
  echo '#!/bin/sh'
  printf 'exec'
  for word in "$@"; do printf " '%s'" "$word"; done
  echo ' "$@"'
} > "$scratch/bin/ari"
chmod 755 "$scratch/bin/ari"
PATH=$scratch/bin:$PATH

# expect <exit code> <jq filter> <words of ari>...
expect() {
  wanted=$1
  filter=$2
  shift 2
  status=0
  ari ari "$@" > "$scratch/said" 2> "$scratch/progress" || status=$?
  [ "$status" -eq "$wanted" ] || fail "ari $* ended with $status: $(cat "$scratch/said" "$scratch/progress")"
  jq -e "$filter" "$scratch/said" > /dev/null || fail "ari $* answered $(cat "$scratch/said")"
}

# Asks the hook that Claude Code would call before it writes <path>, and says what the hook decided.
before_edit() {
  command=$(jq -er '[.hooks.PreToolUse[] | select(.matcher | test("Write")) | .hooks[].command] | if length == 1 then .[0] else error("not one hook") end' "$scratch/project/.claude/settings.json") || fail "ari install wrote no hook for an edit"
  jq -n --arg cwd "$scratch/project" --arg path "$scratch/project/$1" \
    '{ session_id: "smoke", hook_event_name: "PreToolUse", tool_name: "Write", cwd: $cwd, tool_input: { file_path: $path, content: "" } }' > "$scratch/payload"
  ari sh -c "$command" < "$scratch/payload" > "$scratch/said" 2> "$scratch/progress" || fail "the hook '$command' failed: $(cat "$scratch/progress")"
  jq -r '.hookSpecificOutput.permissionDecision // "allow"' "$scratch/said" | grep . || echo allow
}

expect 0 . install --agent claude --hooks --yes --json
commit_all "ari for this project"
base=$(in_git rev-parse HEAD)

expect 0 '.id == "say-hello" and .status == "draft"' task --new "Say hello" --scope greeting.txt --json
cat > "$scratch/project/.ari/tasks/say-hello.md" <<'END'
---
title: "Say hello"
pack: "basic"
scope: [greeting.txt]
lock: [change.txt]
criteria:
  - id: "AC-1"
    text: "The greeting says hello"
    checks: [greeting]
checks:
  greeting:
    run: grep -qx hello greeting.txt
    expect: pass
---
The project has no greeting.
END
commit_all "plan the greeting"
expect 0 '.id == "say-hello" and .stage == "implement"' task say-hello --start --json

[ "$(before_edit change.txt)" = deny ] || fail "the hook allowed an edit of a locked file"
[ "$(before_edit greeting.txt)" = allow ] || fail "the hook refused an edit inside the scope: $(cat "$scratch/said")"

expect 1 '.ok == false' check --json
echo hello > "$scratch/project/greeting.txt"
expect 0 '.ok == true' check --json
expect 0 '.outcome == "done"' done --json
expect 0 '.active == false and .task.record.status == "done" and (.task.record.evidence | length) > 0' task say-hello --json
commit_all "say hello"
expect 0 '.failed == [] and .uncovered == []' verify --base "$base" --json
echo "smoke-test: ok, Ariadne $version"
