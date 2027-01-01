# R5N CLI Monorepo - Agent Guidelines

Monorepo of zero-dependency CLIs, each one native binary per platform, written in Blood: atlas, sisyphus, hydra, argus and ariadne. The former TypeScript programs are in the history, up to commit 0caa6091; nothing here needs TypeScript, Bun or Biome.

This file holds what every change needs. **Before changing a directory listed here, read its own guide:**

| Directory | Guide covers |
|-----------|--------------|
| [`pkg/atlas`](pkg/atlas/AGENTS.md), [`pkg/sisyphus`](pkg/sisyphus/AGENTS.md), [`pkg/hydra`](pkg/hydra/AGENTS.md), [`pkg/argus`](pkg/argus/AGENTS.md), [`pkg/ariadne`](pkg/ariadne/AGENTS.md) | toolchain, layout, tests and packaging of each CLI; for sisyphus also the release path, ledger and providers, for hydra the runner lifecycle and supervisor, for argus the review state, syntax engine, model calls and HTML viewer, for ariadne the contracts, gates, memory and hooks |
| [`docs/blood-layout.md`](docs/blood-layout.md) | the shape that all Blood members share, `clikit`, tests, naming |
| [`scripts`](scripts/AGENTS.md) | tests, packaging, release tools, checks of the workflows and documents |
| [`.github`](.github/AGENTS.md) | CI, releases, npm publishing |

Keep this file under 150 lines. Detail that only one package needs belongs in that package's guide, and user-facing behaviour belongs in its README or `docs/`.

## Quick Reference

| Task | Command |
|------|---------|
| Install the pinned Blood toolchain in `~/.blood`, once per machine and after a move of the pin | `sh scripts/install-blood.sh` |
| Fetch the locked Blood packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Install the repository's own tools and the git hooks, once per checkout | `npm ci` |
| Type check every member | `~/.blood/bin/blood check` |
| Lint every member (must report no findings) | `~/.blood/bin/blood lint` |
| Test a CLI or `clikit` | `sh scripts/test.sh <package>`, such as `sh scripts/test.sh atlas`; `-k export:` for one area |
| Test the scripts, the workflows and the documents | `sh scripts/test.sh repository` |
| Check file sizes | `sh scripts/file-size.sh` |
| Write or compare a CLI's command-line contract | `sh scripts/contract.sh <cli> [--check | --against <git-ref>]` |
| Preview a diff's argus checks (no model call) | `npx argus run --dry-run --base <rev>` |
| Lint workflows | `actionlint` |
| Run the sisyphus that releases this repository, the argus that reviews it or the ari that tracks its tasks | `npx sis <command>`, `npx argus <command>`, `npx ari <command>`: the published versions that `package.json` pins, not the sources in `pkg/` |
| Describe a CLI for tools | `npx ari --help --json` (`<command> --help --json` for one command) |

Run one `blood` command at a time in a checkout.

## Core Mandates

- **Language:** programs and tools are Blood; `sh` for short glue. JavaScript only where the host demands it: the HTML viewer of argus in a browser, and the entry files `pkg/ariadne/npm/ariadne/run-entry.js` and `pkg/hydra/npm/hydra/service-entry.js`, which processes of older versions still read.
- **npm:** only installs the pinned tools and publishes. Never publish by hand with `npm publish`; the release workflow does it.
- **Dependencies:** the published packages have none beyond their own platform packages. Everything pinned is pinned to an exact version.
- **Comments:** only what the code cannot say: a reason, a limit, the source of a rule.
- **File size:** files over 1000 lines are unacceptable; split along module seams.
- **Commits and docs:** conventional commits, imperative subject, body explains why; British English in commit messages, READMEs and comments. Never add AI attribution or co-author trailers.

## Project Structure

```
pkg/         one directory per package; workspace.blood takes in every one of them
  atlas/     @r5n/atlas     published: profile-based env composition
  sisyphus/  @r5n/sisyphus  published: monorepo versioning and releases via "stones" (bins: sis, sisyphus)
  hydra/     @r5n/hydra     published: self-hosted GitHub Actions runner fleet manager
  argus/     @r5n/argus     published: incremental syntax-aware reviews with decision models; argus/viewer is its HTML viewer
  ariadne/   @r5n/ariadne   published: task contracts, CLI-evaluated gates and tiered memory for coding agents (bins: ari, ariadne)
  clikit/    Blood library: the CLI shell that every CLI shares
docs/        the guides for users, docs/<cli>/, and docs/blood-layout.md
assets/      the logos
scripts/     tests, packaging and release tools that the packages share, and the tests of the repository
.github/     workflows, and the composite actions that install Blood and the pinned tools
```

- Tests live beside what they test, in `*_tests.blood` files. Each published CLI has an npm launcher package and one package per platform under its `npm/`. What two packages share stands beside `pkg/`, never in a package.
- The recordings below `*/fixtures/typescript` are what the TypeScript programs answered. Nothing can record them again, and nobody edits one by hand: when a program is meant to differ, take that part out of the comparison and assert the new behaviour in the test.

## Versions and Pins

| Where | Value |
|-------|-------|
| `workspace.blood` `toolchain` | Blood `0.0.30` for every member; `scripts/install-blood.sh` pins each platform archive's SHA-256, so move both together, then run `sh scripts/notices.sh`, and `blood pkg update` in `pkg/sisyphus/` and `pkg/ariadne/`: the root `package.lock` pins Blood's own packages at the toolchain's tag |
| `package.json` and `package-lock.json` | the released `@r5n/sisyphus`, `@r5n/argus` and `@r5n/ariadne` that release, review and track this repository, and lefthook |
| Release workflow `NPM_VERSION` | `11.21.3` (latest npm 11), bootstrapped into `$RUNNER_TEMP` |
| `ci.yml` `BUN_IMAGES` | digest-pinned `oven/bun` images: people install and start the CLIs with Bun, so the entry files are tested with it |

## Commands and Errors

- `--help/-h`, `--interactive/-i`, `--version/-v` and `--json/-j` are global. Atlas has no menu, so no `-i`, and prints its version with `-V`. Parsing is strict; no aliases of commands.
- In JSON mode stdout carries exactly one document, so logs, prompts and subprocess output go to stderr. Failures write `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.
- Exit codes: 0 success or a cancelled prompt, 1 an expected failure, 2 a usage error. Commands return an `Outcome` or fail with a `Fault` that carries a specific `_tag`; only `exec` turns them into output and an exit code.
- Removed or merged commands are listed as retired paths, which fail with exit 2, `_tag` `RetiredCommand` and the replacement.
- Prompts need a terminal; offer a flag for every prompt, except the presence confirmation of `ari approve` and the plan confirmation of `ari install --signing`, which deliberately have none (see `pkg/ariadne/AGENTS.md`).
- Failures of a subprocess carry operation, input and cause. Never swallow an exit code: surface stderr.

## Testing

- Test at the public boundary: `exec` with substituted services, or the built binary. Prefer integration tests over broad mocking.
- Pin every bug fix with a regression test that fails on the previous behaviour. Performance tests pin structural counters, never wall-clock budgets.
- Give each test its own home directory and environment, passed explicitly; never read the real home, network or user configuration. `git` and `npm` (11 or 12) must be on PATH.
- Isolate global Git config (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`) whenever a test uses a real host URL. Tests never contact real GitHub or GitLab services.
- Run mutation checks of git or release code only in a throwaway clone without a remote.

## Git Hooks and Custom Checks

`lefthook.yml` runs `ari scope --staged` before every commit and `ari verify` before every push; both need the global `ari` and pass when no task is active. Since #195 the pre-push `ari verify` re-runs no command; CI's `Ariadne Verify` job re-runs the checks, invariants, regression and command gates of a pull request's tasks with `ari verify --base`, and it is a required check on `develop`. Hooks are installed by lefthook's postinstall, which skips CI.

`.argus/config.json` holds the repository's argus review questions, and `sh scripts/file-size.sh` fails on any tracked source file over the limit; `scripts/AGENTS.md` covers the details.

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
