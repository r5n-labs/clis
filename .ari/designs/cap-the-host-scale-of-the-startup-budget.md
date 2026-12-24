# Cap the host scale of the startup budget and pin its wiring

## Problem
#220 makes the builder judge a CLI's fastest `--version` run against `maxStartupMs * max(1, referenceMs / REFERENCE_BUN_STARTUP_MS)`. Review found four defects in it:

- The scale has no upper limit. It multiplies the whole budget, so contention noise in the reference and a Bun release that starts slower are absorbed in full. On a dev Mac where Bun alone takes 27.5 to 31.5 ms, ariadne's 60 ms budget becomes 165 to 189 ms, and #220's own figures show that the factor overshoots the real slowdown: the ariadne-to-Bun ratio fell from about 5.4 to 4.3 between the fast and the slow job, yet the budget rose by the full 1.97 times. A regression from 46 ms to 120 ms would pass on every slow job and fail only on the fast ones, which is the "fails at random, a rerun passes" pattern again, now hiding a real regression.
- No test covers the wiring into `bunPackageBuilder`. Every builder-level test passes or fails the same way with or without scaling, so replacing the scaled budget with `maxStartupMs` in `enforceStartupBudgets` or `overTimeBudget` keeps every test green.
- A failing reference run throws inside the probe, so the build reports "the startup probe exited with 1" and a stack trace, not the reference's own exit code and stderr, and no test covers it.
- The reference is `startup-reference.ts`, so its timing includes a transpile and a tsconfig lookup that a bundled `.js` CLI does not pay (19.1 to 20.3 ms against 17.5 to 17.8 ms for the same program as `.js` on one host).

## Context
- `tools/builder/index.ts` owns `startupTimeBudgetMs`, `bestOf`, `overTimeBudget`, `measureStartup` and `enforceStartupBudgets`; `tools/builder/startup-probe.ts` runs the reference and the CLI in a fresh process and prints a `ProbeReport`, which the builder validates with banditypes.
- The probe and the programs it starts inherit the builder's working directory, and Bun reads `bunfig.toml` from it, so a `preload` there runs before the reference and before the CLI. The test file already uses a caller bunfig preload for the shebang test.
- #220's CI figures: macOS fast jobs measure Bun alone at 7.5 to 11.2 ms and ariadne at 46.0 to 52.0 ms; the slow `Build` job measured Bun alone at 19.7 ms and ariadne at 85.1 ms; the flaky failures that started this work measured ariadne at 64.0 and 75.8 ms. Linux runners measure Bun alone at 4 to 6 ms.
- The budgets in each package's `build.ts` stay as they are.
- No committed knowledge entry covers the startup budget; `ari memory --search "startup budget"` returns only an unrelated verify-probe pattern.

## Options
1. Cap the multiplicative scale at a named `MAX_HOST_SCALE`. The budget stays proportional to the host's speed, which matches how a slow runner slows every CLI by about the same factor, and is bounded: no host gets more than `MAX_HOST_SCALE` times the package's budget. Cost: on a host slower than the cap the build can still fail, which is the intended signal.
2. Scale only the reference part: `maxStartupMs + max(0, referenceMs - REFERENCE_BUN_STARTUP_MS)`. This does not multiply noise, but the slowdown is multiplicative: in the slow `Build` job ariadne grew by 39 ms while Bun alone grew by 11 ms, so the additive budget (69.7 ms) would have failed the 85.1 ms run that motivated #220.
3. Both: cap and add. More moving parts for no case that option 1 does not already cover.

For the wiring test:
- A. Delay every Bun start with a working-directory bunfig preload, so the reference is always above the cap's threshold and the applied budget is exactly `MAX_HOST_SCALE * maxStartupMs`, and a CLI that is always above `maxStartupMs` (the delay alone is that long) passes only through the scaled budget. Deterministic in the failing direction, and it uses no test-only seam in production code.
- B. Export a seam to inject the reference time. Rejected: a test-only production seam.

## Decision
Option 1 with `MAX_HOST_SCALE = 2`: `startupTimeBudgetMs = maxStartupMs * min(MAX_HOST_SCALE, max(1, referenceMs / REFERENCE_BUN_STARTUP_MS))`, with `REFERENCE_BUN_STARTUP_MS` still 10 ms. Ariadne then gets at most 120 ms, which covers the 85.1 ms slow job and the 64.0 and 75.8 ms flaky runs with margin, while a regression to 120 ms or more fails on every host, and the "fails a CLI that starts slowly on every run" test's 200 ms CLI is judged against at most 80 ms, so it no longer depends on how loaded the host is.

The wiring test uses approach A: `delay.js` in the fixture runs `Bun.sleepSync(100)`, `bunfig.toml` preloads it, the CLI counts its runs, and `maxStartupMs` is 100. The reference then takes over 100 ms, so the scale is capped at 2 and the budget is 200 ms. The test asserts the build passes, that exactly 7 runs happened (so `overTimeBudget` uses the scaled budget; with the unscaled one it would measure all 5 rounds), and that the log line names `budget 200.0 ms` (spying on `console.info`).

The probe reports a failing reference run as `{ failure: { command, exitCode, stderr } }`, the same shape as a failing CLI run, which gains `command` too (`bun <main> --version`, `bun <reference>`). The builder's message becomes `Startup check failed: <command> exited with <exitCode>\n<stderr>`, so the existing `--version exited with 3\nbroken start` assertion still holds. A regression test preloads a script that exits 3 with `broken reference` only when `Bun.main` is the reference, and asserts `startup-reference.js exited with 3\nbroken reference`.

`startup-reference.ts` becomes `startup-reference.js`, the same one-line program. The 10 ms constant stays: with `.js` the reference reads slightly lower, so fast jobs still scale by 1 and slow jobs scale a little less, which errs towards the stricter budget.

## Acceptance criteria
- AC-1: `startupTimeBudgetMs` clamps the scale to between 1 and `MAX_HOST_SCALE` (2) with `REFERENCE_BUN_STARTUP_MS` 10; literal tests give 60 ms at 10 and 6 ms, 96 ms at 16 ms, and 120 ms at 30 and 300 ms; no `build.ts` budget changes.
- AC-2: With a working-directory bunfig preload that delays every Bun start by 100 ms and a 100 ms budget, a CLI build passes after exactly 7 runs and logs `budget 200.0 ms`.
- AC-3: A failing reference run fails the build with the reference's own exit code and stderr, named as the reference command, and a regression test pins it.
- AC-4: The reference is `tools/builder/startup-reference.js`, and the `.ts` reference is gone.
- AC-5: `tools/AGENTS.md` describes the cap, its value, why it exists and the plain JavaScript reference; `tools/README.md` says the budget is lengthened at most twice; the earlier guide and README checks and the repository guide tests pass.

## Scope
`tools/builder/index.ts`, `tools/builder/startup-probe.ts`, `tools/builder/startup-reference.ts` (renamed to `.js`), `tools/builder/index.test.ts`, `tools/AGENTS.md` and `tools/README.md`. The packages' `build.ts` budgets, RSS measurement and the Linux RSS allowance are untouched.

## Risks and open questions
- The wiring test's pass depends on a 100 ms-delayed CLI's fastest run over up to 35 runs staying under 200 ms, so Bun's own startup must stay under about 100 ms in at least one run; CI measures 4 to 30 ms. If a round runs over, the builder measures again, but the exact-run-count assertion would then fail; on a host that loaded, the other startup tests would fail too.
- A host whose Bun alone is more than twice the reference will fail a package that is close to its budget; that is the intended bound, and the log names the reference figure so the cause is visible.
