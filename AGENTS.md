# R5N CLI Monorepo - Agent Guidelines

Bun + TypeScript monorepo of zero-dependency, single-file CLIs built on one private framework. `CLAUDE.md` is a gitignored symlink to this file: edit `AGENTS.md`.

## Quick Reference

| Task | Command |
|------|---------|
| Build all CLIs | `bun run build` |
| Build one package | `bun --filter @r5n/sisyphus build` |
| Lint and format (writes) | `bun lint` |
| Lint read-only | `bun biome check` |
| Type check every workspace | `bun check` (root `tsconfig.json` references every workspace) |
| Run all tests (sequential) | `bun run test` |
| Run one test file | `bun test packages/sisyphus/tests/domain/semver.test.ts` |
| Run tests by name | `bun test -t "pattern"` |
| Lint workflows | `actionlint` |
| Clean and reinstall | `bun clean` |
| Run a CLI from source | `bun sis <command>` / `bun hydra <command>` / `bun atlas <command>` / `bun argus <command>` / `bun ari <command>` |
| Debug a CLI | `bun sis:dbg <command>` (also `hydra:dbg`, `atlas:dbg`, `argus:dbg`, `ari:dbg`) |
| Describe a CLI for tools | `bun sis --help --json` (every CLI; `<command> --help --json` for one command) |

## Core Mandates

- **Runtime:** use `bun` for every script, install and test. Never `npm`, `yarn`, `pnpm` or `bunx`. The release path and its tests shell out to the real `git` and `npm` binaries by design; never publish by hand with bare `npm publish`.
- **Formatting:** Biome owns formatting and import order. `bun lint` rewrites files (`--write --unsafe`); CI and the release workflow run the read-only `bun biome check`, which fails on any unformatted or unsorted file.
- **Validation:** `banditypes` (imported from `banditypes`), never Zod. Core validates persisted config objects, Atlas validates its config, Sisyphus validates stones and tags, and tools validates npm access settings with it. New runtime validation must use it too.
- **Dependencies:** external dependencies are declared once, at exact versions, in the root `package.json` `workspaces.catalog` and referenced as `catalog:` from every workspace and the root; internal packages stay `workspace:*`.
- **Architecture:** each CLI bundles `@r5n/cli-core` and `@r5n/tools` at build time and ships one executable file with no runtime dependencies.
- **Comments:** none unless explicitly requested; code must be self-documenting.
- **File size:** files over ~1000 lines are unacceptable; split along module seams.
- **Commits:** conventional commits, British English, imperative subject, body explains why. Never add AI attribution or co-author trailers.
- **Docs:** British English in README, comments and commit messages.

## Project Structure

```
packages/
  core/      @r5n/cli-core  private framework v1: defineCli, defineCommand, strict args, JSON output contract, prompts, ConfigManager, Exit
  sisyphus/  @r5n/sisyphus  published: monorepo versioning and releases via "stones" (bins: sis, sisyphus)
  hydra/     @r5n/hydra     published: self-hosted GitHub Actions runner fleet manager
  atlas/     @r5n/atlas     published: profile-based env composition (init, profiles, run, export)
  argus/     @r5n/argus     published: incremental syntax-aware reviews with decision models
  ariadne/   @r5n/ariadne   published: task contracts, CLI-evaluated gates and tiered memory for coding agents (bins: ari, ariadne)
tools/       @r5n/tools     private: bunPackageBuilder, publish scripts, shared tsconfig/biome, CI composite action
```

`tools/` is an ordinary tracked directory. The `.gitmodules` entry is historical and inert; `git submodule update` is a no-op. Consumers deep-import `@r5n/tools/builder` and `@r5n/tools/typescript/base.json` through the workspace symlink.

Each CLI package has the same scripts: `dev` (`bun --bun src/cli.ts`), `build` (`rm -rf dist && bun build.ts`), `package:prepare`, `package:dryRun` and `package:publish` (the last three run `tools/scripts/*` and must be invoked inside the package or via `bun --filter <name> <script>`; the root only has `package:prepare`).

Type checking needs no package script. `bun check` inside a package checks it with its own `tsconfig.json`; at the root it checks every project in the root `tsconfig.json` `references`, so add a new workspace there. Never name a script `check`: a package script shadows Bun's built-in of the same name.

Tests live in `packages/<name>/tests/` for core, sisyphus, hydra, argus and ariadne, colocated as `src/**/*.test.ts` in atlas, and next to the scripts in `tools/scripts/`.

## Versions and Pins

| Where | Value |
|-------|-------|
| `package.json` `packageManager` | `bun@^1.4.5` |
| `.github/workflows/ci.yml`, `release.yml` and `scaleset-watch.yml` `BUN_VERSION` | `1.4.5` (exact: `tools/github/setup` installs one `bun-v<version>` tag and takes no range) |
| `tools/builder/index.ts` Bun floor | `>=1.4.5` |
| `@types/bun` | `1.4.5` |
| Release workflow | `npm@11.21.3` (exact `NPM_VERSION`, latest npm 11) bootstrapped into `$RUNNER_TEMP` |
| Biome | `2.6.9`; shared rules in `tools/biome.json` |
| Root catalog | `package.json` `workspaces.catalog` holds every external package at an exact version; manifests use `catalog:` and `bun.lock` records the catalog. Publishing resolves `catalog:` and `catalog:<name>` to the catalogue version (`tools/scripts/publish-manifest.ts`) and drops `devDependencies` |

Sisyphus and tools parse both the npm 11 and npm 12 output shapes of `npm pack --json` (array vs object keyed by name) and `npm view <name@version> --json` (object vs one-element array). Keep that in mind when touching `services/release/npm-*.ts` or `tools/scripts/package-artifact.ts`.

## Import Order (Biome-enforced)

```typescript
import fs from "node:fs";                          // 1. Node built-ins (node: prefix)
import { log } from "@clack/prompts";              // 2. External packages
import { args, Exit } from "@r5n/cli-core";        // 3. Workspace packages
import { bunPackageBuilder } from "@r5n/tools/builder";
import { $ } from "bun";                           // 4. Bun
import { defineCommand } from "../define-command"; // 5. Relative imports
import type { Config } from "../types";            // 6. Type-only imports last
```

## Code Style

- **Formatting:** 2-space indent, 120-column lines, semicolons, double quotes, LF.
- **TypeScript:** `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `noImplicitReturns` (see `tools/typescript/base.json`).
- **Naming:** `camelCase` variables and functions, `PascalCase` classes, types and enums, `SCREAMING_SNAKE_CASE` constants, files `kebab-case.ts` or `PascalCase.ts` for class modules.
- **Return types:** omit when inferrable; add them on public APIs.
- **Magic numbers:** extract every literal into a named constant (`const DECIMAL_RADIX = 10;`).
- **Control flow:** return early, keep the main path unindented, prefer ternaries for values, exhaustive `switch` over enums.
- **Exports:** named exports only; barrels in `index.ts` re-export with `export * from "./Module";`.
- **Async:** no floating promises (Biome `noFloatingPromises`); always `await` or handle.

## Error Handling

```typescript
import { Exit, UsageError } from "@r5n/cli-core";
throw new Exit("Package not found", "Run 'sis init' first");                          // exit 1
throw new Exit("Stone not found", hint, 1, { tag: "StoneNotFound", cause: error });   // typed expected failure
throw new UsageError("--from and --to conflict", "Pass one of them");                 // exit 2
```

- `Exit` renders as a warning plus dimmed hint and carries a `_tag`; `UsageError` exits 2; `Cancel` (dismissed prompt) exits 0. Plain `Error`s are programmer errors. Every failure renders its cause chain, and in JSON mode stdout receives `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.
- Commands never call `process.exit` or set `process.exitCode`: they return a number from `run` or throw. `cli.main()` is the only exit point; startup code that fails before the CLI exists uses `renderFailure`.
- Wrap subprocess failures with context (`runInContext` in sisyphus) so messages carry operation, input and cause.
- Never swallow `.nothrow()` results silently; inspect `exitCode` and surface stderr.

## Command Pattern

```typescript
export const check = defineCommand({
  name: "check",
  description: "Show workspace packages",
  args: args({ all: { alias: "a", default: false, description: "Include ignored packages", type: "boolean" } }),
  json: true,
  run: async (ctx) => {
    const report = await buildReport(ctx.config, ctx.args.all);
    ctx.output.result(report, renderReport);
  },
});
```

- Each CLI exports one factory from `src/define-command.ts` (`createCommandFactory<Config>()`) and builds its CLI with `defineCli({ ..., commands })` in `src/cli.ts`. Commands are values; groups list `subcommands`. `packages/core/README.md` is the contract.
- Global flags are `--help/-h`, `--interactive/-i`, `--version/-v` and `--json/-j`. Parsing is strict: unknown options, surplus positionals, repeated options, malformed numbers, misplaced options and `--version`/`--interactive` combined with a command are usage errors (exit 2). `strict: false` tolerates unknown input; `passthrough: true` hands everything from the first operand to the last variadic positional verbatim (`atlas run`).
- A command with `json: true` emits exactly one `ctx.output.result(data, render?)`. In JSON mode stdout carries only that document (all other output, including subprocesses, must go to stderr); `--json` on a command without `json: true` is a usage error.
- `ctx.interactive` is true only for commands with `prompts: true`, no positionals, stdin and stdout on a terminal and JSON mode off. Prompts throw `UsageError` instead of waiting without a terminal; use `canPrompt()` to choose a non-interactive path.
- `--help --json` describes the whole CLI (or one command) for agents and generators.
- Enums carry associated data through `Record<Enum, T>` maps and `isX(value): value is X` type guards.

## Sisyphus Internals

- `domain/`: `semver` (strict parser and `inc`), `BumpType`, `Commit`, `Package` (workspace edges, `applyStone` with prerelease graduation), `Stone` (parse, serialise, merge, tag homogeneity).
- `services/`: `StoneManager` (stones in `.sisyphus/stones/`, archived on roll), `VersionCalculator`, `dependency-graph` (transitive dependents, `config.ignore`, topological order, cycle breaking), `release-plan`, `release-report` (the `roll --json` document), `ChangelogGenerator`, `CommitAnalyzer`, `PullRequestAnalyzer`, `PublishManifest` (adapts workspace packages for `@r5n/tools/scripts/publish-manifest` and turns its `PublishManifestError` into `Exit`).
- `services/ReleaseOrchestrator.ts` is a thin facade over `services/release/session.ts` (shared state and the irreversible-boundary flag) and one module per step: `preflight`, `ledger-plan`, `local-release` (commit and tags), `npm-artifacts`, `npm-publish`, `release-push` with `push-reconcile`, `provider-release`, `resume`, `abort` and `rollback`.
- The roll covers:
  - a verified release commit and tags;
  - a root and per-package build with declared outputs;
  - immutable `npm pack` artifacts in a staging directory;
  - an atomic push;
  - `npm publish --ignore-scripts`;
  - an optional provider release.
- npm access defaults to public and honours `publishConfig.access` from the packed manifest.
- Every irreversible step is recorded in a ledger under `.git/sisyphus/release/` (`services/release-ledger/*`), so `sis roll --resume` and `--abort` can reconcile. `--abort` discards the release commit (`git reset --keep`) and its tags while nothing external has happened. A push the remote rejected before any ref landed is recorded as not applied (`_tag ReleasePushNotApplied`), so it can be resumed or aborted.
- `preflight` runs every read-only check before the first file changes: author, build config, release tags, push destination, provider, registry and source cleanliness. `roll --dry-run` runs the same checks through `inspectPreflight`; when one fails it reports `status: "blocked"` and exits 1.
- All network Git (push, fetch, `ls-remote`) in `roll` and `actions release-pr` goes through `services/release/remote-git.ts` `runRemoteGit`, and nothing calls those commands directly. When the run cannot prompt (`--json`, `--yes`, CI or no TTY), it sets `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` and adds SSH `BatchMode=yes`.
- `providers/`: GitHub via `gh`, GitLab via `GITLAB_TOKEN` or `glab`, Bitbucket unsupported.
  - github.com and gitlab.com are detected automatically.
  - Other hosts (self-managed GitLab, GitHub Enterprise, SSH host aliases) come from the banditypes-validated `provider` config (`{ type: "github" | "gitlab", host?, apiUrl? }`) or from the CI server host (`CI_SERVER_HOST`, `GITHUB_SERVER_URL`).
  - Code that creates a provider, parses a remote or builds commit links passes `config.get("provider")`. Changelogs come from `createChangelogGenerator(config)`.
- `commands/actions/templates/` ships the GitHub and GitLab CI workflows that `sis actions init` installs; `build.ts` copies them into `dist/templates`.

## Ariadne Internals

- `docs/design.md` is the source of truth. Task contracts live in `.ari/tasks/<id>.md` (YAML front matter: scope, lock, criteria, checks, invariants, budget); ari alone writes the `.ari/tasks/<id>.json` records.
- `domain/`: contract parsing and hashing, packs (basic, sdlc, tdd, bugfix, spec-driven, refactor, spike), record transitions, next-action selection, knowledge entries, BM25 and similarity.
- `services/`: workflow (draft, ready, active, done, blocked), gates (criteria, checks, invariants, scope, locked, tests-unchanged, regression in a temporary worktree, artifact, approval, review, command), runner, store, context packs, sleep, replay, verify, `agents-md.ts` (the managed AGENTS.md block), `hooks/` (agent adapters, installers, git hooks) and `run-loop.ts`.
- No daemon and no database: memory is files (journal per worktree, task notes, `.ari/knowledge/*.md`) and search is in-memory BM25.

## Testing

Test at the public boundary: spawn the CLI or call `cli.run(argv)`; call `command.run(ctx)` directly only for focused logic.

Argus extracts GDScript, TypeScript/TSX, Godot resources and gettext entries through parser adapters. `argus check` plans without API calls, `run` evaluates missing answers, `report create` saves a review snapshot, report retrieval commands read that snapshot, and `verify --import` saves independently reviewed verdicts. Use an external `--config` to keep state outside the reviewed project; change questions require `--base <revision>`. Model flags are candidates, not verified defects. `report create` always saves a snapshot. Agents fetch one handoff part with `argus report batch N --snapshot <id>`, which numbers batches the same way as `report create --llm`. Run reports in `<state>/reports/` are compact result indexes kept to the newest `keepRunReports`. `cache/requests/` holds receipts (status, timings, usage), and keeps payloads only with `keepRequestPayloads: true`.

Argus performance tests pin structural counters (navigation getter calls, resolver calls, batching passes), never wall-clock budgets, and each one must fail on the previous code. web-tree-sitter's `parent` and sibling getters cost O(index in parent), so use `src/syntax/sibling-index.ts` instead of walking them. The TypeScript and TSX grammar WASM is rebuilt from a patched upstream; `packages/argus/src/languages/typescript/grammar/README.md` holds the patch, toolchain versions and checksums. Its single-file build embeds all grammar WASM and HTML viewer assets; `bun packages/argus/scripts/smoke.ts` checks a copied build without adjacent assets or API calls.

- `bun run test` runs everything sequentially; many sisyphus tests call `process.chdir` and mutate `process.env`, so never use `--concurrent`.
- Filesystem tests build fixtures with `mkdtempSync(join(tmpdir(), "<prefix>-"))` and remove them in `afterEach`. Sisyphus release tests create real git repositories, a fake npm registry via `Bun.serve({ port: 0 })`, and spawn `bun` and `npm` subprocesses. Helpers live in `packages/sisyphus/tests/helpers/`.
- Release tests need a 30 s per-test timeout. `bunfig.toml` preloads `test-setup.ts`, which sets it through `bun:test`, but Bun applies that only to the first file of a multi-file run and ignores the TOML `test.timeout` setting, so `bun run test` and CI pass `--timeout 30000`; add it to any multi-file `bun test` invocation.
- Prerequisites on PATH: `git`, `npm` (11 or 12). Provider tests use local command shims; they never contact real GitHub or GitLab services.
- `packages/sisyphus/tests/helpers/recording-ssh.ts` routes `origin` through a recording SSH shim to assert that network Git never prompts.
- Pass command shims through a subprocess `env` (see `packages/sisyphus/tests/helpers/pull-request.ts`), never by changing `process.env.PATH` in the test process: Bun before 1.4 resolves `Bun.$` commands from the `PATH` it started with, so the real `gh` would run on an older runtime. Isolate global Git config (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`) whenever a test uses a real host URL such as `github.com`.
- Prefer integration tests over broad mocking; pin every bug fix with a regression test that fails on the previous behaviour.

## Git Hooks

`lefthook.yml` runs Biome in write mode on staged `*.{jsx,tsx,ts,js,json}` files before every commit and re-stages what it fixes (`stage_fixed: true`). Hooks are installed by lefthook's postinstall.

## CI

`.github/workflows/ci.yml` runs lint, type check (`bun check`), test, build, integration (built CLI smoke) and a release check on GitHub-hosted `macos-latest` runners; the release workflow runs there too. This repository is public, so it stays off the organisation's self-hosted fleet, which serves private repositories only. `tools/github/setup` installs Bun beneath each job's `runner.temp`. It runs on pushes to `main` and `develop` and on every pull request, including one stacked on another feature branch. Pull requests check out the head commit from the pull request's own repository, so fork pull requests test their code; superseded pull request runs are cancelled.

`.github/workflows/scaleset-watch.yml` runs every Monday and on demand. `packages/hydra/scripts/scaleset-watch.ts` compares the `actions/scaleset` tag that Hydra's scale set client ports (`src/github/scaleset/upstream.ts`) with upstream's stable releases, with GET requests only, and opens one issue labelled `upstream` for the newest newer tag unless an open or closed issue already tracks it. Re-diff the port before moving the pin, and move the tag in `THIRD_PARTY_NOTICES.md` with it.

## Releases

Sisyphus releases this repo itself:

- Conventional commits become stones: `bun sis version --fromCommits -y` (stones live in `.sisyphus/stones/`; `bun sis check --json` lists them).
- Pushing pending stones to `develop` triggers `.github/workflows/release.yml`: it runs `bun biome check` and `bun run test`, then rolls with `bun sis roll --json --yes` (or `--resume --json` when `.git/sisyphus/release/active.json` exists), prints the JSON report, exposes `published` and `publishedPackages` as job outputs and exits with the roll's status. The workflow skips its own `release(🎉):` commits.
- npm auth is trusted publishing (OIDC): `id-token: write`, npm 11 bootstrapped in the workflow, `NPM_CONFIG_PROVENANCE=false`: provenance stayed off while releases ran on the self-hosted runner, which cannot sign it; GitHub-hosted runners can, so it can be turned on once each published package's `repository` field matches this repository.
- `private: true` packages (core and tools) get version bumps and tags but are never published.
- Trusted publishing cannot create a package. A new published package (Ariadne at the time of writing) must be published once by hand through `bun --filter <name> package:publish` and have its npm trusted publisher configured before the first `sis roll` that includes it; otherwise the roll fails at that package after publishing the others and has to be resumed.
- `.sisyphus/config.json` declares the release build (`bun run build`, outputs `packages/*/dist/**`); undeclared gitignored files block `roll --npm` and `package:dryRun`, so run those from a pristine `git worktree add` when the checkout carries `dist/`, `.DS_Store` or `CLAUDE.md`.
- Manual per-package publishing goes through `package:publish` / `package:dryRun`, which use `tools/scripts/publish-package.ts` to resolve `workspace:` and `catalog:` protocols, pack an immutable artifact and restore `package.json` even on failure. The pure manifest logic is in `tools/scripts/publish-manifest.ts` (tested).
