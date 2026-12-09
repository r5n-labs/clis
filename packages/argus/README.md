<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/argus/assets/logo.svg" width="128" alt="Argus logo — a watchful eye">
</p>

# Argus

**Review what changed. Keep what you already checked.**

Argus extracts source code, gathers related evidence and asks configurable review questions. Answers are cached against the exact code, question and model, so new questions and changed code receive fresh evaluations. Review candidates can then be checked independently and saved as verdicts.

Supports **GDScript, TypeScript/TSX, Godot resources and gettext catalogues**, with **Jev, Cloudflare Clef and Clef Flash** as evaluation models. Argus never executes or edits the reviewed source.

Requires [Bun](https://bun.sh) 1.2.20 or newer; change reviews also require Git.

## Quick start

Install Argus, then initialise a review. An external configuration keeps Argus state outside the project being reviewed:

```sh
bun add -g @r5n/argus
argus init --root /path/to/project --config /path/to/reviews/config.json
argus run --dry-run --config /path/to/reviews/config.json
```

`run --dry-run` previews pending work without an API call, credentials or writes. Set the credentials for your [chosen model](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/models.md), then try a small run:

```sh
argus run --limit 5 --config /path/to/reviews/config.json
argus report create --config /path/to/reviews/config.json
argus report export --html --config /path/to/reviews/config.json
```

`report export --html` prints the saved HTML path. Open it locally; it includes its own data, source viewer and scripts. Repeating `run` resumes missing answers.

To switch from the default Jev model to Cloudflare Clef:

```sh
argus config set model clef --config /path/to/reviews/config.json
```

## Review workflow

```text
Source + questions
       |
       v
run --dry-run -> run -> report create -> independent review -> report verify
         |            |
         v            v
    Cached answers  Saved evidence + verdict template
```

Model answers are candidates for review. Reports retain the evidence, probability distribution and context gaps; a flag alone does not establish a defect.

| Task | Command |
| --- | --- |
| Preview requests and blocked checks | `argus run --dry-run` |
| Evaluate missing answers | `argus run` |
| Create an evidence snapshot | `argus report create` |
| Browse candidates | `argus report list` |
| Read a saved check or its source | `argus report show <review-id or evidence-id>` |
| Export the handoff, one part of it, or the HTML viewer | `argus report export` / `argus report export 1` / `argus report export --html` |
| Import completed verdicts | `argus report verify <verdicts.json>` |
| Add review presets | `argus config preset <names...>` |
| Print the effective configuration | `argus config --json` |

`argus --help` lists `run` and `report` first, `init` and `config` under "More commands", and suggests up to three next commands from the local state (no config, an interrupted run, pending checks, a filled verdict template, open candidates). The suggestions read only small state files and never start Git.

Add `--config <path>` when using an external configuration. `--only <globs>` limits `run`, `run --dry-run` and `report create` to the files that match, without changing any answer's identity ([details](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/execution.md)). Change questions require `--base <revision>` on `run`, `run --dry-run`, `report create` and verification where applicable. `--preset naming` is the initial default; `all` adds architecture, translations, change checks and the focused comment and test presets. A file that Argus cannot parse is listed under `skipped` with the parser's position and gets no checks; the rest of the project is still planned. Use `argus -i` for the interactive menu or append `--help` to a command.

## Migrating from 0.6

Each removed command exits with code 2, the `_tag` `RetiredCommand` and a hint that names its replacement; `argus --help --json` lists them under `retired`.

Upgrade argus and [Ariadne](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/README.md) together. An older Ariadne starts `argus check`, which argus 0.7 rejects with exit 2 and `RetiredCommand`, and the Ariadne release published with argus 0.7 fails against argus 0.6 on the unknown `run --dry-run` option.

| 0.6 command | Now |
| --- | --- |
| `argus check` | `argus run --dry-run` (same JSON document, plus `skipped`) |
| `argus verify --import <file>` | `argus report verify <file>` |
| `argus report evidence <id>` | `argus report show <id>` (takes review and evidence IDs) |
| `argus report batch <n>` | `argus report export <n>` |
| `argus report html [path]` | `argus report export --html [path]` |
| `argus report create --llm` | `argus report create`, then `argus report export` |
| `argus report create --llm --summary` | `argus report create` |
| `argus report create --html <path>` | `argus report create`, then `argus report export --html <path>` |
| `argus config show` | `argus config --json` (or `argus config` without a terminal) |
| `argus config preset add <names...>` | `argus config preset <names...>` |
| `argus config preset upgrade` | remove `methods/comment-accuracy` and `tests/test-quality` with `argus config question <group> <id> --remove`, then add `comment-contradictions contract-explanations test-meaningfulness test-promises` |
| `argus config question add <group> --file <json>` | `argus config question <group> --file <json>` |
| `argus config question edit <group> <id> --file <json>` | `argus config question <group> <id> --file <json>` |
| `argus config question remove <group> <id>` | `argus config question <group> <id> --remove` |
| `argus config set` or `argus config set <key>` (prompted for the rest) | `argus config set <key> <value>` (both are required; a missing one exits 2), or "Edit settings" in the `argus config` menu |

The `comments` and `tests` presets are gone; questions that they added stay in existing configs and keep their review queues. Scripts translate as follows:

```sh
argus check --base main --json             # before
argus run --dry-run --base main --json     # now
argus verify --import verdicts.json        # before
argus report verify verdicts.json          # now
argus report batch 2 --snapshot "$id"      # before
argus report export 2 --snapshot "$id"     # now
```

## Scripts and agents

`--json` (or `-j`) is a global flag, accepted before or after the command. In JSON mode stdout carries exactly one JSON document and all progress goes to stderr. `run`, `report create`, `report list`, `report show`, `report export`, `report verify`, `init` and `config` support it; any other command rejects it as a usage error. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, including `run` and `run --dry-run` when a check is blocked |
| 2 | Usage error: unknown or retired command or option, surplus argument, missing or empty option value, unsupported `--json`, a missing `--base` for change questions, or input that needs a terminal |

`argus --help --json` describes every command, option and positional, with each command's `tier`, the `suggestions` for the current directory and the `retired` paths; `argus <command> --help --json` describes one. `argus --version --json` prints the name, binary and version.

`run --dry-run --json`, `run --json` and `report create --json` print a compact index: summary, model, `skipped` (`{ path, reason }` for each file Argus could not parse) and one entry per check with its status, answer, verification and context notes. Source, rubrics, per-check instructions and unresolved expressions stay out of it (`contextReview.unresolvedCount` counts the expressions); fetch them from the saved snapshot with `report show`. `run --json` adds the saved run report's `reportPath` and the number of older run reports it pruned as `prunedReports`. `report create --json` saves the snapshot and template like the text form and adds `snapshotId`, `snapshotPath` and `verdictFile`. `report export --json` prints `{ snapshotId, batches, parts: [{ number, text }] }`, `report export --html --json` prints `{ path, verdictFile }` and `report verify --json` prints `{ imported, remaining, uncertain }`. `init --json` returns the created config path and the `next` command to run.

## Guides

| Guide | Covers |
| --- | --- |
| [Models](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/models.md) | Jev, Clef, credentials, custom TypeSafe URL, self-hosted Clef endpoints and model selection |
| [Configuration and questions](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/configuration.md) | Presets, custom questions, filters and confidence thresholds |
| [Source and context](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/source-and-context.md) | Supported syntax, evidence selection and analysis limits |
| [Running and caching](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/execution.md) | Request budgets, retries, concurrency, cache recovery and storage |
| [Review and verification](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/review.md) | HTML reports, evidence snapshots, review queues and verdict imports |
| [Using Argus from Ariadne](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/ariadne.md) | Add candidates to an Ariadne review prompt, in cached or run mode, and import the reviewer's explicit answers |
| [Judgement benchmark](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/benchmark.md) | Compare model answers against a small labelled fixture set |
| [Development](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/development.md) | Build, smoke checks, parser provenance and extension contracts |

Configuration has an [editor schema](schema.json). Implementation ownership is documented in [ARCHITECTURE.md](https://github.com/r5n-labs/clis/blob/develop/packages/argus/ARCHITECTURE.md).

## Licence

[Apache 2.0](LICENSE).
