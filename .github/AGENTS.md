# CI and Releases - Agent Guidelines

The root [`AGENTS.md`](../AGENTS.md) applies here. Run `actionlint` after changing a workflow.

## CI

`workflows/ci.yml` runs lint, type check (`bun check`), test, build, integration (built CLI smoke) and a release check on GitHub-hosted `macos-latest` runners; the release workflow runs there too. This repository is public, so it stays off the organisation's self-hosted fleet, which serves private repositories only. `tools/github/setup` installs Bun beneath each job's `runner.temp`. CI runs on pushes to `main` and `develop` and on every pull request, including one stacked on another feature branch. Pull requests check out the head commit from the pull request's own repository, so fork pull requests test their code, and superseded pull request runs are cancelled.

`workflows/scaleset-watch.yml` runs every Monday and on demand. It opens one issue labelled `upstream` for the newest `actions/scaleset` release unless an open or closed issue already tracks it; see [`packages/hydra/AGENTS.md`](../packages/hydra/AGENTS.md).

## Releases

Sisyphus releases this repository through a pull request:

- `workflows/release-pr.yml` runs on every push to `develop` (and on demand) and skips pushes whose head commit starts with `chore(release):`. It runs `bun sis actions release-pr --json`, which turns the conventional commits since `lastStone` into stones, bumps every affected package, writes the changelogs, archives the stones, records `currentRelease` and force-pushes `sisyphus/release`. It opens or updates one PR labelled `sisyphus-release`; its title and the commit on the branch are `chore(release): <versions>`, and its body holds the release plan table, the changes by group and the stones. The job summary names the PR.
- Merging that PR (squash, as the repository allows) triggers `workflows/release.yml`: it checks out the merge commit, runs `bun run build`, `bun biome check` and `bun run test`, then publishes with `bun sis roll --publish-only --json --yes` (or `--resume --json` when `.git/sisyphus/release/active.json` exists). It prints the JSON report, exposes `published` and `publishedPackages` as job outputs and exits with the roll's status. Publish-only adds no commit to `develop`: it tags the merge commit and pushes the tags, and refuses to run when the checkout, a package version or the archived stones differ from `currentRelease`.
- Wait for the Release PR workflow to finish before merging the PR. A push to `develop` after the branch was cut changes the source, the publish job then refuses it, and the workflow opens a fresh PR.
- The bump follows the commits (a `!` commit makes a major) and the branch is force-pushed on every run, so a hand edit of the branch is lost or rejected. There is no setting that caps a bump, so check the release plan table before merging; npm never takes a version back.
- Recover a failed publish with **Re-run failed jobs** on the release run: the job saves the recovery ledger as the run's `sisyphus-release-state` artifact (an Actions cache cannot be written from a run for a closed pull request, which is how every release starts), and a re-run restores it and resumes. A new run, including a manual dispatch, starts without the ledger and never reads another run's: a restored ledger names the commit that `roll --resume` checks out and publishes, so only the run's own jobs may have written it. The workflow needs `actions: read` to see whether the earlier attempt saved one.
- Keep the publish job in `release.yml`: npm trusted publishing is configured per workflow file name.
- npm auth is trusted publishing (OIDC): `id-token: write`, npm 11 bootstrapped in the workflow, `NPM_CONFIG_PROVENANCE=false`: provenance stayed off while releases ran on the self-hosted runner, which cannot sign it; GitHub-hosted runners can, so it can be turned on once each published package's `repository` field matches this repository.
- `private: true` packages (core and tools) get version bumps and tags but are never published.
- Trusted publishing cannot create a package. A new published package must be published once by hand through `bun --filter <name> package:publish` and have its npm trusted publisher configured before the first release that includes it; otherwise the run has tagged and published the packages ordered before it when it fails, and has to be resumed by re-running that workflow run.
- `test-setup.ts` removes `ACTIONS_ID_TOKEN_REQUEST_*` from the test process: with them npm asks GitHub for a token in every publish test, which only happens in the release job.
- `.sisyphus/config.json` declares the release build (`bun run build`, outputs `packages/*/dist/**`); undeclared gitignored files block `roll --npm` and `package:dryRun`, so run those from a pristine `git worktree add` when the checkout carries `dist/`, `.DS_Store` or `CLAUDE.md`.
- Manual per-package publishing goes through `package:publish` / `package:dryRun`, which use `tools/scripts/publish-package.ts` to resolve `workspace:` and `catalog:` protocols, pack an immutable artifact and restore `package.json` even on failure. The pure manifest logic is in `tools/scripts/publish-manifest.ts` (tested).
