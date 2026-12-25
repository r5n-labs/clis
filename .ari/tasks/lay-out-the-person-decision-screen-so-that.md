---
title: "Lay out the person decision screen so that it reads at a glance"
pack: "basic"
priority: "high"
scope:
  - packages/ariadne/src/commands/approve-screen.ts
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/tests/helpers/approve-prompt.ts
  - packages/ariadne/tests/cli/approve-terminal.test.ts
  - packages/ariadne/tests/cli/approve-done.test.ts
  - packages/ariadne/tests/cli/decisions-sign.test.ts
  - packages/ariadne/tests/snapshots/auto.test.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/domain/visible-text.ts
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/tests/helpers/pty.ts
  - packages/ariadne/tests/helpers/terminal-entry.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Before its question, `ari approve` shows a heading that names the decision, the task's title and id once each, and one labelled row per fact (approver; question and answer; reason and base; repository; signature); the question is short (`Approve this stage?`, `Record this answer?`, `Accept this contract?`, `Forget this trust record?`) and ends in `[y/N] `"
    checks: [screen, signing]
  - id: "AC-2"
    text: "Long text wraps at words within the terminal's width, a word longer than a line is cut, and every line of a row's text starts to the right of the labels, so text from a task that repeats the question cannot pass for it; hidden characters stay escaped"
    checks: [screen]
  - id: "AC-3"
    text: "After a decision the command prints one line that starts with a tick and says what was recorded, with the details (decision entry, snapshot, a task that stays done) indented below; the JSON documents are unchanged"
    checks: [screen, results]
  - id: "AC-4"
    text: "The confirmation itself is unchanged: it needs a terminal, reads one key, records only for `y` or `Y`, discards keys pressed early, restores the terminal, and refuses a task that changed meanwhile"
    checks: [screen, results]
checks:
  screen:
    run: bun test packages/ariadne/tests/cli/approve-terminal.test.ts --timeout 60000
    expect: pass
    timeout: 300
  results:
    run: bun test packages/ariadne/tests/cli/approve-done.test.ts packages/ariadne/tests/snapshots/auto.test.ts --timeout 60000
    expect: pass
    timeout: 300
  signing:
    run: bun test packages/ariadne/tests/cli/decisions-sign.test.ts --timeout 60000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
`ari approve` printed its summary, the whole question of a blocked task and the prompt as one block in one colour, with the task id up to four times and lines cut in the middle of a word by the terminal. A person could not see at a glance what they were deciding.

This task moves the layout to `commands/approve-screen.ts` and changes only what the command shows, not how it confirms.

A reviewer verifies it with `packages/ariadne/tests/cli/approve-terminal.test.ts`: the exact screens under "the summary and the confirmation", and "wraps long text at words, and keeps every line of it to the right of the question" on a real pseudo-terminal of 80 columns.
