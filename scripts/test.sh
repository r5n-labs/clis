#!/bin/sh
# Tests one package with the toolchain that workspace.blood pins, or the repository around the packages.
#
#   sh scripts/test.sh <package> [-k <area>:]...     for example: test.sh atlas -k export:
#   sh scripts/test.sh <package> --part <i>/<n>      the i-th of n parts, for runners that share the work
#   sh scripts/test.sh repository [<name>...]        for example: test.sh repository documents packaging
#
# The tests of a package run the program that this builds in its .build/. Those of the repository are
# scripts/tests/<name>-tests.sh; they need git, jq, node, npm, perl, ruby and `npm ci`, and no Blood.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

usage() {
  echo "usage: test.sh <package> [-k <area>:]... | test.sh <package> --part <i>/<n> | test.sh repository [<name>...]" >&2
  echo "packages: $(cd "$repository/pkg" && echo *)" >&2
  exit 2
}

[ $# -gt 0 ] || usage
package=$1
shift

if [ "$package" = repository ]; then
  tests=$repository/scripts/tests
  if [ $# -eq 0 ]; then
    for file in "$tests"/*-tests.sh; do set -- "$@" "$(basename -- "$file" -tests.sh)"; done
  fi
  failed=
  for name in "$@"; do
    [ -f "$tests/$name-tests.sh" ] || { echo "error: there is no $tests/$name-tests.sh" >&2; exit 2; }
    sh "$tests/$name-tests.sh" || failed="$failed $name"
  done
  [ -z "$failed" ] || { echo "test.sh: failed:$failed" >&2; exit 1; }
  echo "test.sh: ok"
  exit 0
fi

here=$repository/pkg/$package
[ -f "$here/package.blood" ] || usage
blood=${BLOOD:-"$HOME/.blood/bin/blood"}
export BLOOD_TEST_TIMEOUT_MS="${BLOOD_TEST_TIMEOUT_MS:-300000}"
cd "$here"

# `blood test clikit` would also pick the tests of the CLIs that call clikit, and those need their programs.
if [ "$package" = clikit ]; then
  "$blood" test clikit -k clikit: "$@"
  exit
fi

case $package in ariadne) bin=ari ;; *) bin=$package ;; esac
mkdir -p .build
"$blood" build -o ".build/$bin"
program=$here/.build/$bin
case $package in
  argus)
    "$blood" build argus.lock_racer.main -o .build/lock-racer
    "$blood" build argus.signal_runner.main -o .build/signal-runner
    export ARGUS_BIN="$program"
    ;;
  ariadne)
    "$blood" build ariadne.helper.main -o .build/helper
    . "$here/scripts/throwaway-home.sh"
    blood=$tool
    export ARIADNE_BIN="$program"
    ;;
  hydra)
    # The real service managers must stay out of reach of every test, also of one that forgets its own
    # stand-ins: these come first on PATH and only fail.
    guard=$here/.build/guard
    mkdir -p "$guard"
    for manager in launchctl systemctl; do
      printf '#!/bin/sh\necho "a test reached %s: $*" >&2\nexit 99\n' "$manager" > "$guard/$manager"
      chmod 755 "$guard/$manager"
    done
    export HYDRA_BIN="$program" PATH="$guard:$PATH"
    ;;
  sisyphus) export SIS_BIN="$program" ;;
  *) export "$(printf %s "$package" | tr '[:lower:]' '[:upper:]')_BIN=$program" ;;
esac

# Blood refuses to pick more than 500 tests without --all-reaching, which lifts nothing but that limit.
if [ "${1:-}" = --part ]; then
  part=${2%/*}
  parts=${2#*/}
  list=$here/.build/tests
  "$blood" test "$package" --all-reaching --list --json > "$list.json"
  jq -r '.choices[].name' "$list.json" | LC_ALL=C sort -u | awk -v part="$part" -v parts="$parts" 'NR % parts == part - 1' > "$list"
  [ -s "$list" ] || { echo "error: part $2 of the tests of $package is empty" >&2; exit 2; }
  shift 2
  while IFS= read -r name; do set -- "$@" -k "$name"; done < "$list"
  set -- --exact "$@"
fi
case " $* " in
  *" --fuzz "*|*" --replay "*|*" --seeds "*|*" --seed "*)
    "$blood" test "$package" "$@" ;;
  *)
    "$blood" test "$package" --all-reaching "$@" ;;
esac
