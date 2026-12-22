---
kind: "fact"
scope: ["packages/ariadne/src/domain/**"]
sources: ["surface-the-rules-that-apply-to-a-task"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Bun 1.4.5 Bun.Glob can join two segments when a segment holding a ** that is not the whole segment (x**, *x**) comes before a ** segment: x**/**/b matches xb and x**/**/* matches x.ts, while x**/b, x***/**/b and x**/a/**/b do not join. domain/scope-overlap.ts treats such a glob as overlapping everything.
