# Register ari's session start at user scope with frozen guarded commands

## Problem

`ari install --scope user` (a later task) has to write ari's hooks into each agent's home: `~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.gemini/settings.json`, `~/.cursor/hooks.json` and `~/.copilot/hooks/ari.json`. Nothing can render those entries today:

- `hooks/install.ts` only knows project registrations. It derives them from `adapter.registrations`, builds the bare command `ari hook <agent> <event>`, and adds project-only fields: `onFailure: "block"` for Claude, `failClosed` for Cursor, `powershell` for Copilot, and `autoMemoryEnabled` as a Claude default.
- Its matcher owns every handler value that starts with `ari hook <agent> `. A user entry must never be taken for a project entry, or the reverse. `$HOME` can be a repository, and then one `settings.json` holds both scopes.
- Codex trusts a hook by the hash of its entry, so a user entry whose bytes drift between releases is silently skipped until the person reviews it again.
- Receipts are keyed by a path relative to a repository. User files live in several homes, so two agents' `settings.json` would collide.

The owner decided (O9) that user-level hooks register the session-start event only: the brief, the setup self-check and the update notice. Enforcement stays with project installs.

## Context

- `docs/agents-user-scope.md` (task 1) records the facts that this design relies on:
  - Claude, Gemini, Cursor and Copilot run the command string through a POSIX shell.
  - Codex runs it through the person's login shell (`$SHELL -lc`), so it gets `sh -c '<text>'`.
  - Copilot's session start has no person channel, and `preToolUse` fails closed on exit 127, which is why the command is guarded.
  - Gemini de-duplicates handlers by `name` and `command`.
  - Copilot reads every `*.json` in its hooks directory, so ari owns the whole of `hooks/ari.json`.
- `integrations/user-paths.ts` (the previous task) resolves `claudeHome`, `codexHome`, `geminiHome`, `cursorHome`, `copilotHome` and `userReceipts` from one environment.
- `integrations/managed-file.ts` installs and removes a `ManagedFile` with receipts. Its `install` and `remove` are pure text functions. Paths are `join(base, file)`, and the receipt key is `file`.
- `install.ts` merges entries with `json-edit.ts`, which keeps comments and indentation, and replaces a matching registration in place so a second install is byte-identical.
- `adapters.ts` and `types.ts` stay as they are. `HookAdapter["layout"]` and `HookRegistration` are already exported types.
- Knowledge consulted:
  - a-new-ari-install-target-kind: wiring a new install target into apply, self-check, commands and render belongs to the later install task, not this one. This task only provides the file and its text.
  - ari-s-agent-hooks-refuse-an: the hooks act on real files, so every test here runs in a fixture home and never touches the person's agent homes.

## Options

1. **Derive user entries from the project adapters.** Filter `adapter.registrations` to session start and reuse `adapter.handler`.
   - Cost: no new table.
   - Drawback: every project change (a timeout, a status message, a new field such as `onFailure`) silently changes the user bytes, which Codex then skips until reviewed.
   - Drawback: it carries the project-only fields that the user entries must not have.
2. **A frozen user table plus a copy of the merge code in `user-hooks.ts`.** The two copies of the merge logic would drift apart.
3. **A frozen user table, with `install.ts`'s merge generalised over a "hook set"** (chosen):
   - A hook set holds the file label, the layout, the registrations, the command per event, the ownership test and the entry builder.
   - The project entry points build the set from the adapter, so their output is unchanged.
   - `user-hooks.ts` builds its own set from the literal table.

## Decision

Option 3.

`install.ts`:

- New exported type `HookSet = { file, layout, registrations, command(event), owns(value), entry(registration) }`.
- New exports `hookSetText(set, before)`, `hookSetInText(set, text)` and `withoutHookSet(set, text)`.
- The private `withRegistrations`, `mergeEvent`, `managedEntry`, `withoutManaged`, `entryCommands` and `managedCommands` take a `HookSet` instead of a `HookAdapter`.
- A private `projectSet(adapter)` keeps the project command `ari hook <agent> <event>`, `owns = startsWith("ari hook <agent> ")`, and the adapter's handler.
- Every existing export keeps its signature and output.

`user-hooks.ts`:

- `UserAgent = "claude" | "codex" | "gemini" | "cursor" | "copilot"`, plus `USER_AGENTS` and an `isUserAgent` guard.
- `USER_REGISTRATIONS: Readonly<Record<UserAgent, HookRegistration>>`, written out literally, with one session-start row each and a 30-second timeout:
  - claude `SessionStart`, matcher `startup|resume|clear|compact|fork`;
  - codex the same;
  - gemini `SessionStart`, matcher `*`;
  - cursor `sessionStart`, no matcher;
  - copilot `sessionStart`, no matcher.
- `userHookCommand(agent)` gives `command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start`. For codex, the same text is wrapped as `sh -c '<text>'`; the text holds no single quote.
- Literal user handlers carry no `onFailure`, `failClosed`, `powershell` or defaults:
  - claude `{command, timeout: 30, type: "command"}`;
  - codex `{command, statusMessage: "ari session-start", timeout: 30, type: "command"}`;
  - gemini `{command, name: "ari-user-session-start", timeout: 30000, type: "command"}` (a name distinct from the project's `ari-session-start`);
  - cursor `{command, timeout: 30}`;
  - copilot `{bash: command, timeoutSec: 30, type: "command"}`.
- Layouts: claude, codex and gemini are grouped; cursor and copilot are flat, so `version: 1` is added.
- Ownership is `value.includes("ARI_HOOK_SCOPE=user exec ari hook <agent> ")`. It never matches a project value, which starts with `ari hook`, and a project test never matches a user value, which starts with `command -v` or `sh -c`. A later template bump is still recognised as ari's and replaced.
- `userHooksText(agent, before)` and `userHooksInText(agent, text)` are the text pair beside the project's `agentHooksText` and `hooksInText`.
- `userHookPath(agent, env)` resolves `claudeHome/settings.json`, `codexHome/hooks.json`, `geminiHome/settings.json`, `cursorHome/hooks.json` or `copilotHome/hooks/ari.json`. Its directory is made canonical with `canonicalPath`, and the last component is kept, so a symbolically linked settings file stays the managed path and writes go through the link.
- `userHooksFile(agent, env)` is a `ManagedFile`:
  - `base: "/"` and `file` set to that absolute path, so the receipt key is the absolute path and two agents' `settings.json` never collide;
  - `receipts: { directory: userReceipts(env), store: "user-hooks.json" }`;
  - `remove` strips the user entries, and for copilot returns `null` (delete) when no hook remains, because ari owns that file.

Tests (`tests/hooks/user-hooks.test.ts`), all on fixture homes:

- The command per agent, and that the table holds exactly one session-start row per agent.
- The literal rendered bytes per agent from an empty file. Banned keys are absent, and copilot holds `version` and `bash` only.
- A second render is unchanged. Comments and a foreign entry survive.
- Both scopes in one file, rendered and stripped in both orders, plus the 0.7 fixture texts for each agent.
- `installManagedFile` and `removeManagedFile` round trips:
  - an original file is restored byte for byte;
  - a created file is deleted;
  - a copilot file edited since install is deleted when no other hook remains;
  - the receipt key is the absolute path.

## Acceptance criteria

- AC-1: `USER_REGISTRATIONS` is a literal table with one session-start row per agent, and `userHookCommand` gives the guarded text, wrapped in `sh -c` for codex.
- AC-2: the rendered user bytes per agent match the literal text in the test. No banned key appears, copilot has `bash` only and `version: 1`, a re-render is unchanged, and comments survive.
- AC-3: the user and project matchers are disjoint on a file holding both, and on the 0.7 fixture texts.
- AC-4: `userHooksFile` is a `ManagedFile` at the agent's user hook path, with receipts in `user-hooks.json` keyed by the absolute path. It installs and removes byte for byte, and deletes an edited copilot file that holds no other hook.
- AC-5: the project entry points are unchanged, and the existing install, uninstall and hooks tests pass.

## Scope

- New: `src/services/hooks/user-hooks.ts` and `tests/hooks/user-hooks.test.ts`.
- Changed: `src/services/hooks/install.ts`. This is an internal generalisation; its exports and their output are unchanged, and three exports are added.
- Left alone:
  - `adapters.ts`, `types.ts` and the 0.7 fixtures (locked);
  - the install command, uninstall and doctor wiring, which belong to the later install and uninstall tasks;
  - the hook runtime that answers a user copy, which is the next task.
- No user-facing documentation changes: nothing installs these entries yet.

## Risks and open questions

- **Frozen bytes.** Any change to the table is a Codex re-review for every person, so the test pins the literal text. A deliberate bump must change the test too.
- **The timeout of 30 s.** It matches the project's session start. The setup self-check and update notice added later must stay within it, which the design's file-only probe and detached refresh ensure.
- **Deviation from the design:**
  - only session start is registered (owner decision O9);
  - the design's `user-adapters.ts` and the separate `UserNoticeAnswer` are folded into `user-hooks.ts`, because the notice answer belongs to the later setup-check task;
  - the design's snapshot file becomes literal expected text in the test, because the repository uses no snapshot files.
- **Copilot whole-file ownership.** A person who adds their own hook to `~/.copilot/hooks/ari.json` keeps it: removal deletes the file only when no other hook remains.
