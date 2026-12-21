---
title: "Replace a stale argus lock without taking a live one"
pack: "autonomous"
priority: "high"
scope: ["packages/argus/src/storage/EvaluationStore.ts", "packages/argus/src/help/state.ts", "packages/argus/src/help/suggestions.ts", "packages/argus/tests/services/cache-lock.test.ts", "packages/argus/tests/commands/suggestions.test.ts", "packages/argus/docs/execution.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "When a person removes a stale run.lock and another run takes the lock after the reclaiming run judged it stale but before it moves it, the reclaiming run puts the live lock back, refuses with 'Argus cache is locked' and leaves exactly one holder, with no retired file left in the cache directory"
    checks: [reclaim-race]
  - id: "AC-2"
    text: "A run.lock.reclaim left by a terminated process on this host no longer blocks later runs: the next run replaces it and the stale run.lock with a notice on stderr, and concurrent runs over a stale lock and a stale reclaim file still leave exactly one holder. A reclaim file held by a running process, another host or an unreadable owner is kept, as is one that a live run takes over while the reclaiming run checks it"
    checks: [reclaim-guard]
  - id: "AC-3"
    text: "argus --help suggests 'argus run' for a stale lock only when run can replace it; when a reclaim file that run keeps blocks it, help suggests the dry run or report list and names run.lock.reclaim in the reason"
    checks: [help]
  - id: "AC-4"
    text: "Lock handling that was already pinned behaves as before: a live, foreign or unreadable lock is kept, a stale lock is replaced, signals release the lock, and the dry run takes no lock"
    checks: [unchanged]
checks:
  reclaim-race:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "put back" --timeout 60000
    expect: pass
    timeout: 300
  reclaim-guard:
    run: bun test packages/argus/tests/services/cache-lock.test.ts -t "reclaim" --timeout 60000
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
TLA+ model checking of argus' cache lock found two defects in `replaceStaleLock`.

- **Two holders after a manual removal.** A run that finds `run.lock` stale takes `run.lock.reclaim`, checks the lock a second time and then renames `run.lock` away without looking at what the rename moves. If a person follows the hint and removes the stale lock in between, and a new run takes the lock, the rename moves that live lock and deletes it. Both runs then hold the cache: they send duplicate model calls and one can delete the other's journal mid-save. The second check now keeps the content it judged, the moved file is compared with it, and a different file is linked back without overwriting before the run refuses with "locked".
- **A dead reclaim file blocks every run.** A run killed while it holds `run.lock.reclaim` leaves a file that every later run reports as "another process is replacing a stale lock", so the cache stays locked until a person removes it. The reclaim file already names its owner, so a run applies the same dead-owner check to it and replaces it the same safe way. Help no longer claims that `argus run` resumes when a kept reclaim file blocks it.

Verify with `bun test packages/argus/tests/services/cache-lock.test.ts packages/argus/tests/commands/suggestions.test.ts --timeout 60000`; the new tests fail on the previous behaviour.
