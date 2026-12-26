# Record the listed decisions with one confirmation

## Problem

Bare `ari approve` lists every decision that waits in the clone, each with a code, and agents propose the texts with `ari propose`. The list is read-only: to act on it, a person still copies a task id, composes `--answer <text>` or `--contract --reason <text>` from the proposal that they just read, and runs and confirms one command per decision. Three decisions cost three long commands and three touches.

## Context

- `services/approvals/inbox.ts` `collectInbox` surveys the worktrees and `items.ts` `taskItems` builds the items. The code of an item is a digest of its view: kind, task, holder, basis, frozen state, and the hashes of the proposed text. `items.ts` keeps its own `frozenState`, `dryRun` and `UNFROZEN`, copies of what `commands/approve-confirm.ts` has.
- `commands/approve-confirm.ts` `confirmTaskDecision` guarantees for one decision: the status rules first, then the signer, the presence method, the frozen state, one screen, the confirmation, a second read that refuses with `ApproveTaskChanged`, and a signer that is wrapped by the displayed-state guard.
- `services/workflow.ts` `approveStage`, `resolveTask` and `amendTask` read the task when they are called and only then find a contract with problems, an answer without room or with private data, or changed frozen gates. Everything they check comes before they call `signer.sign`, and they write only after it.
- `grantTrust(root, config, shown)` refuses when the commands differ from the shown ones, and records the trust for the repository.
- cli-core refuses a repeated option (`--accept can only be provided once`) for every CLI; `commaList` already reads `--agent claude,codex` and other lists.
- An answer or a contract acceptance lengthens the record's history, so a proposal that was filed before it is stale afterwards.
- `reviewedState` leaves `.ari/tasks/**` and `.ari/knowledge/**` out of the tree hash, so recording one decision does not change the tree that a stage approval covers.
- Knowledge consulted:
  - the-decision-services-approvestage-resolvetask-amendtask: a confirmation is invisible to the services, so the second read stays.
  - tests-reach-the-y-n-confirmation: the test entries through which every recording form runs.
  - presence-tests-fake-touch-id-only: the only seam for Touch ID in tests.
  - ssh-keygen-y-verify-apple-openssh: the user-presence flag is read from the signature.
  - the-interminal-helper-in-tests-helpers: mocked prompts ignore `validate`, so the picker also needs a pseudo-terminal test.
  - run-the-whole-ariadne-suite-with: the suite runs with `--parallel`.

## Options

1. **One pipeline for one or many decisions (chosen).** `confirmTaskDecision` becomes a function over a list: the released forms pass one decision, the picker and `--accept` pass the picked ones. One screen, one digest, one set of guarantees; the forms cannot drift apart. It costs a rewrite of `approve-confirm.ts`, whose released behaviour the existing tests pin.
2. **Loop over the released forms.** Small, but one confirmation per decision, which is the complaint itself. Rejected.
3. **A second pipeline for batches.** Leaves the released forms alone, and leaves two copies of the rules that protect a person. Rejected.

For several codes: **a comma list, `--accept A,B` (chosen)**, or a repeatable option in cli-core. The second changes the parser, the types and the help of five CLIs for one option, while the comma form already exists in ari and is shorter to copy.

For a failure halfway: **stop, keep what is recorded and report every decision (chosen)**; or go on with the rest, which records after the person may have pulled the key; or roll back, which would rewrite records, knowledge entries and signatures that other processes may already have read.

## Decision

**The forms.** `approveMode` gains `accept`. `--accept <code>[,<code>...]` excludes the id and every other mode option; codes are read without regard to case, and a word that cannot be a code is a usage error. Bare `ari approve` prints the read-only list without a terminal, with `--json`, or when nothing can be decided; at a terminal it asks.

**The list** gains, per item, `command`: `ari approve --accept <code>` when the item is complete, null when it lacks a text or cannot be decided. A stage whose contract changed needs that contract accepted first, so its command names both codes, and it has none while the contract's reason is missing. With more than one complete item the document and the text also carry the one command for all of them. `ari propose` prints the command of its item, so an agent can hand it over.

**The picker.** cli-core `multiselect` with one row per item that can be decided and nothing preselected; items that cannot be decided are printed above it with the reason. With exactly one item that can be decided there is no picker. For a picked item without a text ari asks for it with `text`. Esc, Ctrl-C or no answer end as `Cancel` and record nothing.

**The pipeline**, `decideTogether(choices)` in `commands/approve-confirm.ts`. A choice holds the decision, the state it was read from, and who wrote its text. For a listed item that is the very state from which its code was computed, so the screen shows what the code stands for and no proposal file is read again. In this order:

1. Every decision passes the status rules, and a rehearsal: the recording service itself, called with a signer that stops it where it would sign. The rehearsal finds a contract with problems, a text without room or changed gates before anybody is asked. A stage that follows its own contract in the same batch cannot be rehearsed and is checked against the status rules only.
2. The signers are prepared (`decisionSigner`), then the presence method is resolved once.
3. One screen shows every decision in full; `n of m` precedes each heading when there are several. A text from a proposal gets the row `Written by` with `an agent`, or `an agent of ari run`. Commands to trust are listed one per line. The worktree is named as today.
4. One confirmation covers a digest over all decisions: for each its root, kind, texts, status, stage, question and frozen state, or the hash of the commands.
5. Everything is read again and compared. One difference refuses the whole batch with `ApproveTaskChanged` (`TrustedCommandsChanged` for commands), and nothing is recorded.
6. The decisions are recorded in the order trust, contract, answer, stage, by task. Before each further one its task is compared again, now with the record that ari's own previous decision left, and its signer is guarded against the same record.
7. The recorded decision's proposal is removed, and with it any older proposal of the same kind for the task.

**Signing.** With a key and every decision signed, no challenge is signed: each signature is the touch for its decision, as today. With a key and at least one decision that is not signed (trust, or a policy that is off), one challenge over the whole digest comes first. The last line of the screen says how many touches follow and for what. With Touch ID or a terminal, one confirmation is followed by the signatures.

**Failure halfway.** ari stops at the first decision that fails. When nothing was recorded yet, the command fails with that error, as the single form does. Otherwise it writes the normal result document, in which every decision has the outcome `recorded`, `failed` (with the error's tag, message and hint) or `not-reached`, and exits 1. The text report says the same line by line. Running the bare form again lists what still waits.

**One touch at a time.** A key press goes to the terminal in front of the person, but a touch goes to whichever request is open. ari therefore holds `~/.ari/confirm.lock` from the screen to the last touch when the method is a key or Touch ID; a second request fails at once with `PresenceBusy`. A lock whose process is gone is taken over.

**Shared code.** `services/approvals/state.ts` holds the read, the status rules, the frozen state and the two comparisons; `items.ts` and `approve-confirm.ts` lose their copies. `services/approvals/record.ts` holds the recording and the rehearsal.

**How an agent could decide in the person's place.**

- *Rewrite the proposal between the list and the command:* the code no longer matches. A code has 40 bits, so an agent can prepare two texts with the same code; the code therefore only picks, and the screen shows, and the digest covers, the text that will be recorded. Two items with one code are refused.
- *Rewrite it between the screen and the touch:* the text is held in memory from the read that built the screen, and that text is recorded.
- *Change the contract, tree, gates or question meanwhile:* steps 5 and 6, and the guard on the signer.
- *Make a text look like another decision or like the question:* texts stay right of the labels, hidden characters are escaped, titles are one line, and only ari writes at the margin. The proposal's own time is not shown, because it is free text.
- *Hide one decision among many:* each is numbered on the screen, the reason in the Touch ID dialog names the count and the tasks, and sizes are limited by `ari propose` and by the reader.
- *Start a second request at the same moment* so that the touch answers the wrong one: the lock.
- *Press `y` through a pseudo-terminal, use another `HOME`, or edit the record:* unchanged from today and described in `SECURITY.md`; the shell hook still refuses every form to agents.

## Acceptance criteria

- AC-1: the list carries the command that records each complete item, and one for all; the read-only form is unchanged otherwise and records nothing.
- AC-2: `--accept` records the listed items by code after one confirmation, without a terminal, and refuses unknown, ambiguous and incomplete codes before anybody is asked, recording none.
- AC-3: at a terminal the bare form picks, asks for missing texts, and confirms once.
- AC-4: the one screen shows every decision in full, says when an agent wrote a text, and the digest covers all of them.
- AC-5: the guarantees of the single form hold for every decision of a batch, including a rewritten proposal and a change behind an open dialog, and problems that only the recording finds are found before anybody is asked.
- AC-6: a failure halfway keeps what is recorded, records nothing further and is reported exactly.
- AC-7: keys, with and without a signing policy, and the one-touch-at-a-time lock.
- AC-8: the released forms keep their behaviour, no test can reach a real dialog, and the docs describe the new forms.

## Scope

- Changed: `commands/approve.ts`, `approve-confirm.ts`, `approve-screen.ts`, `approve-inbox.ts`, `approve-render.ts`, `propose.ts`; `services/approvals/items.ts`, `inbox.ts`, `digest.ts`, `proposals.ts`; `services/presence/` for the lock.
- New: `commands/approve-pick.ts`, `services/approvals/state.ts`, `services/approvals/record.ts`, `services/presence/turn.ts`, and tests.
- Docs: README, `docs/reference.md`, `docs/design.md`, `SECURITY.md`, `packages/ariadne/AGENTS.md`.
- Untouched and locked: `services/workflow.ts`, `services/decisions/**`, `services/hooks/**`, `services/trust/**`. Agents still may not run any form.

## Risks and open questions

- **The rehearsal calls the recording services before the confirmation.** It relies on them signing before they write. A test compares every file of the fixture before and after a rehearsal of each kind, so a service that wrote earlier would fail it.
- **A real Touch ID dialog in a test.** The new forms contain the word that routes to the presence entry, the pin test names them, and the first runs happen under a sandbox profile that denies `/usr/bin/osascript`.
- **A sibling proposal goes stale.** When a person records only the contract of a task whose answer was proposed too, the answer's proposal is stale afterwards and is listed so. Recording both together avoids it.
- **A long screen.** Several long texts can scroll the first decision out of view. The numbering says how many there are; ari does not page.
- **A home that cannot be written** makes a touch fail closed, because the lock cannot be taken.
- Open questions: none that need a person.
