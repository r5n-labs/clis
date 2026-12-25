---
title: "Run the required CI checks on the release PR's head commit"
pack: "autonomous"
scope: [".github/workflows/ci.yml", ".github/workflows/release-pr.yml", ".github/AGENTS.md", "tools/scripts/workflows.test.ts", "tools/scripts/repository-guide.test.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "release-pr.yml writes the roll's status to the step output and, only when it is created or updated, a following step runs 'gh workflow run ci.yml --repo \"$GITHUB_REPOSITORY\" --ref \"$RELEASE_BRANCH\"' with the workflow token, where RELEASE_BRANCH is sisyphus's own RELEASE_BRANCH (sisyphus/release); the workflow's permissions add only actions: write; tests run both scripts with stand-in bun and gh and pin the condition, the order and the branch"
    checks: [workflows, dispatch]
  - id: "AC-2"
    text: "ci.yml accepts workflow_dispatch (with no inputs) beside push and pull_request; Release Check and Ariadne Verify run on pull_request and workflow_dispatch; a test names the seven required checks (Lint, Type Check, Test, Build, Integration Tests, Release Check, Ariadne Verify), finds a ci.yml job for each and requires that its condition admits both events, and every job still checks out head.sha || github.sha, so a dispatched run reports every required check on the dispatched branch's head commit"
    checks: [workflows, triggers]
  - id: "AC-3"
    text: "Ariadne Verify resolves its base in a step of its own: the pull request's base.sha on pull_request, the default branch's tip read anonymously with git ls-remote from the base repository on workflow_dispatch, and an error annotation and exit 1 on any other event or when no 40-character commit id results; Fetch, Extract and Verify take BASE_SHA only from that step's output; tests run the step against fixture repositories for each case, and the earlier verifier tests still pass"
    checks: [workflows]
  - id: "AC-4"
    text: ".github/AGENTS.md says that the release PR's pushes start no workflow, that release-pr.yml dispatches ci.yml on sisyphus/release so the required checks run on its head commit, why (GITHUB_TOKEN events start only workflow_dispatch and repository_dispatch runs, and its pull_request runs wait for approval), the actions: write permission, and how Ariadne Verify picks its base on a dispatched run; the repository guide test pins these statements"
    checks: [guides, guide]
checks:
  workflows:
    run: bun test tools/scripts/workflows.test.ts --timeout 30000
    expect: pass
    timeout: 600
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
  dispatch:
    run: "grep -q 'gh workflow run ci.yml' .github/workflows/release-pr.yml && grep -q 'actions: write' .github/workflows/release-pr.yml"
    expect: pass
    timeout: 30
  triggers:
    run: "grep -q '^  workflow_dispatch:' .github/workflows/ci.yml"
    expect: pass
    timeout: 30
  guide:
    run: "grep -q 'gh workflow run ci.yml' .github/AGENTS.md && grep -q 'actions: write' .github/AGENTS.md && grep -q 'workflow_dispatch' .github/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun check
  - bun biome check tools
  - bun run lint:size
budget:
  attempts: 3
---
The sisyphus release PR gets no CI checks: `release-pr.yml` force-pushes `sisyphus/release` and opens the PR with `GITHUB_TOKEN`, whose events start no workflow except `workflow_dispatch` and `repository_dispatch`; its `pull_request` runs of `ci.yml` wait as `action_required`. The PR stays BLOCKED by the required checks of the `develop only through checked pull requests` ruleset and has been merged as admin.

This task has `release-pr.yml` dispatch `ci.yml` on `sisyphus/release` after it pushes the branch, makes `ci.yml` accept `workflow_dispatch`, runs `Release Check` and `Ariadne Verify` on that event too, and gives `Ariadne Verify` a base on a dispatched run: the default branch's tip, so it verifies what a pull request to `develop` would. A release commit carries no task and `requireTask` is false, so its verify reports "No task to verify" and passes (checked locally against the current release head). No required check is removed or weakened. A reviewer can verify it with `bun test tools/scripts/workflows.test.ts --timeout 30000`, actionlint, and the checks that appear on the next release PR.
