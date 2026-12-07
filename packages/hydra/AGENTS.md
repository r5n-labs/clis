# Hydra - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. User-facing behaviour is in [`README.md`](README.md) and [`docs/`](docs).

- Commands are in `src/commands/`. `src/hydra-cli.ts` `createHydraCli` builds the CLI for `src/cli.ts` and the tests.
- A command whose text output uses clack framing calls `log.info(render(data))` only when `!ctx.json`, and `ctx.output.result(data)` without a renderer. A new read-only command also goes into `READ_ONLY_COMMANDS` in `src/startup.ts`.
- `docs/reference.md` is the command reference. Keep it under 1000 lines; move a section to its own page and link to it when it grows past that.
- The supervisor's restart policy (`src/supervisor/policy.ts`) is pure: `observe(track, alive, now, settings)` returns the next state and a verdict. `tick.ts` and `github-checks.ts` take the provider, the clock and the alert sink as arguments, so tests drive them with a fake provider and a counter; `tests/supervise.test.ts` spawns the real CLI.
- Service definitions are pure renderers in `src/service/definition.ts`. Tests never call the real `launchctl` or `systemctl`: they put shims first in the subprocess `PATH` and point `HOME` at a fixture, so nothing is installed on the machine that runs them.
- `desired` on a runner record is written by `start`, `stop` and `service install` only. The supervisor reads it and never writes it; a record without it is left alone.
