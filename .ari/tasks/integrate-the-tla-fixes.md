---
title: "Integrate the TLA fixes"
pack: "basic"
priority: "high"
scope: ["packages/hydra/src/providers/runner-lock.ts", "packages/hydra/src/supervisor/lock.ts", "packages/hydra/tests/runner-lock.test.ts", "packages/hydra/docs/reference.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A test pins the identity re-inspection under the guard: a lock that replaced the one judged abandoned before the guard was taken is left in place, and the test fails when breakStaleLock compares only that a lock exists"
    checks: [runner-lock]
  - id: "AC-2"
    text: "breakStaleLock releases its takeover guard in a finally block, so a failure to remove the abandoned lock never leaves a guard held by a live process; a test that makes the removal fail with EACCES sees no guard left and a later break succeed"
    checks: [runner-lock]
  - id: "AC-3"
    text: "A waiter behind a live breaker's guard reuses one guard rule across its polls, so it lists the host's processes at most twice while it waits rather than on every poll; the supervisor lock shares one guard rule too"
    checks: [runner-lock]
  - id: "AC-4"
    text: "The recycled-pid rule of the lock measures a holder's start from the moment before ps was spawned, so a slow ps never makes a holder that just started look recycled; a test whose ps listing returns after 2.5 s keeps that holder's lock"
    checks: [runner-lock]
  - id: "AC-5"
    text: "The reference says that a breaker killed between removing the lock and releasing its guard leaves the guard file behind, that it holds nothing up and when it can be deleted"
    checks: [reference]
  - id: "AC-6"
    text: "The combined hydra suite, with the stale-lock-protocol and provisioning fixes merged, still passes"
    checks: [hydra]
checks:
  runner-lock:
    run: bun test packages/hydra/tests/runner-lock.test.ts --timeout 60000
    expect: pass
    timeout: 300
  reference:
    run: grep -qF "leaves that \`.hydra.lock.break-*\` file behind" packages/hydra/docs/reference.md
    expect: pass
    timeout: 60
  hydra:
    run: bun test packages/hydra --timeout 30000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
The integration branch merges fix/tla-findings with the fix/tla2-* units. The adversarial review of fix/tla-findings approved it with minor issues; this task fixes the cheap ones in the hydra runner lock (`src/providers/runner-lock.ts`) and the supervisor pid file (`src/supervisor/lock.ts`), which share `breakStaleLock`.

1. No test pinned the identity re-inspection under the guard (`sameFile`). Add a test whose stale rule replaces the lock on its first call; the replacement must survive.
2. The guarded section had no try/finally. A non-ENOENT failure of the lock removal left the guard held by a live process, and since guards never expire that lock identity could not be broken until the process exited. Release the guard in a finally block.
3. `takeGuard` built a fresh `abandonedHolder()` on each call, so a waiter ran `ps` on every poll behind a live breaker. `breakStaleLock` takes the guard rule as an optional third argument; the runner lock and the supervisor lock each pass one rule for the whole wait.
4. The recycled rule computed a holder's start as `Date.now() - elapsed` with `now` taken after `ps` returned, so ps latency over about 1 s could mark a holder that just started as recycled and remove its lock. `startedAfterWrite` now passes the time taken before the listing.
5. The reference now mentions the guard file a breaker killed after removing the lock leaves behind.

Not changed: the design document of the earlier task (`.ari/designs/close-the-remaining-tla-finding-gaps.md`) belongs to that task; the supervisor-level two-crash test and the flakiness of the two-crash test as a detector on the old code are left as they are.

The core stale-lock protocol (`packages/core/src/util/file-lock.ts`, used by hydra's `runner-records.ts` and ariadne's record lock) and this one guard different files, so neither can judge or remove the other's lock or guards. They stay separate because this one needs an asynchronous stale rule that lists processes, and core's rule is synchronous.

Verify with the `runner-lock` check; each new test fails on the code before this change (or, for the re-inspection test, on a mutant that drops `sameFile`).
