#!/bin/sh
# Compares two directories of programs: the median wall time and the peak memory of each start-up
# command and one generated workload per CLI, in one table. It decides nothing; CI checks only the
# sizes of the binaries.
#
#   sh scripts/perf.sh <before> <after> [<cli>]
#
# Each directory holds the five programs, named atlas, sisyphus (or sis), hydra, argus and ariadne (or
# ari). With <cli>, only that CLI is measured. The fixtures are generated with a fixed seed below a
# temporary directory, which also holds the home of the measured programs. Stand-ins for curl, gh, glab
# and ssh refuse the network.
#
# PERF_RUNS (default 5) sets the number of timed runs of each workload; their median is printed. The runs
# of the two programs alternate, so a machine that gets busier slows both.
# PERF_ATLAS_PROFILES, PERF_SISYPHUS_PACKAGES, PERF_SISYPHUS_STONES, PERF_SISYPHUS_COMMITS,
# PERF_HYDRA_RUNNERS, PERF_ARGUS_FILES and PERF_ARIADNE_TASKS change the sizes of the fixtures,
# to measure how a workload grows with its input.
set -eu

usage() {
  echo "usage: perf.sh <before> <after> [<cli>]" >&2
  echo "clis: atlas sisyphus hydra argus ariadne" >&2
  exit 2
}

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_COMMON_DIR

positive_int() {
  case $2 in
    ''|*[!0-9]*) echo "perf.sh: $1 must be a positive integer" >&2; exit 2 ;;
  esac
  [ "$2" -gt 0 ] || { echo "perf.sh: $1 must be a positive integer" >&2; exit 2; }
}

[ $# -ge 2 ] && [ $# -le 3 ] || usage

before_arg=$1
after_arg=$2
if [ $# -eq 3 ]; then
  case $3 in
    atlas|sisyphus|hydra|argus|ariadne) selected_clis=$3 ;;
    sis) selected_clis=sisyphus ;;
    ari) selected_clis=ariadne ;;
    *) usage ;;
  esac
else
  selected_clis="atlas sisyphus hydra argus ariadne"
fi

[ -d "$before_arg" ] || { echo "perf.sh: no directory $before_arg" >&2; exit 2; }
[ -d "$after_arg" ] || { echo "perf.sh: no directory $after_arg" >&2; exit 2; }
before_dir=$(CDPATH= cd -P -- "$before_arg" && pwd)
after_dir=$(CDPATH= cd -P -- "$after_arg" && pwd)

runs=${PERF_RUNS:-5}
positive_int PERF_RUNS "$runs"
atlas_profiles=${PERF_ATLAS_PROFILES:-500}
positive_int PERF_ATLAS_PROFILES "$atlas_profiles"
sis_packages=${PERF_SISYPHUS_PACKAGES:-300}
positive_int PERF_SISYPHUS_PACKAGES "$sis_packages"
sis_stones=${PERF_SISYPHUS_STONES:-200}
positive_int PERF_SISYPHUS_STONES "$sis_stones"
sis_commits=${PERF_SISYPHUS_COMMITS:-2000}
positive_int PERF_SISYPHUS_COMMITS "$sis_commits"
hydra_runners=${PERF_HYDRA_RUNNERS:-64}
positive_int PERF_HYDRA_RUNNERS "$hydra_runners"
argus_files=${PERF_ARGUS_FILES:-1000}
positive_int PERF_ARGUS_FILES "$argus_files"
ari_tasks=${PERF_ARIADNE_TASKS:-300}
positive_int PERF_ARIADNE_TASKS "$ari_tasks"

seed=20270101
original_path=${PATH:-/usr/bin:/bin}

perl_bin=$(command -v perl 2>/dev/null || true)
[ -n "$perl_bin" ] || { echo "perf.sh: perl is required" >&2; exit 1; }
time_bin=
for candidate in /usr/bin/time /bin/time; do
  if [ -x "$candidate" ]; then time_bin=$candidate; break; fi
done
[ -n "$time_bin" ] || { echo "perf.sh: /usr/bin/time is required" >&2; exit 1; }
case $(uname -s) in
  Linux) time_flag=-v ;;
  *) time_flag=-l ;;
esac

work=$(mktemp -d "${TMPDIR:-/tmp}/r5n-perf.XXXXXX")
work=$(CDPATH= cd -P -- "$work" && pwd)
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

mkdir -p "$work/home" "$work/tmp" "$work/empty" "$work/fixtures" "$work/runs" "$work/times"
HOME=$work/home
TMPDIR=$work/tmp
XDG_CONFIG_HOME=$work/home/.config
XDG_CACHE_HOME=$work/home/.cache
XDG_STATE_HOME=$work/home/.state
XDG_DATA_HOME=$work/home/.local/share
fixtures=$work/fixtures
mkdir "$work/tools"
for tool in curl gh glab ssh; do
  printf '#!/bin/sh\necho "perf.sh: no network for %s" >&2\nexit 1\n' "$tool" > "$work/tools/$tool"
  chmod 755 "$work/tools/$tool"
done
hydra_home=$fixtures/hydra-home
results=$work/results.tsv
: > "$results"
export HOME TMPDIR XDG_CONFIG_HOME XDG_CACHE_HOME XDG_STATE_HOME XDG_DATA_HOME
export ARI_UPDATE_CHECK=0
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2
export GIT_CONFIG_KEY_0=protocol.allow GIT_CONFIG_VALUE_0=never
export GIT_CONFIG_KEY_1=protocol.file.allow GIT_CONFIG_VALUE_1=user
export GIT_AUTHOR_NAME=Perf GIT_AUTHOR_EMAIL=perf@example.invalid
export GIT_COMMITTER_NAME=Perf GIT_COMMITTER_EMAIL=perf@example.invalid
export GIT_AUTHOR_DATE=2027-01-01T00:00:00Z GIT_COMMITTER_DATE=2027-01-01T00:00:00Z
export GIT_TERMINAL_PROMPT=0 LC_ALL=C NO_COLOR=1 TERM=dumb

program_in() {
  _pdir=$1
  _pcli=$2
  case $_pcli in
    sisyphus) _names="sisyphus sis" ;;
    ariadne) _names="ariadne ari" ;;
    *) _names=$_pcli ;;
  esac
  for _name in $_names; do
    if [ -f "$_pdir/$_name" ] && [ -x "$_pdir/$_name" ]; then
      printf '%s\n' "$_pdir/$_name"
      return 0
    fi
  done
  return 1
}

for cli in $selected_clis; do
  program_in "$before_dir" "$cli" > /dev/null || { echo "perf.sh: no program for $cli in $before_dir" >&2; exit 2; }
  program_in "$after_dir" "$cli" > /dev/null || { echo "perf.sh: no program for $cli in $after_dir" >&2; exit 2; }
done

make_fixture_atlas() {
  _dir=$fixtures/atlas
  mkdir -p "$_dir/.atlas"
  awk -v n="$atlas_profiles" -v seed="$seed" '
    BEGIN {
      state = seed % 65536
      printf "{\n  \"defaults\": {\n    \"profiles\": ["
      for (i = 0; i < n; i++) {
        if (i) printf ", "
        printf "\"profile-%03d\"", i
      }
      printf "],\n    \"exportFile\": \".env.generated\"\n  },\n  \"profiles\": {\n"
      for (i = 0; i < n; i++) {
        state = (state * 25173 + 13849) % 65536
        printf "    \"profile-%03d\": {\n      \"description\": \"Profile %03d (%d)\",\n      \"vars\": {\n        \"PERF_VALUE\": \"value-%03d-%d\"\n      }\n    }", i, i, state, i, state
        if (i + 1 < n) printf ","
        printf "\n"
      }
      printf "  }\n}\n"
    }
  ' > "$_dir/.atlas/config.json"
}

write_sisyphus_packages() {
  _dir=$1
  _count=$2
  mkdir -p "$_dir/packages"
  cat > "$_dir/package.json" <<'JSON'
{
  "name": "perf-root",
  "private": true,
  "version": "0.0.0",
  "workspaces": [
    "packages/*"
  ]
}
JSON
  _i=0
  while [ "$_i" -lt "$_count" ]; do
    _n=$(printf '%03d' "$_i")
    mkdir -p "$_dir/packages/pkg-$_n"
    printf '{\n  "name": "pkg-%s",\n  "private": true,\n  "version": "1.0.0"\n}\n' "$_n" > "$_dir/packages/pkg-$_n/package.json"
    _i=$((_i + 1))
  done
}

make_fixture_sisyphus() {
  _dir=$fixtures/sisyphus
  mkdir -p "$_dir/.sisyphus/stones"
  write_sisyphus_packages "$_dir" "$sis_packages"
  awk -v n="$sis_stones" -v p="$sis_packages" -v seed="$seed" -v dir="$_dir" '
    BEGIN {
      state = seed % 65536
      for (i = 0; i < n; i++) {
        state = (state * 25173 + 13849) % 65536
        hi = state
        state = (state * 25173 + 13849) % 65536
        lo = state
        id = sprintf("%04d-%04x%04x", i + 1, hi, lo)
        path = dir "/.sisyphus/stones/" id ".json"
        printf "{\n  \"id\": \"%s\",\n  \"message\": \"fix: change %d\",\n  \"patch\": [\"pkg-%03d\"]\n}\n", id, i, i % p > path
        close(path)
      }
    }
  ' > /dev/null
  git -C "$_dir" init -q -b main
  git -C "$_dir" config gc.auto 0
  git -C "$_dir" add -A
  git -C "$_dir" commit -q -m "chore: initial"
  _base=$(git -C "$_dir" rev-parse HEAD)
  printf '{\n  "$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/pkg/sisyphus/schema.json",\n  "lastStone": { "commit": "%s", "date": "2027-01-01" }\n}\n' "$_base" > "$_dir/.sisyphus/config.json"
  git -C "$_dir" add .sisyphus/config.json
  git -C "$_dir" commit -q -m "chore: record baseline"
  _from=$(git -C "$_dir" rev-parse HEAD)
  awk -v n="$sis_commits" -v p="$sis_packages" -v from="$_from" '
    BEGIN {
      for (i = 1; i <= n; i++) {
        idx = i % p
        n3 = sprintf("%03d", idx)
        if (i % 10 == 0) type = "feat"
        else if (i % 10 == 1) type = "perf"
        else type = "fix"
        content = sprintf("export const change%04d = %d;\n", i, i)
        msg = sprintf("%s(pkg-%s): change %d\n", type, n3, i)
        mark = 100000 + i
        printf "blob\nmark :%d\ndata %d\n%s", mark, length(content), content
        printf "commit refs/heads/main\n"
        printf "author Perf <perf@example.invalid> 1798761600 +0000\n"
        printf "committer Perf <perf@example.invalid> 1798761600 +0000\n"
        printf "data %d\n%s", length(msg), msg
        if (i == 1) printf "from %s\n", from
        printf "M 100644 :%d packages/pkg-%s/index.ts\n", mark, n3
      }
    }
  ' | git -C "$_dir" fast-import --quiet
}

make_fixture_hydra() {
  _dir=$hydra_home
  mkdir -p "$_dir/runners"
  awk -v dir="$_dir" -v n="$hydra_runners" '
    BEGIN {
      printf "{\n  \"defaultProfile\": \"main\",\n  \"profiles\": {\n    \"main\": {\n      \"directory\": \"%s/runners\",\n      \"name\": \"r\",\n      \"numberOfMachines\": %d,\n      \"os\": \"linux\",\n      \"provider\": \"github\",\n      \"url\": \"https://github.com/example/repo\"\n    }\n  },\n  \"runners\": [\n", dir, n
      for (i = 0; i < n; i++) {
        id = sprintf("r-%03d", i)
        printf "    {\n      \"id\": \"%s\",\n      \"profile\": \"main\",\n      \"directory\": \"%s/runners/%s\",\n      \"name\": \"%s\",\n      \"url\": \"https://github.com/example/repo\",\n      \"createdAt\": \"2027-01-01T00:00:00.000Z\",\n      \"agentId\": %d,\n      \"desired\": \"stopped\"\n    }", id, dir, id, id, 1000 + i
        if (i + 1 < n) printf ","
        printf "\n"
      }
      printf "  ]\n}\n"
    }
  ' > "$_dir/config.json"
  _i=0
  while [ "$_i" -lt "$hydra_runners" ]; do
    _id=$(printf 'r-%03d' "$_i")
    mkdir -p "$_dir/runners/$_id"
    printf '{"agentId":%d,"agentName":"%s","gitHubUrl":"https://github.com/example/repo"}\n' "$((1000 + _i))" "$_id" > "$_dir/runners/$_id/.runner"
    _i=$((_i + 1))
  done
}

make_fixture_argus() {
  _dir=$fixtures/argus
  mkdir -p "$_dir/.argus" "$_dir/src"
  cat > "$_dir/.argus/config.json" <<'JSON'
{
  "version": 1,
  "root": "..",
  "include": ["**/*.ts"],
  "exclude": ["**/.git/**", "**/.argus/**"],
  "questions": {
    "methods": [
      {
        "id": "naming",
        "type": "choice",
        "instructions": "Does the name describe what the method does?",
        "criteria": {
          "fits": "The name fits.",
          "unclear": "The name is unclear."
        },
        "flag": ["unclear"],
        "include": ["**/*.ts"]
      }
    ]
  }
}
JSON
  _i=0
  while [ "$_i" -lt "$argus_files" ]; do
    _n=$(printf '%03d' "$_i")
    printf 'export class Service%s {\n  compute(value: number): number {\n    return value + %d;\n  }\n}\n' "$_n" "$(( (_i * 7 + seed) % 1000 ))" > "$_dir/src/service-$_n.ts"
    _i=$((_i + 1))
  done
}

make_fixture_ariadne() {
  _dir=$fixtures/ariadne
  mkdir -p "$_dir/.ari/tasks" "$_dir/src"
  printf '{}\n' > "$_dir/.ari/config.json"
  _i=0
  while [ "$_i" -lt "$ari_tasks" ]; do
    _n=$(printf '%03d' "$_i")
    _id=task-$_n
    cat > "$_dir/.ari/tasks/$_id.md" <<EOF
---
title: "Task $_n"
pack: "basic"
scope: ["src/file-$_n.txt"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Task $_n is complete"
    checks: ["check"]
checks:
  check:
    run: "true"
invariants: []
budget:
  attempts: 3
---
Task $_n.
EOF
    cat > "$_dir/.ari/tasks/$_id.json" <<EOF
{
  "approvals": [],
  "attempts": 0,
  "base": null,
  "contractHash": null,
  "evidence": [],
  "gatesHash": null,
  "history": [
    {
      "at": "2027-01-01T00:00:00.000Z",
      "by": null,
      "detail": null,
      "stage": null,
      "type": "created"
    },
    {
      "at": "2027-01-01T00:00:01.000Z",
      "by": null,
      "detail": null,
      "stage": null,
      "type": "ready"
    }
  ],
  "id": "$_id",
  "journalStats": null,
  "knowledgeUsed": [],
  "lastFailure": null,
  "lockHashes": {},
  "notes": [],
  "question": null,
  "stage": 0,
  "stageTestHashes": {},
  "status": "ready"
}
EOF
    printf 'file %s\n' "$_n" > "$_dir/src/file-$_n.txt"
    _i=$((_i + 1))
  done
  git -C "$_dir" init -q -b main
  git -C "$_dir" add -A
  git -C "$_dir" commit -q -m "chore: fixture"
}

for cli in $selected_clis; do
  case $cli in
    atlas) make_fixture_atlas ;;
    sisyphus) make_fixture_sisyphus ;;
    hydra) make_fixture_hydra ;;
    argus) make_fixture_argus ;;
    ariadne) make_fixture_ariadne ;;
  esac
done

prepare_cwd() {
  _workload=$1
  case $_workload in
    *_version|*_help|hydra_status) run_cwd=$work/empty ;;
    atlas_profiles) run_cwd=$fixtures/atlas ;;
    sisyphus_roll) run_cwd=$fixtures/sisyphus ;;
    sisyphus_commits)
      _dest=$(mktemp -d "$work/runs/clone.XXXXXX")
      git clone -q --no-hardlinks "$fixtures/sisyphus" "$_dest/repo" > /dev/null || {
        echo "perf.sh: cannot clone the sisyphus fixture" >&2
        exit 1
      }
      run_cwd=$_dest/repo
      ;;
    argus_dry_run) run_cwd=$fixtures/argus ;;
    ariadne_task|ariadne_next|ariadne_verify) run_cwd=$fixtures/ariadne ;;
    *) echo "perf.sh: unknown workload $_workload" >&2; exit 2 ;;
  esac
}

clean_env() {
  /usr/bin/env -i \
    HOME="$HOME" TMPDIR="$TMPDIR" PATH="$work/tools:$original_path" LC_ALL=C NO_COLOR=1 TERM=dumb \
    XDG_CONFIG_HOME="$XDG_CONFIG_HOME" XDG_CACHE_HOME="$XDG_CACHE_HOME" \
    XDG_STATE_HOME="$XDG_STATE_HOME" XDG_DATA_HOME="$XDG_DATA_HOME" \
    ARI_UPDATE_CHECK=0 HYDRA_HOME="$hydra_home" \
    GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=protocol.allow GIT_CONFIG_VALUE_0=never \
    GIT_CONFIG_KEY_1=protocol.file.allow GIT_CONFIG_VALUE_1=user \
    GIT_TERMINAL_PROMPT=0 \
    "$@"
}

# The system date has no sub-second resolution, so perl's high-resolution clock times the child.
timing_perl='
use Time::HiRes qw(time);
my ($out, @cmd) = @ARGV;
my $t0 = time();
my $pid = fork();
if (!defined $pid) { exit 125; }
if ($pid == 0) {
  open(STDIN, "<", "/dev/null");
  open(STDOUT, ">", "/dev/null");
  open(STDERR, ">", "/dev/null");
  exec { $cmd[0] } @cmd;
  exit 127;
}
waitpid($pid, 0);
my $status = $?;
my $elapsed = time() - $t0;
my $code = ($status & 127) ? 128 + ($status & 127) : ($status >> 8);
open(my $fh, ">", $out) or exit 125;
printf $fh "%.6f %d\n", $elapsed, $code;
close $fh;
exit 0;
'

measure_one() {
  _kind=$1
  _cwd=$2
  _program=$3
  _workload=$4
  _outfile=$5
  _errfile=$6
  case $_workload in
    *_version) set -- --version ;;
    *_help) set -- --help --json ;;
    atlas_profiles) set -- profiles ;;
    sisyphus_roll) set -- roll --dry-run ;;
    sisyphus_commits) set -- version --from-commits ;;
    hydra_status) set -- status ;;
    argus_dry_run) set -- run --dry-run ;;
    ariadne_task) set -- task ;;
    ariadne_next) set -- next ;;
    ariadne_verify) set -- verify ;;
    *) echo "perf.sh: unknown workload $_workload" >&2; exit 2 ;;
  esac
  if [ "$_kind" = time ]; then
    (
      cd "$_cwd"
      clean_env "$perl_bin" -e "$timing_perl" "$_outfile" "$_program" "$@"
    )
  else
    (
      cd "$_cwd"
      _status=0
      clean_env "$time_bin" "$time_flag" -o "$_outfile" "$_program" "$@" > /dev/null 2> "$_errfile" || _status=$?
      exit "$_status"
    )
  fi
}

peak_kib_of() {
  if grep -q 'Maximum resident set size (kbytes):' "$1" 2>/dev/null; then
    awk '/Maximum resident set size \(kbytes\):/ { print $NF; exit }' "$1"
    return
  fi
  _bytes=$(awk '/maximum resident set size/ { print $1; exit }' "$1")
  [ -n "$_bytes" ] || { echo "perf.sh: cannot read peak memory from $1" >&2; exit 1; }
  awk -v b="$_bytes" 'BEGIN { printf "%d\n", (b + 1023) / 1024 }'
}

median_ms() {
  sort -n "$1" | awk '
    { value[NR] = $1 }
    END {
      if (NR == 0) { print "0.000"; exit }
      if (NR % 2 == 1) median = value[(NR + 1) / 2]
      else median = (value[NR / 2] + value[NR / 2 + 1]) / 2
      printf "%.3f\n", median * 1000
    }
  '
}

measure_peak_for() {
  _workload=$1
  _program=$2
  _label=$3
  prepare_cwd "$_workload"
  _stats=$work/times/peak-$_label-$_workload.stats
  _errs=$work/times/peak-$_label-$_workload.err
  if ! measure_one peak "$run_cwd" "$_program" "$_workload" "$_stats" "$_errs"; then
    echo "perf.sh: $_workload failed for $_label:" >&2
    cat "$_errs" >&2 || :
    exit 1
  fi
  peak_kib_of "$_stats"
}

# time_once <workload> <program> <label>: adds the seconds of one run to the times of the label.
time_once() {
  prepare_cwd "$1"
  _out=$work/times/time-$3-$1
  rm -f "$_out"
  measure_one time "$run_cwd" "$2" "$1" "$_out" ""
  [ -f "$_out" ] || { echo "perf.sh: $1 produced no timing for $3" >&2; exit 1; }
  read -r _seconds _code < "$_out"
  if [ "$_code" -ne 0 ]; then
    echo "perf.sh: $1 failed for $3 (exit $_code)" >&2
    exit 1
  fi
  echo "$_seconds" >> "$work/times/$3-$1.times"
}

workload_name() {
  case $1 in
    atlas_version) echo "atlas --version" ;;
    atlas_help) echo "atlas --help --json" ;;
    atlas_profiles) echo "atlas profiles" ;;
    sisyphus_version) echo "sisyphus --version" ;;
    sisyphus_help) echo "sisyphus --help --json" ;;
    sisyphus_roll) echo "sisyphus roll --dry-run" ;;
    sisyphus_commits) echo "sisyphus version --from-commits" ;;
    hydra_version) echo "hydra --version" ;;
    hydra_help) echo "hydra --help --json" ;;
    hydra_status) echo "hydra status" ;;
    argus_version) echo "argus --version" ;;
    argus_help) echo "argus --help --json" ;;
    argus_dry_run) echo "argus run --dry-run" ;;
    ariadne_version) echo "ariadne --version" ;;
    ariadne_help) echo "ariadne --help --json" ;;
    ariadne_task) echo "ariadne task" ;;
    ariadne_next) echo "ariadne next" ;;
    ariadne_verify) echo "ariadne verify" ;;
    *) echo "$1" ;;
  esac
}

workloads_for_cli() {
  case $1 in
    atlas) echo "atlas_version atlas_help atlas_profiles" ;;
    sisyphus) echo "sisyphus_version sisyphus_help sisyphus_roll sisyphus_commits" ;;
    hydra) echo "hydra_version hydra_help hydra_status" ;;
    argus) echo "argus_version argus_help argus_dry_run" ;;
    ariadne) echo "ariadne_version ariadne_help ariadne_task ariadne_next ariadne_verify" ;;
  esac
}

for cli in $selected_clis; do
  before_program=$(program_in "$before_dir" "$cli")
  after_program=$(program_in "$after_dir" "$cli")
  for workload in $(workloads_for_cli "$cli"); do
    before_peak=$(measure_peak_for "$workload" "$before_program" before)
    after_peak=$(measure_peak_for "$workload" "$after_program" after)
    run=0
    while [ "$run" -lt "$runs" ]; do
      time_once "$workload" "$before_program" before
      time_once "$workload" "$after_program" after
      run=$((run + 1))
    done
    before_ms=$(median_ms "$work/times/before-$workload.times")
    after_ms=$(median_ms "$work/times/after-$workload.times")
    printf '%s\t%s\t%s\t%s\t%s\n' "$(workload_name "$workload")" "$before_ms" "$after_ms" "$before_peak" "$after_peak" >> "$results"
  done
done

awk -F '\t' '
  BEGIN {
    printf "%-32s %11s %11s %12s %12s\n", "Workload", "Before ms", "After ms", "Before KiB", "After KiB"
  }
  {
    printf "%-32s %11s %11s %12s %12s\n", $1, $2, $3, $4, $5
  }
' "$results"
