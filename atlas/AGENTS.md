# Atlas (Blood) - Agent Guidelines

Atlas written in Blood: one package, namespace `atlas`, built to one native executable. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages. User-facing behaviour belongs in [README.md](README.md).

## Toolchain

| Task | Command |
|------|---------|
| Type check every Blood member | `~/.blood/bin/blood check` |
| Lint every member (must report no findings) | `~/.blood/bin/blood lint` |
| Build the binary | `~/.blood/bin/blood build -o .build/atlas` |
| Run every test | `sh scripts/test.sh` |
| Run one area | `sh scripts/test.sh -k export:` |
| Syntax and std reference | `blood guide`, `blood guide std`, `blood guide list` |

- Atlas is a member of the repository's Blood workspace, beside the shared `clikit` library ([docs/blood-layout.md](../docs/blood-layout.md)). Blood finds the root `workspace.blood` from any member directory, so `blood check` and `blood lint` here cover every member.
- The root `workspace.blood` pins `toolchain: "0.0.19"`; Blood refuses the field in a member's `package.blood`. Install exactly that release, and move the pin, this guide and the archive digests in `tools/github/blood/install.sh` together: CI's `Blood` job (macOS arm64, Linux x64, Linux arm64) and `Ariadne Verify` install Blood through that action.
- `ffi: Ffi {}` wires std's own extern services (`std.sys.FsSys` and friends). Atlas declares no C symbols of its own.
- `scripts/test.sh` builds `.build/atlas` and runs `blood test` with `ATLAS_BIN` naming it, passing its arguments on; set `BLOOD` to use another compiler path. Command tests spawn that binary, so always run tests through the script. A bare `blood test` covers the whole workspace, so the script runs clikit's tests too.
- `.blood/` (compiler cache) and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- `tsconfig` and `bun check` do not read this directory; Biome reads only the package.json files under `npm/`. The ari checks for atlas tasks run `blood check`, `blood lint` and the script.

## Layout

| File | Holds |
|------|-------|
| `main.blood` | `atlas.main`: provides `Sys.Live` and `Groups.Live` and calls `exec` |
| `app.blood` | argument handling, dispatch, help and `--help --json` documents |
| `cli.blood` | the derived `std.cli` command line, the hand-written option table, the pre-scan for `--json` and retired paths, usage error messages |
| `out.blood`, `fault.blood` | `Outcome`, `Fault` and how both are printed in text and JSON mode |
| `sys.blood` | the `atlas.Sys` service: working directory, euid, file owner, `fchmod` |
| `text.blood`, `paths.blood` | JavaScript white space, `~` expansion, path helpers |
| `dotenv.blood` | dotenv parser and serialiser |
| `config.blood`, `discovery.blood`, `resolve.blood` | schema, discovery and trust check, merging and resolution |
| `private_file.blood` | the 0600 temporary-file-then-link writer used by `init` and `export` |
| `init.blood`, `profiles.blood`, `export.blood`, `suggest.blood` | one file per command, plus help suggestions |
| `run.blood` | `atlas run`: environment, `PATH` lookup, terminal probe, the signal-forwarding loop and the `atlas.Groups` service |
| `*_tests.blood` | tests; `harness_tests.blood` holds the shared helpers and `run_harness_tests.blood` the signal ones |
| `npm/`, `scripts/`, `docs/release.md` | npm packages and launcher, build, test and pack scripts, how a release works |

Keep every file under 1000 lines. Commands return an `Outcome` or fail with a `Fault` carrying a specific `_tag`; only `exec` turns them into output and an exit code, and `main` returns that code. Messages and hints never include a configured value, a secret, or an operand the user typed, with two deliberate exceptions in `atlas run`: its start failures name the program (the command's first word, as typed), and an unknown option before the command is named when it is spelled like an option (`--watch`), never with a value.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:`, `dotenv:`, `config:`, `init:`, `profiles:`, `export:`, and `run:cli`, `run:signal` and `run:terminal` for `atlas run`.
- Test in process through `exec` with substituted services, or spawn `.build/atlas` through `spawn_atlas`. Prefer the binary for anything that touches real file modes, owners or concurrency.
- In-process tests provide `std.sys.MemFs`, `std.sys.Env.Fixed(env_with(home, pairs))`, `std.sys.Random.Fixed`, `std.sys.Stdio.Capture` (inside `run_in`) and `Sys.Fixed(cwd, uid, owners)`, which reports `owners[path]` or `uid` for every other path. To make one operation fail, wrap `std.sys.Fs` in a test layer, as `RefuseRemove` in `export_tests.blood` does.
- Binary tests make a `std.r#test.TempDir`, give it a `home` directory and pass the environment explicitly: `spawn_atlas` replaces it with `HOME`, `PATH=/usr/bin:/bin` and the pairs given. Never read the real home directory, network or user config.
- Pin every bug fix with a test that fails without it.

## Packaging

`npm/` holds the four npm packages: `npm/atlas` (`@r5n/atlas`, whose `bin/atlas` is a POSIX `sh` launcher that `exec`s the platform binary) and `npm/atlas-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. They are the members of the `atlas` release unit in `.sisyphus/config.json`, and [docs/release.md](docs/release.md) covers how it is built and published.

- Never edit a version by hand. `sis roll` writes it into the four manifests, the launcher's `optionalDependencies`, and every file in the unit's `versionFiles`: `version` in `package.blood` and `VERSION` in `cli.blood`, which `atlas --version` prints. It refuses a unit whose files disagree.
- When one of those files moves, or another file starts to record the version, update `versionFiles` in the same change; `tools/scripts/repository-units.test.ts` fails until you do.
- `CHANGELOG.md` here is sisyphus's changelog for `@r5n/atlas`; the entries up to the 0.8 line describe the TypeScript package that this one replaced.
- Every commit that touches a file in this directory releases the unit, with the bump that the commit's type gives.

| Script | Does |
| --- | --- |
| `sh scripts/build-release.sh <out>` | builds the release binary for the host with the pinned Blood (`--release --opt z --lto full`; on Linux x64 with `BLOOD_CPU=generic`, for every x86-64 CPU) and fails above the 1.5 MB budget (1,572,864 bytes) |
| `sh scripts/launcher-test.sh` | tests the launcher in npm, Bun and pnpm-like layouts with linked bins, and its errors for unsupported systems and a missing glibc loader or package |
| `sh scripts/pack.sh --dry-run` | stages the packages under `.build/npm/` from a host build and lists what `npm pack` would ship |
| `sh scripts/pack.sh --binaries <dir> [--dry-run]` | the same from `atlas-<platform>` binaries; without `--dry-run` writes tarballs to `.build/npm/tarballs/` and needs all three |

Nothing here publishes. Keep the launcher POSIX `sh`, and never put a process between the caller and the binary: `atlas run`'s signal handling relies on Atlas having the launcher's PID.

## Signal and terminal tests

`run_signal_tests.blood` (`run:signal`) and `run_terminal_tests.blood` (`run:terminal`) spawn the real binary with real `sh` children; the helpers live in `run_harness_tests.blood`.

- The child is `RECORDER`, a POSIX `sh` script that traps one signal, appends its name to a log, and reports `pid ppid tty helper` in a ready file it renames into place. Tests wait for that file, never for a fixed time; only `quiet_period()` sleeps, to show that a signal was not delivered. Mode `once` exits 42 half a second after the first trap, so a second delivery in that window is logged twice.
- Without a terminal, `start_detached` spawns Atlas with `detached: true` (a new session, so no controlling terminal) and stdio on `/dev/null` and a log file; Atlas's PID is the spawned PID and, as a session leader, also its process group. Signal the PID with `send_pid` (`std.sys.Process.kill`) and the group with `send_group` (`std.sys.ProcSys.send_signal(-pgid)`, because `Process.kill` refuses groups).
- With a terminal, `under_script` runs Atlas under the system `script` (`script -q /dev/null ...` on macOS, `script -q -e -c '...' /dev/null` with util-linux), itself spawned detached. Atlas leads the pseudo-terminal's foreground group, so its PID, the recorder's `ppid`, is also the group to send a Ctrl-C to.
- The host's PID 1 must reap orphans: two tests wait for a subprocess that Atlas's command left behind to go away, and an unreaped orphan stays a zombie that `alive` still finds. GitHub's runners and a desktop are fine; run a container with `docker run --init`.
- Every test kills what it started before asserting: `observe` and the tests that drive Atlas by hand SIGKILL Atlas's or `script`'s group and every PID the ready file named (`kill_all`), so a failing assertion leaves nothing running.
- `reset_interrupts()` sets the test process's `SIGINT` and `SIGQUIT` to the default action before spawning, because a process started with them ignored passes that on and the recorder could not trap them. Tests that call it provide `std.sys.ProcSys` beside `std.sys.Host`.
- `run_watched` is also tested in process with `std.sys.Signals.Test`: open the watcher, `inject` a signal, then call it; `open_count()` shows that it closed the watcher. `NoGroups` and `FailingGroups(errno)` stand in for `atlas.Groups`.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept, returned or stored. A `str` literal constant passed to a parameter that keeps it needs `.clone()` too.
- `str.trim()` trims ASCII only. Use `js_trim` wherever 0.8 used JavaScript's `trim()`.
- Closures cannot be stored in locals; `catch` arms destructure the error rather than binding it.
- `std.sys.Stat` has no owner, so `Sys.Live` uses `std.sys.FsSys.lstat` with a `CStat`.
