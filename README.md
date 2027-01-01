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
| <img src="assets/sisyphus.svg" width="48" alt="Sisyphus: a boulder on its way uphill"> | [**Sisyphus**](pkg/sisyphus) | Version and release a monorepo from small JSON change records called stones. | `sis init` |
| <img src="assets/hydra.svg" width="48" alt="Hydra: three serpent heads"> | [**Hydra**](pkg/hydra) | Create and manage a fleet of self-hosted GitHub Actions runners. | `hydra init <url>` |
| <img src="assets/atlas.svg" width="48" alt="Atlas: a globe held aloft"> | [**Atlas**](pkg/atlas) | Combine environment profiles and pass them to a command or dotenv file. | `atlas init` |
| <img src="assets/argus.svg" width="48" alt="Argus: a watchful eye"> | [**Argus**](pkg/argus) | Review code incrementally with configurable questions, cached model answers and independent verdicts. | `argus init` |
| <img src="assets/ariadne.svg" width="48" alt="Ariadne: a thread through a labyrinth"> | [**Ariadne**](pkg/ariadne) | Give coding agents task contracts, gates the CLI evaluates, and memory that stays small. Works with any agent that runs shell commands. | `ari install` |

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
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows or Intel Macs. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

## Documentation

| Tool | Guides |
| --- | --- |
| [Sisyphus](pkg/sisyphus/README.md) | [commands](docs/sisyphus/commands.md), [configuration](docs/sisyphus/configuration.md), [GitHub Actions](docs/sisyphus/github-actions.md) |
| [Hydra](pkg/hydra/README.md) | [reference](docs/hydra/reference.md), [upgrading](docs/hydra/upgrading.md) |
| [Atlas](pkg/atlas/README.md) | [reference](docs/atlas/reference.md) |
| [Argus](pkg/argus/README.md) | [configuration](docs/argus/configuration.md), [models](docs/argus/models.md), [review](docs/argus/review.md), [upgrading](docs/argus/upgrading.md) |
| [Ariadne](pkg/ariadne/README.md) | [reference](docs/ariadne/reference.md), [design](docs/ariadne/design.md), [upgrading](docs/ariadne/upgrading.md) |

The [changelog](CHANGELOG.md) lists every release. The [security policy](SECURITY.md) says how to report a vulnerability, whose commands each tool runs and what it sends.

Earlier versions were written in TypeScript and needed Bun. What changed since then is listed for [Sisyphus](docs/sisyphus/changes-from-ts.md), [Hydra](docs/hydra/changes-from-ts.md), [Atlas](docs/atlas/changes-from-ts.md), [Argus](docs/argus/changes-from-ts.md) and [Ariadne](docs/ariadne/changes-from-ts.md).

## Development

The CLIs are written in [Blood](https://github.com/anomalyco/blood) and share the library `clikit`. You need git, jq, Node.js with npm 11 or later, and on Linux Clang 16 or later (18 or later on arm64). The setup installs the pinned toolchain in `~/.blood`, fetches the locked packages, and installs the released `sis`, `argus` and `ari` that work on this repository:

```sh
git clone https://github.com/r5n-labs/clis.git
cd clis
sh scripts/install-blood.sh
~/.blood/bin/blood pkg fetch
npm ci
```

`npm ci` also installs the git hooks, which call a global `ari` (`npm install -g @r5n/ariadne`).

| Task | Command |
| --- | --- |
| Build a CLI into `pkg/<cli>/.build/` and test it | `sh scripts/test.sh atlas`; add `-k <text>` to run only the tests whose names hold that text |
| Check types and lint | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Test the scripts, the workflows and the documents | `sh scripts/test.sh repository` |
| Run the released tools of this repository | `npx sis`, `npx argus`, `npx ari` |

| Directory | Holds |
| --- | --- |
| [`pkg/`](pkg) | one directory per package: the five CLIs, each with its `src/`, `npm/` for its npm packages and an `AGENTS.md` for contributors, and `clikit`, the library for command lines, output, prompts and test helpers that they share |
| [`docs/`](docs) | the guides of each CLI, and [how a CLI is laid out](docs/blood-layout.md) and why |
| [`scripts/`](scripts) | tests, packaging, release tools and the tests of the repository |
| [`assets/`](assets) | the logos |

[AGENTS.md](AGENTS.md) holds the conventions, for people and for agents. Every push to `develop` updates the [release pull request](.github/workflows/release-pr.yml), and merging that one runs the [release workflow](.github/workflows/release.yml), which builds the binaries, tags them and publishes to npm with trusted publishing.

## Licence

[Apache 2.0](LICENSE) · Built by [r5n-labs](https://github.com/r5n-labs).
