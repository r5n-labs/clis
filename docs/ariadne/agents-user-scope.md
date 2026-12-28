# Agents at user scope

This page records how each agent that ari supports runs hooks from the person's home directory, and which user-level instruction and skill files it reads. `ari install --scope user` and the user-scope hook runtime are built on it. It was checked on 2026-12-21, and Antigravity CLI on 2026-12-28. A claim marked **unverified** could not be confirmed from the agent's documentation or source, and ari must not rely on it.

How each claim was checked:

- **Claude Code**: the official documentation, against Claude Code 2.1.353 installed on macOS.
- **Codex CLI**: the documentation and the `openai/codex` source at commit `9568d2fec9b1`, against codex-cli 0.178.0 installed on macOS.
- **Gemini CLI**: the documentation and the `google-gemini/gemini-cli` source at commit `153967b39552`, against gemini 0.74.1 installed on macOS.
- **Cursor**: the documentation only, because Cursor is not installed on the machine that checked it. `cursor.com/docs` now redirects to `docs.grok.com/build/agents-window`, which documents the Agents Window.
- **GitHub Copilot CLI**: the documentation only, because Copilot CLI is not installed on the machine that checked it.
- **Antigravity CLI**: the documentation, the hook guide and the changelog inside the binary, and experiments with agy 1.6.4 installed on macOS.

No session of the first five agents was started, and none of them ran a hook. agy ran hooks in sessions with a local program in the place of its model; no account and no model of Google was used.

## Summary

| Agent | User hook file | Command runs as | Layers | Person channel at session start |
|---|---|---|---|---|
| claude | `$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json` | `sh -c <command>` | merged; one identical handler runs once | `systemMessage` |
| codex | `$CODEX_HOME/hooks.json`, else `~/.codex/hooks.json` | `$SHELL -lc <command>`, else `/bin/sh -lc` | all run; the same command can run twice | `systemMessage` (a warning entry) |
| gemini | `$GEMINI_CLI_HOME/.gemini/settings.json`, else `~/.gemini/settings.json` | `bash -c <command>` | merged; de-duplicated by `name` and `command` | `systemMessage` |
| cursor | `~/.cursor/hooks.json` | a shell string, run in `~/.cursor/` | all run, responses merged | none documented |
| copilot | `$COPILOT_HOME/hooks/*.json`, else `~/.copilot/hooks/*.json` | the `bash` key; how it is run is **unverified** | all run | none (`additionalContext` only) |
| antigravity | `~/.gemini/config/hooks.json` | `sh -c <command>`, in the directory of the file | all run, also two hooks with the same name | `metadata.user_markdown` beside the context (**unverified**) |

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

## Antigravity CLI

Antigravity CLI (`agy`) is what Google moves the users of Gemini CLI to. Since 18 June 2026 Gemini CLI serves no personal account any more, be it free, AI Pro or AI Ultra; it goes on with paid API keys and with Standard and Enterprise licences. ari supports both.

What is marked **experiment** was seen in agy 1.6.4 on macOS, in a home directory made for it, without an account, and with a local program in the place of the model. So the hooks were run by agy itself, and no model of Google took part.

- **User hook file:** `~/.gemini/config/hooks.json` (documentation, experiment). The Antigravity App reads the same file (documentation). Other pages name `~/.gemini/antigravity-cli/hooks.json`: that is the older place. On its first start agy moves a file from there to `~/.gemini/config/`, over one that is there already, and leaves a symbolic link (experiment). No variable moves the directory: `GEMINI_CLI_HOME`, `GEMINI_DIR`, `ANTIGRAVITY_GEMINI_DIR` and `ANTIGRAVITY_APP_DATA_DIR` changed nothing (experiment).
- **Project hook file:** `.agents/hooks.json`, looked for from the working directory up to the repository root. The folders `.agent/`, `_agents/` and `_agent/` count as well (documentation, experiment). ari writes `.agents/hooks.json` only.
- **Format:** the file maps names to hooks, and each hook maps events to handlers. `PreToolUse` and `PostToolUse` hold groups of a `matcher` and `hooks`; the other events list their handlers directly.
- **Switching off:** `"enabled": false` in a hook switches off that name in every file, so one in the home reaches the project's hook of the same name and the other way round (experiment). ari therefore calls the project's hook `ari` and the person's hook `ari-user`.
- **Mistakes:** agy reads the file as plain JSON. A comment, a comma behind the last item, a member of the wrong type or a handler without a command, in any hook of the file, switches off every hook in it, and only a line in agy's log says so (experiment). ari refuses to write its hooks into such a file, and does not count hooks in one as set up.
- **Command execution:** `sh -c <command>` on macOS and Linux, in the directory of `hooks.json` (documentation, experiment). The directory of the session is `cwd` in the payload, which is empty without a workspace.
- **Layers:** every hook of every file runs, also when a user hook and a project hook have the same name and neither is switched off (experiment).
- **Session start:** once for a new conversation, and not again with `--continue` (experiment). The payload names no source. The text in `injectSteps[].systemMessage.systemMessage` reaches the model (experiment). `metadata.user_markdown` beside it does not reach the model (experiment); that the person sees it is what the guide inside agy says, and is **unverified**.
- **Tools:** a matcher is compared with the whole active name of a tool. The writing tools are `write_file` and `edit_file`, with the path in `Path`, and the shell is `run_command`, with the command in `CommandLine`. `write_to_file`, `replace_file_content` and `view_file` are retired names that match nothing.
- **Decisions:** `{"decision":"deny","reason":"…"}` stops the tool, also under `--dangerously-skip-permissions`, and the model gets the reason. `allow` grants nothing that the permissions of agy would refuse. `{"decision":"continue","reason":"…"}` at `Stop` keeps the agent working, ten times at most (all documentation and experiment).
- **Exit and timeout:** "execution failures are logged and ignored": a missing program, another exit code than 0, a timeout, or output that is not the expected JSON lets the tool run. The documentation asks a safety gate to print the refusal itself in that case. The default timeout is 30 seconds.
- **Subagents:** they run the same hooks with their own `conversationId`; `rootConversationId` names the conversation of the person (documentation, experiment).
- **Compaction:** there is no event before it.
- **Project hooks load:** always, where a session runs at all.
  - With `-p` they run in a folder that nobody has trusted (experiment).
  - In a terminal agy asks for trust when it starts, exits when the person declines, and keeps the answer in `trustedWorkspaces` of `~/.gemini/antigravity-cli/settings.json` (documentation). This is **unverified**, because the terminal interface asks for consent to its terms first, and nobody gave that for the check.
  - The Antigravity App reads the same files, and holds project hooks back in its Restricted Mode, while user hooks go on. ari supports the CLI, so the user copy steps aside there too and the session has no context until the person trusts the folder.
- **User instruction files:** `~/.gemini/AGENTS.md` and `~/.gemini/GEMINI.md`. In a repository it reads `AGENTS.md` and `GEMINI.md` from the working directory up to the root (documentation, experiment), so ari's block in `AGENTS.md` reaches it and it needs no file of its own.
- **User skills:** `~/.agents/skills/<name>/SKILL.md` and `~/.gemini/config/skills/<name>/SKILL.md`; the second wins (documentation; that both are read: experiment).
- **Who started a command:** `ANTIGRAVITY_AGENT=1` is set for the commands that agy runs (experiment). A hook does not get it.
- **Not checked:** a real model or account, the prompts of the terminal interface, `Stop` after a cancelled turn or an error (documentation only), Linux, Windows, the App and the IDE.
- **Sources:** https://antigravity.google/docs/hooks/, https://antigravity.google/docs/customization-discovery/, https://antigravity.google/docs/permissions/, https://antigravity.google/docs/workspace-trust/, https://antigravity.google/docs/cli/headless/, https://antigravity.google/docs/cli/modes/, https://antigravity.google/docs/cli/gcli-migration/, the hook guide and the changelog inside the binary of agy 1.6.4, and for Gemini CLI https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/ and https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals

## What ari takes from this

1. **Registration.** User hooks register session start only. The guarded command is `command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start`.
   - Claude, Gemini, Cursor, Copilot and Antigravity run that text through a POSIX shell.
   - Codex gets `sh -c '<the same text>'`, because Codex runs it through the person's login shell, which may be fish or nushell. The text holds no single quote.
2. **Codex re-review.** Codex skips a changed user entry until the person reviews it in `/hooks`. The registrations are frozen and pinned byte for byte, and a change to them is a deliberate bump.
3. **No de-duplication to rely on.** No agent merges a user copy into the project copy: Claude and Gemini de-duplicate only identical handlers, and Codex, Cursor, Copilot and Antigravity run every layer. The user copy must therefore step aside when the repository registers ari for the host, and when the host loads project hooks there:
   - Claude, Cursor and Copilot always load project hooks.
   - Codex loads them when `config.toml` marks the directory or the repository root `trusted`.
   - Gemini loads them when folder trust is off or the folder is trusted.
   - Antigravity loads them, unless the project's file or the person's switches off the name `ari`, or agy cannot read the project's file. The user copy answers there.
   - When ari cannot tell, it steps aside.
4. **Cursor as host.** Cursor runs a Claude user copy too, with its own payload. A payload with `workspace_roots` or `cursor_version` means Cursor is the host: ari reads the project from that payload and answers in Cursor's format. A project that registers ari for Claude counts as registered for Cursor and Copilot, because both import the repository's `.claude/settings.json`.
5. **Person channels.** Claude, Codex and Gemini have a person channel at session start (`systemMessage`). Antigravity has one by its own guide (`metadata.user_markdown`), and ari uses it: should it not work, the person misses a notice and nothing else. Cursor and Copilot have none.
6. **Skills.** `~/.claude/skills/<name>/SKILL.md` (under `CLAUDE_CONFIG_DIR` when set) is a verified user skill location for Claude Code. `~/.agents/skills/<name>/SKILL.md` is verified for Codex, Gemini and Antigravity, and documented for Copilot CLI. Cursor has no verified user skill location of its own.
