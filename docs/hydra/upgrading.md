# Upgrading from Hydra 2

[Hydra](../../pkg/hydra/README.md) / Upgrading from Hydra 2

Later 3.x releases need no step of their own. For a fleet of Hydra 0.12 or earlier, read [upgrading from 0.12 or earlier](reference.md#upgrading-from-012-or-earlier) too.

## From 2.1 to 3.0

Hydra 3.0 is a native program instead of a script that Bun runs. Commands, options, `_tag`s, JSON documents and the files of a home are the same, and Hydra 2 and 3 can use one home at the same time. [Changes from the TypeScript Hydra](changes-from-ts.md) lists every exception; the plain text output is one, so scripts that read text should use `--json`.

1. Update the package with the package manager that installed it, such as `npm install -g @r5n/hydra@latest`. The supervisor that runs goes on, and so do the runners.
2. Run `hydra service install` when a service is installed; `hydra service` shows it. The definition that Hydra 2 wrote starts Bun with the package's `dist/cli.js`. That file still exists and starts the new Hydra, so nothing stops in the meantime, but the service needs Bun until you renew it. A renewal ends the old supervisor and starts the new one, and the runners keep running. Without a terminal the command needs `--yes`.
3. For a LaunchDaemon that you installed as root, install what `hydra service install --dry-run --daemon` prints in its place and load it again.
4. With a GitHub App, make sure that `openssl` is on `PATH`; `hydra doctor` checks it.

Until the definition is renewed, a service that is killed with `SIGKILL` leaves the supervisor running, because only Bun gets that signal. The supervisor keeps the runners alive, and those that the service manager starts beside it end with `SupervisorRunning` until it ends; `hydra service` shows its pid.

There is no 3.0 for Windows, which never worked, or for Intel Macs. Stay on `@r5n/hydra@2` there; it needs Bun and gets no further releases. Hydra 3.0 through 3.2.0 do not run on Alpine; Alpine needs a version after 3.2.0. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported.

To go back to 2.1, run `hydra service uninstall`, install `@r5n/hydra@2` and run `hydra service install` with it: Hydra 2 has no program at the path that the new definition starts.

## From 2.0 to 2.1

Hydra 2.1 merges commands. `create` became `hydra start --create`, `reconcile` became `hydra cleanup --registrations`, and `profile`, `service` and `alerts` each became one command whose bare form shows the state and whose flags change it. A removed command exits 2 with `_tag` `RetiredCommand` and names the command that replaces it, also through `hydra help <command>` and `<command> --help`. The [command reference](reference.md#commands) describes the new forms.

### Removed commands

| Removed command | Replacement | Notes |
| --- | --- | --- |
| `hydra create [profile] [count]` | `hydra start --create` | `hydra start [profile] --create [--count <n>]` registers runners up to the count and then starts every runner of the profile |
| `hydra reconcile [--dry-run \| --yes]` | `hydra cleanup --registrations` | the JSON document's `deleted`, `scopes` and `stale` now sit under `registrations`; `dryRun` stays at the top |
| `hydra service status` | `hydra service` | the same JSON document |
| `hydra service print [--daemon]` | `hydra service install --dry-run` | the same text on stdout, or `content` in JSON; `--daemon` still gives the macOS LaunchDaemon |
| `hydra profile list` | `hydra profile` | the same JSON document; `hydra profile <name>` shows one profile in it |
| `hydra profile default <name>` | `hydra profile <name> --default` | the same JSON document |
| `hydra profile remove <name> [--yes]` | `hydra profile <name> --remove` | the same JSON document; it still needs `--yes` without a terminal |
| `hydra alerts set <discord\|command> ...` | `hydra alerts <discord\|command>` | the same sink options, and now `--json` |
| `hydra alerts test [--sink <name>]` | `hydra alerts --test` | `--burst` is gone; `--json` writes a `deliveries` list |

`hydra supervise` keeps its name and options, so installed LaunchAgents, systemd units, LaunchDaemons and cron jobs keep working and need no reinstall. Help no longer lists it; `hydra help --all` does.

### Other changes

- `hydra cleanup --registrations --dry-run --yes` runs as a dry run and deletes nothing, as `hydra cleanup` already did with both flags. `hydra reconcile --dry-run --yes` exited 2 with "Pass either --dry-run or --yes, not both", so a script that relied on that refusal now gets exit code 0.
- `hydra init` without `--profile` names the new profile `main`, where 2.0 named it `default`. On a home that already has a `default` profile it adds `main`, and `hydra init <url> --force` writes or overwrites `main` and leaves `default` unchanged, still with exit code 0. A script that reconfigured its fleet that way must pass `--profile <name>`. A `defaultProfile` in `config.json` stays as it was; without one, that first `init` makes `main` the default.
- `hydra init` refuses the profile names `list`, `remove` and `default`, because `hydra profile list`, `hydra profile remove` and `hydra profile default` are removed command forms. A profile with one of these names that `config.json` already holds keeps working with every command except `hydra profile <name>`. Put an option before the name to reach it: `hydra profile --default default` or `hydra profile --remove default --yes`. To reconfigure it, edit `config.json` or move its runners to a profile with an allowed name.
- `hydra logs --open` is gone. Run `hydra logs <id> --list --json` and open the path it names. `--lines` takes a positive whole number.
- `config.json` with `"provider": "gitlab"` or `"os": "windows"` fails to load, naming the key; neither could work before. `overwrite` and `run` in a profile still load and are ignored, and `hydra init` no longer writes them.
- `hydra start`, `hydra stop` and `hydra remove` act once on a runner id given twice.
- A runner still shutting down when `hydra stop` gives up is reported as `RunnerStillStopping` and recorded as stopped, so the [supervisor](reference.md#supervise) does not restart it.
- `hydra service uninstall` exits 1 with `ServiceCommandFailed` when `systemctl --user disable --now` or `systemctl --user daemon-reload` fails, instead of reporting success.
