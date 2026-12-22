---
kind: "gotcha"
scope: []
sources: ["carry-an-unpublishable-release-into-the-next-release"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
ari freezes contractHash at 'ari task <id> --start' from the working-tree contract file, not the committed one: an uncommitted contract edit made before start is the frozen text, and putting back the committed text afterwards would read as a contract change that needs a person.
