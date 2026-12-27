# Releasing atlas

`@r5n/atlas` is the release unit `atlas` of `.sisyphus/config.json`: four npm packages that always have the same version and are published together. Merging the release PR releases it with the other packages, and nobody publishes it by hand. The first version from this directory is 0.9.0; 0.8 and earlier were TypeScript packages.

## Packages

`@r5n/atlas` follows esbuild: a main package and one package per platform, which the main package lists as `optionalDependencies` at exactly its own version. npm and Bun install only the platform package whose `os`, `cpu` and `libc` match the machine.

| Package | Directory | Selected by | Payload |
| --- | --- | --- | --- |
| `@r5n/atlas` | `atlas/npm/atlas` | `os` darwin or linux | `bin/atlas`, a POSIX `sh` launcher; README, LICENSE |
| `@r5n/atlas-darwin-arm64` | `atlas/npm/atlas-darwin-arm64` | darwin, arm64 | `bin/atlas`, the macOS arm64 binary; README, LICENSE, BLOOD_NOTICES.md |
| `@r5n/atlas-linux-x64` | `atlas/npm/atlas-linux-x64` | linux, x64, glibc | `bin/atlas`, the Linux x64 binary; README, LICENSE, BLOOD_NOTICES.md |
| `@r5n/atlas-linux-arm64` | `atlas/npm/atlas-linux-arm64` | linux, arm64, glibc | `bin/atlas`, the Linux arm64 binary; README, LICENSE, BLOOD_NOTICES.md |

The launcher resolves its own path through symbolic links, maps `uname -s` and `uname -m` to a platform (a shell that Rosetta translates reports `x86_64`, and `sysctl.proc_translated` tells it from an Intel Mac), checks on Linux that the glibc loader which the binary names as its interpreter exists, finds that package's `bin/atlas` in the nearest `node_modules/@r5n/` from its own directory up to the root, as Node resolves a package and where an installer may hoist it, and `exec`s it. After `exec` the binary has the launcher's PID, so callers, process groups, signals and exit codes reach Atlas directly, which `atlas run`'s signal forwarding needs. On a system without a binary, Alpine included, it exits 1 and names the supported platforms. There is no postinstall script: `bun add -g` does not run an untrusted package's lifecycle scripts.

The platform packages declare no `bin`, so installers do not set the executable bit for them; the tarball's mode does. `pack.sh` checks that `bin/atlas` is 0755 in every tarball, and installing the packed darwin-arm64 tarball with `bun add` and with `npm install` kept 0755.

## Building the binaries

Build each binary natively with the pinned toolchain:

```sh
sh atlas/scripts/build-release.sh "$RUNNER_TEMP/atlas-<platform>"
```

`build-release.sh` refuses any Blood but the `toolchain` that the root `workspace.blood` pins (0.0.25) and builds with `--release --opt z --lto full`.

### CPU and glibc

On Linux x64 the script sets `BLOOD_CPU=generic`, which Blood documents for building for older CPUs, because Blood's default there is x86-64-v3 and a binary with AVX2 dies with an illegal instruction on a CPU without it. The other platforms keep Blood's default: on Linux arm64 that is Armv8.2 with dot product.

A Linux binary needs at least the glibc whose symbol versions it links against. `objdump -p <binary>` lists them: on both architectures the highest are `GLIBC_2.34` and `GLIBC_ABI_DT_RELR`, which glibc has provided since 2.36. The [README](../README.md#install) states both limits, so check them again after moving the toolchain or a runner image.

### Runners

| Platform | Runner | Needs |
| --- | --- | --- |
| `darwin-arm64` | macOS 15 or later, arm64 | Blood 0.0.25, Xcode command line tools (Clang 16 or later) |
| `linux-x64` | Linux x64 with glibc | Blood 0.0.25, Clang 16 or later |
| `linux-arm64` | Linux arm64 with glibc | Blood 0.0.25, Clang 16 or later |

Cross-building does not work with Blood 0.0.25: `blood build --target x86_64-unknown-linux-gnu` or `aarch64-unknown-linux-gnu` on macOS compiles, then fails to link because it hands GNU linker options (`--hash-style=gnu`, `--gc-sections`, `-dynamic-linker`) to Apple's `ld`. Each platform needs its own runner. The composite action `tools/github/blood` installs Blood there: it downloads the release archive for the runner's platform, checks it against the SHA-256 pinned in `tools/github/blood/install.sh` before extracting it, checks that `blood --version` reports the `toolchain` of the root `workspace.blood`, caches `~/.blood` by version and platform, and on Linux makes sure `script` and Clang 16 or later are there. The release workflow uses the same action, without its cache.

Run the Blood suite on each runner before packing: `sh atlas/scripts/test.sh`, then `sh atlas/scripts/launcher-test.sh`. The signal and terminal tests need the system `script` command (util-linux on Linux), `sh`, and a PID 1 that reaps orphaned processes. GitHub's runners have one; in a container, start it with `docker run --init`, or the two `run:signal` tests that wait for an orphaned subprocess to go away fail, because the orphan stays a zombie that `kill(pid, 0)` still finds.

### Size budget

| Binary | Size |
| --- | --- |
| macOS arm64, `build-release.sh` on `macos-15` | 785,663 bytes |
| Linux x64, `build-release.sh` on `ubuntu-24.04` (glibc 2.39, Clang 18.1.3) | 903,616 bytes |
| Linux arm64, `build-release.sh` on `ubuntu-24.04-arm` (glibc 2.39, Clang 18.1.3) | 764,696 bytes |
| macOS arm64, default `blood build` | 1,166,258 bytes |

The release sizes come from the `Blood` CI job of pull request #227, the first with `BLOOD_CPU=generic` on x64; the default build was measured on a Mac.

`atlas/release.conf` holds the budget, 1.5 MB (1,572,864 bytes). `build-release.sh` fails when the binary exceeds it, naming the size and the budget, and the release plan reads the same line, so the CI job, `pack.sh` and a release job share it. The `Blood` CI job writes each platform's size to its job summary.

## Packing

To pack by hand, collect the three binaries, named `atlas-darwin-arm64`, `atlas-linux-x64` and `atlas-linux-arm64` in one directory, then run on any of the platforms:

```sh
sh atlas/scripts/pack.sh --binaries "$DIR" --dry-run
sh atlas/scripts/pack.sh --binaries "$DIR"
```

`pack.sh` checks that `atlas/package.blood`, the four package.json files and the optional dependency versions agree; checks each binary's header (Mach-O arm64, ELF x86-64, ELF AArch64) against its name; runs the binary for the host platform and compares its `--version`; stages the packages under `atlas/.build/npm/`; and checks every tarball's file list and the 0755 mode of `bin/atlas`. Without `--dry-run` it needs all three binaries and writes the tarballs to `atlas/.build/npm/tarballs/`. It reads `npm pack --json` with `node`, which npm needs anyway, and never publishes.

## Versions

Sisyphus treats the unit as one package named `@r5n/atlas`, with the changelog `atlas/CHANGELOG.md`. Every commit that touches a file under `atlas/` counts towards its next version. `sis roll` writes the version into these places and refuses to start when they do not agree:

- `version` in the four `atlas/npm/*/package.json` files, and the three `optionalDependencies` of the launcher package;
- the files under `versionFiles`: `version` in `atlas/package.blood`, and `VERSION` in `atlas/src/cli/spec.blood`, which `atlas --version` prints.

`tools/scripts/repository-units.test.ts` fails when another file under `atlas/`, Markdown aside, holds the version, or when a declared file has moved. `pack.sh` checks the result once more by running the binary.

## Publishing

`release.yml` does all of it once the release PR is merged; the [CI and release guide](../../.github/AGENTS.md#releases) describes its jobs.

1. The `binaries` job builds and tests each platform's binary on its own runner from the release commit, and records its SHA-256.
2. The `release` job, in the `release` environment, checks the digests and puts the binaries into the directory that `SIS_PREBUILT_DIR` names. Sisyphus runs the unit's `prebuilt` command, which is `pack.sh --binaries "$SIS_PREBUILT_DIR"`.
3. Sisyphus publishes the platform packages in the order of `members` and `@r5n/atlas` last, with npm trusted publishing. A published launcher package must never point at platform versions that are not on the registry, because the install would succeed without a binary and the launcher would report the package as missing.

A failed binary build publishes nothing; re-run the failed jobs. The first release goes to `latest` like every other package, because `tag` in `.sisyphus/config.json` says so. Afterwards, smoke-test the published version on each platform: `bun add -g @r5n/atlas@<version>` and `npm install -g @r5n/atlas@<version>`, then `atlas --version` and `atlas run -- true`.

A new platform package needs its name on npm and a trusted publisher on npmjs.com before its first release, a member in the unit before the launcher, a mapping in the launcher and in `tools/blood/pack.sh`, and a runner in `tools/scripts/release-units.ts`.

## CI

- The `Blood` job of `ci.yml` runs on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm`. After `tools/github/blood` it fetches the packages that the root `package.lock` pins (`blood pkg fetch`, which every build in the workspace needs), then runs `blood check` and `blood lint` at the repository root, `sh clikit/scripts/test.sh`, `sh atlas/scripts/test.sh`, `sh atlas/scripts/launcher-test.sh`, `sh atlas/scripts/build-release.sh` and `sh atlas/scripts/pack.sh --binaries <dir> --dry-run` on that release binary, and uploads the binary as the `atlas-<platform>` artifact, kept for seven days.
- On both Linux runners the job also runs the launcher in an Alpine container, which must refuse with the supported platforms. On `ubuntu-24.04` it runs the release binary under `qemu-x86_64 -cpu qemu64`, a CPU without AVX, after showing that a binary built for Blood's default CPU fails there.
- `Ariadne Verify` re-runs the gates of a pull request's tasks, and the atlas tasks' checks call `blood`, `atlas/scripts/test.sh`, `launcher-test.sh` and `pack.sh`, so it installs Blood through the same action and fetches the same packages before it verifies. Its `ubuntu-latest` runner had glibc 2.43 and Clang 21 at the time of #209, and the atlas checks pass there too.
