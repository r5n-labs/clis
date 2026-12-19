---
kind: "fact"
scope: ["packages/ariadne/src/**"]
sources: ["check-paths-under-ari-and-every-commit-against"]
status: "active"
supersedes: ["only-ari-s-state-ari-tasks-2"]
supersededBy: null
created: "2026-12-19"
---
Only ari's state and configuration under .ari/ are exempt from task scopes: records .ari/tasks/<id>.json of a valid id; contracts .ari/tasks/<id>.md, designs .ari/designs/<id>.md and knowledge .ari/knowledge/<id>.md of a valid id other than agents, claude and gemini; the artifacts that the task's pack declares under .ari/designs/; and .ari/config.json, .ari/packs/*.yaml and .ari/allowed_signers. Nested or non-Markdown design files and files named like agent instruction files are scope-checked like any file. services/ari-paths.ts is the one classification: the scope gate, ari scope, the start rule, verify's scope and coverage and the write hooks all use it; isAriPath and outsideAri remain for checks that are not task scopes.
