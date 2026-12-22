---
title: "Fix lint after the dependency bump"
pack: "basic"
scope: ["packages/ariadne/src/commands/memory/memory-modes.ts", "packages/ariadne/src/domain/scope-overlap.ts", "packages/ariadne/src/services/decisions/backing.ts", "packages/ariadne/src/services/run-queue/recovery.ts", "packages/sisyphus/src/services/repository-state.ts", "package.json", "patches/**", "packages/argus/ARCHITECTURE.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "bun biome check passes with Biome 2.6.11: the five files it rejects are rewritten by the formatter only, with no change in behaviour, and bun check and the file size check pass"
    checks: [lint, types, size]
  - id: "AC-2"
    text: "The gettext-parser patch for 10.0.0, which no longer applies to 10.0.4 because upstream now contains the own-key duplicate check, is removed from patches/ and package.json, packages/argus/ARCHITECTURE.md no longer names it, and message IDs such as constructor still parse"
    checks: [gettext]
checks:
  lint:
    run: bun biome check
    expect: pass
    timeout: 300
  types:
    run: bun check
    expect: pass
    timeout: 600
  size:
    run: bun run lint:size
    expect: pass
    timeout: 300
  gettext:
    run: bun test packages/argus/tests/formats packages/argus/tests/architecture --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun run build
budget:
  attempts: 3
---
Dependabot's group update (pull request 199) bumps Biome to 2.6.11, which formats short union types on one line, and gettext-parser to 10.0.4, which makes the local patch obsolete. A reviewer verifies it with the checks and by reading that the source diff is formatting only.
