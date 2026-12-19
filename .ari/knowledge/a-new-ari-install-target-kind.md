---
kind: "pattern"
scope: []
sources: ["report-and-set-up-decision-signing-in-doctor"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
A new ari install target kind must be handled in services/install/apply.ts (runTarget), self-check.ts (checkName, contains, describe), commands.ts (install and undo commands) and commands/install-render.ts (KIND_DETAILS, targetName, resultLine, planText); new InstallState, InstallAnswers and InstallPlan fields stay optional because the locked planner and apply tests build literals of them.
