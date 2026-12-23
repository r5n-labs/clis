---
kind: "pattern"
scope: []
sources: ["carry-an-unpublishable-release-into-the-next-release"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Workflow step scripts in .github/workflows are tested by running the step's own run text under bash with a bun stand-in passed through the subprocess env (runWithReportingBun in tools/scripts/workflows.test.ts); keep such scripts free of ${{ }} expressions and read values from env or jq so the test can run them.
