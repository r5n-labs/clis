<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/assets/argus.svg" width="128" alt="Argus logo — a watchful eye">
</p>

# Argus

**Review what changed. Keep what you already checked.**

Argus asks a decision model fixed review questions about your code, such as whether the name of a method says what the method does, and keeps every answer until the code, the question or the model changes. It is for people, and for the coding agents that work with them, who want the same questions asked of every method, class, test, translation and change without paying for an answer twice. A flagged answer is a candidate: you or an agent checks it independently, and Argus saves the verdict.

Argus reads **GDScript, TypeScript, JavaScript, TSX and JSX, Blood, Godot scenes and resources, and gettext catalogues**, and asks **Jev, Cloudflare Clef or Clef Flash**. It never executes or edits the reviewed source. It is one native executable and needs no runtime such as Node or Bun.

## Install

```sh
npm install -g @r5n/argus
```

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows or Intel Macs; the old `@r5n/argus@0.7`, which needs [Bun](https://bun.sh) 1.2.20 or later and gets no further releases, still runs there. Yarn Plug'n'Play is not supported. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

`argus run` sends its requests with `curl`, and reviews of a change need Git; both have to be on `PATH`. Everything else works without them. The binary comes as an optional dependency for your platform: if Argus reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

## Quick start

In a project with sources that Argus reads:

```sh
argus init
argus run --dry-run
```

`init` writes `.argus/config.json` with one question, whether the name of each method fits what it does. When the project has Blood code, eleven questions about Blood come along, and `init` says so. `run --dry-run` shows how many requests a run would send; it calls no model, needs no credentials and writes nothing, and tells you when the project has Blood code whose questions are not configured or JavaScript that `include` leaves out.

Then set the credentials of your [model](https://github.com/r5n-labs/clis/blob/develop/docs/argus/models.md), by default Jev from TypeSafe, and try a small run:

```sh
export TYPESAFE_API_KEY=...
argus run --limit 5
argus report create
argus report list
argus report export --html
```

Every answer is saved when it arrives, so repeating `run` asks only for the missing ones. `report create` saves the answers with their sources, `report list` shows the candidates, `report export --html` prints the path of a page to open in a browser, and `report export --sarif` writes SARIF 2.1.0 for code scanning. The page holds its data and scripts and loads nothing.

Everything in `.argus/` but the configuration can hold source code, so keep it out of Git:

```gitignore
.argus/*
!.argus/config.json
```

## Commands

| Task | Command |
| --- | --- |
| Create a configuration | `argus init [--preset all]` |
| Preview requests and blocked checks | `argus run --dry-run` |
| Evaluate missing answers | `argus run [--limit <number>]` |
| Save the answers and their evidence as a snapshot | `argus report create` |
| Browse candidates | `argus report list` |
| Read a saved check or its source | `argus report show <review-id or evidence-id>` |
| Export the handoff for an agent, one part of it, the HTML viewer or SARIF | `argus report export` / `argus report export 1` / `argus report export --html` / `argus report export --sarif` |
| Import completed verdicts | `argus report verify <verdicts.json>` |
| Add built-in questions | `argus config preset <names...>` |
| Add, edit or remove a question of your own | `argus config question <group> [id]` |
| Change a setting, such as the model | `argus config set <key> <value>` |
| Print the effective configuration | `argus config --json` |

- `--config <path>` names a configuration outside the project, so that Argus leaves nothing in it: `argus init --root ../game --config ../game-review/config.json`, then the same `--config` on every command.
- `--base <revision>` is needed on `run`, `report create` and `report verify` once a configuration has questions about changes.
- `--only <globs>` limits `run` and `report create` to the files that match, and keeps every answer valid for the whole project ([details](https://github.com/r5n-labs/clis/blob/develop/docs/argus/execution.md#running-a-review)).
- `--fail-on <candidates|confirmed>` makes `run` exit 1 when the review has open candidates or saved `confirmed` verdicts, for CI jobs.
- `--json` writes one JSON document to stdout. [Scripts and agents](https://github.com/r5n-labs/clis/blob/develop/docs/argus/scripting.md) describes the documents and the exit codes.
- `argus --help` suggests the next command for the project you are in, `argus <command> --help` describes one command, and `argus -i` opens a menu.

## Shell completions

`argus completions bash`, `argus completions zsh` and `argus completions fish` print static completion scripts that call no program. Add `eval "$(argus completions bash)"` to `~/.bashrc`, which also works in the bash 3.2 of macOS and needs no bash-completion, or `source <(argus completions zsh)` to `~/.zshrc` below the line that runs `compinit`, or install the fish script with `argus completions fish > ~/.config/fish/completions/argus.fish`.

## Questions

`argus init` starts with the preset `naming`. `--preset all`, or `argus config preset all` later, adds architecture, translations, regressions in a change, comments that contradict the code, contracts without an explanation, and tests that prove nothing or not what they promise. With either preset, `init` also adds the [questions about Blood code](https://github.com/r5n-labs/clis/blob/develop/docs/argus/configuration.md#blood-questions) when the project has some. New configurations include TypeScript and JavaScript, and `run --dry-run` says when [JavaScript](https://github.com/r5n-labs/clis/blob/develop/docs/argus/configuration.md#javascript) is left out by `include`. You can [write your own](https://github.com/r5n-labs/clis/blob/develop/docs/argus/configuration.md#custom-questions) as well: a question is an instruction, the possible answers, and which of them to flag.

## From answer to verdict

```text
Source + questions
       |
       v
run --dry-run -> run -> report create -> independent review -> report verify
         |            |
         v            v
    Cached answers  Saved evidence + verdict template
```

A flag alone does not establish a defect. A report keeps the evidence, the probability of every answer and what the context lacked, so that a reviewer who was not the model can confirm or reject each candidate. A settled candidate does not come back until its evidence or its question changes. [Review and verification](https://github.com/r5n-labs/clis/blob/develop/docs/argus/review.md) describes the whole way, and [Ariadne](https://github.com/r5n-labs/clis/blob/develop/docs/argus/ariadne.md) can hand the candidates to the agent that reviews a task.

## Documentation

| Guide | Covers |
| --- | --- |
| [Models](https://github.com/r5n-labs/clis/blob/develop/docs/argus/models.md) | Jev, Clef, credentials, custom TypeSafe URL, self-hosted Clef endpoints and model selection |
| [Configuration and questions](https://github.com/r5n-labs/clis/blob/develop/docs/argus/configuration.md) | Presets, the questions about Blood, custom questions, filters and confidence thresholds |
| [Source and context](https://github.com/r5n-labs/clis/blob/develop/docs/argus/source-and-context.md) | Supported syntax, evidence selection and analysis limits |
| [Running and caching](https://github.com/r5n-labs/clis/blob/develop/docs/argus/execution.md) | Request budgets, retries, concurrency, cache recovery and storage |
| [Review and verification](https://github.com/r5n-labs/clis/blob/develop/docs/argus/review.md) | HTML and SARIF reports, evidence snapshots, review queues and verdict imports |
| [Scripts and agents](https://github.com/r5n-labs/clis/blob/develop/docs/argus/scripting.md) | JSON documents, failures, exit codes, help as JSON and suggestions |
| [Using Argus from Ariadne](https://github.com/r5n-labs/clis/blob/develop/docs/argus/ariadne.md) | Candidates in an Ariadne review prompt, in cached or run mode, and the reviewer's answers |
| [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/argus/upgrading.md) | What changes between versions, and the commands that 0.7 removed |
| [Changes from the TypeScript Argus](https://github.com/r5n-labs/clis/blob/develop/docs/argus/changes-from-ts.md) | Every difference between 0.7 and the native program, with its reason |

Configuration has an [editor schema](https://github.com/r5n-labs/clis/blob/develop/pkg/argus/schema.json).

## Upgrading

Configurations, saved answers and verdicts of earlier versions stay valid. [Upgrading](https://github.com/r5n-labs/clis/blob/develop/docs/argus/upgrading.md) says what is new in each version and what to do when you come from 0.7, the last one written in TypeScript.

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/pkg/argus/AGENTS.md) for the toolchain, tests, layout and packaging.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE). The binary contains tree-sitter and its grammars; [THIRD_PARTY_NOTICES.md](https://github.com/r5n-labs/clis/blob/develop/pkg/argus/THIRD_PARTY_NOTICES.md) holds their licences.
