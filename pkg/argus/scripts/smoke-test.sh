#!/bin/sh
# Reviews one file of every language and format with a build of Argus and a stand-in for the model.
#
#   sh pkg/argus/scripts/smoke-test.sh <program> [<argument>...]
#
# The words start Argus: the path of a binary, or an emulator with its options before that path. The
# script plans the review of a commit with changes, has it answered, saves it and writes its HTML page.
# With the path of an older Argus in ARGUS_BEFORE, that one asks for the answers, and the build has to
# find them all. It needs git, jq and a C compiler, no key and no network.
set -eu

[ $# -gt 0 ] || { echo "usage: smoke-test.sh <program> [<argument>...]" >&2; exit 2; }

scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus smoke.XXXXXX")
server=
trap '[ -z "$server" ] || kill "$server"; rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

project=$scratch/project
config="$scratch/reviewer's state/config.json"
plan=$scratch/plan.json
asked=$scratch/asked
page=$scratch/page.html
mkdir "$project" "$scratch/home"
export HOME="$scratch/home" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
unset TYPESAFE_API_URL CLEF_API_URL CLEF_FLASH_API_URL

in_project() {
  git -C "$project" -c user.name=smoke -c user.email=smoke@example.invalid "$@"
}

fail() {
  echo "error: $1" >&2
  exit 1
}

cat > "$project/types.ts" <<'SOURCE'
export type * from "./widget";
export type Value = import("./widget").Props[];
SOURCE
cat > "$project/widget.tsx" <<'SOURCE'
export interface Props { title: string }
export const Widget = () => <div>Ready</div>;
SOURCE
printf 'extends Node\nclass_name Player\nfunc score() -> int:\n\treturn 7\n' > "$project/player.gd"
cat > "$project/zoo.blood" <<'SOURCE'
namespace zoo

pub struct Fox { age: u64 }

pub fn Fox.older(f: Fox) -> u64 { f.age + 1 }

test "a fox grows older" { assert Fox { age: 1 }.older() == 2 }
SOURCE
cat > "$project/settings.tres" <<'SOURCE'
[gd_resource type="Resource" format=3]

[resource]
resource_name = &"Example"
SOURCE
cat > "$project/messages.po" <<'SOURCE'
msgid ""
msgstr ""
"Content-Type: text/plain; charset=UTF-8\n"

msgid "constructor"
msgstr "Ready"
SOURCE

in_project init -q
in_project add .
in_project commit -q -m "Start"
printf 'extends Node\nclass_name Player\nfunc score() -> int:\n\treturn 8\n' > "$project/player.gd"

"$@" --version
"$@" init --root "$project" --config "$config" --preset all > /dev/null
"$@" run --dry-run --base HEAD --config "$config" --json > "$plan"
jq -e '
  .skipped == [] and .summary.files == 6 and .summary.checked == 0 and .summary.blocked == 0
  and ([.results[].group] | unique) == ["changes", "classes", "methods", "tests", "translations"]
  and ([.results[].path] | unique) == ["messages.po", "player.gd", "widget.tsx", "zoo.blood"]
' "$plan" > /dev/null || { jq . "$plan" >&2; fail "the plan is not the one of the six files"; }

# Stands in for the model: chooses the first answer of every question, and notes each request.
cat > "$scratch/answer.sh" <<'ANSWER'
while IFS= read -r line; do
  line=$(printf %s "$line" | tr -d '\r')
  [ -n "$line" ] || break
  case $line in [Cc]ontent-[Ll]ength:*) length=${line#*:} ;; esac
done
echo request >> "$1"
answer=$(head -c "$((length))" | jq -ac '{
  model, usage: { input_tokens: 100, output_tokens: 10 },
  answers: .questions | map_values(.criteria | keys_unsorted | . as $choices | {
    type: "choice", choice: .[0], confidence: 1,
    probabilities: map({ key: ., value: (if . == $choices[0] then 1 else 0 end) }) | from_entries
  })
}')
printf 'HTTP/1.1 200 OK\r\nContent-Length: %s\r\nConnection: close\r\n\r\n%s' "${#answer}" "$answer"
ANSWER
: > "$asked"
cc -o "$scratch/server" "$(dirname -- "$0")/stand-in-server.c"
"$scratch/server" sh "$scratch/answer.sh" "$asked" > "$scratch/port" &
server=$!
tries=0
until [ -s "$scratch/port" ]; do
  tries=$((tries + 1))
  kill -0 "$server" 2>/dev/null || fail "the stand-in for the model did not start"
  [ "$tries" -le 600 ] || fail "the stand-in for the model did not print its port within 60 seconds"
  sleep 0.1
done
export TYPESAFE_API_KEY=fixture-key TYPESAFE_API_URL="http://127.0.0.1:$(cat "$scratch/port")/v1/review"

if [ -n "${ARGUS_BEFORE:-}" ]; then
  "$ARGUS_BEFORE" run --base HEAD --config "$config" --limit 1000 > /dev/null
else
  "$@" run --base HEAD --config "$config" --limit 1000 > /dev/null
fi
requests=$(wc -l < "$asked" | tr -d ' ')
[ "$requests" -gt 0 ] || fail "nobody asked the model"
"$@" run --base HEAD --config "$config" --limit 1000 > /dev/null
[ "$(wc -l < "$asked" | tr -d ' ')" = "$requests" ] || fail "a second run asked the model again"
"$@" run --dry-run --base HEAD --config "$config" --json > "$scratch/answered.json"
jq -e --slurpfile planned "$plan" '
  .summary.pending == 0 and .summary.checked == $planned[0].summary.pending
' "$scratch/answered.json" > /dev/null || fail "the answers of the model were not kept"

"$@" report create --base HEAD --config "$config" > /dev/null
"$@" report export --html "$page" --config "$config" > /dev/null
for part in 'id="argus-report-data"' 'id="root"' "default-src 'none'"; do
  grep -qF "$part" "$page" || fail "the HTML page has no $part"
done
echo "smoke-test: ok, $(jq .summary.pending "$plan") checks answered with $requests requests"
