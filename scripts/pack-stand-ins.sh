#!/bin/sh
# Packs every npm package of every Blood CLI with stand-in programs, so that a missing or an unexpected file
# shows without a build of the CLIs, and leaves the tarballs in a new directory.
#
#   sh scripts/pack-stand-ins.sh <directory>
#
# The stand-in of this platform prints the version of its CLI for --version, and otherwise its name and its
# arguments with exit code 7. Those of the other platforms are only the header that pack.sh looks at.
set -eu

if [ $# -ne 1 ]; then
  echo "usage: pack-stand-ins.sh <directory>" >&2
  exit 2
fi

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir "$1"
out=$(CDPATH= cd -- "$1" && pwd)

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") host=darwin-arm64 ;;
  "Linux x86_64") host=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") host=linux-arm64 ;;
  *) echo "error: pack-stand-ins.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2; exit 1 ;;
esac

scratch=$(mktemp -d "${TMPDIR:-/tmp}/stand-ins.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

cat > "$scratch/stand-in.c" <<'END'
#include <stdio.h>
#include <string.h>

int main(int count, char **words) {
  if (count == 2 && strcmp(words[1], "--version") == 0) return puts(REPORT) < 0;
  fputs(NAME, stdout);
  for (int index = 1; index < count; index++) printf("|%s", words[index]);
  putchar('\n');
  return 7;
}
END

units=0
for settings in "$repository"/pkg/*/release.conf; do
  [ -f "$settings" ] || continue
  unit=$(basename -- "$(dirname -- "$settings")")
  . "$settings"
  version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$repository/pkg/$unit/package.blood")
  binaries=$scratch/$unit
  mkdir "$binaries"
  printf '\317\372\355\376\014\000\000\001' > "$binaries/$bin-darwin-arm64"
  printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\076\000' > "$binaries/$bin-linux-x64"
  printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\267\000' > "$binaries/$bin-linux-arm64"
  rm "$binaries/$bin-$host"
  cc -DNAME="\"$bin\"" -DREPORT="\"$reports $version\"" -o "$binaries/$bin-$host" "$scratch/stand-in.c"
  echo "== $unit"
  sh "$repository/scripts/pack.sh" "$unit" --binaries "$binaries"
  cp "$repository/pkg/$unit/.build/npm/tarballs/"*.tgz "$out/"
  units=$((units + 1))
done

if [ "$units" -eq 0 ]; then
  echo "error: no package of $repository/pkg has a release.conf" >&2
  exit 1
fi
echo "pack-stand-ins: $units CLIs in $out"
