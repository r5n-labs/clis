---
kind: "fact"
scope: []
sources: ["check-paths-under-ari-and-every-commit-against"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
Only ari's state (.ari/tasks/<id>.json and .md for a valid id, .ari/designs/**/*.md, a pack's artifacts under .ari/designs/, .ari/knowledge/*.md) and configuration (.ari/config.json, .ari/packs/*.yaml, .ari/allowed_signers) are exempt from task scopes; services/ari-paths.ts is the one classification, and outsideAri stays only for the start rule's first message, replay, regression test discovery and the run queue's leftover check.
