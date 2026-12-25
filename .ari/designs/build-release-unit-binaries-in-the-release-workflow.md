# Build release unit binaries in the release workflow

## Problem

Sisyphus can now publish a release unit from prebuilt tarballs, given `SIS_PREBUILT_DIR`, but nothing builds the binaries for a release. Atlas's binaries need the pinned Blood toolchain on each native runner (cross-linking fails with Blood 0.0.19), while the publish must stay in `release.yml`'s `release` job, because npm trusted publishing is tied to that workflow file and its `release` environment. The `release` job must take only binaries built from the release commit, and a new package name cannot be published by trusted publishing at all until a person has created it.

## Context

- `release.yml`: `release-source` (ubuntu, dry-run of publish-only) then `release` (macos-latest, environment `release`, `id-token: write`), which builds, lints, tests and runs `sis roll --publish-only` or `--resume`, saving the ledger as an artifact for re-runs.
- `ci.yml`'s `Blood` job already builds Atlas on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm` through `tools/github/blood` (pinned SHA-256 per platform, cache of `~/.blood`, Clang check), runs `atlas/scripts/test.sh`, `launcher-test.sh` and `build-release.sh`, and uploads `atlas-<platform>`. `pack.sh --binaries <dir>` expects `atlas-<platform>` files in one directory.
- `tools/scripts/workflows.test.ts` (856 lines) pins workflow structure, the action pins and the Ariadne Verify job, including that it installs no npm; `.github/AGENTS.md` says to add the `Install npm 11` step when a contract needs npm, which the sisyphus release checks of tasks 2 to 4 now do.
- Knowledge consulted: a test enforces full-SHA pins and the Actions settings allow only GitHub-owned actions plus two pinned third-party ones, so no new third-party action; expressions go to scripts through `env`.

## Options

1. **A planning script plus a native matrix in `release.yml`.** `tools/scripts/release-units.ts` turns the config into the released units and a matrix, and checks the downloaded binaries against the release commit; the matrix reuses the `Blood` job's steps. Testable in isolation; the publish stays where trusted publishing expects it.
2. **Inline `jq` in the workflow.** No script, but the unit-to-platform mapping and the sidecar check would be shell that the tests can only grep.
3. **Reuse the `ci.yml` Blood artifacts.** They come from another workflow run and commit; the release would trust binaries it cannot tie to the release commit.

## Decision

Option 1:

- `release-units.ts plan` reads `units` and `currentRelease`, names each unit's launcher from its last member manifest, derives platforms from the other members' names (`<launcher>-<platform>`), maps them to runners and writes `released`, `units` and `binaries` (with a 1.5 MiB budget per job) to `$GITHUB_OUTPUT`. `verify` checks each `<unit>-<platform>` artifact's sidecar (`sha` = release commit, `sha256` = digest) and copies the binaries into one directory.
- `plan` job (ubuntu-latest, `contents: read`); `binaries` job (needs `plan`, `if released`, matrix from `binaries`, `contents: read`, no environment) with checkout without credentials, `./tools/github/blood` with `package: <root>/package.blood`, the unit's test, launcher-test and build-release scripts, a size check, a sidecar, and `actions/upload-artifact` as `<unit>-<platform>`.
- `release` job: `needs: [release-source, plan, binaries]`, `if: !cancelled() && <release condition> && release-source and plan succeeded && binaries succeeded or skipped`; when `released`, `actions/download-artifact` of the run into `$RUNNER_TEMP/release-artifacts`, then `verify` into `$RUNNER_TEMP/binaries` and `SIS_PREBUILT_DIR` into `$GITHUB_ENV`, before the existing publish step.
- `tools/github/blood` gains an optional `package` input (default `atlas/package.blood`) and a `cache` input (default `true`). The `binaries` job passes `cache: "false"`: `install.sh` trusts a restored `~/.blood` whose recorded digest matches the pin, and that record lives in the same cache entry, so a cache written by any other job could hand the release a different compiler. A fresh download checked against the committed SHA-256 costs a minute per runner; the CI `Blood` job keeps the cache.
- `Ariadne Verify` gains the `Install npm 11` step of `Linux Tests`, after `Setup workspace` and before the verify step. Two pinned assertions in `workflows.test.ts` narrow: the job-wide ban on `npm` and on `node_modules/.bin` now exempts only the step named `Install npm 11`, which must equal the `Linux Tests` step exactly, so the guard against starting ari from the checkout's `node_modules/.bin` holds for every other step. Its `timeout-minutes` rises from 45 to 90: the pull request carries five tasks whose distinct checks run one after another, the largest being task 4's near-full sisyphus suite without `--parallel` (about 20 minutes on a loaded laptop, `Linux Tests` runs the whole suite in parallel in about 8), plus the earlier tasks' focused tests, the workflow tests and the Blood install tests.
- The `release` job's `if` grows to `!cancelled() && <release condition> && release-source and plan succeeded && binaries succeeded or skipped`, so the two assertions that pinned it to the bare condition (`publishes only a release commit` and `Release source` sharing the release job's `if`) now pin `release-source` to the bare condition and the release job to contain it; `release-workflow-units.test.ts` pins the whole expression.
- The upload of each unit binary sets `overwrite: true`, as `Save release state` does, so **Re-run all jobs** replaces the binaries of the earlier attempt instead of failing on the existing name.
- `tools/scripts/npm-bootstrap-placeholder.ts` refuses names outside `@r5n/` and names the registry has, publishes a deprecated `0.0.0` under `bootstrap` from a temporary directory with the person's own npm login (npm prompts for the second factor on the terminal), and prints the trusted-publisher settings. When the publish succeeds and only `npm deprecate` fails, a second run would refuse the now existing name, so the script prints the exact `npm deprecate` command and the settings before it exits 1; a test pins that case.
- npm asks for a one-time password, or opens its web authentication, only when its stdin and stdout are both terminals, so the bootstrap script runs `npm publish` and `npm deprecate` with the caller's stdin, stdout and stderr; only `npm view`, whose `E404` it must read, is captured. A failed publish or deprecation then names the npm command and refers to npm's output above it. A test with the real npm pins that npm's own publish line (`+ <name>@0.0.0`) reaches the script's stdout, which a captured publish never printed.
- `verify` turns every sidecar problem into a line of its binary: a missing file, one that is not JSON and JSON that is not an object, besides a wrong `sha` or `sha256`, so one bad sidecar never hides the others or ends the run without its `::error` annotation. Tests pin a malformed and a `null` sidecar next to a good one.
- The public registry points `latest` at the first version of a new name whatever `--tag` says, so the placeholder is deprecated: `latest` names the deprecated `0.0.0` until the first release moves it, and an install of it warns. The guide says so instead of claiming that `latest` stays free.
- New workflow tests go to `tools/scripts/release-workflow-units.test.ts` to keep `workflows.test.ts` under the size limit.

## Acceptance criteria

- AC-1: `plan` lists the released units and their binary jobs, or nothing.
- AC-2: `verify` accepts only binaries whose sidecars name the release commit and their digest.
- AC-3: `release.yml` builds, checks and hands the binaries to the unchanged publish step.
- AC-4: the Blood action takes the unit's package file; Ariadne Verify has npm 11.
- AC-5: the bootstrap script reserves a new name and prints the trusted-publisher settings.
- AC-6: the guides describe the units, the jobs and the bootstrap.

## Scope

Inside: the files listed in the contract's scope. Left alone: the repository's `.sisyphus/config.json` (Atlas's unit is not declared yet), `packages/atlas`, `ci.yml`'s `Blood` job and the sisyphus source.

## Risks and open questions

- **The `build` check in `Ariadne Verify`: answered, the contract stays.** `ari verify --base` re-runs every check on `ubuntu-latest`, and `bun run build` used to fail there on the startup RSS budgets (`@r5n/ariadne` 84.5 MB over 48 MB in `oven/bun:1.4.5`), because the builder measured the CLI from its own process. A person answered the block: keep the contract unchanged; #215 (the builder measures a fresh probe process and adds a 12 MB Linux allowance) and #214 (the sisyphus bundle budget) land first. Both are on `develop`, so the check stays and `Ariadne Verify` runs it. The `.github/AGENTS.md` sentence that this work wrote, that the job builds nothing and that no contract may check `bun run build`, is wrong since #215 and is corrected in the implement stage. Should the build still fail on Linux, the task blocks again with the measured numbers rather than dropping the check.
- **The frozen base predates the squash merge.** #213 merged this task's code to `develop` as one squash commit while the task was blocked, so its frozen base, the branch's merge commit `35dfae36`, is not in `develop`'s history. Compared with that base, the working tree of a branch from `develop` also holds every later `develop` change, and the scope gate fails on them. Only a person can move a base (`ari approve <id> --contract --reason <text> --onto origin/develop`, which keeps the contract text and re-freezes the same hashes), so the task asks for that before the design stage can pass.
- `atlas/docs/release.md` still says that each new package needs its trusted publisher configured before its first publish, without the placeholder publish, and calls the release build matrix future work. It lies outside this task's scope; the follow-up that declares Atlas's unit updates it.

- The first Atlas release from `atlas/` needs a person to declare the unit, retire the `packages/atlas` workspace package (a unit member may not also be a workspace package), bootstrap the three platform names and configure their trusted publishers; the guides list these steps.
- A matrix job that fails leaves the `release` job skipped and the release unpublished; **Re-run failed jobs** re-runs the failed binaries and then the release, which resumes from the saved ledger when one exists.
