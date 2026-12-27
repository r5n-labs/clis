<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/clis/develop/atlas/assets/logo.svg" width="128" alt="Atlas logo — a globe held aloft">
</p>

# Atlas

**Build an environment from the pieces you need.**

Combine named profiles for a team, application, environment or machine. Atlas resolves their dotenv files, literal values and secret references, then runs a command with that environment or exports a dotenv file.

Atlas is one native executable, written in Blood, and needs no runtime such as Bun or Node. Coming from 0.8, which was written in TypeScript, read [Changes from 0.8](#changes-from-08) first.

## Install

```sh
bun add -g @r5n/atlas
npm install -g @r5n/atlas
```

| Platform | Needs |
| --- | --- |
| macOS arm64 (Apple silicon) | macOS 15 or later |
| Linux x64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); any x86-64 CPU |
| Linux arm64 | glibc 2.36 or later (Debian 12, Ubuntu 24.04); an Armv8.2 CPU with the dot product instructions, such as AWS Graviton2 or Raspberry Pi 5 |

There is no binary for Windows, Intel Macs or musl-based Linux such as Alpine, and Yarn Plug'n'Play is not supported. npm refuses to install the package on Windows; on the other systems, and in a Windows shell such as Git Bash, `atlas` exits 1 and names the supported platforms.

The package `@r5n/atlas` holds a small `sh` launcher and installs one of `@r5n/atlas-darwin-arm64`, `@r5n/atlas-linux-x64` or `@r5n/atlas-linux-arm64` as an optional dependency; the launcher replaces itself with that platform's binary, so no Node or Bun process stays between you and Atlas. The launcher passes the environment on unchanged, apart from what `/bin/sh` itself does for any program it starts: it maintains `PWD`, `SHLVL` and `_`, and some shells, such as the `dash` of Debian and Ubuntu, drop every variable whose name is not a shell identifier (`spring.datasource.url`, `INPUT_MY-INPUT`). If Atlas reports that its platform package is not installed, reinstall without `--no-optional` or `--omit=optional`.

## Quick start

```sh
atlas init
```

Define profiles in the generated `.atlas/config.json`:

```json
{
  "defaults": { "profiles": ["team"], "exportFile": ".env.generated" },
  "profiles": {
    "team": { "vars": { "ORG": "r5n" } },
    "env:dev": { "extends": ["team"], "vars": { "NODE_ENV": "development" } }
  }
}
```

Run a command or export the resolved environment:

```sh
atlas run --profile env:dev -- bun --version
atlas export --profile env:dev
atlas export --profile env:dev --out -
```

Run `atlas` with no arguments at any point: help reads the configs it would use and suggests the likely next command.

## Commands

| Task | Command |
| --- | --- |
| Create a project or global config | `atlas init [--global]` |
| List profiles, configs and defaults | `atlas profiles [--cwd <dir>]` |
| Show one profile and its source | `atlas profiles <profile> [--cwd <dir>]` |
| Run a command with the profiles applied | `atlas run [-p a,b] [--cwd <dir>] [--] <command...>` |
| Export a dotenv file | `atlas export [-p a,b] [--cwd <dir>] [-o <path>] [-f]` |
| Print the dotenv body | `atlas export -p env:dev --out -` |
| Describe the CLI as JSON | `atlas --help --json`, `atlas <command> --help --json` |
| Print the version | `atlas -V`, `atlas --version [--json]` |

Options are parsed strictly. An unknown or repeated value option, an extra operand, a blank `--cwd`, `--out` or `--profile`, or a `--cwd` that is not a directory is a usage error with exit code 2. `--cwd` and `--out` expand a leading `~`. Usage errors never repeat an operand or value that was given, and name an option only when Atlas defines it (or, before `atlas run`'s command, when it is spelled like an option, such as `--watch`), so a mistyped secret on the command line does not reach a log.

`atlas profiles list` and `atlas profiles show` were merged into `atlas profiles`; both fail with exit code 2, `_tag` `RetiredCommand` and a hint naming the replacement. Option values do not count, so `atlas profiles --cwd list` uses a directory called `list`.

### `init`

Writes `{ "defaults": { "profiles": [], "exportFile": ".env" }, "profiles": {} }` with mode `0600` to `.atlas/config.json` in the current directory, or `~/.atlas/config.json` with `--global`. It never replaces an existing config, nor a link at its path; there is no `--force`. Below a directory, other than the home directory, that already holds `.atlas/config.json`, it still writes its config and then warns on stderr that the ancestor's profiles are now hidden from here down.

### `profiles`

Lists every profile sorted by name with the config it came from, the configs found, the default profiles and the export file. With a profile name it shows that profile as configured. An unknown name fails with `AtlasUnknownProfile`.

### `export`

Writes the resolved environment as a dotenv file with sorted keys. The default path is `defaults.exportFile` relative to the project root, or to the working directory without a project; a relative `--out` resolves against the working directory. The file is written to a temporary sibling created with mode `0600`, synced, and then linked into place, so an existing file is never touched and of two concurrent exports exactly one succeeds. `--force` renames over the target instead, replacing a link rather than its target. When the temporary file cannot be removed, a warning names it.

`--out -` (also `--out=-` and `-o -`) prints only the body to stdout, accepts and ignores `--force`, and is a usage error with `--json`. To write a file named `-`, pass `--out ./-`. Without a profile to apply the export fails with `AtlasNothingToExport` and writes nothing. A value that would not read back the same, such as one holding both a newline and a double quote, fails with `DotenvUnrepresentableValue`, naming only its key.

### `run`

Put Atlas options before the command. Atlas stops reading options at the command's first word and passes it and every word after it to the command unchanged, `--`, `-h` and `--json` included, so `atlas run aws s3 ls --profile prod` gives `--profile prod` to `aws`. A leading `--`, as in `atlas run -p dev -- bun dev`, is optional and needed only when the command itself starts with `-`. `--json` before the command is a usage error, because the command owns stdout.

The command gets Atlas's own environment with the resolved profile values on top and runs in `--cwd` when one is given. A command name without `/` is found on Atlas's `PATH`; when a profile sets `PATH`, Atlas looks it up on that `PATH` instead, resolving relative entries against the command's directory, and then the command sees the full path it found as its `$0`. Variables whose name or value is not UTF-8 cannot be passed on by Blood's standard library; Atlas warns with their number when there are any.

`run` exits with the command's exit code, or 128 plus the number of the signal that ended it, 127 (`AtlasCommandNotFound`) when the command was not found and 126 (`AtlasCommandNotExecutable`) when it is not executable. Other start failures exit 1 with `AtlasSpawnFailed`. An error names the program, never one of its arguments.

Atlas forwards `SIGTERM`, `SIGHUP`, `SIGUSR1` and `SIGUSR2` to the command and waits for it. How it treats `SIGINT` and `SIGQUIT` depends on whether it has a terminal: one on stdin, stdout or stderr, or a controlling terminal behind redirected streams, as in `atlas run -- job </dev/null >job.log 2>&1` typed at a shell.

- **With a terminal** the command stays in Atlas's process group, so job control, Ctrl-C and Ctrl-\ reach it from the terminal. Atlas forwards neither `SIGINT` nor `SIGQUIT` and is not ended by them, so a Ctrl-C reaches the command once. Send the other four to Atlas's PID (`kill -TERM <pid>`) to deliver them once; sent to the whole group they reach the command directly and again through Atlas.
- **Without a terminal**, as under CI runners, supervisors, cron and containers, the command starts in its own session and process group, and Atlas forwards `SIGINT` and `SIGQUIT` too. Each signal reaches the command exactly once whether it was sent to Atlas's PID or to its group, as by `docker stop`, `timeout` or `kill -TERM -<pgid>`, and a reload signal such as `kill -HUP <pid>` reaches only the command. When a signal Atlas forwarded ends the command, Atlas sends that signal to whatever remains of the command's process group, so a command that does not pass signals on, such as `sh -c 'build; test'`, leaves nothing running. The command has no controlling terminal, so it cannot open `/dev/tty`. A signal Atlas cannot catch, such as `SIGKILL`, ends Atlas alone and leaves the command running; send `SIGTERM` first.

## Configuration

Atlas reads `~/.atlas/config.json` (global) and the nearest `.atlas/config.json` from the working directory upward (project). The home directory's own config is always the global one, also through symbolic links. Project defaults override global scalar defaults, project profiles replace global profiles of the same name, and default profile lists are appended global first.

A profile may hold:

- `description`: shown by `atlas profiles`
- `extends`: parent profiles applied first; a cycle fails with `AtlasProfileCycle`
- `envFiles`: dotenv files relative to the config's root, `~` expanded
- `vars`: literal non-secret values
- `secrets`: `{ "env": "NAME" }` or `{ "file": "path", "trim": false }`, optionally `"optional": true`

Defaults apply first, then each requested profile, each profile at most once and after the profiles it extends. Within a profile env files apply in order, then `vars`, then `secrets`. A secret file is trimmed of JavaScript white space (including U+00A0 and the byte order mark) unless `trim` is `false`. Env and secret files must be valid UTF-8, and a value holding a NUL byte fails, naming the key and its source but never the value.

The schema is closed: an unknown key, a wrong type or a bad variable name fails with `AtlasInvalidConfig` and the path of the field, never its value. Variable names match `[A-Za-z_][A-Za-z0-9_]*`.

### Dotenv files

Atlas accepts `export ` prefixes, `#` comment lines, unquoted values and `"`, `'` or `` ` `` quoted values that may span lines. It never expands `$VAR`. Double quotes decode `\n`, `\r`, `\t`, `\"`, `\\` and `\$`; the other quotes keep backslashes. A `#` starts a comment only after white space or a closing quote. A line that is not blank, a comment or `KEY=VALUE` fails with its line number but never its contents.

### Trust model

Atlas applies the project config it discovers without asking, and a secret `file` may point anywhere, so review a repository's `.atlas/config.json` before running Atlas inside it. Because discovery walks up through every ancestor, Atlas refuses a project config with `AtlasUntrustedConfig` when the `.atlas` directory, the link at it, or the config is owned by a user other than you or root, or when the directory or the config is writable by every user. Group-writable files are accepted, and under `sudo` the invoking `SUDO_UID` is trusted too. The global config is not checked.

To trust a project root anyway, as in a container whose workspace belongs to another user, set `ATLAS_TRUSTED_DIRS` to roots separated by `:`, or to `*`:

```sh
ATLAS_TRUSTED_DIRS=/workspace atlas export
```

Atlas reads no `.env` file of its own: the binary starts with exactly the environment its caller gives it.

## Scripts and agents

`--json` (or `-j`) is global. A command then writes exactly one JSON document to stdout and everything else to stderr.

| Command | Document |
| --- | --- |
| `init` | `{ "path" }` |
| `profiles` | `{ "globalPath", "projectPath", "defaults": { "profiles", "exportFile" }, "profiles": [{ "name", "description", "layer", "path", "shadows" }] }` |
| `profiles <profile>` | `{ "name", "layer", "path", "shadows", "profile" }` |
| `export` | `{ "path", "profiles", "keys" }`, the key names sorted and never their values |
| `--version` | `{ "name", "version" }` |
| `--help` | `{ "name", "version", "description", "exitCodes", "options", "commands", "suggestions", "retired" }`; a command's help gives `{ "name", "description", "json", "usage", "options", "positionals" }` |

`layer` is `global` or `project`, and `shadows` is the global config a project profile overrides, or `null`. A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout in JSON mode, and `error:`, `hint:` and `caused by:` lines to stderr in every mode.

| `_tag` | Exit | Failure |
| --- | --- | --- |
| `UsageError` | 2 | Unknown, repeated or blank option, extra operand, missing `--cwd` directory |
| `RetiredCommand` | 2 | `atlas profiles list` or `atlas profiles show` |
| `AtlasUnknownProfile` | 1 | A requested or default profile is not defined |
| `AtlasProfileCycle` | 1 | Profiles extend each other in a cycle |
| `AtlasInvalidConfig` | 1 | A config is not valid JSON or breaks the schema |
| `AtlasReadFailed` | 1 | A config, env file or secret file exists but could not be read |
| `AtlasUntrustedConfig` | 1 | A discovered project config fails the trust check |
| `AtlasEnvFileMissing` | 1 | An env file does not exist |
| `AtlasInvalidDotenv` | 1 | An env file has a line that is not `KEY=VALUE` |
| `AtlasMissingSecret` | 1 | A required secret's variable or file is missing |
| `AtlasInvalidEncoding` | 1 | An env or secret file is not valid UTF-8 |
| `AtlasNulValue` | 1 | A resolved value contains a NUL byte |
| `AtlasNothingToExport` | 1 | `export` has no profile to apply |
| `AtlasOutputExists` | 1 | `export` without `--force` or `init` found its file |
| `AtlasOutputNotFile` | 1 | The output path is not a regular file |
| `AtlasWriteFailed` | 1 | Writing the named file failed |
| `DotenvUnrepresentableValue` | 1 | A value cannot round-trip through a dotenv file |
| `AtlasNoHome` | 1 | `HOME` is not set |
| `AtlasNoWorkingDirectory` | 1 | The working directory cannot be read |
| `AtlasCommandNotFound` | 127 | `run` did not find the command |
| `AtlasCommandNotExecutable` | 126 | `run` found the command but cannot execute it |
| `AtlasSpawnFailed` | 1 | `run` could not start the command, or lost track of it |
| `AtlasSignalFailed` | 1 | `run` could not watch signals, or could not signal what the command left behind |

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure |
| 2 | Usage error or retired command |
| 126, 127 | `atlas run` could not execute the command, or did not find it |
| other | `atlas run` returns the command's exit code, or 128 plus the signal that ended it |

`run` writes no JSON: the command owns stdout, and `atlas run --help --json` reports `json` as `false`.

### Suggestions

`atlas`, `atlas -h` and `atlas --help` list up to three commands under `Suggested:`, and `atlas --help --json` lists them in `suggestions`. To choose them Atlas loads the configs after the same trust check and checks whether the export file exists; it never reads env or secret files. The first matching state decides: a config that cannot be used suggests `atlas profiles`; no config suggests `atlas init` and `atlas init --global` (only the second in the home directory); a config without profiles, or a default profile no config defines, suggests `atlas profiles`; default profiles suggest `atlas run <command>`, one more profile and `atlas export` when the export file is missing; profiles without defaults suggest running the first one. With only a global config, outside the home directory, `atlas init` is added last.

## Changes from 0.8

- Atlas is a native binary for the [platforms above](#install). 0.8 needed Bun instead, so on Windows, Intel Macs and Alpine only that line is left (`@r5n/atlas@0.8`), and it gets no further releases.
- The interactive menu is gone: `-i` and `--interactive` are unknown options.
- `--version` prints `atlas <version>`, not `ATLAS <version>`, and `--version --json` has no `bin` key.
- `-V` prints the version; `-v` is no longer accepted.
- Help and usage text come from Blood's `std.cli`, and `--help-all` lists every option. `atlas help <command>` is gone: use `atlas <command> --help`.
- Every expected failure carries a specific `_tag`; nothing uses the generic `Exit` any more.
- Former prototype names such as `constructor` and `__proto__` are ordinary profile names.
- A repeated boolean flag, such as `-f -f`, is accepted.
- Text output has no colour, except that a terminal shows `error:` in red and dims the hint of a failure. `NO_COLOR` and `TERM=dumb` turn that off.
- `HOME` must be set; 0.8 fell back to the password database.
- Atlas no longer needs Bun, and no Bun flags are needed to keep `.env` files out: the binary reads none.
- `atlas run` checks for signals every 10 ms while the command runs instead of reacting at once.
- With a profile that sets `PATH`, `atlas run` finds the command on that `PATH` and the command sees the full path as `$0`.
- Environment variables that are not UTF-8 do not reach `atlas run`'s command. Where `/bin/sh` is `dash`, as on Debian and Ubuntu, neither do variables whose names contain characters such as `.`, `-` or `/`.

## Development

See [AGENTS.md](https://github.com/r5n-labs/clis/blob/develop/atlas/AGENTS.md) for the toolchain, tests and layout, and [docs/release.md](https://github.com/r5n-labs/clis/blob/develop/atlas/docs/release.md) for how a release builds and publishes the binaries.

## Licence

[Apache 2.0](https://github.com/r5n-labs/clis/blob/develop/LICENSE).
