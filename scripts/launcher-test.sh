#!/bin/sh
set -eu

if [ $# -ne 1 ]; then
  echo "usage: launcher-test.sh <unit>" >&2
  exit 2
fi

unit=$1
repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
here=$(CDPATH= cd -- "$repository/pkg/$unit" && pwd)
if [ -f "$here/scripts/launcher-test.sh" ]; then exec sh "$here/scripts/launcher-test.sh"; fi
. "$here/release.conf"
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
launcher=$here/npm/$bin/bin/$bin
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$here/package.blood")
supported="$title runs on macOS arm64, Linux x64 and Linux arm64"

cd "$here"
mkdir -p .build
"$blood" build -o ".build/$bin"
binary=$here/.build/$bin

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *)
    echo "error: launcher-test.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2
    exit 1
    ;;
esac

scratch=$(mktemp -d "${TMPDIR:-/tmp}/$bin launcher.XXXXXX")
systems=$(mktemp -d "${TMPDIR:-/tmp}/$bin-systems.XXXXXX")
trap 'rm -rf "$scratch" "$systems"' EXIT INT TERM
mkdir "$scratch/home"
export HOME="$scratch/home"

stub=$scratch/stub
cat > "$stub" <<'STUB'
#!/bin/sh
action=$1
shift
case $action in
  arguments) printf '%s|' "$@" ;;
  environment) env ;;
  exit) exit "$1" ;;
  process) echo $$ > "$1" ;;
  which) echo "$0" ;;
esac
STUB
chmod 755 "$stub"

failures=0
fail() {
  echo "FAIL: $*" >&2
  failures=$((failures + 1))
}

expect_eq() {
  if [ "$2" != "$3" ]; then
    fail "$1: expected [$3], got [$2]"
  fi
}

package() {
  mkdir -p "$1/bin"
  cp "$here/npm/$bin/package.json" "$1/package.json"
  cp "${2:-$launcher}" "$1/bin/$bin"
  chmod 755 "$1/bin/$bin"
}

platform_package() {
  mkdir -p "$1/bin"
  cp "${2:-$stub}" "$1/bin/$bin"
  cp "${3:-${2:-$stub}}" "$1/bin/$bin-static"
  chmod 755 "$1/bin/$bin" "$1/bin/$bin-static"
}

platform_package_old() {
  mkdir -p "$1/bin"
  cp "${2:-$stub}" "$1/bin/$bin"
  chmod 755 "$1/bin/$bin"
}

npm_global() {
  root=$1/lib/node_modules/@r5n/$bin
  package "$root"
  [ "$2" = "with" ] && platform_package "$root/node_modules/@r5n/$bin-$3"
  mkdir -p "$1/bin" "$1/links"
  ln -s ../lib/node_modules/@r5n/$bin/bin/$bin "$1/bin/$bin"
  ln -s "$1/bin/$bin" "$1/links/$bin"
}

bun_global() {
  scope=$1/install/global/node_modules/@r5n
  package "$scope/$bin"
  [ "$2" = "with" ] && platform_package "$scope/$bin-$3"
  mkdir -p "$1/bin"
  ln -s ../install/global/node_modules/@r5n/$bin/bin/$bin "$1/bin/$bin"
}

pnpm_like() {
  store=$1/node_modules/.pnpm/@r5n+$bin@$version/node_modules/@r5n
  package "$store/$bin"
  platform_package "$store/$bin-$platform"
  mkdir -p "$1/node_modules/@r5n"
  ln -s "../.pnpm/@r5n+$bin@$version/node_modules/@r5n/$bin" "$1/node_modules/@r5n/$bin"
}

hoisted() {
  package "$1/packages/web/node_modules/@r5n/$bin"
  platform_package "$1/node_modules/@r5n/$bin-$platform"
  mkdir -p "$1/packages/web/node_modules/.bin"
  ln -s ../@r5n/$bin/bin/$bin "$1/packages/web/node_modules/.bin/$bin"
}

npm_local() {
  scope=$1/node_modules/@r5n
  package "$scope/$bin"
  platform_package "$scope/$bin-$platform"
  mkdir -p "$1/node_modules/.bin"
  ln -s ../@r5n/$bin/bin/$bin "$1/node_modules/.bin/$bin"
}

check_runs() {
  label=$1
  shift
  out=$("$@" arguments "a b" -- --json "" "-h") || fail "$label: exited $?"
  expect_eq "$label arguments" "$out" "a b|--|--json||-h|"

  status=0
  "$@" exit 7 || status=$?
  expect_eq "$label exit code" "$status" 7

  rm -f "$scratch/pid"
  "$@" process "$scratch/pid" &
  started=$!
  wait "$started" || fail "$label: background run exited $?"
  expect_eq "$label process" "$(cat "$scratch/pid" 2>/dev/null || echo none)" "$started"
}

package "$scratch/real/node_modules/@r5n/$bin"
platform_package "$scratch/real/node_modules/@r5n/$bin-$platform" "$binary"
out=$("$scratch/real/node_modules/@r5n/$bin/bin/$bin" --version) || fail "the built binary exited $?"
expect_eq "the built binary" "$out" "$reports $version"

npm_global "$scratch/npm" with "$platform"
check_runs "npm layout through a relative link" "$scratch/npm/bin/$bin"
check_runs "npm layout through a chain of links" "$scratch/npm/links/$bin"
check_runs "npm layout called directly" "$scratch/npm/lib/node_modules/@r5n/$bin/bin/$bin"

bun_global "$scratch/bun" with "$platform"
check_runs "bun layout through a link" "$scratch/bun/bin/$bin"

pnpm_like "$scratch/pnpm"
check_runs "linked package directory run by sh" sh "$scratch/pnpm/node_modules/@r5n/$bin/bin/$bin"

hoisted "$scratch/workspace"
check_runs "platform package hoisted to the workspace root" "$scratch/workspace/packages/web/node_modules/.bin/$bin"

npm_local "$scratch/pinned"
platform_package "$scratch/pinned/node_modules/@r5n/$bin/node_modules/@r5n/$bin-$platform"
printf '#!/bin/sh\necho "the other version"\n' > "$scratch/other"
platform_package "$scratch/pinned/node_modules/@r5n/$bin-$platform" "$scratch/other"
check_runs "another version of the platform package beside the launcher" "$scratch/pinned/node_modules/.bin/$bin"

shell_vars='^(PWD|OLDPWD|SHLVL|_)='
environment_of() {
  env -i HOME="$HOME" PATH="$PATH" self=1 target=2 root=3 os=4 machine=5 platform=6 binary=7 loader=8 directory=9 SHLVL=3 \
    "$1" environment | grep -Ev "$shell_vars" | sort
}
direct=$(environment_of "$stub")
expect_eq "home of the programs" "$(printf '%s\n' "$direct" | grep '^HOME=')" "HOME=$scratch/home"
for link in "$scratch/npm/bin/$bin" "$scratch/bun/bin/$bin"; do
  expect_eq "environment through $link" "$(environment_of "$link")" "$direct"
done
expect_eq "variables named like the launcher's" "$(printf '%s\n' "$direct" | grep -Ec '^(self=1|target=2|root=3|os=4|machine=5|platform=6|binary=7|loader=8|directory=9)$')" 9

out=$(cd "$scratch/bun/install/global/node_modules/@r5n/$bin/bin" && sh "$bin" arguments ok) || fail "bare script name exited $?"
expect_eq "bare script name" "$out" "ok|"

# Each program that the launcher starts costs about as much time as the CLI itself.
mkdir "$scratch/tools"
for tool in readlink uname dirname sysctl; do
  printf '#!/bin/sh\necho %s >> "%s"\nexit 1\n' "$tool" "$scratch/started" > "$scratch/tools/$tool"
  chmod 755 "$scratch/tools/$tool"
done
npm_local "$scratch/local"
for run in "$scratch/npm/bin/$bin" "$scratch/bun/bin/$bin" "$scratch/local/node_modules/.bin/$bin"; do
  : > "$scratch/started"
  out=$(PATH="$scratch/tools:$PATH" "$run" arguments ok) || fail "$run without other programs: exited $?"
  expect_eq "$run without other programs" "$out" "ok|"
  expect_eq "programs started by $run" "$(tr '\n' ' ' < "$scratch/started")" ""
done

fake_uname() {
  mkdir -p "$scratch/uname-$1-$2"
  printf '#!/bin/sh\necho %s\n' "${3:-0}" > "$scratch/uname-$1-$2/sysctl"
  chmod 755 "$scratch/uname-$1-$2/sysctl"
  printf '#!/bin/sh\ncase "$1" in\n  -s) echo %s ;;\n  -m) echo %s ;;\n  *) exit 1 ;;\nesac\n' "$1" "$2" > "$scratch/uname-$1-$2/uname"
  chmod 755 "$scratch/uname-$1-$2/uname"
  echo "$scratch/uname-$1-$2"
}

expect_failure() {
  label=$1
  message=$2
  shift 2
  status=0
  err=$("$@" --version 2>&1 >/dev/null) || status=$?
  expect_eq "$label exit code" "$status" 1
  expect_eq "$label message" "$err" "$message"
}

npm_global "$scratch/npm-bare" without "$platform"
for pair in "FreeBSD amd64" "Darwin x86_64" "Linux armv7l" "MINGW64_NT-10.0-26100 x86_64"; do
  set -- $pair
  shims=$(fake_uname "$1" "$2")
  expect_failure "unsupported $1 $2" \
    "$bin: unsupported platform $1 $2; $supported" \
    env PATH="$shims:$PATH" "$scratch/npm-bare/bin/$bin"
done

expect_failure "missing platform package" \
  "$bin: the package @r5n/$bin-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
  "$scratch/npm-bare/bin/$bin"

for pair in "Darwin arm64 darwin-arm64" "Linux x86_64 linux-x64" "Linux aarch64 linux-arm64" "Linux arm64 linux-arm64"; do
  set -- $pair
  shims=$(fake_uname "$1" "$2")
  expect_failure "$1 $2 maps to $3" \
    "$bin: the package @r5n/$bin-$3 for $1 $2 is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
    env PATH="$shims:$PATH" "$scratch/npm-bare/bin/$bin"
done

shims=$(fake_uname Darwin x86_64 1)
expect_failure "a shell translated by Rosetta maps to darwin-arm64" \
  "$bin: the package @r5n/$bin-darwin-arm64 for Darwin x86_64 is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
  env PATH="$shims:$PATH" "$scratch/npm-bare/bin/$bin"

# A launcher that sees only these markers of a system.
X64=/lib64/ld-linux-x86-64.so.2
ARM64=/lib/ld-linux-aarch64.so.1
MUSL_X64=/lib/ld-musl-x86_64.so.1
MUSL_ARM64=/lib/ld-musl-aarch64.so.1
MAC=/System/Library/CoreServices
system() {
  root=$systems/$1
  shift
  mkdir -p "$root"
  for marker in "$@"; do mkdir -p "$root$marker"; done
  sed -e "s|/lib64/ld-linux|$root&|g" -e "s|/lib/ld-linux|$root&|g" \
    -e "s|/lib/ld-musl|$root&|g" -e "s|/System/Library/CoreServices|$root&|g" "$launcher" > "$root/launcher"
  chmod 755 "$root/launcher"
}
# link_musl <name> <marker>: the loader of musl as a link, as the musl package of Debian has it.
link_musl() {
  rmdir "$systems/$1$2"
  mkdir "$systems/$1/musl"
  ln -s "$systems/$1/musl" "$systems/$1$2"
}
system mac $MAC
system glibc-x64 $X64
system glibc-arm64 $ARM64
system musl-x64 $MUSL_X64
system musl-arm64 $MUSL_ARM64
system both-x64 $X64 $MUSL_X64
system both-arm64 $ARM64 $MUSL_ARM64
system linked-x64 $X64 $MUSL_X64
link_musl linked-x64 $MUSL_X64
system linked-arm64 $ARM64 $MUSL_ARM64
link_musl linked-arm64 $MUSL_ARM64
system linked-only $MUSL_X64
link_musl linked-only $MUSL_X64
system neither
system multiarch $X64 $ARM64

expect_program() {
  label=$1 system_name=$2 kernel=$3 machine=$4 wanted=$5 translated=${6:-0}
  root=$scratch/every-$system_name
  if [ ! -d "$root" ]; then
    package "$root/lib/node_modules/@r5n/$bin" "$systems/$system_name/launcher"
    mkdir -p "$root/bin"
    ln -s ../lib/node_modules/@r5n/$bin/bin/$bin "$root/bin/$bin"
    for each in darwin-arm64 linux-x64 linux-arm64; do
      platform_package "$root/lib/node_modules/@r5n/$bin/node_modules/@r5n/$bin-$each"
    done
  fi
  out=$(PATH="$(fake_uname "$kernel" "$machine" "$translated"):$PATH" "$root/bin/$bin" which) || fail "$label: exited $?"
  case $out in
    */@r5n/$bin-$wanted) ;;
    *) fail "$label: expected $wanted, got [$out]" ;;
  esac
}
expect_program "macOS on arm64" mac Darwin arm64 darwin-arm64/bin/$bin
expect_program "a shell translated by Rosetta" mac Darwin x86_64 darwin-arm64/bin/$bin 1
expect_program "Linux on x64 with glibc" glibc-x64 Linux x86_64 linux-x64/bin/$bin
expect_program "Linux on arm64 with glibc" glibc-arm64 Linux aarch64 linux-arm64/bin/$bin
expect_program "Linux on x64 with musl" musl-x64 Linux x86_64 linux-x64/bin/$bin-static
expect_program "Linux on arm64 with musl" musl-arm64 Linux aarch64 linux-arm64/bin/$bin-static
expect_program "Linux on x64 with both loaders" both-x64 Linux x86_64 linux-x64/bin/$bin-static
expect_program "Linux on arm64 with both loaders" both-arm64 Linux aarch64 linux-arm64/bin/$bin-static
expect_program "Debian on x64 with the musl package" linked-x64 Linux x86_64 linux-x64/bin/$bin
expect_program "Debian on arm64 with the musl package" linked-arm64 Linux aarch64 linux-arm64/bin/$bin
expect_program "Linux on x64 with a linked musl loader alone" linked-only Linux x86_64 linux-x64/bin/$bin-static
expect_program "Linux on x64 with neither loader" neither Linux x86_64 linux-x64/bin/$bin-static
expect_program "Linux on arm64 with neither loader" neither Linux aarch64 linux-arm64/bin/$bin-static
expect_program "Linux on x64 with a loader for arm64" multiarch Linux x86_64 linux-x64/bin/$bin
expect_program "Linux on arm64 with a loader for x64" multiarch Linux aarch64 linux-arm64/bin/$bin
expect_program "Linux arm64 by its other name" glibc-arm64 Linux arm64 linux-arm64/bin/$bin

expect_missing_static() {
  label=$1 system_name=$2 kernel=$3 machine=$4 wanted_platform=$5
  root=$scratch/old-$system_name-$kernel-$machine
  if [ ! -d "$root" ]; then
    package "$root/lib/node_modules/@r5n/$bin" "$systems/$system_name/launcher"
    mkdir -p "$root/bin"
    ln -s ../lib/node_modules/@r5n/$bin/bin/$bin "$root/bin/$bin"
    platform_package_old "$root/lib/node_modules/@r5n/$bin/node_modules/@r5n/$bin-$wanted_platform"
  fi
  status=0
  err=$(PATH="$(fake_uname "$kernel" "$machine"):$PATH" "$root/bin/$bin" --version 2>&1 >/dev/null) || status=$?
  expect_eq "$label exit code" "$status" 1
  expect_eq "$label message" "$err" "$bin: the package @r5n/$bin-$wanted_platform for $kernel $machine is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional"
}
expect_missing_static "an older package on musl x64" musl-x64 Linux x86_64 linux-x64
expect_missing_static "an older package on both loaders" both-x64 Linux x86_64 linux-x64
expect_missing_static "an older package with neither loader" neither Linux x86_64 linux-x64
expect_missing_static "an older package on musl arm64" musl-arm64 Linux aarch64 linux-arm64

old_root=$scratch/old-glibc
package "$old_root/lib/node_modules/@r5n/$bin" "$systems/glibc-x64/launcher"
mkdir -p "$old_root/bin"
ln -s ../lib/node_modules/@r5n/$bin/bin/$bin "$old_root/bin/$bin"
platform_package_old "$old_root/lib/node_modules/@r5n/$bin/node_modules/@r5n/$bin-linux-x64"
out=$(PATH="$(fake_uname Linux x86_64):$PATH" "$old_root/bin/$bin" which) || fail "an older package on glibc: exited $?"
case $out in
  */@r5n/$bin-linux-x64/bin/$bin) ;;
  *) fail "an older package on glibc: expected the glibc program, got [$out]" ;;
esac

bun_global "$scratch/bun-bare" without "$platform"
chmod 755 "$scratch/bun-bare/install/global/node_modules/@r5n/$bin/bin/$bin"
platform_package "$scratch/bun-bare/install/global/node_modules/@r5n/$bin-$platform"
chmod 644 "$scratch/bun-bare/install/global/node_modules/@r5n/$bin-$platform/bin/$bin" \
  "$scratch/bun-bare/install/global/node_modules/@r5n/$bin-$platform/bin/$bin-static"
expect_failure "platform binary without the executable bit" \
  "$bin: the package @r5n/$bin-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
  "$scratch/bun-bare/bin/$bin"

# Some shells run an empty file as a script that succeeds.
bun_global "$scratch/bun-empty" without "$platform"
: > "$scratch/empty"
platform_package "$scratch/bun-empty/install/global/node_modules/@r5n/$bin-$platform" "$scratch/empty"
expect_failure "empty platform binary" \
  "$bin: the package @r5n/$bin-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
  "$scratch/bun-empty/bin/$bin"

npm_global "$scratch/npm-empty" with "$platform"
: > "$scratch/npm-empty/lib/node_modules/@r5n/$bin/node_modules/@r5n/$bin-$platform/bin/$bin"
platform_package "$scratch/npm-empty/lib/node_modules/@r5n/$bin-$platform"
check_runs "a whole platform package above an empty one" "$scratch/npm-empty/bin/$bin"

if [ "$failures" -ne 0 ]; then
  echo "launcher-test: $failures failed" >&2
  exit 1
fi
echo "launcher-test: ok"
