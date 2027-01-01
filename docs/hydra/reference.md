# Command and configuration reference

[Hydra](../../pkg/hydra/README.md) / Command and configuration reference

Coming from Hydra 2? [Upgrading](upgrading.md) says what 3.0 changes for an installed service, and maps each command that 2.1 removed to the one that replaces it.

- [Commands](#commands): [output and exit codes](#output-exit-codes-and-scripting), [`doctor`](#doctor), [`alerts`](#alerts), [`init`](#init), [`start` and `stop`](#start--stop), [`status`](#status), [`logs`](#logs), [`cleanup`](#cleanup), [`update`](#update), [`supervise`](#supervise), [`service`](#service), [`remove`](#remove), [`profile`](#profile)
- [Hydra home](#hydra-home) and [configuration](#configuration)
- [Alert sinks](#alert-sinks), [GitHub credentials](#github-credentials) and [job hooks](#job-hooks)
- [How it works](#how-it-works) and [the npm package](#the-npm-package)

## Commands

`hydra --help` lists the everyday commands, `init`, `start`, `stop`, `status` and `logs`, and then the others under "More commands". `supervise`, which the [service](#service) runs, is internal: `hydra help --all` lists it. `hydra completions <bash, zsh or fish>` prints a static completion script on stdout, or `{ "shell", "script" }` with `--json`. Bare `hydra` and `hydra --help` start with up to three suggested commands, read from the files in the [home](#hydra-home) without contacting GitHub or running another program, such as `hydra doctor` for a `config.json` that cannot be read, `hydra start --create` for a profile short of runners or `hydra service install --dry-run` when nothing restarts runners that should be running; `hydra --help --json` carries them as `suggestions`. A command that Hydra 2.0 had and that was merged into another exits 2 with `_tag` `RetiredCommand` and names its replacement; [upgrading](upgrading.md) lists them.

### Output, exit codes and scripting

Every command except `supervise` accepts the global `-j, --json`, before or after the command name: `init`, `start`, `stop`, `status`, `logs`, `update`, `cleanup`, `remove`, `profile`, `service`, `service install`, `service uninstall`, `alerts`, `doctor` and `completions`. With it, stdout carries exactly one JSON document, the command's result or, on failure, `{"error": {"_tag", "message", "hint", "exitCode", "causes"}}`; progress, warnings and summaries go to stderr. A check that finds a problem still writes its result and then exits with code 1, as it does without `--json`. `--json` on `supervise` is a usage error. `hydra --help --json` describes every command, `hydra <command> --help --json` one command, and `hydra --version --json` prints the version.

| Exit code | Meaning |
| --- | --- |
| 0 | success |
| 1 | failure: the command, or at least one runner in a batch, did not finish what it was asked to do |
| 2 | usage error: an unknown or removed command or option, a malformed or misplaced value, a missing or surplus argument, `--json` on a command without JSON output, a relative `--home` or `HYDRA_HOME`, or a step that needs confirmation without `--yes` while there is no terminal or `--json` is set |

Options are parsed strictly: an unknown option such as `--dry-rum` stops the command before it changes anything, and a boolean flag never consumes the next word. Hydra never waits on a prompt without a terminal: a step that needs confirmation exits 2 and names the flag to pass instead. The batch commands (`start`, `stop`, `update`) carry on past a runner that fails, report each failure with its tag in the JSON `failed` list and exit 1 at the end. `remove` handles one runner after another and stops at the first that fails.

`hydra -i` opens a menu of the commands. It needs a terminal, and exits 2 without one or with `--json`.

Text output is plain. Only at a terminal is the `error:` of a failure red and its hint dimmed; `NO_COLOR` and `TERM=dumb` turn that off. Scripts should read `--json`, not the text.

### doctor

`hydra doctor` checks the home, the credentials and the alert sinks, and what the [job hooks](#job-hooks) depend on, without changing anything. It first prints the [Hydra home](#hydra-home) in use and every other home it finds, with their profile and runner counts: a `.hydra` directory holding a `config.json` in the working directory, in one of its parent directories or at the default `~/.hydra`. Unless the config cannot be read, it then names the [GitHub credentials](#github-credentials) in use and, when `HYDRA_GITHUB_API_URL` is set, the API root Hydra sends its tokens to or why it refuses that root; for a GitHub App it checks the key file's owner and mode without reading the key, and that `openssl` and `curl` are on `PATH`. It speaks of the [service](#service) only when the installed definition has to be renewed. When its `config.json` cannot be read, it reports that and stops there. A home without profiles exits with code 1 and points at [`hydra init`](#init). Otherwise it prints the DNS servers the host uses (`scutil --dns`, or `/etc/resolv.conf` on Linux), then for each profile times a lookup of every DNS-wait host with the same command the hook uses, and lists each runner's hooks as `configured`, `missing` or `outdated` (run `hydra update`), `off`, or `set to another script`. A running runner whose `.env` changed after it started is marked `restart`, because the runner has not loaded the change yet. Each distinct host is looked up once, concurrently, however many profiles list it, and a lookup that hits its timeout says so.

For a home with profiles, `doctor` exits 1 when any check fails: missing or outdated job hooks, a private key file with the wrong owner or mode, or one that cannot be read, a program that a GitHub App needs and that is missing, an API root Hydra refuses, a service definition that starts a program that is gone, or a host that does not resolve while DNS wait is on. Warnings, such as other homes, a host that does not resolve while DNS wait is off, neither `dscacheutil` nor `getent` on `PATH`, hooks set to another script, a service definition of Hydra 2, a runner to restart, or a record with no runner in its directory, leave the exit code at 0. With `--json`, the report carries `home`, `ok`, `profiles`, `dnsServers` and a `checks` list of `{id, status, detail}` entries, one for each failure (`fail`) or warning (`warn`).

When `config.json` names [alert sinks](#alert-sinks), `doctor` lists them after the credentials. It checks each Discord secret file's owner and mode without reading it, names the API root from `HYDRA_DISCORD_API_URL` when it is set, or why it refuses that root, and reports a sink that Discord stopped and alerts that have waited over an hour for a sink. What it says about sinks is text only: it is not in the JSON document and does not change the exit code. Scripts ask [`hydra alerts --json`](#alerts).

### alerts

Bare `hydra alerts` shows where Hydra sends [alerts](#alert-sinks): each sink with a problem `hydra doctor` would report, the sinks Discord stopped and how many alerts wait for each sink. With `--json` it writes `sinks` (`name`, `description`, `problem`), `stopped` (`sink`, `at`, `status`, `detail`) and `queued` (`sink`, `count`); the same files always give the same document.

A sink name sets that sink:

- `hydra alerts discord --webhook-file <path>` sends alerts through a Discord webhook whose URL the file holds.
- `hydra alerts discord --bot-token-file <path> --channel-id <id>` posts them as a Discord bot, whose token the file holds, to the channel with that id.
- `hydra alerts command --argv <json>` runs a fixed command for each alert, given as a JSON array such as `'["/usr/local/bin/notify", "--from", "hydra"]'`.

Setting a sink checks the secret file's owner and mode and that it holds a webhook URL or a bot token, or that the command's program is an executable file, then writes the sink to `config.json` beside the other one and prints `sink` and `description`. It never prints a secret. Setting the Discord sink replaces the webhook or bot set before.

`hydra alerts --test` sends one test alert to each sink and prints, per sink, the HTTP status and Discord's message id, or the command's exit code; with `--json` it writes a `deliveries` list. It exits with code 1 when any sink did not take the alert. It writes nothing and leaves the [alert queue](#delivery) alone.

- `--sink <discord|command>` test only that sink; it needs `--test`

A sink flag without a sink name, a flag of the other sink, `--test` together with a sink name, or an unknown sink exits 2 and leaves `config.json` unchanged.

### init

`hydra init [url]` writes a profile to `config.json` in the [Hydra home](#hydra-home), creating the home with mode `0700` if it does not exist. The first profile, or the first one written while `config.json` names no default, becomes the default. Without a URL it asks for the profile name, the URL, the runners' base name, their number and their labels; without a terminal, or with `--json`, the URL is required. With a URL it asks nothing. It writes `osx` or `linux` for the host and refuses any other system.

- `-p, --profile` profile name (default: `main`); `list`, `remove` and `default` are refused with exit code 2, because `hydra profile <name>` cannot reach a profile of that name
- `-n, --name` base name for runners (default: `runner`); it must start with a letter or digit and hold only letters, digits, `.`, `_` and `-`, so a name such as `../x` or a blank name is refused with exit code 2
- `-c, --runners` number of runners (default: 1)
- `-l, --labels` comma-separated extra labels
- `-f, --force` overwrite an existing profile; the profile keeps its runners `directory`, so the runners it already has stay reachable

### start / stop

`hydra start [profile] [ids...]` launches each runner's `run.sh`, by its absolute path, as a detached background process and records its pid. A runner whose directory is missing, holds no `.runner` file or has no `run.sh` is reported and skipped; the others still start and the command exits 1. `hydra stop [profile] [ids...]` stops them at once, even a runner in the middle of a job: it first records them as stopped, then sends `SIGTERM` to the process group its `.pid` names and to the process group of every `run.sh` Hydra launched and every `Runner.Listener` and `Runner.Worker` running from the runner's directory, including one Hydra does not track, and waits, up to 30 seconds per runner, until `run.sh` and those processes have exited; only then does it delete the `.pid` file, and only if it still names the process it stopped. A runner that is still exiting after that is reported as `RunnerStillStopping`, still recorded as stopped, and the command exits 1. Omit the ids to target every runner in the profile; omit the profile to use the default. A runner id given twice is acted on once. An unknown profile or runner id exits 1 and lists the known profiles or the profile's runner ids.

`hydra start [profile] --create` first registers runners up to the target count and then starts every runner of the profile. It downloads the latest `actions/runner` release (once per version, shared across runners), registers runners named `<name>-1`, `<name>-2`, … and installs their [job hooks](#job-hooks). If the profile already has enough runners recorded, it registers none. `--count <n>` overrides the profile's `numberOfMachines` and needs `--create`; `--create` takes no runner ids, because it brings up the whole profile. Runners register in parallel, `--concurrency <n>` at a time (default 8). After the first failure it starts no more registrations, lets those in flight finish, keeps every runner that registered, starts none and exits 1 with `RunnersNotCreated`. With `--json` the document adds `create`, holding `created`, `failed` and the runner `version`. Plain `hydra start` never registers a runner, and on a profile without runners it exits 1 and points at `--create`.

Both commands work on `--concurrency <n>` runners at a time (default 8, at most 64), so a fleet of 32 does not start one by one. `start --wait` then polls GitHub until every runner it started shows `online`, for up to `--timeout <seconds>` (default 120), and exits 1 with the runners still missing in the `RunnersNotOnline` failure when the time runs out.

`start` records in `config.json` that a runner should be running (`desired: "running"`) and `stop` and `remove` that it should be stopped (`desired: "stopped"`), before they signal anything. The [supervisor](#supervise) acts on that record: it starts a runner that should be running and is not, and leaves a stopped one alone. It reads the record again just before it starts a runner, while it holds the runner's lock, so a `hydra stop` is never undone by a supervisor pass that began before it. A runner Hydra never started has no record and is left alone.

Hydra trusts a `.pid` file only when the process it names started when the file was written. A `.pid` naming a process that has exited, or a process that started later, as after a reboot that reused the pid, is stale: `status` does not report the runner as running, `stop` deletes the file without signalling anything, and `start` replaces it and launches the runner.

`start`, `stop` and the supervisor take a lock per runner (`.hydra.lock` in its directory) from reading the `.pid` to writing or signalling it, so two of them never launch a second `run.sh` for one runner. A lock whose holder has exited, or whose pid now belongs to a process that started after the lock was written, counts as abandoned; waiting more than 15 seconds for a live holder fails with `RunnerLocked`. Hydra removes an abandoned lock only while it holds a takeover guard (`.hydra.lock.break-<key>-<n>`) tied to that exact lock file and after reading the lock again, so a lock that replaced it is never removed. A guard whose holder has exited is passed by taking the next one rather than removed, and a guard never expires while its holder lives. A breaker killed after it removed the lock but before it released its guard leaves that `.hydra.lock.break-*` file behind; it holds nothing up, because a later lock has another key, and it can be deleted once no Hydra command runs. The supervisor's pid file is taken over the same way. A `run.sh` Hydra launched or a `Runner.Listener` that runs from the runner's directory without a `.pid` naming it, as after a `start` killed before it wrote the file, is adopted: `start` records its process group instead of launching another, also while that `run.sh` has not started its listener yet. A `run.sh` started by hand as `./run.sh`, or by a Hydra older than this one, shows only a relative path, so Hydra recognises it only once its listener runs. Listeners in more than one process group, or a listener whose `run.sh` has exited and left it without a live process group leader, make `start` fail with `RunnerUntracked` without launching anything; `hydra stop` stops them all.

Each runner starts with a minimal environment rather than the shell's: `HOME`, `PATH`, `SHELL`, `USER`, `LOGNAME`, `TERM`, `TMPDIR`, `TZ`, `LANG`, `LC_*` and the proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and their lowercase forms). Tokens and other secrets in the shell that runs `hydra start` never reach jobs. Put anything else a job needs in the runner's `.env`.

### status

`hydra status` lists every profile's runners with their state (`running` with pid, `registered`, or `unknown`). State is determined locally from pid liveness and the runner's `.runner` file; no API calls.

- `-g, --github` also lists the runners registered on GitHub for each organisation or repository the profiles use, and compares them with the runners in this home

With `--github`, each runner gets one line per organisation or repository. A runner in both places shows its local state, GitHub's status (`online` or `offline`, `idle` or `busy`) and its GitHub id. A runner only in this home is marked `not on GitHub`. A runner that `config.json` records but whose directory is gone or holds no `.runner` file is shown as `recorded, no runner here`, with its registration if GitHub still lists one. Such a registration is marked `stale` when [`hydra cleanup --registrations`](#registrations) would delete it, and `left alone` with the reasons otherwise. A registration that nothing in this home records is always `left alone`. Hydra matches a runner to its registration by the id in its `.runner` file, or in `config.json` once that file is gone, and by name when neither records an id. Every directory under a profile's `directory` counts as a runner of this home, even when `config.json` has no record of it and it has no `.runner` file yet. Profiles share one runners directory by default, so a recorded runner appears only under its own profile's organisation or repository, and a directory nothing records appears under the one its `.runner` file names; a directory without a usable `.runner` appears under every organisation or repository whose profiles use that runners directory. Each directory appears at most once per organisation or repository, and its name still protects registrations of that name everywhere. When another Hydra home's `config.json` cannot be read, `status --github` names it and marks nothing stale.

The summary line of each organisation or repository ends with how many of this home's runners are online and how many of those are busy, such as `2 online, 1 busy`; registrations that only GitHub knows belong to somebody else and are not counted. When every online runner of the scope is busy, the line adds `(all busy)`. In the `github` document with `--json`, each scope also has `load`, holding `online`, `busy`, `idle` and `offline` counts of this home's runners; the same `load` is on each scope of `cleanup --registrations --json`.

### logs

`hydra logs [id]` tails the newest job log (`Worker_*.log`) from the runner's `_diag` directory. If no job has run yet it falls back to the runner daemon log with a warning. The id can be omitted when there is exactly one runner.

- `-n, --lines` lines to tail, a positive whole number (default: 100)
- `-r, --runner` show the runner daemon log (`Runner_*.log`) instead of the job log
- `-l, --list` list available log files with timestamps and sizes

When more than one runner matches and no id is given, `logs` exits 2 and lists the ids.

### cleanup

`hydra cleanup` frees disk space. By default it prunes `_diag` log files older than 7 days (always keeping the newest runner and worker log per runner) and removes shared runner versions no runner's `externals` link points to (the newest installed version is always kept). `_work` holds job checkouts and caches, so it is never cleaned by default — pass `-w` explicitly. Runners that are currently running are skipped for `_work` cleanup and listed in the report: a runner counts as running when its `run.sh`, `Runner.Listener` or `Runner.Worker` appears in the process list, or when its `.pid` names a process that did not start after the file was written. A runner started by hand, or one whose `.pid` is missing or stale while its processes still run, is therefore skipped too. A runner whose `_work` is a symbolic link is left alone together with its target and named in the report (`linked` in JSON); the [workspace cleanup hook](#workspace-cleanup) clears each job's workspace while runners keep running.

- `-l, --logs` prune old `_diag` log files
- `-w, --work` delete `_work` contents of stopped runners
- `-s, --shared` remove unused shared runner versions
- `-r, --registrations` delete [stale GitHub registrations](#registrations) of runners this home no longer has
- `-d, --days` age threshold in days for log pruning (default: 7, or `cleanup.olderThanDays`)
- `-n, --dry-run` list what would be deleted with sizes, delete nothing
- `-y, --yes` clear `_work` and delete registrations without a confirmation prompt

Passing any of `-l`/`-w`/`-s`/`-r` cleans only those targets; with none, the targets come from the `cleanup` config section (default: logs and shared), which never includes registrations, so `hydra cleanup` without `-r` never contacts GitHub. Clearing `_work` asks for confirmation on a terminal; without a terminal, or with `--json`, it needs `--yes` (or `--dry-run`) and exits 2 otherwise.

A shared version counts as in use when the `externals` link of any directory under a profile's `directory` points at it, recorded or not, so a runner that `start --create` is still registering keeps its version. If Hydra cannot read a runners directory or an `externals` link, it keeps every shared version, reports why and exits 1.

#### Registrations

`hydra cleanup --registrations` deletes registrations that GitHub still lists for runners this home records but no longer has, for example after a runner directory was deleted by hand. It compares the runners as `status --github` does and deletes a registration, by its id, only when all of these hold:

- `config.json` records the runner under a profile that uses the same organisation or repository, and its directory is gone or holds no `.runner` file;
- the registration has the id the record holds, or its name when the record holds no id (Hydra records the id when it creates a runner);
- GitHub reports it `offline` and not busy;
- its name is `<name>-<n>`, where `<name>` is the runner name of a profile that uses the same organisation or repository;
- no other runner in this home uses that name, and no other Hydra home that [`hydra doctor`](#doctor) would list records a runner with it.

Everything else is reported and left alone: registrations that nothing in this home records, even when their name looks like one Hydra gives (runners of other hosts, homes or tools), online and busy runners, and runners in this home that GitHub does not list. Right before each delete Hydra checks that the runner's directory still holds no `.runner` file, then reads the registration again by id and keeps it if it has gone, changed its name, come online or started a job; GitHub itself refuses to delete a runner that is running a job. Hydra compares before it cleans anything else: any API error while listing stops the command before anything is deleted, locally or on GitHub.

When the `config.json` of another home cannot be read, Hydra names that home. If a registration that it would otherwise delete could belong to that home, the command fails with `RegistrationsBlocked` before anything is deleted, with or without `--dry-run`; if there is none, it goes on.

`--dry-run` lists what would be deleted and deletes nothing. Without `--dry-run` or `--yes`, deleting asks for confirmation on a terminal; without a terminal, or with `--json`, it exits 2 and names `--yes`. With `--json` the document adds `registrations`, holding `deleted` (`id`, `name`, `outcome`), `scopes` and `stale`. Listing and deleting registrations needs the same access as minting tokens; see [GitHub credentials](#github-credentials).

### update

`hydra update` checks the latest `actions/runner` release and swaps the binaries of every runner on an older version; idle runners that were running are stopped, updated and restarted. An update stages the new files in the runner's directory and swaps them in only when they are all there; when placing or swapping them fails, the old files go back, and a runner that was running is started again before the failure is reported. When an update was interrupted, or an old file could not be put back, the old files wait in `.hydra-update/old` inside the runner's directory; `hydra start` refuses such a runner, and the next `hydra update` restores the old version before it tries again. A running runner that is running a job (a `Runner.Worker` runs from its directory) is left on its version, so its job is not cancelled; run `hydra update` again once it is idle. A record whose directory is missing or holds no `.runner` file is skipped and never recreated; drop it with `hydra remove`. `update` carries on with the other runners and exits 1 when it skipped or failed any. It also rewrites every runner's [job hooks](#job-hooks) from its profile, including runners already on the latest version. The runner reads `.env` only when it starts, so when a running runner's hook settings change, `update` prints the `hydra stop` and `hydra start` commands that restart it instead of interrupting its job.

By default `update` works through the runners one at a time. `--batch <n>` restarts up to n idle runners at once and leaves the rest taking jobs. With `--wait`, it checks GitHub after each batch and goes on only when every runner it restarted shows `online`, for up to `--timeout <seconds>` (default 120). A batch that does not come back, or that GitHub cannot be asked about, stops the rollout of its profile: the remaining runners of that profile keep their current version and appear in the JSON `skipped` list with the reason `rollout-halted`, `halted` names the runners that did not return, and `update` exits 1 with the `RolloutHalted` failure. The runners of the other profiles are still updated. Fix the runners, then run `hydra update` again; it carries on with the ones still on an older version. Runners that were stopped are updated without a restart, so `--wait` does not wait for them.

### supervise

`hydra supervise` keeps the runners that should be running alive until it receives `SIGTERM` or `SIGINT`. One supervisor looks after every profile of a [home](#hydra-home); a second one for the same home refuses to start. Runners are separate processes, so stopping the supervisor leaves them running.

- every `--interval <seconds>` (default 15) it starts each runner recorded as `desired: "running"` whose process is gone. After a restart it waits 5 seconds before it tries that runner again, then 15 seconds, one minute and five minutes, and forgets the failures once the runner has stayed up for ten minutes. A runner that needs five restarts within 20 minutes is left alone for 30 minutes, and the supervisor raises a `runner-crash-loop` [alert](#alert-sinks) once
- every `--check-interval <minutes>` (default 5; 0 turns it off) it compares each running runner with what GitHub shows. A runner whose process runs but that GitHub has shown offline, or not listed, for `--offline-after <minutes>` (default 10) raises `runner-offline` and is restarted unless it is running a job
- every `--reconcile-interval <minutes>` (default 60; 0 turns it off) it deletes the stale registrations that [`hydra cleanup --registrations`](#registrations) would delete, with the same safeguards, and deletes nothing while the `config.json` of another home cannot be read
- a restart raises `runner-down`, and a runner it cannot start raises it with the reason; the [rate limits](#rate-limits) keep a bad night to a few messages
- when the alert queue cannot be used in a pass, because `alerts/queue.json` is damaged or unreadable or a sink cannot be set up (for example a refused `HYDRA_DISCORD_API_URL`), the pass still starts and checks the runners and reconciles registrations; it logs why alerts are unavailable, leaves the queue file untouched, and writes any alert it raises to the log. The same holds when the queue cannot be written, as on a full disk

`--once` looks once, acts and exits, for a cron job or a test. Output is one timestamped line per action on stdout. The supervisor reads `config.json` on every pass, so `hydra start`, `hydra stop` and `hydra remove` take effect without restarting it. Its pid file is `supervisor/.pid` in the home. A supervisor creates that file only if it does not exist, replaces it only when the process it names has exited, and deletes it on exit only if it still names itself, so two supervisors started at once never both run.

### service

`hydra service` runs the supervisor for you, so the fleet comes back after a reboot and after a crash.

- bare `hydra service` shows whether the service is installed and loaded, whether the supervisor runs, and which runners that should be running are not. It says when the installed definition has to be renewed; with `--json`, `definition` is `current`, `hydra-2` for one that Hydra 2 wrote, `broken` when the program it starts is gone, or `null` without one
- `hydra service install` writes the definition, adopts the runners that are running but have no recorded state (they become `desired: "running"`) and loads the service; without a terminal it needs `--yes`. When the service is installed already, its supervisor ends, for which Hydra waits up to a minute, and a new one starts with the new definition; the runners keep running. It refuses while a supervisor runs that you started yourself
- `hydra service install --dry-run` writes the definition it would install to stdout, or as `content` with `--json`, and writes and loads nothing. `--dry-run --daemon` gives a macOS LaunchDaemon that starts at boot, for you to review and install as root; `--daemon` without `--dry-run`, or off macOS, exits 2
- `hydra service uninstall` unloads and removes it; runners that are running keep running. When `systemctl --user disable --now` fails it keeps the file, and when `systemctl --user daemon-reload` fails after the file is gone it says so; both exit 1 with `ServiceCommandFailed`

On macOS the service is a LaunchAgent in `~/Library/LaunchAgents` with `RunAtLoad`, `KeepAlive` and `AbandonProcessGroup`, so it starts when you log in. On Linux it is a systemd user unit in `~/.config/systemd/user` with `Restart=always` and `KillMode=process`; run `loginctl enable-linger <user>` once as root to start it at boot without a login. The service runs `hydra supervise --home <home>` with the `HOME` and `PATH` of the shell that installed it, and with its `LANG`, `HYDRA_GITHUB_API_URL` and `HYDRA_DISCORD_API_URL` when they were set; install the service again after you change one of them. It logs to `supervisor/supervisor.log` in the home. It starts Hydra at the path where the npm package is installed, which an update of the package keeps; pnpm can keep each version at a path of its own, so run `hydra service install` again after an update with pnpm. The default home uses the label `org.r5nlabs.hydra`; any other home adds a short hash of its path, so two homes install two services.

### remove

`hydra remove [profile] [ids...]` stops the runners, deregisters them from GitHub, and deletes their directories. It first prints what it will do to each runner. For each registered runner it mints the removal token before it stops the runner, so a credentials or permission problem leaves the runner and its job running. Naming the ids removes just those runners. Removing every runner of a profile, by naming none, asks for confirmation on a terminal (the default answer is no); without a terminal, or with `--json`, it needs `--yes` and exits 2 otherwise.

- `-n, --dry-run` print the plan, change nothing
- `-y, --yes` remove every runner of the profile without a confirmation prompt

`remove`, `service install` and `service uninstall` refuse `--dry-run` together with `--yes` and exit 2; `cleanup` takes both as a dry run.

A runner whose directory holds no `.runner` file can still be registered. `remove` asks GitHub by the recorded id, or by name when no id is recorded, and keeps the record while GitHub still lists it, pointing to [`hydra cleanup --registrations`](#registrations); once GitHub no longer lists it, `remove` drops the record.

### profile

- bare `hydra profile` lists the profiles with URL, OS, and created/running counts; `hydra profile <name>` shows one of them in the same form
- `hydra profile <name> --default` makes it the default profile
- `hydra profile <name> --remove [--yes]` removes a profile; if it has runners, it stops and deregisters them first. It asks for confirmation on a terminal (the default answer is no); without a terminal, or with `--json`, it needs `--yes` and exits 2 otherwise.

`--default` and `--remove` each need a name and exclude each other, and `--yes` needs `--remove`. A profile named `list`, `remove` or `default` from an older `config.json` is reached with the option first, as in `hydra profile --default default`.

## Hydra home

Hydra keeps everything in one directory, the home, whichever directory it runs from:

| Path | Contents |
| --- | --- |
| `config.json` | profiles, Hydra's record of its runners, the cleanup settings and the alert sinks |
| `shared/github/<version>/` | one extracted runner release, shared by the runners |
| `runners/<id>/` | one directory per runner, where `hydra init` points new profiles |
| `supervisor/` | the supervisor's pid file and `supervisor.log` |
| `alerts/` | `queue.json`, the alerts waiting for a sink and the state of the rate limits (directory `0700`, file `0600`) |

The home is the first of:

1. `--home <path>`, anywhere on the command line;
2. the `HYDRA_HOME` environment variable;
3. `~/.hydra`.

The path must be absolute. Hydra refuses a relative one rather than resolving it against the working directory.

Every command reads `config.json` strictly. If the file cannot be read or is not valid JSON, if a profile lacks its `url`, `name`, `directory`, `os` or `provider`, if a runner record lacks its `id`, `profile` or `directory`, or if a known field has the wrong type, the command stops with exit code 1 and names the problem. An `alerts` section that breaks a rule in [alert sinks](#alert-sinks) stops every command the same way. The settings inside a profile's `jobHooks` are checked when a command installs or reports the hooks. Hydra never falls back to an empty configuration, so it cannot overwrite a damaged file or lose track of registered runners. `--help`, `--version` and `hydra completions` still work, and `hydra doctor` still lists the homes it finds before it reports the problem.

When the working directory holds a `.hydra` directory with a `config.json` that is not the home in use, and neither `--home` nor `HYDRA_HOME` selects a home, Hydra cannot tell which fleet you mean. Commands that change runners or the configuration (among them `init`, `start`, `stop`, `update`, `remove`, `cleanup`, `profile <name> --default`, `profile <name> --remove`, `alerts discord`, `alerts command`, `service install`, `service uninstall` and interactive mode) refuse to run and name both homes. Help, `--version`, removed commands and unknown commands work anywhere. `--help` prints help wherever it appears before `--`, so `hydra --help stop default` shows the options of `stop` and runs nothing. `status`, `logs`, bare `profile` and `profile <name>`, bare `service`, `service install --dry-run`, bare `alerts` and `alerts --test` run against the home in use and warn that they are ignoring the other one, and `hydra doctor` lists it. Once a home is selected explicitly, every command runs and warns about the ignored one.

### Upgrading from 0.12 or earlier

Hydra 0.12 and earlier kept the home in `.hydra` of the working directory, so each directory had its own fleet. A fleet created from your home directory is already at `~/.hydra` and needs no change. For a fleet created anywhere else, point Hydra at its directory, for example in your shell profile:

```sh
export HYDRA_HOME=/path/to/fleet/.hydra
```

Those versions wrote relative paths such as `.hydra/runners`. In a home named `.hydra`, Hydra resolves a relative `directory` against the directory that holds the home, which is the working directory the earlier version ran in, so the fleet works from any directory. In a home with any other name, a relative `directory` resolves against the home itself. A command that saves the profiles, such as `hydra init` or `hydra profile <name> --remove`, writes these paths as absolute ones; commands that change only runner records or the default profile leave them as they are. Leave the home where it is: registered runners and their `externals` links record absolute paths. With more than one fleet, run `hydra doctor` to list them and select each with `--home`.

## Configuration

`config.json` in the [Hydra home](#hydra-home). Hydra writes it. It holds the [profiles](#profiles) and Hydra's record of their runners, the [alert sinks](#alert-sinks) and the optional [GitHub credentials](#github-credentials).

### Profiles

The `profiles` section, which the profile commands and [`hydra doctor`](#doctor) read, is safe to edit by hand:

```json
{
  "defaultProfile": "main",
  "profiles": {
    "main": {
      "url": "https://github.com/owner/repo",
      "name": "runner",
      "numberOfMachines": 2,
      "labels": "macOS,ARM64",
      "directory": "/home/ci/.hydra/runners",
      "jobHooks": {
        "dns": {
          "enabled": true,
          "hosts": ["github.com", "api.github.com", "objects.githubusercontent.com", "pipelines.actions.githubusercontent.com"],
          "timeoutSeconds": 120
        },
        "workspaceCleanup": { "enabled": true, "keepToolCache": true }
      },
      "os": "osx",
      "provider": "github"
    }
  },
  "runners": []
}
```

`os` is `osx` or `linux` (detected by `hydra init`) and `provider` is `github`: Hydra supports only GitHub runners on macOS and Linux, and a `config.json` with another value fails to load, naming the key. `overwrite` and `run`, which Hydra 2.0 wrote, are accepted and ignored. An optional `runnerGroup` string is passed through to `config.sh --runnergroup`; runner groups only apply to organisation runners. The `runners` array is Hydra's record of what it created — leave it alone.

An optional `cleanup` section controls `hydra cleanup` and automatic cleanup:

```json
"cleanup": { "auto": true, "intervalHours": 24, "olderThanDays": 7, "targets": ["logs", "shared"] }
```

All fields are optional; the values above (with `auto: false`) are the defaults. With `auto` enabled, `hydra start` and `hydra update` run a cleanup afterwards whenever the last run is more than `intervalHours` ago. Automatic runs never prompt and only touch the configured `targets` — `work` only if you list it explicitly. Hydra records `lastRun` itself; leave it alone.

The `url` is either a repository URL (`https://github.com/owner/repo`) or an organisation URL (`https://github.com/org`). Repository URLs mint tokens from the repository endpoint and organisation URLs from the organisation endpoint; [GitHub credentials](#github-credentials) lists the access each needs.

## Alert sinks

Alerts tell the operator when a runner needs a person: a runner that exited and was restarted, one that kept exiting until Hydra stopped restarting it, one whose process runs while GitHub shows it offline, a sink that stopped, or an alert that has waited over an hour for a sink. The `alerts` section of `config.json` names the sinks, and [`hydra alerts discord` or `hydra alerts command`](#alerts) writes it:

```json
"alerts": {
  "discord": { "webhookFile": "/home/ci/.hydra/credentials/discord-webhook" },
  "command": { "argv": ["/usr/local/bin/notify", "--from", "hydra"] }
}
```

| Setting | Meaning |
| --- | --- |
| `discord.webhookFile` | Absolute path of a file holding a Discord webhook URL, `https://discord.com/api/webhooks/<id>/<token>` |
| `discord.botTokenFile` and `discord.channelId` | Absolute path of a file holding a Discord bot token, and the id of the channel the bot posts to, as a string of 16 to 20 digits. They replace `webhookFile` |
| `command.argv` | A program and its arguments, 1 to 32 strings of at most 1,024 characters without control characters, the first an absolute path |

The section must name at least one sink and nothing else. With both sinks, every alert goes to both.

### Discord

The webhook or bot token file holds one line and is a secret: it must be a regular file of at most 4,096 bytes, not a link, owned by the user running Hydra, with mode `0600`. Hydra reads it for each message and never prints, logs or puts its content in an error. Webhook messages go to the webhook's execute URL with `?wait=true`; bot messages go to `POST /channels/<id>/messages` with the token in the `Authorization` header. Every message sets `allowed_mentions` to `{"parse": []}`, so no alert can ping anyone, and puts the text in a code block, so nothing in it renders as a link or markup.

Discord's API root is `https://discord.com/api/v10`. `HYDRA_DISCORD_API_URL` replaces it, for example with a proxy; Hydra sends the webhook token or the bot token there. It refuses a root with credentials, a query or a fragment, and a plain `http` root unless the host is `127.0.0.1` or `[::1]`.

### Command

Hydra runs the command directly, without a shell, with the alert on standard input and only `PATH` (`/usr/bin:/bin:/usr/sbin:/sbin`) and `HOME` in its environment. Exit code 0 means delivered. Any other exit code, or a command still running after 30 seconds, which Hydra then kills, counts as a failed delivery to retry.

### Text

An alert is plain text of at most 1,500 characters in a fixed format: the reason code and what it means, the host, profile and runner, Hydra's own detail, how many times it happened since when, and the time:

```
[hydra] runner-crash-loop: a runner kept exiting and Hydra stopped restarting it
host mac-mini · profile ci · runner ci-7
detail 5 restarts in 20 minutes; left alone until 2026-01-01T12:30:00.000Z
time 2026-01-01T12:00:00Z
```

An alert that stands for several has a line such as `count 3 since 2026-01-01T11:47:00Z` before the time. Names keep letters, digits, `.`, `_` and `-`. The only word from GitHub in an alert is the status that it gives a runner, such as `offline`.

### Rate limits

- **Per reason:** one message per profile and reason in 15 minutes. Repeats in that time are counted, and the count goes out when the 15 minutes end, or with the next alert of that profile and reason.
- **Per sink:** at most 10 messages per sink in a 10-minute window, which starts with the sink's first message after the last window ended. Alerts beyond that wait for the window to end and then go out together as one digest, which names each reason and profile with its count.
- **Discord's limits:** when Discord reports no requests left in its bucket (`X-RateLimit-Remaining: 0`), Hydra waits `X-RateLimit-Reset-After` before the next request. A 429 waits for its `retry_after` and tries again, up to three attempts; a wait longer than 30 seconds goes back to the queue. A 401, 403 or 404 stops the sink at once, because Discord counts refused requests against a limit of its own and a deleted webhook stays deleted; the other sink hears about it. A stopped sink stays stopped until its settings or its secret file change.

### Delivery

Hydra keeps alerts in `alerts/` of the [Hydra home](#hydra-home) until a sink takes them, so they survive a restart. A failed delivery is retried after 30 seconds, then after twice as long each time, up to 30 minutes apart. While a failed alert waits for its retry, the other alerts for that sink wait too. Alerts are never dropped: once 100 wait for one sink, they are folded into one digest, which keeps the wait of the alerts in it. An alert that has waited over an hour is reported through the other sink and by `hydra doctor`. Alerts left for a sink removed from `config.json` stay in the queue, unreported, until that sink is set again. A damaged or unreadable `queue.json` is never overwritten, moved or deleted: the supervisor logs why alerts are unavailable on each pass and keeps supervising until the file is repaired.

## GitHub credentials

Hydra calls the GitHub REST API to read the latest runner release, to mint the short-lived registration and removal tokens that `config.sh` needs, and to list and delete runner registrations for `status --github`, `cleanup --registrations` and `remove`. The optional `credentials` section of `config.json` chooses how it authenticates:

| Mode | Token | Access needed for repository runners | Access needed for organisation runners |
| --- | --- | --- | --- |
| `gh` (default) | the operator's gh login, from `gh auth token --hostname github.com` | admin access to the repository | the `admin:org` scope |
| `app` | an installation token of a GitHub App | the Administration repository permission (read and write) | the Self-hosted runners organisation permission (read and write) |

```json
"credentials": {
  "mode": "app",
  "appId": 123456,
  "installationId": 7654321,
  "privateKeyPath": "/home/ci/.hydra/app.pem"
}
```

`appId` and `installationId` are positive integers and `privateKeyPath` is an absolute path. In `app` mode Hydra needs `openssl` and `curl` on `PATH`. It never reads the private key itself: when it needs a token, `openssl` signs a JWT with the key (RS256, valid for nine minutes), and Hydra exchanges the JWT for an installation token and keeps that token in memory, minting a new one five minutes before it expires. In `gh` mode it asks `gh` for the token once per command, keeps the answer in memory and calls the API through `gh api`; in `app` mode it calls the API through `curl`. Every profile a command touches shares those credentials. Hydra never writes a token to disk, to its config or to its output. An installation token GitHub refuses to mint, or an empty token, stops the command with a hint to check the App's id, installation id and key. It refuses a key that is not a regular file owned by the user running Hydra, or that its group or others can read or write (`chmod 600` fixes that).

API errors name the operation, the method, the path, the status and GitHub's message, with any token removed. Hydra retries server errors and network failures three times in all on requests that are safe to repeat, waiting 0.5 s and then 1 s. It waits out a rate limit of up to a minute and otherwise stops with the time the limit resets. It follows only next-page links beneath the API root, and redirects only in `gh` mode, where `gh` follows them without sending the token to another host.

`HYDRA_GITHUB_API_URL` replaces the API root, `https://api.github.com` by default, for example with a proxy. Hydra sends its tokens there. It refuses a root with credentials, a query or a fragment, and a plain `http` root unless the host is `127.0.0.1` or `[::1]`. In `gh` mode the token still comes from the `github.com` login, so point the variable only at a proxy you trust with it. Hydra checks the variable when it first calls GitHub, so commands that only touch local runners and files still run with a root it refuses, and `hydra doctor` prints the root in use or the reason it refuses it.

### Tokens and config.sh

Hydra hands the registration or removal token to `config.sh` in the `ACTIONS_RUNNER_INPUT_TOKEN` environment variable instead of `--token`, so the token never appears on a command line, which other users on the host can usually read with `ps`. The runner reads the variable and removes it from its own environment. While `config.sh` runs, its environment stays readable by the same user and by root (`ps -E` on macOS, `/proc/<pid>/environ` on Linux). A registration token expires after an hour.

## Job hooks

Hydra installs its own scripts as the runner's [job hooks](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts). The runner runs the job-started hook as a "Set up runner" step at the start of every job and the job-completed hook as a "Complete runner" step at the end, and fails the job when a hook exits non-zero. `hydra start --create` writes the scripts into `<runner>/hydra-hooks/` after registration, `hydra update` rewrites them from the profile, and both point the runner's `.env` at them (`ACTIONS_RUNNER_HOOK_JOB_STARTED` and `ACTIONS_RUNNER_HOOK_JOB_COMPLETED`). New profiles get the `jobHooks` section from `hydra init`, with both hooks on. Profiles without the section use the defaults below: the DNS wait is on and workspace cleanup stays off until you enable it.

While a hook is enabled Hydra owns its `.env` key and replaces any other value; the other `.env` lines are left alone. Disabling a hook removes Hydra's line and turns its script into a no-op, so runners that are still running keep finding it until they restart. Script changes apply from the next job; `.env` changes apply when the runner restarts.

### DNS wait

`jobHooks.dns` makes every job wait for DNS before it starts. The script looks up each host with `dscacheutil -q host -a name` (`getent hosts` where `dscacheutil` does not exist) and retries the unresolved ones every second. If it had to wait, it prints `::warning::DNS recovered after N s`. If the hosts do not all resolve within `timeoutSeconds`, it prints an `::error::` annotation naming them and exits 1, which fails the job before checkout. When neither lookup command exists it prints a warning and lets the job run.

| Setting | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Install the DNS wait hook |
| `hosts` | `github.com`, `api.github.com`, `objects.githubusercontent.com`, `pipelines.actions.githubusercontent.com` | Hosts that must all resolve |
| `timeoutSeconds` | `120` | Seconds to wait before failing the job |

The runner downloads a job's actions before it runs the job-started hook, so an outage at that moment still fails "Set up job"; the hook protects checkout and every step after it. The timeout is checked between lookup rounds, so a lookup that hangs can extend the wait.

### Workspace cleanup

`jobHooks.workspaceCleanup` removes what a job left in its runner's `_work` directory once the job has finished, whatever its result:

- the job's pipeline directory (`$RUNNER_WORKSPACE`, normally `_work/<repo>`), which holds its checkouts; the runner recreates it for the next job;
- the contents of `_work/_temp`, except the runner's own `_runner_file_commands` and `_github_workflow` files, which it still reads after the hook (the runner also empties `_temp` itself once the job ends);
- the contents of `_work/_tool` only when `keepToolCache` is `false`.

It keeps the runner's own state (`_actions`, `_PipelineMapping`, `_diag`, registration files and these hooks), the tool cache by default, and checkouts that earlier jobs left before the hook was installed; clear those once with `hydra cleanup --work` while the runners are stopped.

The script resolves every path physically and acts only on directories strictly inside its own runner's `_work`. It refuses, with a warning, a workspace that is unset, relative, a symlink leading out of `_work`, inside another runner, `_work` itself or one of the runner's `_` directories, and it refuses a `_work` or `_temp` that is itself a symlink. It never follows symlinks while deleting. It always exits 0, so a cleanup problem never fails a finished job; anything it could not remove is reported as a `::warning::` annotation.

| Setting | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false`; `true` in profiles created by `hydra init` | Install the cleanup hook |
| `keepToolCache` | `true` | Keep `_work/_tool` between jobs |

#### Residual risk

Hydra runners are plain processes that share one OS user, with no VM or container between jobs. The cleanup hook only resets the job's `_work` directories. A job can still leave processes running, change files elsewhere in the user's home directory (caches, Git and SSH configuration, keychains, `/tmp`), read or alter the other runners' directories, including their registration credentials, and affect the jobs that follow. Treat every runner on a host as one trust domain: restrict the runner group to private repositories you trust, do not run workflows from forks on it, and run anything less trusted on a host of its own.

## How it works

Runner binaries are downloaded once per version into `shared/github/<version>` in the home. Each runner directory under the profile's `directory`, `runners/<id>` in the home for new profiles, gets hardlinks for `bin`, a symlink for `externals`, and its own copies of the shell scripts, so ten runners cost roughly one copy of the runner distribution on disk. Start/stop is plain process management: a detached `bash run.sh` plus a pid file per runner.

Hydra starts other programs from `PATH`: `curl` downloads the runner and sends Discord alerts, `tar` unpacks the download, `bash` runs the runner's own `config.sh` and `run.sh`, and `ps` tells which processes belong to a runner. For GitHub it needs `gh`, or `openssl` and `curl` with a GitHub App; see [GitHub credentials](#github-credentials).

Hydra disables the runner's automatic updater when registering it; use `hydra update` to update the shared binaries. Failed downloads are discarded, and completed registrations and removals are saved as each runner finishes, so a later failure in the batch can be retried. Failed deregistrations preserve the runner's files and record. A failed download, extraction, registration or deregistration names the step, the runner and its URL and shows the last lines of the tool's output, with tokens removed.

Each command that changes runner records takes a lock (`runner-records.lock` in the home), reads `config.json` again and changes only those records, so two Hydra commands running at once do not lose each other's runners. A command waits up to ten seconds for the lock and then fails with `ConfigLocked`; a lock file that cannot be created or read fails with `ConfigError`. The lock of a command that died is broken at once, because the kernel drops the `flock` that the command held on the file, and the lock of a command that still runs is never broken. Hydra 2 holds no `flock`, so a lock of its commands counts as abandoned after a minute. A `.config.lock` directory left by an older Hydra is no longer used and can be deleted. Runner commands also check that a record's directory is still inside its profile's `directory` and refuse a runner whose directory moved, rather than acting on a different path.

## The npm package

`@r5n/hydra` holds a small `sh` launcher and installs one of `@r5n/hydra-darwin-arm64`, `@r5n/hydra-linux-x64` or `@r5n/hydra-linux-arm64` as an optional dependency. On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported. The launcher replaces itself with the program, so no Node process stays between you and Hydra, and a service manager sees the supervisor as its own process.

- When Hydra reports that its platform package is not installed, reinstall it without `--no-optional` or `--omit=optional`.
- npm refuses to install the package on Windows. On Intel Macs and where the platform package is missing, `hydra` exits 1 and names the supported platforms.
- Yarn Plug'n'Play is not supported.
- `dist/cli.js` in the package is there for the service definitions of Hydra 2, which start it with Bun; [upgrading](upgrading.md#from-21-to-30) says how to replace them.
