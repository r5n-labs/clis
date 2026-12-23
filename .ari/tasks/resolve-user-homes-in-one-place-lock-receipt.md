---
title: "Resolve user homes in one place, lock receipt writes and start no git without .ari"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/integrations/user-paths.ts
  - packages/ariadne/src/services/integrations/scope.ts
  - packages/ariadne/src/services/hooks/install-receipt.ts
  - packages/ariadne/src/services/hooks/projects.ts
  - packages/ariadne/tests/services/user-paths.test.ts
  - packages/ariadne/tests/hooks/projects-git-free.test.ts
  - packages/ariadne/tests/helpers/cli.ts
  - test-setup.ts
lock:
  - packages/ariadne/src/services/hooks/adapters.ts
  - packages/ariadne/src/services/hooks/types.ts
  - packages/ariadne/src/services/hooks/policy.ts
  - packages/ariadne/src/services/trust/record.ts
depends: []
criteria:
  - id: "AC-1"
    text: "src/services/integrations/user-paths.ts exports userHome(env), which returns env.HOME when it is a non-empty string and os.homedir() otherwise, and the agent homes claudeHome (CLAUDE_CONFIG_DIR, else <home>/.claude), codexHome (CODEX_HOME, else <home>/.codex), geminiHome (<GEMINI_CLI_HOME, else home>/.gemini, as the spike in docs/agents-user-scope.md records), cursorHome (<home>/.cursor), copilotHome (COPILOT_HOME, else <home>/.copilot), plus userState (<home>/.ari) and userReceipts (<home>/.ari/receipts); an empty variable counts as unset and a relative one is resolved to an absolute path; tests/services/user-paths.test.ts pins each, and with HOME, CLAUDE_CONFIG_DIR, CODEX_HOME, GEMINI_CLI_HOME and COPILOT_HOME each pointing into one fixture directory, no resolved path lies outside it"
    checks: [paths]
  - id: "AC-2"
    text: "scopeBase('user') in src/services/integrations/scope.ts resolves its base and receipts through userHome and userReceipts (a test with a fixture HOME that differs from os.homedir() shows it), and project scope is unchanged"
    checks: [paths, uninstall]
  - id: "AC-3"
    text: "writeReceipt in src/services/hooks/install-receipt.ts does its read-modify-write of the store under core withFileLock on the store path, creating the receipts directory first; a test starts four bun processes that each write 40 distinct keys to one store at the same time and finds all 160 keys afterwards (on the code before this change the same test loses keys), and every existing install and uninstall test passes"
    checks: [paths, install, uninstall]
  - id: "AC-4"
    text: "projectFinder's governing lookup in src/services/hooks/projects.ts first walks the ancestors with existsSync only and returns no project, before any git process, when no ancestor directory holds both .git and .ari; tests/hooks/projects-git-free.test.ts runs 'ari hook claude after-tool', 'ari hook claude before-shell' and 'ari hook claude session-start' as subprocesses in a git repository without .ari with a git shim first on the subprocess PATH, and the shim records zero calls while each allows (exit 0, empty stdout); in a repository with .ari the same shim records calls and before-edit of a locked file is still denied; tests/hooks/projects.test.ts and tests/cli/hooks.test.ts pass unchanged"
    checks: [gitfree, hooks]
  - id: "AC-5"
    text: "cliEnv in tests/helpers/cli.ts strips CODEX_HOME, COPILOT_HOME, GEMINI_CLI_HOME and ARI_HOOK_SCOPE from the inherited environment and sets ARI_UPDATE_CHECK=0; the root test-setup.ts sets process.env.ARI_UPDATE_CHECK to 0 and deletes ARI_HOOK_SCOPE; a test asserts what cliEnv returns for a repository whose environment carries those variables"
    checks: [paths]
checks:
  paths:
    run: bun test packages/ariadne/tests/services/user-paths.test.ts --timeout 30000
    expect: pass
    timeout: 300
  gitfree:
    run: bun test packages/ariadne/tests/hooks/projects-git-free.test.ts --timeout 30000
    expect: pass
    timeout: 300
  hooks:
    run: bun test packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/cli/hooks.test.ts packages/ariadne/tests/hooks/session-start.test.ts --timeout 30000
    expect: pass
    timeout: 900
  install:
    run: bun test packages/ariadne/tests/services/install-apply.test.ts packages/ariadne/tests/cli/install.test.ts --timeout 30000
    expect: pass
    timeout: 900
  uninstall:
    run: bun test packages/ariadne/tests/cli/uninstall.test.ts --timeout 30000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne test-setup.ts
  - bun run lint:size
budget:
  attempts: 4
---
The first code task of ari's user scope (`docs/agents-user-scope.md` records the facts it rests on). Three foundations, each small:

1. **One home resolver.** User-scope files live in several agents' home directories, each moved by its own variable. `integrations/user-paths.ts` resolves them all from one `userHome(env)` that honours `HOME` first, as `trust/record.ts` already does, so tests and people with a fixture or relocated home never touch the real one. `scopeBase('user')` moves onto it; `trust/record.ts` is owned by the approve work and stays as it is.
2. **Locked receipts.** User receipts live in one store under `~/.ari/receipts/` that several sessions and terminals may write at once, so a lost update would forget the bytes ari needs to restore a person's file. `writeReceipt` takes core's `withFileLock` around its read-modify-write.
3. **No git without `.ari`.** User hooks will run in every repository the person opens. `projects.ts` decides governance with a git process per ancestor repository today; a file-only pre-check returns no project, with the same result, when no ancestor holds both `.git` and `.ari`, so hooks in ordinary repositories start no git process.

The test helpers keep fixture runs away from a person's agent homes and from a future update check. A reviewer verifies it with the checks, and by reading the pre-check against the loop it guards (a project is only ever pushed for a directory holding both `.git` and `.ari`).
