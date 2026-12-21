# Keep one active task in each worktree and evidence on the judged tree

## Problem

TLA+ models of one worktree's active pointer (`<git-path>/ari/active.json`) and its task records, checked with two concurrent ari processes and one crash, found three defects in `packages/ariadne/src/services/workflow.ts`. The first and third reproduce against the code at the base commit.

1. **`ari done` deletes the pointer of a task just started.** `completeStage` settles the last stage under the record lock (`updateRecord`), and only then calls `clearActive(workspace.state)`, which removes `active.json` whatever task it names (`store.ts`, `rmSync(..., { force: true })`). Counterexample:
   - `ari task c --start`; the pointer names c.
   - `ari done` for c runs its gates and records c as `done`.
   - `ari task a --start` takes the claim lock. `requireFreeWorktree` sees the pointer name c, which is done, so the worktree is free. It records a as active, writes the pointer for a and reports success.
   - `ari done` for c now calls `clearActive` and deletes a's pointer.
   - a is active with no pointer, so `ari task b --start` passes `requireFreeWorktree` too: two active tasks in one worktree. `docs/design.md` (the `--start` row) promises that two starts "never hold one task twice or two tasks in one worktree".
2. **A start that stops between its two writes leaves an orphan.** Inside the claim lock `startTask` writes the record (`updateRecord(..., begin)`) and then the pointer (`writeActive`). A crash, a signal or a failed write between them leaves an active task that no pointer names. The next start in the worktree sees no pointer and is allowed: two active tasks again.
3. **Evidence names a tree that its gates never judged.** `completeStage` hashes the working tree (`treeHash(root, [RECORD_GLOB])`) before `evaluateStage` and stores that hash in the evidence, the failure, the waiting result and the `done` journal event. A check or invariant that rewrites a file in scope (a generator, a formatter) makes the gates judge one tree while the record names another. Three readers trust that hash:
   - the stop hook (`services/hooks/policy.ts`, `stopDecision`) allows the agent to stop when the current tree equals the last evidence's tree;
   - stored review reuse (`services/review/stored.ts`, `storedReview`) keeps a failed review verdict while the tree equals `lastFailure.treeHash`;
   - `services/run-queue/integrate.ts` skips `ari verify` when the tree still equals the last evidence's tree.

   With a check `printf 'good\n' > src/f.txt` and a committed `src/f.txt` of `bad`, `ari done` today records evidence whose tree hash is the tree with `bad`, on which the check `grep -q good src/f.txt` fails.

## Context

What exists and must be respected:

- `services/store.ts`: `readActive(state)` parses the pointer and throws an `Exit` on a broken file; `writeActive(state, pointer)` writes it atomically; `clearActive(state)` removes it unconditionally. `claimLockPath(root)` is `<git-common-dir>/ari/locks/tasks.claim.lock`, shared by every worktree. `updateRecord` re-reads and writes a record under its record lock.
- `services/record-lock.ts`: `withLock` (synchronous body) and `withLockWhile` (async body) take an exclusive lock file with the pid and start time, break a stale one and time out after 10 seconds with "Another ari process is still changing ...". Neither is re-entrant.
- `services/workflow.ts`:
  - `startTask` checks `requireClaimable` (free worktree and not held elsewhere) before and again inside `claimed`, which holds the claim lock for the whole claim; `claimed` is the only user of `claimLockPath` in `src/`. The adopt path (`adoptTask`) only writes the pointer.
  - `requireFreeWorktree` treats the worktree as free when the pointer is missing, names the task being started, names an unknown task, or names a task that is neither `active` nor `blocked`. So a pointer that names a `ready` task already leaves the worktree free.
  - `completeStage` is the only caller of `clearActive` in `src/`. No caller of `completeStage` holds the claim lock (`run-loop.ts` calls it bare), so taking that lock inside it cannot deadlock.
  - Unrecorded outcomes: `unavailable` and the `successOnly` filter return `recorded: false` without touching the record; `failed`, `escalated`, `waiting` and `passed` write it through `settle`, which already refuses a record whose gate inputs changed meanwhile with "changed while its gates ran".
- `services/gates.ts` already compares states around a review: "the working tree changed while the review ran" and "the working tree changed while the gates after the review ran". Those are gate results; the tree comparison of `completeStage` covers the whole stage and every gate kind.
- `services/repo.ts` `changedFilesBetween(root, base, commit)` runs `git diff --name-only -z` between two tree-ish objects, so it lists the paths that differ between two trees that `treeHash` wrote.
- Other readers of the pointer tolerate a pointer to a task that is not active or blocked: `services/hooks/active.ts` (`holds`) treats it as idle, `next()` falls back to the full listing, `requireActiveTask` refuses with "is ready, not active". A pointer to a done task, left by a process that stopped between settle and clear, is already such a case.
- `services/worktrees.ts` `claimsElsewhere` reports every task that another worktree's pointer names, whatever its status, because records are per branch.
- Tests: `tests/services/workflow.test.ts` (in-process service calls, `perTestRepo`, `readyContract`, `clock`), `tests/helpers/cli.ts` (`ari`, `cliEnv`, `CLI_ENTRY`), and `tests/helpers/terminal.ts`, which mocks a module only inside a child `bun --eval` process that then imports the CLI entry. Several tests use `chmodSync` on a directory to make a write fail.
- The TLA+ model with fixes 1 and 2 (`pointer-fixed2-crash-2t`) passes both properties, "a start that reported success keeps its task pointed until it is done" and "at most one task started here is active or blocked", over 10,758 distinct states with one crash.

Knowledge entries consulted:

- no-source-or-test-file-may: `workflow.ts` has 838 lines and `tests/services/workflow.test.ts` 678 on the base commit; with this change they reach about 920 and 705, so the new pointer tests go into a new file, `tests/services/active-pointer.test.ts`.
- spend-agents-last-run-bun-check: verify with the focused tests and `bun check` first.
- the-design-gate-checks-structure-only: the decision states the functions, order, messages and tag exactly, so a review can check them.
- run-the-whole-ariadne-suite-with: the `unchanged` check runs its eight files with `--parallel`; one after another they take over ten minutes.

## Options

**A. Compare-and-delete under the claim lock; pointer before record; hash the tree after the gates.** (The fixes the model checked.)
- Cost: `ari done` takes the claim lock briefly once per finished task, and a second tree hash (one `git add --all` into a temporary index) per `ari done` that passes.
- A crash between the pointer write and the record write leaves a pointer to a ready task, which this worktree treats as free and another worktree treats as held (`claimsElsewhere`) until a start or adopt here replaces it.

**B. Compare-and-delete without a lock.** Cost: nothing, but the read and the delete are two steps; a start that writes its pointer between them still loses it. Rejected: it narrows the window instead of closing it.

**C. Keep the record-first order and make `requireFreeWorktree` scan every record for an active task without a pointer.** Cost: reads every record on each start, and cannot tell an orphan of this worktree from a task that another worktree holds, because records are per branch and the pointer is the only per-worktree fact. Rejected.

**D. Hash the tree only after the gates.** Cost: equally cheap, but a gate that changes the tree and leaves it changed would then record the changed tree, on which the earlier gates never ran. Rejected: only an unchanged tree at both ends ties the hash to the gates.

**E. Refuse every recorded outcome when the tree changed, failures and waiting results included.** Cost: a stage whose checks fail while one of them rewrites a file would never spend its budget, and it changes what `tests/services/workflow.test.ts` ("a check that rewrites the files undoes an approval / a review command") pins: those gates already judge the change themselves (an approval that no longer matches, "the working tree changed while the gates after the review ran") and record a `waiting` result or a spent attempt. Rejected: only a pass needs the guarantee, because only evidence is trusted in the direction that lets work through.

## Decision

Option A, because it is the only one that the model checked to keep one active task per worktree with concurrent starts, finishes and a crash, and it ties every evidence tree hash to a tree that the gates saw at their start and at their end.

### 1. Clearing the pointer (`store.ts`, `workflow.ts`)

- `clearActive(state: string, id: string): void` removes `active.json` only when `readActive(state)?.task === id`; otherwise it leaves the file alone.
- `completeStage` replaces `clearActive(workspace.state)` with `await releaseWorktree(workspace, contract.id)`:

```ts
async function releaseWorktree(workspace: Workspace, id: string): Promise<void> {
  withLock(await claimLockPath(workspace.root), CLAIM_SUBJECT, () => clearActive(workspace.state, id));
}
```

- `CLAIM_SUBJECT = "the tasks that worktrees hold"` becomes a constant that `claimed` uses too.
- `completeStage` removes the task's journal first and releases the pointer second. When the claim lock cannot be taken within its 10 seconds, the lock's `Exit` ("Another ari process is still changing the tasks that worktrees hold") goes up out of `completeStage` and `ari done` exits 1, although the record already says `done` and the journal is already consolidated and removed. The pointer then names a done task, which every reader treats as no active task (`requireFreeWorktree` lets the next start replace it, `hooks/active.ts` is idle, `ari done` says the task is done, not active). The error is not caught, because a pointer that could not be released is worth reporting, and nothing is lost by it.

### 2. Starting (`workflow.ts`)

Inside `claimed`, the start writes the pointer first and the record second:

```ts
function recordUnderPointer(state: string, pointer: ActivePointer, write: () => TaskRecord): TaskRecord {
  const previous = readActive(state);
  writeActive(state, pointer);
  try {
    return write();
  } catch (error) {
    restorePointer(state, previous, pointer.task, error);
    throw error;
  }
}
```

- `restorePointer` puts `previous` back (or clears the pointer when there was none). When that write fails too, it throws an `Exit` tagged `PointerNotRestored` (exported as `POINTER_NOT_RESTORED`) whose message names the task, the record write's failure and the restore's failure, with the record write's error as `cause`, so the first failure is never hidden behind the second. The pointer then names the task being started, whose record is still `ready`, which leaves the worktree free.
- `startTask` calls `recordUnderPointer(workspace.state, { since: at, task: id }, () => updateRecord(root, workspace.state, id, begin))`.
- The claim lock is held for both writes, so `previous` is what `requireClaimable` just accepted: none, the task itself, an unknown task, or a task that is neither active nor blocked. Restoring it is therefore always safe; in particular, two starts of the same task in one worktree put the first start's pointer back when the second one's `begin` refuses the already active record.
- A crash after the pointer and before the record leaves a pointer to a ready task, which `requireFreeWorktree` already treats as free; the next start replaces it.
- The adopt path is unchanged: it writes only the pointer.

### 3. Evidence on the judged tree (`workflow.ts`)

Right after `evaluateStage` and `classifyStage`, before the `done` journal event:

- When the outcome is `passed`, `completeStage` calls `requireUnchangedJudgedTree(root, contract.id, tree)`.
- Only `passed` writes evidence and advances, and the readers of evidence trust it in the direction that lets work through: the stop hook lets the agent stop, and `run-queue/integrate.ts` skips `ari verify` when the tree still equals the last evidence's tree. The tree hash of a `failed` or `waiting` result is read only in the direction that holds work back: the stop hook lets an agent stop while the stage waits for a person, who still has to approve the current tree, and `review/stored.ts` reuses only a `fail` verdict. A failure or waiting result on a changed tree is therefore recorded as today; it spends its attempt (the budget still stops a check that keeps rewriting files and failing) and it keeps the review-recheck results that `tests/services/workflow.test.ts` pins (AC-4).
- `requireUnchangedJudgedTree` hashes the tree again with the same excludes (`[RECORD_GLOB]`). When the hash differs, it lists the paths that differ between the two trees (`changedFilesBetween(root, judged, after)`) and accepts the result when every one of them matches `UNJUDGED_PATHS = [".ari/knowledge/**"]`: no gate judges knowledge entries, and `tests/cli/review.test.ts` pins that an `ari note --global` written while the reviewer runs keeps a passing review. Otherwise it throws:

```ts
new Exit(
  `Nothing was recorded for task "${id}": the working tree changed while the gates ran`,
  "Keep checks and invariants from writing files that git tracks or would track (ignore what they generate), then run 'ari done' again",
  FAILURE_EXIT_CODE,
  { tag: TREE_CHANGED_DURING_GATES },
);
```

  with the exported constant `TREE_CHANGED_DURING_GATES = "TreeChangedDuringGates"`. The message contains the exact lower-case phrase "the working tree changed while the gates ran", which the contract names and the test checks, and it reads like the review gate's wording.
- Nothing is written: no record change, no evidence, no attempt, no journal event, no pointer change. The exit code is 1.
- Every other outcome (`failed`, `waiting`, `escalated`, `unavailable`, and the `successOnly` early return) skips the second hash and is recorded or reported exactly as today, so a review agent that saw the tree change still ends `unavailable` and the run loop still retries it.
- `checkActive` (`ari check`) records no evidence and stays as it is.

### 3a. The trust question comes before the first hash (`workflow.ts`)

`tests/cli/review-recheck.test.ts` pins that a file saved while a person is asked to trust the commands in `.ari/` is part of what the review judges, and that `ari done` then advances (review command as the first or the last gate, and a review agent). The question is asked inside the review gate today, after the first tree hash, so the save would now fail `ari done` with `TreeChangedDuringGates`. `completeStage` therefore settles the trust before it hashes the tree, right after it reads the clock for a waiting result (so a note written while the question is open still re-opens a waiting stage, as before):

```ts
async function settleTrustFirst(workspace: Workspace, stage: Stage): Promise<void> {
  const { config, root } = workspace;
  if (!canPrompt() || !stage.gates.some((gate) => STARTS_CONFIGURED_COMMANDS[gate.kind](config))) return;
  await requireTrustedConfig({ config, root }, `run the gates of stage "${stage.name}"`);
}
```

- `STARTS_CONFIGURED_COMMANDS: Record<GateKind, (config) => boolean>` is true for `command`, for `review` when `review.agent` or `review.command` is set, and for `regression` when `regression.setup` is not empty, the gates whose processes go through `requireTrustedConfig`; every other kind is false. The `Record` over `GateKind` makes the type checker reject a new gate kind that is not classified.
- Only when ari can prompt: without a terminal or in JSON mode nothing changes, and the gates refuse with their own messages ("Cannot run review.command", "Cannot run regression.setup") as `tests/cli/trust.test.ts` pins. With a terminal, a configuration that is already trusted, or `ARI_TRUST_CONFIG=1`, asks nothing. A person who declines gets "Cannot run the gates of stage "<stage>": ..." with the usual hint.
- Every gate then judges the tree as it is after the question, the review's own trust call returns at once, and the first and second hashes agree.

### 4. Documentation (`docs/design.md`)

- The `--start` row: the pointer is written before the record under the claim lock, a pointer to a ready task leaves the worktree free, and a record that cannot be written puts the previous pointer back.
- The `ari done` paragraph: the active pointer is cleared under the claim lock and only while it names the finished task.
- The tree-hash paragraph: the tree is hashed before the gates and, when they passed, again after them; a change fails `ari done` with `TreeChangedDuringGates` and records nothing, a change only under `.ari/knowledge/` is accepted, a failure or waiting result keeps the hash from before the gates, the trust question comes before the first hash, and a gate that changes the tree and changes it back is not noticed (the ABA limit of comparing two hashes).

## Acceptance criteria

- AC-1: An end-to-end test runs `ari done` for task `first` in a child process whose store module starts `second` (through the CLI) right after the record of `first` is written as done, which is the window between settling and clearing. Afterwards the pointer names `second`, `second` is active, and `ari task third --start` fails with "is already active in this worktree". Before the fix the pointer is gone. A focused test also checks that `clearActive(state, id)` keeps a pointer that names another task and removes one that names `id`.
- AC-2: With `<git-path>/ari` read-only (its `locks` directory writable), `startTask` fails and the task stays `ready` with no pointer; before the fix it was left active with no pointer. With `.ari/tasks` read-only and a pointer naming the ready task `first`, `startTask("second")` fails and the pointer still names `first` with its original `since`. With a pointer naming the ready task `first`, `startTask("second")` succeeds and the pointer names `second`.
- AC-3: In `workflow.test.ts`, a basic task whose check rewrites `src/f.txt` makes `completeStage` reject with `_tag` `TreeChangedDuringGates` and a message that contains "the working tree changed while the gates ran"; the record equals the one `startTask` returned (stage 0, no evidence, no `lastFailure`, 0 attempts, still active) and the journal holds no `done` event. Before the fix the stage advanced to done.
- AC-4: The existing tests of `tests/services/workflow.test.ts`, `tests/cli/workflow.test.ts`, `tests/cli/concurrency.test.ts`, `tests/cli/review-recheck.test.ts`, `tests/cli/review-unavailable.test.ts`, `tests/cli/done-waiting.test.ts`, `tests/services/worktrees.test.ts`, `tests/cli/review.test.ts` and `tests/cli/trust.test.ts` pass unchanged (the contract's `evidence` and `unchanged` checks); the last two pin the knowledge entry written during a review and the trust refusals that sections 3 and 3a keep.

## Scope

Changed:

- `packages/ariadne/src/services/store.ts`: `clearActive` takes the task id.
- `packages/ariadne/src/services/workflow.ts`: `releaseWorktree`, `recordUnderPointer`, `restorePointer`, `POINTER_NOT_RESTORED`, `requireUnchangedJudgedTree`, `settleTrustFirst`, `STARTS_CONFIGURED_COMMANDS`, `UNJUDGED_PATHS`, `TREE_CHANGED_DURING_GATES`, `CLAIM_SUBJECT`, and the calls in `startTask` and `completeStage`. The file stays under 1000 lines.
- `packages/ariadne/docs/design.md`: the three passages above, on the text as merged with #192.
- `packages/ariadne/tests/services/active-pointer.test.ts` (new) and `packages/ariadne/tests/services/workflow.test.ts`.

Left alone: the adopt path, `claimsElsewhere`, the gates, the stop hook, stored review reuse, the run queue's integration, `ari check`, the run loop and `docs/reference.md`.

## Risks and open questions

- A check that always rewrites a tracked file (a formatter run as a check) now makes a passing `ari done` fail every time until a person changes the check or ignores its output. That is the intended trade: such a stage never had a judged tree. `ari run` ends on that `Exit` instead of looping; `ari run --all` turns an `Exit` from one task into that task's lease being skipped with the message and hint, and goes on with the other tasks. When the gates fail as well, the failure is recorded and spends an attempt as before.
- `ari note --global` writes `.ari/knowledge/*.md` while the gates run; the comparison accepts that, so the evidence then names the tree from before the entry, which differs from the current one only in a file that no gate judges. The stop hook and the run queue's integration compare the current tree with it and see a difference, so they ask for gates again or verify again, as they did before this change.
- In an interactive `ari done` the trust question now comes before the first gate, not before the review: a stage whose checks come first asks before running them. Declining ends `ari done` before any check ran, with the stage's name in the message instead of the review's action.
- A gate that changes the tree and restores it before the second hash is not noticed; the design doc says so.
- After a crash between the two writes of a start, another worktree sees the task as held by this one (`claimsElsewhere` reads pointers, not records) until it is started or adopted here, or another task is started here. The window is two file writes long, and the error names the holding worktree.
- `ari done` for the last stage can now wait up to 10 seconds for the claim lock after the record already says `done`; if it times out, the command fails as described in the decision, the task stays done and its journal removed, and the pointer to it is left, which every reader treats as no active task.
- `clearActive` now reads the pointer before removing it, so a pointer file that something corrupted while the gates ran makes it throw the pointer's own `Exit` ("Delete <path>, then run 'ari next'") instead of deleting the file. `requireActiveTask` read the same file successfully at the start of `ari done`, and ari writes it only atomically, so this needs an outside writer; leaving a file that ari cannot read is the safe choice.
- The `pointer-race` repro of the model hooked `clearActive` itself; with `clearActive` now under the claim lock a start inside that hook would wait on the lock, so the regression test hooks `updateRecord` instead, which opens the same window between settling and clearing.
