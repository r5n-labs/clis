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

Put Atlas options before the command. Everything from the first word of the command on goes to the child unchanged, so the child's own flags never change Atlas options; `--` before the command is optional. The export uses `.env.generated` from the defaults; add `--out <path>` to choose another file.

## Everyday commands

| Task | Command |
| --- | --- |
| Initialise project or global config | `atlas init [--global]` |
| List available profiles | `atlas profiles list` |
| Inspect a profile | `atlas profiles show <profile>` |
| Combine profiles for a process | `atlas run --profile app:web,env:dev <command...>` |
| Export a dotenv file | `atlas export --profile app:web,env:dev --out <path>` |
| Print dotenv to stdout | `atlas export --profile env:dev --stdout` |
| Describe every command as JSON | `atlas --help --json` |

## Scripts and agents

`--json` (or `-j`) is a global flag: `init`, `export`, `profiles list` and `profiles show` then write exactly one JSON document to stdout, and every log line goes to stderr. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout instead. `run` does not accept `--json`, because the child owns stdout.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, such as an unknown profile, a missing secret or an untrusted config |
| 2 | Usage error: unknown or repeated option, blank value, missing `--cwd` directory |
| 126, 127 | `atlas run` could not execute the command, or did not find it |
| other | `atlas run` returns the child's exit code, or 128 plus the signal number when a signal ended it |

## How profiles combine

Atlas merges global `~/.atlas/config.json` with the nearest project `.atlas/config.json`. Profiles can extend parents, read dotenv files, set non-secret values and resolve secrets from environment variables or files. Project profiles override global profiles of the same name.

The [configuration reference](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/reference.md) explains precedence, inheritance, secret references, dotenv parsing and export limits. Atlas preserves literal `$` references rather than expanding them.

Project configuration is applied automatically, and secret file references may point outside the project. Review a repository's `.atlas/config.json` before using Atlas inside it. Atlas refuses a discovered project config owned by another user or writable by every user; set `ATLAS_TRUSTED_DIRS` to trust a specific project root. The installed `atlas` binary does not load the caller's `.env` files. See the [trust model](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/reference.md#trust-model).

For source commands, builds and checks, see the [development guide](https://github.com/r5n-labs/clis/blob/develop/packages/atlas/docs/development.md).

## Licence

[Apache 2.0](LICENSE).
