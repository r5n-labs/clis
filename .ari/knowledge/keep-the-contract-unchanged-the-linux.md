---
kind: "decision"
scope: [".github/workflows/release.yml", ".github/workflows/ci.yml", ".github/AGENTS.md", "tools/github/blood/action.yml", "tools/AGENTS.md", "tools/scripts/release-units.ts", "tools/scripts/release-units.test.ts", "tools/scripts/release-workflow-units.test.ts", "tools/scripts/npm-bootstrap-placeholder.ts", "tools/scripts/npm-bootstrap-placeholder.test.ts", "tools/scripts/workflows.test.ts", "tools/scripts/repository-guide.test.ts", "packages/sisyphus/README.md", "packages/sisyphus/AGENTS.md", "packages/sisyphus/docs/configuration.md", "packages/sisyphus/docs/github-actions.md", ".ari/designs/build-release-unit-binaries-in-the-release-workflow.md"]
sources: ["build-release-unit-binaries-in-the-release-workflow"]
status: "archived"
supersedes: []
supersededBy: "the-linux-build-failure-of-ariadne"
created: "2026-12-23"
---
Keep the contract unchanged. The Linux build failure is the RSS over-measurement that PR #210 fixes, together with a Linux memory budget; PR #214 raises the sisyphus size budget. Wait for both to land on develop, merge develop, then continue the stages.
