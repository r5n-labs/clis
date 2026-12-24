# Answer a user-scope session start: step aside for project hooks and mark liveness

## Problem

The previous task renders a session-start hook for each agent's home. Its command runs `ARI_HOOK_SCOPE=user exec ari hook <agent> session-start` in every repository the person opens. Today `ari hook` ignores the marker and answers like a project hook, which causes three problems:

- **Double answers.** In a repository that also registers ari's project hooks, both copies run, because no agent merges a user handler into a different project handler (`docs/agents-user-scope.md`, "No de-duplication to rely on"). The agent then gets the context pack, the next action and the rules twice. Codex and Gemini load project hooks only in trusted projects, though. There, stepping aside blindly would leave the session with no ari context at all.
- **Cursor.** Cursor imports `~/.claude/settings.json`, so the Claude user copy also runs in Cursor. It then receives Cursor's payload (`workspace_roots`, no `cwd`, run from `~/.cursor/`) and answers in Claude's format, which Cursor does not read.
- **Liveness.** A GUI agent whose PATH has no `ari` passes the `command -v` guard silently. Nothing records whether an agent ever ran the user hooks, so doctor (a later task) cannot warn about it.

## Context

- `registry.ts` `respondToHook(agent, event, stdin, cwd)` parses the payload with the adapter and calls `evaluateHook`. A throw on a non-permission event already allows with a warning.
- `session-start.ts` already walks the file system for the repository root (`repositoryRootOf`) and for a governing `.git` with `.ari` (`ariStateAbove`). Both are private today.
- `install.ts` `agentHooksInstalled(root, adapter)` tells whether a repository registers ari's project hooks for an agent.
- The previous foundations task made `projects.ts` start no git process when no ancestor holds `.git` and `.ari`. A user copy in such a repository therefore costs no git process.
- `integrations/user-paths.ts` resolves `codexHome`, `geminiHome` and `userState` from the environment.
- The trust stores recorded in `docs/agents-user-scope.md`:
  - **Codex:** `$CODEX_HOME/config.toml` `[projects."<path>"] trust_level = "trusted"`. The working directory's keys are tried before the repository root's, and the canonical spelling before the original.
  - **Gemini, environment:** `GEMINI_CLI_TRUST_WORKSPACE` (`true` or `false`) and `GEMINI_RESTRICTED_MODE=true`.
  - **Gemini, settings:** `security.folderTrust.enabled: false` in the user settings trusts every folder.
  - **Gemini, rules:** otherwise `trustedFolders.json` (or `GEMINI_CLI_TRUSTED_FOLDERS_PATH`) holds `TRUST_FOLDER`, `TRUST_PARENT` and `DO_NOT_TRUST` rules, and the longest matching rule wins; no rule means undecided.
- Bun parses TOML natively (`Bun.TOML.parse`), so no dependency is needed.
- Knowledge consulted:
  - ari-s-agent-hooks-refuse-an: the hooks act on real files. Every test runs with `HOME`, `CODEX_HOME` and the Gemini variables pointed into its fixture, and none touches the person's homes.
  - the-command-drift-test-reads-every: the new design section must not start a quoted span with "ari" followed by a lower-case word that is not a command.

## Options

1. **A once-marker shared by both copies.** Whichever copy runs first answers, and the other sees the marker and stays quiet.
   - Drawback: it needs a write on every session start in every repository.
   - Drawback: it races when the agent runs hooks in parallel, and a stale marker can silence the only copy. The final design rejected it.
2. **Never step aside; let the project copy step aside instead.** The project copy cannot see whether a user copy will run, because the user hook may be missing from the PATH or not yet reviewed in Codex. The session would then get nothing.
3. **The user copy steps aside when the repository registers ari for the host, and the host loads project hooks there** (chosen). It is a file-only check. Where ari cannot read the host's trust it steps aside, which risks no context rather than a double answer, as the design's owner default says; doctor will warn later.

## Decision

Option 3, in a new `hooks/user-scope.ts`:

- `userScope(env)`: true when `env.ARI_HOOK_SCOPE === "user"`.
- `userHost(adapter, payload)`: the Cursor adapter when the payload has `workspace_roots` or `cursor_version`, else `adapter`.
- `stepsAside(host, cwd, env)`:
  - The root comes from `repositoryRootOf(canonicalPath(cwd))`. With no root, the copy does not step aside.
  - The readers are `[host]`, plus claude when the host is cursor or copilot.
  - The copy steps aside when some reader's project hooks are installed at the root (`agentHooksInstalled`; a malformed file counts as not installed) and `projectHooksLoad(host, cwd, root, env)` is not `"no"`.
- `projectHooksLoad` returns `"yes" | "no" | "unknown"`:
  - claude, cursor and copilot: `"yes"`.
  - codex: read `codexHome(env)/config.toml`.
    - A missing file gives `"no"`, and one that fails to parse gives `"unknown"`.
    - Otherwise the first `projects` entry among `[cwd, root]` (each canonical, then as given) decides: `trusted` gives `"yes"`, anything else `"no"`.
    - No entry gives `"no"`.
  - gemini, in order:
    - `GEMINI_CLI_TRUST_WORKSPACE=false` or `GEMINI_RESTRICTED_MODE=true` gives `"no"`;
    - `GEMINI_CLI_TRUST_WORKSPACE=true` gives `"yes"`;
    - user settings `security.folderTrust.enabled === false` gives `"yes"`, and malformed settings give `"unknown"`;
    - otherwise the rules file: the longest rule whose effective path (the rule's path, or its parent for `TRUST_PARENT`, each canonical) contains `cwd` decides, `DO_NOT_TRUST` giving `"no"` and the others `"yes"`;
    - no rule, a missing file or an unreadable one gives `"unknown"`.
- `markSeen(host, cwd, env, now = new Date())`:
  - It runs only when `ariStateAbove(canonicalPath(cwd))`.
  - It reads `userState(env)/seen.json`, validated with banditypes `record(string())`; an unreadable file counts as empty.
  - It writes `{...seen, [host]: now.toISOString()}` atomically when the host's time is missing, unparsable or at least an hour old.
  - Errors are swallowed: the file is a lossy hint, and the write takes no lock.

`registry.ts` `respondToHook(agent, event, stdin, cwd, env = process.env)`:

- When `userScope(env)` and the event is `session-start`, the host is `userHost(adapter, payload)`. The input is parsed with the host's adapter, `markSeen` runs, and when `stepsAside` holds the response is the host's allow answer with no warning, so `evaluateHook` and its journal entry never run.
- Otherwise it evaluates with the host as before. Every other path is unchanged.

`session-start.ts` gains only `export` on `repositoryRootOf` and `ariStateAbove`.

`docs/design.md` gains a `### User-scope hooks` section after the session brief.

Tests (`tests/hooks/user-scope.test.ts`) run `ari hook` as a subprocess with `ARI_HOOK_SCOPE=user`:

- Project registrations are written with `agentHooksText`, and journal lines are counted before and after.
- Step aside per agent, and for cursor and copilot through claude's registration.
- The Cursor payload, with `workspace_roots` and with `cursor_version`.
- Codex trust with no file, an untrusted entry, a trusted root and an unparsable file.
- Gemini trust with each variable, the settings switch, each rule kind and no rule.
- A repository without `.ari`: a git shim, and a file listing of the fixture before and after.
- `seen.json`: fresh, old, corrupt, `~/.ari` as a file, and a project hook.

## Acceptance criteria

- AC-1: a user copy steps aside with the host's allow answer and no journal entry where the repository registers ari for the host, or for claude when the host is cursor or copilot. A Cursor payload makes Cursor the host.
- AC-2: Codex and Gemini trust decide whether the user copy steps aside. An untrusted host gets the normal session start, and undecided trust steps aside.
- AC-3: in a repository without `.ari`, a user copy allows with no context, no file and zero git calls.
- AC-4: `seen.json` records the host at most once an hour in governed repositories, survives a corrupt file, never breaks the answer, and is never written by a project hook.
- AC-5: without the marker, the existing hooks tests pass unchanged, and `session-start.ts` changes only by two exports.
- AC-6: `docs/design.md` documents the user-scope hooks, and command drift passes.

## Scope

- New: `src/services/hooks/user-scope.ts` and `tests/hooks/user-scope.test.ts`.
- Changed:
  - `registry.ts` (the scope branch and an `env` parameter with a default);
  - `session-start.ts` (two exports);
  - `docs/design.md` (one section).
- Left alone:
  - `adapters.ts`, `types.ts`, `policy.ts` and `user-hooks.ts` (locked);
  - the existing session-start and hooks tests (locked, and they must pass unchanged);
  - the setup line, the person notice and the trust-limited context at user scope, which belong to the later setup-check task;
  - doctor's use of `seen.json`.
- Dropped by owner decision O9: fail-open for permission events and the cross-repository edit case at user scope, because user hooks register session start only.

## Risks and open questions

- **Undecided trust steps aside.** A Gemini user who never answered the trust prompt gets no ari context from the user copy in a repository that registers Gemini's project hooks, and Gemini also skips those project hooks. This is the design's owner default. Doctor's warning arrives with the later doctor task.
- **Codex key spelling.** Codex may store the path with a trailing slash or in another normalised form. ari tries the canonical and the given spelling of the directory and of the root, which covers what the Codex source does. A miss reads as untrusted, so the result is a double answer, never silence.
- **Concurrent writes to `seen.json`.** Two sessions can race and one time is lost. The marker is a hint read in days, so no lock is taken; the atomic write keeps the file whole.
- **Inside `ari run`.** A user copy in a run worktree behaves the same way: it steps aside where the worktree registers ari, and writes `seen.json`. That is harmless, and the setup-check task decides what notices a run sees.
