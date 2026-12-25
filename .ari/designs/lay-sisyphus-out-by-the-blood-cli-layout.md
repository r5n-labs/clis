# Lay sisyphus out by the Blood CLI layout standard

## Problem

`sisyphus/` holds 142 Blood files in one flat directory. The owner decided that every Blood CLI follows one layout, written down in `docs/blood-layout.md` (branch `feat/blood-layout`, commit e0e4a66a): `package.blood` with `src: "src"`, sources under `src/` in domain folders, each test file beside its source. The remaining slices (roll, init, packaging) should land in that layout, so the move comes first and alone.

## Context

- The standard: `src/main.blood`; `cli/` (argument spec, help, routing, suggestions), `commands/` (one file per command), `domain/` (pure logic), `services/` (git, gh, npm and file-system wrappers), `platform/` (signals, processes, terminals), `testing/` (harnesses). `foo_tests.blood` sits beside `foo.blood`; a folder with one file stays flat; three or more files with one prefix fold into a folder; files are `snake_case`. One package, one namespace: every file keeps `namespace sisyphus`, and `priv` functions stay visible across folders (the standard checked this on Blood 0.0.19; this task confirms it on 0.0.20 by building and testing).
- The standard also describes a shared `clikit` package and a root `workspace.blood`. Neither exists on any branch (`origin/feat/blood-layout` adds only the document), and a root `workspace.blood` would force the toolchain pin out of `atlas/package.blood`, which this task must not touch. The pin therefore stays in `sisyphus/package.blood`.
- Tests find the repository through `SIS_BIN` (`<repo>/sisyphus/.build/sisyphus`), never through source paths, so moving sources does not change any test. Text references to file names exist only in `sisyphus/AGENTS.md`.
- The checks of the earlier sisyphus tasks run `cd sisyphus && blood lint *.blood`; after the move that glob names only `package.blood`, which lints clean, so those recorded checks still pass. New checks lint `$(find src -name '*.blood')`.

## Options

1. Move every file into the standard's folders now and leave `clikit` to the task that creates it (chosen).
2. Create `clikit` and a root `workspace.blood` in this task: it would edit `atlas/` and decide the shared API alone, while the standard's owner is still writing it.
3. Wait for `clikit`: it blocks every remaining slice for an unknown time.

## Decision

Option 1. `git mv` every file (so git records renames), add `src: "src"` to `package.blood`, and rewrite the file names in `sisyphus/AGENTS.md` (its lint command, the layout table and a paragraph naming the folders and what moves into `clikit` later). No source line changes. The map, by target folder:

- `src/`: `main.blood` -> `main.blood`, `version.blood` -> `version.blood`
- `src/cli/`: `cliargs.blood` -> `spec.blood`, `clidoc.blood` -> `doc.blood`, `clihelp.blood` -> `help.blood`, `clitokens.blood` -> `tokens.blood`, `shell.blood` -> `shell.blood`, `suggest.blood` -> `suggest.blood`, `repostate.blood` -> `repo_state.blood`, `fault.blood` -> `fault.blood`, `out.blood` -> `out.blood`, `vtstrip.blood` -> `vt_strip.blood`, `cli_tests.blood` -> `shell_tests.blood`, `cli_route_tests.blood` -> `tokens_tests.blood`, `cli_help_tests.blood` -> `help_tests.blood`, `cli_suggest_tests.blood` -> `suggest_tests.blood`
- `src/commands/`: `checkcmd.blood` -> `check.blood`, `cli_check_tests.blood` -> `check_tests.blood`, `stonecmd.blood` -> `stone.blood`, `stonemode.blood` -> `stone_mode.blood`, `cli_stone_tests.blood` -> `stone_tests.blood`
- `src/commands/roll/`: `rollplan.blood` -> `plan.blood`, `rollplan_tests.blood` -> `plan_tests.blood`, `rollpr.blood` -> `pr.blood`, `rollpr_tests.blood` -> `pr_tests.blood`, `rollpr_more_tests.blood` -> `pr_more_tests.blood`, `prbody.blood` -> `pr_body.blood`
- `src/commands/version/`: `versioncmd.blood` -> `command.blood`, `versioninput.blood` -> `input.blood`, `versionpr.blood` -> `pull_request.blood`, `cli_version_tests.blood` -> `command_tests.blood`, `cli_version_pr_tests.blood` -> `pull_request_tests.blood`, `cli_version_merge_tests.blood` -> `pull_request_merge_tests.blood`
- `src/domain/`: `bump.blood` -> `bump.blood`, `versions_tests.blood` -> `bump_tests.blood`, `commit.blood` -> `commit.blood`, `commit_tests.blood` -> `commit_tests.blood`, `graph.blood` -> `graph.blood`, `graph_tests.blood` -> `graph_tests.blood`, `plan.blood` -> `plan.blood`, `plan_tests.blood` -> `plan_tests.blood`, `planhash.blood` -> `plan_hash.blood`, `semver.blood` -> `semver.blood`, `stone.blood` -> `stone.blood`, `stones_tests.blood` -> `stone_tests.blood`, `summary.blood` -> `summary.blood`, `summary_tests.blood` -> `summary_tests.blood`, `text.blood` -> `text.blood`, `jsonx.blood` -> `json.blood`
- `src/platform/`: `proclock.blood` -> `process_lock.blood`, `lock_tests.blood` -> `process_lock_tests.blood`, `lock_interop_tests.blood` -> `process_lock_interop_tests.blood`
- `src/services/`: `changelog.blood` -> `changelog.blood`, `changelog_tests.blood` -> `changelog_tests.blood`, `commits.blood` -> `commits.blood`, `commit_git_tests.blood` -> `commits_tests.blood`, `config.blood` -> `config.blood`, `config_tests.blood` -> `config_tests.blood`, `glob.blood` -> `glob.blood`, `scan.blood` -> `scan.blood`, `scan_tests.blood` -> `scan_tests.blood`, `stones.blood` -> `stones.blood`, `stones_store_tests.blood` -> `stones_tests.blood`, `writer.blood` -> `writer.blood`, `writer_tests.blood` -> `writer_tests.blood`
- `src/services/git/`: `git.blood` -> `git.blood`, `gitstate.blood` -> `state.blood`, `gitstate_tests.blood` -> `state_tests.blood`, `releasetree.blood` -> `release_tree.blood`, `releasetree_tests.blood` -> `release_tree_tests.blood`, `source.blood` -> `source.blood`, `source_tests.blood` -> `source_tests.blood`, `source_checkout_tests.blood` -> `source_checkout_tests.blood`
- `src/services/ledger/`: `ledger.blood` -> `handle.blood`, `ledger_tests.blood` -> `handle_tests.blood`, `ledger_more_tests.blood` -> `handle_more_tests.blood`, `ledger_interop_tests.blood` -> `interop_tests.blood`, `ledgerdata.blood` -> `data.blood`, `ledgerplan.blood` -> `plan.blood`, `ledgerplan_tests.blood` -> `plan_tests.blood`, `ledgerstore.blood` -> `store.blood`
- `src/services/npm/`: `npmartifacts.blood` -> `artifacts.blood`, `npmartifacts_tests.blood` -> `artifacts_tests.blood`, `npmpack.blood` -> `pack.blood`, `npmpack_tests.blood` -> `pack_tests.blood`, `npmpublish.blood` -> `publish.blood`, `npmpublish_tests.blood` -> `publish_tests.blood`, `pushstep_tests.blood` -> `publish_push_tests.blood`, `npmregistry.blood` -> `registry.blood`, `npmregistry_tests.blood` -> `registry_tests.blood`, `npmvisibility.blood` -> `visibility.blood`, `npmvisibility_tests.blood` -> `visibility_tests.blood`, `publishmanifest.blood` -> `manifest.blood`, `publishmanifest_tests.blood` -> `manifest_tests.blood`, `buildoutputs.blood` -> `build_outputs.blood`, `buildoutputs_tests.blood` -> `build_outputs_tests.blood`
- `src/services/provider/`: `forge.blood` -> `forge.blood`, `github.blood` -> `github.blood`, `github_tests.blood` -> `github_tests.blood`, `gitlab.blood` -> `gitlab.blood`, `gitlab_tests.blood` -> `gitlab_tests.blood`, `provider.blood` -> `client.blood`, `provider_tests.blood` -> `client_tests.blood`, `providerrelease.blood` -> `release.blood`, `providerrelease_tests.blood` -> `release_tests.blood`
- `src/services/release/`: `releasesession.blood` -> `session.blood`, `releasesession_tests.blood` -> `session_tests.blood`, `localflow.blood` -> `local_flow.blood`, `localrelease.blood` -> `local.blood`, `localrelease_tests.blood` -> `local_tests.blood`, `preflight.blood` -> `preflight.blood`, `preflight_tests.blood` -> `preflight_tests.blood`, `prepared.blood` -> `prepared.blood`, `prepared_tests.blood` -> `prepared_tests.blood`, `resume.blood` -> `resume.blood`, `resume_tests.blood` -> `resume_tests.blood`, `rollback.blood` -> `rollback.blood`, `rollback_tests.blood` -> `rollback_tests.blood`, `abort.blood` -> `abort.blood`, `abort_tests.blood` -> `abort_tests.blood`, `carry.blood` -> `carry.blood`, `carry_tests.blood` -> `carry_tests.blood`, `carry_more_tests.blood` -> `carry_more_tests.blood`, `carry_failure_tests.blood` -> `carry_failure_tests.blood`, `runlock.blood` -> `run_lock.blood`, `runlock_tests.blood` -> `run_lock_tests.blood`
- `src/services/remote/`: `remote.blood` -> `host.blood`, `remote_tests.blood` -> `host_tests.blood`, `remotegit.blood` -> `git.blood`, `remotegit_tests.blood` -> `git_tests.blood`, `remoteurl.blood` -> `url.blood`, `remoteurl_tests.blood` -> `url_tests.blood`, `pushremote.blood` -> `push.blood`, `pushremote_tests.blood` -> `push_tests.blood`, `pushreconcile.blood` -> `push_reconcile.blood`, `pushreconcile_tests.blood` -> `push_reconcile_tests.blood`
- `src/testing/`: `harness_tests.blood` -> `harness_tests.blood`, `cli_harness_tests.blood` -> `cli_harness_tests.blood`, `npm_harness_tests.blood` -> `npm_harness_tests.blood`, `provider_harness_tests.blood` -> `provider_harness_tests.blood`, `publish_harness_tests.blood` -> `publish_harness_tests.blood`, `push_harness_tests.blood` -> `push_harness_tests.blood`

Names follow the standard: a `cmd` or `cli` prefix becomes the folder (`checkcmd` -> `commands/check`, `cliargs` -> `cli/spec`), run-together words gain underscores (`repostate` -> `repo_state`), and a prefix shared by three or more files becomes a folder (`npm*` -> `services/npm/`, `ledger*` -> `services/ledger/`, `version*` -> `commands/version/`). Tests named after an area rather than a file go beside the file they exercise (`versions_tests` -> `domain/bump_tests`, `commit_git_tests` -> `services/commits_tests`, `lock_tests` -> `platform/process_lock_tests`). `cli/fault.blood`, `cli/out.blood`, `cli/vt_strip.blood` and `testing/cli_harness_tests.blood` are the parts that move into `clikit` once it exists.

## Acceptance criteria

- AC-1: every source under `src/` in the standard's folders, tests beside their files, `snake_case` names, `src: "src"`, nothing but `package.blood` left at the top (checks `layout`, `blood`).
- AC-2: moves only; content changes limited to `package.blood` and `AGENTS.md`; namespace unchanged; renames in git (check `layout`, and `git diff -M --stat` for the reviewer).
- AC-3: `blood check` and `blood lint` over `src/` clean, and the whole suite passes (checks `blood`, `all`).

## Scope

`sisyphus/**` (moves, `package.blood`, `AGENTS.md`) and this design. `packages/**`, `tools/**` and `atlas/**` are locked.

## Risks and open questions

- Blood loads `src/` recursively; a scratch copy of this exact move built, linted clean and passed all 405 tests on 0.0.20 before this design.
- Test file names change, so cached verdicts are recomputed once; test names and their `-k` area prefixes do not change, so every recorded check keeps selecting the same tests.
- When `clikit` lands, its own task moves `fault`, `out`, `vt_strip` and the CLI harness into it and qualifies their uses; this task does not anticipate that API.
