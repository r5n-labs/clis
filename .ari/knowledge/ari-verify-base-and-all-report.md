---
kind: "pattern"
scope: []
sources: ["show-failing-command-output-and-progress-in-ari"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
ari verify --base and --all report progress through one CommandProgress hook (services/evidence.ts) that runSpecs and runConfigSpecs take as an optional last argument; only verify's re-runs (gateProgress in verify/reproduce.ts, through sharedRun, so a cached or skipped run prints nothing) and replay pass one, and the command writes each line to stderr after oneLine and inert. Failing runs reach the report as failing, built by failingRuns with withPrivateRedaction(withoutLocalIds), which reads nothing.
