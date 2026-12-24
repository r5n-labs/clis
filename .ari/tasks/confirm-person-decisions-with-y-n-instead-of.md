---
title: "Confirm person decisions with y/N instead of a typed task id"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/tests/cli/approve*.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - AGENTS.md
  - .ari/designs/confirm-person-decisions-with-y-n-instead-of.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "On a terminal, `ari approve <id>`, `--answer`, `--contract` (with or without `--onto`) and `--config --revoke` write their summary to stderr as before, then one question that names the decision and the task (`Approve stage <stage> of \"<id>\"? [y/N] `, `Record this answer to \"<id>\"? [y/N] `, `Accept the changed contract of \"<id>\"? [y/N] `, `Forget the trust record of <root>? [y/N] `), read one key press without Enter, and record the decision only when that key is `y` or `Y`"
    checks: [confirm]
  - id: "AC-2"
    text: "Any other answer refuses: `n`, `N`, Enter, Escape, Ctrl-C, any other key or text, and the end of input end the command with `Cancel` (exit 0; in JSON mode the error document has `_tag` `Cancel` and `exitCode` 0), write `Not confirmed, so nothing was recorded` (`so the trust record was kept` for a revoke) to stderr, and record, sign and snapshot nothing"
    checks: [confirm]
  - id: "AC-3"
    text: "The guard around the question stays: without a terminal on both stdin and stdout every confirming mode still fails with exit 1 and `_tag` `ApproveNeedsTerminal` before it reads the task, `InsideRun` and usage errors still come first, a change while the question waits still fails with `ApproveTaskChanged`, `--json` still keeps the summary and the question on stderr and only the document on stdout, and no flag, environment variable or configuration key skips the question"
    checks: [confirm, unchanged]
  - id: "AC-4"
    text: "Everything else behaves as before: the hooks still deny `ari approve` and `ari memory --restore` to agents, signing and `ari install --signing` are unchanged, and the whole ariadne suite passes"
    checks: [unchanged]
  - id: "AC-5"
    text: "The README, docs/reference.md, docs/design.md, packages/ariadne/AGENTS.md, the root AGENTS.md and SECURITY.md describe the y/N question and no longer the typed task id or the typed word `revoke`, and design.md and SECURITY.md say why the typed id was dropped: it never stopped an agent that has a terminal, so the hooks and the terminal rule are the guard and a signature is the proof"
    checks: [docs]
checks:
  confirm:
    run: bun test packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/cli/approve-done.test.ts --timeout 60000
    expect: pass
    timeout: 900
  unchanged:
    run: bun test --parallel packages/ariadne/tests --timeout 60000
    expect: pass
    timeout: 2700
  docs:
    run: "! rg -n -i 'type the task id|types the task id|typed task id|typed id|typed word|types revoke|ApproveNotConfirmed' packages/ariadne/README.md packages/ariadne/docs/reference.md packages/ariadne/docs/design.md packages/ariadne/AGENTS.md SECURITY.md AGENTS.md packages/ariadne/src"
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The owner finds the typed task id of `ari approve` tedious: every person decision (`ari approve <id>`, `--answer`, `--contract` and `--config --revoke`) makes them type the id, or `revoke`, back. This task replaces that with one y/N question that defaults to No and reads a single key: `y` or `Y` records, anything else cancels with exit 0 and records nothing.

The safeguards that actually stop an agent stay as they are: `InsideRun`, the terminal rule (`ApproveNeedsTerminal`), the shell hook that denies `ari approve` and `ari memory --restore` to agents, the re-read after the question (`ApproveTaskChanged`), signing, and the absence of any flag, variable or configuration key that skips the question. The typed id never stopped an agent that has a terminal, so dropping it loses no protection; design.md and SECURITY.md record that reasoning. `ari memory --restore` asks no question today and `ari install --signing` already asks a plain yes/no, so neither changes. JSON mode keeps its current behaviour (the question on stderr, the document on stdout), because the command's documented JSON results and every caller of `ari approve --json` depend on it.

The change stays inside `commands/approve-confirm.ts` and the terminal hint in `commands/approve.ts`, so the parallel presence work on `ari approve` can merge it. A reviewer verifies it with `tests/cli/approve-terminal.test.ts` (a real pseudo-terminal for y, Y, n, Enter, Escape, Ctrl-C and other keys, the fake-terminal entry for the exact stderr and the JSON documents, and the refusals without a terminal), `tests/cli/approve-done.test.ts`, and the whole ariadne suite.
