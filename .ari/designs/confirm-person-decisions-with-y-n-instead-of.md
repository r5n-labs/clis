# Confirm person decisions with y/N instead of a typed task id

## Problem

Every decision that only a person makes through `ari approve` asks them to type something back: `ari approve <id>`, `--answer`, `--contract` (with or without `--onto`) end with `Type the task id to confirm: ` and record only when the line is exactly the id, and `--config --revoke` asks for the word `revoke`. Task ids are long slugs (`confirm-person-decisions-with-y-n-instead-of`), so the owner retypes or pastes one for every stage of every task, several times a day. They asked for a plain y/N answer instead.

The typed id buys no protection that the other guards do not already give. An agent that has no terminal is stopped by `ApproveNeedsTerminal` before the question is asked, an agent inside a run by `InsideRun`, and an agent with ari's hooks by the shell hook that denies the command. An agent that gets past all three, by starting ari under a pseudo-terminal of its own, can read the id from its own argv and type it as easily as it types `y`. So the id costs the person time on every decision and stops nobody the other guards let through.

## Context

- `packages/ariadne/src/commands/approve-confirm.ts` holds the whole confirmation: `requireDecisionTerminal` (the terminal rule, `ApproveNeedsTerminal`), `confirmTaskDecision` (read the task, refuse what its status rules out, prepare the signer, take the frozen state, ask, read and hash again, `ApproveTaskChanged`), `confirmRevoke`, and the private `confirmTyped` and `readLine` that write `Type <word> to confirm: ` and read one line. `commands/approve.ts` calls them and passes the word to the terminal hint.
- Core prompts (`confirm` from `@r5n/cli-core`) refuse JSON mode with a `UsageError` and let the arrow keys flip the answer before Enter, so they fit neither the documented `--json` behaviour of `ari approve` (summary and question on stderr, the document on stdout) nor a question that must refuse every key but `y`.
- `Cancel` from `@r5n/cli-core` ends a command with exit 0, writes nothing to stderr, and in JSON mode writes the error document with `_tag` `Cancel` and `exitCode` 0. It is the framework's meaning of "the person said no".
- `ari memory --restore` asks no question today (its guards are `InsideRun` and the hooks), and `ari install --signing` already writes only after the guided install's own yes/no `Write these changes?`, so neither has a typed id to remove.
- Tests reach the question through `tests/helpers/terminal-entry.ts` (fake terminals over pipes: exact stderr, JSON documents, `approvalAtPrompt` for changes while the question waits) and through `tests/helpers/pty.ts` (`inPty`, a real pseudo-terminal through `Bun.Terminal`). `ari()` in `tests/helpers/cli.ts` types the confirmation for every confirming approve argv.
- Another lane is adding a presence step to `ari approve` in the same files, so this change keeps its diff to the question itself.

Committed knowledge consulted:

- tests-reach-the-typed-confirmation-of: how `ari()`, `approvalAtPrompt` and `inPty` reach the prompt; this change keeps that routing and only changes what is typed.
- the-decision-services-approvestage-resolvetask-amendtask: the re-read after the prompt (`ApproveTaskChanged`) must stay; the change leaves `confirmTaskDecision` around the question untouched.
- an-ari-note-or-commit-message: commit messages that name the people-only command go through `git commit -F`.

## Options

1. **Keep the typed id, and accept a prefix or a case-insensitive match.** Less typing, but still typing, and a looser match only weakens a check that protects nothing. It does not answer the request.
2. **Use the core `confirm` prompt.** One call and familiar look, but it refuses JSON mode (a breaking change for every caller of `ari approve --json`), writes to stdout's terminal UI, and lets the arrow keys and Enter answer yes, so "only `y` records" would not hold.
3. **A single-key y/N question inside `approve-confirm.ts`.** Replace `confirmTyped` and `readLine` with one function that writes the summary and a question ending in `[y/N] ` to stderr, puts a real terminal into raw mode, reads one key press, restores the mode and records only for `y` or `Y`; every other key, text or the end of input throws `Cancel` after writing `Not confirmed, so nothing was recorded`. It keeps stderr for the question, so `--json` behaves as before, and touches nothing around the question. The cost is a small raw-mode reader of our own (about twenty lines).

## Decision

Option 3. It is the only one that gives the owner one key press, keeps the documented JSON behaviour, and makes "only `y` or `Y` records" exact, and it changes only the question inside the confirm helper, so the presence lane can merge it.

- **The question.** After the unchanged summary lines (and the signing line), one line per mode that names the decision and the task: `Approve stage <stage> of "<id>"? [y/N] `, `Record this answer to "<id>"? [y/N] `, `Accept the changed contract of "<id>"? [y/N] `, and for a revoke `Forget the trust record of <root>? [y/N] `. The capital N says that the default is No.
- **Reading the answer.** When stdin is a real terminal with `setRawMode`, raw mode is on while the question waits and off again before anything else happens, so the key arrives without Enter and Ctrl-C arrives as a key rather than a signal. The first chunk of input is the answer: exactly `y` or `Y` records; anything else (`n`, `N`, Enter, Escape, Ctrl-C, an arrow key, pasted text) refuses, and the end of input or a stream error refuses. A pasted `yes` is refused on purpose: the answer is one key. ari echoes the key (or nothing for a control key) and a line break to stderr so the next output starts on its own line.
- **A refusal.** `Cancel("Not confirmed, so nothing was recorded")` (`so the trust record was kept` for a revoke): exit 0 because a person saying no is not a failure, nothing recorded, signed or snapshotted because the refusal comes before the services are called. Since `Cancel` itself writes nothing in text mode, the helper writes the message to stderr first; in JSON mode the error document carries the same message with `_tag` `Cancel`. `ApproveNotConfirmed` goes away.
- **What stays.** `requireDecisionTerminal` keeps its check, its message, its tag and its exit code; only its hint changes from "types the task id when asked" to "answers y when asked", and it loses the word parameter (`TASK_ID_WORD` and `REVOKE_WORD` go away). `confirmTaskDecision` keeps the read, the status rule, the signer, the frozen state and the re-read around the question. No flag, variable or configuration key is added; the hooks, `InsideRun`, signing, `ari memory --restore` and `ari install --signing` are not touched.
- **Tests.** `ari()` answers `y` instead of the id. `approve-terminal.test.ts` keeps its structure: the real pseudo-terminal records for `y` and `Y` and refuses for `n`, `N`, Enter, Escape, Ctrl-C and another key, and the trust record is revoked or kept the same way; the fake-terminal tests pin the exact stderr with the new question, the `Cancel` document for refusals (including the end of input and a pasted `yes`) and the unchanged documents of the recorded decisions; the refusals without a terminal pin the new hint; the changes-while-waiting tests answer `y`. `approve-done.test.ts` answers `n` and expects `Cancel`.
- **Docs.** The README, reference, design, both AGENTS guides and SECURITY.md describe the y/N question. design.md and SECURITY.md say why the typed id went: it never stopped an agent that has a terminal, the hooks, `InsideRun` and the terminal rule are the guard against agents, and only a signature is proof that a person decided.

## Acceptance criteria

- AC-1: On a terminal every confirming mode of `ari approve` writes its summary, then one `[y/N] ` question that names the decision and the task, reads one key without Enter, and records only for `y` or `Y`.
- AC-2: Every other answer, Enter, Escape, Ctrl-C and the end of input included, ends with `Cancel` (exit 0, `_tag` `Cancel` in JSON mode), writes `Not confirmed, so nothing was recorded` (or `so the trust record was kept`) and records, signs and snapshots nothing.
- AC-3: `ApproveNeedsTerminal` without a terminal on both streams, `InsideRun` and usage errors first, `ApproveTaskChanged` after the question, the stderr-only question in JSON mode, and the absence of any skip all stay.
- AC-4: The hooks, signing and `ari install --signing` are unchanged and the whole ariadne suite passes.
- AC-5: The README, reference, design, both AGENTS guides and SECURITY.md describe the y/N question, no longer the typed id or `revoke`, and design.md and SECURITY.md give the reasoning.

## Scope

- `packages/ariadne/src/commands/approve-confirm.ts`: the question and the key reader replace `confirmTyped` and `readLine`; the terminal hint loses the word.
- `packages/ariadne/src/commands/approve.ts`: the call of `requireDecisionTerminal` and its imports.
- `packages/ariadne/tests/cli/approve-terminal.test.ts`, `packages/ariadne/tests/cli/approve-done.test.ts`, `packages/ariadne/tests/helpers/approve-prompt.ts`, `packages/ariadne/tests/helpers/cli.ts`.
- `packages/ariadne/README.md`, `packages/ariadne/docs/reference.md`, `packages/ariadne/docs/design.md`, `packages/ariadne/AGENTS.md`, `AGENTS.md`, `SECURITY.md`.

Left alone: the decision services, signing, the hooks and session texts, `ari memory --restore`, `ari install` and the core prompts.

## Risks and open questions

- A person who presses `y` by accident records a decision; with the typed id that took a deliberate act. The summary is still on screen above the question and the default is No, and a stage approval is withdrawn by the next change anyway; signing, where configured, still needs the person's key. Accepted as the owner's choice.
- Raw mode must be restored on every path, or the person's shell is left without echo. The reader turns it off in the one place every path ends (key, end of input, error) before it settles.
- A terminal that sends a key together with other bytes in one chunk (a fast paste) is refused; that errs on the side of No.
- The presence lane edits the same helper; the change keeps the surrounding functions as they are so the merge touches only the question.
