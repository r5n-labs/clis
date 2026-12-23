---
title: "Let a person accept a contract change on a done task"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/src/domain/**
  - packages/ariadne/src/services/**
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "ari approve <id> --contract --reason <text> accepts a changed contract of a done task when the change touches only its checks, invariants and criteria: the task stays done, its record gains one amended history event with the reason, the new contract hash and the unchanged gates hash, lock digest and test digest, and nothing else in the record changes; it still refuses without a terminal (ApproveNeedsTerminal) and records only after the person types the task id"
    checks: [amend-done, approve]
  - id: "AC-2"
    text: "For a done task the accepted change is refused, with nothing recorded and a hint to create a follow-up task, when the contract changes any field other than checks, invariants and criteria (scope, lock, depends, pack, title, budget, priority, labels or the body), when it does not change at all, when --onto is given, and when git holds no committed copy of the contract that the record froze"
    checks: [amend-done, approve]
  - id: "AC-3"
    text: "ari verify in local, --base and --all modes judges a done task with an accepted change after its finish against the newest accepted contract: the record and contract pass the continuity checks, the checks and invariants evidence is not compared with the old commands, and under --base and --all the accepted contract's checks and invariants run again, so a branch whose amended check passes verifies ok and one whose amended check fails still fails with that check's failure"
    checks: [amend-done, verify]
  - id: "AC-4"
    text: "A done contract edited without an accepted change still fails verify with the contract-changed problem, an amended event added after the finish that moves the base, changes the gates hash or lock digest, or comes with any other change to the record still fails, and with decisions.signing required an unsigned accepted change of a done task fails as any unsigned contract decision does"
    checks: [amend-done, verify]
  - id: "AC-5"
    text: "docs/design.md (the contract transitions, frozen values and what runs), docs/reference.md (ari approve --contract and ari verify), the README and packages/ariadne/AGENTS.md describe the accepted change of a done task, its limits and how verify judges it"
    checks: [workflow]
checks:
  amend-done:
    run: bun test packages/ariadne/tests/cli/approve-done.test.ts --timeout 60000
    expect: pass
    timeout: 900
  approve:
    run: bun test packages/ariadne/tests/cli/approve packages/ariadne/tests/domain/record --timeout 60000
    expect: pass
    timeout: 900
  verify:
    run: bun test packages/ariadne/tests/cli/verify packages/ariadne/tests/cli/decisions packages/ariadne/tests/cli/frozen-gates.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  workflow:
    run: bun test packages/ariadne/tests/services/workflow.test.ts packages/ariadne/tests/services/decisions.test.ts packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
A done task's frozen checks and invariants are re-run by `ari verify --base` in CI for as long as the task's record changes in a range. When a check pins something that later, legitimate work changes (a `git diff --quiet <commit> -- <files>` check whose files a later pull request changed), the branch can never pass again: `ari approve <id> --contract` refuses a done task, and the only other way out is to weaken code.

A person may now accept a change to a done task's contract that touches only its checks, invariants and criteria. The task stays done; the record gains an `amended` event with the reason and the hashes. Scope, lock, dependencies, pack and every other field still need a follow-up task. `ari verify` reads such an accepted change through the same authority path as the accepted changes of unfinished tasks (the record's history against git, and signatures when `decisions.signing` is required), and judges the done task's checks and invariants against the newest accepted contract, re-running them under `--base` and `--all`. A contract changed without an accepted change still fails.

Verify with `tests/cli/approve-done.test.ts` (each test fails on the old code), the approve, verify, decisions and record tests, and the source CLI on a fixture repository.
