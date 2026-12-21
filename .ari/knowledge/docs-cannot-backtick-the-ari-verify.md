---
kind: "gotcha"
scope: []
sources: ["show-failing-command-output-and-progress-in-ari"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Docs cannot backtick the ari verify progress prefix with its colon: tests/cli/command-drift.test.ts reads every backticked span that starts with ari and a lower-case word as a command, and verify: names none. reference.md and design.md name the prefix in plain words and show the rest of each stderr line in code.
