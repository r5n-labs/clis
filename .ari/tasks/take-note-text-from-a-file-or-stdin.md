---
title: "Take note text from a file or stdin, set run setup from install and uninstall skills per directory"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/memory/note.ts
  - packages/ariadne/src/commands/install.ts
  - packages/ariadne/src/commands/install-check.ts
  - packages/ariadne/src/commands/install-prompts.ts
  - packages/ariadne/src/commands/install-render.ts
  - packages/ariadne/src/commands/uninstall.ts
  - packages/ariadne/src/commands/shared.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/services/note-input.ts
  - packages/ariadne/src/services/documents.ts
  - packages/ariadne/src/services/agents-md.ts
  - packages/ariadne/src/services/install/**
  - packages/ariadne/src/services/integrations/**
  - packages/ariadne/src/services/legacy/**
  - packages/ariadne/src/services/uninstall/**
  - packages/ariadne/src/services/trust/carry.ts
  - packages/ariadne/tests/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/take-note-text-from-a-file-or-stdin.md
lock:
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/cli/install-interactive.test.ts
  - packages/ariadne/tests/cli/install-check.test.ts
  - packages/ariadne/tests/cli/install-signing.test.ts
  - packages/ariadne/tests/cli/install-summary.test.ts
  - packages/ariadne/tests/cli/install-surface.test.ts
  - packages/ariadne/tests/cli/install-setup.test.ts
  - packages/ariadne/tests/cli/install-paths.test.ts
  - packages/ariadne/tests/cli/install-opencode.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/privacy-secrets.test.ts
  - packages/ariadne/tests/cli/privacy-local-copies.test.ts
  - packages/ariadne/tests/cli/memory-notes.test.ts
  - packages/ariadne/tests/cli/legacy-integrations.test.ts
  - packages/ariadne/tests/cli/trust-carry.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
  - packages/ariadne/tests/services/trust.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "ari note takes its text from exactly one source, for a task note, --global and --local alike: the arguments, --file <path> or --stdin, both declared in the command's help; no text at all is a usage error (exit 2, message 'ari note needs text', hint 'Pass the text as arguments, with --file <path> or with --stdin'), --file together with --stdin is a usage error ('--file and --stdin exclude each other'), and words together with either flag are a usage error ('--file and --stdin take the place of the note text'); in each of these cases nothing is written: no task note, no knowledge file and no local entry"
    checks: [note-input]
  - id: "AC-2"
    text: "--file reads only a regular file, opened without blocking so that a pipe or a device is refused instead of read: a path that does not exist or cannot be opened or read, or that names a directory, a FIFO or a device, fails with exit 1 and the tag NoteFileUnreadable, the message 'ari note cannot read <path>: <reason>' names the path as given ('it is not a regular file' for a directory or a FIFO), and an open or read failure keeps its cause in the error's causes; nothing is written"
    checks: [note-input]
  - id: "AC-3"
    text: "Text from a file or standard input is taken only as bounded text: more than 65536 bytes fails with '<source> holds more than 65536 bytes, more than a note takes', and standard input stops reading once past the limit; bytes that are not strict UTF-8 fail with '<source> is not UTF-8 text'; CR LF line ends become LF first, and then any control character other than a tab or a line feed (a NUL, a lone CR, ESC or DEL) fails with '<source> holds the control character U+XXXX, which a note cannot hold'; text that is empty or only white space fails with '<source> holds no note text'; each with exit 1, the tag NoteTextInvalid, <source> the path as given or 'standard input', and nothing written; accepted text keeps its line breaks, and a file or standard input that holds a text followed by a line break stores the same note or entry text as that text given as an argument"
    checks: [note-input]
  - id: "AC-4"
    text: "Text from a file or standard input then goes through every check that argument text goes through, through the same services/privacy-guard.ts path and no check of its own: a task note and a --global entry or its scope that repeat a local knowledge entry are refused with LocalCopyRefused, and ones that hold a secret or personal data are refused with PrivateDataRefused, with exit 1, the same message and hint as the same text given as arguments, and nothing written; a --global constraint or decision that would take the active constraints and decisions past knowledge.maxBytes is refused with KnowledgeOverBudget; an entry over knowledge.maxEntryBytes is refused as before; a --local entry takes private text from a file or standard input as it does from arguments; a task note from a file or standard input written while ARI_RUN is set records \"by\": \"run\" as an argument note does; the test covers both --file and --stdin for the local-copy and private-data refusals of a task note and of --global"
    checks: [note-input, unchanged]
  - id: "AC-5"
    text: "services/install/setup.ts splits the one command that ari install --run-setup <command> takes into argv without a shell, under POSIX quoting: words are separated only by unquoted spaces and tabs, single quotes keep everything literally, inside double quotes a backslash escapes only a dollar sign, a backquote, a double quote, a backslash or a line break, outside quotes a backslash escapes the next character, and a backslash before a line break is a continuation; it refuses with a usage error (exit 2) that names what it found whatever only a shell can honour: an unquoted operator or redirection (&&, ||, |, &, ;, <, >, (, )), a dollar sign or a backquote also inside double quotes ('--run-setup holds '<text>', which needs a shell'), an unquoted glob or brace (*, ?, [, {, }), a ~ or # that starts a word, an unescaped line break, and a first word that starts with an unquoted NAME=value assignment; it also refuses an empty or blank command ('--run-setup needs a command'), an argument that is empty or only white space ('--run-setup has an empty argument'), an unclosed quote and a lone trailing backslash; a table test pins each accepted command's argv and each refusal's message"
    checks: [setup-command]
  - id: "AC-6"
    text: "ari install --run-setup <command> writes run.setup as exactly one argv, replacing the whole list and keeping every other key of .ari/config.json: a bare install without a terminal on a repository without a configuration writes the configuration with it and the AGENTS.md block, an install on an initialised repository plans and writes a config row for .ari/config.json, and the same command again reports that row unchanged; it never records trust for a configuration whose run.setup it changed: a configuration that was trusted, or that started no command, before the install is changed or untrusted afterwards (ari approve --config --json says so and lists the new argv), while an install that leaves run.setup as it was still carries trust as before; every install whose plan changes run.setup warns run-setup-untrusted with the message 'run.setup will start <argv as JSON> in every new run worktree, and ari runs it only once a person trusts it' and the fix 'A person reviews it with 'ari approve --config' and trusts it with 'ari approve --config --yes''; --dry-run reports the rows and the warning that a real run would and writes nothing; --check that finds the plan out of date exits 1 with a plan hint that keeps --run-setup, quoted so that a shell hands ari the same command; a refused command writes nothing; a guided ari install --run-setup <command> never ends at the up-to-date status screen without writing run.setup"
    checks: [run-setup, unchanged]
  - id: "AC-7"
    text: "ari install --run-setup follows the rules that ari install --signing follows inside an unattended run: while ARI_RUN is non-empty, an ari install that holds --run-setup fails with exit 1, the tag InsideRun and the message ''ari install --run-setup' refuses to run inside an unattended 'ari run' (ARI_RUN is set)' before it splits the command or reads or writes anything, with --dry-run, --check and --json too, so that an agent in a run never changes what every run worktree starts and never leaves its task and every later run waiting for ari approve --config; ari install without --run-setup and --signing behaves inside a run as before; the lists of commands that refuse with InsideRun in docs/reference.md, docs/design.md and README.md name it"
    checks: [run-setup, unchanged]
  - id: "AC-8"
    text: "ari install warns hooks-untracked for each hooks file that it writes or keeps for a chosen agent while git neither tracks nor ignores the file, with the message '<file> is untracked and not ignored by git, so formatters and linters that walk the repository will read it' and the fix 'Commit <file>, or add <directory>/ to .gitignore'; there is no such warning once the file is committed or ignored, or for an agent that the install does not cover; the guided install shows, after its questions and before the plan, the warnings that depend on the chosen targets, hooks-untracked for the chosen hooks and run-setup-untrusted when --run-setup changes run.setup, each once, and shows no hooks-untracked when no hooks target is chosen; warnings[].code in the JSON report can be hooks-untracked or run-setup-untrusted"
    checks: [hooks-untracked, unchanged]
  - id: "AC-9"
    text: "ari uninstall with --skills, and every uninstall that covers skills (bare, --agent, --scope user), gives each ari 0.7 skill that it removes its own row: the skill directory (for example .claude/skills/ariadne) when the directory goes, or the skill's SKILL.md with the detail 'the directory stays: it holds other files or is reached through a link' when the directory stays; an agent with nothing to remove keeps its one unchanged row; a skill directory without ari's marker stays as before; --dry-run reports exactly the rows of the real run; uninstall.test.ts changes only where it expected one skills row per agent"
    checks: [uninstall-skills]
  - id: "AC-10"
    text: "ari removes an ari 0.7 skill only where the skill sits and never through a link: a skill directory reached through a link into another agent's skills directory (.agents/skills linked to .claude/skills) or out of the repository or home directory is reported skipped with the reason 'it is reached through a link into another agent's skills or out of the scope, so ari leaves it' and nothing behind the link changes, while the agent that owns that directory still removes its skills; a SKILL.md that is itself a link loses only the link and its target keeps every byte; a skill directory reached through a link inside the scope loses ari's SKILL.md and the directory stays; --dry-run reports each case as the real run does"
    checks: [uninstall-skills]
  - id: "AC-11"
    text: "README.md, docs/reference.md, docs/design.md and packages/ariadne/AGENTS.md describe the three note sources and their usage errors, NoteFileUnreadable and NoteTextInvalid with their limits, and that file and standard input text meets every guard of argument text; --run-setup with its splitting, refusals, the replaced list, the trust rule (no trust is carried for a changed run.setup, a person trusts it), its InsideRun refusal, --dry-run and the --check hint; that ari install writes run.setup only with --run-setup, and that the upgrade note about a configuration with run covers it; the hooks-untracked and run-setup-untrusted warnings and where the guided install shows them; and the per-directory uninstall rows, the kept-directory detail and the link rules; a new documentation test asserts these texts, and the command drift test passes"
    checks: [docs]
  - id: "AC-12"
    text: "The locked install, note, privacy, legacy, trust, help and AGENTS.md block suites pass unchanged; install-planner.test.ts and install-apply.test.ts change only where their fixtures need the new fields, besides new tests; every new behaviour has a regression test that fails on the code before this task"
    checks: [unchanged, hooks-untracked]
checks:
  note-input:
    run: bun test packages/ariadne/tests/cli/note-input.test.ts --timeout 30000
    expect: pass
    timeout: 600
  setup-command:
    run: bun test packages/ariadne/tests/services/install-setup-command.test.ts --timeout 30000
    expect: pass
    timeout: 300
  run-setup:
    run: bun test packages/ariadne/tests/cli/install-run-setup.test.ts --timeout 30000
    expect: pass
    timeout: 600
  hooks-untracked:
    run: bun test packages/ariadne/tests/cli/install-untracked.test.ts packages/ariadne/tests/services/install-planner.test.ts packages/ariadne/tests/services/install-apply.test.ts --timeout 30000
    expect: pass
    timeout: 600
  uninstall-skills:
    run: bun test packages/ariadne/tests/cli/uninstall-skills.test.ts packages/ariadne/tests/cli/uninstall.test.ts --timeout 30000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/install-interactive.test.ts packages/ariadne/tests/cli/install-check.test.ts packages/ariadne/tests/cli/install-signing.test.ts packages/ariadne/tests/cli/install-summary.test.ts packages/ariadne/tests/cli/install-surface.test.ts packages/ariadne/tests/cli/install-setup.test.ts packages/ariadne/tests/cli/install-paths.test.ts packages/ariadne/tests/cli/install-opencode.test.ts packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/privacy-secrets.test.ts packages/ariadne/tests/cli/privacy-local-copies.test.ts packages/ariadne/tests/cli/memory-notes.test.ts packages/ariadne/tests/cli/legacy-integrations.test.ts packages/ariadne/tests/cli/trust-carry.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/services/trust.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/note-setup-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari note` takes its text only from its arguments, so a long or multi-line note has to survive shell quoting, and an agent that wrote a finding to a file has to paste it into a command line. `ari install` cannot write `run.setup`, so a repository's first unattended run needs a hand edit of `.ari/config.json`. `ari uninstall --skills` reports one row per agent whatever it removed, and it removes through links, so a skills directory that links to another agent's skills, or out of the repository, loses files that are not that agent's. A hooks file that ari writes while git neither tracks nor ignores it is read by every formatter and linter that walks the repository, and nothing says so.

This task adds `--file <path>` and `--stdin` to `ari note`: one text source only, a regular file only, at most 64 KiB, strict UTF-8, no control character but a tab or a line feed, CR LF turned into LF, and then every guard that argument text meets, the local-copy and private-data guards included, because the bytes reach the same committed files. It adds `ari install --run-setup <command>`, which splits one command into argv under POSIX quoting without a shell and refuses what only a shell could honour, because writing such a command as argv would run something else in every run worktree. The command is the caller's, not a preset, and ari cannot tell a person's install from an agent's, so the install never records trust for a changed `run.setup` and warns `run-setup-untrusted` until a person trusts it. While `ARI_RUN` is set it refuses with `InsideRun`, as `ari install --signing` does: `run.setup` starts in every run worktree and joins the trust subject, so an agent's edit inside a run would leave its task and every later run waiting for a person who is not there. It reports each ari 0.7 skill on its own row and removes it only where it sits, and it warns `hooks-untracked`. The design is `.ari/designs/take-note-text-from-a-file-or-stdin.md`.

A reviewer verifies it with the new tests: `tests/cli/note-input.test.ts` (sources, usage errors, file kinds, limits, encodings, control characters, and the local-copy and private-data refusals of file and standard input text), `tests/services/install-setup-command.test.ts` (a table of commands with their argv or refusal), `tests/cli/install-run-setup.test.ts` (bare and initialised installs, trust states through `ari approve --config --json`, the dry run, the check hint and the `InsideRun` refusal), `tests/cli/install-untracked.test.ts` (the JSON warnings and the guided ones through `tests/helpers/terminal.ts`), `tests/cli/uninstall-skills.test.ts` (rows, kept directories and links) and `tests/cli/note-setup-docs.test.ts`. Each fails on the code before this task. The locked install, note, privacy, legacy, trust, help and block suites pass unchanged; `uninstall.test.ts` changes only where it expected one skills row per agent, and `install-planner.test.ts` and `install-apply.test.ts` only where their fixtures need the new fields.
