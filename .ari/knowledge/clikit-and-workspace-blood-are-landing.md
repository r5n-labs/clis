---
kind: "decision"
scope: ["hydra/**", "workspace.blood", ".ari/designs/port-hydra-to-blood-package-home-and-config.md"]
sources: ["port-hydra-to-blood-package-home-and-config"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-24"
---
clikit and workspace.blood are landing on feat/blood-layout now. Poll until that PR is merged into develop, then merge origin/develop here, add this CLI to the workspace members, adapt to the real clikit API and continue the stages.
