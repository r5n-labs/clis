# R5N Tools - Agent Guidelines

The root `AGENTS.md` applies here. The programs are shell scripts with jq. JavaScript runs only where a test needs a server for npm, and perl where text needs Unicode.

## Root package

- `package.json` holds the released `@r5n/argus`, `@r5n/ariadne` and `@r5n/sisyphus` that work on this repository, and lefthook. Move a pin with `npm install --save-exact <name>@<version>` after a release.
- `workspaces` names `packages/*`, which holds no package: sis refuses a repository without workspaces, and the release units in `.sisyphus/config.json` are all that it finds.
- npm runs the install script of lefthook only (`allowScripts`). It writes the git hooks, which all worktrees of a clone share, and lefthook rewrites them from whichever checkout ran last.

## Programs

- `scripts/release-units.sh`: the release workflow's view of the units in `.sisyphus/config.json`. `plan` writes the released units and one binary job per platform to `$GITHUB_OUTPUT`; `verify <artifacts> <binaries> <commit>` checks each binary against the release commit and its SHA-256, copies them into one directory, and prints one `::error` line for each that fails.
- `scripts/npm-bootstrap-placeholder.sh`: reserves an `@r5n/` name for trusted publishing with a deprecated `0.0.0`. It deprecates only once npm shows the version, and leaves npm the terminal, without which npm does not wait for the second factor. `.github/AGENTS.md` says when a person runs it.
- `scripts/file-size.sh`: fails on a tracked `.blood`, `.sh`, `.js` or `.mjs` file over 1000 lines, except files that `.gitattributes` calls `linguist-generated`.
- `blood/build-release.sh`, `blood/pack.sh` and `blood/launcher-test.sh`: the packaging of every CLI, called through `<cli>/scripts/` with the directory of the CLI. Its `release.conf` sets `bin`, `title`, `reports` (what `--version` prints before the version), `budget` (bytes), `readme`, `extras` (more files for the launcher package, each `<file>` or `<file>:<place>`) and, for a CLI with C sources of others, `notices` (their licences).
- `blood/notices.sh`: writes `blood/BLOOD_NOTICES.md`, the licences of the Blood library in every binary, from the pinned toolchain. Run it when you move the toolchain; CI runs it with `--check`.
- `blood/pack-stand-ins.sh <directory>` packs all packages of all CLIs with stand-in programs, and `blood/install-test.sh <directory>` installs them and starts every command. Neither needs a toolchain of Blood.
- `blood/npm-fixture.sh`, `blood/registry.js` and `blood/at-terminal.sh`: for tests that install packages. An npm with a home of its own, a registry on the loopback address that serves a directory of tarballs, and a terminal that types an answer.
- `github/setup`: `npm ci` for CI, repeated when it hangs.
- `github/blood`: installs the toolchain that `workspace.blood` pins. `install.sh` checks the archive against the SHA-256 that it holds before it unpacks it, and reuses a cached toolchain only when its recorded digest is that one. To move the toolchain, replace the digests (from the release's `SHA256SUMS.txt`) and run `blood pkg update` in `sisyphus/`.

## Tests

`scripts/test.sh` runs every `scripts/<name>-tests.sh`, or those that you name. Each sources `scripts/testing.sh`, which gives it a directory and a home of its own, takes the variables of agents, runners and tokens out of the environment, and lets git read local files only.

| Name | Guards |
|------|--------|
| `release-units`, `npm-bootstrap-placeholder`, `file-size` | the programs above; `scripts/placeholder-registry.js` answers npm |
| `ci-workflow`, `release-workflow`, `ariadne-verify` | triggers, rights, order and pins of the workflows, and the scripts of their steps, which run in a fixture as GitHub runs them |
| `blood-installer` | `github/blood` with a stand-in for `curl` |
| `packaging` | the launchers, manifests, versions and schema addresses of the five CLIs, the digests of the generated tables of ariadne, and that ariadne waits and writes through its `platform/` |
| `documents` | links and headings (`scripts/links.pl`), retired commands, and what the guides must say |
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
