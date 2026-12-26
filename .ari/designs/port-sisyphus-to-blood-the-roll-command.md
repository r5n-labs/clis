# Port sisyphus to Blood: the roll command

## Problem

The Blood executable declares `sis roll` with every option but refuses it as not ported. The services it needs exist from earlier slices (roll options and plan, the release session and its local steps, ledger planning, npm artifacts and publication, the push, provider releases, rollback, resume, abort, the run lock and the release PR flow), but nothing wires them into the command, and the TypeScript release report, the command's JSON result, has no Blood equivalent.

## Context

- TypeScript: `commands/roll.ts` (mode routing, new release, options, preview), `roll-output.ts` (args, report state, consent, npm tag), `roll-release.ts` (the release run, local snapshot and rollback, visibility), `roll-publish.ts` (mode flag checks, publish-only, abort, resume), `services/release-report.ts` (`buildReleaseReport`), `services/ReleaseOrchestrator.ts` (step order).
- cli-core writes no `{ error }` document once a command wrote its result (`renderFailure(error, { json: json && !documentWritten() })`), so a failed roll in JSON mode prints the `failed` report only, then the failure on stderr.
- `std.cli` decodes a negatable flag as a plain `bool`, so "left out" and `--no-x` cannot be told apart from the parsed value; the shell already keeps the raw words after the command (`cli/tokens.blood`), which say what was given.
- cli-core refuses any option given twice, in any spelling (`--npm -n`, `--npm --no-npm`, `--create-release --createRelease`, `-cc`), with the usage error `--<name> can only be provided once` and no hint (`validateOccurrences`): the global `--help`/`--json` (and `--interactive`/`--version` before the command) as `parseGlobalArgs` starts, and every option of the command, known or not, after the help forms and before unknown options are refused. The Blood shell does not check repeats yet, for any command.
- The Blood port has no prompts and treats every run as outside a terminal: consent is `--yes`, and git never prompts for credentials (`interactive` is false).
- Services: `resolve_roll_options`, `plan_new_release`, `preview_text` (roll plan); `new_release_session`, `update_package_versions`, `generate_release_changelogs`, `create_session_commit`, `create_session_tags`, `mark_external_release_ready`, `push_release` (local flow); `initialize_external_release`, `finalize_external_release`; `prepare_npm_artifacts`, `publish_to_npm`; `create_provider_releases`; `run_preflight`, `inspect_preflight`, `assert_no_active_release`; `rollback_release`, `remove_release_ledger`, `has_crossed_irreversible_boundary`, `incomplete_release_error`, `complete_release`; `resume_release`, `abort_active_release`; `begin_release_run`, `end_release_run`; `load_prepared_release`; `await_npm_visibility`, `describe_npm_visibility`; `run_release_pr` with the `Forge.Live` layer over `create_git_provider`.

## Options

1. Port `roll` as three command files over the existing services, with the report as its own module (chosen).
2. Fold the report into `cli/out.blood`: it is roll's document, not the shell's.
3. Re-implement the release steps in the command: duplicates the session code and its tests.

## Decision

New files under `src/commands/roll/`:

- `report.blood`: `RollReport` (mode, ledger, release commit, npm tag, visibility, planned packages, stone ids, tags flag, warnings), `ReportExtra` (abort, blockers, changelogs, error) and `release_report_json`, writing the keys in the TypeScript order: packages and tags from the ledger once one exists (`tagsReady`, npm states, registries, integrity, visibility), otherwise from the plan with predicted tags sorted; `releaseCommit` null after a discarded commit; deleted tags dropped; the error as `{ _tag, causes?, hint?, message }`.
- `command.blood`: `RollArgs`, `run_roll` and the modes in the TypeScript order: `--pr` first; mode flag checks; `--abort`, which reads no config (as `executeAbort`, so a malformed config does not stop an abort); then the config; the visibility timeout; `--resume`; then publish-only or a new release, under the run lock unless dry-run (a failure to release the lock is a logged warning, as `releaseOrWarn`). The new release: no active release, options, plan, the ignored-only report, the npm tag (a warning when it cannot resolve), the preview, then the dry run (changelog entries from `plan_changelogs`, `inspect_preflight`, `planned` or `blocked` with exit 1) or consent and the run. Publish-only: prepared release, publish order and cycle warning, its info lines, options, the two refusals, then dry run or consent and the publish. In JSON mode a failure of every mode but `--pr` writes the `failed` report (with the active ledger loaded when the run had none) and the failure is marked so the shell writes no second document; a `--pr` failure keeps the ordinary `{ "error" }` document, because `runReleasePr` runs outside the report in `roll.ts`.
- `release.blood`: `execute_new_release` and `execute_publish` with the TypeScript step order, the local snapshot (config file text, stones and their files) and its restore, and failures of the clean-up joined as `AggregateError` with both messages as causes.

Shell: `dispatch` passes the raw words and JSON mode; `roll_flags` reads each release flag as given (`--x`, `--no-x`, the camel-case alias, a short cluster letter). `--x=true` and `--x=false` stay refused by `std.cli` with a usage error, the difference already listed for every command, so a value is never misread. A new `repeated_option` in `cli/tokens.blood` ports `validateOccurrences` for every command, at both points cli-core checks: the global flags at the start of routing and the command's options (from the spec's names, kebab and camel spellings and short letters, plus `help` and `json`) after the help forms. `Outcome` gains an exit `code` for the blocked dry run, and `Fault` gains `reported`. Progress lines are written to stdout as each step finishes in text mode (not collected until the command ends), and none are written in JSON mode, where the TypeScript reporter is silent. `--pr` refuses its flags (`reject_release_pr_flags`) before it reads the config or creates the provider, as `runReleasePr` does.

Tests (`commands/roll/command_tests.blood`) compare exit code and stdout with the TypeScript CLI for: dry run with and without changelogs and tags; a `blocked` dry run (a release tag that already exists, exit 1); the ignored-only `planned` report; no `--yes`; each mode flag conflict; repeated options in mixed spellings (`--npm -n`, `--tags --no-tags`, `-dd`, `--json -j`, for `roll` and another command); abort, resume and publish-only with nothing to act on; `--abort` with a malformed config; a provider release without tags or push; `--pr` with flags it refuses; no pending stones; and `--npm=false`, which the port refuses with exit 2. `--pr` runs through the live GitHub provider with the stand-in `gh` of the provider harness and an `origin` routed to a local bare remote, comparing the `dry-run` documents. Each release comparison runs the two CLIs in two clones of one repository, one per CLI, each with its own fake registry, bare remote and stand-in `gh` where it needs them, and compares the reports with the values that differ by construction masked (`releaseId`, `releaseCommit`, `baseCommit`, and the ledger id inside messages) and the repositories left (log, tags, manifests, changelogs, stones, `lastStone`, remote refs, registry uploads). The runs: a local release (tags and changelogs, no npm or push); a complete release with npm, push and a GitHub provider release (fake registry, local bare `origin` reached through the routed remote, stand-in `gh`), which covers push, npm publication, provider release, completion and the visibility check. A failing release (a pre-commit hook refusing the commit) compares the `failed` report and checks the rollback leaves the repository as it was. A release with npm and push whose `npm publish` the fake registry refuses after the push landed fails `Release incomplete after ... began`; the `failed` reports, the kept commit, tags and ledger are compared, then `--resume` (with the registry accepting again) completes it in both clones and the `completed` reports are compared. A release whose push the bare remote's hook rejects leaves a ledger with nothing external applied, which `--abort` discards in both clones, comparing the `aborted` reports. Publish-only runs on a prepared release (`currentRelease` with its archived stones and hashes, written by the fixture through the same hash functions) with tags, npm and a provider release, comparing the `completed` reports, the tags, the uploads and the recorded `gh` calls.

## Acceptance criteria

- AC-1: flags read as given and every refusal of `roll.ts`/`roll-publish.ts` with the TypeScript tag, message, hint and exit code.
- AC-2: the dry run's preview, changelogs, preflight and `planned`/`blocked` reports.
- AC-3: the release run in the TypeScript step order, rollback before the irreversible boundary, incomplete-release failure after it.
- AC-4: publish-only, resume, abort and `--pr` with their report modes and statuses.
- AC-5: the release report document, and one JSON document on failure.
- AC-6: parity tests, docs, guide rows, file sizes, `blood check` and `blood lint`.

## Scope

`sisyphus/**` (the three roll files and their tests, the shell dispatch, `Outcome.code`, `Fault.reported`, `given_flag` in `cli/tokens.blood`, `AGENTS.md`, `docs/changes-from-ts.md`) and this design. `packages/**`, `tools/**` and `atlas/**` are locked.

## Risks and open questions

- `docs/changes-from-ts.md` gains rows for: `--x=true`/`--x=false` refused on the negatable roll flags too (the existing row covers flags that default to false); git never prompting for credentials in `roll` (TypeScript lets it on a terminal when `--yes` is not given); consent only through `--yes`; and plain progress lines instead of spinners and notes.

- Text mode: TypeScript draws clack spinners and notes; the port prints the stop messages and notes as plain lines. Listed as a difference.
- Repeated options are refused before parsing, so `roll_flags` never meets two spellings of one flag.
- The comparisons start a fake registry per clone and read the stand-in `gh` call logs; they are slow, so the tests carry long timeouts.
