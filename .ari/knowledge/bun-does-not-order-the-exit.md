---
kind: "gotcha"
scope: []
sources: ["keep-the-run-going-when-one-task-breaks"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
Bun does not order the exit of a child that a process-group signal killed against its own handler of that signal: under load the child's exit (129, 130 or 143) can settle first, while isInterrupted() is still false. Never rely on that order; a run-queue git child or worker that exits with such a code waits for the handler through interrupts.ts haltIfSignalled (2 s grace) before it returns or throws.
