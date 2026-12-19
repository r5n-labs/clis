---
kind: "fact"
scope: ["packages/ariadne/src/**"]
sources: ["check-paths-under-ari-and-every-commit-against"]
status: "archived"
supersedes: []
supersededBy: "only-ari-s-state-and-configuration"
created: "2026-12-17"
---
Only ari's state (.ari/tasks/<id>.json and .md for a valid id, .ari/designs/**/*.md, a pack's artifacts under .ari/designs/, .ari/knowledge/*.md) and configuration (.ari/config.json, .ari/packs/*.yaml, .ari/allowed_signers) are exempt from task scopes. services/ari-paths.ts is the one classification that every scope check uses (scope gate, ari scope, the start rule, verify's scope gate and coverage); isAriPath and outsideAri remain for checks that are not task scopes.
