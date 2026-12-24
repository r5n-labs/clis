# Place the test-timeout guide entry where develop does not edit

## Problem

The pull request adds a `scripts/test-timeout.test.ts` entry to the Structure list of `tools/AGENTS.md`, between the entries for `scripts/release-units.ts` and `scripts/npm-bootstrap-placeholder.ts`. Develop rewrote both neighbours in dee2f544 (#226), so git reports a conflict and GitHub cannot squash the pull request.

## Context

- The two sides do not disagree: each changed its own lines, and only their adjacency makes the conflict.
- Merging develop into the branch and keeping both sides was tried first (local commit 607ccb08). The guide, timeout, release and workflow tests passed on that tree, and `ari verify --base origin/develop` passed. The pre-push hook refused the merge commit: plain `ari verify` judges `recover-an-interrupted-placeholder-and-keep-release-binaries`, a task that #226 finished, and reports `release-units.ts` outside its scope. That file belongs to `build-release-unit-binaries-in-the-release-workflow`, which the same squash finished but an earlier one started, and local mode counts only companions that the squash itself started.
- Develop's rules do not require an up-to-date branch, and CI tests the head commit of a pull request.
- `repository-guide.test.ts` finds the entry by its prefix, so its place in the list does not matter to the test.
- Knowledge consulted: none applies to the order of a list in a guide.

## Options

- **A. Move the entry to the other repository-check scripts (chosen)**, straight after `scripts/check-file-size.ts`. One moved line, and the hook judges only this branch's own work. CI does not test the combined tree before the squash; develop's own CI run does so after it.
- **B. Merge develop and skip the hook.** The combined tree would be tested, but skipping hooks is not allowed.
- **C. Wait for a fix of ari's local mode.** The merge would then pass, but the fix has to be written, released and installed first, and this pull request unblocks other branches.

## Decision

Option A. The list has no fixed order, and the entry fits beside `check-file-size.ts`, which also describes a check of the repository itself. A trial merge of the moved entry with develop's guide has no conflict and differs from develop's version by this one entry. The missing CI run on the combined tree is acceptable, because #226 changes only release scripts, the release workflow and guides, and their tests passed with this branch's preload on the local merge.

## Acceptance criteria

- AC-1: the entry keeps its text and stands straight after `scripts/check-file-size.ts`; the diff of the guide against a4dd7baa is one moved line. The guide test, which is locked, still finds the entry and its statements.

## Scope

- `tools/AGENTS.md`: one moved line.
- Left alone: the wording of every entry, the root guide, the preload and all tests.

## Risks and open questions

- Develop could edit the lines around the new place before the squash. GitHub would then report a conflict again.
- The gap in ari's local mode stays: every open branch that merges develop from dee2f544 on is refused by the hook. That needs its own change in `packages/ariadne`.
- None open.
