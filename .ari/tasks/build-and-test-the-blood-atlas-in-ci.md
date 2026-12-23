---
title: "Build and test the Blood atlas in CI on macOS and Linux"
pack: "autonomous"
scope:
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/github/blood/**
  - tools/scripts/workflows.test.ts
  - tools/scripts/blood-install.test.ts
  - tools/AGENTS.md
  - AGENTS.md
  - atlas/**
  - .ari/designs/build-and-test-the-blood-atlas-in-ci.md
lock:
  - packages/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
  - tools/github/setup/**
depends: [package-the-blood-atlas-for-npm-with-per]
criteria:
  - id: "AC-1"
    text: "A composite action `tools/github/blood` installs the Blood toolchain that `toolchain` in `atlas/package.blood` pins (0.0.19): it downloads that release's archive for the runner's platform (macOS arm64, Linux x86_64, Linux arm64) from `anomalyco/blood` with `curl` over HTTPS only, checks it against a SHA-256 committed in the action before extracting a byte, and fails naming the expected and actual digests on a mismatch, and with a message naming the file to update on a version or platform it has no pin for; it lays the toolchain out as Blood's own installer does (`~/.blood/toolchains/v<version>`, `default`, `bin/blood`), caches `~/.blood` with the GitHub-owned `actions/cache` pinned to a full commit SHA under a key holding the version and platform, reuses a restored toolchain only when the archive digest it recorded equals the pin, puts `~/.blood/bin` on `PATH` and checks that `blood --version` reports the pinned version; it uses no other action and runs no downloaded installer; a test runs the install script with a stand-in `curl` and shows that a mismatching archive fails with nothing extracted, that a toolchain recorded with the pinned digest is reused without a download, and that an unpinned version fails"
    checks: [workflows]
  - id: "AC-2"
    text: "`ci.yml` has a `Blood` job on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm` (no fail-fast) that checks out the pull request's head like every other job, installs Blood through `tools/github/blood`, and runs `blood check` and `blood lint` in `atlas/`, `sh atlas/scripts/test.sh`, `sh atlas/scripts/launcher-test.sh` and `sh atlas/scripts/build-release.sh`, then `sh atlas/scripts/pack.sh --binaries <dir> --dry-run` on that release binary, writes the binary's size to the job summary and uploads it as the `atlas-<platform>` artifact; `build-release.sh` fails, naming both numbers, when the binary exceeds the 1.5 MB budget (1,572,864 bytes), so `pack.sh` and the release keep the same budget"
    checks: [workflows, release]
  - id: "AC-3"
    text: "The `Ariadne Verify` job installs Blood through the same action after `Setup workspace` and before it verifies, so the atlas tasks' checks (`blood check`, `blood lint`, `atlas/scripts/test.sh`, `launcher-test.sh`, `pack.sh --dry-run`) can run on its runner; `tools/scripts/workflows.test.ts` pins the Blood job's runners, steps and head checkout, the Blood install in Ariadne Verify, and the widened set of actions CI uses, and still passes every existing Ariadne Verify guarantee; `actionlint` reports nothing for `ci.yml`"
    checks: [workflows]
  - id: "AC-4"
    text: "The Linux builds work on GitHub's `ubuntu-24.04` and `ubuntu-24.04-arm` runners as well as on `macos-15`: the action makes sure a Clang 16 or later and the `script` command the terminal tests need are present, and whatever Linux shows when the suite and the release build first run there is fixed in `atlas/` with a test where the behaviour is Atlas's own; the full suite, the launcher test and the release build pass on Linux"
    checks: [release, suite]
  - id: "AC-5"
    text: "The guides describe the result: the root `AGENTS.md` names the Blood test command in its Quick Reference and the Blood pin in Versions and Pins and stays under 150 lines; `.github/AGENTS.md` describes the `Blood` job and the Blood install in `Ariadne Verify`; `tools/AGENTS.md` lists `github/blood`; `atlas/docs/release.md` records the CI wiring, the Linux binary sizes from CI, and that `packages/atlas` (TypeScript) stays until atlas 0.9.0 ships from Blood and is removed after that; `atlas/AGENTS.md` notes what the signal tests need from the host"
    checks: [guides]
checks:
  workflows:
    run: bun test tools/scripts/workflows.test.ts tools/scripts/blood-install.test.ts --timeout 30000
    expect: pass
    timeout: 600
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
  release:
    run: sh atlas/scripts/build-release.sh atlas/.build/release/atlas
    expect: pass
    timeout: 900
  suite:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood atlas in `atlas/` builds to a native binary per platform, but nothing in CI builds or tests it, and it has only ever been built on macOS. This task adds a `Blood` job to CI that installs the pinned Blood release on macOS arm64, Linux x64 and Linux arm64 runners and runs the Blood checks, the suite, the launcher test and the release build with its size budget there, and gives `Ariadne Verify` the same toolchain, because the atlas tasks' checks call the Blood scripts and that job re-runs them.

Constraints. Blood is installed with `curl` from its GitHub release and checked against a committed SHA-256, through a composite action under `tools/github/`; the repository's Actions allowlist admits GitHub-owned actions and two pinned third-party ones, so no new third-party action is added. The TypeScript `packages/atlas` stays until atlas 0.9.0 ships from Blood. Release wiring (`release.yml`, sisyphus) is out of scope.

A reviewer verifies it by running the checks, reading the install script for the order of checksum and extraction, running `actionlint`, and reading the CI run of the pull request: every `Blood` matrix job and `Ariadne Verify` green, with the binary sizes in the job summaries.
