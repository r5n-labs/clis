---
kind: "gotcha"
scope: []
sources: ["report-and-set-up-decision-signing-in-doctor"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
bun biome format rewrites \uFEFF, \u00A0 and \u3000 escapes in string literals into the raw invisible characters; in tests build such strings as named constants with String.fromCodePoint so the source stays readable and editable
