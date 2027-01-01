#!/bin/sh
# Installs the packages that pack-stand-ins.sh made with npm, each CLI in an empty directory, from a registry
# on this machine, and starts every command.
#
#   sh scripts/install-test.sh <directory of pack-stand-ins.sh>
#
# The script needs npm, node and jq.
set -eu

[ $# -eq 1 ] || { echo "usage: install-test.sh <directory of pack-stand-ins.sh>" >&2; exit 2; }

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
tarballs=$(CDPATH= cd -- "$1" && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/r5n install.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
. "$repository/scripts/npm-fixture.sh"
trap 'npm_fixture_stop; rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

fail() {
  echo "error: $1" >&2
  exit 1
}

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *) fail "install-test.sh runs on macOS arm64, Linux x64 or Linux arm64" ;;
esac

units=
for settings in "$repository"/pkg/*/release.conf; do
  [ -f "$settings" ] || fail "no package of $repository/pkg has a release.conf"
  units="$units $(basename -- "$(dirname -- "$settings")")"
done

for unit in $units; do
  for end in "" -darwin-arm64 -linux-arm64 -linux-x64; do echo "@r5n/$unit$end"; done
done | LC_ALL=C sort > "$scratch/expected"
for tarball in "$tarballs"/*; do
  tar -xzOf "$tarball" package/package.json | jq -r .name
done | LC_ALL=C sort > "$scratch/packed"
diff "$scratch/expected" "$scratch/packed" >&2 || fail "$tarballs does not hold every package once"

npm_fixture_start "$tarballs"

# expect <what> <exit code> <stdout> <command>...: the command, with nothing on stderr.
expect() {
  what=$1
  wanted="$2: $3"
  shift 3
  status=0
  env -i HOME="$scratch" PATH=/usr/bin:/bin "$@" > "$scratch/said" 2> "$scratch/told" || status=$?
  [ "$status: $(cat "$scratch/said")" = "$wanted" ] || fail "$what: expected [$wanted], got [$status: $(cat "$scratch/said" "$scratch/told")]"
  [ ! -s "$scratch/told" ] || fail "$what: said on stderr: $(cat "$scratch/told")"
}

for unit in $units; do
  manifest=$repository/pkg/$unit/npm/$unit/package.json
  version=$(jq -r .version "$manifest")
  commands=$(jq -r '.bin // {} | keys[]' "$manifest")
  [ -n "$commands" ] || fail "@r5n/$unit has no command"
  reports=
  . "$repository/pkg/$unit/release.conf"

  project="$scratch/project of $unit"
  mkdir "$project"
  echo '{}' > "$project/package.json"
  (cd "$project" && with_npm npm install "@r5n/$unit@$version") > "$scratch/log" 2>&1 || fail "npm did not install @r5n/$unit@$version: $(cat "$scratch/log")"
  installed=$(command ls "$project/node_modules/@r5n" | LC_ALL=C sort | tr '\n' ' ')
  [ "$installed" = "$unit $unit-$platform " ] || fail "npm installed $installed for @r5n/$unit"
  case $platform in
    linux-*)
      [ -f "$project/node_modules/@r5n/$unit-$platform/bin/$unit" ] &&
        [ -f "$project/node_modules/@r5n/$unit-$platform/bin/$unit-static" ] ||
        fail "@r5n/$unit-$platform lacks one of its two Linux programs"
      ;;
  esac

  for command in $commands; do
    program=$project/node_modules/.bin/$command
    expect "$command --version" 0 "$reports $version" "$program" --version
    expect "$command with arguments" 7 "$unit|run|two words||--json" "$program" run "two words" "" --json
  done
  echo "install-test: @r5n/$unit@$version: $(echo "$commands" | tr '\n' ' ')"
done
echo "install-test: ok"
