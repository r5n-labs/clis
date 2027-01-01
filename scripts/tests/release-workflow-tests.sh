#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

release=$scratch/release.json
release_pr=$scratch/release-pr.json
ci=$scratch/ci.json
yaml_json .github/workflows/release.yml "$release"
yaml_json .github/workflows/release-pr.yml "$release_pr"
yaml_json .github/workflows/ci.yml "$ci"
on_release="startsWith(github.event.head_commit.message, 'chore(release):')"
released="needs.plan.outputs.released == 'true'"
commit=0123456789abcdef0123456789abcdef01234567

# with_sis <report> <exit code>: a checkout in which sis prints a report, and its words stand in $work/calls.
work=$scratch/work
with_sis() {
  rm -rf "$scratch/work"
  mkdir "$work"
  printf '%s\n' "$1" | place "$work/report"
  place "$work/node_modules/.bin/sis" 755 <<STUB
#!/bin/sh
printf '%s\n' "\$*" >> "$work/calls"
cat "$work/report"
exit $2
STUB
  for file in calls output summary; do : > "$work/$file"; done
}
in_work() {
  workflow=$1 job=$2 step=$3
  shift 3
  run_step "$workflow" "$job" "$step" "$work" GITHUB_OUTPUT="$work/output" GITHUB_STEP_SUMMARY="$work/summary" RUNNER_TEMP="$work" "$@"
}

it "publishes only a release commit that lands on develop, and cannot be started by hand"
holds "triggers" "$release" '.["true"] == { push: { branches: ["develop"] } }'
holds "conditions" "$release" --arg on_release "$on_release" --arg released "$released" '
  .jobs["release-source"].if == $on_release and .jobs.tested.if == $on_release and .jobs.plan.if == $on_release and .jobs.binaries.if == $released
  and .jobs.release.if == (["!cancelled()", $on_release, "needs.release-source.result == '\''success'\''", "needs.tested.result == '\''success'\''", "needs.plan.result == '\''success'\''",
    "(needs.binaries.result == '\''success'\'' || needs.binaries.result == '\''skipped'\'')"] | join(" && "))'
holds "the jobs" "$release" '(.jobs | keys == ["binaries", "plan", "release", "release-source", "tested"]) and .jobs.release.needs == ["release-source", "tested", "plan", "binaries"] and .jobs.binaries.needs == "plan"'

it "runs only the publishing job in the release environment and with the right to publish"
holds "rights" "$release" '
  .permissions == { actions: "read", contents: "write", "id-token": "write" } and .jobs.release.environment == "release" and (.jobs.release | has("permissions") | not)
  and ([.jobs["release-source", "plan", "binaries"] | .permissions == { contents: "read" } and (has("environment") | not)] | all)
  and (.jobs.tested | .permissions == { actions: "read", contents: "read" } and (has("environment") | not))'

it "works on the pushed release commit, and leaves the token only with the job that pushes the tags"
holds "checkouts" "$release" '
  [.jobs | to_entries[] | .key as $job | .value.steps[] | select(.uses // "" | startswith("actions/checkout@")) | .with
    | .ref == "${{ github.sha }}" and (if $job == "release" then .token == "${{ secrets.GITHUB_TOKEN }}" and (has("persist-credentials") | not) else .["persist-credentials"] == false and (has("token") | not) end)] | length == 5 and all'
holds "full history" "$release" '[.jobs["release-source", "release"].steps[] | select(.uses // "" | startswith("actions/checkout@")) | .with["fetch-depth"]] == [0, 0]'
lacks "the address of the remote" "$(cat "$repository/.github/workflows/release.yml")" "x-access-token"
lacks "the address of the remote" "$(cat "$repository/.github/workflows/release.yml")" "git remote set-url"

it "starts sis from the lock file only, so that a missing installation never fetches a foreign package"
for file in "$release" "$release_pr" "$ci"; do
  holds "$file" "$file" '[.jobs[].steps[].run // ""] | all(test("(^|\\s)(npx|npm exec|sis)\\s") | not)'
done
holds "the installation before it" "$release" '[.jobs["release-source", "release"].steps | (map(.uses) | index("./.github/actions/setup")) < (map(.run // "" | contains("node_modules/.bin/sis")) | index(true))] | all'

it "checks the release source before anybody is asked for an approval"
holds "the job" "$release" '.jobs["release-source"] | .name == "Release source" and .["runs-on"] == "ubuntu-latest" and (.["timeout-minutes"] | type == "number")'
for case in planned:0 blocked:1; do
  with_sis "{\"mode\":\"publish-only\",\"status\":\"${case%:*}\"}" "${case#*:}"
  in_work "$release" release-source "Check the release source"
  same "$case" "$status" 0
  same "words" "$(cat "$work/calls")" "roll --publish-only --dry-run --tags --no-npm --json"
  lacks "$case" "$said" "::error"
done
stale='{"_tag":"ReleaseSourceChanged","message":"Current checkout does not match","hint":"100% stale"}'
for case in "{\"error\":$stale,\"status\":\"failed\"}|ReleaseSourceChanged - Current checkout does not match - 100%25 stale" \
  "{\"error\":$stale}|ReleaseSourceChanged - Current checkout does not match - 100%25 stale" \
  "Segmentation fault|The publish-only check exited with 1 and wrote no typed error; see the report above"; do
  with_sis "${case%%|*}" 1
  in_work "$release" release-source "Check the release source"
  same "$case" "$status" 1
  same "$case" "$(printf '%s\n' "$said" | grep '^::error')" "::error title=Release source::${case#*|}"
done

it "waits until CI has passed for the files of the release, and repeats none of its tests"
holds "the job" "$release" '.jobs.tested | .["runs-on"] == "ubuntu-latest" and (.["timeout-minutes"] | type == "number") and .steps[-1].env == { GH_TOKEN: "${{ secrets.GITHUB_TOKEN }}" }
  and .steps[-1].run == "sh scripts/ci-passed.sh \"$GITHUB_SHA\""'
holds "the tests" "$release" '[.jobs[].steps[].run // "" | select(test("scripts/(test|launcher-test)\\.sh"))] == ["sh scripts/test.sh repository"]'

it "plans the binaries from the release commit and gives the plan to the other jobs"
holds "the plan" "$release" '.jobs.plan | .outputs == (["binaries", "released", "units"] | map({ (.): "${{ steps.plan.outputs.\(.) }}" }) | add)
  and (.steps[] | select(.id == "plan") | .run == "sh scripts/release-units.sh plan")'
holds "the matrix" "$release" '.jobs.binaries | .strategy.matrix == { include: "${{ fromJSON(needs.plan.outputs.binaries) }}" } and .["runs-on"] == "${{ matrix.runner }}"'

it "builds a published binary with nothing from a cache or from the registry"
holds "the steps" "$release" '
  .jobs.binaries.steps as $steps
  | ($steps[] | select(.uses == "./.github/actions/blood") | .with == { cache: "false", package: "${{ matrix.root }}/package.blood" })
  and ([$steps[].uses // empty | split("@")[0]] == ["actions/checkout", "./.github/actions/blood", "actions/upload-artifact"])
  and ([$steps[].run // "" | select(test("npm (ci|install)"))] == [])
  and ([$steps[].run // "" | select(contains("${{"))] == [])
  and ([$steps[] | (.run // .uses) as $what
    | (["blood pkg fetch", "scripts/build-release.sh", "actions/upload-artifact"] | map(. as $part | $what | contains($part)) | index(true)) // empty] == [0, 1, 2])'
holds "the packages of the unit" "$release" '.jobs.binaries.steps[] | select(.run == "~/.blood/bin/blood pkg fetch") | .["working-directory"] == "${{ matrix.root }}"'
holds "the upload" "$release" '.jobs.binaries.steps[-1].with | .name == "${{ matrix.unit }}-${{ matrix.platform }}" and .overwrite == true and .["if-no-files-found"] == "error"
  and .path == "${{ runner.temp }}/binary/${{ matrix.unit }}-${{ matrix.platform }}"'

# build <platform> <budget>: the step that builds a binary, for a unit whose binary is its own name.
build() {
  : > "$scratch/unit/summary"
  run_step "$release" binaries "Build the release binary" "$scratch/unit" BUDGET="$2" GITHUB_SHA="$commit" GITHUB_STEP_SUMMARY="$scratch/unit/summary" \
    PLATFORM="$1" RUNNER_TEMP="$scratch/unit" UNIT=tool
}
new_unit() {
  rm -rf "$scratch/unit"
  echo 'printf "binary for %s" "$(basename "$2")" > "$2"' | place "$scratch/unit/scripts/build-release.sh"
  echo budget=64 | place "$scratch/unit/tool/release.conf"
  for member in tool-darwin-arm64 tool-linux-x64 tool-linux-arm64 tool; do echo "{\"name\":\"@r5n/$member\"}" | place "$scratch/unit/tool/npm/$member/package.json"; done
  jq -n '{ currentRelease: { packages: { "@r5n/tool": { newVersion: "1.0.0" } } },
    units: { tool: { root: "tool", members: (["tool-darwin-arm64", "tool-linux-x64", "tool-linux-arm64", "tool"] | map("tool/npm/\(.)/package.json")) } } }' | place "$scratch/unit/.sisyphus/config.json"
}

it "writes beside each binary what the release job checks, and reports its size"
holds "the static build" "$release" '.jobs.binaries.steps[] | select(.name == "Build the release binary") | .run | contains("--static") and contains("record_binary")'
new_unit
digest() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
for platform in darwin-arm64 linux-x64 linux-arm64; do
  build "$platform" 64
  name="binary for tool-$platform"
  same "$platform with [$told]" "$status" 0
  expected="| Binary | Bytes | Budget | SHA-256 |
| --- | --- | --- | --- |
| tool-$platform | ${#name} | 64 | $(digest "$scratch/unit/binary/tool-$platform/tool-$platform") |"
  case $platform in
    linux-*)
      static_name="binary for tool-$platform-static"
      expected="$expected
| tool-$platform-static | ${#static_name} | 64 | $(digest "$scratch/unit/binary/tool-$platform/tool-$platform-static") |"
      [ -e "$scratch/unit/binary/tool-$platform/tool-$platform-static.json" ] || wrong "$platform static has no sidecar"
      ;;
  esac
  same "$platform summary" "$(cat "$scratch/unit/summary")" "$expected"
done
run sh -c 'cd "$1" && exec sh "$2" verify binary binaries "$3"' sh "$scratch/unit" "$repository/scripts/release-units.sh" "$commit"
same "the check of the release job with [$said$told]" "$status" 0
same "the binary" "$(cat "$scratch/unit/binaries/tool-darwin-arm64")" "binary for tool-darwin-arm64"
for platform in linux-x64 linux-arm64; do
  same "the static binary" "$(cat "$scratch/unit/binaries/tool-$platform-static")" "binary for tool-$platform-static"
done

it "fails a binary over its budget before it writes anything beside it"
new_unit
build linux-x64 1
same "exit code" "$status" 1
has "the message" "$said" "::error title=Binary size::tool-linux-x64 is 25 bytes, over its budget of 1 bytes"
[ ! -e "$scratch/unit/binary/tool-linux-x64/tool-linux-x64.json" ] || wrong "the file beside the binary was written"

it "tests, checks the binaries against the release commit, and only then publishes"
holds "the order" "$release" --arg released "$released" '
  .jobs.release.steps as $steps | (["Test before release", "Download the release unit binaries", "Check the release unit binaries", "Publish the prepared release"] | map(. as $name | $steps | map(.name) | index($name))) as $at
  | ($at | all(. != null) and . == sort) and ($steps[$at[0]] | .run == "sh scripts/test.sh repository" and (has("if") | not)) and ($steps[$at[3]] | has("if") | not)
  and ($steps[$at[1]] | .if == $released and .with == { path: "${{ runner.temp }}/release-artifacts" }) and $steps[$at[2]].if == $released
  and ($steps[$at[2]].run | split("\n")[0:2] == ["sh scripts/release-units.sh verify \"$RUNNER_TEMP/release-artifacts\" \"$RUNNER_TEMP/binaries\" \"$GITHUB_SHA\"", "echo \"SIS_PREBUILT_DIR=$RUNNER_TEMP/binaries\" >> \"$GITHUB_ENV\""])'

it "publishes the prepared release or resumes an unfinished one, and pushes no branch"
printf '#!/bin/sh\n[ "$1" != --version ] || echo 11.0.0\n' | place "$bin/npm" 755
for case in "fresh|roll --publish-only --json --yes" "active|roll --resume --json"; do
  with_sis '{"published":true,"publishedPackages":["@r5n/tool"],"warnings":["slow"]}' 0
  mkdir "$work/ledger"
  [ "${case%%|*}" = fresh ] || : > "$work/ledger/active.json"
  in_work "$release" release "Publish the prepared release" SIS_RELEASE_DIR="$work/ledger" NPM_VERSION=11
  same "$case with [$told]" "$status" 0
  same "$case" "$(cat "$work/calls")" "${case#*|}"
  has "warnings" "$said" "::warning title=Sisyphus release::slow"
  same "outputs" "$(tr '\n' ' ' < "$work/output")" 'published=true publishedPackages<<SIS_JSON_EOF ["@r5n/tool"] SIS_JSON_EOF '
done
with_sis '{"published":false}' 3
in_work "$release" release "Publish the prepared release" SIS_RELEASE_DIR="$work/ledger" NPM_VERSION=11
same "a failure of sis" "$status" 3
rm "$bin/npm"

it "signs the published packages with npm provenance"
holds "the publish step" "$release" '[.jobs.release.steps[] | select(.id == "roll") | .env.NPM_CONFIG_PROVENANCE] == ["true"]'
lacks "provenance off" "$(cat "$repository/.github/workflows/release.yml")" 'NPM_CONFIG_PROVENANCE: "false"'

it "keeps the credentials of the job out of the tests"
ACTIONS_ID_TOKEN_REQUEST_TOKEN=synthetic ACTIONS_ID_TOKEN_REQUEST_URL=http://127.0.0.1:9/token run env ACTIONS_ID_TOKEN_REQUEST_TOKEN=synthetic \
  ACTIONS_ID_TOKEN_REQUEST_URL=http://127.0.0.1:9/token NODE_AUTH_TOKEN=synthetic sh -c '. "$1"; env' "$repository/scripts/tests/probe" "$repository/scripts/tests/testing.sh"
has "the environment of a test" "$said" "ARI_UPDATE_CHECK=0"
lacks "the environment of a test" "$said" synthetic

it "restores the ledger before a release goes on, and saves it afterwards"
holds "the order" "$release" '
  .jobs.release.steps as $steps
  | [($steps | map(.uses // "" | startswith("actions/checkout@")) | index(true)), ($steps | map(.name) | index("Reset release state")), ($steps | map(.name) | index("Find release state of an earlier attempt")),
     ($steps | map(.name) | index("Restore release state")), ($steps | map(.name) | index("Remove restored release lock")), ($steps | map(.name) | index("Publish the prepared release")),
     ($steps | map(.id) | index("release-state")), ($steps | map(.name) | index("Save release state"))]
  | all(. != null) and . == sort'
holds "the ledger is an artifact of this run" "$release" '
  [.jobs.release.steps[] | { (.name // .uses): . }] | add
  | (.["Restore release state"] | (.uses | startswith("actions/download-artifact@")) and .if == "steps.earlier-attempt.outputs.found == '\''true'\''" and .with == { name: "sisyphus-release-state", path: "${{ env.SIS_RELEASE_DIR }}" })
  and (.["Find release state of an earlier attempt"] | .id == "earlier-attempt" and .if == "github.run_attempt > 1")
  and (.["Save release state"] | (.uses | startswith("actions/upload-artifact@")) and .if == "always() && steps.release-state.outputs.save == '\''true'\''"
    and .with == { name: "sisyphus-release-state", path: "${{ env.SIS_RELEASE_DIR }}", "include-hidden-files": true, overwrite: true, "retention-days": 30 })
  and .["Inspect release state"].if == "always()"'
holds "no cache" "$release" '[.jobs[].steps[].uses // "" | select(startswith("actions/cache"))] == []'
holds "the binaries stay as long as the ledger" "$release" '.jobs.binaries.steps[-1].with["retention-days"] == 30'

it "lets one release run at a time, never cancels it, and keeps other pushes out of its queue"
holds "concurrency" "$release" --arg on_release "$on_release" '.concurrency == { "cancel-in-progress": false,
  group: "${{ \($on_release) && format('\''sisyphus-release-{0}'\'', github.ref_name) || format('\''no-release-{0}'\'', github.run_id) }}" }'

it "looks for the ledger of an earlier attempt, and stops when it cannot"
# find_ledger <artifacts as JSON> <exit code of gh>
find_ledger() {
  with_sis '' 0
  printf '{"artifacts":%s}\n' "$1" | place "$work/artifacts"
  printf '#!/bin/sh\necho "$*" >> "%s"\ncat "%s"\nexit %s\n' "$work/calls" "$work/artifacts" "$2" | place "$bin/gh" 755
  in_work "$release" release "Find release state of an earlier attempt" GITHUB_REPOSITORY=owner/repo GITHUB_RUN_ID=4242
}
for case in '[{"name":"sisyphus-release-state","expired":false}]|found=true' '[]|' '[{"name":"sisyphus-release-state","expired":true}]|' '[{"name":"coverage","expired":false}]|'; do
  find_ledger "${case%%|*}" 0
  same "$case" "$status $(cat "$work/output")" "0 ${case#*|}"
  same "the request" "$(cat "$work/calls")" "api repos/owner/repo/actions/runs/4242/artifacts"
done
find_ledger '[]' 1
[ "$status" -ne 0 ] || wrong "the job went on without knowing whether there is a ledger"
same "output" "$(cat "$work/output")" ""
rm "$bin/gh"

it "resets the ledger in the directory that git names for a linked worktree"
echo fixture | place "$scratch/repository/README.md"
commit_all "$scratch/repository"
git -C "$scratch/repository" worktree add -q "$scratch/linked"
ledger=$(cd "$scratch/linked" && git rev-parse --path-format=absolute --git-path sisyphus/release)
echo '{}' | place "$ledger/active.json"
echo '{}' | place "$scratch/repository/.git/sisyphus/release/active.json"
run_step "$release" release "Reset release state" "$scratch/linked" GITHUB_ENV="$scratch/github-env"
same "exit code with [$told]" "$status" 0
same "the directory" "$(sed 's/^SIS_RELEASE_DIR=//' "$scratch/github-env")" "$ledger"
[ ! -e "$ledger" ] || wrong "the ledger of the worktree is still there"
[ -e "$scratch/repository/.git/sisyphus/release/active.json" ] || wrong "the ledger of another worktree is gone"

it "saves the ledger only when it holds something"
for case in "active.json|save=true" "history/0123.json|save=true" "artifacts/0123/.keep|" "|"; do
  with_sis '' 0
  mkdir "$work/ledger"
  [ -z "${case%%|*}" ] || echo '{}' | place "$work/ledger/${case%%|*}"
  in_work "$release" release "Inspect release state" SIS_RELEASE_DIR="$work/ledger"
  same "$case" "$status $(cat "$work/output")" "0 ${case#*|}"
done

it "prepares the release PR on every push to develop, release commits included, and on demand"
holds "triggers" "$release_pr" '.["true"] == { push: { branches: ["develop"] }, workflow_dispatch: null } and (.jobs["release-pr"] | has("if") | not)
  and .concurrency == { "cancel-in-progress": true, group: "sisyphus-release-pr-${{ github.ref_name }}" }'
holds "rights" "$release_pr" '.permissions == { contents: "read" } and .jobs["release-pr"].permissions == { contents: "write", "pull-requests": "write" } and .jobs["dispatch-ci"].permissions == { actions: "write", contents: "read" }'
holds "history" "$release_pr" '.jobs["release-pr"].steps[] | select(.uses // "" | startswith("actions/checkout@")) | .with["fetch-depth"] == 0'

it "hands the status of the release PR on, and warns when it carries an unpublishable release"
holds "the output" "$release_pr" '.jobs["release-pr"] | .outputs == { status: "${{ steps.release-pr.outputs.status }}" } and .steps[-1].id == "release-pr"'
for state in created updated skipped; do
  with_sis "{\"status\":\"$state\"}" 0
  in_work "$release_pr" release-pr "Create or update the release PR"
  same "$state" "$status $(cat "$work/output")" "0 status=$state"
  same "words" "$(cat "$work/calls")" "roll --pr --json"
  lacks "$state" "$said" "::warning"
  has "$state" "$(cat "$work/summary")" "## Release PR: $state"
done
with_sis "{\"status\":\"updated\",\"carried\":{\"commit\":\"$commit\",\"packages\":[{\"name\":\"@scope/a\",\"version\":\"1.2.3\"},{\"name\":\"b\",\"version\":\"0.4.0\"}]}}" 0
in_work "$release_pr" release-pr "Create or update the release PR"
line="0123456 merged @scope/a@1.2.3, b@0.4.0 after develop moved past its cut; this release PR carries its stones"
has "the warning" "$said" "::warning title=Unpublishable release::$line"
has "the summary" "$(cat "$work/summary")" "$line"
with_sis '{"status":"failed"}' 1
in_work "$release_pr" release-pr "Create or update the release PR"
[ "$status" -ne 0 ] || wrong "a failure of sis passed"

it "starts CI on the release branch from a job of its own that runs no checkout and no install"
holds "the job" "$release_pr" '.jobs["dispatch-ci"] | .needs == "release-pr" and .if == "needs.release-pr.outputs.status == '\''created'\'' || needs.release-pr.outputs.status == '\''updated'\''"
  and (.steps | length == 1) and .steps[0].env == { GH_TOKEN: "${{ secrets.GITHUB_TOKEN }}", RELEASE_BRANCH: "sisyphus/release" }'
printf '#!/bin/sh\nprintf "%%s|%%s\\n" "$GH_TOKEN" "$*"\n' | place "$bin/gh" 755
run_step "$release_pr" dispatch-ci "Run CI on the release PR's head commit" "$scratch" GH_TOKEN=workflow-token GITHUB_REPOSITORY=owner/project RELEASE_BRANCH=sisyphus/release
same "the call" "$status $said" "0 workflow-token|workflow run ci.yml --repo owner/project --ref sisyphus/release"

it "cancels replaced releases in a workflow of its own, outside the queue of the releases, with no more rights than that needs"
yaml_json .github/workflows/replace-release.yml "$scratch/replace-release.json"
holds "the workflow" "$scratch/replace-release.json" --arg on_release "$on_release" '
  .["true"] == { push: { branches: ["develop"] } } and (has("concurrency") | not) and .permissions == { contents: "read" } and (.jobs | keys) == ["cancel-waiting"]
  and (.jobs["cancel-waiting"] | .if == $on_release and .permissions == { actions: "write", contents: "read" } and (.["timeout-minutes"] | type == "number")
    and .steps[0].with == { "fetch-depth": 0, "persist-credentials": false, ref: "${{ github.sha }}" }
    and .steps[-1].run == "sh scripts/cancel-waiting-releases.sh \"$GITHUB_SHA\"" and (.steps | length) == 2)'
holds "the setting" "$repository/.sisyphus/config.json" '.release | .replaceWaiting and .tags and .push'

finish
