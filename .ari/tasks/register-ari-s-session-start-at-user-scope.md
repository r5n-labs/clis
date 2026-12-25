---
title: "Register ari's session start at user scope with frozen guarded commands"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/user-hooks.ts
  - packages/ariadne/src/services/hooks/install.ts
  - packages/ariadne/tests/hooks/user-hooks.test.ts
lock:
  - packages/ariadne/src/services/hooks/adapters.ts
  - packages/ariadne/src/services/hooks/types.ts
  - packages/ariadne/tests/fixtures/ari-0.7/hooks.ts
depends: []
criteria:
  - id: "AC-1"
    text: "src/services/hooks/user-hooks.ts exports USER_REGISTRATIONS, a constant table written out literally (not derived from any adapter's registrations) with exactly one session-start row for each of claude, codex, gemini, cursor and copilot, and userHookCommand(agent), which is exactly 'command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start' for claude, gemini, cursor and copilot, and that text wrapped as sh -c '<text>' for codex, as docs/agents-user-scope.md decides; tests/hooks/user-hooks.test.ts pins both"
    checks: [user]
  - id: "AC-2"
    text: "userHooksText(agent, null) renders, for every agent, exactly the bytes written out literally in the test; no user entry carries onFailure, failClosed, powershell or autoMemoryEnabled, the copilot file holds version 1 and a bash key only, and rendering an already rendered text again returns it unchanged while comments and other entries of the file survive"
    checks: [user]
  - id: "AC-3"
    text: "The user matcher and the project matcher are disjoint: in one file that holds both the project entries (agentHooksText) and the user entries, removing the user entries leaves the project entries byte for byte and the project removal leaves the user entries; userHooksInText is false for the project text and for the ari 0.7 fixture texts of every agent, and hooksInText is false for a user-only text"
    checks: [user]
  - id: "AC-4"
    text: "userHooksFile(agent, env) is a ManagedFile for the agent's user hook file (CLAUDE_CONFIG_DIR or ~/.claude/settings.json, CODEX_HOME or ~/.codex/hooks.json, GEMINI_CLI_HOME or ~/.gemini/settings.json, ~/.cursor/hooks.json, COPILOT_HOME or ~/.copilot/hooks/ari.json) whose receipts live in <home>/.ari/receipts/user-hooks.json keyed by the file's absolute path with its directory canonical; installManagedFile then removeManagedFile on a fixture home restores the original bytes, deletes a file ari created, and a copilot file edited since install is deleted when no other hook remains"
    checks: [user]
  - id: "AC-5"
    text: "Project hooks behave as before: install.ts's project entry points render and match exactly as they did, and the existing install, uninstall and hooks tests pass unchanged"
    checks: [project]
checks:
  user:
    run: bun test packages/ariadne/tests/hooks/user-hooks.test.ts --timeout 30000
    expect: pass
    timeout: 300
  project:
    run: bun test packages/ariadne/tests/cli/install.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/cli/legacy-integrations.test.ts packages/ariadne/tests/services/install-apply.test.ts --timeout 30000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The registrations that `ari install --scope user` (a later task) writes into each agent's home. Per the owner's decision, user-level hooks register the session-start event only: the brief, the setup self-check and the update notice. Enforcement (stop gate, edit guard, shell policy) stays with project installs, so the design's fail-open permission handling for user copies is not needed here.

Codex trusts a hook by the hash of its entry, so the user entries are a frozen, literal table pinned byte for byte by the test: any change to them is a deliberate bump that a person re-reviews in `/hooks`. The guarded command lets a missing `ari` on a GUI agent's PATH pass silently, and the `ARI_HOOK_SCOPE=user` marker is ignored by older ari versions, so a downgrade never blocks a session.

A reviewer verifies it with the checks, and by reading the two matchers side by side: the project matcher only owns values that start with `ari hook <agent> `, the user matcher only values that hold `ARI_HOOK_SCOPE=user exec ari hook <agent> `.
