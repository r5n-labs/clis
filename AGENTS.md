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
| Run a CLI from source | `bun sis <command>` / `bun hydra <command>` / `bun atlas <command>` / `bun argus <command>` |
| Debug a CLI | `bun sis:dbg <command>` (also `hydra:dbg`, `atlas:dbg`) |

## Core Mandates

- **Runtime:** use `bun` for every script, install and test. Never `npm`, `yarn`, `pnpm` or `bunx`. The release path and its tests shell out to the real `git` and `npm` binaries by design; never publish by hand with bare `npm publish`.
- **Formatting:** Biome owns formatting and import order. `bun lint` rewrites files (`--write --unsafe`); CI runs the same command, so use `bun biome check` when you need a read-only verdict.
- **Validation:** `banditypes` (imported from `banditypes`), never Zod. Core validates persisted config objects, Atlas validates its config, Sisyphus validates stones and tags, and tools validates npm access settings with it. New runtime validation must use it too.
- **Architecture:** each CLI bundles `@r5n/cli-core` and `@r5n/tools` at build time and ships one executable file with no runtime dependencies.
- **Comments:** none unless explicitly requested; code must be self-documenting.
- **File size:** files over ~1000 lines are unacceptable; split along module seams.
- **Commits:** conventional commits, British English, imperative subject, body explains why. Never add AI attribution or co-author trailers.
- **Docs:** British English in README, comments and commit messages.

## Project Structure

```
packages/
  core/      @r5n/cli-core  private framework: AbstractCLI, commands, args, prompts, ConfigManager, Exit
  sisyphus/  @r5n/sisyphus  published: monorepo versioning and releases via "stones" (bins: sis, sisyphus)
  hydra/     @r5n/hydra     published: self-hosted GitHub Actions runner fleet manager
  atlas/     @r5n/atlas     published: profile-based env composition (init, profiles, run, export)
  argus/     @r5n/argus     published: incremental syntax-aware reviews with decision models
tools/       @r5n/tools     private: bunPackageBuilder, publish scripts, shared tsconfig/biome, CI composite action
```

`tools/` is an ordinary tracked directory. The `.gitmodules` entry is historical and inert; `git submodule update` is a no-op. Consumers deep-import `@r5n/tools/builder` and `@r5n/tools/typescript/base.json` through the workspace symlink.

Each CLI package has the same scripts: `dev` (`bun --bun src/cli.ts`), `build` (`rm -rf dist && bun build.ts`), `package:prepare`, `package:dryRun` and `package:publish` (the last three run `tools/scripts/*` and must be invoked inside the package or via `bun --filter <name> <script>`; the root only has `package:prepare`).

Type checking needs no package script. `bun check` inside a package checks it with its own `tsconfig.json`; at the root it checks every project in the root `tsconfig.json` `references`, so add a new workspace there. Never name a script `check`: a package script shadows Bun's built-in of the same name.

Tests live in `packages/<name>/tests/` for core, sisyphus, hydra and argus, colocated as `src/**/*.test.ts` in atlas, and next to the scripts in `tools/scripts/`.

## Versions and Pins

| Where | Value |
|-------|-------|
| `package.json` `packageManager` | `bun@^1.4.5` |
| `.github/workflows/ci.yml` and `release.yml` `BUN_VERSION` | `1.4.5` (exact: `tools/github/setup` installs one `bun-v<version>` tag and takes no range) |
| `.github/workflows/scaleset-watch.yml` `BUN_VERSION` | `1.4.2` |
| `tools/builder/index.ts` Bun floor | `>=1.4.5` |
| `@types/bun` | `1.4.2` |
| Release workflow | `npm@11` bootstrapped into `$RUNNER_TEMP` |
| Root devDependencies | exact pins (Biome, @clack/prompts, lefthook, TypeScript 7) |

Sisyphus and tools parse both the npm 11 and npm 12 output shapes of `npm pack --json` (array vs object keyed by name) and `npm view <name@version> --json` (object vs one-element array). Keep that in mind when touching `services/release/npm-*.ts` or `tools/scripts/package-artifact.ts`.

## Import Order (Biome-enforced)

```typescript
import fs from "node:fs";                          // 1. Node built-ins (node: prefix)
import { log } from "@clack/prompts";              // 2. External packages
import { AbstractCommand } from "@r5n/cli-core";   // 3. Workspace packages
import { bunPackageBuilder } from "@r5n/tools/builder";
import { $ } from "bun";                           // 4. Bun
import { BaseCommand } from "../base-command";     // 5. Relative imports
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
import { Exit } from "@r5n/cli-core";
throw new Exit("Package not found", "Run 'sis init' first");   // user-facing, exit code 1 by default
```

- `Exit` renders as a warning plus dimmed hint and sets the exit code; `Cancel` (dismissed prompt) exits 0. Plain `Error`s are programmer errors and print their cause chain via `logErrorCauses`.
- Wrap subprocess failures with context (`runInContext` in sisyphus) so messages carry operation, input and cause.
- Never swallow `.nothrow()` results silently; inspect `exitCode` and surface stderr.

## Command Pattern

```typescript
const checkArgs = args({
  json: { alias: "j", default: false, description: "Output as JSON", type: "boolean" },
});
type CheckCtx = Ctx<typeof checkArgs>;

export class CheckCommand extends BaseCommand {
  name = "check";
  description = "Show workspace packages";
  args = checkArgs;
  async execute(ctx: CheckCtx) { /* ... */ }
}
```

- `ctx.interactive` requires `command.prompts`, no positionals and a stdout TTY. Explicit interactive routing also requires a TTY. Commands that prompt directly must guard their own prompts (see `version.ts` and `roll.ts`).
- Global flags are `--help/-h`, `--interactive/-i`, `--version/-v`. Misplaced flags and malformed numeric values fail early. Command parsing remains permissive for unknown flags; destructive commands validate them inside their own error-reporting boundary.
- Enums carry associated data through `Record<Enum, T>` maps and `isX(value): value is X` type guards.

## Sisyphus Internals

- `domain/`: `semver` (strict parser and `inc`), `BumpType`, `Commit`, `Package` (workspace edges, `applyStone` with prerelease graduation), `Stone` (parse, serialise, merge, tag homogeneity).
- `services/`: `StoneManager` (stones in `.sisyphus/stones/`, archived on roll), `VersionCalculator`, `dependency-graph` (transitive dependents, `config.ignore`, topological order, cycle breaking), `release-plan`, `release-report` (the `roll --json` document), `ChangelogGenerator`, `CommitAnalyzer`, `PullRequestAnalyzer`, `PublishManifest` (adapts workspace packages for `@r5n/tools/scripts/publish-manifest` and turns its `PublishManifestError` into `Exit`).
- `services/ReleaseOrchestrator.ts` plus `services/release/*` run the roll: verified release commit, tags, root and per-package build with declared outputs, immutable `npm pack` artifacts in a staging directory, atomic push, `npm publish --ignore-scripts`, optional provider release. npm access defaults to public and honours `publishConfig.access` from the packed manifest. Every irreversible step is recorded in a ledger under `.git/sisyphus/release/` (`services/release-ledger/*`) so `sis roll --resume` and `--abort` can reconcile.
- `providers/`: GitHub via `gh`, GitLab via `GITLAB_TOKEN` or `glab`, Bitbucket unsupported.
- `commands/actions/templates/` ships the GitHub and GitLab CI workflows that `sis actions init` installs; `build.ts` copies them into `dist/templates`.

## Testing

Use the repository-local [test-audit skill](.agents/skills/test-audit/SKILL.md) when authoring, changing or reviewing tests. Its [R5N integration](.agents/skills/test-audit/LOCAL.md) maps OpenClaw-specific commands and review tooling to this repository's Bun workflow.

Argus extracts GDScript, TypeScript/TSX, Godot resources and gettext entries through parser adapters. `argus check` plans without API calls, `run` evaluates missing answers, `report create` saves a review snapshot, report retrieval commands read that snapshot, and `verify --import` saves independently reviewed verdicts. Use an external `--config` to keep state outside the reviewed project; change questions require `--base <revision>`. Model flags are candidates, not verified defects. Its single-file build embeds all grammar WASM and HTML viewer assets; `bun packages/argus/scripts/smoke.ts` checks a copied build without adjacent assets or API calls.

- `bun run test` runs everything sequentially; many sisyphus tests call `process.chdir` and mutate `process.env`, so never use `--concurrent`.
- Filesystem tests build fixtures with `mkdtempSync(join(tmpdir(), "<prefix>-"))` and remove them in `afterEach`. Sisyphus release tests create real git repositories, a fake npm registry via `Bun.serve({ port: 0 })`, and spawn `bun` and `npm` subprocesses. Helpers live in `packages/sisyphus/tests/helpers/`.
- Release tests need a 30 s per-test timeout. `bunfig.toml` preloads `test-setup.ts`, which sets it through `bun:test`, but Bun applies that only to the first file of a multi-file run and ignores the TOML `test.timeout` setting, so `bun run test` and CI pass `--timeout 30000`; add it to any multi-file `bun test` invocation.
- Prerequisites on PATH: `git`, `npm` (11 or 12). Provider tests use local command shims; they never contact real GitHub or GitLab services.
- Pass command shims through a subprocess `env` (see `packages/sisyphus/tests/helpers/pull-request.ts`), never by changing `process.env.PATH` in the test process: Bun before 1.4 resolves `Bun.$` commands from the `PATH` it started with, so the real `gh` would run on an older runtime. Isolate global Git config (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`) whenever a test uses a real host URL such as `github.com`.
- Prefer integration tests over broad mocking; pin every bug fix with a regression test that fails on the previous behaviour.

## Git Hooks

`lefthook.yml` runs Biome in write mode on staged `*.{jsx,tsx,ts,js,json}` files before every commit and re-stages what it fixes (`stage_fixed: true`). Hooks are installed by lefthook's postinstall.

## CI

`.github/workflows/ci.yml` runs lint, type check (`bun check`), test, build, integration (built CLI smoke) and a release check on GitHub-hosted `macos-latest` runners; the release workflow runs there too. This repository is public, so it stays off the organisation's self-hosted fleet, which serves private repositories only. `tools/github/setup` installs Bun beneath each job's `runner.temp`. It runs on pushes to `main` and `develop` and on every pull request, including one stacked on another feature branch. Pull requests check out `github.head_ref`.

`.github/workflows/scaleset-watch.yml` runs every Monday and on demand. `packages/hydra/scripts/scaleset-watch.ts` compares the `actions/scaleset` tag that Hydra's scale set client ports (`src/github/scaleset/upstream.ts`) with upstream's stable releases, with GET requests only, and opens one issue labelled `upstream` for the newest newer tag unless an open or closed issue already tracks it. Re-diff the port before moving the pin, and move the tag in `THIRD_PARTY_NOTICES.md` with it.

## Releases

Sisyphus releases this repo itself:

- Conventional commits become stones: `bun sis version --fromCommits -y` (stones live in `.sisyphus/stones/`; `bun sis check --json` lists them).
- Pushing pending stones to `develop` triggers `.github/workflows/release.yml`: it rolls with `bun sis roll --json --yes` (or `--resume --json` when `.git/sisyphus/release/active.json` exists), prints the JSON report, exposes `published` and `publishedPackages` as job outputs and exits with the roll's status. The workflow skips its own `release(🎉):` commits.
- npm auth is trusted publishing (OIDC): `id-token: write`, npm 11 bootstrapped in the workflow, `NPM_CONFIG_PROVENANCE=false`: provenance stayed off while releases ran on the self-hosted runner, which cannot sign it; GitHub-hosted runners can, so it can be turned on once each published package's `repository` field matches this repository.
- `private: true` packages (core, tools) get version bumps and tags but are never published.
- `.sisyphus/config.json` declares the release build (`bun run build`, outputs `packages/*/dist/**`); undeclared gitignored files block `roll --npm` and `package:dryRun`, so run those from a pristine `git worktree add` when the checkout carries `dist/`, `.DS_Store` or `CLAUDE.md`.
- Manual per-package publishing goes through `package:publish` / `package:dryRun`, which use `tools/scripts/publish-package.ts` to resolve `workspace:` and `catalog:` protocols, pack an immutable artifact and restore `package.json` even on failure. The pure manifest logic is in `tools/scripts/publish-manifest.ts` (tested).
