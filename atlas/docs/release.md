# Releasing the Blood atlas

This is what the release wiring has to do before `@r5n/atlas` ships from `atlas/` instead of `packages/atlas`. CI builds and tests the Blood atlas on every platform (the `Blood` job of `ci.yml`, see [CI](#ci)), but nothing releases it yet: `release.yml` and sisyphus still release the TypeScript 0.8 line from `packages/atlas`. `packages/atlas` stays in the repository until atlas 0.9.0 ships from `atlas/`, and is removed after that.

## Packages

`@r5n/atlas` follows esbuild: a main package and one package per platform, which the main package lists as `optionalDependencies` at exactly its own version. npm and Bun install only the platform package whose `os`, `cpu` and `libc` match the machine.

| Package | Directory | Selected by | Payload |
| --- | --- | --- | --- |
| `@r5n/atlas` | `atlas/npm/atlas` | `os` darwin or linux | `bin/atlas`, a POSIX `sh` launcher; README, LICENSE |
| `@r5n/atlas-darwin-arm64` | `atlas/npm/atlas-darwin-arm64` | darwin, arm64 | `bin/atlas`, the macOS arm64 binary; README, LICENSE |
| `@r5n/atlas-linux-x64` | `atlas/npm/atlas-linux-x64` | linux, x64, glibc | `bin/atlas`, the Linux x64 binary; README, LICENSE |
| `@r5n/atlas-linux-arm64` | `atlas/npm/atlas-linux-arm64` | linux, arm64, glibc | `bin/atlas`, the Linux arm64 binary; README, LICENSE |

The launcher resolves its own path through symbolic links, maps `uname -s` and `uname -m` to a platform, finds that package's `bin/atlas` nested in `node_modules/@r5n/` or as a sibling under `@r5n/`, and `exec`s it. After `exec` the binary has the launcher's PID, so callers, process groups, signals and exit codes reach Atlas directly, which `atlas run`'s signal forwarding needs. There is no postinstall script: `bun add -g` does not run an untrusted package's lifecycle scripts.

The platform packages declare no `bin`, so installers do not set the executable bit for them; the tarball's mode does. `pack.sh` checks that `bin/atlas` is 0755 in every tarball, and installing the packed darwin-arm64 tarball with `bun add` and with `npm install` kept 0755.

## Building the binaries

Build each binary natively with the pinned toolchain:

```sh
sh atlas/scripts/build-release.sh "$RUNNER_TEMP/atlas-<platform>"
```

`build-release.sh` refuses any Blood but the `toolchain` that the root `workspace.blood` pins (0.0.19) and builds with `--release --opt z --lto full`.

| Platform | Runner | Needs |
| --- | --- | --- |
| `darwin-arm64` | macOS 15 or later, arm64 | Blood 0.0.19, Xcode command line tools (Clang 16 or later) |
| `linux-x64` | Linux x64 with glibc | Blood 0.0.19, Clang 16 or later |
| `linux-arm64` | Linux arm64 with glibc | Blood 0.0.19, Clang 16 or later |

Cross-building does not work with Blood 0.0.19: `blood build --target x86_64-unknown-linux-gnu` or `aarch64-unknown-linux-gnu` on macOS compiles, then fails to link because it hands GNU linker options (`--hash-style=gnu`, `--gc-sections`, `-dynamic-linker`) to Apple's `ld`. Each platform needs its own runner. The composite action `tools/github/blood` installs Blood there: it downloads the release archive for the runner's platform, checks it against the SHA-256 pinned in `tools/github/blood/install.sh` before extracting it, checks that `blood --version` reports the `toolchain` of the root `workspace.blood`, caches `~/.blood` by version and platform, and on Linux makes sure `script` and Clang 16 or later are there. A release job uses the same action.

Run the Blood suite on each runner before packing: `sh atlas/scripts/test.sh`, then `sh atlas/scripts/launcher-test.sh`. The signal and terminal tests need the system `script` command (util-linux on Linux), `sh`, and a PID 1 that reaps orphaned processes. GitHub's runners have one; in a container, start it with `docker run --init`, or the two `run:signal` tests that wait for an orphaned subprocess to go away fail, because the orphan stays a zombie that `kill(pid, 0)` still finds.

### Size budget

| Binary | Size |
| --- | --- |
| macOS arm64, `build-release.sh` on `macos-15` | 785,663 bytes |
| Linux x64, `build-release.sh` on `ubuntu-24.04` (glibc 2.39, Clang 18.1.3) | 870,912 bytes |
| Linux arm64, `build-release.sh` on `ubuntu-24.04-arm` (glibc 2.39, Clang 18.1.3) | 764,696 bytes |
| macOS arm64, default `blood build` | 1,166,258 bytes |

The release sizes come from the first `Blood` CI run (pull request #209); the default build was measured on a Mac.

`build-release.sh` fails when the binary exceeds 1.5 MB (1,572,864 bytes), naming the size and the budget, so the CI job, `pack.sh` and a release job share the budget. The `Blood` CI job writes each platform's size to its job summary.

## Packing

Collect the three binaries as artifacts named `atlas-darwin-arm64`, `atlas-linux-x64` and `atlas-linux-arm64` in one directory, then on any of the runners:

```sh
sh atlas/scripts/pack.sh --binaries "$DIR" --dry-run
sh atlas/scripts/pack.sh --binaries "$DIR"
```

`pack.sh` checks that `atlas/package.blood`, the four package.json files and the optional dependency versions agree; checks each binary's header (Mach-O arm64, ELF x86-64, ELF AArch64) against its name; runs the binary for the host platform and compares its `--version`; stages the packages under `atlas/.build/npm/`; and checks every tarball's file list and the 0755 mode of `bin/atlas`. Without `--dry-run` it needs all three binaries and writes the tarballs to `atlas/.build/npm/tarballs/`. It reads `npm pack --json` with `node`, which npm needs anyway, and never publishes.

## Publishing

1. Publish `@r5n/atlas-darwin-arm64`, `@r5n/atlas-linux-x64` and `@r5n/atlas-linux-arm64` from their tarballs, then `@r5n/atlas`. A published main package must never point at platform versions that are not on the registry, because the install would succeed without a binary and the launcher would report the package as missing.
2. Publish all four from `release.yml` in the `release` environment, with npm trusted publishing and provenance, the same way as the other packages. Each new package name needs its trusted publisher configured on npmjs.com before its first publish.
3. If a platform package fails to publish, do not publish `@r5n/atlas`; a failed release commit cannot simply be re-run, so check all four tarballs (`pack.sh --binaries --dry-run`) before the first publish.
4. Smoke-test the published version on each platform: `bun add -g @r5n/atlas@<version>` and `npm install -g @r5n/atlas@<version>`, then `atlas --version` and `atlas run -- true`.
5. Decide whether 0.9.0, the first Blood release, goes to `latest` straight away or first to `next`; 0.8.1 is the current `latest`.

## Sisyphus

Sisyphus versions and tags the workspace packages under `packages/`. For `atlas/` it needs to:

- treat `atlas/` as the `@r5n/atlas` stone instead of `packages/atlas`: its changes are the commits that touch `atlas/`, `packages/atlas/CHANGELOG.md` moves to `atlas/CHANGELOG.md`, and its tag stays `@r5n/atlas@<version>`;
- bump the version in five places at once: `version` in `atlas/package.blood`, `version` in the four `atlas/npm/*/package.json` files, and the three `optionalDependencies` of `atlas/npm/atlas/package.json`; `pack.sh` fails on any mismatch;
- publish through the build matrix above instead of `bun run build` and `package:publish`, and record the four packages as one release;
- leave the platform packages out of its dependents graph: nothing in the workspace depends on them.

## CI

- The `Blood` job of `ci.yml` runs on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm`. After `tools/github/blood` it runs `blood check` and `blood lint` in `atlas/`, `sh atlas/scripts/test.sh`, `sh atlas/scripts/launcher-test.sh`, `sh atlas/scripts/build-release.sh` and `sh atlas/scripts/pack.sh --binaries <dir> --dry-run` on that release binary, and uploads the binary as the `atlas-<platform>` artifact, kept for seven days. A release job can build the same way and collect the three artifacts for `pack.sh --binaries`.
- `Ariadne Verify` re-runs the gates of a pull request's tasks, and the atlas tasks' checks call `blood`, `atlas/scripts/test.sh`, `launcher-test.sh` and `pack.sh`, so it installs Blood through the same action before it verifies. Its `ubuntu-latest` runner had glibc 2.43 and Clang 21 at the time of #209, and the atlas checks pass there too.
- Once `@r5n/atlas` ships from `atlas/`, remove `packages/atlas`, its entries in the root `tsconfig.json` references and the root scripts `atlas` and `atlas:dbg`, and point the repository guide at `atlas/`.
