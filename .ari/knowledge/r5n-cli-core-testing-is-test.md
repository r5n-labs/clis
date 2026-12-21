---
kind: "gotcha"
scope: ["packages/core/**", "tools/**"]
sources: ["claude-memory:71fb3fe02ac02ae11e246c31b60da7400df31bb4032dea652f339f19083bc8ea"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
@r5n/cli-core/testing is test-only: Biome allows it only in test files, so no bundle imports it, and tools must not import cli-core, because cli-core depends on tools.
