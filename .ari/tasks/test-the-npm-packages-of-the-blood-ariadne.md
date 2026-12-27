---
title: "Test the npm packages of the Blood ariadne in CI"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne", "ci"]
scope:
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/scripts/blood-install.test.ts
  - tools/scripts/repository-ariadne.test.ts
  - ariadne/scripts/launcher-test.sh
  - ariadne/scripts/entry-test.sh
  - ariadne/AGENTS.md
lock:
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
  - .sisyphus/config.json
  - packages/**
  - ariadne/npm/**
depends: []
criteria:
  - id: "AC-1"
    text: "On macOS arm64, Linux x64 and Linux arm64 the job Blood runs the launcher test and the entry test of ariadne, builds its release binary within the budget, asks that binary what it is, updates the TypeScript Ariadne to the packed packages and packs them with --dry-run; on Linux x64 the binary runs on an emulated CPU without AVX"
    checks: [steps]
  - id: "AC-2"
    text: "The entry test of ariadne also runs in the images of the old Bun releases, beside that of hydra"
    checks: [steps]
  - id: "AC-3"
    text: "The launcher test and the entry test start every program with a home of their own"
    checks: [launcher, entry]
checks:
  steps:
    run: bun test tools/scripts/blood-install.test.ts tools/scripts/repository-ariadne.test.ts tools/scripts/repository-guide.test.ts --timeout 60000
    expect: pass
    timeout: 600
  launcher:
    run: sh ariadne/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  entry:
    run: sh ariadne/scripts/entry-test.sh bun
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The tests of the packages in `ariadne/npm` have run on macOS arm64 only. The launcher, the entry for old runs and the update depend on the shell and the C library of the system, so CI has to run them on Linux, in the same job and in the same way as those of argus. The release workflow stays as it is until the switch.
