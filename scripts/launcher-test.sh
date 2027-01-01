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
supported="$title runs on macOS arm64, Linux x64 (glibc) and Linux arm64 (glibc)"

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
trap 'rm -rf "$scratch"' EXIT INT TERM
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
  cp "$launcher" "$1/bin/$bin"
  chmod 755 "$1/bin/$bin"
}

platform_package() {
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

for pair in "Darwin arm64 darwin-arm64 /" "Linux x86_64 linux-x64 /lib64/ld-linux-x86-64.so.2" \
  "Linux aarch64 linux-arm64 /lib/ld-linux-aarch64.so.1" "Linux arm64 linux-arm64 /lib/ld-linux-aarch64.so.1"; do
  set -- $pair
  shims=$(fake_uname "$1" "$2")
  if [ -e "$4" ]; then
    message="$bin: the package @r5n/$bin-$3 for $1 $2 is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional"
  else
    message="$bin: unsupported platform $1 $2 without the glibc loader $4; $supported"
  fi
  expect_failure "$1 $2 maps to $3" "$message" env PATH="$shims:$PATH" "$scratch/npm-bare/bin/$bin"
done

shims=$(fake_uname Darwin x86_64 1)
expect_failure "a shell translated by Rosetta maps to darwin-arm64" \
  "$bin: the package @r5n/$bin-darwin-arm64 for Darwin x86_64 is not installed; reinstall @r5n/$bin without --no-optional or --omit=optional" \
  env PATH="$shims:$PATH" "$scratch/npm-bare/bin/$bin"

bun_global "$scratch/bun-bare" without "$platform"
chmod 755 "$scratch/bun-bare/install/global/node_modules/@r5n/$bin/bin/$bin"
platform_package "$scratch/bun-bare/install/global/node_modules/@r5n/$bin-$platform"
chmod 644 "$scratch/bun-bare/install/global/node_modules/@r5n/$bin-$platform/bin/$bin"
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
