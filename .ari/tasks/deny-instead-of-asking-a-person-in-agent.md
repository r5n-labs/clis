---
title: "Deny instead of asking a person in agent hooks"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/hooks/shell-policy.ts
  - packages/ariadne/src/services/hooks/shell-mentions.ts
  - packages/ariadne/src/services/hooks/types.ts
  - packages/ariadne/src/services/hooks/adapters.ts
  - packages/ariadne/src/services/hooks/projects.ts
  - packages/ariadne/src/services/hooks/active.ts
  - packages/ariadne/tests/hooks/never-ask.test.ts
  - packages/ariadne/tests/cli/hook-expiry.test.ts
  - packages/ariadne/tests/cli/hooks.test.ts
  - packages/ariadne/tests/hooks/shell.test.ts
  - packages/ariadne/tests/hooks/projects.test.ts
  - packages/ariadne/tests/hooks/shell-mentions.test.ts
  - packages/ariadne/tests/hooks/shell-mentions-text.test.ts
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/services/hooks/registry.ts
  - packages/ariadne/src/services/hooks/write-policy.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "When a `before-edit` or `before-shell` decision is not ready within the 20-second `DECISION_LIMIT_MILLISECONDS`, the hook answers `{ kind: \"deny\" }` with `expired: true` and the unchanged warning `ari hook ran out of time`; the reason is exactly `ari could not check this in time; retry the command` for `before-shell` and `ari could not check this in time; retry the edit` for `before-edit`. It never allows on a timeout. tests/cli/hook-expiry.test.ts drives `ari hook claude before-shell` with a `git` that sleeps and asserts the exact Claude Code answer `{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'ari could not check this in time; retry the command' } }`, exit 0 and no live git process; tests/hooks/projects.test.ts asserts with fake timers that `evaluateHook` returns `{ decision: { kind: 'deny' }, expired: true }` for `before-shell`, and tests/hooks/never-ask.test.ts asserts the `before-edit` reason the same way."
    checks: [hooks, expiry]
  - id: "AC-2"
    text: "A `before-edit` payload without a path and a `before-shell` payload without a command, inside an ari project, are denied (outside one they are still allowed) with exactly `ari found no file path in the hook payload; retry the edit with your editor tool and a literal file path` and `ari found no command in the hook payload; retry the command`. tests/cli/hooks.test.ts turns its Claude Code edit-without-a-path case into a deny with that reason, and tests/hooks/never-ask.test.ts asserts both reasons through `evaluateHook` and that a payload without a command outside any repository still allows."
    checks: [hooks, cli]
  - id: "AC-3"
    text: "Rule 3 of the shell hook (an unresolved write that names ari's protected files or a locked file) always denies, with or without `ARI_RUN`, so `shell-policy.ts` no longer reads `insideRun`. Its reasons drop the 'ask a person' clause and become exactly `the command names <path>, which only ari writes, and ari does not resolve what its '<writer>' writes; read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change a design or a contract with your editor tool` and `the command names <path>, which task \"<id>\" locks, and ari does not resolve what its '<writer>' writes; run it with literal paths so that ari can check it`. tests/hooks/shell-mentions-text.test.ts pins both texts exactly; tests/hooks/shell-mentions.test.ts asserts deny for every former ask row and an identical decision inside and outside a run; tests/hooks/shell.test.ts and tests/hooks/projects.test.ts expect deny where they expected ask; tests/cli/hooks.test.ts expects `\"permissionDecision\":\"deny\"` for Claude Code's `bash -c 'rm -rf .ari'`. The people-only denies (`ari approve`, `ari memory --restore`, `ari install --signing`, `ari uninstall`, the older people-only words and commits that skip hooks) keep their reasons: `write-policy.ts`, `registry.ts` and tests/hooks/people-only.test.ts are locked."
    checks: [hooks, cli, people]
  - id: "AC-4"
    text: "The `ask` decision kind is gone: `HookDecision` in `types.ts` has no `ask` member, `HookAnswers` has no `ask` answer, and `adapters.ts` neither defines nor renders one, so no adapter can print a permission prompt. tests/hooks/never-ask.test.ts runs `ari hook <agent> before-shell` for every adapter in `HOOK_ADAPTERS` (and `before-edit` for every adapter that registers it) on a rule-3 command and on a payload without a command or path, in a repository with an active task, and asserts exit 0, a non-empty stdout that contains no `\"ask\"`, and that Claude Code's answer has `permissionDecision: 'deny'`."
    checks: [hooks]
  - id: "AC-5"
    text: "A permission hook spends fewer git processes: the project lookup asks git once per repository for the top level, the git directory, the common directory and the state directory (`rev-parse --show-toplevel --absolute-git-dir --git-common-dir --git-path ari`), and passes the last two to `openActiveWorkspace(root, located)`, which spawns no git when they are given and keeps its current behaviour (two `rev-parse` calls) for every other caller. tests/hooks/never-ask.test.ts counts git starts through a `git` shim on the subprocess `PATH` and asserts that `ari hook claude before-shell` on `ls src` in a single repository with an active task starts git exactly once (three times before the change) and still allows."
    checks: [hooks]
  - id: "AC-6"
    text: "The documentation says that the agent hooks never ask a person. `docs/design.md` (the `before-shell` row, the fail-closed paragraph, rule 3 and its answer, the `ARI_RUN` paragraph), `docs/reference.md` (the `before-shell` row, the paragraph after the hook table and the `ARI_RUN` paragraph), `README.md` (the agent hooks paragraph and the `ARI_RUN` paragraph) and the package `AGENTS.md` say that `before-edit` and `before-shell` allow or deny with a reason the agent can act on and never ask a person, that rule 3 denies, and that a decision not ready in 20 seconds is denied with a retry reason; none of them keeps 'would otherwise ask', 'instead of asking', 'deny instead inside an unattended run', 'deny or ask' or 'ask when ari has no answer'. tests/hooks/shell-mentions-text.test.ts pins `never ask a person` in design.md, reference.md, README.md and AGENTS.md, pins `Rule 3 denies with this reason, inside an unattended run too` in design.md, and asserts that the five old phrases are absent from all four files; tests/cli/command-drift.test.ts still passes."
    checks: [hooks, drift]
checks:
  hooks:
    run: bun test packages/ariadne/tests/hooks/never-ask.test.ts packages/ariadne/tests/hooks/shell.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/shell-mentions.test.ts packages/ariadne/tests/hooks/shell-mentions-text.test.ts --timeout 60000
    expect: pass
    timeout: 900
  expiry:
    run: bun test packages/ariadne/tests/cli/hook-expiry.test.ts --timeout 90000
    expect: pass
    timeout: 300
  cli:
    run: bun test packages/ariadne/tests/cli/hooks.test.ts --timeout 60000
    expect: pass
    timeout: 900
  people:
    run: bun test packages/ariadne/tests/hooks/people-only.test.ts --timeout 60000
    expect: pass
    timeout: 600
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The owner of this repository gets a Claude Code permission prompt from ari's hooks every few seconds. A person should never have to answer an agent's tool call: ari either allows it or denies it with a reason the agent can act on.

Four places answered `ask`:

1. `policy.ts` `UNDECIDED`: a permission decision not ready within 20 seconds. On a machine under heavy load (load average 25 to 200) this is the most frequent source.
2. `policy.ts` `permissionDecision`: a payload without a path or a command, inside an ari project.
3. `shell-policy.ts` `shellDecision`: rule 3, an unresolved write that names ari's protected files or a locked file; it already denied inside an unattended run.
4. `adapters.ts`: Claude Code rendered `ask` as `permissionDecision: "ask"`; the other agents already mapped it to their deny.

Each becomes a deny whose reason tells the agent what to do instead: retry, use the editor tool with a literal path, read state with `ari task <id> --json`, or write literal paths. The timeout stays a deny and never becomes an allow, so the guard does not weaken. The `ask` kind is then unused and is removed from `types.ts` and `adapters.ts`.

The timeout is also made less likely. A `before-shell` hook in one repository with an active task started git three times: one `rev-parse` to describe the repository, then `rev-parse --git-common-dir` and `rev-parse --git-path ari` from `openActiveWorkspace`, after the first had finished. The first call can answer all of them, so the lookup now asks for `--git-path ari` too and passes the state and common directories on. Other callers of `openActiveWorkspace` are unchanged.

The people-only denies keep their 'ask a person to run it' reasons, because those actions really belong to a person; only the former ask paths change. A reviewer can verify it with the checks, and by running `bun packages/ariadne/src/cli.ts hook claude before-shell` on a payload such as `{"cwd": "<repo>", "tool_name": "Bash", "tool_input": {"command": "bash -c 'rm -rf .ari'"}}` in a repository with an active task: the answer is a deny, never an ask.
