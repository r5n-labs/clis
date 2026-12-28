#!/bin/sh
# Updates hydra with npm while its supervisor runs as the service that `hydra service install` defined: the
# supervisor and the job of a runner live on, and the service starts again from the same definition.
#
#   sh pkg/hydra/scripts/upgrade-test.sh [<release binary of this platform>]
#
# Without a binary the script builds one. The registry is a server on this machine, the home lies in the
# temporary directory, stand-ins take the place of launchctl, systemctl, gh and curl, and the script needs npm,
# node, jq and perl.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/hydra upgrade.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
. "$repository/scripts/npm-fixture.sh"
trap 'end_processes; npm_fixture_stop; rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

package=@r5n/hydra
former=0.0.1
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$repository/pkg/hydra/package.blood")
runner=$npm_home/runners/r-1
state=$npm_home/.hydra/supervisor
service=
job=

fail() {
  echo "upgrade-test: $*" >&2
  [ ! -s "$state/supervisor.log" ] || cat "$state/supervisor.log" >&2
  exit 1
}
same() { [ "$2" = "$3" ] || fail "$1: expected [$3], got [$2]"; }
alive() { kill -0 "$1" 2>/dev/null; }
gone() { ! alive "$1"; }
# within_time <command>...: repeats the command until it succeeds, for 30 seconds.
within_time() {
  tries=0
  until "$@"; do
    tries=$((tries + 1))
    [ "$tries" -lt 600 ] || return 1
    sleep 0.05
  done
}
pid_in() { sed -n '1s/^\([0-9][0-9]*\).*/\1/p' "$1/.pid" 2>/dev/null || :; }
has_pid() { [ -n "$(pid_in "$1")" ]; }
# A pass of the supervisor starts what does not run and then asks GitHub, which the stand-in for gh refuses.
looked_twice() { [ "$(grep -c "cannot read the runners" "$state/supervisor.log")" -ge 2 ]; }
end_processes() {
  rm -f "$runner/run.sh"
  [ -z "$service" ] || { kill -TERM "$service" 2>/dev/null || :; wait "$service" 2>/dev/null || :; }
  [ -z "$job" ] || within_time gone "$job" || echo "upgrade-test: the runner $job did not end" >&2
}

npm_fixture_pack hydra "$@"
npm_fixture_release hydra "$former"
npm_fixture_start "$scratch/tarballs"
cd "$npm_home"

for manager in launchctl systemctl; do
  cat > "$npm_home/tools/$manager" <<'MANAGER'
#!/bin/sh
echo "${0##*/} $*" >> "$HOME/service.calls"
read -r main 2>/dev/null < "$HOME/service.main" || main=
case " $* " in
  *" print "*) [ -n "$main" ] || exit 113; printf 'gui/1/hydra = {\n\tstate = running\n\tpid = %s\n}\n' "$main" ;;
  *" show "*) echo "${main:-0}" ;;
  *" is-active "*) [ -n "$main" ] || exit 3 ;;
  *" bootout "* | *" stop "*) [ -n "$main" ] || exit 3; kill -TERM "$main"; : > "$HOME/service.main" ;;
esac
MANAGER
done
cat > "$npm_home/tools/gh" <<'GH'
#!/bin/sh
if [ "$1 $2" = "auth token" ]; then echo stand-in; exit; fi
echo "no network in this test" >&2
exit 1
GH
printf '#!/bin/sh\nexit 7\n' > "$npm_home/tools/curl"
mkdir -p "$state" "$runner"
cat > "$runner/run.sh" <<'RUN'
#!/bin/sh
echo $$ >> starts
n=0
while [ -f run.sh ] && [ $n -lt 600 ]; do sleep 0.2; n=$((n + 1)); done
RUN
chmod 755 "$npm_home"/tools/* "$runner/run.sh"
jq -n '{ agentId: 7, agentName: "r-1", gitHubUrl: "https://github.com/example/repo" }' > "$runner/.runner"
jq -n --arg runners "$npm_home/runners" --arg url https://github.com/example/repo '{
  defaultProfile: "main",
  profiles: { main: { directory: $runners, name: "r", numberOfMachines: 1, os: "linux", provider: "github", $url } },
  runners: [{ agentId: 7, createdAt: "2026-01-01T00:00:00.000Z", desired: "running", directory: "\($runners)/r-1",
    id: "r-1", name: "r-1", profile: "main", provider: "github", $url }]
}' > "$npm_home/.hydra/config.json"

# read_definition: writes the words that the service manager starts to $scratch/command, one a line, and its
# variables to $scratch/environment.
read_definition() {
  if [ "$(uname -s)" = Darwin ]; then
    definition=$npm_home/Library/LaunchAgents/org.r5nlabs.hydra.plist
    plutil -convert json -o "$scratch/definition" "$definition"
    jq -r '.ProgramArguments[]' "$scratch/definition" > "$scratch/command"
    jq -r '.EnvironmentVariables | to_entries[] | "\(.key)=\(.value)"' "$scratch/definition" > "$scratch/environment"
  else
    definition=$npm_home/.config/systemd/user/org.r5nlabs.hydra.service
    words='while (/"((?:[^"\\]|\\.)*)"/g) { my $word = $1; $word =~ s/\\(.)/$1/g; $word =~ s/%%/%/g; $word =~ s/\$\$/\$/g; print "$word\n" }'
    perl -ne "if (s/^ExecStart=//) { $words }" "$definition" > "$scratch/command"
    perl -ne "if (s/^Environment=//) { $words }" "$definition" > "$scratch/environment"
  fi
}

# start_service: starts the service as the service manager would, from its definition, and waits for it.
start_service() {
  read_definition
  set --
  while IFS= read -r variable; do set -- "$@" "$variable"; done < "$scratch/environment"
  while IFS= read -r word; do set -- "$@" "$word"; done < "$scratch/command"
  (cd / && exec env -i "$@") < /dev/null >> "$state/supervisor.log" 2>&1 &
  service=$!
  echo "$service" > "$npm_home/service.main"
  within_time has_pid "$state" || fail "the supervisor did not start"
  same "the process of the service" "$(pid_in "$state")" "$service"
}
stop_service() {
  ended=0
  kill -TERM "$service"
  wait "$service" || ended=$?
  service=
  : > "$npm_home/service.main"
  same "the end of the supervisor" "$ended" 0
  if has_pid "$state"; then fail "the supervisor left its .pid behind"; fi
  alive "$job" || fail "the job of the runner ended with the supervisor"
}

with_npm npm install -g "$package@$former" > /dev/null
installed=$npm_prefix/lib/node_modules/@r5n
with_npm hydra service install --yes > "$scratch/installed" 2>&1 || fail "$(cat "$scratch/installed")"
read_definition
same "what the service starts" "$(cat "$scratch/command")" "$installed/hydra/bin/hydra
supervise
--home
$npm_home/.hydra"
grep -qE 'launchctl bootstrap|systemctl .*enable --now' "$npm_home/service.calls" ||
  fail "the service was not registered: $(cat "$npm_home/service.calls")"
cp "$definition" "$scratch/before"

start_service
within_time has_pid "$runner" || fail "the runner did not start"
job=$(pid_in "$runner")

with_npm npm install -g "$package@latest" > /dev/null
same "the installed version" "$(jq -r .version "$installed/hydra/package.json")" "$version"
same "the installed programs" "$(find "$npm_prefix" -path '*/@r5n/hydra-*/package.json' -exec jq -r '"\(.name) \(.version)"' {} \;)" \
  "$package-$platform $version"
alive "$service" || fail "the supervisor ended while npm replaced its package"
alive "$job" || fail "the job of the runner ended while npm replaced the package"
with_npm hydra service --json > "$scratch/service"
same "the definition after the update" "$(jq -r .definition "$scratch/service")" current
cmp -s "$definition" "$scratch/before" || fail "the update changed the definition"

stop_service
start_service
within_time looked_twice || fail "the supervisor did not look at the runner again"
stop_service
same "the starts of the runner" "$(cat "$runner/starts")" "$job"

echo "upgrade-test: ok, from $former to $version"
