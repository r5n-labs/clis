# Knowledge, sleep and snapshots - Agent Guidelines

What ari remembers between tasks, and the commands `ari note`, `ari context` and `ari memory`. [The guide of Ariadne](../../../AGENTS.md) applies here too; what may never get into a commit stands there, below [Secrets, private data and local notes](../../../AGENTS.md#secrets-private-data-and-local-notes). The code lies in `domain/knowledge/`, `services/knowledge/`, `services/context/`, `services/sleep/`, `services/snapshots/`, `services/memory_import/` and `commands/memory/`.

## Knowledge and the context of a task

| For | Use |
|-----|-----|
| ranking and likeness | `rank_bm25(query, documents)`, `content_terms(text)`, `similarity(left, right)`, `likeness(left, right, least)` with `compared_text(kind, text)`, `closest_entry(entries, kind, text, least)`, `entry_differences(entries)`, `same_scope(left, right)` |
| filters | `filter_entries(entries, filter, files)`, `needs_files(filter)`, `tier_of(id)` |
| scopes that meet | `area_meets(area, right)` with `let area = scope_area(left, files)` once for all entries; `globs_may_overlap(a, b)`, `scope_specificity(scope, scope_globs(task_scope))` |
| a new entry before it is written | `read_draft`, `note_draft(config, draft)`, `entry_from(draft, id, origin)`, `allocate_id(draft, mut taken)` |
| writing one | `create_entry(root, state, draft, origin, guard, budget, alike_from)`, `add_global_note(root, draft, keep_both)`, `add_local_note(root, draft)` |
| the budget, and what may change | `protected_bytes`, `kept_bytes`, `budget_for`, `is_protected(entry.kind)`, `is_changeable(entry.id)` |
| lists, searches, archives | `list_entries`, `search_knowledge`, `show_knowledge`, `archive_knowledge`; the options are `ListOptions` and `ArchiveOptions` |
| an entry that has to be there | `require_entry`, `require_changeable_entry`, then `rewrite_entry` |
| an entry that replaces another | `supersede_entry(root, id, SupersedeInput { .. }, force)` gives `SupersedeResult`, with the warnings for the caller to print |
| the code that shows an entry | `taken_evidence(root, asked)` gives sources for `EntryDraft.evidence`; `evidence_standing(root, entry, files)`, `changed_evidence(root, entries, files)`; `evidence_in(sources)` and `origins_in(sources)` part them from the tasks |
| what tasks said about an entry | `mark_entry(root, id, mark, task)`, `stored_marks(root)`, `marks_of(counts, id)`, `misleads(marks)`; `used_entries(record.knowledge_used)` is the list without the marks |
| changes that can be undone | `with_sleep_lock(state) { => .. }`, `write_ledger(state, at, work)`, `carry_out_logged(entry, try { work()? })?`, `prune_ledger(state, keep)` |
| the context of a task | `build_context(root, ContextOptions { .. })` gives `ContextPack`, and `context_pack_json(pack)` the document |
| a failure in it, and in the prompt of a run | `failure_parts(failure, command_output)`, `detail_line`, `summary_line` |

- **Never take `std.f64.ln` for a score.** It differs from the logarithm of JavaScript in the last bit for one number in ten, and two entries with the same score then change places. `natural_log` rounds every value correctly.
- A change of an entry runs inside `with_sleep_lock` and reads the entry again there; a new entry takes its id inside `with_knowledge_ids_lock`. A change of more than one file goes through `write_ledger` and `carry_out_logged` first, so that a change that stops half way says how to take it back.
- `sources` and `knowledgeUsed` are free lists for every version of ari, so evidence and marks stand there and not under keys of their own, which an older ari would refuse. Never show or count either list without `origins_in` or `used_entries`.
- A caller builds the guard before it takes a lock, and writes through it inside.
- The bytes of a context are part of its contract: agents keep it by its `sha256`. Every length in `layout.blood` is one of bytes, and `footer_reserve` counts on the longest last line that can come out. Change neither without the sweeps of `context_tests.blood`, which ask for the context at one budget after another.
- Text that a person, an agent or a check wrote gets into the context only through `quoted`, `item_text`, `fenced_block`, `code_span` or `one_line`. The story `quoting` has a text for every line end and every start of a block of Markdown.
- A story is a list of steps in a repository of its own. After each one the test compares the answers, the commands of git and the files of the knowledge, the ledger, the local entries and the journal. `StandingClock` holds the time still.

## Sleep

| For | Use |
|-----|-----|
| the pass | `run_sleep_pass(root)`, `preview_sleep_pass(root)`, `sleep_when_pending(root)`, which gives nothing when no pass was due |
| whether one is due | `read_sleep_facts(root, with_candidates)`, `sleep_due(facts)`, whose reasons are empty when no pass is due, and `sleep_due_json(facts)` |
| a proposal | `apply_proposal(root, file, force)`, `preview_proposal(root, file, force)` |
| the way back | `undo_sleep(root, id)`, `preview_undo(root, id)`, `restore_knowledge(root, local, id)` |
| the ledger | `read_ledger(state)` gives `LedgerRecord`, either `.Work` or `.Undo`; `undone_by(records)`, `is_note_supersede(entry.work)` |
| the bytes that it keeps | `snapshot_of(bytes)` gives `FileSnapshot`; `read_file_snapshot`, `read_sha256` |
| what a pass leaves to others | `candidates_of`, `finished_tasks`, `credited_uses`, `has_survivor`, `measured_tasks(tasks, count)`, `context_ids(journal)` |

- The documents of `ari memory --sleep --json` come from `views.blood`: `sleep_report_json`, `sleep_preview_json`, `applied_proposal_json`, `proposal_preview_json`, `undo_report_json` and `undo_preview_json`. A caller prints `warnings` on stderr as well.
- `apply_proposal` takes the lock of the ledger, then that of the ids, then that of the local entries, and gives the last two back before it writes to a task, whose lock another ari may hold for long. Keep this order in everything that takes two of them.
- What a proposal says is checked again under these locks, and what it does stands in the ledger before the first file changes. An undo is written down once it is done, since a second undo carries on where the first one stopped.
- A pass, a proposal and an undo read everything before they write anything, and a file that cannot be read stops them. An undo gives back the bytes that the ledger kept, never an entry that ari wrote anew.
- The stories of the pass know the steps of those above. They also compare the tasks and the locks, and put the git commands of a step in order, because 0.18 ran some of them at once. `carry_out_steps` prepares a project for a test with the same steps.

## Snapshots and the import of a memory

| For | Use |
|-----|-----|
| saving a plan | `save_snapshot(root, SnapshotOptions { task, reason, trigger })`; `saved` is false when the newest snapshot of the task holds the same plan |
| saving one on the way | `snapshot_automatically(root, task, trigger)`, which gives an id, a warning or neither, and fails only when a signal ends ari |
| giving one back | `restore_snapshot(root, id, dry_run)`; `restore_notice(report)` is the line for a person |
| showing them | `list_snapshots(root, task)`, `show_snapshot(root, id)`; `read_snapshots(state)` gives `SnapshotHistory { entries, unreadable }` |
| where Claude Code's memory is | `import_context(root, cwd)`, `locate_claude_memory(context, from)`, `scan_memory_directory(directory)` |
| importing it | `import_candidates(context, from)`, `apply_import(context, file, from)`, `preview_import(context, file, from)` |
| the way back | `undo_import(context, id)`, `preview_import_undo(context, id)` |
| the hint about what is left | `pending_import(root, cwd, capped)`, `import_hint(context, capped, off)`, `import_hint_lines(pending)`; with `capped` the first two fail with the tag `ImportReadCap` instead of reading more than a hint is worth |
| the ledger of imports | `read_import_ledger(local)`, `live_imports(records)`, `undone_imports(records)` |
| whether Claude Code keeps a memory | `auto_memory_decision_at(root, checkout)`, `install_decides(decision)`, `check_auto_memory(root)` |

- The documents of the commands come from `saved_snapshot_json`, `restore_report_json`, `snapshot_listing_json`, `snapshot_view_json`, `import_candidates_json`, `applied_import_json` and `undone_import_json`. A caller prints `warnings` on stderr as well.
- A hint that fails is no hint of nothing: a caller that must go on shows no hint, or says why there is none, but never says that all files were decided about.
- `apply_import` takes the lock of the imports, then that of the ids, then that of the local entries; an undo takes that of the sleep ledger behind the first. What a proposal says is checked before ari waits and again under the locks, with the files read anew.
- What an import creates stands in its ledger before the first file is written, so an import that stops half way fails with the tag `ImportInterrupted` and can be undone. A restore writes its entry of the history afterwards.
- Everything that Claude Code keeps lies in the home of a person. The steps of the stories go through `import_act`, which calls `require_own_home` before each of them. Call neither `locate_claude_memory` nor `auto_memory_decision_at` in a test without it.
- The stories of snapshots know the steps of the pass, and those of the import know both. In them `<home>` and `<project>` stand for the home and for the name that Claude Code gives the project.

## The commands note, context and memory

| For | Use |
|-----|-----|
| what the commands take | `note_command()`, `context_command()`, `memory_command()`, each a `clikit.CommandDoc` |
| `ari note` | `run_note(NoteFlags { evidence, file, force, global, keep_both, kind, local, scope, stdin, supersedes }, words)` |
| `ari context` | `run_context(id, budget)`; the budget is the number as it was parsed |
| `ari memory` | `run_memory(MemoryFlags { .. }, operands, json)`; `memory_request(flags, operands, json)` gives a `MemoryRequest`, or the usage error of a combination that ari does not take |
| the browser | `browse_memory(root)` |
| the texts | `render.blood` for entries, `sleep_render.blood` for the pass, `import_render.blood` for an import, `commands/snapshot_render.blood` for snapshots |
| the notes of tasks | `render_notes_listing(listing)`, `render_task_notes(notes)`, over what `task_notes_listing` and `task_notes` of `services/workflow/` give |

- Each `run_` function gives a `clikit.Outcome`. In JSON mode the program writes `doc`, otherwise `text` with a line break behind it, or as it is when `raw` is set. Failures are for `clikit.report_fault`.
- `run_memory` needs `clikit.Console`: `run_on_console` provides `CommandConsole` with `json` when stdout is kept for a document. On a terminal the list writes itself, because the pointer to the browser comes on stderr behind it.
- `memory_request` decides before anything is read. A new mode or option belongs into `MEMORY_MODES` and into `memory_command()`, with a test of its own.
- **Only people run `ari memory --restore`.** It refuses inside of an `ari run`, as do `--superseded-by` and `ari note --supersedes`. A test runs it only in a fixture with a home of its own. The browser neither offers nor names it.
- The browser archives a constraint or a decision only after a yes, and the pointer starts on No. Escape goes back by one question. `guarded` shows why something failed and goes on; a signal and a fault of ari itself end the browser. One `BrowseSession` goes through all lists, because the filter that a person sets in one of them, or that the view of a task sets, holds in the others.
- The stories of the commands know all these steps too. Their step `ari` runs a command line, for example `["ari",{},"memory","--all","--json"]`: `in` names another working tree, `env` sets variables and `tty` puts a terminal on the standard streams. The step `browse` gives a list of answers to the browser: a number that every question can take, the start of a label, a text, `null` for Escape, or an object that removes the file `gone` first. `as_commands` turns steps of the services into command lines, so every story of the services runs through the commands as well.
- `ScriptedSeat` is a person at a terminal: it reads each question from what `clikit` draws and types the keys of the answer. One test opens the browser at a real terminal, through the act `browse` of the helper program.
