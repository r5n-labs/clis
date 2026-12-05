# Configuration reference

[Atlas](../README.md) / Configuration reference

## Config model

Atlas reads two optional config layers:

- `~/.atlas/config.json` for global defaults and shared profiles
- the nearest `.atlas/config.json` from the current directory upward for project profiles

The upward search does not stop at the repository root: a config in any ancestor directory, such as `/tmp` or a shared volume, is found too. The home directory's own `.atlas/config.json` is always the global layer, even when `HOME` and the current directory reach it through different symbolic links.

Project defaults override global scalar defaults, project profiles override global profiles with the same name, and default profile lists are appended in global-then-project order. `atlas profiles list` reports which configs were found, the default profiles, the resolved export file and, for every profile, the config it came from and any global profile it overrides.

Profiles can contain:

- `extends` — parent profiles applied first
- `envFiles` — dotenv files relative to the config root
- `vars` — literal non-secret values
- `secrets` — runtime references to process env vars or local files

Each secret reference must define exactly one of `env` or `file`. The `trim` option applies only to file references; file contents are trimmed by default.

```json
{
  "profiles": {
    "env:prod": {
      "secrets": {
        "DATABASE_URL": { "env": "PROD_DATABASE_URL" },
        "PRIVATE_KEY": { "file": ".secrets/private-key.pem", "trim": false }
      }
    }
  }
}
```

Env files and secret files must be UTF-8 text; a leading byte order mark is kept. A file that is not valid UTF-8 fails with an error naming the file rather than passing on replacement characters. A resolved value that contains a NUL byte fails with an error naming the key and its source, never the value, because no process environment can hold it.

## Dotenv parsing

Atlas reads `envFiles` with its own parser rather than Bun's `--env-file` loader. Both accept `export ` prefixes, `#` comment lines, unquoted values, and `"`, `'`, or `` ` `` quoted values that continue across lines until their closing quote, so a single-quoted PEM block stays intact in either reader. The Atlas parser then diverges from Bun deliberately:

- **No variable expansion.** Bun expands `$VAR`, `${VAR}`, and `${VAR:-default}` in every value — including single-quoted and backtick values — from the file and the parent process env. Atlas passes values through literally, so `PASSWORD='p$ssw0rd'` keeps its `$`. Both readers decode `\$` to a literal `$`.
- **A wider double-quoted escape set.** Atlas decodes `\n`, `\r`, `\t`, `\"`, `\\`, and `\$` inside double quotes; Bun decodes only `\n`, `\r`, and `\$` and leaves the rest as literal backslash sequences. Single-quoted and backtick values keep every backslash literal in both readers.
- **Stricter inline comments.** A `#` only starts a comment when it follows whitespace or a closing quote, so `TOKEN=abc#fragment` keeps its fragment and `TOKEN=#abc` is the literal `#abc`. Bun cuts those values at the `#`. Whitespace after `=` counts, so `API_KEY= # fill me in` is an empty value, as it is in Bun.

A closing quote — single-line or multiline — may only be followed by whitespace or a comment, matching Bun 1.4.2. `A='first` / `second' trailing` is therefore not a multiline value in either reader: Bun keeps `A` as the literal `'first` and skips the second line, while Atlas keeps the same `A` and then rejects `second' trailing` as a line that is not `KEY=VALUE`.

A line that is neither blank, a comment, nor `KEY=VALUE` is an error rather than a skipped line. The message names the env file and the line number but never the line's contents.

## Trust model

Atlas applies the project config it discovers without confirmation, and secret `file` references can read arbitrary paths, so review a repository's `.atlas/config.json` before running `atlas` inside it.

Because the search walks up through every ancestor directory, another local user could plant a config above your project, for example in `/tmp`. Before using a discovered project config, Atlas checks the config file and its `.atlas` directory, and refuses them with exit code 1 and an `AtlasUntrustedConfig` error when either:

- is owned by a user other than you or root, or the `.atlas` directory is a symbolic link owned by such a user; or
- is writable by every user.

Group-writable configs are accepted. When Atlas runs as root under `sudo`, configs owned by the invoking user (`SUDO_UID`) are accepted too. The check is skipped on platforms without user IDs, such as Windows. The global `~/.atlas/config.json` is not checked.

To use a config that fails the check, for example in a container whose workspace belongs to another user ID, set `ATLAS_TRUSTED_DIRS` to the project roots you trust, separated by `:` (`;` on Windows), or to `*` to trust every directory:

```sh
ATLAS_TRUSTED_DIRS=/workspace atlas run -- make test
```

Atlas composes the environment itself, so the installed `atlas` binary starts Bun with `--env-file=/dev/null --no-env-file`: the caller's `.env`, `.env.local` and `.env.<NODE_ENV>` files never reach Atlas or `{ "env": ... }` secrets, and Atlas does not pass them to `run` children. This holds only when the binary is executed directly. `bun path/to/atlas` and `bun --bun packages/atlas/src/cli.ts` ignore the binary's first line, so pass `--env-file=/dev/null --no-env-file` yourself in that case. A child that is itself Bun loads the files of its working directory by its own rules. The binary also passes `--config=/dev/null`, so a `bunfig.toml` in the current directory, including its `preload` scripts, is ignored; running from source does not have that protection.

`atlas export` refuses values that cannot round-trip through both Atlas and Bun's dotenv grammar (for example values mixing quotes with `#`, or ending in unbalanced backslash or `\$` sequences) instead of writing a file that would parse back differently. A value holding both a newline and a double quote — `line one` then `say "hello"` — is one such case: the newline forces the double-quoted form, where the embedded `"` would end the value early, so the export fails with `Unrepresentable dotenv value for key <KEY>` (tag `DotenvUnrepresentableValue`, exit code 1). Pass such values with `atlas run` instead.

## Commands

```bash
atlas init [--global] [--force]
atlas profiles list [--cwd <dir>]
atlas profiles show <profile> [--cwd <dir>]
atlas run [--profile app:web,env:dev] [--cwd <dir>] [--] <command...>
atlas export [--profile app:web,env:dev] [--cwd <dir>] [--out .env] [--force]
atlas export [--profile app:web,env:dev] [--cwd <dir>] --stdout
```

Options are parsed strictly. An unknown or repeated option, a blank `--cwd`, `--out` or `--profile`, or a `--cwd` that is not an existing directory is a usage error with exit code 2. `--cwd` and `--out` expand a leading `~`.

### `run`

Put Atlas options before the command. Atlas stops reading options at the first word of the command and passes it and everything after it to the child unchanged, including `--`, so `atlas run aws s3 ls --profile prod` gives `--profile prod` to `aws` rather than switching the Atlas profile, and `atlas run psql -h db` runs `psql` rather than printing Atlas help. A leading `--`, as in `atlas run -p dev -- bun dev`, still works and is needed only when the command itself starts with `-`.

`run` returns the child's exit code, or 128 plus the signal number when a signal ended the child. It exits with 127 when the command is not found and 126 when it is not executable. Atlas forwards `SIGTERM`, `SIGHUP`, `SIGUSR1` and `SIGUSR2` to the child. When Atlas is attached to a terminal, it does not forward `SIGINT` or `SIGQUIT`, because the terminal already delivers Ctrl-C and Ctrl-\ to the child; without a terminal it forwards them too.

`run` does not accept `--json`, because the child inherits stdout.

### `export`

`--stdout` prints the dotenv body instead of writing a file, so it cannot be combined with `--out` or `--json`. Diagnostics always go to stderr, and the body is written only after every value has resolved, so a failed `--stdout` export writes nothing to stdout; check the exit status, because a shell redirection such as `> .env` truncates the target before Atlas starts.

### JSON output

`--json` (alias `-j`) is a global flag accepted before or after the command. In JSON mode stdout carries exactly one document and every log line goes to stderr.

| Command | Result |
| --- | --- |
| `init` | `{ "path" }` |
| `export` | `{ "path", "profiles", "keys" }`: the written file, the applied profiles in order and the exported key names, never values |
| `profiles list` | `{ "globalPath", "projectPath", "defaults": { "profiles", "exportFile" }, "profiles": [{ "name", "description", "layer", "path", "shadows" }] }` |
| `profiles show` | `{ "name", "layer", "path", "shadows", "profile" }` |

`layer` is `global` or `project`, `path` is the config file that defined the profile, and `shadows` is the global config whose profile of the same name it overrides, or `null`. Paths that were not found are `null`.

A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout and the same message to stderr. `atlas --help --json` and `atlas <command> --help --json` describe the commands, options and exit codes.
