# R5N Tools - Agent Guidelines

`tools/` is the private `@r5n/tools` workspace in the CLI monorepo. The root `AGENTS.md` applies here. This is an ordinary tracked directory; the old submodule entry does not manage it.

## Commands

Run these from the repository root:

| Task | Command |
|------|---------|
| Type-check tools and their tests | `bun check -p tools` |
| Test the builder and scripts | `bun test tools --timeout 30000` |
| Check formatting without writing | `bun biome check tools` |
| Check tracked TypeScript file sizes | `bun run lint:size` |

## Structure

- `builder/index.ts`: shared Bun builder, type-check gate, CLI shebang without `.env` autoloading, and bundle size and startup budgets. CLI packages import `@r5n/tools/builder` and bundle their runtime dependencies. The builder times `<cli> --version` and reads its peak RSS through `builder/startup-probe.ts`, a probe process that it starts fresh. On Linux a child's `ru_maxrss` includes the peak memory of the process that spawned it, so a measurement taken from the builder itself, after type-checking and bundling, would charge the builder's memory to the CLI. Linux's `ru_maxrss` also counts the shared libraries and page cache that the CLI maps, which macOS reports differently, so the same bundle reads higher there (ariadne: 51.8 MB on Linux x64, 31 to 34 MB on macOS). `startupRssBudgetMb` therefore adds `LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB` (12 MB) to a package's `maxRssMb` on Linux only, so a 48 MB budget is 60 MB there and stays 48 MB elsewhere, and the failure message names the budget it applied. The probe runs the CLI 7 times per round and, right before each run, times `builder/startup-reference.ts`, which only starts Bun and prints a version. The builder judges the fastest CLI run rather than the median: startup noise (scheduling, a cold page cache, another package's build) only ever adds time, so the minimum is the run that noise disturbed least, and a median would carry the noise into the verdict. More samples cannot help when the whole runner is slower for a job: on 2026-12-23 CI's macOS runner measured ariadne at best 64.0 ms and 75.8 ms over 25 runs in two jobs, with atlas, hydra and sisyphus slower by the same factor, against 40 to 58 ms in other jobs. `startupTimeBudgetMs` therefore scales `maxStartupMs` by the host's speed against the reference Bun startup, `REFERENCE_BUN_STARTUP_MS` (12 ms, the fastest reference run of CI's macOS runner in a fast job): the time budget is `maxStartupMs × max(1, fastest reference run / 12 ms)`, so a host where Bun alone takes 19.2 ms allows ariadne 96 ms, a faster host never gets less than the package's budget, and a CLI that grows slower relative to Bun itself fails on any host. The build log prints the reference figure and the applied budget, and the failure message names both. While the fastest run is over the scaled budget the builder measures again, up to 5 rounds a second apart.
- `scripts/publish-manifest.ts`: the shared publish-manifest implementation used by `prepare-publish.ts` and the Sisyphus release. `renderPublishManifest` resolves workspace and catalogue dependencies, drops `devDependencies` and keeps the original indentation; expected failures throw `PublishManifestError` with a `hint`. It must not import `@r5n/cli-core`, which depends on this workspace.
- `scripts/publish-package.ts` and `package-artifact.ts`: verify committed source, prepare an immutable tarball, restore the manifest and publish that artifact. Use the package's `package:dryRun` or `package:publish` script.
- `scripts/check-file-size.ts`: run from the repository root, it lists tracked files with `git ls-files` and fails on any `.ts` or `.tsx` file over 1000 lines, naming each one with its line count. The root `lint:size` script and the CI lint job run it. Like `publish-manifest.ts`, it must not import `@r5n/cli-core`.
- `github/setup/action.yml`: composite action for Bun setup and frozen dependency installation.
- `github/blood/action.yml` and `install.sh`: composite action that installs the Blood toolchain pinned by `toolchain` in the `package` input (default `atlas/package.blood`). `install.sh` downloads the platform archive from the `anomalyco/blood` release with `curl`, checks it against the SHA-256 pinned in the script before extracting, and lays out `~/.blood` as Blood's own installer does; the action caches `~/.blood` with `actions/cache` by version and platform unless `cache` is `false`, reuses a restored toolchain only when its recorded digest is the pin, and on Linux checks for `script` and Clang 16 or later. Moving the toolchain means adding the new archives' digests to `install.sh` (from the release's `SHA256SUMS.txt`); `scripts/blood-install.test.ts` runs the script with a stand-in `curl`.
- `scripts/release-units.ts`: the release workflow's view of the release units in `.sisyphus/config.json`. `plan` writes the released units and their binary jobs to `$GITHUB_OUTPUT`; `verify <artifacts> <binaries> <commit>` checks each downloaded binary's sidecar against the release commit and its SHA-256 and copies the binaries into one directory for `SIS_PREBUILT_DIR`. Node built-ins only.
- `scripts/npm-bootstrap-placeholder.ts`: reserves a new `@r5n/` package name for trusted publishing with a deprecated `0.0.0` under the `bootstrap` dist-tag and prints the trusted-publisher settings; `.github/AGENTS.md` says when a person runs it.
- `biome.json` and `typescript/base.json`: shared formatting, lint and strict TypeScript configuration.

## Custom Checks

The root `.argus/config.json` holds the repository's argus review questions. They encode the root `AGENTS.md` rules that a model can judge: error context, magic literals, early returns, naming, ownership, JSON stdout discipline, prompt guards, command help, runtime validation, exit ownership, subprocess results, no comments, file size, test isolation and cleanup, public-boundary and meaningful tests, and regression tests for fixes and changes. Their answers are review leads, not verified defects; Biome and `bun run lint:size` own the rules that a program can decide.

- `bun argus run --dry-run --base <rev>` previews a diff's checks and request count without a model call or credentials. `bun argus run --base <rev> --only <globs>` asks the model and needs credentials. A first full run is about 11,000 requests, so scope runs with `--only` and rely on the cache.
- Keep one context mode per group: `class` for methods, `target` for files and `references` for classes, tests and changes. A question with another mode or its own `contextFiles` leaves its group's batch and adds paid requests.
- Never run `argus config preset all`, which adds the `comment-contradictions` and `contract-explanations` presets that the no-comments rule keeps out. Argus writes its config without Biome's formatting, so run `bun lint` after any `argus config` edit.
- Argus keeps its state (`cache`, `reports`, `reviews`, `verifications`) beside the config. `.gitignore` ignores it, as Ariadne's argus-backed review requires, and keeps `config.json` tracked. Like any ignored file, the state blocks `package:dryRun` and `roll --npm`.
- Argus lists a file that its grammar rejects under `skipped` and gives it no checks, while the rest of the plan goes on. The config excludes `packages/ariadne/src/services/sleep-rehearsal.ts`, which the TypeScript grammar rejects; exclude any other such file until argus parses it.
- `tools/biome.json` rejects `zod` and every `zod/...` subpath through `noRestrictedImports`, in source and test files alike. Biome's `patterns` never match a `require(...)` call, so only the listed entry points (`zod`, `zod/mini`, `zod/v3`, `zod/v4`, `zod/v4-mini`, `zod/v4/mini` and `zod/v4/core`) also fail as a `require`. `scripts/biome-rules.test.ts` pins both restrictions.

## Conventions

Use Bun for scripts and tests. Biome owns formatting and import order: two spaces, 120 columns, double quotes and semicolons. Prefer named exports and explicit return types on public APIs. Add no comments unless requested.

Tests live beside builder and script modules. Publishing tests use real Git repositories and npm subprocesses; preserve source-integrity checks and cleanup. Both npm 11 and npm 12 JSON output shapes are supported. Use fixture directories outside the checkout and remove them after each test.
