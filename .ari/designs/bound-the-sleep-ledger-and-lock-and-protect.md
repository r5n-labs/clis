# Bound the sleep ledger and lock and protect memory state

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
**The ledger grows without bound.** `sleep()` (`services/sleep.ts`) always calls `writeLedger`, even when the pass pruned no journal and archived nothing, and nothing ever deletes a ledger entry. The review's reproduction (`inject.test.ts`, second case) writes three ledger files for three passes that did nothing. The growth comes from three places:
- the stop hook runs `sleepWhenPending` when `sleepOnStop` is on;
- the pre-compaction hook runs a full `sleep()` on every compaction, due or not;
- `ari done` runs a pass after every task.

A long-lived clone collects thousands of files under `<git-path>/ari/sleep/`, and `readLedger` (undo, unarchive, install resume) parses all of them.

**Hooks run passes inside runs.** `run-loop.ts` `finishStage` skips sleep inside `ari run`, but the agents that `ari run` starts still trigger the stop and pre-compaction hooks. With parallel workers every worktree runs its own pass, archiving entries on separate branches that later conflict.

**Private state is world-readable.** The memory review found these files written with the default umask (usually 0644, in 0755 directories):
- sleep ledger entries (`writeLedger` → `writeExclusively` without a mode), which hold the original bytes of archived entries;
- snapshot entries (`snapshots/store.ts` `writeSnapshotEntry`), which hold the whole context pack, local knowledge included;
- task journals (`store.ts` `appendJournal`), which hold the shell commands an agent ran, sometimes with credentials on the command line.

The local tier, the import ledger and the run logs already use 0600 in 0700 directories.

**Three reads happen outside their locks:**
- `knowledge.ts` `archiveKnowledge` rewrites a committed entry with no lock at all, so it can interleave with a pass, an apply or an undo that holds the sleep lock;
- `sleep-undo.ts` `restoreKnowledge` (`--unarchive`) reads the committed entry before it takes the sleep lock, so an edit made while it waits is overwritten with the stale text;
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
  - `carryOutLogged(entry, work)`: a pass and an apply publish their entry first and then do the work (a write-ahead log); `undoSleep` does its work first and writes its entry last;
  - `readLedger`, `undoneBy`, `changesKnowledge`.

  An undo entry is always newer than the entry it undoes. `undoSleep` without an id picks the newest work entry that changed knowledge and is not undone.
- `services/ledger-files.ts`: `timestampedFiles(directory)` (names only, filtered by the id pattern) and `compareTimestampIds`.
- `services/store.ts` (353 lines): `PRIVATE_FILE_MODE` (0o600) and `PRIVATE_DIRECTORY_MODE` (0o700), imported from it by `local-knowledge.ts` and `memory-import/ledger.ts`; `writeExclusively(path, text, exists, mode?)` creates its temporary file with the given mode and a new directory with 0700 only when a mode is given. `mkdirSync` never changes an existing directory's mode.
- `services/run-ledger/turns.ts` has its own `privateDirectory` (mkdir, then `chmod` to exactly 0700) and its own mode constants, imported by `run-worker-process.ts`, `run-queue/report.ts`, `run-ledger/notify-log.ts`, `run-ledger/ledger.ts` and `run-ledger/output.ts`, all outside this task's scope.
- Biome runs `noImportCycles`, so a new helper that `store.ts` imports must not import `store.ts`.
- `services/hooks/policy.ts`: `sleepAtStop` (calls `sleepWhenPending`) and `sleepBeforeCompaction` (calls `sleep`). Both throw an `Exit` on failure, which `evaluateHook` turns into a warning while the hook allows. `run-marker.ts` `insideRun()` reads `ARI_RUN`, which `ari run` sets for its task agents and so for their hooks.
- `services/snapshots/restore.ts`: `restoreSnapshot` checks integrity, the task status and the contract hash, then `planWrites`, then `withSnapshotLock` to write, log and prune.
- `services/record-lock.ts` `withLock`: a sync lock with a 10-second deadline that breaks a lock only when its holder's pid is dead. So a test can hold a lock by writing its own pid into the lock file.
- `docs/design.md` (Two tiers of knowledge) fixes the lock order: import, sleep, record, knowledge ids, local; the snapshot lock is never nested with them.

**Pinned behaviour.**
- `tests/memory/sleep.test.ts` ("reports the pass as JSON") pins `ledger: expect.stringMatching(LEDGER_ID)` for a pass on an empty repository.
- `tests/memory/sleep-ledger.test.ts` ("two entries written at the same instant") pins two ids from two no-op passes.
- `tests/memory/sleep-undo.test.ts` ("defaults to the latest entry…") uses a no-op pass, after `seedProposalFixture` already consolidated its task's journal, to get an entry "that changed no knowledge entry".

These three pinned the defect and change. The hooks tests (`memory-events`, `sleep-on-stop`) always have a journal of a done task, so a pass is due and one ledger entry is still written; `memory-events` also replaces `.git/ari/sleep` with a file and expects the pre-compact pass to warn. `run-queue.test.ts` pins `sleep: null` inside a run. `tests/cli/memory.test.ts` pins the sorted keys of `ari memory --sleep` (`ledger` among them, so the key must stay present). `tests/snapshots/auto.test.ts` seals the snapshot directory with mode 0555 and expects a snapshot to warn that it cannot be written, so tightening a directory must never give its owner back a write bit.

**Knowledge consulted.** `ari memory --search "ledger snapshot lock"`, `"private mode 0600"` and `"test lock"`, committed tier:
- ari-covers-the-run-loop-task: no daemon. Retention runs at write time, not as a background job.
- no-source-or-test-file-may: no file past 1000 lines. The private-file helpers get a small module of their own, and the three new tests each cover one concern.
- mutation-checks-of-git-or-release: tests stay inside throwaway fixtures. The lock tests write lock files only inside their fixture repository.
- a-test-that-fails-once-on: a flaky test is a race to reproduce. The lock tests are built so that a slow child can only make them prove less, never fail.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Ledger growth.**
1. **Skip no-op entries and keep the newest N, pruning after the work.**
   - **Cost:** undo cannot reach an entry older than the newest N. With N = 200 that is months of passes in an active clone.
2. **Compact old entries into one archive file.**
   - **Cost:** a new format, a migration and a reader for both. Nothing reads old entries except undo, unarchive and install resume, and undo already refuses entries that later ones depend on.
3. **Age-based retention** (for example 90 days).
   - **Cost:** the count is unbounded within the window, which is the original problem in a busy clone.

**Hooks inside runs.**
1. **Skip the pass in the hooks when `insideRun()`.**
   - **Cost:** none. `ari run` already skips it at stage ends. A person runs `ari memory --sleep` after the run, and the next `ari done` outside a run catches up.
2. **Elect one worker to sleep.**
   - **Cost:** coordination across worktrees for a pass that should not run on a branch anyway.

**Modes.**
1. **Create with the private mode and clear the group and other bits of the directory on every write.**
   - **Cost:** one `stat` per write, and a `chmod` only when a bit has to go.
2. **Set the directory to exactly 0700 on every write**, as the run ledger does.
   - **Cost:** it gives the owner back a write bit that a person removed, which `tests/snapshots/auto.test.ts` forbids.
3. **Set a process umask.**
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
- The ledger is a write-ahead log: `writeLedger` publishes the entry, then `carryOutLogged` does the work. Pruning must not sit between the two, because `rmSync` with `force` still throws on `EACCES`, `EPERM` or a directory, and a throw there would leave a published entry for work that never ran (which install resume would then offer to undo). So `writeLedger` does not prune.
- `pruneLedger(state, keep: string): string[]` runs at the end of each block that holds the sleep lock and wrote an entry, after the work has returned: the pass (after `carryOutLogged`), `applyProposal` (after its second `carryOutLogged`) and `undoSleep` (after `writeLedger`, its last step). It lists `timestampedFiles(directory)`, turns the names into ids, sorts them with `compareTimestampIds`, leaves `keep` (the entry just written) out of the candidates and deletes the oldest candidates until 200 entries remain. It never parses an entry, so a corrupt old file cannot block a write.
- It never throws. Each deletion is wrapped on its own: a failure leaves the file and adds `ari could not delete the old sleep ledger entry <path> (<cause>)` to the returned warnings; a directory that cannot be listed adds one warning too.
- `SleepReport`, `AppliedProposal` and `UndoReport` gain an optional `warnings: string[]`, present only when there is a warning, so the JSON keys that `tests/cli/memory.test.ts` pins stay the same. `ari memory --sleep` writes each warning to stderr in both modes, as `ari done` does with its warnings; the stop and pre-compact hooks add them to their warning line; `ari done` keeps them in the `sleep` report of its JSON.
- Ledger ids follow the order of writing. `writeLedger` (always under the sleep lock) gives an entry an id after the newest id in the directory (`nextTimestampIdAfter` in `ledger-files.ts`): when the clock reads earlier than that id, because a command read the clock before it waited for the lock or the clock was set back, the entry takes the newest id's time with the next suffix, and `at` keeps what the clock read. So an undo entry always sorts after its target, retention removes a target before its undo, never the reverse, and a dangling undo entry is harmless: `undoneBy` maps an id that no longer exists.
- Ledger files can now disappear, so `readLedger` skips an entry whose file is gone (`ENOENT`) between the listing and the read. That covers the readers that do not take the sleep lock (`previewUndo` and install resume) while a pass in another process prunes; every other read error still fails with the existing message.
- An undo of a pruned id fails with the existing "The sleep ledger has no entry" message, and `--unarchive` of an entry whose pass was pruned marks it active instead of restoring its bytes, as it already does for an entry archived by hand. The docs say that undo reaches the newest 200 entries.

### Hooks (`hooks/policy.ts`)

- `sleepBeforeCompaction` calls `sleepWhenPending(root)` instead of `sleep(root)`, so pre-compact uses the stop hook's rule: a pass runs only when a done task has a journal or the active knowledge exceeds the budget.
- `sleepAtStop` and `sleepBeforeCompaction` return at once when `insideRun()`.
- Both add the report's `warnings` to the hook's warnings.
- The snapshot, the compact event and the failure warnings stay as they are.
- `ari memory --sleep` and `ari done` are not changed: a person can still run a pass inside a run on purpose, and `finishStage` already skips its own.

### Private files (`services/private-files.ts`, new)

```ts
export const PRIVATE_FILE_MODE = 0o600;
export const PRIVATE_DIRECTORY_MODE = 0o700;
export function restrictDirectory(path: string): void;
export function appendPrivately(path: string, text: string): void;
```

- **`restrictDirectory`** runs `mkdirSync(path, { mode: 0o700, recursive: true })`, then clears the group and other bits of the directory: it `chmod`s to `mode & 0o700` when that differs from the current permission bits. A directory that ari or an earlier version created (0755) becomes 0700. A directory that a person made read-only (0555) becomes 0500 and stays read-only, so a save there still warns as `tests/snapshots/auto.test.ts` pins.
- **`appendPrivately`** opens with `openSync(path, "a", 0o600)`, then `fchmodSync` to `mode & 0o600` so an older 0644 journal becomes 0600, then appends with `appendFileSync` on the descriptor and closes it.
- The module imports nothing from ari, so `store.ts` can import it without a cycle. `store.ts` takes the two constants from it and re-exports them, so `local-knowledge.ts` and `memory-import/ledger.ts` keep their imports.
- `run-ledger/turns.ts` keeps its own `privateDirectory`, which sets exactly 0700: the run ledger's behaviour does not change.

Call sites:
- `writeLedger`: `restrictDirectory(ledgerDirectory(state))`, then `writeExclusively(..., PRIVATE_FILE_MODE)`;
- `writeSnapshotEntry`: `restrictDirectory(snapshotDirectory(state))`, then `writeExclusively(..., PRIVATE_FILE_MODE)`;
- `appendJournal`: `restrictDirectory(dirname(path))`, then `appendPrivately`.

The temporary file in `writeExclusively` is already created with the given mode, so the content never exists with a wider mode. On Windows the mode calls are no-ops; the tests skip their mode assertions with `process.platform === "win32"`, and the read-only case also when the tests run as root.

### Locks

- **`archiveKnowledge`** becomes `async archiveKnowledge(root, local, id, options): Promise<KnowledgeEntry>`. For a committed entry it reads the configuration, resolves `stateDirectory(root)`, then reads the entry, checks `force` and rewrites it inside `withSleepLock(state, …)`. Local entries keep `withLocalLock`. Callers await it: `commands/memory/memory.ts`; the browser's `archive` in `commands/memory/browse-knowledge.ts` already awaits whatever `guarded` gets.
- **`restoreKnowledge`** (`sleep-undo.ts`) moves the read of the committed entry and the "already active" check into its sleep lock.
- **`restoreSnapshot`** keeps its checks, its first plan (which refuses symbolic links before waiting) and its dry-run report outside the lock. Inside `withSnapshotLock` it runs `planWrites(root, designs)` again and builds the report, the notice and the logged `before` bytes from that plan. If the new plan writes nothing, it returns the report with `written: []`, the new `unchanged`, `notice: null` and `ledger: null`, and logs no entry.

The lock order stays as `docs/design.md` gives it: import, sleep, record, knowledge ids, local; the snapshot lock is never nested with them. Archive and unarchive of a committed entry take only the sleep lock.

### Tests

**`tests/memory/sleep-ledger-growth.test.ts`** (new):
- the review's reproduction as the correct outcome: three passes on a quiet repository leave the ledger directory empty, each report has `ledger: null`, also in JSON through the CLI, and the text says `Ledger entry: none, nothing changed`;
- a pass that prunes a journal writes one entry;
- retention: 205 passes, each pruning a freshly appended journal of a done task through `appendJournal`, with a clock that moves one millisecond per pass, leave exactly 200 files, which are the newest ids;
- a ledger directory holding 201 older entries whose oldest is replaced by a non-empty directory of the same name (listed by name, and impossible for `rmSync` without `recursive` to delete): the next pass still prunes its journal, keeps its own entry, deletes the other surplus entry and reports one warning naming the old one, in JSON through the CLI with exit 0;
- `ari memory --sleep --undo` without an id still undoes the newest entry that changed knowledge;
- an undo of a pruned id fails with the existing message;
- an undo whose clock reads earlier than its target (and than 198 newer entries) gets an id after them, so the next pass prunes the target and keeps the undo, and a second default undo is refused;
- a ledger file that is gone when it is read (a dangling link stands in for a concurrent deletion) is skipped by `--undo --dry-run`;
- `--apply` keeps the newest 200 entries and reports a deletion it could not make in JSON and on stderr, and the stop hook passes the same warning on.

**`tests/memory/memory-state-files.test.ts`** (new):
- after a pass, a snapshot save and a journal append, the files are 0600 and the directories 0700;
- pre-existing 0755 directories and a 0644 journal are tightened by the next write;
- a snapshot directory that a person made read-only loses its group and other bits but stays read-only (the save warns);
- the pre-compact hook with nothing due (no journal of a done task, the budget kept) writes no ledger entry and leaves an entry that a full pass would decay active, but still saves its snapshot;
- with `ARI_RUN` in the environment, the stop hook (`sleepOnStop` on) and the pre-compact hook leave a journal of a done task in place and write no ledger entry.

**`tests/memory/memory-locks.test.ts`** (new). The test writes its own pid into the lock file to hold it:
- with the sleep lock held, `ari memory <id> --archive` and `--unarchive` exit 1 with "Another ari process is still changing the sleep ledger" after the deadline, and the entry file is byte-for-byte unchanged;
- with the sleep lock held, an `--unarchive` started in a child waits; the test then rewrites the archived entry with new text and releases the lock, and the entry comes back active with the new text;
- with the snapshot lock held, a restore started in a child waits; the test then makes the design file equal to the snapshot's bytes and releases the lock. The restore reports the path as unchanged, writes nothing and logs no restore entry;
- the same, but the test writes a third version of the design: the restore writes the snapshot's bytes and logs the third version as `before`.

Each child gets 3 seconds to reach its lock, well within the 10-second deadline.

**Updated tests.** The three files that pinned the defect switch their no-op pass to one that prunes a journal (`doneTask` or a finished fixture task, plus `appendJournal`):
- `sleep.test.ts` expects `ledger: null` for the quiet pass and a ledger id for the pass that then prunes a journal;
- `sleep-ledger.test.ts` keeps its two same-instant ids;
- `sleep-undo.test.ts` keeps its "changed no knowledge entry" refusal.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A pass that prunes and archives nothing writes no ledger entry and reports `ledger: null` (text: "none, nothing changed"). Every command that writes an entry keeps the newest 200 by id without reading them, pruning only after its work succeeded and under the sleep lock; a failed deletion is a warning, never a failure. The review's three no-op passes leave no file, 205 pruning passes leave the newest 200, and undo still works. Only the no-op pins in the existing tests change.
- AC-2: Pre-compact runs the pass only when due. Neither hook runs a pass inside `ari run`, a manual pass still works, and the pre-compact snapshot is unchanged.
- AC-3: Ledger entries, snapshot entries and journals are 0600 in 0700 directories, tightened on every write even when an earlier version created them wider, with no wider temporary copy.
- AC-4: Archive and unarchive of committed entries work under the sleep lock and fail cleanly when it is held. Restore re-plans inside the snapshot lock and logs nothing when the re-plan writes nothing.
- AC-5: `docs/design.md`, `docs/reference.md`, `README.md` and `SECURITY.md` describe the no-op rule, the retention and undo limit, the hooks in runs, the modes and the locks. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/services/sleep.ts`, `sleep-ledger.ts`, `sleep-apply.ts`, `sleep-undo.ts` (no-op passes, pruning after the work, warnings, the unarchive read);
- `src/services/knowledge.ts` (`archiveKnowledge`);
- `src/services/store.ts` (`appendJournal`, the re-exported mode constants);
- `src/services/private-files.ts` (new);
- `src/services/snapshots/store.ts` and `restore.ts`;
- `src/services/hooks/policy.ts`;
- `src/commands/memory/memory.ts` and `sleep-render.ts` (`browse-knowledge.ts` only if the type of `guarded` asks for it);
- the three new tests and the three updated ones;
- `docs/design.md`, `docs/reference.md`, `README.md` and `SECURITY.md`.

**Leaves alone:**
- `run-ledger/turns.ts` and the run ledger's modes;
- the import ledger, which is already private and grows only per import;
- the snapshot retention (`snapshots.keep`);
- the ledger format;
- `ari done`'s pass and `run-loop.ts`;
- the pass's content: the previous task changed deduplication and the budget.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Undo history is capped at 200 entries.** A person who wants to undo a pass from long ago cannot. I chose a constant over a config key, because nobody has asked to tune it and every key is a promise. If the owner prefers `knowledge.ledgerKeep`, it is a small addition.
- **Entries of earlier versions count toward the 200.** Earlier versions wrote an entry for every pass, also one that changed nothing, and retention orders by id without reading entries, as AC-1 requires. A clone that holds 200 or more such entries loses its older history, the last entry that changed knowledge included, at the first write after the upgrade. The docs tell people to undo what they want undone before upgrading. Preferring to delete entries that changed nothing would mean reading the surplus entries, which needs a person to change AC-1.
- **Directories that another user owns.** Only a directory's owner can change its mode, so a write into a state directory that another user owns and left open fails, as the run ledger's `privateDirectory` already does. The docs say that this state belongs to the user who runs ari.
- **A read-only directory keeps its owner bits.** A directory is tightened by clearing group and other bits, not set to exactly 0700, so a directory that a person sealed stays sealed (0500 instead of 0555) and ari never gives itself a write bit back. Every directory that ari or an earlier version created ends at 0700.
- **Passes inside runs are deferred.** Memory consolidates when the run ends: the next `ari done`, stop or compaction outside a run, or a manual `ari memory --sleep`. Journals of tasks done inside a run wait until then; they are local files and the pass prunes them later.
- **Pruning warnings are quiet in `ari done`'s text.** `run-loop.ts` is outside this task, so `ari done` keeps them only in its JSON; `ari memory --sleep` and the hooks print them, and the next pass that writes an entry tries the deletion again.
- **The lock race tests rely on timing.** Each child must reach its lock within 3 seconds, which it does in well under one. A slower child would plan after the change, so the test would still pass but prove less; it can never fail spuriously.
- **Changing `archiveKnowledge` to async** touches two call sites. A missed `await` is caught by Biome's `noFloatingPromises` and by the type of `output.result`.
