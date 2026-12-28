<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/argus/assets/logo.svg" width="128" alt="Argus logo — a watchful eye">
</p>

# Argus

**Review what changed. Keep what you already checked.**

Argus extracts source code, gathers related evidence and asks configurable review questions. Answers are cached against the exact code, question and model, so new questions and changed code receive fresh evaluations. Review candidates can then be checked independently and saved as verdicts.

Supports **GDScript, TypeScript/TSX, Blood, Godot resources and gettext catalogues**, with **Jev, Cloudflare Clef and Clef Flash** as evaluation models. Argus never executes or edits the reviewed source.

Argus is one native executable, written in Blood, and needs no runtime such as Bun or Node. Coming from 0.7, which was written in TypeScript, read [Changes from 0.7](#changes-from-07) first: Windows, Intel Macs and Alpine stay on 0.7.

## Install

```sh
bun add -g @r5n/argus
npm install -g @r5n/argus
```

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows, Intel Macs or musl-based Linux such as Alpine. Install the last TypeScript version there, `@r5n/argus@0.7`, which needs [Bun](https://bun.sh) 1.2.20 or later and gets no further releases. Yarn Plug'n'Play is not supported.

The package `@r5n/argus` holds a small `sh` launcher and installs one of `@r5n/argus-darwin-arm64`, `@r5n/argus-linux-x64` or `@r5n/argus-linux-arm64` as an optional dependency; the launcher replaces itself with that platform's binary. If Argus reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

`argus run` sends its requests with `curl`, and reviews of a change need Git; both have to be on `PATH`. Everything else works without them.

## Quick start

Initialise a review. An external configuration keeps Argus state outside the project being reviewed:

```sh
argus init --root /path/to/project --config /path/to/reviews/config.json
argus run --dry-run --config /path/to/reviews/config.json
```

`run --dry-run` previews pending work without an API call, credentials or writes. Set the credentials for your [chosen model](https://github.com/r5n-labs/clis/blob/develop/argus/docs/models.md), then try a small run:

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

Add `--config <path>` when using an external configuration. `--only <globs>` limits `run`, `run --dry-run` and `report create` to the files that match, without changing any answer's identity ([details](https://github.com/r5n-labs/clis/blob/develop/argus/docs/execution.md)). Change questions require `--base <revision>` on `run`, `run --dry-run`, `report create` and verification where applicable. `--preset naming` is the initial default; `all` adds architecture, translations, change checks and the focused comment and test presets. With either, `argus init` also adds the [questions about Blood code](https://github.com/r5n-labs/clis/blob/develop/argus/docs/configuration.md#blood-questions) when the project has some. A file that Argus cannot parse is listed under `skipped` with the parser's position and gets no checks; the rest of the project is still planned. Use `argus -i` for the interactive menu or append `--help` to a command.

## Scripts and agents

`--json` (or `-j`) is a global flag, accepted before or after the command. In JSON mode stdout carries exactly one JSON document and all progress goes to stderr. `run`, `report create`, `report list`, `report show`, `report export`, `report verify`, `init` and `config` support it; any other command rejects it as a usage error. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, including `run` and `run --dry-run` when a check is blocked |
| 2 | Usage error: unknown or retired command or option, surplus argument, missing or empty option value, unsupported `--json`, a missing `--base` for change questions, or input that needs a terminal |

`argus --help --json` describes every command, option and positional, with each command's `tier`, the `suggestions` for the current directory and the `retired` paths; `argus <command> --help --json` describes one. `argus --version --json` prints the name, binary and version.

`run --dry-run --json`, `run --json` and `report create --json` print a compact index: summary, model, `skipped` (`{ path, reason }` for each file Argus could not parse) and one entry per check with its status, answer, verification and context notes. Source, rubrics, per-check instructions and unresolved expressions stay out of it (`contextReview.unresolvedCount` counts the expressions); fetch them from the saved snapshot with `report show`. `run --json` adds the saved run report's `reportPath` and the number of older run reports it pruned as `prunedReports`. `report create --json` saves the snapshot and template like the text form and adds `snapshotId`, `snapshotPath` and `verdictFile`. `report export --json` prints `{ snapshotId, batches, parts: [{ number, text }] }`, `report export --html --json` prints `{ path, verdictFile }` and `report verify --json` prints `{ imported, remaining, uncertain }`. `init --json` returns the created config path and the `next` command to run, and a `note` when it added questions about Blood code or could not look for it.

## Changes from 0.9

- `argus init` asks about Blood code without being told: with every preset it adds the [eleven questions about Blood](https://github.com/r5n-labs/clis/blob/develop/argus/docs/configuration.md#blood-questions) when a review covers a `.blood` file. It says so, and names the command that takes one out. In a project without Blood code it writes what it wrote before.
- `argus config preset all` follows the same rule and adds those that are missing. A Blood question that you changed stays as it is.
- A configuration that you already have asks nothing new. When it reviews Blood code and has none of these questions, `argus run --dry-run` says so in one line; `argus config preset blood` adds them.

## Changes from 0.8

- Argus reads Blood. A configuration without an `include` reviews `.blood` files from now on, which asks new questions and costs requests. A configuration with an `include`, which `argus init` writes, stays as it is. To leave Blood out, add `"**/*.blood"` to `exclude`, or name what you want in `include`; `argus run --dry-run` shows what a run would ask.
- Saved answers keep counting. Only `.blood` files that a configuration already included are asked about again, because Argus read them as plain text before.
- `argus config preset blood` adds [eleven questions about Blood code](https://github.com/r5n-labs/clis/blob/develop/argus/docs/configuration.md#blood-questions).
- In Blood, Argus does not know the type of a receiver behind an `Option`, a list, a closure or a pattern, and it does not show the standard library. What is missing from a context for this reason is no finding.

## Changes from 0.7

- Argus is a native binary for the [platforms above](#install) and needs no Bun. On Windows, Intel Macs and Alpine only 0.7 is left: install `@r5n/argus@0.7`.
- `argus run` needs `curl` on `PATH`.
- Commands, options, JSON documents and exit codes stay as they were, and so does everything in `.argus/`: saved answers, snapshots and verdicts keep counting, and 0.7 and this version can use the same directory.
- Text output is plain: no frames, and no colours but those of a failure. A failure begins with `error:`, its advice with `hint:`. At a terminal the help breaks its lines between words, `error:` is red and the hint dimmed; a pipe, `--json`, `NO_COLOR` and `TERM=dumb` get no colours. Scripts that read text should use `--json`.
- `NODE_EXTRA_CA_CERTS` and `NODE_TLS_REJECT_UNAUTHORIZED` have no effect any more; `SSL_CERT_FILE` and `CURL_CA_BUNDLE` name the certificates that count.

[Upgrading](https://github.com/r5n-labs/clis/blob/develop/argus/docs/upgrading.md) goes through the update step by step, and maps each command that 0.7 removed to the one that replaces it. [docs/changes-from-ts.md](https://github.com/r5n-labs/clis/blob/develop/argus/docs/changes-from-ts.md) lists every difference with its reason.

## Guides

| Guide | Covers |
| --- | --- |
| [Models](https://github.com/r5n-labs/clis/blob/develop/argus/docs/models.md) | Jev, Clef, credentials, custom TypeSafe URL, self-hosted Clef endpoints and model selection |
| [Configuration and questions](https://github.com/r5n-labs/clis/blob/develop/argus/docs/configuration.md) | Presets, custom questions, filters and confidence thresholds |
| [Source and context](https://github.com/r5n-labs/clis/blob/develop/argus/docs/source-and-context.md) | Supported syntax, evidence selection and analysis limits |
| [Running and caching](https://github.com/r5n-labs/clis/blob/develop/argus/docs/execution.md) | Request budgets, retries, concurrency, cache recovery and storage |
| [Review and verification](https://github.com/r5n-labs/clis/blob/develop/argus/docs/review.md) | HTML reports, evidence snapshots, review queues and verdict imports |
| [Using Argus from Ariadne](https://github.com/r5n-labs/clis/blob/develop/argus/docs/ariadne.md) | Add candidates to an Ariadne review prompt, in cached or run mode, and import the reviewer's explicit answers |
| [Upgrading](https://github.com/r5n-labs/clis/blob/develop/argus/docs/upgrading.md) | From 0.8 to 0.9, from 0.7 to 0.8, and the commands that 0.7 removed |

Configuration has an [editor schema](https://github.com/r5n-labs/clis/blob/develop/argus/schema.json).

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/argus/AGENTS.md) for the toolchain, tests, layout and packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE). The binary contains tree-sitter and its grammars; [THIRD_PARTY_NOTICES.md](https://github.com/r5n-labs/clis/blob/develop/argus/THIRD_PARTY_NOTICES.md) holds their licences.
