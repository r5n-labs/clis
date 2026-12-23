---
title: "Pin the Argus run.lock races across processes"
pack: "autonomous"
priority: "normal"
labels: ["blood-port", "argus"]
scope:
  - argus/src/services/cache_lock.blood
  - argus/src/services/cache_lock_tests.blood
  - argus/src/harness_tests.blood
  - argus/docs/changes-from-ts.md
  - .ari/designs/pin-the-argus-run-lock-races-across-processes.md
lock:
  - packages/argus/**
  - packages/core/**
depends:
  - "port-argus-to-blood-config-and-state"
criteria:
  - id: "AC-1"
    text: "`state:lock` tests run real concurrent processes against one `run.lock`, porting the multi-process cases of packages/argus/tests/storage/cache-lock.test.ts (lines 173 to 410): exactly one of several racing runs takes a stale lock, with and without a stale reclaim file; a live lock that replaced a stale one is never moved; a stale lock that a person removes mid-race is created afresh for exactly one run; a reclaim file that disappears while in use does not fail the run that holds it; and a second run judging the same dead reclaim file is refused with the reclaim hint. The racing processes are Blood runs, the TypeScript `EvaluationStore`, or both, and the tests never contact the network"
    checks: [state]
  - id: "AC-2"
    text: "The race branches of `cache_lock.blood` are pinned: removing the `holds_lock(path, owner)? ||` re-check in `take_over`, dropping the fall-back to `create_lock` when the lock disappears before it is opened, or releasing the reclaim guard before `take_over` finishes each makes at least one AC-1 test fail; the design names which test catches which mutation, so a reviewer can repeat them in a scratch copy"
    checks: [state]
  - id: "AC-3"
    text: "When writing or closing the owner document fails after the exclusive create of `run.lock` succeeded, `create_lock` removes the file it created before it fails `Cannot create Argus cache lock: <path>`, so the next run is not refused `Argus cache is locked`; a `state:lock` test pins it, and `argus/docs/changes-from-ts.md` records the difference from EvaluationStore.ts, which leaves the empty or partial lock behind"
    checks: [state, all]
  - id: "AC-4"
    text: "Every other Argus test still passes, `sh argus/scripts/check.sh` reports no findings, and every touched file stays under 1000 lines"
    checks: [all, blood]
checks:
  blood:
    run: sh argus/scripts/check.sh
    expect: pass
    timeout: 1800
  state:
    run: "sh argus/scripts/test.sh -k state:"
    expect: pass
    timeout: 1800
  config:
    run: "sh argus/scripts/test.sh -k config:"
    expect: pass
    timeout: 1800
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 3000
invariants:
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The config and state slice ports the `run.lock` protocol, but its tests cover single-process paths only, so the race branches that make the Blood and TypeScript Argus exclude each other are unpinned. The review of that slice also found that a failed owner write leaves an empty `run.lock` that no run treats as stale, a leak that predates the port (EvaluationStore.ts lines 72 to 85). This task pins the races with real processes and removes the leak. It starts only after the config and state slice is done.

Verify with `sh argus/scripts/test.sh -k state:lock` and by repeating the mutations of AC-2 in a scratch copy.
