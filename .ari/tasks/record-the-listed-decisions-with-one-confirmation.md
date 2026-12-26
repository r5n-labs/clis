---
title: "Record the listed decisions with one confirmation"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-*.ts
  - packages/ariadne/src/commands/propose.ts
  - packages/ariadne/src/services/approvals/**
  - packages/ariadne/src/services/presence/**
  - packages/ariadne/src/services/record-lock.ts
  - packages/ariadne/tests/cli/approve*.test.ts
  - packages/ariadne/tests/cli/propose*.test.ts
  - packages/ariadne/tests/cli/presence*.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/services/approv*.test.ts
  - packages/ariadne/tests/services/presence*.test.ts
  - packages/ariadne/tests/helpers/approve-*.ts
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/helpers/presence*.ts
  - packages/ariadne/tests/helpers/pty.ts
  - packages/ariadne/tests/helpers/terminal*.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock:
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/decisions/**
  - packages/ariadne/src/services/hooks/**
  - packages/ariadne/src/services/trust/**
depends: []
criteria:
  - id: "AC-1"
    text: "The read-only list: bare ari approve without a terminal, with --json, or when nothing can be decided prints the list and writes nothing. Every item of the JSON document has the key command: 'ari approve --accept <code>' for an item that is acceptable and lacks no text, null otherwise; a stage whose contract changed names the contract's code and its own, or null while the contract lacks its reason; the document has a top-level command that records every complete item, null when there is none. The text shows the command under each complete item, says for an item without a text how it gets one, and with two or more complete items ends with the one command for all. ari propose prints and returns the command of the item it filed"
    checks: [inbox]
  - id: "AC-2"
    text: "ari approve --accept <code>[,<code>...] records exactly the listed items with these codes after one presence confirmation, over pipes with the fake Touch ID and at a terminal, for each of the four kinds (answer, contract with a base move, stage, commands to trust), also for items of two worktrees and for a contract and an answer or a contract and a stage of one task; the dialog is asked once. Lower case is accepted; a malformed or empty code, an id and every other mode option next to --accept are usage errors (exit 2). An unknown or outdated code (ApproveCodeUnknown), a code that two items share (ApproveCodeAmbiguous), an item without its text (ApproveItemIncomplete) and a stage without its changed contract (ApproveContractFirst) fail before anybody is asked, and then nothing is recorded for any code of the command. Inside ari run the form fails with InsideRun"
    checks: [accept]
  - id: "AC-3"
    text: "At a terminal the bare form shows a picker of the items that can be decided with nothing preselected (space toggles, a picks all, Enter goes on), prints items that cannot be decided with their reason, skips the picker when exactly one item can be decided, asks for the answer or reason of a picked item that nobody proposed, and then confirms once on the one screen; Esc or Ctrl-C in the picker or in a text prompt and any key but y at the question record nothing and exit 0. Shown with mocked prompts and in a pseudo-terminal"
    checks: [picker]
  - id: "AC-4"
    text: "One screen shows every picked decision in full: heading with n of m when there are several, task title and id, question, answer, reason, base move, approver, every command to trust with its model and environment, the worktree when it is not the current one, the signature line, and Written by with 'an agent' (or 'an agent of ari run') for a text that came from a proposal and not for a text that the person typed; hidden characters are escaped and every line of a text stays right of the labels, so a text cannot pass for another decision or for the question. A screen of one decision is byte for byte the one of 0.17.0. The digest that is confirmed changes when any decision of the batch changes, and the Touch ID reason of a batch is one line within REASON_MAX_CHARS that names the count and the tasks"
    checks: [accept, guard]
  - id: "AC-5"
    text: "For every decision of a batch: status rules and problems that only the recording service finds (a contract with problems, an answer with private data) fail before anybody is asked; the text that was shown is recorded even when the proposal file is rewritten while the confirmation waits; a changed working tree, contract, question or command list behind an open dialog refuses the whole batch with ApproveTaskChanged or TrustedCommandsChanged and records nothing; with a signing policy the displayed-state guard compares each decision with the state it was shown in, allowing only for what ari itself recorded before it in the same batch. The inbox and the confirmation share one frozenState, one set of status rules and one comparison; a rehearsal of each kind leaves every file of the repository unchanged. A recorded decision removes the proposal it came from and any older one of its kind for the task"
    checks: [accept, guard]
  - id: "AC-6"
    text: "When a decision fails after an earlier one of the batch was recorded, ari records nothing further, keeps the earlier ones, exits 1 and reports every decision of the batch as recorded, failed (with _tag, message and hint) or not-reached, in the JSON document and in the text; when the first one fails the command fails with its own error. The bare form lists the remaining ones afterwards"
    checks: [accept]
  - id: "AC-7"
    text: "Keys: without a signing policy one ari-presence challenge confirms a batch of two; under decisions.signing required each decision carries its own ari-decision signature with the user-presence flag and no challenge is signed; a batch of a signed decision and commands to trust signs one challenge and one decision; the last line of the screen says how many touches follow and what for; a key that refuses the second signature leaves the first decision recorded and reported. While a key or Touch ID request is open, a second one of the same home fails with PresenceBusy before it shows a dialog, a lock whose process is gone is taken over, and the terminal method takes no lock"
    checks: [keys, presence]
  - id: "AC-8"
    text: "The released forms (<id>, --answer, --contract, --config, --config --yes, --config --revoke) keep their screens, documents, messages and tags. The new forms start through the two test entries, which the pin test names, so no test shows a real Touch ID dialog. README, docs/reference.md, docs/design.md, SECURITY.md and packages/ariadne/AGENTS.md describe the picker, --accept, the order and report of a batch, the touches and the lock; the drift, help and docs tests and the whole ariadne suite pass"
    checks: [approve, presence, docs, suite]
checks:
  inbox:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve-inbox.test.ts packages/ariadne/tests/cli/approve-inbox-proposals.test.ts packages/ariadne/tests/cli/propose.test.ts packages/ariadne/tests/services/approvals-code.test.ts packages/ariadne/tests/services/approvals-proposals.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  accept:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve-accept.test.ts packages/ariadne/tests/cli/approve-accept-refusals.test.ts packages/ariadne/tests/cli/approve-accept-report.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  picker:
    run: bun test packages/ariadne/tests/cli/approve-picker.test.ts --timeout 120000
    expect: pass
    timeout: 900
  keys:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve-accept-key.test.ts packages/ariadne/tests/cli/approve-key.test.ts --timeout 120000
    expect: pass
    timeout: 900
  guard:
    run: bun test --parallel=4 packages/ariadne/tests/services/approve-displayed.test.ts packages/ariadne/tests/services/approve-together.test.ts --timeout 120000
    expect: pass
    timeout: 900
  approve:
    run: bun test --parallel=4 packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/approve-done.test.ts packages/ariadne/tests/cli/approve-terminal.test.ts packages/ariadne/tests/cli/approve-touch-id.test.ts packages/ariadne/tests/cli/approve-holder.test.ts packages/ariadne/tests/cli/run-people.test.ts --timeout 240000
    expect: pass
    timeout: 1800
  presence:
    run: bun test --parallel=4 packages/ariadne/tests/services/presence.test.ts packages/ariadne/tests/services/presence-key.test.ts packages/ariadne/tests/services/presence-touch-id.test.ts packages/ariadne/tests/services/presence-turn.test.ts packages/ariadne/tests/cli/presence-terminal.test.ts --timeout 120000
    expect: pass
    timeout: 900
  docs:
    run: bun test --parallel=4 packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/cli/agents-block.test.ts --timeout 120000
    expect: pass
    timeout: 900
  suite:
    run: bun test --parallel --timeout 120000 packages/ariadne/tests
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Bare `ari approve` lists what waits for a person, and `ari propose` files the texts, but a person still composes and confirms one long command per decision. This task makes the list actionable:

- `ari approve --accept <code>[,<code>...]` records listed items by code under one presence confirmation, so it works through Claude Code's `!` prefix with Touch ID and copies nothing longer than a code.
- At a terminal, bare `ari approve` offers the same list as a picker, asks for texts that nobody proposed, and confirms once.
- One screen shows every decision in full and says when an agent wrote a text; one digest covers all of them. Everything that the single form guarantees holds for each decision, through one shared pipeline.
- With a signing policy each decision still carries its own signature, so a key needs one touch per decision, and the screen says so.
- When recording fails halfway, earlier decisions stay recorded and the report names what was recorded, what failed and what was not reached.

cli-core refuses a repeated option for every CLI, so several codes are a comma list, like `--agent claude,codex`.

Out of scope: agents may still run no form of `ari approve`; `ari install --presence`, the hook and the texts that teach agents the new way belong to the next task.

Verification: the checks above. No test shows a real Touch ID dialog or needs a real key: the fake Touch ID replaces `PRESENCE_PROVIDERS.touchId`, and the stand-in sk signer works with the real `ssh-keygen -Y verify`.
