---
kind: "gotcha"
scope: ["packages/ariadne/src/**", "packages/core/src/**"]
sources: ["claude-memory:71fb3fe02ac02ae11e246c31b60da7400df31bb4032dea652f339f19083bc8ea"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
ariadne's editJson and cli-core's updateJson cannot be merged without changing output: editJson keeps JSONC comments but reformats inline layouts, while updateJson keeps inline layouts but drops or duplicates comments.
