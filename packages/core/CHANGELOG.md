# @r5n/cli-core

## 🐛 0.7.7 (2026-12-05)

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

### Dependency updates
- `@r5n/tools` 0.5.5 → 0.5.6

## 📦 0.7.6 (2026-12-05)

### Dependency updates
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.7.5 (2026-12-05)

### 🪨 Refactoring

- [`ef7bb9c`](https://github.com/r5n-labs/clis/commit/ef7bb9c) refactor(core): share the optional text read and lock metadata parsing (#145)
  <details>
  <summary>Details</summary>

  * refactor(sisyphus): parse write lock metadata through core's attempt helpers
  
  Three blocks assigned null on a parse or read failure. attempt and
  attemptAsync give the same absent value to the same checks, and the two
  metadata records are compared field by field from their own keys.
  
  * refactor(core): read optional text files through one helper
  
  Six places read a file and treated only "no such file" as absent, each
  with its own try block. readTextIfPresent and readTextIfPresentSync in
  cli-core do it once; every other failure is still thrown unchanged.
  </details>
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

### 🪨 Documentation

- [`43ee4bb`](https://github.com/r5n-labs/clis/commit/43ee4bb) docs: remove stray release entries from the changelogs (#143)
  <details>
  <summary>Details</summary>

  The squash body of #135 carried eleven empty "release" commit subjects that
  a test run had created by accident, and the 2026-12-03 release copied them
  into the root, core and sisyphus changelogs.
  </details>

### Dependency updates
- `@r5n/tools` 0.5.3 → 0.5.4

## 🐛 0.7.4 (2026-12-03)

### 🪨 Refactoring

- [`f28e3f3`](https://github.com/r5n-labs/clis/commit/f28e3f3) refactor(core): export the failure exit code and add attempt helpers (#135)
  <details>
  <summary>Details</summary>

  * refactor(core): export the failure exit code and add attempt helpers
  
  Packages redeclare the same exit-code constant in many modules and repeat
  the same try/catch that turns a throw into undefined. Exporting the
  constant core already owns, and adding attempt and attemptAsync for the
  lookup that only means "absent", lets each package delete its copies.
  
  * test(sisyphus): pin the ledger path validation messages
  
  The regular-file, package-manifest and repository-root failure messages had no
  test, so folding the lstat blocks and the git path lookups into shared helpers
  could have changed them unnoticed. Pin each message against the current code
  first.
  
  * refactor(sisyphus): share the ledger path checks and git path lookups
  
  assertDirectory, assertRegularFile and the two inline lstat blocks differed only
  in the expected kind and the message subject, and the repository root and git
  path lookups were the same eleven lines twice. One assertPathKind and one
  readGitPath now produce the same messages. The isSymbolicLink half of each check
  was redundant because lstat never follows a link.
  
  * test(sisyphus): pin the registry URL rejection reasons
  
  Only the credential-free message was covered. The absolute-URL message and the
  protocol check had no test, and both are about to move behind a shared parser.
  
  * refactor(sisyphus): parse credential-free registry URLs in one place
  
  The ledger and the npm registry resolver each re-implemented the same five-way
  check (HTTP or HTTPS, no credentials, query or fragment). They now share
  credentialFreeHttpUrl, so the two cannot drift. Both error messages are
  unchanged.
  
  * test(sisyphus): pin the dist-tag channel edge cases
  
  A canonical tag.N prerelease keeps its snapshot suffix, while a numeric or
  timestamp-only first identifier is rejected. Both are about to share a channel
  parser with the package artifact script, so pin the current outcomes first.
  
  * refactor(sisyphus): derive the npm dist-tag channel with the shared helper
  
  prereleaseChannel and its snapshot-suffix regex duplicated
  inferNpmPrereleaseTag from the package artifact script. The canonical tag.N
  form still wins first, so its suffix handling is unchanged, and the inputs the
  two helpers treat differently are all rejected as invalid dist-tags with the
  same error.
  
  * refactor(sisyphus): drop the oldVersion alias from the ledger package input
  
  The only production caller passes version, so the alias and its mismatch check
  guarded a case the type no longer allows. The stored oldVersion field is
  untouched, so persisted ledgers and --json output are unchanged.
  
  * refactor(sisyphus): reuse the release helpers that already exist
  
  abort re-implemented the repository root lookup, publishToNpm repeated the
  prepared-key guard that prepareNpmArtifacts already starts with, the tag
  reconciliation hand-rolled resolveRef, push-reconcile inlined hasCommit and
  release-notes kept a one-line wrapper over Stone.affectsPackage. Each now calls
  the existing helper, and the unused exports in release-notes are dropped.
  Abort now rejects an empty git root like the rest of the release path, which
  git rev-parse --show-toplevel never produces on success.
  </details>
- [`eff6195`](https://github.com/r5n-labs/clis/commit/eff6195) refactor(core): write files atomically through one helper (#132)
  <details>
  <summary>Details</summary>

  * refactor(core): add writeFileAtomically
  
  Four packages carry seventeen copies of the write-a-temporary-file-then-rename
  routine, with small differences in the temporary name, the mode handling and the
  cleanup. One shared helper fixes the contract: an exclusively created hidden
  temporary file in the target's directory, a mode that the umask cannot narrow,
  optional fsync of the file and the directory, and removal of the temporary file
  on every failure with the original error rethrown.
  
  * refactor(core): write the config file through writeFileAtomically
  
  ConfigManager carried its own temporary-file-and-rename routine. It now passes
  the content and the existing file's mode to the shared helper; the temporary
  file is hidden and carries the process id, and a failed save still removes it.
  
  * refactor(hydra): write records through writeFileAtomically
  
  Ten stores each staged a '<path>.<pid>.tmp' file and renamed it over the record,
  with their own flags, cleanup and, in two of them, fsync. They now call the
  shared helper. The lease file and the pf anchor files keep their fsync through
  'durable'; the pf files gain the directory fsync the lease file already had, and
  the scale set, guard and tart slot writers now remove their temporary file when
  a write fails.
  
  * refactor(core): keep the temporary file name independent of the target's
  
  The temporary name embedded the target's base name, so a target whose name is at
  the 255-byte file-name limit could not be written: the existing ariadne store
  test that writes such a record failed with ENAMETOOLONG. The name is now
  '.<pid>.<uuid>.tmp', which also fits every target the previous per-package
  names could write.
  
  * refactor(ariadne): write records through writeFileAtomically
  
  The store's writeAtomically, the trust record, the knowledge rewrite and the
  hook settings writer each staged and renamed a temporary file themselves. They
  now call the shared helper and keep only what is theirs: the directory is
  created first, and the settings writer still canonicalises the path and
  passes the existing file's mode. The link-based writeExclusively and
  publishExclusively stay, because a new contract must never replace a file.
  
  * refactor(core): let writeFileAtomically stream through a writer
  
  Argus writes run reports and snapshot indexes as compact JSON in 1 MiB chunks
  so that a large report never exists as one string, and a test pins that.
  Content may now be a function that writes to the open descriptor, which keeps
  the temporary-file lifecycle in one place without forcing the document into
  memory.
  
  * refactor(argus): write the cache and the config through writeFileAtomically
  
  writeJson and ConfigEditor each staged a temporary file and renamed it. The
  compact layout keeps streaming: writeCompactJson now takes the descriptor that
  the helper opens, so it no longer opens and closes the file itself.
  </details>

### Dependency updates
- `@r5n/tools` 0.5.2 → 0.5.3

## 🐛 0.7.3 (2026-12-03)

### 🪨 Refactoring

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

### Dependency updates
- `@r5n/tools` 0.5.1 → 0.5.2

## 📦 0.7.2 (2026-12-03)

### Dependency updates
- `@r5n/tools` 0.5.0 → 0.5.1

## 📦 0.7.1 (2026-12-01)

### Dependency updates
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.7.0 (2026-12-01)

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

### 🪨 Breaking changes

- [`5056f03`](https://github.com/r5n-labs/clis/commit/5056f03) fix(core)!: end every command through one exit point (#85)
  <details>
  <summary>Details</summary>

  A command that was cancelled, crashed outside its own promise, or wrote
  to a reader that went away could end with the wrong exit code, leave
  output truncated, hang at full CPU or print a second JSON document.
  
  - Signals during a spinner end the process, and the spinner no longer
    touches stdin, because a cancelled release must not keep publishing.
  - Uncaught errors and rejections render as any other failure, and
    output is drained before exit however slow the reader is.
  - Configuration writes take a lock, so concurrent writers keep each
    other's keys, and fail with a tagged ConfigError.
  - Malformed flags, prototype-named options and colliding option names
    are rejected instead of misread or crashing.
  - Documents and results carry no terminal codes, and exit codes outside
    0-255 become 1.
  
  The entry modules no longer await main, so a command that can never
  finish exits 1 instead of holding the process open.
  
  BREAKING CHANGE: Ctrl-C and SIGTERM during a spinner now end the
  process; Esc no longer aborts. An exit code from run that is not an
  integer from 0 to 255 fails with exit 1. Unknown or malformed flags that
  used to be accepted are usage errors (exit 2). Config writes create
  <path>.lock beside the file while saving and fail with a ConfigError.
  </details>

### 🪨 Tests

- [`d6f3895`](https://github.com/r5n-labs/clis/commit/d6f3895) test: remove duplicate tests and split AGENTS.md (#87)
  <details>
  <summary>Details</summary>

  * test(sisyphus): consolidate duplicate tests and drop the test-only comparator
  
  The suite tested compareBumps, an export no module imported, and replayed
  contracts that other tests already own: the version guards, the pinned
  newVersion, the nonEmpty helper, all-private stones and commit hashes.
  
  The guards for --bump and --all are now one table across interactive and
  non-interactive runs. The bump order is one table over adjacent pairs.
  Lost coverage found by mutation testing is restored: the order of the
  --all check, missing messages, and a tagged non-patch version.
  
  * test(atlas): consolidate duplicate CLI tests into table cases
  
  Several tests repeated the contract of a stronger test at the CLI
  boundary, each spawning a process. They are now rows of the tables that
  own the contract. Profile and dotenv cases that only differed in input
  became one table each.
  
  * docs: split AGENTS.md into a short root guide and per-directory guides
  
  The root guide had reached 194 lines and 20.8 KB, about half of it
  package internals that most changes never need. Agents load it in every
  session, and Claude Code advises staying under 200 lines while Codex
  truncates the combined guides at 32 KiB.
  
  Each package and .github now holds its own guide, which agents load when
  they work there. The root guide keeps what every change needs, points to
  the others and sets its own 150-line limit.
  
  * test(argus): drop tests that a stronger boundary test already proves
  
  Seven tests repeated contracts that other tests own, some by spawning a
  CLI or writing a 256 MiB sparse file. Each deletion was checked by
  mutating the code: every mutant a deleted test could catch still fails a
  remaining one. The rows that only guarded a command moved to the strict
  parser boundary table.
  
  * test(hydra): move demand and cleanup tests to their owners
  
  missingSlots existed only for tests, which repeated a loop that the
  serve and host-capacity tests already drive through the real owner. The
  cleanup helpers' tests did the same for performCleanup, so they now run
  through it: log pruning, shared versions and an empty install.
  
  * test(core,ariadne): run the memory tests against the shipped CLI
  
  The memory tests spawned a test-only CLI that held only the memory
  commands, so they could not notice a command missing from `src/cli.ts`.
  They now spawn the shipped entry with an isolated home.
  
  Also drop tests that a stronger boundary test already proves: the
  unknown-option replay in Ariadne, the private stage instruction helper
  and the positional validation messages in core. Mutating each contract
  still fails the remaining tests.
  
  * docs: record the round 3 and 4 invariants in the package guides
  </details>

### Dependency updates
- `@r5n/tools` 0.3.1 → 0.4.0

## 🐛 0.6.1 (2026-11-30)

### 🪨 Bug fixes

- [`94bb142`](https://github.com/r5n-labs/clis/commit/94bb142) fix(core): show a subcommand's help for a help flag before the command
  <details>
  <summary>Details</summary>

  cli-core read a help flag placed before the command as a global flag
  and dropped it once the command had arguments, so the router ran the
  subcommand instead of printing its help. Hydra 1.0 moves every 0.x
  command one level down under hydra legacy, so hydra --help legacy halt
  now reached that path: it stopped the default profile's runners at once
  and cut off any running job, where hydra --help stop used to print help.
  
  The router now receives the help flag after the command path and before
  any --, so the deepest command it names prints its help and nothing
  runs. Hydra's request classification follows: a help flag anywhere
  before -- is a help request, which skips the home guard and the strict
  config check as a help flag after the command already did. The
  reference no longer warns that such a command line runs the command.
  </details>

## ✨ 0.6.0 (2026-11-29)

### 🪨 Features

- [`ca3c322`](https://github.com/r5n-labs/clis/commit/ca3c322) feat(hydra): resolve state from one fixed home
  <details>
  <summary>Details</summary>

  Hydra kept its config, shared runner binaries and runner directories in
  .hydra of the working directory, so running it from two directories made
  two independent fleets that could not see each other. State now lives in
  one home resolved before the config is loaded: --home <path> anywhere on
  the command line, then HYDRA_HOME, then ~/.hydra. Relative paths are
  refused instead of being resolved against the working directory. hydra
  init creates the home with mode 0700 and writes absolute runner
  directories.
  
  Every command now loads the config strictly. A file that cannot be read
  or parsed, or a profile or runner record without its identifying fields,
  stops the command with exit code 1 and names the problem, rather than
  falling back to an empty config that a later save could build on.
  ConfigManager gains opt-in strict and parse options for this; other
  CLIs keep the lenient behaviour.
  
  Fleets created by 0.12 or earlier keep working when HYDRA_HOME or --home
  points at their .hydra directory: relative directories they recorded
  resolve against the directory that holds the home, where those versions
  ran. Commands warn when the working directory holds a .hydra home that
  is not in use, and hydra doctor prints the home in use and every other
  home it finds in the working directory, its parents and the default
  location, with their profile and runner counts.
  </details>

### 🪨 Bug fixes

- [`91b8c20`](https://github.com/r5n-labs/clis/commit/91b8c20) fix(hydra): refuse to guess the fleet when the working directory holds a home
  <details>
  <summary>Details</summary>

  With no --home and no HYDRA_HOME, a command run in the directory of a
  0.12 fleet acted on the default ~/.hydra fleet after one warning, so a
  command line that used to mean the old fleet could stop, deregister or
  delete the runners of another one. resolveHome now reports whether the
  home came from the flag, the environment or the default. When it is the
  default and the working directory holds a different home, commands that
  change runners or the config, and interactive mode, stop and name both
  homes; status, logs and profile list keep the warning, and doctor lists
  the home. With an explicit home the warning stays visible in interactive
  mode instead of being cleared by the intro.
  
  A damaged config.json no longer blocks --help, --version or doctor. A
  strict ConfigManager now records the load failure and refuses every
  read and write instead of throwing from its constructor, so Hydra can
  check it before any other command runs, and doctor prints the homes it
  finds before it reports the failure. The failure is an Exit with a hint
  to repair the file or select another home.
  
  A relative profile or runner directory resolves against the directory
  that holds the home only for homes named .hydra, the 0.12 layout; in any
  other home it resolves against the home, so it stays inside it. The
  schema now requires the profile fields the loader requires and no longer
  advertises defaults the loader does not apply.
  
  CLI tests point HOME at a fixture so doctor never reads the developer's
  own home, and new tests cover the refusal, an explicit home, a removal
  in a 0.12 home from another directory and an unreadable config.
  </details>

### 🪨 Bug fixes

- [`318abe3`](https://github.com/r5n-labs/clis/commit/318abe3) fix(hydra): take the request kind from cli-core's own argument parser
  <details>
  <summary>Details</summary>

  Splitting the command line by hand still differed from mri in corner
  cases: a boolean flag takes a following "true" or "false" as its value,
  so hydra -i -h true has no command and opens interactive mode, while
  the hand-written split saw the command "true" with a help flag and
  skipped the home guard.
  
  cli-core now exports its global argument definitions and
  parseGlobalArgs, and requestKind parses the command line with them and
  the --home definition, so the command, the flags and the arguments after
  the command are exactly what AbstractCLI routes. Help is still decided
  the way AbstractCLI and the router decide it: version or no interactive
  flag without a command, the help command, a help flag with no argument
  after the command, or a help flag among the command's arguments before
  --. A command line that fails to parse is treated as a write; unless the
  guard refuses it, cli-core then reports the parse error.
  </details>

## 🐛 0.5.1 (2026-10-05)

### 🪨 Tests

- [`1bbfb92`](https://github.com/r5n-labs/clis/commit/1bbfb92) test(core): cover the repeated-flag fallback in number conversion
  <details>
  <summary>Details</summary>

  Tokens such as -=n bypass the occurrence check, so convertNumbers still has to
  reject repeated values; pin that path so it is not removed as dead code.
  </details>
- [`cd85ce2`](https://github.com/r5n-labs/clis/commit/cd85ce2) test(core): remove duplicated CLI and parser tests
  <details>
  <summary>Details</summary>

  Drop a router test that repeats the non-terminal subprocess check, replace a
  negative assertion that could never fail with the real menu prompt, fold the
  older repeated-flag tests into the occurrence tables while keeping the Exit
  contract, and collapse deepMerge cases into one table.
  </details>

### Dependency updates
- `@r5n/sisyphus` 0.13.0 → 0.13.1
- `@r5n/atlas` 0.6.3 → 0.6.4
- `@r5n/hydra` 0.11.2 → 0.11.3
- `@r5n/tools` 0.3.0 → 0.3.1

## ✨ 0.5.0 (2026-10-03)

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

### 🪨 Chores

- [`4632c71`](https://github.com/r5n-labs/clis/commit/4632c71) chore: json format

## 🐛 0.4.4 (2026-09-16)

### 🪨 Bug fixes

- [`d6804ce`](https://github.com/r5n-labs/clis/commit/d6804ce) fix(core): validate CLI input and preserve persisted configuration
  <details>
  <summary>Details</summary>

  Reject malformed numeric options and unsafe interactive routing before commands can apply destructive defaults. Preserve declared negated aliases and provide command-scoped option checks without breaking passthrough. Save configuration atomically, retain unreadable files and isolate nested defaults; include framework tests in type checking.
  </details>

### Dependency updates
- `@r5n/tools` 0.2.1 → 0.2.2

## 🐛 0.4.3 (2026-08-03)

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

## 🐛 0.4.2 (2026-07-28)

### 🪨 feat: harden profile and release workflows

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## 🐛 0.4.1 (2026-07-20)

### 🪨 Improve CLI help and cleanup safety



## ✨ 0.4.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### Dependency updates
- `@r5n/sisyphus` 0.7.0 → 0.8.0
- `@r5n/tools` 0.1.0 → 0.2.0
- `@r5n/hydra` 0.8.0 → 0.9.0

## ✨ 0.3.0 (2026-07-20)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

### Dependency updates
- `@r5n/tools` 0.0.2 → 0.1.0
- `@r5n/sisyphus` 0.6.0 → 0.7.0
- `@r5n/hydra` 0.7.0 → 0.8.0

## 🐛 0.2.2 (2026-07-19)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## 🐛 0.2.1 (2026-07-19)

### 🪨 Bug fixes

- [`0edd9d6`](https://github.com/r5n-labs/clis/commit/0edd9d6) fix(core): support help command and drop duplicate clack instruction hints

### 🪨 Tests

- [`4454834`](https://github.com/r5n-labs/clis/commit/4454834) test(core,sisyphus): add unit tests for pure functions (#11)

### 🪨 Chores

- [`ca3072d`](https://github.com/r5n-labs/clis/commit/ca3072d) chore: format package manifests with biome
- [`5ffd491`](https://github.com/r5n-labs/clis/commit/5ffd491) chore: bumps
- [`96ead19`](https://github.com/r5n-labs/clis/commit/96ead19) chore(deps): bump the dependencies group with 5 updates (#19)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>
- [`151af94`](https://github.com/r5n-labs/clis/commit/151af94) chore(deps): bump the dependencies group with 4 updates (#3)
  <details>
  <summary>Details</summary>

  Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>
  </details>

### 🪨 Other changes

- [`b06781a`](https://github.com/r5n-labs/clis/commit/b06781a) [r5n-64] `hydra` cli (#16)
- [`32916fb`](https://github.com/r5n-labs/clis/commit/32916fb) [r5n-0] gitlab support, `actions` command improvements/fixes (#14)
- [`644bde3`](https://github.com/r5n-labs/clis/commit/644bde3) [r5n-83] `actions` command (#7)
- [`3764b4b`](https://github.com/r5n-labs/clis/commit/3764b4b) [R5N-80] Add `pr` command to create stones from pull requests (#4)
  <details>
  <summary>Details</summary>

  Co-authored-by: Ice <17621507+ice-chillios@users.noreply.github.com>
  </details>
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

## ✨ 0.2.0 (2026-03-07)

### 🪨 Rewrite from utility library to class-based CLI framework

<details>
<summary>Description</summary>

  Transformed from a utility library (colors, git helpers, error handling, fuzzy matching) into a full CLI framework.
  
  New abstractions:
  - AbstractCLI: command routing, dual-mode (direct + interactive), global args, error boundaries
  - AbstractCommand: typed args/positionals with inference, subcommand composition, lifecycle hooks
  - ConfigManager: typed JSON persistence with deep merge
  - Exit/Cancel error classes with built-in handling
  
  CLIs now extend the framework instead of wiring up their own dispatch.
</details>
