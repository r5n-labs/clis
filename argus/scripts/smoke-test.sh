#!/bin/sh
# Reviews one file of every language and format with a build of Argus, up to where a model is asked.
#
#   sh argus/scripts/smoke-test.sh <program> [<argument>...]
#
# The words start Argus: the path of a binary, or an emulator with its options before that path. The
# script plans the review of a commit with changes, saves it and writes its HTML page. It needs git
# and jq, no key and no network.
set -eu

[ $# -gt 0 ] || { echo "usage: smoke-test.sh <program> [<argument>...]" >&2; exit 2; }

scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus smoke.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

project=$scratch/project
config="$scratch/reviewer's state/config.json"
plan=$scratch/plan.json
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

"$@" report create --base HEAD --config "$config" > /dev/null
"$@" report export --html "$page" --config "$config" > /dev/null
for part in 'id="argus-report-data"' 'id="root"' "default-src 'none'"; do
  grep -qF "$part" "$page" || fail "the HTML page has no $part"
done
echo "smoke-test: ok, $(jq .summary.pending "$plan") checks planned"
