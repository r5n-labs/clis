#!/bin/sh
# Tests npm/ariadne/bin/ariadne, the launcher behind the commands `ari` and `ariadne`, with a stand-in
# for the native program in the layouts of the package managers.
#
#   sh pkg/ariadne/scripts/launcher-test.sh [<binary of this platform>]
#
# Without a binary the script builds one. It starts nothing outside its temporary directory.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
launcher=$here/npm/ariadne/bin/ariadne
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$here/package.blood")
supported="Ariadne runs on macOS arm64, Linux x64 and Linux arm64, and the last version for other systems is installed with 'npm install -g @r5n/ariadne@0.18'"

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *)
    echo "error: launcher-test.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2
    exit 1
    ;;
esac

if [ $# -gt 0 ]; then
  binary=$1
else
  (cd "$here" && mkdir -p .build && "${BLOOD:-"$HOME/.blood/bin/blood"}" build -o .build/ari)
  binary=$here/.build/ari
fi

scratch=$(mktemp -d "${TMPDIR:-/tmp}/ariadne launcher.XXXXXX")
systems=$(mktemp -d "${TMPDIR:-/tmp}/ariadne-systems.XXXXXX")
trap 'rm -rf "$scratch" "$systems"' EXIT
trap 'exit 1' HUP INT TERM
mkdir "$scratch/home"
export HOME="$scratch/home"

failures=0
fail() {
  echo "FAIL: $*" >&2
  failures=$((failures + 1))
}

expect_eq() {
  if [ "$2" != "$3" ]; then fail "$1: expected [$3], got [$2]"; fi
}

stub=$scratch/stub
cat > "$stub" <<'STUB'
#!/bin/sh
action=$1
shift
case $action in
  arguments) printf '%s|' "$@" ;;
  environment) env ;;
  exit) exit "$1" ;;
  input) cat ;;
  place) pwd ;;
  process) echo $$ > "$1" ;;
  which) echo "$0" ;;
esac
STUB
chmod 755 "$stub"

# package <directory> [<launcher>]
package() {
  mkdir -p "$1/bin"
  cp "$here/npm/ariadne/package.json" "$1/package.json"
  cp "${2:-$launcher}" "$1/bin/ariadne"
  chmod 755 "$1/bin/ariadne"
}

# program <directory> [<binary>]
program() {
  mkdir -p "$1/bin"
  cp "${2:-$stub}" "$1/bin/ariadne"
  cp "${3:-${2:-$stub}}" "$1/bin/ariadne-static"
  chmod 755 "$1/bin/ariadne" "$1/bin/ariadne-static"
}

# What `npm install -g` makes below its prefix <root>; without <platform> as after --omit=optional.
npm_global() {
  package "$1/lib/node_modules/@r5n/ariadne" "${3:-}"
  [ -z "${2:-}" ] || program "$1/lib/node_modules/@r5n/ariadne/node_modules/@r5n/ariadne-$2"
  mkdir -p "$1/bin"
  for name in ari ariadne; do ln -s ../lib/node_modules/@r5n/ariadne/bin/ariadne "$1/bin/$name"; done
}

# What `bun add -g` makes in its directory <root>.
bun_global() {
  package "$1/install/global/node_modules/@r5n/ariadne" "${3:-}"
  [ -z "${2:-}" ] || program "$1/install/global/node_modules/@r5n/ariadne-$2"
  mkdir -p "$1/bin"
  for name in ari ariadne; do ln -s ../install/global/node_modules/@r5n/ariadne/bin/ariadne "$1/bin/$name"; done
}

# What `pnpm add -g` makes: a store, a link to the package in it, and scripts in the place of links.
pnpm_global() {
  store=$1/global/5/.pnpm/@r5n+ariadne@$version/node_modules/@r5n
  package "$store/ariadne"
  program "$1/global/5/.pnpm/@r5n+ariadne-$platform@$version/node_modules/@r5n/ariadne-$platform"
  ln -s "../../../@r5n+ariadne-$platform@$version/node_modules/@r5n/ariadne-$platform" "$store/ariadne-$platform"
  mkdir -p "$1/global/5/node_modules/@r5n"
  ln -s "../../.pnpm/@r5n+ariadne@$version/node_modules/@r5n/ariadne" "$1/global/5/node_modules/@r5n/ariadne"
  for name in ari ariadne; do
    printf '#!/bin/sh\nbasedir=$(dirname "$0")\nexec "$basedir/global/5/node_modules/@r5n/ariadne/bin/ariadne" "$@"\n' > "$1/$name"
    chmod 755 "$1/$name"
  done
}

# A workspace whose package manager keeps the platform package at the root.
hoisted() {
  package "$1/packages/web/node_modules/@r5n/ariadne"
  program "$1/node_modules/@r5n/ariadne-$platform"
  mkdir -p "$1/packages/web/node_modules/.bin"
  for name in ari ariadne; do ln -s ../@r5n/ariadne/bin/ariadne "$1/packages/web/node_modules/.bin/$name"; done
}

# What `npm install` makes in a project.
npm_local() {
  package "$1/node_modules/@r5n/ariadne"
  program "$1/node_modules/@r5n/ariadne-$platform"
  mkdir -p "$1/node_modules/.bin"
  for name in ari ariadne; do ln -s ../@r5n/ariadne/bin/ariadne "$1/node_modules/.bin/$name"; done
}

check_runs() {
  label=$1
  shift
  out=$("$@" arguments "a b" -- --json "" "-h" '*') || fail "$label: exited $?"
  expect_eq "$label: arguments" "$out" "a b|--|--json||-h|*|"
  expect_eq "$label: standard input" "$(echo payload | "$@" input)" payload
  expect_eq "$label: working directory" "$(cd "$scratch" && "$@" place)" "$(cd "$scratch" && pwd)"

  status=0
  "$@" exit 7 || status=$?
  expect_eq "$label: exit code" "$status" 7

  rm -f "$scratch/pid"
  "$@" process "$scratch/pid" &
  started=$!
  wait "$started" || fail "$label: background run exited $?"
  expect_eq "$label: process" "$(cat "$scratch/pid" 2>/dev/null || echo none)" "$started"
}

package "$scratch/real/node_modules/@r5n/ariadne"
program "$scratch/real/node_modules/@r5n/ariadne-$platform" "$binary"
out=$("$scratch/real/node_modules/@r5n/ariadne/bin/ariadne" --version) || fail "the native program exited $?"
expect_eq "the native program" "$out" "Ariadne $version"

npm_global "$scratch/npm" "$platform"
bun_global "$scratch/.bun" "$platform"
pnpm_global "$scratch/pnpm"
hoisted "$scratch/workspace"
npm_local "$scratch/pinned"
program "$scratch/pinned/node_modules/@r5n/ariadne/node_modules/@r5n/ariadne-$platform"
printf '#!/bin/sh\necho "the other version"\n' > "$scratch/other"
program "$scratch/pinned/node_modules/@r5n/ariadne-$platform" "$scratch/other"
mkdir "$scratch/links"
ln -s "$scratch/npm/bin/ari" "$scratch/links/npm"
ln -s "$scratch/.bun/bin/ari" "$scratch/links/bun"
ln -s npm "$scratch/links/npm again"

for name in ari ariadne; do
  check_runs "npm, the link $name" "$scratch/npm/bin/$name"
  check_runs "bun, the link $name" "$scratch/.bun/bin/$name"
  check_runs "pnpm, the script $name" "$scratch/pnpm/$name"
  check_runs "a hoisted package, the link $name" "$scratch/workspace/packages/web/node_modules/.bin/$name"
  check_runs "another version of the platform package beside the launcher, the link $name" "$scratch/pinned/node_modules/.bin/$name"
done
check_runs "npm, a link to the link" "$scratch/links/npm"
check_runs "npm, a third link" "$scratch/links/npm again"
check_runs "bun, a link to the link" "$scratch/links/bun"
check_runs "npm, the plain file" "$scratch/npm/lib/node_modules/@r5n/ariadne/bin/ariadne"
check_runs "bun, the plain file" "$scratch/.bun/install/global/node_modules/@r5n/ariadne/bin/ariadne"
check_runs "pnpm, the file behind a linked directory" "$scratch/pnpm/global/5/node_modules/@r5n/ariadne/bin/ariadne"
for shell in sh bash dash; do
  command -v "$shell" >/dev/null || continue
  for file in "$scratch/npm/bin/ari" "$scratch/.bun/bin/ari" "$scratch/links/npm" "$scratch/workspace/packages/web/node_modules/.bin/ari"; do
    expect_eq "$shell $file" "$("$shell" "$file" arguments ok)" "ok|"
  done
done
out=$(cd "$scratch/.bun/install/global/node_modules/@r5n/ariadne/bin" && sh ariadne arguments ok) || fail "a bare name exited $?"
expect_eq "a bare name" "$out" "ok|"
out=$(cd "$scratch/npm/bin" && sh ari arguments ok) || fail "the bare name of a link exited $?"
expect_eq "the bare name of a link" "$out" "ok|"
if command -v bash >/dev/null; then
  out=$(cd "$scratch/links" && PATH="$scratch/npm/bin:$PATH" bash ari arguments ok) || fail "a bare name that bash looks up exited $?"
  expect_eq "a bare name that bash looks up" "$out" "ok|"
fi
out=$(PATH="$scratch/npm/bin:$PATH" && command -v ari >/dev/null && ari arguments ok) || fail "a name on PATH exited $?"
expect_eq "a name on PATH" "$out" "ok|"

# Hooks find ari through PATH, so an installation goes on working where it was moved to.
mkdir "$scratch/moved"
for root in npm .bun pnpm workspace; do mv "$scratch/$root" "$scratch/moved/$root"; done
for file in npm/bin/ari .bun/bin/ari pnpm/ari workspace/packages/web/node_modules/.bin/ari; do
  check_runs "$file after the installation moved" "$scratch/moved/$file"
done
for root in npm .bun pnpm workspace; do mv "$scratch/moved/$root" "$scratch/$root"; done

shell_vars='^(PWD|OLDPWD|SHLVL|_|__CF_USER_TEXT_ENCODING)='
environment_of() {
  env -i HOME="$HOME" PATH="$PATH" self=1 target=2 directory=3 os=4 machine=5 platform=6 binary=7 loader=8 SHLVL=3 \
    "$1" environment | grep -Ev "$shell_vars" | sort
}
direct=$(environment_of "$stub")
expect_eq "variables named like the launcher's" "$(printf '%s\n' "$direct" | grep -Ec '^(self=1|target=2|directory=3|os=4|machine=5|platform=6|binary=7|loader=8)$')" 8
for file in "$scratch/npm/bin/ari" "$scratch/.bun/bin/ari" "$scratch/workspace/packages/web/node_modules/.bin/ari"; do
  expect_eq "environment through $file" "$(environment_of "$file")" "$direct"
done

# Stand-ins that write down that they were started.
noted=$scratch/noted
mkdir "$noted"
for tool in readlink uname dirname sysctl; do
  real=$(command -v "$tool" || echo false)
  printf '#!/bin/sh\necho %s >> "%s/started"\nexec %s "$@"\n' "$tool" "$noted" "$real" > "$noted/$tool"
  chmod 755 "$noted/$tool"
done
expect_started() {
  rm -f "$noted/started"
  out=$(PATH="$noted" "$2" which) || fail "$1: exited $?"
  expect_eq "$1: programs on the way" "$(cat "$noted/started" 2>/dev/null | tr '\n' ' ')" "$3"
}
expect_started "npm" "$scratch/npm/bin/ari" ""
expect_started "bun" "$scratch/.bun/bin/ari" ""
expect_started "pnpm" "$scratch/pnpm/global/5/node_modules/@r5n/ariadne/bin/ariadne" ""
npm_local "$scratch/project"
expect_started "a project" "$scratch/project/node_modules/.bin/ari" ""
expect_started "a link elsewhere" "$scratch/links/npm" "readlink "

# system <name> <marker>...: a launcher that sees only these markers of a system.
system() {
  root=$systems/$1
  shift
  mkdir -p "$root"
  for marker in "$@"; do mkdir -p "$root$marker"; done
  sed -e "s|/lib64/ld-linux|$root&|g" -e "s|/lib/ld-linux|$root&|g" \
    -e "s|/lib/ld-musl|$root&|g" -e "s|/System/Library/CoreServices|$root&|g" "$launcher" > "$root/launcher"
}
X64=/lib64/ld-linux-x86-64.so.2
ARM64=/lib/ld-linux-aarch64.so.1
MUSL_X64=/lib/ld-musl-x86_64.so.1
MUSL_ARM64=/lib/ld-musl-aarch64.so.1
MAC=/System/Library/CoreServices
# link_musl <name> <marker>: the loader of musl as a link, as the musl package of Debian has it.
link_musl() {
  rmdir "$systems/$1$2"
  mkdir "$systems/$1/musl"
  ln -s "$systems/$1/musl" "$systems/$1$2"
}
system mac $MAC
system x64 $X64
system arm64 $ARM64
system musl-x64 $MUSL_X64
system musl-arm64 $MUSL_ARM64
system gcompat-x64 $X64 $MUSL_X64
system gcompat-arm64 $ARM64 $MUSL_ARM64
system linked-x64 $X64 $MUSL_X64
link_musl linked-x64 $MUSL_X64
system linked-arm64 $ARM64 $MUSL_ARM64
link_musl linked-arm64 $MUSL_ARM64
system linked-only $MUSL_X64
link_musl linked-only $MUSL_X64
system both $X64 $ARM64
system bare
for marker in "$X64" "$ARM64"; do
  grep -q "$systems/both$marker" "$systems/both/launcher" || fail "the launcher does not check $marker"
done
for marker in "$X64" "$MUSL_X64"; do
  grep -q "$systems/gcompat-x64$marker" "$systems/gcompat-x64/launcher" || fail "the launcher does not check $marker"
done

# shims <kernel> <machine> [<answer of sysctl>]: a search path on which uname gives these names.
shims() {
  dir=$systems/$1-$2-${3:-0}
  mkdir -p "$dir"
  printf '#!/bin/sh\necho %s\n' "${3:-0}" > "$dir/sysctl"
  printf '#!/bin/sh\ncase "$1" in\n  -s) echo %s ;;\n  -m) echo %s ;;\n  *) exit 1 ;;\nesac\n' "$1" "$2" > "$dir/uname"
  chmod 755 "$dir/sysctl" "$dir/uname"
  echo "$dir:$PATH"
}

# expect_program <label> <system> <kernel> <machine> <platform> <suffix> [<answer of sysctl>]: starts the
# program of <platform><suffix> in an installation that has the programs of all three.
expect_program() {
  root=$scratch/every-$2
  if [ ! -d "$root" ]; then
    npm_global "$root" "" "$systems/$2/launcher"
    for each in darwin-arm64 linux-x64 linux-arm64; do program "$root/lib/node_modules/@r5n/ariadne/node_modules/@r5n/ariadne-$each"; done
  fi
  out=$(PATH=$(shims "$3" "$4" "${7:-0}") "$root/bin/ari" which) || fail "$1: exited $?"
  case $out in
    */@r5n/ariadne-"$5"/bin/ariadne"$6") ;;
    *) fail "$1: expected the program for $5$6, got [$out]" ;;
  esac
}
expect_program "macOS on arm64" mac Darwin arm64 darwin-arm64 ""
expect_program "a shell translated by Rosetta" mac Darwin x86_64 darwin-arm64 "" 1
expect_program "Linux on x64 with glibc" x64 Linux x86_64 linux-x64 ""
expect_program "Linux on arm64 with glibc" arm64 Linux aarch64 linux-arm64 ""
expect_program "Linux on x64 with musl" musl-x64 Linux x86_64 linux-x64 -static
expect_program "Linux on arm64 with musl" musl-arm64 Linux aarch64 linux-arm64 -static
expect_program "Linux on x64 with both loaders" gcompat-x64 Linux x86_64 linux-x64 -static
expect_program "Linux on arm64 with both loaders" gcompat-arm64 Linux aarch64 linux-arm64 -static
expect_program "Debian on x64 with the musl package" linked-x64 Linux x86_64 linux-x64 ""
expect_program "Debian on arm64 with the musl package" linked-arm64 Linux aarch64 linux-arm64 ""
expect_program "Linux on x64 with a linked musl loader alone" linked-only Linux x86_64 linux-x64 -static
expect_program "Linux on x64 with neither loader" bare Linux x86_64 linux-x64 -static
expect_program "Linux on arm64 with neither loader" bare Linux aarch64 linux-arm64 -static
expect_program "Linux on x64 with a loader for arm64" both Linux x86_64 linux-x64 ""
expect_program "Linux on arm64 with a loader for x64" both Linux aarch64 linux-arm64 ""
expect_program "Linux arm64 by its other name" arm64 Linux arm64 linux-arm64 ""

# expect_refusal <label> <message> <system> <kernel> <machine> [<answer of sysctl>]: what a hook says that
# cannot start ari, in an installation without the platform packages.
expect_refusal() {
  for layout in npm_global bun_global; do
    root=$scratch/none-$3-$layout
    [ -d "$root" ] || "$layout" "$root" "" "$systems/$3/launcher"
    status=0
    out=$(echo '{}' | PATH=$(shims "$4" "$5" "${6:-0}") "$root/bin/ari" hook claude before-edit 2>"$scratch/said") || status=$?
    expect_eq "$1, $layout: exit code" "$status" 1
    expect_eq "$1, $layout: standard output" "$out" ""
    expect_eq "$1, $layout: message" "$(cat "$scratch/said")" "$2"
  done
}
missing() {
  echo "ari: the package @r5n/ariadne-$1 for $2 is not installed, so no command and no hook of ari works; reinstall @r5n/ariadne without --no-optional or --omit=optional"
}
expect_refusal "macOS without the package" "$(missing darwin-arm64 "Darwin arm64")" mac Darwin arm64
expect_refusal "Rosetta without the package" "$(missing darwin-arm64 "Darwin x86_64")" mac Darwin x86_64 1
expect_refusal "Linux x64 without the package" "$(missing linux-x64 "Linux x86_64")" x64 Linux x86_64
expect_refusal "Linux arm64 without the package" "$(missing linux-arm64 "Linux aarch64")" arm64 Linux aarch64
expect_refusal "Linux arm64 by its other name" "$(missing linux-arm64 "Linux arm64")" arm64 Linux arm64
expect_refusal "Linux x64 with musl and no package" "$(missing linux-x64 "Linux x86_64")" musl-x64 Linux x86_64
expect_refusal "Linux x64 with neither loader and no package" "$(missing linux-x64 "Linux x86_64")" bare Linux x86_64
expect_refusal "an Intel Mac" "ari: unsupported platform Darwin x86_64; $supported" mac Darwin x86_64
expect_refusal "FreeBSD" "ari: unsupported platform FreeBSD amd64; $supported" bare FreeBSD amd64
expect_refusal "32-bit Arm" "ari: unsupported platform Linux armv7l; $supported" bare Linux armv7l
expect_refusal "Git Bash on Windows" "ari: unsupported platform MINGW64_NT-10.0-26100 x86_64; $supported" bare MINGW64_NT-10.0-26100 x86_64

# expect_missing_static <label> <system> <kernel> <machine> <platform>: an older platform package holds only
# the glibc program, and the launcher must report the package as not installed.
expect_missing_static() {
  for layout in npm_global bun_global; do
    root=$scratch/old-$2-$layout
    if [ ! -d "$root" ]; then
      "$layout" "$root" "$5" "$systems/$2/launcher"
      if [ "$layout" = npm_global ]; then
        rm -f "$root/lib/node_modules/@r5n/ariadne/node_modules/@r5n/ariadne-$5/bin/ariadne-static"
      else
        rm -f "$root/install/global/node_modules/@r5n/ariadne-$5/bin/ariadne-static"
      fi
    fi
    status=0
    out=$(echo '{}' | PATH=$(shims "$3" "$4") "$root/bin/ari" hook claude before-edit 2>"$scratch/said") || status=$?
    expect_eq "$1, $layout: exit code" "$status" 1
    expect_eq "$1, $layout: standard output" "$out" ""
    expect_eq "$1, $layout: message" "$(cat "$scratch/said")" "$(missing "$5" "$3 $4")"
  done
}
expect_missing_static "an older package on musl x64" musl-x64 Linux x86_64 linux-x64
expect_missing_static "an older package on both loaders" gcompat-x64 Linux x86_64 linux-x64
expect_missing_static "an older package with neither loader" bare Linux x86_64 linux-x64
expect_missing_static "an older package on musl arm64" musl-arm64 Linux aarch64 linux-arm64

# An older platform package with only the glibc program still starts it on glibc.
old_root=$scratch/old-glibc
npm_global "$old_root" linux-x64 "$systems/x64/launcher"
rm -f "$old_root/lib/node_modules/@r5n/ariadne/node_modules/@r5n/ariadne-linux-x64/bin/ariadne-static"
out=$(PATH=$(shims Linux x86_64) "$old_root/bin/ari" which) || fail "an older package on glibc: exited $?"
case $out in
  */@r5n/ariadne-linux-x64/bin/ariadne) ;;
  *) fail "an older package on glibc: expected the glibc program, got [$out]" ;;
esac

# expect_unusable <label> <root>: the program is there and cannot be used.
expect_unusable() {
  for shell in sh dash; do
    command -v "$shell" >/dev/null || continue
    status=0
    err=$("$shell" "$2/bin/ari" --version 2>&1) || status=$?
    expect_eq "$1, $shell: exit code" "$status" 1
    expect_eq "$1, $shell: message" "$err" "$(missing "$platform" "$(uname -s) $(uname -m)")"
  done
}
bun_global "$scratch/locked" "$platform"
chmod 644 "$scratch/locked/install/global/node_modules/@r5n/ariadne-$platform/bin/ariadne" \
  "$scratch/locked/install/global/node_modules/@r5n/ariadne-$platform/bin/ariadne-static"
expect_unusable "a program that nobody may start" "$scratch/locked"
bun_global "$scratch/empty" "$platform"
: > "$scratch/empty/install/global/node_modules/@r5n/ariadne-$platform/bin/ariadne"
: > "$scratch/empty/install/global/node_modules/@r5n/ariadne-$platform/bin/ariadne-static"
expect_unusable "an empty program" "$scratch/empty"

if [ "$failures" -ne 0 ]; then
  echo "launcher-test: $failures failed" >&2
  exit 1
fi
echo "launcher-test: ok"
