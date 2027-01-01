#!/bin/sh
set -eu

repository=anomalyco/blood
workspace=$(dirname -- "$0")/../workspace.blood
version=${BLOOD_VERSION:-$(sed -n 's/^ *toolchain: *"\(.*\)" *$/\1/p' "$workspace")}
root=$HOME/.blood

fail() {
  echo "error: $*" >&2
  exit 1
}

case "$version $(uname -s) $(uname -m)" in
  "0.0.29 Darwin arm64")
    platform=macos-arm64
    pinned=f9d08c66232ecf20ac9b57653e9556fd1f21e956e72cae2ba7cf829e303e7e86
    ;;
  "0.0.29 Linux x86_64")
    platform=linux-x86_64
    pinned=9b79537d6096747979ea1d63d92a14aacd4a041ab8e1b4c6e8e74329ab421083
    ;;
  "0.0.29 Linux aarch64")
    platform=linux-arm64
    pinned=7d89c373b932ae318c022644e7101fa9a2cd792ff293e76012c19abcc5b51025
    ;;
  *)
    fail "no pinned Blood archive for $version on $(uname -s) $(uname -m); add its SHA-256 to scripts/install-blood.sh"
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
