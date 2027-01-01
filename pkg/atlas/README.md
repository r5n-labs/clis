<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/assets/atlas.svg" width="128" alt="Atlas logo — a globe held aloft">
</p>

# Atlas

**Build an environment from the pieces you need.**

Atlas combines named profiles for a team, application, environment or machine into one set of environment variables. It resolves their dotenv files, literal values and secret references, then runs a command with that environment or exports a dotenv file. It is for projects whose commands need different variables for each app and environment, without a `.env` file for every combination.

## Install

```sh
npm install -g @r5n/atlas
```

Atlas is one native executable and needs no runtime.

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04) or musl (Alpine 3.22); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows or Intel Macs, and Yarn Plug'n'Play is not supported. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported. The reference describes [what the package installs](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#the-npm-package).

## Quick start

Create a config in your project:

```sh
atlas init
```

Define profiles in the new `.atlas/config.json`:

```json
{
  "defaults": { "profiles": ["team"], "exportFile": ".env.generated" },
  "profiles": {
    "team": { "vars": { "ORG": "acme" } },
    "env:dev": { "extends": ["team"], "vars": { "NODE_ENV": "development" } }
  }
}
```

List them, run a command with them, or write them to a file:

```sh
atlas profiles
atlas run -p env:dev -- printenv NODE_ENV
atlas export -p env:dev --out -
atlas export -p env:dev
```

`run` prints `development`. The first `export` prints the dotenv file, and the second writes it to `.env.generated`. An exported file holds the resolved secrets, so keep it out of git.

Run `atlas` without arguments at any point: it reads the configs that it would use and suggests the likely next command.

## Commands

| Task | Command |
| --- | --- |
| Create a project config, or one for all projects | `atlas init [--global]` |
| List the profiles, configs and defaults | `atlas profiles` |
| Show one profile and the config it comes from | `atlas profiles <profile>` |
| Run a command with the profiles applied | `atlas run [-p <names>] [--] <command...>` |
| Export a dotenv file | `atlas export [-p <names>] [-o <path>] [--force]` |
| Print the dotenv file instead | `atlas export [-p <names>] --out -` |
| Check that the profiles resolve, without writing or running anything | `atlas check [-p <names>] [--cwd <dir>]` |

`<names>` is one profile or several, separated by commas, such as `app:web,env:dev`. `profiles`, `run`, `export` and `check` take `--cwd <dir>` to work in another directory. `atlas <command> --help` lists every option, and the [reference](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#commands) explains them.

## Shell completions

`atlas completions bash`, `atlas completions zsh` and `atlas completions fish` print static completion scripts that call no program. Add `eval "$(atlas completions bash)"` to `~/.bashrc`, which also works in the bash 3.2 of macOS and needs no bash-completion, or `source <(atlas completions zsh)` to `~/.zshrc` below the line that runs `compinit`, or install the fish script with `atlas completions fish > ~/.config/fish/completions/atlas.fish`.

## Profiles

| Key | Holds |
| --- | --- |
| `extends` | Profiles to apply first |
| `envFiles` | Dotenv files to read |
| `vars` | Literal values that are no secret |
| `secrets` | References to secrets: `{ "env": "NAME" }` for a variable, `{ "file": "~/path" }` for the text of a file |
| `description` | Text for `atlas profiles` |

The default profiles apply first, then those that you name with `-p`; a later value replaces an earlier one. Atlas finds the nearest `.atlas/config.json` from the working directory upward and combines it with `~/.atlas/config.json`, where you keep what belongs to you or your machine. It reads no `.env` file that a profile does not name. See [configuration](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#configuration) for the exact order, optional secrets and the dotenv syntax.

A config may name the [editor schema](https://github.com/r5n-labs/clis/blob/develop/pkg/atlas/schema.json) in `$schema` for completion and checks; `atlas init` writes its address as the first key.

### Running commands

Put the options of Atlas before the command. Everything from the first word of the command on goes to it unchanged, so `atlas run aws s3 ls --profile prod` gives `--profile prod` to `aws`. The command gets your environment with the profiles on top. Atlas passes signals on, without a terminal also to what the command leaves behind, and exits with the command's exit code. See [`run`](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#run) for the details.

### Trust model

Atlas applies the project config that it finds without asking, and a secret may name any file, so review a repository's `.atlas/config.json` before you run Atlas inside it. Atlas refuses a project config that belongs to another user or that every user can write. In a container whose workspace belongs to another user, name the project in `ATLAS_TRUSTED_DIRS`. See the [trust model](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#trust-model).

### Scripts and agents

With `--json` every command but `run` writes exactly one JSON document to stdout, never a secret's value, and a failure carries a `_tag` to match on. Exit code 0 is success, 1 a failure or a `check` finding and 2 a usage error; `run` returns the exit code of the command. `atlas --help --json` describes the whole CLI. The reference lists the [documents, error tags and exit codes](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md#scripts-and-agents).

## Documentation

- [Reference](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/reference.md): every command, the configuration, the trust model, JSON documents, error tags and exit codes
- [Changes from the TypeScript Atlas](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/changes-from-ts.md): what is different since 0.8
- [Releasing atlas](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/release.md): how the binaries and packages are built and published

## Upgrading

Atlas 0.8 and earlier were written in TypeScript and needed Bun. Configs work unchanged; read [the changes](https://github.com/r5n-labs/clis/blob/develop/docs/atlas/changes-from-ts.md) before you update a script that calls Atlas.

## Development

Atlas is written in Blood. See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/pkg/atlas/AGENTS.md) for the toolchain, the tests and the layout.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
