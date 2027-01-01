#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

perf=$repository/scripts/perf.sh
before=$scratch/before
after=$scratch/after
mkdir -p "$before" "$after"

fake_program() {
  dir=$1
  name=$2
  tag=$3
  place "$dir/$name" 755 <<EOF
#!/bin/sh
{
  printf '%s %s' '$tag' '$name'
  for a in "\$@"; do printf ' [%s]' "\$a"; done
  printf ' cwd=[%s] home=[%s] hydra=[%s]\n' "\$PWD" "\$HOME" "\${HYDRA_HOME:-}"
} >> "$scratch/calls"
case $name in
  atlas)
    case "\$1" in
      --version) printf 'atlas 1.0\n' ;;
      --help) printf '{}\n' ;;
      profiles) [ -f .atlas/config.json ] || exit 1 ;;
    esac
    ;;
  sisyphus)
    case "\$1" in
      --version) printf 'sisyphus 1.0\n' ;;
      --help) printf '{}\n' ;;
      roll) [ -f .sisyphus/config.json ] && [ -d .sisyphus/stones ] || exit 1 ;;
      version) [ -d .git ] && [ -f .sisyphus/config.json ] || exit 1 ;;
    esac
    ;;
  hydra)
    case "\$1" in
      --version) printf 'hydra 1.0\n' ;;
      --help) printf '{}\n' ;;
      status) [ -f "\$HYDRA_HOME/config.json" ] || exit 1 ;;
    esac
    ;;
  argus)
    case "\$1" in
      --version) printf 'argus 1.0\n' ;;
      --help) printf '{}\n' ;;
      run) [ -f .argus/config.json ] || exit 1 ;;
    esac
    ;;
  ariadne)
    case "\$1" in
      --version) printf 'ariadne 1.0\n' ;;
      --help) printf '{}\n' ;;
      task|next|verify) [ -d .ari/tasks ] || exit 1 ;;
    esac
    ;;
esac
exit 0
EOF
}

for side in before after; do
  for cli in atlas sisyphus hydra argus ariadne; do
    fake_program "$scratch/$side" "$cli" "$side"
  done
done

it "compares every CLI and prints the median time and peak memory in one table"
: > "$scratch/calls"
run env PERF_RUNS=2 PERF_ATLAS_PROFILES=2 PERF_SISYPHUS_PACKAGES=2 PERF_SISYPHUS_STONES=1 \
  PERF_SISYPHUS_COMMITS=2 PERF_HYDRA_RUNNERS=2 PERF_ARGUS_FILES=2 PERF_ARIADNE_TASKS=2 \
  sh "$perf" "$before" "$after"
same "exit code with [$told]" "$status" 0
same "stderr" "$told" ""
has "table header" "$said" "Workload"
has "time header" "$said" "Before ms"
has "after header" "$said" "After ms"
has "memory header" "$said" "Before KiB"
has "after memory header" "$said" "After KiB"
for row in "atlas --version" "atlas --help --json" "atlas profiles" \
  "sisyphus --version" "sisyphus --help --json" "sisyphus roll --dry-run" "sisyphus version --from-commits" \
  "hydra --version" "hydra --help --json" "hydra status" \
  "argus --version" "argus --help --json" "argus run --dry-run" \
  "ariadne --version" "ariadne --help --json" "ariadne task" "ariadne next" "ariadne verify"; do
  has "row $row" "$said" "$row"
done
same "table lines" "$(printf '%s\n' "$said" | wc -l | tr -d ' ')" 19
bad=$(printf '%s\n' "$said" | awk 'NR > 1 {
  before_ms = substr($0, 34, 11) + 0
  after_ms = substr($0, 46, 11) + 0
  before_kib = substr($0, 58, 12) + 0
  after_kib = substr($0, 71, 12) + 0
  if (before_ms <= 0 || after_ms <= 0 || before_kib <= 0 || after_kib <= 0) print NR
}')
same "numeric cells" "$bad" ""

calls=$(cat "$scratch/calls")
has "before atlas" "$calls" "before atlas [profiles]"
has "after atlas" "$calls" "after atlas [profiles]"
has "sisyphus clone" "$calls" "before sisyphus [version] [--from-commits]"
has "hydra home" "$calls" "after hydra [status]"
has "argus fixture" "$calls" "before argus [run] [--dry-run]"
has "ariadne tasks" "$calls" "after ariadne [verify]"
lacks "the real home" "$calls" "home=[$scratch/home]"
has "temporary home" "$calls" "home=[$scratch/tmp/r5n-perf."
has "temporary cwd" "$calls" "cwd=[$scratch/tmp/r5n-perf."
same "the peak of each program, then runs that alternate" "$(sed -n 's/ atlas \[profiles\].*//p' "$scratch/calls" | tr '\n' ' ')" "before after before after before after "
home_path=$(sed -n 's/.* home=\[\([^]]*\)\].*/\1/p' "$scratch/calls" | head -n 1)
[ -n "$home_path" ] || wrong "no home path was logged"
[ ! -e "$home_path" ] || wrong "the temporary home $home_path was not removed"

it "measures only the CLI it is given"
: > "$scratch/calls"
run env PERF_RUNS=1 PERF_ATLAS_PROFILES=2 sh "$perf" "$before" "$after" atlas
same "exit code with [$told]" "$status" 0
has "atlas version" "$said" "atlas --version"
has "atlas workload" "$said" "atlas profiles"
lacks "another CLI" "$said" "sisyphus"
same "table lines" "$(printf '%s\n' "$said" | wc -l | tr -d ' ')" 4
lacks "another program called" "$(cat "$scratch/calls")" "sisyphus"

it "refuses a missing directory, a missing program and an unknown CLI"
run sh "$perf"
same "no arguments" "$status" 2
has "usage" "$told" "usage: perf.sh <before> <after> [<cli>]"
run sh "$perf" "$scratch/absent" "$after"
same "missing directory" "$status" 2
has "directory named" "$told" "no directory"
run sh "$perf" "$before" "$after" nope
same "unknown CLI" "$status" 2
has "clis named" "$told" "clis: atlas sisyphus hydra argus ariadne"
mkdir -p "$scratch/empty-bin"
run sh "$perf" "$scratch/empty-bin" "$after" atlas
same "missing program" "$status" 2
has "program named" "$told" "no program for atlas"
run env PERF_RUNS=0 sh "$perf" "$before" "$after" atlas
same "zero runs" "$status" 2
has "runs refused" "$told" "PERF_RUNS must be a positive integer"

finish
