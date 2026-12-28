#!/bin/sh
# Installs the packed npm packages of ariadne globally, sets them up for a user at a terminal, lets ari update
# itself with npm to a newer version, which renews that setup, and moves the installations to another directory.
#
#   sh pkg/ariadne/scripts/upgrade-test.sh [<release binary of this platform>]
#
# Without a binary the script builds one. The registry is a server on this machine, the home lies in the
# temporary directory, and the script needs npm, node and jq.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ariadne upgrade.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
. "$repository/scripts/npm-fixture.sh"
trap 'npm_fixture_stop; rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

package=@r5n/ariadne
newest=900.0.1
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$repository/pkg/ariadne/package.blood")
manifest=$npm_home/.ari/user-install.json
settings=$npm_home/.claude/settings.json

fail() {
  echo "upgrade-test: $*" >&2
  [ ! -s "$scratch/screen" ] || cat "$scratch/screen" >&2
  exit 1
}
same() { [ "$2" = "$3" ] || fail "$1: expected [$3], got [$2]"; }
holds() {
  what=$1 file=$2
  shift 2
  jq -e "$@" "$file" > /dev/null || fail "$what: $(cat "$file")"
}
# The answer comes from a terminal, since ari asks before it writes into a home.
confirmed() {
  with_npm env TERM=xterm-256color sh "$repository/scripts/at-terminal.sh" "$scratch/screen" "Write these changes?" y "$@" ||
    fail "$* ended with $?"
  grep -qF "Write these changes?" "$scratch/screen" || fail "$* did not ask"
}
# The version that an ari reports to somebody who has no node on the PATH.
reported() { env -i HOME="$npm_home" PATH=/usr/bin:/bin "$1" --version; }

npm_fixture_pack ariadne "$@"
npm_fixture_start "$scratch/tarballs"
cd "$npm_home"
ari=$npm_prefix/bin/ari

with_npm npm install -g "$package@$version" > /dev/null
same "the installed version" "$(reported "$ari")" "Ariadne $version"
same "the other command" "$(reported "$npm_prefix/bin/ariadne")" "Ariadne $version"
same "the platform packages" "$(find "$npm_prefix" -type d -path '*/@r5n/ariadne-*' -prune -exec basename {} \;)" "ariadne-$platform"

confirmed "$ari" install --scope user --agent claude --hooks
holds "the installation for the user" "$manifest" --arg version "$version" '.agents == ["claude"] and .skills == [] and .ariVersion == $version'
jq '.ariVersion = "0.0.1"' "$manifest" > "$scratch/manifest"
cp "$scratch/manifest" "$manifest"

cat > "$scratch/newest" <<PROGRAM
#!/bin/sh
if [ "\$1" = --version ]; then echo "Ariadne $newest"; exit; fi
case \$HOME in '$scratch'/*) ;; *) echo "the home \$HOME lies outside the test" >&2; exit 99 ;; esac
printf '%s: %s\n' "\$PWD" "\$*" >> "\$HOME/installs.log"
exec '$scratch/binaries/ariadne-$platform' "\$@"
PROGRAM
chmod 755 "$scratch/newest"
npm_fixture_release ariadne "$newest" "$scratch/newest"

with_npm "$ari" update --dry-run --json > "$scratch/plan"
holds "the planned update" "$scratch/plan" --arg newest "$newest" --arg command "npm install -g $package@$newest" \
  '.method == "npm" and .latest == $newest and .command == $command'
same "the version after a dry run" "$(reported "$ari")" "Ariadne $version"

confirmed "$ari" update --apply
same "the version after the update" "$(reported "$ari")" "Ariadne $newest"
same "what the new ari was asked" "$(cat "$npm_home/installs.log")" "$npm_home: install --scope user"
holds "the renewed installation" "$manifest" --arg version "$version" '.agents == ["claude"] and .skills != [] and .ariVersion == $version'
holds "the hook of the session start" "$settings" '[.hooks.SessionStart[].hooks[].command] | any(contains("ari hook claude session-start"))'

mkdir "$npm_home/project" "$npm_home/moved"
echo '{ "name": "project", "private": true }' > "$npm_home/project/package.json"
(cd "$npm_home/project" && with_npm npm install "$package@$version" > /dev/null)
same "the local installation" "$(reported "$npm_home/project/node_modules/.bin/ari")" "Ariadne $version"
mv "$npm_home/project" "$npm_home/moved/project"
same "the local installation after it moved" "$(reported "$npm_home/moved/project/node_modules/.bin/ari")" "Ariadne $version"
mv "$npm_prefix" "$npm_home/moved/prefix"
same "the global installation after it moved" "$(reported "$npm_home/moved/prefix/bin/ari")" "Ariadne $newest"

echo "upgrade-test: ok, from $version to $newest"
