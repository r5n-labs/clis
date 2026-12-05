# @r5n/tools

## 🐛 0.5.6 (2026-12-05)

### 🪨 Bug fixes

- [`ebc03e1`](https://github.com/r5n-labs/clis/commit/ebc03e1) fix: repair what the first Linux test run found (#149)
  <details>
  <summary>Details</summary>

  Run the test suite on Linux in CI and fix what it found.
  
  - core: finish an interactive menu cleanly when its terminal goes away.
  - ariadne: allow a hooked command to write to its own output streams.
  - hydra: report toolchain findings in the same order on every file system.
  
  The other failures were test assumptions. The launcher check gains one more Bun release and a behavioural test.
  </details>

## 🐛 0.5.5 (2026-12-05)

### 🪨 Build

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

## 🐛 0.5.4 (2026-12-05)

### 🪨 Refactoring

- [`ff78dbc`](https://github.com/r5n-labs/clis/commit/ff78dbc) refactor(core): shrink core, atlas and tools (#138)
  <details>
  <summary>Details</summary>

  * test(core): pin the basic colour fallback on a terminal Bun cannot colour
  
  Bun.color returns an empty string for the ansi format when TERM is unset or
  dumb and FORCE_COLOR is absent, and core then uses its own sixteen-colour
  table. Nothing exercised that path, so shrinking the colour module could have
  changed the codes unnoticed. Run the help in a pseudo terminal with TERM=dumb
  and assert the basic codes.
  
  * refactor(core): shrink the colour module to the keys the CLIs use
  
  The module generated bright and background variants for nine colours through
  three reduce builders, a bright-colour map and a validity check on Bun's own
  named-colour output. The repository only uses eight foregrounds, five
  decorations and bgCyan, and type checking shows no other key is read. Keep
  Bun.color first so truecolour terminals still get their own codes, with one
  sixteen-colour table for terminals Bun cannot colour; the output of every
  remaining key is unchanged in every environment checked.
  
  * refactor(atlas): decode dotenv escapes with replace calls
  
  Two character loops and a one-case lookup function decoded double-quoted
  escapes and the escaped dollar. A single replace with one escape table does
  the same: a backslash pair is consumed left to right, an unknown escape and a
  trailing backslash stay literal. Parsing 3.3 million generated values through
  parseDotenv gave identical results before and after.
  
  * refactor(tools): prepare one package per prepare-publish run
  
  Every package script passes a single '.', yet the script looped over any
  number of packages with a memoised catalogue read, an error accumulator and a
  combined report. Prepare the one package directly and print the same lines
  for the supported case. A second package argument is now rejected, so nothing
  that used to be prepared can silently be skipped.
  
  * refactor(tools): share one path containment predicate
  
  Five checks in the package and npm pack scripts each spelled the same
  three-way test for a path that leaves its base directory over three to six
  lines, and sisyphus kept a sixth copy as an export. Move the predicate to
  tools/scripts/path-escape.ts, use it at every site and re-export it from
  ReleaseSource so the sisyphus importers do not change. A table test pins the
  parent, parent-prefixed, absolute and look-alike cases.
  
  * refactor(core): build config errors in one helper
  
  The unreadable, save and load failures each constructed an Exit with the same
  tag, default exit code and cause option. One helper takes the message, hint
  and cause; messages, hints, tags and causes are unchanged. The two reads that
  merge the file over the defaults stay separate: load applies parse to a file
  it found but not to the defaults of a missing file, so sharing them would
  change what a strict config reports.
  
  * test(tools): pin that the builder bundles installed dependencies
  
  CLIs must ship as one file with no runtime dependencies, which the builder
  only guarantees when it is told to bundle packages. Build a fixture that
  imports an installed package and assert its code is in the output, so moving
  that choice into the builder's defaults cannot silently drop it.
  
  * refactor(tools): bundle packages by default and take numeric size budgets
  
  Every CLI build script passed packages: "bundle", so the builder defaults to
  it and the five scripts drop the line; the pinned fixture build keeps the
  default honest. The named size presets were used once, by atlas, which now
  declares its 100 KB limit as a constant like the other four. Remove the
  never-passed name option and the explanatory comment. The non-CLI build mode
  stays: the builder tests and other monorepos build without a banner.
  
  * test(tools): share the submodule and paused-preparation setups
  
  Two gitlink tests each built a dependency repository and added it as a
  submodule, and two interruption tests each created a marker directory, spawned
  the same preparation script and polled for the marker. Extract addSubmodule,
  preparationScript and startPausedPreparation; assertions and test names are
  unchanged, and breaking the interrupt restore or the gitlink check still fails
  the same tests.
  
  * test(atlas): build the unused CLI state config inside testContext
  
  No atlas command reads ctx.config, and ConfigManager does no I/O until first
  use, so each test passed a config that nothing touched. Let testContext supply
  an inert one and drop the stateConfig helper with its five call sites.
  
  * refactor(core): open the state config of a CLI that declares none
  
  Atlas, ariadne and argus each built a ConfigManager for a cli-state.json that
  no command reads or writes, and argus exposed its path as a test seam. Make
  config optional in defineCli when the configuration type is empty and open
  ~/.<bin>/cli-state.json lazily, as those three did; a configuration type with
  required keys still demands one at compile time. Delete the three
  constructions, the CLI_STATE_FILE constant and the argus statePath parameter.
  
  * refactor(core): share the command field list between the command types
  
  CommandShape and Command repeated nine identical readonly fields. Declare them
  once and add only what differs: the recursive subcommands element type and the
  run signature. The types are structural, so nothing changes for callers; the
  whole repository still type checks.
  
  * refactor(tools): remove the unused monorepo scaffolder
  
  Nothing in this repository calls setup-monorepo; only its own test ran
  it. Dropping the script, its package entry and its documentation removes
  about 380 lines that had to be kept in step with the tooling it copied.
  
  * fix(core): reject malformed colour codes from older Bun again
  
  Bun 1.3 writes the colour index of its sixteen-colour codes as a raw
  byte, which can be a tab or a line feed. The check that fell back to the
  basic code was dropped as dead because Bun 1.4.5 writes digits, but no
  published CLI declares a Bun floor, so older runtimes still run this.
  </details>

### 🪨 Tests

- [`0db36c6`](https://github.com/r5n-labs/clis/commit/0db36c6) test(tools): stop tests from reaching network git remotes (#137)
  <details>
  <summary>Details</summary>

  A release test that loses its working directory runs git, including a
  push, in the real repository. The preload now lets git use local paths
  only, and the two fixtures with a stand-in ssh open that transport in
  their own repository.
  </details>

## 🐛 0.5.3 (2026-12-03)

### 🪨 Refactoring

- [`de55a5b`](https://github.com/r5n-labs/clis/commit/de55a5b) refactor(tools): remove the unused builder README badge and entrypoint derivation (#131)
  <details>
  <summary>Details</summary>

  bunPackageBuilder carried two features that no caller reaches. All five
  package build scripts pass explicit entrypoints and none passes
  updateReadme, so the README size badge writer and the fallback that
  derived entrypoints from package.json (types for CLIs, exports[].bun
  otherwise) never ran, and no README in the repository holds a size badge
  for it to rewrite.
  
  entrypoints is now a required option, so a caller that forgets it fails at
  type check instead of falling into a guess. An empty list still stops the
  build with "No entrypoints provided for build". The unused imports and the
  manifest fields only the fallback read are gone, the badge test is deleted
  with the feature, and the tools guide and README no longer describe either
  option. All five CLI bundles build byte for byte as before.
  </details>

## 🐛 0.5.2 (2026-12-03)

### 🪨 Refactoring

- [`d7f973b`](https://github.com/r5n-labs/clis/commit/d7f973b) refactor(atlas): share test scaffolding and the core error helpers (#126)
  <details>
  <summary>Details</summary>

  * refactor(atlas): use the error code helpers from cli-core
  
  Atlas kept its own errorCode and hasErrorCode although cli-core now
  exports both. Every caller passes a Node.js or Bun system error, whose
  string code the core helper reads the same way, so the local copies
  only duplicated it.
  
  * refactor(atlas): stop exporting types that only their own module uses
  
  ExportReport, DiscoveredConfig, the three profile report types and the
  test helper's CliResult and SpawnOptions are named nowhere outside the
  file that declares them. Keeping them private narrows the module surface
  and removes false unused-export reports.
  
  * test(atlas): share fixture plumbing through one helper module
  
  The service tests kept private copies of writeJson and writeText and four
  versions of "run this and return what it threw", and every test rebuilt
  the same home and project paths and the same export config by hand. They
  now use the atlas test helper, which gains a synchronous twin of caught,
  and the cli-core test support for spawning, polling and temporary
  directories.
  
  The discovery tests check the thrown type with toBeInstanceOf(Exit),
  which their private captureExit used to enforce. config.test.ts and
  config-validation.test.ts keep their unresolved temporary roots: on macOS
  those paths run through the /var symlink, so the resolved directories of
  tempDirectoryFactory would stop them from showing that reported paths are
  not canonicalised.
  
  * test(atlas): merge the export permission and chmod failure pairs
  
  The no-force and force exports under a restrictive umask differed only in
  the force flag, and only the force test checked the written content. One
  table over both flags now checks content and mode for each. The two
  chmod failure tests built the same FileHandle prototype spy; a local
  failChmod does it once and hands back the restore. Both permission rows
  and both chmod tests still fail when writePrivateFile stops setting the
  mode.
  
  * test(tools): share the fake registry, fixture repository and process capture
  
  publish-package and publish-artifact each built the same fake npm
  registry, the five-line git init and commit sequence was written out
  four times, and six tests spelled out the same spawn and capture. They
  now come from tools/scripts/test-support.ts. Tools cannot import the
  cli-core test support because cli-core depends on tools, so this module
  keeps a small local copy.
  
  Both registry users now get the stricter environment publish-artifact
  already had (NPM_CONFIG_FORCE=false, inherited NPM_CONFIG_TAG removed);
  both only pin npm defaults, so no assertion depends on the change.
  </details>
- [`a6252ee`](https://github.com/r5n-labs/clis/commit/a6252ee) refactor(core): share error helpers and add a test-support subpath (#121)
  <details>
  <summary>Details</summary>

  Eleven package-local copies of `error instanceof Error ? error.message : ...`
  and six private `errorCode` variants with three different meanings exist across
  the CLIs, and the tests of every package rebuild the same process, git,
  temporary-directory and polling scaffolding (about 70 spawn sites and 80
  temporary-directory sites).
  
  `errorMessage`, `errorCode` and `hasErrorCode` become one documented contract
  in `@r5n/cli-core`: a code is returned only when it is a string, so a `null`
  or a non-error no longer throws behind a cast.
  
  `@r5n/cli-core/testing` carries `runProcess`, `runProcessSync`, `git`,
  `gitSync`, `initRepository`, `tempDirectoryFactory` and `until`. It lives
  outside `src`, is not exported by the package index, and a Biome rule rejects
  importing it from anything but tests, so no bundle can ship it.
  `tempDirectoryFactory` is deliberately not named `use*`, which Biome reads as
  a React hook.
  </details>
- [`0622664`](https://github.com/r5n-labs/clis/commit/0622664) refactor(tools): share the npm pack code with sisyphus (#122)
  <details>
  <summary>Details</summary>

  The publish script and the Sisyphus release each carried their own copy
  of the release-critical artifact code: running `npm pack --json`,
  checking the returned identity, keeping the tarball inside the
  destination directory, reading `package/package.json` back out of the
  tar archive and comparing it with the prepared manifest. Two copies of
  the code that guards what reaches npm can drift apart unnoticed.
  
  Move one copy into `tools/scripts/npm-pack-artifact.ts`, which uses plain
  errors and does not import `@r5n/cli-core`, and import it from both
  `package-artifact.ts` and Sisyphus's `npm-pack.ts`. Sisyphus already
  depends on `@r5n/tools/scripts`, so no dependency edge is added. Every
  check and error message is unchanged. Sisyphus keeps its own
  `canonicalizeJson` for plan hashing; the manifest comparison now uses
  the tools one on both sides.
  </details>

### 🪨 CI

- [`4e460af`](https://github.com/r5n-labs/clis/commit/4e460af) ci: repeat a dependency install that hangs (#118)
  <details>
  <summary>Details</summary>

  bun install 1.4.5 hung twice on 2026-12-03, in two of about thirty jobs: it
  printed "Resolved, downloaded and extracted [1]" and then nothing until the
  five-minute limit ended it. The install step retried only on an error, so a
  timeout failed the job before any test ran, and the cause stayed unfound.
  
  The step now retries on a timeout as well and gives one attempt two minutes.
  A normal install takes seconds, so a hung attempt costs two minutes, not
  five, and the next attempt runs on a fresh process.
  </details>
- [`9b0b0c1`](https://github.com/r5n-labs/clis/commit/9b0b0c1) ci: release on a push to develop so that the release environment can match its branch (#117)
  <details>
  <summary>Details</summary>

  The release job ran on pull_request: closed, where GITHUB_REF is
  refs/pull/<n>/merge. The release environment accepts only develop, so the
  first release after the environment was added was rejected before it started
  (nothing was published). Allowing refs/pull/*/merge would have let any pull
  request bring its own workflow file to the environment, leaving the reviewer
  as the only gate.
  
  The workflow now runs on a push to develop and its job only when the head
  commit starts with chore(release):, the same test that release-pr.yml uses to
  skip its own commits. The run has refs/heads/develop and the workflow file
  comes from the protected branch. Pushes that are not releases get a queue of
  their own, so they cannot displace a release that waits for approval, and a
  re-run no longer depends on a pull request.
  </details>

## 🐛 0.5.1 (2026-12-03)

### 🪨 Bug fixes

- [`833506c`](https://github.com/r5n-labs/clis/commit/833506c) fix(hydra): declare the repository that npm provenance checks (#115)
  <details>
  <summary>Details</summary>

  Hydra was the only published package whose manifest had no repository field.
  npm compares that field with the source repository of a provenance statement,
  so enabling provenance would have failed the hydra publish while the other
  four passed.
  
  A test now requires every published package to name this repository.
  </details>

### 🪨 CI

- [`6ea73dc`](https://github.com/r5n-labs/clis/commit/6ea73dc) ci: install Bun through the pinned setup-bun action (#114)
  <details>
  <summary>Details</summary>

  The setup action ran the installer that bun.sh serves at job time, so a change
  to that script reached every job, including the release job that holds the
  OIDC credentials. oven-sh/setup-bun is pinned to a commit, downloads the
  requested release and, with no-cache, never restores an executable that an
  earlier run saved.
  
  The release archive still comes from GitHub without a checksum check, as it
  did with the installer. Two tests fail on a downloaded installer or on a step
  that does not use the pinned action.
  </details>
- [`7b86df6`](https://github.com/r5n-labs/clis/commit/7b86df6) ci: pin every action to a commit, run the release in an environment and drop the manual release (#113)
  <details>
  <summary>Details</summary>

  npm trusted publishing checks the repository and the workflow file name,
  and the environment only when the publisher names one. It never checks the
  branch, so anyone who can run release.yml from any ref could publish. This
  makes the workflow ready for the rules that close that, which live in the
  repository and npm settings:
  
  - The release job runs in the "release" environment, so required reviewers
    and a deployment branch rule can be attached to it, and the OIDC token
    carries the environment for the npm publisher to require.
  - release.yml no longer has workflow_dispatch, so a release cannot be
    started by hand. A failed publish is recovered by re-running the run.
  - checkout, upload-artifact and download-artifact are pinned to the commits
    of v7.0.1, v7.0.2 and v8.0.2, which the moving major tags point at today,
    so the code that runs does not change. A test fails on any action that is
    not pinned to a full SHA, and Dependabot keeps the pins current.
  
  The guide lists the settings that remain.
  </details>
- [`2b1f02f`](https://github.com/r5n-labs/clis/commit/2b1f02f) ci: keep the release ledger as a run artifact instead of a cache (#109)
  <details>
  <summary>Details</summary>

  Every release starts as a pull_request closed run, and GitHub gives such a
  run a read-only cache scope: the "Save release state" step was denied with
  "cache write denied: token has no writable scopes". A publish that failed
  halfway therefore left no ledger for roll --resume, and the documented
  recovery, Re-run failed jobs, started from nothing.
  
  Artifacts have no such scope. The job now uploads the ledger as the
  sisyphus-release-state artifact, including hidden files because it lives
  under .git, and replaces it on every attempt. Attempts after the first ask
  for the artifacts of the same run and download the one that they find; a
  failure to list them stops the job instead of resuming from nothing.
  
  The ledger is no longer restored across runs. A restored ledger names the
  commit that roll --resume checks out and publishes, and an artifact that a
  later run could take from any other run of the repository could be written
  by any workflow with write access. Caches were kept apart by their ref
  scope; artifacts of the run itself are not.
  
  The GitHub template keeps the cache: download-artifact and upload-artifact
  v4 and later do not support GitHub Enterprise Server, which the template
  supports. Its tests now name the actions of each workflow separately and
  cover the new step with a stubbed gh, including the failure to list.
  </details>

## ✨ 0.5.0 (2026-12-01)

### 🪨 Features

- [`0c698fe`](https://github.com/r5n-labs/clis/commit/0c698fe) feat(sisyphus): describe every release and publish it through a reviewed pull request (#91)
  <details>
  <summary>Details</summary>

  * feat(sisyphus): describe every release in its commit and pull request
  
  The release commit subject joined the stone titles, so a release of seven
  packages read "Breaking changes; Breaking changes; Features; Bug fixes;
  Tests" and said nothing about what shipped.
  
  The subject template gains {versions} (name@version for up to three
  packages, public ones and the largest bumps first, then "+N more") and
  that is now the default. The body keeps the package list that release
  detection relies on and adds the changes grouped under the changelog
  headings, breaking changes first. A new release summary module builds the
  digest once, so the roll commit, the release PR title and commit, and the
  PR body cannot drift apart.
  
  The release PR body now opens with a plan table (old and new version,
  bump and why each package is released), then the changes by group with
  the BREAKING CHANGE notes, what the merge will do, and the stones. The
  branch commit carries the PR title and the same body, because GitHub
  squashes a single-commit PR under that commit's message.
  
  Release commits with the longer body are still skipped by
  version --from-commits, as are the old ones.
  
  * ci: release through a reviewable pull request
  
  Releases ran on every push to develop and bumped, tagged and published in
  one step, so nobody could see what a release contained before it shipped.
  
  release-pr.yml now keeps one release PR up to date from the conventional
  commits on develop. Its diff holds every version bump, changelog and
  archived stone, and its body holds the plan table and the changes by
  group. Merging it runs release.yml, which stays under its file name
  because npm trusted publishing is configured per workflow file. The job
  builds, lints and tests the merge commit, then publishes with
  roll --publish-only, which tags that commit and adds nothing to develop.
  
  The ledger cache is now keyed by the base branch because a merge_ref
  differs for every pull request. The release commit template changes to
  chore(release): {versions}; the old release(🎉): subject stays in the skip
  patterns so that the last release commit is not analysed again.
  
  * build(sisyphus): raise the size budget for the release summary
  
  The release summary module adds about a kilobyte to the single-file CLI,
  which was already at its budget, so the build failed in CI.
  </details>

## ✨ 0.4.0 (2026-12-01)

### 🪨 Breaking changes

- [`4fb7a03`](https://github.com/r5n-labs/clis/commit/4fb7a03) feat!: move every CLI to cli-core v1 (#78)
  <details>
  <summary>Details</summary>

  * build(tools): harden CLI builds, publishing and CI
  
  Built CLIs now start with `bun --no-env-file --config=/dev/null`, so a
  caller's .env files and a bunfig.toml preload in the current directory
  no longer run inside the tools. The builder measures --version startup
  time and peak RSS and fails a build that exceeds the package's budget.
  
  Publishing hashes tracked files in one batched git call that handles
  quoted paths, and an interrupt no longer lets the prepare step rewrite
  the restored manifest.
  
  CI tests a pull request's own head commit, including forks, and cancels
  superseded runs. The release workflow lints and tests before rolling and
  restores an unfinished release ledger on a later run of the same branch.
  
  * build(deps): update dependencies and declare them in a root catalog
  
  Every external package is now declared once, at an exact version, in
  the root workspaces catalog and referenced as `catalog:`, so workspaces
  cannot drift apart. Publishing already resolves `catalog:` to the
  catalogue version.
  
  Biome moves to 2.6.9, @clack/prompts to 1.9.0, @types/bun to 1.4.5,
  lefthook to 2.2.4, React to 19.3.1, web-tree-sitter to 0.27.2,
  tree-sitter-wasm to 2.0.4 and gettext-parser to 10.0.0. gettext-parser
  10 rejects unterminated strings itself, so its patch keeps only the
  Object.hasOwn guard for message IDs such as "constructor". Biome's new
  test-style rule keeps `test`, and two rules that only flagged deliberate
  table-driven tests and unrelated CSS selectors are off.
  
  The root scripts gain `ari` and `ari:dbg`, and `atlas` runs without
  loading the checkout's .env, as the installed binary does.
  
  * feat(core)!: replace the class API with defineCli and defineCommand
  
  Commands are plain values built by a per-CLI factory, so help, menus and
  a machine-readable self-description (`--help --json`) all come from one
  definition, and agents can discover every command without parsing text.
  
  `--json`/`-j` is global: stdout carries exactly one document, either the
  command's result or `{ error: { _tag, message, hint, exitCode, causes } }`,
  while logs, spinners, console output and stray writes go to stderr. A
  reader that closes the pipe early ends output quietly instead of
  crashing on EPIPE.
  
  Parsing is strict: unknown options, surplus positionals, repeated
  options, missing or malformed values and global-only flags combined with
  a command are usage errors with exit code 2. `passthrough` hands
  everything after the first operand to the command verbatim. Prompts
  refuse to wait without a terminal, `canPrompt()` exposes that check, and
  `cli.run()` never exits so tests can call it in process.
  
  ConfigManager reads its file lazily, changes only the key being set or
  deleted, and reports unreadable files as a tagged ConfigError.
  
  BREAKING CHANGE: AbstractCLI, AbstractCommand, CommandRouter and
  HelpFormatter are removed; per-command json options and -j/-h aliases are
  rejected at definition time.
  
  * feat(sisyphus)!: move to cli-core v1 and harden the release path
  
  Every command is now a defineCommand value with JSON output through the
  framework, so `sis <command> --json` always writes one document and
  usage errors exit 2. `sis roll --json` keeps the report shape the release
  workflow reads, written before any failure is raised.
  
  A broken or wrongly typed .sisyphus/config.json now stops the command
  with the file and key instead of silently falling back to defaults.
  `sis check` reports whether the pending stones form a releasable
  release, `sis pr --json` reports created, skipped, dry-run or declined
  with a reason code, and the generated CI templates branch on that status
  and pin the CLI version that generated them.
  
  release-pr builds from the base branch's config, records the cut commit
  as lastStone, stages relocated sisyphusDir and stonesPath, validates
  generated stones before writing them and restores the original branch
  on failure without cleaning untracked files. The release path fixes
  cover the ledger, resume and provider failures, registry prechecks,
  nested workspaces and provider errors that now carry their context.
  
  BREAKING CHANGE: per-command --json/-j options are replaced by the global
  flag; `init --default` loses -d and requires --force; `stone merge
  --delete` loses -d; setting flags on an existing config require --force.
  
  * feat(atlas)!: move to cli-core v1 and refuse untrusted configs
  
  init, export and profiles write one JSON document with --json, including
  failures, and usage errors exit 2. `atlas run` uses the framework's
  passthrough, so every token after the child command reaches the child
  unchanged, and it returns the child's code, 128 plus the signal, or
  127/126 when the command cannot run. Ctrl-C reaches the child once and
  other signals are forwarded.
  
  A discovered project config owned by another user or writable by
  everyone is refused unless its directory is listed in
  ATLAS_TRUSTED_DIRS. Secret or env-file values containing a NUL byte are
  rejected without being printed, and `KEY= # comment` reads as empty.
  
  BREAKING CHANGE: `profiles list --json` and `profiles show --json`
  return objects with layer and source details instead of bare values;
  JSON errors go to stdout as error documents.
  
  * feat(argus)!: move to cli-core v1, start faster and lock runs safely
  
  The single-file build embeds grammar WASM compressed with zstd and loads
  parsers lazily, cutting the bundle from 5.7 MB to 1.6 MB, peak startup
  RSS from 78 to 33 MB and --version from 47 to about 24 ms.
  
  The global --json flag covers init, check, run, verify, config show and
  the report retrieval commands; JSON output is a compact index without
  inline sources, and usage errors exit 2. run.lock is released on Ctrl-C
  and signals, a stale lock is taken over by exactly one process, and
  readers no longer race a running evaluation. Change reviews tolerate a
  baseline file with invalid syntax, unreadable paths produce a clear
  error, HTML reports are no longer world-readable, provider errors keep
  their detail and Retry-After is capped.
  
  BREAKING CHANGE: `report create --html` requires a path; use `argus report
  html` for the default location. The extra-argument positional is gone,
  so surplus arguments are usage errors.
  
  * feat(hydra)!: move Hydra 1.0 to cli-core v1 and make runner lifecycle safe
  
  Every Hydra 1.0 command, including the 0.x commands under `hydra
  legacy`, is now a defineCommand value built by createHydraCli, so
  parsing is strict, usage errors exit 2 and JSON output follows the
  framework contract. Startup failures render through renderFailure and
  honour --json.
  
  The 0.x audit fixes are carried into the legacy commands and providers:
  - runners start with an allowlisted environment, and a stale .pid needs
    start-time proof;
  - remove needs --yes off a terminal and gains --dry-run; update skips
    busy and unregistered runners; halt waits for the listener and worker;
  - registration and download failures name the runner, URL and output
    tail with tokens redacted;
  - doctor exits 1 on a failing check and looks each host up once;
  - recorded directories are guarded, cleanup --shared scans profile
    directories, and runner records are written under a lock.
  
  BREAKING CHANGE: usage errors, including a relative --home or
  HYDRA_HOME and prompts without a terminal, exit 2 instead of 1. `--json`
  is global: `host status` and `net verify` lose their own -j/--json, and
  --json on a command without JSON output exits 2. `legacy remove` needs
  --yes when it cannot prompt.
  
  * test(core): route help before a nested command that has operands
  
  Hydra relies on 'hydra --help pool add <name>' printing the command's help; keep that, and the same with a delimiter, pinned in the routing table.
  </details>

### 🪨 Features

- [`bf96b1d`](https://github.com/r5n-labs/clis/commit/bf96b1d) feat(ariadne): task contracts, gates and memory for coding agents (#79)
  <details>
  <summary>Details</summary>

  * feat(ariadne): add task contracts, gates and memory for coding agents
  
  Agents drift from what was agreed because nothing outside the model
  checks the work. Ariadne turns a task into a contract in
  .ari/tasks/<id>.md (scope, locked files, acceptance criteria mapped to
  checks, invariants and an attempt budget) and lets only the CLI decide
  whether a stage passes: it runs the checks itself and records evidence
  in a record agents never edit.
  
  Packs give the stages for basic, SDLC, TDD, bugfix, spec-driven,
  refactor and spike work. Memory stays small without a daemon or
  database: a journal per worktree, task notes and knowledge entries that
  `ari sleep` deduplicates, decays and keeps within budget, with `ari
  context` building a deterministic, budgeted context pack. `ari init`
  writes an agent-neutral loop into AGENTS.md, hook adapters enforce scope
  and locks for Claude Code, Codex CLI and Gemini CLI, and git hooks check
  scope before commits and replay gates before pushes.
  
  The package stays private until its first release.
  
  * docs: describe cli-core v1, the catalog and Ariadne
  
  AGENTS.md now documents the defineCommand pattern, strict parsing, the
  JSON output contract and exit codes, the root dependency catalog,
  Ariadne's layout, and how a new package gets its first release before
  trusted publishing can take over. The root README lists Ariadne and the
  shared --json and --help --json behaviour.
  
  * build(ariadne): publish the package to npm
  
  Ariadne is ready for outside testing, so it is no longer private. The
  READMEs install it from npm and keep the from-source route for
  unreleased changes.
  
  Trusted publishing cannot create a package, so the first version must be
  published by hand through package:publish and its trusted publisher
  configured before the next roll; AGENTS.md records that step.
  </details>

### 🪨 Bug fixes

- [`6794e41`](https://github.com/r5n-labs/clis/commit/6794e41) fix(ci): keep the release job's OIDC credentials out of the tests (#90)
  <details>
  <summary>Details</summary>

  The release job has id-token: write, so npm asked GitHub for a token in
  every publish test and 12 tests that check exact registry requests
  failed before the roll. Ordinary CI has no such permission and stayed
  green. The test setup now removes the variables, so the suite behaves
  the same everywhere.
  </details>
- [`e436b2d`](https://github.com/r5n-labs/clis/commit/e436b2d) fix(tools): measure startup again before a budget fails (#89)
  <details>
  <summary>Details</summary>

  A build fails when its CLI starts slower than the budget, but the five
  samples run within half a second while other packages build beside it.
  On a busy CI runner that failed @r5n/ariadne at 69.7 ms against 60 ms.
  The builder now samples again after a pause while the best time is over
  the budget, so short load passes and a slow CLI still fails.
  </details>

## 🐛 0.3.1 (2026-10-05)

### 🪨 Refactoring

- [`2ee0768`](https://github.com/r5n-labs/clis/commit/2ee0768) refactor(tools,sisyphus): share one publish manifest implementation
  <details>
  <summary>Details</summary>

  Sisyphus and the tools publish scripts kept identical copies of the workspace
  and catalogue resolution, which had started to drift. Keep one implementation
  in tools that raises a typed PublishManifestError with a hint, let Sisyphus
  convert it to Exit at its boundary, and test every contract once through the
  public entry points. prepare-publish now prints the hint for each failure and
  preserves the manifest indentation.
  </details>

### 🪨 Tests

- [`e671f21`](https://github.com/r5n-labs/clis/commit/e671f21) test(tools): drop an ignored-input case covered by stronger tests
  <details>
  <summary>Details</summary>

  The removed case cannot fail without the build-output or submodule cases
  failing as well.
  </details>

### 🪨 CI

- [`9f3c0a6`](https://github.com/r5n-labs/clis/commit/9f3c0a6) ci: persist the release ledger across release re-runs
  <details>
  <summary>Details</summary>

  The self-hosted fleet runs a re-run on any runner instance, so the ledger of a
  failed release was missing and the job started a new release. Reset local
  release state, restore the run's cached ledger and save it after the roll so
  re-running failed jobs resumes the same release.
  </details>

## ✨ 0.3.0 (2026-10-03)

### 🪨 Features

- [`991f08b`](https://github.com/r5n-labs/clis/commit/991f08b) feat(argus): add incremental reviews and harden CLI workflows (#43)
  <details>
  <summary>Details</summary>

  Add the private Argus CLI for incremental reviews of TypeScript, TSX,
  GDScript, Godot resources and gettext. Persist source evidence, evaluations,
  review snapshots and verdicts so cached results remain tied to the code
  under review. Bundle the parsers and portable HTML report in one executable.
  
  Preserve configuration and runner data across the shared CLIs. Harden
  Sisyphus commit analysis, previews, provider file discovery, publication
  manifests and ledger archival to prevent incomplete release plans and
  loss of existing state.
  
  Share npm output parsing and JSON update logic, and replace private-helper
  test seams with checks at command, child-process and publication boundaries.
  
  Validation: 1,698 tests pass with one conditional skip; all six CI checks,
  workspace type checks, lint, builds and copied-executable smoke checks pass.
  </details>

## 🐛 0.2.2 (2026-09-16)

### 🪨 Bug fixes

- [`eafb119`](https://github.com/r5n-labs/clis/commit/eafb119) fix(sisyphus): preserve release plans and reconcile interrupted publication
  <details>
  <summary>Details</summary>

  Keep prerelease graduation and dependency ordering consistent across previews, release PRs and archived plans. Reject invalid stones, tags, commit baselines and foreign PR URLs before they can produce incomplete releases. Recover interrupted pushes without overwriting divergent refs, validate immutable publication settings before external actions, and preserve local work during CI release preparation.
  </details>
- [`cb068b9`](https://github.com/r5n-labs/clis/commit/cb068b9) fix(tools): preserve setup state and immutable publication settings
  <details>
  <summary>Details</summary>

  Keep frozen lockfiles during retries, install setup dependencies before hooks run, and preserve existing workspace catalogues and scripts. Honour access and prerelease channels from packed manifests, keep dry runs offline, and make builder and packing failures deterministic and recoverable. Resume saved releases even after their pending stones have been archived.
  </details>
- [`2f45243`](https://github.com/r5n-labs/clis/commit/2f45243) fix(sisyphus): read the npm 12 pack and view document shapes
  <details>
  <summary>Details</summary>

  npm 12 changed `npm pack --json` from an array to an object keyed by
  package name, and `npm view <name@version> --json` from a single object
  to a one-element array. Both parsers assumed the npm 11 shape, so every
  pack guard and the started-publish reconciliation failed outright on a
  machine with npm 12, and the packed 16 MB zero-filled fixture tripped
  npm 12's tar decompression-ratio guard.
  
  Normalise both documents through a shared parser that accepts either
  shape, unwrap a single-element view result, and fill the pack-delay
  fixture with random bytes so it still packs slowly without looking like
  a decompression bomb. The tools script gets the same parser because it
  runs standalone outside the sisyphus bundle.
  </details>

### 🪨 Chores

- [`30c5ce6`](https://github.com/r5n-labs/clis/commit/30c5ce6) chore: make the pre-commit hook lint again and migrate the biome preset
  <details>
  <summary>Details</summary>

  The hook's run template referenced {files} without a files command, so
  lefthook resolved an empty list and skipped linting on every commit
  ("no files for inspection"). stage_fixed already re-stages what Biome
  rewrites, so the trailing git add was redundant as well as fatal.
  
  Biome 2.5 renamed the recommended switch to a preset; apply the migration
  it reports on every check.
  </details>

### 🪨 Tests

- [`e9b35d1`](https://github.com/r5n-labs/clis/commit/e9b35d1) test(tools): restore PATH when delegating npm calls
  <details>
  <summary>Details</summary>

  A package-manager dispatcher can resolve npm by name after removing its own shim directory. Keeping the test interception directory on that path re-enters the interceptor and can hang indefinitely. Delegate with the original PATH and include captured subprocess output in failure diagnostics.
  </details>

### 🪨 CI

- [`1a827f2`](https://github.com/r5n-labs/clis/commit/1a827f2) ci: isolate Bun installations for concurrent runners
  <details>
  <summary>Details</summary>

  Self-hosted jobs share a home directory, so restoring Bun into the default path can overwrite an executable another job is starting. Install the selected version beneath each job's temporary directory and reuse the workspace setup action for frozen dependency installation.
  </details>

## 🐛 0.2.1 (2026-08-03)

### 🪨 Bug fixes

- [`3c1c836`](https://github.com/r5n-labs/clis/commit/3c1c836) fix: close post-release review findings across core, atlas, tools, and sisyphus
  <details>
  <summary>Details</summary>

  Applies every actionable finding from the post-merge reviews of the
  #29-#34 stack.
  
  sisyphus:
  - release-pr stages release-owned files before hashing, so newly created
    changelogs hash as tracked and publish-only no longer wedges on the
    recorded sourceHash; the committed tree carries the exact hashed state.
  - sis version routes on a real TTY, so flag-only invocations fail fast in
    CI instead of opening the package multiselect, and a terminal session
    prompts for a missing message; sis pr intersects each commit's coverage
    with the selected packages so narrowed stones no longer consume other
    packages' commits; corrupt stone files fail with the file path named;
    snapshot labels render the pinned version; schema drops nested required
    arrays that contradicted deep-merged partial configs; roll snapshots
    the config via ConfigManager.path; --abort documented.
  - Templates: ledger cache re-keyed sha-free so workflow_dispatch recovery
    restores the ledger and resumes; checkout pins the merge commit; ledger
    paths resolved via git rev-parse; GitLab keeps non-443 ports and fails
    loudly on a missing NPM_TOKEN. The repo workflow resumes an active
    ledger instead of dying at the active-release guard.
  
  core: the run() catch now covers the interactive path; interactive-menu
  Exits render cause chains via a shared helper; repeated flags report the
  canonical long name; Exit's default exit code and cause rendering are
  documented.
  
  atlas: multiline single-quoted and backtick dotenv values parse with Bun
  parity; env-file parse errors name the file; run rejects swallowed global
  flags with the passthrough hint; export validates --profile like run and
  refuses --stdout with --out; deliberate parser divergences documented.
  
  tools: failure reports include captured stderr/stdout; the manifest is
  restored even when re-reading it fails; concurrent-change aborts name the
  recovery command; a failed restore also removes the packed artifact; dead
  tag option deleted; tools joins the type-check fan-out with its own
  tsconfig; argument parsing gains tests and fixtures ignore global git
  signing config.
  
  Full suite: 640 tests pass (was 590), type-check clean across all five
  workspaces, builds pass.
  </details>

## ✨ 0.2.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### 🪨 Bug fixes

- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.1.0 (2026-07-20)

### 🪨 Bug fixes

- [`faf57dd`](https://github.com/r5n-labs/clis/commit/faf57dd) fix(tools): reject publishing manifests that depend on private workspace packages

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

## 🐛 0.0.2 (2026-07-19)

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## 🐛 0.0.1 (2026-07-19)

### 🪨 Bug fixes

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore
- [`fd66bc2`](https://github.com/r5n-labs/clis/commit/fd66bc2) fix(tsconfig): remove deprecated downlevelIteration to unblock CI
  <details>
  <summary>Details</summary>

  Option is deprecated as of TS 5.5+ and TS5101 fails the build with a
  non-zero exit. Target is ESNext so the flag has no runtime effect anyway.
  
  Also picks up a Biome auto-format on package.json (workspaces field).
  </details>

### 🪨 Tests

- [`4454834`](https://github.com/r5n-labs/clis/commit/4454834) test(core,sisyphus): add unit tests for pure functions (#11)

### 🪨 Chores

- [`5d3f8bc`](https://github.com/r5n-labs/clis/commit/5d3f8bc) chore: update workflows

### 🪨 Other changes

- [`698f737`](https://github.com/r5n-labs/clis/commit/698f737) [r5n-86] [Hydra] `update` command (#17)
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada
