# @r5n/sisyphus

## 🐛 0.15.7 (2026-12-05)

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
- `@r5n/cli-core` 0.7.6 → 0.7.7
- `@r5n/tools` 0.5.5 → 0.5.6

## 🐛 0.15.6 (2026-12-05)

### 🪨 Update the launcher line that starts the CLI



### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.15.5 (2026-12-05)

### 🪨 Bug fixes

- [`528485c`](https://github.com/r5n-labs/clis/commit/528485c) fix(sisyphus): finish dry runs with uninitialised submodules and report stone deletion errors (#147)
  <details>
  <summary>Details</summary>

  * fix(sisyphus): finish the npm dry run when a submodule is not initialised
  
  Git run in a directory at a gitlink path that holds no repository of its
  own climbs to the enclosing one and lists that gitlink as "./". The
  walkers that descend into every gitlink resolved the entry to the
  directory they were already in and recursed for ever, so
  `sis roll --dry-run --npm` never returned after `git submodule deinit`,
  in a plain clone or in a new worktree.
  
  The walkers now skip that self entry, and the dry run reports the refusal
  the real roll already gives.
  
  * fix(sisyphus): report why a stone file could not be deleted
  
  On Bun, `rm` with `force` describes a failed removal in terms of its own:
  EFAULT when a parent of the stone is a file, ERR_FS_EISDIR when the path
  is a directory. Neither says what the file system refused.
  
  Deleting a stone unlinks the file again, ignores only a missing one and
  passes every other error through unchanged.
  </details>

## 🐛 0.15.4 (2026-12-05)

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
- [`a1c5747`](https://github.com/r5n-labs/clis/commit/a1c5747) refactor(sisyphus): drop dead release surface and share test fixtures (#139)
  <details>
  <summary>Details</summary>

  * test(sisyphus): change into the fixture root inside the release fixture factory
  
  Every test that used the factory called process.chdir on the root straight
  after setting the fixture up, and the factory already restores the original
  working directory after each test. Owning both halves in the factory removes
  sixty-eight copies of the line.
  
  * test(sisyphus): add a commitPaths helper for the release fixtures
  
  The fifty-odd git add and git commit pairs that put fixture packages and
  config edits under version control differ only in the paths and the message.
  One helper stages the paths and commits with hooks skipped, as the fixture
  already disables hooks.
  
  * test(sisyphus): use the shared temp directory and repository helpers in the ledger tests
  
  Four ledger test files each copied a mkdtemp and rm roots array, and two
  copied the git init, config, add and commit sequence that initRepository
  already provides. The factory also resolves real paths, so the path
  comparisons in the tests get stricter rather than looser.
  
  * test(sisyphus): add a makeRelease helper for the orchestrator, package and stone
  
  Twenty-two orchestrator tests started with the same three lines building an
  orchestrator, the fixture package and the pending stone, which
  commitPlannedRelease then consumes. One helper returns the triple.
  
  * test(sisyphus): add a patchJson helper for manifest and config edits
  
  Fourteen release tests read a JSON file, spread it into a new object with one
  or two changed keys and wrote it back. patchJson does that in one call. The
  four compact writes now use the pretty layout, which no test asserts on, and
  the one site that needs the current scripts keeps its explicit read.
  
  * test(sisyphus): table the preflight refusal and repository restore checks
  
  The invalid build output refusal joins the preflight table, which also
  checks the ledger, tags and commit marker. Two dist-tag tests with one
  input become one, and the repeated restore assertions move into a helper.
  
  * test(sisyphus): pin the unsupported Bitbucket provider outcome
  
  createGitProvider is the public boundary that reports a Bitbucket remote
  as unsupported, but nothing asserted its message, hint or exit code. Pin
  them so the stub class behind it can be replaced safely.
  
  * refactor(sisyphus): drop the Bitbucket provider stub and the unused deleteRelease
  
  Every BitbucketProvider method threw the same Exit, and createGitProvider
  called ensureAvailable straight after construction, so only that one
  error was ever observable. Throw it from createProvider instead; message,
  hint and exit code are unchanged and now pinned by a test.
  
  deleteRelease had no caller, and its two swallowing catch blocks went
  with it.
  
  * refactor(sisyphus): compare release versions with Bun.semver.order
  
  The hand-written SemVer precedence comparator was used once, to refuse a
  bump that does not move the version forward. Bun.semver.order implements
  the same precedence, so delete the comparator and its test, which only
  restated the SemVer rules. The bump regression tests still pin the
  refused backwards prerelease tag.
  
  Checked against the old comparator on 350,000 random version pairs and
  on 200,000 random bump, tag and graduation calls through the whole of
  VersionCalculator.bump: no difference in result, message or hint.
  
  * refactor(sisyphus): replace the CI generator classes with one function
  
  An abstract class, two subclasses and a factory served two providers and
  one caller. generateWorkflows now reads the templates and returns the
  files to write, and the files it returns already say which of them exist,
  so the separate existing-file lookup goes. The next steps become a table
  keyed by provider.
  
  An unsupported provider still fails with the same plain error before
  anything is logged. Checked against the old CLI on 27 runs across GitHub,
  GitLab and Bitbucket remotes: identical stdout, stderr, exit codes and
  written files.
  
  * refactor(sisyphus): remove unused StoneManager surface
  
  listReleasedTimestamps had no caller. deleteMany had one, and its count
  and delete's boolean result were never read, so delete now removes the
  file if it exists and returns nothing, and stone merge loops over delete
  the way roll already does.
  
  * refactor(sisyphus): derive bump precedence from BUMP_ORDER
  
  BUMP_PRIORITY restated the order BUMP_ORDER already carries, so higherBump
  now compares positions in BUMP_ORDER and ties still keep the first bump.
  The BUMP_ORDER test only copied the constant back to itself; the
  higherBump table now pins the order through behaviour.
  
  * refactor(sisyphus): use the provider pull request type in the analyser
  
  PullRequestInfo copied PullRequest and renamed headBranch to branch, so
  every fetch mapped the provider result into a near-identical object. Pass
  the provider result through and read headBranch directly.
  
  * test(sisyphus): restore the working directory once in the test preload
  
  Twenty-odd tests each saved the starting directory and chdir'd back in
  their own afterEach, and a new test that forgot would leave every later
  file in a deleted directory. The root preload now restores it after every
  test, so the copies in the six files outside the release tests go.
  
  The roll, release and ledger test files keep their own copies for now;
  they are owned by the release-path work and the preload makes them
  redundant rather than wrong.
  
  * test(sisyphus): use tempDirectoryFactory for per-file fixture roots
  
  Six service tests kept their own roots array, mkdtempSync calls and a
  cleanup afterEach. The shared factory from @r5n/cli-core/testing does the
  same, already serves hydra and atlas, and returns the resolved path.
  Fixtures built by createWorkspaceFixture and the release and ledger tests
  are left alone.
  
  * test(sisyphus): table the two optional-description tests of version
  
  The trimming test and the whitespace-only test differed only in the
  description and message positionals and in the expected description. Both
  cases and their names are kept as rows; dropping the trim or the empty
  check still fails the matching row. The three CommitAnalyzer release-commit
  tests were not tabled: the table came out two lines longer.
  
  * refactor(sisyphus): drop local copies of core error helpers and dead fallbacks
  
  Several modules re-implemented errorMessage and hasErrorCode with casts
  to NodeJS.ErrnoException and a private isFileSystemError; they now use
  the helpers from @r5n/cli-core.
  
  ConfigManager merges the defaults and the strict schema rejects a config
  missing ignore, commit, release, changelog or dependents, so the
  nullish fallbacks on those keys could never run. Stone show now walks
  BUMP_ORDER instead of repeating the five bumps, and actions init builds
  the list of all workflows once.
  
  * refactor(sisyphus): share the abort and resume flag conflict list
  
  validateModeFlags spelled the same eleven flags out twice, with
  --resume as the only extra entry for --abort. One list now serves both
  modes, keeping --resume between --push and --tags so the error message
  reads as before.
  
  Checked against the old function over every combination of the roll
  flags (186,624 argument sets): identical errors, hints and exit codes.
  
  * test(sisyphus): move the roll option error test into the CLI contract suite
  
  The file held one test and a hand-rolled temp directory fixture. The
  contract suite already spawns the CLI in a fixture and asserts the JSON
  error shape, so the test lives there unchanged in what it asserts: a
  misspelled option is a JSON usage error with exit code 2 and creates
  nothing. Making roll non-strict still fails it.
  
  * refactor(sisyphus): replace the commit type to bump table with the rule it encodes
  
  Every entry of COMMIT_TYPE_TO_BUMP was patch except feat, and the lookup
  fell back to patch, so the table was the rule 'feat is minor, anything
  else is patch' that PullRequestAnalyzer already wrote as an expression.
  FEATURE_COMMIT_TYPE now lives in constants and both analysers use it.
  
  Checked against the old CLI by analysing commits of 23 subjects, including
  breaking, unknown and prototype-named types: identical stones and output.
  
  * refactor(sisyphus): key migrated stones straight from the Stone
  
  stoneKey already accepts anything with a message, a description and the
  three bump lists, which is exactly what a Stone exposes, so
  isAlreadyMigrated no longer rebuilds an object field by field.
  
  * refactor(sisyphus): drop runtime re-checks of typed ledger transitions
  
  setPhase and transitionOperation re-validated arguments whose types
  already forbid anything else, and every caller passes a literal. An
  unknown value still fails closed in the ordering and transition checks
  that follow.
  
  * refactor(sisyphus): remove the unreachable workspace mode of toStoneData
  
  migrate is the only production caller and passes no context, so the
  unknown-package refusal and the dependent collection ran only in the two
  tests written for them.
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

### 🪨 Tests

- [`0db36c6`](https://github.com/r5n-labs/clis/commit/0db36c6) test(tools): stop tests from reaching network git remotes (#137)
  <details>
  <summary>Details</summary>

  A release test that loses its working directory runs git, including a
  push, in the real repository. The preload now lets git use local paths
  only, and the two fixtures with a stand-in ssh open that transport in
  their own repository.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.4 → 0.7.5
- `@r5n/tools` 0.5.3 → 0.5.4

## 🐛 0.15.3 (2026-12-03)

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

### Dependency updates
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## 🐛 0.15.2 (2026-12-03)

### 🪨 Refactoring

- [`84a0d5c`](https://github.com/r5n-labs/clis/commit/84a0d5c) refactor(sisyphus): remove duplicated test scaffolding and dead code (#124)
  <details>
  <summary>Details</summary>

  * refactor(sisyphus): remove dead code and module-private exports
  
  UNKNOWN_HASH and the SisyphusContext type had no reference anywhere in
  the repository. Ten other values were exported but only used inside
  their own module, so their export keyword only widened the module
  surface and produced false unused-export reports.
  
  * test(sisyphus): spawn the CLI and git through the core test helpers
  
  Twenty test files each carried their own copy of the Bun.spawn and
  Promise.all capture block, eleven defined the CLI path, four spelled out
  the isolated Git environment and six had a private git or runGit helper.
  They now use runProcess, git, initRepository and isolatedGitEnv from
  @r5n/cli-core/testing and a small tests/helpers/cli.ts with CLI_PATH and
  runSis. The spawned commands, their working directories, environments
  and stdin are unchanged; fixture repositories are now created with the
  global Git configuration isolated, as the repository guide requires.
  
  * test(sisyphus): read release fixtures through the core git helper
  
  helpers/release-orchestrator.ts exported gitText and roll.test.ts kept a
  byte-identical private copy; both trimmed stdout exactly as the core
  git helper does, and no test asserts their error text. The 220 call
  sites now use git from @r5n/cli-core/testing, which also isolates the
  global Git configuration of the inspecting commands.
  
  * test(sisyphus): share release ledger and provider release seeds
  
  Nineteen tests spelled out all eight ledger options to change one or
  two of them; createTestLedger supplies the defaults in the same key
  order and keeps publishOnly explicit at every call site because it
  changes ledger validation. The two provider resume files copied the same
  pushed-release seed and PROVIDER_RELEASE constant, which now live in
  helpers/github-remote.ts with the pushed refs as an argument. Nine tests
  repeated the identical preflight-to-commit prologue, now
  commitPlannedRelease; tests whose subject is the call order keep their
  explicit steps.
  
  * test(sisyphus): share the npm publication prologue
  
  Twelve npm publication tests opened the same fixture, registry and
  public package, and eleven built the orchestrator and ran the external
  release initialisation and finalisation in the same three lines. Two
  local helpers now hold those steps. The commits, manifest snapshots and
  the two tests whose subject is preparing an artefact before the source
  changes keep their explicit steps, as do the root build tests that build
  the orchestrator before committing its configuration.
  
  * test(sisyphus): let one factory own the release fixture lifecycle
  
  Fifteen describe blocks in fourteen files repeated the same afterEach:
  return to the original directory, then remove the fixture repository
  and its bare remote. releaseFixtureFactory registers that cleanup once
  per describe block, still changing directory before it removes
  anything, and hands out fixtures it tracks itself. Blocks that also run
  a registry keep their own afterEach for it, registered first so the
  registry still stops before the fixture is removed.
  
  * test(sisyphus): table-drive the amended release commit recovery cases
  
  The unrelated-change and owned-metadata amendments ran the same release,
  recovery and assertions and differed only in the file they amended. One
  test.each keeps both cases, their names and every assertion. The GitHub
  remote pair and the packed-artefact pair assert different things per
  case, so they stay separate tests.
  
  * refactor(sisyphus): use the core error helpers in the release ledger
  
  errorDetail had the same body as errorMessage from @r5n/cli-core, and
  isErrorCode accepted any object whose code equals the given string,
  which is what hasErrorCode does. The ledger now uses the shared helpers,
  so its messages and error-code checks are unchanged. ReleaseSource keeps
  isFileSystemError because it also requires an Error instance.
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

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 🐛 0.15.1 (2026-12-03)

### 🪨 Bug fixes

- [`3981101`](https://github.com/r5n-labs/clis/commit/3981101) fix(sisyphus): keep the generated release ledger as an artifact on github.com (#112)
  <details>
  <summary>Details</summary>

  The pull request release workflow that "actions init --release" generates
  starts from a pull_request closed run, and GitHub gives such a run a
  read-only cache scope. Its "Save release state" step was denied, so a
  publish that failed halfway left no ledger for roll --resume and the
  documented recovery, Re-run failed jobs, started from nothing.
  
  On github.com the generated workflow now uploads the ledger as the
  sisyphus-release-state artifact of the run, including hidden files because
  the ledger lives under .git, and replaces it on every attempt. Attempts
  after the first list the artifacts of the same run and download the one
  that they find; if the listing fails the job stops instead of resuming from
  nothing. The job gains actions: read for this.
  
  Other hosts keep the cache. upload-artifact and download-artifact v4 and
  later do not support GitHub Enterprise Server, which the template
  supports, so the artifact steps run only when github.server_url is
  https://github.com and the cache steps only elsewhere.
  
  The tests cover both paths of the template, the host conditions and the
  find step against a stubbed gh, and the documentation says which host uses
  which.
  </details>

### 🪨 CI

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

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## ✨ 0.15.0 (2026-12-01)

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

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.14.0 (2026-12-01)

### 🪨 Breaking changes

- [`0fb3d1e`](https://github.com/r5n-labs/clis/commit/0fb3d1e) feat(sisyphus)!: split the release orchestrator and make every roll recoverable (#80)
  <details>
  <summary>Details</summary>

  ReleaseOrchestrator.ts had grown to 993 lines. It is now a 140-line facade
  over a shared release session and one module per step: preflight,
  ledger plan, local commit and tags, npm artefacts, publish, push and
  push reconciliation, provider release, resume, abort and rollback.
  
  Every read-only check now runs before the release commit and tags
  exist, including the push destination, provider, registry, existing
  tags and source cleanliness, and `roll --dry-run` runs the same checks.
  A push the remote rejected before any ref landed is recorded as not
  applied, so it can be resumed or aborted, and `--abort` really discards
  the release commit and its tags while nothing external has happened.
  Network Git never waits on a credential prompt in --json, --yes, CI or
  non-TTY runs. The ledger hashes each artefact once instead of on every
  write and re-verifies it before publishing.
  
  Self-managed GitLab, GitHub Enterprise and SSH host aliases work through
  a validated `provider` setting, carried through pull requests, release
  PRs, changelog links and release pushes. `changelog.append` is honoured,
  empty changesets are skipped by `migrate`, release PR updates are
  serialised per base branch, and create-stone jobs no longer run
  `bun install`, which could dirty the lockfile and break the stone push.
  
  BREAKING CHANGE: `roll --dry-run` reports `status: "blocked"` and exits 1
  when preflight fails. `roll --abort` discards the release commit and
  tags. `roll --preview --json` replaces `changelogFiles` with
  `preview: { kept, changelogs }`, and `--keep` keeps the preview files.
  Preflight refuses existing release tags, missing push targets, detached
  HEADs and dirty npm sources before changing anything. `changelog.append`
  now applies and defaults to false; configs that set it to true get
  oldest-first changelogs. Unknown provider hosts fail with
  `ProviderNotDetected` until `provider` is configured. The GitHub
  create-stone workflow moves release PR updates into their own job.
  </details>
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
- `@r5n/cli-core` 0.6.1 → 0.7.0
- `@r5n/tools` 0.3.1 → 0.4.0

## 📦 0.13.3 (2026-11-30)

### Dependency updates
- `@r5n/cli-core` 0.6.0 → 0.6.1
- `@r5n/hydra` 0.13.0 → 1.0.0

## 📦 0.13.2 (2026-11-29)

### Dependency updates
- `@r5n/cli-core` 0.5.1 → 0.6.0
- `@r5n/hydra` 0.12.0 → 0.13.0

## 🐛 0.13.1 (2026-10-05)

### 🪨 Bug fixes

- [`618898c`](https://github.com/r5n-labs/clis/commit/618898c) fix(sisyphus): republish a started npm upload the registry does not list
  <details>
  <summary>Details</summary>

  Resume stopped whenever an interrupted npm publication was not on the
  registry, so a release that npm rejected, for example before trusted
  publishing was configured, could only be finished by hand or replaced with a
  new version. When the registry answers E404, re-check the durable tarball
  against the ledger integrity and publish it again through the normal publish
  path; npm never replaces a published version, so this cannot create a second
  artefact. An upload npm already accepted but does not list yet, or a registry
  that cannot be read, still stops the resume with a specific message.
  </details>
- [`b197af7`](https://github.com/r5n-labs/clis/commit/b197af7) fix(sisyphus): keep the release ledger across workflow re-runs
  <details>
  <summary>Details</summary>

  Shipped release workflows lost the ledger whenever a re-run landed on a fresh
  runner, so recovery could never resume. Restore the ledger from a cache keyed
  by the workflow run and save it whenever a release left state behind, reset
  stale runner state first, and use a per-commit GitLab cache with a clone
  strategy.
  </details>
- [`48f3dd2`](https://github.com/r5n-labs/clis/commit/48f3dd2) fix(sisyphus): resume releases from a fresh checkout of the base commit
  <details>
  <summary>Details</summary>

  A re-run of a failed release job checks out the base commit on a new runner,
  but resume required HEAD to be the release commit and stopped. When HEAD is
  exactly the recorded base, the release commit exists locally, tracked files
  are clean and the commit passes the existing tree validation, check it out
  before validating so the release can continue.
  </details>

### 🪨 Refactoring

- [`97b3fb2`](https://github.com/r5n-labs/clis/commit/97b3fb2) refactor(sisyphus): stop exporting module-internal release helpers
  <details>
  <summary>Details</summary>

  These helpers are only used inside their own modules.
  </details>
- [`3d3620d`](https://github.com/r5n-labs/clis/commit/3d3620d) refactor(sisyphus): drop the ledger id seam and test provider releases via resume
  <details>
  <summary>Details</summary>

  Release ledgers accepted a caller-supplied id that only tests used. Derive the
  id from the ledger content alone and make the race tests differ by real input.
  Exercise the provider release through ReleaseOrchestrator.resume with gh and
  ssh shims instead of injecting private orchestrator fields.
  </details>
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
- [`d8b622e`](https://github.com/r5n-labs/clis/commit/d8b622e) refactor(sisyphus): drop test-only release exports and tighten release tests
  <details>
  <summary>Details</summary>

  Test npm dist-tags through getNpmTag instead of a re-exported predicate,
  import the build-output matcher from its module, and pin the report schema
  version as a literal. Make the visibility default case use the real default,
  reject invalid timeouts before releasing, and cover resume with a real ledger.
  Replace resume push tests that could not detect a re-push with reconcile
  cases guarded by a rejecting pre-push hook, and share the fake registry
  environment so no test reads the developer's npm config or the public
  registry.
  </details>
- [`63d6583`](https://github.com/r5n-labs/clis/commit/63d6583) refactor(sisyphus): drop dead domain helpers and duplicated tests
  <details>
  <summary>Details</summary>

  isBumpType, Stone.withTag, withDescription, withCommits and the
  Commit.isConventional getter had no production callers and survived only
  through their tests. Remove them with the tests, drop Package and helper
  cases that replay VersionCalculator and ChangesetParser, move unique cases to
  their owners, and make the affectsPackage test exercise affectsPackage.
  </details>

### 🪨 Tests

- [`80d2fe9`](https://github.com/r5n-labs/clis/commit/80d2fe9) test(sisyphus): drive prompt tests through execute and cover publish-only visibility
  <details>
  <summary>Details</summary>

  Replace private method overrides in the version and init tests with mocked
  prompts at the command boundary, keep the init ordering regression, name the
  root attribution test after its intended behaviour, fold the 0.0.x range rows
  into the caret table, and cover the registry visibility check on publish-only
  releases.
  </details>
- [`2b030fb`](https://github.com/r5n-labs/clis/commit/2b030fb) test(sisyphus): run the provider release resume through a CLI subprocess
  <details>
  <summary>Details</summary>

  Bun 1.3.14 resolves Bun.$ commands from the PATH it started with, so the gh
  shim prepended to process.env.PATH was ignored on CI and the test reached the
  real gh with the runner's credentials. Run sis roll --resume in a subprocess
  that receives the shim PATH and an isolated Git config at spawn time, as the
  other provider tests do, and document the pitfall.
  </details>
- [`3c2099d`](https://github.com/r5n-labs/clis/commit/3c2099d) test(sisyphus): isolate global git config in the GitHub remote helper
  <details>
  <summary>Details</summary>

  The provider release test records a github.com destination, but a global
  url.insteadOf rule on the CI runner rewrote the push URL and failed the
  remote check. Point GIT_CONFIG_GLOBAL at an empty file and disable the
  system config while the routed remote is active, and restore PATH and the
  git environment through the helper.
  </details>

### Dependency updates
- `@r5n/tools` 0.3.0 → 0.3.1

## ✨ 0.13.0 (2026-10-05)

### 🪨 Features

- [`0dc422e`](https://github.com/r5n-labs/clis/commit/0dc422e) feat(sisyphus): verify npm visibility after publishing
  <details>
  <summary>Details</summary>

  npm can accept a publication and only list the version minutes or hours
  later, so a successful npm publish no longer proves that a release reached
  the registry. Add release.npmVisibilityTimeout to poll each released version
  and compare its integrity with the packed artifact. Late or mismatched
  versions become report warnings and visible flags instead of failing an
  irreversible release, and the check stays off by default.
  </details>

## 🐛 0.12.2 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.12.1 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## ✨ 0.12.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.11.0 (2026-10-03)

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

## ✨ 0.10.0 (2026-09-16)

### 🪨 Features

- [`8628434`](https://github.com/r5n-labs/clis/commit/8628434) feat(sisyphus): add roll --json for CI consumption
  <details>
  <summary>Details</summary>

  `roll` reported only a package count, so a workflow could not learn what
  was published without parsing human output. Everything needed was
  already in the release ledger — package names, old and new versions,
  per-package npm state, registries, artifact integrity, tags, stones —
  and simply never surfaced.
  
  Add a pure report builder over the ledger and a --json flag covering
  every roll mode: release, dry run, preview, publish-only, resume and
  abort. In JSON mode a single document goes to stdout, clack output is
  suppressed rather than interleaved, confirmations are skipped, and a
  failure still emits a report — including the packages that did publish
  before the failure — with human diagnostics on stderr and the same exit
  code as before.
  
  The report is versioned and always emits every field, using null and []
  rather than omission, so jq never has to distinguish absent from null.
  
  This repo's own release workflow now reads it instead of the deleted
  dist workaround, and exposes published/publishedPackages as job outputs.
  </details>
- [`acf9977`](https://github.com/r5n-labs/clis/commit/acf9977) feat(sisyphus): make the release build configurable
  <details>
  <summary>Details</summary>

  The per-package build was a hardcoded `bun run build` with no way to
  change it, disable it, or run anything at the repository root, and both
  pack guards rejected every gitignored file outright. A monorepo whose
  declarations are generated centrally therefore had no way to publish
  complete packages: it could only pack without the declarations, or be
  rejected for having pre-built ones. This repo worked around it in CI by
  deleting packages/*/dist after building.
  
  Add release.build with an argv command for the per-package build, argv
  arrays run once at the repository root before the first pack, and a list
  of globs declaring what the build writes. Declared outputs are cleaned
  before the root build and exempted from the ignored-input and pack-input
  guards; everything else stays rejected, and a declared output that Git
  tracks is refused before any build runs.
  
  Commands are spawned with an argv array rather than through a shell, so
  config strings carry no injection surface, and an absent command still
  defaults to `bun run build` so existing configs behave exactly as before.
  
  The root build runs inside the same commit-bound window as the rest of
  the pipeline: it is bound to the release commit, refuses to change
  tracked source, and does not re-run on resume when every artifact is
  already in the ledger.
  </details>

### 🪨 Bug fixes

- [`eafb119`](https://github.com/r5n-labs/clis/commit/eafb119) fix(sisyphus): preserve release plans and reconcile interrupted publication
  <details>
  <summary>Details</summary>

  Keep prerelease graduation and dependency ordering consistent across previews, release PRs and archived plans. Reject invalid stones, tags, commit baselines and foreign PR URLs before they can produce incomplete releases. Recover interrupted pushes without overwriting divergent refs, validate immutable publication settings before external actions, and preserve local work during CI release preparation.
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
- [`5092729`](https://github.com/r5n-labs/clis/commit/5092729) fix(sisyphus): close the gauntlet findings across planning, previews and reporting
  <details>
  <summary>Details</summary>

  Graduation is now decided per package, not per stone. applyStone seeds
  the graduating set from explicitly bumped packages that are leaving a
  prerelease and closes it transitively over workspace dependencies, so
  merging an unrelated graduating stone can no longer promote an
  independent mid-prerelease dependent to a stable version. An untagged
  dependency bump on a non-canonical prerelease now fails closed instead
  of silently graduating.
  
  breakCycle trims the stuck subgraph to genuine cycle members before
  choosing what to force, so an acyclic package behind a cycle is no
  longer published before its own dependency or reported as cyclic.
  
  roll strips config.ignore before merging stones, so an ignored-only
  stone can neither trigger the tag-homogeneity error nor brick release CI;
  an empty release distinguishes ignored-only (graceful skip) from stale
  stones referencing unknown packages (hard error naming them). The same
  distinction now guards release-pr via shared release-plan helpers, and
  its PR title is capped instead of unbounded.
  
  check and the version previews predict versions through applyStone, so
  what the user is shown matches what roll will produce, and one invalid
  manifest degrades a single row instead of killing the command. pr now
  rejects explicitly requested ignored packages, and migrate validates
  every changeset before writing any stone.
  
  roll --json no longer treats the flag as consent: an interactive
  terminal without --yes fails closed. The report gains a required
  warnings array carrying ignore exclusions, cycle caveats and channel
  problems; per-package git tags are gated on tagsReady like the tag list;
  the stdout guard also intercepts console.log; and a mixed-channel plan
  degrades a dry run to a warning instead of losing the failure report.
  
  Build outputs declared as bare directories now match their contents, a
  missing build executable carries its context label, schema.json accepts
  hidden-directory outputs it previously rejected, hydra's tests are back
  under type-check, and the resume path's root-build skip/re-run behaviour
  is pinned by tests.
  </details>
- [`20eb27e`](https://github.com/r5n-labs/clis/commit/20eb27e) fix(sisyphus): make roll --json output trustworthy
  <details>
  <summary>Details</summary>

  Three unrelated code paths wrote to stdout during a JSON roll — an
  unguarded cycle warning in publish-only, StoneManager's malformed-stone
  warning, and a gh release create call missing .quiet() — any of which
  corrupted the document a CI job parses. Rather than chase each caller,
  JSON mode now routes stdout to stderr for the duration of the run and
  restores it only to print the report, so no library can pollute it. The
  gh call is quietened regardless.
  
  A --resume that failed reported an empty release: the report context was
  assigned only after resume() returned, so a partial publish emitted
  published:false with no packages while versions were live on the
  registry. The failure path now falls back to the active ledger.
  
  The report also claimed tags that were never created, because the ledger
  records them at plan time; it now reports them only once tagging is
  confirmed. Failure reports carry the cause chain, which previously
  existed only on the human path via logErrorCauses.
  
  The release workflow no longer discards the report when the roll fails —
  it prints it, still writes the job outputs, and then exits with the
  roll's status, so a partial publish is visible instead of vanishing with
  the runner temp directory.
  
  Also: the release build config validates array shape and rejects '..'
  inside output globs, the cycle fallback in orderForRelease breaks the
  most-blocking node instead of dumping the remainder alphabetically (so a
  satisfiable constraint is no longer violated and only forced nodes are
  reported), and packages/sisyphus/tsconfig.json finally includes tests/ —
  which was hiding six type errors, one of them the reason the new build
  tests never exercised a configured build.
  </details>
- [`dd05b10`](https://github.com/r5n-labs/clis/commit/dd05b10) fix(sisyphus): close defects found reviewing the release-correctness work
  <details>
  <summary>Details</summary>

  Archived stones are now written from the planned stone rather than
  renamed from disk, so a stone that config.ignore strips still hashes
  identically when roll --publishOnly replays it. Without this, any
  repository using ignore hit "Prepared release plan has changed" after
  its release PR merged.
  
  An emptied stone no longer constrains the release channel, and a release
  PR whose stones reference nothing releasable now skips instead of
  failing the job. sis pr skips the same way when every affected package
  is ignored.
  
  Leaving a prerelease is decided per release, not per package: a
  dependency bump keeps its channel unless the release itself is
  graduating, which it is when an explicitly selected package is leaving a
  prerelease. The previous commit graduated unconditionally, which would
  have shipped an unrelated in-flight rc as stable; before that,
  dependents were stranded on the channel their dependency had left.
  
  The npm dist-tag derivation no longer truncates hyphenated tags into a
  shared channel, and refuses to fall back to the configured stable tag
  when a prerelease has no valid dist-tag, instead of silently publishing
  a prerelease as latest.
  
  Also: a caret range on a 0.0.x version is invalidated by a minor bump; a
  prerelease tag must be a single identifier, so "beta.4" can no longer
  produce a version lower than the current one; commits without a package
  list no longer crash the merge; semver rejects numeric identifiers past
  MAX_SAFE_INTEGER; changeset migration reports unsupported bump types
  instead of dropping the package; and roll --json reports the dist-tag
  the release will actually publish with.
  </details>
- [`a86ea07`](https://github.com/r5n-labs/clis/commit/a86ea07) fix(sisyphus): graduate dependents when a release leaves a prerelease
  <details>
  <summary>Details</summary>

  A dependency bump preserved whatever prerelease channel the package was
  already on, so an untagged release moved the directly selected packages
  to stable while every induced dependent stayed on the channel. A stable
  2.0.0 shipped alongside dependents pinned to it at 1.0.2-beta.3.
  
  Since a merged release must now agree on one prerelease tag, an untagged
  stone unambiguously means "go stable", and every package in it should
  leave the channel. Drop the special case: a dependency bump follows the
  release channel like any other bump.
  </details>
- [`74707c5`](https://github.com/r5n-labs/clis/commit/74707c5) fix(sisyphus): correct prerelease arithmetic and stone merging
  <details>
  <summary>Details</summary>

  VersionCalculator passed the base version through untouched whenever a
  prerelease tag was present and never read the bump at all, so 1.0.0 with
  a minor bump and a beta tag produced 1.0.0-beta.1: a version that sorts
  below the already published 1.0.0, and one where a breaking change was
  indistinguishable from a typo fix. Parsing was split() and parseInt with
  no validation, so "invalid" produced NaN.0.1 and PackageUpdater wrote it
  straight into package.json.
  
  Add a strict semver module and rebuild the calculator on node-semver inc
  semantics, where a release-level increment applied to a version that
  already carries a prerelease drops the prerelease onto the core instead
  of advancing it. Because the core already encodes base plus accumulated
  bump, entering, continuing, escalating and leaving a prerelease all come
  out right with no persisted state:
  
    1.0.0        + minor + beta => 1.1.0-beta.0
    1.1.0-beta.0 + patch + beta => 1.1.0-beta.1
    1.1.0-beta.1 + major + beta => 2.0.0-beta.0
    1.1.0-beta.1 + patch        => 1.1.0
  
  Every stable path is unchanged. Invalid versions, unknown bump types, a
  normal bump applied to a snapshot version, and a prerelease tag that
  would move a version backwards are now rejected before anything is
  written.
  
  Stone.merge omitted Snapshot from its collect loop, so snapshot packages
  vanished whenever a second stone was pending, and it resolved
  conflicting prerelease tags by silently taking the first, applying it to
  every package in the merge. Snapshots are now collected, a package
  requested as both a snapshot and a normal release is a hard error, and
  the merge set must be tag homogeneous. Commits dedupe by hash with their
  package attribution unioned, and mergeAll no longer short-circuits on a
  single stone, so one stone listing a package under two bump keys can no
  longer produce a duplicate git tag mid-release.
  
  The npm dist-tag now follows the release channel instead of publishing
  every prerelease as latest.
  </details>
- [`d5ff33e`](https://github.com/r5n-labs/clis/commit/d5ff33e) fix(sisyphus): propagate dependents transitively and honour ignore
  <details>
  <summary>Details</summary>

  Dependent discovery walked exactly one hop from the initially selected
  packages, so a change to a package deep in the graph left its indirect
  consumers pinned to a stale version. It also derived edges from
  dependencies and devDependencies only, ignoring peerDependencies and
  optionalDependencies, which PublishManifest resolves at pack time.
  
  Replace findDependencyPackages with a worklist that runs to a fixed
  point over the bump lattice, so cycles terminate and output is sorted.
  Package now carries the workspace edges it declares, with the kind and
  the specifier retained, and WorkspaceScanner no longer owns graph
  semantics.
  
  Release-bearing edge kinds and range awareness are configurable via the
  new dependents config. Both defaults reproduce today's release sets:
  every kind is release bearing, and every dependent is released
  regardless of whether its published range still admits the new version.
  devDependencies stay in the defaults because bundled CLIs inline their
  workspace dependencies at build time.
  
  config.ignore was written by migrate but read nowhere. It is now
  enforced when seeding, when propagating, and when materialising a
  release plan, and propagation never traverses through an ignored
  package.
  
  Release sets are now topologically ordered so a dependency is tagged and
  published before the dependent that pins it.
  </details>

### 🪨 Tests

- [`6b41476`](https://github.com/r5n-labs/clis/commit/6b41476) test(sisyphus): make the pack-race fixtures deterministic
  <details>
  <summary>Details</summary>

  The pack watcher slept 100 ms and hoped the orchestrator was mid-pack by
  then; under load the mutation landed before the post-build source check
  and the test reported the wrong guard. Wait for the staging directory
  the orchestrator creates right before packing instead, which pins the
  mutation to the window the test is actually about.
  
  Raise the bun test timeout to 30 s: the release suites spawn git, npm and
  bun per test and exceed the 5 s default on a busy runner.
  </details>
- [`5353552`](https://github.com/r5n-labs/clis/commit/5353552) test(sisyphus): pin the archived-stone fix and close review leftovers
  <details>
  <summary>Details</summary>

  The archive fix shipped without a regression test; add one that fails
  against the previous rename-the-file behaviour and passes against the
  written-from-plan behaviour.
  
  Also: drop the unreachable Exit around Bun.Glob matching rather than
  leave dead error handling, kill the build subprocess if draining its
  streams rejects, and report the release commit for a release that
  creates no ledger, so a tags-only roll --json no longer says null.
  </details>

### 🪨 Build

- [`243d6bc`](https://github.com/r5n-labs/clis/commit/243d6bc) build(sisyphus): raise the bundle budget to 256 KB
  <details>
  <summary>Details</summary>

  The release-correctness work grew the bundle to 245 KB, past the 240 KB
  guard, so the build failed on a clean checkout.
  </details>

### Dependency updates
- `@r5n/tools` 0.2.1 → 0.2.2

## 🐛 0.9.1 (2026-08-03)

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

## ✨ 0.9.0 (2026-07-28)

### 🪨 feat: harden profile and release workflows

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## 🐛 0.8.2 (2026-07-20)

### 🪨 Update GitHub Actions to Node 24



## 📦 0.8.1 (2026-07-20)

### Dependency updates
- `@r5n/cli-core` 0.4.0 → 0.4.1
- `@r5n/hydra` 0.9.0 → 0.9.1

## ✨ 0.8.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup
- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

### 🪨 Bug fixes

- [`6b18017`](https://github.com/r5n-labs/clis/commit/6b18017) fix(sisyphus): preserve package.json formatting when bumping versions
- [`c164b2f`](https://github.com/r5n-labs/clis/commit/c164b2f) fix(sisyphus): reject publishing manifests that depend on private workspace packages
- [`c4ebacc`](https://github.com/r5n-labs/clis/commit/c4ebacc) fix(sisyphus): make release committer match the configured author

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`28d36e3`](https://github.com/r5n-labs/clis/commit/28d36e3) chore: rebrand release identity to r5n-bot and add sisyphus logo
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.7.0 (2026-07-20)

### 🪨 Features

- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

### 🪨 Bug fixes

- [`c164b2f`](https://github.com/r5n-labs/clis/commit/c164b2f) fix(sisyphus): reject publishing manifests that depend on private workspace packages
- [`c4ebacc`](https://github.com/r5n-labs/clis/commit/c4ebacc) fix(sisyphus): make release committer match the configured author

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`28d36e3`](https://github.com/r5n-labs/clis/commit/28d36e3) chore: rebrand release identity to r5n-bot and add sisyphus logo
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

## ✨ 0.6.0 (2026-07-19)

### 🪨 Features

- [`bed3777`](https://github.com/r5n-labs/clis/commit/bed3777) feat(sisyphus): publish manifests with resolved workspace and catalog protocols
- [`3023901`](https://github.com/r5n-labs/clis/commit/3023901) feat(sisyphus): install sis bin alias alongside sisyphus

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## 🐛 0.5.1 (2026-07-19)

### 🪨 Bug fixes

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore
- [`5cc709f`](https://github.com/r5n-labs/clis/commit/5cc709f) fix(sisyphus): use spinner error styling on failure paths

### 🪨 Tests

- [`4454834`](https://github.com/r5n-labs/clis/commit/4454834) test(core,sisyphus): add unit tests for pure functions (#11)

### 🪨 Chores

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

- [`698f737`](https://github.com/r5n-labs/clis/commit/698f737) [r5n-86] [Hydra] `update` command (#17)
- [`32916fb`](https://github.com/r5n-labs/clis/commit/32916fb) [r5n-0] gitlab support, `actions` command improvements/fixes (#14)
- [`644bde3`](https://github.com/r5n-labs/clis/commit/644bde3) [r5n-83] `actions` command (#7)
- [`3764b4b`](https://github.com/r5n-labs/clis/commit/3764b4b) [R5N-80] Add `pr` command to create stones from pull requests (#4)
  <details>
  <summary>Details</summary>

  Co-authored-by: Ice <17621507+ice-chillios@users.noreply.github.com>
  </details>
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

## ✨ 0.5.0 (2026-03-07)

### 🪨 Rewrite to class-based architecture with immutable domain model

<details>
<summary>Description</summary>

  Complete rewrite from function-based commands to class-based OOP with domain-driven design.
  
  Key changes:
  - Commands: standalone functions → classes extending BaseCommand with typed context
  - Domain: plain types → immutable objects (Package, Stone, Commit) with static factories and withX() transformers
  - Storage: markdown table stones → JSON files
  - Services: scattered helpers → clear service classes (WorkspaceScanner, StoneManager, ChangelogGenerator, etc.)
</details>

### Dependency updates
- `@r5n/cli-core` 0.1.0 → 0.2.0
