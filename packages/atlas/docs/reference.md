# Configuration reference

[Atlas](../README.md) / Configuration reference

## Config model

Atlas reads two optional config layers:

- `~/.atlas/config.json` for global defaults and shared profiles
- the nearest `.atlas/config.json` from the current directory upward for project profiles

The upward search does not stop at the repository root: a config in any ancestor directory, such as `/tmp` or a shared volume, is found too. The home directory's own `.atlas/config.json` is always the global layer, even when `HOME` and the current directory reach it through different symbolic links.

Project defaults override global scalar defaults, project profiles override global profiles with the same name, and default profile lists are appended in global-then-project order. `atlas profiles` reports which configs were found, the default profiles, the resolved export file and, for every profile, the config it came from and any global profile it overrides.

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
atlas init [--global]
atlas profiles [profile] [--cwd <dir>]
atlas run [--profile app:web,env:dev] [--cwd <dir>] [--] <command...>
atlas export [--profile app:web,env:dev] [--cwd <dir>] [--out <path>|-] [--force]
```

Options are parsed strictly. An unknown or repeated option, a blank `--cwd`, `--out` or `--profile`, or a `--cwd` that is not an existing directory is a usage error with exit code 2. `--cwd` and `--out` expand a leading `~`. A lone `-` after an option that takes a value is that value, so `--profile -` names a profile called `-` and `--cwd -` a directory called `-`.

`atlas profiles list` and `atlas profiles show` were merged into `atlas profiles`; both old forms fail with exit code 2, `_tag` `RetiredCommand` and a hint naming the replacement. A profile named `list` or `show` is listed by `atlas profiles` but cannot be shown with `atlas profiles <profile>`, because the retired path wins.

### `init`

`atlas init` writes an empty config, `{ "defaults": { "profiles": [], "exportFile": ".env" }, "profiles": {} }`, with mode `0600` to `.atlas/config.json` in the current directory, or to `~/.atlas/config.json` with `--global`. It never replaces an existing config: delete the file it names and run `atlas init` again to start over.

The nearest project config hides every project config above it, so `atlas init` below a directory, other than the home directory, that already holds `.atlas/config.json` still writes its config and exits 0, then warns on stderr: `Profiles in <ancestor config> are now hidden from <directory> down`. The warning names the ancestor even when it is untrusted or malformed, because `init` never reads it. `--global` and an `init` in the home directory write the global config, which hides nothing, and print no warning.

### `profiles`

`atlas profiles` lists every profile, the configs that were found, the default profiles and the export file. `atlas profiles <profile>` shows one profile as it is configured and the config it comes from. An unknown name fails with exit code 1 and `_tag` `AtlasUnknownProfile`.

### `run`

Put Atlas options before the command. Atlas stops reading options at the first word of the command and passes it and everything after it to the child unchanged, including `--`, so `atlas run aws s3 ls --profile prod` gives `--profile prod` to `aws` rather than switching the Atlas profile, and `atlas run psql -h db` runs `psql` rather than printing Atlas help. A leading `--`, as in `atlas run -p dev -- bun dev`, still works and is needed only when the command itself starts with `-`.

`run` returns the child's exit code, or 128 plus the signal number when a signal ended the child. It exits with 127 when the command is not found and 126 when it is not executable.

Atlas forwards `SIGTERM`, `SIGHUP`, `SIGUSR1` and `SIGUSR2` to the child, and waits for it to exit. How it treats `SIGINT`, `SIGQUIT` and a signal sent to its whole process group depends on whether it has a terminal: a terminal on stdin, stdout or stderr, or a controlling terminal behind redirected stdio, as in `atlas run -- job </dev/null >job.log 2>&1` typed at a shell.

- **With a terminal**, the child stays in Atlas's process group, so job control, Ctrl-C and Ctrl-\ reach it from the terminal, and Atlas leaves `SIGINT` and `SIGQUIT` to the group: it does not forward them, and ignores one sent to its PID alone, even when no terminal will send it, as for a background job with redirected stdio such as `atlas run -- job >job.log 2>&1 &`. A forwarded signal sent to the whole group, by `kill -TERM -<pgid>`, a shell's `kill %1` or `timeout` started from the shell, reaches the child directly and again from Atlas. Signal Atlas's PID instead, as in `kill -TERM <atlas pid>`, to deliver `SIGTERM`, `SIGHUP`, `SIGUSR1` or `SIGUSR2` once, and send `SIGINT` or `SIGQUIT` to the group, as in `kill -INT -<pgid>` or `kill -INT %1`, to deliver it once.
- **Without a terminal**, as under CI runners, supervisors, cron and containers, the child starts in its own process group and session, and Atlas forwards `SIGINT` and `SIGQUIT` too. Atlas sends each signal to the child's PID, so a signal reaches the child exactly once whether it is sent to Atlas's PID or to its group, as by `docker stop`, a Kubernetes pod shutdown, `timeout` or `kill -TERM -<pgid>`. A wrapper that passes signals on, such as `npm run`, gives its own subprocess the signal once, and a reload signal such as systemd's `kill -HUP $MAINPID` or `kill -USR1 <pid>` reaches only the child, so subprocesses that do not handle it keep running. When a signal that Atlas forwarded ends the child, Atlas sends that signal to whatever remains of the child's process group, so a child that does not pass signals on, as with `sh -c 'build; test'`, leaves none of its subprocesses running. A wrapper that dies from the signal before its own subprocess has exited can make that subprocess receive it twice. The child has no controlling terminal, so it cannot open `/dev/tty`. A signal that Atlas does not forward, such as a `SIGKILL` sent to the group, ends Atlas and no longer reaches the child, which keeps running; send `SIGTERM` first and wait for Atlas to exit.

`run` does not accept `--json`, because the child inherits stdout.

### `export`

`--out -` (also `--out=-` and `-o -`) prints the dotenv body instead of writing a file and writes nothing else on success; `--force` is accepted and ignored there, and `--json` is a usage error. Diagnostics always go to stderr, and the body is written only after every value has resolved, so a failed `--out -` export writes nothing to stdout; check the exit status, because a shell redirection such as `> .env` truncates the target before Atlas starts. To write a file named `-`, pass `--out ./-`.

An export needs at least one profile, from `defaults.profiles` or `--profile`. Without one it fails with exit code 1 and `_tag` `AtlasNothingToExport` and writes nothing: the hint says to run `atlas init` when no config exists, and otherwise to pass `--profile` or set `defaults.profiles` in the config it names.

### JSON output

`--json` (alias `-j`) is a global flag accepted before or after the command. In JSON mode stdout carries exactly one document and every log line goes to stderr.

| Command | Result |
| --- | --- |
| `init` | `{ "path" }` |
| `export` | `{ "path", "profiles", "keys" }`: the written file, the applied profiles in order and the exported key names, never values |
| `profiles` | `{ "globalPath", "projectPath", "defaults": { "profiles", "exportFile" }, "profiles": [{ "name", "description", "layer", "path", "shadows" }] }` |
| `profiles <profile>` | `{ "name", "layer", "path", "shadows", "profile" }` |

`layer` is `global` or `project`, `path` is the config file that defined the profile, and `shadows` is the global config whose profile of the same name it overrides, or `null`. Paths that were not found are `null`.

A failure writes `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }` to stdout and the same message to stderr. `atlas --help --json` and `atlas <command> --help --json` describe the commands, options and exit codes; the first also carries `suggestions` and `retired`.

### Error tags

These expected failures carry their own `_tag` for scripts to match, a hint, and the original error in `causes` where there is one. Other failures, such as a missing env file or secret, keep the generic `_tag` `Exit`.

| `_tag` | Exit code | Failure |
| --- | --- | --- |
| `AtlasUnknownProfile` | 1 | A requested or default profile is not defined |
| `AtlasProfileCycle` | 1 | Profiles extend each other in a cycle |
| `AtlasInvalidConfig` | 1 | A config is not valid JSON or does not match the schema |
| `AtlasUntrustedConfig` | 1 | A discovered project config fails the trust check |
| `AtlasNothingToExport` | 1 | `atlas export` has no profile to apply |
| `AtlasOutputNotFile` | 1 | The output path exists and is not a regular file |
| `AtlasOutputExists` | 1 | `export` without `--force` found its output file, or `init` found a config |
| `AtlasWriteFailed` | 1 | Writing the named file failed; the filesystem error is the cause |
| `AtlasNulValue` | 1 | A resolved value contains a NUL byte |
| `AtlasInvalidEncoding` | 1 | An env or secret file is not valid UTF-8 |
| `DotenvUnrepresentableValue` | 1 | A value cannot round-trip through a dotenv file |
| `RetiredCommand` | 2 | `atlas profiles list` or `atlas profiles show` |

## Suggestions

`atlas`, `atlas --help` and `atlas help` list up to three suggested commands for the current directory under `Suggested:`, and `atlas --help --json` lists them in `suggestions`. Command help and `--version` show none. To choose them, Atlas loads the configs as every command does, after the same trust check, and checks whether the export file exists; it never reads env or secret files, runs nothing and uses no network, and a reason names profiles and config paths, never a value. The first matching state decides:

| State | Suggested |
| --- | --- |
| A config is untrusted, unreadable or invalid | `atlas profiles`, which reports why |
| No config | `atlas init`, then `atlas init --global`; only `atlas init --global` in the home directory |
| A config without profiles | `atlas profiles`, naming the config to edit |
| A default profile that no config defines | `atlas profiles`, naming the profile |
| Default profiles | `atlas run <command>`, then `atlas run -p <first other profile> <command>`, then `atlas export` when `defaults.exportFile` is set and the file does not exist yet |
| Profiles without defaults | `atlas run -p <first profile> <command>`, then `atlas profiles` |

With profiles but only the global config, and outside the home directory, `atlas init` is added last, because a project config there would add project profiles. Inside a configured project it is never suggested, because a nested config would hide the project's profiles.
