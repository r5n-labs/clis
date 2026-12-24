# Raise the sisyphus bundle budget for release units

## Problem

The release-unit work in PR #213 (branch `feat/sisyphus-release-units`) builds a sisyphus bundle of 319.07 KB. `packages/sisyphus/build.ts` caps the bundle at 315 KB, so `bun --filter @r5n/sisyphus build` and CI's Build job fail on that branch even though the growth is expected and reviewed. The budget has to move before that pull request can go green.

## Context

- `packages/sisyphus/build.ts` passes `MAX_CLI_SIZE_KB`, `MAX_STARTUP_MS` and `MAX_RSS_MB` to `bunPackageBuilder`, which fails the build when the bundle, its startup time or its resident memory exceeds them.
- #205 raised sisyphus from 300 KB to 315 KB (and ariadne from 800 KB to 820 KB) for the same reason: a reviewed change outgrew the budget. It changed only the constants in each `build.ts`, with a commit body that names the sizes. This change follows that style.
- No other file pins 315 as the live budget: the only other mention is the #205 entry in `packages/sisyphus/CHANGELOG.md`, which is history and stays.
- No done task's checks or invariants pin the value, so frozen gates are unaffected.
- No committed knowledge entry covers bundle size budgets (`ari memory --search "size budget"` finds none relevant).

## Options

1. Raise `MAX_CLI_SIZE_KB` to 335 KB in this separate pull request. Costs one small change; leaves about 16 KB of headroom above #213's 319 KB, so growth stays visible without failing the next small change.
2. Raise it only to 320 KB. Fits #213 with under 1 KB to spare, so the next sisyphus change would need yet another budget pull request.
3. Raise the budget inside #213 itself. Mixes a build policy change into a feature pull request and would leave its scope wider than its task.
4. Shrink the bundle instead. No obvious dead weight to cut; it would delay #213 for a saving that is small compared with the feature.

## Decision

Option 1. A separate, focused pull request keeps #213 about release units and records the budget change on its own, as #205 did. 335 KB fits #213 with headroom while still catching unexpected growth. The startup (100 ms) and RSS (52 MB) budgets stay unchanged.

## Acceptance criteria

- AC-1: `packages/sisyphus/build.ts` sets `MAX_CLI_SIZE_KB` to 335 and keeps `MAX_STARTUP_MS` at 100 and `MAX_RSS_MB` at 52.
- AC-2: The sisyphus release build passes its size, startup and RSS budgets.

## Scope

Only `packages/sisyphus/build.ts`. Other packages' budgets, the builder in `tools/builder`, the CHANGELOG history and CI workflows are left alone.

## Risks and open questions

- The startup and RSS measurements are noisy on a loaded machine or a Linux runner; a failure there is unrelated to this change and is rerun once. PR #210 fixes the Linux RSS measurement.
- A looser size budget lets up to 16 KB of growth through without a dedicated review; each pull request still prints the bundle size, so growth stays visible.
