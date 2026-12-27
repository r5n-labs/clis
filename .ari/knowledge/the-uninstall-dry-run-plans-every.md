---
kind: "gotcha"
scope: ["packages/ariadne/src/services/uninstall/**"]
sources: ["take-note-text-from-a-file-or-stdin"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-19"
---
The uninstall dry run plans every target on one shared preview overlay keyed by literal paths, while a real run applies each target before it plans the next on a fresh overlay; any decision that another target's removal can change (a skill reached through a link) must come from a survey taken before the first target runs, or the dry run and the real run report different rows.
