---
title: "Keep actions write away from the release PR install and pin the CI concurrency group"
pack: "autonomous"
scope: [".github/workflows/ci.yml", ".github/workflows/release-pr.yml", ".github/AGENTS.md", "tools/scripts/workflows.test.ts", "tools/scripts/repository-guide.test.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "release-pr.yml grants only contents: read at workflow level; the release-pr job, which installs dependencies and runs roll --pr, holds contents: write and pull-requests: write and no actions scope, and exposes the roll's status as the job output status; a separate dispatch-ci job with needs: release-pr, the condition needs.release-pr.outputs.status == 'created' || 'updated', permissions actions: write and contents: read only and no checkout or setup step runs 'gh workflow run ci.yml --repo \"$GITHUB_REPOSITORY\" --ref \"$RELEASE_BRANCH\"' with the workflow token; tests pin the permissions of the workflow and of both jobs, the job output, the condition, the absence of checkout and setup in dispatch-ci, and run its script with a stand-in gh"
    checks: [workflows, scopes]
  - id: "AC-2"
    text: "ci.yml's concurrency group keys runs by event as well as by pull request number or ref (ci-<event>-<number or ref>, cancel-in-progress true), so a dispatched run on develop or main no longer cancels that branch's push run, while a newer dispatch on sisyphus/release still cancels the superseded dispatch; a test pins the whole concurrency block"
    checks: [workflows, concurrency]
  - id: "AC-3"
    text: ".github/AGENTS.md says that only the dispatch-ci job holds actions: write and that it runs no checkout or install, gives the dispatched run's concurrency group (ci-workflow_dispatch-refs/heads/sisyphus/release) and that a dispatch never cancels a push run, and says that a Release PR run cancelled or failed after roll --pr pushed sisyphus/release but before dispatch-ci ran leaves the release PR's head without checks until a later run dispatches or someone runs gh workflow run ci.yml --ref sisyphus/release; the repository guide test pins these statements"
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
  scopes:
    run: "grep -q '^  dispatch-ci:' .github/workflows/release-pr.yml && grep -q 'needs: release-pr' .github/workflows/release-pr.yml"
    expect: pass
    timeout: 30
  concurrency:
    run: "grep -q 'group: ci-${{ github.event_name }}-' .github/workflows/ci.yml"
    expect: pass
    timeout: 30
  guide:
    run: "grep -q 'ci-workflow_dispatch-refs/heads/sisyphus/release' .github/AGENTS.md && grep -q 'dispatch-ci' .github/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun check
  - bun biome check tools
  - bun run lint:size
budget:
  attempts: 3
---
Review follow-up to the release PR dispatch. The dispatch added `actions: write` at workflow level, so the `release-pr` job, which runs `bun install` with dependency lifecycle scripts and persists the workflow token in `.git/config`, held it too; this task moves the dispatch into its own job, which alone holds `actions: write` and runs no checkout or install. `ci.yml`'s concurrency group put a dispatched run on `develop` or `main` into the push runs' group, so it could cancel a push run, and no test pinned the group the guide relies on; the group now includes the event and a test pins it. The guide also names the recovery when a cancelled or failed `Release PR` run pushed the release branch but never dispatched. A reviewer can verify it with `bun test tools/scripts/workflows.test.ts --timeout 30000`, `bun test tools/scripts/repository-guide.test.ts --timeout 30000` and actionlint.
