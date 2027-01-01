# GitHub Actions

[Sisyphus](../../pkg/sisyphus/README.md) / GitHub Actions

There are two ways to release from GitHub Actions. In the [pull request flow](#pull-request-flow), which `sis init --ci all` writes for you, you review each release as a pull request and merging it publishes. In a [release on every push](#release-on-every-push), a workflow of your own releases as soon as pending stones land on the main branch.

## Pull request flow

Run `sis init --ci all` and commit the generated workflows to review every release before it ships: a stone per merged PR, one rolling release PR and a publish job that runs when that PR merges.

| File in `.github/workflows` | Job | What it does |
| --- | --- | --- |
| `sis-create-stone.yml` | `handle-merge` | when a PR merges, runs `sis version --from-pr` and pushes the stone to the base branch |
| | `release-pr` | then runs `sis roll --pr`, which creates or updates the release PR |
| | `handle-push` | runs `sis roll --pr` for commits pushed without a PR |
| `sis-release.yml` | `release` | when the release PR merges, or when you start it by hand, runs `sis roll --publish-only --yes`, or `sis roll --resume` when an earlier attempt left a release unfinished |
| `sis-replace-release.yml` | `cancel-waiting` | when a release PR merges, cancels older `Release` runs that still wait for approval and whose packages the newer release holds; a run that is publishing, or that alone holds a package, is left alone |

Every job installs Bun with `oven-sh/setup-bun@v2` and then the exact Sisyphus version that wrote the file, with `bun add --global @r5n/sisyphus@<version>`; the stone job also reads its result with `bun -e`. The publish job adds Node 24 and npm 11 and installs your dependencies with `bun install`. Sisyphus itself does not need Bun, but these workflows do, so keep that step. The replace-release job needs no Bun, Node or install step.

### Before you commit the workflows

- **Turn the operations on.** The publish job does only what the config allows, and all of it is off by default: `sis init --npm --tags --force` turns on npm and tags, and `--create-release` adds GitHub releases. With everything off the job stops with `Nothing to publish`.
- **Check the branch.** The generated workflows name `main`. For another base branch, change every `branches: [main]`.
- **Let Actions open pull requests.** Turn on "Allow GitHub Actions to create and approve pull requests" at `https://github.com/<owner>/<repo>/settings/actions`, otherwise `sis roll --pr` cannot create the release PR.
- **Give the job access to npm.** Either configure [trusted publishing](https://docs.npmjs.com/trusted-publishers) for each package with `sis-release.yml` as the workflow, or store a granular token as the `NPM_TOKEN` secret.
- **Use your own package manager.** If the project does not use Bun, replace `bun install` in `sis-release.yml` with your command, such as `npm ci`: `bun install` would write a `bun.lock` there, and an npm release refuses files that are not committed. Set [`release.build`](configuration.md#build) too when `bun run build` is not your build command.

Running `sis init --ci all --yes` again, to move to another Sisyphus version, writes the files anew, so repeat your edits afterwards.

### A release that waits for approval

A generated release publishes as soon as its pull request merges. To approve each publication, add an [`environment`](https://docs.github.com/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) with required reviewers to the `release` job of `sis-release.yml`.

A newer release can then merge while an older one waits. With [`release.replaceWaiting`](commands.md#release-pull-request) on, the newer one carries the changes of the older one, and `sis init --ci release` also writes `sis-replace-release.yml`, which cancels the older run. It cancels only a run that still waits and whose packages the newer release all holds; any other run stays as it is, with a line in the log that says why. It needs `actions: write`, `contents: read` and `pull-requests: read`. Without an `environment` no release waits, and the workflow has nothing to do.

### What the release PR shows

The release PR is the review step. It already holds every version bump (each `package.json`, the changelogs and the archived stones), so its diff and its release plan table show exactly what will be published. Nothing is bumped at merge time: `sis roll --publish-only` publishes the `currentRelease` that the PR recorded, and refuses to run when the checkout, a package version or the archived stones differ from it. The merge adds no commit to the base branch; it only creates tags and publishes. A release PR merged after the base branch moved is refused with `_tag: "ReleaseSourceChanged"` in the report's `error`, and the next `sis roll --pr` on the base branch carries its stones into a new release PR under the next versions (see [Release pull request](commands.md#release-pull-request)).

A repository that generates stones from conventional commits can skip the per-PR stone job: run `sis roll --pr --json` on every push to the base branch, release commits included, so that the push that lands an unpublishable release commit also opens the release PR that carries it, and keep the publish workflow from `init --ci release`. To fail such a release commit before anyone approves its publish, run `sis roll --publish-only --dry-run --tags --no-npm --json` in a job without the publishing environment that the publishing job `needs`, and let it pass on `planned` or `blocked`, since a re-run after a partial publish finds its own tags as blockers and must still reach `--resume`. This repository does that in [`release-pr.yml`](../../.github/workflows/release-pr.yml) and [`release.yml`](../../.github/workflows/release.yml).

The bump of a package follows its commits, so a `!` commit raises it to a major. The release branch is rebuilt and force-pushed on every run, so edit the commits or stones that feed it rather than the branch.

### Recovery

Once a release pushes or publishes, `roll` keeps a recovery ledger under `$(git rev-parse --git-path sisyphus/release)`. Recover a failed publish with **Re-run failed jobs**: the workflow carries the ledger to the next attempt of the same run, and `roll --resume` goes on from it. A new workflow run, including a manual dispatch, starts without the ledger.

The run that a merged pull request starts has a read-only cache scope, so a ledger saved in the cache would be lost. On github.com the generated `sis-release.yml` therefore uploads the ledger as the `sisyphus-release-state` artifact of the run (hidden files included, because the ledger lives under `.git`, replaced on every attempt and kept for 30 days) and downloads it on a later attempt of the same run. The job needs `actions: read` to list the run's artifacts, and it stops if they cannot be listed instead of resuming from nothing. On other hosts it keeps the cache, because `upload-artifact` and `download-artifact` v4 and later do not support GitHub Enterprise Server.

## Release on every push

This workflow rolls whenever pending stones land on the main branch, without a release PR. It needs three things:

- Sisyphus as a development dependency: `npm install --save-dev @r5n/sisyphus`.
- The operations turned on in the config: `sis init --npm --tags --push --force`.
- Access to npm. The example uses trusted publishing (OIDC), which needs `id-token: write`, npm 11.5.1 or later and each package configured for it on npmjs.com. Without it, `roll` publishes with plain `npm publish`, so a granular token in `~/.npmrc` works too.

The packages are built with [`release.build`](configuration.md#build). Its default is `bun run build`, so set `["npm", "run", "build"]` for this example, or add `oven-sh/setup-bun@v2`.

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
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm install -g npm@11
      - run: npm ci
      - name: Roll release
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "github-actions[bot]@users.noreply.github.com"
          if [ -f "$SIS_RELEASE_DIR/active.json" ]; then
            npx sis roll --resume
          elif [ "$(npx sis check --json | jq '.stones | length')" != "0" ]; then
            npx sis roll --yes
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

The cache steps carry the recovery ledger between attempts of the same workflow run, so re-running the failed job resumes the release on a fresh runner: `roll --resume` checks out the recorded release commit when the job starts from the release's base commit with no tracked changes, then reconciles the push and npm state instead of starting over. The example runs on `push`, so its cache is writable. The state is saved only when it holds an incomplete or completed release, so an attempt that fails before writing a ledger cannot hide an earlier attempt's state. The reset step keeps a persistent self-hosted runner from resuming a ledger left by another run, and removes the release run lock and push record of a cancelled job, which a runner whose container hostname changes between jobs could not recover automatically.

## Self-hosted runners

Set `NPM_CONFIG_PROVENANCE: "false"` on the step that runs `sis roll`; provenance generation only works on GitHub-hosted runners. The runner needs one of the [supported platforms](../../pkg/sisyphus/README.md#install); on Alpine the static program runs, slower at heavy work.
