# Hydra - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. User-facing behaviour is in [`README.md`](README.md) and [`docs/`](docs).

- Commands are in `src/commands/`, with the 0.x commands under `legacy/`. `src/hydra-cli.ts` `createHydraCli` builds the CLI for `src/cli.ts` and the tests.
- `scripts/scaleset-watch.ts` compares the `actions/scaleset` tag that the scale set client ports (`src/github/scaleset/upstream.ts`) with upstream's stable releases. Re-diff the port before moving the pin, and move the tag in `THIRD_PARTY_NOTICES.md` with it.
- A command whose text output uses clack framing calls `log.info(render(data))` only when `!ctx.json`, and `ctx.output.result(data)` without a renderer. A new read-only command also goes into `READ_ONLY_COMMANDS` in `src/startup.ts`.
- `docs/reference.md` is the command reference. Keep it under 1000 lines; move a section to its own page and link to it when it grows past that.
