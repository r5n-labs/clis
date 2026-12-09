<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/packages/atlas/assets/logo.svg" width="128" alt="Atlas logo — a globe held aloft">
</p>

# Atlas

**Build an environment from the pieces you need.**

Combine named profiles for a team, application, environment or machine. Atlas resolves their dotenv files, literal values and secret references, then runs a command with that environment or exports a dotenv file.

Requires [Bun](https://bun.sh).

## Quick start

Install Atlas, then initialise configuration in your project:

```sh
bun add -g @r5n/atlas
atlas init
```

Define profiles in the generated `.atlas/config.json`:

```json
{
  "defaults": { "profiles": ["team"], "exportFile": ".env.generated" },
  "profiles": {
    "team": { "vars": { "ORG": "r5n" } },
    "env:dev": {
      "vars": { "NODE_ENV": "development" }
    }
  }
}
```

Run a command or export the resolved environment:

```sh
atlas run --profile env:dev -- bun --version
atlas export --profile env:dev
```

Put Atlas options before the command. Everything from the first word of the command on goes to the child unchanged, so the child's own flags never change Atlas options; `--` before the command is optional. The export uses `.env.generated` from the defaults; add `--out <path>` to choose another file, or `--out -` to print the body to stdout. An export with no profile to apply fails instead of writing an empty file.

Run `atlas` or `atlas --help` at any point: help reads the configs it would use and suggests the likely next command, such as `atlas init` in a directory without a config or `atlas run <command>` once default profiles exist.

## Everyday commands

| Task | Command |
| --- | --- |
| Initialise project or global config | `atlas init [--global]` |
| List available profiles | `atlas profiles` |
| Inspect a profile | `atlas profiles <profile>` |
| Combine profiles for a process | `atlas run --profile app:web,env:dev <command...>` |
| Export a dotenv file | `atlas export --profile app:web,env:dev --out <path>` |
| Print dotenv to stdout | `atlas export --profile env:dev --out -` |
| Describe every command as JSON | `atlas --help --json` |

## Scripts and agents

`--json` (or `-j`) is a global flag: `init`, `export` and `profiles` then write exactly one JSON document to stdout, and every log line goes to stderr. `atlas profiles` writes the list of profiles and `atlas profiles <profile>` one profile. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout instead, with a specific `_tag` such as `AtlasUnknownProfile` or `AtlasNothingToExport`. `run` does not accept `--json`, because the child owns stdout. `atlas --help --json` describes every command and carries `suggestions`, the commands help suggests for the current directory, and `retired`, the removed `atlas profiles list` and `atlas profiles show` with their replacements.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, such as an unknown profile, a missing secret, an untrusted config or nothing to export |
| 2 | Usage error: unknown or repeated option, blank value, missing `--cwd` directory, removed command |
| 126, 127 | `atlas run` could not execute the command, or did not find it |
| other | `atlas run` returns the child's exit code, or 128 plus the signal number when a signal ended it |

## How profiles combine

Atlas merges global `~/.atlas/config.json` with the nearest project `.atlas/config.json`. Profiles can extend parents, read dotenv files, set non-secret values and resolve secrets from environment variables or files. Project profiles override global profiles of the same name.

The [configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/reference.md) explains precedence, inheritance, secret references, dotenv parsing and export limits. Atlas preserves literal `$` references rather than expanding them.

Project configuration is applied automatically, and secret file references may point outside the project. Review a repository's `.atlas/config.json` before using Atlas inside it. Atlas refuses a discovered project config owned by another user or writable by every user; set `ATLAS_TRUSTED_DIRS` to trust a specific project root. The installed `atlas` binary does not load the caller's `.env` files. See the [trust model](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/reference.md#trust-model).

For source commands, builds and checks, see the [development guide](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/development.md).

## Licence

[Apache 2.0](LICENSE).
