# Deny instead of asking a person in agent hooks

## Problem

ari's `before-edit` and `before-shell` hooks can answer `ask`. Claude Code turns that into a permission prompt for the person at the keyboard, and on a loaded machine the owner gets one every few seconds. A person should never have to answer an agent's tool call: the hook must either allow the call or deny it with a reason that the agent can act on, and the agent then retries in a form ari can check.

Four places produce `ask` today:

1. `policy.ts` `UNDECIDED`: a permission decision that is not ready within `DECISION_LIMIT_MILLISECONDS` (20 s). Under a load average of 25 to 200 this is the most frequent source.
2. `policy.ts` `permissionDecision`: a payload without a path (`before-edit`) or a command (`before-shell`) inside an ari project.
3. `shell-policy.ts` `shellDecision`: rule 3, an unresolved write that names ari's protected files or a locked file, outside an unattended run.
4. `adapters.ts`: Claude Code renders the `ask` kind as `permissionDecision: "ask"`; the other adapters already fall back to their deny answer.

## Context

- `before-edit` and `before-shell` fail closed (package `AGENTS.md`); the change must keep that: a timeout may never become an allow.
- Agent hooks are early feedback; authority lives in `ari done`, `ari verify`, the git hooks and CI. Rule 3 already denies with the same reason inside an unattended run (`ARI_RUN`), because nobody is there to answer, so its reasons are already written for an agent.
- The people-only denies (`APPROVE_REASON` and its siblings in `shell-policy.ts`, the scope reason in `write-policy.ts`) name actions that only a person takes and stay as they are.
- The project lookup in `projects.ts` describes each repository with one `git rev-parse`, then `openActiveWorkspace` runs two more (`--git-common-dir` and `--git-path ari`) after it, so a single-repository hook starts git three times, two of them on the critical path after the first.
- Knowledge consulted:
  - the-before-shell-hook-denies-a: the shell hook denies any command that names a people-only subcommand, so commit messages and shell commands of this task must avoid those words.
  - an-ari-note-or-commit-message: commit messages go through a file for the same reason.
  - only-ari-s-state-and-configuration: rule 3's protected set and the scope exemptions are classified by `services/ari-paths.ts`; this change does not touch that classification.

## Options

1. **Deny everywhere `ask` appears, keep the kind.** Change the three producers to `deny` and leave `ask` in `types.ts` and `adapters.ts`. Smallest diff, but leaves a dead kind that a later change could start using again and that Claude Code would render as a prompt.
2. **Deny everywhere and remove the kind.** Same as 1, and delete `ask` from `HookDecision`, `HookAnswers` and the Claude Code adapter, so the type system rules out a prompt. A slightly larger diff, with the compiler pointing at every former use.
3. **Allow on timeout, deny the rest.** Would remove the most frequent prompt with no retries, but weakens the guard on exactly the loaded machines where agents run fastest; rejected by the fail-closed rule.
4. **Raise the 20 s limit.** The agent's own hook timeout is 30 s, so there is little room, and it does not remove the prompt, only defers it.

For the timeout itself, the cheap improvement is to drop the two redundant git spawns: ask the describing `rev-parse` for `--git-path ari` too and pass the state and common directories into `openActiveWorkspace`.

## Decision

Option 2, plus the git spawn saving.

- `UNDECIDED` becomes a deny built per event: `ari could not check this in time; retry the command` (`before-shell`) or `... retry the edit` (`before-edit`), still `expired: true` with the warning `ari hook ran out of time`.
- `permissionDecision` denies a payload without a path or command inside a project with `ari found no file path in the hook payload; retry the edit with your editor tool and a literal file path` or `ari found no command in the hook payload; retry the command`; outside a project it still allows.
- `shellDecision` always denies for rule 3, so it no longer reads `insideRun`. `mentionReason` drops the 'ask a person' clause: the state reason ends with `... cat or jq, and change a design or a contract with your editor tool`, the locked reason with `run it with literal paths so that ari can check it`.
- `types.ts` loses the `ask` member and the `ask` answer; `adapters.ts` loses `preToolAnswer`'s parameter, the `ask` case and Claude Code's `ask` answer.
- `projects.ts` `DESCRIBE` gains `--git-path ari` (through `STATE_DIRECTORY`), `Repository` carries the resolved `state` and `common`, and `openProject` passes them to `openActiveWorkspace(root, located)`. `openActiveWorkspace` uses `located` when given and otherwise keeps its two `rev-parse` calls, so `ari scope` and every other caller behave exactly as before. The paths are resolved against the same directory with the same git output, so they are byte-for-byte the values that the separate calls produced.

It beats option 1 because the compiler now refuses any future `ask`, and beats 3 and 4 because the guard stays closed while the hook gets faster.

## Acceptance criteria

- AC-1: A decision not ready in 20 s denies with `ari could not check this in time; retry the command` (shell) or `... retry the edit` (edit), `expired: true`, never allow; pinned by tests/cli/hook-expiry.test.ts, tests/hooks/projects.test.ts and tests/hooks/never-ask.test.ts.
- AC-2: A payload without a path or command inside an ari project denies with the two retry reasons, and still allows outside one; pinned by tests/cli/hooks.test.ts and tests/hooks/never-ask.test.ts.
- AC-3: Rule 3 always denies, inside and outside a run, with the two reasons without 'ask a person'; the people-only denies keep their reasons (`write-policy.ts`, `registry.ts` and the people-only test locked).
- AC-4: The `ask` kind and answer are removed from `types.ts` and `adapters.ts`; every adapter's `before-shell` (and `before-edit` where registered) answer on the former ask payloads holds no `"ask"`, and Claude Code's is `permissionDecision: "deny"`.
- AC-5: A `before-shell` hook in one repository with an active task starts git once instead of three times; `openActiveWorkspace(root, located)` spawns no git when `located` is given and is unchanged otherwise.
- AC-6: design.md, reference.md, README.md and the package AGENTS.md say that the hooks never ask a person, that rule 3 denies and that a late decision is denied with a retry reason, and no longer hold the five old phrases; pinned by tests/hooks/shell-mentions-text.test.ts, with tests/cli/command-drift.test.ts still passing.

## Scope

Source: `packages/ariadne/src/services/hooks/policy.ts`, `shell-policy.ts`, `shell-mentions.ts`, `types.ts`, `adapters.ts`, `projects.ts` and `active.ts`.

Tests: the new `packages/ariadne/tests/hooks/never-ask.test.ts`, and the existing tests that pin `ask`: `tests/cli/hook-expiry.test.ts`, `tests/cli/hooks.test.ts`, `tests/hooks/shell.test.ts`, `tests/hooks/projects.test.ts`, `tests/hooks/shell-mentions.test.ts` and `tests/hooks/shell-mentions-text.test.ts`.

Docs: `packages/ariadne/docs/design.md`, `docs/reference.md`, `README.md` and `AGENTS.md`.

Left alone: the people-only reasons, `write-policy.ts` (the scope and lock reasons), `registry.ts` (an error already denies), the session-start rules and the other events (`stop`, `pre-compact`, `after-tool`, `session-start`), which never asked.

## Risks and open questions

- Rule 3 used to let a person wave through a harmless command that ari cannot resolve, such as `bash -c 'cat src/locked.ts'`. It now denies it, and the agent must rewrite it with literal paths or use another tool. That is the intended trade: early feedback that costs a retry instead of a person's attention, while `ari done`, `ari verify` and CI still decide.
- A timeout still denies, so on a very loaded machine an agent may need to retry. The saved git spawns shorten the decision, but cannot rule out a timeout; allowing would weaken the guard.
- `--git-path ari` must resolve exactly as `stateDirectory` did. Both run `rev-parse` in the same directory and resolve the output against it; `ari` is not one of git's shared paths, so it is the per-worktree git directory in a linked worktree in both cases.
