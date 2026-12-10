---
kind: "constraint"
scope: []
sources: ["claude-memory:c0aaae61208808b0a249c2d3bfd159b2928b472b441d5d7e3bcf74ef87c8550a"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
When a piece of work is merged or abandoned, remove its worktree and its branch, local branches included. Before deleting, check that the worktree is clean, holds no .in_use marker and no process, and that the branch's content is in develop: after a squash merge, the branch and the merge commit must not differ in the files the branch changed.
