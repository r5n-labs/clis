---
title: "Make a rendered failure's exit code final"
pack: "autonomous"
priority: "high"
scope: ["packages/core/src/cli/route.ts", "packages/core/README.md", "packages/core/tests/exit-after-failure.test.ts", "packages/core/tests/fixtures/failure-then-late-throw.ts", "packages/core/tests/helpers/demo.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A command that throws Cancel, or an Exit with code 0, and has a timer that throws later ends the CLI with exit code 0 as its failure states: with --json stdout carries the one error document with exitCode 0, without it stdout is empty, and the late throw writes nothing"
    checks: [exit-code]
  - id: "AC-2"
    text: "A command that throws Cancel while a timer keeps the event loop alive ends the CLI with exit code 0 once its output has drained, as a failing command with a non-zero code already does, instead of waiting for the timer"
    checks: [exit-code]
  - id: "AC-3"
    text: "A command that fails with a non-zero code keeps that code when a timer throws later, and a command that has written its result and then fails outside its promise still exits with that failure's code and keeps the result as the only document"
    checks: [exit-code, unchanged]
  - id: "AC-4"
    text: "Parsing, help, version, the interactive menu, cli.run and every other exit code behave as before, and the README says that a command's failure, Cancel included, fixes the exit code"
    checks: [unchanged]
checks:
  exit-code:
    run: bun test packages/core/tests/exit-after-failure.test.ts --timeout 30000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/core/tests --timeout 30000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/core
  - bun run lint:size
budget:
  attempts: 3
---
A TLA+ model of `cli.main`'s single exit point found that the exit code can contradict the error document the command's failure wrote.

- `Cancel` is a failure that renders an error document in `--json` mode (`exitCode` 0), but its code is 0, so `main` returns without calling `lifecycle.exit` and leaves the process to end naturally.
- If a timer then throws, `fail` in `process-lifecycle.ts` sees no exit in progress, writes no second document (one is written already) and ends the process with 1. The document says 0 and the process exits 1.
- An `Exit` with code 0 takes the same path.

A failure that rendered must end the CLI with its own code, so `runCommand` and `execute` report `exitNow` for every failure they render and `main` calls `lifecycle.exit` with it. A command that has only written its result keeps the existing rule: a later failure outside its promise still sets the exit code and the result stays the only document.

Verify with `bun test packages/core/tests/exit-after-failure.test.ts --timeout 30000`, which spawns a fixture CLI.
