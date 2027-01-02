# Scripts - Agent Guidelines

The root [`AGENTS.md`](../AGENTS.md) applies here. What more than one package needs to be built, tested, packed and released stands here once; a script that only one package needs stays in `pkg/<package>/scripts/`. The programs are shell scripts with jq. JavaScript runs only where a test needs a server for npm, and perl where text needs Unicode.

## Root package

- `package.json` holds the released `@r5n/argus`, `@r5n/ariadne` and `@r5n/sisyphus` that work on this repository, and lefthook. Move a pin with `npm install --save-exact <name>@<version>` after a release.
- `workspaces` names `pkg/*`, where no directory has a `package.json` of its own: sis refuses a repository without workspaces, and the release units in `.sisyphus/config.json` are all that it finds.
- npm runs the install script of lefthook only (`allowScripts`). It writes the git hooks, which all worktrees of a clone share, and lefthook rewrites them from whichever checkout ran last.

## Programs

- `test.sh <package> [-k <area>:]` builds a package and runs its tests with that program; `--part <i>/<n>` runs every n-th of them, for CI; `test.sh repository [<name>...]` runs the tests below.
- Long property runs: `sh scripts/test.sh <package> -k <area>: --fuzz 120s` fuzzes the seeded tests of that area for the given time and prints the cases that ran; run one package at a time. The script leaves `--all-reaching` off for `--fuzz`, `--replay`, `--seeds` and `--seed`, which Blood refuses to combine with it.
- `build-release.sh <cli> <file> [--static]`, `pack.sh <cli>` and `launcher-test.sh <cli>`: the packaging of every CLI. `build-release.sh --static` builds the static musl program of the host's architecture on Linux, with the same flags and budget. `pkg/<cli>/release.conf` sets `bin`, `title`, `reports` (what `--version` prints before the version), `budget` (bytes), `readme`, `extras` (more files for the launcher package, each `<file>` or `<file>:<place>`) and, for a CLI with C sources of others, `notices` (their licences). The Linux platform packages carry both the glibc and the static musl program; `pack.sh` refuses a static program with `PT_INTERP` and a glibc one without it. A CLI with a launcher of its own, as ariadne has, has a `scripts/launcher-test.sh` of its own, which `launcher-test.sh` then starts.
- `install-blood.sh` installs the toolchain that `workspace.blood` pins, for people and for `.github/actions/blood`. It checks the archive against the SHA-256 that it holds before it unpacks it, and reuses a toolchain only when its recorded digest is that one. To move the toolchain, replace the digests (from the release's `SHA256SUMS.txt`) and run `blood pkg update` in `pkg/sisyphus/` and `pkg/ariadne/`.
- `notices.sh` writes `BLOOD_NOTICES.md`, the licences of the Blood library in every binary and of musl in the static Linux programs, from the pinned toolchain. Run it when you move the toolchain; CI runs it with `--check`.
- `release-units.sh`: the release workflow's view of the units in `.sisyphus/config.json`. `plan` writes the released units and one binary job per platform to `$GITHUB_OUTPUT`; `verify <artifacts> <binaries> <commit>` checks each binary against the release commit and its SHA-256, copies them into one directory, and prints one `::error` line for each that fails.
- `ci-passed.sh <commit>` waits until CI has passed on the files of that commit. The release calls it in place of tests of its own.
- `cancel-waiting-releases.sh <commit>` cancels the release runs that wait for their approval and whose packages the release of that commit all holds. A run that publishes, or that alone holds a package, is left alone.
- `file-size.sh` fails on a tracked `.blood`, `.sh`, `.js` or `.mjs` file over 1000 lines, except files that `.gitattributes` calls `linguist-generated`.
- `contract.sh <cli>` writes `pkg/<cli>/contract.json` from the built program's `--help --json`, the one way in which it starts the program, and from the `_tag` values in the CLI's and `clikit`'s sources; `--check` prints each `added`, `removed` or `changed` difference and fails when the file is not current; `--against <git-ref>` classifies the change since that ref, exits 1 for `breaking`, and treats a removed command that became a retired path as `compatible`. It needs the built program from `sh scripts/test.sh <cli>` and jq.
- `pack-stand-ins.sh <directory>` packs all packages of all CLIs with stand-in programs, and `install-test.sh <directory>` installs them and starts every command. Neither needs a toolchain of Blood.
- `stand-ins.sh`: the synthetic ELF header and the C stand-in source that `pack-stand-ins.sh`, `npm-fixture.sh` and the packaging tests source.
- `perf.sh <before> <after> [<cli>]` compares two directories of the five programs on start-up and one workload each, with fixtures generated below a temporary directory, and prints the median time and peak memory in one table. The runs of the two alternate. It decides nothing, and CI does not run it: the times of a shared machine are noise.
- `npm-fixture.sh`, `registry.js` and `at-terminal.sh`: for tests that install packages. An npm with a home of its own, a registry on the loopback address that serves a directory of tarballs, and a terminal that types an answer.

`.github/actions/setup` is `npm ci` for CI, repeated when it hangs.

## Tests of the repository

`test.sh repository` runs every `tests/<name>-tests.sh`, or those that you name. Each sources `tests/testing.sh`, which gives it a directory and a home of its own, takes the variables of agents, runners and tokens out of the environment, and lets git read local files only.

| Name | Guards |
|------|--------|
| `release-units`, `file-size`, `ci-passed`, `cancel-waiting-releases` | the programs above |
| `contract` | `contract.sh` with a stand-in program: writing and checking the file, added and removed options, a command moved to a retired path, a changed alias, and a removed tag |
| `perf` | `perf.sh`'s table, fixtures, temporary home and refusals, with stand-in programs |
| `ci-workflow`, `release-workflow`, `ariadne-verify` | triggers, rights, order and pins of the workflows, and the scripts of their steps, which run in a fixture as GitHub runs them |
| `blood-installer` | `install-blood.sh` with a stand-in for `curl` |
| `packaging` | the launchers, manifests, versions and schema addresses of the five CLIs, the digests of the generated tables of ariadne, and that ariadne waits and writes through its `platform/` |
| `documents` | links and headings (`tests/links.pl`), retired commands, and what the guides must say |
| `argus-questions` | the questions in `.argus/config.json`, and a dry run over this repository |
| `pinned-tools` | that `npm ci` installed the pinned programs, and that sis sees the five units |

- Any test that writes checks inside the writing script that the place lies in its fixture: use `place` of `testing.sh`.
- Break a workflow on purpose in a copy when you change its test: a check that finds nothing also passes.

## Custom Checks

The root `.argus/config.json` holds the questions that argus asks about this repository: accurate names, the preset `blood`, meaningful tests, and regressions in a change. Their answers are review leads, not verified defects.

- `npx argus run --dry-run --base <rev>` counts a diff's checks and requests without a model or credentials. `npx argus run --base <rev> --only <globs>` asks the model. A first full run is about 13,000 requests, so name the files with `--only`; answers are cached.
- Give every question an `include`, and leave `*_tests.blood` out of the questions about functions; the preset does not, so `argus config preset blood` refuses to add them again.
- Keep one context mode per group: `class` for methods and `references` for classes, tests and changes. A question with another mode adds paid requests.
- Never run `argus config preset all`: it adds questions that ask for comments.
- Argus keeps its state beside the config. `.gitignore` ignores it, as the review of ariadne requires; like any ignored file it blocks `sis roll --npm`.
- Argus lists a file that its grammar rejects under `skipped`. Exclude such a file until argus parses it.
