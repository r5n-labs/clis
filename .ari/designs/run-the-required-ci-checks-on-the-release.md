# Run the required CI checks on the release PR's head commit

## Problem

`release-pr.yml` force-pushes `sisyphus/release` and opens or updates the release PR with `GITHUB_TOKEN`. GitHub starts no workflow for events that `GITHUB_TOKEN` causes, except `workflow_dispatch` and `repository_dispatch`; its `pull_request` runs of `ci.yml` are created as `action_required` and wait for a person to approve them (every recent `pull_request` run on `sisyphus/release` is `action_required`, and the head commit of PR #219 has no check run). The `develop only through checked pull requests` ruleset requires `Build`, `Lint`, `Type Check`, `Test`, `Integration Tests`, `Release Check` and `Ariadne Verify`, so the release PR shows "No checks", stays BLOCKED and has been merged with the owner's admin bypass, which skips the very checks that the release then depends on.

## Context

- the-sisyphus-release-pr-is-opened: records that the release PR gets none of the required checks and merges only through the owner's bypass; this task removes that need.
- workflow-step-scripts-in-github-workflows: step scripts are tested by running their own `run` text under bash with stand-ins, so the new scripts read every value from `env` and hold no `${{ }}` expression.
- ari-verify-base-full-commit-sha: `ari verify --base` takes a full commit id, so the resolved base can be a bare SHA.
- The ruleset's required checks name only the context (no `integration_id`), so a check run of that name on the PR's head commit satisfies it whichever event started the run.
- `ci.yml` jobs already check out `github.event.pull_request.head.sha || github.sha`; on `workflow_dispatch`, `github.sha` is the dispatched branch's head at dispatch time, and the run's check runs attach to that commit.
- `.ari/config.json` has `requireTask: false`; running the current ari's `verify --base origin/develop` on the current `sisyphus/release` head (a release commit that touches only package versions, changelogs, archived stones and `.sisyphus/config.json`) printed "No task to verify" and exited 0.
- `sis roll --pr --json` reports `status` `skipped`, `dry-run`, `created` or `updated`; only the last two push the branch.

## Options

1. Dispatch `ci.yml` from `release-pr.yml` with `gh workflow run ci.yml --ref sisyphus/release` once the roll pushed the branch. Costs `actions: write` on the release PR job, a `workflow_dispatch` trigger on `ci.yml`, and a base for `Ariadne Verify`, which today reads it from the `pull_request` payload.
2. Push the branch and open the PR with a GitHub App installation token or a personal access token, so `pull_request` runs start normally. Costs a new long-lived secret and an App or PAT to rotate, with write access beyond what the workflow token has; the repository has neither today.
3. Have a person approve each `action_required` run. Costs a manual step on every release PR update and leaves the PR blocked until someone remembers it.
4. Pass the base to the dispatched run as a `workflow_dispatch` input. Costs a check that anyone with write access could satisfy by dispatching `ci.yml` on any branch with `base` set to its head, which would report a green `Ariadne Verify` that verified nothing.

## Decision

Option 1, with the base resolved inside the job rather than passed in (not option 4). `release-pr.yml` writes the roll's status to the step's output and, when it is `created` or `updated`, a following step runs `gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref "$RELEASE_BRANCH"` with `GH_TOKEN` set to the workflow token, `RELEASE_BRANCH` being `sisyphus/release`, sisyphus's own constant; the workflow adds only `actions: write`. `ci.yml` gains a bare `workflow_dispatch:` trigger with no inputs; `Release Check` and `Ariadne Verify` run when the event is `pull_request` or `workflow_dispatch`. The other required jobs have no condition and already run on every event.

`Ariadne Verify` gets a `Resolve the base commit` step (`id: base`) before `Fetch the base commit`. On `pull_request` it takes `github.event.pull_request.base.sha`, as today; on `workflow_dispatch` it reads the default branch's tip (`github.event.repository.default_branch`, `develop`) anonymously with `git ls-remote https://github.com/<repository>.git refs/heads/<branch>`, keeping only the line whose ref is exactly that branch; on any other event, or when the result is not a 40-character lower-case hexadecimal commit id, it writes an `::error` annotation and exits 1. It writes `sha=<id>` to `GITHUB_OUTPUT`, and `Fetch`, `Extract` and `Verify` read `BASE_SHA` from `steps.base.outputs.sha` only. A dispatched run therefore verifies exactly what a pull request to `develop` would: ari's `--base` takes the merge base of that tip and the head, and the verifier comes from that tip's source, never from the dispatched branch. A dispatch on a feature branch gets no easier verdict than its pull request, and for a branch stacked on another feature branch it covers more commits, not fewer. Concurrency stays as it is: a dispatched run's group is `ci-refs/heads/sisyphus/release`, so a newer release PR update cancels the superseded run.

Option 2 trades a missing check for a standing credential, and option 3 keeps the manual step that this task removes.

## Acceptance criteria

- AC-1: `release-pr.yml` writes the roll's status to the step output and, only when it is `created` or `updated`, a following step runs `gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref "$RELEASE_BRANCH"` with the workflow token, `RELEASE_BRANCH` matching sisyphus's `RELEASE_BRANCH`; permissions add only `actions: write`; tests run both scripts with stand-in `bun` and `gh` and pin the condition, the order and the branch.
- AC-2: `ci.yml` accepts `workflow_dispatch` with no inputs beside `push` and `pull_request`; `Release Check` and `Ariadne Verify` run on `pull_request` and `workflow_dispatch`; a test names the seven required checks, finds a job for each and requires that its condition admits both events, and every job still checks out `head.sha || github.sha`.
- AC-3: `Ariadne Verify` resolves its base in its own step: the pull request's base on `pull_request`, the default branch's tip from anonymous `git ls-remote` on `workflow_dispatch`, an error and exit 1 otherwise or without a 40-character id; `Fetch`, `Extract` and `Verify` take `BASE_SHA` only from its output; tests run the step against fixture repositories for each case, and the earlier verifier tests still pass.
- AC-4: `.github/AGENTS.md` says that the release PR's pushes start no workflow, that `release-pr.yml` dispatches `ci.yml` on `sisyphus/release` so the required checks run on its head commit, why, the `actions: write` permission, and how `Ariadne Verify` picks its base on a dispatched run; `repository-guide.test.ts` pins these statements.

## Scope

`.github/workflows/ci.yml`, `.github/workflows/release-pr.yml`, `.github/AGENTS.md`, `tools/scripts/workflows.test.ts` and `tools/scripts/repository-guide.test.ts`. No required check is removed, renamed or given a weaker condition; `release.yml`, the ruleset, the sisyphus source and the verifier are left alone.

## Risks and open questions

- If GitHub ever stopped exempting `workflow_dispatch` from the `GITHUB_TOKEN` rule, the dispatch step would still succeed and the PR would stay blocked as today; nothing would merge unchecked.
- A person who approves the waiting `pull_request` run gets a second, equivalent set of checks on the same commit; both must pass for a green PR, which is harmless.
- Whether the dispatched run's checks satisfy the ruleset is confirmed only on the next real release PR after this merges; the ruleset matches checks by name on the head commit, which these runs report.
