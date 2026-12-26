# Hydra (Blood) - Agent Guidelines

Hydra, the fleet manager for self-hosted GitHub Actions runners, written in Blood: one package, namespace `hydra`, built to one native executable, laid out as [docs/blood-layout.md](../docs/blood-layout.md) says. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages. User-facing behaviour belongs in [README.md](README.md) and [docs/](docs).

It replaced a TypeScript package of the same name (up to 2.1.4), whose sources are in the history of `packages/hydra`. A home, a script and a service may still be used by both, so keep the features, `_tag`s, messages, JSON documents and files on disk; [docs/changes-from-ts.md](docs/changes-from-ts.md) lists every deliberate difference with its reason.

## Toolchain

| Task | Command |
|------|---------|
| Type check and lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Build the binary | `~/.blood/bin/blood build -o .build/hydra` |
| Run every test | `sh scripts/test.sh` |
| Run one area | `sh scripts/test.sh -k config:` |
| Record what TypeScript gives the tests | `sh scripts/record.sh <checkout> [-k config:]` |

- The Blood release is pinned once, as `toolchain` in the root `workspace.blood`; `package.blood` has no pin of its own. Run `bun install` and `~/.blood/bin/blood pkg fetch` once per checkout, and one `blood` command at a time.
- `scripts/test.sh` builds `.build/hydra` and runs `blood test hydra` with `HYDRA_BIN` naming the binary, passing its arguments on; set `BLOOD` to use another compiler path. Always run tests through the script.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- `clikit` (`../clikit`) supplies `Fault`, `usage_error`, the JSON and text writers and the platform service; use it instead of local copies.

## Layout

| Folder | Holds |
|------|-------|
| `src/main.blood` | `hydra.main`: calls `exec` with the process's arguments |
| `src/cli/` | the command line: `exec` (the way of one call), `commands` (the table of all commands) on `spec`, `request` and `words` (the parser), `help` and `doc` (the pages and the JSON document), `did_you_mean`, `suggest`, `menu` (`hydra -i`), `output` |
| `src/commands/` | one file per command, and what several share: `consent`, `runner_failures`, `provision`, `readiness`, `registrations`, `comparison`, `doctor_report` |
| `src/domain/` | pure logic: the home and its paths, the strict `config.json` rules (`fields`, `config`, `alerts_config`), job hook settings, profile and runner rules, the processes of a runner (`runner_processes`), the text and the limits of alerts, the job hook scripts and their lines in `.env`, JSON helpers |
| `src/services/` | file-system work: loading and saving `config.json`, the records update, other homes, lock files, and `dns` (what `doctor` asks this machine about hosts) |
| `src/services/github/` | the GitHub API: `client` (requests, retries, pages), `transport` (the `gh` and `curl` processes), `credentials` and `app_key` (tokens), `runners` |
| `src/services/runners/` | the runners of a profile: `download`, `registration` (create, record, remove), `runner_tree` (files, update), `start_stop`, `batch` (several at once), `job_hooks`, `listing`, `log_files`, `cleanup` |
| `src/services/reconcile/` | `fleet` compares the runners here with GitHub's, `stale` deletes registrations whose runner is gone |
| `src/services/supervisor/` | `supervise` (the loop, its signals, one pass), `tick` (runners that are down), `github_checks` (offline runners, stale registrations) |
| `src/services/alerts/` | `queue` (what waits, goes out or is held back), `store` (`queue.json`), `sinks`, `discord`, `command_sink`, `secret_file` |
| `src/services/host_service/` | the launchd or systemd service: `plan`, `install` (install, adopt, remove), `control` (`launchctl`, `systemctl`) |
| `src/platform/` | the processes Hydra starts (the `Child` service gives them their environment), the host's processes (`ps`, and the `Groups` service that signals and reaps), files other programs read |
| `src/testing/` | shared test helpers in `*_tests.blood` |
| `fixtures/typescript/` | what the TypeScript code gave, one file per test |

Every file uses `namespace hydra`; helpers shared by files are `priv fn`, which siblings see. Keep files under about 600 lines (1000 at most). Commands fail with a `clikit.Fault` carrying a specific `_tag`.

## Locks and records

A home may be used by the TypeScript Hydra and by this one at the same time, so every file in it keeps the TypeScript name, format and protocol.

- `config.json` changes one top-level key at a time through `set_config_key`, which holds `<file>.lock` beside the end of its symbolic links; the file's key order, unknown keys and mode survive.
- Runner records change only through `update_records` (`record_runner`, `set_desired_state`, `drop_runner_records`), which holds `runner-records.lock` in the home and reads `config.json` again meanwhile.
- `services/lock_file.blood` follows cli-core's `file-lock.ts` step by step: exclusive creation, staleness by age, a guard named after the exact file that was judged, a second look under the guard. Change neither the key nor the order of those steps, or the two versions break each other's locks.
- A Blood lock file also carries a `flock` and the mark that says so. Take the `flock` before the mark is written, and remove the file before the `flock` is dropped: whoever finds a mark without a `flock` breaks the lock at once.
- `services/lock_file.blood` holds every lock of Hydra and the only names of lock files; other files take and release locks through it. A runner's `.hydra.lock` (`acquire_runner_lock`) and the lock directory of a download (`acquire_download_lock`) have the TypeScript protocol alone, without a `flock`: the first names its holder by pid and is broken once that process is gone or is younger than the file.
- A lock still held after the wait fails `ConfigLocked`; a lock file that cannot be created or read fails `ConfigError`, never `ConfigLocked`.

## GitHub

- Every request is one process, made by `github_request` or `github_list` over one `GitHub` value, which reads the API root and the token once. Make one per home and command and pass it on as `mut`. With the gh login it is `gh api --include` (`ask_with_gh`), with a GitHub App `curl` (`ask_with_curl`), so a host with an App needs no `gh`, and one with the gh login needs no `openssl`. Keep it so: a test runs each mode on a `PATH` without the other's programs.
- `require_app_programs` fails when a GitHub App lacks `openssl` or `curl`. Call it before a command changes a file or asks GitHub anything.
- The README lists what each login needs on `PATH`; keep it true. The signing was tested with OpenSSL 3.5 and 4.1 and the LibreSSL 3.3 of macOS.
- A request can fail with `GitHubApiError { message, status }` as well as with a `clikit.Fault`. Give the first a hint where the operation is known, or turn it into a fault with `api_fault`.
- A token reaches a process through its environment or standard input only, never through an argument: `ps` shows arguments to every user. Text from GitHub or gh goes through `scrub` before it is part of a message.
- `ask_with_curl` never follows a redirect and reads no `.curlrc`; its headers, the token among them, are lines on its standard input.

## Runners

- `start_runner` and `stop_runner` hold the runner's lock while they read and write `.pid`. Never write or remove `.pid` without it, and remove it only while it holds the pid that was read (`remove_pid_file`).
- A pid proves nothing: signal a process group only when `list_processes` shows that it belongs to the runner's directory, or that the process did not start after `.pid` was written. Read the list once for each decision.
- `provision_runner` claims the directory with an exclusive `mkdir` before it asks for a token. `.runner` decides everything after that: without it the directory is removed again, with it the runner is recorded, also when a later step fails.
- The registration and removal tokens reach `config.sh` through `ACTIONS_RUNNER_INPUT_TOKEN` only, and `output_tail` takes the token out of what it prints.
- `remove_runner` asks for the token before it stops the runner, so a refusal leaves it running.
- One `Provider` and one `GitHub` value serve a command; both are `mut`, so commands that create several runners at once need one of each per task, or have to download first.
- `write_file` gives a new file the permission bits other programs give theirs. `std.sys.write_text` makes files private to the user.
- An exited child stays in the process table until it is reaped, so `ps` is asked for the state and `Z` is left out; a supervisor must call `Groups.reap` for the runners it started.

## Supervisor and service

- `<home>/supervisor/.pid` is the lock of the supervisor and holds its pid alone, as TypeScript writes it: `acquire_supervisor_lock` creates it by a hard link, refuses beside a live holder and replaces one whose process is gone or started after the file was written. Neither version may add anything to that file.
- A pass never fails the loop: what goes wrong is a line of the log, and the next pass tries again. The supervisor reads `config.json` afresh in every pass, and once more under the runner's lock before it starts a runner, so that a stop recorded meanwhile wins.
- Runners are sessions of their own and outlive the supervisor. Keep it so: `AbandonProcessGroup` and `KillMode=process` in the definitions say the same to launchd and systemd.
- `restart_policy` and `runner_comparison` are pure, and `supervise_pass` is one pass, so a test drives a supervisor pass by pass under the virtual clock.
- A definition names the launcher of the npm package (`lasting_program`), not the program that runs, because an update leaves the launcher at its path: see [Packaging](#packaging). `installed_definitions` reads the installed ones back, and `hydra service` and `hydra doctor` speak of one that Hydra 2 wrote or whose program is gone.
- `hydra service install` replaces a supervisor only when `is_run_by_service` proves that the installed service started it: the service manager names the supervisor's pid or, for a definition of Hydra 2, that of its parent. It refuses beside any other. Between stopping and loading it waits for the old supervisor, or launchd refuses the new definition.
- `launchctl` and `systemctl` are called by `ask_service_manager` alone, which looks them up on the `PATH` of the children. `scripts/test.sh` puts programs of these names that only fail first on `PATH`, and `scripts/reference-kit.ts` refuses to run without them; a service test takes its environment from `service_vars`, whose `guarded` refuses a `PATH` or `HOME` outside the directory for temporary files. Never call either program from a test or by hand, and never write below the real `~/Library/LaunchAgents` or `~/.config/systemd`.
- `std.tasks.for_n_bounded` runs up to 64 tasks at once, whatever the number of processors, because a waiting task gives its place away. Its tasks reach shareable services only (`Groups` is one); `stop_beside` shows how one gets its environment.

## Alerts

- `<home>/alerts/queue.json` holds all state of the alerts and is the TypeScript file, version 2. `state_in` is as strict as the TypeScript schema: a file it does not understand fails, and nothing overwrites it. The queue is opened at the start of a pass and saved after every alert raised and every message sent.
- A webhook URL is a secret as a whole, and so is a bot token. Both are read by `read_secret_file` for each message, reach `curl` as lines on its standard input, and are part of no argument, environment, failure, log or state. `post_message` never passes on what `curl` said, because it can repeat them: `curl_failure` words its exit code. Keep the test that plays a `curl` and a Discord repeating the secret.
- Discord is reached with `--proto =http,https` and without `--location`, and `HYDRA_DISCORD_API_URL` allows plain http on the loopback interface only.
- The command sink gets `HOME` and a fixed `PATH`, nothing else of the environment, and no shell. It ends after 30 seconds, and what it leaves behind holds Hydra up for one second at most.
- An alert that is sent stands for its kind for 15 minutes, and a sink takes ten messages in ten minutes. The rules are pure (`domain/alert_limits`, `domain/alert_text`).

## Command line

- `cli/commands.blood` is one table. The parser, the help pages, `--help --json`, the suggestions for a wrong word and the menu all read it, so a command or option exists once it stands there. To add one, add its `CommandSpec`, write `run_<name>(call: Call) -> Finished` in `src/commands/`, and add its arm to `dispatch` in `cli/exec.blood`. Retired paths are in the same file.
- Hydra has a parser of its own (`cli/words.blood`) instead of the `std.cli` that [docs/blood-layout.md](../docs/blood-layout.md) asks for: `std.cli` refuses `--wait=false` and `--no-wait`, which the TypeScript Hydra takes.
- `exec` picks the home before it runs a command: `--home`, then `HYDRA_HOME`, then `~/.hydra`. A command that changes something refuses to run beside another home in the working directory unless one was chosen; `only_reads` in `cli/request.blood` lists the commands that warn instead.
- A command returns `finished(doc)` with its JSON document, `finished_with(doc, text)` when text mode prints a report instead, and `ending_with` when it fails and still has a document. Progress goes through `say`, and what only text mode tells through `say_text`; both keep stdout free in JSON mode. Never write to stdout yourself.
- A command that ends with an exit code but no failure (`doctor`) sets it in the outcome. A wrong command line is a `clikit.usage_error`, exit code 2.
- Every question has an option that answers it. Ask through `has_consent`, which refuses where nobody can be asked.
- Work on several runners runs in `std.tasks.for_n_bounded(count, limit)`. A task gets its own copy of the `Provider` and the `GitHub` value and its environment from `surroundings`; download first and fetch the token first, so that no two tasks do. Collect the results by index, as they are done in any order.

## Tests

- Name every test with its area prefix: `home:`, `config:`, `lock:`, `github:`, `runner:`, `supervise:`, `reconcile:`, `service:`, `alert:`, `cli:` (parser, help, homes) and `command:` (what a command does).
- `stand_in_programs` in `testing/programs_tests.blood` gives a test a `PATH` that holds only stand-ins for `gh` and `curl` and the real `openssl`; `answer_with` leaves what they print, `call_args` and `call_env` return what they were given. Pass that environment with `provide { Child.Fixed(vars) }`, so that no test can reach the real `gh`.
- `testing/fleet_tests.blood` has a runner that a script plays (`plant_runner`), processes with a chosen name (`spawn_named`) and `end_group`, which ends a process group only when its leader names the test's directory. The scripts also end by themselves once that directory is gone. End what a test started before its asserts: a failing assert skips what follows.
- `testing/site_tests.blood` builds a whole home with a packed release and stand-ins for `gh`, `curl` and `config.sh`, runs commands in it (`run_site`) and prints every request, call, record and file, in the format of `scripts/reference-runners.ts`.
- `testing/passes_tests.blood` plays a supervisor over such a home (`run_passes`): steps change the home, the processes or what GitHub answers, and `pass <ms>` makes a pass at that time. `scripts/reference-supervisor.ts` does the same with the TypeScript one, and `runCli` there runs a whole TypeScript command.
- `testing/alerts_tests.blood` plays a queue through a course of steps (`run_alert_course`) with a stand-in `curl` that prints what the real one printed for the same answers. The secrets in it are made up, and `hidden` takes them out of whatever is compared with a recording; no recording may hold one.
- `testing/shell_tests.blood` runs the built program through a course of command lines and steps (`assert_course`) and compares every exit code, stream, request, call and record with what TypeScript did in the same site (`scripts/reference-cli.ts`). What differs is left whole in `.build/differing`. Runners that are handled at the same time are compared with `unordered`, and a course with a `platform` compares Blood on that platform only; its recording can be made on either.
- `scripts/reference-network.ts` is loaded into every TypeScript process of a recording and refuses a `fetch` to anything but the loopback interface. A new way out of the process needs a stand-in in `build_shell_site`: `doctor` alone starts `dscacheutil`, `getent` and `scutil`.
- `commands/questions_tests.blood` answers questions on a terminal that `clikit.run_on_terminal` opens; what they expect is written by hand.
- Never run the built program by hand without a temporary `HOME`: even `--help` looks at the home.
- Threads (`std.tasks.par_map`) cannot use `std.sys.Env`, `Child` or `clikit.Sys` of the test: provide `std.sys.Env.Fixed`, `Child.Fixed` and `clikit.Sys.Fixed` inside.
- What the stand-in `gh` prints for a scenario is a recording of the real one, which `scripts/record.sh` asks against a server on the loopback interface with an empty home; recording needs `gh`, `curl` and `openssl`.
- Pure rules are tested directly. File-system tests run under `provide { std.sys.Host }` in a `std.r#test.TempDir`; never read the real home, config or network. Lock timeouts run under `std.sys.Clock.Test`, whose `sleep` advances the clock at once, so a 10-second wait costs nothing; `hold` in `testing/harness_tests.blood` takes a lock as another command would. The virtual clock starts in 1970, so a file must be aged with `age` under that clock to look old. A test that needs a real other process holding a lock starts one with `spawn_perl` and waits for the file it writes with `appears`; `perl` must be on PATH. `appears` says that a file is there, not that it is complete: before a test reads such a file, wait for its last line, or let the writer rename it into place.
- Behaviour that TypeScript defines is compared with a recording: `answer` in `testing/recording_tests.blood` returns what a query of `scripts/reference.ts`, `scripts/reference-runners.ts`, `scripts/reference-supervisor.ts`, `scripts/reference-alerts.ts` or `scripts/reference-cli.ts` printed when `scripts/record.sh` last ran, so tests need no TypeScript code. Never edit a recording by hand and never record what the Blood code gave.
- Pin every bug fix with a test that fails without it.

- **Record** with `sh hydra/scripts/record.sh <checkout> [-k <area>:]`, where `<checkout>` is a checkout of a commit that still has the TypeScript `packages/hydra`, such as the tag `@r5n/hydra@2.1.4`, with its dependencies installed. Read the diff of `fixtures/typescript` before you commit it.

## Packaging

`npm/` holds the four npm packages, as [atlas](../atlas/AGENTS.md#packaging) has them: `npm/hydra` (`@r5n/hydra`, a POSIX `sh` launcher) and `npm/hydra-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. `scripts/build-release.sh`, `scripts/launcher-test.sh` and `scripts/pack.sh` call the shared scripts in `tools/blood/` with the settings in `release.conf`; the release binary has a budget of 2 MB (2,097,152 bytes). They are the members of the `hydra` release unit in `.sisyphus/config.json`, and [atlas's release guide](../atlas/docs/release.md) covers what the Blood CLIs share: the packages, the binaries and the publication. Nobody publishes them by hand.

- `npm/hydra/service-entry.js` ships as `dist/cli.js`, the path that every service definition of Hydra 2 starts with Bun. Never drop or move it: without it an update leaves those runners without a supervisor, and nobody is told. It has no dependencies, runs on every Bun that 2.x supported (1.2.20 and later) and on Node.js, and only starts the launcher, passes signals on and ends as Hydra ended. `sh scripts/entry-test.sh <runtime>...` tests it with a stand-in.
- `sh scripts/upgrade-test.sh [<release binary>]` packs the packages, serves them from a registry on the loopback address, and updates a stand-in for Hydra 2 to them with `bun add -g` and with `npm install -g`. It then starts the supervisor by the definition that TypeScript wrote (the recording), stops it with `SIGTERM`, renews the service and starts it by the new definition, while a stand-in runner keeps running. Stand-ins take the place of the service managers, `gh` and `curl`.
- The launcher's path stays valid over updates, that of the platform package need not: npm nests it, Bun hoists it, and pnpm has the version in it. The launcher `exec`s the program, so the service manager's pid is the supervisor's.
- The version is in `package.blood`, `src/cli/version.blood` and every manifest under `npm/`. Sisyphus writes it on release; never change it by hand. When another file starts to record it, add the file to `versionFiles` in the same change: `tools/scripts/repository-units.test.ts` fails until you do.
- `CHANGELOG.md` is Hydra's changelog for `@r5n/hydra`; the entries up to 2.1.4 describe the TypeScript package. Every commit that touches a file in this directory releases the unit, with the bump that the commit's type gives.
- `packages/hydra/schema.json` stays and refers to `schema.json` here, because configs name that address.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept. `str.trim()` trims ASCII only; use `js_trim` where TypeScript used `trim()`.
- Closures cannot be stored in locals, and `catch` arms destructure the error (`std.sys.IoError { kind, path }`) rather than binding it.
- A JSON `null` is a present value: an optional setting holding `null` fails as TypeScript's checks do, while a missing key is absent.
