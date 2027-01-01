# Atlas - Agent Guidelines

Atlas is one Blood package, namespace `atlas`, built to one native executable. The root [AGENTS.md](../../AGENTS.md) still applies; this guide covers what is particular to atlas. User-facing behaviour belongs in [docs/atlas/reference.md](../../docs/atlas/reference.md), and in [README.md](README.md) what a new user needs. [docs/atlas/changes-from-ts.md](../../docs/atlas/changes-from-ts.md) lists what is different since 0.8, the last TypeScript line.

## Toolchain

| Task | Command |
|------|---------|
| Type check every Blood member | `~/.blood/bin/blood check` |
| Lint every member (must report no findings) | `~/.blood/bin/blood lint` |
| Build the binary | `cd pkg/atlas && ~/.blood/bin/blood build -o .build/atlas` |
| Run every test | `sh scripts/test.sh atlas` |
| Run one area | `sh scripts/test.sh atlas -k export:` |
| Syntax and std reference | `blood guide`, `blood guide std`, `blood guide list` |

- Atlas is a member of the repository's Blood workspace, beside the shared `clikit` library ([docs/blood-layout.md](../../docs/blood-layout.md)). Blood finds the root `workspace.blood` from any member directory, so `blood check` and `blood lint` here cover every member. Run `blood pkg fetch` once per checkout: atlas has no packages of its own, but every build reads the workspace's `package.lock`.
- The root `workspace.blood` pins `toolchain: "0.0.30"`; Blood refuses the field in a member's `package.blood`. Install exactly that release with `sh scripts/install-blood.sh` at the repository root, and move the pin, this guide and the archive digests in that script together: CI and the release workflow install Blood with it.
- `ffi: Ffi {}` wires std's own extern services (`std.sys.FsSys` and friends). Atlas declares no C symbols of its own.
- `sh scripts/test.sh atlas`, like every command here run at the root of the repository, builds `.build/atlas` and runs `blood test` with `ATLAS_BIN` naming it, passing its arguments on; set `BLOOD` to use another compiler path. Command tests spawn that binary, so always run tests through the script. It names `atlas`, because a bare `blood test` covers the whole workspace; clikit's own tests run with `sh scripts/test.sh clikit`.
- The compiler cache is in `~/.cache/blood` (`BLOOD_CACHE_DIR` moves it); `.blood/`, where releases before 0.0.23 kept it, and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- The ari checks for atlas tasks run `blood check`, `blood lint` and the script.

## Layout

[docs/blood-layout.md](../../docs/blood-layout.md) sets the folders. Every file is in `namespace atlas`, whatever folder it is in.

| File | Holds |
|------|-------|
| `src/main.blood` | `atlas.main`: provides `clikit.Sys.Live` and `Groups.Live` and calls `exec` |
| `src/cli/spec.blood` | the derived `std.cli` command line, `VERSION`, the hand-written option table, the retired paths, and `info()`, the one `clikit.Info` that describes atlas to the shell |
| `src/cli/app.blood` | `exec`: argument handling, dispatch, help and the `--help --json` document |
| `src/cli/suggest.blood` | the suggestions in global help |
| `src/commands/init.blood`, `profiles.blood`, `export.blood`, `check.blood` | one file per command |
| `src/commands/run/run.blood` | `atlas run`: environment, `PATH` lookup, terminal probe and the signal-forwarding loop |
| `src/domain/text.blood`, `paths.blood` | JavaScript white space, `~` expansion, path helpers |
| `src/domain/dotenv.blood` | dotenv parser and serialiser |
| `src/domain/config.blood`, `discovery.blood`, `resolve.blood` | schema, discovery and trust check, merging and resolution |
| `src/services/private_file.blood` | the 0600 temporary-file-then-link writer used by `init` and `export` |
| `src/platform/groups.blood` | the `atlas.Groups` service, which signals process groups |
| `src/**/*_tests.blood` | tests, beside what they test; `src/testing/harness_tests.blood` holds atlas's shared helpers and `src/testing/signal_harness_tests.blood` the signal ones |
| `npm/`, `release.conf` | npm packages and launcher, and the settings of the scripts that build, test and pack them |
| `docs/atlas/` at the root | the reference, the changes since 0.8, and [how a release works](../../docs/atlas/release.md) |

The pieces that every Blood CLI shares come from `clikit`: `Fault` and `Outcome` and how both are printed in text and JSON mode, the `Sys` service (working directory, euid, file owner, `fchmod`), the scan for `--json` and retired paths, usage error messages, the option tables (`Info`, `CommandDoc`, `OptionDoc`), the help and version documents, and the generic test helpers (`env_with`, `captured`, `spawn`, `doc_of`). Use them qualified, as in `clikit.fault(...)`, and never copy one into atlas.

Keep every file under 1000 lines. Commands return an `Outcome` or fail with a `Fault` carrying a specific `_tag`; only `exec` turns them into output and an exit code, and `main` returns that code. Messages and hints never include a configured value, a secret, or an operand the user typed, with two deliberate exceptions in `atlas run`: its start failures name the program (the command's first word, as typed), and an unknown option before the command is named when it is spelled like an option (`--watch`), never with a value.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:`, `dotenv:`, `config:`, `init:`, `profiles:`, `export:`, `check:`, and `run:cli`, `run:signal` and `run:terminal` for `atlas run`.
- Test in process through `exec` with substituted services, or spawn `.build/atlas` through `spawn_atlas`. Prefer the binary for anything that touches real file modes, owners or concurrency.
- In-process tests provide `std.sys.MemFs`, `std.sys.Env.Fixed(clikit.env_with(home, pairs))`, `std.sys.Random.Fixed`, `std.sys.Stdio.Capture` (inside `run_in`) and `clikit.Sys.Fixed(cwd, uid, owners)`, which reports `owners[path]` or `uid` for every other path. To make one operation fail, wrap `std.sys.Fs` in a test layer, as `RefuseRemove` in `export_tests.blood` does.
- Binary tests make a `std.r#test.TempDir`, give it a `home` directory and pass the environment explicitly: `spawn_atlas` replaces it with `HOME`, `PATH=/usr/bin:/bin` and the pairs given. Never read the real home directory, network or user config.
- Pin every bug fix with a test that fails without it.

## Packaging

`npm/` holds the four npm packages: `npm/atlas` (`@r5n/atlas`, whose `bin/atlas` is a POSIX `sh` launcher that `exec`s the program of the platform) and `npm/atlas-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. Each Linux package carries a glibc program and a static musl program. They are the members of the `atlas` release unit in `.sisyphus/config.json`, and [docs/atlas/release.md](../../docs/atlas/release.md) covers how it is built and published.

- Never edit a version by hand. `sis roll` writes it into the four manifests, the launcher's `optionalDependencies`, and every file in the unit's `versionFiles`: `version` in `package.blood` and `VERSION` in `src/cli/spec.blood`, which `atlas --version` prints. It refuses a unit whose files disagree.
- When one of those files moves, or another file starts to record the version, update `versionFiles` in the same change; `sh scripts/test.sh repository packaging` fails until you do.
- `CHANGELOG.md` here is sisyphus's changelog for `@r5n/atlas`; the entries up to the 0.8 line describe the TypeScript package that this one replaced.
- Every commit that touches a file in this directory releases the unit, with the bump that the commit's type gives.

The three scripts below stand in the root `scripts/`, which every Blood CLI shares, and `release.conf` here holds what they need to know about Atlas (its name, its budget and the files its launcher package takes from elsewhere).

| Script | Does |
| --- | --- |
| `sh scripts/build-release.sh atlas <out>` | builds the release binary for the host with the pinned Blood (`--release --opt s --lto full`; on Linux x64 with `BLOOD_CPU=generic`, for every x86-64 CPU) and fails above the `budget` of `release.conf`, 1.5 MB (1,572,864 bytes) |
| `sh scripts/build-release.sh atlas <out> --static` | builds the static musl program of the host's architecture on Linux only, with the same flags and budget |
| `sh scripts/launcher-test.sh atlas` | tests the launcher in npm, Bun and pnpm-like layouts with linked bins, the glibc and static program selection on glibc, musl, both and neither, and its errors for unsupported systems, a missing package or static program, and a program file that is empty or may not be started |
| `sh scripts/pack.sh atlas --dry-run` | stages the packages under `.build/npm/` from a host build and lists what `npm pack` would ship; on Linux the host build has both programs |
| `sh scripts/pack.sh atlas --binaries <dir> [--dry-run]` | the same from `atlas-<platform>` binaries; without `--dry-run` writes tarballs to `.build/npm/tarballs/` and needs all five, including the two static Linux programs |

Nothing here publishes. Keep the launcher POSIX `sh`, and never put a process between the caller and the binary: `atlas run`'s signal handling relies on Atlas having the launcher's PID.

## Signal and terminal tests

`src/commands/run/signal_tests.blood` (`run:signal`) and `src/commands/run/terminal_tests.blood` (`run:terminal`) spawn the real binary with real `sh` children; the helpers live in `src/testing/signal_harness_tests.blood`.

- The child is `RECORDER`, a POSIX `sh` script that traps one signal, appends its name to a log, and reports `pid ppid tty helper` in a ready file it renames into place. Tests wait for that file, never for a fixed time; only `quiet_period()` sleeps, to show that a signal was not delivered. Mode `once` exits 42 half a second after the first trap, so a second delivery in that window is logged twice.
- Without a terminal, `start_detached` spawns Atlas with `detached: true` (a new session, so no controlling terminal) and stdio on `/dev/null` and a log file; Atlas's PID is the spawned PID and, as a session leader, also its process group. Signal the PID with `send_pid` (`std.sys.Process.kill`) and the group with `send_group` (`std.sys.ProcSys.send_signal(-pgid)`, because `Process.kill` refuses groups).
- With a terminal, `under_script` runs Atlas under the system `script` (`script -q /dev/null ...` on macOS, `script -q -e -c '...' /dev/null` with util-linux), itself spawned detached. Atlas leads the pseudo-terminal's foreground group, so its PID, the recorder's `ppid`, is also the group to send a Ctrl-C to.
- The host's PID 1 must reap orphans: two tests wait for a subprocess that Atlas's command left behind to go away, and an unreaped orphan stays a zombie that `alive` still finds. GitHub's runners and a desktop are fine; run a container with `docker run --init`.
- Every test kills what it started before asserting: `observe` and the tests that drive Atlas by hand SIGKILL Atlas's or `script`'s group and every PID the ready file named (`kill_all`), so a failing assertion leaves nothing running.
- `reset_interrupts()` sets the test process's `SIGINT` and `SIGQUIT` to the default action before spawning, because a process started with them ignored passes that on and the recorder could not trap them. Tests that call it provide `std.sys.ProcSys` beside `std.sys.Host`.
- `run_watched` is also tested in process with `std.sys.Signals.Test`: open the watcher, `inject` a signal, then call it; `open_count()` shows that it closed the watcher. `NoGroups` and `FailingGroups(errno)` stand in for `atlas.Groups`.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept, returned or stored. A `str` literal constant passed to a parameter that keeps it needs `.clone()` too.
- `str.trim()` trims ASCII only. Trim configs, dotenv files, secret files and option values with `js_trim`, which also takes Unicode spaces and the byte order mark, as Atlas always has.
- Closures cannot be stored in locals; `catch` arms destructure the error rather than binding it.
- `std.sys.Stat` has no owner, so `clikit.Sys.Live` uses `std.sys.FsSys.lstat` with a `CStat`.
