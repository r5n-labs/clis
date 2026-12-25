# Raise ariadne's startup budget to 75 ms

## Problem

The builder holds `ari --version` to `MAX_STARTUP_MS` from `packages/ariadne/build.ts`, 60 ms, scaled up by the host's own Bun start (`startupTimeBudgetMs`, at most twice). On CI's macOS runners Bun alone starts in 7.6 to 9.7 ms, so the budget stays at 60 ms, and ariadne's best run was 49.5, 52.4 and 55.5 ms in the Build jobs of runs 51477340173, 51485095886 and 51523459262, and 41.2 to 54.3 ms in their Integration Tests jobs. A round above 60 ms fails the job, so it fails at random. The other CLIs sit well inside their budgets on the same runners (atlas 33.7 of 60, hydra 35.9 of 80, sisyphus 33.1 of 100). The previous task, measure-cli-startup-only-after-every-package-has, removed the contention of the parallel build from the timing; this task gives ariadne the headroom that its own cost needs.

## Context

Profiling of develop (`1d9acd9e`) on this machine with `hyperfine -N`, 100 to 150 runs each on a quiet moment, with the instruction counter as the load-independent figure:

| Program | Wall median | Wall min | CPU median | Instructions |
|---|---|---|---|---|
| Bun alone (`tools/builder/startup-reference.js`) | 12.1 ms | 11.0 ms | 10.2 ms | 81.7 M |
| ariadne before #210 (`b54afac5^`) | 39.2 ms | 33.9 ms | 38.4 ms | 322.2 M |
| ariadne on develop | 34.2 ms | 32.3 ms | 33.5 ms | 334.4 M |
| an empty cli-core CLI | 16.8 ms | 16.3 ms | 15.6 ms | 162.5 M |
| develop's bundle, only its imports of Node built-ins | 14.3 ms | 14.0 ms | 13.1 ms | 141.3 M |
| the same plus every module body parsed but never run | 23.9 ms | 23.5 ms | 22.6 ms | 260.6 M |
| every command loaded lazily inside one file | 32.0 ms | 30.2 ms | 30.9 ms | 322.4 M |
| the same lazy imports split into chunk files | 19.3 ms | 17.7 ms | 18.4 ms | 165.7 M |

- The cost is the size of the 867 KB single-file bundle: of the 253 M instructions above Bun, 24 % loads Node built-ins, 47 % parses code that `--version` never runs and 29 % instantiates it. Module top-level code runs in 4 to 8 ms in all, and nothing reads a file, spawns a process or touches the network on `--version`. #210 added under 4 %.
- Lazy imports inside one file save about 6 % of wall time, because Bun still parses every module and hoists every function and built-in import into the one module; only chunk files would halve the start, and the owner ruled them out: "No chunk files: ari stays one executable file", with ari moving to Blood later, which removes the cost for real.
- cli-core accounts for about 80 M instructions (stubbing `@clack/prompts` saved 11 M of ariadne's 334 M, the global `crypto` 3 M), so no cheaper fix reaches the headroom ariadne needs.
- `tools/AGENTS.md` explains the host scaling with ariadne's budget as its example (96 ms on a 16 ms host, at most 120 ms), and `tools/builder/index.test.ts` uses a constant named after ariadne's budget for the same arithmetic.
- Knowledge consulted: no-source-or-test-file-may (the 1000-line limit); to-pin-which-commands-ari-verify (structural tests, never a wall-clock budget in a test).

## Options

- **A. 75 ms (chosen, the owner's figure).** 35 % over the worst unscaled CI reading (55.5 ms, taken while other packages still built) and 1.8 times the quiet Integration Tests reading (41.2 ms). It stays below hydra's 80 ms; a regression fails once ariadne grows by more than about 35 % on a contended runner or about 80 % on a quiet one. The scaled cap becomes 150 ms.
- **B. 80 ms, hydra's budget.** A little more headroom than any recorded reading needs, and a looser guard against regressions, which the owner did not ask for.
- **C. Keep 60 ms and rely on the deferred timing alone.** The quiet Integration Tests readings already reach 54.3 ms, within 10 % of the budget, so ordinary growth of ari or a slower runner would fail it again before the move to Blood.

## Decision

Option A: 75 ms is what the owner asked for, and the numbers show that it covers every recorded CI reading with margin while a large regression still fails. Only ariadne's time budget changes; its size and memory budgets, the other packages' budgets, the host scaling and its cap stay as they are. The guide's worked examples move to the new figure, and a test ties them to `startupTimeBudgetMs` so they cannot drift again.

## Acceptance criteria

- AC-1: `packages/ariadne/build.ts` passes `maxStartupMs` 75, with 880 KB and 48 MB unchanged and the other packages' budgets unchanged; `tools/builder/package-budgets.test.ts` reads every `build.ts` and pins them.
- AC-2: the tools guide's examples read 120 ms on a 16 ms host and at most 150 ms, computed in the test with `startupTimeBudgetMs` from the constant in `packages/ariadne/build.ts`; the builder suite's ariadne examples use 75 ms.
- AC-3: the builder suite and the locked deferred-timing suite pass, so the scaling, the cap, the probe and the queue are unchanged.

## Scope

- `packages/ariadne/build.ts`: `MAX_STARTUP_MS` 60 to 75.
- `tools/builder/package-budgets.test.ts` (new): reads the budget constants of the five `build.ts` files and checks the guide's ariadne examples.
- `tools/builder/index.test.ts`: the ariadne example constants (75, 120 on a 16 ms host, 150 capped).
- `tools/AGENTS.md`: the worked examples of the host scaling.
- Left alone: `tools/builder/index.ts`, every other package and the CI workflows.

## Risks and open questions

- A wider budget lets a regression of up to about 80 % of ariadne's quiet start pass; the build log still prints every reading, so a reviewer sees growth before it fails, and the move to Blood is the real fix.
- If CI's runners slow down as a whole, the host scaling still widens the budget, now to at most 150 ms.
- None open.
