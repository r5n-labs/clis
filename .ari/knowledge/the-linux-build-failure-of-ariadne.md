---
kind: "decision"
scope: [".github/workflows/release.yml", ".github/workflows/ci.yml", ".github/AGENTS.md", "tools/github/blood/action.yml", "tools/AGENTS.md", "tools/scripts/release-units.ts", "tools/scripts/release-units.test.ts", "tools/scripts/release-workflow-units.test.ts", "tools/scripts/npm-bootstrap-placeholder.ts", "tools/scripts/npm-bootstrap-placeholder.test.ts", "tools/scripts/workflows.test.ts", "tools/scripts/repository-guide.test.ts", "packages/sisyphus/README.md", "packages/sisyphus/AGENTS.md", "packages/sisyphus/docs/configuration.md", "packages/sisyphus/docs/github-actions.md", ".ari/designs/build-release-unit-binaries-in-the-release-workflow.md"]
sources: ["recover-an-interrupted-placeholder-and-keep-release-binaries"]
status: "active"
supersedes: ["keep-the-contract-unchanged-the-linux"]
supersededBy: null
created: "2026-12-24"
---
The Linux build failure of ariadne in Ariadne Verify was an over-measured RSS: the builder's own peak memory counted for the CLI it spawned. PR #215 fixed it with a fresh probe process and a Linux memory allowance, and PR #214 raised the sisyphus bundle size budget. Both are on develop, so a contract may check bun run build and nothing is left to wait for.
