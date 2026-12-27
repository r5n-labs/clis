#!/bin/sh
# Tests npm/ariadne/run-entry.js, the dist/cli.js of the package, which an `ari run` of Ariadne 0.18 goes
# on starting after an update, with a stand-in for the native program.
#
#   sh ariadne/scripts/entry-test.sh <Bun>...
#
# The script needs perl and nothing of this repository's tools, so CI can also run it in the images of
# old Bun releases.
set -eu

[ $# -gt 0 ] || { echo "usage: entry-test.sh <Bun>..." >&2; exit 2; }

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ariadne entry.XXXXXX")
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
native=$modules/ariadne-$platform/bin/ariadne
entry=$modules/ariadne/dist/cli.js
mkdir -p "$modules/ariadne/bin" "$modules/ariadne/dist" "$(dirname -- "$native")"
cp "$here/npm/ariadne/package.json" "$modules/ariadne/"
cp "$here/npm/ariadne/bin/ariadne" "$modules/ariadne/bin/"
cp "$here/npm/ariadne/run-entry.js" "$entry"

cat > "$scratch/state.pl" <<'PERL'
use strict;
use warnings;
use POSIX ();
my ($none, $blocked) = (POSIX::SigSet->new, POSIX::SigSet->new);
POSIX::sigprocmask(POSIX::SIG_BLOCK(), $none, $blocked);
my @ignored = grep { defined $SIG{$_} && $SIG{$_} eq 'IGNORE' } sort keys %SIG;
my @blocked = grep { $blocked->ismember($_) } 1 .. 31;
my @open = grep { my $copy = POSIX::dup($_); defined $copy and POSIX::close($copy) } 0 .. 40;
print "ignored [@ignored] blocked [@blocked] open [@open]\n";
PERL
cat > "$native" <<STUB
#!/bin/sh
action=\$1
shift
case \$action in
  arguments) printf '%s|' "\$@" ;;
  environment) env ;;
  exit) exit "\$1" ;;
  identity) echo "\$\$ \$PPID" ;;
  signals) exec perl "$scratch/state.pl" ;;
  streams) cat; echo "told on stderr" >&2 ;;
  wait) echo \$\$ > "\$1.new" && mv "\$1.new" "\$1"; exec sleep 30 ;;
esac
STUB
chmod 755 "$native"

# Runs a command as a child of its own, sends it <signal> once <file> is there, and prints the number of
# the child and of itself, the words of the command, and how it ended.
cat > "$scratch/start.pl" <<'PERL'
use strict;
use warnings;
my ($signal, $file, @command) = @ARGV;
$SIG{$_} = 'DEFAULT' for qw(HUP INT TERM PIPE XFSZ);
$| = 1;
my $pid = fork // die "fork: $!";
if ($pid == 0) { exec @command or die "exec: $!" }
if ($signal ne 'none') {
  for (1 .. 200) { last if -e $file; select(undef, undef, undef, 0.05) }
  kill $signal, $pid;
}
waitpid($pid, 0);
print "child $pid $$\n" if $signal eq 'none';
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
  env -i HOME="$scratch" PATH=/usr/bin:/bin LANG=C ARI_AGENT="a b" "$@" environment | grep -Ev '^(PWD|OLDPWD|SHLVL|_|__CF_USER_TEXT_ENCODING)=' | sort
}

started() {
  perl "$scratch/start.pl" "$@"
}

for given in "$@"; do
  bun=$("$given" -e 'console.log(process.execPath)')
  name="Bun $("$bun" --version)"
  # The words with which Ariadne 0.18 starts itself.
  ari() {
    (cd "$scratch" && "$bun" --no-env-file --config=/dev/null "$entry" "$@")
  }
  "$bun" --no-env-file --config=/dev/null -e 0 2>/dev/null || ari() { (cd "$scratch" && "$bun" --config=/dev/null "$entry" "$@"); }

  expect_eq "$name: arguments" "$(ari arguments run --task "a b" -- "" "*" "zażółć" --json)" "run|--task|a b|--||*|zażółć|--json|"
  expect_eq "$name: environment" "$(cd "$scratch" && environment_of "$bun" "$entry")" "$(environment_of "$native")"
  expect_eq "$name: input and output" "$(printf 'one\ntwo\n' | ari streams 2>/dev/null)" "$(printf 'one\ntwo')"
  expect_eq "$name: error output" "$(ari streams 2>&1 >/dev/null </dev/null)" "told on stderr"
  expect_eq "$name: exit code" "$(started none - "$bun" "$entry" exit 7 | tail -n 1)" "exit 7"

  said=$(started none - "$bun" "$entry" identity)
  expect_eq "$name: process and parent" "$(printf '%s\n' "$said" | sed -n 1p)" "$(printf '%s\n' "$said" | sed -n 's/^child //p')"
  expect_eq "$name: signals and open files" "$(started none - "$bun" "$entry" signals < /dev/null | sed -n 1p)" "$(started none - "$native" signals < /dev/null | sed -n 1p)"

  for pair in "HUP 1" "INT 2" "TERM 15"; do
    set -- $pair
    ready=$scratch/ready
    rm -f "$ready"
    expect_eq "$name: SIG$1" "$(started "$1" "$ready" "$bun" "$entry" wait "$ready")" "signal $2"
    if kill -0 "$(cat "$ready")" 2>/dev/null; then expect_eq "$name: after SIG$1" "still running" "ended"; fi
  done

  mv "$native" "$native.away"
  expect_eq "$name: without the platform package" "$(ari arguments 2>&1 || echo "exit $?")" \
    "ari: the package @r5n/ariadne-$platform for $(uname -s) $(uname -m) is not installed, so no command and no hook of ari works; reinstall @r5n/ariadne without --no-optional or --omit=optional
exit 1"
  mv "$native.away" "$native"
  echo "entry-test: $name done"
done

if [ "$failures" -ne 0 ]; then
  echo "entry-test: $failures failed" >&2
  exit 1
fi
echo "entry-test: ok"
