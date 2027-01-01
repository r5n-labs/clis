# Releasing atlas

`@r5n/atlas` is the release unit `atlas` of `.sisyphus/config.json`: four npm packages that always have the same version and are published together. Merging the release PR releases it with the other packages, and nobody publishes it by hand.

## Packages

`@r5n/atlas` follows esbuild: a main package and one package per platform, which the main package lists as `optionalDependencies` at exactly its own version. npm installs only the platform package whose `os` and `cpu` match the machine.

| Package | Directory | Selected by | Payload |
| --- | --- | --- | --- |
| `@r5n/atlas` | `pkg/atlas/npm/atlas` | `os` darwin or linux | `bin/atlas`, a POSIX `sh` launcher; README, LICENSE |
| `@r5n/atlas-darwin-arm64` | `pkg/atlas/npm/atlas-darwin-arm64` | darwin, arm64 | `bin/atlas`, the macOS arm64 binary; README, LICENSE, BLOOD_NOTICES.md |
| `@r5n/atlas-linux-x64` | `pkg/atlas/npm/atlas-linux-x64` | linux, x64 | `bin/atlas` and `bin/atlas-static`, the Linux x64 programs; README, LICENSE, BLOOD_NOTICES.md |
| `@r5n/atlas-linux-arm64` | `pkg/atlas/npm/atlas-linux-arm64` | linux, arm64 | `bin/atlas` and `bin/atlas-static`, the Linux arm64 programs; README, LICENSE, BLOOD_NOTICES.md |

Every program that the launcher starts costs about as much time as Atlas itself, so where npm and Bun put the packages it starts none: it knows their links, tells the platform by a glibc or musl loader or by a directory of macOS, looks for the platform package in its own `node_modules` and then, where another version can stand, beside its own package, and `exec`s its `bin/atlas` or `bin/atlas-static`. With glibc's loader it starts `bin/atlas`, and without it `bin/atlas-static`. Where musl's loader is a file and not a link, musl is the libc of the system, so Alpine gets the static program with `gcompat` too, and Debian or Ubuntu with the `musl` package keeps the faster one of glibc. Behind any other link it starts only `readlink`. When the chosen program is not there in an older platform package, it reports the package as not installed. When the package is not there, it maps `uname -s` and `uname -m` to a platform (a shell that Rosetta translates reports `x86_64`, and `sysctl.proc_translated` tells it from an Intel Mac) and finds the package in the nearest `node_modules/@r5n/` from its own directory up to the root, as Node resolves a package and where an installer may hoist it. After `exec` the binary has the launcher's PID, so callers, process groups, signals and exit codes reach Atlas directly, which `atlas run`'s signal forwarding needs. On a system without a binary, Windows and Intel Macs included, it exits 1 and names the supported platforms. There is no postinstall script, because npm with `--ignore-scripts` and some other package managers by default run none.

The platform packages declare no `bin`, so installers do not set the executable bit for them; the tarball's mode does. `pack.sh` checks that `bin/atlas` is 0755 in every tarball and `bin/atlas-static` in the Linux ones, and the `Integration Tests` job of CI installs the packed packages of every CLI with npm and starts their commands (`scripts/install-test.sh`).

## Building the binaries

Build each binary natively with the pinned toolchain:

```sh
sh scripts/build-release.sh atlas "$RUNNER_TEMP/atlas-<platform>"
sh scripts/build-release.sh atlas "$RUNNER_TEMP/atlas-<platform>-static" --static
```

`build-release.sh` refuses any Blood but the `toolchain` that the root `workspace.blood` pins (0.0.30) and builds with `--release --opt s --lto full`.

The `--static` flag builds the musl program of the host's architecture on Linux only, with the same flags and the same budget; it needs `musl-dev`, or `BLOOD_MUSL_SYSROOT` naming a musl sysroot.

### CPU, glibc and musl

On Linux x64 the script sets `BLOOD_CPU=generic` for both Linux programs, which Blood documents for building for older CPUs, because Blood's default there is x86-64-v3 and a binary with AVX2 dies with an illegal instruction on a CPU without it. The other platforms keep Blood's default: on Linux arm64 that is Armv8.2 with dot product.

The glibc program needs glibc 2.36 or later. `objdump -p <binary>` lists the symbol versions it links against: on both architectures the highest are `GLIBC_2.34` and `GLIBC_ABI_DT_RELR`, which glibc has provided since glibc 2.36. An older glibc is not supported. The [README](../../pkg/atlas/README.md#install) states both limits, so check them again after moving the toolchain or a runner image.

The static program links musl 1.2.4 statically and has no interpreter. It runs on Alpine and other musl-based Linux, and where no glibc loader exists. The static program is slower at heavy work than the glibc program.

### Runners

| Platform | Runner | Needs |
| --- | --- | --- |
| `darwin-arm64` | macOS 15 or later, arm64 | Blood 0.0.30, Xcode command line tools (Apple Clang 17 or later) |
| `linux-x64` | Linux x64 with glibc or musl | Blood 0.0.30, Clang 16 or later, `musl-dev` for the static program |
| `linux-arm64` | Linux arm64 with glibc or musl | Blood 0.0.30, Clang 18 or later, `musl-dev` for the static program |

Cross-building does not work with Blood 0.0.30: `blood build --target x86_64-unknown-linux-gnu` or `aarch64-unknown-linux-gnu` on macOS compiles, then fails to link because it hands GNU linker options (`--hash-style=gnu`, `--gc-sections`, `-dynamic-linker`) to Apple's `ld`. Each platform needs its own runner. The composite action `.github/actions/blood` installs Blood there: it downloads the release archive for the runner's platform, checks it against the SHA-256 pinned in `scripts/install-blood.sh` before extracting it, checks that `blood --version` reports the `toolchain` of the root `workspace.blood`, caches `~/.blood` by version and platform, and on Linux makes sure `script`, `musl-dev` and Clang 16 or later, 18 on arm64, are there. The release workflow uses the same action, without its cache.

Run the Blood suite on each runner before packing: `sh scripts/test.sh atlas`, then `sh scripts/launcher-test.sh atlas`. The signal and terminal tests need the system `script` command (util-linux on Linux), `sh`, and a PID 1 that reaps orphaned processes. GitHub's runners have one; in a container, start it with `docker run --init`, or the two `run:signal` tests that wait for an orphaned subprocess to go away fail, because the orphan stays a zombie that `kill(pid, 0)` still finds.

### Size budget

| Binary | Size |
| --- | --- |
| macOS arm64, `build-release.sh` on `macos-15` | 785,663 bytes |
| Linux x64, `build-release.sh` on `ubuntu-24.04` (glibc 2.39, Clang 18.1.3) | 903,616 bytes |
| Linux arm64, `build-release.sh` on `ubuntu-24.04-arm` (glibc 2.39, Clang 18.1.3) | 764,696 bytes |

These sizes come from pull request #227, the first with `BLOOD_CPU=generic` on x64, when the script still built with `--opt z`; `--opt s` adds about a third. The `Blood` job of `ci.yml` writes the current glibc and static sizes to its summary.

`pkg/atlas/release.conf` holds the budget, 1.5 MB (1,572,864 bytes). `build-release.sh` fails when either program exceeds it, naming the size and the budget, and the release plan reads the same line, so the CI job, `pack.sh` and a release job share it.

## Packing

To pack by hand, collect the five binaries, named `atlas-darwin-arm64`, `atlas-linux-x64`, `atlas-linux-x64-static`, `atlas-linux-arm64` and `atlas-linux-arm64-static` in one directory, then run on any of the platforms:

```sh
sh scripts/pack.sh atlas --binaries "$DIR" --dry-run
sh scripts/pack.sh atlas --binaries "$DIR"
```

`pack.sh` checks that `pkg/atlas/package.blood`, the four package.json files and the optional dependency versions agree; checks each binary's header (Mach-O arm64, ELF x86-64, ELF AArch64) against its name; refuses a static Linux program that has a `PT_INTERP` program header and a glibc one that has none; runs `--version` of both Linux programs on the host platform and compares it; stages the packages under `pkg/atlas/.build/npm/`; and checks every tarball's file list and the 0755 mode of both Linux programs. Without `--dry-run` it needs all five binaries and writes the tarballs to `pkg/atlas/.build/npm/tarballs/`. It reads `npm pack --json` with `node`, which npm needs anyway, and never publishes.

## Versions

Sisyphus treats the unit as one package named `@r5n/atlas`, with the changelog `pkg/atlas/CHANGELOG.md`. Every commit that touches a file under `pkg/atlas/` counts towards its next version. `sis roll` writes the version into these places and refuses to start when they do not agree:

- `version` in the four `pkg/atlas/npm/*/package.json` files, and the three `optionalDependencies` of the launcher package;
- the files under `versionFiles`: `version` in `pkg/atlas/package.blood`, and `VERSION` in `pkg/atlas/src/cli/spec.blood`, which `atlas --version` prints.

`sh scripts/test.sh repository packaging` fails when another file under `pkg/atlas/`, Markdown, tests and scripts aside, holds the version, or when a declared file has moved. `pack.sh` checks the result once more by running the binary.

## Publishing

`release.yml` does all of it once the release PR is merged; the [CI and release guide](../../.github/AGENTS.md#releases) describes its jobs.

1. The `binaries` job builds each platform's binary on its own runner from the release commit, and records its SHA-256. The tests have run in CI on the same files, which the job `CI has passed` checks.
2. The `release` job, in the `release` environment, checks the digests and puts the binaries into the directory that `SIS_PREBUILT_DIR` names. Sisyphus runs the unit's `prebuilt` command, which is `pack.sh --binaries "$SIS_PREBUILT_DIR"`.
3. Sisyphus publishes the platform packages in the order of `members` and `@r5n/atlas` last, with npm trusted publishing. A published launcher package must never point at platform versions that are not on the registry, because the install would succeed without a binary and the launcher would report the package as missing.
4. npm attaches a signed provenance statement to every published package, because `release.yml` sets `NPM_CONFIG_PROVENANCE: "true"` on the step that runs `sis roll`. Provenance needs the public repository and `repository.url` in every published manifest, which the packages declare as `git+https://github.com/r5n-labs/clis.git`. Sisyphus passes the variable to `npm publish --ignore-scripts` on the packed tarball, which still attests. A person checks the signatures and provenance attestations of installed packages with `npm audit signatures`.

A failed binary build publishes nothing; re-run the failed jobs. A release goes to the npm tag `latest`, because `tag` in `.sisyphus/config.json` says so. Afterwards, smoke-test the published version on each platform: `npm install -g @r5n/atlas@<version>`, then `atlas --version` and `atlas run -- true`.

A new platform package needs its name on npm and a trusted publisher on npmjs.com before its first release, a member in the unit before the launcher, a mapping in the launcher and in `scripts/pack.sh`, and a runner in `scripts/release-units.sh`.

## CI

The [CI guide](../../.github/AGENTS.md#ci) lists every job of `ci.yml`. For atlas they do this:

- `Type Check` and `Lint` run `blood check` and `blood lint` at the repository root, which covers every member.
- `package-tests` runs `sh scripts/test.sh atlas` on `macos-15`, `ubuntu-24.04` and `ubuntu-24.04-arm`.
- `Blood` runs on the same runners. It runs `sh scripts/launcher-test.sh atlas` and `sh scripts/build-release.sh atlas`, builds the static Linux program with `--static` on Linux, writes both sizes to its summary, then runs `sh scripts/pack.sh atlas --binaries <dir> --dry-run` on those release binaries and uploads them as the `atlas-<platform>` and `atlas-<platform>-static` artifacts, kept for seven days.
- On `ubuntu-24.04` it runs the release binary under `qemu-x86_64 -cpu qemu64`, a CPU without AVX, after showing that a binary built for Blood's default CPU fails there. `linux-launchers` installs the packed packages in an Alpine container and starts every command there.
- `Ariadne Verify` runs the checks of the pull request's tasks again. Those of atlas tasks call `blood` and the scripts above, so the job installs Blood and fetches the locked packages first.
