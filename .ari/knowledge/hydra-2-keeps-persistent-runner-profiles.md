---
kind: "fact"
scope: ["packages/hydra/**"]
sources: ["claude-memory:e5d1758b78843905cf99ac5da3970737ba80df74654a2fe11e515ece752b40ae"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
Hydra 2 keeps persistent runner profiles only; the pool model and its isolation (a VM per job) are gone, and profile runners share one OS user. The launchctl and systemd service units were never verified on a real machine, so ask for 'hydra service install --dry-run' first.
