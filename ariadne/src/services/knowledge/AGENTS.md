# Knowledge, sleep and snapshots - Agent Guidelines

What ari remembers between tasks, and the commands `ari note`, `ari context` and `ari memory`. [The guide of Ariadne](../../../AGENTS.md) applies here too; what may never get into a commit stands there, below [Secrets, private data and local notes](../../../AGENTS.md#secrets-private-data-and-local-notes). The code lies in `domain/knowledge/`, `services/knowledge/`, `services/context/`, `services/sleep/`, `services/snapshots/`, `services/memory_import/` and `commands/memory/`.

## Knowledge and the context of a task

| TypeScript | Here |
|------------|------|
| `rankBm25(query, documents)`, `contentTerms(text)`, `similarity(left, right)` | `rank_bm25(query, documents)`, `content_terms(text)`, `similarity(left, right)` |
| `filterEntries(entries, filter, files)`, `needsFiles(filter)`, `tierOf(entry)` | `filter_entries(entries, filter, files)`, `needs_files(filter)`, `tier_of(id)` |
| `scopesOverlap(left, right, files)` | `area_meets(area, right)` with `let area = scope_area(left, files)` once for all entries |
| `globsMayOverlap(a, b)`, `scopeSpecificity(scope, taskScope)` | `globs_may_overlap(a, b)`, `scope_specificity(scope, scope_globs(task_scope))` |
| `entryDifferences(entries)`, `sameScope(left, right)` | `entry_differences(entries)`, `same_scope(left, right)` |
| `readDraft`, `noteDraft`, `entryFrom(draft, origin)`, `allocateId(draft, taken)`, `archived(entry, by)` | `read_draft`, `note_draft(config, draft)`, `entry_from(draft, id, origin)`, `allocate_id(draft, mut taken)`, `archived_entry(entry, by)` |
| `isProtected(entry)`, `isChangeable(entry)`, `protectedBytes`, `keptBytes`, `budgetFor`, `dateOf`, `splitGlobList` | `is_protected(entry.kind)`, `is_changeable(entry.id)`, and the same names in snake case |
| `createEntry(root, state, draft, origin, { budget, guard })` | `create_entry(root, state, draft, origin, guard, budget)` |
| `addGlobalNote(root, input)`, `addLocalNote(root, input)` | `add_global_note(root, draft)`, `add_local_note(root, draft)` |
| `listEntries`, `searchKnowledge`, `showKnowledge`, `archiveKnowledge` | the same names in snake case; the options are `ListOptions` and `ArchiveOptions` |
| `requireAnyEntry`, `requireEntry`, `requireChangeableEntry`, `requireChangeable`, `rewriteEntry`, `activeSuccessor`, `activeSources`, `repositoryFiles` | the same names in snake case |
| `supersedeEntry(root, id, input, { force })` | `supersede_entry(root, id, SupersedeInput { .. }, force)` gives `SupersedeResult`, with the warnings for the caller to print |
| `withSleepLock`, `writeLedger(state, at, body)`, `pruneLedger(state, keep)`, `changesKnowledge(entry)` | `with_sleep_lock(state) { => .. }`, `write_ledger(state, at, work)`, `prune_ledger(state, keep)`, `changes_knowledge(entry.work)` |
| `carryOutLogged(entry, () => work())` | `carry_out_logged(entry, try { work()? })?` |
| `plannedRetirements`, `plannedCreations`, `commitRetirements` | the same names in snake case |
| `buildContext(root, options)` | `build_context(root, ContextOptions { .. })` gives `ContextPack`, and `context_pack_json(pack)` the document |
| `failureParts(failure, { commandOutput })`, `detailLine`, `summaryLine` | `failure_parts(failure, command_output)`, `detail_line`, `summary_line`, for the prompt of a run too |

- **Never take `std.f64.ln` for a score.** It differs from the logarithm of JavaScript in the last bit for one number in ten, and two entries with the same score then change places. `natural_log` rounds every value correctly.
- A change of an entry runs inside `with_sleep_lock` and reads the entry again there; a new entry takes its id inside `with_knowledge_ids_lock`. A change of more than one file goes through `write_ledger` and `carry_out_logged` first, so that a change that stops half way says how to take it back.
- A caller builds the guard before it takes a lock, and writes through it inside.
- The bytes of a context are part of its contract: agents keep it by its `sha256`. Every length in `layout.blood` is one of bytes, and `footer_reserve` counts on the longest last line that can come out. Change neither without the sweeps of `context_tests.blood`, which ask for the context at one budget after another.
- Text that a person, an agent or a check wrote gets into the context only through `quoted`, `item_text`, `fenced_block`, `code_span` or `one_line`. The story `quoting` has a text for every line end and every start of a block of Markdown.
- The query `memory` does the same steps in a repository for each version and compares the answers, the commands of git and the files of the knowledge, the ledger, the local entries and the journal after each. `StandingClock` and `StandingDate` hold the time still.

## Sleep

| TypeScript | Here |
|------------|------|
| `sleep(root)`, `previewSleep(root)`, `sleepWhenPending(root)` | `run_sleep_pass(root)`, `preview_sleep_pass(root)`, `sleep_when_pending(root)`, which gives nothing when no pass was due |
| `readSleepFacts(root, { candidates })`, `sleepDue(facts)` | `read_sleep_facts(root, with_candidates)`, `sleep_due(facts)`, whose reasons are empty when no pass is due, and `sleep_due_json(facts)` |
| `applyProposal(root, file, { force })`, `previewProposal` | `apply_proposal(root, file, force)`, `preview_proposal(root, file, force)` |
| `undoSleep(root, id)`, `previewUndo(root, id)`, `restoreKnowledge(root, local, id)` | `undo_sleep(root, id)`, `preview_undo(root, id)`, `restore_knowledge(root, local, id)` |
| `readLedger(state)`, `undoneBy(entries)`, `isNoteSupersede(entry)` | `read_ledger(state)` gives `LedgerRecord`, either `.Work` or `.Undo`; `undone_by(records)`, `is_note_supersede(entry.work)` |
| `snapshotOf(bytes)`, `readFileSnapshot(value, path)`, `readSha256` | `snapshot_of(bytes)` gives `FileSnapshot`, which holds the bytes; `read_file_snapshot`, `read_sha256` |
| `candidatesOf`, `doneTasks`, `creditedUses`, `survivorFinder`, `rehearsalWindow` | `candidates_of`, `finished_tasks`, `credited_uses`, `has_survivor`, `measured_tasks(tasks, count)` |
| `contextIds(journal)` | `context_ids(journal)` |

- The documents of `ari memory --sleep --json` come from `views.blood`: `sleep_report_json`, `sleep_preview_json`, `applied_proposal_json`, `proposal_preview_json`, `undo_report_json` and `undo_preview_json`. A caller prints `warnings` on stderr as well.
- `apply_proposal` takes the lock of the ledger, then that of the ids, then that of the local entries, and gives the last two back before it writes to a task, whose lock another ari may hold for long. Keep this order in everything that takes two of them.
- What a proposal says is checked again under these locks, and what it does stands in the ledger before the first file changes. An undo is written down once it is done, since a second undo carries on where the first one stopped.
- A pass, a proposal and an undo read everything before they write anything, and a file that cannot be read stops them. An undo gives back the bytes that the ledger kept, never an entry that ari wrote anew.
- The query `sleep` works like the query `memory` and knows its steps too. It also compares the tasks and the locks, and puts the git commands of a step in order, because TypeScript runs some of them at once. `carry_out_steps` prepares a project for a test with the same steps.

## Snapshots and the import of a memory

| TypeScript | Here |
|------------|------|
| `saveSnapshot(root, { task, reason, trigger })` | `save_snapshot(root, SnapshotOptions { task, reason, trigger })`; `saved` is false when the newest snapshot of the task holds the same plan |
| `snapshotAutomatically(root, task, trigger)` | `snapshot_automatically(root, task, trigger)`, which gives an id, a warning or neither, and fails only when a signal ends ari |
| `restoreSnapshot(root, id, { dryRun })` | `restore_snapshot(root, id, dry_run)`; `restore_notice(report)` is the line for a person |
| `listSnapshots(root, { task })`, `showSnapshot(root, id)` | `list_snapshots(root, task)`, `show_snapshot(root, id)` |
| `readSnapshots(state)`, `readSnapshot(state, id)`, `parseSnapshotEntry` | `read_snapshots(state)` gives `SnapshotHistory { entries, unreadable }`; `read_snapshot(state, id)`, `parse_snapshot_entry` |
| `importContext(root, environment, cwd)` | `import_context(root, cwd)`; the environment is the one of the process |
| `importCandidates(context, from)`, `applyImport`, `previewImport` | `import_candidates(context, from)`, `apply_import(context, file, from)`, `preview_import(context, file, from)` |
| `undoImport(context, id)`, `previewImportUndo` | `undo_import(context, id)`, `preview_import_undo(context, id)` |
| `pendingImport(root, environment)`, `importHint(input, off)` | `pending_import(root, cwd, capped)`, `import_hint(context, capped, off)`; with `capped` both fail with the tag `ImportReadCap` instead of reading more than a hint is worth |
| `importHintLines(pending)` | `import_hint_lines(pending)` |
| `readImportLedger(local)`, `liveImports(entries)`, `undoneImports(entries)` | `read_import_ledger(local)`, `live_imports(records)`, `undone_imports(records)` |
| `locateClaudeMemory(input)`, `scanMemoryDirectory(directory)` | `locate_claude_memory(context, from)`, `scan_memory_directory(directory)` |
| `autoMemoryDecisionAt`, `installDecides`, `checkAutoMemory` | `auto_memory_decision_at(root, checkout)`, `install_decides(decision)`, `check_auto_memory(root)` |

- The documents of the commands come from `saved_snapshot_json`, `restore_report_json`, `snapshot_listing_json`, `snapshot_view_json`, `import_candidates_json`, `applied_import_json` and `undone_import_json`. A caller prints `warnings` on stderr as well.
- A hint that fails is no hint of nothing: a caller that must go on shows no hint, or says why there is none, but never says that all files were decided about.
- `apply_import` takes the lock of the imports, then that of the ids, then that of the local entries; an undo takes that of the sleep ledger behind the first. What a proposal says is checked before ari waits and again under the locks, with the files read anew.
- What an import creates stands in its ledger before the first file is written, so an import that stops half way fails with the tag `ImportInterrupted` and can be undone. A restore writes its entry of the history afterwards, like TypeScript.
- Everything that Claude Code keeps lies in the home of a person. The steps of the query `import` go through `import_act`, which calls `require_own_home` before each of them, and the script does the same with `requireOwnHome`. Call neither `locate_claude_memory` nor `auto_memory_decision_at` in a test without it.
- The query `snapshots` works like the query `sleep` and knows its steps too, and the query `import` knows those of both. In the steps of `import`, `<home>` and `<project>` stand for the home and for the name that Claude Code gives the project.

## The commands note, context and memory

| TypeScript | Here |
|------------|------|
| `note`, `context`, `memory`: name, options, operands, examples | `note_command()`, `context_command()`, `memory_command()`, each a `clikit.CommandDoc` |
| `run` of `note.ts` | `run_note(NoteFlags { file, force, global, kind, local, scope, stdin, supersedes }, words)` |
| `run` of `context.ts` | `run_context(id, budget)`; the budget is the number as it was parsed |
| `run` of `memory.ts` | `run_memory(MemoryFlags { .. }, operands, json)` |
| `memoryRequest(flags, operands, { json })` | `memory_request(flags, operands, json)` gives a `MemoryRequest`, or the usage error of a combination that ari does not take |
| `browseMemory(root)` | `browse_memory(root)` |
| `renderEntries`, `renderSearch`, `renderEntry`, `renderArchived`, `renderUnarchived` | the same names in snake case |
| `renderReport`, `renderDue`, `renderApplied`, `renderUndone` | `render_sleep` and `render_sleep_preview`, `render_due` and `render_not_due`, `render_proposal` and `render_proposal_preview`, `render_sleep_undo(report, dry_run)` |
| `renderCandidates`, `renderImportApplied`, `renderImportUndone` | `render_import_candidates`, `render_import`, `render_import_undo` |
| `renderSave`, `renderListing`, `renderView`, `renderRestore` | `render_saved_snapshot`, `render_snapshots`, `render_snapshot`, `render_restore` |
| `renderNotesListing`, `renderTaskNotes` | `render_notes_listing(listing)`, `render_task_notes(notes)`, over what `task_notes_listing` and `task_notes` of `services/workflow/` give |

- Each `run_` function gives a `clikit.Outcome`. In JSON mode the program writes `doc`, otherwise `text` with a line break behind it, or as it is when `raw` is set. Failures are for `clikit.report_fault`.
- `run_memory` needs `clikit.Console`: `answered` provides `JsonConsole` when stdout is kept for a document. On a terminal the list writes itself, because the pointer to the browser comes on stderr behind it.
- `memory_request` decides before anything is read. A new mode or option belongs into `MEMORY_MODES`, into `memory_command()` and into the query `memory-requests`, whose live run asks every set of options.
- **Only people run `ari memory --restore`.** It refuses inside of an `ari run`, as do `--superseded-by` and `ari note --supersedes`. A test runs it only in a fixture with a home of its own. The browser neither offers nor names it.
- The browser archives a constraint or a decision only after a yes, and the pointer starts on No. Escape goes back by one question. `guarded` shows why something failed and goes on; a signal and a fault of ari itself end the browser. One `BrowseSession` goes through all lists, because the filter that a person sets in one of them, or that the view of a task sets, holds in the others.
- The query `memory-commands` works like the query `import` and knows its steps too. Its step `ari` runs a command line, for example `["ari",{},"memory","--all","--json"]`: `in` names another working tree, `env` sets variables and `tty` puts a terminal on the standard streams. Its step `browse` gives a list of answers to the browser: a number that every question can take, the start of a label, a text, `null` for Escape, or an object that removes the file `gone` first. `as_commands` turns steps of the services into command lines, so every story of the services runs through the commands as well.
- `ScriptedSeat` is a person at a terminal: it reads each question from what `clikit` draws and types the keys of the answer. One test opens the browser at a real terminal, through the act `browse` of the helper program.
