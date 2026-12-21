# Restore snapshots wholly under the snapshot lock

## Problem

`restoreSnapshot` (`src/services/snapshots/restore.ts`) reads the snapshot entry, runs every check on it and plans its writes without `snapshots.lock`, and takes the lock only around the writes, the log entry and the pruning. It also reads the clock for the log entry before it waits for the lock. `saveSnapshot` captures its plan outside the lock and commits and prunes inside it, which is fine on its own. A TLA+ model of two ari processes and an editor (`snapshot-ari.tla.ts`, area ariadne-task) breaks the invariant `restoredEntryExists` (a restore entry names a save entry that still existed when it was logged) in a short run of one restore and one save, and the same gap lets a restore log what it did not read. The code has three consequences.

- **Two restores at once.**
  - Both read their entry before either holds the lock. With `snapshots.keep` of 2 and entries `first` and `second`, the restore of `first` logs itself and prunes `second`, and the restore of `second`, which read its entry earlier, still writes the bytes of a pruned entry. Its log then names an entry that no longer exists, and its pruning decided over a history it never read.
  - The clock is read before the wait, so the restore that commits first can carry the later id. The id order is the history order that pruning uses, so the history is then out of order.
- **A save during a restore.** The save prunes the entry that the restore has already read. The restore writes the saved bytes and logs `restores: <id>` for an entry that no longer exists.
- **An editor between the plan and the write.** The plan reads every file first and the writes follow, so with several designs an editor can change a later file while an earlier one is written, and the bytes it wrote are replaced without being kept. The log's `before` is the plan's read, not what the write replaced.

## Context

- `src/services/snapshots/store.ts`: `withSnapshotLock(state, use)` wraps `withLock`, which is synchronous. `services/record-lock.ts` and the package guide forbid a lock that spans an `await`, so what runs under it has to be synchronous.
- `restoreSnapshot` awaits only `stateDirectory(root)`. Everything after it (`readSnapshot`, `readTask`, `resolvePack`, the planning, the writes, `readSnapshots`, `writeSnapshotEntry`, `removeSnapshots`) is synchronous and takes no other lock: `readTask` reads files and holds no record lock. There is no lock-order cycle with a task's record lock, and `saveSnapshot` takes the snapshot lock last, after its async capture.
- `writeSnapshotEntry` chooses an entry's id from the timestamp it is given, so the id order is the history order, and `own.slice(0, n)` prunes by it.
- A dry run changes nothing: it reads, plans and returns. It has no consistency to protect and should not fail because another process holds the lock.
- `tests/memory/memory-locks.test.ts` already pins that a restore plans again under the lock (a design put back while it waited is left alone, and the bytes that an editor wrote while it waited are logged). `tests/snapshots/restore.test.ts` and `save.test.ts` cover the sequential behaviour through the CLI. Nothing covers two processes or an entry that disappears.
- Knowledge consulted:
  - a-test-that-fails-once-on: a race has to be reproduced, so the new tests hold the lock themselves and pin the interleaving instead of hoping for one.
  - no-source-or-test-file-may: the concurrency tests go in a file of their own.

## Options

1. **Read the entry again under the lock, and keep the rest outside.** It is a small change, but the plan, `before` and the checks would still be decided before the lock, so the stale `before` and the editor race stay.
2. **Take the lock for the whole restore, dry run included.** It is the simplest rule, but a dry run would fail with "Another ari process is still changing the snapshots" whenever a lock is stuck, and it protects nothing, because a dry run writes nothing.
3. **Run a real restore from `readSnapshot` to the pruning under the lock, and read each file's bytes again right before its write (chosen).**
   - It is the fix that the model checks: `snapshot-ari-fixed.tla.ts`, where the restore takes the snapshot lock at `readSnapshot` and releases it at the commit, passes both invariants.
   - It keeps the dry run lock-free.
   - The re-read adds a few file reads per restore.
4. **Retry the restore when the history changed.** It needs a version of the history to compare and still leaves a window between the compare and the write.

## Decision

Option 3.

- `restoreSnapshot` reads the configuration and `stateDirectory` as before, then runs the rest in one synchronous function. A dry run calls it directly. A real restore calls it through `withSnapshotLock`, so a restore that turns out to have nothing to write also takes the lock: it cannot know that before it has read the entry, and the cost is a few file reads.
- Inside the function:
  - `readSnapshot` and every check on the entry run first, so an entry that was pruned while the restore waited is refused with the usual "no entry" message before anything is written.
  - `planWrites` validates every design path, so a restore still refuses before it writes anything when one of them is a link or not a regular file.
  - The report of a dry run comes from the plan.
  - A real restore applies the plan file by file. For each file it inspects the path again with the same checks, reads the current bytes as `before`, skips a file that already holds the saved bytes, and writes the rest atomically.
  - The report and the log are built from what the application returned, so `before` is the bytes that the write replaced. A file that turned out equal moves to `unchanged`. When nothing was written, no entry is logged and `ledger` and `notice` stay `null`.
  - The clock is read after the writes, under the lock, so the log's id order is the order in which restores and saves committed.
  - The pruning and the log read the history under the same lock, so they see every entry a concurrent save wrote, and the entry that the restore used is still never the one it prunes.
- `docs/design.md` and `docs/reference.md` say that a restore that is not a dry run takes the lock before it reads the entry and holds it until it has logged and pruned, that a dry run takes none, and that the bytes a restore replaces are read again just before each write.
- The tests start the real CLI with `snapshots.lock` held by the test, change the state while the child waits, and release the lock. They pass whatever the timing: after the release the child reads everything fresh. Against the previous code the tests of a pruned entry, of two restores at once and of a design that an entry names twice fail; the dry-run test pins the decision of option 2 and passes before and after.

## Acceptance criteria

- AC-1: A restore that is not a dry run takes the snapshot lock before it reads the entry and holds it until it has logged and pruned, so an entry that was pruned while the restore waited for the lock is refused ("no entry"), nothing is written and no restore is logged.
- AC-2: Two restores that start at once cannot both act on what they read before the other finished: the log orders them as they committed, the second logs the bytes the first wrote as its `before`, and with a retention of two the loser is refused instead of pruning the only other copy of the bytes it replaced.
- AC-3: A restore reads the bytes it replaces again right before it writes each file, so the `before` of the report and the log are the bytes that the write replaced, and a file that already holds the saved bytes at that point is left alone and reported as unchanged.
- AC-4: A dry run still takes no lock and writes nothing, every other restore, save and automatic snapshot behaves as before, and `docs/design.md` and `docs/reference.md` state that a restore holds the lock from the read of the entry to the log.

## Scope

- `packages/ariadne/src/services/snapshots/restore.ts`: the restore flow.
- `packages/ariadne/tests/snapshots/restore-concurrency.test.ts` (new): the concurrency tests.
- `packages/ariadne/docs/design.md` (the lock table row and the Restore section) and `packages/ariadne/docs/reference.md` (the restore report): what the lock covers.
- Left alone:
  - `save.ts`, which captures outside the lock on purpose, because the capture awaits and the model shows no violation from a save that records bytes the design held. It still reads its clock before it waits for the lock, so a save that waits can be logged with an earlier id than the restore that held the lock; that belongs to its own change.
  - The lock implementation in `services/record-lock.ts`, whose stale-lock handling is another change.
  - `ari memory --restore`'s command wiring.

## Risks and open questions

- The re-read narrows the window between reading `before` and renaming the new bytes into place to a few system calls; it cannot close it, because a file system has no compare-and-swap rename. The log is therefore exact except for an edit that lands inside that last window. The model keeps edits out of a restore for the same reason.
- A re-inspection that finds a link or a directory after some files were already written throws with the earlier files written and not logged. A failing atomic write behaves like that already; this change does not make it worse, and fixing it needs its own design.
- The lock is held while the restore reads packs and entries, which is longer than before. Each hold is a few file reads, and a restore is a person's rare command; a holder that stays longer than the lock's ten-second wait makes the next ari command fail with the usual "Another ari process is still changing the snapshots".
- The tests need a pause before the change of state to fail against the old code. Too short a pause on a loaded machine lets the old code pass, but it cannot make the new code fail.
