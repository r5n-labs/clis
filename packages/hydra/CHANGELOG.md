# @r5n/hydra

## 🐛 2.0.1 (2026-12-07)

### 🪨 Documentation

- [`53c9d23`](https://github.com/r5n-labs/clis/commit/53c9d23) docs(hydra): drop the removed legacy namespace from the schema descriptions (#163)
  <details>
  <summary>Details</summary>

  schema.json ships in the package and editors show its descriptions, but eight of them still named hydra legacy commands. Only descriptions change; no key or type does.
  </details>

## 🚨 2.0.0 (2026-12-07)

### 🪨 Breaking changes

- [`9cb44ae`](https://github.com/r5n-labs/clis/commit/9cb44ae) feat(hydra)!: make profiles the only model and add a supervisor (#158)
  <details>
  <summary>Details</summary>

  Pools never replaced a fleet of persistent macOS runners, so the pool
  model is removed and profiles are the only model. Profiles gain parallel
  create, start and stop with a wait for GitHub to show the runners online,
  a supervisor that restarts fallen runners and deletes stale registrations,
  a launchd or systemd service for it, and a rolling update in batches.
  
  Hydra keeps the config format of 0.13: only `alerts` and `desired` were
  added, so a 0.x fleet needs no migration beyond selecting its home.
  
  BREAKING CHANGE: every pool command and the pools and fleet sections of
  config.json are gone, and `hydra legacy <command>` is now `hydra
  <command>`, with `hydra legacy halt` as `hydra stop`. `hydra create`
  reports registration failures in the result document (`failed[]`) instead
  of an error document. The alert queue moves to version 2 and the alert
  reasons are alert-undelivered, runner-crash-loop, runner-down,
  runner-offline, sink-stopped and test.
  </details>

## 🐛 1.1.7 (2026-12-05)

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

## 🐛 1.1.6 (2026-12-05)

### 🪨 Update the launcher line that starts the CLI



### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 1.1.5 (2026-12-05)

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
- [`5f82b0b`](https://github.com/r5n-labs/clis/commit/5f82b0b) refactor(hydra): share driver, command and schema helpers (#141)
  <details>
  <summary>Details</summary>

  * test(hydra): pin tool timeout counting and output redaction for both slot drivers
  
  The tart driver had no hung-call test, and nothing pinned that a secret is
  redacted from the tool's stdout, or that a failure keeps only the last ten
  stderr lines. The container and tart tools carry the same logic twice, so
  pin it for both before the two copies are merged.
  
  * refactor(hydra): run both slot driver tools through one tool runner
  
  The container and tart tools carried the same call body twice: argv guard,
  stdin secret zero-fill, spawn failure as a typed missing error, the count of
  timeouts in a row, output redaction and the stderr tail of a failure. Move it
  into createToolRunner, which takes the driver's own error class, and keep each
  tool to its types, limits and (for tart) the detached launch.
  
  The three-timeouts threshold becomes one constant instead of two, and the
  tart-only TartCall, TartOutput and unused failure exports go with the copy.
  Redaction, error text and counting are unchanged and pinned by the tool and
  hung-call tests.
  
  * refactor(hydra): drop the field-by-field copies after scale set schema parsing
  
  banditypes' object() already builds a new object from the schema keys only,
  and the count, text and label parsers never yield undefined, so mapping the
  statistics, job base and label results into identical literals copied
  objects that were already fresh. A 60000-case comparison of the old and new
  schemas (extra keys, nulls, wrong types, key order) found no difference.
  Pin that job messages carry no unknown wire fields such as messageType.
  
  * refactor(hydra): share the slot drivers' polling, host figures and control stripping
  
  The container and tart drivers each declared the same not-ready polling
  loop, the same unresponsive host finding, the same MiB/GiB figures for host
  capacity and the same control-character regex (a fourth copy sat in the
  slot log writer). Keep one of each in drivers/shared.ts and tool-runner.ts;
  the drivers pass their own error class, so error text is unchanged.
  
  * refactor(hydra): keep one runner release table and one no-content parser
  
  The poll demand source and the REST registrations each declared the same
  map from a runner deletion to a release, and the runner and runner group
  modules each declared the same no-content schema. Export one of each next
  to the type or schema it belongs with.
  
  * refactor(hydra): read golden and image records through one trusted reader
  
  The golden and image record modules each held the same ownership and mode
  check and the same loop that lists the .json files of a trusted directory,
  skips untrusted files and drops records that fail to parse or validate.
  Keep the check and the loop in images/trusted.ts and let each module pass
  only its own schema and validity rules. A probe over trusted, writable,
  symlinked, malformed and unpinned records returned the same results from
  the old and new readers.
  
  * test(hydra): pin that the demand clock's sleep wakes on abort
  
  Nothing failed when the sleep ignored its signal, so a loop could outlive
  its supervisor by a whole interval. Pin the contract before the sleep moves
  onto the platform timer.
  
  * refactor(hydra): sleep on the platform timer in the demand clock
  
  abortableSleep hand-rolled a promise with a timer and an abort listener.
  timers/promises does the same, clears its timer on abort and rejects with
  AbortError, which is swallowed so the sleep still resolves on abort and
  never rejects. Probed under Bun for a pre-aborted signal, an abort mid-sleep,
  a full sleep, listener cleanup and out-of-range delays.
  
  * refactor(hydra): use core's attempt helpers where a catch only returns a fallback
  
  Twelve try/catch blocks in the drivers, images, providers and ledger schema
  existed only to turn a throw into undefined, null, false or a default, and
  the container inventory carried its own copy of attempt under the name
  safely. Run them through attempt and attemptAsync from @r5n/cli-core; every
  guarded expression is the one the old try block held, so what is caught is
  unchanged.
  
  * refactor(hydra): read error codes and messages through core's helpers
  
  Twenty NodeJS.ErrnoException casts, four (error as Error).message casts and
  ten copies of the instanceof-Error message ternary sat in the drivers, host,
  github, images, providers and supervisor modules, while some files already
  used core's errorMessage. Use hasErrorCode, errorCode and errorMessage
  everywhere in those directories (the scale set transport stays as ported).
  For every thrown Error the results are the same; a non-object throw now
  reads as no code instead of raising a TypeError from the cast. The local
  response reader in the GitHub client is renamed responseMessage to free the
  name.
  
  * test(hydra): share one failure helper across the six test files that wrote their own
  
  Six files each declared an async failure function that awaits a promise and
  returns its rejection; three narrowed with instanceof and three cast. Add
  failureOf(kind) in tests/helpers and build each file's failure from it, so
  the cast copies now check the error class as well. A promise that resolves
  or rejects with another class fails with a message naming the class.
  
  * test(hydra): keep the fake tools' call log, state update and shim in fake-state
  
  The container, tart and pfctl fakes each wrote the same call-log reader, the
  same exec shim for the bun script, and (container and tart) the same locked
  read-change-write update, and pfctl had its own load and save beside the
  shared ones. Grow fake-state with readCalls, writeShim and an update from
  stateFiles, give stateFiles a file name so pfctl can use it, and keep the
  pfctl update unlocked as before.
  
  * test(hydra): build the cleanup options once for the eight performCleanup calls
  
  Each call spelled out the same seven option lines; only entries, targets and
  the dry-run flag differed in most. A local clean helper holds the defaults
  and each test passes what it changes. Names and assertions are unchanged.
  
  * test(hydra): table the tailLines and formatFileSize cases
  
  Five tailLines tests and three formatFileSize tests each held one or two
  assertions. Move the same inputs and expected values into two test.each
  tables; every case keeps its name.
  
  * test(hydra): build the repeated pool plan and runner archive fixtures once
  
  poll-priority built the same tart pool plan in two tests, and
  runner-lifecycle packed the fake runner download into an archive with the
  same six lines in two tests. Name each as a local helper.
  
  * refactor(hydra): use core attempt helpers for the swallow-and-return-undefined wrappers
  
  Thirteen functions repeated the same try, return, catch, return undefined
  shape. They now call attempt or attemptAsync from the framework, which
  catches everything exactly as before. Three single-use wrappers are inlined
  and the two registration key parsers share urlScopeKey.
  
  * test(hydra): build the CLI test environment in one helper
  
  Ten command tests rebuilt the same HOME, HYDRA_HOME and NO_COLOR environment
  around runHydra. hydraEnv now builds it, with overrides for the few variables
  a suite needs.
  
  * test(hydra): pin the hints that command failures print
  
  Fifteen command sites turn a typed failure into an Exit with a hint, and
  nine of those hints had no test: a damaged guard record or ledger, too many
  scale-set pools for the host daemon, a failed image build, a refused scale
  set lookup or deletion, unusable Discord settings, promote refusals, pool
  setting help and install script errors. Pinning them first lets the sites
  move to one helper without changing what the operator reads.
  
  * refactor(hydra): convert typed failures to exits through one helper
  
  Sixteen command sites caught one error type and rethrew it as an Exit with a
  hint, each in its own try and catch. exitOn and exitOnAsync take the error
  type, the hint (or a function of the error) and the work, and pass every
  other error through untouched. The sites that caught any error now name
  Error, which removes their casts, and the ledger repair hint is shared.
  
  * test(hydra): share the prune image and slot log fixtures
  
  prune.test.ts and prune-command.test.ts wrote the same image record and slot
  log builders, differing only in the clock they aged files against. One
  helper takes that clock, and the tempHome wrapper that only returned
  tempRoot goes.
  
  * test(hydra): pin the refusal and hint of profile remove and cleanup --work
  
  Both texts were written by their own confirmation blocks and no test read
  them, so folding the blocks into the shared consent helper could have
  changed what an operator sees off a terminal.
  
  * refactor(hydra): let consented take the hint and test the terminal through core
  
  Three commands kept their own copy of the not-on-a-terminal check, the usage
  error and the confirm prompt. consented now takes the refusal and the hint,
  asks core's canPrompt whether a terminal is available and covers them, so the
  duplicate hasTerminal goes. The texts are unchanged.
  
  * test(hydra): pin the dry-run summaries of drain, deregister and wipe
  
  Only the reconcile summary was read by a test, so four near-identical
  blocks could not be merged without risking the other three texts.
  
  * refactor(hydra): share the empty, dry-run and consent steps of the fleet commands
  
  Deregister, wipe, drain and reconcile each repeated the same three steps: say
  there is nothing to do, preview under --dry-run, then ask for consent, with
  the result document written on each early exit. proceedWith takes the count
  and the command's own texts, so every message stays as it was.
  
  * test(hydra): pin the unreachable daemon hint of net verify
  
  host status was the only command whose failure to reach the daemon was read
  by a test, though net verify prints the same hint through its own copy.
  
  * refactor(hydra): ask the host daemon through one function
  
  host status and net verify each connected, queried, closed the client and
  turned a client failure into the same hint. askHost does it for both, the
  socket flag is declared once, and the budget flag now lives beside the
  budget reader that host serve, host-budget and net print already share.
  
  * refactor(hydra): keep one stop signal promise for serve and host serve
  
  Both commands carried the same signal list and the same promise that resolves
  on the first SIGINT or SIGTERM and unregisters both handlers.
  
  * test(hydra): declare the exit code and file mode constants once
  
  Eighteen command tests redefined SUCCESS, FAILURE, USAGE, EXECUTABLE_MODE or
  PRIVATE_FILE with the same values. They now come from the CLI test helper
  that most of them already import. Tests of the supervisor, drivers, GitHub,
  providers, host and images keep their own copies.
  
  * test(hydra): drop the refusal unit test that prune --yes already covers
  
  The image remover refusal text is asserted at the CLI boundary, in the text
  and in the JSON failure detail. The unit test restated the same string, and
  the remover shim no longer needs an exit code parameter.
  
  * refactor(hydra): read error codes and messages through core instead of casting
  
  Twenty places cast a caught value to Error or ErrnoException to read its
  message or code. They now use errorMessage, errorCode and hasErrorCode, which
  accept any thrown value. The Discord timeout code is left alone: it reads a
  numeric DOMException code that errorCode would turn into a name.
  
  * test(hydra): pin the no-profile refusal of reconcile, cleanup and remove
  
  Only status and profile list had their refusal read by a test, so the five
  copies of it could not be merged without risking the other commands.
  
  * refactor(hydra): name the no-profile refusal once and drop the connectFleet forwarder
  
  Five commands wrote the same no-profiles exit, and connectFleet only called
  githubConnection. requireProfiles holds the refusal and its callers use
  githubConnection directly. The helpers left alone are the two ownProfile
  copies, whose shared import would cost more lines than it saves.
  
  * refactor(hydra): validate whole numbers through one schema module
  
  The safe positive integer check was written out in a dozen files and the
  bounded form twice. One definition keeps the rule in one place.
  
  * test(hydra): pin the refusal of unsafe tart provisioning values
  
  The provisioning script quotes DNS servers and layout values into a root
  shell script. Nothing failed if that check disappeared, so pin it before
  the two guest renderers share it.
  
  * test(hydra): take the driver suites' temporary roots from cli-core
  
  Five suites and two fake tools each made their own temporary directories
  and removed them by hand. The fake tools now receive their root, so one
  factory owns creation and removal. No driver canonicalises paths, so the
  factory's real paths do not change what these suites exercise; job-hooks,
  legacy-fleet and the runner fleet fixture keep their own directories for
  that reason.
  
  * test(hydra): keep the error type pinned for an image tool that refuses
  
  The dropped refusal unit test was the only one that checked this path
  rejects with PruneError. It is a second row of the cannot-start test.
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

### Dependency updates
- `@r5n/cli-core` 0.7.4 → 0.7.5
- `@r5n/tools` 0.5.3 → 0.5.4

## 🐛 1.1.4 (2026-12-03)

### 🪨 Refactoring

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
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## 🐛 1.1.3 (2026-12-03)

### 🪨 Refactoring

- [`86bbb44`](https://github.com/r5n-labs/clis/commit/86bbb44) refactor(hydra): remove duplicated test scaffolding and local helpers (#123)
  <details>
  <summary>Details</summary>

  * chore(hydra): remove the unused selectProfile picker
  
  Its last callers went away when the CLIs moved to cli-core v1, so the
  interactive profile picker and its select import were dead code.
  
  * refactor(hydra): stop exporting names only their own module uses
  
  accepts, the socketPath function, POLL_INTERVAL_MS and the Account,
  InitResult and Migration types are used only inside the file that
  declares them; no module or test imports them, so the exports only
  widened the package's internal surface.
  
  * refactor(hydra): use cli-core errorMessage instead of local copies
  
  Nine modules each declared a private message, reason or errorText
  helper with the same body as cli-core's errorMessage. Using the shared
  helper leaves one definition of how an unknown failure becomes text.
  
  * refactor(hydra): keep one list of the non-routable IPv4 blocks
  
  The softnet block list, the pf hydra_block4 table and the public
  address check each spelled out the same eleven blocks, and the
  reference documents the first two as the same list. One exported
  NON_ROUTABLE_BLOCKS in net/ipv4 removes the risk that they drift; the
  public check adds the three documentation ranges to it. The rendered
  order is unchanged.
  
  * test(hydra): spawn the CLI through one runHydra helper
  
  About twenty suites each declared CLI_PATH and copied the same
  spawn-and-collect block, differing only in the environment and in which
  fields they returned. tests/helpers/cli.ts now exports CLI_PATH and
  runHydra, built on cli-core's runProcess; each suite keeps its own cwd,
  HOME and environment. The plutil and sh helpers use runProcess directly.
  
  * test(hydra): wait with cli-core until instead of eight local copies
  
  Eight suites carried the same poll-until-deadline loop with their own
  WAIT_MS and STEP_MS. cli-core's until has the same message and a 5 s
  budget; the three suites that used 3 s only fail later when a wait
  never ends.
  
  * test(hydra): share the Linux pool and serve fixtures
  
  The serve, serve-slots and guard-watch suites copied the same supervisor
  timing, Linux PoolConfig and slot spec (differing only in runner group
  and image), and host-budget and pools-config copied the same JSON Linux
  pool. tests/helpers/pools.ts holds one of each, with the runner group
  and image as parameters.
  
  * test(hydra): share the fake tools' state file and lock
  
  The fake container and tart tools had the same load, atomic save and
  directory lock, differing only in the state type, because the tart fake
  began as a copy of the container fake. tests/helpers/fake-state.ts now
  holds them; both fakes still re-run themselves from the same directory,
  so the child processes resolve the import.
  
  * test(hydra): table the GitHub URL parsing cases
  
  The seventeen one-sentence tests become one table of accepted URLs and
  one of refused URLs. Every URL keeps its own row, including those that
  shared a test, and the two describeGitHubTarget cases become a column
  of the accepted table.
  
  * test(hydra): create host fixture directories with tempDirectoryFactory
  
  Fifteen suites tracked their temporary roots in a roots array and
  removed them through the local tempRoot and removeRoots helpers, which
  did what cli-core's tempDirectoryFactory does (real path, removal after
  each test). The suites now use the factory and the local helpers are
  gone. Where a suite's afterEach stops daemons, supervisors or fakes, the
  factory is created after that hook so the directories are still removed
  only once those have stopped.
  
  * test(hydra): use tempDirectoryFactory for per-test temporary roots
  
  Twenty-two suites kept a roots array, pushed each mkdtemp result into it
  and removed them in afterEach, or made and removed one directory in
  beforeEach and afterEach. They now take their directories from
  cli-core's tempDirectoryFactory, created after any afterEach that stops
  servers or fakes so the removal still runs last.
  
  job-hooks and legacy-fleet keep their own directories: they test path
  canonicalisation and runner process matching, which a real-path root
  would no longer exercise on macOS.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 🐛 1.1.2 (2026-12-03)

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

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## 📦 1.1.1 (2026-12-01)

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 1.1.0 (2026-12-01)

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

- [`e294a7a`](https://github.com/r5n-labs/clis/commit/e294a7a) feat(hydra): give read-only checks JSON output (#83)
  <details>
  <summary>Details</summary>

  driver list, driver check, guard check, image list, prune, host-budget
  check and toolchain verify exited with a usage error when asked for
  --json, so agents had to parse their text. Each now writes one document
  and keeps its text output and exit codes.
  
  image list reads the home only, so it no longer refuses to run in a
  directory that holds another Hydra home.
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

## 🚨 1.0.0 (2026-11-30)

### 🪨 Features

- [`2e82c8b`](https://github.com/r5n-labs/clis/commit/2e82c8b) feat(hydra): runner scale set client
  <details>
  <summary>Details</summary>

  Pools are to take demand the way Actions Runner Controller does: from a
  runner scale set, which GitHub fills with the jobs its labels and runner
  group admit, so no repository has to be polled and no runner has to
  wait idle. Hydra had no client for that API.
  
  src/github/scaleset is a TypeScript port of the calls and the listener
  contract of the MIT-licensed actions/scaleset Go client at v0.5.0:
  
  - exchange a registration token, minted with the App or gh credentials,
    for an Actions service URL and admin token through RemoteAuth, and
    exchange again a minute before the admin token expires;
  - get a runner group by name, and get, create, list and delete scale
    sets in it; a scale set is created with its full label set and runner
    updates disabled, and a label change is reported rather than patched;
  - open, refresh and close the one message session a scale set allows,
    long-poll its queue with the advertised capacity, acknowledge
    messages, acquire jobs and generate just-in-time runner
    configurations;
  - read, find by name and remove runner registrations, reporting a
    runner that still runs a job as busy;
  - run the listener loop: the session statistics first, then every poll,
    with a message acknowledged only after its handler succeeds.
  
  Its own fetch layer never follows a redirect, bounds each poll attempt
  at two minutes, retries reads and rate limits but never a create, and
  keeps every token out of its errors. It refuses an Actions service or
  message queue URL that is not https on *.actions.githubusercontent.com,
  or on the configured API host, before it sends a token there. A
  just-in-time configuration is held behind a value that prints as
  [redacted].
  
  THIRD_PARTY_NOTICES.md carries the upstream licence and ships in the
  package. The tests run against a fake scale set service only: long-poll
  holds, queue token refresh, session conflicts, redelivery of messages
  that were not acknowledged, 50-job bodies with authoritative
  statistics, cancelled reassignments and refused service hosts.
  </details>

### 🪨 Features

- [`cc87ace`](https://github.com/r5n-labs/clis/commit/cc87ace) feat(hydra): Linux slots with Apple container on macOS
  <details>
  <summary>Details</summary>

  Pools on a Mac need a driver that runs every Linux job in a guest made
  for it and destroys the guest afterwards, without giving the job any way
  back to the host. Apple container gives each container its own VM, but
  its networks share bridges when they are created and deleted under churn,
  and its commands can block indefinitely, so the driver must keep its
  networks and bound every call.
  
  The apple-container driver creates each guest from the Linux runner
  image pinned by digest, named with the fleet's prefix and labelled with
  its fleet, pool and whether it holds secrets. Guests run with every
  capability dropped except SETGID and SETUID, which init needs to switch
  to the runner's user; Docker pools get a fixed list instead, and only
  pools that ask for other architectures get Rosetta. Every argument list
  passes the shared guard, so no call carries a host share, nested
  virtualisation or the runner configuration, and after create the driver
  reads the guest's configuration back and deletes any guest that mounts,
  publishes or forwards anything.
  
  Each guest takes a network from a persistent per-fleet pool: the fleet's
  private range split into named subnets that the driver creates once,
  never with --internal, and never deletes. A network that any container
  is attached to is never reused, and mismatched, overlapping or unplanned
  networks are reported and left alone.
  
  The driver starts the guest, waits for its init, hands the configuration
  over standard input through accept and waits for the runner, reads state
  from the container list and the guest's process names, reads console
  logs only from pools without secrets, and stops and deletes the guest on
  destroy. Every container call has a hard time limit and kills only its
  own process; three time-outs in a row stop new guests until a host check
  finds the tool answering. The host check requires the pinned version of
  the command and of its services.
  
  The process runner of the image build moves to a shared module that also
  feeds standard input and bounds the wait for a killed process. The tests
  drive the driver and hydra driver check against a fake container tool.
  </details>

### 🪨 Features

- [`d702a3f`](https://github.com/r5n-labs/clis/commit/d702a3f) feat(hydra): slot driver interface and host checks
  <details>
  <summary>Details</summary>

  Pools are to run every job in a guest created for that job and
  destroyed afterwards, with whatever isolation the host offers: Apple
  container or Tart VMs on macOS, Firecracker microVMs or rootless Podman
  with gVisor on Linux, or a dedicated host user for macOS jobs that hold
  no secrets. The supervisor, the scheduler and reconcile need one
  contract for all of them, and one place that decides which driver a
  pool may use.
  
  The driver interface covers capabilities, the host check, the capacity
  left, create, start, the just-in-time hand-over over stdin, runner
  diagnostics, state, destroy, verify-gone, list and health. One catalogue
  holds each driver's capabilities (guest systems, isolation boundary,
  Docker, other architectures, desktop session, network filter, whether it
  may serve secret-bearing pools) and its platform needs.
  
  auto takes the first driver, in a fixed order per host and guest system,
  that runs on this host and meets the pool's needs; it never takes the
  native driver. A named driver on the wrong host system, or without what
  the pool needs, is refused. podman-gvisor serves a secret-bearing pool
  only when weaker isolation is allowed, and native never does. The host
  check reads the system, architecture, macOS version, /dev/kvm access and
  cgroup v2 first, and runs a driver's own checks only on a host that
  meets them. A driver whose check fails is unavailable; nothing falls back
  to another driver.
  
  Every driver argument list passes one guard that refuses host shares,
  suspend options, --virtualization and any argument holding the
  just-in-time configuration. That configuration is wrapped so that it
  never prints, serialises or lands in an error message. Every destroy
  passes one guard too: the slot must be the driver's own, carry the fleet
  prefix, not be protected and be recorded.
  
  hydra driver list shows each driver, whether this host meets its needs,
  whether this version includes it and what auto picks here. hydra driver
  check prints each finding with its fix and exits with code 1 while a
  checked driver is unavailable. Neither reads config.json. No driver is
  built in yet, so check reports each as not included until the drivers
  land. An in-memory driver backs the tests.
  </details>

### 🪨 Features

- [`be9b5b5`](https://github.com/r5n-labs/clis/commit/be9b5b5) feat(hydra): pf anchor for container networks on macOS
  <details>
  <summary>Details</summary>

  Apple container gives every Linux guest its own VM, but the guest's
  network still reaches the host's own addresses, the LAN, other guest
  networks and link-local services such as cloud metadata. On macOS 27
  every container command can also hang while no process holds a pf
  enable reference. The host daemon is the one root process Hydra has, so
  it now owns both.
  
  hydra host serve renders an anchor, com.apple/hydra, under the
  anchor "com.apple/*" point that the system's pf.conf already evaluates,
  so pf.conf and the main ruleset are never edited. Its IPv4 rules match
  only packets from the fleets' guest ranges: they drop traffic to the
  host's own addresses and to private, shared, loopback, link-local,
  multicast and reserved ranges, pass TCP, UDP and ICMP to everything else,
  and drop all IPv6 that arrives on a bridge whose address lies in a guest
  range.
  
  At start the daemon takes a pf enable reference with pfctl -E, records
  its token in a private file and releases the token an earlier run
  recorded only once it holds the new one; it never releases its own, so
  pf stays enabled for the guests it protects. It loads the anchor from a
  private file and reads it back. Every 60 seconds it checks again: it
  takes a new reference when pf was disabled, reloads an anchor changed
  outside the daemon and records what changed, re-renders when a guest
  bridge or a host address appears, and reports a missing anchor point
  instead of fixing it. Every pfctl call has a hard time limit. While the
  anchor does not hold, the daemon admits no new linux guest.
  
  The host budget gains each fleet's guestRange, required for fleets that
  may lease linux guests, inside the private IPv4 blocks and never
  overlapping another fleet's. The fleet sockets gain net.status, hydra
  net print renders the anchor without root, and hydra net verify asks the
  daemon for a fresh check and exits with code 1 unless the anchor holds.
  
  The IPv4 helpers of the Apple container network pool move to src/net so
  the budget and the anchor share them. The tests run the daemon and the
  anchor against a fake pfctl.
  </details>

### 🪨 Features

- [`cb85eb2`](https://github.com/r5n-labs/clis/commit/cb85eb2) feat(hydra): Linux runner image for container drivers
  <details>
  <summary>Details</summary>

  Container drivers are to start every Linux job in a fresh guest made
  from one image, hand that guest a just-in-time runner configuration and
  destroy it after the job. They need an image whose inputs are pinned, and
  guest files that keep the configuration off every command line and log
  and never run the job as root.
  
  hydra image build linux renders a Containerfile and the guest files into
  a private temporary directory, builds them with container on macOS or
  podman on Linux under a time limit, reads the image's digest and records
  it, with the tag, architecture, variant and runner version, in a 0600
  file under images/ in the home. --docker adds Docker Engine, containerd
  and buildx; --arch, --builder and --dry-run choose the architecture, the
  tool and a print-only run.
  
  The image starts from ubuntu:24.04 pinned by digest. The runner, Bun and
  the Node.js LTS lines come from fixed HTTPS URLs checked against recorded
  SHA-256 sums, Node.js into the tool cache setup-node reads, and Docker's
  packages at pinned versions from its signed apt repository behind a
  checksummed key. There is no sudo and no service manager.
  
  Under /opt/hydra-guest, root-owned and read-only:
  
  - init, the guest's first process, starts dockerd in the Docker variant,
    reports ready, waits for the configuration, deletes it and runs
    Runner.Listener as uid 1001 through setpriv without inheritable
    capabilities or new privileges, with the configuration only in its
    environment, then exits with the runner's code;
  - accept reads exactly one line of base64 from standard input into a
    0600 file on the RAM disk and refuses a second one;
  - ready reports whether init is waiting;
  - canary.sh, the job-started hook, fails a job on a guest that kept the
    configuration, already started a job, has a non-empty workspace or a
    home that differs from the image's.
  
  The tests run the guest scripts with command shims that record every
  argument and check that the configuration never reaches one, and run the
  command against fake container and podman tools.
  </details>

### 🪨 Features

- [`55c7f99`](https://github.com/r5n-labs/clis/commit/55c7f99) feat(hydra): host daemon with leases and admission
  <details>
  <summary>Details</summary>

  Pools are to start a fresh guest for every job and keep none waiting,
  so several fleets on one host can ask for more guests than its memory,
  CPUs and disk hold. Something with a view of the whole host has to
  decide which guest starts, and that decision must survive restarts
  without letting more guests in than the host can carry.
  
  hydra host serve is that service. It reads a root-owned host budget
  file: the memory guests may commit, the vCPU each core may carry, the
  free memory to keep, the load and disk thresholds, the host's macOS VM
  cap, and per fleet its account, weight, highest priority and a ceiling
  per guest class (linux, macos-vm, native). It opens one socket per
  fleet, owned by the fleet's account with mode 0600, so the socket is
  the fleet's identity, and answers JSON lines: lease, release, report
  and status.
  
  A lease is refused at once when the fleet may not lease its class or
  one guest needs more than the whole budget. Otherwise it waits until
  the fleet is below its ceiling, the VM cap holds, committed memory and
  vCPU fit, the kernel reports normal memory pressure, free and inactive
  memory covers it after the reserve and recent grants, the load average
  is low enough and the disk state allows its class; low disk stops new
  macOS VMs and halves the budget for the rest, critical disk stops all.
  Waiting requests go by priority, then by weighted fair share between
  fleets, then in arrival order. A request held by shared resources holds
  back the ones behind it, so large and high-priority guests are not
  starved; one held only by its own ceiling does not. Nothing is
  pre-empted.
  
  Every grant and release is written to a private lease file before it
  is answered. After a restart the daemon reloads it, adopts slots a
  fleet reports without a lease, names leases the report leaves out and
  ends them only when the fleet releases them, and refuses to start from
  a torn file or one naming a fleet the budget lost.
  
  hydra host status shows a fleet its leases, its waiting requests and
  what each waits for, the budget and the live state, with other fleets
  only as totals. hydra host-budget print and check show and validate
  the budget, and check that the home's pools fit their fleet's share.
  The live readings come from sysctl, vm_stat and statfs on macOS.
  Tests use an in-memory live source, tool shims and temporary sockets.
  </details>

### 🪨 Features

- [`590b96f`](https://github.com/r5n-labs/clis/commit/590b96f) feat(hydra): demand sources for pools
  <details>
  <summary>Details</summary>

  Pools start a fresh guest for each job and keep none waiting, so they
  need to learn how many jobs wait for them without a guest to ask. Elastic
  pools should let GitHub route jobs to them through a runner scale set, as
  the Actions Runner Controller does; pools of fixed slots that share
  capacity by priority must keep seeing queued jobs while every slot is
  busy, which a scale set advertising no capacity cannot show.
  
  A demand source says how many slots a pool wants and mints one
  just-in-time runner per slot. The scale set source opens one message
  session, long-polls it with the pool's capacity, acquires the jobs it is
  offered and wants the assigned job count capped by that capacity. It
  acknowledges a message only after handling it, backs off every 30
  seconds while another session holds the scale set and alerts after five
  minutes, closes the session on stop, and degrades and alerts on a
  message type it does not know. The poll source counts the queued jobs a
  pool's labels match in the active runs of the repositories it is given
  and wants its busy slots plus those jobs, capped by its capacity; it
  mints through the REST API in the pool's runner group.
  
  Wanted slots are counted against the pool's live slots in the ledger,
  so a redelivered message never requests a slot twice. A mint that finds
  a runner of the slot's name, left by a crash between minting and
  recording it, removes it and mints again only when it belongs to the
  same scale set or carries the pool's labels and runs no job.
  
  Sources never create or delete scale sets. hydra pool add finds or
  creates a scale-set pool's scale set in its runner group, refuses one
  with other labels and records its id; hydra pool set switches the demand
  source or ceiling, and hydra pool remove deletes the scale set once the
  pool has no live slots.
  </details>

### 🪨 Features

- [`19ff700`](https://github.com/r5n-labs/clis/commit/19ff700) feat(hydra): v2 config with pools, drivers, demand sources and ceilings
  <details>
  <summary>Details</summary>

  Pools are to replace profiles: a pool runs every job it takes in a
  fresh guest made by a slot driver, takes its demand from a runner scale
  set or from polling queued jobs, and runs at most its ceiling of jobs
  at once. config.json had nowhere to describe one.
  
  config.json gains a fleet, whose id names the fleet's guests and scale
  sets, and named pools. A pool names its organisation or repository URL,
  its runner group (organisations only), its full label set, its guest
  system, a driver or auto, its demand source, a ceiling or none, and the
  CPUs, memory and disk of each guest. Optional settings say whether its
  jobs need Docker, other architectures or a desktop session, whether
  they hold secrets, whether weaker isolation is allowed, how long a job
  may run and the pool's priority.
  
  Every command checks both sections when it reads config.json, as it
  checks profiles. It refuses unknown settings, pools without a fleet,
  names that cannot build guest and runner names, and a named driver that
  lacks what the pool needs: its guest system, Docker at the level asked
  for, other architectures, a desktop session, or the isolation a
  secret-bearing pool needs. A macOS pool whose guests are VMs cannot
  exceed the two macOS VMs a host may run. auto is checked against every
  driver it could pick; which one it picks stays a decision per host.
  
  hydra migrate --dry-run prints the pools this home's 0.x profiles map
  to and writes nothing: the labels their runners registered with, the
  runner group they joined, auto with polled demand for macOS and scale
  set demand for Linux, the runner count as the ceiling within the VM
  limit, starting resources, and secret-bearing, because 0.x runners
  shared one host user. GitLab and Windows profiles are skipped with the
  reason.
  
  schema.json and the reference describe the new sections.
  </details>

### 🪨 CI

- [`4929105`](https://github.com/r5n-labs/clis/commit/4929105) ci: watch upstream scale set client releases
  <details>
  <summary>Details</summary>

  Hydra's runner scale set client is a port of the actions/scaleset Go
  client, pinned to one tag in src/github/scaleset/upstream.ts and in
  THIRD_PARTY_NOTICES.md. The protocol behind it is a public preview and
  upstream is still at v0, so a new release can change calls the port
  mirrors; nothing told maintainers when one appeared.
  
  A weekly workflow, also run on demand, reads upstream's releases with
  GET requests only and compares the newest stable tag (drafts,
  prereleases and other tag shapes are ignored, versions compare
  numerically) with the pinned one. When it is newer, the workflow opens
  one issue labelled upstream that lists every newer release, links the
  comparison from the pinned tag and names the upstream files to re-diff
  before the pin moves. An open or closed issue that already tracks the
  tag stops a second one, and the label is created on first use. The job
  can read contents and write issues and nothing else.
  
  The script reuses Hydra's GitHub client, so retries, rate limits and
  token scrubbing behave as in the CLI, and it is not part of the
  published bundle. Its tests run the script against a fake GitHub API.
  </details>

### 🪨 Features

- [`71ceb6e`](https://github.com/r5n-labs/clis/commit/71ceb6e) feat(hydra): slot state machine and ledger
  <details>
  <summary>Details</summary>

  Pools are to start one guest per job, from nothing, and destroy it
  after the job. The supervisor that will run them needs one life cycle
  for every driver, and a record of each slot that survives a crash or a
  restart, so that it never forgets a guest, never mints a second runner
  for a slot it already holds and never destroys a guest it did not
  create.
  
  src/supervisor/slot-machine.ts is that life cycle, as a pure function
  from a slot's record and an event to its next record. A slot is
  requested, waits while the host has no room, is admitted with a lease,
  then prepares, registers its just-in-time runner, comes online, runs
  its job, finishes, and is destroyed and verified gone:
  
  - nothing exists on the host before preparing, so a drain withdraws
    such a slot; it destroys a preparing, registering or online slot, but
    never a busy or finishing one;
  - a failure or watchdog timeout from preparing to finishing, or a
    failed job-started check, records the fault and destroys the guest,
    and the slot ends quarantined instead of verified; a runner that does
    not come online in time and a start the host refuses for lack of
    resources are not faults;
  - a destroy or verification that fails ends the slot quarantined and
    undestroyed, holding its lease until a later destroy verifies the
    guest gone;
  - verified, withdrawn and quarantined are final;
  - runner events count only once the runner's id is recorded, so a
    registration can always be deleted by id;
  - every phase that can hang has a watchdog: ten minutes to prepare, two
    to come online, the pool's job limit (120 minutes by default) to run,
    five to finish and five to destroy.
  
  src/supervisor/ledger.ts appends each change as one JSON line to
  ledger/slots.jsonl in the home, flushes it to disk before it returns,
  and replays the file when opened. A change the life cycle refuses is
  never written, and every line is checked with banditypes both when it
  is written and when it is replayed. A last line cut short by a crash is
  dropped; any other bad line stops the replay with its line number. The
  ledger refuses values shaped like secrets (GitHub tokens, base64-encoded
  JSON such as a JSON web token or a just-in-time configuration, private
  keys, authorization headers, URLs with credentials, webhook URLs and
  long runs of letters and digits) and names the field, never the value.
  Its directory is 0700 and its file 0600; it refuses either when other
  users can write it or when it is a symbolic link, and refuses to append
  once another process has changed the file. destroyable() answers the
  destroy guard: only a slot recorded as destroying, or as quarantined
  and undestroyed, may be destroyed.
  
  The reference describes the phases and the ledger. No command starts
  slots yet, so nothing writes the ledger.
  </details>

### 🪨 Features

- [`aea4cbb`](https://github.com/r5n-labs/clis/commit/aea4cbb) feat(hydra): alert sinks for Discord and a fixed command, with rate limits
  <details>
  <summary>Details</summary>

  Pools run unattended, so a quarantined slot, a degraded pool or a guest
  that could not be destroyed has to reach a person. Hydra had no way to
  say anything outside its own output, and the service that runs pools
  must not start without somewhere to send such news.
  
  config.json gains an alerts section naming at least one sink:
  
  - discord posts through a webhook, or as a bot to a channel. The webhook
    URL or bot token lives in a file that must be a regular 0600 file
    owned by the user running Hydra; it is read for each message and never
    printed, logged or put in an error. Every message disables mentions
    and wraps the text in a code block, so no alert can ping anyone or
    render a link.
  - command runs a fixed argv without a shell, with the alert on standard
    input and only PATH and HOME in its environment, and stops it after
    30 seconds.
  
  Alerts use a fixed text format of at most 1,500 characters: reason
  code, fleet, pool, slot, a sanitised repository name, Hydra's detail,
  the repeat count and the time.
  
  A delivery queue keeps alerts in alerts/queue.json in the home until a
  sink takes them. It allows one message per pool and reason in 15
  minutes and counts repeats into the next one, sends at most 10 messages
  per sink in a 10-minute window and folds the rest into one digest when
  the window ends, retries failures with backoff up to 30 minutes, and
  folds a backlog of 100 into a digest rather than dropping anything. The
  Discord sink waits out X-RateLimit-Reset-After when a bucket is empty
  and retry_after on a 429, hands long waits back to the queue, and stops
  on 401, 403 or 404 until its settings or secret file change; the other
  sink hears about a stopped sink and about alerts that waited an hour.
  
  hydra alerts set discord or command checks and records a sink, and
  hydra alerts test sends a test alert to each sink and prints only the
  HTTP status and message id or the exit code; --burst n pushes n alerts
  through the limits and sends the held ones as one digest at once.
  hydra doctor lists the sinks, flags a secret file with the wrong mode,
  a stopped sink and alerts waiting over an hour, and fails for pools
  without a sink. HYDRA_DISCORD_API_URL replaces Discord's API root under
  the same rules as the GitHub one.
  
  The tests run the Discord sink and the CLI against a fake Discord on a
  loopback port and the command sink against shell scripts.
  </details>

### 🪨 Features

- [`7cf2d72`](https://github.com/r5n-labs/clis/commit/7cf2d72) feat(hydra): advertise capacity from host offers
  <details>
  <summary>Details</summary>

  A scale set is assigned as many jobs as the capacity its listener
  advertises, and a job assigned to a pool that cannot start a guest for it
  waits for a lease on the host, where it is cancelled and requeued if it
  waits too long. Scale-set pools must therefore take jobs only as fast as
  the host can start guests, and leave the rest in GitHub's queue.
  
  The host daemon gains an offer operation. A fleet lists its scale-set
  pools with their class, priority, resources, ceiling and assigned jobs;
  the daemon answers with each pool's offer, the leases of the pool's
  shape it could grant at once. It runs its own admission over the current
  leases and waiting requests followed by an endless queue of requests
  from every active pool, so priorities and weighted fair share between
  fleets split the headroom exactly as they would split real requests, and
  a request that waits for memory holds every offer at 0. A pool is active
  while jobs were assigned to it in the last 10 minutes and it requested a
  lease, gained assigned jobs or was first listed in the last 60 seconds,
  so an offer left unused goes back to the other pools. Every pool that
  could start one guest at once is offered at least one slot, overlapping
  the shares by at most one per pool, because a scale set that advertises
  no capacity is assigned no jobs at all. Offers stay within the pool's
  and the fleet's ceilings, reserve nothing, and appear in hydra host
  status.
  
  On the fleet side, createHostOffers asks for the offers every 10 seconds
  and on request, and gives each scale-set pool a capacity of its slots
  between requested and busy plus the current offer, within its ceiling.
  Slots requested since the last answer use up that answer's offer, so no
  offer is advertised twice. While the daemon does not answer every offer
  is 0, so running slots finish and no new job is taken, and the fleet
  alerts once after two minutes.
  
  Admission takes an optional refill so that the offer pass reuses it
  unchanged. The tests drive the split directly and through the daemon's
  sockets, and run a scale set demand source end to end against the daemon
  and a fake scale set service, which is assigned only the jobs the host
  can start.
  </details>

### 🪨 Features

- [`ad6efdd`](https://github.com/r5n-labs/clis/commit/ad6efdd) feat(hydra): serve pools from demand sources
  <details>
  <summary>Details</summary>

  Pools had demand sources, a slot ledger, a host daemon that grants
  leases and drivers that start guests, but nothing joined them, so no
  pool took a job.
  
  hydra serve runs one fleet's pools until SIGTERM. For each pool it
  resolves the driver, the newest recorded Linux image of the pool's
  variant and the recorded scale set, and starts the pool's demand source;
  a pool that lacks one of these is listed with the reason, alerts and
  takes no new jobs while the others are served. Each slot asks the host
  daemon for a lease, then the driver creates and starts the guest, Hydra
  mints the slot's just-in-time runner and hands it to the guest, follows
  the runner through one job, copies its log for pools without secrets,
  destroys the guest, verifies it gone, removes the registration and
  returns the lease. Every step is written to the ledger before Hydra acts
  on it.
  
  When demand drops, slots still waiting for a lease are withdrawn first;
  an online runner without a job is retired only after its registration
  is removed, as the actions runner controller does, so a runner that has
  just taken a job keeps it and no guest waits idle.
  
  A restart replays the ledger: a waiting slot asks again and gets the
  lease it already holds, a slot that was being prepared is destroyed, a
  slot whose runner was minted but not recorded mints again under its
  name, which removes the earlier registration of that name in the same
  scale set, and online and busy slots are adopted. Each connection to the
  host daemon reports the slots that hold leases, so a restarted daemon
  counts them again, and leases of ended slots are returned. Stopping
  leaves every guest running.
  
  Failures quarantine the slot; a guest that cannot be destroyed keeps its
  lease, alerts and is tried again every 15 minutes; three quarantines in
  a row degrade the pool; a driver whose health check fails takes no new
  guests. serve refuses to start without an alert sink.
  
  config.json's fleet gains networks, the private range the Apple
  container driver splits into guest networks, and dns for the guests.
  
  The integration tests run the supervisor against the fake driver, a fake
  scale set service and a real host daemon on temporary sockets: one guest
  per assigned job, a redelivered message, an idle runner retired, a
  restart that adopts a live slot, a crash between mint and record, an
  undestroyable guest and an unreachable host daemon.
  </details>

### 🪨 Features

- [`40a6eda`](https://github.com/r5n-labs/clis/commit/40a6eda) feat(hydra): pinned host toolchain and launchd services
  <details>
  <summary>Details</summary>

  The host daemon runs as root and each fleet's supervisor runs as its
  own account, so whatever binary they execute is only as trustworthy as
  the least trusted account that can change it. A toolchain taken from an
  admin's Homebrew, a PATH inherited from a login shell or a daemon that
  reads .env files from its working directory would let a job, or anyone
  with that admin account, run code as the fleet or as root. Nothing
  restarted the supervisors after a reboot either.
  
  hydra toolchain print lists the pinned artefacts to download: Bun,
  Apple container's signed installer package, Tart and softnet by SHA-256,
  and this version of Hydra from the npm registry by the sha512 integrity
  the registry publishes, which the operator passes with --integrity
  because no release can pin its own tarball. The published package needs
  nothing else: its build bundles every dependency, and a test keeps the
  manifest free of runtime dependencies. With --script it prints the
  install script for root. The script stops unless it runs as root on
  macOS on Apple silicon and the group and the parents of the prefix are
  sound, refuses a staged file that carries com.apple.quarantine, copies
  each file into a private directory and checks its digest there, accepts
  the container package only when Apple's container team signed it for
  distribution, installs everything under /opt/hydra owned by root and
  writable only by root, makes softnet setuid root for one group, and
  records the SHA-256 of every installed file. Hydra never runs it and
  never upgrades itself.
  
  The bin/hydra wrapper refuses root, reads the account's home from its
  directory entry, changes to / and runs the pinned Bun with
  --no-env-file and --no-install and a fixed environment.
  
  hydra toolchain verify, and doctor once a toolchain is installed, walk
  every recorded file and every directory above it, following links,
  and fail on a file whose checksum changed, a binary Hydra needs that is
  not recorded, anything owned by another user or writable by its group
  or others, softnet without mode 4750, or anything in /opt/hydra/bin or
  /usr/local/bin that leads somewhere another account can write. They
  also check Hydra's installed LaunchDaemons for an owner other than root,
  a writable mode and the quarantine attribute, which launchd on macOS 27
  refuses to load.
  
  hydra service print renders the LaunchDaemon for this fleet's hydra
  serve, with UserName and HOME from the directory entry rather than the
  caller's environment and only PATH, HOME, HYDRA_HOME and
  TART_NO_AUTO_PRUNE set, AbandonProcessGroup so guests outlive a restart;
  --host renders the root host daemon's, without UserName. Both use
  absolute paths under /opt/hydra, / as the working directory, KeepAlive
  and RunAtLoad. --script prints the root script that installs a reviewed
  property list only when it carries no quarantine attribute and matches
  the SHA-256 of what Hydra renders, then loads it.
  
  Tests check the pins, the scripts' shell syntax and early refusal when
  not run as root, the property lists through plutil, the walk against
  fixture trees, and the quarantine check with a real extended attribute.
  </details>

### 🪨 Features

- [`da91069`](https://github.com/r5n-labs/clis/commit/da91069) feat(hydra): reconcile scale sets and their runners
  <details>
  <summary>Details</summary>

  hydra serve removed a slot's runner registration once, right after it
  destroyed the guest. A registration GitHub still reported busy, one
  left by a crash between minting and recording, or one whose guest
  vanished stayed registered, and nothing noticed scale sets, guests or
  networks that carried the fleet's prefix without Hydra creating them.
  
  Every 5 minutes serve now lists the runners of each organisation or
  repository its pools use and deletes, by id, a registration whose slot
  has ended in the ledger. When the slot recorded no runner or another
  id, a scale-set pool first checks that the registration is in its own
  scale set. A registration named like one of a pool's slots that the
  ledger does not hold is deleted only when it is offline, idle and in
  the pool's own scale set on two rounds in a row; every other name is
  reported once and left alone.
  
  A registration GitHub reports busy, whether found by a round or handed
  over when a slot was destroyed, is retried every 30 seconds and raises
  registration-refused once after 15 minutes. An online slot whose runner
  two lookups by id at least 3 minutes apart find gone is retired through
  the existing drain, so a busy slot is never touched and a failed lookup
  changes nothing.
  
  Each round also lists the scale sets in the runner groups of the
  recorded scale sets, each driver's guests and the fleet's guest
  networks. An unrecorded scale set named for this host, a guest the
  ledger does not hold or whose slot has ended, and a network outside the
  fleet's range raise foreign-scale-set, foreign-guest or foreign-network
  once seen on two rounds in a row, mark every pool degraded and are left
  alone. Three failed rounds in a row raise reconcile-failed.
  
  The tests run the reconciler against a fake scale set service that
  also answers the REST runner list, the fake driver and a real ledger.
  </details>

### 🪨 Features

- [`ebe13e4`](https://github.com/r5n-labs/clis/commit/ebe13e4) feat(hydra): macOS VM slots with Tart and a two-VM cap
  <details>
  <summary>Details</summary>

  macOS jobs need a macOS guest, which Apple container cannot run, and
  jobs that hold signing material need a VM that dies with the job. Pools
  could name the tart driver, but this version of Hydra did not include it.
  
  The tart driver clones each guest from a promoted golden, sizes it with
  tart set and starts it detached with tart run behind softnet, whose block
  list covers private, shared, loopback, link-local, multicast and reserved
  IPv4 ranges and the host's own addresses. It waits for the guest's ready
  script, hands over the just-in-time configuration on stdin through
  tart exec -i, and reads the guest's state from the store, the tart run
  process it started and the runner's exit code in the guest. It lists
  guests from the store's vms directory rather than tart list, which leaks
  kernel APFS objects on recent macOS. Argument guards now also refuse
  softnet allow lists and bridged or host networks.
  
  At most two macOS VMs run per host. Beside the host daemon's cap, the
  driver refuses a third macOS guest from its own store and turns
  Virtualization.framework's VM limit error into a budget refusal, which
  the slot steps now record as budget-unavailable: the lease goes back
  and the slot ends verified instead of quarantined.
  
  hydra image build macos and tart-linux clone a digest-pinned base,
  refuse a macOS guest newer than the host, provision the runner and
  Hydra's guest files as root over stdin, and record a candidate with the
  SHA-256 of its disk and configuration. The secret-bearing variant mounts
  RAM disks at the runner's home and temporary directory, and its
  job-completed hook fails a job that leaves signing material elsewhere.
  hydra image promote re-checks the hashes and needs --approve with the
  disk hash for secret-bearing goldens, so they change only after their
  owner has looked; serve re-checks a secret-bearing golden at most an
  hour before cloning it. Linux guests use the same driver as a fallback.
  
  The tests run the driver and the golden build against a fake tart that
  keeps a real store directory.
  </details>

### 🪨 Features

- [`acdd0b9`](https://github.com/r5n-labs/clis/commit/acdd0b9) feat(hydra): guard runner groups and organisation policy
  <details>
  <summary>Details</summary>

  A pool's runner group decides which repositories' jobs reach its
  guests, and the fork pull request policy decides what those jobs carry.
  Both live on GitHub, where an organisation owner, or anything holding a
  credential that may edit runner groups, can open a group to more
  repositories, to public repositories or to other workflows, let fork
  pull requests run with secrets, or register a runner beside Hydra's.
  Nothing in Hydra noticed.
  
  hydra guard record reads, with GET requests only, each pool's runner
  group (its id, visibility, the repositories of a selected group, public
  repository access, workflow restriction and its workflows) or, for a
  repository pool, the repository's visibility; the fork pull request
  policy of the organisation or repository; and the runners there that
  the slot ledger does not hold, by the id it recorded at mint, which it
  accepts as they are. It writes
  them to ledger/guard.json (0600) and refuses a missing runner group or
  a secret-bearing pool open to public repositories.
  
  hydra guard check compares the same reads with the record and exits 1
  on any difference, on a runner neither minted nor accepted, on a
  secret-bearing pool open to public repositories and on a pool the
  record does not hold.
  
  hydra serve refuses to start without a record and runs the comparison
  before its pools take a job and every 5 minutes. A pool with a finding
  is drained: it takes no new jobs, a scale-set pool advertises no
  capacity, waiting slots are withdrawn and idle runners retired, and
  busy slots finish their jobs. Each new finding alerts once
  (guard-drift, or foreign-runner); the pool serves again once a check
  finds it as recorded. An unreadable record drains every pool, and so
  does serve until its first check has read GitHub; a later check that
  cannot read GitHub changes nothing, is retried after a minute and
  alerts after three rounds in a row (guard-failed). Findings name runners and repositories by id,
  so no text GitHub chose reaches an alert.
  
  The tests read a fake GitHub API: each change to a group and to the
  fork policy, foreign runners, the public-access rule, the record file's
  modes, the watch's alerts, failures and recovery, the supervisor
  draining a held pool, and both commands end to end.
  </details>

### 🪨 Features

- [`619c37c`](https://github.com/r5n-labs/clis/commit/619c37c) feat(hydra): disk thresholds and scoped clean-up
  <details>
  <summary>Details</summary>

  The host daemon already admits guests by the free space on the guests'
  volume, but nothing gave that space back: every rebuilt runner image
  stayed in the builder's store with its record, and every slot log stayed
  in the home, so a busy host drifted towards the low and critical states,
  where macOS VMs and then every guest stop starting.
  
  hydra serve now asks the host daemon for the disk state every minute.
  It prunes when it starts and once a day, at once when the state gets
  worse than normal and hourly while it stays there, and raises
  disk-pressure each time the state gets worse. While the daemon does not
  answer, the daily prune continues.
  
  A prune removes only what Hydra recorded. Runner images come from the
  records hydra image build wrote: a record must be a regular file owned
  by the user and writable by no one else, and its digest-pinned reference
  must name Hydra's runner image. Of each builder, architecture and
  variant the newest two are kept, and so is every image a running hydra
  serve starts guests from, which serve writes to serving.json in the
  home. A restart carries the earlier run's images over while its guests
  remain, and a stop removes the file only when no guest is left; when the
  file cannot be read, every image is kept. An image is deleted by its
  pinned reference with the tool that built it, and its record goes only
  after the tool succeeds, so an image the tool keeps is tried again next
  time. Each delete times out after two minutes, and a stopping serve
  finishes the item in hand and prunes no further. Slot logs go when they
  are this fleet's, regular files in a directory only the user can write,
  and older than 14 days. Nothing is followed through a link.
  
  hydra prune lists what a prune would remove and why each image is kept;
  with --yes it removes them and exits with code 1 when any item stays.
  
  The tests plan and apply prunes against temporary homes and tool shims,
  drive the disk watch with a fake clock through each state, read the
  state through a real host daemon on a temporary socket, and run the
  command end to end.
  </details>

### 🪨 Features

- [`0cde44d`](https://github.com/r5n-labs/clis/commit/0cde44d) feat(hydra): share macOS VMs by priority with polled demand
  <details>
  <summary>Details</summary>

  Pools whose fixed slots share the host's macOS VMs take demand by
  polling queued jobs, because a scale set that advertises no capacity
  sees none. Until now hydra serve polled only repository pools, so an
  organisation pool could not use polled demand at all, every poll read
  its lists afresh against the rate limit, and two pools whose labels
  both matched a job each started a VM for it.
  
  An organisation pool now polls the repositories its runner group
  admits: the selected ones, the organisation's private ones, or all of
  its repositories, by the group's visibility, without archived
  repositories and without public ones unless the group allows them. The
  group and its repositories are read again every 5 minutes, and a group
  that is missing or admits repositories in a way Hydra does not know
  fails only its own pool.
  
  Listings are conditional: the client repeats each page's entity tag in
  If-None-Match and reuses the page on a 304, which GitHub does not count
  against the primary rate limit. Entity tags are kept per URL in a
  bounded cache, and a malformed one is never stored.
  
  All poll pools of a fleet share one reading, so each repository is read
  once a round, and each queued job counts for one pool only: the
  highest-priority pool that matches it, admits its repository and takes
  new jobs with room below its ceiling, or the highest-priority match
  when none has room. Their slots wait for leases at the host daemon,
  which grants a freed VM to the waiting request with the highest
  priority, so a priority pool takes the next free VM even when another
  pool asked first. Nothing running is pre-empted.
  
  The tests run the client against conditional answers, the shared
  reading against a fake GitHub API, and two macOS pools against a real
  host daemon on temporary sockets, where a VM freed while both pools
  wait goes to the priority pool.
  </details>

### 🪨 Documentation

- [`1b602b5`](https://github.com/r5n-labs/clis/commit/1b602b5) docs(hydra): drivers, demand sources, admission and isolation model
  <details>
  <summary>Details</summary>

  The reference documents every pool command and setting, but nothing
  explained how the parts fit together: what a driver guarantees beyond
  its capability flags, why some pools take demand from a scale set and
  others poll, how the host daemon decides what starts, or what keeps
  jobs apart and what does not. Nor did anything show an operator how to
  move a 0.x fleet onto pools without cutting off a job.
  
  How pools work follows a job from GitHub's queue to its verified
  destruction, compares the kernel, network, file and service boundaries
  of the two included drivers and lists the three that this version only
  describes, sets the two demand sources side by side and explains why
  pools that share macOS VMs poll, walks through leases, priorities, fair
  share and offers, and lists each isolation boundary with what holds it
  and what the model does not cover. It ends with an example layout for
  one Mac host.
  
  Migrating from profiles covers the review of what hydra migrate
  prints, the root-owned toolchain, the fleet and its scale sets, the
  host budget and daemon, images, alerts and the guard, serving the
  pools, and retiring the old runners with hydra legacy once the pools
  take their jobs.
  
  The README now leads with pools and keeps the profile commands under
  their own heading. A test checks that every relative link, anchor and
  repository link in the README and the docs resolves to a file and a
  heading that exist, reading anchors the way GitHub renders them.
  </details>

### 🪨 Breaking changes

- [`2730435`](https://github.com/r5n-labs/clis/commit/2730435) feat(hydra)!: make pools the default model
  <details>
  <summary>Details</summary>

  Pools now carry a fleet: a fresh guest for every job, demand from a
  runner scale set or from polled queued jobs, and admission by the host
  daemon. The 0.x profile commands still sat at the top level beside
  them, so hydra start and hydra status read as the way to use Hydra, and
  a home with pools but no profiles failed hydra doctor.
  
  The profile commands now live under hydra legacy, beside the steps that
  retire a 0.x fleet: init, create, start, status, reconcile, logs,
  cleanup, update, remove and profile keep their names there. The 0.x
  stop becomes hydra legacy halt, because hydra legacy stop is already
  the retirement step that stops only drained runners once they are idle;
  one name that either waits for a job or cuts it off would be a trap.
  Each profile command warns that profiles are deprecated and links the
  migration guide. An old top-level name, or help for one, exits with
  code 1 and names the new command before Hydra reads config.json, so a
  script that still calls it fails loudly instead of doing something
  else.
  
  hydra doctor passes a home with pools and no profiles, and points a
  home with neither at hydra pool add. Help and the interactive menu list
  the pool commands first, and the startup check that decides which
  commands may run beside another home reads three-word commands such as
  legacy profile list. The README, the reference, the migration guide
  and the JSON schema follow; the schema no longer requires a profiles
  section, which the loader never did.
  
  BREAKING CHANGE: the 0.x commands moved under hydra legacy, and hydra
  stop is now hydra legacy halt.
  </details>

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

## ✨ 0.13.0 (2026-11-29)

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

### 🪨 Features

- [`7e20b00`](https://github.com/r5n-labs/clis/commit/7e20b00) feat(hydra): call the GitHub API with App or gh credentials
  <details>
  <summary>Details</summary>

  Hydra reached GitHub only through gh api subprocesses and handed the
  registration and removal tokens to config.sh as --token, where other
  users on the host could read them with ps while config.sh ran. It could
  also act only as the operator's gh login, which a long-running service
  should not depend on.
  
  A small fetch-based client now makes Hydra's GitHub calls. It follows
  next-page links only beneath the API root, retries server errors and
  network failures on requests that are safe to repeat, waits out short
  rate limits and stops with the reset time on long ones, and does not
  follow redirects. Its errors carry the operation, method, path, status
  and GitHub's message with any token removed, and never echo a response
  body.
  
  The optional credentials section selects how it authenticates. The gh
  mode, the default, reads gh auth token once into memory. The app mode
  reads a GitHub App's private key only when it needs a token and refuses
  a key file that the current user does not own or that its group or
  others can open. It signs an RS256 JWT with node:crypto and exchanges it
  for an installation token, kept in memory until five minutes before it
  expires. Strict load validates the section and refuses unknown keys in
  it.
  
  config.sh now gets the token in ACTIONS_RUNNER_INPUT_TOKEN, which the
  runner reads and removes from its environment, so the token is on no
  command line. The latest runner tag must be a plain version before
  Hydra uses it in paths and URLs. hydra doctor names the credentials in
  use and checks the key file's owner and mode without reading it.
  HYDRA_GITHUB_API_URL replaces the API root, for example with a proxy;
  plain http is accepted only on a loopback address.
  </details>

### 🪨 Bug fixes

- [`2456251`](https://github.com/r5n-labs/clis/commit/2456251) fix(hydra): classify requests the way the command router does
  <details>
  <summary>Details</summary>

  The home guard treated two command lines as help requests although
  cli-core runs the command: a help flag before a command that has
  arguments, such as hydra --help remove default, and a command after a
  leading --, such as hydra -- stop default. Both skipped the refusal and
  the strict config check, so from the directory of a 0.12 fleet they
  could stop, deregister and delete the runners of the default fleet.
  
  requestKind now takes the command as the argument parser does,
  including the first token after --, and reports help only when the
  router prints it: no command and only help or version flags, the help
  command, a help flag with nothing but options after the command, or a
  help flag among the command's own arguments before --. Every other
  command line is a read or a write and goes through the guard.
  
  Unit tests pin the classification of each shape, and the refusal table
  covers both command lines from the CLI.
  </details>
- [`11fea0b`](https://github.com/r5n-labs/clis/commit/11fea0b) fix(hydra): check numberOfMachines when the config loads
  <details>
  <summary>Details</summary>

  The reference promised that a known field with the wrong type stops the
  command, but the loader never checked numberOfMachines. A profile with
  "numberOfMachines": "two" loaded, profile list printed "0/two created"
  and create failed later with a runner-count error that did not name the
  field. The loader now applies the runner-count schema to the field, so
  a command that reads the config stops on such a profile and names
  profiles.<name>.numberOfMachines. The reference also says that job hook
  settings are checked when a command installs or reports the hooks.
  </details>

### 🪨 Features

- [`8e61fb1`](https://github.com/r5n-labs/clis/commit/8e61fb1) feat(hydra): list, compare and delete runners by id
  <details>
  <summary>Details</summary>

  Hydra only ever looked at its own directories, so a registration that
  GitHub still listed after its runner directory was deleted, or after a
  home was lost, stayed behind as an offline runner that no Hydra command
  could see or remove.
  
  A runners module now lists an organisation's or a repository's runners
  through the GitHub client, following every page, reads one runner by id
  and deletes one by id, treating a 404 as already gone and a 422 as busy.
  
  hydra status --github compares those registrations with the runners in
  the home, per organisation or repository. It matches a runner by the id
  in its .runner file, or by name when the file records none, and counts
  runner directories that config.json does not record. Each runner is
  shown as in both places, only in this home or only on GitHub, with
  GitHub's online, offline and busy state.
  
  hydra reconcile deletes a registration only on positive evidence: it is
  only on GitHub, offline and idle, named <name>-<n> for a profile of the
  same organisation or repository, and recorded neither under another
  name in this home nor in any other Hydra home that doctor would find.
  Everything else is reported and left alone. --dry-run prints what it
  would delete. Otherwise it asks on a terminal or needs --yes, reads
  each registration again right before deleting it and keeps it if it
  has changed. An API error while listing, or another home it cannot
  read, stops it before it deletes anything.
  </details>

### 🪨 Features

- [`0b9c9e2`](https://github.com/r5n-labs/clis/commit/0b9c9e2) feat(hydra): drain and deregister 0.x fleets safely
  <details>
  <summary>Details</summary>

  A 0.x fleet could only be retired with hydra remove, which stops each
  runner straight away and so kills any job it is running. It also
  assumes every runner still has Hydra's shared layout, and cannot tell
  whether a directory really belongs to the home.
  
  hydra legacy splits the retirement into steps, each of which checks the
  one before it:
  
  - inventory lists every recorded runner and every directory in a
    profile's directory, with its process, GitHub's online and busy state,
    whether it is drained, and its binaries: the shared layout, or a
    runner that updated itself into versioned bin and externals copies.
  - drain moves the runners into a runner group that no repository may
    use, creating it with selected visibility and no repositories, so
    GitHub assigns them no new jobs. It refuses a group that is the
    default, allows public repositories or gives any repository access.
  - stop stops a drained runner only when GitHub reports it idle and no
    Runner.Worker runs from its directory, reading both again right
    before it signals that runner's process group. --wait keeps checking
    busy runners until their jobs finish; it never sends SIGKILL.
  - deregister deletes the registrations of stopped runners by id, after
    reading each again.
  - wipe deletes the directories and records of runners that are stopped
    and that GitHub answers with a 404 for, removing only the entries a
    0.x runner creates. Any other entry stops the wipe before it deletes
    anything.
  
  Hydra acts only on runners it can prove are the home's: recorded in
  config.json, in their profile's directory, with a .runner file that
  names the recorded runner and the profile's organisation or repository,
  and listed by GitHub under that id and name. A process counts as the
  runner's only when the pid in its .pid file leads the process group of
  every listener and worker running from its directory. Everything else
  is listed with the reason and left alone. Every step that changes
  something takes --dry-run, and asks on a terminal or needs --yes.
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

### 🪨 Bug fixes

- [`166e085`](https://github.com/r5n-labs/clis/commit/166e085) fix(hydra): share one GitHub connection and mint removal tokens first
  <details>
  <summary>Details</summary>

  Each provider opened its own GitHub connection, so a command that
  touched several profiles asked gh for its token, or minted an
  installation token, once per profile. Every provider of a command now
  shares one connection.
  
  The API root was checked when a provider was built, so a malformed
  HYDRA_GITHUB_API_URL stopped status, stop, logs and doctor although they
  never call GitHub. It is now checked on the first request, and doctor
  prints the root in use, or why Hydra refuses it, beside the credentials.
  Plain http is accepted only for 127.0.0.1 and [::1], no longer for the
  name localhost.
  
  hydra remove and hydra profile remove stopped a runner before minting
  the token that deregisters it, so a credentials or permission failure
  left the runner stopped mid-job and still registered. The provider now
  mints the token first and stops the runner only once it has one.
  
  A failed installation-token mint now surfaces as a credentials error
  with the App hint instead of the permission hint of the call that needed
  the token. Empty registration, removal and installation tokens are
  refused. An exhausted rate limit without a reset time stops at once
  instead of being retried without a pause, and a failure while reading a
  response body names the operation and the path.
  
  Tests no longer reach api.github.com: the CLI helpers default the API
  root to a closed loopback port and the 0.x removal test uses a fake API.
  Key files get their mode from chmod, so the umask cannot change it. New
  tests cover redirects, dropped connections, a missing reset time, the
  shared connection, the removal order and doctor's API root line.
  </details>

### 🪨 Bug fixes

- [`950d1df`](https://github.com/r5n-labs/clis/commit/950d1df) fix(hydra): delete a registration only on this home's own record
  <details>
  <summary>Details</summary>

  hydra reconcile took a registration named <name>-<n> as this home's
  whenever nothing in the home matched it, so it could delete the runner
  of another host or home that uses the same runner name, and the runner
  that hydra create was registering at that moment, whose directory had
  no .runner file yet. A runner whose directory had been deleted by hand
  kept its config.json entry, was matched by name and never reconciled.
  
  A registration is now deleted only when config.json records the runner,
  its directory is gone or holds no .runner file, and the registration
  has the GitHub id the record holds, or its name when the record holds
  none. hydra create records that id. Every runner directory counts as a
  runner of this home, with or without a .runner file, and a registration
  that nothing in the home records is reported and left alone. Right
  before each delete Hydra checks that the directory still holds no
  .runner file.
  
  status --github shows a recorded runner without a runner directory as
  such, together with its registration. While another home's config.json
  cannot be read, status --github marks nothing stale and names the home,
  and reconcile --dry-run refuses as the real run does. A registration
  that GitHub lists under another name by the time of the delete gets its
  own outcome text. New tests cover these cases, a registration that
  started a job between the list and the delete, and a renamed one.
  </details>

### 🪨 Bug fixes

- [`99e598f`](https://github.com/r5n-labs/clis/commit/99e598f) fix(hydra): harden the legacy ownership checks and resume a failed wipe
  <details>
  <summary>Details</summary>

  A runner directory recorded as <profile directory>/.. passed the check
  that it sits directly inside its profile's directory, because the check
  ran on the path before it was normalised. Hydra now normalises the
  recorded directory first and uses that path for every later step.
  
  A wipe that failed part way could not run again. Entries were deleted
  in readdir order, so .runner could go first, and the record then stayed
  behind for a runner that every later run refused. Wipe now deletes
  .runner only after everything else, then the empty directory, and
  reports a failure with the runner, its directory and what to do next.
  It drops a record whose directory is already gone once the runner is
  stopped and GitHub lists nothing under its recorded id or name.
  
  A .pid file naming a live process while no runner runs from the
  directory, as after a restart that reused the pid, made the runner
  unproven for good, and every step sent the operator back to hydra
  legacy stop. It is now reported as a stale .pid with a hint to check
  the process and delete the file, and no step signals it. Processes
  Hydra cannot prove get a hint to stop them by hand instead.
  
  The error hint of hydra legacy deregister named hydra reconcile; it
  now names legacy deregister. The reference says GitHub must list a
  runner under the recorded name only while it lists its id, as wipe
  expects, and the byte order mark regex uses an escape.
  
  New tests cover a .pid naming another process, a listener outside the
  recorded process group, a stale .pid, drain groups that are the
  default, visible to all repositories or open to public repositories, a
  .runner file naming another organisation, a symbolic link, a directory
  outside its profile, a runner renamed or taken out of the drain group
  before stop signals it, and a wipe that fails part way.
  </details>

## ✨ 0.12.0 (2026-10-31)

### 🪨 Features

- [`19a39f8`](https://github.com/r5n-labs/clis/commit/19a39f8) feat(hydra): add doctor command for DNS and job hooks
  <details>
  <summary>Details</summary>

  Rolling the job hooks out across a fleet needs a quick way to see whether
  DNS works on the host and whether every runner has loaded the hooks.
  hydra doctor prints the DNS servers in use, times a lookup of each
  DNS-wait host with the command the hook uses, and lists each runner's
  hooks as configured, missing, outdated, off or set to another script. It
  marks running runners whose .env changed after they started, because the
  runner reads .env only at startup.
  
  Runner status now carries the start time from the pid file so doctor can
  make that comparison.
  </details>
- [`70e3277`](https://github.com/r5n-labs/clis/commit/70e3277) feat(hydra): clean the job workspace after every job
  <details>
  <summary>Details</summary>

  Runners are reused between jobs and only stopped runners had their _work
  directory cleared, so every job inherited the previous job's checkouts and
  temporary files. Install a job-completed hook that removes the finished
  job's pipeline directory and the contents of _temp, and keeps the runner's
  own state and, unless keepToolCache is off, the tool cache.
  
  The script acts only on paths that resolve physically inside its own
  runner's _work directory. It refuses unset, relative and runner-owned
  workspaces, symlinks that leave _work, other runners' directories and a
  symlinked _work or _temp, and it leaves the file-command files the runner
  still reads after the hook. It always exits 0 and reports what it could
  not remove as warnings, so a cleanup problem never fails a finished job.
  
  New profiles get the hook from hydra init; profiles without the setting
  keep it off until enabled, so upgrading does not start deleting existing
  workspaces. The reference documents the residual risk of runners that
  share one user without VM isolation.
  </details>
- [`b4b52cc`](https://github.com/r5n-labs/clis/commit/b4b52cc) feat(hydra): wait for DNS before every job
  <details>
  <summary>Details</summary>

  The runner host's resolver refused new lookups for over a minute at a
  time, and jobs that started during an outage failed at checkout. Install a
  job-started hook that waits for the GitHub hosts to resolve, warns how
  long it waited, and fails the job only when DNS has not recovered within
  the timeout.
  
  The hook script lives in each runner's hydra-hooks directory and the
  runner's .env points at it. hydra create writes both after registration
  and hydra update rewrites them on every runner, including runners already
  on the latest version, so existing fleets pick the hook up. The .env merge
  replaces lines in place, keeps every other line, and removes only Hydra's
  own line when the hook is disabled. A disabled hook becomes a no-op
  script rather than disappearing, because a runner still running with the
  old .env would otherwise fail every job. Update reports the restart a
  running runner needs instead of interrupting its job.
  
  Profiles gain a validated jobHooks.dns section (enabled, hosts,
  timeoutSeconds); hydra init writes the defaults and profiles without the
  section use them.
  </details>

## 🐛 0.11.3 (2026-10-05)

### 🪨 Refactoring

- [`a686948`](https://github.com/r5n-labs/clis/commit/a686948) refactor(hydra): drop unused provider barrel re-exports
  <details>
  <summary>Details</summary>

  Remove barrel entries that nothing imports through the barrel and stop
  exporting two constants used only inside cleanup.
  </details>
- [`952d555`](https://github.com/r5n-labs/clis/commit/952d555) refactor(hydra): test log cleanup through its boundaries
  <details>
  <summary>Details</summary>

  Remove exports and barrel entries that only tests used, cover log
  classification through discoverLogFiles, and replace the cutoff formula test
  with a performCleanup case proving that olderThanDays counts whole days.
  </details>

### 🪨 Tests

- [`57654d4`](https://github.com/r5n-labs/clis/commit/57654d4) test(hydra): fold cleanup option checks into the mutating options table
  <details>
  <summary>Details</summary>

  Every row now asserts its exit code and output and that a _work marker
  survives, including the dry-run cleanup that previously had its own file.
  </details>

### Dependency updates
- `@r5n/tools` 0.3.0 → 0.3.1

## 🐛 0.11.2 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.11.1 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## ✨ 0.11.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.10.0 (2026-10-03)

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

### Dependency updates
- `@r5n/cli-core` 0.4.4 → 0.5.0
- `@r5n/sisyphus` 0.10.0 → 0.11.0

## 🐛 0.9.4 (2026-09-16)

### 🪨 Bug fixes

- [`a34aee1`](https://github.com/r5n-labs/clis/commit/a34aee1) fix(hydra): preserve runner state across lifecycle failures
  <details>
  <summary>Details</summary>

  Track completed registrations and removals as they happen so partial failures remain recoverable. Publish only complete downloads, stop the selected detached process group, update each stale runner and reject unknown options before mutation. Keep runner binaries under explicit Hydra update control.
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

### Dependency updates
- `@r5n/tools` 0.2.1 → 0.2.2

## 📦 0.9.3 (2026-08-03)

### Dependency updates
- `@r5n/atlas` 0.4.0 → 0.4.1
- `@r5n/cli-core` 0.4.2 → 0.4.3
- `@r5n/sisyphus` 0.9.0 → 0.9.1
- `@r5n/tools` 0.2.0 → 0.2.1

## 🐛 0.9.2 (2026-07-28)

### 🪨 feat: harden profile and release workflows

<details>
<summary>Description</summary>

  Release commits now require a valid commit.email whenever commit.author is set; rolls fail early with 'Invalid release commit author' instead of git's pattern-search fallback. Configs written by older 'sis init' inherit the default email automatically; set both keys, or clear both, to control the release identity.
</details>

## 🐛 0.9.1 (2026-07-20)

### 🪨 Improve CLI help and cleanup safety



## ✨ 0.9.0 (2026-07-20)

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup
- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Bug fixes

- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`9079453`](https://github.com/r5n-labs/clis/commit/9079453) chore: restore manifest formatting and sync lockfile after release
- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.8.0 (2026-07-20)

### 🪨 Features

- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Bug fixes

- [`1d37241`](https://github.com/r5n-labs/clis/commit/1d37241) fix(hydra): drop runtime dependency on private cli-core (published manifest was uninstallable)

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

### 🪨 Features

- [`d3788f3`](https://github.com/r5n-labs/clis/commit/d3788f3) feat(hydra): cleanup command with config-driven auto cleanup

## ✨ 0.7.0 (2026-07-19)

### 🪨 Features

- [`9feb9f3`](https://github.com/r5n-labs/clis/commit/9feb9f3) feat(hydra): support organization-level runners

### 🪨 Documentation

- [`9a558c0`](https://github.com/r5n-labs/clis/commit/9a558c0) docs: rewrite READMEs from actual code and refresh agent guidelines

### 🪨 Chores

- [`b4eefb3`](https://github.com/r5n-labs/clis/commit/b4eefb3) chore(sisyphus): push releases from CI and record rolled stones

## ✨ 0.6.0 (2026-07-19)

### 🪨 Features

- [`8a6db08`](https://github.com/r5n-labs/clis/commit/8a6db08) feat(hydra): add logs command for inspecting runner job logs

### 🪨 Bug fixes

- [`1e05c63`](https://github.com/r5n-labs/clis/commit/1e05c63) fix(tools): resolve workspace and catalog protocols on publish with manifest restore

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
- [`b06781a`](https://github.com/r5n-labs/clis/commit/b06781a) [r5n-64] `hydra` cli (#16)
- [`b1cd013`](https://github.com/r5n-labs/clis/commit/b1cd013) :tada

### Dependency updates
- `@r5n/cli-core` 0.2.0 → 0.2.1
- `@r5n/sisyphus` 0.5.0 → 0.5.1
- `@r5n/tools` 0.0.0 → 0.0.1
