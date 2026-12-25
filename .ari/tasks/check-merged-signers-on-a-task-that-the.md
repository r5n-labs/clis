---
title: "Check merged signers on a task that the branch changed"
pack: "basic"
scope:
  - packages/ariadne/tests/cli/decisions-unpushed.test.ts
lock:
  - packages/ariadne/src/**
  - packages/ariadne/tests/helpers/**
depends: [leave-tasks-that-the-base-branch-already-holds]
criteria:
  - id: "AC-1"
    text: "Plain ari verify leaves out a signed task that a pushed branch merged in unchanged, and accepts its signature by a key that only the merged side lists once the branch changes the task's record"
    checks: [signers]
checks:
  signers:
    run: bun test packages/ariadne/tests/cli/decisions-unpushed.test.ts --timeout 120000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
budget:
  attempts: 3
---
The hook no longer judges a task that the merged side holds unchanged, so the test that reads the signers of every newest pushed commit selects nothing. Have the branch change the task's record first, which is when the hook still judges it, and pin that the unchanged task is left out.
