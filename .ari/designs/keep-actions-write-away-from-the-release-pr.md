# Keep actions write away from the release PR install and pin the CI concurrency group

## Problem

The release PR dispatch added `actions: write` to `release-pr.yml` at workflow level, so the whole `release-pr` job holds it. That job runs `tools/github/setup` (`bun install`, which runs dependency lifecycle scripts) and `bun sis roll --pr`, and its checkout keeps the workflow token in `.git/config` because `roll --pr` pushes with it. A compromised transitive dependency's postinstall could read that token and, besides the `contents: write` it already had, cancel or delete workflow runs, dispatch workflows on any branch and change Actions caches. Only the final `gh workflow run` needs the scope.

`ci.yml`'s concurrency group is `ci-<pull request number or ref>`. Now that `ci.yml` accepts `workflow_dispatch`, a dispatched run on `develop` or `main` joins the push runs' group with `cancel-in-progress: true` and cancels a running push run of a just-merged commit. No test pins the group, although `.github/AGENTS.md` relies on it to say that a newer dispatch on `sisyphus/release` cancels the superseded one.

A `Release PR` run that a newer push cancels, or that fails, after `roll --pr` force-pushed `sisyphus/release` but before the dispatch leaves the release PR's head commit with no checks, and nothing in the guide names that cause.

## Context

- the-sisyphus-release-pr-is-opened: the release PR gets its checks only through the dispatch; this task keeps the dispatch and only moves it.
- workflow-step-scripts-in-github-workflows: the dispatch step's `run` text stays free of expressions so the test runs it with a stand-in `gh`.
- `release-pr.yml` has workflow-level `concurrency` with `cancel-in-progress`, which covers every job of a run, so a dispatch job in the same run is cancelled with it.
- Job-level `permissions` replace the workflow-level ones for that job; `needs.<job>.outputs` carries a step output to a later job.
- `gh workflow run` needs only the repository name and the token; it needs no checkout.
- `tools/scripts/workflows.test.ts` is close to the 1000-line limit, so the new assertions replace a test that duplicated the concurrency and roll command pins.

## Options

1. Move the dispatch into a `dispatch-ci` job that `needs: release-pr`, reads the status from the job's output, holds `actions: write` and `contents: read` and runs one step with no checkout or install; `release-pr` keeps `contents: write` and `pull-requests: write`; the workflow default drops to `contents: read`. Costs a second runner start on each release PR update.
2. Keep one job and add `persist-credentials: false`, passing the token to `roll --pr` some other way. Costs a change to how sisyphus pushes, and the install step would still run with a job token that holds `actions: write` in its environment.
3. Leave the permission as it is and document it. Costs a least-privilege regression for no gain.

For the concurrency group: key it by event as well (`ci-<event>-<number or ref>`), so a dispatched run on a branch never shares the push runs' group, or keep the group and only pin it with a test. Keeping it leaves a manual dispatch on `develop` able to cancel post-merge CI.

## Decision

Option 1, and key the CI group by event. `dispatch-ci` runs on `ubuntu-latest`, since it only calls `gh`. The group becomes `ci-${{ github.event_name }}-${{ github.event.pull_request.number || github.ref }}`: pull requests still share a group per number, pushes per ref, and a dispatched run on `sisyphus/release` lands in `ci-workflow_dispatch-refs/heads/sisyphus/release`, so a newer dispatch still cancels the superseded one and no dispatch cancels a push run. A test pins the whole concurrency block. The guide names the job split, the new group and the recovery for a release PR head left without checks.

## Acceptance criteria

- AC-1: `release-pr.yml` grants only `contents: read` at workflow level; `release-pr` holds `contents: write` and `pull-requests: write` and exposes the roll's status as its `status` output; `dispatch-ci` needs `release-pr`, runs only on `created` or `updated`, holds `actions: write` and `contents: read` only, has no checkout or setup step and runs `gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref "$RELEASE_BRANCH"` with the workflow token; tests pin all of it and run the step with a stand-in `gh`.
- AC-2: `ci.yml`'s concurrency group is `ci-<event>-<number or ref>` with `cancel-in-progress: true`, and a test pins the whole block.
- AC-3: `.github/AGENTS.md` says that only `dispatch-ci` holds `actions: write` and runs no checkout or install, gives the dispatched run's group and that a dispatch never cancels a push run, and names the recovery for a release PR head left without checks; `repository-guide.test.ts` pins these statements.

## Scope

`.github/workflows/release-pr.yml`, `.github/workflows/ci.yml`, `.github/AGENTS.md`, `tools/scripts/workflows.test.ts` and `tools/scripts/repository-guide.test.ts`. The required checks, `release.yml`, sisyphus and the verifier are left alone.

## Risks and open questions

- If `gh workflow run` ever needed to read the workflow file through the contents API, `contents: read` covers it.
- Push runs in flight when this merges keep the old group name; only the next push uses the new one, which is harmless.
- Whether the dispatched checks satisfy the ruleset is still confirmed only on the next real release PR.
