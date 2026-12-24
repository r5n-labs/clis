---
kind: "decision"
scope: ["packages/ariadne/src/**", "packages/ariadne/build.ts", "packages/ariadne/package.json", "packages/ariadne/tests/cli/startup-modules.test.ts", "packages/ariadne/tests/cli/help.test.ts", "packages/ariadne/tests/cli/suggestions.test.ts", "tools/builder/index.ts", "tools/builder/index.test.ts", "tools/AGENTS.md", "AGENTS.md", "README.md", "packages/ariadne/AGENTS.md", "packages/ariadne/docs/design.md"]
sources: ["start-ari-without-loading-every-command-s-code"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-24"
---
No chunk files: ari stays one executable file. Cancel this task. Instead, as two new tasks: (1) the builder measures startup only after every package has built, so other builds do not share the runner; (2) raise the ariadne startup budget in packages/ariadne/build.ts to 75 ms, with the profiling numbers in the design. ari moves to Blood last, which fixes startup for real.
