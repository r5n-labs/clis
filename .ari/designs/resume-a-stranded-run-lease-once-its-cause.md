# Resume a stranded run lease once its cause is fixed

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari run --all` promises that one failing task stops only that task and that the next run resumes what the last one left. A lease that ends `skipped` breaks that promise. Nothing ever moves it on again:

- `run-queue/candidates.ts` `candidates` picks marks, then `waiting` and `blocked` leases through `goesOn`, then `integration`, fresh and `unavailable` ones. No branch picks a `skipped` lease, and `freshTasks` drops every task that has a lease.
- `run-queue/recovery.ts` `classify` ends with `return { kind: "left", state: lease.state }`, so recovery keeps `skipped` for ever, with the first run's reason and a `null` action.
- `kept` is rebuilt per run, so from the second run nothing points at the worktree.

Four paths write `skipped` into a lease:
- `drive.ts` `loopFailure` (any `Exit` out of `runAgent`);
- `drive.ts` `workerFailure` (a worker's error document);
- `drive.ts` `discard` when `git worktree remove` refuses (a failed `run.copy` carry, `run.setup` or `startTask`);
- `recovery.ts` `recoverLease` (an `Exit` while recovering) and `removeCreating` (a refused removal).

The reproductions show it:
- **skipped-trap.** A turn writes `{` into `.ari/config.json`. A person runs `git checkout -- .ari/config.json` in the worktree. Runs 2 to 4 still report `skipped`.
- **setup-dirty.** `run.setup` writes `junk.txt`. The person fixes and commits `run.setup`. Runs 2 to 4 report `skipped`, with `action: null` and `kept: []`.

The same family has four more holes:
- **F5, a stale blocked action.** A person answers a block and widens the contract in the worktree. Recovery keeps the lease `blocked` with the old `ari approve q --answer` action, and `goesOn` returns `null` because the frozen inputs changed. The task never resumes, and the report asks for an answer that was already given. The command that works is `ari approve q --contract --reason "<text>"`.
- **F6, a worker that dies after its agent blocked.** `run-workers.ts` `crashed` calls `settleRecovered`, which correctly leaves the lease `blocked` with the answer action. It then records `skipped` with `action: null` over that outcome.
- **A crash between `startTask` and `startRunning`.** It leaves a `creating` lease with an active record. `removeCreating` is refused on the changed record, and the lease falls into the `skipped` dead end.
- **A flaky re-verification.** `integrateTask` re-verifies a rebased task and records step `verify` with a reason that says "fix it there and commit". `integrationDue` retries a `verify` step only when the tip or the task branch moves. When the check passes on reproduction there is nothing to commit, so the lease has no working person action.

One more problem comes from orphaned workers. `run-handshake.ts` `holdLease` returns `unattended: true` only to a worker. An `ari run` that takes over a leased worktree whose run is gone, such as a worker whose supervisor died before the handshake, gets no `unattended`. `run-loop.ts` `runAgent` then runs the sleep pass after `done`. Its knowledge and record changes land in the worktree, and the integration commit's `git add --all` takes them in with the task's work.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Lease states and how they move today.**
- `goesOn(lease)` resumes a `waiting` or `blocked` lease once its record is `ready` and trusted, `done`, or `active` and not waiting, with unchanged frozen inputs and a trusted configuration. The waiting loop does not consult `queue.picked`, so a lease that a person approves or answers during a long run is resumed in that run.
- `driveLease` claims the lease, then branches on the record: `ready` → `prepareAndRun`, `done` → `integrateLease`, anything else → `queue.loop`.
- `startRunning` patches `running` and records it.
- `unavailable` already has a retry bound. `unavailable()` counts `unavailableRuns` and, at `UNAVAILABLE_RUNS_BEFORE_BLOCK = 2`, calls `blockTask` with a question and settles `blocked`. That is the model for a bounded retry.

**Lease writers.** Four places serialise a whole lease with `stableStringify`: `lease.ts` `store` (used by `writeLease` and `updateLease`), `hooks.ts` `claimLease`, `recovery.ts` `ownLease` and `run-handshake.ts` `store`.

**Recovery and person actions.**
- Recovery runs for every lease at the start of a run (`queue.ts` `work` → `adoption.ts` `recoverOne`), and again for `leftover` and kept leases on every pass (`recoverLeftovers`). It skips tasks already in `queue.picked`.
- `recoveryContext` hard-codes `ari approve <id> --answer "<answer>"` and `ari approve <id>` as actions.
- `drive.ts` `personAction(lease, state, waitsFor)` is the builder the queue uses. It covers `approval`, `contract` and `config`.
- `classify` decides an `interrupted` mark only for `lease.state === "running"` with no agent.

**Integration.** `integrateLease` patches step `commit`, then `integrateTask` rebases when needed and calls `verify(task.worktree, { kind: "base", ref: old })` only when the task was rebased or its tree differs from the last evidence tree outside `.ari/`. A failure there writes step `verify`.

**Ownership and cleanup rules.** These come from `packages/ariadne/AGENTS.md`:
- A lease or lock file with a pid and a start token is the only ownership that outlives a crash.
- A task's record lock comes before a run lock file, and no `withLock` spans an `await`.
- Task worktrees are never removed with `--force`.
- Every git call in a task worktree goes through `taskGit`.

**Takeover.** `holdLease` gives a worker `{ unattended: true }`, which turns off `pruneRunFiles` and the sleep pass in `runAgent`. A takeover gets no `unattended`.

**Watch.** `run-watch/classify.ts` `didWork` counts an integrated task, or a task with turns that did not end `unavailable`. After a pass that did work, the watch compares against the signature taken before the pass, so a lease file rewritten by the pass starts the next pass.

**Reports.** `RECOVERED_KINDS` in `report-schema.ts` is a closed list. Report version 1 reads an added kind, because reports are only parsed by the same or a newer ari.

**Committed knowledge consulted:**
- `ari-covers-the-run-loop-task`: the run loop must keep git as the source of truth and add no daemon or database. Resuming works from lease files and worktrees only.
- `when-a-piece-of-work-is`: check that a worktree is clean before deleting it. That is why ari never forces a removal, and why the setup clean-up removes only files that setup itself produced.
- `no-source-or-test-file-may`: `drive.ts` is at 495 lines, so the new helpers go into `run-queue/actions.ts`, `run-queue/worktree.ts` and the recovery module, and the tests split across files.
- `a-test-that-fails-once-on`: the worker tests wait on files rather than on time, so a crash test is not a race.
- `spend-agents-last-run-bun-check`: each regression test is a converted reproduction that fails on `develop`.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**A. Make `skipped` a person-only state.** Keep the lease `skipped`. Give it an `action` (for example `ari run --all --retry <id>`), and let a person clear it.
- Cost: a new flag and command surface, drift-test churn, and a person in the loop for causes that are already fixed.
- It still leaves setup-dirty a dead end, because the kept worktree holds `junk.txt` and git will not remove it without `--force`.

**B. Resume `skipped` leases automatically, bounded like `unavailable`, and clean up only setup's own files.**
- Pick `skipped` leases through the same `goesOn` test as `waiting` and `blocked`, once per run.
- Block the task with a question after 2 skipped loop runs in a row.
- Restart a skipped lease that never ran its agent by removing its clean worktree.
- Restore exactly the files that `run.setup` changed in a worktree ari has just created.
- Cost: one optional lease key and a few dozen lines in candidates, recovery and drive. It adds no command and needs no person for fixed causes.

**C. Drop the lease when a task is skipped, so that `freshTasks` starts it again.**
- It loses the worktree and the agent's work for every skip after the loop started, and it re-runs paid turns.
- It cannot remove a worktree that git refuses to remove without `--force`.

For the stale actions and the crash outcome, the choice is between patching each call site (`recoveryContext`, `crashed`) or routing them all through one action builder and one "record the lease as it is" path. The second costs one small module and removes the duplicate strings.

For the takeover there are two ways:
- Pass `unattended: true` to every `ari run` that holds a queue lease: a one-line change in `holdLease`.
- Teach `runAgent` to detect a leased worktree: a second detector of the same fact.

For the failed re-verification there are three ways:
- Retry a `verify` step once in every later run. It re-runs checks on every run, also for a check that fails for good.
- Name `git commit --allow-empty` in the reason. It adds an empty commit to the integration branch, and an unchanged tree may skip the re-verification.
- Name `git commit --amend --no-edit` in the reason, and re-verify a lease that was left at step `verify` whatever its tree. It adds no commit and costs one boolean.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B**, with one action builder, one lease serialiser and lease-faithful crash reporting. It keeps the documented promise ("stops only that task", "the next run resumes it") without adding a command. It also bounds paid retries the same way `unavailable` already does.

### Picking skipped leases
In `run-queue/candidates.ts`:
- The waiting loop iterates over `["waiting", "blocked", "skipped"]`. A `skipped` lease in `queue.picked` is passed over, so it is tried at most once per run. `waiting` and `blocked` leases keep today's rule: one that a person lets go on during the run is resumed in that run.
- `goesOn` also requires `readConfig(lease.worktree)` to succeed. `trustReady` skips that read when `ARI_TRUST_CONFIG` is set, and a broken configuration must not count as fixed.

A skipped lease whose record is `active` resumes through `driveLease` → `queue.loop`. One whose record is `done` goes to `integrateLease`.

### Bounding retries: `skippedRuns`
- `lease-schema.ts` gains an optional key `skippedRuns`, read with `readOptional(raw.skippedRuns, 0, …)`.
- `lease.ts` exports `storeLease(paths, lease)`, the only function that serialises a lease. It leaves `skippedRuns` out while it is 0. `writeLease`, `updateLease`, `hooks.ts` `claimLease`, `recovery.ts` `ownLease` and `run-handshake.ts` `store` all call it, so no writer can add `skippedRuns: 0`.
- Leases written by ari 0.10 read unchanged, and a lease that was never skipped stays readable by ari 0.10.

In `drive.ts`, `loopFailure` and `workerFailure` end in a new `skipLoop(queue, id, reason)`:
1. `runs = lease.skippedRuns + 1`.
2. If `runs >= SKIPPED_RUNS_BEFORE_BLOCK` (2), it calls `blockTask(worktree, id, question)` with the question `Task "<id>" was skipped in <runs> runs in a row (<reason>). Answer once the cause is fixed, and 'ari run --all' tries it again.` It then settles `blocked` with the answer action.
3. If `blockTask` throws an `Exit` (for example, the configuration still does not read), the lease stays `skipped` with the count.
4. Otherwise it patches `{ state: "skipped", reason, action: null, skippedRuns: runs }` and records.

Every reason that ari writes into a skipped lease (`skipLoop`, the recovery error) ends with `; fix it in <worktree>, and the next 'ari run --all' resumes the task`, so the report names where a person acts even without an `action`.

`settleState` resets `skippedRuns` to 0, like `unavailableRuns`.

### setup clean-up
In `run-queue/worktree.ts`:
- `changedEntries(worktree)` parses `git status --porcelain -z --untracked-files=all` through `taskGit` into `{ path, untracked, unstaged }`. `untracked` is `??`; `unstaged` means an index column of `' '` with a worktree column of `M`, `D` or `T`.
- `changedPaths` stays for its callers.
- `restoreSetupOutput(worktree, before)` takes the entries absent from `before` and returns `{ restored: boolean; problem: string | null }`. It never throws:
  - an untracked entry is `lstat`ed; a regular file or a symbolic link is deleted with `rmSync(join(worktree, path))`, which never follows a link; a directory entry (git lists an untracked nested repository as `nested/`) is left alone;
  - an unstaged tracked change is restored with `taskGit(worktree, ["checkout", "--quiet", "--", ...paths])`;
  - anything staged, renamed or present before setup is left alone;
  - any file-system error or `Exit` becomes `problem`, and the remaining entries are left alone.

`drive.ts` `prepareAndRun` takes `before = await changedEntries(worktree)` right before `runSetup`. When setup returns a problem, it calls `restoreSetupOutput` and then `discard`, which removes the worktree without `--force` and records a bare `skipped`. When git refuses (an entry was left alone), `discard` keeps the lease `skipped` and the worktree in `kept` with the reason described under "Restarting and keeping" below.

What setup produced is the only thing touched. It comes from ari's own configured command, in a worktree ari created moments earlier, before any agent ran.

### Restarting and keeping skipped leases at recovery
`recovery.ts` `classify` gains a branch after the `done` check. It applies when `record.status === "ready"`, `lease.state === "skipped"` and `head === lease.fork`:
1. Call `removeWorktree` (no `--force`).
2. If removed: call `deleteTaskBranch`, `removeLease`, and push `{ kind: "restarted", detail: "removed the unused worktree <wt> of the skipped task so that it starts again from <branch>" }`. Return `stop`. `freshTasks` then starts the task in the same run.
3. If refused: write the lease `skipped` with its old reason, and call `keep(context, wt, "<git's message>; it holds changes in <paths>; remove them, or remove the worktree with 'git worktree remove --force <wt>' in <root>, then run 'ari run --all' again")`.

`removeCreating` and `discard` use the same kept reason when they are refused. `RECOVERED_KINDS` gains `restarted`. Because recovery runs for every lease at the start of every run, the kept entry is back on every run until a person acts.

### Creating leases with a started record
`recoverLease` reads the record before `removeCreating`, using `showTask`; an `Exit` reads as unreadable.
- `ready` or unreadable: removal as today.
- `active`, `blocked` or `done`: `write(context, lease, { state: "running" })`, then `recoverWorktree(context, { ...lease, state: "running" })`. `classify` sees the lease as written, turns it into an `interrupted` mark (agent `null`, lease `running`), and the queue resumes it in the same run.

### One action builder
- A new module `run-queue/actions.ts` holds `personAction`, `contractReason(id)` and `trustReason(branch, worktree)`, moved from `drive.ts`.
- `trustReady` moves to `run-queue/worktree.ts`, and `run-watch/signature.ts` imports it from there.
- `RecoveryContext` loses `actions`. `left()` takes `waitsFor` and calls `personAction`.

`classify`'s final fall-through for a record that is `active` and not waiting, whatever the lease's state, becomes:
1. If `frozenInputsChanged` → `left(..., "waiting", contractReason(id), "contract")`.
2. Else if `!trustReady(worktree)` → `left(..., "waiting", trustReason(...), "config")`.
3. Else keep the lease's state with `agent: null`, as today. `goesOn` then resumes it.

### Worker crash
`run-workers.ts` `crashed` keeps `settleRecovered`, then reads the lease:
- If it is gone and recovery pushed `cleaned-up`, it records `integrated`, as `endAdoption` does.
- If its state is `waiting`, `blocked`, `integration`, `leftover`, `unavailable` or `skipped`, it records `entryOf(lease)` with its stage.
- Only `running` or `creating` keep today's `skipped` entry, with `the worker for <id> exited <code> without a result; see <log>`.

### Takeover
`run-handshake.ts` `holdLease` returns `unattended: true` for a takeover too, so `runAgent` neither prunes run files nor sleeps. Run files are the queue's to prune, and the worktree's changes become the task's commit.

### Retry after a failed re-verification
- `integrate.ts`: `TaskRef` gains `reverify: boolean`. `integrateTask` verifies when `placed.rebased || task.reverify || treeDiffers(...)`.
- `drive.ts` `integrateLease` sets `reverify = lease.step === "verify"` from the lease it was given, before it patches step `commit`.
- The `verify` failure reason ends with `; if the checks pass when you reproduce them, run 'git commit --amend --no-edit' in <worktree>, and the next 'ari run --all' verifies and integrates the task again`. The amend moves `refs/heads/ari/task/<id>`, so `integrationDue` takes the lease up, and `reverify` makes sure the checks run again even when the tree differs from the evidence tree only in `.ari/`.

### Watch
`run-watch/classify.ts` `didWork` excludes `skipped` as it excludes `unavailable`. A pass that only re-tried a skipped lease compares against the signature taken after it, so it cannot loop. A fix a person makes in the worktree changes the signature (config, contract and record digests) and starts the next pass.

### Docs
- `docs/reference.md`: a "How a lease moves on" table that gives every state and what moves it on. It also covers `skippedRuns`, the run-state lease keys, the `restarted` kind, the setup clean-up and the retry after a failed re-verification. "What a person does" gains three `skipped` rows (a kept worktree with its paths and command, an unreadable worktree file to fix in the worktree, the block after `skippedRuns` with its answer), and its re-verification row names the amend.
- `docs/design.md`: the crash table and the Unattended runs section.
- `README.md`: "a failing command skips only that task; the next run starts it afresh", the worker-crash sentence, and the `integration` row of its table.
- `tests/cli/run-resume-docs.test.ts` asserts these texts, in the style of `run-notify.test.ts`'s documentation block.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A lease left skipped after its agent loop started (an Exit from the loop, a worker that returned an error, or a recovery error) is taken up again by a later ari run --all, at most once per run, once its worktree's configuration, contract and record read, its frozen inputs are unchanged and its configuration is trusted, while a waiting or blocked lease that a person approves or answers during a run is still resumed in that run as before; it resumes in its worktree and is integrated when its agent finishes; a skipped lease's reason names the cause and the worktree where a person fixes it; when its agent loop ends skipped in 2 runs in a row (counted in the optional lease key skippedRuns, read as 0 when absent) the run blocks the task with a question that names the cause and reports it blocked with the answer action; every lease file is written by one serialiser, so a lease that was never skipped has no skippedRuns key and ari 0.10 still reads it; the skipped-trap scenario (a turn writes an invalid .ari/config.json, a person restores it in the worktree) ends integrated on the next run
- AC-2: When run.setup fails or leaves changes in a worktree ari has just created, ari deletes the untracked files and symbolic links and restores the unstaged tracked changes that appeared during setup, and nothing that was there before; it never deletes a directory entry such as a nested repository, and any failure of this clean-up leaves the worktree in place instead of failing the run; it then removes the worktree without --force, so the task is reported skipped with no lease and starts afresh from the branch on the next run; the setup-dirty scenario (setup writes junk.txt, a person fixes and commits run.setup) is integrated by the next run, and a setup that runs git init -q nested leaves the run finished, the other task integrated and the worktree kept; at the start of a run, a skipped lease whose record is still ready and whose HEAD is still its fork is removed without --force when its worktree is clean (recovered kind restarted, task branch deleted while it holds nothing beyond the branch) and the task starts afresh in the same run; a skipped lease or a creating lease that git will not remove stays skipped with its cause as reason and is listed in kept on every run, with the paths that hold changes and the command a person runs to remove it
- AC-3: Recovery of a creating lease whose worktree record is already active, blocked or done (a crash between starting the task and marking the lease running) moves the lease to running and goes on with the lease as written, so the task resumes and is integrated in the same run instead of ari trying to remove the worktree; a creating lease whose record is ready or unreadable is removed as before
- AC-4: Recovery of a lease whose record is active and not waiting, whatever the lease's state, moves it to waiting with the action ari approve <id> --contract --reason "<text>" when the task's frozen inputs changed, or ari approve --config when its configuration is not trusted, instead of keeping a stale state and action; recovery builds every action with the same builder as the queue; the blocked-contract scenario (a person answers a block and widens the contract) reports waiting with the contract action on the next run, and after the person accepts the contract the task resumes and is integrated
- AC-5: A worker that dies after recovery settled its task is reported with the lease's outcome, reason and action (blocked with the answer action, waiting with its action, integration, or integrated when recovery cleaned it up), and only a task whose lease is still running or creating is reported skipped with the crash reason and the worker log; an ari run that takes over a leased worktree whose run is gone runs like a worker, without the sleep pass after done and without pruning run files, so the sleep ledger of that worktree stays empty
- AC-6: The watch counts a skipped task as no work, like an unavailable one, so a pass whose only results are skipped tasks does not start another pass by itself
- AC-7: When the re-verification of a rebased task fails, the integration lease's reason ends with the command that retries it once a person finds the checks passing (git commit --amend --no-edit in the task worktree); the next ari run --all then verifies the task again whatever its tree, and integrates it only when the checks pass; a task whose check failed once in the re-verification is integrated after a person runs that command, and one whose check still fails stays in integration at step verify
- AC-8: docs/reference.md, docs/design.md and README.md describe how a skipped lease resumes, the skippedRuns rule and its question, the run.setup clean-up, the restarted recovered kind, the creating-lease recovery, the worker-crash outcome, the takeover without the sleep pass and the retry after a failed re-verification, the reference's 'What a person does' table has a row for each skipped case (a kept worktree, an unreadable worktree file, the block after skippedRuns), and no page still says that a skipped task waits for a person in every case; the new documentation test asserts these texts, the locked queue, worker and documentation suites pass unchanged and the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Source.**
- `run-queue/candidates.ts`: skipped leases in the waiting loop, the `picked` guard for skipped leases only, the configuration read in `goesOn`.
- `run-queue/drive.ts`: `prepareAndRun` snapshot and clean-up, `skipLoop`, the `skippedRuns` reset in `settleState`, `reverify` in `integrateLease`; actions move out.
- `run-queue/actions.ts` (new).
- `run-queue/recovery.ts`: creating-record check with the rewritten lease, ready restart, fall-through waits, kept reasons; `RecoveryContext` loses `actions`; `ownLease` uses `storeLease`.
- `run-queue/adoption.ts`: the context without `actions`.
- `run-queue/worktree.ts`: `changedEntries`, `restoreSetupOutput`, `trustReady`.
- `run-queue/integrate.ts`: `reverify` and the amend in the `verify` reason.
- `run-queue/lease-schema.ts`: `skippedRuns`.
- `run-queue/lease.ts`: `storeLease`.
- `run-queue/hooks.ts`: `claimLease` uses `storeLease`.
- `run-queue/report-schema.ts`: `restarted`.
- `run-workers.ts`: `crashed`.
- `run-handshake.ts`: `unattended` on takeover; `store` uses `storeLease`.
- `run-loop.ts`: only if the takeover needs it, for no behaviour change beyond `unattended`.
- `run-watch/classify.ts`: `didWork`.
- `run-watch/signature.ts`: only the import path of `trustReady`.

**Tests (new).**
- `tests/cli/run-resume.test.ts`:
  - the skipped-trap conversion;
  - a lease skipped after an embedded repository without a commit (`git init -q nested` in the worktree), which makes `git add --all` in `treeHash` fail: the first run is `skipped` with a reason naming the worktree, the second is `blocked` with the question and the answer action, and after a person removes `nested/` and answers, the third run integrates it;
  - a lease file of a task that was never skipped has no `skippedRuns` key;
  - a `creating` lease rewritten over an active record, which resumes and is integrated in the same run;
  - one try per run for a skipped lease (the agent log shows one turn per run).
- `tests/cli/run-resume-setup.test.ts`:
  - the setup-dirty conversion (no lease and no worktree after run 1; integrated in run 2);
  - a setup that modifies a tracked file and fails, which is restored and removed;
  - a setup that runs `git init -q nested`: the run finishes, the other task is integrated, `nested/` is still there, and the worktree is kept with the paths and the `git worktree remove --force` command;
  - a skipped lease over a ready record with a clean worktree, which is `restarted` and integrated in the same run;
  - a refused one, which is kept on two runs in a row with the paths and the `git worktree remove --force` command.
- `tests/cli/run-resume-waits.test.ts`:
  - the blocked-contract conversion through the contract approval to `integrated`;
  - an active lease whose configuration lost its trust (`ARI_TRUST_CONFIG` unset, trust record removed), which recovers to `waiting` with `ari approve --config`.
- `tests/cli/run-resume-verify.test.ts`: a check that counts its runs in a file outside the repository and fails only on the run after the done gate, so it fails in the re-verification after another task moved the tip. The first run leaves `integration` at step `verify` with the amend command in the reason. After `git commit --amend --no-edit` in the worktree the next run integrates the task. A check that keeps failing stays at step `verify` after the amend.
- `tests/cli/workers-resume.test.ts`:
  - the worker-crash-blocked conversion (`blocked`, answer action, the question as reason);
  - a takeover in a leased worktree after a design approval, which leaves the sleep ledger of `stateDirectory(worktree)` without a new entry, while a control `ari run` in a plain checkout adds one;
  - with `--workers 2`, a design that waits and that the test approves with `ari approve <id>` while another task's agent is held on a marker file is resumed and integrated in the same run, as on `develop` (the `picked` guard covers skipped leases only).
- `tests/services/run-watch-work.test.ts`: `didWork` with skipped tasks that have turns.
- `tests/cli/run-resume-docs.test.ts`: the documentation texts of AC-8.
- Helpers in `tests/helpers/**` as needed.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, and `packages/ariadne/AGENTS.md` if the run-queue rules gain a line (one lease serialiser).

**Left alone.**
- The notification rules (`run-notify/**`).
- Run errors that must still fail the run.
- The `--watch` loop timing.
- Lock and worktree-removal mechanics. Those belong to the later tasks of this area.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
**Retry cost.**
- **Risk:** resuming a skipped lease re-runs paid agent turns when the cause persists.
- **Mitigation:** one try per run, a `goesOn` gate on readable configuration and trust, `didWork` excluding skipped (no self-triggered watch passes), and a block after 2 runs.

**Deleting setup output.**
- **Risk:** deleting files is close to a forced removal.
- **Mitigation:**
  - Only file and symbolic-link entries absent before `run.setup` and created while it ran, in a worktree created in the same process, before any agent turn, are deleted.
  - Directory entries, staged or renamed changes are left alone, and so the removal is refused and the worktree is kept for a person.
  - The clean-up never throws, so a surprise in it keeps the worktree instead of failing the run.
  - Recovery never deletes files.

**The amend.** A person's `git commit --amend --no-edit` rewrites the task's own commit on its own branch, which nothing else references; the integration branch is untouched until the checks pass.

**Downgrade.** A lease that carries `skippedRuns` is unreadable to ari 0.10. Its hint says to delete it, and the README notes that every copy of ari reading the run directory must be upgraded together.

**Resume lead.** A `creating` lease recovered as `running` resumes with the "interrupted" lead, although no turn ran. The prompt asks the agent to review changes that are not there, which is harmless.

**Open question for the owner.** None for this task. Whether git-resolved states (`integration`, `leftover`, kept worktrees) and `skipped` should also carry an `action` instead of naming the command in `reason` is a documented rule that this task keeps.
