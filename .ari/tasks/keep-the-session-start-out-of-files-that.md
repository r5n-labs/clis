---
title: "Keep the session start out of files that earlier tasks locked"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/**
  - packages/ariadne/src/services/setup-check/**
  - packages/ariadne/tests/**
  - packages/ariadne/AGENTS.md
  - packages/ariadne/docs/design.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "packages/ariadne/src/services/hooks/policy.ts and packages/ariadne/src/services/hooks/types.ts are byte for byte as they were at commit aeb6f8ce, the state that the tasks answer-a-user-scope-session-start-step-aside, register-ari-s-session-start-at-user-scope and resolve-user-homes-in-one-place-lock-receipt locked, so 'ari verify' no longer fails their locked gate"
    checks: [locked-files]
  - id: "AC-2"
    text: "The session start keeps every behaviour of this branch: the setup line and the person's notice, the user scope's fixed answers for untrusted and unreadable repositories, its rules and the uncertain step-aside notice; the hook, setup-check, user-scope and session-start tests pass unchanged"
    checks: [hooks]
  - id: "AC-3"
    text: "The package AGENTS.md and docs/design.md name the module that now answers session-start events, and the command-drift and agents-block tests pass"
    checks: [drift]
checks:
  locked-files:
    run: git diff --quiet aeb6f8ce -- packages/ariadne/src/services/hooks/policy.ts packages/ariadne/src/services/hooks/types.ts
    expect: pass
    timeout: 60
  hooks:
    run: bun test packages/ariadne/tests/hooks --timeout 60000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/import-surface.test.ts packages/ariadne/tests/cli/setup-check-surface.test.ts packages/ariadne/tests/cli/hooks.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Three done tasks of this branch locked packages/ariadne/src/services/hooks/policy.ts and packages/ariadne/src/services/hooks/types.ts, and later tasks (the setup check, then the review fixes) changed both files to carry the person's notice and the hook scope through the session start. 'ari verify' compares a done task's locked files with their state when it started, so those three tasks now fail.

This task moves the session-start outcome, the notice and the scope into a module of their own and restores both files to the state the tasks locked, with no change in behaviour. A reviewer can verify it with the locked-files check, the hook tests and 'ari verify --json'.
