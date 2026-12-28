<div align="center">

# R5N CLIs

**Greek myths. Everyday tools.**

Release packages, run your own CI, compose environments, review code and keep coding agents on contract.

[![CI](https://github.com/r5n-labs/clis/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/r5n-labs/clis/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![Runtime](https://img.shields.io/badge/runtime-none-2ea44f.svg)](#platforms)

</div>

Five command-line tools, each one native binary that needs no runtime. All have commands for scripts, a global `--json` that writes exactly one JSON document to stdout, `--help --json` that describes the tool to scripts and agents, and exit code 2 for every usage error. All but Atlas also have an interactive menu (`-i`).

## Choose a tool

| | Tool | What it does | Start with |
| --- | --- | --- | --- |
| <img src="sisyphus/assets/logo.svg" width="48" alt="Sisyphus: a boulder on its way uphill"> | [**Sisyphus**](sisyphus) | Version and release a monorepo from small JSON change records called stones. | `sis init` |
| <img src="hydra/assets/logo.svg" width="48" alt="Hydra: three serpent heads"> | [**Hydra**](hydra) | Create and manage a fleet of self-hosted GitHub Actions runners. | `hydra init <url>` |
| <img src="atlas/assets/logo.svg" width="48" alt="Atlas: a globe held aloft"> | [**Atlas**](atlas) | Combine environment profiles and pass them to a command or dotenv file. | `atlas init` |
| <img src="argus/assets/logo.svg" width="48" alt="Argus: a watchful eye"> | [**Argus**](argus) | Review code incrementally with configurable questions, cached model answers and independent verdicts. | `argus init` |
| <img src="ariadne/assets/logo.svg" width="48" alt="Ariadne: a thread through a labyrinth"> | [**Ariadne**](ariadne) | Give coding agents task contracts, gates the CLI evaluates, and memory that stays small. Works with any agent that runs shell commands. | `ari install` |

## Install

Install the tools that you need with npm:

```sh
npm install -g @r5n/sisyphus   # sis
npm install -g @r5n/hydra      # hydra
npm install -g @r5n/atlas      # atlas
npm install -g @r5n/argus      # argus
npm install -g @r5n/ariadne    # ari
```

`<tool> --help` lists the commands and often suggests the next one for the directory you are in; `<tool> <command> --help` explains one command. Each README has a quick start.

### Platforms

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows, Intel Macs or musl-based Linux such as Alpine.

## Documentation

| Tool | Guides |
| --- | --- |
| [Sisyphus](sisyphus/README.md) | [commands](sisyphus/docs/commands.md), [configuration](sisyphus/docs/configuration.md), [GitHub Actions](sisyphus/docs/github-actions.md) |
| [Hydra](hydra/README.md) | [reference](hydra/docs/reference.md), [upgrading](hydra/docs/upgrading.md) |
| [Atlas](atlas/README.md) | [reference](atlas/docs/reference.md) |
| [Argus](argus/README.md) | [configuration](argus/docs/configuration.md), [models](argus/docs/models.md), [review](argus/docs/review.md), [upgrading](argus/docs/upgrading.md) |
| [Ariadne](ariadne/README.md) | [reference](ariadne/docs/reference.md), [design](ariadne/docs/design.md), [upgrading](ariadne/docs/upgrading.md) |

The [changelog](CHANGELOG.md) lists every release. The [security policy](SECURITY.md) says how to report a vulnerability, whose commands each tool runs and what it sends.

Earlier versions were written in TypeScript and needed Bun. What changed since then is listed for [Sisyphus](sisyphus/docs/changes-from-ts.md), [Hydra](hydra/docs/changes-from-ts.md), [Atlas](atlas/docs/changes-from-ts.md), [Argus](argus/docs/changes-from-ts.md) and [Ariadne](ariadne/docs/changes-from-ts.md); the branch [`old/legacy`](https://github.com/r5n-labs/clis/tree/old/legacy) keeps the old code.

## Development

The CLIs are written in [Blood](https://github.com/anomalyco/blood) and share the library `clikit`. You need git, jq, Node.js with npm 11 or later, and on Linux Clang 16 or later. The setup installs the pinned toolchain in `~/.blood`, fetches the locked packages, and installs the released `sis`, `argus` and `ari` that work on this repository:

```sh
git clone https://github.com/r5n-labs/clis.git
cd clis
sh tools/github/blood/install.sh
~/.blood/bin/blood pkg fetch
npm ci
```

`npm ci` also installs the git hooks, which call a global `ari` (`npm install -g @r5n/ariadne`).

| Task | Command |
| --- | --- |
| Build a CLI into `<cli>/.build/` and test it | `sh atlas/scripts/test.sh`; add `-k <text>` to run only the tests whose names hold that text |
| Check types and lint | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Test the tools, the workflows and the documents | `sh tools/scripts/test.sh` |
| Run the released tools of this repository | `npx sis`, `npx argus`, `npx ari` |

| Directory | Holds |
| --- | --- |
| `atlas/`, `sisyphus/`, `hydra/`, `argus/`, `ariadne/` | one CLI each: `src/`, `docs/`, `npm/` for its packages, `scripts/`, and an `AGENTS.md` for contributors |
| `clikit/` | what all CLIs share: command line, output, prompts and test helpers |
| [`tools/`](tools) | packaging, release tools and the tests of the repository |
| [`docs/blood-layout.md`](docs/blood-layout.md) | how a CLI is laid out, and why |

[AGENTS.md](AGENTS.md) holds the conventions, for people and for agents. Every push to `develop` updates the [release pull request](.github/workflows/release-pr.yml), and merging that one runs the [release workflow](.github/workflows/release.yml), which builds the binaries, tags them and publishes to npm with trusted publishing.

## Licence

[Apache 2.0](LICENSE) · Built by [r5n-labs](https://github.com/r5n-labs).
