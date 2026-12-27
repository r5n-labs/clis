#!/bin/sh
# Updates a global install of the TypeScript Ariadne to the packed npm packages with Bun and with npm,
# lets a native ari update itself through both and renew the installation for a user, for which a
# terminal answers its question, and moves the installations to another directory.
#
#   sh ariadne/scripts/upgrade-test.sh [<release binary of this platform> [<npm tarball of the TypeScript Ariadne>]]
#
# Without a binary the script builds one. Without a tarball a stand-in takes the place of the TypeScript
# Ariadne; with one, that Ariadne also updates itself to the packed one, which needs the higher version.
# The registry is a server on this machine, every home lies in the temporary directory, and the
# script needs Bun, npm, node and curl.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
# The helper of the tests writes below a home only where a path has this mark.
scratch=$(mktemp -d "${TMPDIR:-/tmp}/.blood-tmp-ariadne upgrade.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *) echo "error: upgrade-test.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2; exit 1 ;;
esac

# pack.sh reads the header of a binary to tell its platform. The packages of the other platforms are
# only there to be left out.
binaries=$scratch/binaries
mkdir "$binaries"
printf '\317\372\355\376\014\000\000\001' > "$binaries/ariadne-darwin-arm64"
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\076\000' > "$binaries/ariadne-linux-x64"
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\267\000' > "$binaries/ariadne-linux-arm64"
if [ $# -gt 0 ]; then
  cp "$1" "$binaries/ariadne-$platform"
else
  sh "$here/scripts/build-release.sh" "$scratch/release/ariadne"
  cp "$scratch/release/ariadne" "$binaries/ariadne-$platform"
fi
chmod 755 "$binaries/ariadne-$platform"
sh "$here/scripts/pack.sh" --binaries "$binaries" > "$scratch/pack.log" || { cat "$scratch/pack.log" >&2; exit 1; }
mkdir "$scratch/tarballs"
cp "$here"/.build/npm/tarballs/*.tgz "$scratch/tarballs/"

(cd "$here" && "$blood" build ariadne.helper.main -o .build/helper)
bun "$here/scripts/upgrade-test.ts" "$scratch" "$platform" "$here/.build/helper" ${2:+"$2"}
