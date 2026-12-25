---
title: "Describe the scaled startup budget in the tools README"
pack: "autonomous"
scope:
  - tools/README.md
lock:
  - tools/builder/index.ts
  - tools/builder/startup-probe.ts
  - tools/AGENTS.md
depends: []
criteria:
  - id: "AC-1"
    text: "tools/README.md no longer says that the builder runs a CLI with --version five times; it says that the builder runs it 7 times per round, times Bun starting alone before each run, judges the fastest run, and lengthens the time budget on a host where Bun alone starts slower than the reference runner, never shortening it, and points to tools/AGENTS.md for the figures"
    checks: [readme]
  - id: "AC-2"
    text: "The rest of tools/README.md is unchanged, including the trust model and the publication sections, and the repository guide tests still pass"
    checks: [guides]
checks:
  readme:
    run: "! grep -q 'five times' tools/README.md && grep -q '7 times' tools/README.md && grep -q 'Bun alone' tools/README.md && grep -q 'AGENTS.md' tools/README.md && grep -q '^## Trust model' tools/README.md"
    expect: pass
    timeout: 30
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun biome check tools
budget:
  attempts: 3
---
The task `judge-cli-startup-against-the-host-s-own` changed how the builder measures startup: 7 runs per round instead of 5, a reference run of Bun alone before each CLI run, and a time budget scaled by the host's Bun startup. Its review found that `tools/README.md`, outside that task's scope, still says the builder runs the CLI with `--version` five times and fails when the best run exceeds the budget. This task corrects that one paragraph of the README and leaves the detail and the CI figures to `tools/AGENTS.md`. A reviewer can verify it by reading the README's opening section.
