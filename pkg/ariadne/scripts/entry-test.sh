#!/bin/sh
# Tests npm/ariadne/run-entry.js, the dist/cli.js of the package, which an `ari run` of Ariadne 0.18 goes
# on starting after an update, with a stand-in for the native program.
#
#   sh pkg/ariadne/scripts/entry-test.sh <Bun>...
#
# The script needs perl and nothing of this repository's tools, so CI can also run it in the images of
# old Bun releases.
set -eu

# A caller can ignore signals and leave files open, as the runner of GitHub does. The native program would
# inherit both and Bun's part of them, so the script starts itself again without either.
if [ "${1:-}" != --afresh ]; then
  exec perl -MPOSIX -e '
    $SIG{$_} = "DEFAULT" for qw(PIPE XFSZ);
    POSIX::close($_) for 3 .. 1023;
    exec @ARGV or die "exec: $!";
  ' sh "$0" --afresh "$@"
fi
shift

[ $# -gt 0 ] || { echo "usage: entry-test.sh <Bun>..." >&2; exit 2; }

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ariadne entry.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
mkdir "$scratch/home"
export HOME="$scratch/home"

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
my @open = grep { my $copy = POSIX::dup($_); defined $copy and POSIX::close($copy) } 0 .. 255;
print "ignored [@ignored] blocked [@blocked] open [@open]\n";
PERL
# One process says that it is ready and waits. A shell that waits for a program takes SIGINT for itself.
cat > "$scratch/wait.pl" <<'PERL'
use strict;
use warnings;
my ($ready) = @ARGV;
open my $file, '>', "$ready.new" or die "open: $!";
print $file $$;
close $file;
rename "$ready.new", $ready or die "rename: $!";
sleep 600;
PERL
cat > "$native" <<STUB
#!/bin/sh
action=\$1
shift
case \$action in
  arguments) printf '%s|' "\$@" ;;
  environment) env ;;
  exit) exit "\$1" ;;
  flood) exec yes ;;
  identity) echo "\$\$ \$PPID" ;;
  signals) exec perl "$scratch/state.pl" ;;
  streams) cat; echo "told on stderr" >&2 ;;
  wait) exec perl "$scratch/wait.pl" "\$1" ;;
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
  my $seen = 0;
  for (1 .. 600) { if (-e $file) { $seen = 1; last } select(undef, undef, undef, 0.05) }
  print STDERR "start.pl: $file did not appear within 30 seconds\n" unless $seen;
  kill $signal, $pid;
}
waitpid($pid, 0);
print "child $pid $$\n" if $signal eq 'none';
print $? & 127 ? "signal " . ($? & 127) : "exit " . ($? >> 8), "\n";
PERL

missing="ari: the package @r5n/ariadne-$platform for $(uname -s) $(uname -m) is not installed, so no command and no hook of ari works; reinstall @r5n/ariadne without --no-optional or --omit=optional
exit 1"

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
  # Bun 1.2.20 leaves descriptors of its own open on Linux. Here the caller does it, for every Bun and system.
  expect_eq "$name: descriptors that stay open" "$(started none - "$bun" "$entry" signals < /dev/null 3< /dev/null 9< /dev/null | sed -n 1p)" "$(started none - "$native" signals < /dev/null | sed -n 1p)"

  for pair in "HUP 1" "INT 2" "TERM 15"; do
    set -- $pair
    ready=$scratch/ready
    rm -f "$ready"
    expect_eq "$name: SIG$1" "$(started "$1" "$ready" "$bun" "$entry" wait "$ready")" "signal $2"
    if kill -0 "$(cat "$ready")" 2>/dev/null; then expect_eq "$name: after SIG$1" "still running" "ended"; fi
  done

  # A reader that leaves early ends the writer in both cases, and nobody hears of it.
  { ari flood 2> "$scratch/said" || echo "exit $?" >> "$scratch/said"; } | head -n 1 > /dev/null
  { "$native" flood 2> "$scratch/said directly" || echo "exit $?" >> "$scratch/said directly"; } | head -n 1 > /dev/null
  expect_eq "$name: a reader that leaves" "$(cat "$scratch/said")" "$(cat "$scratch/said directly")"
  expect_eq "$name: a reader that leaves the program itself" "$(cat "$scratch/said directly")" "exit 141"

  mv "$native" "$native.away"
  expect_eq "$name: without the program" "$(ari arguments 2>&1 || echo "exit $?")" "$missing"
  mkdir -p "$modules/ariadne-other-x64/bin"
  cp "$native.away" "$modules/ariadne-other-x64/bin/ariadne"
  expect_eq "$name: with the program of another platform" "$(ari arguments 2>&1 || echo "exit $?")" "$missing"
  : > "$native"
  chmod 755 "$native"
  expect_eq "$name: with an empty program" "$(ari arguments 2>&1 || echo "exit $?")" "$missing"
  cp "$native.away" "$native"
  chmod 644 "$native"
  expect_eq "$name: with a program that nobody may start" "$(ari arguments 2>&1 || echo "exit $?")" "$missing"
  # Here the words are those of the shell, which does not come back from exec.
  printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\363\000\n(\n' > "$native"
  chmod 755 "$native"
  status=0
  ari arguments > "$scratch/answered" 2> "$scratch/said" || status=$?
  if [ "$status" -eq 0 ] || ! grep -qF "/ariadne-$platform/bin/ariadne" "$scratch/said"; then
    expect_eq "$name: with a program in a foreign format" "exit $status, $(cat "$scratch/said")" "a failure that names the program"
  fi
  mv "$native.away" "$native"

  # expect_no_start <label> <text> <replacement> <message>: the entry with one part of it out of reach.
  expect_no_start() {
    sed "s|$2|$3|g" "$entry" > "$modules/ariadne/dist/broken.js"
    status=0
    "$bun" "$modules/ariadne/dist/broken.js" arguments > "$scratch/answered" 2> "$scratch/said" || status=$?
    expect_eq "$name: $1: exit code" "$status" 1
    expect_eq "$name: $1: output" "$(cat "$scratch/answered")" ""
    expect_eq "$name: $1: lines" "$(grep -c '' "$scratch/said")" 1
    case $(cat "$scratch/said") in
      "$4"*"; start 'ari' again") ;;
      *) expect_eq "$name: $1: message" "$(cat "$scratch/said")" "$4...; start 'ari' again" ;;
    esac
  }
  expect_no_start "no bun:ffi" '"bun:ffi"' '"bun:absent"' "ari: cannot start $modules/ariadne/bin/ariadne from Bun"
  expect_no_start "no C library" '"lib[^"]*"' '"libabsent"' "ari: cannot start $modules/ariadne/bin/ariadne from Bun"
  expect_no_start "no shell" '"/bin/sh"' '"/bin/absent"' "ari: the system did not start $modules/ariadne/bin/ariadne"
  echo "entry-test: $name done"
done

if [ "$failures" -ne 0 ]; then
  echo "entry-test: $failures failed" >&2
  exit 1
fi
echo "entry-test: ok"
