# Atlas reference

Every command, the configuration, the trust model, and what scripts can rely on. The [README](../../pkg/atlas/README.md) has the installation and a quick start.

- [Commands](#commands): [`init`](#init), [`profiles`](#profiles), [`export`](#export), [`check`](#check), [`run`](#run)
- [Configuration](#configuration): [profiles](#what-a-profile-holds), [order](#order), [dotenv files](#dotenv-files), [trust model](#trust-model)
- [Scripts and agents](#scripts-and-agents): [error tags](#error-tags), [exit codes](#exit-codes), [suggestions](#suggestions)
- [Shell completions](#completions)
- [The npm package](#the-npm-package)

## Commands

| Task | Command |
| --- | --- |
| Create a project or global config | `atlas init [--global]` |
| List profiles, configs and defaults | `atlas profiles [--cwd <dir>]` |
| Show one profile and its source | `atlas profiles <profile> [--cwd <dir>]` |
| Run a command with the profiles applied | `atlas run [-p a,b] [--cwd <dir>] [--] <command...>` |
| Export a dotenv file | `atlas export [-p a,b] [--cwd <dir>] [-o <path>] [-f]` |
| Print the dotenv body | `atlas export -p env:dev --out -` |
| Check that the profiles resolve, without writing or running anything | `atlas check [-p a,b] [--cwd <dir>]` |
| Describe the CLI as JSON | `atlas --help --json`, `atlas <command> --help --json` |
| Print a shell completion script | `atlas completions <bash, zsh or fish>` |
| Print the version | `atlas -V`, `atlas --version [--json]` |

| Option | Commands | Meaning |
| --- | --- | --- |
| `-p`, `--profile <names>` | `check`, `export`, `run` | Profiles to apply after the default ones, separated by commas |
| `--cwd <dir>` | `profiles`, `check`, `export`, `run` | The directory to work in instead of the current one |
| `-o`, `--out <path>` | `export` | The file to write, or `-` for stdout |
| `-f`, `--force` | `export` | Overwrite an existing file |
| `-g`, `--global` | `init` | Write `~/.atlas/config.json` |
| `-j`, `--json` | all but `run` | Write one JSON document to stdout |
| `-h`, `--help` | all | Print help |

Options are parsed strictly. An unknown option, a value option given twice, an extra operand, a blank `--cwd`, `--out` or `--profile`, or a `--cwd` that is not a directory is a usage error with exit code 2. `--cwd` and `--out` expand a leading `~`. `--cwd` is resolved through symbolic links, as `cd` does, so a link to a directory uses the configs of its target.

Usage errors never repeat an operand or value that was given, and name an option only when Atlas defines it (or, before the command of `atlas run`, when it is spelled like an option, such as `--watch`), so a mistyped secret on the command line does not reach a log.

`atlas profiles list` and `atlas profiles show` were merged into `atlas profiles`. Both fail with exit code 2, `_tag` `RetiredCommand` and a hint that names the replacement. Option values do not count, so `atlas profiles --cwd list` uses a directory called `list`.

### `init`

Writes this config with mode `0600` to `.atlas/config.json` in the current directory, or to `~/.atlas/config.json` with `--global`. The first key names the [editor schema](../../pkg/atlas/schema.json):

```json
{
  "$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/pkg/atlas/schema.json",
  "defaults": {
    "profiles": [],
    "exportFile": ".env"
  },
  "profiles": {}
}
```

It never replaces an existing config, nor a link at its path; there is no `--force`. Below a directory, other than the home directory, that already holds `.atlas/config.json`, it still writes its config and then warns on stderr that the profiles of that directory are now hidden from here down.

### `profiles`

Lists every profile sorted by name with the config it came from, the configs found, the default profiles and the export file. With a profile name it shows that profile as its config writes it. An unknown name fails with `AtlasUnknownProfile`. Text output escapes control characters in names, descriptions, paths and the shown profile with `\uXXXX`; JSON keeps them as they are.

### `export`

Writes the resolved environment as a dotenv file with sorted keys. The default path is `defaults.exportFile` relative to the project root, or to the working directory when there is no project config; without that setting it is `.env`. A relative `--out` resolves against the working directory.

The file is written to a temporary sibling created with mode `0600`, synced, and then linked into place, so an existing file is never touched and of two concurrent exports exactly one succeeds. `--force` renames over the target instead, replacing a link rather than its target. When the temporary file cannot be removed, a warning names it.

`--out -` (also `--out=-` and `-o -`) prints only the body to stdout, accepts and ignores `--force`, and is a usage error with `--json`. To write a file named `-`, pass `--out ./-`.

Without a profile to apply the export fails with `AtlasNothingToExport` and writes nothing. A value that would not read back the same, such as one that holds both a newline and a double quote, fails with `DotenvUnrepresentableValue`, naming only its key.

### `check`

Resolves the default profiles and those given with `-p` as `export` does, but goes on after a problem and reports each of them once: an unknown profile, an inheritance cycle, a missing, unreadable or invalid env file, a missing or unreadable secret and a NUL value. Problems of the config itself, such as invalid JSON or an untrusted project config, still fail with their error tags as in every command. It never prints a value, writes a file or starts a program.

Without problems the text is one line with the number of variables and the profiles applied; otherwise it has one entry per problem with its message and hint, in the order they were met. The JSON document is `{ "ok", "profiles", "keys", "problems": [{ "_tag", "message", "hint" }] }`, with the keys sorted and never their values. Exit code 0 means no problems and 1 means some were found; the document is still written to stdout. A missing optional secret is left out without a problem.

### `run`

Put the options of Atlas before the command. Atlas stops reading options at the command's first word and passes it and every word after it to the command unchanged, `--`, `-h` and `--json` included, so `atlas run aws s3 ls --profile prod` gives `--profile prod` to `aws`. A leading `--`, as in `atlas run -p env:dev -- printenv`, is optional and needed only when the command itself starts with `-`. `--json` before the command is a usage error, because the command owns stdout.

The command gets the environment of Atlas with the resolved profile values on top and runs in `--cwd` when one is given. Without a profile to apply it gets that environment as it is.

A command name without `/` is found on the `PATH` of Atlas. When a profile sets `PATH`, Atlas looks it up on that `PATH` instead, resolves relative entries against the command's directory, and the command sees the full path as its `$0`.

Variables whose name or value is not UTF-8 cannot be passed on by the standard library of Blood; Atlas warns with their number when there are any.

`run` exits with the command's exit code, or 128 plus the number of the signal that ended it, 127 (`AtlasCommandNotFound`) when the command was not found and 126 (`AtlasCommandNotExecutable`) when it is not executable. Other start failures exit 1 with `AtlasSpawnFailed`. An error names the program, never one of its arguments.

#### Signals

Atlas forwards `SIGTERM`, `SIGHUP`, `SIGUSR1` and `SIGUSR2` to the command and waits for it. It looks for signals to forward every 10 ms. How it treats `SIGINT` and `SIGQUIT` depends on whether it has a terminal: one on stdin, stdout or stderr, or a controlling terminal behind redirected streams, as in `atlas run -- job </dev/null >job.log 2>&1` typed at a shell.

- **With a terminal** the command stays in the process group of Atlas, so job control, Ctrl-C and Ctrl-\ reach it from the terminal. Atlas forwards neither `SIGINT` nor `SIGQUIT` and is not ended by them, so a Ctrl-C reaches the command once. Send the other four to the PID of Atlas (`kill -TERM <pid>`) to deliver them once; sent to the whole group they reach the command directly and again through Atlas.
- **Without a terminal**, as under CI runners, supervisors, cron and containers, the command starts in its own session and process group, and Atlas forwards `SIGINT` and `SIGQUIT` too. Each signal reaches the command exactly once whether it was sent to the PID of Atlas or to its group, as by `docker stop`, `timeout` or `kill -TERM -<pgid>`, and a reload signal such as `kill -HUP <pid>` reaches only the command. When a signal that Atlas forwarded ends the command, Atlas sends that signal to whatever remains of the command's process group, so a command that does not pass signals on, such as `sh -c 'build; test'`, leaves nothing running. The command has no controlling terminal, so it cannot open `/dev/tty`.

A signal that Atlas cannot catch, such as `SIGKILL`, ends Atlas alone and leaves the command running; send `SIGTERM` first.

### `completions`

`atlas completions <bash, zsh or fish>` prints a static completion script on stdout; the script calls no program. With `--json` it prints `{ "shell", "script" }`. An unknown shell is a usage error with exit code 2.

## Configuration

Atlas reads two configs: the global `~/.atlas/config.json` and the nearest `.atlas/config.json` from the working directory upward, the project's. The home directory's own config is always the global one, also through symbolic links. Atlas finds the home directory through `HOME`, which must be set.

```json
{
  "$schema": "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/pkg/atlas/schema.json",
  "defaults": { "profiles": ["team"], "exportFile": ".env.generated" },
  "profiles": {
    "team": {
      "description": "Shared by everybody",
      "envFiles": ["team.env"],
      "vars": { "ORG": "acme" }
    },
    "env:dev": {
      "extends": ["team"],
      "vars": { "NODE_ENV": "development" },
      "secrets": {
        "API_TOKEN": { "env": "DEV_API_TOKEN" },
        "DB_PASSWORD": { "file": "~/.config/acme/db-password", "optional": true }
      }
    }
  }
}
```

Where both configs say something:

| Setting | Result |
| --- | --- |
| `defaults.profiles` | Both lists, the global one first |
| `defaults.exportFile` | The project's |
| A profile of the same name | The project's; `atlas profiles <profile>` shows which config it overrides |

### What a profile holds

| Key | Holds |
| --- | --- |
| `description` | Text that `atlas profiles` shows |
| `extends` | Parent profiles, applied first; a cycle fails with `AtlasProfileCycle` |
| `envFiles` | Dotenv files; each must exist |
| `vars` | Literal values that are no secret |
| `secrets` | For each variable either `{ "env": "NAME" }`, a variable of the environment that Atlas runs in, or `{ "file": "path" }`, a file whose text is the value |

- Relative paths resolve against the directory that holds `.atlas`, which for the global config is the home directory. A leading `~` is expanded.
- A missing secret fails with `AtlasMissingSecret`, unless it has `"optional": true`; then its variable is left out.
- The text of a secret file is trimmed at both ends, of Unicode spaces such as U+00A0 and of a byte order mark too, unless the secret has `"trim": false`. `trim` applies to files only.
- Env files and secret files must be valid UTF-8. A value that holds a NUL byte fails, naming the key and its source but never the value.

The schema is closed: an unknown key, a wrong type or a bad variable name fails with `AtlasInvalidConfig` and the path of the field, never its value. For an unknown key the hint also names the running version and the update, because a newer Atlas may have written the config. Variable names match `[A-Za-z_][A-Za-z0-9_]*`. A `$schema` string at the top is accepted and not used; [schema.json](../../pkg/atlas/schema.json) describes the configuration for editors, and `atlas init` writes its address as the first key.

### Order

The default profiles apply first, then each requested profile from left to right. Each profile applies at most once, after the profiles that it extends. Within a profile the env files apply in order, then `vars`, then `secrets`. A later value replaces an earlier one of the same name.

### Dotenv files

Atlas accepts `export ` prefixes, `#` comment lines, unquoted values, and values quoted with `"`, `'` or `` ` ``, which may span lines. It never expands `$VAR`.

- Double quotes decode `\n`, `\r`, `\t`, `\"`, `\\` and `\$`. Everywhere else a backslash stays as it is, except that `\$` is read as `$`.
- A `#` starts a comment only after white space or a closing quote.
- A line that is not blank, a comment or `KEY=VALUE` fails with its line number but never its contents.

Atlas reads no `.env` file by itself: only `envFiles` name files to read, and the binary starts with exactly the environment that its caller gives it.

### Trust model

Atlas applies the project config that it discovers without asking, and a secret `file` may point anywhere, so review a repository's `.atlas/config.json` before you run Atlas inside it.

Because discovery walks up through every ancestor, Atlas refuses a project config with `AtlasUntrustedConfig`

- when the `.atlas` directory, the link at it, or the config is owned by a user other than you or root;
- when the directory or the config is writable by every user;
- when it cannot read the owner or the mode of one of them;
- when it cannot inspect `.atlas` or the config while looking for it, such as an `.atlas` directory it cannot search or a `config.json` that is a loop of symbolic links.

A dangling `config.json` link counts as no config. An ancestor directory that cannot be searched is skipped when its own `.atlas` is not visible, as when a parent above the project belongs to another user.

Group-writable files are accepted, and under `sudo` the invoking user (`SUDO_UID`) is trusted too. The global config is not checked, but if it cannot be inspected, such as an unsearchable `~/.atlas` or a `config.json` link loop, Atlas fails with `AtlasReadFailed` instead of ignoring it.

To trust a project root anyway, as in a container whose workspace belongs to another user, set `ATLAS_TRUSTED_DIRS` to roots separated by `:`, or to `*` for all:

```sh
ATLAS_TRUSTED_DIRS=/workspace atlas export
```

## Scripts and agents

`--json` (or `-j`) is global. A command then writes exactly one JSON document to stdout and everything else to stderr.

| Command | Document |
| --- | --- |
| `init` | `{ "path" }` |
| `profiles` | `{ "globalPath", "projectPath", "defaults": { "profiles", "exportFile" }, "profiles": [{ "name", "description", "layer", "path", "shadows" }] }` |
| `profiles <profile>` | `{ "name", "layer", "path", "shadows", "profile" }` |
| `export` | `{ "path", "profiles", "keys" }`, the key names sorted and never their values |
| `check` | `{ "ok", "profiles", "keys", "problems": [{ "_tag", "message", "hint" }] }`, the key names sorted and never their values |
| `--version` | `{ "name", "version" }` |
| `--help` | `{ "name", "version", "description", "exitCodes", "options", "commands", "suggestions", "retired" }`; a command's help gives `{ "name", "description", "json", "usage", "options", "positionals" }` |

`layer` is `global` or `project`, and `shadows` is the global config that a project profile overrides, or `null`. `run` writes no JSON: the command owns stdout, and `atlas run --help --json` reports `json` as `false`.

A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout in JSON mode, and `error:`, `hint:` and `caused by:` lines to stderr in every mode. A terminal shows `error:` in red and the hint dimmed; `NO_COLOR` and `TERM=dumb` turn that off. In text mode the message, hint and causes have colour sequences removed and other control characters written as `\uXXXX` escapes; the JSON document drops terminal control sequences, and escapes the remaining control characters.

### Error tags

| `_tag` | Exit | Failure |
| --- | --- | --- |
| `UsageError` | 2 | Unknown, repeated or blank option, extra operand, missing `--cwd` directory |
| `RetiredCommand` | 2 | `atlas profiles list` or `atlas profiles show` |
| `AtlasUnknownProfile` | 1 | A requested, default or extended profile is not defined |
| `AtlasProfileCycle` | 1 | Profiles extend each other in a cycle |
| `AtlasInvalidConfig` | 1 | A config is not valid JSON or breaks the schema |
| `AtlasReadFailed` | 1 | A config, env file or secret file exists but could not be read, or a global config could not be inspected |
| `AtlasUntrustedConfig` | 1 | A discovered project config fails the trust check or could not be inspected |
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
| `AtlasNoHome` | 1 | `HOME` is not set or empty |
| `AtlasNoWorkingDirectory` | 1 | The working directory cannot be read |
| `AtlasCommandNotFound` | 127 | `run` did not find the command |
| `AtlasCommandNotExecutable` | 126 | `run` found the command but cannot execute it |
| `AtlasSpawnFailed` | 1 | `run` could not start the command, or lost track of it |
| `AtlasSignalFailed` | 1 | `run` could not watch signals, or could not signal what the command left behind |

### Exit codes

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure, or `atlas check` found problems |
| 2 | Usage error or retired command |
| 126, 127 | `atlas run` could not execute the command, or did not find it |
| other | `atlas run` returns the command's exit code, or 128 plus the signal that ended it |

### Suggestions

`atlas`, `atlas -h` and `atlas --help` list up to three commands under `Suggested:`, and `atlas --help --json` lists them in `suggestions`. To choose them Atlas loads the configs after the same trust check and looks whether the export file exists; it never reads env or secret files. The first state that matches decides:

| State | Suggested |
| --- | --- |
| A config cannot be used | `atlas profiles`, which says why |
| No config | `atlas init` and `atlas init --global`; in the home directory only the second |
| No profiles, or a default profile that no config defines | `atlas profiles` |
| Default profiles | `atlas run <command>`, the same with one more profile, and `atlas export` when a config sets `exportFile` and that file does not exist |
| Profiles, but no defaults | `atlas run` with the first profile, and `atlas profiles` |

With only a global config, outside the home directory, `atlas init` is added last.

## The npm package

`@r5n/atlas` holds a small `sh` launcher and installs one of `@r5n/atlas-darwin-arm64`, `@r5n/atlas-linux-x64` or `@r5n/atlas-linux-arm64` as an optional dependency. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported. The launcher replaces itself with the program, so no Node process stays between you and Atlas, and the PID that you started is the PID of Atlas.

- The launcher passes the environment on unchanged, apart from what `/bin/sh` itself does for any program that it starts: it maintains `PWD`, `SHLVL` and `_`, and some shells, such as the `dash` of Debian and Ubuntu, drop every variable whose name is not a shell identifier (`spring.datasource.url`, `INPUT_MY-INPUT`).
- When Atlas reports that its platform package is not installed, reinstall it without `--no-optional` or `--omit=optional`.
- npm refuses to install the package on Windows. On Intel Macs, in a Windows shell such as Git Bash, and where the platform package is missing, `atlas` exits 1 and names the supported platforms.
- Yarn Plug'n'Play is not supported.

[Releasing atlas](release.md) describes how the packages are built and published.
