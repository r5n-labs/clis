# R5N CLI Monorepo - Agent Guidelines

Monorepo of zero-dependency, single-file CLIs: Bun + TypeScript on one private framework, and native binaries written in Blood: atlas, sisyphus, hydra, argus and the unreleased port of ariadne.

This file holds what every change needs. **Before changing a directory listed here, read its own guide:**

| Directory | Guide covers |
|-----------|--------------|
| [`packages/ariadne`](packages/ariadne/AGENTS.md) | contracts, gates, memory |
| [`atlas`](atlas/AGENTS.md), [`sisyphus`](sisyphus/AGENTS.md), [`hydra`](hydra/AGENTS.md), [`argus`](argus/AGENTS.md), [`ariadne`](ariadne/AGENTS.md) | the Blood CLIs: toolchain, layout, tests, packaging; for sisyphus also the release path, ledger and providers, for hydra the runner lifecycle and supervisor, for argus the review state, syntax engine, model calls and recordings, for ariadne, the port of `packages/ariadne`, its shared state files and recordings |
| [`packages/core`](packages/core/README.md) | the cli-core v1 contract |
| [`tools`](tools/AGENTS.md) | builder, publish scripts, shared config |
| [`.github`](.github/AGENTS.md) | CI, releases, npm publishing |

Keep this file under 150 lines. Detail that only one package needs belongs in that package's guide, and user-facing behaviour belongs in its README or `docs/`.

## Quick Reference

| Task | Command |
|------|---------|
| Build all CLIs (startup timed after every package has built) | `bun run build` |
| Build one package | `bun --filter @r5n/ariadne build` |
| Lint and format (writes), or read-only | `bun lint`, `bun biome check` |
| Check file sizes | `bun run lint:size` |
| Preview a diff's argus checks (no model call) | `bun argus run --dry-run --base <rev>` |
| Type check every workspace | `bun check` |
| Run all tests (parallel worker processes) | `bun run test` |
| Run some tests, or tests by name | `bun test packages/ariadne/tests --timeout 30000`, `bun test -t "pattern"` |
| Test the Blood CLIs and `clikit` | `sh clikit/scripts/test.sh`; `sh atlas/scripts/test.sh` (builds `atlas/.build/atlas`, then `blood test atlas`; `-k export:` for one area); `sh sisyphus/scripts/test.sh`; `sh hydra/scripts/test.sh`; `sh argus/scripts/test.sh`; `sh ariadne/scripts/test.sh`. Run `blood pkg fetch` once per checkout, and one `blood` command at a time |
| Lint workflows | `actionlint` |
| Clean and reinstall | `bun clean` |
| Run or debug ariadne from source | `bun ari <command>`, `bun ari:dbg <command>` |
| Run the sisyphus that releases this repository, or the argus that reviews it | `bun sis <command>`, `bun argus <command>`: the published versions that the catalog pins, not the sources in `sisyphus/` and `argus/` |
| Describe a CLI for tools | `bun ari --help --json` (`<command> --help --json` for one command) |

## Core Mandates

- **Runtime:** use `bun` for every script, install and test. Never `npm`, `yarn`, `pnpm` or `bunx`. The release path and its tests shell out to the real `git` and `npm` binaries by design; never publish by hand with bare `npm publish`.
- **Formatting:** Biome owns formatting and import order. `bun lint` rewrites files (`--write --unsafe`); CI runs the read-only `bun biome check`.
- **Validation:** `banditypes` (imported from `banditypes`), never Zod. New runtime validation must use it too.
- **Dependencies:** external dependencies are declared once, at exact versions, in the root `package.json` `workspaces.catalog` and referenced as `catalog:`; internal packages stay `workspace:*`.
- **Architecture:** each CLI under `packages/` bundles `@r5n/cli-core` and `@r5n/tools` at build time and ships one executable file with no runtime dependencies.
- **Comments:** none unless explicitly requested; code must be self-documenting.
- **File size:** files over ~1000 lines are unacceptable; split along module seams.
- **Commits and docs:** conventional commits, imperative subject, body explains why; British English in commit messages, READMEs and comments. Never add AI attribution or co-author trailers.

## Project Structure

```
packages/
  core/      @r5n/cli-core  private framework v1: defineCli, defineCommand, strict args, JSON output contract, prompts, ConfigManager, Exit
  ariadne/   @r5n/ariadne   published: task contracts, CLI-evaluated gates and tiered memory for coding agents (bins: ari, ariadne)
atlas/       @r5n/atlas     published: profile-based env composition, one native Blood binary per platform (see atlas/AGENTS.md)
sisyphus/    @r5n/sisyphus  published: monorepo versioning and releases via "stones", one native Blood binary per platform (bins: sis, sisyphus)
hydra/       @r5n/hydra     published: self-hosted GitHub Actions runner fleet manager, one native Blood binary per platform
argus/       @r5n/argus     published: incremental syntax-aware reviews with decision models, one native Blood binary per platform; argus/viewer is its HTML viewer in TypeScript
ariadne/     the Blood port of @r5n/ariadne, unpublished until it replaces packages/ariadne
clikit/      Blood library: the CLI shell every Blood CLI shares; workspace.blood lists the members (docs/blood-layout.md)
tools/       @r5n/tools     private: bunPackageBuilder, publish scripts, packaging of the Blood CLIs, shared tsconfig/biome, CI composite actions (Bun setup, Blood install)
```

- Every CLI under `packages/` has the scripts `dev`, `build`, `package:prepare`, `package:dryRun` and `package:publish`. The last three run `tools/scripts/*` inside the package or through `bun --filter <name> <script>`.
- Type checking needs no package script: `bun check` uses the package's `tsconfig.json`, and at the root every project in the root `references`, so add a new workspace there. Never name a script `check`; it shadows Bun's built-in.
- Tests live in `packages/<name>/tests/`, except the Blood members (`atlas/src/**/*_tests.blood`, and the same in `clikit/`, `sisyphus/`, `hydra/`, `argus/` and `ariadne/`) and tools (beside the scripts). The `.gitmodules` entry is historical and inert.

## Versions and Pins

| Where | Value |
|-------|-------|
| `package.json` `packageManager` and the `tools/builder/index.ts` floor | `bun@^1.4.5`, `>=1.4.5` |
| `.github/workflows/*.yml` `BUN_VERSION` | `1.4.5` (exact: every job installs the same release through `tools/github/setup`, which wraps the pinned `oven-sh/setup-bun`) |
| Release workflow `NPM_VERSION` | `11.21.3` (latest npm 11), bootstrapped into `$RUNNER_TEMP` |
| `ci.yml` `BUN_IMAGES` | digest-pinned `oven/bun` 1.2.20, 1.3.2 (the last release before `--no-env-file`) and `BUN_VERSION`; move the last with `BUN_VERSION` |
| `workspace.blood` `toolchain` | Blood `0.0.25` for every Blood member (`blood check` and `blood lint` at the root cover them all); `tools/github/blood/install.sh` pins each platform archive's SHA-256, so move both together, then run `sh tools/blood/notices.sh`, and `blood pkg update` in `sisyphus/`: the root `package.lock` pins Blood's own packages at the toolchain's tag |
| Everything else | the root `workspaces.catalog`, also of `@r5n/sisyphus` and `@r5n/argus`, the versions that release and review this repository; `bun.lock` records it, and publishing resolves `catalog:` and drops `devDependencies` |

## Code Style

- **Formatting:** 2-space indent, 120-column lines, semicolons, double quotes, LF.
- **Imports (Biome-enforced):** `node:` built-ins, external packages, `@r5n/*` workspace packages, Bun, relative, then type-only imports.
- **TypeScript:** `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `noImplicitReturns` (see `tools/typescript/base.json`).
- **Naming:** `camelCase` variables and functions, `PascalCase` classes, types and enums, `SCREAMING_SNAKE_CASE` constants, files `kebab-case.ts` or `PascalCase.ts` for class modules.
- **Return types:** omit when inferrable; add them on public APIs.
- **Magic numbers:** extract every literal into a named constant (`const DECIMAL_RADIX = 10;`).
- **Control flow:** return early, keep the main path unindented, prefer ternaries for values, exhaustive `switch` over enums. Enums carry data through `Record<Enum, T>` maps and `isX(value): value is X` guards.
- **Exports:** named exports only; barrels in `index.ts` re-export with `export * from "./Module";`.
- **Async:** no floating promises (Biome `noFloatingPromises`); always `await` or handle.

## Commands and Errors

`packages/core/README.md` is the contract of the TypeScript CLIs. Each exports one factory from `src/define-command.ts` (`createCommandFactory<Config>()`) and builds its CLI with `defineCli({ ..., commands })` in `src/cli.ts`.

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

throw new Exit("Package not found", "Run 'sis init' first");                          // exit 1
throw new Exit("Stone not found", hint, 1, { tag: "StoneNotFound", cause: error });   // typed expected failure
throw new UsageError("--from and --to conflict", "Pass one of them");                 // exit 2
```

- `--help/-h`, `--interactive/-i`, `--version/-v` and `--json/-j` are global. Parsing is strict; `strict: false` and `passthrough: true` are the exceptions.
- A command with `json: true` emits exactly one `ctx.output.result(data, render?)`. In JSON mode stdout carries only that document, so logs, prompts and subprocess output go to stderr. Failures write `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.
- Commands return a number or throw: `Exit` (1), `UsageError` (2), `Cancel` (0). They never call `process.exit` or set `process.exitCode`; `cli.main()` is the only exit point, and startup code uses `renderFailure`. The entry module calls `void cli.main()` and never awaits it: awaiting keeps a command alive that can no longer finish.
- Give each command a `tier`: `primary` (default), `advanced`, or `internal` for machine-called commands, which help and the menu hide while `--help --json` still lists them. `defineCli({ suggest })` takes a hook for global help that reads local files only (no network, subprocess or prompt) and returns at most three `{ command, reason }` entries; `retired` lists removed or merged paths (`{ path, replacement, hint? }`), which fail with exit 2 and `_tag` `RetiredCommand`. No aliases, no argv forwarding.
- `ConfigManager` holds `<path>.lock` while it saves, so a config directory must be writable.
- Prompts need a terminal: guard them with `canPrompt()` and offer a flag for every prompt, except the presence confirmation of `ari approve` and the plan confirmation of `ari install --signing`, which deliberately have none (see `packages/ariadne/AGENTS.md`). `ctx.interactive` needs `prompts: true`, no positionals, stdin and stdout on a terminal and JSON mode off.
- Wrap subprocess failures with context so messages carry operation, input and cause. Never swallow `.nothrow()` results: inspect `exitCode` and surface stderr.

## Testing

- Test at the public boundary: spawn the CLI or call `cli.run(argv)`; call `command.run(ctx)` directly only for focused logic. Prefer integration tests over broad mocking.
- Pin every bug fix with a regression test that fails on the previous behaviour. Performance tests pin structural counters, never wall-clock budgets.
- `bun run test` runs the test files in parallel worker processes (`--parallel`, one per CPU core), each file in a fresh process state, so its `process.chdir` and `process.env` changes stay its own. Inside a file tests run one after another: many call `process.chdir` and mutate `process.env`, so never use `--concurrent`. An explicit `--timeout` wins over `test-setup.ts`'s 30 s default. Pass `--timeout 30000` to a multi-file `bun test` without `--parallel`: there Bun applies that default to the first file only, and it ignores the TOML `test.timeout`.
- Build fixtures with `mkdtempSync(join(tmpdir(), "<prefix>-"))` and remove them in `afterEach`. `git` and `npm` (11 or 12) must be on PATH.
- Pass command shims through a subprocess `env`, never by changing `process.env.PATH` in the test process. Isolate global Git config (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`) whenever a test uses a real host URL. Tests never contact real GitHub or GitLab services.
- The preload lets git use local paths only, so a git command that escapes its fixture cannot reach a network remote. A fixture with a stand-in `ssh` opts in with `git config protocol.ssh.allow always` in its own repository. A subprocess given its own `env` must keep the `GIT_CONFIG_*` variables. Run mutation checks of git or release code only in a throwaway clone without a remote.

## Git Hooks and Custom Checks

`lefthook.yml` runs Biome in write mode on staged `*.{jsx,tsx,ts,js,json}` files and re-stages what it fixes, then `ari scope --staged`, before every commit, and `ari verify` before every push; both need the global `ari` and pass when no task is active. Since #195 the pre-push `ari verify` re-runs no command; CI's `Ariadne Verify` job re-runs the checks, invariants, regression and command gates of a pull request's tasks with `ari verify --base`, and it is a required check on `develop`. Hooks are installed by lefthook's postinstall, which skips CI. Biome ignores `.ari/` and `.codex/hooks.json`, which ari writes.

`.argus/config.json` holds the repository's argus review questions, Biome rejects any `zod` import, and `bun run lint:size`, which CI runs after Biome, fails on any tracked `.ts` or `.tsx` file over 1000 lines; `tools/AGENTS.md` covers the details.

<!-- ari:begin -->
## Ariadne

This repository tracks work as Ariadne (`ari`) tasks. Work in this loop:

1. Run `ari next` and follow the one action it prints.
2. Change only files inside the active task's `scope`.
3. Run `ari check` to evaluate the current stage's gates.
4. Run `ari done`; it records evidence and advances. Fix what it reports and run it again.

ari is this project's memory: record what you learn with `ari note "<text>"` (`--global` for the whole project) and reload a task's context with `ari context`. Never record tokens or credentials, and record private host names and personal data only with `ari note --local`, which stays in this clone: `.ari/tasks/` and `.ari/knowledge/` are committed.
Before you ask a person to approve a design, run `ari memory --snapshot`.
If you are stuck, run `ari task <id> --block "<question>"`, file the answer that you suggest, or the reason for a changed contract, with `ari propose`, tell the person the one command that it prints, and stop. Only people decide: never run `ari memory --restore`, and start `ari approve` only when the session start says that you may.
Under `.ari/`, edit only the active task's design (`.ari/designs/<id>.md`), and its contract (`.ari/tasks/<id>.md`) only when the stage asks for it. `ari --help --json` describes every command.
<!-- ari:end -->
