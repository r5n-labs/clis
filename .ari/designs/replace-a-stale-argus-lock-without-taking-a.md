# Replace a stale argus lock without taking a live one

## Problem

`EvaluationStore.lock()` serialises `argus run` on `cache/run.lock`. When the lock names a dead process on this host, `replaceStaleLock` takes `cache/run.lock.reclaim`, checks the lock a second time, renames `run.lock` to a private `.stale` name, deletes it and creates its own lock. TLA+ model checking of this protocol (`CacheLock.tla`, two processes, two crashes, manual removals) found two defects.

- **Two holders after a manual removal.**
  - Run A finds the lock stale, takes the reclaim file and passes the second stale check.
  - A person follows `LOCKED_HINT` and removes the stale `run.lock`. Run B starts, creates a fresh lock and begins to work.
  - A's `renameSync` moves B's live lock, A deletes it and creates its own. A and B both hold the cache.
  - Consequences: duplicate model calls, and one run's `restorePending` can delete the other's journal in the middle of its save. B's release no longer removes anything, because `holdsLock` sees A's owner.
  - A mocked-rename test reproduced it: both `lock()` calls return and `run.lock` names A's token.
- **A dead reclaim file blocks every run.**
  - A run killed while it holds `run.lock.reclaim` leaves the file behind.
  - Every later run finds the lock stale, fails to create the reclaim file and stops with "Another Argus process is replacing a stale run.lock". This repeats until a person removes the file. The model's liveness property (every key is eventually evaluated across reruns) fails on it.
  - `help/suggestions.ts` still says that `argus run` "restores its saved answers and resumes" whenever the lock is stale. That is false while a reclaim file blocks the run, and the suggestion does not name the file.

## Context

- `src/storage/EvaluationStore.ts`: `isStaleLock` reads the owner JSON and treats a lock as stale only when its host is this host and its pid no longer exists. An unreadable, foreign or live owner is never stale. `createLock` uses `wx`. `lock()` calls `replaceStaleLock` only after `createLock` reported EEXIST.
- The reclaim file already receives the same owner JSON as the lock (`createLock(guard, owner)`), so it carries a pid, a host and a per-run token. No format change is needed.
- `src/help/state.ts` derives `none | live | stale` from `isStaleLock`, and `help/suggestions.ts` turns it into the suggestions. Both read local files only; this stays so.
- The existing test "run leaves a stale lock alone while another process is replacing it" writes an empty reclaim file. An empty file has no readable owner, so it stays a kept guard and the test keeps passing without change. "concurrent processes replacing one stale lock leave exactly one holder" races twelve processes and expects one.
- POSIX gives no compare-and-delete: between reading a file and renaming it, the name can point at another file. `renameSync` moves whatever it finds; `linkSync` fails with EEXIST instead of overwriting.
- Knowledge consulted:
  - no-source-or-test-file-may: `cache-lock.test.ts` and `EvaluationStore.ts` are far below 1000 lines; no split is needed.
  - the-design-gate-checks-structure-only: the review agent and the failing-before tests carry the weight, not the gate.

## Options

1. **Document the manual step only.** Say in the hint that a person may remove `run.lock.reclaim`, and warn against removing `run.lock` while runs start. It changes nothing in the protocol: the race stays, and a crash during reclaim still needs a person.
2. **Replace the rename protocol with a lease that is refreshed or a directory lock.** It would remove the compare problem, but it changes the on-disk format that older argus versions read (`run.lock` is a file with an owner JSON), needs timers or an mtime policy that would misjudge a slow model call, and is far larger than the defects.
3. **Compare after the move and apply the same dead-owner check to the reclaim file (chosen).**
   - The second stale check returns the content it judged, not a boolean.
   - After the rename the moved file is read. If it equals the judged content, it is deleted as today. If it differs, a live lock was moved: link it back with `linkSync(retired, path)`, delete the retired name and report "locked".
   - The same retire step serves the reclaim file: a run that cannot create the reclaim file reads it, and if its owner is a dead process on this host, retires it with the same compare, then creates its own. Anything else is kept, as today.
   - The format, the owner JSON and the hints stay.

## Decision

Option 3. It repairs both defects inside `replaceStaleLock`, keeps the on-disk format, and reuses one primitive (judge, rename, compare, restore) for the lock and the reclaim file, so the same argument covers both.

**`EvaluationStore.ts`**

- `staleOwner(path): string | undefined` reads the file once and returns its content when its owner is a dead process on this host. `isStaleLock(path)` becomes `staleOwner(path) !== undefined`, so `help/state.ts` keeps its import.
- `retireStale(path, judged)` renames `path` to a private `.stale` name and returns `"absent"` on ENOENT, `"retired"` when the moved content equals `judged` (the moved file is deleted), or `"displaced"` when it differs. A displaced file is linked back to `path`; on EEXIST (another run took the name meanwhile) it is simply deleted, because the name is taken. Any other link failure throws an `Exit` tagged `CacheLockRestoreFailed` that names the retired file so a person can move it back.
- `replaceStaleLock` is: judge the lock; take the reclaim file (`takeReclaimFile`, which replaces a dead one through `retireStale` and gives up with the existing `RECLAIMING_HINT` for any other); judge the lock again and keep the content; `retireStale`; create the lock when the result is `"absent"` or `"retired"`; report "locked" (return false) when `"displaced"`.
- The reclaim file and the lock are released through `releaseOwned`: the file is deleted only when it still holds this run's owner (`holdsLock`), so a run never deletes a guard that someone else took after a person removed it, and an ENOENT between the check and the delete (a person's removal, or another run that moved the file for its compare) is ignored. Without this, a reclaiming run that succeeded would fail with a raw ENOENT from its own `finally`; the twelve-process race showed it under load.
- Both replacements print one notice on stderr, like the lock does today.
- New exports: `reclaimFile(lockPath)` and its suffix constant, for `help/state.ts`.

**`help/state.ts` and `help/suggestions.ts`**

- `LockState` gains `"reclaiming"`: the lock is stale and a reclaim file exists whose owner is not a dead process on this host, so `argus run` stops with "locked". A stale lock with no reclaim file, or with one that `run` replaces, stays `"stale"`.
- `argusSuggestions` answers `"reclaiming"` with the same read-only alternatives as a live lock (`argus report list` after a snapshot, otherwise the dry run), with a reason that names `cache/run.lock.reclaim`: it is either being used by another run or left by a run that cannot be proven dead, and may be removed when no argus process is running. The "restores and resumes" suggestion is given only for `"stale"` or pending journals.

**Docs.** `docs/execution.md` states that a reclaim file left by a terminated process is replaced as well, and which owners keep both files.

**Tests** (`tests/services/cache-lock.test.ts`, `tests/commands/suggestions.test.ts`; none touches production code, and none needs a production seam).

- The race needs a hook between the second check and the rename. The test spies on `process.kill`, which `isStaleLock` calls once per check: on the probe that happens while the reclaim file exists, it removes the stale lock and lets a second `EvaluationStore` take the lock, then lets the probe report the dead pid. It expects the reclaiming `lock()` to throw "Argus cache is locked", the second holder's lock to be intact until its release, and no `.stale` file left. On the previous code both `lock()` calls return.
- The same hook on the reclaim file: while a run judges a dead reclaim file, a live-owned reclaim file replaces it; the run must refuse and leave the live file.
- Through the CLI: a dead-owned reclaim file with a stale lock is replaced and the run succeeds (previous code: exit 1); a reclaim file with a live pid, with another host and with an unreadable owner is kept.
- The twelve-process race is run once more with a dead-owned reclaim file in place, expecting one holder. A reclaim file that a person removes while the run uses it must not fail that run (previous code: ENOENT from the release).
- The help test writes a stale lock with a live-owned and a dead-owned reclaim file and checks the suggestions through `--help --json` and `--help`.

## Acceptance criteria

- AC-1: When a person removes a stale run.lock and another run takes the lock after the reclaiming run judged it stale but before it moves it, the reclaiming run puts the live lock back, refuses with "Argus cache is locked" and leaves exactly one holder, with no retired file left in the cache directory.
- AC-2: A run.lock.reclaim left by a terminated process on this host no longer blocks later runs: the next run replaces it and the stale run.lock with a notice on stderr, and concurrent runs over a stale lock and a stale reclaim file still leave exactly one holder. A reclaim file held by a running process, another host or an unreadable owner is kept, as is one that a live run takes over while the reclaiming run checks it.
- AC-3: argus --help suggests "argus run" for a stale lock only when run can replace it; when a reclaim file that run keeps blocks it, help suggests the dry run or report list and names run.lock.reclaim in the reason.
- AC-4: Lock handling that was already pinned behaves as before: a live, foreign or unreadable lock is kept, a stale lock is replaced, signals release the lock, and the dry run takes no lock.

## Scope

- Changed: `packages/argus/src/storage/EvaluationStore.ts` (the lock protocol), `packages/argus/src/help/state.ts` and `packages/argus/src/help/suggestions.ts` (the lock state and its suggestion), `packages/argus/docs/execution.md` (the lock paragraph), and the tests `packages/argus/tests/services/cache-lock.test.ts` and `packages/argus/tests/commands/suggestions.test.ts`.
- Left alone: the owner JSON, the file names, `LOCKED_HINT`, the journal and receipt code, the other CLIs' locks (core, ariadne and hydra have their own stale-lock fixes on other branches), and the CHANGELOG, which the release writes.

## Risks and open questions

- **A residual window remains.** A displaced live lock is absent from `run.lock` between the rename and the link. If a third run creates the lock in that window, the link fails and two runs hold the cache. It needs a manual removal, a new run and a third run inside microseconds; the previous code failed on the first two alone. A POSIX file system offers no compare-and-delete, so the window can be narrowed but not closed without changing the lock format (option 2). It is documented in the design only, not in user docs.
- **A reclaim file replaced concurrently.** Two runs can both judge one dead reclaim file. The compare step lets exactly one retire it, and the other reports "locked"; a displaced live reclaim file is linked back the same way.
- **A reclaim file that cannot be proven dead** (another host, unreadable, an empty file) still needs a person, as the hint already says. This is deliberate: guessing would risk the double holder the lock exists to prevent.
- **Hard links.** A file system without hard links makes the restore throw `CacheLockRestoreFailed` and keeps the retired file for recovery, instead of silently dropping a live lock.
- **Test hook.** The race test depends on `isStaleLock` probing `process.kill` while the reclaim file exists. It selects the probe by that state, not by call count, so a refactor that keeps the protocol keeps the test.
