---
kind: "gotcha"
scope: ["packages/ariadne/src/services/install/**"]
sources: ["take-note-text-from-a-file-or-stdin"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
git check-ignore also exits 128 (Pathspec ... is in submodule ...) for a path inside a submodule, checked out or not, and that one path fails the whole --stdin batch; list gitlinks (mode 160000) with git ls-files -z --stage over the parent directories and leave the paths under them out before asking check-ignore.
