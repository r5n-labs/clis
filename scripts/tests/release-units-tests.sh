#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

program=$repository/scripts/release-units.sh
project=$scratch/project
commit=0123456789abcdef0123456789abcdef01234567
other_commit=fedcba9876543210fedcba9876543210fedcba98
prefix="::error title=Release unit binaries::"
atlas='{"@r5n/atlas":{"newVersion":"0.9.1"}}'

# write_project <packages of currentRelease, or null> [<member>...]
write_project() {
  packages=$1
  shift
  [ $# -gt 0 ] || set -- atlas-darwin-arm64 atlas-linux-x64 atlas-linux-arm64 atlas
  rm -rf "$scratch/project"
  for member in "$@"; do
    echo "{\"name\":\"@r5n/$member\",\"version\":\"0.9.0\"}" | place "$project/atlas/npm/$member/package.json"
  done
  printf 'bin=atlas\nbudget=1572864\n' | place "$project/atlas/release.conf"
  jq -n --argjson packages "$packages" '
    (if $packages == null then {} else { currentRelease: { $packages } } end)
    + { units: { atlas: { members: ($ARGS.positional | map("atlas/npm/\(.)/package.json")), root: "atlas" } } }
  ' --args "$@" | place "$project/.sisyphus/config.json"
}
change_config() { jq "$1" "$project/.sisyphus/config.json" > "$scratch/config" && place "$project/.sisyphus/config.json" < "$scratch/config"; }

units() { (cd "$project" && GITHUB_OUTPUT=$scratch/output exec sh "$program" "$@"); }
plan() {
  : > "$scratch/output"
  run units plan
}
output() { sed -n "s/^$1=//p" "$scratch/output"; }
# refuses <what> <message>: the last plan ended with 1, told the message and gave the workflow nothing.
refuses() {
  same "$1: exit code" "$status" 1
  has "$1: message" "$told" "$2"
  same "$1: output" "$(cat "$scratch/output")" ""
}

it "plans a released unit with its launcher, version and platforms, and one binary job per platform"
write_project '{"@r5n/atlas":{"newVersion":"0.9.1"},"@r5n/sisyphus":{"newVersion":"1.0.0"}}'
plan
same "exit code with [$told]" "$status" 0
same "released" "$(output released)" true
same "units" "$(output units)" '[{"budget":1572864,"launcher":"@r5n/atlas","platforms":["darwin-arm64","linux-x64","linux-arm64"],"root":"atlas","unit":"atlas","version":"0.9.1"}]'
same "binaries" "$(output binaries)" '[{"budget":1572864,"platform":"darwin-arm64","root":"atlas","runner":"macos-15","unit":"atlas"},{"budget":1572864,"platform":"linux-x64","root":"atlas","runner":"ubuntu-24.04","unit":"atlas"},{"budget":1572864,"platform":"linux-arm64","root":"atlas","runner":"ubuntu-24.04-arm","unit":"atlas"}]'
same "the log" "$said" "$(cat "$scratch/output")"

it "adds its lines to what other commands gave the workflow, and needs no workflow"
echo "earlier=1" > "$scratch/output"
run units plan
same "first line" "$(head -n 1 "$scratch/output")" "earlier=1"
run sh -c 'cd "$1" && unset GITHUB_OUTPUT && exec sh "$2" plan' sh "$project" "$program"
same "exit code" "$status" 0

it "plans nothing when another package or nothing is released"
for packages in '{"@r5n/sisyphus":{"newVersion":"1.0.0"}}' null; do
  write_project "$packages"
  plan
  same "$packages" "$status $(cat "$scratch/output" | tr '\n' ' ')" "0 binaries=[] released=false units=[] "
done
write_project null
change_config 'del(.units)'
plan
same "no units" "$status $(output units)" "0 []"

it "refuses a member that has no runner or does not belong to the launcher"
write_project "$atlas" atlas-windows-x64 atlas
plan
refuses "windows" "Release unit atlas member @r5n/atlas-windows-x64 is not @r5n/atlas-<platform> for a platform with a runner (darwin-arm64, linux-arm64, linux-x64)"
write_project "$atlas" hydra-linux-x64 atlas
plan
refuses "another launcher" "Release unit atlas member @r5n/hydra-linux-x64 is not @r5n/atlas-<platform>"

it "refuses a unit without members, names or a root"
write_project "$atlas"
for members in '[]' null '"atlas"'; do
  change_config ".units.atlas.members = $members"
  plan
  refuses "members $members" "Release unit atlas has no members"
done
write_project "$atlas"
echo '{"version":"0.9.0"}' | place "$project/atlas/npm/atlas-linux-x64/package.json"
plan
refuses "a member without a name" "Release unit atlas member atlas/npm/atlas-linux-x64/package.json has no package name"
write_project "$atlas"
change_config '.units.atlas.members[0] = 7'
plan
same "a member that is no path" "$status" 1
write_project "$atlas"
change_config 'del(.units.atlas.root)'
plan
refuses "no root" "Release unit atlas has no root"

it "refuses files that it cannot read"
write_project "$atlas"
rm "$project/atlas/npm/atlas/package.json"
plan
refuses "a missing manifest" "Cannot read atlas/npm/atlas/package.json: "
for content in '{"units":' ''; do
  printf '%s' "$content" | place "$project/.sisyphus/config.json"
  plan
  refuses "the configuration [$content]" "Cannot read .sisyphus/config.json: "
done
rm "$project/.sisyphus/config.json"
plan
refuses "no configuration" "Cannot read .sisyphus/config.json: "

it "stops the plan when release.conf has no budget"
for settings in 'bin=atlas' 'budget=1.5MB' 'budget=0' ''; do
  write_project "$atlas"
  echo "$settings" | place "$project/atlas/release.conf"
  plan
  refuses "[$settings]" "Release unit atlas has no line budget=<bytes> in atlas/release.conf"
done
rm "$project/atlas/release.conf"
plan
refuses "no release.conf" "Release unit atlas has no line budget=<bytes> in atlas/release.conf"

digest() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
# artifact <platform> [<jq filter for the glibc file beside it> [<jq filter for the static file beside it>]]
artifact() {
  directory=$project/artifacts/atlas-$1
  printf 'binary for %s' "$1" | place "$directory/atlas-$1"
  jq -n --arg sha "$commit" --arg sha256 "$(digest "$directory/atlas-$1")" "{ \$sha, \$sha256 } | ${2:-.}" | place "$directory/atlas-$1.json"
  case $1 in
    linux-*)
      printf 'static binary for %s' "$1" | place "$directory/atlas-$1-static"
      jq -n --arg sha "$commit" --arg sha256 "$(digest "$directory/atlas-$1-static")" "{ \$sha, \$sha256 } | ${3:-.}" | place "$directory/atlas-$1-static.json"
      ;;
  esac
}
verify() { run units verify artifacts binaries "$commit"; }
artifacts() {
  write_project "$atlas"
  for platform in darwin-arm64 linux-x64 linux-arm64; do artifact "$platform"; done
}

it "copies every binary that belongs to the release commit, as an executable"
artifacts
verify
same "answer" "$status $said$told" "0 "
for platform in darwin-arm64 linux-x64 linux-arm64; do
  same "$platform" "$(cat "$project/binaries/atlas-$platform")" "binary for $platform"
  [ -x "$project/binaries/atlas-$platform" ] || wrong "$platform is not executable"
done
for platform in linux-x64 linux-arm64; do
  same "$platform static" "$(cat "$project/binaries/atlas-$platform-static")" "static binary for $platform"
  [ -x "$project/binaries/atlas-$platform-static" ] || wrong "$platform static is not executable"
done

it "names every binary that is missing, from another commit or not the one that its file describes"
artifacts
artifact darwin-arm64 ".sha = \"$other_commit\""
artifact linux-x64 ".sha256 = \"$(printf '0%.0s' $(seq 64))\"" ".sha256 = \"$(printf '0%.0s' $(seq 64))\""
rm "$project/artifacts/atlas-linux-arm64/atlas-linux-arm64.json"
verify
same "exit code" "$status" 1
same "lines" "$(printf '%s\n' "$said" | grep -c "^${prefix}atlas-")" 4
has "another commit" "$said" "${prefix}atlas-darwin-arm64: built from $other_commit, not the release commit $commit"
has "another digest" "$said" "${prefix}atlas-linux-x64: SHA-256 $(digest "$project/artifacts/atlas-linux-x64/atlas-linux-x64") is not the sidecar's 000"
has "another static digest" "$said" "${prefix}atlas-linux-x64-static: SHA-256 $(digest "$project/artifacts/atlas-linux-x64/atlas-linux-x64-static") is not the sidecar's 000"
has "nothing" "$said" "${prefix}atlas-linux-arm64: the run has no artifact atlas-linux-arm64 holding atlas-linux-arm64 and atlas-linux-arm64.json"
same "copied" "$(command ls "$project/binaries")" "atlas-linux-arm64-static"

it "prints one line per binary whatever the file beside it holds"
for content in '{"sha":' '' null '[]' '"sidecar"' '{} {}' '{"sha":"first\nsecond","sha256":"0"}' "{\"sha\":\"$commit\\n\",\"sha256\":\"0\"}" '{"sha":"100%"}' '{}'; do
  artifacts
  printf '%s' "$content" | place "$project/artifacts/atlas-darwin-arm64/atlas-darwin-arm64.json"
  artifact linux-arm64 ".sha = \"$other_commit\""
  verify
  same "[$content]: exit code and stderr" "$status$told" 1
  same "[$content]: lines" "$(printf '%s\n' "$said" | wc -l | tr -d ' ')" 2
  has "[$content]: first" "$said" "${prefix}atlas-darwin-arm64: "
  has "[$content]: second" "$said" "${prefix}atlas-linux-arm64: built from $other_commit"
  [ ! -e "$project/binaries/atlas-darwin-arm64" ] || wrong "[$content]: the binary was copied"
done
has "a percent sign" "$(printf '{"sha":"100%%"}' | place "$project/artifacts/atlas-darwin-arm64/atlas-darwin-arm64.json"; units verify artifacts binaries "$commit")" "built from 100%25, not"

it "reports its usage for missing, empty and unknown words"
write_project "$atlas"
for words in "" "verify artifacts" "verify artifacts binaries" "plan more" "verify a b c d" "check"; do
  run units $words
  same "[$words]" "$status" 2
  has "[$words]" "$told" "usage:"
done
run units verify artifacts binaries ""
same "an empty commit" "$status" 2

finish
