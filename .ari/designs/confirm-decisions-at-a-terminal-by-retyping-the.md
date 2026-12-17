# Confirm decisions at a terminal by retyping the task id

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari approve` records the decisions that only a person may make:

- a stage approval;
- the answer to a blocked task's question (`--answer`);
- an accepted contract change (`--contract`);
- trust in the configured commands (`--config`), and its revocation (`--config --revoke`).

The one guard in the command is `requireOutsideRun("ari approve")` (`commands/shared.ts`), which refuses when `ARI_RUN` is set. An agent inside an unattended run defeats it with one command. I reproduced this (case F of the review): inside `ARI_RUN=run-1`, `sh -c 'env -u ARI_RUN ari approve <id>'` approved the design stage, and `ari done` then advanced the task. The agent hooks refuse the command text, but the hooks are not a boundary, because an agent can get past them. Outside a run nothing at all stands between an agent's shell and the record.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The owner's decision.** `ari approve` refuses unless stdin and stdout are a terminal and the person confirms, in every mode except `--config --yes`; this is a speed bump, documented as not authentication, and `ARI_RUN` stays as a guard too. Signed decisions, which CI can check, are a later task (`sign-decisions-with-ssh-keys-and-verify-them`); its design expects this task's confirmation to run in `commands/approve.ts` before the services are called, and adds the signing key to the summary.

**The command today** (`commands/approve.ts`, unchanged by the earlier tasks of this branch):
- `run` calls `requireOutsideRun`, then `approveMode`, which picks `stage`, `answer`, `contract` or `config` and throws `UsageError` (exit 2) for bad combinations, then `projectRoot` and, for the task modes, `requireHeldHere` (`TaskHeldElsewhere`).
- The stage mode reads git `user.name` (exit 1 when unset), calls `approveStage` and saves a snapshot; the answer mode calls `resolveTask`, which writes a decision knowledge entry; the contract mode calls `amendTask`. These three services in `services/workflow.ts` are the only production callers that record people's decisions, and only `approve.ts` calls them.
- `--config` has its own flow (`commands/trust-mode.ts`): it shows the commands and trusts them only through cli-core's `confirm` when `canPrompt()`; `--yes` trusts without asking; `--revoke` forgets the record at once, before it reads anything from `.ari/`, and reports the root as `trustKey(root)`.
- `showTask(root, id)` (`services/workflow.ts`) reads a task without writing and gives the current stage's name for an active or blocked task, but it also reads the active pointer (`readActive`), which throws on a damaged `<git-dir>/ari/active.json` that `requireHeldHere` and `approveStage` tolerate, so the command cannot use it. `approveStage` reads the task with `readTask`, resolves its pack with `resolvePack(contract.pack, listProjectPacks(root))`, takes `currentStage` and hashes the tree and the stage's artifacts with `reviewedState` (`services/gates.ts`); `amendTask` freezes the contract hash, the gates hash of the contract's pack, `fileHashes` of the lock globs, the scoped test hashes of an active or blocked task, and with `--onto` the merge base of `HEAD` and that ref. `resolveTask` and `amendTask` read the task with `readTask(root, id, readConfig(root))` (`services/store.ts`) and resolve no pack before they check it. The pure transitions `approve`, `resolve` and `amend` (`domain/record.ts`) hold the status rules that the services apply, and `resolveTask` and `amendTask` already apply them once to the record they read before they write. The rule that only an active or blocked task has a base to move is in `amendTask` itself.
- Each service reads the task when it is called and checks under the record lock only what changed between that read and its write (`requireSameStage` for an approval; `resolve` and `amend` applied again to the fresh record). A read that the command makes before the prompt is not one of theirs, so they cannot see a change made while the prompt waits.

**Terminals in cli-core:** `hasTerminal()` is `process.stdin.isTTY && process.stdout.isTTY`, and `canPrompt()` is false in JSON mode. The core prompts assert `canPrompt`, so they cannot run with `--json`. `approve` declares no `prompts`, so a fake terminal never turns it into interactive mode.

**Untrusted text in a terminal:** `escapeHidden` (`domain/visible-text.ts`) writes control, format and separator characters as `\uXXXX` and keeps newlines and tabs; the trust prompt also indents the further lines of a command by four spaces under its entry, so stored text cannot pose as one of ari's own lines.

**What the tests expect:**
- `tests/snapshots/auto.test.ts` pins the exact stdout of `ari approve <id>` (`Approved stage design of "<id>" as Ari Tester\n`), so a prompt must never go to stdout.
- About 120 approve calls in some 40 test files go through `ari()` in `tests/helpers/cli.ts`, which spawns the CLI with piped stdio (`runProcess`, stdin ignored unless given). That includes the suites that the earlier tasks of this branch added (`verify-forgery`, `verify-people`, `verify-recompute`), and the memory browser helpers, which answer blocked tasks through `ari()` too. `tests/memory/helpers.ts` approves nothing.
- `tests/cli/approve.test.ts`, `tests/cli/trust.test.ts` and `tests/cli/install.test.ts` call `ari approve --config --revoke` with piped stdio, mostly with `--json`, and pin its document; `run-people.test.ts` expects `TaskHeldElsewhere` from a piped approve in the wrong worktree, and `design.test.ts` expects the frozen-contract refusal of `ari approve <id>`.
- `run-unattended.test.ts` expects `InsideRun` for every mode under `ARI_RUN`, an approval when `ARI_RUN` is empty, and a fake agent's `ari approve` (through the `ari` shim on `PATH`) to fail.
- `tests/helpers/pty.ts` `inPty` drives a real pseudo-terminal with `Bun.Terminal`, and waits for clack prompts (`◆  <prompt>`); `tests/helpers/terminal.ts` `runWithTerminal` fakes either stream as a terminal.
- The root AGENTS.md asks for a flag for every prompt, and is kept under 150 lines (149 today). This prompt deliberately has no flag, because a flag that skips it would undo it; the guides must say so, or a later review flags it.

**Knowledge entries consulted:**
- the-design-gate-checks-structure-only: a person's approval is what gives a design its weight, so recording one must need the person.
- ari-covers-the-run-loop-task: people's decisions stay local commands in git, not a service; this keeps `ari approve` a local command.
- r5n-cli-core-testing-is-test: test-only code stays out of the bundle, so the terminal entry lives under `tests/helpers`, never in `src`.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Require a terminal and a retyped word** (the task id, or `revoke`), with a plain line read from stdin and the prompt on stderr, in `commands/approve.ts` before the services are called.
   - **Cost:** about 120 test calls must go through a helper that provides a terminal-flagged entry. It is a speed bump only: a process that fakes a terminal passes it. Checks that only the services make (frozen gates, contract problems) still come after the person typed the id.
2. **Pass a confirmation callback into the three services**, called after their own checks and before they write.
   - **Cost:** every refusal would come before the prompt, but the services change, the time and tree hash of an approval would be taken before a prompt of unknown length (so an `ari done` that runs meanwhile could look newer than the approval), and the signing task, which rewrites the same services, expects the confirmation in the command.
3. **Use cli-core's `text` or `confirm` prompt.**
   - **Cost:** they refuse in JSON mode, so `ari approve --json` and `ari approve --config --revoke --json` would stop working on a terminal, and their output mixes into what a test can read.
4. **An environment variable that tests set to skip the check.**
   - **Cost:** an agent sets it too. Rejected.
5. **Signatures only.**
   - **Cost:** they authenticate only when a repository sets them up. Without signing, nothing would slow an agent down. The owner asked for both: this task is the speed bump, and a later task adds signing.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1, with the status rules of the record checked before the prompt, so a decision that the record cannot take fails before anyone types, and the record and the files that the decision will hold read again after the prompt, so a decision is recorded only while the task and those files are still as they were when the command started.

### The new module
`commands/approve-confirm.ts` holds the terminal rule, the summaries and the typed confirmation.

**`requireDecisionTerminal(form, word)`.** It throws `Exit` with tag `ApproveNeedsTerminal`, exit 1, unless `process.stdin.isTTY === true && process.stdout.isTTY === true`:
- message: `'ari approve' records a person's decision and needs a terminal: stdin and stdout must both be terminals`;
- hint: `A person runs '<form>' in a terminal and types <word> when asked`, where `<word>` is `the task id` or `revoke`.

**`confirmTyped({ expected, lines, word, kept })`.** It writes the summary lines, then `Type <word> to confirm: ` (no newline) to stderr. It reads one line from stdin with `node:readline` (`createInterface({ input: process.stdin, terminal: false })`), settles once on the first line, on `close` or on an `error` of stdin, closes the interface and pauses stdin. Then:
- **The exact expected text:** it returns. Nothing is trimmed: `"<id> "` is another text.
- **Any other text or an empty line:** it throws `Exit` with tag `ApproveNotConfirmed`, exit 1, message `The typed text is not "<expected>", so <kept>`.
- **The end of input, or an error of stdin:** the same tag, message `The input ended before "<expected>" was typed, so <kept>`.
- `<kept>` is `nothing was recorded` for the task modes and `the trust record was kept` for `--revoke`; the hint is `Run the command again and type <expected> exactly`.

**`requireUnchanged(id, change)`.** It compares, before and after the prompt, first the basis of a task decision, `{ status, stage, question, asked }` (`stage` is the record's stage index and `asked` the time of its last `blocked` history event, or null), then the frozen state that the decision will hold, and throws `Exit` with tag `ApproveTaskChanged`, exit 1, at the first difference:
- message: `Task "<id>" changed while the confirmation waited (<what>), so nothing was recorded`, where `<what>` names the first difference: `its status is now <status>`, `it is now at another stage`, `it was asked another question`, then, in this order, `its contract changed`, `its gates changed`, `a locked file changed`, `a test file in its scope changed`, `the commit its base would move to changed`, `an artifact of its stage changed` or `the working tree changed`;
- hint: `Look at the task with 'ari task <id>', then run the command again`.

**The frozen state.** It is what the service will hash and record, computed with the same exported functions, so a change made while the prompt waits cannot slip into the decision:
- **every task mode:** `hashContract` of the contract text;
- **stage:** `reviewedState(root, stage, id)`, the tree hash outside `.ari/tasks/` and `.ari/knowledge/` and the hashes of the stage's artifacts, as `approveStage` records them;
- **contract:** the gates hash of the contract's pack (`gatesHash`, null for an unknown pack, as `amendTask` computes it), `fileHashes` of the lock globs, the scoped test hashes of an active or blocked task, and with `--onto` on such a task the merge base of `HEAD` and the ref;
- **answer:** the contract hash alone, because an answer records only the text and a knowledge entry with the contract's scope.

The terminal check and the confirmation are unconditional: no environment variable, flag or configuration key skips either.

### The summaries
Every value from a record, a contract or an argument passes through `escapeHidden`, and the further lines of a multi-line value are indented by four spaces, as in the trust prompt, so an agent's question cannot pose as a line of ari's own.
- **stage:** `Approve stage <stage> of "<id>" as <git user.name>.` The stage is the current stage of the task's pack, read as `approveStage` reads it; a missing `git user.name` fails before the prompt, with today's message.
- **answer:** `Answer the question of "<id>": <question>` and `with: <answer>`.
- **contract:** `Accept the changed contract of "<id>": <reason>`, plus the line `and move its base to the merge base of HEAD and <onto>` when `--onto` is given.
- **revoke:** `Forget the trust record of <trustKey(root)>.`; the expected text is `revoke`.

### The order in `run`
1. `requireOutsideRun` (unchanged; `InsideRun` comes first).
2. `approveMode` (usage errors stay exit 2).
3. For `stage`, `answer`, `contract` and `--config --revoke`: `requireDecisionTerminal`. It comes before `projectRoot` and `requireHeldHere`, so every one of these calls without a terminal fails with `ApproveNeedsTerminal`, whatever else is wrong.
4. `projectRoot`, and `requireHeldHere` for the task modes.
5. For the task modes, the read before the prompt, with what the service itself reads, so it adds no refusal that the service would not make:
   - **every task mode:** `readTask(root, id, readConfig(root))`, as the three services read it; a contract that names an unknown pack can still be answered, and its contract problems are still listed by `amendTask`;
   - **stage:** `git user.name` first, and for an active task `resolvePack(contract.pack, listProjectPacks(root))` and `currentStage`, as `approveStage` reads them; nothing reads the active pointer, which `approveStage` does not need either.
6. The pure transition of `domain/record.ts` that the service will apply, applied to that record and discarded: `approve` with the approver and the stage (its tree and artifact hashes empty), `resolve` with the answer, or `amend` with the reason, no base and empty frozen hashes. A task in the wrong status (a ready task's approval, an answer to a task that is not blocked, a done task's contract) fails here with the service's own message, before the prompt.
7. The frozen state of the decision (above), then the summary and `confirmTyped`. On the end of input `confirmTyped` ends the prompt line before it throws, so the failure starts on a line of its own.
8. For the task modes, the same read again and `requireUnchanged`: a stage that `ari done` advanced, a status that changed, a question that was answered and asked again, or a frozen part that changed while the prompt waited (a design rewritten, a contract widened, a locked file edited) refuses with `ApproveTaskChanged`, and nothing is recorded.
9. Then the service, or `revokeTrust`, is called exactly as today, so the time, the tree hash and the record of the decision are taken after the person confirmed; step 8 makes the hashes equal to those of the moment the command started.

What the services alone refuse comes after the confirmation, with nothing recorded: the frozen-gates check of an approval, the contract problems, stage continuity and lock coverage of an accepted change, `--onto` for a task that is not active or blocked (the pre-check passes no base, so the base rule stays in `amendTask` with its own message and hint), and the size limit of an answer.

`--config --revoke` still reads nothing from `.ari/` before it forgets the record, so it keeps working when `.ari/` is missing or broken. `--config --yes` is untouched, as the owner decided: it is the documented way to trust from a setup script after reading the commands. Plain `--config` without `--yes` is untouched too: it records trust only through its existing terminal confirmation, and without a terminal it only shows the commands.

### Tests
**A test-only entry.** `tests/helpers/terminal-entry.ts` marks both streams as terminals and then imports `src/cli.ts`:

```ts
Object.defineProperty(process.stdin, "isTTY", { value: true });
Object.defineProperty(process.stdout, "isTTY", { value: true });
await import("../../src/cli");
```

The helpers of `tests/helpers/terminal.ts` start this entry or import it after their prompt mocks, so the code that fakes both terminals lives in one module, and `tests/helpers/approve-prompt.ts` (`approvalAtPrompt`, which reads stderr until the prompt appears and types later) starts its process through `spawnInTerminal`.

**The shared helper.** `tests/helpers/cli.ts` `ari()` routes through that entry any argv whose first word is `approve` and that either does not contain `--config`, or contains `--config` and `--revoke` without `--yes`. It types `revoke\n` on stdin when the argv holds `--revoke`, and otherwise `<id>\n` with the first positional (an empty line when there is none, which only usage errors reach), unless the caller passes its own stdin. `ariJson` and `expectOk` call `ari()`, so they follow, and no existing test changes its own lines. The `ari` shim that fake agents call keeps the plain entry, so an agent's `ari approve` still meets the real checks. `tests/memory/helpers.ts` needs no change, because it approves nothing.

**Real terminals.** `tests/helpers/pty.ts` gains `PtyStep.plain?: true`, which waits for the plain text of the prompt instead of the clack marker.

**`tests/cli/approve-terminal.test.ts`** covers:
- the refusal under each of the four modes with piped stdio, and with only one of the two streams a terminal: record, trust record, knowledge and snapshots unchanged;
- the refusal through `sh -c 'env -u ARI_RUN ari approve <id>'` inside `ARI_RUN=run-1` (case F), after which `ari done` still waits;
- `InsideRun` first, and usage errors (exit 2) before the terminal check;
- in a real pseudo-terminal: the summary, approval with the right id, refusal with a wrong id, an empty line and the end of input, `--answer` with a question that holds hidden characters, `--contract --onto`, and `--revoke` with `revoke` and with another word;
- through the terminal entry: `--json` keeping the prompt on stderr and only the document on stdout, and a task in the wrong status failing before the prompt;
- changes while the prompt waits, through the terminal entry with a stdin that the test writes only after the prompt appeared: `ari done` advancing the stage of a task whose current stage a person is approving, and a blocked task answered and blocked again with another question, a design rewritten or a source file written during an approval, a contract widened during an answer or an acceptance, and the gates, a locked file or the merge base of `--onto` changed during an acceptance; each fails with `ApproveTaskChanged` and adds no approval, answer, amendment or knowledge entry;
- a damaged active pointer, which a stage approval ignores as `approveStage` does;
- in a real pseudo-terminal, the end of input leaving the prompt line before the failure is printed;
- an answer to a blocked task whose contract names an unknown pack still being recorded;
- `--config --yes` with piped stdio, and plain `--config` showing the commands without a terminal.

### Documentation
- `docs/reference.md` (approve and trust), `docs/design.md` (Security), the README's people-only paragraphs and `SECURITY.md` describe the rule and say plainly that it is a speed bump against agents and scripts, not authentication, and that signed decisions are what CI can trust.
- `packages/ariadne/AGENTS.md` names `commands/approve-confirm.ts` and says that its typed confirmation is the one prompt that deliberately has no flag.
- The root `AGENTS.md` keeps its line count: the existing line "offer a flag for every prompt" gains the exception ("except the typed confirmation of `ari approve`, see the package guide"), so the file stays under 150 lines.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: ari approve <id>, ari approve <id> --answer <text>, ari approve <id> --contract --reason <text> and ari approve --config --revoke fail with exit 1 and _tag ApproveNeedsTerminal before they change the record or the trust record, write a knowledge entry or save a snapshot, whenever stdin or stdout is not a terminal, including when they run through sh -c 'env -u ARI_RUN ari approve <id>' inside an unattended run; with ARI_RUN set they still fail first with InsideRun, and usage errors keep exit 2
- AC-2: On a terminal the three task modes write to stderr what is about to be decided (the stage and the approver, the question and the answer, or the reason and the base move) with hidden characters escaped, then 'Type the task id to confirm: ', and record the decision only when the line read from stdin is exactly the task id; ari approve --config --revoke writes 'Forget the trust record of <root>.' and 'Type revoke to confirm: ' and forgets the record only when the line is exactly revoke; any other text, an empty line or the end of input fails with exit 1 and _tag ApproveNotConfirmed and records nothing; with --json the prompt stays on stderr and stdout holds only the result document
- AC-3: ari approve --config --yes needs no terminal and asks for nothing, and ari approve --config without --yes keeps its current behaviour: it shows the commands, and trusts them only through its existing confirmation on a terminal
- AC-4: No environment variable, flag or configuration key skips the terminal check or the confirmation; the test helpers run the approve calls of the existing suites in the four modes through a test-only entry under tests/helpers that marks stdin and stdout as terminals and types the task id (or revoke) on stdin, and every existing suite that calls ari approve stays green with unchanged stdout
- AC-5: docs/reference.md, docs/design.md, the README and SECURITY.md say that ari approve records a decision or forgets trust only from a terminal after the person types the task id or revoke, that this is a speed bump against agents and scripts rather than authentication, and that signed decisions are what CI can trust; packages/ariadne/AGENTS.md and the root AGENTS.md name this confirmation as the one prompt that deliberately has no flag, with the root file staying under 150 lines; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `commands/approve.ts` and the new `commands/approve-confirm.ts`;
- `commands/trust-mode.ts`, only if the revoke summary needs the root from there;
- `commands/shared.ts`, only if a helper moves there;
- `domain/visible-text.ts`, reused;
- `tests/helpers/cli.ts`, `tests/helpers/pty.ts`, `tests/helpers/terminal.ts` and the new `tests/helpers/terminal-entry.ts` and `tests/helpers/approve-prompt.ts`;
- the new `tests/cli/approve-terminal.test.ts`;
- the reference, the design document, the README, `SECURITY.md`, `packages/ariadne/AGENTS.md` and the root `AGENTS.md`.

**Leaves alone:**
- the services that record decisions (`services/workflow.ts`) and the domain transitions, which the command only reads and applies without writing;
- `--config` and `--config --yes`;
- the agent hooks;
- the output documents of approve;
- `tests/memory/helpers.ts`, which approves nothing.

`tests/cli/approve.test.ts`, `tests/snapshots/auto.test.ts`, `tests/cli/install.test.ts` and `tests/cli/trust.test.ts` are locked, so their stdout and JSON expectations, the revoke documents included, prove that nothing else changed. The checks also run every other suite that calls `ari approve`, the verify suites of the earlier tasks among them.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Not authentication:** an agent can still pass the check with a pseudo-terminal of its own (`script`, Python's `pty`, or a wrapper like the test entry), so the documentation must not oversell it. The signing task is what CI can trust.
- **Revoking from scripts:** a script that revoked trust with `ari approve --config --revoke` now needs a person. The uninstall hint already tells a person to run it, and `ARI_TRUST_CONFIG` stays the switch for CI.
- **A hanging prompt:** a person who walks away leaves the prompt waiting. There is no timeout, because a timeout would only make the command fail later.
- **Stderr elsewhere:** with stderr redirected, a person sees no prompt and the command waits for a line; the contract asks for stdin and stdout only, and typing the id still works.
- **Changes during the prompt:** the services cannot see a change made while the prompt waits, because their first read comes after it, and the prompt waits as long as the person takes to read and type. The command therefore takes the frozen state before the prompt and again after it, together with the record, and refuses when the status, the stage, the question or anything the decision will hold moved, so a person never approves a tree, answers a question or accepts a contract other than the one there when the command started. What remains is the time between that second read and the service's own, a few milliseconds of ari's code with no person in between; the service's checks under the record lock cover the record, not the files. The signing task, which changes the services, can pass the confirmed values into them and close that gap.
- **What the summary does not show:** it names the stage, the question, the reason and the base move, not the contract text, the design or the tree. The person reviews those before running the command; the command guarantees only that they do not change after it started. A change made between the person's review and the command is not caught here; signed decisions and the review in CI are what cover it.
- **More hashing:** an approval now hashes the tree three times (before the prompt, after it, and in `approveStage`), and an accepted contract hashes its locked and test files twice more; each is the cost of one `git add` into a temporary index or of reading the matched files, which `ari done` already pays.
- **Refusals after typing:** a frozen-gates change, a contract problem, `--onto` on a task that has not started or an oversized answer is reported only after the confirmation, with nothing recorded; moving those checks before the prompt would mean changing the services, which the signing task rewrites.
- **Slower tests:** the test suites take slightly longer, because each approve call now passes through one more module import.
