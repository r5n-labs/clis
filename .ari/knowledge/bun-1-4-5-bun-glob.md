---
kind: "fact"
scope: ["packages/ariadne/src/domain/**"]
sources: ["surface-the-rules-that-apply-to-a-task"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Bun 1.4.5 Bun.Glob: a slash inside an extglob or a character class crosses path segments (src/@(a/b|c)/x.ts matches src/a/b/x.ts), a ** that is not a whole segment acts as * (src/**.ts does not match src/a/b.ts), src/** does not match src itself, and * matches dotfiles. domain/scope-overlap.ts relies on these when it decides glob overlap without files.
