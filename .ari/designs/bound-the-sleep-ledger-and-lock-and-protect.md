# Bound the sleep ledger and lock and protect memory state

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
**The ledger grows without bound.** `sleep()` (`services/sleep.ts`) always calls `writeLedger`, even when the pass pruned no journal and archived nothing, and nothing ever deletes a ledger entry. The review's reproduction (`inject.test.ts`, second case) writes three ledger files for three passes that did nothing. The growth comes from three places:
- the stop hook runs `sleepWhenPending` when `sleepOnStop` is on;
- the pre-compaction hook runs a full `sleep()` on every compaction, due or not;
- `ari done` runs a pass after every task.

A long-lived clone collects thousands of files under `<git-path>/ari/sleep/`, and `readLedger` (undo, install resume) parses all of them.

**Hooks run passes inside runs.** `run-loop.ts` `finishStage` skips sleep inside `ari run`, but the agents that `ari run` starts still trigger the stop and pre-compaction hooks. With parallel workers every worktree runs its own pass, archiving entries on separate branches that later conflict.

**Private state is world-readable.** The memory review found these files written with the default umask (usually 0644, in 0755 directories):
- sleep ledger entries (`writeLedger` → `writeExclusively` without a mode), which hold the original bytes of archived entries;
- snapshot entries (`snapshots/store.ts` `writeSnapshotEntry`), which hold the whole context pack, local knowledge included;
- task journals (`store.ts` `appendJournal`), which hold the shell commands an agent ran, sometimes with credentials on the command line.

The local tier, the import ledger and the run logs already use 0600 in 0700 directories.

**Three reads happen outside their locks:**
- `knowledge.ts` `archiveKnowledge` rewrites a committed entry with no lock at all, so it can interleave with a pass, an apply or an undo that holds the sleep lock;
- `sleep-undo.ts` `restoreKnowledge` (`--unarchive`) reads the committed entry before it takes the sleep lock;
- `snapshots/restore.ts` `restoreSnapshot` computes `planWrites` (which files to write and their current hashes) before `withSnapshotLock`, so a concurrent restore or edit makes it write and log stale `before` hashes.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What exists.**
- `services/sleep-ledger.ts`:
  - `withSleepLock(state)` (subject "the sleep ledger");
  - `writeLedger(state, at, body)` with timestamp ids (`nextTimestampId`, `-2` suffix on collisions);
  - `readLedger`, `undoneBy`, `changesKnowledge`.

  An undo entry is always newer than the entry it undoes. `undoSleep` without an id picks the newest work entry that changed knowledge and is not undone.
- `services/ledger-files.ts`: `timestampedFiles(directory)` and `compareTimestampIds`.
- `services/store.ts`: `PRIVATE_FILE_MODE` (0o600) and `PRIVATE_DIRECTORY_MODE` (0o700); `writeExclusively(path, text, exists, mode?)` creates a new directory with 0700 only when a mode is given. `mkdirSync` never changes an existing directory's mode, which is why `run-ledger/turns.ts` has `privateDirectory` (mkdir, then chmod).
- `services/hooks/policy.ts`: `sleepAtStop` (calls `sleepWhenPending`) and `sleepBeforeCompaction` (calls `sleep`). Both warn and allow on failure. `run-marker.ts` `insideRun()` reads the environment marker that `ari run` sets for its agents.
- `services/snapshots/restore.ts`: `restoreSnapshot` checks integrity, the task status and the contract hash, then `planWrites`, then `withSnapshotLock` to write, log and prune.
- `services/record-lock.ts` `withLock`: a sync lock with a 10-second deadline that breaks a lock only when its holder's pid is dead. So a test can hold a lock by writing its own pid into the lock file.

**Pinned behaviour.**
- `tests/memory/sleep.test.ts` ("reports the pass as JSON") pins `ledger: expect.stringMatching(LEDGER_ID)` for a pass on an empty repository.
- `tests/memory/sleep-ledger.test.ts` ("two entries written at the same instant") pins two ids from two no-op passes.
- `tests/memory/sleep-undo.test.ts` uses a no-op pass to get an entry "that changed no knowledge entry".

These three pinned the defect and change. The hooks tests (`memory-events`, `sleep-on-stop`) always have a journal of a done task, so a pass is due and one ledger entry is still written. `run-queue.test.ts` pins `sleep: null` inside a run.

**Knowledge consulted.** `ari memory --search "ledger snapshot lock"`, `"private mode 0600"` and `"test lock"`, committed tier:
- ari-covers-the-run-loop-task: no daemon. Retention runs at write time, not as a background job.
- no-source-or-test-file-may: `store.ts` is close to its limit. Private-file helpers move to a new `services/private-files.ts`.
- mutation-checks-of-git-or-release: tests stay inside throwaway fixtures. The lock tests write lock files only inside their fixture repository.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Ledger growth.**
1. **Skip no-op entries and keep the newest N, pruning after the work.**
   - **Cost:** undo cannot reach an entry older than the newest N. With N = 200 that is months of passes in an active clone.
2. **Compact old entries into one archive file.**
   - **Cost:** a new format, a migration and a reader for both. Nothing reads old entries except undo, which already refuses entries that later ones depend on.
3. **Age-based retention** (for example 90 days).
   - **Cost:** the count is unbounded within the window, which is the original problem in a busy clone.

**Hooks inside runs.**
1. **Skip the pass in the hooks when `insideRun()`.**
   - **Cost:** none. `ari run` already skips it at stage ends. A person runs `ari memory --sleep` after the run, and the next `ari done` outside a run catches up.
2. **Elect one worker to sleep.**
   - **Cost:** coordination across worktrees for a pass that should not run on a branch anyway.

**Modes.**
1. **Pass the private mode at every creation and chmod directories on every write.**
   - **Cost:** one chmod per write.
2. **Set a process umask.**
   - **Cost:** it is process-wide, would change the modes of committed files ari writes, and Bun's umask handling is not something to rely on.

**Locks.** The only sound option is to move the reads inside the existing locks; adding new locks would add new ordering problems.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1 in each group: the smallest changes that close the defects without new formats.

### No-op passes and retention (`sleep.ts`, `sleep-ledger.ts`)

**No-op passes.**
- `sleep()` computes the pass under `withSleepLock` as today. When `pruned` and `archived` are both empty, it returns `{ ...report, ledger: null }` and writes nothing.
- `SleepReport.ledger` becomes `string | null`, and the key is always present.
- `sleep-render.ts` prints `Ledger entry: none, nothing changed` for `null`. `AppliedProposal` and `UndoReport` keep a string, because an apply or undo always writes.

**Retention.**
- `SLEEP_LEDGER_KEEP = 200` is exported from `sleep-ledger.ts`.
- The ledger is a write-ahead log: `writeLedger` publishes the entry, then `carryOutLogged` does the work. Pruning must not sit between the two, because `rmSync` with `force` still throws on `EACCES` or `EPERM`, and a throw there would leave a published entry for work that never ran (which install resume would then offer to undo). So `writeLedger` does not prune.
- `pruneLedger(state, keep: string): string[]` runs at the end of each block that holds the sleep lock and wrote an entry (the pass, `applyProposal` and `undoSleep`), after `carryOutLogged` has returned. It lists `timestampedFiles(directory)`, sorts the names with `compareTimestampIds` (on the name without `.json`), and deletes all but the newest 200, never `keep`, the entry just written. Each deletion is wrapped on its own: a failure leaves the file and adds `ari could not delete the old sleep ledger entry <name> (<cause>)` to the returned warnings. It does not parse any entry, so a corrupt old file cannot block a write.
- `SleepReport`, `AppliedProposal` and `UndoReport` gain an optional `warnings: string[]`, present only when a deletion failed, so the JSON keys that `tests/cli/memory.test.ts` pins stay the same. The text renderers print each warning on stderr.
- An undo entry is newer than its target, so retention removes a target before its undo, never the reverse. A dangling undo entry is harmless: `undoneBy` maps an id that no longer exists.
- An undo of a pruned id fails with the existing "The sleep ledger has no entry" message. The docs say that undo reaches the newest 200 entries.

### Hooks (`hooks/policy.ts`)

- `sleepBeforeCompaction` calls `sleepWhenPending(root)` instead of `sleep(root)`.
- `sleepAtStop` and `sleepBeforeCompaction` return at once when `insideRun()`.
- The snapshot, the compact event and the warnings stay as they are.
- `ari memory --sleep` and `ari done` are not changed: a person can still run a pass inside a run on purpose, and `finishStage` already skips its own.

### Private files (`services/private-files.ts`, new)

```ts
export function privateDirectory(path: string): string;
export function appendPrivately(path: string, text: string): void;
```

- **`privateDirectory`** runs `mkdirSync(path, { mode: 0o700, recursive: true })` and then `chmodSync(path, 0o700)` (it moves from `run-ledger/turns.ts`, which re-exports or imports it).
- **`appendPrivately`** opens with `openSync(path, "a", 0o600)`, then `fchmodSync(fd, 0o600)` so an older journal is tightened, then writes and closes.

Call sites:
- `writeLedger`: `privateDirectory(ledgerDirectory(state))`, then `writeExclusively(..., PRIVATE_FILE_MODE)`;
- `writeSnapshotEntry`: `privateDirectory(snapshotDirectory(state))`, then `writeExclusively(..., PRIVATE_FILE_MODE)`;
- `appendJournal`: `privateDirectory(dirname(path))`, then `appendPrivately`.

The temporary file in `writeExclusively` is already created with the given mode, so the content never exists with a wider mode. On Windows the mode calls are no-ops; the tests guard their mode assertions with `process.platform !== "win32"`.

### Locks

- **`archiveKnowledge`** becomes `async archiveKnowledge(root, local, id, options): Promise<ArchivedEntryResult>`. For a committed entry it resolves `stateDirectory(root)`, then reads, checks `force` and rewrites inside `withSleepLock(state, …)`. Local entries keep `withLocalLock`. Callers await it: `commands/memory/memory.ts` and the browser's `archive` in `commands/memory/browse-knowledge.ts`.
- **`restoreKnowledge`** (`sleep-undo.ts`) moves the read of the committed entry into its sleep lock.
- **`restoreSnapshot`** keeps its checks and its dry-run report outside the lock. Inside `withSnapshotLock` it runs `planWrites(root, designs)` again and writes and logs from that plan. If the new plan writes nothing, it returns the report with `written: []`, the new `unchanged` and `ledger: null`, and logs no entry.

The lock order stays as `docs/design.md` describes after the first task of this area: import, sleep, record, knowledge ids, local; the snapshot lock is never nested with them.

### Tests

**`tests/memory/sleep-ledger-growth.test.ts`** (new):
- the review's reproduction as the correct outcome: three passes on a quiet repository leave the ledger directory empty, and each report has `ledger: null`, also in JSON through the CLI;
- a pass that prunes a journal writes one entry;
- retention: 205 passes, each pruning a freshly appended journal of a done task through `appendJournal`, leave exactly 200 files, which are the newest ids;
- a ledger directory holding 201 entries whose oldest is replaced by a non-empty directory of the same name (listed by name, and impossible for `rmSync` without `recursive` to delete, on every platform): the next pass still prunes its journal, keeps its own entry, deletes the other surplus entry and reports one warning naming the old one;
- `undoSleep` without an id still undoes the newest entry that changed knowledge;
- an undo of a pruned id fails with the existing message.

**`tests/memory/memory-state-files.test.ts`** (new):
- after a pass, a snapshot save and a journal append, the files are 0600 and the directories 0700;
- a pre-existing 0755 directory and 0644 journal are tightened by the next write;
- the pre-compact hook with nothing due writes no ledger entry but still saves its snapshot;
- with the run marker in the environment, the stop hook (`sleepOnStop` on) and the pre-compact hook leave a journal of a done task in place and write no ledger entry.

**`tests/memory/memory-locks.test.ts`** (new). The test writes its own pid into the lock file to hold it:
- with the sleep lock held, `ari memory <id> --archive` and `--unarchive` exit 1 with "Another ari process is still changing the sleep ledger" after the deadline, and the entry file is byte-for-byte unchanged;
- with the snapshot lock held, a restore started in a child process waits; the test then makes the design file equal to the snapshot's bytes and releases the lock. The restore reports the path as unchanged, writes nothing and logs no restore entry. The test gives the child 1.5 seconds to reach the lock, within the 10-second deadline.

**Updated tests.** The three files that pinned the defect switch their no-op pass to one that prunes a journal (`doneTask` plus `appendJournal`):
- `sleep.test.ts` expects `ledger: null` for the quiet pass;
- `sleep-ledger.test.ts` keeps its two same-instant ids;
- `sleep-undo.test.ts` keeps its "changed no knowledge entry" refusal.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A pass that prunes and archives nothing writes no ledger entry and reports `ledger: null` (text: "none, nothing changed"). Every command that writes an entry keeps the newest 200 by id without reading them, pruning only after its work succeeded and under the sleep lock; a failed deletion is a warning, never a failure. The review's three no-op passes leave no file, 205 pruning passes leave the newest 200, and undo still works. Only the no-op pins in the existing tests change.
- AC-2: Pre-compact runs the pass only when due. Neither hook runs a pass inside `ari run`, a manual pass still works, and the pre-compact snapshot is unchanged.
- AC-3: Ledger entries, snapshot entries and journals are 0600 in 0700 directories, tightened on every write even when they were created wider, with no wider temporary copy.
- AC-4: Archive and unarchive of committed entries work under the sleep lock and fail cleanly when it is held. Restore re-plans inside the snapshot lock and logs nothing when the re-plan writes nothing.
- AC-5: `docs/design.md`, `docs/reference.md`, `README.md` and `SECURITY.md` describe the no-op rule, the retention and undo limit, the hooks in runs, the modes and the locks. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/services/sleep.ts`, `sleep-ledger.ts`, `sleep-apply.ts`, `sleep-undo.ts` (pruning after the work, warnings);
- `src/services/knowledge.ts` (`archiveKnowledge`);
- `src/services/store.ts` (`appendJournal`);
- `src/services/private-files.ts` (new), and `src/services/run-ledger/turns.ts` (uses it);
- `src/services/snapshots/store.ts` and `restore.ts`;
- `src/services/hooks/policy.ts`;
- `src/commands/memory/memory.ts`, `browse-knowledge.ts`, `sleep-render.ts`;
- the three new tests and the three updated ones;
- the docs.

**Leaves alone:**
- the import ledger, which is already private and grows only per import;
- run logs;
- the snapshot retention (`snapshots.keep`);
- the ledger format;
- `ari done`'s pass;
- the pass's content: the previous task changes deduplication and the budget.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Undo history is capped at 200 entries.** A person who wants to undo a pass from long ago cannot. I chose a constant over a config key, because nobody has asked to tune it and every key is a promise. If the owner prefers `knowledge.ledgerKeep`, it is a small addition.
- **Passes inside runs are deferred.** Memory consolidates when the run ends: the next `ari done`, stop or compaction outside a run, or a manual `ari memory --sleep`. Journals of tasks done inside a run wait until then; they are local files and the pass prunes them later.
- **The restore race test relies on timing.** The child must reach the snapshot lock within 1.5 seconds, which it does in tens of milliseconds. If the child were slower, the test would still pass but prove less, because the child would plan after the change; it can never fail spuriously.
- **Changing `archiveKnowledge` to async** touches two call sites. A missed `await` is caught by Biome's `noFloatingPromises` and by the type of `output.result`.
