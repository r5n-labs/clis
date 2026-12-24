#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
launcher=$here/npm/atlas/bin/atlas
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$here/package.blood")
supported="Atlas runs on macOS arm64, Linux x64 (glibc) and Linux arm64 (glibc)"

cd "$here"
mkdir -p .build
"$blood" build -o .build/atlas
binary=$here/.build/atlas

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *)
    echo "error: launcher-test.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2
    exit 1
    ;;
esac

scratch=$(mktemp -d "${TMPDIR:-/tmp}/atlas launcher.XXXXXX")
trap 'rm -rf "$scratch"' EXIT INT TERM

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
  cp "$here/npm/atlas/package.json" "$1/package.json"
  cp "$launcher" "$1/bin/atlas"
  chmod 755 "$1/bin/atlas"
}

platform_package() {
  mkdir -p "$1/bin"
  cp "$binary" "$1/bin/atlas"
  chmod 755 "$1/bin/atlas"
}

npm_global() {
  root=$1/lib/node_modules/@r5n/atlas
  package "$root"
  [ "$2" = "with" ] && platform_package "$root/node_modules/@r5n/atlas-$3"
  mkdir -p "$1/bin" "$1/links"
  ln -s ../lib/node_modules/@r5n/atlas/bin/atlas "$1/bin/atlas"
  ln -s "$1/bin/atlas" "$1/links/atlas"
}

bun_global() {
  scope=$1/install/global/node_modules/@r5n
  package "$scope/atlas"
  [ "$2" = "with" ] && platform_package "$scope/atlas-$3"
  mkdir -p "$1/bin"
  ln -s ../install/global/node_modules/@r5n/atlas/bin/atlas "$1/bin/atlas"
}

pnpm_like() {
  store=$1/node_modules/.pnpm/@r5n+atlas@$version/node_modules/@r5n
  package "$store/atlas"
  platform_package "$store/atlas-$platform"
  mkdir -p "$1/node_modules/@r5n"
  ln -s "../.pnpm/@r5n+atlas@$version/node_modules/@r5n/atlas" "$1/node_modules/@r5n/atlas"
}

hoisted() {
  package "$1/packages/web/node_modules/@r5n/atlas"
  platform_package "$1/node_modules/@r5n/atlas-$platform"
  mkdir -p "$1/packages/web/node_modules/.bin"
  ln -s ../@r5n/atlas/bin/atlas "$1/packages/web/node_modules/.bin/atlas"
}

check_runs() {
  label=$1
  shift
  out=$("$@" --version) || fail "$label: --version exited $?"
  expect_eq "$label --version" "$out" "atlas $version"

  out=$("$@" run -- sh -c 'printf "%s|" "$@"' x "a b" -- --json "" "-h") || fail "$label: run exited $?"
  expect_eq "$label arguments" "$out" "a b|--|--json||-h|"

  status=0
  "$@" run -- sh -c 'exit 7' || status=$?
  expect_eq "$label command exit code" "$status" 7

  status=0
  "$@" run --watch -- true 2>/dev/null || status=$?
  expect_eq "$label usage error exit code" "$status" 2

  rm -f "$scratch/ppid"
  "$@" run -- sh -c 'echo $PPID > "$0.tmp" && mv "$0.tmp" "$0"' "$scratch/ppid" &
  started=$!
  wait "$started" || fail "$label: background run exited $?"
  expect_eq "$label parent of the command" "$(cat "$scratch/ppid" 2>/dev/null || echo none)" "$started"
}

npm_global "$scratch/npm" with "$platform"
check_runs "npm layout through a relative link" "$scratch/npm/bin/atlas"
check_runs "npm layout through a chain of links" "$scratch/npm/links/atlas"
check_runs "npm layout called directly" "$scratch/npm/lib/node_modules/@r5n/atlas/bin/atlas"

bun_global "$scratch/bun" with "$platform"
check_runs "bun layout through a link" "$scratch/bun/bin/atlas"

pnpm_like "$scratch/pnpm"
check_runs "linked package directory run by sh" sh "$scratch/pnpm/node_modules/@r5n/atlas/bin/atlas"

hoisted "$scratch/workspace"
check_runs "platform package hoisted to the workspace root" "$scratch/workspace/packages/web/node_modules/.bin/atlas"

shell_vars='^(PWD|OLDPWD|SHLVL|_)='
environment_of() {
  env -i HOME="$HOME" PATH="$PATH" self=1 target=2 root=3 os=4 machine=5 platform=6 binary=7 loader=8 directory=9 SHLVL=3 \
    "$1" run -- /usr/bin/env | grep -Ev "$shell_vars" | sort
}
direct=$(environment_of "$binary")
for link in "$scratch/npm/bin/atlas" "$scratch/bun/bin/atlas"; do
  expect_eq "environment through $link" "$(environment_of "$link")" "$direct"
done
expect_eq "variables named like the launcher's" "$(printf '%s\n' "$direct" | grep -Ec '^(self=1|target=2|root=3|os=4|machine=5|platform=6|binary=7|loader=8|directory=9)$')" 9

out=$(cd "$scratch/bun/install/global/node_modules/@r5n/atlas/bin" && sh atlas --version) || fail "bare script name exited $?"
expect_eq "bare script name" "$out" "atlas $version"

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

for pair in "FreeBSD amd64" "Darwin x86_64" "Linux armv7l" "MINGW64_NT-10.0-26100 x86_64"; do
  set -- $pair
  shims=$(fake_uname "$1" "$2")
  expect_failure "unsupported $1 $2" \
    "atlas: unsupported platform $1 $2; $supported" \
    env PATH="$shims:$PATH" "$scratch/npm/bin/atlas"
done

npm_global "$scratch/npm-bare" without "$platform"
expect_failure "missing platform package" \
  "atlas: the package @r5n/atlas-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/atlas without --no-optional or --omit=optional" \
  "$scratch/npm-bare/bin/atlas"

for pair in "Darwin arm64 darwin-arm64 /" "Linux x86_64 linux-x64 /lib64/ld-linux-x86-64.so.2" \
  "Linux aarch64 linux-arm64 /lib/ld-linux-aarch64.so.1" "Linux arm64 linux-arm64 /lib/ld-linux-aarch64.so.1"; do
  set -- $pair
  shims=$(fake_uname "$1" "$2")
  if [ -e "$4" ]; then
    message="atlas: the package @r5n/atlas-$3 for $1 $2 is not installed; reinstall @r5n/atlas without --no-optional or --omit=optional"
  else
    message="atlas: unsupported platform $1 $2 without the glibc loader $4; $supported"
  fi
  expect_failure "$1 $2 maps to $3" "$message" env PATH="$shims:$PATH" "$scratch/npm-bare/bin/atlas"
done

shims=$(fake_uname Darwin x86_64 1)
expect_failure "a shell translated by Rosetta maps to darwin-arm64" \
  "atlas: the package @r5n/atlas-darwin-arm64 for Darwin x86_64 is not installed; reinstall @r5n/atlas without --no-optional or --omit=optional" \
  env PATH="$shims:$PATH" "$scratch/npm-bare/bin/atlas"

bun_global "$scratch/bun-bare" without "$platform"
chmod 755 "$scratch/bun-bare/install/global/node_modules/@r5n/atlas/bin/atlas"
platform_package "$scratch/bun-bare/install/global/node_modules/@r5n/atlas-$platform"
chmod 644 "$scratch/bun-bare/install/global/node_modules/@r5n/atlas-$platform/bin/atlas"
expect_failure "platform binary without the executable bit" \
  "atlas: the package @r5n/atlas-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/atlas without --no-optional or --omit=optional" \
  "$scratch/bun-bare/bin/atlas"

if [ "$failures" -ne 0 ]; then
  echo "launcher-test: $failures failed" >&2
  exit 1
fi
echo "launcher-test: ok"
