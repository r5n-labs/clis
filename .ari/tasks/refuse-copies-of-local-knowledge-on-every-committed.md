---
title: "Refuse copies of local knowledge on every committed write"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/**
  - packages/ariadne/src/services/privacy-guard.ts
  - packages/ariadne/src/services/local-knowledge.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/documents.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/store.ts
  - packages/ariadne/src/services/sleep-*.ts
  - packages/ariadne/src/services/memory-import/**
  - packages/ariadne/src/services/design-scaffold.ts
  - packages/ariadne/src/commands/**
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - .ari/designs/refuse-copies-of-local-knowledge-on-every-committed.md
lock:
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/memory-browser-local.test.ts
  - packages/ariadne/tests/memory/quoting.test.ts
  - packages/ariadne/tests/domain/record.test.ts
  - packages/ariadne/tests/cli/import-apply.test.ts
  - packages/ariadne/tests/cli/import-candidates.test.ts
  - packages/ariadne/tests/cli/import-undo.test.ts
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/cli/task.test.ts
  - packages/ariadne/tests/cli/design.test.ts
  - packages/ariadne/tests/cli/workflow.test.ts
  - packages/ariadne/tests/services/workflow.test.ts
  - packages/ariadne/tests/memory/note.test.ts
  - packages/ariadne/tests/memory/sleep.test.ts
  - packages/ariadne/tests/memory/sleep-rehearsal.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "domain/local-echo.ts exports a pure check that folds text (NFKC, then every default-ignorable code point removed) and, for a candidate text and the local entries (active and archived), reports per entry the strongest of: the entry's normalised words (lower case, every run of characters that are neither letters nor digits read as one space) contained in the candidate's normalised words at word boundaries when they span at least 24 characters (text); a run of at least 8 consecutive words of the entry spanning at least 40 characters found in the candidate (words); a distinctive token of the entry found in the candidate at token boundaries, where a preceding full stop is a boundary so a subdomain still matches (token: an e-mail address, an IPv4 or IPv6 address other than loopback and unspecified, a URL or a host followed by a path, a host name with an internal suffix, a host name of at least three labels whose last label is a listed public suffix or one of whose labels holds a digit or hyphen, never one whose last label is a file extension or that lies under a reserved example or test domain, a hex run of at least 16 characters with a digit and a letter, or a base64-like run of at least 20 characters mixing upper case, lower case and digits); it also finds every local id (local: and 12 hex digits, optional -n suffix) in any letter case and the bare 12-hex digest of any existing local entry at hex boundaries; a text or words echo whose matched run also occurs in a committed knowledge entry other than the candidate's own file, or in the root AGENTS.md or CLAUDE.md, is not reported, while token echoes and ids always are; redactLocal replaces every reported span with <local text> and every id or digest with <local id>; a shared run of 7 words, a run of 8 words shorter than 40 characters, a whole entry of 23 characters, a file name such as a .test.ts path, a member chain such as a three-part code identifier without digits or hyphens, a two-label public host and a host under a reserved example domain produce no report, and a zero-width space inside a copied host name does not hide it"
    checks: [local-echo]
  - id: "AC-2"
    text: "ari note, ari note --global (its text and every --scope glob), ari approve <id> --answer, ari approve <id> --contract --reason and ari task --new (its title, every --label and every --scope glob) refuse with exit 1 and _tag LocalCopyRefused, and write nothing (no record change, no knowledge file, no contract, no slug), when a text cites any local id or digest or echoes an active or archived local entry by text, words or token; the message names the local entry's id (or the cited id) and the kind of echo but never the entry's text, the first problem wins in a fixed order (cited ids in text order, then entries by id, each with its strongest echo), the exact-copy messages keep their current wording (The note repeats the local entry <id>; local entries stay in this clone), and the hint says to read the entry with ari memory <id> and leave out what it holds, or to keep the text in local knowledge; the review's reproductions (a prefixed copy, a copy without or with an extra full stop, a copy of an archived entry, a task note embedding the text, and a note and global note citing a local id) all exit 1 and leave the record and .ari/knowledge unchanged"
    checks: [privacy-local, local-unchanged, workflow-unchanged, package-suite]
  - id: "AC-3"
    text: "ari memory --sleep --apply (and its --dry-run) lists a problem for every merges[i].entry and promotions[i].entry whose text or scope echoes or cites the local tier, and ari memory --import --apply (and its --dry-run) lists one for every committed entry that echoes or cites an existing local entry or an entry the same proposal keeps local (entries[i] repeats entries[j], which this proposal keeps local); both refuse the whole proposal and write nothing; the design gate fails a structured artifact with one detail per cited local id and per echoing local entry (active or archived), keeping the current wording for a cited id and for a whole-text copy, so a copy with backticks around a host name, without its full stop, or after a prefix fails the gate; in every stage of every pack, the gates also check each .ari/designs/*.md, .ari/knowledge/*.md and .ari/tasks/*.md that changed since the task's base, except the file an artifact gate of the same stage already checks, and report their problems with the same file wording on the stage's scope gate, else its artifact gate, else its first gate, so a design edited in the implement stage fails it; ari task <id> --ready, ari task <id> --start and ari approve <id> --contract list a problem for a contract whose text cites or echoes the local tier and refuse"
    checks: [privacy-stages, local-unchanged, import-unchanged, workflow-unchanged]
  - id: "AC-4"
    text: "ari task <id> --block never refuses: when the question cites or echoes the local tier, blockTask records it with redactLocal applied, exits 0, adds withheld (one description per local entry or id, never its text) to the JSON document and prints a warning in text mode, and the same redaction applies to every question that ari composes and records through blockTask or block() (the run queue's question and a reviewer's escalation); every committed text that ari writes into a task record from command output or gates (gate summaries, details and check output tails of lastFailure in recordFailure and recordWaiting, and of each stage's evidence in recordStageSuccess) passes through redactLocal built from the local tier, so a check that prints a local entry's host name leaves <local text> in the record, while commands, exit codes and output hashes are untouched; the guard reads local entries while holding the local lock, a write that creates a committed knowledge file (note --global, the decision entry of an answer, sleep apply, import apply) keeps the local lock until the file is written, locks are always taken in the order import, sleep, record, knowledge ids, local, and ari memory --sleep --apply no longer reads local entries before it takes the sleep lock"
    checks: [record-local-ids, privacy-local, privacy-stages, workflow-unchanged]
  - id: "AC-5"
    text: "docs/design.md (Two tiers of knowledge), docs/reference.md (ari note, ari task --new, --ready, --start and --block, ari approve --answer, --contract and --reason, ari memory --sleep --apply, ari memory --import --apply, the gates' check of changed .ari files, and the LocalCopyRefused tag) and README.md (Local knowledge) describe every refused path, the --block redaction, the three echo rules with their thresholds and token kinds, the exemption for runs already in committed knowledge or the root instruction files, that archived local entries count, that no local id or local text reaches a record's notes, question, answers, failures or evidence, that a local id is an unsalted hash of the text and is as private as the text, and that a person who no longer wants an entry private deletes its file under the git common directory; the command drift test passes"
    checks: [drift, privacy-local]
checks:
  local-echo:
    run: bun test packages/ariadne/tests/domain/local-echo.test.ts --timeout 30000
    expect: pass
    timeout: 300
  privacy-local:
    run: bun test packages/ariadne/tests/cli/privacy-local-copies.test.ts --timeout 30000
    expect: pass
    timeout: 600
  privacy-stages:
    run: bun test packages/ariadne/tests/cli/privacy-local-stages.test.ts --timeout 30000
    expect: pass
    timeout: 600
  record-local-ids:
    run: bun test packages/ariadne/tests/domain/record-local-ids.test.ts --timeout 30000
    expect: pass
    timeout: 300
  local-unchanged:
    run: bun test packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/memory-browser-local.test.ts packages/ariadne/tests/memory/quoting.test.ts packages/ariadne/tests/domain/record.test.ts --timeout 30000
    expect: pass
    timeout: 600
  import-unchanged:
    run: bun test packages/ariadne/tests/cli/import-apply.test.ts packages/ariadne/tests/cli/import-candidates.test.ts packages/ariadne/tests/cli/import-undo.test.ts --timeout 30000
    expect: pass
    timeout: 600
  workflow-unchanged:
    run: bun test packages/ariadne/tests/cli/approve.test.ts packages/ariadne/tests/cli/task.test.ts packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/services/workflow.test.ts packages/ariadne/tests/memory/note.test.ts packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/memory/sleep-rehearsal.test.ts --timeout 30000
    expect: pass
    timeout: 900
  package-suite:
    run: bun test --parallel packages/ariadne/tests --timeout 30000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Local knowledge exists so that a private fact never reaches a committed file, but the guard behind that promise only catches an exact copy of an active entry: a prefix, a changed full stop, backticks around a host name or an archived entry passes, block questions, answers, titles and contract text are not checked at all, a design edited after the design stage is never checked again, and local ids and local text reach task records through notes, questions and check output. This task replaces the exact-twin check with one shared guard (`domain/local-echo.ts` for the pure matching and redaction, `services/privacy-guard.ts` for reading the local tier under its lock and turning echoes into refusals) and calls it on every path that writes agent or person text into `.ari/tasks/` or `.ari/knowledge/`: task notes, global notes and their scope, answers and the decision entry they create, contract-change reasons, task titles, labels and scope, contract text at ready, start and accepted change, sleep proposal entries, committed import entries, the design gate, and every changed `.ari` design, knowledge entry and contract in every stage. Block questions and the text ari writes itself (failures, evidence, composed questions) are redacted instead, so a stuck agent can always reach a person.

The design is `.ari/designs/refuse-copies-of-local-knowledge-on-every-committed.md`. A reviewer verifies it with the new tests: `tests/domain/local-echo.test.ts` (the matching rules, their thresholds, the exemption, the redaction and the look-alikes that must not match), `tests/cli/privacy-local-copies.test.ts` (the review's reproductions turned into assertions of refusal on every command, the `--block` redaction and the lock order), `tests/cli/privacy-local-stages.test.ts` (proposals, the design gate, the check of changed `.ari` files in a later stage and contract text) and `tests/domain/record-local-ids.test.ts` (local ids and local text hidden in output tails, evidence and composed questions). The proposal cases assert their problems with `toContain`, never an exact list or count, and every case expected to be accepted uses text that the next task's secret scan does not flag, so the next task can extend the guard without touching these files. The locked suites pin the existing messages, the import behaviour and the local tier as they are, and the package suite proves that no other behaviour moved.
