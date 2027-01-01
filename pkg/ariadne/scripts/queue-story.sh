# The words of the stories about 'ari run --all': `run_queue/story_tests.blood` runs a story behind them in an
# empty home, and `queue-story.pl` takes out of what it prints whatever differs from run to run.
# "$HOME/bin/ari" is the ari that the story is about.
set -eu
printf '[user]\n\tname = Story\n\temail = story@example.com\n' >"$HOME/.gitconfig"
export ARI_UPDATE_CHECK=0 NO_COLOR=1
GIT=$(command -v git)
export PATH="$HOME/bin:$PATH"
LOOKS=1200

# put <path>: writes the standard input to a file of the project.
put() {
  mkdir -p "$(dirname "$1")"
  cat >"$1"
}

# commit <subject>: commits everything.
commit() {
  git add -A
  git commit -qm "$1"
}

# settings <members>: the configuration, whose agent `queue` runs "$HOME/agent.sh" with the prompt. The reviewer
# `critic` runs "$HOME/critic.sh"; it reviews once a story gives REVIEWED to this. A place for the worktrees outside
# the home is refused, because ari would work there.
settings() {
  case "$1" in
    *'"worktrees":"'*)
      trees=${1#*'"worktrees":"'}
      case "${trees%%\"*}" in
        "$HOME"/*/../* | ../../*) echo 'a story keeps its worktrees below its home'; exit 70 ;;
        "$HOME"/* | [!/]* | '') ;;
        *) echo 'a story keeps its worktrees below its home'; exit 70 ;;
      esac
      ;;
  esac
  put .ari/config.json <<SETTINGS
{"agents":{"queue":{"command":["sh","-eu","$HOME/agent.sh","{prompt}"]},"critic":{"command":["sh","-eu","$HOME/critic.sh","{prompt}"],"roles":["review"]}},"routing":{"default":"queue"}$1}
SETTINGS
}
REVIEWED=',"review":{"agent":"critic","command":null}'

# agent <script>: what the agent does. "$id" is its task and "$1" its prompt. `lead` writes the number of its process
# group to "$HOME/<task>.leader", and `hold <name>` waits for "$HOME/<name>", two minutes at most, so that no agent
# outlives a story that failed. "$n" counts the turns of the story. `end_run <signal>` signals the run of the turn once
# its lease names the agent, and `end_worker <signal>` the ari that started the agent.
#
# Agents that work at once wait for each other: `say <word>` adds "<task> <word>" to "$HOME/order", `heard <task> <word>`
# waits for that line, `landed <task>` until its file is on the branch of the run, and `stands <task> <state>` until its
# lease has that state.
agent() {
  cat >"$HOME/agent.sh" <<AGENT
id=\$(basename "\$PWD")
lead() { echo \$\$ >"$HOME/lead.\$id"; mv "$HOME/lead.\$id" "$HOME/\$id.leader"; }
hold() { looks=0; until [ -e "$HOME/\$1" ]; do looks=\$((looks + 1)); if [ "\$looks" -ge $LOOKS ]; then echo "the file \$1 did not appear within 120 seconds" >&2; return 1; fi; sleep 0.1; done; }
awaits() { looks=0; until "\$@" 2>/dev/null; do looks=\$((looks + 1)); [ "\$looks" -lt $LOOKS ] || { echo "this does not happen: \$*" >&2; exit 70; }; sleep 0.1; done; }
say() { echo "\$id \$1" >>"$HOME/order"; }
heard() { awaits grep -qx "\$1 \$2" "$HOME/order"; }
landed() { awaits '$GIT' -C "$HOME/project" cat-file -e "ari/integration:\$1/file.txt"; }
stands() { awaits grep -q "\"state\": *\"\$2\"" "$HOME/project/.git/ari/run/tasks/\$1.json"; }
noted() { looks=0; until grep -Eq "\"pgid\": ?\$\$(,|\\$)" "$HOME/project/.git/ari/run/tasks/\$id.json"; do looks=\$((looks + 1)); [ "\$looks" -lt $LOOKS ] || { echo "the lease of \$id names no process group" >&2; return 1; }; sleep 0.05; done; }
end_run() { noted; "$HOME/bin/end-run" "\$1"; }
end_worker() { noted; [ "\$PPID" -gt 1 ] && kill "-\$1" "\$PPID"; }
printf '%s %s\n' "\$id" "\$ARI_RUN" >>"$HOME/turns"
n=\$(grep -c . "$HOME/turns")
printf '%s\n=== turn ===\n' "\$1" >>"$HOME/prompts"
$1
AGENT
}

# notified [<members of run.notify> [<members of run>]]: the part of the configuration that lets ari run
# "$HOME/notify.sh". notifier <script>: what stands there. It runs the script, with the event in "$event", and then adds
# the event to "$HOME/events"; it reaches nobody. notices: what it was told, and what still waits.
notified() { printf ',"run":{"notify":{"command":["sh","-eu","%s/notify.sh"]%s}%s}' "$HOME" "${1:+,$1}" "${2:+,$2}"; }
notifier() {
  cat >"$HOME/notify.sh" <<NOTIFIER
event=\$(cat)
hold() { looks=0; until [ -e "$HOME/\$1" ]; do looks=\$((looks + 1)); if [ "\$looks" -ge $LOOKS ]; then echo "the file \$1 did not appear within 120 seconds" >&2; return 1; fi; sleep 0.1; done; }
$1
printf '%s\n' "\$event" >>"$HOME/events"
NOTIFIER
}
notices() {
  [ ! -e "$HOME/events" ] || told events cat "$HOME/events"
  [ ! -e .git/ari/run/notify.json ] || told waiting cat .git/ari/run/notify.json
}
# tried_long_ago: every event that waits was tried so long ago that its next try is due.
tried_long_ago() {
  sed -E 's/("lastAttempt": ?)"[^"]*"/\1"2026-01-05T10:00:00.000Z"/' .git/ari/run/notify.json >"$HOME/older"
  cat "$HOME/older" >.git/ari/run/notify.json
}
notify_logs() { for log in .git/ari/run/logs/*/notify.log; do [ ! -e "$log" ] || told "$log" cat "$log"; done; }

WORK='mkdir -p "$id"; echo done >"$id/file.txt"'
# The first turn leaves a part of the work and waits for "$HOME/release"; a turn after an interrupted one does the work.
HELD='lead; case "$1" in *"was interrupted before ari checked it"*) ;; *) mkdir -p "$id"; echo partial >"$id/partial.txt"; : >"$HOME/$id.started"; hold release ;; esac; '"$WORK"
# In a stage named design the agent writes the design of its task.
DESIGN='case "$1" in *"Current stage: design."*) mkdir -p .ari/designs; sed "s/<id>/$id/" "$HOME/design.md" >".ari/designs/$id.md"; exit 0 ;; esac'


# ready <id> [<line of the contract>..]: a task that is ready. Its check looks for <id>/file.txt.
ready() {
  id=$1
  shift
  {
    printf -- '---\ntitle: "%s"\n' "$id"
    has_pack= has_scope= has_checks=
    for line in "$@"; do
      printf '%s\n' "$line"
      case "$line" in pack:*) has_pack=1 ;; scope:*) has_scope=1 ;; checks:*) has_checks=1 ;; esac
    done
    [ -n "$has_pack" ] || echo 'pack: "basic"'
    [ -n "$has_scope" ] || printf 'scope: ["%s/**"]\n' "$id"
    [ -n "$has_checks" ] || printf 'criteria:\n  - id: "AC-1"\n    text: "%s/file.txt exists"\n    checks: [exists]\nchecks:\n  exists:\n    run: "ls %s/file.txt"\n' "$id" "$id"
    printf -- '---\n%s\n' "Write $id/file.txt."
  } | put ".ari/tasks/$id.md"
  put ".ari/tasks/$id.json" <<RECORD
{
  "approvals": [],
  "attempts": 0,
  "base": null,
  "contractHash": null,
  "evidence": [],
  "gatesHash": null,
  "history": [
    { "at": "2026-01-05T10:00:00.000Z", "by": null, "detail": null, "stage": null, "type": "created" },
    { "at": "2026-01-05T10:00:01.000Z", "by": null, "detail": null, "stage": null, "type": "ready" }
  ],
  "id": "$id",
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
RECORD
}

# person trust | approve <id> | answer <id> <text> | accept <id> <reason>: what a person decides about the checkout that
# is the working directory; accept takes a changed contract. "$HOME/bin/person" calls the function of the service for it, because ari itself asks at a terminal.
# It also does what a watch does between two passes: `person watched [diverged]` prints what the watch looks at, and
# `person delivers` sends what is due.

# git_with <script>: from now on "$HOME/bin/git" stands before git. It notes each command in "$HOME/calls" and runs
# the script, which may end it, or kill ari, whose number is $PPID. `once <name>` is true for one command only, and
# `hold <name>` waits as an agent does.
git_with() {
  cat >"$HOME/meddle.sh" <<MEDDLE
once() { mkdir "$HOME/once-\$1" 2>/dev/null; }
hold() { looks=0; until [ -e "$HOME/\$1" ]; do looks=\$((looks + 1)); if [ "\$looks" -ge $LOOKS ]; then echo "the file \$1 did not appear within 120 seconds" >&2; return 1; fi; sleep 0.1; done; }
kill_parent() { [ "\$PPID" -gt 1 ] && kill -9 "\$PPID"; }
$1
MEDDLE
  cat >"$HOME/bin/git" <<SHIM
#!/bin/sh
printf '%s\t%s\n' "\$PWD" "\$*" >>"$HOME/calls"
GIT='$GIT'
. "$HOME/meddle.sh"
exec "\$GIT" "\$@"
SHIM
  chmod 755 "$HOME/bin/git"
}

# edit <path> <field>=<JSON>..: sets fields of a file of ari, each at the first place that names it.
edit() {
  path=$1
  shift
  perl -0pe 'BEGIN { @fields = map { [split /=/, $_, 2] } splice(@ARGV, 1) } for my $f (@fields) { s/("\Q$f->[0]\E": ?)(?:"[^"]*"|null|-?\d+|\{[^{}]*\})/$1$f->[1]/ }' "$path" "$@" >"$HOME/edited"
  cat "$HOME/edited" >"$path"
}

# project [<members of the configuration>]: a new repository on the branch main. "$HOME/bin/end-run <signal>" signals
# the run that holds its lock.
project() {
  cat >"$HOME/bin/end-run" <<'END_RUN'
#!/bin/sh
run=$(sed -n 's/.*"pid": *\([0-9]*\).*/\1/p' "$HOME/project/.git/ari/run/lock.json")
[ "$run" -gt 1 ] && kill "-$1" "$run"
END_RUN
  chmod 755 "$HOME/bin/end-run"
  mkdir -p "$HOME/project"
  cd "$HOME/project"
  git init -q -b main
  echo '# fixture' >README.md
  echo "echo '{\"verdict\":\"pass\",\"findings\":[]}'" >"$HOME/critic.sh"
  {
    printf '# <id>\n'
    for section in Problem Context Options Decision; do printf '\n## %s\nText about it.\n' "$section"; done
    printf '\n## Acceptance criteria\n- AC-1: <id>/file.txt exists\n'
    for section in Scope 'Risks and open questions'; do printf '\n## %s\nText about it.\n' "$section"; done
  } >"$HOME/design.md"
  settings "${1:-}"
  commit first
  person trust
}

# INTO, for perl with <out> <err> <program> [<word>..]: becomes the program, with its outputs in these files. A shell
# must not open them for a program that a story kills, because the sh of Linux then writes "Killed" there.
INTO='open(STDOUT, q(>), shift) && open(STDERR, q(>), shift) or exit 125; exec { $ARGV[0] } @ARGV; exit 126'

# ari <word>..: runs ari and prints both its outputs and its exit code.
ari() {
  printf '$ ari %s\n' "$*"
  code=0
  (perl -e "$INTO" "$HOME/out" "$HOME/err" "$HOME/bin/ari" "$@" || exit $?) 2>/dev/null || code=$?
  cat "$HOME/out"
  [ ! -s "$HOME/err" ] || sed 's/^/! /' "$HOME/err"
  echo "= $code"
}

# begin <name> <word>..: starts ari, whose number goes to "$HOME/<name>.pid"; end <name> waits for it. With APART=1
# ari leads a process group of its own.
begin() {
  name=$1
  shift
  printf '$ ari %s &\n' "$*"
  rm -f "$HOME/$name.code" "$HOME/$name.pid" "$HOME/$name.err"
  (
    code=0
    perl -e '$SIG{INT} = $SIG{QUIT} = q(DEFAULT); setpgrp(0, 0) if $ENV{APART}; open(F, q(>), shift); print F $$; close F; '"$INTO" "$HOME/$name.pid" "$HOME/$name.out" "$HOME/$name.err" "$HOME/bin/ari" "$@" || code=$?
    echo "$code" >"$HOME/$name.new"
    mv "$HOME/$name.new" "$HOME/$name.code"
  ) 2>/dev/null &
}
end() {
  there "$HOME/$1.code"
  printf '. %s\n' "$1"
  cat "$HOME/$1.out"
  [ ! -s "$HOME/$1.err" ] || sed 's/^/! /' "$HOME/$1.err"
  echo "= $(cat "$HOME/$1.code")"
}

# meets <command>..: waits until the command succeeds, a minute at most; there <path>: until the file is there.
meets() {
  looks=0
  until "$@" 2>/dev/null; do
    looks=$((looks + 1))
    [ "$looks" -lt "$LOOKS" ] || { echo "this does not happen: $*"; exit 70; }
    sleep 0.05
  done
}
there() { meets test -e "$1"; }
# said <name> <text> [<count>]: waits until the ari that `begin <name>` started has written the text that often to its
# error output.
says() { [ "$(grep -cF "$2" "$HOME/$1.err")" -ge "${3:-1}" ]; }
said() { meets says "$@"; }

# one <signal> <file> and group <signal> <file>: signal the process, or its group, whose number the file below the
# home holds. Only a story writes these files, and a number below 2 is refused. The signal 0 only asks.
one() { perl -e 'my ($s, $p) = @ARGV; open(my $f, q(<), $p) or exit 2; my $n = <$f> // q(); $n =~ /^(\d+)$/ && $1 > 1 or exit 2; exit !kill($s, $1)' "$1" "$HOME/$2"; }
group() { perl -e 'my ($s, $p) = @ARGV; open(my $f, q(<), $p) or exit 2; my $n = <$f> // q(); $n =~ /^(\d+)$/ && $1 > 1 or exit 2; exit !kill($s, -$1)' "$1" "$HOME/$2"; }
one_is_gone() { ! one 0 "$1"; }
# A group is gone when the system knows none of that number, as for ari: macOS refuses the signal, instead of not finding
# the group, as long as one of its processes has ended and nobody has collected it.
group_is_gone() { perl -e 'open(my $f, q(<), shift) or exit 0; my $n = <$f> // q(); $n =~ /^(\d+)$/ && $1 > 1 or exit 0; exit(kill(0, -$1) || !$!{ESRCH})' "$HOME/$1"; }
one_gone() { meets one_is_gone "$1"; }
group_gone() { meets group_is_gone "$1"; }
lives() { if group 0 "$1.leader"; then echo "the agent of $1 lives"; else echo "the agent of $1 is gone"; fi; }

# stranger <name>: a process that has nothing to do with ari, whose number goes to the file of that name.
stranger() { (sleep 170 >/dev/null & echo $! >"$HOME/$1") 2>/dev/null; }

# kill_ari <name>: ends the ari that `begin <name>` started as a crash would.
kill_ari() {
  one KILL "$1.pid"
  end "$1"
}

# recorded <id>: waits until ari wrote down the process group of the agent that works on the task, a new one at every
# call; recorded_owner does the same for an ari run without the queue, in the checkout of that name.
names_group() {
  [ -s "$HOME/$1.leader" ] && ! cmp -s "$HOME/$1.leader" "$HOME/$1.known" &&
    grep -Eq "\"pgid\": ?$(cat "$HOME/$1.leader")(,|\$)" "$2"
}
known_group() { meets names_group "$1" "$2"; cp "$HOME/$1.leader" "$HOME/$1.known"; }
recorded() { known_group "$1" ".git/ari/run/tasks/$1.json"; }
recorded_owner() { known_group "$1" .git/ari/run-owner.json; }

# over <id>: waits until the agent that the lease of the task names is gone, with everything that it started. An agent that
# ended its ari takes a moment to end itself, and ari does another thing with one that is still there.
over() { sed -n 's/.*"pgid": *\([0-9]*\).*/\1/p' ".git/ari/run/tasks/$1.json" >"$HOME/$1.over" 2>/dev/null || return 0; group_gone "$1.over"; }

# newest_says <text>: whether the report of the newest run holds the text.
newest_says() { grep -q "$1" "$(ls .git/ari/run/reports/*.json | tail -1)"; }

# killed_after <pattern>: what git does, for `git_with`, so that ari dies right after it wrote the result of a turn
# into the record of the task a: the agent has ended, and the record matches the pattern.
killed_after() {
  printf '%s' 'case "$*" in *write-tree*) if grep -Eq "\"exited\": ?true" "$HOME/project/.git/ari/run/tasks/a.json" 2>/dev/null && grep -Eq '"'$1'"' "$PWD/.ari/tasks/a.json" 2>/dev/null && once settled; then kill_parent; exit 1; fi ;; esac'
}

# told <label> <command>..: what a command prints, below a label.
told() {
  echo "-- $1"
  shift
  "$@" || echo "= $?"
}

leases() {
  for lease in .git/ari/run/tasks/*.json; do [ ! -e "$lease" ] || { echo "$lease"; cat "$lease"; }; done
}
run_files() { [ ! -d .git/ari/run ] || (cd .git/ari/run && find . -type f | LC_ALL=C sort); }
# ledgers: the turns files of all runs; modes: who may read what a run leaves.
ledgers() { for ledger in .git/ari/run/turns/*.jsonl; do told "$ledger" cat "$ledger"; done; }
modes() { (cd .git/ari/run && find . | LC_ALL=C sort | perl -ne 'chomp; printf "%04o %s\n", (lstat($_))[2] & 07777, $_'); }
# worker_files: what the workers of all runs wrote; worker_of <id>: the number of the worker of a task, for `one`.
worker_files() { for file in .git/ari/run/workers/*/*; do case "$file" in *.log) told "$file" sed 's/^/! /' "$file" ;; *) told "$file" cat "$file" ;; esac; done; }
worker_of() { perl -MJSON::PP -0ne 'print decode_json($_)->{pid}' ".git/ari/run/tasks/$1.json" >"$HOME/$1.worker"; }
worktrees() { git worktree list --porcelain | grep '^worktree \|^branch \|^detached\|^locked'; }

# state: everything that a run leaves behind.
state() {
  told branches git for-each-ref --format='%(refname) %(objectname) %(subject)' refs/heads refs/ari
  if git show-ref --quiet --verify refs/heads/ari/integration; then
    told commits git log --reverse --stat=200 --format='%H%n%s%n%b' main..refs/heads/ari/integration --
  fi
  told worktrees worktrees
  told leases leases
  told files run_files
  told checkout git status --short --ignored
}
# forbidden: the commands of git that ari must never use.
forbidden() { told forbidden grep -E '	(.* )?(push|fetch|pull)( |$)|--no-verify|worktree remove.* (--force|-f)( |$)' "$HOME/calls"; }
turns() {
  [ ! -e "$HOME/turns" ] || told turns cat "$HOME/turns"
  [ ! -e "$HOME/prompts" ] || told "how the turns begin" sed -n '1p; /^=== turn ===$/{n;p;}; /was interrupted before ari checked it/p; /failed (attempt /p; /^Current stage/p' "$HOME/prompts"
}
