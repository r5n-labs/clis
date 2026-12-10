---
kind: "gotcha"
scope: []
sources: ["claude-memory:c9a732bb637f3ab97c6ba8b21537ee92f1ff38887ee96fbc0bd6abc7ce69b147", "claude-memory:dddf6860607651db0f678ffa94633b9e81ed46d1ae89a5a2056cb0ed81783548"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
The Sisyphus release PR is opened with the workflow token, gets none of the required checks and merges only through the owner's bypass (gh pr merge <n> --squash --admin). Merging it starts release.yml, which waits for a person's approval in the release environment; agents never approve it.
