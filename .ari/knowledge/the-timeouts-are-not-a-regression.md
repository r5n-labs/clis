---
kind: "decision"
scope: ["packages/ariadne/src/commands/approve-confirm.ts", "packages/ariadne/src/commands/approve.ts", "packages/ariadne/tests/cli/approve*.test.ts", "packages/ariadne/tests/helpers/**", "packages/ariadne/README.md", "packages/ariadne/docs/reference.md", "packages/ariadne/docs/design.md", "packages/ariadne/AGENTS.md", "SECURITY.md", "AGENTS.md", ".ari/designs/confirm-person-decisions-with-y-n-instead-of.md"]
sources: ["confirm-person-decisions-with-y-n-instead-of"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-24"
---
The timeouts are not a regression: #228 on develop lets --timeout win over the 30 s default. Keep the contract, run the suite again on develop and close the task.
