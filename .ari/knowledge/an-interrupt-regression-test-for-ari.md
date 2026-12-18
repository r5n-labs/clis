---
kind: "gotcha"
scope: []
sources: ["keep-the-run-going-when-one-task-breaks"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
An interrupt regression test for ari run --all must keep the supervisor's interrupt clean-up pending, for example with a sibling worker whose agent traps TERM and has visibly started (it writes a marker). Otherwise pool.stop() returns at once, the process exits before the code under test runs, and the test passes on the broken code.
