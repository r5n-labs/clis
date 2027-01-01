# Scripts and agents

[Argus](../../pkg/argus/README.md) / Scripts and agents

## JSON output

`--json` (or `-j`) is a global flag, accepted before or after the command. Stdout then carries exactly one JSON document, and progress, notes and prompts go to stderr. Text output is for people and can change; let a script read the JSON.

| Command | Document |
| --- | --- |
| `argus init` | `{ config, root, preset, next }`: the path of the configuration, the project, and the command to run next; also `note` when Argus added the [questions about Blood](configuration.md#blood-questions) or could not look for Blood code |
| `argus config` | the effective configuration, defaults included |
| `argus run --dry-run`, `argus run` | the [index](#the-index) of the plan; `argus run` adds `reportPath`, the saved run report, and `prunedReports`, the number of older ones that it deleted; with `--fail-on`, both add `failOn: { rule, count, failed }` |
| `argus report create` | the index with `snapshotId`, `snapshotPath` and `verdictFile`; the snapshot and the template are saved as in the text form |
| `argus report list` | `{ snapshotId, page, pages, total, entries }`, 50 candidates on a page |
| `argus report show <id>` | one check with its question, context and verdict template, or `{ snapshotId, evidenceId, path, source }` for an evidence ID |
| `argus report export` | `{ snapshotId, batches, parts: [{ number, text }] }` |
| `argus report export --html` | `{ path, verdictFile }` |
| `argus report export --sarif` | `{ path }` |
| `argus report verify` | `{ imported, remaining, uncertain }` |
| `argus completions` | `{ shell, script }` |

Any other command rejects `--json` as a usage error, so `argus config preset`, `argus config question` and `argus config set` have only text and an exit code.

## The index

`run` and `report create` print a compact index: `summary`, `model`, `skipped` and `results`. `skipped` has `{ path, reason }` for each file that Argus could not parse; such a file gets no checks, and the rest of the project is still planned. `results` has one entry for each check with its status, answer, verification and context notes.

Source, rubrics, instructions of single checks and unresolved expressions stay out of the index, and `contextReview.unresolvedCount` counts the expressions. Fetch them from a saved snapshot with `argus report show <review-id>`; [review and verification](review.md) describes snapshots.

## Failures and exit codes

| Exit code | Meaning |
| --- | --- |
| 0 | Success, or a question that a person cancelled |
| 1 | Failure, including `run` and `run --dry-run` when a check is blocked or when `--fail-on` finds what its rule asks for |
| 2 | Usage error: unknown or removed command, unknown option, surplus argument, missing or empty option value, an unknown `--fail-on` value, unsupported `--json`, a missing `--base` for change questions, or input that needs a terminal |

With `--json` a failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout and its text to stderr. `hint` is absent when Argus has no advice. A command that an earlier version had fails with the `_tag` `RetiredCommand`, and its hint names the replacement.

A blocked check is no failure of this kind: `run` and `run --dry-run` print their index and exit 1. The same holds when `--fail-on` fails the run: the normal document and text are printed, and the exit code is 1.

`argus run --fail-on` lets a job fail on what the review found; [Running and caching](execution.md#running-a-review) has the rules.

## Describe the commands

`argus --help --json` describes every command, option and positional argument, with the `tier` of each command, the `suggestions` for the current directory and the `retired` commands. `argus <command> --help --json` describes one command. `argus --version --json` prints the name, the binary and the version. `argus completions <bash, zsh or fish>` prints a static completion script, or `{ "shell", "script" }` with `--json`.

## Suggestions

`argus`, `argus --help` and the menu of `argus -i` suggest up to three next commands from the local state: no configuration, an endpoint variable to fix, an interrupted run, nothing evaluated yet, checks that are pending or blocked, a filled verdict template, open candidates, or answers without a snapshot. While another Argus process holds the cache, they name what works meanwhile. The suggestions read small state files only and never start Git or ask a model.
