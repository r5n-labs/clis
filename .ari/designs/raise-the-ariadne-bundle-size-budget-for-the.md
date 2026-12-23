# Raise the ariadne bundle size budget for the user-scope install

## Problem

`bun run build` fails for `@r5n/ariadne` on this branch: "exceeds size budget: 857.56KB > 820KB (over by 37.56KB)". Develop's #205 set the budget to 820 KB for develop's own bundle, and this branch adds the user-scope install and uninstall, the update check and `ari update`, the setup check and their hooks, which together add about 38 KB. Without a higher budget the branch cannot build or pass CI.

## Context

- `packages/ariadne/build.ts` passes `MAX_SIZE_KB`, `MAX_STARTUP_MS` (60) and `MAX_RSS_MB` (48) to `tools/builder` `bunPackageBuilder`, which fails the build when the bundle, the `--version` startup time or the peak memory exceeds its budget.
- #205 raised the budgets of ariadne and sisyphus in the same way: the smallest round value that fits plus headroom.
- Knowledge consulted:
  - a-commit-outside-a-task-s: the change lands as its own task on this branch, so the review diff shows only this file.

## Options

1. **Raise the size budget to 880 KB.** The smallest value in steps of ten that fits 857.56 KB with about 20 KB of headroom (22.44 KB). Costs nothing at run time; the budget still catches the next large growth.
2. **Shrink the bundle below 820 KB.** It would mean cutting or lazily loading parts of the user-scope feature, which the owner asked for; 38 KB of source is the feature itself, not waste.
3. **Raise it to a larger round value (900 KB or more).** More headroom, but the budget would stop catching growth that deserves a look.

## Decision

Option 1: `const MAX_SIZE_KB = 880;` in `packages/ariadne/build.ts`, nothing else. The startup and memory budgets stay at 60 ms and 48 MB, which the build also checks, so the larger bundle must still start within them.

## Acceptance criteria

- AC-1: `MAX_SIZE_KB` is 880 and `bun --filter @r5n/ariadne build`, which enforces it, succeeds.
- AC-2: `MAX_STARTUP_MS` stays 60 and `MAX_RSS_MB` stays 48.

## Scope

- Changed: `packages/ariadne/build.ts` (one constant).
- Left alone: the builder in `tools/`, the other packages' budgets and all source.

## Risks and open questions

- The startup budget of 60 ms is close on a loaded machine; the build measures the best of several runs, which absorbs noise, and the budget is not changed here.
