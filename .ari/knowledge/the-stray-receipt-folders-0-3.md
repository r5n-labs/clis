---
kind: "decision"
scope: ["packages/ariadne/src/services/integrations/user-paths.ts", "packages/ariadne/src/services/integrations/scope.ts", "packages/ariadne/src/services/hooks/install-receipt.ts", "packages/ariadne/src/services/hooks/projects.ts", "packages/ariadne/tests/services/user-paths.test.ts", "packages/ariadne/tests/hooks/projects-git-free.test.ts", "packages/ariadne/tests/helpers/cli.ts", "test-setup.ts"]
sources: ["resolve-user-homes-in-one-place-lock-receipt"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-22"
---
The stray receipt folders 0-3 at the worktree root are removed; continue and keep test receipts inside the fixture directory
