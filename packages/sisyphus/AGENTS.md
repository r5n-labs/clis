# Sisyphus - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. User-facing behaviour is in [`README.md`](README.md) and [`docs/`](docs).

## Layout

- `domain/`: `semver` (strict parser and `inc`), `BumpType`, `Commit`, `Package` (workspace edges, `applyStone` with prerelease graduation), `Stone` (parse, serialise, merge, tag homogeneity). Stones and tags are validated with banditypes.
- `services/`: `StoneManager` (stones in `.sisyphus/stones/`, archived on roll), `VersionCalculator`, `dependency-graph` (transitive dependents, `config.ignore`, topological order, cycle breaking), `release-plan`, `release-summary` (one digest of the released packages and changes that feeds the release commit body and the release PR title, commit and body), `release-report` (the `roll --json` document), `ChangelogGenerator`, `CommitAnalyzer`, `PullRequestAnalyzer`, `PublishManifest` (adapts workspace packages for `@r5n/tools/scripts/publish-manifest` and turns its `PublishManifestError` into `Exit`).
- `ci/templates/` ships the GitHub and GitLab CI workflows that `sis init --ci` installs through `ci/CiGenerator.ts`; `build.ts` copies them into `dist/templates`.
- `commands/` holds five commands: `check`, `init` (with `init-ci.ts`), `roll` (with `roll-pr.ts` for `--pr` and `roll-pr-carry.ts`, which carries the stones of a `currentRelease` that can never be published into the next release PR), `stone/` (one command whose ids and flags pick the mode in `mode.ts`) and `version` (with `version-from-pr.ts`). Removed paths are core `retired` entries in `commands/retired.ts`, never aliases. `commands/suggest.ts` is the help suggestion hook; it reads `services/repository-state.ts`, which uses synchronous file reads only and never runs Git.

## Release path

`services/ReleaseOrchestrator.ts` is a thin facade over `services/release/session.ts` (shared state and the irreversible-boundary flag) and one module per step: `preflight`, `ledger-plan`, `local-release` (commit and tags), `npm-artifacts`, `npm-publish`, `release-push` with `push-reconcile`, `provider-release`, `resume`, `abort` and `rollback`.

The roll makes a verified release commit and tags, a root and per-package build with declared outputs, immutable `npm pack` artifacts in a staging directory, an atomic push, `npm publish --ignore-scripts` and an optional provider release. npm access defaults to public and honours `publishConfig.access` from the packed manifest.

- Every irreversible step is recorded in a ledger under `.git/sisyphus/release/` (`services/release-ledger/*`), so `sis roll --resume` and `--abort` can reconcile.
- A release, publish-only release, `--resume` and `--abort` run inside `services/release/run-lock.ts` `withReleaseRunLock` (`.git/sisyphus/release-run.lock`, the ledger write lock's owner and pid-liveness machinery), taken before the stones or ledger are read; a second run fails with `_tag ReleaseInProgress`. Abort and rollback `claim()` the ledger under its `updatedAt` compare-and-swap before they discard the commit or tags. Never nest the run lock: the holder's own pid counts as a live owner. `performAtomicPush` records its `git push` child at `release-run.lock.push` while it runs, and `withReleaseRunLock` refuses while a recorded push process is alive, so a killed roll's orphaned push cannot land after `--abort` discarded the release. A failure to release the run lock is a warning, never a second error. `--abort` discards the release commit (`git reset --keep`) and its tags while nothing external has happened. A push the remote rejected before any ref landed is recorded as not applied (`_tag ReleasePushNotApplied`), so it can be resumed or aborted.
- `preflight` runs every read-only check before the first file changes: author, build config, release tags, push destination, provider, registry and source cleanliness. `roll --dry-run` runs the same checks through `inspectPreflight`; when one fails it reports `status: "blocked"` and exits 1.
- `services/prepared-release.ts` `loadPreparedRelease` is the one definition of a publishable `currentRelease`, and each refusal carries a `_tag` (`ReleaseNotPrepared`, `ReleaseSourceChanged`, `ReleasePlanChanged`, `ReleaseVersionMismatch`). Both callers use it: publish-only before it publishes, and `roll --pr`'s carry at the commit that merged the release, so the carry's verdict can never disagree with the refusal. Keep the `hashReleaseSource` and `hashReleasePlan` formats stable: a format change makes a sound release that waits for approval look stale. The carry judges the merging commit only in a temporary worktree (`git worktree add --detach`, then its submodules), even when it is the base tip, never in the user's checkout, whose ignored files Git would overwrite and whose untracked files and submodule commits would change the source hash. `roll --pr` still checks out the base tip while `bun sis` runs from source in this repository, so sisyphus has no dynamic `import()`; keep every module imported up front.
- All network Git (push, fetch, `ls-remote`, `submodule update`) in `roll` and `roll --pr` goes through `services/release/remote-git.ts` `runRemoteGit`, and nothing calls those commands directly. When the run cannot prompt (`--json`, `--yes`, CI or no TTY), it sets `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` and adds SSH `BatchMode=yes`.
- The npm modules (`services/release/npm-*.ts`) and `tools/scripts/package-artifact.ts` parse both the npm 11 and npm 12 output shapes: `npm pack --json` (array or object keyed by name) and `npm view <name@version> --json` (object or one-element array).

## Providers

GitHub goes through `gh`, GitLab through `GITLAB_TOKEN` or `glab`, and Bitbucket is unsupported.

- github.com and gitlab.com are detected automatically.
- Other hosts (self-managed GitLab, GitHub Enterprise, SSH host aliases) come from the banditypes-validated `provider` config (`{ type: "github" | "gitlab", host?, apiUrl? }`) or from the CI server host (`CI_SERVER_HOST`, `GITHUB_SERVER_URL`).
- Code that creates a provider, parses a remote or builds commit links passes `config.get("provider")`. Changelogs come from `createChangelogGenerator(config)`.

## Tests

Release tests create real git repositories, a fake npm registry through `Bun.serve({ port: 0 })`, and spawn `bun` and `npm`. Helpers live in `tests/helpers/`; `recording-ssh.ts` routes `origin` through a recording SSH shim to assert that network Git never prompts, and `pull-request.ts` shows how to pass command shims through a subprocess `env`.
