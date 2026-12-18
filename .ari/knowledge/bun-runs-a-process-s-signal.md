---
kind: "fact"
scope: []
sources: ["keep-the-run-going-when-one-task-breaks"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
Bun runs a process's signal handler before it settles the exit of a child that the same process-group signal killed, so code that checks isInterrupted() after a child exits sees a terminal's Ctrl-C; the run queue relies on this in run-queue/git.ts git, runCommand and runLimited (haltIfInterrupted).
