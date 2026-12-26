# Argus (Blood) - Agent Guidelines

Argus written in Blood: one package, namespace `argus`, built to one native executable. It replaces [`packages/argus`](../packages/argus/AGENTS.md) once it ships; until then the TypeScript package stays the released Argus and is not changed for the port. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Argus. Every deliberate difference from the TypeScript Argus is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh argus/scripts/test.sh` |
| Run one area | `sh argus/scripts/test.sh -k state:` |
| Record what TypeScript gives | `sh argus/scripts/record.sh "$PWD"` |

- The workspace pins the toolchain in `workspace.blood`. `package.blood` depends on `clikit` by path, with `allow_ffi`, and compiles the C sources of `native/` into every program of the package, so a build needs clang.
- `scripts/test.sh` builds `.build/argus` and `.build/lock-racer`, and runs the tests with `ARGUS_BIN` naming the first, so always run tests through the script. Set `BLOOD` to use another compiler path.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`. The names in brackets are the TypeScript files that a file follows.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the version and the command line |
| `domain/json/` | JSON as JavaScript has it: number and string spelling, member order, key comparison, compact and pretty text, building and reading members, the size of a text as JSON (`analysis/json-bytes.ts`) |
| `domain/config/` | the configuration (`config/types.ts`), questions, validation in the TypeScript order (`config/validation.ts`), review models (`providers/models.ts`), presets and the bundled questions with their upgrades and review queues (`presets/`); `preset_texts.blood` is generated from `packages/argus/src/presets/*.json` |
| `domain/review/` | answers and evaluations (`schemas.ts`, `domain/evaluation.ts`), fingerprints (`storage/fingerprints.ts`), the types of a review plan (`domain/review-plan.ts`) |
| `domain/source/` | targets and parsed files (`domain/source-target.ts`), the files of a project by path, the evidence that languages and frameworks give (`analysis/contracts.ts`, `contexts/SupportingContext.ts`) |
| `domain/syntax/` | the syntax engine: trees and their navigation, groups of nodes, positions and syntax failures (`syntax/`) |
| `domain/formats/` | files that are no programs (`formats/`): plain text, `gettext/` catalogues, `godot_resource/` for scenes, resources and `project.godot` |
| `domain/languages/` | the languages that Argus reads: `gdscript/` (`languages/gdscript/`), and in `literals.blood` where methods write a literal (`analysis/literal-index.ts`) |
| `domain/frameworks/godot/` | what a Godot project says about its scripts: autoloads, scripts on scenes and nodes, scene wiring (`frameworks/godot/`) |
| `domain/reviews/translations/` | the evidence for a translation (`reviews/translations/`) |
| `domain/files/` | glob patterns, what a configuration selects, the order of names, a file with its mode (`project-files.ts`) |
| `domain/verification/` | verdicts, submissions and the verdict template (`verification/schema.ts`, `submission.ts`, `template.ts`) |
| `domain/text.blood`, `domain/code_units.blood`, `domain/iso_time.blood`, `domain/invalid.blood` | JavaScript white space, text put together from UTF-16 code units, ISO times, the failure of a value that breaks a rule |
| `services/config/` | finding and loading the configuration (`config/loader.ts`), the editor (`ConfigEditor.ts`) |
| `services/state/` | atomic state files, the evaluation cache, its journals, `run.lock` (all `EvaluationStore.ts`), run reports (`RunReports.ts`) |
| `services/project/` | the walk of a project, reading and hashing one file (`project-files.ts`), the selected sources (`ProjectScanner.ts`) |
| `services/git/` | git commands, the snapshot and the base commit's files (`git-snapshot.ts`), diffs (`change-diff.ts`), the change set (`ChangeContextBuilder.ts`) |
| `services/verification/` | the hashes a review snapshot keeps (`ReviewSnapshotStore.ts`), saved verdicts (`VerificationStore.ts`) |
| `services/fault.blood` | failures as `clikit.Fault` |
| `platform/` | `child.blood`, the processes Argus starts; `file_mode.blood`, permission bits of an open file |
| `testing/` | shared test helpers, the recordings, and the program of the lock races |
| `native/` (beside `src/`) | tree-sitter's C runtime, the generated grammars and `syntax.c`, the calls between them and Blood; see [native/README.md](native/README.md) |
| `docs/changes-from-ts.md` | every difference from the TypeScript Argus |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

`testing/lock_racer.blood` is the only file with a namespace of its own, `argus.lock_racer`: Blood builds a second program only from a `pub fn main` in another namespace. It calls `argus.race_lock` and nothing else, and no package ships it.

## State

- Configurations, the evaluation cache, journals, run reports and `run.lock` are shared with the TypeScript Argus: both read what either writes, and either excludes the other while it holds the lock.
- Fingerprints are byte-identical: canonical JSON with keys in UTF-16 order, strings escaped and numbers spelled as JavaScript does, hashed with SHA-256. A changed digest orphans every cached answer.
- Documents keep JavaScript's member order (array-index keys first, a repeated key's last value at its first position), so a saved configuration matches the TypeScript editor's output byte for byte.
- Every state file goes through `services/state/files.blood`: written beside its target and renamed over it, directories 0700, files 0600. `write_compact` hands a document to its file in pieces of about one MiB; never build the text of a run report as one string.
- One parse of a configuration reads each bundled question at most once. Pass the `Bundled` of the operation on instead of making another; `Bundled.parses` counts the reads and the tests bound it.
- `run.lock` is overwritten in place, never moved, and only under `run.lock.reclaim`. Whoever changes `run_lock.blood` runs `record.sh "$PWD" -k state:`, whose races mix Blood with TypeScript processes.
- For the model-runner slice: the TypeScript Argus releases `run.lock` on SIGINT and SIGTERM, and the Blood one must too before a command holds the lock (`run` and `report verify` do). `EvaluationStore.lock` registers both handlers before the lock file exists, and removes them when the lock is released or refused. A signal deletes the lock, only if it still names this process's owner, and then the process sends itself the same signal: it ends by that signal (143 for SIGTERM in a shell) and prints nothing of its own. Nothing handles SIGHUP, so that and SIGKILL leave the lock, which the next run replaces as stale. Three tests in `packages/argus/tests/services/cache-lock.test.ts` pin this: "signal handlers are registered before the lock exists", "a held lock refuses a second holder in the same process and the refusal leaves no signal handlers behind" and "a terminating signal releases the cache lock".
- Model calls go through `curl` subprocesses with the key on stdin, never on the command line, and never through Blood's own TLS.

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
- Whoever changes `native/`, `native.blood` or `tree.blood` compares real files too: `ARGUS_SYNTAX_CORPUS=<list> sh argus/scripts/record.sh "$PWD" -k syntax:`, where each line of the list is a language (`TypeScript`, `TSX`, `GDScript` or `Godot resource`), a tab and an absolute path. Every node of every file, each of its fields included, must be the one that web-tree-sitter gives.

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
| What a Godot project says about its scripts | `godot_runtime(files, resources, configuration)`, where `resources` is the `resource_index` and `configuration` the text of `project.godot`, `""` without one; `GODOT_CONFIGURATION` names the files that a project must supply for it |
| Every script of a project | `script_index(files, move symbols, move runtime)`, where `symbols` holds the symbols by path. It keeps what selections share, so it is `mut` from then on |
| A target with what it leads to | `select_script(mut index, files, target, options)`, `.None` for a target that is no script's |
| The callers of a method | `script_usages(mut index, files, target)`; the first call follows every method once |
| What a script declares, for the resources that hold its data | `script_declarations(index, files, path)` |
| Uses of a literal in scripts | `literal_index(files.files[0..], wanted)`, `literal_usages(index, literal)` and `method_evidence(target)`; `wanted` accepts the included files of `SCRIPT_ADAPTER_ID` |
| The scenes of a script, for any target | `add_godot_evidence(runtime, files, resources, target.path, mut evidence)`; the runtime is `index.runtime` |
| A target of the group `translations` | `translation_index(files, included)`; `translation_usages(index, files, usages)` puts the uses that every language found for the message into the order of the project; `add_translation_evidence(index, files, target, usages, mut evidence, shown)`, where `shown` gives the `LiteralEvidence` of one use |

- `godot_runtime` fails `SyntaxNotUnderstood` when `project.godot` does not parse. TypeScript reads that file only when a script is asked for its context, so build the runtime then and not for every project.
- The expressions of a file are one list in which equal ones share a number. A lookup that comes back to an expression it is still following ends there, and it compares numbers.
- A selection is made of steps (`ScriptStep`). `follow_script_site` records them with the checks of depth that led to them, and a later selection replays them while the same files are within reach. Whoever adds an effect adds it to `ScriptStep` and applies it in `apply_script_effect`; one that is applied anywhere else is lost in the next selection.
- `SCRIPT_NESTING_LIMIT` bounds the recursion of the resolver. Every other walk is a loop.
- `memo.resolved` and `measured` count work. The scaling tests pin them; never pin a time.

## Project files and git

A review reads the project once, and everything later works on what was read. The order of the calls is the order of `ProjectScanner.scan` and `collectChanges`:

1. `selection_of(config)` parses the globs of the configuration once; pass the `Selection` on.
2. With `--base`, `capture_git_snapshot(root, base)` comes before any file is read.
3. `read_sources(root, selection, snapshot, needs_file)` gives the files in the order of the walk. `needs_file` is where a language asks for a file that the configuration does not include: `AnalysisServices.needsFile`, which is `tsconfig.json` and its like. Such a file is configuration and no source: only what `any_glob_matches(selection.wanted, path)` is parsed, and only what `is_reviewed` gives targets.
4. `read_baseline_sources(root, selection, snapshot, needs_file)` gives the same files of the base commit. One that does not parse is supplied as plain text, with a note that starts with `baseline_label(commit)`.
5. `changed_files(snapshot, selection, baseline, files, skipped)` compares the two, where `skipped` holds the paths whose syntax was not understood, and `changed_sources(commit, changes)` adds the diffs. Each result is the `source` and `end_line` of the target `changes:<path>`; its other fields are constants in `collectChanges`. Without a snapshot the command fails `Cannot collect changes: scan the project with a Git base revision`.

- The order of the walk decides the order of targets and reports and, through the context files, fingerprints. It is that of `localeCompare`, so sort names with `sorted_places`, and use `utf16_cmp` only where TypeScript calls `sort()` without a comparison.
- Open a file of the project only through `read_project_file` or `hash_project_text`. They refuse a path outside the project and a symbolic link, also one that takes the place of the file after the check, and a pipe cannot hold them up.
- Only `UnreadableDirectory` and `UnreadableFile` mean missing permission, and their hint offers `exclude`. Never skip a file for another failure: a review that leaves a file out without saying so is worse than none.
- Run git through `git_text` or `git_command`, which keep git from taking optional locks and from asking for a password. Give `git_text` the failure that tells the user what was wanted. Ask for `-z` output and split it with `nul_fields`; names can hold spaces, tabs and line ends.
- Many objects go through one `git cat-file --batch` (`read_blobs`). `run_with_input` reads the output while it writes the input; writing first and reading later stops for good once both pipes are full.
- A diff compares two private copies in a temporary directory of mode 0700, so neither the attributes nor the settings of the project change it. The copies are removed on every path.
- `find_verification` gives a saved verdict only while every file it names as evidence still has the same hash. `capture_files` gives the hashes that a review snapshot stores. For the report slices remain: writing snapshots and their index, importing and saving verdicts, listing the open templates, and joining verdicts to a report.

## Recordings

Expected documents, messages, hints and files come from the TypeScript Argus, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor `packages/argus`.
- `scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. Read the diff of the fixtures before you commit it.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH`, `TMPDIR` and two that keep git from settings and repositories outside that directory; `scripts/reference-network.ts` makes every `fetch` fail. Never add a query that calls a model.
- `scripts/reference-config.ts`, `scripts/reference-state.ts`, `scripts/reference-syntax.ts`, `scripts/reference-project.ts`, `scripts/reference-formats.ts`, `scripts/reference-gdscript.ts` and `scripts/reference-godot.ts` hold the queries by area; `scripts/reference-kit.ts` holds what they share.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `config:` for configuration, validation, models and presets, `state:` for JSON spelling, fingerprints, answers, state files, the cache, the lock and run reports, `syntax:` for trees, positions and syntax failures, `project:` for globs, the walk and reading files, `git:` for snapshots, base files and changes, `verification:` for verdicts and captured files, `source:` for the files of a project by path, `text:`, `gettext:` and `resource:` for the formats, `gdscript:` for scripts and their selections, `godot:` for what a Godot project says about them, `translation:` for the evidence of translations.
- A test that needs a repository runs git under `provide { Child.Fixed(git_test_vars(home)) }`: no settings of the machine, and a fixed author and time, so a commit has the same id in every run. `stand_in_git` puts a script in the place of git.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- To act between two steps of a protocol, or to make a write fail, wrap a std service in a test layer (`Meanwhile`, `Untouched`, `FullDisk`, `LateLink`) instead of adding a seam to the source.
- Pin every bug fix with a test that fails without it.
