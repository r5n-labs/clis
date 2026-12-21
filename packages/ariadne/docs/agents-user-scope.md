# Agents at user scope

This page records how each agent that ari supports runs hooks from the person's home directory, and which user-level instruction and skill files it reads. `ari install --scope user` and the user-scope hook runtime are built on it. It was checked on 2026-12-21. A claim marked **unverified** could not be confirmed from the agent's documentation or source, and ari must not rely on it.

How each claim was checked:

- **Claude Code**: the official documentation, against Claude Code 2.1.353 installed on macOS.
- **Codex CLI**: the documentation and the `openai/codex` source at commit `9568d2fec9b1`, against codex-cli 0.178.0 installed on macOS.
- **Gemini CLI**: the documentation and the `google-gemini/gemini-cli` source at commit `153967b39552`, against gemini 0.74.1 installed on macOS.
- **Cursor**: the documentation only, because Cursor is not installed on the machine that checked it. `cursor.com/docs` now redirects to `docs.grok.com/build/agents-window`, which documents the Agents Window.
- **GitHub Copilot CLI**: the documentation only, because Copilot CLI is not installed on the machine that checked it.

No agent session was started, and no hook was run by an agent.

## Summary

| Agent | User hook file | Command runs as | Layers | Person channel at session start |
|---|---|---|---|---|
| claude | `$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json` | `sh -c <command>` | merged; one identical handler runs once | `systemMessage` |
| codex | `$CODEX_HOME/hooks.json`, else `~/.codex/hooks.json` | `$SHELL -lc <command>`, else `/bin/sh -lc` | all run; the same command can run twice | `systemMessage` (a warning entry) |
| gemini | `$GEMINI_CLI_HOME/.gemini/settings.json`, else `~/.gemini/settings.json` | `bash -c <command>` | merged; de-duplicated by `name` and `command` | `systemMessage` |
| cursor | `~/.cursor/hooks.json` | a shell string, run in `~/.cursor/` | all run, responses merged | none documented |
| copilot | `$COPILOT_HOME/hooks/*.json`, else `~/.copilot/hooks/*.json` | the `bash` key; how it is run is **unverified** | all run | none (`additionalContext` only) |

## Claude Code

- **User hook file:** `~/.claude/settings.json`. When `CLAUDE_CONFIG_DIR` is set, every `~/.claude` path, `settings.json` and `skills/` included, lives under that directory. An open report (anthropics/claude-code#36172, Claude Code 2.1.79) says skills under `$CLAUDE_CONFIG_DIR/skills` were not found; it is not confirmed.
- **Command execution:** a `command` without `args` "is passed to a shell: `sh -c` on macOS and Linux". With `args`, it runs as argv without a shell.
- **Layers:** "Hook entries merge across settings levels rather than replacing each other", and "If you define the same handler in more than one settings file, it runs once." The user command differs from the project command, so both run when both are installed.
- **Session start:** the matcher values are `startup`, `resume`, `clear`, `compact` and `fork`. Plain stdout becomes context for the model. `additionalContext` goes at the start of the conversation. `systemMessage` is a "warning message shown to the user", so it is the person channel.
- **Exit and timeout:** a SessionStart hook cannot block. Exit 2 shows stderr to the person and the session goes on. Another non-zero exit is a non-blocking error. A timed-out hook is cancelled and its output discarded. The default timeout is 600 seconds.
- **Project hooks load:** always; Claude Code has no project trust gate for hooks.
- **User instruction file:** `~/.claude/CLAUDE.md` (under `CLAUDE_CONFIG_DIR` when set).
- **User skills:** `~/.claude/skills/<name>/SKILL.md`, in every project on the machine. Only the `description` is loaded up front, and the listing truncates it at 1,536 characters; the body loads when the skill is used. A personal skill wins over a project skill with the same name.
- **Sources:** https://code.claude.com/docs/en/hooks, https://code.claude.com/docs/en/skills, https://code.claude.com/docs/en/claude-directory

## Codex CLI

- **User hook file:** `$CODEX_HOME/hooks.json`, else `~/.codex/hooks.json`. Hooks can also sit inline in `config.toml`, with a warning when one layer has both.
- **Command execution:** `codex-rs/hooks/src/engine/command_runner.rs` `build_command` runs the person's `$SHELL` (else `/bin/sh`) with `-lc <command>`. This is a login shell of the person's choice, which may not be a POSIX shell (fish, nushell).
- **Layers:** "Matching hooks from multiple files all run." Codex does not de-duplicate: "If two files register the same command for an event, Codex can run it twice."
- **Hook trust:** trust follows the hook's hash. "Codex records trust against the hook's current hash", so a new or changed hook is skipped until the person reviews it in `/hooks`. The trust state is kept in the user layer's `config.toml` under `[hooks.state."<key>"]` as `trusted_hash` (`codex-rs/hooks/src/config_rules.rs`, `HookStateToml`). Any byte change to ari's user entry needs a new review.
- **Session start:** the matcher values are `startup`, `resume`, `clear`, `compact` and `fork`. Plain stdout and `additionalContext` become developer context. `systemMessage` becomes a `Warning` entry, "surfaced as a warning in the UI or event stream" (`codex-rs/hooks/src/events/session_start.rs`).
- **Exit and timeout:** a non-zero exit at session start marks the run failed with "hook exited with code N", and the session goes on. A timeout reports "hook timed out after Ns". The default timeout is 600 seconds.
- **Project hooks load:** only from trusted project layers. In an untrusted project, Codex still loads the user and system hooks. Project trust is `$CODEX_HOME/config.toml` `[projects."<path>"] trust_level = "trusted"`. The lookup tries the working directory's keys before the repository root's, and a canonical spelling before the original (`codex-rs/config/src/project_trust.rs`).
- **User instruction file:** `$CODEX_HOME/AGENTS.override.md` when present and not empty, else `$CODEX_HOME/AGENTS.md`.
- **User skills:** `$HOME/.agents/skills/<name>/SKILL.md`, which needs `name` and `description`. Codex follows symbolic links there. The older `~/.codex/skills` location appears only in third-party pages, so it is **unverified**.
- **Sources:** https://learn.chatgpt.com/docs/hooks.md, https://developers.openai.com/codex/guides/agents-md, https://developers.openai.com/codex/skills, https://github.com/openai/codex/tree/9568d2fec9b1453ab99366ab4a36a87ef70f558c/codex-rs

## Gemini CLI

- **User hook file:** `~/.gemini/settings.json`. Gemini's own home helper reads `GEMINI_CLI_HOME` before `os.homedir()` (`packages/core/src/utils/paths.ts`), so the file is `$GEMINI_CLI_HOME/.gemini/settings.json` when that variable is set.
- **Command execution:** `getShellConfiguration` returns `bash -c` on macOS and Linux (`packages/core/src/utils/shell-utils.ts`), and the hook runner spawns it with `shell: false`.
- **Layers:** project, user and system settings, then extensions, are merged. The hook planner de-duplicates entries whose key `<name>:<command>` is identical (`hookPlanner.ts`, `getHookKey`). A user entry with a different command runs beside the project one.
- **Session start:** it fires on startup, resume and clear, never on compression. Lifecycle matchers are exact strings, and `*` matches all. `hookSpecificOutput.additionalContext` reaches the model. `systemMessage` is "Displayed immediately to the user in the terminal" and "Shown at the start of the session". Stdout that is not JSON is treated as a `systemMessage`.
- **Exit and timeout:** exit 0 parses stdout as JSON. Exit 2 aborts the action. Another code is a "Non-fatal failure. A warning is shown". The default timeout is 60000 ms; what a timeout does is **unverified**.
- **Project hooks load:** only in a trusted folder. `hookRegistry.ts` logs "Project hooks disabled because the folder is not trusted."
  - Trust is off when `GEMINI_CLI_TRUST_WORKSPACE` is `false` or `GEMINI_RESTRICTED_MODE` is `true`, and on when `GEMINI_CLI_TRUST_WORKSPACE` is `true`.
  - Otherwise, `security.folderTrust.enabled: false` in the settings trusts every folder. The documentation says the feature is off by default, but the source defaults it to on (`?? true` in `packages/cli/src/config/trustedFolders.ts`), so a missing key decides nothing.
  - With the feature on, `~/.gemini/trustedFolders.json` (or `GEMINI_CLI_TRUSTED_FOLDERS_PATH`) maps paths to `TRUST_FOLDER`, `TRUST_PARENT` or `DO_NOT_TRUST`. The longest matching rule wins, after real paths are resolved, and `TRUST_PARENT` applies to the rule's parent (`packages/core/src/utils/trust.ts`).
  - No matching rule leaves trust undecided.
  - Gemini also fingerprints project hooks, and warns once about a new or changed one.
- **User instruction file:** `~/.gemini/GEMINI.md`. Its name follows `context.fileName` when that is set.
- **User skills:** `~/.gemini/skills/<name>/SKILL.md` and `~/.agents/skills/<name>/SKILL.md`. Within the user tier, the `.agents/skills` alias wins.
- **Sources:** https://geminicli.com/docs/hooks/, https://github.com/google-gemini/gemini-cli/blob/153967b395520a79fb9c1839eaa47c0fb73764c0/docs/hooks/reference.md, https://github.com/google-gemini/gemini-cli/blob/153967b395520a79fb9c1839eaa47c0fb73764c0/docs/cli/trusted-folders.md, https://github.com/google-gemini/gemini-cli/blob/153967b395520a79fb9c1839eaa47c0fb73764c0/docs/cli/skills.md, https://geminicli.com/docs/cli/gemini-md/

## Cursor

- **User hook file:** `~/.cursor/hooks.json`. Enterprise, team and project files exist too, and "All matching hooks from every source run". The documentation does not say whether the Cursor CLI (`cursor-agent`) loads the user file, so that is **unverified**. The Terminal UI uses different files under `.grok/hooks/`.
- **Claude Code import:** Cursor loads hooks from `.claude/settings.local.json`, `.claude/settings.json` and `~/.claude/settings.json`, ranked below Cursor's own files. The setting "Include Third-Party Plugins, Skills, and Other Configs" is "on by default", and `SessionStart` maps to `sessionStart`. A Claude user copy therefore also runs in Cursor, with Cursor's payload: `workspace_roots`, and no `cwd`. Forum reports say Cursor rejects SessionStart stdout that is not JSON, and that some versions never ran the imported hooks; both are **unverified**.
- **Command execution:** the command is "a shell string, an absolute path, or a relative path". User hooks run in `~/.cursor/`, never in the project, so ari must take the project from the payload's `workspace_roots`.
- **Session start:** the input carries `session_id`, `is_background_agent` and `composer_mode`. The output takes `env` and `additional_context`; `user_message` is accepted but not enforced. The hook is fire-and-forget. No person channel is documented.
- **Exit and timeout:** exit 0 uses the JSON output, exit 2 blocks, and another code fails open. `failClosed` defaults to false. The default timeout is the platform's.
- **Project hooks load:** always.
- **User instruction file:** none documented as a file; user rules live in the settings UI.
- **User skills:** **unverified** beyond the third-party import of Claude Code's skills.
- **Sources:** https://docs.grok.com/build/agents-window/hooks, https://docs.grok.com/build/agents-window/reference/third-party-hooks.md, https://forum.cursor.com/t/gaps-in-claude-code-sessionstart-support/153739

## GitHub Copilot CLI

- **User hook file:** any `*.json` in `$COPILOT_HOME/hooks/`, else `~/.copilot/hooks/`. Hooks can also sit inline under `hooks` in `~/.copilot/settings.json`. Each file holds `version: 1` and a `hooks` object.
- **Claude Code import:** Copilot reads the repository's `.claude/settings.json` and `.claude/settings.local.json`. The documentation does not mention `~/.claude/settings.json`, so reading it is **unverified**.
- **Command execution:** a handler holds `bash`, `powershell` or the cross-platform `command`, plus `cwd`, `env` and `timeoutSec`. `exec` and `args` run without a shell. How the `bash` string is started is **unverified**.
- **Layers:** policy, user, project, then plugins; "all hook entries from all sources are run".
- **Session start:** the input carries `sessionId`, `timestamp`, `cwd`, `source` and `initialPrompt`. "Only `additionalContext` is consumed for `sessionStart`", so there is no person channel.
- **Exit and timeout:** exit 2 is a warning whose stderr reaches the person. Another non-zero exit is logged and the run goes on, except for `preToolUse`, which fails closed. A timeout fails open for every event. The default timeout is 30 seconds.
- **Project hooks load:** always.
- **User instruction file:** `$COPILOT_HOME/copilot-instructions.md`, else `~/.copilot/copilot-instructions.md`.
- **User skills:** `~/.copilot/skills/<name>/SKILL.md` and `~/.agents/skills/<name>/SKILL.md`. A project skill wins over a personal one with the same name.
- **Sources:** https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-hooks-reference, https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference, https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills

## What ari takes from this

1. **Registration.** User hooks register session start only. The guarded command is `command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start`.
   - Claude, Gemini, Cursor and Copilot run that text through a POSIX shell.
   - Codex gets `sh -c '<the same text>'`, because Codex runs it through the person's login shell, which may be fish or nushell. The text holds no single quote.
2. **Codex re-review.** Codex skips a changed user entry until the person reviews it in `/hooks`. The registrations are frozen and pinned byte for byte, and a change to them is a deliberate bump.
3. **No de-duplication to rely on.** No agent merges a user copy into the project copy: Claude and Gemini de-duplicate only identical handlers, and Codex, Cursor and Copilot run every layer. The user copy must therefore step aside when the repository registers ari for the host, and when the host loads project hooks there:
   - Claude, Cursor and Copilot always load project hooks.
   - Codex loads them when `config.toml` marks the directory or the repository root `trusted`.
   - Gemini loads them when folder trust is off or the folder is trusted.
   - When ari cannot tell, it steps aside.
4. **Cursor as host.** Cursor runs a Claude user copy too, with its own payload. A payload with `workspace_roots` or `cursor_version` means Cursor is the host: ari reads the project from that payload and answers in Cursor's format. A project that registers ari for Claude counts as registered for Cursor and Copilot, because both import the repository's `.claude/settings.json`.
5. **Person channels.** Claude, Codex and Gemini have a person channel at session start (`systemMessage`). Cursor and Copilot have none.
6. **Skills.** `~/.claude/skills/<name>/SKILL.md` (under `CLAUDE_CONFIG_DIR` when set) is a verified user skill location for Claude Code. `~/.agents/skills/<name>/SKILL.md` is verified for Codex and Gemini, and documented for Copilot CLI. Cursor has no verified user skill location of its own.
