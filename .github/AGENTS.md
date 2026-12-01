# CI and Releases - Agent Guidelines

The root [`AGENTS.md`](../AGENTS.md) applies here. Run `actionlint` after changing a workflow.

## CI

`workflows/ci.yml` runs lint, type check (`bun check`), test, build, integration (built CLI smoke) and a release check on GitHub-hosted `macos-latest` runners; the release workflow runs there too. This repository is public, so it stays off the organisation's self-hosted fleet, which serves private repositories only. `tools/github/setup` installs Bun beneath each job's `runner.temp`. CI runs on pushes to `main` and `develop` and on every pull request, including one stacked on another feature branch. Pull requests check out the head commit from the pull request's own repository, so fork pull requests test their code, and superseded pull request runs are cancelled.

`workflows/scaleset-watch.yml` runs every Monday and on demand. It opens one issue labelled `upstream` for the newest `actions/scaleset` release unless an open or closed issue already tracks it; see [`packages/hydra/AGENTS.md`](../packages/hydra/AGENTS.md).

## Releases

Sisyphus releases this repository itself:

- Conventional commits become stones: `bun sis version --fromCommits -y` (stones live in `.sisyphus/stones/`; `bun sis check --json` lists them).
- Pushing pending stones to `develop` triggers `workflows/release.yml`: it runs `bun biome check` and `bun run test`, then rolls with `bun sis roll --json --yes` (or `--resume --json` when `.git/sisyphus/release/active.json` exists), prints the JSON report, exposes `published` and `publishedPackages` as job outputs and exits with the roll's status. The workflow skips its own `release(🎉):` commits.
- npm auth is trusted publishing (OIDC): `id-token: write`, npm 11 bootstrapped in the workflow, `NPM_CONFIG_PROVENANCE=false`: provenance stayed off while releases ran on the self-hosted runner, which cannot sign it; GitHub-hosted runners can, so it can be turned on once each published package's `repository` field matches this repository.
- `private: true` packages (core and tools) get version bumps and tags but are never published.
- Trusted publishing cannot create a package. A new published package (Ariadne at the time of writing) must be published once by hand through `bun --filter <name> package:publish` and have its npm trusted publisher configured before the first `sis roll` that includes it; otherwise the roll fails at that package after publishing the others and has to be resumed.
- `.sisyphus/config.json` declares the release build (`bun run build`, outputs `packages/*/dist/**`); undeclared gitignored files block `roll --npm` and `package:dryRun`, so run those from a pristine `git worktree add` when the checkout carries `dist/`, `.DS_Store` or `CLAUDE.md`.
- Manual per-package publishing goes through `package:publish` / `package:dryRun`, which use `tools/scripts/publish-package.ts` to resolve `workspace:` and `catalog:` protocols, pack an immutable artifact and restore `package.json` even on failure. The pure manifest logic is in `tools/scripts/publish-manifest.ts` (tested).
