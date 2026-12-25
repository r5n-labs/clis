---
title: "Read the test timeout in-process so a sandbox cannot hide it"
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
    text: "Inside a macOS sandbox that allows everything (`sandbox-exec` with `(version 1)(allow default)`), which still refuses the setuid `/bin/ps`, an explicit `--timeout 1000` stops the slow test of both fixture files after 1000 ms, under `--parallel=2` and in one process. The same tests fail on the previous `test-setup.ts`, which asks `/bin/ps`. They are skipped only where `sandbox-exec` cannot start a sandbox: on Linux and inside another sandbox"
    checks: [timeout]
  - id: "AC-2"
    text: "When the command line cannot be read, the run keeps the 30 s default and says on stderr that the explicit `--timeout` gives way to 30000 ms, with the source it tried and the reason. A test pins this on macOS and on Linux, and fails when the warning or the 30 s default is taken out of that path"
    checks: [timeout]
  - id: "AC-3"
    text: "Outside a sandbox nothing changes: the six existing cases of `tools/scripts/test-timeout.test.ts` pass as they are written"
    checks: [timeout]
  - id: "AC-4"
    text: "The tools guide says where `test-setup.ts` reads the command line on each platform, that a sandbox does not hide it, and what a run does when the lookup fails; it no longer names `/bin/ps` as the source. The root guide's sentence that an explicit `--timeout` wins stays"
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
A review of the pull request that lets an explicit `bun test --timeout` win over the preload's 30 s default found two gaps.

On macOS `test-setup.ts` asks `/bin/ps` for the run's command line. `/bin/ps` is setuid root, and a sandboxed process may not start a setuid program, whatever else its profile allows. Tests that a sandboxed coding agent starts therefore fall back to 30 s, and a contract check with `--timeout 120000` still stops its slow tests after 30 s: the failure the pull request set out to remove. The preload has to find the flag without starting another program.

No test covers the fallback itself, so its warning or its 30 s could disappear unnoticed.

A reviewer verifies the change with `tools/scripts/test-timeout.test.ts`, which starts real `bun test` runs, two of them inside `sandbox-exec` and one with an unreadable command line, and by running that file against the previous `test-setup.ts`, where the sandbox cases fail.
