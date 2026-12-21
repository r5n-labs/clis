---
title: "Address review: Reclaim a stale argus lock without taking a live one"
pack: "basic"
priority: "high"
scope: ["packages/argus/src/storage/EvaluationStore.ts", "packages/argus/src/help/state.ts", "packages/argus/src/help/suggestions.ts", "packages/argus/tests/services/cache-lock.test.ts", "packages/argus/tests/commands/suggestions.test.ts", "packages/argus/docs/execution.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "When a person removes a stale run.lock and another run takes the lock while a run is replacing the stale one, the replacing run never moves, deletes or changes that live lock: it is present with its owner at every file operation of the replacing run, no third run can take the cache during it, and the replacing run refuses with 'Argus cache is locked' so exactly one holder remains"
    checks: [live-lock-untouched]
  - id: "AC-2"
    text: "A stale run.lock is replaced by overwriting its owner in place, whatever the owner's length, under a run.lock.reclaim that one run at a time holds, and a lock that a person removed before the replacement is created afresh for exactly one run, with no retired or temporary file left in the cache directory"
    checks: [in-place]
  - id: "AC-3"
    text: "A run.lock.reclaim left by a terminated process on this host is replaced the same way while holding run.lock.reclaim.reclaim: concurrent runs over a stale lock and a stale reclaim file leave exactly one holder, a live reclaim file that takes the place of the dead one while it is judged is never moved, and a second run that judges the same dead reclaim file while the first replaces it is refused. A reclaim file held by a running process, another host or an unreadable owner is kept, and so are all three files when run.lock.reclaim and run.lock.reclaim.reclaim were both left by terminated processes"
    checks: [reclaim-files]
  - id: "AC-4"
    text: "A stale lock that cannot be opened for replacing is reported as an Exit tagged CacheLockReplaceFailed that names the file, leaves the lock as it was and releases the reclaim file"
    checks: [replace-failure]
  - id: "AC-5"
    text: "argus --help suggests 'argus run' for a stale lock only when run can replace it; when a reclaim file that run keeps blocks it, including a dead run.lock.reclaim whose own reclaim file is also dead, help suggests the dry run or report list and names run.lock.reclaim in the reason"
    checks: [help]
  - id: "AC-6"
    text: "Lock handling that was already pinned behaves as before: a live, foreign or unreadable lock is kept, a stale lock is replaced, signals release the lock, and the dry run takes no lock"
    checks: [unchanged]
checks:
  live-lock-untouched:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "never moved" --timeout 60000
    expect: pass
    timeout: 300
  in-place:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "overwritten in place|afresh" --timeout 60000
    expect: pass
    timeout: 300
  reclaim-files:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "reclaim" --timeout 60000
    expect: pass
    timeout: 300
  replace-failure:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "cannot be opened" --timeout 60000
    expect: pass
    timeout: 300
  help:
    run: bun test packages/argus/tests/commands/suggestions.test.ts --timeout 60000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/argus/tests/services/cache-lock.test.ts packages/argus/tests/commands/run-dry-run.test.ts packages/argus/tests/commands/cli.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/argus
  - bun run lint:size
budget:
  attempts: 3
---
Review of the stale-lock replacement found that comparing a moved file with the one that was judged and linking it back leaves a window in which a live lock is absent from `run.lock`. TLA+ model checking of that protocol (`CacheLockFixed.tla`, three processes) found two ways to two holders:

- A person removes the stale lock, run B takes a fresh one, the reclaiming run A renames B's live lock away, run C takes `run.lock` in the window and A's link-back fails. Deleting the moved file on EEXIST, as the first fix did, removed B's lock.
- With a dead `run.lock.reclaim` and no person at all, two runs judge the dead reclaim file, one retires it and creates its own, the other moves that live file away, and a third creates the reclaim file in the window. Two runs then hold the reclaim file and the same race applies to `run.lock`. Before the first fix a dead reclaim file blocked every run, which was stuck but safe.

The protocol no longer moves any file. A run that finds `run.lock` stale takes `run.lock.reclaim`, opens `run.lock`, reads its owner from the open file and, only when that owner is dead on this host, overwrites the owner in place, padded with spaces to the old length so one write replaces it. It then checks by name that the lock holds its own owner, or creates the lock when a person removed it meanwhile. The write goes to the inode that was read, so a file that replaced it by name is never touched: a lock that a person removed and another run created is left alone and the replacing run refuses. A dead `run.lock.reclaim` is replaced by the same step while holding `run.lock.reclaim.reclaim`; when that file is dead as well, all three files are kept and a person removes them, as the hint says.

Model-checked with `InPlaceLock.tla` under `/private/tmp/claude-501/s/224063145133/scratchpad/tla-fixes/r2-argus-model` (`MutualExclusion`, one run at a time inside each takeover, and writes only onto a stale owner): two processes with a person removing the stale lock and the dead reclaim files, 3.7 million states, and three processes with and without that person, 17.7 million and 131 million states, no violation. Removing the post-write check by name, or removing a live reclaim file by hand, violates it, as the hint already warns.

Verify with `bun test packages/argus/tests/services/cache-lock.test.ts packages/argus/tests/commands/suggestions.test.ts --timeout 60000`; the new tests fail on the previous behaviour.
