---
kind: "fact"
scope: []
sources: ["keep-one-active-task-in-each-worktree-and"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-20"
---
ari task --new derives the id from the title and does not check other worktrees' pointers: when another worktree's active pointer already names that id, --start refuses with 'already held by the worktree at ...', ari has no command to delete the new draft, and the write hook refuses removing its record. Pick a title whose id no other worktree holds before creating the task.
