# @r5n/cli-core

The private framework every R5N CLI bundles at build time. It turns plain command definitions into a CLI with help, interactive menus, strict argument parsing, a machine-readable output contract and one exit point.

Version 1 replaces the class API (`AbstractCLI`, `AbstractCommand`) with plain data and functions. Commands are values, so help, interactive menus and the JSON self-description all derive from the same definition.

## Defining a CLI

```typescript
import { ConfigManager, createCommandFactory, defineCli, args, positionals } from "@r5n/cli-core";

type Config = { greeting: string };
const defineCommand = createCommandFactory<Config>();

const greet = defineCommand({
  name: "greet",
  description: "Greet someone",
  args: args({ loud: { alias: "l", default: false, description: "Shout", type: "boolean" } }),
  positionals: positionals({ name: { description: "Who to greet", required: true } }),
  json: true,
  examples: ["demo greet Ada", "demo greet Ada --json"],
  run: async (ctx) => {
    const message = `${ctx.config.get("greeting")}, ${ctx.positionals.name}`;
    ctx.output.result({ message }, ({ message }) => (ctx.args.loud ? message.toUpperCase() : message));
  },
});

const cli = defineCli({
  name: "Demo",
  bin: "demo",
  version: "1.0.0",
  description: "A demo CLI",
  config: new ConfigManager<Config>(".demo.json", { greeting: "Hello" }),
  commands: [greet],
  suggest: ({ config }) =>
    config.exists() ? [] : [{ command: "demo greet Ada", reason: "No configuration here yet" }],
  retired: [{ path: "hello", replacement: "demo greet" }],
});

void cli.main();
```

`createCommandFactory<TConfig>()` returns `defineCommand` bound to the CLI's configuration type, so `ctx.config`, `ctx.args` and `ctx.positionals` are fully inferred. Each CLI exports its factory from one module.

`suggest` and `retired` are optional; see [Help and self-description](#help-and-self-description) and [Retired commands](#retired-commands).

`config` is required when the configuration type has required keys. A CLI whose configuration type is empty (`object` or `Record<string, never>`) may omit it and gets a `ConfigManager` for `~/.<bin>/cli-state.json`, which is read only if a command uses `ctx.config`.

## Command definition

| Field | Default | Meaning |
|---|---|---|
| `name` | required | Lower-case word, unique among its siblings |
| `description` | required | One line for help and menus |
| `tier` | `"primary"` | `"primary"`, `"advanced"` or `"internal"`: where help and the menu show the command (`COMMAND_TIERS`, `isCommandTier`) |
| `args` | `{}` | Options built with `args()`; keys are camelCase and accepted as `--kebab-case` |
| `positionals` | `{}` | Built with `positionals()`; only the last may be `variadic` |
| `subcommands` | `[]` | Child commands; a command with subcommands and no `run` is a group |
| `run` | none | `(ctx) => Promise<number \| void>`; a returned number is the exit code |
| `json` | `false` | The command supports `--json` and must emit exactly one result in JSON mode |
| `prompts` | `false` | The command may prompt when it has no positionals and stdin and stdout are terminals |
| `passthrough` | `false` | Option parsing stops at the first positional: it and every later token, including `--`, `--help` and `--json`, go unchanged to the positionals; needs `run` and a variadic last positional |
| `strict` | `true` | Unknown options and surplus positionals are usage errors; `false` tolerates them |
| `examples` | `[]` | Shown in help and in the self-description |

Definitions are validated when they are created. A duplicate sibling name, two options with one name, an option named `help` or `json`, an option alias of `h` or `j`, an alias that is not one letter or digit or that is also an option's name, a variadic positional that is not last, `passthrough` without `run` and a variadic last positional, or a `tier` other than the three tiers throws a plain `Error`: these are programmer errors.

A `passthrough` command suits wrappers that run another program, such as `atlas run -p dev bun test --watch`: options before the first positional are the command's own, and everything from it on belongs to the child. A leading `--` still ends the command's options. Its help shows the usage as `<path> [options] [--] <positionals>`, and its self-description has `"passthrough": true`.

## Context

```typescript
type CommandContext = {
  cli: { name: string; bin: string; version?: string; description?: string };
  config: ConfigManager<TConfig>;
  args: InferArgs<TArgs>;
  positionals: InferPositionals<TPositionals>;
  interactive: boolean;
  json: boolean;
  output: Output;
};
```

`interactive` is true only when the command declares `prompts`, received no positionals, stdin and stdout are terminals and JSON mode is off, which is the condition under which prompts run.

`canPrompt(ctx?)` returns whether a prompt could run now: stdin and stdout are terminals, JSON mode is off and, when a context is given, `ctx.json` is false. Use it before prompting from a command that does not declare `prompts`, for example to require `--yes` when it returns false.

`args` holds only the command's declared options, under their camelCase names. An option without a `default` is optional in `InferArgs` and absent when it is not given.

## Output contract

`--json` (alias `-j`) is a global flag. It is accepted before or after the command name and before `--`.

- In JSON mode stdout carries exactly one JSON document followed by a newline. On success it is the command's result. On failure without a result it is `{ "error": ErrorDocument }`.
- While a command runs in JSON mode, every `console` method that writes to stdout (`log`, `info`, `debug`, `dir`, `dirxml`, `table`, `count`, `group`, `trace`, Bun's `console.write` and the rest) and `process.stdout.write` are redirected to stderr, and the framework's `log`, `note`, `intro`, `outro`, `cancel` and `spinner` write to stderr. A spinner created in JSON mode stays on stderr even if the command fails before stopping it. Only `ctx.output.result` reaches stdout. Subprocesses must not inherit stdout in JSON mode. `color` adds no codes while a command runs in JSON mode; strings the command takes from elsewhere are emitted unchanged. `cli.run` restores stdout and `console` when the last of any overlapping JSON runs finishes; `cli.main` keeps them redirected until the process ends, so a timer or a pending promise that writes later still reaches stderr.
- `ctx.output.result(data, render?)` emits the result. In JSON mode it writes `JSON.stringify(data, null, 2)`. In text mode it prints `render(data)` when a renderer is given and nothing otherwise. Calling it twice throws. `undefined` becomes `null`; a value JSON cannot represent, such as a function, a `BigInt` or a cycle, throws a `TypeError`.
- A command that declares `json: true` and finishes in JSON mode without a result fails with an `Error`.
- `--json` on a command that does not declare `json: true` is a usage error.

`ctx.output.json` mirrors `ctx.json`.

A `suggest` hook runs under the same rules as a command in JSON mode, whatever the mode of the help it serves: its `console` and `process.stdout.write` output goes to stderr and its prompts throw.

When the reader of stdout goes away early, as in `demo --help --json | head -c 10`, the framework treats the broken pipe (`EPIPE`) as the end of output: later stdout writes are dropped, nothing is printed about it and the CLI exits with the command's code, which is 0 when the command succeeded. `cli.main` covers every stdout write, including `console` and `process.stdout.write`; `cli.run` covers the framework's own writes. Under `cli.main` a broken pipe on stderr is ignored, so a command keeps its exit code when nobody reads its progress. A terminal that goes away while the command ignores the hang-up signal (`EIO` on stdout or stderr) is treated the same way: the command finishes its work and keeps its exit code.

`spinner()` animates one line when its output is a terminal and `CI` is not `true`, and otherwise writes one plain line for each message and for the outcome, without control codes. It never reads stdin and installs no signal handlers, so Ctrl-C or a termination signal ends the command as usual. A spinner that is still running when a command fails is marked as failed before the error is rendered.

## Errors and exit codes

| Code | Meaning |
|---|---|
| 0 | Success, or a prompt dismissed by the user (`Cancel`) |
| 1 | `Exit` without an explicit code or with one outside 0-255, an unexpected `Error`, or a `run` that returns a number that is not an integer from 0 to 255 |
| 2 | `UsageError`: unknown command or option (named as it was typed), repeated option, invalid number, missing or surplus positional (including operands of a group), misplaced option, unsupported `--json`, interactive mode without a terminal; a retired command (`_tag` `RetiredCommand`) |
| other | The code from 0 to 255 passed to `Exit` or returned by `run` |

```typescript
class Exit extends Error {
  readonly _tag: string;                       // "Exit" unless options.tag is given
  constructor(message: string, hint?: string, exitCode = 1, options?: { tag?: string; cause?: unknown });
}
class UsageError extends Exit {                // _tag "UsageError" unless options.tag is given, exit code 2
  constructor(message: string, hint?: string, options?: { tag?: string; cause?: unknown });
}
class Cancel extends Error {}                  // _tag "Cancel", exit code 0
```

The hint of an unknown command or long option ends with `Run "<path> --help" for usage.` and starts with `Did you mean "a", "b" or "c"?` only for live sibling names (or declared flags) that start with the typed word or lie within `max(2, floor(length / 3))` edits: prefix matches first, then by distance, internal commands last, at most three. Retired names are never suggested, `help` typed at a group level points at the group's `--help`, and a short option such as `-x` gets no suggestion.

`Exit` renders as a warning with a dimmed hint. An unexpected `Error` renders in red. Colour codes in messages, hints and causes are removed, other control characters are escaped, and the JSON error document carries no terminal control sequences. An error without a message is named instead, and a message or hint that is not a string is rendered as `util.inspect` shows it. Both render their cause chain: every `cause` and `AggregateError` member appears as a dimmed `caused by:` line, nested up to four levels and never repeating an error that is already in its own chain, with each nested `Exit`'s hint. In JSON mode the failure is also written to stdout as:

```json
{ "error": { "_tag": "Exit", "message": "Package not found", "hint": "Run 'sis init' first", "exitCode": 1, "causes": ["..."] } }
```

Under `cli.main` an error thrown outside the command's own promise (an uncaught exception in a timer or an event handler, or an unhandled rejection) is rendered the same way, writes the error document in JSON mode unless the result was already written, and ends the CLI with its exit code. From then on `ctx.output.result` and later failures write nothing to stdout, and the first failure's exit code stands. A failure of the command itself, `Cancel` and an `Exit` with code 0 included, fixes the exit code in the same way: the CLI ends with it once the readers of stdout and stderr have taken its output, however many timers are still pending, and a failure thrown later by one of them writes nothing. The command's own code can still run while pending output drains, so if the command has not finished, the CLI waits at most half a second for the readers of stdout and stderr; output that a stalled reader has not taken by then is lost. A command that stops because nothing is left for it to wait for fails with an `Error` when the entry module does not await `cli.main`; while the entry module awaits it, Bun keeps the process alive.

`renderFailure(error, { json })` renders any failure this way and returns its exit code, for code that fails before the CLI starts.

## One exit point

`cli.run(argv)` parses, routes, runs and renders, then resolves to the exit code. It never calls `process.exit`, so tests and other programs can call it in process.

`cli.main(argv = process.argv.slice(2))` calls `run` and then:

- on success leaves the process to end naturally with exit code 0;
- on failure of the command, `Cancel` included, after the interactive menu closes, or after help whose `suggest` hook was still running when its budget ran out, waits until the readers of stdout and stderr have taken all output or gone away, however long that takes, and calls `process.exit(code)` so that leftover timers cannot keep it alive.

Call `main` without awaiting it (`void cli.main();`). Bun treats an entry module that awaits it as unfinished, so a command whose promise can never settle would keep the process alive instead of failing with exit code 1.

Commands never call `process.exit` or set `process.exitCode`; they return a code or throw.

## Help and self-description

- A bare `demo`, `demo --help` and `demo help` print the same global help, in this order: the title and description, `Suggested:` (when the hook returns entries), `Usage:`, `Commands:` (primary), `More commands:` (advanced), `Options:`, `Exit codes:` and a footer. Internal commands are left out and the footer says how many, as in `Run demo help --all to also list 2 internal commands.`; `demo help --all` adds an `Internal commands:` section instead. The command sections share one column width. A CLI that sets no tiers and no hook prints the same help as before tiers existed.
- `demo help [--all] [command...]` and `demo <command...> --help` print text help for a command, including examples, `--json` support and the exit-code table; a group lists its subcommands by tier with the same rules and footer (`demo help --all <group>`). Words after a leaf command are ignored, so `demo help greet Ada` prints the same help as `demo -h greet Ada`. Only `--all`, `--help` and `--json` are accepted after `help`.
- `demo --help --json` (also `demo help --json`) prints the whole CLI as JSON, and `demo <command...> --help --json` prints one command. Agents and generators read this instead of parsing text. Every command, internal ones included, carries its `tier`. The CLI document always carries `suggestions` and `retired`, empty when there are none; a command document carries neither.
- `demo --version --json` prints `{ "name": "Demo", "bin": "demo", "version": "1.0.0" }`.

```json
{
  "name": "Demo",
  "bin": "demo",
  "version": "1.0.0",
  "description": "A demo CLI",
  "suggestions": [{ "command": "demo greet Ada", "reason": "No configuration here yet" }],
  "exitCodes": { "0": "success", "1": "failure", "2": "usage error" },
  "options": [{ "name": "json", "flag": "--json", "alias": "-j", "type": "boolean", "description": "..." }],
  "commands": [
    {
      "name": "greet",
      "path": "demo greet",
      "description": "Greet someone",
      "tier": "primary",
      "json": true,
      "prompts": false,
      "passthrough": false,
      "positionals": [{ "name": "name", "required": true, "variadic": false, "description": "Who to greet" }],
      "options": [{ "name": "loud", "flag": "--loud", "alias": "-l", "type": "boolean", "default": false, "description": "Shout" }],
      "examples": ["demo greet Ada"],
      "commands": []
    }
  ],
  "retired": [{ "path": "demo hello", "replacement": "demo greet" }]
}
```

An option whose definition has `displayDefault`, the help text for a default computed at run time, carries it as `displayDefault` beside or instead of `default`.

### Suggestions

`defineCli({ suggest })` takes a hook `(ctx: SuggestContext<TConfig>) => readonly Suggestion[] | Promise<readonly Suggestion[]>`, where `SuggestContext` is `{ cli, config, cwd }` and `Suggestion` is `{ command: string; reason: string }`. It reads the current state, such as whether a configuration file exists, and returns the commands the user probably wants, most likely first. The framework runs it for a bare call, `--help`, `help`, `help --all`, `--help --json`, `help --json` and before the interactive menu, never for command help, `--version` or a command run.

- Only the first three entries are kept. A value that is not an array of `{ command: non-empty string, reason: string }` means no suggestions; extra keys are dropped.
- Each `command` and `reason` is reduced to one line, in text and JSON alike: colour sequences are removed and every other control character, tab, line feed and carriage return included, is escaped as `\uXXXX`. Text taken from the repository, such as a task title, cannot add lines to the help or move the cursor.
- The hook has 150 ms. A hook that throws, rejects, returns a malformed value or is still running after the budget gives no suggestions, and the help is otherwise unchanged with exit code 0. Under `cli.main` the process exits once the help is written whenever a hook ran, so a hook that never settles, or that returns but leaves a timer, watcher or socket open, cannot keep it alive.
- The budget cannot interrupt synchronous work: a hook that spawns a process synchronously, reads a large file or calls `process.exit` blocks the help. Keep hooks to cheap reads of local files, with no network, subprocess or prompt. A synchronous hook always settles within the budget, so its help is deterministic for the same state.
- An exception the hook leaves floating, such as an unhandled rejection of a promise it did not return, still ends the CLI as described under [Errors and exit codes](#errors-and-exit-codes).
- Under `cli.main` the redirect of stdout and `console` stays in place after help, so output a late hook writes still reaches stderr. The interactive menu lifts the redirect before it opens, so a hook still running after the budget writes to the menu's terminal until the menu closes and the process exits. Under `cli.run` the redirect is lifted when the hook's run ends, so a hook abandoned at the budget can still write to the host's stdout.

### Retired commands

`defineCli({ retired })` takes `{ path, replacement, hint? }` entries for command paths that were removed or merged, with `path` written without the bin (`"stone list"`) and `replacement` as a full command line (`"demo stone"`). When the leading command words of argv match a retired path, also through `help <path>`, `<path> --help` and `-h <path>`, the CLI fails with exit code 2, the message `"demo stone list" was removed`, the hint `Run "demo stone" instead.` and `_tag` `RetiredCommand`. A `hint` replaces that hint verbatim, for commands without a successor; `replacement` still names the closest live command. There are no aliases and no forwarding.

- The leading words are the command name and the words after it, skipping the help and JSON flags (and `--all` after `help`) and stopping at any other option or at `--`. The longest matching path wins.
- A retired path wins over a leaf's positional: after retiring `stone list`, `demo stone list` fails even when `stone` takes an `id`, so an id named `list` can no longer be passed.
- Retired paths never appear in help, in the menu or among did-you-mean candidates.
- `defineCli` throws a plain `Error` for a path with a word that is not a command name, a path that starts with `help`, equals a live command path or extends a passthrough command, an empty `replacement`, an empty `hint` or a duplicate path.

### Request resolution

`resolveRequest(commands, argv, retired?)` returns `{ kind, path, json }` for startup code that must decide before the CLI routes, for example whether to load its configuration. `kind` is `"menu"`, `"version"` or `"help"` for the bare forms, `"help"` with the target path for `help <path>`, `<path> --help` and `-h <path>`, and `"command"` with the canonical command path otherwise; a matching retired path is returned as the path. `json` is true only for a `--json` outside the operands of a passthrough command. It never throws: argv that routing rejects gives `"command"` with the longest live path it matched, empty for an unknown first word or unparseable global options, and routing reports the error.

## Prompts

`confirm`, `text`, `select` and `multiselect` throw `UsageError` ("Cannot prompt for <message> without a terminal") instead of waiting when stdin or stdout is not a terminal or JSON mode is on. A dismissed prompt throws `Cancel`: Escape or Ctrl-C, Ctrl-D, or the end of stdin, for example when the terminal goes away. In `text`, Ctrl-D dismisses the prompt only while the line is empty, as in a shell.

While a question is open, the last row of its frame names the keys that work, such as `Enter submit · Esc cancel`; the row goes when a key answers or dismisses the question. A complaint about the answer stands below it, and only `multiselect` replaces the row with its own complaint when nothing is ticked. Messages may have several lines: every line of a message, of a typed text and of an answer is wrapped to the terminal and starts with the bar of the frame, or with its mark when it is the first. `@clack/prompts` draws `select` and `multiselect` with these keys as their instructions, and `src/framed-prompts.ts` draws `text` and `confirm` in the same style.

## Interactive mode

`demo --interactive` opens a menu of commands when stdin and stdout are terminals. It shows the `suggest` hook's entries in a note before the first menu and preselects nothing. Each menu lists the primary commands, then a `More commands` entry that opens the advanced ones; internal commands are never listed. A command with subcommands opens a submenu built the same way; when it also has its own `run`, that run is the submenu's first entry. Menus, prompts and the goodbye message come from the `interactive` options of `defineCli` (`promptMessage`, `exitLabel`, `exitHint`, `goodbyeMessage`, `clearOnStart`). An `Exit` inside a menu shows its warning and returns to the menu, and a dismissed prompt (`Cancel`) returns to the previous menu or, at the root, closes the CLI with code 0.

## Configuration

`ConfigManager<T>` loads a JSON file merged over defaults, validates it with an optional `parse`, and saves atomically while preserving the file's formatting and mode. The file is read on first use (`get`, `getAll`, `set`, `delete`, `save` or `failure`), not on construction, so a CLI that never reads its configuration never touches the file; `path` and `exists()` do not read it.

A file that cannot be read or parsed, or that `parse` rejects, is handled on that first use:

- By default the manager warns on stderr through the framework's `log` ("Config file corrupted at <path>. Using defaults."), serves the defaults and refuses to overwrite the file.
- With `strict: true` it serves nothing: `failure` holds, and every read or write throws, an `Exit` with tag `ConfigError`, exit code 1, the message `Cannot read config at <path>: <reason>`, a hint to repair the file and the original error as `cause`.

`set` and `delete` read the current file, change one key and replace the file; `save` writes the whole configuration. Each write holds `<path>.lock` (or the target's lock when the path is a symbolic link) while it reads and writes, so processes that write different keys at the same time keep each other's changes. A lock older than 5 seconds is treated as left by a process that died and is taken over; a write that cannot obtain the lock within 10 seconds fails. A process that holds a lock for longer than 5 seconds, for example one stopped in a debugger, can lose it to a waiter. A missing parent directory is created, and a symbolic link, or a chain of them, is kept even when its final target does not exist yet. A link that cannot be followed, such as one through a missing directory followed by `..`, makes the write fail.

A write that fails, for example because the directory is read-only, throws an `Exit` with tag `ConfigError`, exit code 1 and the message `Cannot save config at <path>: <reason>`. A file that became unreadable since it was loaded is never overwritten.

## Helpers

`errorMessage(error)` returns an `Error`'s message and `String(error)` for anything else. `errorCode(error)` returns the string `code` of any object, such as a Node.js system error, and `undefined` for everything else; `hasErrorCode(error, code)` compares it. They replace casts to `NodeJS.ErrnoException`, which throw on `null` and lie about the type. `attempt(run)` and `attemptAsync(run)` return the result of `run`, or `undefined` when it throws; use them for a lookup whose failure only means "absent", never to hide a failure the caller must report. `FAILURE_EXIT_CODE` is the exit code of `Exit` (1).

`withFileLock(path, action)` runs `action` while it holds `<path>.lock`, the lock that configuration writes use. `acquireLockFile(path, policy)` takes the lock file `path` itself and returns `false` when `policy.timeoutMs` passes first; `acquireLockFileAsync(path, policy)` does the same but waits with `await`, so a caller that waits keeps its event loop running. The policy gives the `owner` text written into the file, `isStale(holder)`, which judges a holder from its `content` and `modifiedMs`, an optional `isGuardStale(holder)` for the takeover guards (default `isStale`) and `pollMs`. `releaseLockFile(path, owner)` removes the file only while it still holds `owner`, so a holder that lost its lock never removes its successor's. A waiter takes over a stale lock only while it holds the guard `<lock>.break-<key>-<generation>`, created with `O_EXCL`, where `<key>` is derived from the lock file's inode, modification time and content. It reads the lock again under the guard and removes it only when it is still the same file and still stale. A guard whose own holder is stale is never removed: the next waiter takes the next generation. The guards of a key are removed only after the lock it names is gone, so two waiters that judged the same lock stale never both remove a lock. After a takeover the waiter also removes every guard whose key no longer names the current lock, so a guard left by a process that died between removing a lock and removing its guards is cleared by the next takeover at that path.

`readTextIfPresent(path)` and `readTextIfPresentSync(path)` return a file's UTF-8 text, or `null` when there is no file; every other failure is thrown unchanged, so a directory or a permission problem is never read as "absent".

`writeFileAtomically(path, content, { mode, durable })` replaces a file synchronously, so a reader sees either the old content or the new and never half of it. It writes a hidden `.<pid>.<uuid>.tmp` file in the same directory, created exclusively so that nothing already at that path is ever followed, then renames it over `path`. The temporary name does not contain the target's, so a target whose name is at the file-name limit can still be written. `content` is a string, bytes or, for a document too large to hold as one string, a function that writes it to the open descriptor. With `mode` the file is `chmod`ed after the write, so the umask cannot narrow it; without it the umask decides. With `durable: true` the file is `fsync`ed before the rename and the directory after it, so the new content survives a power cut; without it a crash can lose the write but never tears it. The temporary file is removed on every failure and the original error is rethrown unchanged, so callers add their own context. A symbolic link at `path` is replaced, not written through. The helper does not create the directory or check who owns the target; callers do that, and resolve a link they want to keep, before they call it.

## Test support

`@r5n/cli-core/testing` holds helpers for the tests of every CLI: `runProcess` and `runProcessSync` (spawn and collect `exitCode`, `stdout` and `stderr`), `git`, `gitSync` and `initRepository` (git with the user's configuration isolated), `tempDirectoryFactory` (directories that are removed after each test), `renderScreen` (the rows that a terminal of a given size shows after the raw output of a program, scrolled-off rows included) and `until` (poll until a condition holds). It is not part of the package index, and a Biome rule rejects importing it from anything but tests, so it never reaches a bundle.
