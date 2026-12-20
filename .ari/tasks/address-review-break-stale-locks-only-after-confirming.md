---
title: "Address review: Break stale locks only after confirming the file judged stale"
pack: "basic"
priority: "high"
scope: ["packages/core/src/util/file-lock.ts", "packages/core/index.ts", "packages/core/README.md", "packages/core/tests/util/file-lock.test.ts", "packages/core/tests/fixtures/lock-holder.ts", "packages/ariadne/src/services/record-lock.ts", "packages/ariadne/src/services/process-identity.ts", "packages/ariadne/tests/services/record-lock.test.ts", "packages/ariadne/docs/design.md", "packages/hydra/src/runner-records.ts", "packages/hydra/tests/runner-records.test.ts", "packages/hydra/docs/reference.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "Two live ari processes whose TZ settings differ never both hold a record lock: the start token in a lock file and the one a waiter compares with it are read in UTC (from /proc on Linux, from ps -o lstart= with TZ=UTC elsewhere), so a live holder in another time zone is never judged a reused pid"
    checks: [ari-lock]
  - id: "AC-2"
    text: "A waiter on a live ari holder reads that holder's start token at most once a second instead of on every 20 ms poll; a cached confirmation only ever makes it wait, never break a lock"
    checks: [ari-lock]
  - id: "AC-3"
    text: "A guard left by a breaker that died after removing the lock and before removing its guards is removed by the next takeover at that path; a takeover removes only the guards whose key no longer names the current lock, listing them before it reads the lock, so a live breaker's guard of the current lock is never removed"
    checks: [core-lock]
  - id: "AC-4"
    text: "core keeps the protocol of the previous round: the two-crash schedule never lets two holders run at once, also when the second waiter takes the lock first after the first removed the dead one, and the schedule tests no longer depend on which waiter wins"
    checks: [core-lock, ari-lock]
  - id: "AC-5"
    text: "hydra passes a guard left by a command killed while it took over an abandoned runner-records lock after five seconds, within its ten-second timeout, and waits for the lock with await so concurrent provisioning keeps its event loop running; the timeout still fails with ConfigLocked"
    checks: [hydra-records]
  - id: "AC-6"
    text: "Config saves, task record updates and hydra runner commands behave as before"
    checks: [unchanged]
checks:
  core-lock:
    run: bun test packages/core/tests/util/file-lock.test.ts --timeout 60000
    expect: pass
    timeout: 300
  ari-lock:
    run: bun test packages/ariadne/tests/services/record-lock.test.ts --timeout 60000
    expect: pass
    timeout: 300
  hydra-records:
    run: bun test packages/hydra/tests/runner-records.test.ts --timeout 60000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/core/tests/config-manager.test.ts packages/ariadne/tests/services/store.test.ts packages/hydra/tests/start-stop-regressions.test.ts packages/hydra/tests/runner-safety.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/core
  - bun biome check packages/ariadne
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
Follow-up to "Take over stale locks only after confirming the file judged stale" (take-over-stale-locks-only-after-confirming-the), addressing its review.

- **ariadne, major**: the pid-reuse rule compared start tokens from `ps -o lstart=`, which prints local time in the caller's TZ, so on macOS two live ari processes with different TZ values each judged the other's live lock stale. `process-identity.ts` gains `stableStartToken`, which runs `ps` with `TZ=UTC` (and still reads `/proc` first); the record lock uses it both for its own owner text and for the holder it judges. `startToken` and its other callers are unchanged, so run-queue leases written by ari 0.11 keep comparing as before.
- **ariadne**: a waiter caches a confirmed live holder (same lock content) for one second, so it spawns `ps` about once a second while it waits instead of once per poll. A confirmation can only make it wait.
- **core**: after a takeover the breaker lists the guards at that path, reads the lock once, and removes each listed guard whose key is not the current lock's. A key names one lock identity, which never returns once gone, so the listed guards of a gone identity are dead weight; a guard of the current lock is kept. The `.ari` design of the previous task argues the base protocol; the extra step was model-checked with the reviewer's one-descriptor model extended by the sweep.
- **core**: `acquireLockFileAsync` waits with `await Bun.sleep`, and the policy takes an optional `isGuardStale` for the guards.
- **hydra**: runner records wait through `acquireLockFileAsync` and judge guards stale after five seconds (the lock itself still after a minute), so a command killed mid-takeover no longer makes every runner-record change fail with ConfigLocked for a minute.
- The schedule tests in core and ariadne no longer assume the first breaker enters first: whichever waiter enters is released, and overlap is detected as before.

A reviewer can run the four checks; the new tests fail on the previous round's source (TZ: the waiter entered while the holder held; ps reads: 24 in two seconds; orphaned guard kept; hydra: ConfigLocked after ten seconds in both new hydra tests).
