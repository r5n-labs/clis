#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

config=$repository/.argus/config.json
argus=$repository/node_modules/.bin/argus
[ -x "$argus" ] || { echo "error: $argus is missing; run npm ci in $repository first" >&2; exit 1; }
# plan <directory> <configuration>: a dry run, which gets no variable that could name a model or a key.
plan() {
  run env -i HOME="$HOME" PATH="$PATH" TMPDIR="$TMPDIR" sh -c 'cd "$1" && exec "$2" run --dry-run --json --base HEAD --config "$3"' sh "$1" "$argus" "$2"
  cp "$scratch/said" "$scratch/plan.json"
}
state() { find "$repository/.argus" -type f -exec shasum -a 256 {} + | LC_ALL=C sort; }

it "reviews Blood from the repository root, and no tool state, dependency or fixture"
holds "the files" "$config" '.root == ".." and .include == ["**/*.blood"] and .maxRequestBytes >= 200000
  and (["**/.claude/**", "**/.ari/**", "**/.argus/**", "**/.sisyphus/**", "**/node_modules/**", "**/dist/**", "**/fixtures/**"] - .exclude == [])'

it "asks exactly these questions, each group in a single context mode"
holds "the questions" "$config" '
  .questions | map_values(select(length > 0)) | map_values({ context: (map(.context) | unique), ids: map(.id) }) == {
    methods: { context: ["class"], ids: ["naming-accuracy", "blood-hidden-failure", "blood-swallowed-variant", "blood-trap-on-input", "blood-closure-services",
      "blood-cleanup-on-failure", "blood-error-context", "blood-ownership-verbs", "blood-repeated-work"] },
    classes: { context: ["references"], ids: ["blood-illegal-states", "blood-effect-boundary"] },
    tests: { context: ["references"], ids: ["test-meaningfulness", "test-promises", "blood-test-isolation"] },
    changes: { context: ["references"], ids: ["change-regression"] } }'

it "names the files of every question, and flags no missing explanation"
holds "include" "$config" '[.questions[][] | select((.include // []) - ["**", "**/*.blood", "**/!(*_tests).blood"] != [] or (.include // []) == []) | .id] == []'
holds "flag" "$config" '[.questions[][] | select((.flag // []) | index("needs_explanation")) | .id] == []'

it "plans every question for a repository laid out like this one, without a model"
project=$scratch/project
place "$project/.argus/config.json" < "$config"
place "$project/atlas/src/greeter.blood" <<'BLOOD'
namespace demo

pub struct Greeter {
    prefix: str
}

extend Greeter {
    pub fn greet(self: &Self, name: str) -> str { "${self.prefix}, $name" }
}
BLOOD
place "$project/atlas/src/greeter_tests.blood" <<'BLOOD'
namespace demo

@test
fn greets_by_name() {
    let greeter = Greeter { prefix: "Hello" }
    assert_eq(greeter.greet("Ada"), "Hello, Ada")
}
BLOOD
echo 'fn ignored() {}' | place "$project/atlas/fixtures/ignored.blood"
commit_all "$project"
sed 's/, \$name/! $name/' "$project/atlas/src/greeter.blood" | place "$project/changed"
mv "$project/changed" "$project/atlas/src/greeter.blood"
plan "$project" "$project/.argus/config.json"
same "exit code with [$told]" "$status" 0
holds "the plan" "$scratch/plan.json" --slurpfile config "$config" '
  .summary.blocked == 0 and .summary.checked == 0 and ([$config[0].questions[][].id] - [.results[].question] == [])
  and ([.results[].path] | unique == ["atlas/src/greeter.blood", "atlas/src/greeter_tests.blood"])'

it "plans this repository with nothing blocked or skipped, and writes nothing beside the configuration"
before=$(state)
plan "$repository" "$config"
same "exit code with [$told]" "$status" 0
holds "the plan" "$scratch/plan.json" '.summary | .blocked == 0 and .files > 1000'
holds "grammar" "$scratch/plan.json" '(.skipped // []) == []'
same "the directory of argus" "$(state)" "$before"

it "keeps the state of argus out of git and the configuration in it"
for path in cache/x reports/x reviews/x verifications/x x; do
  git -C "$repository" check-ignore -q --no-index -- ".argus/$path" || wrong ".argus/$path is not ignored"
done
if git -C "$repository" check-ignore -q --no-index -- .argus/config.json; then wrong "the configuration is ignored"; fi

finish
