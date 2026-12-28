#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

ci=$scratch/ci.json
yaml_json .github/workflows/ci.yml "$ci"
resolve="Resolve the base commit"
fetch="Fetch the base commit"
extract="Extract the base commit's source"
build="Build the base commit's Ariadne"
verify="Verify the pull request's ari tasks"
runner=$scratch/runner
calls=$scratch/calls

# The stand-ins write below the home that a step gives them, so they look first where that home lies.
guard="case \"\$(CDPATH= cd -P -- \"\$HOME\" 2>/dev/null && pwd -P)\" in '$scratch'/*) ;; *) echo \"refused: \$HOME\" >&2; exit 97 ;; esac"

it "runs on pull requests and on dispatched runs, within a time limit, and always verifies"
holds "the job" "$ci" --arg verify "$verify" '.jobs["ari-verify"] | .name == "Ariadne Verify" and .["runs-on"] == "ubuntu-latest" and (.["timeout-minutes"] | type == "number")
  and .if == "github.event_name == '\''pull_request'\'' || github.event_name == '\''workflow_dispatch'\''" and .steps[-1].name == $verify
  and ([.steps[] | has("if") or has("continue-on-error")] | any | not)'

it "prepares the base commit before anything of the head runs, and gives the checks what they need after it"
holds "the order" "$ci" --arg names "$resolve|$fetch|$extract|$build|Checkout submodules|Setup workspace|Install Blood|Fetch the Blood dependencies|Install npm 11|$verify" '
  .jobs["ari-verify"].steps | (.[0].uses | startswith("actions/checkout@")) and (.[0].with["fetch-depth"] == 0) and (.[1:] | map(.name) == ($names | split("|")))'

it "trusts the configuration in the last step only, with no rights, secrets or token"
holds "trust" "$ci" '[paths(scalars) as $path | select(($path | map(tostring) | join(".") | contains("ARI_TRUST_CONFIG")) or (getpath($path) | tostring | contains("ARI_TRUST_CONFIG"))) | $path]
  == [["jobs", "ari-verify", "steps", (.jobs["ari-verify"].steps | length - 1), "env", "ARI_TRUST_CONFIG"]] and .jobs["ari-verify"].steps[-1].env.ARI_TRUST_CONFIG == "1"'
holds "rights" "$ci" '.jobs["ari-verify"] | (has("permissions") | not) and (tojson | test("secrets[.]|github[.]token") | not)'

it "gives its scripts the base commit through the environment only"
holds "scripts" "$ci" '[.jobs["ari-verify"].steps[].run // "" | select(contains("${{"))] == []'
holds "the base" "$ci" --arg names "$fetch|$extract|$verify" '[.jobs["ari-verify"].steps[] | select(.env.BASE_SHA) | [.name, .env.BASE_SHA]] == ($names | split("|") | map([., "${{ steps.base.outputs.sha }}"]))'
holds "what the base comes from" "$ci" --arg resolve "$resolve" '[.jobs["ari-verify"].steps[] | select(.name == $resolve)] | .[0].id == "base" and .[0].env == {
  BASE_REPOSITORY: "${{ github.repository }}", DEFAULT_BRANCH: "${{ github.event.repository.default_branch }}", EVENT_NAME: "${{ github.event_name }}", PULL_REQUEST_BASE_SHA: "${{ github.event.pull_request.base.sha }}" }'

it "starts the verifier of the base commit and never the one of the checkout"
same "the last script" "$(step_script "$ci" ari-verify "$verify")" '"$RUNNER_TEMP/ari-base/ariadne/.build/ari" verify --base "$BASE_SHA"'
holds "where it runs" "$ci" --arg build "$build" '.jobs["ari-verify"].steps | (.[-1] | has("working-directory") | not) and (.[] | select(.name == $build) | .["working-directory"] == "${{ runner.temp }}/ari-base/ariadne"
  and .env == { BLOOD_CACHE_DIR: "${{ runner.temp }}/ari-base-home/cache", HOME: "${{ runner.temp }}/ari-base-home" })'

# GitHub stands in $scratch/github: git gets it for https://github.com/.
github="GIT_CONFIG_COUNT=3 GIT_CONFIG_KEY_2=url.$scratch/github/.insteadOf GIT_CONFIG_VALUE_2=https://github.com/"
upstream=$scratch/github/owner/project.git
echo first | place "$upstream/README.md"
commit_all "$upstream"
first=$(git -C "$upstream" rev-parse HEAD)
git -C "$upstream" branch decoy/refs/heads/develop
git -C "$upstream" switch -q -c develop
echo tip > "$upstream/README.md"
commit_all "$upstream" tip
tip=$(git -C "$upstream" rev-parse HEAD)

# resolve_base <event> <default branch> <base of the pull request>
resolve_base() {
  : > "$scratch/output"
  (
    cd "$scratch"
    export GIT_CONFIG_COUNT=3 GIT_CONFIG_KEY_2="url.$scratch/github/.insteadOf" GIT_CONFIG_VALUE_2=https://github.com/
    script=$(step_script "$ci" ari-verify "$resolve")
    BASE_REPOSITORY=owner/project DEFAULT_BRANCH=$2 EVENT_NAME=$1 PULL_REQUEST_BASE_SHA=$3 GITHUB_OUTPUT=$scratch/output \
      bash --noprofile --norc -eo pipefail -c "$script" > "$scratch/said"
  ) && status=0 || status=$?
}

it "takes the base of the pull request, or the tip of the default branch on a dispatched run"
resolve_base pull_request develop "$first"
same "a pull request" "$status $(cat "$scratch/output")" "0 sha=$first"
resolve_base workflow_dispatch develop "$first"
same "a dispatched run" "$status $(cat "$scratch/output")" "0 sha=$tip"

it "stops without a base that is a commit"
for case in "push|develop|$first" "workflow_dispatch|trunk|" "pull_request|develop|" "pull_request|develop|$first
$tip"; do
  event=${case%%|*}
  rest=${case#*|}
  resolve_base "$event" "${rest%%|*}" "${rest#*|}"
  same "[$case]" "$status $(cat "$scratch/output")" "1 "
  has "[$case]" "$(cat "$scratch/said")" "::error title=Ariadne Verify::no base commit"
done

it "fetches the base commit from the base repository when origin is a fork that lacks it"
git clone -q "$upstream" "$scratch/fork"
echo base > "$upstream/README.md"
commit_all "$upstream" base
base=$(git -C "$upstream" rev-parse HEAD)
git clone -q "$scratch/fork" "$scratch/of the fork"
run_step "$ci" ari-verify "$fetch" "$scratch/of the fork" ${github%% *} "GIT_CONFIG_KEY_2=url.$scratch/github/.insteadOf" GIT_CONFIG_VALUE_2=https://github.com/ BASE_REPOSITORY=owner/project BASE_SHA="$base"
same "exit code with [$told]" "$status" 0
git -C "$scratch/of the fork" cat-file -e "$base^{commit}" || wrong "the base commit is not there"
same "origin" "$(git -C "$scratch/of the fork" remote get-url origin)" "$scratch/fork"

# blood_sources <directory> <whose> <toolchain>: an Ariadne whose installer and compiler are stand-ins. What
# the compiler builds prints whose it is, its words and its directory.
blood_sources() {
  printf 'Package {\n    version: "1.0.0"\n}\n' | place "$1/ariadne/package.blood"
  printf 'Workspace {\n    toolchain: "%s"\n}\n' "$3" | place "$1/workspace.blood"
  place "$1/tools/github/blood/install.sh" <<STUB
set -e
$guard
echo "$2 installs \$BLOOD_VERSION in \$HOME with the cache \$BLOOD_CACHE_DIR" >> "$calls"
[ -z "\${GITHUB_PATH:-}" ] || echo "\$HOME/.blood/bin" >> "\$GITHUB_PATH"
mkdir "\$HOME/.blood" "\$HOME/.blood/bin"
cat > "\$HOME/.blood/bin/blood" <<'BLOOD'
#!/bin/sh
$guard
case "\$(pwd -P)" in '$scratch'/*) ;; *) exit 97 ;; esac
echo "\$(pwd -P): \$*" >> "$calls"
[ "\$1" != "\${BLOOD_FAILS_AT:-}" ] || exit 1
[ "\$1" = build ] || exit 0
printf '#!/bin/sh\necho "$2 \$* in \$(pwd -P) with \$ARI_TRUST_CONFIG"\nexit \$VERIFIER_EXIT_CODE\n' > .build/ari
chmod 755 .build/ari
BLOOD
chmod 755 "\$HOME/.blood/bin/blood"
STUB
}

# pull_request <toolchain of the base, or nothing for a base without Ariadne>
pull_request() {
  checkout=$scratch/checkout
  rm -rf "$scratch/checkout" "$scratch/runner"
  mkdir "$runner"
  : > "$calls"
  echo base | place "$checkout/README.md"
  [ -z "$1" ] || blood_sources "$checkout" base "$1"
  commit_all "$checkout" base
  base=$(git -C "$checkout" rev-parse HEAD)
  blood_sources "$checkout" head 0.0.9
  printf '#!/bin/sh\necho head\n' | place "$checkout/ariadne/.build/ari" 755
  commit_all "$checkout" head
}
of_verify() {
  step=$1 directory=$2
  shift 2
  run_step "$ci" ari-verify "$step" "$directory" RUNNER_TEMP="$runner" BASE_SHA="$base" GITHUB_PATH="$scratch/added-path" "$@"
}
build_base() { of_verify "$build" "$runner/ari-base/ariadne" HOME="$runner/ari-base-home" BLOOD_CACHE_DIR="$runner/ari-base-home/cache" "$@"; }

it "builds the base commit with its own installer and pin, in a home of its own, and verifies with it"
for pin in workspace package; do
  pull_request 0.0.7
  wanted=0.0.7
  of_verify "$extract" "$checkout"
  same "extract with [$told]" "$status" 0
  if [ "$pin" = package ]; then
    wanted=0.0.8
    printf 'Package {\n    toolchain: "0.0.8"\n}\n' > "$runner/ari-base/ariadne/package.blood"
  fi
  build_base
  same "build with [$told]" "$status" 0
  same "$pin: calls" "$(cat "$calls")" "base installs $wanted in $runner/ari-base-home with the cache $runner/ari-base-home/cache
$runner/ari-base/ariadne: pkg fetch
$runner/ari-base/ariadne: build -o .build/ari"
  [ ! -e "$scratch/added-path" ] || wrong "$pin: the Blood of the base commit is on the PATH of later steps"
  for code in 0 1; do
    of_verify "$verify" "$checkout" ARI_TRUST_CONFIG=1 VERIFIER_EXIT_CODE="$code"
    same "$pin: verify" "$status $said" "$code base verify --base $base in $checkout with 1"
  done
  same "$pin: the checkout" "$(git -C "$checkout" status --porcelain --untracked-files=all)" ""
done

it "fails when the base commit cannot be built, and then has no verifier"
for command in pkg build; do
  pull_request 0.0.7
  of_verify "$extract" "$checkout"
  build_base BLOOD_FAILS_AT="$command"
  [ "$status" -ne 0 ] || wrong "blood $command failed and the step did not"
  of_verify "$verify" "$checkout" ARI_TRUST_CONFIG=1 VERIFIER_EXIT_CODE=0
  [ "$status" -ne 0 ] || wrong "the last step passed without a verifier"
done

it "installs nothing when the home for the build does not lie below runner.temp"
pull_request 0.0.7
of_verify "$extract" "$checkout"
for home in "$scratch/home" "$runner" "$runner/"; do
  build_base HOME="$home"
  same "$home" "$status" 1
  has "$home" "$said" "::error title=Ariadne Verify::the home for the base commit's Blood"
done
same "calls" "$(cat "$calls")" ""
same "the other home" "$(command ls -A "$scratch/home")" ""

it "fails with an annotation when the base commit holds no Ariadne, though the head does"
pull_request ""
of_verify "$extract" "$checkout"
same "exit code" "$status" 1
has "the message" "$said" "::error title=Ariadne Verify::the base commit $base holds no Ariadne"

finish
