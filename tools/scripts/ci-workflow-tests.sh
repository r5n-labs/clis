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

it "keys its concurrency by event, so that a dispatched run cancels only a superseded dispatch of its ref"
holds "concurrency" "$ci" '.concurrency == { "cancel-in-progress": true, group: "ci-${{ github.event_name }}-${{ github.event.pull_request.number || github.ref }}" }'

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
  (runs("lint") | contains(["blood lint", "sh tools/scripts/file-size.sh"]))
  and (runs("typecheck") | contains(["blood check"]))
  and (runs("test") | contains(["sh tools/scripts/test.sh", "sh argus/viewer/test.sh", "sh argus/native/verify.sh"]))
  and (runs("release-check") == ["git submodule update --init --recursive", "node_modules/.bin/sis check"])'
for command in "blood lint" "blood check" tools/scripts/test.sh tools/scripts/file-size.sh argus/viewer/test.sh argus/native/verify.sh; do
  holds "$command" "$ci" --arg command "$command" '[.jobs[].steps[].run // "" | select(contains($command))] | length == 1'
done
holds "Blood before the commands that need it" "$ci" '
  [.jobs.lint, .jobs.typecheck, .jobs.blood | [.steps[] | .name] | index("Install Blood") < index("Fetch the Blood dependencies")] | all'

it "tests the tools on macOS and on Linux, where the release plans its binaries"
holds "the matrix" "$ci" '.jobs.test | .name == "${{ matrix.name }}" and .["runs-on"] == "${{ matrix.os }}"
  and .strategy == { "fail-fast": false, matrix: { include: [{ name: "Test", os: "macos-latest" }, { name: "Linux Tests", os: "ubuntu-latest" }] } }'

it "installs in Integration Tests the very packages that Build packs"
holds "the hand-over" "$ci" '
  def step($job; $name): .jobs[$job].steps[] | select(.name == $name);
  .jobs.integration.needs == "build"
  and (step("build"; "Upload the packed packages").with | .name == "npm-packages" and .path == "${{ runner.temp }}/npm-packages" and .["if-no-files-found"] == "error")
  and (step("integration"; "Download the packed packages").with == { name: "npm-packages", path: "${{ runner.temp }}/npm-packages" })
  and ([.jobs.build.steps[].run] | index("sh tools/blood/pack-stand-ins.sh \"$RUNNER_TEMP/npm-packages\"") != null)
  and ([.jobs.integration.steps[].run] | index("sh tools/blood/install-test.sh \"$RUNNER_TEMP/npm-packages\"") != null)'

it "runs the Blood job on macOS arm64, Linux x64 and Linux arm64, each to its end, within a time limit"
holds "the matrix" "$ci" '.jobs.blood | .name == "Blood (${{ matrix.os }})" and .["runs-on"] == "${{ matrix.os }}"
  and .strategy == { "fail-fast": false, matrix: { os: ["macos-15", "ubuntu-24.04", "ubuntu-24.04-arm"] } } and (.["timeout-minutes"] | type == "number")'

it "tests every CLI in the Blood job, then builds, starts, updates and packs its release binary, in order"
holds "the order" "$ci" '
  [.jobs.blood.steps[].run // ""] as $runs
  | [
      (["clikit", "atlas", "hydra", "sisyphus", "argus", "ariadne"][] | "sh \(.)/scripts/test.sh"),
      (["atlas", "sisyphus", "hydra", "argus", "ariadne"][] | "sh \(.)/scripts/launcher-test.sh"),
      (["atlas", "sisyphus", "hydra", "argus", "ariadne"][] | "sh \(.)/scripts/build-release.sh"),
      "sh argus/scripts/smoke-test.sh", "sh ariadne/scripts/smoke-test.sh", "sh hydra/scripts/upgrade-test.sh", "sh ariadne/scripts/upgrade-test.sh",
      (["atlas", "sisyphus", "argus"][] | "sh \(.)/scripts/pack.sh --binaries")
    ]
  | map(. as $command | $runs | map(contains($command)) | index(true))
  | if all(. != null) and . == sort then true else error("positions \(tojson)") end'
holds "npm 11 for the tests of sisyphus" "$ci" '[.jobs.blood.steps[].name] | index("Install npm 11") < index("Run the sisyphus tests")'
holds "one way to install npm 11" "$ci" '[.jobs[].steps[] | select(.name == "Install npm 11")] | length > 2 and (unique | length == 1)'
holds "the licences" "$ci" '[.jobs.blood.steps[].run] | index("sh tools/blood/notices.sh --check") != null'

it "gives a step a pipe for its stderr, as GitHub does"
printf '{"jobs":{"a":{"steps":[{"name":"b","run":"[ -p /dev/stderr ] && echo pipe; echo told >&2; exit 7"}]}}}' | place "$scratch/pipe.json"
run_step "$scratch/pipe.json" a b "$scratch"
same "the step" "$status $said $told" "7 pipe told"

it "fails when a release binary cannot be built or is too large, and reports no size"
for unit in atlas sisyphus hydra argus ariadne; do
  echo "echo \"error: \$1 $over_budget\" >&2; exit 1" | place "$scratch/over/$unit/scripts/build-release.sh"
  : | place "$scratch/over/summary"
  step=$(jq -r --arg command "sh $unit/scripts/build-release.sh" '.jobs.blood.steps[] | select(.run // "" | contains($command)) | .name' "$ci")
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
    same "$unit on $platform" "$status $said" "0 $unit/scripts/smoke-test.sh|$emulator/runner temp/$unit-release/$unit-$platform|"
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

it "passes on Alpine only when the launcher refuses it and names the supported platforms"
unsupported="atlas: unsupported platform Linux x86_64 without the glibc loader /lib64/ld-linux-x86-64.so.2; Atlas runs on macOS arm64, Linux x64 (glibc) and Linux arm64 (glibc)"
not_installed="atlas: the package @r5n/atlas-linux-x64 for Linux x86_64 is not installed"
holds "where it runs" "$ci" '.jobs.blood.steps[] | select(.name == "Check that the launcher refuses Alpine") | .if == "runner.os == '\''Linux'\''" and (.env.ALPINE_IMAGE | test("^alpine:[0-9]+[.][0-9]+@sha256:[0-9a-f]{64}$"))'
alpine() {
  rm -f "$scratch/pulled"
  place "$bin/docker" 755 <<STUB
#!/bin/sh
if [ "\$1" = pull ]; then : > "$scratch/pulled"; exit; fi
[ -e "$scratch/pulled" ] || echo "Unable to find image locally" >&2
echo '$2' >&2
exit $1
STUB
  run_step "$ci" blood "Check that the launcher refuses Alpine" "$scratch" ALPINE_IMAGE=alpine:3.22
}
alpine 1 "$unsupported"
same "a refusal" "$status" 0
alpine 1 "$not_installed"
same "another message" "$status" 1
alpine 0 "$unsupported"
same "a start" "$status" 1

it "starts what old runs and services start under every pinned release of Bun"
holds "the images" "$ci" '
  .jobs["linux-launchers"].steps[] | select(.env.BUN_IMAGES) | (.env.BUN_IMAGES | split(" ") | length > 1 and all(test("^oven/bun:[0-9.]+@sha256:[0-9a-f]{64}$")))
  and (.run | split("for image in $BUN_IMAGES; do")[1] | contains("--entrypoint sh \"$image\" /repo/hydra/scripts/entry-test.sh bun") and contains("--entrypoint sh \"$image\" /repo/ariadne/scripts/entry-test.sh bun"))'

it "ends a step when any command of a pipe fails, and pins every action to a commit"
for path in "$repository"/.github/workflows/*.yml "$repository"/tools/github/*/action.yml; do
  yaml_json "${path#"$repository/"}" "$scratch/any.json"
  holds "$path: shell" "$scratch/any.json" '
    if .runs then [.runs.steps[] | select(.run) | .shell] | all(. == "bash")
    else .defaults.run.shell == "bash" and ([.jobs[] | (.defaults.run.shell // "bash"), (.steps[].shell // "bash")] | all(. == "bash")) end'
  holds "$path: pins" "$scratch/any.json" '[(.runs.steps // [.jobs[].steps[]])[].uses // empty | select(startswith("./") | not)] | all(test("^[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}$"))'
done

it "uses the actions that the settings of the repository allow, and no other"
for path in "$repository"/.github/workflows/*.yml "$repository"/tools/github/*/action.yml; do
  yaml_json "${path#"$repository/"}" "$scratch/any.json"
  jq -r '(.runs.steps // [.jobs[].steps[]])[].uses // empty | split("@")[0]' "$scratch/any.json"
done | LC_ALL=C sort -u | tr '\n' ' ' > "$scratch/actions"
same "actions" "$(cat "$scratch/actions")" "./tools/github/blood ./tools/github/setup actions/cache actions/checkout actions/download-artifact actions/upload-artifact nick-fields/retry "

it "installs what the lock file names, repeats an install that hangs, and runs no script of a package"
yaml_json tools/github/setup/action.yml "$scratch/setup.json"
holds "the setup action" "$scratch/setup.json" '.runs.steps | length == 1 and (.[0].with | .retry_on == "any" and .max_attempts > 1 and .timeout_minutes <= 3
  and .command == "npm ci --ignore-scripts --no-audit --no-fund" and has("new_command_on_retry") == false)'
yaml_json .github/dependabot.yml "$scratch/dependabot.json"
holds "the updates" "$scratch/dependabot.json" '[.updates[]["package-ecosystem"]] == ["npm", "github-actions"]'

finish
