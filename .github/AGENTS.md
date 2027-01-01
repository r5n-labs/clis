# CI and Releases - Agent Guidelines

The root [`AGENTS.md`](../AGENTS.md) applies here. Run `actionlint` and `sh scripts/test.sh repository ci-workflow release-workflow ariadne-verify` after changing a workflow: the tests run the scripts of the steps in a fixture.

- Every workflow declares `defaults.run.shell: bash`, for which GitHub adds `pipefail`. Without it only the last command of a pipe can fail a step: a binary over its budget once stayed green behind `| tail -n 1`.
- Pin every action to a full commit SHA with a version comment; Dependabot updates the pins. The repository's [Actions settings](https://github.com/r5n-labs/clis/settings/actions) allow GitHub-owned actions and exact commits of `nick-fields/retry`, so another action, or an update of that one, fails as "not allowed" until its `owner/name@<sha>` is on that list.
- The workflows start `node_modules/.bin/sis`, not `npx sis`. npx hands its own settings to the npm that sis starts to publish, and without `node_modules` it would fetch a foreign package of that name.
- `.github/actions/setup` runs `npm ci --ignore-scripts`, so no script of a dependency runs in a job.
- This repository is public, so it stays off the organisation's self-hosted runners, which serve private repositories only.

## CI

`workflows/ci.yml` runs on pushes to `develop`, on every pull request, including one stacked on another feature branch, and on `workflow_dispatch`, which is how the release PR gets its checks.

| Job | Work |
|-----|------|
| `Lint` | `blood lint` over all members and `scripts/file-size.sh` |
| `Type Check` | `blood check` over all members |
| `Test` and `Linux Tests` | on macOS and on Linux: `scripts/test.sh repository`, the report of argus in Node.js (`pkg/argus/viewer/test.sh`) and its grammars (`pkg/argus/native/verify.sh`) |
| `Build` | packs every npm package with stand-in programs (`scripts/pack-stand-ins.sh`); fails when a package lacks a file or holds one too many |
| `Integration Tests` | installs those tarballs with npm from a registry on the loopback address and starts every command (`scripts/install-test.sh`) |
| `Release Check` | `sis check` |
| `Ariadne Verify` | `ari verify --base`, see below |
| `<packages> (<runner>)` | tests of `clikit` and the five CLIs on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm`, then `scripts/contract.sh <cli> --check` and, on a pull request, `--against <base>`. The packages stand in the matrix of `package-tests`; `ariadne 1/3` is the first of three parts (`scripts/test.sh ariadne --part 1/3`) |
| `Blood (<runner>)` | on the same runners the launchers of the five CLIs, their release binaries, smoke tests and updates; Blood 0.0.30 does not link for Linux on macOS |
| `Linux Launchers` | the entry files that services of Hydra 2 and runs of Ariadne 0.18 still start, in the images of `BUN_IMAGES`, and the packed packages installed in an Alpine image, where every command runs |

- The ruleset `develop only through checked pull requests` requires the jobs of the first seven rows by name, except `Linux Tests`. Renaming one blocks every pull request until the ruleset changes. `Release Check` and `Ariadne Verify` run on pull requests and dispatched runs, the others on every event.
- A new CLI joins `Build` and `Integration Tests` through its `release.conf`.
- The contract check fails on an out-of-date `pkg/<cli>/contract.json`. A breaking change since the pull request left `develop` is information in the job summary for a package below 1.0.0, and fails for a package from 1.0.0 on unless a commit of the pull request is marked as breaking. The `package-tests` checkout fetches all history, for the base and the commits of the pull request.
- `package-tests`, `Blood` and `Ariadne Verify` install npm 11, because the tests of sisyphus pack and publish with it.
- GitHub runs a few macOS jobs of an account at once, and its macOS runners are the slowest. When a part takes much longer than the others, share its package out over more parts.
- Only a Linux runner builds the static musl programs, runs the smoke tests against them and shows that the release binaries for x64 start on a CPU without AVX (`qemu-x86_64 -cpu qemu64`), for which `build-release.sh` sets `BLOOD_CPU=generic`. The `Blood` job writes both sizes of each CLI to its summary; `linux-launchers` installs the packed packages in Alpine and starts every command there.
- Pull requests check out their own head commit, from a fork too. A newer run cancels a superseded one of the same event, so a dispatched run on `develop` never cancels that branch's push run. The push run of a release commit is never cancelled, because the release waits for it. A newer push to `develop`, a release commit included, cancels the `Release PR` run that is still preparing the release PR. A running `Release` run is never cancelled, only one that still waits for its approval (see below): `roll --pr` carries forward only a release that can no longer be published, so a cancelled publish would leave its versions unpublished.

`Ariadne Verify` is a required check on `develop`:

- It runs on pull requests and dispatched runs, never on pushes: every change reaches `develop` through a pull request that it has verified, and the release commit carries no task ("No task to verify").
- The base is the pull request's base commit, or on a dispatched run the tip of the default branch, so whoever dispatches a run cannot choose it.
- A change to ari never judges itself, and a pull request cannot choose its judge: the verifier is the released ari that `package-lock.json` pins at the base commit. The job installs it from there below `runner.temp`, without a script of any package and before anything of the head runs. A base that pins no ari fails the job.
- When the ari that wrote the records is newer than the pinned one, the job can fail on sound records. Move the pin on `develop` first, and take in `develop`.
- It sets `ARI_TRUST_CONFIG=1` on its last step only. That adds no exposure: the job runs the pull request's own checks anyway, with `contents: read` and no secrets.
- The log names each command as it starts, and the report shows the last 60 lines of each failing command, redacted. For more, run the command, listed in the task's contract, in a checkout of the pull request's head.

## Releases

Sisyphus releases this repository through a pull request:

1. `workflows/release-pr.yml` runs on every push to `develop`, release commits included, and on demand. `sis roll --pr --json` turns the conventional commits since `lastStone` into stones, bumps every affected package, writes the changelogs and force-pushes `sisyphus/release` with one PR, `chore(release): <versions>`, that names its source ("Prepared from `develop` at `<sha>`"). When the release on `develop` can never be published, it carries those stones into the next PR and warns with the commit and its versions.
2. Its job `dispatch-ci` starts CI on the release branch, because the events of the workflow token start no other workflow. Only that job holds `actions: write`, and it runs no checkout and no install.
3. Merging that PR (squash) lands a `chore(release):` commit on `develop`, which starts `workflows/release.yml`. `Release source` checks it, `CI has passed` waits for CI and `Release plan` names the binaries before anybody is asked for an approval, `binaries` builds each on its own platform, and `Release` tests the repository, checks the binaries and publishes with `sis roll --publish-only --json --yes`, or `--resume --json` when the ledger holds an unfinished release.
4. `workflows/replace-release.yml` runs on the same commit and cancels an older release that still waits for its approval, so only the newest one is left to approve. `release.replaceWaiting` in `.sisyphus/config.json` makes `sis roll --pr` carry the stones of the waiting release into the newer one, from the first sisyphus that knows the setting on. The run is kept, with a warning, while it alone holds a package, and it is never cancelled once it publishes. It stands in a workflow of its own because the newer `Release` run queues behind the one that waits.


Before you merge a release PR:

- Wait until the `Release PR` run of the latest push to `develop` has finished, and merge only while the commit after "Prepared from" is the tip of `develop`. Otherwise `Release source` fails with `ReleaseSourceChanged`, nothing is tagged or published, and the next release PR carries the stones under the next versions; the refused versions stay a gap. To prepare the PR by hand, run `gh workflow run release-pr.yml --ref develop`; to drop the release, remove `currentRelease` from `.sisyphus/config.json` in a pull request.
- Merge it through its checks, never with an admin bypass. When a run ended after the push of the branch and before `dispatch-ci`, the head commit has no checks: run `gh workflow run ci.yml --ref sisyphus/release`.
- While a release waits for its approval or its publication, merge nothing that changes `.github/workflows`. The release pushes its tags with the workflow token, and GitHub refuses them when the workflow files of the tagged commit differ from those on `develop`: the tag push fails and the release stays unfinished.
- Check the versions in the plan. The bump follows the commits (a `!` makes a major, except that a package below 1.0.0 gets a minor unless `commits.breakingBelowOne` is `"major"`), nothing caps it, a hand edit of the branch is lost, and npm never takes a version back.

When a release fails:

- `Release source` passes when the report says `planned` or `blocked`: a re-run after a partial publish finds its own tags as blockers and must still reach `--resume`. Otherwise its annotation names the `_tag`: `ReleaseSourceChanged`, `ReleaseVersionMismatch`, `ReleasePlanChanged` or `ReleaseNotPrepared`.
- `CI has passed` runs no test. It looks for a successful run of `ci.yml` on the same files (`scripts/ci-passed.sh`): the one of the release PR, whose squash merge changes no file, or the push run of the release commit. When both have failed, re-run the failed jobs of one of them, then those of the release.
- Recover a failed publish with **Re-run failed jobs**. The job saves the ledger as the artifact `sisyphus-release-state` of its run, and only a re-run of the same run restores it: the ledger names the commit that `--resume` publishes, so no other run may have written it. The ledger and the binaries are kept for 30 days, as long as GitHub lets a job wait for its approval and a run be re-run.
- The binaries are built without a cache and without any package from npm. `scripts/release-units.sh verify` checks each one against the release commit and its SHA-256 before `SIS_PREBUILT_DIR` hands them to sis.

Settings outside the repository that this relies on:

- npm trusted publishing (OIDC) checks the repository, the workflow file name and the environment, never the branch. So keep the publish job in `release.yml` without `workflow_dispatch`, and keep on the environment `release` its required reviewers and its one branch rule, `develop`. Each package names the same environment on npmjs.com.
- [Actions settings](https://github.com/r5n-labs/clis/settings/actions) must allow GitHub Actions to create pull requests, or `release-pr.yml` fails with HTTP 403.
- `NPM_CONFIG_PROVENANCE` is `"true"` on the publishing step of `release.yml`: GitHub's runners sign provenance, and the old `"false"` dated from the self-hosted runner, which could not. Provenance needs the public repository and `repository.url` in every published manifest.

New packages and releases by hand:

- Trusted publishing cannot create a package. Reserve a new name by hand, at a terminal and logged in to npm: publish a package of that name that holds only a `package.json` with the version `0.0.0` and a README, deprecate it, and add the trusted publisher on npmjs.com (this repository, `release.yml`, the environment `release`) before the first release with that package. npm waits for the second factor only at a terminal.
- The registry points `latest` at the first version of a name whatever tag it gets, so `latest` names the deprecated `0.0.0` until the first release.
- Files that git ignores and `.sisyphus/config.json` does not declare block `sis roll --npm`, such as `.DS_Store`, `CLAUDE.md` or the state of argus in `.argus/`. Run it from a new worktree.
