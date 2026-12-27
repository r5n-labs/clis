---
kind: "gotcha"
scope: ["packages/ariadne/src/services/install/**"]
sources: ["take-note-text-from-a-file-or-stdin"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
git check-ignore exits 128 with 'pathspec ... is beyond a symbolic link' for a path under a linked directory, and one such path fails the whole --stdin batch; filter those paths with lstat first (git ls-files accepts them and git cannot track them there).
