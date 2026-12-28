---
title: "Check the state of a repository for ari doctor in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["set-up-the-agents-of-a-repository-in"]
criteria:
  - id: "AC-1"
    text: "The checks of the memory, the tasks, the snapshots, the newest release, the receipts, the setup of the user, the runs and the signing of decisions give the same names, states, texts and hints as TypeScript, in the healthy case and for every fault that the TypeScript tests make"
    checks: [doctor]
  - id: "AC-2"
    text: "A check refuses a home outside its fixture on the Blood and on the TypeScript side before it reads anything, and no check writes a file or starts a program that signs"
    checks: [doctor]
  - id: "AC-3"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says which function answers for each check"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  doctor:
    run: "sh ariadne/scripts/test.sh -k 'doctor: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'check_receipts' ariadne/AGENTS.md && grep -q 'run_state_checks' ariadne/AGENTS.md && grep -q 'check_signing' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
This ports the parts of `packages/ariadne/src/services/doctor/` that ask the state of a repository and of a user: `memory`, `tasks`, `snapshots`, `update`, `receipts`, `user-setup`, `run-state` and `signing`. The report that puts them together, the checks of what an installation wrote and the command follow in the next task.

`ari doctor` only looks: it writes nothing but what TypeScript writes, starts no program that signs and asks no registry. It reads below the home of the user, so every test asks `require_own_home` first, and one test shows that both versions refuse a home outside the fixture.

Compare with TypeScript through `sh ariadne/scripts/record.sh <checkout> -k 'doctor: '`. A recording holds no process number, start time, host name or message of git or of the operating system.
