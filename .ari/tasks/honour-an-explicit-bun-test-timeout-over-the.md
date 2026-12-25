---
title: "Honour an explicit bun test --timeout over the preload default"
pack: "autonomous"
priority: "high"
scope:
  - test-setup.ts
  - tools/scripts/test-timeout.test.ts
  - tools/scripts/repository-guide.test.ts
  - AGENTS.md
  - tools/AGENTS.md
lock:
  - tools/scripts/test-guard.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Under `bun test --parallel`, an explicit `--timeout` limits the tests of every file, written as `--timeout <ms>` or `--timeout=<ms>`: a real two-file fixture run with `test-setup.ts` as its preload, `--parallel=2` and a one-second timeout reports one test timed out after 1000 ms in each file. The same test fails on the previous `test-setup.ts`, where both files get 30 s"
    checks: [timeout]
  - id: "AC-2"
    text: "Without `--parallel`, an explicit `--timeout` limits the tests of every file too, the first one included, where the preload used to replace it with 30 s; the same two-file fixture pins it"
    checks: [timeout]
  - id: "AC-3"
    text: "A run without `--timeout` keeps the 30 s default of `test-setup.ts`, in parallel workers and in one process: a fixture test slower than Bun's own 5 s default passes in both. `--timeout 5000`, which a parallel worker cannot tell from Bun's own default, also keeps 30 s, and the tools guide says so"
    checks: [timeout, guides]
  - id: "AC-4"
    text: "The root AGENTS.md says that an explicit `--timeout` wins over the 30 s default, and that Bun runs the preload for the first file only when the run has no `--parallel`, instead of claiming it for every run; it stays under 150 lines. The tools guide says how `test-setup.ts` finds the flag and what to run when Bun moves"
    checks: [guides]
  - id: "AC-5"
    text: "The rest of the preload is unchanged: git stays away from network remotes and the job's OIDC credentials stay out of the tests"
    checks: [preload]
checks:
  timeout:
    run: bun test tools/scripts/test-timeout.test.ts --timeout 120000
    expect: pass
    timeout: 600
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
  preload:
    run: bun test tools/scripts/test-guard.test.ts tools/scripts/workflows.test.ts --timeout 120000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
`test-setup.ts`, the preload of every test run, calls `setDefaultTimeout(30_000)` unconditionally. Under `bun test --parallel` Bun runs the preload in every worker and for every file, so the call replaces an explicit `--timeout` everywhere; without `--parallel` it replaces it in the first file. Contracts that ask for `--timeout 60000` or `--timeout 120000` therefore still stop slow tests after 30 s, and the slow `ari run` and `ari verify` suites fail whenever the machine is loaded.

This task makes the preload step back when the run has an explicit `--timeout` and keeps 30 s for a run without one. The contract commands of other tasks must work as they are written, because only a person can change a frozen contract.

A reviewer verifies it with `tools/scripts/test-timeout.test.ts`, which starts real `bun test` runs over a fixture, and by running that test against the previous `test-setup.ts`, where the three explicit-timeout cases fail.
