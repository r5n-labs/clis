# Judge CLI startup against the host's own Bun startup

## Problem
The macOS `Build` and `Integration Tests` jobs fail at random on ariadne's 60 ms startup budget (`packages/ariadne/build.ts`), and a rerun passes, so pull requests need reruns. The builder already judges the fastest of 5 runs, and when that is over budget it measures up to 5 rounds a second apart, so a slow first run or a short busy spell cannot be the cause. The CI logs of 2026-12-23 show what is:

- Run 51430701486 (`Integration Tests`): ariadne best of 25 runs 64.0 ms, measured after every other package's build had finished; atlas 40.0 ms in the same job.
- Run 51425490094 (`Build`): ariadne best of 25 runs 75.8 ms; atlas 48.3 ms, hydra 60.1 ms, sisyphus 65.7 ms.
- Passing runs: ariadne 39.6 to 58.5 ms, atlas 24.4 to 37.3 ms.

In a slow job every CLI is slower by about the same factor (1.5 to 1.8), and the fastest of 25 runs over five seconds is still slow. The runner itself is slower for the whole job, so no statistic over samples from that host, the minimum, the median or more of them, can recover the figure of a fast host. A budget in absolute milliseconds then fails or passes depending on which machine the job lands on.

## Context
- `tools/builder/index.ts` runs `tools/builder/startup-probe.ts` in a fresh process (#215), which spawns `bun <cli> --version` a given number of times and reports each run's time and peak RSS as JSON. The builder takes the minimum of each over all rounds; `startupRssBudgetMb` adds the 12 MB Linux allowance to `maxRssMb`.
- The packages set `MAX_STARTUP_MS` to 60 (ariadne, atlas), 80 (hydra) and 100 (sisyphus, argus); this task must keep those values.
- Done tasks whose checks must keep passing: `measure-cli-startup-memory-from-a-fresh-probe` (`bun test tools/builder`, `grep -q "probe" tools/AGENTS.md`), `give-the-builder-a-linux-startup-memory-budget` (the builder tests, `const LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB = 12;`, ariadne's `MAX_RSS_MB = 48` and `MAX_STARTUP_MS = 60`, `grep -q "shared libraries and page cache" tools/AGENTS.md`, `tools/scripts/repository-guide.test.ts`) and `raise-the-ariadne-bundle-size-budget-for-the` (the same budget greps). None of them greps the wording of the startup time line or failure message.
- `Linux Tests` runs `tools/builder/index.test.ts` on `ubuntu-latest`; the repository's test timeout is 30 s per test.
- The root guide says performance tests pin structural counters, never wall-clock budgets, so the new tests count the CLI's runs rather than timing them.

## Options
1. **Judge the median of 7 runs.** The median resists one outlier in either direction, but startup noise only ever adds time, so the median includes noise that the minimum excludes and fails more often, not less. It does nothing for a host that is slower for the whole job.
2. **Keep the minimum and take more samples or longer rounds.** Already done (up to 25 runs over five seconds); the failing jobs show the fastest of 25 still over budget, and longer rounds only lengthen every failing build.
3. **Raise the budgets or exempt CI.** Loosens the guard on every host, which the task rules out.
4. **Scale the budget by the host's own Bun startup.** Before each CLI run the probe times a reference program that only starts Bun and prints a version. The builder takes the fastest reference run, and if it is slower than a named reference Bun startup time, the budget grows by the same factor; it never shrinks. A host that is uniformly 1.6 times slower allows ariadne 96 ms, while the CLI's cost relative to Bun itself, which is what a regression in the CLI changes, is held to the same ratio on every host. Cost: one more short process per sample (about 10 to 20 ms each, so about 0.1 s per round), and one named constant that has to describe the reference runner.

## Decision
Option 4, with the minimum of option 1's reasoning: the builder judges the fastest of 7 CLI runs per round (`STARTUP_SAMPLES = 7`), because noise only adds time and the minimum is the run least disturbed by it, and it judges that against `startupTimeBudgetMs(maxStartupMs, referenceMs) = maxStartupMs * max(1, referenceMs / REFERENCE_BUN_STARTUP_MS)`, where `referenceMs` is the fastest reference run over the same rounds.

- `tools/builder/startup-reference.ts` prints `0.0.0`; it is the reference program. The probe spawns it with the same `bun` and the same working directory right before each CLI run, so both see the same host state, and it adds `referenceMs` to each sample. A failing reference run throws, so the probe exits non-zero and the builder reports the probe's exit code and stderr, rather than calling it a failing `--version` run.
- `REFERENCE_BUN_STARTUP_MS` is exported from `tools/builder/index.ts`. It started at 12 ms as an estimate; the pull request's first CI run then measured it: in the fast `Integration Tests` job the macOS runner started Bun alone in 7.5 to 9.6 ms and ariadne in 46.0 ms (4.3 to 5.3 times Bun alone across both jobs), and in the `Build` job, with other packages still building, Bun alone took 19.7 ms and ariadne 85.1 ms. 12 ms would leave a band of moderately slow hosts unscaled where ariadne already exceeds 60 ms, so the constant is 10 ms, the top of the fast job's range: such a job scales by 1, and anything slower scales up. Linux runners measured 4 to 6 ms, so they stay unscaled.
- More rounds still follow while the fastest CLI run is over the scaled budget, so a busy spell is still measured again.
- The log line names the reference and the applied budget (`best of 7; Bun alone 17.5 ms, budget 105.0 ms`), and the failure names the scaled budget, the package's budget and the reference figures (`startup 75.8 ms > 60.0 ms (60 ms where Bun starts in 10 ms; Bun started in 9.0 ms here)`).
- RSS is unchanged: it is still the minimum peak RSS of the CLI runs in the fresh probe, held to `startupRssBudgetMb`.

## Acceptance criteria
- AC-1: The probe times the reference before each of 7 CLI runs per round, and the builder holds the fastest CLI run to `maxStartupMs` scaled by `max(1, fastest reference / REFERENCE_BUN_STARTUP_MS)`; no `build.ts` budget changes; the log and the failure message name the reference and the applied budget.
- AC-2: Tests in `tools/builder/index.test.ts`: a CLI with one slow first run passes after exactly 7 runs; a CLI that sleeps on every run fails after all 35 runs; `startupTimeBudgetMs` keeps 60 ms at the reference, never shortens it for a faster host, gives 96 ms for a host 1.6 times slower (16 ms) and returns `undefined` without a budget.
- AC-3: Peak RSS still comes from the fresh probe with the Linux allowance, a busy round still triggers another round (a CLI slow for its first 7 runs passes after 14), and a failing `--version` run or probe still fails the build with exit code and stderr; the builder tests pass on macOS and Linux.
- AC-4: `tools/AGENTS.md` explains the minimum over the median, the reference Bun startup scaling, its value and the CI evidence for it; the guide greps of the done tasks and the repository guide tests still pass.

## Scope
`tools/builder/index.ts`, `tools/builder/startup-probe.ts`, the new `tools/builder/startup-reference.ts`, `tools/builder/index.test.ts` and the builder entry in `tools/AGENTS.md`. The packages' `build.ts` files, the workflows and the RSS allowance stay as they are.

## Risks and open questions
- Scaling assumes a slow host slows Bun's own startup in the same proportion as the CLI's. The failing jobs support it (atlas, hydra and sisyphus slow by the same factor as ariadne), and the logs will show both figures from now on, so a host where the two diverge is visible.
- A machine under heavy load also starts Bun slower, so it gets a longer budget too. That is the intent, since load slows the CLI the same way, but the builder tests therefore keep their slow fixtures several times over their budgets (a 900 ms run against 150 ms, a 200 ms run against 40 ms), so they fail as intended unless Bun alone takes over 60 ms to start.
- `REFERENCE_BUN_STARTUP_MS` describes CI's macOS runner. If GitHub changes that runner, the constant needs a new figure from the logs; a faster developer machine is unaffected, because the factor never drops below 1.
