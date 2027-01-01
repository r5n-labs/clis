#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

installer=$repository/scripts/install-blood.sh
action=$scratch/action.json
yaml_json .github/actions/blood/action.yml "$action"
version=$(sed -n 's/^ *toolchain: *"\(.*\)" *$/\1/p' "$repository/workspace.blood")
members=$(cd "$repository/pkg" && command ls | tr '\n' ' ')

# The stand-in for curl notes its words and gives the archive of the test.
place "$bin/curl" 755 <<'STUB'
#!/bin/sh
echo "$*" >> "$CURL_CALLS"
while [ $# -gt 0 ]; do
  [ "$1" != -o ] || cp "$FAKE_ARCHIVE" "$2"
  shift
done
STUB

host="$(uname -s) $(uname -m)"
pinned=$(awk -v key="\"$version $host\")" 'index($0, key) { found = 1 } found && /pinned=/ { sub(/.*pinned=/, ""); print; exit }' "$installer")

new_home() {
  rm -rf "$scratch/blood"
  mkdir "$scratch/blood" "$scratch/blood/home" "$scratch/blood/runner"
  : > "$scratch/blood/calls"
  : > "$scratch/blood/path"
  echo "not a toolchain" > "$scratch/blood/archive"
}
blood_home=$scratch/blood/home
installed=$blood_home/.blood/toolchains/v$version
restored() {
  printf '#!/bin/sh\necho "blood %s"\n' "$version" | place "$installed/blood" 755
  echo "$1" | place "$installed/.archive-sha256"
}
install() {
  run env -i BLOOD_VERSION="$1" CURL_CALLS="$scratch/blood/calls" FAKE_ARCHIVE="$scratch/blood/archive" GITHUB_PATH="$scratch/blood/path" \
    HOME="$blood_home" PATH="$bin:/usr/bin:/bin" RUNNER_TEMP="$scratch/blood/runner" sh "$installer"
  calls=$(cat "$scratch/blood/calls")
}

it "pins the archives of the workspace's toolchain and of no other release"
same "pins" "$(sed -n 's/^  "\(.*\)")$/\1/p' "$installer" | tr '\n' ',')" "$version Darwin arm64,$version Linux x86_64,$version Linux aarch64,"
same "digests" "$(grep -cE '^    pinned=[0-9a-f]{64}$' "$installer")" 3

it "keeps one toolchain and one lock for all members"
same "members" "$(sed -n 's/^ *members: *//p' "$repository/workspace.blood") $members" '["pkg/*"] argus ariadne atlas clikit hydra sisyphus '
for member in $members; do
  same "$member: a toolchain of its own" "$(grep -c '^ *toolchain:' "$repository/pkg/$member/package.blood" || :)" 0
  [ ! -e "$repository/pkg/$member/package.lock" ] || wrong "$member locks packages of its own"
done
same "the tag of Blood's own packages" "$(grep -oE 'refs/tags/v[^"]*' "$repository/package.lock" | sort -u)" "refs/tags/v$version"

it "refuses an archive whose SHA-256 is not the committed pin, and unpacks nothing"
new_home
install "$version"
same "exit code" "$status" 1
has "the address" "$calls" "/releases/download/v$version/blood-$version-"
has "the protocol" "$calls" "--proto =https"
has "the message" "$told" "SHA-256 mismatch for blood-$version-"
has "the message" "$told" "expected $pinned"
[ ! -e "$blood_home/.blood" ] || wrong "something was unpacked"
same "left behind" "$(cat "$scratch/blood/path"; command ls "$scratch/blood/runner")" ""

it "uses a restored toolchain that recorded the pinned digest, without a download"
new_home
restored "$pinned"
install "$version"
same "exit code with [$told]" "$status$calls" 0
same "the default" "$(readlink "$blood_home/.blood/default")" "toolchains/v$version"
same "the program" "$(readlink "$blood_home/.blood/bin/blood")" "../default/blood"
same "the path of later steps" "$(cat "$scratch/blood/path")" "$blood_home/.blood/bin"

it "takes the version that workspace.blood pins when nobody names one, as a person who sets up a checkout does"
new_home
restored "$pinned"
install ""
same "exit code with [$told]" "$status$calls" 0
same "the default" "$(readlink "$blood_home/.blood/default")" "toolchains/v$version"

it "downloads again over a restored toolchain with another digest, and keeps it when the download is wrong"
new_home
restored stale
install "$version"
same "exit code" "$status" 1
[ -n "$calls" ] || wrong "nothing was downloaded"
same "the old toolchain" "$(cat "$installed/.archive-sha256")" stale
[ ! -e "$blood_home/.blood/bin" ] || wrong "the old toolchain was made the default"

it "fails before any download for a version without a pin, and names the file to change"
new_home
install 9.9.9
same "exit code" "$status$calls" 1
has "the message" "$told" "no pinned Blood archive for 9.9.9"
has "the file" "$told" scripts/install-blood.sh

it "caches ~/.blood by version and platform, and runs the committed installer"
holds "the cache" "$action" '[.runs.steps[] | select(.uses)] | length == 1 and (.[0] | (.uses | startswith("actions/cache@")) and .if == "inputs.cache == '\''true'\''"
  and .with.path == "~/.blood" and (.with.key | contains("steps.pin.outputs.version") and contains("runner.os") and contains("runner.arch")))'
holds "the installer" "$action" '.runs.steps[] | select(.name == "Install Blood") | .run == "sh \"$GITHUB_ACTION_PATH/../../../scripts/install-blood.sh\"" and .env == { BLOOD_VERSION: "${{ steps.pin.outputs.version }}" }'
holds "no expression in a script" "$action" '[.runs.steps[].run // "" | select(contains("${{"))] == []'
holds "the inputs" "$action" '(.inputs | map_values(.default)) == { cache: "true", package: "workspace.blood" }'
holds "musl-dev on Linux" "$action" '.runs.steps[] | select(.name == "Check the Linux build prerequisites") | .run | contains("musl-dev")'

it "reads the toolchain from the given file, or from the workspace above a package that pins none"
project=$scratch/project
jq '{ jobs: { action: { steps: .runs.steps } } }' "$action" > "$scratch/action-job.json"
pin() {
  : | place "$project/output"
  run_step "$scratch/action-job.json" action "Read the pinned Blood version" "$project" BLOOD_PACKAGE="$1" GITHUB_OUTPUT="$project/output"
}
printf 'Package {\n    toolchain: "9.8.7"\n}\n' | place "$project/unit/package.blood"
pin unit/package.blood
same "a package with a pin" "$status $(cat "$project/output")" "0 version=9.8.7"
echo nothing | place "$project/nothing"
pin nothing
same "no pin anywhere" "$status" 1
has "no pin anywhere" "$said" "::error::nothing pins no toolchain"
printf 'Workspace {\n    members: ["member"]\n    toolchain: "6.5.4"\n}\n' | place "$project/workspace.blood"
printf 'Package {\n    name: "member"\n}\n' | place "$project/member/package.blood"
for file in workspace.blood member/package.blood; do
  pin "$file"
  same "$file" "$status $(cat "$project/output")" "0 version=6.5.4"
done

finish
