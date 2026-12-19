---
kind: "gotcha"
scope: []
sources: ["recompute-every-gate-that-verify-can-and-list"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
Run the whole ariadne suite with 'bun test --parallel --timeout 30000 packages/ariadne/tests'; without --parallel it runs one file at a time and takes well over ten minutes.
