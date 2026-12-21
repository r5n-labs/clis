---
title: "Give the atlas run terminal test a controlling terminal on Linux"
pack: "basic"
priority: "high"
scope: ["packages/atlas/src/commands/run.test.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The test 'keeps the child on the controlling terminal and delivers Ctrl-C once when atlas's stdio is redirected' starts atlas in a session whose controlling terminal is the test's pseudo-terminal on Linux as on macOS, and still requires that the child reaches /dev/tty, that a Ctrl-C sent to atlas's process group reaches the child exactly once and that atlas exits with the signal's exit code"
    checks: [terminal-redirected]
  - id: "AC-2"
    text: "Every other atlas run test passes unchanged"
    checks: [atlas-run]
checks:
  terminal-redirected:
    run: bun test packages/atlas/src/commands/run.test.ts -t "stdio is redirected" --timeout 60000
    expect: pass
    timeout: 300
  atlas-run:
    run: bun test packages/atlas/src/commands/run.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants: []
budget:
  attempts: 3
---
On Linux, a process spawned on a `Bun.Terminal` pseudo-terminal in a new session gets the terminal as its standard streams but not as its controlling terminal: Bun does not make it one, and opening `/dev/tty` fails with ENXIO. On macOS the `sh` that the test starts does gain it. So the test failed on the Linux CI job while atlas behaved correctly: with no controlling terminal, atlas puts the child in its own group.

The test's shell now opens its own terminal once (`exec 3<"$(tty)" 3<&-`) before it redirects atlas's stdio. A session leader that opens a terminal without O_NOCTTY acquires it as its controlling terminal on Linux, and on macOS nothing changes. The assertions stay as they were.

A reviewer can verify this with `docker run --rm -v "$PWD":/w -w /w oven/bun:1.4.5 bun test packages/atlas/src/commands/run.test.ts -t "stdio is redirected"`, which fails without the change and passes with it.
