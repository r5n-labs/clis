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

The one guard in the command is `requireOutsideRun("ari approve")` (`commands/shared.ts`), which refuses when `ARI_RUN` is set. An agent inside an unattended run defeats it with one command. I reproduced this: inside `ARI_RUN=run-1`, `sh -c 'env -u ARI_RUN ari approve <id>'` approved the design stage, and `ari done` then advanced the task. The agent hooks refuse the command text, but the hooks are not a boundary, because an agent can get past them.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The owner's decision.** `ari approve` refuses unless stdin and stdout are a terminal and the person confirms, in every mode except `--config --yes`; this is a speed bump, documented as not authentication, and `ARI_RUN` stays as a guard too.

**The command** (`commands/approve.ts`):
- `approveMode` picks `stage`, `answer`, `contract` or `config`, and throws `UsageError` (exit 2) for bad combinations.
- `requireHeldHere` comes next, then `approveStage`, `resolveTask` or `amendTask` (`services/workflow.ts`).
- These three services are the only production callers that record people's decisions.
- `--config` has its own flow (`commands/trust-mode.ts`): it shows the commands and trusts them only through cli-core's `confirm` when `canPrompt()`; `--yes` trusts without asking; `--revoke` forgets the record at once, before it reads anything from `.ari/`.

**Terminals in cli-core:** `hasTerminal()` is `process.stdin.isTTY && process.stdout.isTTY`, and `canPrompt()` is false in JSON mode. The core prompts assert `canPrompt`, so they cannot run with `--json`.

**What the tests expect:**
- `tests/snapshots/auto.test.ts` pins the exact stdout of `ari approve <id>` (`Approved stage design of "<id>" as Ari Tester\n`), so a prompt must never go to stdout.
- About a hundred approve calls in some 35 test files go through `ari()` in `tests/helpers/cli.ts`, which spawns the CLI with piped stdio.
- `tests/cli/approve.test.ts`, `tests/cli/trust.test.ts` and `tests/cli/install.test.ts` call `ari approve --config --revoke` with piped stdio, mostly with `--json`, and pin its document.
- `tests/helpers/pty.ts` `inPty` drives a real pseudo-terminal with `Bun.Terminal`, and waits for clack prompts (`◆  <prompt>`).
- The root AGENTS.md asks for a flag for every prompt, and is kept under 150 lines (149 today). This prompt deliberately has no flag, because a flag that skips it would undo it; the guides must say so, or a later review flags it.

**Knowledge entries consulted:**
- the-design-gate-checks-structure-only: a person's approval is what gives a design its weight, so recording one must need the person.
- ari-covers-the-run-loop-task: people's decisions stay local commands in git, not a service; this keeps `ari approve` a local command.
- r5n-cli-core-testing-is-test: the test-only entry lives under `tests/helpers`, never in `src`, so no bundle carries it.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Require a terminal and a retyped word** (the task id, or `revoke`), with a plain line read from stdin and the prompt on stderr.
   - **Cost:** about a hundred test calls must go through a helper that provides a terminal-flagged entry. It is a speed bump only: a process that fakes a terminal passes it.
2. **Use cli-core's `text` or `confirm` prompt.**
   - **Cost:** they refuse in JSON mode, so `ari approve --json` and `ari approve --config --revoke --json` would stop working on a terminal, and their output mixes into what a test can read.
3. **An environment variable that tests set to skip the check.**
   - **Cost:** an agent sets it too. Rejected.
4. **Signatures only.**
   - **Cost:** they authenticate only when a repository sets them up. Without signing, nothing would slow an agent down. The owner asked for both: this task is the speed bump, and a later task adds signing.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1.

### The new module
`commands/approve-confirm.ts` exports two functions.

**`requireDecisionTerminal(form: string)`.** It throws `Exit` with tag `ApproveNeedsTerminal`, exit 1, unless `process.stdin.isTTY === true && process.stdout.isTTY === true`:
- message: `'ari approve' records a person's decision and needs a terminal: stdin and stdout must both be terminals`;
- hint: `A person runs '<form>' in their own terminal and types the word it asks for; agents and scripts cannot record decisions`.

**`confirmTyped({ expected, summary, form })`.** It writes the summary lines, with `escapeHidden` applied, then `Type <what> to confirm: ` to stderr, where `<what>` is `the task id` or `revoke`. It reads one line from stdin with `node:readline` (`createInterface({ input: process.stdin, terminal: false })`), closes the interface and pauses stdin. Then:
- **The exact expected text:** it returns.
- **Any other text, an empty line or the end of input:** it throws `Exit` with tag `ApproveNotConfirmed`, exit 1:
  - message: `Nothing was recorded: the typed text is not "<expected>"`, or `Nothing was recorded: the input ended before "<expected>" was typed`;
  - hint: `Run '<form>' again and type <expected> exactly`.

### The summaries
- **stage:** `Approve stage <stage name> of "<id>" as <git user.name>.` The stage name comes from the task's current stage, and a missing `git user.name` fails before the prompt as today.
- **answer:** `Answer the question of "<id>": <question>` and `with: <answer>`.
- **contract:** `Accept the changed contract of "<id>": <reason>`, plus ` (base moves onto <onto>)` when `--onto` is given.
- **revoke:** `Forget the trust record of <root>.`; the expected text is `revoke`.

### The order in `run`
1. `requireOutsideRun` (unchanged; `InsideRun` comes first).
2. `approveMode` (usage errors stay exit 2).
3. `projectRoot`, and `requireHeldHere` for the task modes.
4. For `stage`, `answer`, `contract` and `--config --revoke`: `requireDecisionTerminal`, the summary, then `confirmTyped`.
5. Then the service, or `revokeTrust`, is called exactly as today.

`--config --revoke` still reads nothing from `.ari/` before it forgets the record, so it keeps working when `.ari/` is missing or broken. `--config --yes` is untouched, as the owner decided: it is the documented way to trust from a setup script after reading the commands. Plain `--config` without `--yes` is untouched too: it records trust only through its existing terminal confirmation, and without a terminal it only shows the commands.

### Tests
**A test-only entry.** `tests/helpers/terminal-entry.ts` marks both streams as terminals and then imports `src/cli.ts`:

```ts
Object.defineProperty(process.stdin, "isTTY", { value: true });
Object.defineProperty(process.stdout, "isTTY", { value: true });
```

**The shared helper.** `tests/helpers/cli.ts` `ari()` routes through that entry any argv whose first word is `approve` and that either does not contain `--config`, or contains `--config` and `--revoke` without `--yes`. It types `revoke\n` on stdin when the argv holds `--revoke`, and otherwise `<id>\n` with the first positional (or an empty line when there is none, which only usage errors reach), unless the caller passes its own stdin. `ariJson` and `expectOk` call `ari()`, so they follow, and no existing test changes its own lines. The `ari` shim that fake agents call keeps the plain entry, so an agent's `ari approve` still meets the real checks. `tests/memory/helpers.ts` gets the same routing if any of its callers approve.

**Real terminals.** `tests/helpers/pty.ts` gains `PtyStep.plain?: true`, which waits for the plain text of the prompt instead of the clack marker.

**`tests/cli/approve-terminal.test.ts`** covers:
- the refusal under each of the four modes with piped stdio (record, trust record, knowledge and snapshots unchanged);
- the refusal through `env -u ARI_RUN` inside `ARI_RUN` (case F);
- `InsideRun` first;
- usage errors before the terminal check;
- in a real pseudo-terminal: approval with the right id, refusal with a wrong id and with the end of input, `--revoke` with `revoke` and with another word, and `--json` keeping the document on stdout;
- `--config --yes` with piped stdio.

### Documentation
- `docs/reference.md` (approve and trust), `docs/design.md` (Security), the README's people-only paragraph and `SECURITY.md` describe the rule and say plainly that it is not authentication.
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
- `tests/helpers/cli.ts`, `tests/helpers/pty.ts` and a new `tests/helpers/terminal-entry.ts`, plus `tests/memory/helpers.ts` if needed;
- the new `tests/cli/approve-terminal.test.ts`;
- the reference, the design document, the README, `SECURITY.md`, `packages/ariadne/AGENTS.md` and the root `AGENTS.md`.

**Leaves alone:**
- the services that record decisions;
- `--config` and `--config --yes`;
- the agent hooks;
- the output documents of approve.

`tests/cli/approve.test.ts`, `tests/snapshots/auto.test.ts`, `tests/cli/install.test.ts` and `tests/cli/trust.test.ts` are locked, so their stdout and JSON expectations, the revoke documents included, prove that nothing else changed.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Not authentication:** an agent can still pass the check with a pseudo-terminal of its own (`script`, Python's `pty`, or a wrapper like the test entry), so the documentation must not oversell it. The signing task is what CI can trust.
- **Revoking from scripts:** a script that revoked trust with `ari approve --config --revoke` now needs a person. The uninstall hint already tells a person to run it, and `ARI_TRUST_CONFIG` stays the switch for CI.
- **A hanging prompt:** a person who walks away leaves the prompt waiting. There is no timeout, because a timeout would only make the command fail later.
- **Slower tests:** the test suites take slightly longer, because each approve call now passes through one more module import.
