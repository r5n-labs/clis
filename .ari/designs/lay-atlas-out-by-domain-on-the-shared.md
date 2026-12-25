# Lay atlas out by domain on the shared clikit library

## Problem

After the workspace task, `clikit` holds the shell every Blood CLI shares, but atlas still carries its own copies of it (`fault.blood`, `out.blood`, `sys.blood`, the docs table, scan and usage wording in `cli.blood`, the help and version documents in `app.blood`, the generic helpers in `harness_tests.blood`), and its 30 sources sit flat in `atlas/`. The copies would drift from clikit, and the flat directory is not the layout `docs/blood-layout.md` sets for every Blood CLI, which the ports of sisyphus, hydra, argus and ariadne will copy from atlas.

## Context

- `docs/blood-layout.md` sets the folders (`src/` with `main.blood`, `cli/`, `commands/`, `domain/`, `services/`, `platform/`, `testing/`), one namespace per package, `src: "src"` in the manifest and a `clikit` `Dep` with `allow_ffi: true`.
- Blood 0.0.19, checked in a scratch copy of this checkout: with `src: "src"` Blood loads every file under `src/` recursively, and files in different folders of one namespace still call each other's `priv` free functions by short name, so the move changes no visibility. A `pub` helper in clikit's `*_tests.blood` is visible to atlas's tests, so `run_in` and `spawn_atlas` can sit on `clikit.captured` and `clikit.spawn`. `blood test atlas` picks atlas's 118 tests and none of clikit's; a bare `blood test` would pick both members.
- A prototype of this move (moves, the clikit call sites and a `groups.blood` split out of `run.blood`) passed all 118 atlas tests, `blood check` and `blood lint` at the root, and built a release binary of the same size as before.
- Develop has since released atlas as a unit: `.sisyphus/config.json` lists `atlas/cli.blood` under `versionFiles`, because the release writes the version into its `VERSION` constant. The release stops when a version file is missing, so the entry has to follow the constant. No Blood source of atlas changed on develop meanwhile.
- `atlas/scripts/pack.sh` and `launcher-test.sh` read `version` from `atlas/package.blood`, and `cli_tests.blood` compares it with the binary's `--version`; both stay.
- The workspace task's checks are re-run at this pull request's head by `ari verify --base`, and its contract locks no atlas source, so this move cannot fail it.
- No committed knowledge entry mentions Blood (`ari memory --search blood`).

## Options

1. **Move the files only, keep atlas's copies of the shell.** Smallest diff, but the copies drift from clikit, and every later port would have to choose which one to follow.
2. **Move the files and switch atlas to clikit in one step.** Every shared piece then has one home and atlas is the reference port. Costs qualified names (`clikit.Fault`, `clikit.report_outcome`) at each call site, since Blood has no imports, and a larger diff.
3. **Switch to clikit first, move in a later task.** Two passes over the same files, and a pull request in between whose layout matches neither the old nor the new guide.

## Decision

Option 2, in one task, so the binary and the tests are measured once against the flat atlas. The map:

- `main.blood` -> `src/main.blood`, providing `clikit.Sys.Live` and `Groups.Live`.
- `cli.blood` -> `src/cli/spec.blood`: the derived `Cli`, `command_docs()`, `retired_paths()`, `exit_codes()` and `info()`, the `clikit.Info` the shell reads; its scan and usage wording are gone, now `clikit.scan` and `clikit.parse_fault`. `app.blood` -> `src/cli/app.blood` (`exec`, dispatch, help, and `cli_json` wrapping `clikit.cli_json` with atlas's suggestions); its inline retired-path fault and version document give way to `clikit.retired_fault` and `clikit.report_version`, which the `no-copies` check cannot see because they were never named functions, so the implementation confirms by hand that neither is left, `suggest.blood` and its tests -> `src/cli/`, `cli_tests.blood` -> `src/cli/cli_tests.blood`, the tests of the whole command line.
- The `VERSION` constant moves with `cli.blood`, so its `versionFiles` entry in `.sisyphus/config.json` becomes `atlas/src/cli/spec.blood`. `repository-units.test.ts` reads both version files of the real configuration, so it fails when the entry and the constant part.
- `init`, `profiles`, `export` and their tests -> `src/commands/`; `run.blood`, `run_tests.blood`, `run_signal_tests.blood`, `run_terminal_tests.blood` -> `src/commands/run/` as `run.blood`, `run_tests.blood`, `signal_tests.blood`, `terminal_tests.blood`.
- `text`, `paths`, `dotenv`, `config`, `discovery`, `resolve` and their tests -> `src/domain/`; `private_file.blood` -> `src/services/`; the `Groups` service, split out of `run.blood`, -> `src/platform/groups.blood`.
- `harness_tests.blood` -> `src/testing/harness_tests.blood`, keeping only atlas's own `run_in`, `NoGroups`, `put`, `atlas_bin` and `spawn_atlas`; `run_harness_tests.blood` -> `src/testing/signal_harness_tests.blood`.
- `fault.blood`, `out.blood` and `sys.blood` are deleted; their users call `clikit.*`.

Every file stays in `namespace atlas`. `package.blood` gains `src: "src"` and the `clikit` `Dep`; `scripts/test.sh` runs `blood test atlas`. `atlas/AGENTS.md` gets the new layout table, the root guide the new test location, and the layout doc the rule for folder-wide and per-area test files that atlas needs (`cli/cli_tests.blood`, `commands/run/signal_tests.blood`) and a change to its one-file rule: the named folders of `src/` exist from their first file, because atlas's `services/` and `platform/` each hold one, and the one-file rule keeps applying to every other folder. `atlas/docs/release.md` says the `Blood` job checks and lints at the root and tests clikit. The checks pin the unchanged set of test names by a checksum, and the release size against the flat atlas of the task's base commit, which the `size` check extracts with `git archive` and builds with the same script on the same machine, with 0.6% of slack for toolchain noise; so `Ariadne Verify`, whose `ubuntu-latest` runner has a newer Clang than the `Blood` job and no recorded size, compares like with like.

## Acceptance criteria

- AC-1: atlas's sources live under `atlas/src/` in the layout's folders, all `snake_case` and in `namespace atlas`, with `src: "src"` and the `clikit` `Dep` (`allow_ffi: true`) in `package.blood` and no other `.blood` file at the top.
- AC-2: atlas defines none of clikit's pieces, uses them as `clikit.*`, describes itself through one `clikit.Info` in `src/cli/spec.blood`, and builds its harness on clikit's.
- AC-3: the same 118 test names, all passing with none refused, the launcher test passing, and a release binary within budget and at most 0.6% above the base commit's flat atlas built on the same machine.
- AC-4: `scripts/test.sh` runs `blood test atlas`; `atlas/AGENTS.md`, the root guide and the layout doc describe the layout as built.

## Scope

`atlas/**` (sources moved and switched to clikit, `package.blood`, `scripts/test.sh`, `AGENTS.md`, `docs/release.md`), the root `AGENTS.md`, `docs/blood-layout.md` and the one `versionFiles` path in `.sisyphus/config.json`. Left alone: `clikit/`, `workspace.blood`, tools and CI (the workspace task set them up), `packages/**` and the release workflows (locked).

## Risks and open questions

- Linux binary sizes are measured only in CI. If the move grows a binary past the slack, the size check fails and the cause is looked at rather than the bound raised.
- The contract was corrected after the start, and a person accepts that change: the `layout` check's `find` lacked `-type f`, so it matched the `atlas/.blood` store directory that every atlas script creates, the `size` check compared against fixed sizes measured on other runners than `Ariadne Verify`'s, and after develop was merged it still named the old base and left `.sisyphus/config.json` out of the scope.
- `cli_tests.blood` reads `package.blood` relative to the working directory, which `scripts/test.sh` sets to `atlas/`; running `blood test atlas` from elsewhere would fail that one test, so the guide keeps saying to run tests through the script.
