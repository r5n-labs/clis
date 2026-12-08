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
argus check --config /path/to/reviews/config.json
```

`check` previews pending work without an API call. Set the credentials for your [chosen model](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/models.md), then try a small run:

```sh
argus run --limit 5 --config /path/to/reviews/config.json
argus report create --config /path/to/reviews/config.json
argus report html --config /path/to/reviews/config.json
```

`report html` prints the saved HTML path. Open it locally; it includes its own data, source viewer and scripts. Repeating `run` resumes missing answers.

To switch from the default Jev model to Cloudflare Clef:

```sh
argus config set model clef --config /path/to/reviews/config.json
```

## Review workflow

```text
Source + questions
       |
       v
check -> run -> report create -> independent review -> verify --import
         |            |
         v            v
    Cached answers  Saved evidence + verdict template
```

Model answers are candidates for review. Reports retain the evidence, probability distribution and context gaps; a flag alone does not establish a defect.

| Task | Command |
| --- | --- |
| Preview requests and blocked checks | `argus check` |
| Evaluate missing answers | `argus run` |
| Add review presets | `argus config preset add all` |
| Create an evidence snapshot | `argus report create` |
| Browse candidates | `argus report list` |
| Read a saved check or its source | `argus report show <review-id>` / `argus report evidence <evidence-id>` |
| Export a review batch | `argus report batch 1` |
| Import completed verdicts | `argus verify --import <verdicts.json>` |

Add `--config <path>` when using an external configuration. `--only <globs>` limits `check`, `run` and `report create` to the files that match, without changing any answer's identity ([details](https://github.com/r5n-labs/clis/blob/develop/packages/argus/docs/execution.md)). Change questions require `--base <revision>` on `check`, `run`, `report create` and verification where applicable. `--preset naming` is the initial default; `all` adds comments, architecture, tests, translations and change checks. Use `argus -i` for the interactive menu or append `--help` to a command.

## Scripts and agents

`--json` (or `-j`) is a global flag, accepted before or after the command. In JSON mode stdout carries exactly one JSON document and all progress goes to stderr. `init`, `check`, `run`, `verify`, `config show`, `report create`, `report list`, `report show`, `report evidence` and `report html` support it; any other command rejects it as a usage error. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, including `check` and `run` when a check is blocked |
| 2 | Usage error: unknown command or option, surplus argument, missing or empty option value, unsupported `--json`, a missing `--base` for change questions, or input that needs a terminal |

`argus --help --json` describes every command, option and positional; `argus <command> --help --json` describes one. `argus --version --json` prints the name, binary and version.

`check --json`, `run --json` and `report create --json` print a compact index: summary, model and one entry per check with its status, answer, verification and context notes. Source, rubrics, per-check instructions and unresolved expressions stay out of it (`contextReview.unresolvedCount` counts the expressions); fetch them from the saved snapshot with `report show` and `report evidence`. `run --json` adds the saved run report's `reportPath` and the number of older run reports it pruned as `prunedReports`. `report create --json` saves the snapshot and template like the text form and adds `snapshotId`, `snapshotPath` and `verdictFile`. `init --json` returns the created config path and the `next` command to run.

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
