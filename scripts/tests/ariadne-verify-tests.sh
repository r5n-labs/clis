#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

ci=$scratch/ci.json
yaml_json .github/workflows/ci.yml "$ci"
resolve="Resolve the base commit"
fetch="Fetch the base commit"
install="Install the ari that the base commit pins"
verify="Verify the pull request's ari tasks"
runner=$scratch/runner
calls=$scratch/calls

it "runs on pull requests and on dispatched runs, within a time limit, and always verifies"
holds "the job" "$ci" --arg verify "$verify" '.jobs["ari-verify"] | .name == "Ariadne Verify" and .["runs-on"] == "ubuntu-latest" and (.["timeout-minutes"] | type == "number")
  and .if == "github.event_name == '\''pull_request'\'' || github.event_name == '\''workflow_dispatch'\''" and .steps[-1].name == $verify
  and ([.steps[] | has("if") or has("continue-on-error")] | any | not)'

it "prepares the base commit before anything of the head runs, and gives the checks what they need after it"
holds "the order" "$ci" --arg names "$resolve|$fetch|$install|Setup workspace|Install Blood|Fetch the Blood dependencies|Install npm 11|$verify" '
  .jobs["ari-verify"].steps | (.[0].uses | startswith("actions/checkout@")) and (.[0].with["fetch-depth"] == 0) and (.[1:] | map(.name) == ($names | split("|")))'

it "trusts the configuration in the last step only, with no rights, secrets or token"
holds "trust" "$ci" '[paths(scalars) as $path | select(($path | map(tostring) | join(".") | contains("ARI_TRUST_CONFIG")) or (getpath($path) | tostring | contains("ARI_TRUST_CONFIG"))) | $path]
  == [["jobs", "ari-verify", "steps", (.jobs["ari-verify"].steps | length - 1), "env", "ARI_TRUST_CONFIG"]] and .jobs["ari-verify"].steps[-1].env.ARI_TRUST_CONFIG == "1"'
holds "rights" "$ci" '.jobs["ari-verify"] | (has("permissions") | not) and (tojson | test("secrets[.]|github[.]token") | not)'

it "gives its scripts the base commit through the environment only"
holds "scripts" "$ci" '[.jobs["ari-verify"].steps[].run // "" | select(contains("${{"))] == []'
holds "the base" "$ci" --arg names "$fetch|$install|$verify" '[.jobs["ari-verify"].steps[] | select(.env.BASE_SHA) | [.name, .env.BASE_SHA]] == ($names | split("|") | map([., "${{ steps.base.outputs.sha }}"]))'
holds "what the base comes from" "$ci" --arg resolve "$resolve" '[.jobs["ari-verify"].steps[] | select(.name == $resolve)] | .[0].id == "base" and .[0].env == {
  BASE_REPOSITORY: "${{ github.repository }}", DEFAULT_BRANCH: "${{ github.event.repository.default_branch }}", EVENT_NAME: "${{ github.event_name }}", PULL_REQUEST_BASE_SHA: "${{ github.event.pull_request.base.sha }}" }'

it "starts the verifier of the base commit and never the one of the checkout"
same "the last script" "$(step_script "$ci" ari-verify "$verify")" '"$RUNNER_TEMP/ari-base/node_modules/.bin/ari" verify --base "$BASE_SHA"'
holds "where it runs" "$ci" '.jobs["ari-verify"].steps[-1] | has("working-directory") | not'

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

# The stand-in for npm installs what the lock file of its directory pins: an ari that prints its version,
# its words, its directory and whether it may trust the configuration.
place "$bin/npm" 755 <<STUB
#!/bin/sh
case "\$(pwd -P)" in '$runner'/*) ;; *) echo "refused: \$(pwd -P)" >&2; exit 97 ;; esac
echo "\$*" >> "$calls"
[ "\$(wc -l < "$calls")" -gt "\${NPM_FAILS:-0}" ] || exit 1
version=\$(jq -r '.packages["node_modules/@r5n/ariadne"].version // empty' package-lock.json) || exit 1
[ -n "\$version" ] || exit 0
mkdir -p node_modules/.bin
printf '#!/bin/sh\necho "%s \$* in \$(pwd -P) with \$ARI_TRUST_CONFIG"\nexit \$VERIFIER_EXIT_CODE\n' "\$version" > node_modules/.bin/ari
chmod 755 node_modules/.bin/ari
STUB
printf '#!/bin/sh\nshift\nexec "$@"\n' | place "$bin/timeout" 755

# pins <version of ari, or nothing>: the package files of a commit.
pins() {
  echo '{ "private": true }' | place "$checkout/package.json"
  jq -n --arg version "$1" '{ packages: (if $version == "" then {} else { "node_modules/@r5n/ariadne": { version: $version } } end) }' | place "$checkout/package-lock.json"
}
# pull_request <ari of the base>: its head pins another one, and holds an ari where the job looks for it.
pull_request() {
  checkout=$scratch/checkout
  rm -rf "$scratch/checkout" "$scratch/runner"
  mkdir "$runner"
  : > "$calls"
  pins "$1"
  commit_all "$checkout" base
  base=$(git -C "$checkout" rev-parse HEAD)
  pins 9.9.9
  printf '#!/bin/sh\necho head\n' | place "$checkout/node_modules/.bin/ari" 755
  commit_all "$checkout" head
}
of_verify() {
  step=$1
  shift
  run_step "$ci" ari-verify "$step" "$checkout" PATH="$bin:$PATH" RUNNER_TEMP="$runner" BASE_SHA="$base" "$@"
}
words="ci --ignore-scripts --no-audit --no-fund"

it "installs the ari that the base commit pins, without a script of a package, and verifies with it"
pull_request 1.2.3
of_verify "$install"
same "install with [$told]" "$status" 0
same "the words for npm" "$(cat "$calls")" "$words"
for code in 0 1; do
  of_verify "$verify" ARI_TRUST_CONFIG=1 VERIFIER_EXIT_CODE="$code"
  same "verify" "$status $said" "$code 1.2.3 verify --base $base in $checkout with 1"
done
same "the checkout" "$(git -C "$checkout" status --porcelain --untracked-files=all)" ""

it "repeats an install that fails, and gives up after the third"
pull_request 1.2.3
of_verify "$install" NPM_FAILS=2
same "the third with [$told]" "$status $(grep -c "^$words\$" "$calls")" "0 3"
pull_request 1.2.3
of_verify "$install" NPM_FAILS=3
same "after the third" "$status $(grep -c "^$words\$" "$calls")" "1 3"
has "the message" "$said" "::error title=Ariadne Verify::the base commit $base pins no ari that npm installs"
of_verify "$verify" ARI_TRUST_CONFIG=1 VERIFIER_EXIT_CODE=0
[ "$status" -ne 0 ] || wrong "the last step passed without a verifier"

it "fails with an annotation when the base commit pins no ari, though the head does"
pull_request ""
of_verify "$install"
same "exit code" "$status" 1
has "the message" "$said" "::error title=Ariadne Verify::the base commit $base pins no ari that npm installs"

finish
