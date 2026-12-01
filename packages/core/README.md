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
});

await cli.main();
```

`createCommandFactory<TConfig>()` returns `defineCommand` bound to the CLI's configuration type, so `ctx.config`, `ctx.args` and `ctx.positionals` are fully inferred. Each CLI exports its factory from one module.

## Command definition

| Field | Default | Meaning |
|---|---|---|
| `name` | required | Lower-case word, unique among its siblings |
| `description` | required | One line for help and menus |
| `args` | `{}` | Options built with `args()`; keys are camelCase and accepted as `--kebab-case` |
| `positionals` | `{}` | Built with `positionals()`; only the last may be `variadic` |
| `subcommands` | `[]` | Child commands; a command with subcommands and no `run` is a group |
| `run` | none | `(ctx) => Promise<number \| void>`; a returned number is the exit code |
| `json` | `false` | The command supports `--json` and must emit exactly one result in JSON mode |
| `prompts` | `false` | The command may prompt when it has no positionals and stdin and stdout are terminals |
| `passthrough` | `false` | Option parsing stops at the first positional: it and every later token, including `--`, `--help` and `--json`, go unchanged to the positionals; needs `run` and a variadic last positional |
| `strict` | `true` | Unknown options and surplus positionals are usage errors; `false` tolerates them |
| `examples` | `[]` | Shown in help and in the self-description |

Definitions are validated when they are created. A duplicate sibling name, an option named `help` or `json`, an option alias of `h` or `j`, a variadic positional that is not last, or `passthrough` without `run` and a variadic last positional throws a plain `Error`: these are programmer errors.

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
- While a command runs in JSON mode, every `console` method that writes to stdout (`log`, `info`, `debug`, `dir`, `dirxml`, `table`, `count`, `group`, `trace`, Bun's `console.write` and the rest) and `process.stdout.write` are redirected to stderr, and the framework's `log`, `note`, `intro`, `outro`, `cancel` and `spinner` write to stderr. A spinner created in JSON mode stays on stderr even if the command fails before stopping it. Only `ctx.output.result` reaches stdout. Subprocesses must not inherit stdout in JSON mode.
- `ctx.output.result(data, render?)` emits the result. In JSON mode it writes `JSON.stringify(data, null, 2)`. In text mode it prints `render(data)` when a renderer is given and nothing otherwise. Calling it twice throws.
- A command that declares `json: true` and finishes in JSON mode without a result fails with an `Error`.
- `--json` on a command that does not declare `json: true` is a usage error.

`ctx.output.json` mirrors `ctx.json`.

When the reader of stdout goes away early, as in `demo --help --json | head -c 10`, the framework treats the broken pipe (`EPIPE`) as the end of output: later stdout writes are dropped, nothing is printed about it and the CLI exits with the command's code, which is 0 when the command succeeded. `cli.main` covers every stdout write, including `console` and `process.stdout.write`; `cli.run` covers the framework's own writes.

## Errors and exit codes

| Code | Meaning |
|---|---|
| 0 | Success, or a prompt dismissed by the user (`Cancel`) |
| 1 | `Exit` without an explicit code, or an unexpected `Error` |
| 2 | `UsageError`: unknown command or option, repeated option, invalid number, missing or surplus positional, misplaced option, unsupported `--json`, interactive mode without a terminal |
| other | The code passed to `Exit` or returned by `run` |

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

`Exit` renders as a warning with a dimmed hint. An unexpected `Error` renders in red. Both render their cause chain: every `cause` and `AggregateError` member appears as a dimmed `caused by:` line, nested up to four levels, with each nested `Exit`'s hint. In JSON mode the failure is also written to stdout as:

```json
{ "error": { "_tag": "Exit", "message": "Package not found", "hint": "Run 'sis init' first", "exitCode": 1, "causes": ["..."] } }
```

`renderFailure(error, { json })` renders any failure this way and returns its exit code, for code that fails before the CLI starts.

## One exit point

`cli.run(argv)` parses, routes, runs and renders, then resolves to the exit code. It never calls `process.exit`, so tests and other programs can call it in process.

`cli.main(argv = process.argv.slice(2))` calls `run`, waits until stdout and stderr have drained, and then:

- on success leaves the process to end naturally with exit code 0;
- on failure, or after the interactive menu closes, calls `process.exit(code)` so that leftover timers cannot keep it alive.

Commands never call `process.exit` or set `process.exitCode`; they return a code or throw.

## Help and self-description

- A bare `demo` prints global help. `demo --help`, `demo help [command]` and `demo <command...> --help` print text help, including examples, `--json` support and the exit-code table.
- `demo --help --json` prints the whole CLI as JSON, and `demo <command...> --help --json` prints one command. Agents and generators read this instead of parsing text.
- `demo --version --json` prints `{ "name": "Demo", "bin": "demo", "version": "1.0.0" }`.

```json
{
  "name": "Demo",
  "bin": "demo",
  "version": "1.0.0",
  "description": "A demo CLI",
  "exitCodes": { "0": "success", "1": "failure", "2": "usage error" },
  "options": [{ "name": "json", "flag": "--json", "alias": "-j", "type": "boolean", "description": "..." }],
  "commands": [
    {
      "name": "greet",
      "path": "demo greet",
      "description": "Greet someone",
      "json": true,
      "prompts": false,
      "passthrough": false,
      "positionals": [{ "name": "name", "required": true, "variadic": false, "description": "Who to greet" }],
      "options": [{ "name": "loud", "flag": "--loud", "alias": "-l", "type": "boolean", "default": false, "description": "Shout" }],
      "examples": ["demo greet Ada"],
      "commands": []
    }
  ]
}
```

## Prompts

`confirm`, `text`, `select` and `multiselect` throw `UsageError` ("Cannot prompt for <message> without a terminal") instead of waiting when stdin or stdout is not a terminal or JSON mode is on. A dismissed prompt throws `Cancel`.

## Interactive mode

`demo --interactive` opens a menu of commands when stdin and stdout are terminals. A command with subcommands opens a submenu; when it also has its own `run`, that run is the submenu's first entry. Menus, prompts and the goodbye message come from the `interactive` options of `defineCli` (`promptMessage`, `exitLabel`, `exitHint`, `goodbyeMessage`, `clearOnStart`). An `Exit` inside a menu shows its warning and returns to the menu, and a dismissed prompt (`Cancel`) returns to the previous menu or, at the root, closes the CLI with code 0.

## Configuration

`ConfigManager<T>` loads a JSON file merged over defaults, validates it with an optional `parse`, and saves atomically while preserving the file's formatting and mode. The file is read on first use (`get`, `getAll`, `set`, `delete`, `save` or `failure`), not on construction, so a CLI that never reads its configuration never touches the file; `path` and `exists()` do not read it.

A file that cannot be read or parsed, or that `parse` rejects, is handled on that first use:

- By default the manager warns on stderr through the framework's `log` ("Config file corrupted at <path>. Using defaults."), serves the defaults and refuses to overwrite the file.
- With `strict: true` it serves nothing: `failure` holds, and every read or write throws, an `Exit` with tag `ConfigError`, exit code 1, the message `Cannot read config at <path>: <reason>`, a hint to repair the file and the original error as `cause`.
