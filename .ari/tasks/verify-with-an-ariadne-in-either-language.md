---
title: "Verify with an ariadne in either language"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne", "ci"]
scope:
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/scripts/workflows.test.ts
  - tools/scripts/ariadne-verify.test.ts
  - tools/scripts/workflow-steps.ts
lock:
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
  - tools/github/**
  - packages/**
depends: []
criteria:
  - id: "AC-1"
    text: "While the base commit has packages/ariadne/src/cli.ts, the job Ariadne Verify installs and runs that TypeScript Ariadne as before, also when the base has the Blood source beside it"
    checks: [workflow]
  - id: "AC-2"
    text: "When the base commit has only ariadne/package.blood, the job builds that source with the base's own installer and toolchain pin, in a home and a cache of its own and before anything of the head runs, and verifies with the program it built"
    checks: [workflow]
  - id: "AC-3"
    text: "The job fails, and is never skipped or passed, when the base commit has no Ariadne, when the build fails, and when the verification does not know which program to start"
    checks: [workflow]
  - id: "AC-4"
    text: "The guide of the workflows describes both cases"
    checks: [guide]
checks:
  workflow:
    run: bun test tools/scripts/workflows.test.ts tools/scripts/ariadne-verify.test.ts tools/scripts/blood-install.test.ts --timeout 60000
    expect: pass
    timeout: 600
  guide:
    run: bun test tools/scripts/repository-guide.test.ts tools/scripts/blood-docs.test.ts --timeout 60000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
`Ariadne Verify` judges a pull request with the Ariadne of its base commit. The pull request that removes `packages/ariadne` still has a TypeScript base; the next one has only the Blood source and no built binary. So the job has to know both before the switch, and it is a required check, so it may never pass because it found nothing to run.

The tests of this job move from `workflows.test.ts`, which had 951 of at most 1000 lines, to `ariadne-verify.test.ts`, and what both files need to `workflow-steps.ts`. No test is dropped: the same tests passed against the old job after the move.
