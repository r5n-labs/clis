# Argus (Blood) - Agent Guidelines

Argus, the incremental code reviewer, written in Blood: one package, namespace `argus`, built to one native executable. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Argus. User-facing behaviour belongs in [README.md](README.md) and [docs/](docs).

It replaced a TypeScript package of the same name (up to 0.7.6), whose sources are in the history of `packages/argus`. People on Windows, Intel Macs and musl still run that one, and a project's `.argus/` may be used by both, so keep the commands, `_tag`s, messages, JSON documents, hashes and files on disk; [docs/changes-from-ts.md](docs/changes-from-ts.md) lists every deliberate difference with its reason, and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh argus/scripts/test.sh` |
| Run one area | `sh argus/scripts/test.sh -k state:` |
| Record what TypeScript gives | `sh argus/scripts/record.sh <checkout>` |
| Build the release binary, and pack the npm packages | `sh argus/scripts/build-release.sh <output>`, `sh argus/scripts/pack.sh --dry-run` |
| Test the npm launcher, and the update from the TypeScript Argus | `sh argus/scripts/launcher-test.sh`, `sh argus/scripts/upgrade-test.sh` |
| Test that an update keeps every saved answer | `bun argus/scripts/answers-test.ts <release binary> [<older argus>]` |

- The workspace pins the toolchain in `workspace.blood`. `package.blood` depends on `clikit` by path, with `allow_ffi`, and compiles the C sources of `native/` into every program of the package, so a build needs clang.
- `scripts/test.sh` builds `.build/argus`, `.build/lock-racer` and `.build/signal-runner`, and runs the tests with `ARGUS_BIN` naming the first, so always run tests through the script. Set `BLOOD` to use another compiler path.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`. The names in brackets are the TypeScript files that a file follows.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the version and the command line: `cli/commands.blood` is the table of every command, option and removed path |
| `commands/` | what the commands do (`commands/`): `init.blood`, `blood_default.blood` with what a person hears about the questions on Blood, `config/` with its menu and questions, `review.blood` with the arguments, the plan and the end of every command that reviews, `run.blood`, `report/` with a file for each `argus report` command |
| `domain/json/` | JSON as JavaScript has it: number and string spelling, member order, key comparison, compact and pretty text, building and reading members, the size of a text as JSON (`analysis/json-bytes.ts`) |
| `domain/config/` | the configuration (`config/types.ts`), questions, validation in the TypeScript order (`config/validation.ts`), review models (`providers/models.ts`), presets and the bundled questions with their upgrades and review queues (`presets/`); `preset_texts.blood` and `blood_questions.blood` hold the texts of the bundled questions as JSON, and a changed text asks its question again everywhere |
| `domain/review/` | answers and evaluations (`schemas.ts`, `domain/evaluation.ts`), fingerprints (`storage/fingerprints.ts`), the types of a review plan (`domain/review-plan.ts`) |
| `domain/source/` | targets and parsed files (`domain/source-target.ts`), the files of a project by path, the evidence that languages and frameworks give (`analysis/contracts.ts`, `contexts/SupportingContext.ts`) |
| `domain/syntax/` | the syntax engine: trees and their navigation, groups of nodes, positions and syntax failures (`syntax/`) |
| `domain/languages/literals.blood` | the methods whose strings hold a literal, for every language (`analysis/literal-index.ts`) |
| `domain/languages/typescript/` | targets, symbols and expression labels of TypeScript and TSX files, and the references between them (`languages/typescript/`) |
| `domain/languages/gdscript/` | targets, symbols and references of GDScript files (`languages/gdscript/`) |
| `domain/languages/blood/` | targets, symbols and references of Blood files; the TypeScript Argus has nothing like it |
| `domain/frameworks/test_runners.blood` | the calls of bun:test, vitest and jest (`frameworks/test-runners/`) |
| `domain/frameworks/godot/` | what a Godot project says about its scripts: autoloads, scripts on scenes and nodes, scene wiring (`frameworks/godot/`) |
| `domain/formats/` | files that are no programs (`formats/`): plain text, `gettext/` catalogues, `godot_resource/` for scenes, resources and `project.godot` |
| `domain/project/` | what reads a file (`analysis/AnalysisRegistry.ts`), the files of a project with an index for each language, put together from what was read (`ProjectAssembler.ts`) |
| `domain/contexts/` | the context of a target for a question (`contexts/ContextBuilder.ts`, `SupportingContext.ts`), that of a change (`ChangeContextBuilder.ts`) |
| `domain/reviews/` | what single reviews add to a context: the overview of a class that is too large (`reviews/architecture/`), the evidence for a translation (`reviews/translations/`) |
| `domain/files/` | glob patterns, what a configuration selects, the order of names, a file with its mode (`project-files.ts`) |
| `domain/models/` | what a request to a decision model needs: endpoints and their keys (`providers/endpoint.ts`, the clients), the choice of a proxy, request bodies (`systemone/`), the shared schedule (`RequestScheduler.ts`), failures and retries (`retries.ts`), reading an answer, packing questions into requests and their ids (`RequestBatcher.ts`) |
| `domain/reports/` | the report on a review plan, its ids and documents (`reports/report-data.ts`, `report-index.ts`), which answers are candidates and their queues (`selection.ts`, `candidates.ts`, `queues.ts`), evidence that contexts share (`SharedEvidence.ts`), a report read from a snapshot (`schema.ts`), the handoff for agents (`ReviewCatalogue.ts`, `llm.ts`), the texts that `run` and `report create` print (`terminal.ts`, `snapshot-summary.ts`), the page of the HTML viewer (`html.ts`) and its generated bundle |
| `domain/verification/` | verdicts, submissions and the verdict template (`verification/schema.ts`, `submission.ts`, `template.ts`), the identity and the index of a snapshot (`snapshot-index.ts`) |
| `domain/text.blood`, `domain/code_units.blood`, `domain/iso_time.blood`, `domain/invalid.blood` | JavaScript white space, text put together from UTF-16 code units, ISO times, the failure of a value that breaks a rule |
| `services/config/` | finding and loading the configuration (`config/loader.ts`), the editor (`ConfigEditor.ts`) |
| `services/state/` | atomic state files, the evaluation cache, its journals, `run.lock` (all `EvaluationStore.ts`), run reports (`RunReports.ts`), the state that the help looks at (`help/state.ts`) |
| `services/project/` | the walk of a project, reading and hashing one file (`project-files.ts`), the selected sources, whether a review covers Blood code (`blood_code.blood`), the scan of a project with its changes (`ProjectScanner.ts`) |
| `services/git/` | git commands, the snapshot and the base commit's files (`git-snapshot.ts`), diffs (`change-diff.ts`), the change set (`ChangeContextBuilder.ts`) |
| `services/models/` | the client that the environment gives (`create-evaluator.ts`), the loop over running requests, the curl child of a request |
| `services/reports/` | saving and reading review snapshots, resolving submissions (`ReviewSnapshotStore.ts`), writing the HTML page (`commands/report/shared.ts`) |
| `services/review/` | a review run: the plan and its follow-up questions (`ReviewPlanner.ts`), the receipts of requests (`RequestReceipts.ts`), the runner (`ReviewRunner.ts`), the session with its follow-up questions (`ReviewSession.ts`), the progress on stderr (`ReviewProgress.ts`) |
| `services/verification/` | the hashes a review snapshot keeps and the verdict templates (`ReviewSnapshotStore.ts`), saved verdicts (`VerificationStore.ts`) |
| `services/fault.blood` | failures as `clikit.Fault` |
| `platform/` | `child.blood`, the processes Argus starts; `file_mode.blood`, permission bits of an open file; `end_signals.blood`, what a signal does before it ends Argus |
| `testing/` | shared test helpers, the recordings, and the programs of the lock races and of the signal tests |
| `native/` (beside `src/`) | tree-sitter's C runtime, the generated grammars and `syntax.c`, the calls between them and Blood, and `signals.c`, the signal handler; see [native/README.md](native/README.md) |
| `npm/`, `release.conf` (beside `src/`) | the npm packages and the settings of the scripts that build and pack them; see [Packaging](#packaging) |
| `docs/changes-from-ts.md` | every difference from the TypeScript Argus |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

`testing/lock_racer.blood` and `testing/signal_runner.blood` are the only files with namespaces of their own, `argus.lock_racer` and `argus.signal_runner`: Blood builds another program only from a `pub fn main` in another namespace. Each calls one function of `argus` and nothing else, and no package ships them.

## Command line

- `cli/commands.blood` holds every text that help shows. Help, the menu of `argus -i`, `--help --json` and the parser all read that table, so a new option needs one line there and nothing else.
- `run_command_line` in `cli/exec.blood` finds and parses a command, and `dispatch` calls its function, which gets a `Call` and returns a `clikit.Outcome` or fails. Text and document are written in one place, `write_result`, and failures in `report_failure`.
- `prepare_review` in `commands/review.blood` makes the plan of every command that reviews. `argus run`, in `commands/run.blood`, goes on with its planner, and its `--dry-run` tells what the plan needs; `fresh_report` makes a report of it for `report create` and `report verify`, which ask no model.
- Whether a project gets the questions about Blood is decided when a configuration is written, by `argus init` and `argus config preset all`, and never when one is read: an update must not make a run cost more. `finds_blood_code` walks as a run does, so what `exclude` takes away does not count.
- `argus run` and `report verify` ask for the base, take the cache lock, and only then refuse a missing base, plan and save: `asked_base` asks, `lock_cache` locks, `prepare_review` refuses. `given_back` ends a command that holds the lock, whatever happened. A dry run and `report create` neither take nor look at the lock.
- `list`, `show` and `export` read what `create` saved and plan nothing: `list` reads the index of a snapshot, the others the snapshot. Only `create` and `export --html` make a verdict template, and one that is there is never written again.
- `save_review` and `import_review` hold what comes after the plan of `report create` and `report verify`.
- Questions go through `clikit` and are drawn on stderr. `ask_checked` asks again with the refused answer in place. A cancelled question is a `quiet` failure that ends the command with exit 0; the menu of `argus config` must pass it on.
- `cli/suggest.blood` holds the rules behind "Suggested" in the global help and in `argus -i`; `read_review_state` in `services/state/review_state.blood` reads what they need. Every global help page waits for both: local files only, none of more than 2 MiB, no program, no write. What is damaged counts as not there, and a project that cannot be read gets no suggestion. A reason names a variable, never its value.
- A course in `testing/shell_tests.blood` runs the same steps with both programs and compares exit code, streams and files; stdout counts with its empty lines and blanks, stderr without them and without the marks of a failure. At a terminal, `visits`, it also compares each question with its choices. After a difference both texts lie whole in `.build/differing/`.
- A course in `testing/run_course_tests.blood` does that for commands that ask a model. The model is a server on loopback that is reached as a proxy, so the address in every hash stays the same; `ModelRule` says which request it refuses, answers with another choice, or meets with a signal. While recording both programs work in the same directory, one after the other, and hashes and request bodies are compared as they are; the recording keeps `<id>` for them. Ids of reviews and snapshots follow from the moment of an answer, so a course that saves reviews uses `assert_review_course`, which compares them masked.
- Saved reviews in a course come from `testing/saved_reviews_tests.blood`. `saves` makes one of a sample plan whose project is `/`, so its ids are the same in every directory. `replans` runs a command around a sample plan: TypeScript gets it in the place of its planner (`scripts/reference-plan.ts`), and Blood runs what follows the plan. Look at each new recording once: both programs also agree when a sample is refused.

## State

- Configurations, the evaluation cache, journals, run reports and `run.lock` are shared with the TypeScript Argus: both read what either writes, and either excludes the other while it holds the lock.
- Fingerprints are byte-identical: canonical JSON with keys in UTF-16 order, strings escaped and numbers spelled as JavaScript does, hashed with SHA-256. A changed digest orphans every cached answer.
- Documents keep JavaScript's member order (array-index keys first, a repeated key's last value at its first position), so a saved configuration matches the TypeScript editor's output byte for byte.
- Every state file goes through `services/state/files.blood`: written beside its target and renamed over it, directories 0700, files 0600. `write_compact` hands a document to its file in pieces of about one MiB; never build the text of a run report as one string.
- One parse of a configuration reads each bundled question at most once. Pass the `Bundled` of the operation on instead of making another; `Bundled.parses` counts the reads and the tests bound it.
- `run.lock` is overwritten in place, never moved, and only under `run.lock.reclaim`. Whoever changes `run_lock.blood` runs `record.sh <checkout> -k state:`, whose races mix Blood with TypeScript processes.
- `lock_cache` watches for signals before the lock file exists, and `unlock_cache` stops watching. A command that holds the lock needs nothing else: SIGINT, SIGTERM, SIGHUP and SIGQUIT then delete the lock if it still names this process, end the running requests, and end Argus by the same signal without a word.

## Syntax

This API is what the TypeScript and GDScript extractors are written against. It is frozen: a slice that needs more adds its own function in its own folder, or proposes the change as a task of its own.

`parse_syntax(language, path, move source)` gives a `SyntaxTree`, or fails `SyntaxNotUnderstood` with the place of the first error, as `read` in `TreeSitterParser.ts` does. A tree that it gives has no error and no missing node. It needs the service `NativeTrees`: `main` writes `needs { NativeTrees }`, a test writes `provide { std.sys.Host, NativeTrees.Live, TreeSitter }`. Nothing after it does: a tree is a plain value that owns its source and a table of its nodes, so an extractor is a pure function over it and may keep it as long as it likes.

| web-tree-sitter | Here |
|-----------------|------|
| `tree.rootNode` | `tree_root(t)` |
| `node.type`, `node.text` | `node_kind(t, n)`, `node_text(t, n)` |
| `node.id`, `a.id === b.id` | the `SyntaxNode` itself, `a == b`; it can be the key of a map |
| `node.parent`, `node.nextSibling`, `node.previousSibling`, `node.nextNamedSibling`, `node.previousNamedSibling` | `node_parent(t, n)`, `node_next_sibling(t, n)`, `node_previous_sibling(t, n)`, `node_next_named_sibling(t, n)`, `node_previous_named_sibling(t, n)`, each an `Option` |
| `node.children`, `node.namedChildren` | `child_nodes(t, n)`, `named_child_nodes(t, n)` |
| `node.childForFieldName("name")` | `child_by_field(t, n, "name")`, an `Option` |
| `node.startIndex`, `node.endIndex` | `node_utf16_start(t, n)`, `node_utf16_end(t, n)`; `node_start(t, n)`, `node_end(t, n)` are bytes |
| `node.startPosition.row`, `node.endPosition.row` | `node_start_row(t, n)`, `node_end_row(t, n)` |
| `nodePosition(node)`, `textPosition(..)`, `syntaxNotUnderstood(..)` | `node_position(t, n)`, `text_position(..)`, `syntax_not_understood(..)` |
| `nodeGroups(root, groups)`, `group.entries`, `group.within(node)` | `find_groups(mut t, groups)`, `grouped_nodes(g, name)`, `grouped_within(g, t, name, n)` |
| `siblingIndex()` | not needed: a sibling costs one look into the table |

- These are free `priv fn`s of the one namespace, as everywhere in this repository: a private method cannot be called from another file, and `blood lint` refuses a public function that only tests reach.
- Ask for a field with `child_by_field`, never by comparing `node_field(t, child)`. The two differ as they do in tree-sitter: in `typeof a.b.c` the field `property` of `a.b.c` is `b`, and the fingerprints of the TypeScript Argus rest on that answer.
- `node_kind`, `node_text` and `node_field` lend a `view str` of the tree. Compare and slice it as it is, and write `.to_owned()` where a value or a function keeps it; the compiler says `view_escapes` where that is missing.
- Bytes are for slicing `t.source` and for ordering. TypeScript counted UTF-16 code units, and its numbers are part of unit ids (`import:<startIndex>`, `export:<startIndex>`), of messages and of limits in characters: write `node_utf16_start`, `node_position`, `utf16_len`, `utf16_prefix` and `utf16_suffix` there. The last two never split a character; where JavaScript's `slice` cuts a surrogate pair, `expression-label.ts` drops the half that is left, which gives the same text. Test such code with a source that is not ASCII.
- Search a file once with `find_groups(mut t, [("calls", ["call_expression"]), ..])` and ask the result about each declaration with `grouped_within`. `t.searches` counts the searches; the scaling tests of an extractor assert that it does not grow with the declarations. A node means nothing in another tree.
- A source can nest a hundred thousand levels deep. Walk with a loop and a list of nodes, or over `find_groups`: a recursive function overflows the stack.
- The sources in `native/` are third-party code: never edit them; `native/README.md` says how to change a patch or a version. `syntax.c` is ours and treats its input as hostile: it refuses a handle that is no tree, a table that is too small and a source over 2 GiB. `NativeTree` in `native.blood` is linear, so the compiler refuses code that forgets to close a tree or uses one afterwards.
- `native/include/wctype.h` is ours too: it answers `iswspace` and its like as the WebAssembly builds do, where the libc of macOS and glibc know only ASCII. `sh argus/scripts/character-classes.sh <checkout>` compares it for every code point; run it after a change to `include_dirs`, the header or a version in `native/`.
- Whoever changes `native/`, `native.blood` or `tree.blood` compares real files too: `ARGUS_SYNTAX_CORPUS=<list> sh argus/scripts/record.sh <checkout> -k syntax:`, where each line of the list is a language (`TypeScript`, `TSX`, `GDScript` or `Godot resource`), a tab and an absolute path. Every node of every file, each of its fields included, must be the one that web-tree-sitter gives.

## TypeScript

- `parse_typescript(path, move source)` gives the `SourceFile` with its targets and the `TsModule` with its symbols, or fails `SyntaxNotUnderstood`; `is_typescript_path(path)` says which files it takes. Both values are plain and hold no tree. `symbols.blood` describes the module: scopes, bindings, units, expressions and uses are lists that refer to each other by place.
- `typescript_project(modules, places, files)` is the index over the files of a project: `modules` is a list of `TsModule`s, `places` says which of them the project holds, in the order of its `SourceFiles`. Hand the same `modules` and `files` to every call. The working tree and the base of a change can share one list, so parse a file that is the same in both once.
- On that index, `typescript_selection(mut p, modules, target, options)` gives the source of a target with what it rests on, `typescript_usages(mut p, modules, files, target)` the places of the methods that call it, and `typescript_declarations(p, modules, path)` what a file declares outside its functions. Literal usages come from `literal_index(files.files, { file => file.adapter_id == TYPESCRIPT_ID })`. A path that is no file of the project gives none.
- Keep one index for a whole run: it follows each use and measures each text once, however many targets are selected (`p.followed`, `p.measured` and `p.probed` count that, and the tests hold them).
- A name is followed by `ts_follow`, step by step with a list of what waits. Never make it recursive: chains of aliases, types and modules can be as long as a source makes them.
- A test runner is known through `test_call_role`, a fixed set for bun:test, vitest and jest, so nothing is handed to the extraction.
- `fixtures/typescript-projects.txt` holds the samples: a line `=== <title>` for each project and `--- <path>` for each file. `scripts/reference-typescript.ts` parses them with TypeScript, `shown_tests.blood` writes the same text from Blood. Add a sample for every rule you change and record again.
- Whoever changes the extraction compares real files too: `ARGUS_TYPESCRIPT_CORPUS=<list> sh argus/scripts/record.sh <checkout> -k typescript:`, where each line of the list is an absolute path. `ARGUS_TYPESCRIPT_SHOW=<directory>` keeps what Blood gave for each file. Whoever changes the references compares a whole project with `ARGUS_TYPESCRIPT_PROJECT=<root>` beside it, a list of paths below that root and `-k ts-references:`; `ARGUS_TYPESCRIPT_TARGETS=<count>` says above how many targets each takes one set of options in turn. Never copy a file of another project into the samples.

## Formats

Each format has one function that reads a file into a `SourceFile` or fails `SyntaxNotUnderstood`. An index over the files of a project holds places in `SourceFiles`, never copies, and is built once.

| For | Call |
|-----|------|
| A file that no language claims, or a base file that does not parse | `plain_text_file(path, move source)`, which cannot fail |
| `*.po` | `parse_catalogue_file(path, move source)`: a target for each message that a catalogue translates |
| `*.tscn`, `*.tres` | `parse_resource_file(path, move source)`: the `SourceFile` with one target, and its sections; `parse_resource` reads the sections of `project.godot` |
| Every resource of a project | `resource_index(files, move sections, included)`, where `sections` holds the sections by path and `included` says which files the configuration includes; only these show how a literal is used |
| References of a resource | `select_resource(index, files, target, options)` |
| Uses of a literal in resources | `resource_usages(index, literal)`, then `resource_usage(index, files, place.file, literal, declarations)` for each one that is shown; `declarations` gives what the script at a path declares |

- `gettext/` follows gettext-parser 10.0.4 with and without `validation`, its messages and line numbers included. A text that is already decoded has no character set, so the one that a header names plays no part, as in the TypeScript Argus.
- The spans of a section point into `file.source`; take their text with `span_text`.
- Strings are decoded through `UnitText` in `code_units.blood`: two escapes can spell one character.

## GDScript

A script is followed without running it: what a method calls, what its class inherits, and what the scenes and autoloads of the project attach. Build the indexes once for a project, in this order, and pass them on.

| For | Call |
|-----|------|
| `*.gd` | `parse_script_file(path, move source)`: the `SourceFile` with a target for each class, method and test and one for the file, and the symbols of its classes |
| What a Godot project says about its scripts | `godot_runtime(files, resources, settings)`, where `resources` is the `resource_index` and `settings` what `godot_settings` read from `project.godot`, `""` without one; `GODOT_CONFIGURATION` names the files that a project must supply for it |
| Every script of a project | `script_index(files, move symbols, move runtime)`, where `symbols` holds the symbols by path. It keeps what selections share, so it is `mut` from then on |
| A target with what it leads to | `select_script(mut index, files, target, options)`, `.None` for a target that is no script's |
| The callers of a method | `script_usages(mut index, files, target)`; the first call follows every method once |
| What a script declares, for the resources that hold its data | `script_declarations(index, files, path)` |
| Uses of a literal in scripts | `literal_index(files.files[0..], wanted)`, `literal_usages(index, literal)` and `method_evidence(target)`; `wanted` accepts the included files of `SCRIPT_ADAPTER_ID` |
| The scenes of a script, for any target | `add_godot_evidence(runtime, files, resources, target.path, mut evidence)`; the runtime is `index.runtime` |
| A target of the group `translations` | `translation_index(files, included)`; `translation_usages(index, files, usages)` puts the uses that every language found for the message into the order of the project; `add_translation_evidence(index, files, target, usages, mut evidence, shown)`, where `shown` gives the `LiteralEvidence` of one use |

- `godot_settings` never fails: a `project.godot` that does not parse leaves its failure in `failure`. TypeScript reads that file only when a script is asked for its context, so `check_language` raises the failure then, and scenes, resources and modules are reviewed all the same.
- The expressions of a file are one list in which equal ones share a number. A lookup that comes back to an expression it is still following ends there, and it compares numbers.
- A selection is made of steps (`ScriptStep`). `follow_script_site` records them with the checks of depth that led to them, and a later selection replays them while the same files are within reach. Whoever adds an effect adds it to `ScriptStep` and applies it in `apply_script_effect`; one that is applied anywhere else is lost in the next selection.
- `SCRIPT_NESTING_LIMIT` bounds the recursion of the resolver. Every other walk is a loop.
- `memo.resolved` and `measured` count work. The scaling tests pin them; never pin a time.

## Blood sources

There is no TypeScript to compare with, so the tests say what is expected.

| For | Call |
|-----|------|
| `*.blood` | `parse_blood_file(path, move source)`: the `SourceFile` with its targets, and the `BloodSymbols` |
| Every Blood file of a project | `blood_index(files, move symbols)`, where `symbols` holds the symbols by path. It keeps what selections share, so it is `mut` from then on |
| A target with what it rests on | `select_blood(mut index, files, target, options)`, `.None` for a target that is no Blood file's |
| The callers of a declaration | `blood_usages(mut index, target)`: functions, then tests; the first call follows every declaration once |

- `BloodSymbols` is compact because a project keeps it for every file: an expression is a tag with two numbers, a name is a place in `names`, and each expression comes after those it is made of. So one pass from the first to the last gives each its meaning, without recursion, however long a chain is.
- `expressions[0]` stands for every name that a pattern binds. `starts` and the `start` of the bindings never go back; the searches in them rest on that.
- A name is looked up when a declaration is followed for the first time (`followed_blood_unit`), never while a file is read: any file may declare it.
- `blood_questions.blood` names rules of `blood check` and `blood lint`. When the toolchain moves, look whether they still say what the questions claim. `fixtures/blood` is a package of its own with a good and a bad example for each question; both have to pass `blood check` and `blood lint` there, or the question asks for something that a program decides.
- Nothing is guessed. A name that stays unknown is noted when the project does not declare it, and silent when it belongs to the standard library.
- The scaling tests pin the searches of a tree, the declarations that were followed and the texts that were measured.

## Project files and git

A review reads the project once, and everything later works on what was read. The order of the calls is the order of `ProjectScanner.scan` and `collectChanges`:

1. `selection_of(config)` parses the globs of the configuration once; pass the `Selection` on. Every pattern goes through `glob_matches`, also those of a question and of `--only`. Nothing describes what `Bun.Glob` does at the edges, so after a change compare with it: `ARGUS_GLOB_ROUNDS=100 sh argus/scripts/record.sh <checkout> -k "project: while recording" --show-output` takes under a minute and says how many pairs differ.
2. With `--base`, `capture_git_snapshot(root, base)` comes before any file is read.
3. `read_sources(root, selection, snapshot, needs_file)` gives the files in the order of the walk. `needs_file` is where a framework asks for a file that the configuration does not include, which is `project.godot`: `AnalysisServices.needsFile`. Such a file is configuration and no source: only what `any_glob_matches(selection.wanted, path)` is parsed, and only what `is_reviewed` gives targets.
4. `read_baseline_sources(root, selection, snapshot, needs_file)` gives the same files of the base commit. One that does not parse is supplied as plain text, with a note that starts with `baseline_label(commit)`.
5. `changed_files(snapshot, selection, baseline, files, skipped)` compares the two, where `skipped` holds the paths whose syntax was not understood, and `changed_sources(commit, changes)` adds the diffs. Each result is the `source` and `end_line` of the target `changes:<path>`.

`scan_project(loaded, base)` in `scan.blood` makes these calls and gives the `ProjectVersions` that everything after it works on; nothing else reads the files of a review.

- The order of the walk decides the order of targets and reports and, through the context files, fingerprints. It is that of `localeCompare`, so sort names with `sorted_places`, and use `utf16_cmp` only where TypeScript calls `sort()` without a comparison.
- Open a file of the project only through `read_project_file` or `hash_project_text`. They refuse a path outside the project and a symbolic link, also one that takes the place of the file after the check, and a pipe cannot hold them up.
- Only `UnreadableDirectory` and `UnreadableFile` mean missing permission, and their hint offers `exclude`. Never skip a file for another failure: a review that leaves a file out without saying so is worse than none.
- Run git through `git_text` or `git_command`, which keep git from taking optional locks and from asking for a password. Give `git_text` the failure that tells the user what was wanted. Ask for `-z` output and split it with `nul_fields`; names can hold spaces, tabs and line ends.
- Many objects go through one `git cat-file --batch` (`read_blobs`). `run_with_input` reads the output while it writes the input; writing first and reading later stops for good once both pipes are full.
- A diff compares two private copies in a temporary directory of mode 0700, so neither the attributes nor the settings of the project change it. The copies are removed on every path.
- `find_verification` gives a saved verdict only while every file it names as evidence still has the same hash. `capture_files` gives the hashes that a review snapshot stores.

## Projects and contexts

`scan_project(loaded, base)` gives the project as it is and, with a base revision, as it was, with a target for each file that differs. `review_targets(v)` lists the places of the targets and `build_context(mut b, mut v, at, question, expanded)` makes what a model sees of one, for a `context_question(question, v.current)` that is made once for a run.

- The languages and formats are a closed set. A new one is a member of `SourceKind` in `registry.blood`, and the compiler then names every `match` that has to say something about it: what reads a file, how references are selected, who calls a method. Nothing registers itself. Beside the registry only `contexts/translations.blood` asks for a language by its name, because TypeScript searches every module for a literal and only the scripts that the configuration includes.
- Every index lives in `ProjectIndexes` for the whole run. Both versions share `ProjectVersions.modules`, and a base file with the text of the current one is taken from there, so it is parsed once; its references still lead to files of its own version.
- `build_context` adds evidence in the order of `ContextBuilder.build`: notes, translations, scenes, callers, then the files that the question names. The allowance is shared, so another order leaves out something else.
- Evidence says what it lacks: what was left out, was not found or could not be followed becomes a note in the context. Nothing claims to be complete. Text that belongs to one language or format is normalised there and never by the code that hashes.
- A context goes into the hash that finds a cached answer. Any difference from TypeScript, a note or the order of related files included, asks every question again: run `record.sh <checkout> -k contexts:` after a change.
- Go through the targets in their order. What a target rests on is kept until the next one comes (`ContextBuilder.selected` counts), and a context is a value of its own that nobody may change afterwards.
- `fixtures/context-projects.txt` holds the sample projects, in two versions each; `samples_tests.blood` describes the format. Add a sample for every rule you change. To compare whole projects of this machine as well, name them in a list, `ARGUS_CONTEXT_PROJECTS=<list> sh argus/scripts/record.sh <checkout> -k contexts:`, where each line is the path of a configuration, a base revision or nothing, the limit of a request and `n` for every n-th target, with tabs between them. Never commit anything of such a project.

## Reports and snapshots

`report_data(move plan, requests, iso_time(now))` makes the report of a plan. `argus report create` then calls `join_verdicts`, `save_snapshot` with the files that `capture_files` gave before the plan was made, and `save_verdict_template`; `run` only joins the verdicts. `argus report verify` calls `resolve_verdicts` and `import_verdicts`, `list` calls `read_snapshot_index`, and everything that shows a saved review calls `read_snapshot` and `attach_verdict_template`.

- A review id, a context id and a snapshot id are fingerprints, and a snapshot is refused when its content does not give its hash. Any change of a document in `report_json.blood` or `review_snapshots.blood` therefore loses every saved verdict and snapshot; `record.sh <checkout> -k snapshot:` has to agree first.
- A report owns its contexts, and its results name them by their place. Never copy a context to look at it, never make one value or one string of a whole report: `emit_report` and `report_hash` go through the contexts and the results one at a time.
- `PlanIds.hashed`, `SharedEvidence.hashed` and `RestoredReport.hashed` count fingerprints. The tests bound them: each context of a snapshot, question and piece of evidence once. The contexts of a plan bring their ids, so a new report hashes none.
- `handoff_batches` gives the parts of a handoff and `handoff_part_text` writes one. The length of a bundle is the sum of its members, so a new member of `handoff_bundle` has to be counted there too; the tests compare the sum with the written length, and `HandoffBatches.measured` bounds the work.
- `report_keys` knows the two orders of members that TypeScript has, for a report it made and for one it read.

## HTML viewer

`write_html_report` writes a page that shows a report in a browser with no file beside it. The React sources stay TypeScript in `viewer/`, the private workspace package `@r5n/argus-viewer`; their bundle is `src/domain/reports/viewer_assets.blood`, a generated Blood source, so building argus needs no Bun.

- After any change below `viewer/src`, to `viewer/bundle.ts` or to the version of a bundled package, bundle again with the Bun release that CI pins: `<path of bun 1.4.5>/bun argus/viewer/bundle.ts`. Another release gives other bytes, so the script refuses it. Never edit the generated file.
- `bun test argus/viewer` fails under every Bun release when the digest of the inputs or of the content does not fit, and with the pinned release it bundles again and compares the bytes, which CI does on macOS and Linux. Move `VIEWER_BUN_VERSION` in `viewer/viewer-source.ts` with `BUN_VERSION` in CI, and bundle again.
- A page is text from foreign projects inside HTML. Report text goes through `inline_json` only, the policy allows the one script with the nonce of the page and no request, and `tests/page.test.ts` reads recorded pages with an HTML parser. Keep all three.

## Model calls

`model_client(model, retries)` reads the environment once and fails before anything is asked. `open_calls(client)` starts a queue, `ask_model(mut calls, place, plan, batch)` puts a request into it, and `next_call_event(mut calls)` waits for the next thing that happens: a retry, an answer or a failure, each with the `place` that the caller gave. `end_calls` hangs up whatever still runs; the compiler refuses code that forgets it.

- One loop in one thread looks after all requests. Whoever handles an event is not interrupted by another request, so the schedule, the receipts and the cache need no lock. Never add a thread for a request.
- Each attempt is a `curl` process in a process group of its own, started through `/bin/sh` by `curl.blood`. Blood's own TLS is not used.
- The key and the body reach curl on standard input: the script puts the settings, the key among them, into a shell variable that is not exported, and pipes it to `curl --config -`. Never put a key into an argument, a variable, a file, a message or a debug text, and never pass on what curl prints as an error, which may repeat an address with a password. `curl_key_tests.blood` looks for a made-up key in all of these places.
- A child gets the variables it needs and no others: curl those of `CURL_VARIABLES`, git everything but `KEY_VARIABLES`. A new variable that holds a key goes into that list.
- Redirects are refused, so a key never goes to another host, and nothing turns the check of certificates off.
- Addresses and keys come from the environment and never from a configuration, which lies in the reviewed project and could send both the key and the sources elsewhere. A failure names the variable, never its value (`endpoint.blood`). An address of one's own joins the hashes of questions and requests; without one they keep their bytes, so saved answers stay valid.
- A new model is a `Provider` in `domain/config/models.blood` with its limits and a `ModelClient` in `domain/models/client.blood`. Its answer goes through `parse_model_response`, like every other. A chat model, whose text would have to be read as a probability, does not fit.
- A test of the loop runs under `ModelWire.Scripted` and `std.sys.Clock.Test`, so no time passes. A test of curl itself plays a server of this machine with `testing/loopback_tests.blood`. Neither ever names a real provider.

## Review plans

`review_planner(store, project, config, endpoint)` takes the scanned project and the answers of the cache, journals included. `plan_review(mut planner, endpoint, only)` gives the plan, and `refresh_plan(mut planner, mut plan)` serves as the `refresh` of `run_session`. `endpoint` is what `model_endpoint_identity(model)` gives, and `only` the globs of `--only`. That questions about changes need `--base` is a rule of the commands.

- A command that runs keeps its planner until the run ends, because an answer can ask for more context. The planner owns the project and its indexes for that time.
- `plan.contexts` holds each context with its id. The planner hashes it once to find its answers, and batches, receipts and reports take the id from there. Only `identified` and the planner make that pair.
- `plan_review` drops the contexts that a follow-up question replaced, because nobody knows their places yet. `refresh_plan` appends and moves nothing.
- A question gets one follow-up at most. One that would show nothing new, or be too large, keeps its answer and a note, and is not built again (`ReviewPlanner.built` counts).
- The notes and the text around a question are part of what TypeScript saves and hashes: after a change run `record.sh <checkout> -k planner:`. `testing/planner_tests.blood` compares plans, two rounds of answers and the next plan; `testing/planner_sessions_tests.blood` plays whole runs, one project for each step and one cache.
- To compare whole projects of this machine, name them in a list, `ARGUS_PLANNER_PROJECTS=<list> sh argus/scripts/record.sh <checkout> -k planner:`, where each line is the path of a configuration, a base revision, the limit of a request, a glob for `--only` and an endpoint, with tabs between them and nothing where one is not wanted. Never commit anything of such a project.

## Review runs

`review_runner(store, concurrency, keep_payloads)` checks `--concurrency`. A command locks the cache, builds the plan, packs its open questions with `request_batches(plan, config)`, opens one `ModelCalls` and hands all of it to `run_session`, which gives the batches that are left. `run_requests` is one phase of it. One `ModelCalls` serves the whole command, because it counts what the provider allows.

- `refresh` is `refresh_plan` of the planner: after each phase it gives the plan the answers from the cache and turns open answers into follow-up questions. It may append to `plan.contexts` and replace `plan.items`, but it never changes a context at an existing place, because the batches name contexts by their places.
- `batch_request_id` gives the id of a request when it is sent. It is the hash of the request with the revision of its context, equal in both versions, so either finds the other's receipts. A batch holds no id.
- An answer costs money. The order is: the receipt with the answer, the journal, the evaluations, the final receipt, and only then the next event. A process that dies in between leaves enough to go on from, and `recover_request` takes the answer from the receipt instead of asking again. Put nothing between an event and its receipt.
- After the first failure no batch is taken, the requests under way are still saved, and the run fails with that first failure.
- Signals are held (`EndSignals.hold`) from the start of a phase to its end and let in at one place, `next_call_event`: only when a look for answers *after* the signal was noticed has found none. Asking in the other order loses answers, because they and the signal can arrive between the look and the question.
- Hold signals around every stretch that must not be cut in two, and never for long: whoever holds them must let them in or release them, or Ctrl+C does nothing.
- `native/signals.c` runs inside a signal handler. Use only functions that POSIX allows there, never memory of Blood, and nothing that a child between `fork` and `exec` must not do.
- A test uses `EndSignals.Noted(files)`. `SignalNotes.send(after, pause)` stops Argus at any question about signals and lets answers and a signal arrive meanwhile. `signals:` sends real signals to `.build/signal-runner`.

## Recordings

Expected documents, messages, hints and files come from the TypeScript Argus, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor the TypeScript code.
- `sh argus/scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. `<checkout>` is a checkout of a commit that still has the TypeScript `packages/argus`, such as the tag `@r5n/argus@0.7.6`, with its dependencies installed. Read the diff of the fixtures before you commit it.
- `sh argus/scripts/character-classes.sh <checkout>` takes the same checkout, because web-tree-sitter comes from there.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH`, `TMPDIR` and two that keep git from settings and repositories outside that directory; `scripts/reference-network.ts` makes every `fetch` fail. Never add a query that calls a model. `model-proxies` alone starts a second Bun that may `fetch`, from addresses of this machine only.
- `scripts/reference-cli.ts` (with `reference-terminal.ts`, which reads a screen), `scripts/reference-config.ts`, `scripts/reference-state.ts`, `scripts/reference-syntax.ts`, `scripts/reference-typescript.ts`, `scripts/reference-formats.ts`, `scripts/reference-gdscript.ts`, `scripts/reference-godot.ts`, `scripts/reference-project.ts`, `scripts/reference-contexts.ts`, `scripts/reference-planner.ts`, `scripts/reference-models.ts`, `scripts/reference-runner.ts` and `scripts/reference-reports.ts` hold the queries by area; `scripts/reference-kit.ts` holds what they share.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `blood:` for the language Blood, `preset:` for the bundled questions, `cli:` for help, words, the menu and what the program refuses before a command runs, `command:` for what the commands do, `report-command:` for what `argus report` does with a saved review, `suggest:` for what the help suggests, `config:` for configuration, validation, models and presets, `state:` for JSON spelling, fingerprints, answers, state files, the cache, the lock and run reports, `syntax:` for trees, positions and syntax failures, `typescript:` for what a TypeScript file holds, `ts-references:` for what its names mean in a project, `literals:` for the methods that write a literal, `source:` for the files of a project by path, `text:`, `gettext:` and `resource:` for the formats, `gdscript:` for scripts and their selections, `godot:` for what a Godot project says about them, `translation:` for the evidence of translations, `project:` for globs, the walk and reading files, `git:` for snapshots, base files and changes, `scan:` for a project in its versions, `contexts:` for what a model sees of a target, `planner:` for review plans and their follow-up questions, `verification:` for verdicts and captured files, `models:` for the calls to decision models, `runner:` for batches, receipts, runs, sessions and progress, `signals:` for what ends Argus, `report:` for reports, candidates, shared evidence and the printed texts, `handoff:` for the parts that agents get, `viewer:` for the HTML page, `snapshot:` for saved reviews, templates and imports.
- A test that needs a repository runs git under `provide { Child.Fixed(git_test_vars(home)) }`: no settings of the machine, and a fixed author and time, so a commit has the same id in every run. `stand_in_git` puts a script in the place of git.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- To act between two steps of a protocol, or to make a write fail, wrap a std service in a test layer (`Meanwhile`, `Untouched`, `FullDisk`, `LateLink`) instead of adding a seam to the source.
- Pin every bug fix with a test that fails without it.

## Packaging

`npm/` holds the four npm packages, as [atlas](../atlas/AGENTS.md#packaging) has them: `npm/argus` (`@r5n/argus`, a POSIX `sh` launcher) and `npm/argus-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. `scripts/build-release.sh`, `scripts/launcher-test.sh` and `scripts/pack.sh` call the shared scripts in `tools/blood/` with the settings in `release.conf`. They are the members of the `argus` release unit in `.sisyphus/config.json`, and [atlas's release guide](../atlas/docs/release.md) covers what the Blood CLIs share: the packages, the binaries and the publication. Nobody publishes them by hand.

- The release binary has a budget of 7 MiB (7,340,032 bytes). The grammars alone take 3.3 MB. CI measured 6,021,584 bytes on Linux x64, 5,679,976 on Linux arm64 and 5,571,823 on macOS.
- `sh scripts/smoke-test.sh <program> [<argument>...]` plans, saves and exports the review of a small project with a file of every language and format. CI runs it with each release binary, on Linux x64 under `qemu-x86_64 -cpu qemu64`, so an instruction that an old CPU lacks shows up in the parsers and not only in `--version`.
- `notices` in `release.conf` names `THIRD_PARTY_NOTICES.md`, and every package ships it, because the licences of tree-sitter and of the grammars ask for their notice in each copy. Whoever compiles in other people's code adds its licence there.
- `bun scripts/answers-test.ts <release binary> [<older argus>]` lets an older Argus review a project against a stand-in for the model on the loopback address, and then runs the binary on the same state. The plan and the answers must be the same and no request may follow. Without a second program the published Argus that the catalog pins is the older one. Run it after a change to a context, a question, a default or a fingerprint: an answer that no longer counts is paid for twice.
- `sh scripts/upgrade-test.sh [<release binary> [<npm tarball of the TypeScript Argus>]]` packs the packages, serves them from a registry on the loopback address, and updates a global install of the TypeScript Argus to them with `bun add -g` and with `npm install -g`. Then it runs the program, without Bun on `PATH`, in a project that the TypeScript Argus set up. Without a tarball a stand-in that writes the recorded configuration takes the place of the TypeScript Argus, so the test needs no network.
- The version is in `package.blood`, `src/cli/version.blood` and every manifest under `npm/`. Sisyphus writes it on release; never change it by hand. When another file starts to record it, add the file to `versionFiles` in the same change: `tools/scripts/repository-units.test.ts` fails until you do.
- `CHANGELOG.md` is Argus's changelog for `@r5n/argus`; the entries up to 0.7.6 describe the TypeScript package. Every commit that touches a file in this directory releases the unit, with the bump that the commit's type gives.
- `packages/argus/schema.json` stays and refers to `schema.json` here, because a config may name that address.
- `bun argus` at the root runs the published Argus that the catalog in the root `package.json` pins, not these sources. Move the pin after a release; `tools/scripts/argus-config.test.ts` plans this repository's own questions with it.
