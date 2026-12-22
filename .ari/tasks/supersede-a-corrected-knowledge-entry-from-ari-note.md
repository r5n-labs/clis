---
title: "Supersede a corrected knowledge entry from ari note"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/knowledge-supersede.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/documents.ts
  - packages/ariadne/src/services/sleep-ledger.ts
  - packages/ariadne/src/services/sleep-undo.ts
  - packages/ariadne/src/services/install/resume.ts
  - packages/ariadne/src/commands/shared.ts
  - packages/ariadne/src/commands/memory/note.ts
  - packages/ariadne/src/commands/memory/memory.ts
  - packages/ariadne/src/commands/memory/memory-modes.ts
  - packages/ariadne/src/commands/memory/memory-render.ts
  - packages/ariadne/tests/memory/note-supersede.test.ts
  - packages/ariadne/tests/memory/archive-superseded-by.test.ts
  - packages/ariadne/tests/memory/memory-locks.test.ts
  - packages/ariadne/tests/memory/sleep-undo.test.ts
  - packages/ariadne/tests/memory/helpers.ts
  - packages/ariadne/tests/cli/install-summary.test.ts
  - packages/ariadne/tests/cli/memory.test.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/supersede-a-corrected-knowledge-entry-from-ari-note.md
lock:
  - packages/ariadne/src/services/sleep-ledger-types.ts
  - packages/ariadne/src/services/sleep-ledger-schema.ts
  - packages/ariadne/src/domain/knowledge.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/tests/helpers/session-text.ts
  - packages/ariadne/tests/memory/note.test.ts
  - packages/ariadne/tests/memory/knowledge.test.ts
  - packages/ariadne/tests/memory/knowledge-budget.test.ts
  - packages/ariadne/tests/memory/sleep-ledger.test.ts
  - packages/ariadne/tests/memory/instruction-named.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/note-input.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`ari note --global --supersedes <id> <text>` (the text also from `--file` or `--stdin`) writes one new active committed entry and archives the committed entry `<id>` in the same command: the new entry's `kind` is `--kind` when given and otherwise the old entry's kind, so a constraint superseded with `--force` and without `--kind` stays a constraint; its `scope` is `--scope` when given and otherwise the old entry's scope; its `sources` hold only the active task (none when no task is active, never the old entry's sources); its `supersedes` is `[<id>]`, its `supersededBy` is null and its `created` is today; the old file gets `status: archived` and `supersededBy: <new id>` and keeps its kind, scope, sources, created and text; `--json` prints `{ target: \"knowledge\", entry, superseded: [{ id: <id>, supersededBy: <new id> }], ledger: <ledger id> }`, with `warnings` only when there are any, and the text output is `Added <kind> <new id> to .ari/knowledge; it supersedes <id>, now archived. Undo both with 'ari memory --sleep --undo <ledger id>'`; afterwards `ari memory`, `ari memory --search` and `ari context` no longer show the old entry, `ari memory --all` lists it archived, `ari memory <id>` prints `Superseded by: <new id>` and `ari memory <new id>` prints `Supersedes: <id>`; and a later `ari memory --sleep --apply` proposal that archives the new entry fails the rehearsal, naming the old entry, for a done task whose `knowledgeUsed` names only the old entry, because that use is credited to the new one"
    checks: [note-supersede]
  - id: "AC-2"
    text: "Every refusal of `ari note --global --supersedes <id>` exits 1 and writes no knowledge file and no sleep ledger entry: an unknown `<id>` (`Knowledge entry \"<id>\" does not exist`); an archived `<id>`, with `_tag` `KnowledgeArchived`, the message `Knowledge entry \"<id>\" is already archived` and the hint `It is superseded by \"<successor>\"; pass --supersedes <successor> to correct the entry that holds now`, where `<successor>` is the active entry that the `supersededBy` chain reaches, or `Run 'ari memory <id> --unarchive' first, or write a plain 'ari note --global' entry` when the chain reaches no active entry or a successor file cannot be read; an id whose file agent CLIs load as instructions (`KnowledgeInstructionName`); a constraint or decision without `--force`, with `_tag` `KnowledgeProtected`, the message `Knowledge entry \"<id>\" is a <kind>; <kind> entries are superseded only on purpose` and the hint `Add --force to the same 'ari note --global --supersedes <id>' command if the new entry replaces it on purpose`; a new constraint or decision after which the active constraints and decisions, counted without the old entry, would exceed both `knowledge.maxBytes` and their total before the note (`KnowledgeOverBudget`, with the message of a plain note), while replacing a constraint at the cap with one of the same size succeeds; a text or scope that holds a secret or personal data or repeats a local entry, refused with `PrivateDataRefused` or `LocalCopyRefused` as for a plain `--global` note; and an inherited scope that the written-glob rule refuses, whose hint is `The scope is inherited from \"<id>\"; pass --scope to replace it`. These are usage errors (exit 2, `_tag` `UsageError`, each test asserting the exact message and the exact hint), raised before the note's `--file` is opened or any entry is read: `--supersedes` without `--global` or with `--local` (`--supersedes applies only with --global`, hint `Add --global to correct a committed knowledge entry; archive a local entry with 'ari memory <id> --archive'`), `--force` without `--supersedes` (`--force applies only with --supersedes`), an empty `--supersedes` (`--supersedes must not be empty`) and a `local:` id (`--supersedes names a committed entry, but \"<id>\" is a local one`); `--kind` is validated only when given, and the `fact` default applies only without `--supersedes`. While `ARI_RUN` is set, `ari note` with `--supersedes` exits 1 with `_tag` `InsideRun` and the hint `Leave the old entry active and record the correction with 'ari note --global', naming it; outside the run, link them with 'ari memory <old> --archive --superseded-by <new>'` before it reads the text, a file or an entry, and writes nothing; `ari note` without `--supersedes` behaves inside a run as before"
    checks: [note-supersede]
  - id: "AC-3"
    text: "The note records one sleep ledger entry before it changes a file, valid under the unchanged ledger schema: `kind` `apply`, `proposal` null, `reason` `ari note --supersedes <id>`, `forced` true only with `--force`, `pruned` and `promoted` empty, `created` one item `{ id: <new id>, kind, origin: \"merge\", replaces: [<id>], task: null, notes: [] }` with the new file's hash, and `archived` one item `{ id: <id>, reason: \"merge\", supersededBy: <new id> }` with the old file's original bytes and its archived hash. `ari memory --sleep --undo <ledger id>` removes the new file and gives the old one back byte for byte. A bare `ari memory --sleep --undo` and `ari memory --sleep --undo --dry-run` skip every entry with `kind` `apply` and `proposal` null and take the latest pass or `--apply` that changed knowledge and is not undone, so a note made after an apply leaves the apply as their target; when only note-supersede entries are left to undo they fail with `The sleep ledger has no entry that changed knowledge and is not undone yet` and a hint that says that an `ari note --supersedes` entry is undone only by the ledger id that the note printed. `ari install`'s `resume` does not offer `ari memory --sleep --undo` when the only undoable ledger entry is a note supersede, and still offers it when an apply is undoable. `ari memory <id> --unarchive` after a note supersede gives back the old entry's original bytes from the ledger and leaves the new entry active. tests/memory/sleep-undo.test.ts and tests/cli/install-summary.test.ts only gain tests, and their existing tests pass unchanged"
    checks: [note-supersede, undo-default]
  - id: "AC-4"
    text: "`ari note --global --supersedes <id>` takes the sleep lock and then the knowledge ids lock, in the documented lock order, and reads and checks the old entry again once it holds the sleep lock: when the entry is archived while the note waits for that lock, the note fails with `KnowledgeArchived` and leaves no new knowledge file and no ledger entry. `ari memory <old> --archive --superseded-by <new>` reads both entries only once it holds the sleep lock: when `<new>` is archived while it waits, it fails with `KnowledgeArchived` and the message `Knowledge entry \"<new>\" is archived, so it cannot supersede \"<old>\"` and leaves both files unchanged. tests/memory/memory-locks.test.ts holds the lock from the test, starts the command, changes the entry and releases the lock, as its existing tests do, and its existing tests pass unchanged"
    checks: [locks]
  - id: "AC-5"
    text: "`ari memory <old> --archive [--force] --superseded-by <new>` archives the committed entry `<old>` with `supersededBy: <new>` under the sleep lock, leaves `<new>`'s file byte for byte as it was and writes no ledger entry; its text output is `Archived <kind> <old>, superseded by <new>` and its JSON is the archived entry; `ari memory <old> --unarchive` then gives back `<old>`'s previous bytes exactly. It exits 1 and writes nothing for an unknown `<new>` (`Knowledge entry \"<new>\" does not exist`), an archived `<new>` (`KnowledgeArchived`, `Knowledge entry \"<new>\" is archived, so it cannot supersede \"<old>\"`, with a hint that names `<new>`'s active successor when its `supersededBy` chain reaches one), an `<old>` that is already archived (hint `Run 'ari memory <old> --unarchive' first, then archive it with --superseded-by`) and a constraint or decision `<old>` without `--force` (the message of plain `--archive`). It exits 2 with `_tag` `UsageError` and writes nothing, each test asserting the exact message and the exact hint, for `<new>` equal to `<old>` (`--superseded-by names the entry that it archives`), a `local:` id on either side (`--superseded-by links committed entries only, but \"<id>\" is a local entry`), an empty value (`--superseded-by must not be empty`), `--superseded-by` without `--archive`, as with `--import`, `--unarchive`, `--sleep` or the list (`--superseded-by applies only with --archive`), and with `--browse` (`ari memory --browse takes no operand or other option`). While `ARI_RUN` is set it exits 1 with `InsideRun` and the hint of AC-2 and writes nothing, while plain `ari memory <id> --archive` inside a run still archives. The archive form that usage hints show is `ari memory <id> --archive [--force] [--superseded-by <id>]`"
    checks: [superseded-by]
  - id: "AC-6"
    text: "Everything else behaves as before: a plain `ari note --global` fact, pattern or gotcha still succeeds while an unrelated `.ari/knowledge/*.md` file cannot be parsed, because the budget check still parses no entry for a draft that is not a constraint or decision, and a person's answer is still never refused for the budget; plain `ari note`, `ari note --global` and `ari note --local`, `ari memory <id> --archive` without `--superseded-by`, the knowledge budget, the sleep ledger, instruction-named entries, note input, the session-start text and the managed AGENTS.md block behave as before, and the locked tests pass unchanged; `ari --help --json` lists `--supersedes` and `--force` on `ari note` and `--superseded-by` on `ari memory`, which tests/cli/memory.test.ts pins beside the options it already pins; the option descriptions say that with `--supersedes`, `--kind` and `--scope` default to the old entry's values, and that the default of `--sleep --undo` is the latest pass or `--apply` that changed knowledge; tests/cli/memory.test.ts only gains assertions and table rows, and tests/cli/help.test.ts passes unchanged"
    checks: [note-supersede, surface, unchanged]
  - id: "AC-7"
    text: "`.ari/knowledge/bun-reads-bunfig-toml-preload-included.md` is archived with `supersededBy: \"bun-resolves-a-relative-preload-in\"` and keeps its kind, scope, sources, created and text, and `.ari/knowledge/bun-resolves-a-relative-preload-in.md` stays byte for byte as it is, active with `supersedes: []`; the link is made last, from source in this task's worktree once the code is in place, with `bun ari memory bun-reads-bunfig-toml-preload-included --archive --superseded-by bun-resolves-a-relative-preload-in` (no `--force`: it is a gotcha), and `git diff --stat` then lists only that file under `.ari/knowledge/`"
    checks: [bun-pair]
  - id: "AC-8"
    text: "README.md's memory table gains rows for `ari note --global --supersedes <id> \"<text>\"` and `ari memory <id> --archive --superseded-by <new>`, and a paragraph after the sleep paragraphs explains `supersedes` and `supersededBy`, the inherited kind and scope, the sources, `--force` for constraints and decisions, the ledger entry and its explicit `ari memory --sleep --undo <ledger>`, the refusal inside `ari run`, that only committed entries take part, and the one-way `--superseded-by` link that `--unarchive` reverses; docs/reference.md shows the new forms in the note and memory tables and the mode rules, says that install's resume and a bare `--sleep --undo` skip a note supersede, adds the supersede, counted net of the old entry, to the knowledge budget section and `--supersedes` and `--force` to the note's usage errors that come before the file, and gains a section `Superseding an entry` with the JSON shape, every message and tag, the ledger entry, the undo commands, `InsideRun` and why older 0.12 binaries still read the entries and the ledger; docs/design.md names `ari note --supersedes` beside `sleep.ledger.lock` and `knowledge.ids.lock`, in the budget on writes, in the ledger and in the undo default, and explains each decision in a `Superseding an entry` paragraph under Sleep; packages/ariadne/AGENTS.md names `knowledge-supersede.ts` among the services; the session-start text, the managed AGENTS.md block and tests/helpers/session-text.ts do not change; tests/cli/command-drift.test.ts passes unchanged"
    checks: [surface, unchanged]
checks:
  note-supersede:
    run: bun test packages/ariadne/tests/memory/note-supersede.test.ts --timeout 30000
    expect: pass
    timeout: 600
  superseded-by:
    run: bun test packages/ariadne/tests/memory/archive-superseded-by.test.ts --timeout 30000
    expect: pass
    timeout: 600
  locks:
    run: bun test packages/ariadne/tests/memory/memory-locks.test.ts --timeout 30000
    expect: pass
    timeout: 300
  undo-default:
    run: bun test packages/ariadne/tests/memory/sleep-undo.test.ts packages/ariadne/tests/cli/install-summary.test.ts --timeout 30000
    expect: pass
    timeout: 600
  surface:
    run: bun test packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 30000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/ariadne/tests/memory/note.test.ts packages/ariadne/tests/memory/knowledge.test.ts packages/ariadne/tests/memory/knowledge-budget.test.ts packages/ariadne/tests/memory/sleep-ledger.test.ts packages/ariadne/tests/memory/instruction-named.test.ts packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/note-input.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/hooks/session-start.test.ts --timeout 30000
    expect: pass
    timeout: 900
  bun-pair:
    run: >-
      bun -e 'import { readFileSync } from "node:fs"; const lines = (id) => readFileSync(`.ari/knowledge/${id}.md`, "utf8").split("\n"); const old = lines("bun-reads-bunfig-toml-preload-included"); const next = lines("bun-resolves-a-relative-preload-in"); const linked = old.includes(`status: "archived"`) && old.includes(`supersededBy: "bun-resolves-a-relative-preload-in"`) && old.some((line) => line.startsWith("Bun reads bunfig.toml (preload included)")) && next.includes(`status: "active"`) && next.includes("supersedes: []") && next.includes("supersededBy: null"); if (!linked) { console.error("bun-reads-bunfig-toml-preload-included is not archived with supersededBy bun-resolves-a-relative-preload-in beside an active successor"); process.exit(1); }'
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
An agent that learns that a committed knowledge entry was wrong can only add a second entry: the stale one stays active and keeps steering later sessions. Today only the sleep pass links entries with `supersedes` and `supersededBy`, through a merge in `ari memory --sleep --apply`. The motivating case is in this repository: `.ari/knowledge/bun-reads-bunfig-toml-preload-included.md` gives advice that `.ari/knowledge/bun-resolves-a-relative-preload-in.md` corrects, and both are active.

This task adds `ari note --global --supersedes <id> [--force]`, a one-entry merge whose text the caller writes. In one command, under the sleep lock and then the knowledge ids lock, it writes the new entry with `supersedes: [<id>]` and archives `<id>` with `supersededBy: <new>`, so the link exists in both directions exactly as a sleep merge writes it, and it records a sleep ledger entry (`kind: "apply"`, `proposal: null`) before it changes a file, so `ari memory --sleep --undo <ledger>` reverses both. The new entry inherits the old entry's kind and scope unless `--kind` or `--scope` is given, so a constraint never quietly turns into a fact, and its sources are the active task only, because the text is written now and a merge union would carry an imported entry's provenance into the agent's own correction. Nothing new is stored: no status, no front-matter key and no ledger kind, origin or field, so the 0.12 binaries that share a clone still read the entries and the ledger. A bare `--sleep --undo`, its dry run and `ari install`'s resume skip such an entry, because the ledger keeps only the new entry's hash and an undo deletes its text for good, so only the ledger id that the note printed undoes it. The task also adds `ari memory <old> --archive [--force] --superseded-by <new>`, the smallest extension of the archive path, which links an existing active successor one way and writes no ledger entry; it is what links the Bun pair. Both are refused inside `ari run` (`InsideRun`), as the sleep pass is kept off task branches: parallel workers would conflict at integration, and the ledger lives in the task worktree's git directory. The protected-entry, instruction-name, privacy and budget guards are those of `--archive`, `--apply` and a plain note; the budget counts the replacement net of the old entry, and a plain note still parses no entry for a draft that is not a constraint or decision. The session-start text, the managed AGENTS.md block, the ledger types and schema and `domain/knowledge.ts` do not change; help, the README and the reference teach the new options. The local tier gets no supersede. The design is `.ari/designs/supersede-a-corrected-knowledge-entry-from-ari-note.md`.

The code, tests and docs land in one commit, `feat(ariadne): supersede a knowledge entry in the note that corrects it`, because the command drift test fails on a docs-only or code-only commit. The Bun pair is linked last, from source in this worktree (`bun ari memory ...`), because the global 0.12 binary lacks the flag, and committed separately as `chore(ari): mark the stale Bun preload gotcha superseded`; the `bun-pair` check fails until then.

A reviewer verifies it in three ways.

1. The new tests. `tests/memory/note-supersede.test.ts` covers the written entries, the JSON and text output, the views, the rehearsal credit, every refusal with no file and no ledger entry left, the usage errors before `--file` is opened, `InsideRun`, the ledger entry, the explicit undo and `--unarchive`, and a plain fact note beside a malformed entry. `tests/memory/archive-superseded-by.test.ts` covers `--superseded-by`, its refusals, its usage errors and `InsideRun`. `tests/memory/memory-locks.test.ts`, `tests/memory/sleep-undo.test.ts`, `tests/cli/install-summary.test.ts` and `tests/cli/memory.test.ts` gain the lock races, the bare-undo skip, the resume rule and the help surface. Each new test fails on the code before this task, except the malformed-entry and plain-archive tests, which pin behaviour that must not move.
2. The locked tests and files. The note, knowledge, budget, ledger, instruction-name, local-knowledge, note-input, managed-block and session-start suites pass unchanged, and the ledger types and schema, `domain/knowledge.ts`, the session-start hook and `tests/helpers/session-text.ts` do not change.
3. A manual run in a scratch repository made with `mktemp -d`, with `ARI_TRUST_CONFIG=1` and this worktree's `bun <worktree>/packages/ariadne/src/cli.ts` standing for `ari`: `ari note --global --kind constraint --scope "src/**" "Builds use npm"`, then `ari note --global --supersedes <id> --force "Builds use Bun, not npm"` (the new entry is a constraint scoped to `src/**`, and the old one is archived), `ari memory --all`, a bare `ari memory --sleep --undo` (it refuses and names the id form), `ari memory --sleep --undo <ledger>` (both files are as they were before the note), and the same note with `ARI_RUN` set (it refuses with `InsideRun` and writes nothing).
