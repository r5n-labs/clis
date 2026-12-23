# Describe the scaled startup budget in the tools README

## Problem
The second paragraph of `tools/README.md` says that, with `maxStartupMs` or `maxRssMb`, the builder "runs the built CLI with `--version` five times and fails when the best run exceeds either budget", then measures again up to four times while startup is over budget. Since `judge-cli-startup-against-the-host-s-own`, the probe runs the CLI 7 times per round, times Bun starting alone before each run, and the time budget grows on a host where Bun alone starts slower than the 10 ms reference. A reader of the README would expect the old behaviour and an unscaled budget.

## Context
- `tools/AGENTS.md`'s builder entry holds the full description, the reasoning (minimum over median, reference scaling) and the CI figures; the README is the short public summary, so it should state the behaviour and point to the guide rather than repeat the figures.
- `tools/builder/index.ts` (`STARTUP_SAMPLES = 7`, `STARTUP_ROUNDS = 5`, `REFERENCE_BUN_STARTUP_MS = 10`, `startupTimeBudgetMs`) is the source of truth and stays locked here.
- `tools/scripts/repository-guide.test.ts` reads the guides; it must keep passing. No test or done task's check reads `tools/README.md`.

## Options
1. Rewrite only the startup sentences of the second paragraph to describe 7 runs per round, the reference run of Bun alone, the fastest run, the scaled budget that never shrinks and the extra rounds, with a link to `AGENTS.md` for the figures. Small and keeps the README a summary.
2. Copy the `tools/AGENTS.md` explanation with its CI figures into the README. Two places would then carry figures that change with the runner, and they would drift.
3. Drop the startup detail from the README altogether. A package author reading the README would not learn that the budget depends on the host.

## Decision
Option 1. The paragraph keeps its first sentence and its description of the shebang and the size budget, and its startup sentences become: with `maxStartupMs` or `maxRssMb`, it runs the built CLI with `--version` 7 times per round, timing Bun alone before each run, and fails when the fastest run exceeds either budget; the time budget is lengthened in proportion on a host where Bun alone starts slower than on the reference runner and never shortened; while the fastest run is over budget it pauses and measures again, up to four more rounds; `AGENTS.md` gives the figures and the reasons. Nothing else in the file changes.

## Acceptance criteria
- AC-1: The README no longer says "five times"; it describes 7 runs per round, the run of Bun alone before each, the fastest run, the budget that grows on a slower host and never shrinks, and points to `AGENTS.md`.
- AC-2: The trust model, publication and other sections are unchanged, and the repository guide tests pass.

## Scope
Only the second paragraph of `tools/README.md`. The builder, the probe and `tools/AGENTS.md` are locked.

## Risks and open questions
None.
