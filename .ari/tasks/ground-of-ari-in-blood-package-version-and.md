---
title: "Ground of ari in Blood: package, version and recordings"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
  - workspace.blood
  - package.lock
  - docs/blood-layout.md
  - AGENTS.md
  - tools/scripts/blood-install.test.ts
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: []
criteria:
  - id: "AC-1"
    text: "ariadne is a member of the workspace beside the other Blood packages, builds on the clikit in this repository, and the repository's tests about the members know it"
    checks: [blood, member]
  - id: "AC-2"
    text: "ari --version prints exactly what the TypeScript ari prints, as text and as JSON, and every line of ari --help is one of the TypeScript help in its order"
    checks: [cli]
  - id: "AC-3"
    text: "A command that is not ported is refused with a failure exit code, as text and as a JSON document, and never answered as if it had been done"
    checks: [cli]
  - id: "AC-4"
    text: "Expected results are recorded from the TypeScript code by a script, and the tests need neither Bun nor packages/ariadne"
    checks: [recordings]
  - id: "AC-5"
    text: "ariadne/AGENTS.md, README.md and docs/changes-from-ts.md describe the package, how to record, and what differs"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  member:
    run: "grep -q '\"ariadne\"' workspace.blood && bun test tools/scripts/blood-install.test.ts --timeout 30000"
    expect: pass
    timeout: 300
  cli:
    run: "sh ariadne/scripts/test.sh -k cli:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/cli-version.txt && ! grep -rn 'packages/ariadne/src' ariadne/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Recordings' ariadne/AGENTS.md && grep -q '## Build and test' ariadne/README.md && test -s ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The port of `packages/ariadne` to Blood needs a package to grow in. This task adds it with nothing but the answers of the program itself, `--version` and `--help`, and with the way every later slice compares itself with TypeScript: a test asks the TypeScript code through `scripts/record.sh` and reads the recorded answer afterwards.

The package has no command yet, so it must refuse every command instead of answering it. It is not published, and CI does not run its tests yet; both follow in later tasks.

Verify with `sh ariadne/scripts/test.sh -k cli:`. To compare with TypeScript again, run `sh ariadne/scripts/record.sh <checkout> -k cli:`, where the checkout holds `packages/ariadne`.
