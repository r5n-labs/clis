# Upgrading from Hydra 2.0

[Hydra](../README.md) / Upgrading from Hydra 2.0

Hydra 2.1 merges commands. `create` became `hydra start --create`, `reconcile` became `hydra cleanup --registrations`, and `profile`, `service` and `alerts` each became one command whose bare form shows the state and whose flags change it. A removed command exits 2 with `_tag` `RetiredCommand` and names the command that replaces it, also through `hydra help <command>` and `<command> --help`. The [command reference](reference.md#commands) describes the new forms.

## Removed commands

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

## Other changes

- `hydra cleanup --registrations --dry-run --yes` runs as a dry run and deletes nothing, as `hydra cleanup` already did with both flags. `hydra reconcile --dry-run --yes` exited 2 with "Pass either --dry-run or --yes, not both", so a script that relied on that refusal now gets exit code 0.
- `hydra init` without `--profile` names the new profile `main`, where 2.0 named it `default`. On a home that already has a `default` profile it adds `main`, and `hydra init <url> --force` writes or overwrites `main` and leaves `default` unchanged, still with exit code 0. A script that reconfigured its fleet that way must pass `--profile <name>`. A `defaultProfile` in `config.json` stays as it was; without one, that first `init` makes `main` the default.
- `hydra init` refuses the profile names `list`, `remove` and `default`, because `hydra profile list`, `hydra profile remove` and `hydra profile default` are removed command forms. A profile with one of these names that `config.json` already holds keeps working with every command except `hydra profile <name>`. Put an option before the name to reach it: `hydra profile --default default` or `hydra profile --remove default --yes`. To reconfigure it, edit `config.json` or move its runners to a profile with an allowed name.
- `hydra logs --open` is gone. Run `hydra logs <id> --list --json` and open the path it names. `--lines` takes a positive whole number.
- `config.json` with `"provider": "gitlab"` or `"os": "windows"` fails to load, naming the key; neither could work before. `overwrite` and `run` in a profile still load and are ignored, and `hydra init` no longer writes them.
- `hydra start`, `hydra stop` and `hydra remove` act once on a runner id given twice.
- A runner still shutting down when `hydra stop` gives up is reported as `RunnerStillStopping` and recorded as stopped, so the [supervisor](reference.md#supervise) does not restart it.
- `hydra service uninstall` exits 1 with `ServiceCommandFailed` when `systemctl --user disable --now` or `systemctl --user daemon-reload` fails, instead of reporting success.
