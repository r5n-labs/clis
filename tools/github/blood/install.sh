#!/bin/sh
set -eu

repository=anomalyco/blood
version=${BLOOD_VERSION:?set BLOOD_VERSION to the toolchain in workspace.blood}
root=$HOME/.blood

fail() {
  echo "error: $*" >&2
  exit 1
}

case "$version $(uname -s) $(uname -m)" in
  "0.0.23 Darwin arm64")
    platform=macos-arm64
    pinned=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355
    ;;
  "0.0.23 Linux x86_64")
    platform=linux-x86_64
    pinned=22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a
    ;;
  "0.0.23 Linux aarch64")
    platform=linux-arm64
    pinned=d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e
    ;;
  "0.0.20 Darwin arm64")
    platform=macos-arm64
    pinned=37dc883a2d77a5331526331da3afc10ed796ebaae739c5d676e05614f3cd4d92
    ;;
  "0.0.20 Linux x86_64")
    platform=linux-x86_64
    pinned=84c56ebaf9043debfb346ecb1e1463bfe58f95ad533884f2b26b890d7d7d91c7
    ;;
  "0.0.20 Linux aarch64")
    platform=linux-arm64
    pinned=0a743a752bc9577bb88f3b4a73ca159025f5397d893754c868adaec1799b280c
    ;;
  *)
    fail "no pinned Blood archive for $version on $(uname -s) $(uname -m); add its SHA-256 to tools/github/blood/install.sh"
    ;;
esac

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{ print $1 }'
  else
    shasum -a 256 "$1" | awk '{ print $1 }'
  fi
}

archive=blood-$version-$platform.tar.gz
toolchain=$root/toolchains/v$version
recorded=$(cat "$toolchain/.archive-sha256" 2>/dev/null || true)

if [ "$recorded" = "$pinned" ] && [ -x "$toolchain/blood" ]; then
  echo "Blood $version is already installed at $toolchain"
else
  scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/blood-download.XXXXXX")
  trap 'rm -rf "$scratch"' EXIT
  url=https://github.com/$repository/releases/download/v$version/$archive
  echo "Downloading $url"
  curl -q --proto '=https' --tlsv1.2 -fsSL --connect-timeout 30 --max-time 600 --retry 3 --retry-delay 2 \
    -o "$scratch/$archive" -- "$url" || fail "could not download $archive from $repository"
  actual=$(sha256 "$scratch/$archive")
  [ "$actual" = "$pinned" ] || fail "SHA-256 mismatch for $archive: expected $pinned, got $actual"

  mkdir -p "$root/toolchains"
  stage=$(mktemp -d "$root/toolchains/.stage-$version.XXXXXX")
  tar -xzf "$scratch/$archive" -C "$stage"
  [ -f "$stage/blood" ] && [ -f "$stage/std-store/sysroot.k2" ] || fail "$archive did not unpack a Blood toolchain"
  printf '%s\n' "$pinned" > "$stage/.archive-sha256"
  rm -rf "$toolchain"
  mv "$stage" "$toolchain"
  echo "Installed Blood $version to $toolchain"
fi

mkdir -p "$root/bin"
ln -sfn "toolchains/v$version" "$root/default"
ln -sfn ../default/blood "$root/bin/blood"
found=$("$root/bin/blood" --version | awk '{ print $2 }')
[ "$found" = "$version" ] || fail "$root/bin/blood reports version $found, expected $version"
[ -z "${GITHUB_PATH:-}" ] || echo "$root/bin" >> "$GITHUB_PATH"
