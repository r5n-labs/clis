---
kind: "gotcha"
scope: []
sources: ["clean-up-only-the-run-s-own-worktrees"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
git worktree remove <path> deletes only that registration even when the worktree directory is missing (git 2.54), while git worktree prune drops every prunable registration, a person's worktree on an unmounted volume included; the run queue removes a missing worktree's registration only through run-queue/registrations.ts and only while the directory that held it exists.
