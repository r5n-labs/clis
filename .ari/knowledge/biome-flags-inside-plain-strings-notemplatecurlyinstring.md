---
kind: "gotcha"
scope: []
sources: ["resolve-what-a-shell-command-names-before-asking"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Biome flags ${...} inside plain strings (noTemplateCurlyInString) and a template literal with no interpolation (noUnusedTemplateLiteral); for test fixtures that must hold literal ${name} text, interpolate a DOLLAR constant inside a template literal.
