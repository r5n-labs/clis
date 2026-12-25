# Port sisyphus to Blood: init and the CI workflows

## Problem

`sis init` is the first command of every project: it writes `.sisyphus/config.json`, records the release baseline and, with `--ci`, installs the GitHub or GitLab workflows. The Blood build declares it with every option and then refuses it (`sis init is not available in this build yet`), although its own help suggestions and refusals tell people to run it.

## Context

- TypeScript: `packages/sisyphus/src/commands/init.ts` (settings, `--force`, `--default`, the baseline, the result), `init-ci.ts` (selection, provider, overwrite rules, next steps) and `ci/CiGenerator.ts` with four templates under `ci/templates/`. Cases: `tests/commands/cli-contract.test.ts` (`init`), `tests/commands/init-ci.test.ts`, `tests/commands/init.test.ts` (the form only) and `tests/ci/*.test.ts` (the behaviour of the template scripts).
- Blood: `cli/spec.blood` and `cli/doc.blood` already describe the command; `cli/shell.blood` refuses it. `services/config.blood` saves changes with the layout kept (`save_config`), and a new file holds `$schema` and the settings that differ from the defaults. `cli/repo_state.blood` knows the workflow paths and `has_gitlab_job`. `services/provider/client.blood` has `detect_provider`.
- Blood has no prompt library: `sis -i`, `stone`, `roll` and `version` behave everywhere as TypeScript does outside a terminal, and `docs/changes-from-ts.md` says so for each.
- Blood has no way to embed a file. A raw string (`r#"…"#`) spans lines and takes every byte as written.
- The Blood build reports version `0.1.0` until it is packaged, and the workflows pin the version of the build that wrote them.

## Options

1. Templates as raw string constants in Blood sources, compared byte for byte with the TypeScript templates by a test. One binary, no files beside it.
2. Read the templates from files shipped beside the binary. The binary is one file by design, and a missing file would be a failure at run time.
3. For `--default --force`: write every default into the file, as TypeScript does, or write what a new project gets plus the release state. The first would bring back the long file that the new-project rule removed on purpose.

## Decision

Option 1, and the second form of option 3.

- `domain/ci_workflow.blood`: `WorkflowKind`, the paths, `has_gitlab_job` (moved from `repo_state.blood`, which uses the enum now) and `generate_workflows(provider, version, kinds)`. `domain/ci_github.blood` and `domain/ci_gitlab.blood` hold the four templates verbatim.
- `commands/init.blood`: `InitArgs`, one table from flag to config path and value (the order in which TypeScript names the flags), `run_init` with the checks in TypeScript's order, `resolve_baseline` and the result `{ lastStone, path, status }`. The settings and the baseline are saved in one write, where TypeScript saves twice; a run that stops in between leaves no half-initialised file.
- `commands/init_ci.blood`: `parse_ci_selection`, the provider check (`UnsupportedCiProvider`), the GitLab jobs that a partial selection keeps, `WorkflowsExist`, the preview, the files and the next steps, with the result `{ dryRun, files, nextSteps, provider, sisyphusVersion }`.
- `services/config.blood`: `reset_config(root, changes)` beside `save_config`, under the same lock: the file becomes `$schema` and its `currentRelease`, `lastStone` and `stones`, then the changes. The effective settings equal TypeScript's reset.
- Prompts: none. Without setting flags `init` does what TypeScript does outside a terminal, and existing workflows need `--yes` or `--dry-run`. The two sentences that send people to prompts (`or use -i to edit it`, `and following the prompts`) are left out, because this build has neither.
- `cli/shell.blood` reads the toggles: `true` from the parser, `false` from a `--no-<flag>` token, because `std.cli` cannot tell an absent toggle from a negated one.
- Tests. `commands/init_tests.blood` and `commands/init_ci_tests.blood` (`cli:`) run both CLIs in twin repositories and compare exit code, JSON document, failure document and files: every case of the two TypeScript test files, the settings one by one, and the refusals. The configs are compared as effective settings (merged over the defaults), because the files differ on purpose, and with exact texts for the Blood file. A template test compares all four constants with the TypeScript files. `config:` tests cover `reset_config`.

The behaviour tests in `tests/ci/` run the scripts inside the templates. They keep covering this copy while it equals the TypeScript one, so they are not ported here; they must be before `packages/sisyphus` is removed, and `sisyphus/AGENTS.md` says so.

## Acceptance criteria

- AC-1: `sis init` creates, merges, resets and keeps the config as TypeScript does.
- AC-2: `sis init --ci` writes and previews the same workflows, with the same results and refusals.
- AC-3: every refusal has TypeScript's exit code, tag, message and hint and changes nothing.
- AC-4: docs, layout table, file sizes, check and lint.

## Scope

Inside: `sisyphus/**` and this design. Left alone: `packages/**`, `tools/**` and `atlas/**` (locked), packaging and CI, the version the build reports, and the interactive form.

## Risks and open questions

- Until the build is packaged, `sis init --ci` pins `@r5n/sisyphus@0.1.0`, the version of this build. The binary is not published, so nobody gets such a workflow; packaging sets the version.
- The two copies of the templates can drift only if a change skips the test that compares them.
