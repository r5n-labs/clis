# GitHub Actions

[Sisyphus](../README.md) / GitHub Actions

Add Sisyphus as a development dependency with `bun add -d @r5n/sisyphus` before using this workflow.

A push-based release job, modelled on this repo's own workflow: roll whenever pending stones land on the main branch. Uses npm trusted publishing (OIDC), which needs `id-token: write` and npm >= 11.5.1, plus each package configured for trusted publishing on npmjs.com. If you don't use OIDC, `roll` publishes with plain `npm publish`, so a granular token in `~/.npmrc` (via `NPM_TOKEN`) works too.

```yaml
name: Release

on:
  push:
    branches: [main]

concurrency:
  group: sisyphus-release
  cancel-in-progress: false

permissions:
  contents: write
  id-token: write

jobs:
  release:
    runs-on: ubuntu-latest
    if: "!startsWith(github.event.head_commit.message, 'chore(release):')"
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Reset release state
        run: |
          RELEASE_DIR="$(git rev-parse --git-path sisyphus/release)"
          echo "SIS_RELEASE_DIR=$RELEASE_DIR" >> "$GITHUB_ENV"
          rm -rf "$RELEASE_DIR"
          RUN_LOCK="$(git rev-parse --git-path sisyphus/release-run.lock)"
          rm -f "$RUN_LOCK" "$RUN_LOCK".*
      - name: Restore release state
        uses: actions/cache/restore@v6
        with:
          path: ${{ env.SIS_RELEASE_DIR }}
          key: sisyphus-release-${{ github.run_id }}-${{ github.run_attempt }}
          restore-keys: sisyphus-release-${{ github.run_id }}-
      - name: Remove cached release lock
        run: rm -f "$SIS_RELEASE_DIR/.write.lock" "$SIS_RELEASE_DIR"/.write.lock.*.owner "$SIS_RELEASE_DIR"/.write.lock.*.claim
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      - run: npm install -g npm@11
      - name: Roll release
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "github-actions[bot]@users.noreply.github.com"
          if [ -f "$SIS_RELEASE_DIR/active.json" ]; then
            bun run sisyphus roll --resume
          elif [ "$(bun run sisyphus check --json | jq '.stones | length')" != "0" ]; then
            bun run sisyphus roll --yes
          fi
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - name: Inspect release state
        id: release-state
        if: always()
        run: |
          if [ -f "$SIS_RELEASE_DIR/active.json" ] || ls "$SIS_RELEASE_DIR"/history/*.json >/dev/null 2>&1; then
            echo "save=true" >> "$GITHUB_OUTPUT"
          fi
      - name: Save release state
        if: always() && steps.release-state.outputs.save == 'true'
        uses: actions/cache/save@v6
        with:
          path: ${{ env.SIS_RELEASE_DIR }}
          key: sisyphus-release-${{ github.run_id }}-${{ github.run_attempt }}
```

Once a release pushes or publishes, `roll` keeps a recovery ledger under `$(git rev-parse --git-path sisyphus/release)`. The cache steps carry that ledger between attempts of the same workflow run, so re-running the failed job resumes the release on a fresh runner: `roll --resume` checks out the recorded release commit when the job starts from the release's base commit with no tracked changes, then reconciles the push and npm state instead of starting over. Recover with **Re-run failed jobs**; a new workflow run, including a manual dispatch, starts without the ledger. The state is saved only when it holds an incomplete or completed release, so an attempt that fails before writing a ledger cannot hide an earlier attempt's state. The reset step keeps a persistent self-hosted runner from resuming a ledger left by another run, and removes the release run lock and push record of a cancelled job, which a runner whose container hostname changes between jobs could not recover automatically.

The example above runs on `push`, so its cache is writable. The pull request flow below does not: the run that a merged pull request starts has a read-only cache scope, and a failed publish would leave no ledger. On github.com the generated `sis-release.yml` therefore uploads the ledger as the `sisyphus-release-state` artifact of the run (hidden files included, because the ledger lives under `.git`, and replaced on every attempt) and downloads it on a later attempt of the same run. The job needs `actions: read` to list the run's artifacts, and it stops if they cannot be listed instead of resuming from nothing. On other hosts it keeps the cache, because `upload-artifact` and `download-artifact` v4 and later do not support GitHub Enterprise Server.

On self-hosted runners, set `NPM_CONFIG_PROVENANCE: "false"` on the roll step; provenance generation only works on GitHub-hosted runners. ## Pull request flow

Run `sisyphus init --ci all` and commit the generated workflows to review every release before it ships: a stone per merged PR, one rolling release PR and a publish job that runs when that PR merges.

The release PR is the review step. It already holds every version bump (each `package.json`, the changelogs and the archived stones), so its diff and its release plan table show exactly what will be published. Nothing is bumped at merge time: `sis roll --publish-only` publishes the `currentRelease` that the PR recorded, and refuses to run when the checkout, a package version or the archived stones differ from it. The merge adds no commit to the base branch; it only creates tags and publishes. A release PR merged after the base branch moved is refused with `_tag: "ReleaseSourceChanged"` in the report's `error`, and the next `sis roll --pr` on the base branch carries its stones into a new release PR under the next versions (see [Release pull request](commands.md#release-pull-request)).

A repository that generates stones from conventional commits can skip the per-PR stone job: run `sis roll --pr --json` on every push to the base branch, release commits included, so that the push that lands an unpublishable release commit also opens the release PR that carries it, and keep the publish workflow from `init --ci release`. To fail such a release commit before anyone approves its publish, run `sis roll --publish-only --dry-run --tags --no-npm --json` in a job without the publishing environment that the publishing job `needs`, and let it pass on `planned` or `blocked`, since a re-run after a partial publish finds its own tags as blockers and must still reach `--resume`. This repository does that in [`release-pr.yml`](../../../.github/workflows/release-pr.yml) and [`release.yml`](../../../.github/workflows/release.yml).

The bump of a package follows its commits, so a `!` commit raises it to a major. The release branch is rebuilt and force-pushed on every run, so edit the commits or stones that feed it rather than the branch.
