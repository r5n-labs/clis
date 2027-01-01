#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

ci=$scratch/ci.json
yaml_json .github/workflows/ci.yml "$ci"
head_ref='${{ github.event.pull_request.head.sha || github.sha }}'
head_repository='${{ github.event.pull_request.head.repo.full_name || github.repository }}'
on_review="github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'"
over_budget="over its budget"

it "runs on pushes, on pull requests and on dispatch, which is how the release PR gets its checks"
holds "triggers" "$ci" '.["true"] == { push: { branches: ["main", "develop"] }, pull_request: null, workflow_dispatch: null }'
holds "rights" "$ci" '.permissions == { contents: "read" } and ([.jobs[] | has("permissions")] | any | not)'

it "keys its concurrency by event, so that a dispatched run cancels only a superseded dispatch of its ref, and never cancels the run of a release commit"
holds "concurrency" "$ci" '.concurrency == { "cancel-in-progress": true,
  group: "ci-${{ github.event_name }}-${{ startsWith(github.event.head_commit.message, '\''chore(release):'\'') && github.sha || github.event.pull_request.number || github.ref }}" }'

it "gives every check that the ruleset requires one job, on pull requests and on dispatched runs"
for check in Build Lint "Type Check" Test "Integration Tests" "Release Check" "Ariadne Verify"; do
  holds "$check" "$ci" --arg check "$check" --arg on_review "$on_review" '[.jobs[] | select(([.name] + [.strategy.matrix.include[]?.name] | index($check)) != null)] | length == 1 and (.[0].if == null or .[0].if == $on_review) and .[0]["continue-on-error"] == null'
done

it "checks out the pull request's own head commit in every job, without its credentials"
holds "checkouts" "$ci" --arg ref "$head_ref" --arg repository "$head_repository" '
  [.jobs[] | [.steps[] | select(.uses // "" | startswith("actions/checkout@")) | .with | .ref == $ref and .repository == $repository and .["persist-credentials"] == false]] | all(. == [true])'

it "lints, checks and tests in the required checks what no other job repeats"
holds "commands" "$ci" '
  def runs($job): [.jobs[$job].steps[].run // empty | rtrimstr("\n")];
  (runs("lint") | contains(["blood lint", "sh scripts/file-size.sh"]))
  and (runs("typecheck") | contains(["blood check"]))
  and (runs("test") | contains(["sh scripts/test.sh repository", "sh pkg/argus/viewer/test.sh", "sh pkg/argus/native/verify.sh"]))
  and (runs("release-check") == ["node_modules/.bin/sis check"])'
for command in "blood lint" "blood check" "scripts/test.sh repository" scripts/file-size.sh pkg/argus/viewer/test.sh pkg/argus/native/verify.sh; do
  holds "$command" "$ci" --arg command "$command" '[.jobs[].steps[].run // "" | select(contains($command))] | length == 1'
done
holds "Blood before the commands that need it" "$ci" '
  [.jobs.lint, .jobs.typecheck, .jobs.blood | [.steps[] | .name] | index("Install Blood") < index("Fetch the Blood dependencies")] | all'

it "tests the scripts on macOS and on Linux, where the release plans its binaries"
holds "the matrix" "$ci" '.jobs.test | .name == "${{ matrix.name }}" and .["runs-on"] == "${{ matrix.os }}"
  and .strategy == { "fail-fast": false, matrix: { include: [{ name: "Test", os: "macos-latest" }, { name: "Linux Tests", os: "ubuntu-latest" }] } }'

it "installs in Integration Tests the very packages that Build packs"
holds "the hand-over" "$ci" '
  def step($job; $name): .jobs[$job].steps[] | select(.name == $name);
  .jobs.integration.needs == "build"
  and (step("build"; "Upload the packed packages").with | .name == "npm-packages" and .path == "${{ runner.temp }}/npm-packages" and .["if-no-files-found"] == "error")
  and (step("integration"; "Download the packed packages").with == { name: "npm-packages", path: "${{ runner.temp }}/npm-packages" })
  and ([.jobs.build.steps[].run] | index("sh scripts/pack-stand-ins.sh \"$RUNNER_TEMP/npm-packages\"") != null)
  and ([.jobs.integration.steps[].run] | index("sh scripts/install-test.sh \"$RUNNER_TEMP/npm-packages\"") != null)'

it "tests every package on macOS arm64, Linux x64 and Linux arm64, and leaves out no part of one that it shares out"
holds "the matrix" "$ci" --arg packages "$(cd "$repository/pkg" && for package in */package.blood; do echo "${package%/*}"; done)" '
  .jobs["package-tests"] | .name == "${{ matrix.tests }} (${{ matrix.os }})" and .["runs-on"] == "${{ matrix.os }}" and .strategy["fail-fast"] == false and (.["timeout-minutes"] | type == "number")
  and (.strategy.matrix.include | group_by(.os) | map(.[0].os) == ["macos-15", "ubuntu-24.04", "ubuntu-24.04-arm"]
    and all([.[].tests | if contains("/") then (split(" ") as [$package, $part] | ($part | split("/") | map(tonumber)) as [$i, $n] | { $package, $i, $n }) else (split(" ")[] | { package: ., i: 1, n: 1 }) end]
      | (map(.package) | unique) == ($packages | split("\n") | sort)
        and (group_by(.package) | all((map(.i) | sort) == [range(1; .[0].n + 1)] and (map(.n) | unique | length == 1)))))'
printf '#!/bin/bash\nprintf "%%s|" "$@"\necho\n' | place "$bin/sh" 755
for case in "clikit atlas|scripts/test.sh|clikit| scripts/test.sh|atlas|" "ariadne 2/3|scripts/test.sh|ariadne|--part|2/3|"; do
  run_step "$ci" package-tests "Run the tests" "$scratch" TESTS="${case%%|*}"
  same "${case%%|*}" "$status $(echo $said)" "0 ${case#*|}"
done
printf '#!/bin/bash\n[ "$2" != clikit ]\n' | place "$bin/sh" 755
run_step "$ci" package-tests "Run the tests" "$scratch" TESTS="clikit atlas"
[ "$status" -ne 0 ] || wrong "the failure of a package that is not the last one passed"
rm "$bin/sh"

it "shares every test of a package out once"
place "$scratch/shared/scripts/test.sh" < "$repository/scripts/test.sh"
: | place "$scratch/shared/pkg/tool/package.blood"
place "$bin/blood" 755 <<'STUB'
#!/bin/sh
case " $* " in
  *" build "*) ;;
  *" --list "*) echo '{"choices":[{"name":"b: two  words"},{"name":"a: $HOME"},{"name":"c: '"'it'"'"},{"name":"a: 1"}]}' ;;
  *) for word in "$@"; do echo "$word"; done ;;
esac
STUB
for part in 1/3 2/3 3/3; do
  run env BLOOD="$bin/blood" sh "$scratch/shared/scripts/test.sh" tool --part "$part"
  same "$part" "$status $(printf '%s\n' "$said" | sed -n 1,4p | tr '\n' ' ')" "0 test tool --all-reaching --exact "
  printf '%s\n' "$said" | sed '1,4d' | grep -vx -e -k
done > "$scratch/shared/names"
same "the names" "$(LC_ALL=C sort "$scratch/shared/names")" "$(printf '%s\n' 'a: $HOME' 'a: 1' 'b: two  words' "c: 'it'")"
run env BLOOD="$bin/blood" sh "$scratch/shared/scripts/test.sh" tool --part 6/6
same "a part without a test" "$status" 2
rm "$bin/blood"

it "checks the contract after the build and judges breaking changes by version and breaking commits"
stand_in=$scratch/ci-stand-in
place "$stand_in" 755 <<'STUB'
#!/bin/sh
[ "$*" = "--help --json" ] || exit 2
exec jq -c . "$(dirname -- "$0")/state.json"
STUB
ci_contract_fixture() {
  dir=$1
  cli=$2
  version=$3
  message=$4
  filter=$5
  update=$6
  mkdir -p "$dir/scripts" "$dir/pkg/$cli/src" "$dir/pkg/$cli/.build"
  cp "$repository/scripts/contract.sh" "$dir/scripts/contract.sh"
  cp "$stand_in" "$dir/pkg/$cli/.build/$cli"
  printf 'Package {\n    name: "%s"\n    version: "%s"\n    entry: "%s.main"\n    src: "src"\n}\n' "$cli" "$version" "$cli" | place "$dir/pkg/$cli/package.blood"
  printf 'namespace %s\n' "$cli" | place "$dir/pkg/$cli/src/main.blood"
  printf '{"name":"Tool","bin":"%s","version":"0.1.0","exitCodes":{"0":"success","1":"failure","2":"usage error"},"options":[{"name":"help","flag":"--help","alias":"-h","type":"boolean","description":"Show help"}],"commands":[{"name":"old","path":"%s old","description":"Old","json":true,"positionals":[],"options":[{"name":"force","flag":"--force","alias":"-f","type":"boolean","description":"Force"},{"name":"out","flag":"--out","alias":"-o","type":"string","description":"Out"}],"commands":[]}],"retired":[]}\n' "$cli" "$cli" | place "$dir/pkg/$cli/.build/state.json"
  (cd "$dir" && sh scripts/contract.sh "$cli") > /dev/null
  commit_all "$dir" base
  ci_base=$(git -C "$dir" rev-parse HEAD)
  jq "$filter" "$dir/pkg/$cli/.build/state.json" > "$scratch/ci-state.json"
  cp "$scratch/ci-state.json" "$dir/pkg/$cli/.build/state.json"
  if [ "$update" = yes ]; then (cd "$dir" && sh scripts/contract.sh "$cli") > /dev/null; fi
  commit_all "$dir" "$message"
  ci_head=$(git -C "$dir" rev-parse HEAD)
  : > "$dir/summary"
}
run_ci_contract_step() {
  run_step "$ci" package-tests "Check the command-line contract" "$1" TESTS="$2" EVENT_NAME=pull_request \
    BASE_REPOSITORY=r5n-labs/clis BASE_SHA="$ci_base" HEAD_SHA="$ci_head" GITHUB_STEP_SUMMARY="$1/summary"
}
removed_out='.commands[0].options |= map(select(.flag != "--out"))'
added_new='.commands[0].options += [{"name":"new","flag":"--new","alias":"-n","type":"string","description":"New"}]'

ci_contract_fixture "$scratch/ci-lo" lo 0.2.0 "feat: break" "$removed_out" yes
run_ci_contract_step "$scratch/ci-lo" lo
same "0.x status" "$status" 0
has "0.x note" "$said" "below 1.0.0"
has "0.x summary" "$(cat "$scratch/ci-lo/summary")" "breaking"
has "0.x heading" "$(cat "$scratch/ci-lo/summary")" "Command-line contract: lo 0.2.0"

ci_contract_fixture "$scratch/ci-hi" hi 1.0.0 "feat: break" "$removed_out" yes
run_ci_contract_step "$scratch/ci-hi" hi
same "1.x status" "$status" 1
has "1.x error" "$told" "breaking contract change"
has "1.x summary" "$(cat "$scratch/ci-hi/summary")" "breaking"

ci_contract_fixture "$scratch/ci-mark" mark 1.0.0 "feat!: break" "$removed_out" yes
run_ci_contract_step "$scratch/ci-mark" mark
same "breaking commit status" "$status" 0
has "breaking commit note" "$said" "allowed by a breaking commit"
has "breaking commit summary" "$(cat "$scratch/ci-mark/summary")" "marked as breaking"

ci_contract_fixture "$scratch/ci-compatible" comp 1.0.0 "feat: add" "$added_new" yes
run_ci_contract_step "$scratch/ci-compatible" comp
same "compatible status" "$status" 0
has "compatible summary" "$(cat "$scratch/ci-compatible/summary")" "compatible"

# develop gained a command after the branch left it.
ci_contract_fixture "$scratch/ci-behind" behind 1.0.0 "feat: add" "$added_new" yes
git -C "$scratch/ci-behind" checkout -q -b develop "$ci_base"
jq '.commands += [{"json":true,"options":[],"path":"behind later","positionals":[]}]' "$scratch/ci-behind/pkg/behind/contract.json" > "$scratch/ci-later.json"
cp "$scratch/ci-later.json" "$scratch/ci-behind/pkg/behind/contract.json"
commit_all "$scratch/ci-behind" "feat: later"
ci_base=$(git -C "$scratch/ci-behind" rev-parse HEAD)
git -C "$scratch/ci-behind" checkout -q "$ci_head"
run_ci_contract_step "$scratch/ci-behind" behind
same "behind status" "$status" 0
has "behind summary" "$(cat "$scratch/ci-behind/summary")" "compatible"

ci_contract_fixture "$scratch/ci-stale" stale 0.2.0 "feat: add" "$added_new" no
run_ci_contract_step "$scratch/ci-stale" stale
same "stale status" "$status" 1
has "stale difference" "$said" "added command-option stale old --new"

it "runs the Blood job on macOS arm64, Linux x64 and Linux arm64, each to its end, within a time limit"
holds "the matrix" "$ci" '.jobs.blood | .name == "Blood (${{ matrix.os }})" and .["runs-on"] == "${{ matrix.os }}"
  and .strategy == { "fail-fast": false, matrix: { os: ["macos-15", "ubuntu-24.04", "ubuntu-24.04-arm"] } } and (.["timeout-minutes"] | type == "number")'

it "tests the launcher of every CLI in the Blood job, then builds, starts, updates and packs its release binary, in order"
holds "the order" "$ci" '
  [.jobs.blood.steps[].run // ""] as $runs
  | [
      (["atlas", "sisyphus", "hydra", "argus", "ariadne"][] | "sh scripts/launcher-test.sh \(.)"),
      (["atlas", "sisyphus", "hydra", "argus", "ariadne"][] | "sh scripts/build-release.sh \(.)"),
      "sh pkg/argus/scripts/smoke-test.sh", "sh pkg/ariadne/scripts/smoke-test.sh", "sh pkg/hydra/scripts/upgrade-test.sh", "sh pkg/ariadne/scripts/upgrade-test.sh",
      (["atlas", "sisyphus", "argus"][] | "sh scripts/pack.sh \(.) --binaries")
    ]
  | map(. as $command | $runs | map(contains($command)) | index(true))
  | if all(. != null) and . == sort then true else error("positions \(tojson)") end'
holds "npm 11 before what packs with it" "$ci" '[.jobs["package-tests", "blood"].steps | map(.name) | index("Install npm 11") < (index("Run the tests") // index("Test the npm launcher"))] | all'
holds "one way to install npm 11" "$ci" '[.jobs[].steps[] | select(.name == "Install npm 11")] | length > 2 and (unique | length == 1)'
holds "the licences" "$ci" '[.jobs.blood.steps[].run] | index("sh scripts/notices.sh --check") != null'

it "gives a step a pipe for its stderr, as GitHub does"
printf '{"jobs":{"a":{"steps":[{"name":"b","run":"[ -p /dev/stderr ] && echo pipe; echo told >&2; exit 7"}]}}}' | place "$scratch/pipe.json"
run_step "$scratch/pipe.json" a b "$scratch"
same "the step" "$status $said $told" "7 pipe told"

it "fails when a release binary cannot be built or is too large, and reports no size"
echo "echo \"error: \$2 $over_budget\" >&2; exit 1" | place "$scratch/over/scripts/build-release.sh"
for unit in atlas sisyphus hydra argus ariadne; do
  : | place "$scratch/over/summary"
  step=$(jq -r --arg command "sh scripts/build-release.sh $unit" '.jobs.blood.steps[] | select(.run // "" | contains($command)) | .name' "$ci")
  run_step "$ci" blood "$step" "$scratch/over" PLATFORM=linux-arm64 RUNNER_ARCH=ARM64 RUNNER_OS=Linux \
    RUNNER_TEMP="$scratch/over" GITHUB_OUTPUT="$scratch/over/output" GITHUB_STEP_SUMMARY="$scratch/over/summary"
  same "$unit" "$status $(cat "$scratch/over/summary")" "1 "
  has "$unit" "$told" "$over_budget"
done

it "starts the release binaries of argus and ariadne, on Linux x64 on a CPU without AVX"
printf '#!/bin/bash\nprintf "%%s|" "$@"\n' | place "$bin/sh" 755
for unit in argus ariadne; do
  step="Review a small project with the release binary of argus"
  [ "$unit" = argus ] || step="Take a task to its end with the release binary of ariadne"
  for platform in darwin-arm64 linux-arm64 linux-x64; do
    emulator=
    [ "$platform" != linux-x64 ] || emulator="qemu-x86_64|-cpu|qemu64|"
    run_step "$ci" blood "$step" "$scratch" PLATFORM="$platform" RUNNER_TEMP="/runner temp"
    same "$unit on $platform" "$status $said" "0 pkg/$unit/scripts/smoke-test.sh|$emulator/runner temp/$unit-release/$unit-$platform|"
  done
done
for unit in argus ariadne; do
  step="Review a small project with the static release binary of argus"
  [ "$unit" = argus ] || step="Take a task to its end with the static release binary of ariadne"
  for platform in linux-arm64 linux-x64; do
    emulator=
    [ "$platform" != linux-x64 ] || emulator="qemu-x86_64|-cpu|qemu64|"
    run_step "$ci" blood "$step" "$scratch" PLATFORM="$platform" RUNNER_TEMP="/runner temp"
    same "static $unit on $platform" "$status $said" "0 pkg/$unit/scripts/smoke-test.sh|$emulator/runner temp/static/$unit-$platform-static|"
  done
done
for platform in darwin-arm64 linux-arm64 linux-x64; do
  packing="$scratch/packing $platform"
  for unit in atlas sisyphus argus; do
    : | place "$packing/$unit-release/$unit-$platform"
    case $platform in linux-*) : | place "$packing/static/$unit-$platform-static" ;; esac
  done
  run_step "$ci" blood "Dry-run the npm packages that no upgrade test packs" "$scratch" PLATFORM="$platform" RUNNER_TEMP="$packing"
  same "the packing on $platform" "$status $said" "0 $(for unit in atlas sisyphus argus; do printf 'scripts/pack.sh|%s|--binaries|%s-release|--dry-run|' "$unit" "$packing/$unit"; done)"
  wanted=$platform
  case $platform in linux-*) wanted="$platform $platform-static" ;; esac
  for unit in atlas sisyphus argus; do
    same "the programs of $unit for $platform" "$(cd "$packing/$unit-release" && echo *)" "$(for each in $wanted; do printf '%s ' "$unit-$each"; done | sed 's/ $//')"
  done
done
rm "$bin/sh"
holds "the emulated run of atlas" "$ci" '
  .jobs.blood.steps | (map(.name) | index("Run the release binary on a CPU without AVX")) as $at
  | $at > (map(.name) | index("Build the release binary")) and .[$at].if == "runner.os == '\''Linux'\'' && runner.arch == '\''X64'\''"
    and (.[$at].run | contains("qemu-x86_64 -cpu qemu64 \"$RUNNER_TEMP/atlas-release/atlas-linux-x64\""))'

it "keeps every release binary that it built"
for unit in atlas sisyphus hydra argus ariadne; do
  holds "$unit" "$ci" --arg unit "$unit" '[.jobs.blood.steps[] | select(.uses // "" | startswith("actions/upload-artifact@")) | .with
    | select(.name == "\($unit)-${{ steps.release.outputs.platform }}" and .path == "${{ runner.temp }}/\($unit)-release/\($unit)-${{ steps.release.outputs.platform }}" and .["if-no-files-found"] == "error")] | length == 1'
done
holds "the static binaries" "$ci" '
  [.jobs.blood.steps[] | select(.name == "Upload the static release binaries")] as $steps
  | ($steps | length == 1) and $steps[0].if == "runner.os == '\''Linux'\''"
    and ($steps[0].uses | startswith("actions/upload-artifact@"))
    and ($steps[0].with == { "if-no-files-found": "error", name: "static-${{ steps.release.outputs.platform }}", path: "${{ runner.temp }}/static", "retention-days": 7 })'

it "builds the static Linux programs in one step, writes their sizes and checks them in Alpine"
holds "the static build" "$ci" '
  [.jobs.blood.steps[] | select(.name == "Build the static release binaries")] as $steps
  | ($steps | length == 1) and $steps[0].if == "runner.os == '\''Linux'\''"
    and $steps[0].env.PLATFORM == "${{ steps.release.outputs.platform }}"
    and ($steps[0].run | contains("for unit in atlas sisyphus hydra argus ariadne; do"))
    and ($steps[0].run | contains("$RUNNER_TEMP/static/$unit-$PLATFORM-static"))
    and ($steps[0].run | contains("sh scripts/build-release.sh \"$unit\" \"$binary\" --static"))
    and ($steps[0].run | contains("GITHUB_STEP_SUMMARY"))
    and ([.jobs.blood.steps[] | select(.name == "Build the release binary" or .name == "Build the release binary of sisyphus" or .name == "Build the release binary of hydra" or .name == "Build the release binary of argus" or .name == "Build the release binary of ariadne") | .run | contains("--static")] | any | not)'
holds "the static smoke tests" "$ci" '
  ([.jobs.blood.steps[] | select(.name == "Review a small project with the static release binary of argus" and .if == "runner.os == '\''Linux'\''" and (.run | contains("$RUNNER_TEMP/static/argus-$PLATFORM-static")))] | length == 1)
  and ([.jobs.blood.steps[] | select(.name == "Take a task to its end with the static release binary of ariadne" and .if == "runner.os == '\''Linux'\''" and (.run | contains("$RUNNER_TEMP/static/ariadne-$PLATFORM-static")))] | length == 1)'
holds "the Alpine run" "$ci" '
  [.jobs.blood.steps[] | select(.name == "Start every static program in Alpine")] as $steps
  | ($steps | length == 1) and $steps[0].if == "runner.os == '\''Linux'\''"
    and ($steps[0].env.ALPINE_IMAGE | test("^alpine:[0-9]+[.][0-9]+@sha256:[0-9a-f]{64}$"))
    and ($steps[0].run | contains("docker run --rm --network none"))
    and ($steps[0].run | contains("--volume \"$RUNNER_TEMP/static:/static:ro\""))
    and ($steps[0].run | contains("--version"))
    and ($steps[0].run | contains("for unit in atlas sisyphus hydra argus ariadne; do"))'
holds "the order" "$ci" '
  [.jobs.blood.steps[].name] as $names
  | ($names | index("Build the static release binaries")) as $build
  | ($names | index("Review a small project with the static release binary of argus")) as $smoke
  | ($names | index("Take a task to its end with the static release binary of ariadne")) as $task
  | ($names | index("Start every static program in Alpine")) as $alpine
  | ($names | index("Upload the static release binaries")) as $upload
  | ($build < $smoke and $build < $task and $smoke < $alpine and $task < $alpine and $alpine < $upload)'
holds "no Alpine refusal" "$ci" '[.jobs.blood.steps[] | select(.name == "Check that the launcher refuses Alpine")] | length == 0'

it "installs the packages in Alpine and starts every command there"
holds "the job" "$ci" '
  .jobs["linux-launchers"].steps as $steps
  | ($steps[] | select(.name == "Pack every npm package with stand-in programs") | .run | contains("sh scripts/pack-stand-ins.sh \"$RUNNER_TEMP/npm-packages\""))
  and ($steps[] | select(.name == "Install the packages in Alpine and start every command") | (.env.ALPINE_IMAGE | test("^alpine:[0-9]+[.][0-9]+@sha256:[0-9a-f]{64}$"))
    and (.run | contains("sh scripts/install-test.sh /packages")))'

it "starts what old runs and services start under every pinned release of Bun"
holds "the images" "$ci" '
  .jobs["linux-launchers"].steps[] | select(.env.BUN_IMAGES) | (.env.BUN_IMAGES | split(" ") | length > 1 and all(test("^oven/bun:[0-9.]+@sha256:[0-9a-f]{64}$")))
  and (.run | split("for image in $BUN_IMAGES; do")[1] | contains("--entrypoint sh \"$image\" /repo/pkg/hydra/scripts/entry-test.sh bun") and contains("--entrypoint sh \"$image\" /repo/pkg/ariadne/scripts/entry-test.sh bun"))'

it "ends a step when any command of a pipe fails, and pins every action to a commit"
for path in "$repository"/.github/workflows/*.yml "$repository"/.github/actions/*/action.yml; do
  yaml_json "${path#"$repository/"}" "$scratch/any.json"
  holds "$path: shell" "$scratch/any.json" '
    if .runs then [.runs.steps[] | select(.run) | .shell] | all(. == "bash")
    else .defaults.run.shell == "bash" and ([.jobs[] | (.defaults.run.shell // "bash"), (.steps[].shell // "bash")] | all(. == "bash")) end'
  holds "$path: pins" "$scratch/any.json" '[(.runs.steps // [.jobs[].steps[]])[].uses // empty | select(startswith("./") | not)] | all(test("^[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}$"))'
done

it "uses the actions that the settings of the repository allow, and no other"
for path in "$repository"/.github/workflows/*.yml "$repository"/.github/actions/*/action.yml; do
  yaml_json "${path#"$repository/"}" "$scratch/any.json"
  jq -r '(.runs.steps // [.jobs[].steps[]])[].uses // empty | split("@")[0]' "$scratch/any.json"
done | LC_ALL=C sort -u | tr '\n' ' ' > "$scratch/actions"
same "actions" "$(cat "$scratch/actions")" "./.github/actions/blood ./.github/actions/setup actions/cache actions/checkout actions/download-artifact actions/upload-artifact nick-fields/retry "

it "installs what the lock file names, repeats an install that hangs, and runs no script of a package"
yaml_json .github/actions/setup/action.yml "$scratch/setup.json"
holds "the setup action" "$scratch/setup.json" '.runs.steps | length == 1 and (.[0].with | .retry_on == "any" and .max_attempts > 1 and .timeout_minutes <= 3
  and .command == "npm ci --ignore-scripts --no-audit --no-fund" and has("new_command_on_retry") == false)'
yaml_json .github/dependabot.yml "$scratch/dependabot.json"
holds "the updates" "$scratch/dependabot.json" '[.updates[]["package-ecosystem"]] == ["npm", "github-actions"]'

finish
