---
title: "Resolve what a shell command names before asking a person"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/shell-*.ts
  - packages/ariadne/src/services/hooks/write-policy.ts
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/hooks/projects.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/tests/hooks/shell-mentions*.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/tests/cli/run-unattended.test.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - test-setup.ts
  - .ari/designs/resolve-what-a-shell-command-names-before-asking.md
lock:
  - packages/ariadne/tests/hooks/shell.test.ts
  - packages/ariadne/tests/hooks/projects.test.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/hooks/waiting.test.ts
  - packages/ariadne/tests/cli/hooks.test.ts
  - packages/ariadne/tests/cli/hook-expiry.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/cli/import-surface.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
depends: [harden-model-names-the-review-copy-and-the]
criteria:
  - id: "AC-1"
    text: "In a repository with an active task the before-shell hook allows each of these, which ask today, as hook-level cases in tests/hooks/shell-mentions.test.ts: a probe test written with cat > $S/x.test.ts <<'EOF' whose body names .ari/knowledge/ and .ari/tasks/<id>.json in plain paths and in template literals such as `.ari/tasks/${id}.md` and `${repo.root}/.ari/tasks/${id}.json`, once with S a literal scratch path, once with a variable that ari does not know, and once followed on the same line by bun test $S/x.test.ts; a fixture repository built with S=$(mktemp -d <scratch>/gitexp-XXXX) && cd $S && git init -q r && cd r && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json, one built after cd \"$(mktemp -d)\", and one that copies .ari/config.json into a scratch directory with mkdir -p $S/r/.ari && cp; a python3 heredoc that rewrites .ari/designs/<id>.md, one that names os.path.join('.ari/designs', name), and a node -e that rewrites .ari/tasks/<id>.md; sed -i on $S/probe.test.ts whose s command names .ari/knowledge/; a python3 write after an unconditional cd to an existing scratch directory; and grep, sed -n '1,40p', find without actions and a git commit whose message names .ari through \"$(cat <<'EOF' … EOF)\" or backticks inside single quotes, each beside an unresolved write elsewhere"
    checks: [mentions]
  - id: "AC-2"
    text: "The hook still asks when a write that ari does not resolve meets a name that resolves to the .ari directory of a project with an active task or a fault, to a path in it other than .ari/tasks/*.md and .ari/designs/**, or to a locked file: a python3 heredoc that opens .ari/tasks/<id>.json for writing, python3 -c that reads .ari/config.json, a python3 heredoc that globs .ari/tasks/*.json, cat .ari/tasks/<id>.json piped into python3 -c, a heredoc that cat pipes into python3, an unquoted heredoc whose $(…) runs python3, bash <<< 'rm -rf .ari'; rm, cp, a redirection, dd, jq and node -e whose .ari path follows $(…), backticks or ${…}, and a .ari path after r+', an unknown variable or a {placeholder}; a relative .ari path after cd \"$(git rev-parse --show-toplevel)\", a write after cd \"$(git rev-parse --show-toplevel)/.ari/tasks\", after cd .ari/tasks, or after cd .ari/designs that names ../tasks/x.json; os.path.join(root, '.ari', …) and bash -c 'cd \"$(git rev-parse --show-toplevel)\" && rm -f .ari/tasks/x.json' run from src; a write after a cd that may not have run (after test -d … &&, inside then … fi, or before || true to a missing directory); a script that cat writes and python3 or bash runs on the same line, a list that git ls-files writes and xargs rm < or a while read loop reads, and git ls-files .ari | tee >(xargs rm); a path that a command substitution prints into a variable, an echo \"$(…)\" that hides an interpreter, a sed s command with the e or w flag, a locked file named after pushd, and an absolute path into another repository with an active task, also from a directory outside every project; the state reason names the resolved path and the writer and suggests 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq and the editor tool, the locked-file reason names the file and the task that locks it, and with ARI_RUN set the same commands are denied with the same reasons"
    checks: [mentions, mention-text]
  - id: "AC-3"
    text: "cp x .ari/tasks/<id>.json is still denied with the reason that before-edit gives, every plain write and every people-only refusal keeps its decision (here-documents and here-strings included), every ask case of tests/hooks/shell.test.ts keeps asking (among them echo x < src/locked.ts > /dev/stdin and cp -t src docs/locked.ts src/locked.ts, because < inputs and the operands of cp -t count), and tests/hooks/shell.test.ts, tests/hooks/projects.test.ts, tests/hooks/people-only.test.ts, tests/cli/hooks.test.ts and tests/cli/hook-expiry.test.ts pass unchanged, the in-process hook suites also with ARI_RUN set in the environment that runs them"
    checks: [mentions, shell-unchanged, shell-in-run]
  - id: "AC-4"
    text: "The Rules part of the session start holds the line \"- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/.\" directly after the scope line in an interactive session and directly after the 'Work only on the active task' line inside an unattended run; tests/helpers/session-text.ts and tests/cli/run-unattended.test.ts pin it, and the managed AGENTS.md block is unchanged"
    checks: [session-text, mention-text, drift]
  - id: "AC-5"
    text: "docs/design.md (rule 3 of What the shell hook is for, including the deny inside an unattended run, the list of what the hook does not analyse, and the five fixed rules of the session start), docs/reference.md (the before-shell row, the unattended paragraph and the session-start text, including the new line) and README.md (five fixed rules) describe the new rule and line, packages/ariadne/AGENTS.md names the place and name tracking of rule 3 as the bounded exception to the literal-only rule, tests/hooks/shell-mentions-text.test.ts reads them back, and the command drift test passes"
    checks: [mention-text, drift]
checks:
  mentions:
    run: bun test packages/ariadne/tests/hooks/shell-mentions.test.ts --timeout 30000
    expect: pass
    timeout: 600
  mention-text:
    run: bun test packages/ariadne/tests/hooks/shell-mentions-text.test.ts --timeout 30000
    expect: pass
    timeout: 300
  shell-unchanged:
    run: bun test packages/ariadne/tests/hooks/shell.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/cli/hook-expiry.test.ts --timeout 30000
    expect: pass
    timeout: 900
  shell-in-run:
    run: ARI_RUN=check bun test packages/ariadne/tests/hooks/shell.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/shell-mentions.test.ts --timeout 30000
    expect: pass
    timeout: 900
  session-text:
    run: bun test packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/waiting.test.ts packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/import-surface.test.ts --timeout 30000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The shell hook asks a person whenever a command holds a write that ari cannot resolve and the text `.ari` appears anywhere in it: in a heredoc fed to cat, in a sed script, in a path into a scratch fixture repository. One unattended workflow run raised about 40 such prompts and none of them touched ari's state; a headless `claude -p` session loses each of those commands, and an ask's reason never reaches the model. This task makes rule 3 resolve each name first. A name counts only when it lands on the `.ari` directory, on a path in it that agents may not write, or on a locked file, of a project with an active task or a fault. Rule 3 follows literal `cd`, `pushd` and `popd`, `$PWD`, and names assigned in the same command line to a literal path or to `mktemp`, and keeps both directories when a move may not have happened. It reads the arguments and here-documents of reading commands, the sources of a plain `cp`, and plain sed `s` scripts, as data, unless the same line pipes, runs or reads what they produce. It stays conservative where it cannot tell: a prefix that is not a plain path, an unknown directory, and code run from a subdirectory are read against the project root. Inside an unattended run rule 3 denies with the same reason instead of asking. Rules 1, 2 and 4 do not change. The reason names the path and the alternative, and the session start tells agents how to read ari's state.

Verify with the hook-level cases in tests/hooks/shell-mentions.test.ts: the five kinds from the evidence (kinds 2 to 5 allow, kind 1 asks with the advice), the must-ask interpreter heredoc that writes `.ari/tasks/<id>.json`, the substitution-prefix and subdirectory cases, and the must-deny `cp x .ari/tasks/<id>.json`; the existing hook tests stay locked and green, also with `ARI_RUN` set.
