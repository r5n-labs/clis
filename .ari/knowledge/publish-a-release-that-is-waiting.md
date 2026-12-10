---
kind: "gotcha"
scope: []
sources: ["claude-memory:c9a732bb637f3ab97c6ba8b21537ee92f1ff38887ee96fbc0bd6abc7ce69b147"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
Publish a release that is waiting for approval before merging anything that deletes or edits a workflow file: otherwise the release commit still holds the old file and the workflow token cannot push its tag.
