# Keep ari update --apply with a person in the shell hook

## Problem

`ari update --apply` installs a new ari through the package manager and then continues into `ari install --scope user`, which changes the person's agent settings. Owner decision O10 makes it a terminal-only command, and the command refuses without a terminal (`UpdateNeedsTerminal`). The shell hook, though, lets an agent start it: `services/hooks/shell-policy.ts` keeps `ari install --scope user` and `ari uninstall --scope user` with people wherever they run (`personalReason`), but has no rule for `ari update --apply`. An agent whose shell tool runs in a pseudo-terminal, or one that wraps the call in `script`, would pass the terminal check, and the feature's design lists `ari update --apply` in the same machine-wide deny list.

## Context

- `shellDecision` runs `personalReason(commandLines(command))` before it looks for a governing project, so the user-scope rule applies outside every repository too. `commandLines` reads the code that `sh -c`, `eval` and substitutions run, through `home-guard.ts`, and ignores quoted text of another command, so `git commit -m "... ari install --scope user ..."` stays allowed.
- `changesHome` matches an `ari` or `ariadne` word (also through a path, `bunx` or `@version`), the subcommand as the first non-flag word after it, and the absence of the preview flags.
- `commands/update.ts`: `--dry-run` (`-d`) wins over `--apply` and runs nothing; `--notify` cannot be combined with `--apply` or `--dry-run` (a usage error); plain `ari update` only asks the registry and prints, and agents may run it.
- `tests/hooks/user-scope-guards.test.ts` pins the user-scope rule and its reason with `evaluateHook`; `tests/hooks/people-only.test.ts` pins the people-only rules.
- AGENTS.md: agent hooks are early feedback and judge only literal commands; `shell-policy.ts` must not grow into a shell interpreter.
- Knowledge consulted:
  - the-claude-review-agent-sometimes-prints: a review answer with prose before its verdict needs only another `ari check`.

## Options

1. **A rule of its own beside `personalReason`.** A new `UPDATE_REASON` and an `appliesUpdate` matcher: an ari word, `update` as the first non-flag word after it, `--apply` among the words and neither `--dry-run` nor `-d`. It runs in the same machine-wide place, before the project lookup. Cost: one constant and one small function; the user-scope reason stays byte for byte.
2. **Fold it into `PERSONAL_REASON`.** One reason for all three commands. Cost: the pinned user-scope reason changes, and the reason would talk about the home directory for a command whose risk is replacing the binary.
3. **Rely on the command's terminal check.** Cost: no early feedback, and a pseudo-terminal passes it.

## Decision

Option 1. It keeps the existing reasons and tests untouched, gives the agent a reason that names what the command does and how to preview it, and reuses the same word reading as the user-scope rule, so it adds no shell analysis. `personalReason` returns the user-scope reason first and the update reason second, so a line that holds both gets the user-scope reason, as before. `--notify` stays allowed, because the design names only `--apply` and the notices are not a decision; `--apply --dry-run` stays allowed because it runs nothing.

## Acceptance criteria

- AC-1: The before-shell hook denies `ari update --apply` (as `ariadne`, through a path, `bunx`, after other flags, inside `bash -lc` or a quoted substitution) outside every repository and in a governed repository alike, with the reason "'ari update --apply' replaces the ari that every hook and gate runs, and applies only from a person's terminal; ask a person to run it, and use 'ari update --dry-run' to see the command".
- AC-2: It still allows `ari update`, `ari update --json`, `ari update --dry-run`, `ari update -d`, `ari update --apply --dry-run`, `ari update --notify off` and text that only mentions the command, and every existing people-only and user-scope guard keeps its decision and reason.
- AC-3: docs/reference.md (the before-shell row), docs/design.md, AGENTS.md and SECURITY.md name `ari update --apply` among the commands the shell hook keeps with a person, and the drift, agents-block and help tests pass.

## Scope

- Code: `packages/ariadne/src/services/hooks/shell-policy.ts` only.
- Tests: a new `tests/hooks/update-guard.test.ts` that drives `evaluateHook` with a before-shell event outside every repository and in a governed repository; the existing guard, people-only, session-start, drift, agents-block and help tests stay green.
- Docs: the before-shell row of `docs/reference.md`, the people-only paragraph of `docs/design.md`, the shell-policy sentence of `AGENTS.md` and the update paragraph of `SECURITY.md`.
- Left alone: `commands/update.ts` and its terminal check, the session start and the setup check, and the clean-up of `~/.ari` by the user-scope uninstall.

## Risks and open questions

- Like every shell rule, it judges literal words: a command built at run time, such as `$(echo ari) update --apply`, is not read. The command's own terminal check stays the boundary; the hook is early feedback.
- A person who asks an agent to update ari gets a denial and must run the command; this is the point of O10.
