# Ship atlas as a release unit of native binaries

## Problem

`@r5n/atlas` on npm is still the TypeScript 0.8.3 from `packages/atlas`, although #209 rewrote atlas in Blood under `atlas/` and #213 taught sisyphus to release a launcher and its platform packages as one unit. Nothing declares that unit, so the next release would publish another TypeScript 0.8.x. Two packages named `@r5n/atlas` also cannot coexist once the unit is declared: a unit member may not be a workspace package.

Two properties of the native packages would surprise the first users:

- On Alpine the launcher blames a missing package and suggests a reinstall that cannot help, because npm skips the glibc packages there.
- The linux-x64 binary needs an x86-64-v3 CPU (AVX2, BMI2) and dies with an illegal instruction on older ones. The artifact of the `Blood (ubuntu-24.04)` job at `bfbb1175` holds about 3,000 instructions on 256-bit registers.

## Context

- `atlas/npm/` holds the four manifests, `atlas/scripts/pack.sh` packs them, `build-release.sh` and `launcher-test.sh` are what `release.yml`'s `binaries` job runs. `release.yml` and `tools/scripts/release-units.ts` need no change; another branch is working on them.
- All five version locations in `atlas/` say 0.9.0, a version that was never released, and there is a sixth that `packages/sisyphus/docs/configuration.md` and `atlas/AGENTS.md` do not mention: `pub const VERSION` in `atlas/cli.blood`, which `atlas --version` prints. A release that missed it would fail in `test.sh` (`cli: the version matches the package manifest`) and in `pack.sh`, on the release commit, where a fix costs a whole new release.
- `roll` and `roll --pr` refuse a unit that is not in lockstep at its current version and derive the next version from it, so the unit has to stand at the released 0.8.3 for a `feat` commit to give 0.9.0.
- #225 moves the `.blood` sources, `cli.blood` among them, while this branch is open.
- Blood 0.0.19's README documents the CPU: "To build for older CPUs, set `BLOOD_CPU=generic`". Its Linux arm64 default needs Armv8.2 with dot product.
- The linked binaries need more than the "glibc" that the README states: symbol versions up to `GLIBC_2.34` on both, and `GLIBC_ABI_DT_RELR`, which glibc has had since 2.36, on x64.
- npm's `os` field refuses the launcher package on Windows (`EBADPLATFORM`, which names darwin and linux); it installs on Intel macOS and musl without a platform package, so there the launcher has to speak.
- Knowledge consulted:
  - sisyphus-treats-a-commit-with-a: a `!` subject or a `BREAKING CHANGE:` line in any squashed commit gives a major bump, so this branch uses neither.
  - sisyphus-releases-a-package-for-any: every package a commit touches is released, so the change stays out of `packages/argus`.
  - a-merged-release-commit-whose-publish: a release commit cannot be repaired after the fact, so the version locations are tested before one exists.
  - mutation-checks-of-git-or-release: the release was rehearsed in a throwaway clone without a remote.

### What the Blood port covers

57 command lines were run through both implementations with the same home, project and environment: every config, profile, dotenv, secret, export, `run`, exit code, file mode and JSON result agrees. The differences are the ones listed under `Changes from 0.8` in `atlas/README.md`, and two that it does not list: the interactive menu (`atlas -i`) is gone, and `atlas --version` prints `atlas`, not `ATLAS`, with no `bin` key in its JSON. The platforms without a binary (Windows, Intel macOS, musl) lose atlas altogether; the owner chose that over a JavaScript fallback.

## Options

1. **Retire the TypeScript package and declare the unit in one change.** The only state in which sisyphus accepts the config, and one release PR later the native packages are out.
2. **Keep the TypeScript package under another name as a fallback on other platforms.** Keeps Windows, Intel macOS and Alpine, but ships two implementations, needs Bun or Node there, and puts a process between the caller and `atlas run` on exactly the platforms nobody tests. The owner decided against it.
3. **Declare the unit but leave `packages/atlas` as a private package until 0.9.0 is out.** Needs a rename to avoid the name clash, a second cleanup change, and leaves two changelogs.

For the musl message:

- *Test for the glibc loader the binary names as its interpreter* (`/lib64/ld-linux-x86-64.so.2`, `/lib/ld-linux-aarch64.so.1`): that file is what the kernel looks for when it starts the binary, so its absence means the binary cannot run, on Alpine, on NixOS and in a 32-bit userland alike. No process is started.
- *Ask `ldd --version` or look for `/lib/ld-musl-*`*: names musl exactly, but starts a process on every call or gives a wrong answer where both C libraries are installed.

For keeping the version locations honest: leave it to `sis roll` (which checks only what is declared, and only when it runs), or a test over the repository's own config. Only the test finds an undeclared location and a moved file in the pull request that causes them.

## Decision

Option 1, with the loader test and the config test.

- **Retire.** `packages/atlas` goes, with its `bun.lock` entries, `tsconfig.json` reference, root scripts, `ci.yml` steps, builder budget, smoke-test list entry and `.argus` globs. `CHANGELOG.md` and the logo move to `atlas/`. References in the root guides, `README.md` and `SECURITY.md` point at `atlas/`.
- **Declare.** `units.atlas` as #213 documents it, plus a second `versionFiles` entry for `VERSION` in `atlas/cli.blood`. All locations go back to 0.8.3.
- **Test.** `tools/scripts/repository-units.test.ts` reads the real `.sisyphus/config.json`. For each unit it takes the launcher's version, lists the tracked files under the root, Markdown aside, that contain it in quotes, and expects exactly the members and version files; it also applies each pattern and expects one match that captures the version. #225 will move `cli.blood`, and this test then fails until the path in the config follows. The same file runs `build-release.sh` with stand-in `uname` and `blood` commands and expects `BLOOD_CPU=generic` for Linux x86_64 alone.
- **Launcher.** One `unsupported` function prints `atlas: unsupported platform <what it found>; Atlas runs on macOS arm64, Linux x64 (glibc) and Linux arm64 (glibc)` and exits 1. Linux without the loader reports `Linux x86_64 without the glibc loader /lib64/ld-linux-x86-64.so.2`. The check runs before the platform package is looked up. Windows shells reach the existing fallback through `uname -s` values such as `MINGW64_NT-10.0-26100`. The package keeps its `os` field: outside such a shell Windows has no `/bin/sh` to run the launcher, and npm's refusal at install time is the clearer error.
- **CPU.** `build-release.sh` exports `BLOOD_CPU=generic` when the host is Linux x86_64. arm64 keeps the default, and the README states its minimum (Armv8.2 with dot product: Graviton2, Raspberry Pi 5) and the glibc of each binary.
- **CI.** The `Blood` job gains two Linux steps: the launcher in a digest-pinned Alpine container without network, and, on x64, the release binary under `qemu-x86_64 -cpu qemu64`, a CPU without SSE4 or AVX.
- **Guides.** `atlas/docs/release.md` turns from a to-do list into a description of how the unit is released; `atlas/AGENTS.md` says that sisyphus writes the version; `.github/AGENTS.md` describes the two CI steps in a paragraph of its own, which keeps it clear of the paragraph that #225 edits.

A rehearsal in a throwaway clone without a remote gave `@r5n/atlas` 0.8.3 to 0.9.0 (minor); the local release commit moved every location, `bun biome check` passed on it, and `pack.sh --binaries` packed all four packages at 0.9.0.

## Acceptance criteria

- AC-1: the TypeScript package and every live reference to it are gone; its changelog and logo live in `atlas/`.
- AC-2: the unit is declared with every version location, all in lockstep, and a test guards that.
- AC-3: the next release takes `@r5n/atlas` from 0.8.x to 0.9.0, never by a major.
- AC-4: the launcher exits 1 and names the supported platforms wherever no binary can run, Alpine included.
- AC-5: the linux-x64 binary runs on any x86-64 CPU, and the README states what each Linux binary needs.
- AC-6: the guides describe the released unit and every behaviour that 0.8 had and the native atlas has not.

## Scope

Inside: `atlas/`, `packages/atlas` (removal), `.sisyphus/config.json`, the root manifests, guides and READMEs, `ci.yml` and `.github/AGENTS.md`, `.argus/config.json`, and the tests and guide in `tools/` that name the TypeScript atlas. Left alone: `release.yml`, `release-pr.yml` and the release scripts, the Blood sources apart from the version constant, and every other package. The illustrative `packages/atlas` paths in ariadne's docs and tests and in a sisyphus test stay, and so does one link in `packages/argus/docs/models.md`, which a separate `docs(argus)` change will fix. The musl packages and Blood 0.0.20 are follow-ups.

## Risks and open questions

- If the release PR #219 merges first, npm gets one more TypeScript 0.8.4. This branch then takes in `develop` and moves the unit to 0.8.4; the next release is 0.9.0 either way.
- When #225 lands, `units.atlas.versionFiles` must follow `cli.blood` to its new path. The new test fails until it does.
- The published 0.8.3 README links to files under `packages/atlas` on `develop`; those links break until 0.9.0 replaces it.
- glibc 2.36 on x64 leaves out Ubuntu 22.04 and RHEL 9. It comes from the linker's packed relative relocations, which Blood 0.0.19 documents no way to turn off, so this change only states it.
- The squash commit must be titled `feat(atlas): ...` without `!` and without a `BREAKING CHANGE:` line, or the release becomes 1.0.0.
