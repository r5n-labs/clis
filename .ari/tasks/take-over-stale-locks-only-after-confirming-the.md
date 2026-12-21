---
title: "Take over stale locks only after confirming the file judged stale"
pack: "autonomous"
priority: "high"
scope: ["packages/core/src/util/file-lock.ts", "packages/core/index.ts", "packages/core/README.md", "packages/core/tests/util/file-lock.test.ts", "packages/core/tests/fixtures/lock-holder.ts", "packages/ariadne/src/services/record-lock.ts", "packages/ariadne/tests/services/record-lock.test.ts", "packages/hydra/src/runner-records.ts", "packages/hydra/tests/runner-records.test.ts", "packages/hydra/docs/reference.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "core's file lock removes a stale lock only while it holds the takeover guard of that exact lock file (same inode, modification time and content, read through one open descriptor) and only after reading it again; a guard left by a crashed process is passed by taking the next guard, never removed by path; so the two-crash counterexample (stale lock and stale guard, a second process breaking and taking the lock between the first process's check and removal) never lets two holders run their action at once, and a lock or guard that replaced the one judged stale stays in place"
    checks: [core-lock]
  - id: "AC-2"
    text: "ariadne's record lock uses the same protocol with its pid liveness rule and releases only a lock that still carries its own pid, so a lock taken by another process after a stale one was broken is never removed by a process that judged the old one stale or by one that lost its lock"
    checks: [ari-lock]
  - id: "AC-3"
    text: "hydra's runner records take core's file lock instead of their own directory lock, so a command never removes a lock it does not hold and two commands that change runner records at once keep both changes, also after a command died holding the lock; a lock it cannot take within ten seconds still fails with the ConfigLocked tag"
    checks: [hydra-records]
  - id: "AC-4"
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
TLA+ model checking found the same defect in three lock implementations: a process that judged a lock or its takeover guard stale later removed whatever file was at that path. After two crashes (one leaving a lock, one leaving the guard), two live processes could both judge the dead guard stale; one removed it and took a fresh guard, the other then removed that fresh guard, and both went on to break the lock, so one removed the other's live lock and both ran their critical section. A config save or task record update was lost.

- **core** (`withFileLock`, which `ConfigManager` uses) checked staleness by modification time and removed `<lock>.break` and `<lock>` by path.
- **ariadne** (`record-lock.ts`) had the same shape with a pid liveness check, and released its lock without checking that it still held it.
- **hydra** (`runner-records.ts`) removed an old `.config.lock` directory by path and released it unconditionally, so one crash was enough.

The fix keys the takeover guard to the identity of the lock file judged stale, steps past a dead guard to the next generation instead of removing it, and re-reads the lock under the guard before removing it. Release removes a lock only while it still carries the releaser's token. ariadne and hydra reuse core's protocol. A reviewer can run the focused tests: each drives real processes through the counterexample's schedule, and the replacement tests fail on the previous code.
