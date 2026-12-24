# Recover an interrupted placeholder and keep release binaries for 30 days

## Problem

- `tools/scripts/npm-bootstrap-placeholder.ts` shares the caller's terminal with `npm publish` and `npm deprecate`, so npm can wait for the second factor. npm polls for the confirmation without a time limit, so a person whose confirmation never arrives has only Ctrl-C. The terminal sends that SIGINT to the script as well, which has no handler and dies with npm: the `npm deprecate` command and the trusted-publisher settings are never printed after an interrupted deprecation, and the `npm-bootstrap-*` directory stays behind after an interrupted publish.
- A second run then refuses the name with `already exists on the registry; configure its trusted publisher instead` and does not say that the deprecation is missing. On 2026-12-24 the five reserved names (`@r5n/atlas-darwin-arm64`, `-linux-x64`, `-linux-arm64` and the two musl ones) were in that state on the public registry, while `.github/AGENTS.md` says that `latest` names a deprecated `0.0.0` and that installing it warns.
- The `binaries` job of `release.yml` keeps its artifacts for 7 days. The `release` job can wait 30 days for its approval, and **Re-run failed jobs**, the documented recovery, re-runs only `release` when the binaries were built. After day 7 `release-units.ts verify` then finds no artifact on every attempt.

## Context

- The script's failures are `BootstrapError`s that `main` prints before it returns 1; `publishPlaceholder` removes its directory in a `finally`. Both work as soon as the process outlives the signal.
- Measured with a scratch copy on a pseudo-terminal, a local registry that keeps answering 202 and npm 11.21.3 and 12.0.2: Ctrl-C ends npm, Bun reports its exit code as 130, and a script with a `SIGINT` listener goes on to print its failure and remove its directory. Without the listener the script itself exits 130 and prints nothing.
- npm prints `npm view --json` differently by version: npm 12 wraps the object in an array, and npm 11 prints a bare value when only one of the requested fields exists. Asking for `name`, `description` and `deprecated` always yields an object, because the first two exist. A version that does not exist fails with `E404`, like a name that does not exist.
- The live names also hold a `0.0.0-stage` version that npm's staged publishing made, so "the only version is `0.0.0`" does not describe a placeholder. The description that `placeholderManifest` writes does.
- `sisyphus-release-state` is kept for 30 days. GitHub lets a job wait 30 days for approval ([limits](https://docs.github.com/en/actions/reference/limits)) and a run be re-run up to 30 days after its first run ([re-running](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)), and this repository allows a retention of at most 30 days.
- keep-the-contract-unchanged-the-linux: an instruction to the finished task `build-release-unit-binaries-in-the-release-workflow`. It credits the Linux memory fix to #210, which is #215, and asks to wait for merged work, so it is superseded here.
- the-base-is-now-origin-develop: the same task's second spent instruction, archived with it.
- the-review-agent and test rules of the root guide apply: test through the script as a process, with the real npm and a local registry.

## Options

- **A. Print the recovery text before npm starts.** No signal handling, but the text scrolls away on every successful run, the directory still stays behind, and a second run still refuses the name.
- **B. Put npm in its own process group.** Ctrl-C would reach only the foreground group, so the script would have to hand the terminal over with `tcsetpgrp`, which Bun does not offer.
- **C. Survive the interrupt and repair on a second run (chosen).** `main` adds a `SIGINT` listener that does nothing, so Ctrl-C ends npm and the script reports npm's exit. A run for an existing name reads `<name>@0.0.0` and deprecates it when it is the placeholder without a deprecation.
- **Retention: document that only "Re-run all jobs" rebuilds binaries** instead of keeping them longer. It leaves the documented recovery broken from day 8, costs a second build and test of every binary, and hands the approver different bytes from the ones built for the release commit's first run.
- **Retention: 30 days (chosen).** It matches the release state and the longest time in which the run can use the binaries. The cost is storage of three binaries of at most 1.5 MB for each release of a unit.

## Decision

Option C. One listener for the whole run covers both npm commands and the moment between them, and needs no restore step that could race with the child's exit. Ctrl-C during `npm view` ends in the existing `Cannot tell whether ...` failure. An exit code of 130 is reported as `npm <command> was interrupted` instead of pointing at npm output that does not exist.

The registry check returns one of two states instead of only refusing:

- The name is not on the registry (`E404`): publish, deprecate, print the settings, as today.
- `<name>@0.0.0` has the placeholder's description and no `deprecated` field: skip the publish, deprecate, print the settings. With `--dry-run`, only say so.

Every other existing name keeps today's refusal, including an already deprecated placeholder. A read that fails for a reason other than `E404`, or that is not JSON, ends in `Cannot tell whether ...`, so the script never writes on a guess. The JSON is read from npm's stdout alone, because npm writes warnings to stderr.

The repair does not ask whether later versions exist: the placeholder should be deprecated either way, and `npm deprecate <name>@0.0.0` touches no other version.

`release.yml` sets `retention-days: 30` for the binaries.

## Acceptance criteria

- AC-1: two terminal tests with a registry that answers 202 to the confirmation poll, for the publish and for the deprecation. Each sends Ctrl-C once the registry has seen the poll, and expects exit 1, the interruption named, the recovery text for the deprecation, and no `npm-bootstrap-*` directory in the script's own `TMPDIR`.
- AC-2: tests with a registry that already holds the placeholder (beside `0.0.0-stage` and beside a released version), the deprecated placeholder, a foreign `0.0.0`, a failing read and output that is not JSON; `--dry-run` writes nothing. One test runs the script again after an interrupted deprecation.
- AC-3: `release-workflow-units.test.ts` compares the retention of the binaries with the one of `sisyphus-release-state` and requires at least 30.
- AC-4: `repository-guide.test.ts` pins the sentences of `.github/AGENTS.md` and `tools/AGENTS.md`, and that no guide says that `latest` names the deprecated `0.0.0`.

## Scope

- `tools/scripts/npm-bootstrap-placeholder.ts` and its test.
- `.github/workflows/release.yml`: one value. `tools/scripts/release-workflow-units.test.ts` pins it.
- `.github/AGENTS.md`: the reservation and the release unit bullets. `tools/AGENTS.md`: the script's entry. `tools/scripts/repository-guide.test.ts` pins both.
- Knowledge: the two spent entries, through `ari note --global --supersedes` and `ari memory --archive`.
- Left alone: `release-units.ts`, `ci.yml` (its `atlas-<platform>` artifacts are never published), the settings on npmjs.com and the public registry. A person deprecates the five live names by running the script, because that needs their npm login and second factor.

## Risks and open questions

- A SIGINT sent to the script's pid alone, for example with `kill -INT`, is ignored while npm runs. SIGTERM still ends the script, and Ctrl-C reaches both processes.
- If `npm publish` is interrupted after the registry accepted the package, the script reports the interruption without knowing that the name exists. A second run finds the placeholder and deprecates it.
- GitHub counts an artifact's 30 days from its upload and a re-run's 30 days from the first run, which starts earlier, so the binaries outlive the last possible re-run.
- The description identifies the placeholder. Changing its wording later would make the script refuse older undeprecated placeholders, as it does today, and a test with the literal wording shows that.
- None open.
