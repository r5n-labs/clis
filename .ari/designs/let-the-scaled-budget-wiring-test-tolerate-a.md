# Let the scaled-budget wiring test tolerate a busy round

## Problem
The builder test "holds the CLI to the package's budget scaled by the host's own Bun startup, at most twice" failed in #220's macOS `Test` job (run 51456161486). That job runs every test file in parallel worker processes, so the runner is heavily loaded. The test delays every Bun start by 100 ms through a working-directory bunfig preload and gives the package a 100 ms budget, so the capped budget is 200 ms. Bun alone measured at best 122.1 ms, but the fixture CLI's fastest run stayed over 200 ms for three rounds and reached 194.2 ms only in the fourth (best of 28). The build passed, and the assertion of exactly 7 runs failed. The CLI's margin under the capped budget is the delay itself, 100 ms, and the loaded runner used it up. A local run under 32 CPU spinners measured the CLI at 147.5 ms in one round, so the failure needs CI's load, but nothing bounds that load.

## Context
- The test pins the wiring of the scaled budget into `bunPackageBuilder`: the verdict in `enforceStartupBudgets`, the round loop's `overTimeBudget` and the build log. Mutating either to the unscaled budget, or removing the cap, must fail it.
- The CLI always takes at least the delay, so with the package budget equal to the delay it is always over the unscaled budget; the reference also takes at least the delay, which is far above twice `REFERENCE_BUN_STARTUP_MS`, so the scale is always the cap and the budget is exactly twice the delay.
- The repository guide says performance tests pin structural counters, never wall-clock budgets; the run count is a structural counter, but "exactly one round" depends on how loaded the host is.
- No committed knowledge entry covers this; the earlier `ari memory --search "startup budget"` found none.

## Options
1. Raise the delay and the package budget to 250 ms (capped budget 500 ms, margin 250 ms) and assert fewer than 35 runs. The verdict mutation still fails (the CLI is always over 250 ms), the round-loop mutation still measures all 35 runs, and the cap is pinned by the logged `budget 500.0 ms` (uncapped, the reference over 250 ms would scale the budget past 6000 ms). Cost: each round takes about 3.5 s instead of 1.5 s.
2. Keep 100 ms and only relax the run count. The pass itself would still depend on a 100 ms margin, which CI's run came within 6 ms of losing.
3. Delay only the reference and make the CLI sleep on its own. Same margin arithmetic as option 1 with more fixture code.

## Decision
Option 1: `HOST_DELAY_MS = 250`, `DELAYED_HOST_STARTUP_BUDGET_MS = 250`, `DELAYED_HOST_CAPPED_BUDGET = "budget 500.0 ms"`, and `expect(cliRuns()).toBeLessThan(ALL_ROUNDS_RUNS)` instead of `toBe(ROUND_RUNS)`. The log assertion drops the `best of 7` part and keeps the applied budget. The test gets `SLOW_CLI_TEST_TIMEOUT_MS`, as the other test that may measure every round does, because five rounds of 250 ms-delayed runs take about 22 s.

## Acceptance criteria
- AC-1: The wiring test delays every Bun start by 250 ms, uses a 250 ms package budget, and asserts the build passes, the log names `budget 500.0 ms`, and fewer than 35 CLI runs.
- AC-2: Production code, the probe and the reference are unchanged, and the other builder tests keep their assertions.

## Scope
Only `tools/builder/index.test.ts`: the wiring test and its constants. `tools/builder/index.ts`, `startup-probe.ts` and `startup-reference.js` are locked.

## Risks and open questions
- The test still needs one CLI run within 250 ms of the delay over up to 35 runs; CI's worst run measured about 94 ms above it, so the margin is about 2.5 times that.
