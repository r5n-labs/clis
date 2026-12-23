# Build and test the Blood atlas in CI on macOS and Linux

## Problem

The Blood port of atlas in `atlas/` (three finished tasks on this branch) builds one native binary per platform and ships it through per-platform npm packages, but CI neither builds nor tests it. It has only ever been built and tested on a Mac, so nothing shows that the Linux x64 and Linux arm64 binaries that `@r5n/atlas-linux-x64` and `@r5n/atlas-linux-arm64` will carry build, pass the suite or fit the size budget. The pull request's `Ariadne Verify` job re-runs the atlas tasks' checks (`blood check`, `blood lint`, `atlas/scripts/test.sh`, `launcher-test.sh`, `pack.sh --dry-run`), and its runner has no Blood, so that required check would fail on this branch.

## Context

- `atlas/package.blood` pins `toolchain: "0.0.19"`; `atlas/scripts/build-release.sh` refuses any other Blood and builds with `--release --opt z --lto full`; `test.sh` builds `.build/atlas` and runs `blood test`; `launcher-test.sh` builds and tests the launcher layouts; `pack.sh` calls `build-release.sh` for the host or takes `--binaries`.
- `atlas/docs/release.md` lists what CI needs: native runners per platform (cross-linking from macOS fails with Blood 0.0.19), Clang 16 or later, `script` for the terminal tests, a 1.5 MB budget, Blood installed in `Ariadne Verify`.
- Blood 0.0.19 is an immutable GitHub release of `anomalyco/blood` with `blood-0.0.19-{macos-arm64,linux-x86_64,linux-arm64}.tar.gz` and `SHA256SUMS.txt`; the release notes publish the same digests. Blood's own `tools/install/install.sh` downloads with `curl --proto '=https' --tlsv1.2`, checks the SHA-256 before extracting, and lays out `~/.blood/toolchains/v<ver>`, `~/.blood/default` and `~/.blood/bin/blood`, which `blood` itself expects. The Linux archives need glibc 2.27 or later and Clang 16 or later; the x86_64 build needs `x86-64-v3` (AVX2), which GitHub's x64 runners have.
- `.github/AGENTS.md`: the Actions allowlist admits GitHub-owned actions and the exact commits of `nick-fields/retry` and `oven-sh/setup-bun`, so a new third-party action fails as not allowed; every action is pinned to a full commit SHA, which `workflows.test.ts` enforces for workflows and `tools/github/*/action.yml`. Every CI job checks out the pull request's own head (`workflows.test.ts` checks each job). `Ariadne Verify` runs the base commit's verifier, but on a `pull_request` event GitHub runs the head commit's `ci.yml`, so the head's Blood install step is the one that runs.
- `workflows.test.ts` pins Ariadne Verify's steps: the actions it uses are exactly the setup action and the checkout, and the set of actions the whole workflow uses is a fixed list; no step script may contain `build` or `npm`; the base SHA reaches scripts only through `env`. These pins change only where this task deliberately widens them.
- Knowledge consulted:
  - workflow-step-scripts-in-github-workflows: step scripts are tested by running their own text under bash with stand-ins passed through the subprocess env, and keep `${{ }}` out of them; the install logic goes into a script the test can run.
  - ari-verify-base-full-commit-sha: `Ariadne Verify` has 45 minutes because a two-task range took 926 s; this range adds Blood builds, so its timeout may need room.
- Locally, Linux arm64 was tried in an `ubuntu:24.04` container with Clang 18: `blood check`, `blood lint`, the release build (985,208 bytes), the launcher test and `pack.sh --dry-run` pass; the full suite passes when PID 1 reaps orphans (`docker run --init`), and two `run:signal` tests that wait for an orphaned subprocess to disappear fail without that, because the orphan stays a zombie that `kill(pid, 0)` still finds. GitHub's runners have systemd as PID 1. Linux x64 could not be run locally (Rosetta cannot run the Blood binary).

## Options

1. **A composite action `tools/github/blood` with an install script, `actions/cache` for `~/.blood`, and a matrix `Blood` job.** The action reads the pinned version from `atlas/package.blood`, restores `~/.blood` from a cache keyed by version and platform, and runs `install.sh`, which keeps the three SHA-256 pins, downloads and checks the archive when the restored toolchain does not carry the pinned digest, and links `bin/blood`. Ariadne Verify and the Blood job use the same action. Cost: one more action file and script, a test file, and widening two pins in `workflows.test.ts`.
2. **Run Blood's upstream `install.sh` from a pinned commit URL.** Fewer lines here, but CI would download and run an installer script, which the setup action's tests reject in spirit ("never downloads an installer and runs it"), and the archive digest would come from the downloaded `SHA256SUMS.txt`, not from this repository.
3. **Inline install steps in each job of `ci.yml`.** No new files, but the pins and the install logic would be written twice (Blood job and Ariadne Verify), and the step text could not be tested without `${{ }}` expressions.
4. **Cross-build the Linux binaries on macOS.** Saves Linux runners, but Blood 0.0.19 hands GNU linker options to Apple's `ld`, so it does not link; the Linux suite and signal tests would also go untested.

## Decision

Option 1. It keeps the pins and the install in one tested place that both jobs use, adds only the GitHub-owned `actions/cache` (pinned to `v6.1.0`'s commit), never runs a downloaded script, and checks every byte against a digest committed here. The version stays single-sourced in `atlas/package.blood`: the action refuses a version it has no pin for, naming `tools/github/blood/install.sh`, so moving the toolchain needs both files changed together.

Shape:

- `tools/github/blood/install.sh` (POSIX `sh`): reads `BLOOD_VERSION`; maps `uname -sm` to the archive and its pinned digest (`case` over version and platform); if `~/.blood/toolchains/v<ver>/.archive-sha256` equals the pin and `blood` is there, reuses it; otherwise downloads with `curl -q --proto '=https' --tlsv1.2 -fsSL --retry 3` into a temporary directory under `RUNNER_TEMP`, checks the digest (`sha256sum` or `shasum -a 256`), and only then extracts into a staging directory beside the toolchain, records the digest and moves it into place; then points `default` and `bin/blood` at it, checks `blood --version`, and appends `~/.blood/bin` to `GITHUB_PATH` when set. On Linux it then checks for `clang` with a major version of 16 or later (installing the distribution's `clang` with `sudo apt-get` when absent) and for `script`.
- `tools/github/blood/action.yml`: a step that reads `toolchain` from `atlas/package.blood` into an output, `actions/cache` for `~/.blood` keyed `blood-<version>-<os>-<arch>`, then `install.sh` with `BLOOD_VERSION` from that output through `env`.
- `ci.yml` `blood` job, named `Blood`, matrix `os: [macos-15, ubuntu-24.04, ubuntu-24.04-arm]`, `fail-fast: false`, a timeout; the head checkout used everywhere; the action; then `blood check` and `blood lint` in `atlas/`, `sh atlas/scripts/test.sh`, `sh atlas/scripts/launcher-test.sh`, `sh atlas/scripts/build-release.sh "$RUNNER_TEMP/atlas/atlas-<platform>"`, `sh atlas/scripts/pack.sh --binaries "$RUNNER_TEMP/atlas" --dry-run`, the size in `GITHUB_STEP_SUMMARY`, and `actions/upload-artifact` of the binary as `atlas-<platform>`.
- `build-release.sh` checks the budget itself after building (1,572,864 bytes), prints the size, and fails naming the size and the budget, so the CI job, `pack.sh` and a later release job share one budget.
- `Ariadne Verify`: an `Install Blood` step using the action between `Setup workspace` and `Fetch the base commit`, and more time if the run needs it.
- Tests: `tools/scripts/blood-install.test.ts` runs `install.sh` with a stand-in `curl` on the subprocess `PATH` and a fixture archive; `workflows.test.ts` pins the Blood job and the Ariadne Verify install, and widens the action sets by `./tools/github/blood` and `actions/cache`.
- Linux: anything the first CI runs show is fixed in `atlas/` (with a test where it is Atlas's own behaviour) or in the action (toolchain prerequisites); `atlas/AGENTS.md` records that the signal tests need a PID 1 that reaps orphans.

## Acceptance criteria

- AC-1: `tools/github/blood` installs the Blood pinned in `atlas/package.blood` with `curl` over HTTPS, checks the archive against a committed SHA-256 before extracting, fails clearly on a mismatch or an unpinned version or platform, lays out `~/.blood` like Blood's installer, caches it with the SHA-pinned `actions/cache` by version and platform, reuses a restored toolchain only when its recorded digest is the pin, puts `blood` on `PATH` and checks its version; a test covers the mismatch, the reuse and the unpinned version.
- AC-2: `ci.yml` has a `Blood` job on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm` that checks out the head, installs Blood, runs `blood check`, `blood lint`, the suite, the launcher test, the release build and `pack.sh --binaries --dry-run`, reports the binary size and uploads it; `build-release.sh` fails above 1,572,864 bytes.
- AC-3: `Ariadne Verify` installs Blood through the same action before verifying; `workflows.test.ts` pins the new job and step and keeps every existing guarantee; `actionlint` is clean.
- AC-4: The suite, launcher test and release build pass on the two Linux runners and macOS; the action ensures Clang 16+ and `script`; Linux problems are fixed with tests where they are Atlas's behaviour.
- AC-5: The root, `.github` and `tools` guides and `atlas/docs/release.md` and `atlas/AGENTS.md` describe the Blood job, the pin, the Linux sizes, and that `packages/atlas` stays until 0.9.0 ships from Blood; the root guide stays under 150 lines.

## Scope

Changes: `.github/workflows/ci.yml`, `.github/AGENTS.md`, `tools/github/blood/` (new `action.yml` and `install.sh`), `tools/scripts/workflows.test.ts`, `tools/scripts/blood-install.test.ts` (new), `tools/AGENTS.md`, the root `AGENTS.md`, and under `atlas/`: `scripts/build-release.sh`, `docs/release.md`, `AGENTS.md`, and any source or test that a Linux failure points at. Left alone: `packages/` (including the TypeScript `packages/atlas`), `release.yml`, `release-pr.yml` and `tools/github/setup`, and sisyphus's release of atlas.

## Risks and open questions

- Linux x64 could not be tried before CI; a failure there is found and fixed on the pull request's runs.
- `ubuntu-24.04-arm` is a partner image; if it lacks Clang the action installs it with `apt-get`, which costs time on a cache miss only for Clang, not for Blood.
- `Ariadne Verify` re-runs the atlas checks after a cold Blood build on a two-core runner; if 45 minutes is not enough, its timeout goes up.
- The `Blood` job is not a required check; adding it to the `develop` ruleset is a repository setting for a person to change.
- A restored cache is trusted through the digest recorded at install time, not by re-hashing the extracted files; the cache is written only by this repository's own runs.
