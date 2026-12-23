# Give the builder a Linux startup memory budget

## Problem
CI's `Ariadne Verify` job runs on Linux x64 and re-runs the `build` check of `raise-the-ariadne-bundle-size-budget-for-the`, which is `bun --filter @r5n/ariadne build`. Since the builder measures startup memory in a fresh probe process, the figure there is the CLI's own: 51.8 MB peak RSS against ariadne's 48 MB `MAX_RSS_MB`, so the build and the job fail. The same bundle uses 31 to 34 MB on macOS, and on Linux arm64 the released ariadne 0.13.0 measures the same as this branch, so the gap is how Linux counts memory, not growth in the CLI. Linux's `ru_maxrss` counts the resident pages of the shared libraries and page cache that the process maps, which macOS reports differently.

## Context
- `tools/builder/index.ts` takes `maxRssMb` from each package's `build.ts` and compares the best peak RSS from `startup-probe.ts` with it; the failure reads `peak RSS <n> MB > <budget> MB`.
- `packages/*/build.ts` set `MAX_RSS_MB` to 48 (ariadne, atlas), 50 (hydra), 52 (sisyphus) and 64 (argus). The done task `raise-the-ariadne-bundle-size-budget-for-the` pins `const MAX_RSS_MB = 48;` in `packages/ariadne/build.ts` with its `budgets` check, and `measure-cli-startup-memory-from-a-fresh-probe` re-runs `bun test tools/builder` and greps `probe` in `tools/AGENTS.md`. Both checks must keep passing.
- `Linux Tests` runs the whole test suite on `ubuntu-latest`, including `tools/builder/index.test.ts`, whose test with a 1 MB budget expects the build to fail.
- `tools/scripts/repository-guide.test.ts` reads `tools/AGENTS.md`.

## Options
1. A flat Linux budget of 60 MB that replaces any smaller package budget. It matches ariadne's need, but on Linux a 1 MB budget could then never fail, so the builder test of an impossible budget fails in `Linux Tests`, and a per-package distinction below 60 MB disappears there.
2. A fixed Linux allowance added to each package's budget: 12 MB, so 48 MB becomes 60 MB. The overhead is a property of the platform and the runtime, not of the package, so adding it keeps each package's relative budget, keeps an impossible budget failing on Linux, and leaves argus's 64 MB at 76 MB rather than lowering it. The failure message names the budget applied, so the builder test of an impossible budget compares against the applied figure.
3. A separate Linux constant in each package's `build.ts`. It needs changes outside this task's scope and alongside a pinned contract, and every package would repeat the same reason.
4. Subtracting a Linux baseline from the measured RSS. It hides the real figure from the person reading the build log.

## Decision
Option 2. `tools/builder/index.ts` gets `LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB = 12` and an exported `startupRssBudgetMb(maxRssMb, platform)` that returns the package budget plus the allowance on `linux`, the package budget on every other platform and `undefined` without a budget. The builder applies it with `process.platform`, and the failure message names the applied budget. 12 MB brings ariadne to exactly the 60 MB asked for, with 8 MB of headroom over the 51.8 MB measured on Linux x64.

## Acceptance criteria
- AC-1: On Linux the builder holds peak RSS to `MAX_RSS_MB` plus the named 12 MB allowance, so ariadne's 48 MB becomes 60 MB there and stays 48 MB on darwin; a regression test shows both, and the failure message names the applied budget.
- AC-2: The startup time budget, the rounds, the probe process and the failing `--version` handling are unchanged; the builder tests pass on macOS and Linux; no `build.ts` changes.
- AC-3: `tools/AGENTS.md` describes the Linux allowance, its size and its reason, and the repository guide tests pass.

## Scope
`tools/builder/index.ts`, `tools/builder/index.test.ts` and `tools/AGENTS.md`. The packages' `build.ts` files, the probe script and the workflows stay as they are.

## Risks and open questions
- The 12 MB allowance applies to every package on Linux. Only ariadne's Linux figure is known; the others are not built on Linux in CI today, so their extra headroom there is not measured.
- The existing builder test of an impossible memory budget changes its expected message from the literal `1 MB` to the budget that `startupRssBudgetMb` reports for the current platform (13 MB on Linux), because the message now names the applied budget.
