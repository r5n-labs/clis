# Resolve user homes in one place, lock receipt writes and start no git without .ari

## Problem

ari's user scope (session-start hooks in each agent's home, a Claude Code skill, receipts under `~/.ari/receipts/`) needs three foundations that the code lacks today:

- **Homes.** `integrations/scope.ts` resolves the user base with `os.homedir()`, and nothing resolves the agent homes that `docs/agents-user-scope.md` records (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`). Each later module would otherwise read the variables its own way, and one that skips a variable writes into the person's real home from a test or a relocated setup.
- **Receipts.** `install-receipt.ts` `writeReceipt` reads the whole store, changes one key and writes it back without a lock. A user store is shared by every terminal and session of the person, so two writers can drop each other's key, and a dropped receipt loses the exact bytes that uninstall restores.
- **Git.** `projects.ts` `governingDirectory` starts `git rev-parse` for every ancestor that holds `.git`, and `git check-ignore` for nested ones, before it knows whether any ancestor holds `.ari`. Once user hooks run in every repository the person opens, that is a git process per hook in repositories that ari does not govern.

## Context

- `trust/record.ts` already resolves `HOME` first and `os.homedir()` second; it belongs to the approve work and is not edited, but the new helper follows the same rule.
- `doctor/auto-memory.ts` honours `CLAUDE_CONFIG_DIR`; it is not moved now, to keep this change small.
- `governingDirectory` pushes a project only for a candidate that holds `.git` (it iterates only those) and `.ari` (`existsSync(join(candidate, ARI_DIRECTORY))`). A candidate without `.ari` never adds a project, so when no ancestor holds both, the result is `[]` whatever git says; the pre-check returns that `[]` before any git call. Its `isSeparate` break can only shorten the list, never add to it.
- Core exports `withFileLock(path, action)`: a synchronous lock file `<path>.lock`, stale after 5 s, waiting up to 10 s; `ConfigManager` already uses it.
- `tests/helpers/cli.ts` `cliEnv` sets `HOME` to a fixture and strips the Claude variables; the root `test-setup.ts` preloads every test.
- Knowledge consulted:
  - ari-s-agent-hooks-refuse-an: the hooks act on real files, so the git-free path must not loosen the cross-repository guard; it only skips git where no `.ari` exists above.
  - the-test-preload-sets-protocol-file: the preload already adjusts the environment for every test; the new variables join it the same way.

## Options

1. **Resolve homes where they are used.** Each module reads its variable. No new module, but every later task repeats the rule, and a forgotten variable reaches the real home.
2. **One `user-paths.ts` with a function per home** (chosen). Every later module imports it; tests pin each function once.
3. **Lock the receipts per install only** (the design's `~/.ari/receipts/.lock` around `ari install --scope user`). It protects one command, not uninstall, doctor repairs or a concurrent project install; a lock inside `writeReceipt` protects every writer at the cost of a lock file per write.
4. **Skip git in hooks with a separate "is governed" check in the user-scope runtime only.** Project hooks and `shellDecision`'s `namesProject` would still start git; putting the pre-check in `projectFinder` covers both scopes in one place.

## Decision

- `src/services/integrations/user-paths.ts`:
  - `userHome(env = process.env)`: `env.HOME` when it is a non-empty string, else `os.homedir()`.
  - `claudeHome`, `codexHome`, `copilotHome`: the variable when non-empty (resolved to an absolute path), else `<home>/.claude`, `<home>/.codex`, `<home>/.copilot`.
  - `geminiHome`: `<GEMINI_CLI_HOME or home>/.gemini`; `cursorHome`: `<home>/.cursor`.
  - `userState`: `<home>/.ari`; `userReceipts`: `<home>/.ari/receipts`.
  - Each takes the environment as a parameter, so callers and tests pass fixtures.
- `scopeBase('user')` returns `{ base: userHome(), receipts: userReceipts() }`.
- `writeReceipt` creates the store's directory, then runs its read-modify-write inside `withFileLock(join(state, store), …)`. A no-op write still returns early without a lock.
- `governingDirectory` starts with `if (!ancestors(directory).some(governedDirectory)) return []`, where `governedDirectory` checks `existsSync` of `.git` and `.ari`. Everything after it is unchanged.
- `cliEnv` strips `CODEX_HOME`, `COPILOT_HOME`, `GEMINI_CLI_HOME` and `ARI_HOOK_SCOPE` and sets `ARI_UPDATE_CHECK=0`. `test-setup.ts` sets `ARI_UPDATE_CHECK=0` and deletes `ARI_HOOK_SCOPE`, so neither a person's agent homes nor a user-scope marker leak into fixtures, and a later update check stays off in tests.

Tests:

- `tests/services/user-paths.test.ts`:
  - each resolver, with set, empty, relative and unset variables, and with every variable pointed into one fixture;
  - `scopeBase('user')` under a fixture `HOME`;
  - four concurrent bun processes writing 40 keys each into one store, all 160 present afterwards (run first on the unlocked code to see it lose keys);
  - `cliEnv` on a repository environment that carries the stripped variables.
- `tests/hooks/projects-git-free.test.ts`: `ari hook claude after-tool`, `before-shell` and `session-start` run as subprocesses with the git shim of `tests/helpers/run-queue.ts` first on their `PATH`.
  - In a repository without `.ari`, the shim logs zero calls and each hook allows.
  - After `ari install`, the shim logs calls and an edit of a locked file is denied.

## Acceptance criteria

- AC-1: `user-paths.ts` resolves the home and every agent home as specified. Empty variables count as unset, relative ones become absolute, and the fixture test keeps every path inside the fixture.
- AC-2: `scopeBase('user')` resolves through `userHome`/`userReceipts`, and project scope is unchanged.
- AC-3: `writeReceipt` runs under `withFileLock`. Four concurrent writers lose none of their 160 keys, and the install and uninstall tests pass.
- AC-4: with no ancestor holding `.git` and `.ari`, the governing lookup starts no git process. The three hook events allow with zero shim calls, a repository with `.ari` still resolves and denies a locked edit, and the existing hooks tests pass unchanged.
- AC-5: `cliEnv` and `test-setup.ts` strip and set the variables, and a test pins `cliEnv`.

## Scope

- New: `src/services/integrations/user-paths.ts`, `tests/services/user-paths.test.ts`, `tests/hooks/projects-git-free.test.ts`.
- Changed: `src/services/integrations/scope.ts`, `src/services/hooks/install-receipt.ts`, `src/services/hooks/projects.ts`, `tests/helpers/cli.ts`, root `test-setup.ts`.
- Left alone:
  - `adapters.ts`, `types.ts`, `policy.ts` and `trust/record.ts` (locked);
  - the other `homedir()` callers (suggest, install state, doctor instructions, legacy), which later tasks move when they touch them.
- No documentation changes: nothing user-facing changes. The pre-check keeps results identical, and the lock is internal.

## Risks and open questions

- **Lock files beside the stores.** A crash mid-write leaves `<store>.lock`, which core treats as stale after 5 s. Uninstall's survey of `~/.ari` (a later task) must ignore it.
- **Cost of the pre-check.** It adds at most two `existsSync` calls per ancestor in governed repositories, against the git processes it saves elsewhere.
- **A `.ari` reached only through git.** A `.git` file of a linked worktree whose `.ari` is committed is still found: the pre-check looks for the `.git` entry (file or directory) and the checked-out `.ari` directory, exactly as the loop does.
- **The concurrency test is probabilistic before the fix.** It shows the loss on the old code with high probability. After the fix it is deterministic, because every write holds the lock.
