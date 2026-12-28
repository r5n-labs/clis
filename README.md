<div align="center">

# R5N CLIs

**Greek myths. Everyday tools.**

Release packages, run your own CI, compose environments, review code and keep coding agents on contract.

[![CI](https://github.com/r5n-labs/clis/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/r5n-labs/clis/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![Runtime](https://img.shields.io/badge/runtime-none-2ea44f.svg)](#choose-a-tool)

</div>

Five command-line tools with no runtime dependencies. All are native binaries for macOS on Apple silicon and for Linux with glibc. All but Atlas have an interactive menu (`-i`). All have scriptable commands, a global `--json` mode that writes exactly one JSON document to stdout, and `--help --json` self-description for scripts and agents. Exit code 2 always means a usage error.

## Choose a tool

| | Tool | What it does | Availability |
| --- | --- | --- | --- |
| <img src="sisyphus/assets/logo.svg" width="48" alt="Sisyphus: a boulder on its way uphill"> | [**Sisyphus**](sisyphus) | Version and release a monorepo from small JSON change records called stones. | [npm](https://www.npmjs.com/package/@r5n/sisyphus) |
| <img src="hydra/assets/logo.svg" width="48" alt="Hydra: three serpent heads"> | [**Hydra**](hydra) | Create and manage a fleet of self-hosted GitHub Actions runners. | [npm](https://www.npmjs.com/package/@r5n/hydra) |
| <img src="atlas/assets/logo.svg" width="48" alt="Atlas: a globe held aloft"> | [**Atlas**](atlas) | Combine environment profiles and pass them to a command or dotenv file. | [npm](https://www.npmjs.com/package/@r5n/atlas) |
| <img src="argus/assets/logo.svg" width="48" alt="Argus: a watchful eye"> | [**Argus**](argus) | Review code incrementally with configurable questions, cached model answers and independent verdicts. | [npm](https://www.npmjs.com/package/@r5n/argus) |
| <img src="ariadne/assets/logo.svg" width="48" alt="Ariadne: a thread through a labyrinth"> | [**Ariadne**](ariadne) | Give coding agents task contracts, gates the CLI evaluates, and memory that stays small. Works with any agent that runs shell commands; hooks for Claude Code, Codex CLI and Gemini CLI, and in part Cursor and GitHub Copilot CLI. | [npm](https://www.npmjs.com/package/@r5n/ariadne) |

## Get started

Install the tools with npm, or with `bun add -g`:

```sh
npm install -g @r5n/sisyphus @r5n/hydra @r5n/atlas @r5n/argus @r5n/ariadne
sis --help
hydra --help
atlas --help
argus --help
ari --help
```

Each tool's README has its own quick start and reference guides. Argus supports [Jev and Cloudflare Clef models](argus/docs/models.md), and Clef can also run on a self-hosted endpoint; planning and report inspection work without API calls.

## Development

Clone this repository and run commands from its root:

```sh
git clone https://github.com/r5n-labs/clis.git
cd clis
sh tools/github/blood/install.sh
~/.blood/bin/blood pkg fetch
npm ci
```

| Task | Command |
| --- | --- |
| Build and test a CLI | `sh atlas/scripts/test.sh`, `sh sisyphus/scripts/test.sh`, `sh hydra/scripts/test.sh`, `sh argus/scripts/test.sh`, `sh ariadne/scripts/test.sh`; see the guides of [Atlas](atlas/AGENTS.md), [Sisyphus](sisyphus/AGENTS.md), [Hydra](hydra/AGENTS.md), [Argus](argus/AGENTS.md) and [Ariadne](ariadne/AGENTS.md) |
| Check types and lint | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Test the tools, the workflows and the documents | `sh tools/scripts/test.sh` |
| Run the published Sisyphus that releases this repository, Argus that reviews it or Ariadne that tracks its tasks | `npx sis`, `npx argus`, `npx ari` |

The CLIs are written in Blood and share the library `clikit`; [tools](tools) packs and releases them. See [AGENTS.md](AGENTS.md) for repository conventions. The branch [`old/legacy`](https://github.com/r5n-labs/clis/tree/old/legacy) and its history keep the former TypeScript versions.

To report a vulnerability, or to see what each tool runs and sends, read the [security policy](SECURITY.md).

Sisyphus releases this repository through a pull request: every push to `develop` updates the [release PR](.github/workflows/release-pr.yml), and merging it runs the [release workflow](.github/workflows/release.yml), which tags and publishes with npm trusted publishing.

## Licence

[Apache 2.0](LICENSE) · Built by [r5n-labs](https://github.com/r5n-labs).
