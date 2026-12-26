#!/bin/sh
# Updates a stand-in for Hydra 2 to the packed npm packages with Bun and with npm, and runs the
# supervisor as the service that Hydra 2 installed and as the one that this Hydra installs.
#
#   sh hydra/scripts/upgrade-test.sh [<release binary of this platform>]
#
# Without a binary the script builds one. It needs Bun, npm and node.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/hydra upgrade.XXXXXX")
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
printf '\317\372\355\376\014\000\000\001' > "$binaries/hydra-darwin-arm64"
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\076\000' > "$binaries/hydra-linux-x64"
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\267\000' > "$binaries/hydra-linux-arm64"
if [ $# -gt 0 ]; then
  cp "$1" "$binaries/hydra-$platform"
else
  sh "$here/scripts/build-release.sh" "$scratch/release/hydra"
  cp "$scratch/release/hydra" "$binaries/hydra-$platform"
fi
sh "$here/scripts/pack.sh" --binaries "$binaries" > "$scratch/pack.log" || { cat "$scratch/pack.log" >&2; exit 1; }
mkdir "$scratch/tarballs"
cp "$here"/.build/npm/tarballs/*.tgz "$scratch/tarballs/"

bun "$here/scripts/upgrade-test.ts" "$scratch" "hydra-$platform"
