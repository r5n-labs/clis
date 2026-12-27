---
title: "Check the whole log of the next supervisor"
pack: "basic"
priority: "high"
labels: ["hydra", "tests"]
scope: ["hydra/src/services/supervisor/process_tests.blood"]
lock:
  - packages/**
  - workspace.blood
depends: []
criteria:
  - id: "AC-1"
    text: "The test of a supervisor that is killed compares all lines of the next one with those it should write, so it holds in a temporary directory of any name, and one more line about a runner fails it"
    checks: [supervise]
  - id: "AC-2"
    text: "What a test finds in the log of a supervisor was written by that one, and the log is printed when it is not the expected one"
    checks: [supervise]
  - id: "AC-3"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  supervise:
    run: "sh hydra/scripts/test.sh -k supervise:"
    expect: pass
    timeout: 900
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
CI failed once on Linux arm64 at `assert !text_at(second.log).contains("r-1")`, while the runner went on with the same pid. The check searched the whole log for the name of the runner, and the first line of the log names the home. The name of a temporary directory ends in `<process id>-<random number>`, both in base 36, so `r-1` stands in it by chance about once in 136 runs.

That log was not kept, so the cause of that one failure is the likely one and not a proven one. The test prints the log from now on.

Hydra itself is not changed.

Verify with `sh hydra/scripts/test.sh -k supervise:`.
