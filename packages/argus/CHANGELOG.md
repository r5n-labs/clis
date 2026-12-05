# @r5n/argus

## 📦 0.6.6 (2026-12-05)

### Dependency updates
- `@r5n/cli-core` 0.7.6 → 0.7.7
- `@r5n/tools` 0.5.5 → 0.5.6

## 🐛 0.6.5 (2026-12-05)

### 🪨 Build

- [`a531269`](https://github.com/r5n-labs/clis/commit/a531269) build(tools): update the launcher line of every CLI (#150)
  <details>
  <summary>Details</summary>

  Every published CLI starts through the same launcher line. It already names the Bun config file; name the environment file the same way, check the built launchers on Linux and state the oldest Bun release argus runs on.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.5 → 0.7.6
- `@r5n/tools` 0.5.4 → 0.5.5

## 🐛 0.6.4 (2026-12-05)

### 🪨 Refactoring

- [`66a057c`](https://github.com/r5n-labs/clis/commit/66a057c) refactor(argus): memoise lookups with the built-in map upsert (#140)
  <details>
  <summary>Details</summary>

  * refactor(argus): import the failure exit code from cli-core
  
  Five modules redeclared the same literal 1 that cli-core now exports as
  FAILURE_EXIT_CODE, so a change to the framework value would have left them
  behind. Importing it removes the copies and keeps the exit codes identical.
  
  * refactor(argus): memoise GDScript lookups with getOrInsertComputed
  
  The adapter wrote the same get, build, set, return sequence and the same
  group-into-arrays loop in a dozen places. Map.prototype.getOrInsertComputed
  and Map.groupBy, both available in the Bun 1.4.5 floor, express each in one
  expression, and the index builders stop copying an array on every insert.
  Creation order, stored values and every performance counter stay the same.
  
  * refactor(argus): memoise TypeScript lookups with getOrInsertComputed
  
  The TypeScript adapter repeated the get, build, set, return sequence and the
  group-into-arrays loop across the extractor, source facts, module index,
  reference graph and render order. Map.prototype.getOrInsertComputed,
  getOrInsert and Map.groupBy replace each with one expression, and the local
  interned helper goes with them.
  
  ExpressionReader.read keeps its explicit lookup: it recurses through
  interpret, and routing it through the built-in adds native frames that cut
  the member-chain depth the extractor survives from about 12,500 to about
  4,700. Every other converted site is a leaf, so no recursion limit moves.
  
  * refactor(argus): memoise evidence, payload and project lookups with getOrInsertComputed
  
  The context builder, analysis registry, project file helpers, payload sizing,
  context fingerprints, Godot attachment lookup and translation index all
  hand-wrote the same cached-lookup and group-into-arrays sequence. Each now
  uses Map.prototype.getOrInsertComputed; the translation index drops its
  private append helper.
  
  Only sites that never store undefined behind a truthiness test were
  converted, and the viewer-reachable report modules are left alone. Cache
  keys, stored values and prompt bytes are unchanged.
  
  * test(argus): run stock answers through the fixture evaluate helper
  
  Ten tests hand-built a ReviewRunner and RequestBatcher to answer every
  question with the stock response, which tests/helpers.ts already does in
  fixture().evaluate. The tests keep asserting on the same plan object, so
  they still fail when a run saves no answers; the unused imports go too.
  
  * test(argus): count calls in performance tests with spyOn
  
  The performance tests patched prototypes and JSON.stringify by hand, saving
  the original, counting and restoring in each installer. spyOn gives the same
  counts through mock.calls, so the four installers in gdscript-scaling, the
  resolver patch in typescript-scaling and the parser patch in parse-reuse
  become one counting helper and spy calls. spyOn cannot wrap the web-tree-sitter
  navigation accessors, so that wrapper moves once into tests/navigation-reads.ts
  and is shared by the GDScript and TypeScript comment-run tests.
  
  Every counter and threshold is unchanged: printing the counts before and
  after the conversion gives identical values for all eleven readings.
  
  * test(argus): build choice question fixtures with one helper
  
  Eighteen call sites wrote the same parseQuestion object literal, with type
  fixed to choice and the question text, criteria and optional settings
  varying. A choiceQuestion helper in tests/helpers.ts takes those strings
  unchanged, so context fingerprints, cached answers and snapshot texts do not
  move, and the local sharedQuestion helper in context-sharing delegates to it.
  Tests that assert the defaults or the validation errors keep their raw
  literals.
  
  * test(argus): share the unresolved-expression assertion in the reference tests
  
  Seven assertions spelled the same flatMap, some and includes chain over
  three to five formatted lines. A local mentions helper keeps the substring
  match and the true expectation, so each test still fails when its
  unresolved note is not recorded.
  
  * test(argus): run the two cache-invalidation regressions from one table
  
  The callback shadowing test and the parameter-default test wrote the same
  helper, evaluated, rewrote the helper and asserted invalidation, differing
  only in the entry source and the title. A test.each table keeps both entry
  sources and both titles, and each row still fails when the changed helper
  evidence is missing from the context.
  
  * refactor(argus): share the research context between the two benchmark cases
  
  research-spending and research-meaningful carried the same fifteen-line test
  and related-file literal. One constant now feeds both, and the serialised
  case list hashes identically before and after, so benchmark requests and
  their cached response names do not change.
  
  * refactor(argus): replace the stateless standalone runtime class with a constant
  
  StandaloneRuntime had three methods that return undefined and one
  construction site. A single frozen-shape object satisfies ScriptRuntime and
  is shared by every standalone adapter, since it holds no state.
  
  * refactor(argus): read the review identifier directly in the results table
  
  resultKey only returned item.reviewId. The viewer test line that mapped it
  repeated the reviewId uniqueness assertion directly above it, and that
  assertion still fails when two results share a review identifier.
  
  * refactor(argus): measure serialised JSON with one shared helper
  
  GDScript class sources, Godot resource contexts and the TypeScript reference
  graph each declared the same Buffer.byteLength(JSON.stringify(...)) wrapper,
  and the context builder, payload sizing and architecture overview spelled it
  inline. A jsonBytes helper in src/analysis, a layer every adapter may import,
  replaces them. It still calls JSON.stringify once per measurement, so the
  performance counters do not move.
  
  * test(argus): pin that same-named results keep separate table rows
  
  Inlining the result key removed the only check that two entries with one
  display name get different row keys; keying rows by target passed every
  test.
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

## 🐛 0.6.3 (2026-12-03)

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

## 🐛 0.6.2 (2026-12-03)

### 🪨 Refactoring

- [`bc53952`](https://github.com/r5n-labs/clis/commit/bc53952) refactor(argus): remove duplicated test scaffolding and copied code (#125)
  <details>
  <summary>Details</summary>

  * refactor(argus): drop dead ArgusContext and exports used only in their own file
  
  ArgusContext had no user. MAX_RETRY_AFTER_MS, ReportIndex and thirty
  types and constants were exported although nothing outside their own
  module needs them, which widened each module's surface for no caller.
  
  The Retry-After bound test built both its header and its expected wait
  from the exported cap, so changing the cap moved the test with it. It
  now states the five-minute cap as literals, which pins it. The two
  tests that named ReportIndex use ReturnType<typeof reportIndex>, the
  same type the alias held.
  
  * refactor(argus): validate verdicts and config keys in one place each
  
  The verdict lookup with its "Unknown verification verdict" failure was
  written three times, and the array and duplicate review ID check twice,
  because the v2 submission and the snapshot index copied the v1 import.
  They now share verdictValue and uniqueVerdicts, with the same messages.
  
  The closed config schema listed the eight settings that
  "argus config set" may write a second time, so a new setting could be
  added to one list and not the other. The schema now spreads SETTINGS,
  which moves beside it into validation.ts.
  
  * refactor(argus): read errno codes through the core helpers
  
  EvaluationStore kept a private errorCode, and project-files and
  ReviewSnapshotStore tested "code" in error inline. Every site compares
  the code of a Node.js system error with a string literal, so core's
  errorCode and hasErrorCode give the same answer and the private copy
  can go.
  
  * test(argus): build git fixtures on the shared core helpers
  
  Nine test files each carried their own git runner and commit sequence,
  and they disagreed about isolation: two ignored the user's global and
  system configuration, three only the system one, and four neither. They
  now use initRepository and gitSync from @r5n/cli-core/testing, so every
  fixture repository is isolated the same way.
  
  The variants that matter stay explicit at their call sites: forced adds
  in project-selection, an empty commit without adding files in
  run-interactive, and a repository rooted above the project in cli.test.
  gitInput in helpers.ts covers the two calls that feed git through
  stdin.
  
  * test(argus): collect subprocess output through one helper
  
  cli(), the init hand-off runner and the two benchmark runners each
  spawned a process and collected stdout, stderr and the exit code by
  hand, and the benchmark copies repeated the credential scrub that cli()
  already applied. runCommand wraps core's runProcess with that scrub, and
  cli() is now a call to it, so every spawned command starts without
  provider credentials.
  
  * test(argus): answer a whole plan through fixture().evaluate
  
  Eleven tests built a ReviewRunner with the stock answer and a fresh
  RequestBatcher only to fill the cache before asserting on the next plan.
  fixture().evaluate(plan?) does that once and returns the plan it
  answered, so those tests state what they need instead of the runner
  wiring. Tests where the evaluator itself is under test keep building
  the runner directly.
  
  * test(argus): choose the stock answer through response(payload, choice)
  
  Three files carried the same insufficient() that rewrote the stock
  answer to "insufficient_context", and handoff and the benchmark test
  rewrote it to "misleading" or the expected label inline. response() now
  takes the choice and fixture().evaluate() passes it through, so one
  factory builds every answer.
  
  run-pipeline's default evaluator now wraps response() instead of
  passing it by reference, because the evaluator also receives the
  request index, which would otherwise arrive as the choice.
  </details>

### Dependency updates
- `@r5n/cli-core` 0.7.2 → 0.7.3
- `@r5n/tools` 0.5.1 → 0.5.2

## 📦 0.6.1 (2026-12-03)

### Dependency updates
- `@r5n/cli-core` 0.7.1 → 0.7.2
- `@r5n/tools` 0.5.0 → 0.5.1

## ✨ 0.6.0 (2026-12-02)

### 🪨 Features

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

## ✨ 0.5.0 (2026-12-02)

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
- [`439f1fb`](https://github.com/r5n-labs/clis/commit/439f1fb) feat(argus): send decision-model requests to a custom endpoint (#95)
  <details>
  <summary>Details</summary>

  * feat(argus): send decision-model requests to TYPESAFE_API_URL
  
  Teams that front TypeSafe with a gateway, or run a compatible System One
  service themselves, could not point Argus at it. TYPESAFE_API_URL now
  replaces the default endpoint for TypeSafe models.
  
  The value is read from the environment only. It is deliberately not a
  configuration field: .argus/config.json normally lives in the reviewed
  project, so a hostile repository could otherwise redirect the API key
  and the selected source code. Planning commands and the client share one
  validator that accepts absolute https URLs (http only for localhost,
  127.0.0.0/8 and ::1) and rejects userinfo, query strings, fragments and
  embedded whitespace without echoing the value. Redirects stay disabled
  and responses still go through the same validator.
  
  Answers from a custom URL must not mix with answers from the default
  endpoint. The normalised URL now joins the question fingerprint, the
  request identity used by receipts and the benchmark response cache, but
  only when a custom URL is set, so existing caches keep their bytes.
  
  * docs(argus): document the TYPESAFE_API_URL custom endpoint
  
  Sending source code to an arbitrary URL is a trust decision, so the
  documentation says plainly that the URL must speak the System One
  protocol, that source code and the API key are sent there, why the
  variable is environment-only and which URL forms are rejected. It also
  records how custom endpoints keep their own cache identity while the
  default identity stays unchanged.
  </details>

## 📦 0.4.1 (2026-12-01)

### Dependency updates
- `@r5n/cli-core` 0.7.0 → 0.7.1
- `@r5n/tools` 0.4.0 → 0.5.0

## ✨ 0.4.0 (2026-12-01)

### 🪨 Breaking changes

- [`d7b7eea`](https://github.com/r5n-labs/clis/commit/d7b7eea) feat(argus)!: cut the memory and parsing cost of reviews (#84)
  <details>
  <summary>Details</summary>

  Checking this repository with the all preset peaked at 2.3 GB, report
  list read whole snapshots and TypeScript selection followed every
  target's closure anew. Planning now parses each unchanged baseline file
  once, shares source files between the baseline and the working tree,
  drops replaced contexts and hashes them from a stream. A saved snapshot
  gets a small index that report list reads instead of the snapshot body.
  
  The cache lock registers its signal handlers before the lock file
  exists, so a signal that arrives in between can no longer leave it
  behind.
  
  BREAKING CHANGE: report list reads only snapshots that have an index;
  older ones are listed after report create runs again. Verdict evidence
  that is reached through a symlink or holds a NUL byte in its first
  8 KiB no longer matches. Unresolved TypeScript expressions are
  shortened, so affected cached answers are evaluated again.
  </details>
- [`bf4b0ff`](https://github.com/r5n-labs/clis/commit/bf4b0ff) feat(argus)!: scale reviews linearly and keep state small (#81)
  <details>
  <summary>Details</summary>

  * feat(argus)!: scale reviews linearly and keep state small
  
  Translation context, literal usages, comment attribution, GDScript
  member checks and TypeScript symbol resolution now build each index
  once per project instead of per target. A localised Godot fixture with
  2,000 keys in three locales drops from 5.2 s to 1.3 s, and doubling it
  now roughly doubles the time instead of quadrupling it. On this
  repository check uses 38 per cent fewer instructions and 300 MB less
  peak memory, and web-tree-sitter sibling walks go through a cached
  index because its getters are linear in the child position.
  
  `run` batches pending requests once per plan state instead of four
  times. Change collection reads the baseline through one
  `git cat-file --batch`. Run reports are compact result indexes kept to
  the newest `keepRunReports`, and request files become small receipts
  unless `keepRequestPayloads` is set. The snapshot manifest detects
  binaries from their first 8 KiB and hashes in a stream. On the all
  preset `check --json` writes 15 MB instead of 65 MB and peaks at 1.8 GB
  instead of 2.9 GB.
  
  The TypeScript and TSX grammars are rebuilt with a compatibility patch,
  so variance annotations, const type parameters and accessor fields no
  longer abort a scan. Syntax failures carry `_tag` SyntaxNotUnderstood,
  and Godot resource scopes describe what is actually attached.
  
  BREAKING CHANGE: `report create --llm --batch N` is removed; use
  `argus report batch N --snapshot <id>`, which shares the numbering of
  `report create --llm`. `report create --llm --summary` now saves the
  snapshot. The JSON index replaces `contextReview.unresolved` with
  `{expanded, note, notes, unresolvedCount}` and drops per-result
  instructions. Request IDs derive from the model, questions and context
  fingerprint, and earlier request files are not recovered. Snapshot and
  some resource-context identities change, so affected questions are
  evaluated again.
  
  * docs: describe the split release path, provider settings and Argus state
  
  Record the release step modules, non-interactive network Git, self-hosted provider settings, Argus snapshot hand-off and retention, and the structural-counter rule for performance tests.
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

## 📦 0.3.6 (2026-11-30)

### Dependency updates
- `@r5n/cli-core` 0.6.0 → 0.6.1
- `@r5n/hydra` 0.13.0 → 1.0.0

## 📦 0.3.5 (2026-11-29)

### Dependency updates
- `@r5n/cli-core` 0.5.1 → 0.6.0
- `@r5n/hydra` 0.12.0 → 0.13.0

## 🐛 0.3.4 (2026-10-05)

### 🪨 Tests

- [`a640f68`](https://github.com/r5n-labs/clis/commit/a640f68) test(argus): keep gettext cases with the gettext parser tests
  <details>
  <summary>Details</summary>

  Move the gettext context, plural and source location cases out of the GDScript
  tests and drop a row that duplicated the trailing garbage case.
  </details>
- [`f68e926`](https://github.com/r5n-labs/clis/commit/f68e926) test(argus): remove duplicated and circular review tests
  <details>
  <summary>Details</summary>

  Drop an HTML report test whose contracts belong to stronger viewer, render and
  snapshot tests, remove a fingerprint assertion computed by the helper under
  test, fold the comment preset upgrade into the config upgrade table with the
  missing naming row, and keep only the translation row that proves decoding.
  </details>

### Dependency updates
- `@r5n/sisyphus` 0.13.0 → 0.13.1
- `@r5n/atlas` 0.6.3 → 0.6.4
- `@r5n/hydra` 0.11.2 → 0.11.3
- `@r5n/tools` 0.3.0 → 0.3.1

## 🐛 0.3.3 (2026-10-04)

### 🪨 Publish the redesigned logos

<details>
<summary>Description</summary>

  The previous patch was tagged in git but never reached npm because trusted publishing was not yet configured for Argus and Atlas.
</details>

## 🐛 0.3.2 (2026-10-04)

### 🪨 Documentation

- [`cee4b11`](https://github.com/r5n-labs/clis/commit/cee4b11) docs: redesign CLI logos as geometric marks
  <details>
  <summary>Details</summary>

  Replace the uneven silhouettes with one family of bold, minimal marks that
  share a palette and a single terracotta accent, so every logo stays legible
  at README and favicon sizes. Drop the unused Sisyphus PNG because only the
  SVG logos are referenced.
  </details>

## 🐛 0.3.1 (2026-10-03)

### 🪨 Chores

- [`7f3d092`](https://github.com/r5n-labs/clis/commit/7f3d092) chore: enable public Argus and Atlas releases (#45)
  <details>
  <summary>Details</summary>

  Remove the private flags from Argus and Atlas so Sisyphus can publish both bundled CLIs. Declare Argus's public registry and repository metadata, and include the complete repository licence in Atlas's archive.
  
  Document global installation and installed commands, with npm-compatible guide links and separate source development instructions.
  </details>

## ✨ 0.3.0 (2026-10-03)

### 🪨 Features

- [`6559a38`](https://github.com/r5n-labs/clis/commit/6559a38) feat(argus): support Cloudflare models and refresh CLI guides (#44)
  <details>
  <summary>Details</summary>

  Allow Argus to use Cloudflare Clef and Clef Flash through a shared evaluator, with provider-aware limits, canonical model identities and saved-response recovery.
  
  Make the CLI entry points easier to read with concise READMEs, linked reference guides and recognisable mythological logos for Sisyphus, Hydra, Atlas and Argus.
  
  Install the repository-local test-audit skill, repair recovery coverage to exercise real interrupted runs and remove a duplicate validation case.
  </details>

## ✨ 0.2.0 (2026-10-03)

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
