---
kind: "gotcha"
scope: []
sources: []
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
A contract scope glob such as packages/ariadne/src/services/verify/** does not match the module beside that folder (packages/ariadne/src/services/verify.ts): Bun.Glob matches only paths inside the folder. ari verify is assembled in services/verify.ts from the modules in services/verify/, so a contract that changes the verify report or its wiring must list both entries.
