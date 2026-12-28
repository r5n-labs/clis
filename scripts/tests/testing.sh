# Sourced by the tests of this folder: gives each a directory and a home of its own, takes out of the
# environment what would change an answer or reach a person, and counts what is wrong.
#
#   it <name>                                   begins a test
#   run <command>...                            sets status, said (stdout) and told (stderr)
#   same | has | lacks <what> <text> <wanted>   compare texts
#   holds <what> <file> <jq arguments>...       asks a JSON file
#   finish                                      ends the script
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
suite=$(basename -- "$0" -tests.sh)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/r5n tools.XXXXXX")
scratch=$(CDPATH= cd -P -- "$scratch" && pwd)
. "$repository/scripts/npm-fixture.sh"
trap 'npm_fixture_stop; rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

npm_fixture_programs
bin=$scratch/bin
mkdir "$scratch/home" "$scratch/tmp" "$bin"
ln -s "$(command -v jq)" "$bin/jq"
HOME=$scratch/home
TMPDIR=$scratch/tmp
PATH=$npm_home/tools:$PATH
export HOME TMPDIR PATH

unset ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL ARI_RUN ARI_HOOK_SCOPE GIT_ALLOW_PROTOCOL
unset CLAUDECODE CODEX_THREAD_ID CODEX_CI CODEX_SANDBOX GEMINI_CLI COPILOT_CLI CURSOR_AGENT OPENCODE AI_AGENT ANTIGRAVITY_AGENT
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE XDG_CONFIG_HOME XDG_STATE_HOME XDG_DATA_HOME
unset NPM_CONFIG_TAG npm_config_tag NPM_TOKEN NODE_AUTH_TOKEN
# Git reads files only, so no test reaches a network through it.
ARI_UPDATE_CHECK=0 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2
GIT_CONFIG_KEY_0=protocol.allow GIT_CONFIG_VALUE_0=never
GIT_CONFIG_KEY_1=protocol.file.allow GIT_CONFIG_VALUE_1=user
export ARI_UPDATE_CHECK GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_CONFIG_COUNT
export GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0 GIT_CONFIG_KEY_1 GIT_CONFIG_VALUE_1

test_name=
tests=0
wrongs=0

it() {
  test_name=$1
  tests=$((tests + 1))
}

wrong() {
  echo "FAIL: $suite: $test_name: $1" >&2
  wrongs=$((wrongs + 1))
}

run() {
  status=0
  "$@" > "$scratch/said" 2> "$scratch/told" < /dev/null || status=$?
  said=$(cat "$scratch/said")
  told=$(cat "$scratch/told")
}

same() {
  [ "$2" = "$3" ] || wrong "$1: expected [$3], got [$2]"
}

has() {
  case $2 in *"$3"*) ;; *) wrong "$1: expected [$3] in [$2]" ;; esac
}

lacks() {
  case $2 in *"$3"*) wrong "$1: did not expect [$3] in [$2]" ;; esac
}

holds() {
  what=$1
  file=$2
  shift 2
  jq -e "$@" "$file" > "$scratch/held" 2>&1 || wrong "$what: $(head -c 800 "$scratch/held")"
}

finish() {
  if [ "$wrongs" -gt 0 ]; then
    echo "$suite: $wrongs wrong in $tests tests" >&2
    exit 1
  fi
  echo "$suite: $tests tests ok"
  exit 0
}

# place <file> [<mode>]: writes stdin to a file of the fixture, with its directories.
place() {
  case $1 in "$scratch"/*) ;; *) echo "error: '$1' lies outside the fixture" >&2; exit 1 ;; esac
  mkdir -p "$(dirname -- "$1")"
  rm -f "$1"
  cat > "$1"
  chmod "${2:-644}" "$1"
}

commit_all() {
  [ -d "$1/.git" ] || git -C "$1" init -q -b main
  git -C "$1" add -A -f
  git -C "$1" -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false commit -q -m "${2:-initial}"
}

# yaml_json <path in the repository> <file>: the document as JSON, in which the key `on` is called "true".
yaml_json() {
  /usr/bin/ruby -ryaml -rjson -e 'puts JSON.generate(YAML.load(File.read(ARGV[0])))' "$repository/$1" > "$2"
}

step_script() {
  jq -er --arg job "$2" --arg step "$3" '.jobs[$job].steps[] | select(.name == $step) | .run' "$1"
}

# run_step <workflow as JSON> <job> <step> <directory> [<name>=<value>...]: runs the script of a step as
# GitHub does, with nothing from outside but the given variables and the guard of git.
run_step() {
  script=$(step_script "$1" "$2" "$3") || { wrong "$1 has no step '$3' in $2"; return; }
  step_directory=$4
  shift 4
  run in_step "$step_directory" "$@" bash --noprofile --norc -eo pipefail -c "$script"
}

# A step writes its stderr to a pipe, as on GitHub. On Linux `tee /dev/stderr` would empty a file.
in_step() {
  (
    cd "$1"
    shift
    {
      {
        ended=0
        env -i HOME="$scratch/home" TMPDIR="$scratch/tmp" PATH="$bin:/usr/bin:/bin" \
          GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2 \
          GIT_CONFIG_KEY_0=protocol.allow GIT_CONFIG_VALUE_0=never GIT_CONFIG_KEY_1=protocol.file.allow GIT_CONFIG_VALUE_1=user "$@" 2>&1 >&3 3>&- || ended=$?
        echo "$ended" > "$scratch/ended"
      } | cat >&2
    } 3>&1
  )
  return "$(cat "$scratch/ended")"
}
