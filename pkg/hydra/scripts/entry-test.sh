#!/bin/sh
# Tests npm/hydra/service-entry.js, the dist/cli.js of the package, which the service definitions of
# Hydra 2 start, with a stand-in for the native program.
#
#   sh pkg/hydra/scripts/entry-test.sh <runtime>...
#
# Each <runtime> is a Bun or a Node.js. The script needs perl and nothing of this repository's tools,
# so CI also runs it in the images of old Bun releases.
set -eu

[ $# -gt 0 ] || { echo "usage: entry-test.sh <runtime>..." >&2; exit 2; }

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/hydra entry.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

case "$(uname -s) $(uname -m)" in
  "Darwin arm64") platform=darwin-arm64 ;;
  "Linux x86_64") platform=linux-x64 ;;
  "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
  *) echo "error: entry-test.sh runs on macOS arm64, Linux x64 or Linux arm64" >&2; exit 1 ;;
esac

modules=$scratch/node_modules/@r5n
native=$modules/hydra-$platform/bin/hydra
entry=$modules/hydra/dist/cli.js
mkdir -p "$modules/hydra/bin" "$modules/hydra/dist" "$(dirname -- "$native")"
cp "$here/npm/hydra/package.json" "$modules/hydra/"
cp "$here/npm/hydra/bin/hydra" "$modules/hydra/bin/"
cp "$here/npm/hydra/service-entry.js" "$entry"

cat > "$native" <<'STUB'
#!/bin/sh
action=$1
shift
case $action in
  arguments) printf '%s|' "$@" ;;
  environment) env ;;
  streams) cat; echo "told on stderr" >&2 ;;
  exit) exit "$1" ;;
  abort) kill -ABRT $$ ;;
  handle)
    trap 'echo HUP >> "$1.heard"; exit 21' HUP
    trap 'echo INT >> "$1.heard"; exit 22' INT
    trap 'echo TERM >> "$1.heard"; exit 23' TERM
    echo $$ > "$1.new" && mv "$1.new" "$1"
    for _ in $(seq 6000); do sleep 0.1; done
    ;;
  die) exec perl -e 'open my $f, ">", "$ARGV[0].new"; print $f $$; close $f; rename "$ARGV[0].new", $ARGV[0]; sleep 600' "$1" ;;
esac
STUB
chmod 755 "$native"

# Runs a command, sends it <signal> once <file> is there, and says how it ended.
cat > "$scratch/ending.pl" <<'PERL'
use strict;
use warnings;
my ($signal, $file, @command) = @ARGV;
$SIG{$_} = 'DEFAULT' for qw(HUP INT TERM);
my $pid = fork // die "fork: $!";
if ($pid == 0) { exec @command or die "exec: $!" }
if ($signal ne 'none') {
  my $seen = 0;
  for (1 .. 600) { if (-e $file) { $seen = 1; last } select(undef, undef, undef, 0.05) }
  print STDERR "ending.pl: $file did not appear within 30 seconds\n" unless $seen;
  kill $signal, $pid;
}
waitpid($pid, 0);
print $? & 127 ? "signal " . ($? & 127) : "exit " . ($? >> 8), "\n";
PERL

failures=0
expect_eq() {
  if [ "$2" != "$3" ]; then
    echo "FAIL: $1: expected [$3], got [$2]" >&2
    failures=$((failures + 1))
  fi
}

environment_of() {
  env -i HOME="$scratch" PATH=/usr/bin:/bin LANG=C HYDRA_HOME="a b" "$@" environment | grep -Ev '^(PWD|OLDPWD|SHLVL|_|__CF_USER_TEXT_ENCODING)=' | sort
}

ending() {
  perl "$scratch/ending.pl" "$@"
}

for given in "$@"; do
  runtime=$("$given" -e 'console.log(process.execPath)')
  name="$(basename -- "$runtime") $("$runtime" --version)"
  hydra() {
    (cd "$scratch" && "$runtime" "$entry" "$@")
  }

  expect_eq "$name: arguments" "$(hydra arguments supervise --home "/a b/.hydra" -- "" "*" --json)" "supervise|--home|/a b/.hydra|--||*|--json|"
  expect_eq "$name: environment" "$(cd "$scratch" && environment_of "$runtime" "$entry")" "$(environment_of "$native")"
  expect_eq "$name: input and output" "$(printf 'one\ntwo\n' | hydra streams 2>/dev/null)" "$(printf 'one\ntwo')"
  expect_eq "$name: error output" "$(hydra streams 2>&1 >/dev/null </dev/null)" "told on stderr"
  expect_eq "$name: exit code 0" "$(ending none - "$runtime" "$entry" exit 0)" "exit 0"
  expect_eq "$name: exit code 7" "$(ending none - "$runtime" "$entry" exit 7)" "exit 7"
  expect_eq "$name: a crash" "$(ending none - "$runtime" "$entry" abort 2>&1)" "exit 134"

  for pair in "HUP 1 21" "INT 2 22" "TERM 15 23"; do
    set -- $pair
    ready=$scratch/ready
    rm -f "$ready" "$ready.heard"
    expect_eq "$name: a program that handles SIG$1" "$(ending "$1" "$ready" "$runtime" "$entry" handle "$ready")" "exit $3"
    expect_eq "$name: what it was sent" "$(cat "$ready.heard" 2>/dev/null)" "$1"
    rm -f "$ready"
    expect_eq "$name: a program that dies of SIG$1" "$(ending "$1" "$ready" "$runtime" "$entry" die "$ready")" "signal $2"
    if kill -0 "$(cat "$ready")" 2>/dev/null; then expect_eq "$name: after SIG$1" "still running" "ended"; fi
  done

  mv "$native" "$native.away"
  expect_eq "$name: without the platform package" "$(hydra arguments 2>&1 || echo "exit $?")" \
    "hydra: the package @r5n/hydra-$platform for $(uname -s) $(uname -m) is not installed; reinstall @r5n/hydra without --no-optional or --omit=optional
exit 1"
  mv "$native.away" "$native"
  echo "entry-test: $name done"
done

if [ "$failures" -ne 0 ]; then
  echo "entry-test: $failures failed" >&2
  exit 1
fi
echo "entry-test: ok"
