# @r5n/ariadne

## ✨ 0.7.0 (2026-12-07)

### 🪨 Features

- [`4f35d26`](https://github.com/r5n-labs/clis/commit/4f35d26) feat(ariadne): add ari setup (#155)
  <details>
  <summary>Details</summary>

  * feat(ariadne): add the person-only ariadne-setup skill
  
  A person who types /ariadne-setup in Claude Code gets a guided session that
  reads the project, asks what the tests and checks are, and proposes
  .ari/config.json edits and at most two project skills. The skill is text. It
  writes nothing itself, and its steps keep the person in charge: they edit the
  trusted keys, run 'ari trust' and approve every project skill before it is
  written.
  
  The skill carries disable-model-invocation: true, so Claude Code starts it only
  when a person types it. ari installs it for Claude Code alone: Gemini CLI has
  no such mode, and Codex CLI and Cursor were not checked, so a "person only"
  skill there would be a false label. SkillDefinition gains optional personOnly
  and agents, and skillsFor(agent) replaces SKILLS in every install, status,
  uninstall, self-check and planning path, so the skill counts are seven for
  Claude Code and six for the other agents. 'ari skills install --agent codex
  --skill ariadne-setup' is a usage error that names the agents that get it.
  'ari skills list --json' gains an agents field on each skill.
  
  The skill-twice warning now names the skill that one copy holds and the other
  does not, because the Claude copy and the Codex copy are no longer identical.
  
  Existing Claude Code installs report ariadne-setup as missing until
  'ari skills install' is run again: 'ari doctor' warns with exit 0 and
  'ari install --check' exits 1.
  
  * feat(ariadne): add ari setup
  
  'ari setup' starts Claude Code on /ariadne-setup, the person-only skill, so
  that a person can tune ari to a repository's tests and checks with the model
  proposing and the person deciding. 'ari init' and 'ari install' name it as the
  next step when they wrote the skill for Claude Code.
  
  The launcher treats the repository as untrusted until the person trusts the
  folder. It refuses without a terminal, without .ari/config.json, when Claude
  Code would hide skills (CLAUDE_CODE_SIMPLE, CLAUDE_CODE_SAFE_MODE or
  CLAUDE_CODE_RESTRICTED), when ari or claude is missing from the absolute
  entries of PATH, when claude resolves to a path inside the repository, and when
  the skill that Claude Code would load is not byte for byte the one that ari
  installs. It starts claude with a fixed argv that never comes from
  configuration: manual permission mode, --strict-mcp-config, and a --settings
  JSON that blanks ARI_TRUST_CONFIG (a project's own settings could otherwise
  set it), denies reading env and key files and editing .ari/ and the settings
  files, and denies the commands that only a person runs. The session gets
  the caller's environment minus ARI_TRUST_CONFIG and a PATH of absolute entries
  only. ari ignores SIGINT while the session runs, forwards SIGTERM and SIGHUP,
  and exits with claude's code, or 128 plus the signal number.
  
  The deny rules are best effort, because Claude Code matches the command text
  as written. The report that ari prints when the session ends is the check that
  does not depend on them: it compares the git hooks and config, the settings,
  the skills, commands and agents, the instruction files, .mcp.json and .ari/
  before and after, flags front matter keys that act without asking, shows
  paths with every control character escaped, and says how much it could not
  compare instead of reporting no change.
  
  A rule for 'ari setup' joins the shell hook, which protects repositories that
  have the hooks installed. settingsText now refuses a settings file that is not
  a regular file, which also stops 'ari doctor' and 'ari install' from hanging on
  a settings file that points at a pipe.
  </details>

## 🐛 0.6.5 (2026-12-06)

### 🪨 Bug fixes

- [`542118e`](https://github.com/r5n-labs/clis/commit/542118e) fix(ariadne): harden the trust listing and the review copy (#153)
  <details>
  <summary>Details</summary>

  * fix(ariadne): show what a person approves exactly as it runs
  
  Write control, format and line or paragraph separator characters in the commands that `ari trust` and its prompt list as `\uXXXX` escapes, indent the further lines of a multi-line command under its entry, and say under each agent command how a model name reaches it.
  
  The listing is what a person reads before approving, so it should show all of what runs. `--json` and the digest keep the strings as the configuration holds them.
  
  * fix(ariadne): keep the configuration of a reviewed change away from its reviewer
  
  Prepare the temporary copy that a review agent works in so that the change under review does not configure the reviewer:
  
  - give agent settings, hooks, MCP servers and skills a `.ari-withheld` suffix, leave `.env` and `.env.*` files out, and keep the base version of touched instruction files, the files that they import with `@` and package manager or runtime settings files such as `.npmrc` and `bunfig.toml`;
  - run the reviewer in a git repository of its own that reads the objects of yours, so that it does not reach back into the checkout;
  - run the git commands of ari in the copy without hooks and filters, and look programs up through absolute `PATH` entries only;
  - add `--strict-mcp-config` to the Claude Code review preset and refuse a temporary directory inside the repository;
  - hash the copy and your working tree without hooks and without inherited git location variables, so that the check that the reviewer changed nothing describes the copy.
  
  `SECURITY.md` and the reference say what the copy holds and what stays with the user's own settings.
  </details>

## 🐛 0.6.4 (2026-12-05)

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

## 🐛 0.6.3 (2026-12-05)

### 🪨 Update the launcher line that starts the CLI



### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.6.2 (2026-12-05)

### 🪨 Refactoring

- [`4204d43`](https://github.com/r5n-labs/clis/commit/4204d43) refactor(ariadne): share install, store and config helpers (#142)
  <details>
  <summary>Details</summary>

  * test(ariadne): register the per-test repository through one helper
  
  Forty-six test files carried the same nine lines: a module-level `let repo`,
  a `beforeEach` that assigns it and an `afterEach` that disposes it. The new
  `perTestRepo` helper registers both hooks and returns a getter-backed view of
  the current repository, so each file declares its fixture in one line and
  keeps using `repo.root`, `repo.write` and the rest unchanged.
  
  The helper is not called `useRepo` because Biome's React hook rules flag any
  `use*` call outside a component. Files whose `afterEach` does more than
  dispose the repository, or that restore environment variables around it, keep
  their own hooks so that the disposal order does not change.
  
  * test(ariadne): build the expected run turns with one helper
  
  Six expectations in run.test.ts spelled out the same nine-line turn object and
  differed by at most three fields. The `turn` helper holds the defaults, so
  each expectation names only what the scenario changes. The assertions still
  compare the whole `turns` array, so the JSON contract is pinned as before.
  
  * refactor(ariadne): derive the status and event unions from their value lists
  
  TaskStatus, HistoryType and JournalEventType were each written twice: as a
  type union in domain/types.ts and as a value array in the record schema, and
  the task statuses a third time in documents.ts. The types now derive from the
  arrays, which live next to them, so a new status or event type is added in one
  place. Element order is unchanged, so the "must be one of" messages are
  byte-identical.
  
  The gate kinds stay as they are: the record schema lists them in storage
  order while domain/packs.ts derives its list from the reader table, and
  sharing one list would reorder the corrupt-record message.
  
  * test(ariadne): start the bugfix-pack scenarios through one helper
  
  All seven bugfix-pack tests built the same regression-probe contract and then
  started the task. The `startBugfix` helper takes the title and the probe
  command, with overrides for the scope and invariants that two scenarios need,
  so the tests show only what differs between them. Each test still asserts the
  same gate details, worktree cleanup and symlink handling.
  
  * refactor(ariadne): take the failure exit code from cli-core in services
  
  Eight service modules declared their own constant with the same value.
  
  * refactor(ariadne): build the hooks installer on ManagedFile
  
  The hooks installer carried its own copy of the algorithm that
  integrations/managed-file.ts already runs for MCP servers and skills:
  keep the original text in a receipt, restore it byte for byte when the
  file is unchanged, and strip only ari's entries otherwise. Describe the
  settings file as a ManagedFile instead and let installManagedFile,
  removeManagedFile and uninstallManagedFile do the work.
  
  The doctor receipt check and the uninstall preview now reach hooks the
  same way as the other two kinds, which removes the hooks special case
  and the second disk read from the receipt check. The receipt store name
  is passed explicitly everywhere, so its hidden default goes away. The
  installed bytes, receipts and every report are unchanged.
  
  * refactor(ariadne): inline the MCP command factory
  
  integrationCommands was a generic factory with one caller, so the
  Integration interface, its two helper types and the generic parameters
  only described a single command. Write the three MCP subcommands
  directly in mcp.ts, shaped like skills.ts, with the descriptions and
  examples moved verbatim so the help JSON is unchanged.
  
  * refactor(ariadne): use core's failure exit code
  
  Thirteen command and service files each declared their own
  FAILURE_EXIT_CODE = 1, a copy of the constant that cli-core already
  defines and now exports. Import it instead so the exit code has one
  definition.
  
  * refactor(ariadne): reuse InstallFlags and flagAnswers in the install command
  
  RerunFlags repeated the twelve optional fields of InstallFlags, and
  noChoices wrote out the all-undefined FlagAnswers that flagAnswers({})
  already returns. Use the existing type and call the existing function.
  
  * refactor(ariadne): share agent and kind flag parsing between install and uninstall
  
  ari uninstall re-implemented the --agent list parsing of ari install
  and built the same set from --hooks, --mcp, --skills and --git-hooks.
  Export parseAgents and kindFlags from the install answers and name the
  command in the error message, which keeps the text of both messages
  byte for byte.
  
  * refactor(ariadne): preview installs through the shared overlay view
  
  install/apply.ts kept its own FileView and a fileView(mode) factory
  whose write was a no-op in apply mode, which never touches the view at
  all: every apply branch writes through the installers directly. The
  overlayView that uninstall already uses gives the same preview
  behaviour, so drop the local type and factory.
  
  * refactor(ariadne): remove single-use forwarders and an unused option bag
  
  checkMcpServer only forwarded to handshake, and both of its callers
  passed the same five-second timeout that self-check already declares, so
  the function now is the handshake and takes no timeout. selfCheck lost
  the options parameter that no caller passes, scopeOf and receiptScopes
  were one-line wrappers with a single use, revokeTrust only called
  removeTrustRecord, and resume carried a synchronous and an asynchronous
  copy of the same quiet-on-Exit guard; one guard that accepts both is
  enough.
  
  * refactor(ariadne): keep one pad and one set of column widths for the renderers
  
  doctor-render and install-render each defined the same pad function, and
  install-render and uninstall-render each declared ACTION_WIDTH and
  FILE_WIDTH. The table columns of the two commands must line up, so
  export a single copy of each and import it where it is used.
  
  * refactor(ariadne): declare the install action sets once
  
  The created/updated/unchanged and created/updated action sets were
  spelled out in five places across the install planner, applier,
  self-check and the command renderers. Declare both next to the planner
  that owns the target actions and import them.
  
  * refactor(ariadne): import the block marker and config path instead of copying them
  
  install/state.ts and install/self-check.ts each repeated the AGENTS.md
  block marker that agents-md.ts defines, and self-check repeated the
  config path that store.ts exports. Export the marker and import both.
  The block text is untouched.
  
  * refactor(ariadne): share the failed-row hint between install and uninstall
  
  install/apply.ts and uninstall/execute.ts each had a hintOf that
  returned an Exit's own hint or a retry hint, differing only in the retry
  text. Export one that takes the retry text. The two required() helpers
  stay apart because their messages differ and can reach a failed row.
  
  * refactor(ariadne): format caught errors with core's errorMessage
  
  Seven sites in the hooks, install and doctor modules spelled out
  error instanceof Error ? error.message : String(error), which is
  errorMessage in cli-core. Use it so there is one rule for the text of a
  caught error.
  
  * refactor(ariadne): share the git exit codes between the hooks and repo modules
  
  hooks/git.ts, hooks/write-policy.ts and hooks/projects.ts each declared
  the SUCCESS, FATAL and CONFIG_UNSET exit codes that services/repo.ts
  already defines for the same git commands. Export them from repo.ts and
  import them. NOT_IGNORED stays local because only the hooks use it.
  
  * refactor(ariadne): drop the one-line forwarders from the document layer
  
  Six functions in documents.ts only returned another service call with the
  same type. Commands and MCP tools now call that service, and documents.ts
  keeps the documents it actually shapes.
  
  * refactor(ariadne): read the journal through one reader
  
  Finishing a stage parsed the journal with its own copy of the line filter.
  It now flattens journalBatches, which skips the same blank, corrupt,
  invalid and foreign-task lines.
  
  * refactor(ariadne): derive config field paths from the field names
  
  Each optional field repeated its own name in a default lookup and in the
  path of its error message. One reader per section builds both, so the
  messages stay the same and the names appear once.
  
  * test(ariadne): pin the entry id fallback for words without a slug
  
  Resolving a task now allocates its decision through the same helper as notes, so the fallback to the entry kind needs a test of its own.
  
  * refactor(ariadne): share the clock, entry paths and entry creation
  
  Eight modules declared the same system clock, two built the same knowledge
  entry path, two extracted context ids from a journal and two installers
  wrapped their own builder only to export it. Resolving a task now creates
  its decision through createEntry, which also retries an id that another
  process takes first instead of failing.
  
  * test(ariadne): pin the type error of review.command
  
  The field's path is now built from the section and key names, and no test
  noticed a wrong review section in this message.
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

## 🐛 0.6.1 (2026-12-03)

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
- [`999f821`](https://github.com/r5n-labs/clis/commit/999f821) refactor(ariadne): drop the copied MCP tool name list (#130)
  <details>
  <summary>Details</summary>

  tool-names.ts kept a hand-written third copy of the 15 MCP tool names next
  to the tool table in tools.ts, which is the real source of the names, and
  the pinned list in the tool-set test. Only tests imported it, so it
  guarded nothing at run time and every tool change had to be made in three
  places.
  
  The pinned list now lives once, in the shared MCP test helpers, and both
  the server test and the tool-set test compare the live tool listing with
  it. The skills drift test takes its tool names from the tool table itself,
  so a renamed tool is also caught when a skill still names the old one.
  
  HUMAN_ONLY_OPERATIONS had no production caller either; its only consumer is
  the tool-set test, so it moves into that test and the file is deleted.
  Nothing the installed skills or the managed AGENTS.md block print has
  changed, so ari doctor reports no install as out of date. The package guide
  now names the tool table as the source and the tests as the pin.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.3 → 0.7.4
- `@r5n/tools` 0.5.2 → 0.5.3

## ✨ 0.6.0 (2026-12-03)

### 🪨 Features

- [`2af46ca`](https://github.com/r5n-labs/clis/commit/2af46ca) feat(ariadne): tell agents to remove their worktree and branch when the work is finished (#129)
  <details>
  <summary>Details</summary>

  Agents that work in a worktree of their own leave it and its branch behind
  when the task is over, and after a squash merge `git branch -d` no longer
  removes the local branch, so the clutter stays until a person clears it.
  
  The managed AGENTS.md block now says that an agent removes the worktree and
  the branch it created, local branches included, and never one it did not
  create, one with uncommitted changes or one that a process still uses.
  
  A repository with the block installed is reported as out of date by
  `ari doctor` and `ari install --check` until `ari install` rewrites it.
  </details>

### 🪨 Refactoring

- [`935d4ca`](https://github.com/r5n-labs/clis/commit/935d4ca) refactor(ariadne): remove duplicated test fixtures and dead code (#127)
  <details>
  <summary>Details</summary>

  * refactor(ariadne): drop dead store code and own-use exports
  
  initialiseStore had no production caller left: 'ari init' writes the
  configuration through initialiseConfig, so only the test repository
  helper used it. The helper now writes the default configuration itself.
  
  AriadneContext and SnapshotKind were never referenced, and 35 value
  exports were only read inside their own module. Making them private
  narrows each module's surface to what other modules actually use.
  
  * refactor(ariadne): read error codes and messages through cli-core
  
  record-lock kept a private errorCode cast, install and uninstall each
  kept a messageOf copy, and six more sites cast errors to
  NodeJS.ErrnoException to read the code. cli-core now exports
  errorCode and errorMessage with the same results for every error these
  sites see, so the copies go and the casts stop claiming a type the
  value may not have. A thrown null or undefined is now rethrown as is
  instead of failing with a TypeError on the property read.
  
  * test(ariadne): spawn the CLI and git through the shared runProcess
  
  The ari and runGit helpers each spelled out Bun.spawn with piped output
  and the same three-way Promise.all. cli-core's testing subpath now
  provides runProcess with the same stdin, env and capture behaviour.
  runGit keeps its own environment (a per-repository global config with
  an excludes file), so core's git helper, which points the global config
  at /dev/null, is not a drop-in replacement and is not used here.
  
  * test(ariadne): share one review-argus fixture between the review tests
  
  The verdicts test was created by copying the review-argus set-up: the
  reviewed pack, the argus config and fake, and the environment, review,
  trust, prompt and section helpers. review.test.ts carried a third copy
  of changedTask and the heredoc answer. They now come from
  tests/helpers/review.ts. Every test stays in its file, and each file
  keeps its own leads(), whose filter differs.
  
  * test(ariadne): move the install tests onto the shared installation helper
  
  tests/helpers/installation.ts arrived after install.test.ts and
  install-interactive.test.ts, which kept their own fake agents, git
  symlink and PATH list, while install-check and install-summary each
  carried another copy of install and installJson. The helper now also
  offers the install pair and the common SETUP flags. No test reads the
  fake agents' version strings, so the helper's versions serve all files.
  
  * test(ariadne): share the process, polling and tree-hash helpers
  
  interrupt, doctor and runner each defined alive() and a polling loop,
  four files spawned ari in the background by hand, the bugfix probe
  contract was spelled out three times, and the snapshot tests hashed
  directories with a copy of memory's snapshotTree. They now use
  tests/helpers/process.ts, spawnAri, regressionProbe, snapshotTree and
  cli-core's until. The polls keep their timeouts, now fail with a named
  wait, and the concurrency wait is bounded instead of spinning until the
  test timeout.
  
  * test(ariadne): seed and commit fixture repositories in one call
  
  Thirty-five test files opened their beforeEach with the same steps:
  create a repository, write one or a few files, commit them as "base".
  seededRepo does those steps, so each prelude says only which files the
  repository starts with. The per-file beforeEach and afterEach hooks stay
  where they were.
  
  * test(ariadne): keep the design section names and filled design in one helper
  
  Each design flow test copied the seven section names and the builder of
  a filled design from the one before it, and the pack test listed the
  names again. tests/helpers/design.ts now holds the literal list, the
  feature criteria and designText. The list stays a test literal rather
  than the source's DESIGN_SECTIONS, so the tests that count sections
  still compare against an independent expectation.
  
  * test(ariadne): drive the interactive install through the shared inTerminal
  
  install-interactive.test.ts kept a 58-line copy of the terminal harness
  from before tests/helpers/terminal.ts existed. inTerminal now also
  answers select, multiselect and text prompts, accepts string and list
  answers, and returns the initial value for "<initial>"; for a confirm
  prompt it records the same shown entry as before, as the trust test
  asserts. The copy also recorded each prompt's options, which no test
  read, so that is not carried over.
  
  * test(ariadne): assert the built-in pack order once
  
  "implement the design's pack table in order" listed the eight pack
  names, and the resolvePack tests for availablePacks and the
  unknown-pack hint list them again in the same order. Reversing
  BUILTIN_PACKS fails both resolvePack tests (and the gatesHash tests that
  take the first pack), so the extra list adds no detection. The table
  test keeps the pack contents check.
  
  * test(ariadne): fold the first MCP task-loop test into the design flow
  
  server.test.ts walked ari_new, ari_ready, ari_next, ari_start,
  ari_check, ari_note, ari_done and ari_list with literal expectations,
  and design-flow.test.ts runs every one of those tools against the CLI's
  full document through sameAsCli. Only ari_knowledge_search had no other
  test, so the design flow now searches for its decision through
  sameAsCli and expects one match. Making the tool return no matches fails
  the design flow, and so does making the shared search document return
  none (which sameAsCli alone would not notice), so the server test can
  go. The ari_block and ari_context test stays.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 🐛 0.5.1 (2026-12-03)

### 🪨 Tests

- [`9bf1b43`](https://github.com/r5n-labs/clis/commit/9bf1b43) test(ariadne): stop the git that an interrupted run leaves behind before ageing its index (#110)
  <details>
  <summary>Details</summary>

  The test that ages the temporary index of a killed "ari done" only killed
  ari itself. The git that ari had started, still running a clean filter,
  carried on once the test removed the filter's marker file, and wrote the
  index into the directory. That bumped the directory's modification time
  after the test had set it two hours back, so doctor saw a fresh directory
  and reported "ok" instead of the expected warning.
  
  The window is narrow, which is why it failed on some runs only: in CI it
  broke the release run and a pull request run, and a copy of the test with a
  filter that finishes 0.8 to 0.9 seconds late fails five times in nine. The
  test now starts "ari done" in its own process group, kills the whole group
  and waits for the filter's shell to be gone before it ages anything, as the
  base worktree test next to it already does for its check. The same
  late filter passes fifteen times in fifteen.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## ✨ 0.5.0 (2026-12-02)

### 🪨 Features

- [`dbda31b`](https://github.com/r5n-labs/clis/commit/dbda31b) feat(ariadne): install six on-demand skills (#106)
  <details>
  <summary>Details</summary>

  * feat(ariadne): install six skills, each in its own directory
  
  One skill could not carry the whole workflow: the loop, designing a
  feature, writing a contract, implementing, reviewing and memory each
  need their own trigger and their own short text. Agents load a skill on
  demand from its description, so six small skills cost less context than
  one long one and fire at the right moment.
  
  The registry lists the skills in a fixed order and `ari skills install`
  writes `<dir>/<name>/SKILL.md` for each, with a receipt per file, so a
  second run is byte-identical, an edited managed copy is restored and
  uninstall gives the original bytes back. A SKILL.md that ari did not
  write is refused for that skill only: the others are still written, the
  entry says `refused` with its reason, and the exit code is 1.
  
  `ari skills install` and `uninstall` take `--skill <names>`, and
  `ari skills list` shows every skill with whether each agent has it
  installed and current. The install planner keeps one target per agent
  and scope and aggregates the six, so the wizard row says how many, and
  `ari doctor` names each missing or outdated skill together with the
  command that fixes it. An installation with only the old `ariadne` skill
  gets the other five, and `ariadne` refreshed, on the next install.
  
  Behaviour change: `ari skills install --json` now prints an array with
  one entry per agent and skill, each keeping the earlier entry shape. The
  `file` of a `skill` row in `ari install` and `ari uninstall` is now the
  skills directory. The managed AGENTS.md block gains two lines about
  designing first and where the skills live.
  
  * test(ariadne): guard the skills against drift and walk their sequence
  
  A skill that names a command, flag, MCP tool, pack, gate or note kind
  that no longer exists teaches an agent to fail, and nothing else would
  notice. The drift guard parses every skill and the managed AGENTS.md
  block against `ari --help --json`, the shared MCP tool list, the
  built-in packs, the gate kinds and the knowledge kinds. Its negative
  controls pin what it reports, so the guard cannot go quiet unnoticed. It
  also pins the size limits, the "Use when" description, the front matter
  and that each skill ends with what only people do.
  
  The scenario test follows the sequence the skills prescribe through the
  public CLI in a temporary repository, with a scripted person for
  `ari approve` and a fake review agent: contract, ready, start, design,
  a failing then passing check, a snapshot, approval, a decision note,
  implement, review and done. It asserts the records, the snapshot ledger,
  the knowledge entries and that `ari context` carries the decision.
  
  Export `GATE_KINDS` so the guard can read the real list of gates.
  
  The contract comes before the design, not after it: `ari check` and
  `ari approve` need an active task, and the `traceable` check needs the
  contract's criteria to compare the design against.
  
  * test(ariadne): pin the update of an AGENTS.md block from the previous ari
  
  The managed block changed text, so an AGENTS.md written by the previous
  ari must be refreshed in place and flagged until then. Seed AGENTS.md
  with the previous block and assert that `ari doctor` warns with
  `ari init`, that `ari install --check` reports an update and writes
  nothing, and that `ari init` rewrites only the block, reports `updated`
  and then `unchanged`.
  
  * docs(ariadne): document the six skills and the design walk-through
  
  Describe what each skill is for and when it loads, how `ari skills
  install|uninstall|list` and `--skill` behave, what `refused` means, how
  doctor reports a missing or outdated skill, and the order of a designed
  feature: contract, ready, start, design, snapshot, approval,
  implementation and review. The README gains a "Design a feature"
  walk-through, the design notes gain a "Skills" section and the package
  guide's module map lists the new files.
  </details>
- [`5fb7d6f`](https://github.com/r5n-labs/clis/commit/5fb7d6f) feat(ariadne): give agents snapshots over MCP and a session brief (#105)
  <details>
  <summary>Details</summary>

  * feat(ariadne): list the MCP tools in one module
  
  The skills that ari installs name MCP tools, and a test has to check
  that every tool they name exists. A single list gives that test, the
  server and the skill text one source to agree on, so a renamed or
  dropped tool fails a test instead of leaving a skill that points at
  nothing. The three snapshot tools are listed first and implemented in
  the next commit of this branch.
  
  * feat(ariadne): give agents the snapshot tools over MCP
  
  An agent whose context was reset or compacted needs to read its saved plan
  back, and an agent about to change a design needs to save one, without a
  shell. ari_snapshot, ari_snapshot_list and ari_snapshot_show return the
  documents of ari snapshot, ari snapshot list and ari snapshot show: the
  commands now build them through documents.ts, as the other shared commands
  do. Restoring stays with people, so no tool accepts it, and the server
  instructions say so.
  
  The server test compares the listed tools with the one list in tool-names
  instead of keeping a second copy of it.
  
  * test(ariadne): keep human-only operations out of the MCP tool set
  
  The tool set is pinned by name, and every tool carries a read-only hint that
  a test checks. tool-names now also lists the operations that only people may
  run: approve, amend, resolve, trust, install, uninstall, snapshot restore,
  sleep apply and knowledge restore. The test checks that those commands exist,
  that no tool name or argument is their verb and that a guessed tool name is
  unknown, so adding such a tool means changing the list on purpose.
  
  * test(ariadne): check that MCP and the CLI give the same documents through the design flow
  
  The feature pack's flow runs through the stdio server for every step that is
  a tool: ari_new, ari_ready, ari_start, ari_check, ari_snapshot, ari_note,
  ari_context, ari_done and the read tools. A person approves through the CLI.
  Each step runs once as a tool on the repository and once as the --json
  command on a copy of it from just before the step, and the documents and
  the failure flag must be equal once the clocks are left out. Without the
  copy, a tool and a command could drift apart and no test would see it.
  
  * feat(ariadne): add the settings of the session brief
  
  context.briefBytes (default 2000) bounds the brief that the session-start
  hook prints when no task is active, and hooks.brief (default true) switches
  it off. Both are validated with the rest of the configuration, stay out of
  the gates hash and out of the trust digest because they start no process,
  and tests pin the hash of the basic pack and the digest against them.
  
  * feat(ariadne): print a bounded brief when a session starts without an active task
  
  A session that begins in a worktree with no active task used to get nothing,
  so an agent had to guess what to do and which rules held. The session-start
  hook now prints the tasks that can be worked on (active, or ready with their
  dependencies done), the latest snapshot of an active task, and the
  constraints and decisions that have no scope, ranked by id and cut by whole
  lines to context.briefBytes, with a note that counts what was left out. A
  repository without tasks gets one line saying so.
  
  It reads files only: no model, no network, no process. A part that cannot be
  read is left out with a warning on stderr and the hook still allows, as the
  other events do. hooks.brief switches it off. With an active task the output
  is the context pack, exactly as before.
  
  * docs(ariadne): document the snapshot tools, the human-only list and the session brief
  
  The MCP table lists the three snapshot tools and says which tools are marked
  read-only, the operations that have no tool now include snapshot restore,
  sleep apply and knowledge restore, and the example self-check counts fifteen
  tools. The hook reference and the design describe what session-start prints
  without an active task, how it is bounded by context.briefBytes, how
  hooks.brief switches it off and why it fails open.
  
  * feat(ariadne): bound the snapshot scan of the session brief
  
  The brief finds the latest snapshot of an active task by reading entries
  from the newest, and an entry holds a whole contract, designs and a context
  pack. With many entries that belong to finished tasks the scan had no
  limit, which is not what a hook that must answer within its time allows.
  It now reads at most the newest 40 entries, and a test pins that structural
  bound with damaged entries instead of a clock.
  </details>
- [`9f5efdd`](https://github.com/r5n-labs/clis/commit/9f5efdd) feat(ariadne): snapshot a task's plan and context (#104)
  <details>
  <summary>Details</summary>

  * refactor(ariadne): share the ledger id and file helpers with other ledgers
  
  Snapshots will follow the sleep ledger's naming and collision rule, and a
  second copy of the timestamp id pattern, the "-2" suffix logic and the
  ordering would drift from the first. Move them into ledger-files.ts and let
  the sleep ledger use them, and export the schema readers and the artifact
  path expansion that a second ledger needs. Behaviour is unchanged.
  
  * feat(ariadne): add the snapshots configuration section
  
  snapshots.auto (default true) switches the automatic snapshots on or off and
  snapshots.keep (default 25) bounds the entries kept per task. Both are
  validated with the rest of the configuration and stay out of the gates hash,
  so changing them never invalidates a started or finished task; a test pins
  the hash of the basic pack against a configuration that sets them.
  
  * feat(ariadne): snapshot a task's plan and context, and restore its designs
  
  An agent whose context was reset, or a person following a plan that moved
  on, had no way to see what the plan and the context pack were earlier.
  `ari snapshot` saves the contract, stage, the files that the pack's artifact
  gates name, the notes and the rendered context pack to
  <git-path>/ari/snapshots, in the style of the sleep ledger: atomic exclusive
  writes under a lock, strict validation on read, identical state writes
  nothing, and `list` and `show` read it back.
  
  `ari snapshot restore` writes design files back byte for byte, and only
  those: it refuses a done task, a changed contract, any path that is not
  exactly an artifact path of the pack under .ari/designs, a symbolic link
  and an entry whose text does not match its hashes. Each restore is logged
  with the bytes it replaced. Building the context pack for a snapshot
  neither journals a context event nor includes failed-check output, so an
  entry never holds command output.
  
  * feat(ariadne): save snapshots before compaction, on approval and at stage changes
  
  The moments when a plan is most worth keeping are the ones where an agent
  loses context or a human signs a design off. Take a snapshot on the
  pre-compact hook, after `ari approve` records an approval and when `ari done`
  advances a stage, unless snapshots.auto is off.
  
  They are best effort and never decide anything: a failure is a warning on
  stderr, the hook still allows and approve and done finish as before. A
  snapshot that was written adds an optional `snapshot` id to the result of
  approve and done; without one the results are byte-identical, and tests pin
  those shapes.
  
  * feat(ariadne): report damaged snapshots in doctor
  
  A snapshot that cannot be read or no longer matches its hashes, or a
  directory that cannot be written, silently turns the automatic snapshots
  into warnings nobody sees. Doctor now reports each as a warning with the
  command that fixes it, creating nothing to find out.
  
  * docs(ariadne): document snapshots
  
  Describe what a snapshot captures, when it is taken, why a restore only
  touches design files, how it differs from the sleep ledger, the new
  configuration section, the commands and the optional result field, and
  that uninstall leaves the entries alone.
  </details>
- [`ec53eb3`](https://github.com/r5n-labs/clis/commit/ec53eb3) feat(ariadne): add a design gate and the feature pack (#103)
  <details>
  <summary>Details</summary>

  * build(ariadne): raise the bundle budget to 512 KB
  
  The bundle is 379.75 KB against 390 KB, and the next layers add the
  design gates, snapshots, skills and MCP tools, which are mostly text and
  parsing code. Size alone does not make a CLI worse; what users feel is
  startup time and memory, and those budgets (60 ms, 48 MB) stay as they
  are and are checked on every build.
  
  * feat(ariadne): read designs as structure, never as meaning
  
  A design that only has to be long enough is satisfied by filler. The next
  step in making the design stage deterministic is a reader that knows what a
  design is made of, without asking a model.
  
  markdown-sections splits a Markdown file at its level-2 headings. It treats
  fenced code and HTML comments as the Markdown renderers do (a heading inside
  either is not a heading, and a comment that is never closed is named by its
  line), accepts CRLF and a byte order mark, and keeps duplicated headings as
  separate sections so the caller can refuse them.
  
  design holds the design template and the pure check behind the planned
  sections and traceable options: every missing or empty section is named with
  what to do about it, a body that still holds the template placeholder counts
  as empty, and the ids listed under "Acceptance criteria" must be exactly the
  ids of the contract's criteria.
  
  * feat(ariadne): add the feature pack and structured artifact gates
  
  The artifact gate accepts two optional fields in pack YAML. sections lists
  level-2 headings that the file must contain with a body, and traceable makes
  the ids under "Acceptance criteria" match the contract's criteria exactly.
  Every failure of one gate is reported together, each saying what to do, and
  the size check of minBytes still applies. A pack that sets traceable must
  list "Acceptance criteria" in its sections, and an empty or repeated section
  list is refused when the pack is read.
  
  The fields are left out of a gate that does not set them, so the gates hash
  of every existing built-in pack is unchanged and no frozen task needs an
  amendment; a test pins each hash.
  
  The new built-in feature pack has a design stage (artifact with all seven
  sections and traceable, approval, scope) followed by the implement and review
  stages of sdlc. Its instruction tells the agent that the design is the work
  item. sdlc and the other packs are untouched.
  
  * feat(ariadne): scaffold the design template in ari new
  
  Starting a design from an empty file invites filler, so ari new now writes
  .ari/designs/<id>.md from the design template whenever the chosen pack has an
  artifact gate with sections. A project pack that requires more sections than
  the standard seven gets them appended. An existing file is never overwritten,
  and a path that runs through a symbolic link is refused so the template cannot
  land outside the repository.
  
  The JSON result gains a designs list and the text output names each file.
  Packs without such a gate print and return exactly what they did before.
  
  The integration tests drive the real CLI in a temporary repository: scaffold,
  fail on the unedited template with every empty section and criterion, pass
  once filled in, approve, advance, and block when the design or the contract
  changes after approval.
  
  * docs(ariadne): document designs, the feature pack and pack file fields
  
  Describe the Designs section of the design document (why the check is
  structural and what it cannot prove, how approval binds the design bytes and
  how a changed contract is handled), the pack file fields and the new ari new
  output in the reference, the feature pack in the README pack table, and the
  new modules in the package guide.
  </details>
- [`fe518ef`](https://github.com/r5n-labs/clis/commit/fe518ef) feat(ariadne): import the review agent's answers about Argus candidates (#102)
  <details>
  <summary>Details</summary>

  * fix(ariadne): detect agent binaries with the base environment only
  
  ari agents detect and the install and doctor self-checks start each agent
  binary with --version. They passed the whole environment of the caller, so
  every token in it reached binaries that ari knows nothing about, while the
  agents that ari really starts get the base set unless they ask for more.
  Detection now uses the same base set as an agent without env, and still
  clears the git location variables.
  
  * test(ariadne): pin the trust digest and gates hash of review.argus
  
  A trust record and a frozen task hold the SHA-256 of the configuration
  that they covered, so a change in what review.argus contributes to either
  hash would silently untrust or amend every repository that uses it. Pin
  the digests of a cached and a run configuration to literals, so that a
  later key that only some configurations set has to prove that it leaves
  these values alone.
  
  * feat(ariadne): send the review agent's explicit answers about argus candidates to argus
  
  A review agent already sees the argus candidates of a change as leads, but
  what it concluded about them was thrown away. Importing guesses was ruled
  out: a guessed confirmed or false_positive would settle a question that
  nobody checked. This adds a place for explicit answers and imports only
  those.
  
  review.argus.verdicts (and ari review --argus-verdicts and
  --no-argus-verdicts) turns it on, and is off by default. With it on, ari
  asks argus for a review snapshot of the changed files with
  'argus report create --only', reads the candidates and their review IDs
  from that output and from the saved verdict template, and numbers each
  candidate in the prompt with a short prefix of its ID. The section then
  asks for an optional "candidates" array of { id, verdict, rationale } in
  the same JSON object. The array is read after the verdict and leniently:
  a malformed or unknown entry is dropped with a warning, an ID that is
  answered twice is dropped entirely, and nothing in it can change the
  verdict, the findings or the exit status. A review that did not run
  cleanly sends nothing.
  
  After a clean review ari fills a version 2 template with the surviving
  answers, writes it to a temporary directory outside the repository that
  is removed on every path including an interrupt, and runs
  'argus verify --import' through the guarded process with the environment
  of cached mode, so with no model credential and no model request. The
  reviewer model is the agent's model when it has one, never an invented
  identity. Argus stays authoritative: its rejection is a warning and the
  review's result is kept. The working tree is compared again after the
  import.
  
  The trust subject lists the snapshot and the import commands, the key is
  added to the hashed configuration only when it is true so that the trust
  digest and the gates hash of every existing configuration are unchanged,
  and the code that starts argus moves into its own module, so that the
  evidence and the import share one guarded start.
  
  * test(ariadne): round-trip an explicit answer through the real argus
  
  The fake argus proves what ari sends; only the real one proves that argus
  accepts it. Run the built-from-source argus against a local model server,
  prime its cache, let the review agent answer the candidate by the ID in
  its prompt, and check that the snapshot, the template and the import fit
  together: the verdict is stored with the agent's model, argus reports it
  as verified on the next snapshot, and the settled candidate is no longer
  offered to the next review.
  
  * docs(ariadne): document the answers about argus candidates
  
  Replace the note that importing verdicts is a follow-up with what now
  exists: the opt-in key and flags, where the candidate IDs come from, what
  the reviewer may add and how strictly it is read, when the answers are
  sent and what argus does with them, and the JSON result. Explain in the
  design why an imported verdict needs an explicit answer per candidate, and
  state in SECURITY.md that nothing new leaves the machine: neither the
  snapshot nor the import makes a model request or gets a credential.
  </details>

## ✨ 0.4.0 (2026-12-02)

### 🪨 Features

- [`6d15381`](https://github.com/r5n-labs/clis/commit/6d15381) feat(ariadne): add Argus candidates as opt-in review evidence (#99)
  <details>
  <summary>Details</summary>

  * feat(argus): limit check, run and report create to files with --only
  
  A caller that reviews a change wants answers for the files it touched, not
  for whatever comes first in plan order: with --limit 25 and a cold cache,
  `argus run` spends all 25 requests on the alphabetically first files. --only
  takes project-relative globs, one per line (the option parser rejects
  repeated options), and drops targets in the planner after their fingerprints
  exist, so no input, question or review identity changes and answers saved by
  a filtered run serve the full plan. Related files outside the filter still
  supply context. Verify keeps planning the whole project so that imported
  verdicts always find their checks.
  
  * feat(ariadne): configure argus candidates as opt-in review evidence
  
  review.argus names the argus config, the command to start (default argus),
  a mode (cached reads answers that argus already holds, run asks the model
  for missing ones, bounded by limit), a byte cap for the prompt section and an
  optional timeout. Nothing changes for a configuration without it: the field
  is left out of the parsed config, so the gates hash and the trust digest of
  such a configuration are byte-identical to before (both pinned by tests).
  
  The block starts a process, so the trust subject covers every field of it and
  the trust prompt lists the command with the variables argus would receive and,
  in run mode, that source code goes to the model endpoint. The gates hash covers
  it too: dropping the evidence of a review mid-task now needs an amendment.
  
  * feat(ariadne): collect argus candidates for the changed files through a guarded process
  
  A review may show the reviewer what a decision model flagged, but only
  through a process boundary: argus is started like any other configured
  command, so it passes the trust guard, gets a minimal environment and a
  timeout, and its output is validated rather than believed.
  
  runTrustedProcess is split out of runAgentProcess so that agents and argus
  share the one choke point that checks trust. The environment is the base set
  plus TYPESAFE_API_URL (it decides which cached answers match), and only in
  run mode the model credentials, by name.
  
  Argus must not write into the tree that the review compares before and
  after, so its state directories have to sit outside the repository or be
  ignored by git, and a changed tree stops the review.
  
  * feat(ariadne): add argus candidates to the review prompt and ari review --argus
  
  The candidates go into the prompt as one labelled section, cut to a byte
  cap inside the existing prompt budget, with every field on a single line so
  that a hostile identifier cannot add a heading or an instruction. The
  verdict format and the fail-closed rules are untouched: the section is
  context, and an argus that is missing or broken gives the review that
  existed before, with a warning.
  
  --argus insists on the evidence and fails with a hint when argus cannot
  answer, --no-argus leaves it out of one run. A trust, placement or
  working-tree failure is never degraded to a warning, because the review's
  tree comparison would no longer mean anything.
  
  The tests drive the real CLI with a fake argus on a subprocess PATH, plus one
  run against the real argus and a local endpoint.
  
  * docs(ariadne): document argus candidates as review evidence
  
  Say why the candidates are evidence and not a gate, what runs with which
  environment, what leaves the machine in run mode, and why verdict import
  stays a follow-up. SECURITY.md lists the argus command among the commands
  that the trust record pins and run mode among the things that leave the
  machine.
  
  * docs(argus): describe using argus from ariadne
  
  Explain the cached and run modes, the environment that argus gets, why --only
  keeps run mode cheap and what happens when argus cannot answer.
  </details>
- [`ce71eec`](https://github.com/r5n-labs/clis/commit/ce71eec) feat(ariadne): add doctor, install --check and uninstall (#98)
  <details>
  <summary>Details</summary>

  * fix(ariadne): block a target whose settings file cannot be read instead of stopping the install
  
  Detecting the install state read every agent's hooks and MCP file in one
  step, so a hand-edited file that is not valid JSON, or one that ari may
  not read, made 'ari install' stop for every agent with a single error.
  Each target now reports its own problem, as the rest of the state
  already did: the target is blocked and skipped with the reason, and the
  other targets are installed as usual.
  
  The state detection also exposes the user-scope targets on their own, for
  commands that have no repository to look at.
  
  * refactor(ariadne): name a temporary index after the repository that made it
  
  A temporary index copies a repository's index, and nothing in the copy
  says whose it is, so a directory that a killed process left behind could
  not be tied to a repository. The directory name now carries a short tag
  derived from the repository's real path, after the existing ari-index-
  prefix. Base worktrees already say whose they are through their .git
  link, so only their prefix moves into the same module.
  
  * feat(ariadne): add ari doctor, a read-only check of the whole setup
  
  People had no way to ask whether an installation still works short of
  running 'ari install' again, which writes. 'ari doctor' reads only and
  answers one line per check: ari on PATH and its version, git, the
  configuration, trust, each installed hook, MCP server and skill against
  what this ari would write, the git hooks, the MCP handshake, receipts
  against their files, the agent binaries, the active-task pointer and
  unreadable tasks, interrupted runs' leftovers in the temporary directory,
  and whether sleep is due. It reuses the install state detection and the
  self-check, so the two cannot disagree.
  
  Every warning and failure names the command that fixes it; where the fix
  is a hand edit it names the file and ends with the command that checks
  again. A warning never fails the run; a failure exits 1. Outside a
  repository it checks the user-scope integrations and says which checks it
  skipped and why. Leftovers are reported, never deleted.
  
  * feat(ariadne): add ari install --check so CI can assert the setup
  
  --dry-run shows what would change but always exits 0, so a pipeline could
  not tell a current setup from a drifted one. --check plans exactly as
  --dry-run does, honours the same flags and the same non-interactive rules,
  then runs the self-check on everything that is installed and current. It
  writes nothing and exits 1 when any file would change or any check fails.
  
  The result is printed as doctor-style lines, with one 'install plan' line
  that carries the command that would bring the setup up to date, and the
  JSON report gains a 'check' field.
  
  * test(ariadne): share the fixture that fakes agents and git on PATH
  
  The doctor and --check tests each built the same directories of fake agent
  binaries and a git symlink, and the same PATH. One helper now owns both,
  so a new install test starts from three lines instead of twenty.
  
  * feat(ariadne): tell people how to undo an install and how to get back to work
  
  After 'ari install' people were left with a list of files and no way back.
  Every installed row of the report now carries 'undo', the command that
  reverses exactly that row (rows that were planned, skipped or failed carry
  none), and the report gains 'resume', the commands that lead back to work
  taken from what is really there: 'ari next', 'ari list' once a task exists,
  'ari context' while one is active here, 'ari start <id>' for an active task
  that no worktree holds, and 'ari sleep' or 'ari sleep --undo' when memory is
  over budget or a consolidation can be undone.
  
  The text report ends with a 'To undo' block, which also says what an
  uninstall keeps, and a 'To get back to your tasks' block.
  
  * refactor(ariadne): decide what an uninstall does before doing it
  
  Each uninstaller read the file, decided and wrote in one step, so nothing
  could say what an uninstall would do without doing it. The decision is now
  a function of the file's text and its receipt, and the write goes through
  a file view that is either the disk or an in-memory overlay. The git hooks
  get the same split.
  
  Two behaviours change on the way. A receipt is dropped after the file is
  changed rather than before, so a failed write keeps the receipt that a
  retry needs. A receipt for a file that holds no ari entries any more is
  dropped too, where it used to stay behind as a stale record.
  
  * feat(ariadne): add ari uninstall, the mirror of ari install
  
  Undoing an install meant knowing each layer's command and running them in
  the right order. 'ari uninstall' removes the agent hooks, MCP servers,
  skills and git hooks that ari installed, newest layer first, through the
  per-layer uninstallers, so every file that ari edited comes back byte for
  byte from its receipt, a file ari created is removed, and a file that was
  edited after the install loses only ari's entries.
  
  It reports one row per target (removed, restored, unchanged, skipped with
  a reason, failed with a reason and a hint), carries on after a failure and
  then exits 1, and lists what it keeps with the manual way to remove it:
  the .ari directory, the AGENTS.md block, the state under the git directory
  and the trust record. --dry-run previews the same rows through an in-memory
  copy of the files, so a hooks file and an MCP file that share a path
  preview as they would apply. In a terminal it shows the plan and asks
  once; without one it needs --yes or --dry-run, as install does. --scope
  user works outside a repository.
  
  * feat(ariadne): keep agents from uninstalling their own guardrails
  
  An agent that is stopped by a hook could run 'ari uninstall' or 'ari hooks
  uninstall' and remove the hooks that stop it. The before-shell policy now
  denies both next to 'ari approve' and 'ari trust', and says that a person
  has to run them. 'ari mcp uninstall' and 'ari skills uninstall' stay
  allowed: they remove what an agent can use, not what guards it.
  
  * fix(ariadne): name the removal command for Claude Code's user-scope MCP server
  
  The skipped row of 'ari uninstall --scope user' reused install's hint,
  which tells people to add the server. It now names 'claude mcp remove
  --scope user ari'.
  
  * docs(ariadne): document doctor, install --check, the install summary and uninstall
  
  The reference gains the 'ari doctor' and 'ari uninstall' sections, the
  '--check' option and the 'undo', 'resume' and 'check' fields of the install
  report. The design explains how the three commands share install's
  detection, why uninstall removes layers in reverse order, the temporary
  directory naming that lets doctor attribute leftovers, and the new shell
  hook denials. The README quick start mentions them.
  
  * refactor(ariadne): name the one-hour limit and stop exporting what only its module uses
  </details>
- [`c6f520a`](https://github.com/r5n-labs/clis/commit/c6f520a) feat(ariadne): make sleep traceable, reversible and rehearsed (#97)
  <details>
  <summary>Details</summary>

  * feat(ariadne): log every sleep pass and apply in a ledger
  
  Sleep rewrote knowledge and deleted journals with no record of what it
  had done, so a surprising change could not be traced or reviewed. Every
  deterministic pass and every --apply now writes one JSON entry under
  <git-path>/ari/sleep/, recording what was pruned, archived (with the
  reason), created (merge or promotion), the SHA-256 of the proposal file
  and the SHA-256 of each knowledge file it wrote or archived. Archived
  files also carry their original bytes, which is what a later undo
  restores.
  
  The entry is written exclusively and atomically under a dedicated lock,
  using a new generic withLock beside the per-task record lock. The sleep
  module is split along its seams (candidates, proposal, usage, changes,
  apply) so that no file approaches the size limit, and the proposal
  accepts an optional top-level reason that the ledger keeps.
  
  * feat(ariadne): rehearse a sleep proposal against recent tasks before applying it
  
  An agent proposal could archive or merge an entry that a recent task had
  just relied on, and nothing checked that before the file was written.
  Before --apply changes anything, the proposal is now simulated against
  the last N done tasks (knowledge.rehearsalTasks, default 10): every
  knowledge id such a task used must stay active or have an active
  successor, following supersededBy and the reverse supersedes links. If
  one does not, the command refuses, names the entry and the task, and
  changes nothing, unless --force is passed. 0 switches the rehearsal off.
  
  The new setting lives in the knowledge section, which is outside the
  gates hash, and a test pins that the hash of a frozen gate set does not
  move when the section changes. The constraint and decision protections
  are unchanged.
  
  * feat(ariadne): add --dry-run to ari sleep and to ari sleep --apply
  
  Reviewing a proposal meant applying it and then reading the ledger. Both
  the deterministic pass and --apply now accept --dry-run, which runs the
  same checks and the same planning code (including the rehearsal), prints
  what would be created, archived and replaced with a small changed-lines
  diff of each entry, and writes nothing, not even the ledger.
  
  The preview shares one planning core with the real pass: journals are
  folded in memory, and new ids are allocated against a copy of the taken
  ids instead of creating files, so a test can assert that the preview
  equals what the real pass then does.
  
  * feat(ariadne): undo a sleep pass byte for byte and restore a single entry
  
  A ledger that can only be read does not make sleep safe. ari sleep --undo
  [<id>] now reverses one ledger entry (the given one, or the latest that
  changed knowledge and is not undone yet): archived files are written
  back from the bytes the ledger holds, files the entry created are
  removed, and promoted notes are reopened. It acts only on files still
  exactly as the entry left them, judged by SHA-256. If any file was
  edited, deleted or archived again since, it refuses, names the file with
  a hint and changes nothing. The undo is a ledger entry of its own, so the
  history stays append-only.
  
  ari knowledge restore <id> gives back a single archived entry, from the
  ledger when it still holds the original bytes and otherwise by marking
  the entry active, so it also covers entries archived by hand.
  
  Pruned journals cannot be restored; the undo lists them and leaves them
  deleted, which keeps journal pruning out of undo by design.
  
  * feat(ariadne): add a pure sleep-due signal and ari sleep --if-due
  
  Callers that want to sleep only when it pays had to guess. sleepDue in
  services/sleep-due.ts is a pure function from facts (journals of done
  tasks, active bytes against the budget, candidate counts) to an answer
  with its reasons, and readSleepFacts gathers those facts. ari sleep
  --if-due runs the pass only when sleep is due and otherwise prints that
  nothing is due and exits 0. It combines with --dry-run and is refused
  together with --apply or --undo.
  
  * feat(ariadne): optionally run the sleep pass when an agent stops
  
  Memory was consolidated only when a task finished, before compaction or
  by hand. knowledge.sleepOnStop (default false) lets the stop hook run
  the pass too. It fits the hook rules: it runs only after the stop was
  allowed, never while ari still blocks the agent, and a failure becomes a
  warning on stderr with the stop allowed, like every event that does not
  decide permissions.
  
  The trigger fires only for work the pass can do on its own, a journal of
  a done task or an exceeded budget. A candidate backlog needs an agent's
  judgement, and skipping the candidate search keeps an ordinary stop
  cheap. The setting sits in the knowledge section, outside the gates
  hash, and the existing pin test now covers it.
  
  * docs(ariadne): document the sleep ledger, undo, rehearsal and dry run
  
  The sleep section of the design now explains the rehearsal, the dry run,
  the ledger, the undo, the due signal and the stop trigger, and says
  plainly what is borrowed from the sleep framework (consolidation after
  an awake phase, pruning after consolidation, rehearsal, small edits that
  name the failure behind them, full logs) and what is not (weight updates
  and synthetic dreaming). The command reference gains a sleep section
  with every option, the JSON shapes and the two new settings, and the
  hook table describes the optional stop behaviour. The README and the
  package guide mention the new behaviour in one line each.
  
  * docs(ariadne): cite the sources behind the sleep design
  
  The borrowed-ideas table named weight-space programming without a source.
  Link both sources and say that the mapping of the second one onto knowledge
  entries is this project's own, because the article does not cover agent memory.
  </details>
- [`ff87640`](https://github.com/r5n-labs/clis/commit/ff87640) feat(ariadne): minimal agent environment and per-machine trust for repository commands (#96)
  <details>
  <summary>Details</summary>

  * feat(ariadne): start agents with a minimal environment unless they opt in to inherit it
  
  An agent without an env field used to receive the whole environment of the
  ari process, so every token in the user's shell reached a configured agent
  command, including one that a cloned repository had defined. The default is
  now the small base set (HOME, PATH, locale, terminal and XDG variables) plus
  the variables that env names. The new inheritEnv option passes everything,
  except git's location variables, and is rejected together with env.
  
  The field is only present on an agent that sets it, so the gates hash of a
  configuration that does not use it is unchanged; a test pins the hashes of
  review agents with and without env. Choosing inheritEnv on the review agent
  does change the hash, like every other setting of that agent.
  
  Behaviour change: an agent that relied on inheriting variables must list them
  in env, or set inheritEnv to true. ari agents list reports inheritEnv.
  
  * feat(ariadne): add a per-machine trust record for the commands that .ari makes ari run
  
  .ari/config.json, and the command gates of .ari/packs, can start processes:
  agent commands, review.command, regression.setup and command gates. A
  repository that someone else wrote should not be able to run them on a
  machine that never agreed to.
  
  The record lives in ~/.ari/trust, one private file per repository, keyed by
  the real path of its root. It pins the SHA-256 of the canonicalised
  executable part of the configuration: every agent entry, review.command,
  regression.setup and the command gates of project packs. Routing, the
  default pack and every other setting stay outside it, so changing them
  keeps the trust. A corrupt record, or one that names another path, counts
  as no trust. HOME redirects the directory, as it does for the receipts.
  
  ARI_TRUST_CONFIG=1, and only 1, is the explicit opt-in for environments
  such as CI. Nothing reads these records yet; the next commits enforce them.
  
  * feat(ariadne): refuse to run the commands of an untrusted .ari configuration
  
  ari run, ari review, the review gate, regression.setup, review.command and
  the command gates of project packs started whatever a cloned repository's
  configuration said. They now pass one guard before the process starts:
  ARI_TRUST_CONFIG=1, or a record from ari trust that matches the pinned
  commands, or a yes at a terminal prompt whose default is no. Anything else
  fails with a typed ConfigNotTrusted error that names ari trust and the
  variable, before a task starts, a snapshot is made or an attempt is spent.
  
  Agents go through runAgentProcess; shell commands from the configuration go
  through runConfigSpecs, so a new gate cannot forget the check. Contract
  checks and invariants keep package-script trust and are not gated, so
  reading commands, ari verify, the git and agent hooks, the MCP read tools
  and gates that only run contract checks work in an untrusted repository.
  
  ari trust shows the commands with the environment each agent gets, grants
  trust with a prompt or --yes, and revokes it with --revoke. Test
  repositories opt in through ARI_TRUST_CONFIG so existing agent tests run
  unchanged; the new tests switch it off and cover refusals, the commands
  that stay open, the record lifecycle and the terminal prompt.
  
  * feat(ariadne): keep trust across the configuration edits that ari makes itself
  
  ari init, ari install and ari agents add or remove rewrite
  .ari/config.json, which changes the pinned commands and would make the
  user trust their own setup again. They now record trust for the result
  when the configuration was trusted, or started no command, before the
  edit, or when .ari did not exist yet.
  
  When the configuration already carried commands that nobody trusted, for
  example a cloned repository, the edit is made and nothing is recorded, so
  a routine ari command cannot vouch for a hostile configuration.
  
  * feat(ariadne): keep ari trust out of the hands of agents
  
  ari trust records that a person has read the commands in .ari/config.json.
  An agent that runs ari trust --yes would grant itself the trust that the
  record exists to withhold, so the shell hook denies it as it denies
  ari approve, and the skill lists it among the commands for people and
  tells agents what to do when a command fails with ConfigNotTrusted.
  
  The hook is early feedback and does not resolve shell code, so the trust
  record itself, not the hook, remains the check that decides.
  
  * docs: add a security policy and document ariadne's trust model
  
  The repository had no security policy. SECURITY.md names the supported
  packages, says how to report a vulnerability through GitHub's private
  reporting, states what each tool runs on the user's machine, and lists
  what leaves it: the contract and a diff of up to about 120 KB sent to a
  review agent, and the source context that argus sends to its model
  endpoint.
  
  The ariadne reference and design notes now describe the trust record for
  .ari commands: what it pins, where it is enforced, which commands it
  never blocks, and, plainly, that contract checks and invariants keep
  package-script trust and are not covered. They also document the minimal
  agent environment and its inheritEnv opt-in.
  
  * docs(ariadne): link the security policy by its full URL
  
  The design notes ship in the npm package, where a relative link to the
  repository root does not resolve; the README and the reference already
  use full URLs.
  
  * chore(ariadne): raise the bundle size budget to 390 KB
  
  The 315 KB budget was set with about 5% headroom when the MCP server, skills,
  agent routing and guided install landed. The work that follows (the trust
  record, the sleep ledger with undo and rehearsal, doctor and uninstall, and the
  optional Argus evidence for reviews) is real functionality and takes the bundle
  to 372 KB, so every build from the trust record onwards would fail the budget.
  390 KB keeps about the same headroom. Startup and memory budgets are unchanged.
  </details>

## ✨ 0.3.0 (2026-12-01)

### 🪨 Features

- [`a8a757f`](https://github.com/r5n-labs/clis/commit/a8a757f) feat(ariadne): add an MCP server, skills, agent routing, cross-model review and a guided install (#92)
  <details>
  <summary>Details</summary>

  * feat(ariadne): serve the task loop to agents over MCP
  
  Agents that speak the Model Context Protocol had to drive ari through a
  shell. 'ari mcp serve' is a hand-written stdio server that exposes the
  loop as tools: next, list, show, new, ready, start, check, done, note,
  context, block and knowledge search. Approve, amend and resolve stay
  human-only, as the hook policy already demands.
  
  The server is dual-era. Modern clients (protocol 2026-07-28) send their
  version and capabilities in every request's _meta and may call
  server/discover; legacy clients negotiate 2025-11-25 down to 2024-11-05
  through initialize. Unsupported versions get the supported list.
  
  Each tool returns the same JSON document as the matching --json command
  and sets isError where the command would exit non-zero, so the command
  results are now built in one place, services/documents.ts, for both.
  Tool calls run one at a time, find the repository from the client's
  working directory, and stdout carries only protocol messages.
  
  * feat(ariadne): register the MCP server with agents
  
  Adding ari's server to an agent meant editing a different file in a
  different format for each one. 'ari mcp install --agent <name>' writes
  the entry for Claude Code (.mcp.json), Codex CLI (.codex/config.toml in
  the project or home), Gemini CLI (.gemini/settings.json) and Cursor
  (.cursor/mcp.json), and 'ari init --mcp' does the same at set-up.
  
  It gives the same guarantees as 'ari hooks install': it merges into the
  existing file, a second run changes no byte, and uninstall restores the
  original bytes from a receipt or, after later edits, removes only ari's
  entry. Codex's TOML is edited as a marked block that is parsed with
  Bun.TOML before it is written, so ari refuses rather than corrupts a
  file it cannot extend. A server named "ari" that ari did not write is
  never replaced. Claude Code keeps user-scope servers in its own state
  file, so that scope is left to 'claude mcp add'.
  
  The receipts and file plumbing from the hook installer are generalised
  so the skills installer can share them.
  
  * feat(ariadne): install an ariadne skill for agents
  
  The AGENTS.md block teaches the loop in eight lines, which is all a
  file read on every turn can afford. Agents that load skills on demand
  can carry more: 'ari skills install --agent <name>' writes an ariadne
  SKILL.md that also covers writing a contract, what each gate means, the
  memory commands and what only people may do, and its description
  triggers whenever the repository has an .ari/ directory.
  
  The skill goes where each agent documents that it looks: Claude Code's
  .claude/skills, Codex CLI's .agents/skills, Gemini CLI's .gemini/skills
  and Cursor's .cursor/skills, in the project or the home directory.
  'ari init --skills' installs it at set-up. The text comes from one
  template module, and a test fails when it names a command or an option
  that the CLI does not have.
  
  Install and uninstall share the MCP installer's command factory and
  receipts: a second install changes nothing, an edited copy is brought
  back to the current text, a skill of the same name that ari did not
  write is refused, and uninstall removes the file and the directories it
  leaves empty.
  
  * feat(ariadne): add agent presets and route stages to agents
  
  'ari run' needed a hand-written agent command in .ari/config.json and
  one agent for every stage. 'ari agents add claude|codex|gemini' writes
  an entry with each agent's documented least-privilege, non-interactive
  flags (acceptEdits, workspace-write, auto_edit, and read-only variants
  for reviewers), never a permission-bypass flag, and validates the whole
  configuration first while keeping its other keys, formatting and
  $schema. 'ari agents list', 'remove' and 'detect' complete the group;
  detect runs nothing but '<binary> --version'.
  
  An agent entry may now carry a model (substituted for {model} or passed
  through its modelFlag), an allow-list of environment variable names, a
  timeout that stops its process group, a separate reviewCommand, and
  roles. A new routing section picks the agent and model per stage, so
  'ari run' without --agent can let one agent write the failing tests and
  another make them pass; --agent and --model still override it. Unknown
  agents and agents without the needed role are validation errors that
  name the path, and ari checks every routed command before it starts a
  task. Each turn of the run report now names its agent, model and
  whether it timed out.
  
  * feat(ariadne): review a task's change with an agent
  
  A review gate could only run a shell command, so teams that wanted a
  second model to judge an agent's work had to script it themselves and
  had no guarantee that the reviewer left the change alone.
  
  'ari review' and 'review.agent' run a configured agent's read-only
  review command in a temporary worktree at a snapshot of the working
  tree, with the contract and the diff since the task's base in the
  prompt. The agent must answer one strict JSON verdict. The review fails
  closed on a non-zero exit, a timeout, oversized or malformed output, a
  pass with blocking findings, or any change to the copy or the real
  tree, and the gate records the findings and the run in the evidence.
  
  review.command and review.agent are alternatives, and the gates hash
  covers the reviewer's configuration only when review.agent is set, so
  records frozen before review agents existed keep their hashes. An
  agent's env allow-list no longer lets git's location variables
  through, since they would point a reviewer back at the real
  repository. The bundle budget grows to 265 KB for the new commands.
  
  * docs(ariadne): document the MCP server, skill, agents and review
  
  The new commands and configuration keys only help if people and agents
  can find them and trust what they do. The reference describes every
  command, flag, JSON document and file format with the agents and the
  documents each format was checked against; the design records how the
  MCP server, the installers' receipts, routing and the fail-closed
  review fit the existing principles; the README shows a realistic set-up
  in which Claude Code implements, Codex reviews on another model and
  Gemini CLI gives a second opinion.
  
  * feat(ariadne): add a guided 'ari install'
  
  Setting ari up took five commands (init, hooks, mcp, skills, agents)
  and knowledge of which agents read each other's files. 'ari install'
  does it in one step: it shows what is already installed, finds the
  agents on PATH, asks what to install, warns before anything would run
  twice or clash with a git hook manager, shows every file it will
  create or update, and writes only after one confirmation.
  
  A pure planner turns the detected state and the answers into ordered
  targets, so the warnings and defaults are tested without a terminal.
  Every target is first applied to an in-memory copy of its files, so a
  failure that can be predicted writes nothing; then the existing
  installers write in a fixed order and stop at the first failure,
  keeping their receipts so the uninstall commands still restore bytes.
  A self-check starts 'ari mcp serve' and reads each file back.
  
  Without a terminal it never asks: flags answer every step, --yes takes
  the recommended defaults, and missing flags are a usage error that
  names them. The bundle budget rises to 315 KB because the command
  brings in the prompt helpers.
  
  * docs(ariadne): document 'ari install'
  
  The quick start now begins with the guided setup, and the reference
  describes its steps, flags, the meaning of --yes, the failure rules
  and the JSON report, so scripts can rely on them. 'ari init' and the
  per-target commands stay documented as the building blocks.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.2.0 (2026-12-01)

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

- [`3123d3c`](https://github.com/r5n-labs/clis/commit/3123d3c) fix(ariadne): close the ways past the gates and keep the hooks small (#86)
  <details>
  <summary>Details</summary>

  The first independent audit of Ariadne found records that passed `ari
  verify` without the work, data loss and hooks that failed open.
  
  Gates and records:
  - freeze the gate configuration (`gatesHash`) at start and amend, and tie
    an approval to the working tree that the person approved (`treeHash`)
  - re-check pack, contract and evidence integrity in `ari verify`
  - treat exit 126 and 127 as a check that did not run
  - run checks without inherited git repository variables
  - count skip-worktree and assume-unchanged edits, moved submodules and
    files behind symlinked directories
  - lock records against concurrent writers, and clean up base worktrees,
    process groups and temporary indexes on failure and on signals
  
  Memory:
  - read journals as streams, keep concurrent notes, and never exceed the
    context budget
  
  Hooks:
  - replace about 4,500 lines of shell analysis with about 430 lines: deny
    approvals, skipped hooks and plain literal writes, ask about a
    suspicious mention of a protected path, and allow the rest. The gates,
    git hooks and CI decide, as the design says
  - fail closed for edits and commands when ari cannot answer, and set
    Claude Code's `onFailure: "block"`
  - find the project from each path, so a nested repository does not switch
    enforcement off
  - keep comments in settings files and restore them byte for byte on
    uninstall, also after a later change
  
  The bundle budget grows to 215 KB, at 21 ms startup and 27 MB peak RSS.
  Tasks started with an earlier checkout need one `ari amend`, and approved
  stages need a new approval.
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
