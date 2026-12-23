---
title: "Answer a user-scope session start: step aside for project hooks and mark liveness"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/user-scope.ts
  - packages/ariadne/src/services/hooks/registry.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/tests/hooks/user-scope.test.ts
  - packages/ariadne/docs/design.md
lock:
  - packages/ariadne/src/services/hooks/adapters.ts
  - packages/ariadne/src/services/hooks/types.ts
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/hooks/user-hooks.ts
  - packages/ariadne/src/services/trust/record.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/cli/hooks.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "With ARI_HOOK_SCOPE=user, 'ari hook <agent> session-start' run as a subprocess in an initialised repository whose root registers ari's project hooks for that agent prints the agent's plain allow answer (no context), exits 0, and appends no journal entry, for each of claude, codex (trusted), gemini (trusted), cursor and copilot; a repository that registers ari for claude only makes cursor and copilot step aside too; a claude user copy that receives a payload with workspace_roots or cursor_version answers as Cursor (steps aside with '{}' where the repository registers claude, and otherwise gives Cursor's additional_context)"
    checks: [user]
  - id: "AC-2"
    text: "Where the host may skip project hooks the user copy does not step aside and gives the normal session start: a codex project registration with CODEX_HOME/config.toml that has no trusted entry for the directory or the repository root (or no config.toml at all) gives the context, and one that marks the root trust_level = \"trusted\" steps aside; gemini with GEMINI_CLI_TRUST_WORKSPACE=false or a DO_NOT_TRUST rule for the root in trustedFolders.json gives the context, while GEMINI_CLI_TRUST_WORKSPACE=true, security.folderTrust.enabled false in the user settings, or a TRUST_FOLDER or TRUST_PARENT rule steps aside; where ari cannot tell (an unreadable config.toml, a malformed settings file or no matching rule) it steps aside"
    checks: [user]
  - id: "AC-3"
    text: "In a git repository without .ari, a user copy's session start for every agent exits 0 with the agent's plain allow answer, a git shim first on the subprocess PATH records zero calls, and no file appears under the fixture HOME or in the repository"
    checks: [user]
  - id: "AC-4"
    text: "A user copy's session start in a governed repository (an ancestor holding .git and .ari) writes ~/.ari/seen.json as a JSON object mapping the host agent to an ISO time, also when it steps aside; a time younger than one hour is left byte for byte, an older one or an unreadable file is replaced, and a failure to write it (~/.ari is a file) leaves the answer unchanged; a project hook (no ARI_HOOK_SCOPE) never writes it"
    checks: [user]
  - id: "AC-5"
    text: "With no ARI_HOOK_SCOPE, every existing hooks test passes unchanged, MISSING_STATE included; session-start.ts changes only by exporting repositoryRootOf and ariStateAbove"
    checks: [hooks]
  - id: "AC-6"
    text: "docs/design.md has a 'User-scope hooks' section that describes the session-start-only registration, the ARI_HOOK_SCOPE marker, the step-aside rule with the Codex and Gemini trust reads, the Cursor payload, the liveness marker and that user hooks start no git process where no .ari exists; the command-drift test passes"
    checks: [docs]
checks:
  user:
    run: bun test packages/ariadne/tests/hooks/user-scope.test.ts --timeout 30000
    expect: pass
    timeout: 900
  hooks:
    run: bun test packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/projects-git-free.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  docs:
    run: grep -q "^### User-scope hooks" packages/ariadne/docs/design.md && bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The runtime half of the user-scope session start. A user copy is the session-start hook registered in an agent's home (previous task); it runs in every repository the person opens and marks itself with `ARI_HOOK_SCOPE=user`.

Where the repository also registers ari's project hooks, and the host agent loads them there, the project copy already answers, so the user copy steps aside instead of giving the context twice. Claude Code, Cursor and Copilot always load project hooks; Codex only in a project its `config.toml` trusts, and Gemini only in a trusted folder, so for those two ari reads the trust stores that `docs/agents-user-scope.md` records and steps aside only when the host will run the project copy, or when it cannot tell. Cursor runs a Claude user copy with its own payload, so the payload decides the host.

A liveness marker in `~/.ari/seen.json` lets doctor (a later task) tell whether an agent ever ran the user hooks, for example a GUI agent whose PATH has no ari.

Owner decision O9 removes the design's other parts of this task: user hooks register session start only, so there is no fail-open handling for permission events and no cross-repository edit case at user scope. A reviewer verifies it with the checks, and by reading the step-aside rule against the trust facts in `docs/agents-user-scope.md`.
