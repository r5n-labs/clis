---
kind: "fact"
scope: []
sources: ["harden-model-names-the-review-copy-and-the"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-15"
---
git diff --raw abbreviates object ids unless --no-abbrev is passed; the review copy needs full ids to read both blobs of a changed file with git cat-file.
