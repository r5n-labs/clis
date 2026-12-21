---
kind: "gotcha"
scope: []
sources: ["resolve-what-a-shell-command-names-before-asking"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Bun test.each passes its done callback in place of a missing trailing column, so a row shorter than the callback's parameters gets a function where a default was expected; pad optional columns before test.each.
