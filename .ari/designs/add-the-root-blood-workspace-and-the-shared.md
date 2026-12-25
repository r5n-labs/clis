# Add the root Blood workspace and the shared clikit library

## Problem

Atlas in Blood is one flat directory, and sisyphus, hydra, argus and ariadne are being ported the same way. Each port would copy atlas's `Fault`, its output documents, its command-line shell around `std.cli`, its `Sys` service and its test harness, and the copies would drift. There is no Blood workspace, so nothing ties the ports together and each would carry its own toolchain pin. `docs/blood-layout.md` defines the target; this task lays down its shared half: the root `workspace.blood`, the `clikit` library, the pin's new home and CI's root-level check.

Two earlier contracts for this work could not be met. The first locked `atlas/*.blood`, which also matches `atlas/package.blood`, whose toolchain line has to go. The second, `lay-down-the-blood-workspace-and-clikit-with`, locked every atlas source, which the follow-up task moves in the same pull request, and left `release-workflow-units.test.ts` out of its scope, which the pin move has to change. The verify reference says a later task's commit that changes a locked file fails the task that locked it, while the ari guide says a done task is judged at its finishing commit; this contract depends on neither and locks only what neither task touches. Neither replaced task was ever committed, and this change commits neither: their files stay out of every commit until a person removes them.

## Context

- `atlas/fault.blood`, `atlas/out.blood`, `atlas/sys.blood`, `atlas/cli.blood` (the docs table, `scan`, `retired_match`, `parse_fault`), `atlas/app.blood` (`command_json`, `cli_json`, the version output, the retired-path fault) and `atlas/harness_tests.blood` hold the shared pieces today, all in `namespace atlas`.
- Blood 0.0.19, checked in a scratch copy of this checkout: `toolchain` is root-only once a `workspace.blood` exists, and Blood finds the workspace by walking up from a member directory, so the pin leaves `atlas/package.blood`. `blood check` and `blood lint` at the root cover both members: a type error planted in either one fails the root check. A library that wires std's extern services (`Sys.Live` uses `std.sys.FsSys`) needs `ffi: Ffi {}`, and a package that depends on it needs `allow_ffi: true` on its `Dep`, or Blood refuses `Sys.Live` and the tests that reach it. Across packages only `pub` items are visible, always qualified (`clikit.Fault`). A `pub` helper in a library's `*_tests.blood` is visible to the tests of a dependent member, and test files never reach a build.
- Test selection, checked the same way: a bare `blood test` covers every member from any directory (atlas's unchanged script picks 145 tests: atlas's 118 and clikit's 27), and `blood test clikit` run inside `clikit/` also picks each dependent's tests that call clikit (104 once atlas uses it, failing without atlas's binary), so `clikit/scripts/test.sh` filters with `-k clikit:`.
- `atlas/scripts/build-release.sh` reads the pin with `sed` from `atlas/package.blood`, and `tools/scripts/blood-install.test.ts` reads it the same way. Since #213 `tools/github/blood/action.yml` reads it from its `package` input (default `atlas/package.blood`), and the release workflow's binary jobs pass `<root>/package.blood` for each release unit; `tools/scripts/release-workflow-units.test.ts` pins that input. Once the pin leaves atlas, that file pins nothing. `pack.sh` and `launcher-test.sh` read atlas's `version`, which stays.
- `ari verify --base` re-runs every task's checks at the pull request's head on `ubuntu-latest`, so this task's checks must still pass after the follow-up moves atlas; none of them names an atlas source.
- No committed knowledge entry mentions Blood, the toolchain or a workspace (`ari memory --search blood`, `--search workspace`).

## Options

1. **Keep atlas self-contained and copy its files into each port.** No new package and no pin move, but every fix to the shared shell has to be made five times, and the ports' JSON contracts drift apart.
2. **A `clikit` library in the workspace, generalised by a description value.** Each CLI passes a `clikit.Info` (name, version, description, command docs, exit codes, retired paths, passthrough command) to the shell functions. Costs a pin move and qualified names (`clikit.x`) at every call site, since Blood has no imports.
3. **One package per piece (`clikit-fault`, `clikit-out`, ...).** Finer dependencies, but five manifests and five `Dep` lines per CLI for code that is always used together, and every boundary forces `pub`.

## Decision

Option 2. One library keeps the shared contract in one place, and the description value replaces every atlas constant the shell read (`NAME`, `VERSION`, `command_docs()`, `retired_paths()`, `exit_codes()`, `RUN_COMMAND`) without callbacks, which Blood cannot store. Layout inside `clikit/src/`, every file in `namespace clikit`:

- `fault.blood`: `Fault`, `USAGE_TAG`, `USAGE_CODE`, `usage_error`, `fault`, `io_fault`, `describe_io`, as atlas has them.
- `out.blood`: `Outcome`, `pretty`, `STDOUT_FAILED`, `write_stdout`, `write_stderr`, `opt_json`, `str_json`, `fault_json`, `report_fault`, `report_outcome`, as atlas has them.
- `cli/info.blood`: `OptionDoc`, `CommandDoc`, `Info`, `is_passthrough`, `exit_codes_text(info)`.
- `cli/help.blood`: `option_json`, `command_json(doc, usage)`, `cli_json(info, spec, suggestions)` (the CLI passes its own suggestions document) and `report_version(info, json)`.
- `cli/scan.blood`: `Scan`, `scan(info, args)`, `retired_match(info, found)` and `retired_fault(info, path, replacement)`; the passthrough check needs a non-empty `passthrough`, because with an empty one the first operand's empty command would otherwise match.
- `cli/usage.blood`: `parse_fault(info, spec, err)` and its private helpers; the "Unknown option --x for run" wording names `info.passthrough`, which atlas will set to `run`.
- `platform/sys.blood`: `PRIVATE_MODE`, `Sys`, `Sys.Live`, `Sys.Fixed`, as atlas has them.
- `testing/harness_tests.blood`: `Ran`, `env_with`, `captured`, `spawn(bin, dir, home, args, pairs)`, `doc_of`, `error_field`, `str_at`, `strings_at`, `mode_bits`, all `pub`.
- `*_tests.blood` beside each file, every test named `clikit:`, with `cli/toy_tests.blood` holding a small derived CLI that the shell tests drive; `scripts/test.sh` runs `blood test clikit -k clikit:` inside `clikit/`.

The root `workspace.blood` lists `clikit` and `atlas` and pins 0.0.19 (moving to 0.0.20 is another task's job); `install.sh`'s message, `build-release.sh` (`$here/../workspace.blood`) and `blood-install.test.ts` read it there. The action's `package` input defaults to `workspace.blood`, and when the file it is given pins no toolchain, it reads the nearest `workspace.blood` above it, as Blood itself does; so the release workflow, which is locked here, keeps passing `<root>/package.blood` and gets the workspace pin, and a CLI outside any workspace could still pin its own. The alternative, dropping the input and editing the release workflow, would reopen the release path that #213 just settled. CI's `Blood` job runs `blood check` and `blood lint` at the root, then `sh clikit/scripts/test.sh`, then the atlas steps, and `workflows.test.ts` pins that order. Atlas keeps its own copies until the follow-up task switches it to clikit, so its behaviour cannot change here. The layout doc gains what the prototype taught: the `allow_ffi` dependency, `domain/` reading through `std.sys.Fs`, `std.sys.Env` and `clikit.Sys`, the `commands/run/` folder, one namespace per package, and why clikit's script filters with `-k`. The checks read the `blood test` summary line, because a run that refuses a test can still exit 0.

## Acceptance criteria

- AC-1: `workspace.blood` lists `clikit` and `atlas` and pins 0.0.19, `atlas/package.blood` pins nothing, the release script and the install test read the pin from `workspace.blood`, the action does by default and from the workspace above a member's `package.blood`, `.gitignore` ignores `/.blood/` and `clikit/.gitignore` ignores `.blood/` and `.build/`.
- AC-2: `clikit/` is a Blood library in `namespace clikit`, laid out as the layout doc says, with the fault, output, shell, `Sys` and harness pieces generalised by `clikit.Info` without changing what atlas would print.
- AC-3: every clikit test is named `clikit:`, `sh clikit/scripts/test.sh` runs exactly those with none refused, and they cover each piece listed in the contract.
- AC-4: atlas's suite (no test failed, skipped or refused), launcher test and release build pass, and `blood check` and `blood lint` at the root report nothing.
- AC-5: CI's `Blood` job checks and lints at the root, then tests clikit, then runs the atlas steps, and `workflows.test.ts` pins that order.
- AC-6: the layout doc describes the layout as built with the five corrections, the root guide (still under 150 lines), `tools/AGENTS.md`, `.github/AGENTS.md`, `atlas/AGENTS.md` and `atlas/docs/release.md` name `workspace.blood` for the pin, and `.github/AGENTS.md` describes the root check and the clikit step.

## Scope

New: `workspace.blood`, `clikit/**`. Changed: `atlas/package.blood` (pin removed), `atlas/scripts/build-release.sh`, `tools/github/blood/action.yml` and `install.sh`, `tools/scripts/blood-install.test.ts`, `workflows.test.ts` and `release-workflow-units.test.ts`, `.github/workflows/ci.yml` (the `Blood` job only), `.gitignore`, `docs/blood-layout.md` and the guides named in AC-6. Left alone: every atlas source and test, `packages/**` and the release workflows (locked); atlas's move onto clikit is the follow-up task.

## Risks and open questions

- Until the follow-up lands, a bare `blood test` in atlas's script also runs clikit's tests; both pass. The follow-up names the member.
- Locally `~/.blood/bin/blood` is 0.0.20, which refuses the 0.0.19 pin; `BLOOD_TOOLCHAIN=0.0.19` selects the pinned release. CI installs exactly 0.0.19, so its checks need nothing extra.
- The release binary cannot change here, since atlas does not link clikit yet.
