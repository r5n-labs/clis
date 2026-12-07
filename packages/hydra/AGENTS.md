# Hydra - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. User-facing behaviour is in [`README.md`](README.md) and [`docs/`](docs).

- Commands are in `src/commands/`. `src/hydra-cli.ts` `createHydraCli` builds the CLI for `src/cli.ts` and the tests.
- A command whose text output uses clack framing calls `log.info(render(data))` only when `!ctx.json`, and `ctx.output.result(data)` without a renderer. A new read-only command also goes into `READ_ONLY_COMMANDS` in `src/startup.ts`.
- `docs/reference.md` is the command reference. Keep it under 1000 lines; move a section to its own page and link to it when it grows past that.
