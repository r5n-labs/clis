# Sourced by the tests that install packed packages. The caller has set `repository`, and `scratch`, a new
# directory with a whole path that it removes when it ends.
#
#   npm_fixture_start <directory of tarballs>   serves the tarballs, until npm_fixture_stop
#   with_npm <command> [<argument>...]          runs a command that finds npm, node and this registry only
#   npm_fixture_pack <unit> [<binary>]          packs a CLI into $scratch/tarballs with its release binary for
#                                               this platform, or builds that, and sets `platform`
#   npm_fixture_release <unit> <version> [<program>]
#                                               adds those packages under another version, for this platform
#                                               only, and with another program if one is given
#
# npm keeps its cache, its configuration and its global packages in $npm_home, a home in $scratch.
. "$repository/scripts/stand-ins.sh"
npm_home="$scratch/home of npm"
npm_prefix=$npm_home/prefix
registry_process=

# The node of a version manager starts through a script that needs the home of its user, so the tests take
# the program behind it, and the npm beside that.
npm_fixture_programs() {
  node=$(node -p process.execPath) || { echo "error: node does not start" >&2; exit 1; }
  npm=$(dirname -- "$node")/npm
  [ -e "$npm" ] && [ -z "${GITHUB_ACTIONS:-}" ] || npm=$(command -v npm) || { echo "error: npm is not on PATH" >&2; exit 1; }
  npm=$("$node" -p 'fs.realpathSync(process.argv[1])' "$npm")
  mkdir -p "$npm_home/tools" "$npm_home/tmp"
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$node" > "$npm_home/tools/node"
  printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$node" "$npm" > "$npm_home/tools/npm"
  chmod 755 "$npm_home/tools/node" "$npm_home/tools/npm"
}

npm_fixture_start() {
  case "$scratch/" in
    //* | "$HOME/") echo "error: '$scratch' is no directory of a test" >&2; exit 1 ;;
  esac
  npm_fixture_programs
  "$node" "$repository/scripts/registry.js" "$1" "$scratch/registry" &
  registry_process=$!
  tries=0
  until [ -s "$scratch/registry" ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 200 ] || ! kill -0 "$registry_process" 2>/dev/null; then
      echo "error: the registry of the test did not start" >&2
      exit 1
    fi
    sleep 0.1
  done
  registry=$(cat "$scratch/registry")
}

npm_fixture_stop() {
  [ -n "$registry_process" ] || return 0
  kill "$registry_process" 2>/dev/null || :
  wait "$registry_process" 2>/dev/null || :
  registry_process=
}

with_npm() {
  env -i HOME="$npm_home" PATH="$npm_prefix/bin:$npm_home/tools:/usr/bin:/bin" TMPDIR="$npm_home/tmp" \
    npm_config_audit=false npm_config_cache="$npm_home/cache" npm_config_fund=false \
    npm_config_globalconfig="$npm_home/global npmrc" npm_config_prefix="$npm_prefix" \
    npm_config_registry="$registry" npm_config_update_notifier=false npm_config_userconfig="$npm_home/user npmrc" "$@"
}

# pack.sh reads the header of a binary to tell its platform. The packages of the other platforms are only
# there to be left out.
npm_fixture_pack() {
  case "$(uname -s) $(uname -m)" in
    "Darwin arm64") platform=darwin-arm64 ;;
    "Linux x86_64") platform=linux-x64 ;;
    "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
    *) echo "error: this test runs on macOS arm64, Linux x64 or Linux arm64" >&2; exit 1 ;;
  esac
  mkdir "$scratch/binaries" "$scratch/tarballs"
  printf '\317\372\355\376\014\000\000\001' > "$scratch/binaries/$1-darwin-arm64"
  write_fake_elf "$scratch/binaries/$1-linux-x64" x64 glibc
  write_fake_elf "$scratch/binaries/$1-linux-x64-static" x64 static
  write_fake_elf "$scratch/binaries/$1-linux-arm64" arm64 glibc
  write_fake_elf "$scratch/binaries/$1-linux-arm64-static" arm64 static
  if [ $# -gt 1 ]; then
    cp "$2" "$scratch/binaries/$1-$platform"
  else
    sh "$repository/scripts/build-release.sh" "$1" "$scratch/release/$1"
    cp "$scratch/release/$1" "$scratch/binaries/$1-$platform"
  fi
  chmod 755 "$scratch/binaries/$1-$platform"
  case $platform in
    linux-*)
      release_conf=$repository/pkg/$1/release.conf
      fixture_version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$repository/pkg/$1/package.blood")
      fixture_reports=$(sed -n 's/^reports=//p' "$release_conf")
      write_stand_in_c "$scratch/static-stand-in.c"
      if command -v musl-gcc >/dev/null 2>&1; then
        musl-gcc -static -DNAME="\"$1\"" -DREPORT="\"$fixture_reports $fixture_version\"" -o "$scratch/binaries/$1-$platform-static" "$scratch/static-stand-in.c"
      else
        cc -static -DNAME="\"$1\"" -DREPORT="\"$fixture_reports $fixture_version\"" -o "$scratch/binaries/$1-$platform-static" "$scratch/static-stand-in.c"
      fi
      chmod 755 "$scratch/binaries/$1-$platform-static"
      ;;
  esac
  sh "$repository/scripts/pack.sh" "$1" --binaries "$scratch/binaries" > "$scratch/pack.log" || { cat "$scratch/pack.log" >&2; exit 1; }
  cp "$repository/pkg/$1"/.build/npm/tarballs/*.tgz "$scratch/tarballs/"
}

npm_fixture_release() {
  for fixture_package in "$1" "$1-$platform"; do
    fixture_release="$scratch/release $2/$fixture_package"
    mkdir -p "$fixture_release"
    tar -xzf "$repository/pkg/$1/.build/npm/tarballs/r5n-$fixture_package-"[0-9]*.tgz -C "$fixture_release"
    jq --arg version "$2" --arg program "@r5n/$1-$platform" \
      '.version = $version | if .optionalDependencies then .optionalDependencies = { ($program): $version } else . end' \
      "$fixture_release/package/package.json" > "$fixture_release/package.json"
    mv "$fixture_release/package.json" "$fixture_release/package/package.json"
    if [ $# -gt 2 ] && [ "$fixture_package" != "$1" ]; then cp "$3" "$fixture_release/package/bin/$1"; fi
    tar -czf "$scratch/tarballs/$fixture_package-$2.tgz" -C "$fixture_release" package
  done
}
