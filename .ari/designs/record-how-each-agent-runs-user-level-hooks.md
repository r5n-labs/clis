# Record how each agent runs user-level hooks and skills

## Problem

`ari install --scope user` will register ari's session-start hook in each agent's user-level settings and install a Claude Code skill. Today ari knows only the project-level files of each agent (`src/services/hooks/adapters.ts`). Several facts that the user scope depends on are unknown or disputed:

- where each agent keeps user-level hooks;
- whether the command string runs through a shell, and which;
- whether a user copy and a project copy of ari both run, or are de-duplicated;
- whether the agent loads project hooks at all in an untrusted folder, and where it records that trust;
- which channel reaches the person at session start;
- where user skills and instruction files live.

A wrong guess here either runs ari twice per session, runs it not at all, or breaks the session with a non-POSIX shell. The spike records the facts with sources before any code depends on them.

## Context

- `src/services/hooks/adapters.ts` holds the project registrations, handler shapes and answer formats per agent; the user scope must not edit it.
- `src/services/hooks/install.ts` detects ari's project entries by the `ari hook <agent> ` prefix, so a user command must not start with that text.
- `doctor/auto-memory.ts` already honours `CLAUDE_CONFIG_DIR`, and `trust/record.ts` resolves the home through `HOME` first.
- Owner decisions for this work: user-level hooks are session start only (no user-level stop gate, edit guard or shell policy); a receipted global skill for Claude Code is installed beside them; other agents get a skill or guidance only where this spike verifies a real user-level location.
- Knowledge consulted:
  - the-command-drift-test-reads-every: the new page is not one of the documents that the drift test reads, but its text must still avoid sentences that start with `ari` followed by a lower-case word if it is ever added there.
  - ari-s-agent-hooks-refuse-an: hooks act on the person's real files, which is why the spike starts no agent and runs no hook through one.

## Options

1. **Documentation only.** Read each agent's official documentation and record what it says. Cheap, but Codex's documentation is silent on how the command runs and where trust lives, and Gemini's documentation contradicts its own source on the folder-trust default.
2. **Documentation plus public source at a named commit.** Where the documentation is silent or disputed, read the agent's source (`openai/codex` `codex-rs/hooks`, `codex-rs/config`; `google-gemini/gemini-cli` `packages/core/src/hooks`, `utils/trust.ts`, `utils/shell-utils.ts`, `config/storage.ts`) at a recorded commit. Costs more reading; Cursor and Copilot CLI publish no source, so they stay documentation only and say so.
3. **Live probes.** Start each agent with a throwaway home and a probe hook. Most precise, but it needs each agent's login and network, it can touch the person's real configuration, and Cursor and Copilot CLI are not installed here. Rejected.

## Decision

Option 2. The page `packages/ariadne/docs/agents-user-scope.md` names the date, the installed versions (Claude Code 2.1.353, codex-cli 0.178.0, gemini 0.74.1) and the source commits read, gives one section per agent with fixed fields (user hook file, command execution, layers, session start, exit and timeout, project hooks load, user instruction file, user skills, sources), and marks every claim it could not confirm as **unverified**. A closing section turns the record into the rules the code will follow:

- the guarded command `command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start`, which never starts with `ari hook`, so the project matcher cannot take it;
- `sh -c '<same text>'` for Codex, because `command_runner.rs` runs the person's `$SHELL -lc`, which may be fish or nushell;
- the yield rule: no agent de-duplicates a user copy against a project copy, so the user copy steps aside when the repository registers ari for the host and the host loads project hooks there (Codex: `config.toml` `[projects."<path>"] trust_level`; Gemini: environment overrides, `security.folderTrust.enabled`, `trustedFolders.json`), and steps aside when ari cannot tell;
- Cursor runs a Claude user copy too (its third-party import of `~/.claude/settings.json` is on by default), with a payload that has `workspace_roots` and no `cwd`, so a Cursor payload makes Cursor the host;
- person channels exist for Claude, Codex and Gemini (`systemMessage`), not for Cursor or Copilot;
- verified user skill locations: `~/.claude/skills/<name>/SKILL.md` (under `CLAUDE_CONFIG_DIR` when set) for Claude Code, `~/.agents/skills/<name>/SKILL.md` for Codex and Gemini, also documented for Copilot CLI.

`tests/cli/agents-user-scope-doc.test.ts` pins the structure: every agent section has every field and an https source, the hook-file variables are named, the settled questions are answered, unverified markers are present, and the closing section carries the command text.

## Acceptance criteria

- AC-1: the page has a section per agent with every field, the variable that moves each hook file, sources, and a header naming the date, versions or commits, and which agents rest on documentation only.
- AC-2: the page answers the Cursor import of `~/.claude/settings.json`, the Cursor CLI question (unverified), Codex hook trust by hash and its store, Codex project trust and its lookup, and Gemini folder trust with its file, levels, switch and environment overrides.
- AC-3: unverified claims are marked, and the closing section names the guarded command, the Codex `sh -c` wrapper, the yield rule, Cursor as host, the person channels and the verified skill locations.
- AC-4: the documentation test pins AC-1 to AC-3 and passes, the drift test passes, nothing under `packages/ariadne/src` changes, and no agent session or hook was run.

## Scope

- `packages/ariadne/docs/agents-user-scope.md` (new).
- `packages/ariadne/tests/cli/agents-user-scope-doc.test.ts` (new).

Nothing under `packages/ariadne/src` changes (locked). README, reference and design documents are updated by the later tasks that add the commands.

## Risks and open questions

- Agents change quickly; the record is dated and versioned, and doctor (a later task) reports when a user hook never ran, which catches a moved file.
- Cursor's documentation now lives at `docs.grok.com` and describes the Agents Window; whether `cursor-agent` loads `~/.cursor/hooks.json` stays unverified, so the user scope keeps Cursor opt-in.
- Gemini's documentation says folder trust is off by default while its source defaults it to on; the code will treat a missing setting as undecided and step aside.
- Copilot CLI's handling of the `bash` string is undocumented; the guarded command is plain POSIX shell, so bash or sh both run it.
- A Claude user copy that Cursor runs may need JSON on stdout (a forum report); the runtime answers in Cursor's format when the payload is Cursor's.
