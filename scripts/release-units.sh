#!/bin/sh
# What the release workflow has to know about the release units in .sisyphus/config.json.
#
#   sh scripts/release-units.sh plan
#   sh scripts/release-units.sh verify <artifacts> <binaries> <commit>
#
# `plan` prints the released units and one job for each of their binaries, and adds them to $GITHUB_OUTPUT.
# `verify` compares every binary with the commit and the SHA-256 in the file beside it, copies it into the
# directory for SIS_PREBUILT_DIR, and prints one ::error line for each that it refuses. Both run at the root of
# the repository and need jq.
set -eu

config=.sisyphus/config.json

usage() {
  echo "usage: sh scripts/release-units.sh plan" >&2
  echo "       sh scripts/release-units.sh verify <artifacts> <binaries> <commit>" >&2
  exit 2
}

fail() {
  echo "$1" >&2
  exit 1
}

# read_json <file>: whether the file holds one JSON document. What is wrong with it stands in $scratch/reason.
read_json() {
  if [ ! -r "$1" ]; then
    echo "it does not exist or is not readable" > "$scratch/reason"
    return 1
  fi
  jq -es 'length == 1' "$1" > /dev/null 2> "$scratch/reason" && return
  [ -s "$scratch/reason" ] || echo "it does not hold one JSON document" > "$scratch/reason"
  return 1
}

need_json() {
  read_json "$1" || fail "Cannot read $1: $(cat "$scratch/reason")"
}

plan_unit() {
  unit=$1
  jq -r --arg unit "$unit" '.units[$unit].members | if type == "array" then .[] else empty end' "$config" > "$scratch/members"
  [ -s "$scratch/members" ] || fail "Release unit $unit has no members"
  : > "$scratch/packages"
  while IFS= read -r member; do
    need_json "$member"
    jq -er '.name | strings' "$member" >> "$scratch/packages" || fail "Release unit $unit member $member has no package name"
  done < "$scratch/members"

  launcher=$(tail -n 1 "$scratch/packages")
  version=$(jq -r --arg name "$launcher" '.currentRelease.packages[$name].newVersion | strings' "$config")
  [ -n "$version" ] || return 0
  root=$(jq -r --arg unit "$unit" '.units[$unit].root | strings' "$config")
  [ -n "$root" ] || fail "Release unit $unit has no root"

  platforms=
  while IFS= read -r package; do
    case $package in
      "$launcher") ;;
      "$launcher-darwin-arm64" | "$launcher-linux-arm64" | "$launcher-linux-x64") platforms="$platforms ${package#"$launcher-"}" ;;
      *) fail "Release unit $unit member $package is not $launcher-<platform> for a platform with a runner (darwin-arm64, linux-arm64, linux-x64)" ;;
    esac
  done < "$scratch/packages"

  budget=
  if [ -f "$root/release.conf" ]; then
    budget=$(sed -n 's/^budget=\([1-9][0-9]*\)$/\1/p' "$root/release.conf" | head -n 1)
  fi
  [ -n "$budget" ] || fail "Release unit $unit has no line budget=<bytes> in $root/release.conf"
  jq -cn --argjson budget "$budget" --arg launcher "$launcher" --arg platforms "$platforms" --arg root "$root" --arg unit "$unit" --arg version "$version" \
    '{ $budget, $launcher, platforms: ($platforms | split(" ") | map(select(. != ""))), $root, $unit, $version }' >> "$scratch/plans"
}

plan_units() {
  need_json "$config"
  : > "$scratch/plans"
  jq -r '.units // {} | keys_unsorted[]' "$config" > "$scratch/units"
  while IFS= read -r name; do plan_unit "$name"; done < "$scratch/units"
}

print_plan() {
  plan_units
  units=$(jq -cs . "$scratch/plans")
  binaries=$(jq -cs '
    { "darwin-arm64": "macos-15", "linux-arm64": "ubuntu-24.04-arm", "linux-x64": "ubuntu-24.04" } as $runners
    | [.[] | . as $plan | .platforms[] | { budget: $plan.budget, platform: ., root: $plan.root, runner: $runners[.], unit: $plan.unit }]
  ' "$scratch/plans")
  released=false
  [ ! -s "$scratch/plans" ] || released=true
  printf 'binaries=%s\nreleased=%s\nunits=%s\n' "$binaries" "$released" "$units" > "$scratch/outputs"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then cat "$scratch/outputs" >> "$GITHUB_OUTPUT"; fi
  cat "$scratch/outputs"
}

digest_of() {
  if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# problem_of <artifacts> <artifact> <name> <commit>: prints what is wrong with a binary, or nothing.
problem_of() {
  binary=$1/$2/$3
  if [ ! -e "$binary" ] || [ ! -e "$binary.json" ]; then
    echo "the run has no artifact $2 holding $3 and $3.json"
  elif ! read_json "$binary.json"; then
    echo "Cannot read $binary.json: $(cat "$scratch/reason")"
  elif ! jq -e 'type == "object"' "$binary.json" > /dev/null; then
    echo "$binary.json is not a JSON object with sha and sha256"
  elif ! jq -e --arg commit "$4" '.sha == $commit' "$binary.json" > /dev/null; then
    echo "built from $(jq -r .sha "$binary.json"), not the release commit $4"
  else
    digest=$(digest_of "$binary")
    jq -e --arg digest "$digest" '.sha256 == $digest' "$binary.json" > /dev/null || echo "SHA-256 $digest is not the sidecar's $(jq -r .sha256 "$binary.json")"
  fi
}

collect_binaries() {
  plan_units
  mkdir -p "$2"
  jq -r '.unit as $unit | .platforms[] | . as $platform
    | "\($unit)-\($platform) \($unit)-\($platform)",
      (if ($platform | startswith("linux-")) then "\($unit)-\($platform) \($unit)-\($platform)-static" else empty end)' \
    "$scratch/plans" > "$scratch/names"
  refused=0
  while read -r artifact name; do
    problem=$(problem_of "$1" "$artifact" "$name" "$3")
    if [ -n "$problem" ]; then
      printf '%s' "$name: $problem" | jq -Rrs '"::error title=Release unit binaries::" + (gsub("%"; "%25") | gsub("\r"; "%0D") | gsub("\n"; "%0A"))'
      refused=1
      continue
    fi
    cp "$1/$artifact/$name" "$2/$name"
    chmod 755 "$2/$name"
  done < "$scratch/names"
  return "$refused"
}

scratch=$(mktemp -d "${TMPDIR:-/tmp}/release-units.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

case "${1:-} $#" in
  "plan 1") print_plan ;;
  "verify 4")
    [ -n "$2" ] && [ -n "$3" ] && [ -n "$4" ] || usage
    collect_binaries "$2" "$3" "$4"
    ;;
  *) usage ;;
esac
