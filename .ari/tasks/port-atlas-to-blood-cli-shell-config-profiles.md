---
title: "Port atlas to Blood: CLI shell, config, profiles, init and export"
pack: "autonomous"
scope:
  - atlas/**
  - AGENTS.md
  - .ari/designs/port-atlas-to-blood-cli-shell-config-profiles.md
lock:
  - packages/atlas/**
  - packages/core/**
depends: []
criteria:
  - id: "AC-1"
    text: "A Blood project lives at the repository root in `atlas/`: `atlas/package.blood` declares `name: \"atlas\"`, `version: \"0.9.0\"`, `entry: \"atlas.main\"`, the pinned `toolchain: \"0.0.19\"` and `ffi: Ffi {}` (std's own extern services only, no C symbols of its own); every source file uses namespace `atlas` and stays under 1000 lines; `blood check` and `blood lint` pass with no findings; `atlas/scripts/test.sh` builds `atlas/.build/atlas` with `blood build` and runs `blood test` with `ATLAS_BIN` naming that binary, passing its own arguments on (such as `-k dotenv:`), so command tests spawn the real executable; `atlas/.gitignore` ignores `.blood/` and `.build/`; `packages/atlas` and `packages/core` stay byte for byte, and `bun check`, `bun biome check` and `bun run lint:size` still pass"
    checks: [blood, all]
  - id: "AC-2"
    text: "The command line is derived with `@derive(cli.Command)` from std.cli: commands `init`, `profiles` and `export` in this task (`run` follows in its own task); global `-j`/`--json` before or after the command; `-V`/`--version` prints `atlas 0.9.0`; `atlas` with no arguments, `-h` and `--help` print the root help with the commands and exit 0; an unknown command or option, a value option given twice, a missing value, a blank `--cwd` or `--out`, or a `--profile` with no name after splitting on commas exits 2 with `_tag` `UsageError` before any file is written; `atlas profiles list` and `atlas profiles show <x>` exit 2 with `_tag` `RetiredCommand` and a hint naming `atlas profiles` or `atlas profiles <profile>`; every expected failure carries a specific `_tag`, a message, a hint and an exit code; in text mode a failure prints `error: <message>` and `hint: <hint>` on stderr and nothing on stdout; in JSON mode (a `--json` or `-j` before any `--`) stdout carries exactly one document, `{ \"error\": { \"_tag\", \"message\", \"hint\", \"exitCode\", \"causes\" } }` for a failure, and every log line goes to stderr; `--help --json` writes one document with `name`, `version`, `description`, `commands` (each with `name`, `description`, `json`, `usage`, `options` of `flag`, `short`, `value`, `description`, and `positionals`), `suggestions` and `retired`; `<command> --help --json` writes that command's object; `--version --json` writes `{ \"name\", \"version\" }`; a message or hint never contains a dotenv value, a secret or an argument's contents"
    checks: [cli]
  - id: "AC-3"
    text: "`atlas/dotenv.blood` ports the dotenv grammar of packages/atlas/src/services/dotenv.ts and every case of its parser tests except the comparisons with Bun's own loader: comment and blank lines, the `export ` prefix, `KEY=VALUE` with keys matching `[A-Za-z_][A-Za-z0-9_]*`, single, double and backtick quotes that may span lines until the closing quote, the one-pass double-quoted escapes `\\n \\r \\t \\\" \\\\ \\$`, `\\$` decoded outside double quotes, a `#` that starts a comment only after whitespace or a closing quote, an unterminated quote kept literal, content after a closing multiline quote refused, CRLF input, and errors that name the line number but never the line; the serialiser sorts keys, chooses the unquoted, single-quoted or double-quoted form as the TypeScript one does, escapes `$` as `\\$`, and refuses a value it cannot write so that it parses back identically with `_tag` `DotenvUnrepresentableValue` naming only the key; a property test over generated keys and values (quotes, `#`, `$`, backslashes, CR, LF, spaces) asserts that serialising either refuses or parses back to the same map"
    checks: [dotenv]
  - id: "AC-4"
    text: "Config discovery and trust match packages/atlas/src/services/config-discovery.ts: the global layer is `$HOME/.atlas/config.json`; the project layer is the nearest `.atlas/config.json` from the working directory upward, skipping the home directory's own config even when HOME and the working directory reach it through different symbolic links; a discovered project config is refused with `_tag` `AtlasUntrustedConfig` (exit 1, a hint naming `ATLAS_TRUSTED_DIRS=<root>`) when the `.atlas` directory (as a link or its target) or the config file belongs to a user other than the effective user, root, or `SUDO_UID` when running as root, or when the directory or file is writable by every user; group-writable is accepted; `ATLAS_TRUSTED_DIRS` lists trusted roots separated by `:`, with `~` expanded, compared by canonical path, and `*` trusts every directory; the global config is not checked; file ownership and the user id come from an `atlas.Sys` service whose live layer reads `lstat` through std, so tests substitute owners without root, while world-writable cases use real temporary directories"
    checks: [config]
  - id: "AC-5"
    text: "Config parsing and merging match packages/atlas/src/services/config.ts: a config is a closed JSON object (`$schema`, `defaults` with `profiles` and `exportFile`, `profiles` whose entries hold `description`, `extends`, `envFiles`, `vars` and `secrets`, and secret refs holding exactly one of `env` or `file` plus `optional`, and `trim` only with `file`); vars, secret keys and `env` sources must be valid environment variable names; list items and `exportFile` must be non-empty strings; a failure exits 1 with `_tag` `AtlasInvalidConfig`, the message `Invalid Atlas config at <path>: <field path> <expectation>` with field paths such as `profiles[\"app\"].vars[\"BAD-KEY\"]` that never echo a value, or `Invalid JSON in Atlas config <path>`; profile names that are JavaScript prototype keys (`constructor`, `__proto__`, `toString`) are ordinary names; project profiles override global ones of the same name and record the global config they shadow, default profile lists are appended global first, and the project `exportFile` wins"
    checks: [config]
  - id: "AC-6"
    text: "Profile resolution matches resolveAtlasEnv: default profiles then `--profile` names, each applied once with its `extends` first; a cycle fails with `_tag` `AtlasProfileCycle`, the message `Profile inheritance cycle: a -> b -> a` and a hint naming the edge to remove; an unknown name fails with `_tag` `AtlasUnknownProfile` and the hint `Run 'atlas profiles'`; `envFiles` and secret files resolve against the root of the config that defines the profile, with `~` expanded; later sources override earlier ones in the order env files, vars, secrets; `env` secrets read the process environment and keep an empty value; `file` secrets are trimmed unless `trim` is false, which keeps whitespace and a leading byte order mark; an optional secret that is missing is skipped; a missing env file (`AtlasEnvFileMissing`), an invalid dotenv file (`AtlasInvalidDotenv`, naming the file and line), a missing required secret (`AtlasMissingSecret`, naming the key and its env var or file), a file that is not UTF-8 (`AtlasInvalidEncoding`) and a value holding a NUL byte (`AtlasNulValue`, naming the key and its source) fail with exit 1 and never print a value; resolution tests run against `std.sys.MemFs` or temporary directories and a substituted environment, never the real home directory"
    checks: [config]
  - id: "AC-7"
    text: "`atlas init` writes `{ \"defaults\": { \"profiles\": [], \"exportFile\": \".env\" }, \"profiles\": {} }` as two-space JSON with a final newline to `.atlas/config.json` in the working directory, or to `$HOME/.atlas/config.json` with `--global`, created with mode 0600 and never widened; it never replaces an existing config or a symlink at that path (`AtlasOutputExists`, exit 1, a hint `Delete <path> and run 'atlas init' again ...` that never mentions `--force`, and the existing file or link target unchanged); `--force` is an unknown option (exit 2); below a directory other than HOME that holds `.atlas/config.json`, it still writes, exits 0 and warns once on stderr `Profiles in <ancestor config> are now hidden from <directory> down`, also in JSON mode, and prints no warning with `--global`, in HOME, without an ancestor or when refused; JSON mode writes `{ \"path\" }`"
    checks: [init]
  - id: "AC-8"
    text: "`atlas profiles [profile] [--cwd <dir>]` reports what packages/atlas/src/services/profile-report.ts reports: the list document `{ \"globalPath\", \"projectPath\", \"defaults\": { \"profiles\", \"exportFile\" }, \"profiles\": [{ \"name\", \"description\", \"layer\", \"path\", \"shadows\" }] }` with names sorted and `null` for what was not found, and the show document `{ \"name\", \"layer\", \"path\", \"shadows\", \"profile\" }` with the profile as configured; the text forms list each profile with its description and layer and then the config paths, default profiles and export file, or show one profile's source line and its JSON; an unknown profile exits 1 with `AtlasUnknownProfile`; a `--cwd` that is not a directory exits 2 before any config is read; `--cwd` reports the configs of that directory rather than the caller's"
    checks: [profiles]
  - id: "AC-9"
    text: "`atlas export` matches packages/atlas/src/commands/export.ts and file-output.ts: the body is the serialised resolved environment; the default output is `defaults.exportFile` relative to the project root (or the working directory without a project); a relative `--out` resolves against the working directory (`--cwd` or the caller's), `~` expanded; the file is written through a temporary sibling created exclusively with mode 0600, synced, then linked into place without `--force` (an existing file or symlink fails `AtlasOutputExists` with the hint `Use --force to overwrite it` and stays unchanged, so of two concurrent exports exactly one succeeds) or renamed over it with `--force` (replacing a symlink rather than its target and leaving the result at 0600); a directory at the output path fails `AtlasOutputNotFile`, other write failures `AtlasWriteFailed` with the cause; the temporary file is always removed, and when its removal fails a warning names it (tested with a wrapping `std.sys.Fs` layer); `--out -` (also `--out=-` and `-o -`) writes only the body to stdout, accepts and ignores `--force`, and with `--json` is a usage error; `--out ./-` writes a file named `-`; with no profile to apply it fails `AtlasNothingToExport` without writing, hinting `atlas init` when no config exists and otherwise `--profile` or `defaults.profiles` in the named config; an unrepresentable value fails `DotenvUnrepresentableValue` and writes nothing; JSON mode writes `{ \"path\", \"profiles\", \"keys\" }` with sorted key names and never values"
    checks: [export]
  - id: "AC-10"
    text: "Help suggestions match packages/atlas/src/services/suggestions.ts: the root help (`atlas`, `-h`, `--help`) prints up to three suggestions under `Suggested:` and `--help --json` lists them in `suggestions`, chosen by the first matching state (an untrusted, unreadable or invalid config; no config, with only `atlas init --global` in HOME; a config without profiles; a default profile no config defines; default profiles, adding a non-default profile and `atlas export` when `defaults.exportFile` is set and missing; profiles without defaults, quoting a name the shell would split; `atlas init` appended with only a global config outside HOME); suggestions read configs only, never an env or secret file, and give identical JSON for the same state; command help and `--version` carry none"
    checks: [cli]
  - id: "AC-11"
    text: "`atlas/README.md` documents the Blood atlas for users (commands, configuration, JSON documents and error tags, exit codes, trust model and the deliberate changes from the TypeScript 0.8 line); `atlas/AGENTS.md` gives the Blood workflow (the pinned toolchain, `scripts/test.sh`, test naming by area prefix, layout and the services tests substitute); the root `AGENTS.md` lists `atlas/` in its directory table and project structure while staying under 150 lines, and tools/scripts/repository-guide.test.ts passes unchanged"
    checks: [guides]
checks:
  blood:
    run: cd atlas && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  all:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
  cli:
    run: "sh atlas/scripts/test.sh -k cli:"
    expect: pass
    timeout: 900
  dotenv:
    run: "sh atlas/scripts/test.sh -k dotenv:"
    expect: pass
    timeout: 900
  config:
    run: "sh atlas/scripts/test.sh -k config:"
    expect: pass
    timeout: 900
  init:
    run: "sh atlas/scripts/test.sh -k init:"
    expect: pass
    timeout: 900
  profiles:
    run: "sh atlas/scripts/test.sh -k profiles:"
    expect: pass
    timeout: 900
  export:
    run: "sh atlas/scripts/test.sh -k export:"
    expect: pass
    timeout: 900
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
Atlas is the first R5N CLI to move from TypeScript on Bun to the Blood language. This task ports everything except `atlas run` into a new Blood project at the repository root, `atlas/`, beside the unchanged TypeScript package `packages/atlas`, which a later step removes once the Blood binary ships. The result sets the pattern for the other CLIs, so it uses Blood the way Blood intends: the command line comes from `@derive(cli.Command)`, failures are typed values with a `_tag`, file system, environment and ownership reads are services that tests substitute, and tests are written anew in Blood rather than translated line by line.

Constraints. Same features as the TypeScript atlas; help text, messages and JSON may change where Blood does it more naturally, but the cli-core spirit stays: a machine-readable `--json` mode with one document on stdout, typed errors, exit 2 for usage. The compiler is pinned to 0.0.19. Tests never touch the network, the real home directory or real user config: they use `std.sys.MemFs`, substituted `std.sys.Env` and `atlas.Sys` layers, and temporary directories, and the command tests spawn the real binary that `atlas/scripts/test.sh` builds. Each test's name starts with its area (`cli:`, `dotenv:`, `config:`, `init:`, `profiles:`, `export:`) so each check selects its own tests with `-k`.

A reviewer verifies it by running the checks (all of them need `~/.blood/bin/blood` 0.0.19 and Clang 16+), by reading packages/atlas/src and its tests side by side with the Blood modules for the behaviours each criterion names, and by trying the built `atlas/.build/atlas` in a scratch directory with `HOME` pointed at a temporary directory. The checks cannot yet run in CI's Ariadne Verify job, which has no Blood toolchain; wiring that is part of the later release step.
