# Hydra (Blood) - Agent Guidelines

Hydra written in Blood: one package, namespace `hydra`, built to one native executable, laid out as [docs/blood-layout.md](../docs/blood-layout.md) says. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages.

`packages/hydra` stays the released Hydra until this one ships. Its code, tests, README and [docs/reference.md](../packages/hydra/docs/reference.md) are the specification: keep the features, `_tag`s, messages and JSON documents unless [docs/changes-from-ts.md](docs/changes-from-ts.md) lists the difference with its reason. Never change `packages/hydra` from this directory's tasks.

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
| `src/cli/` | `exec`, the version, and later the command line, help and suggestions |
| `src/domain/` | pure logic: the home and its paths, the strict `config.json` rules (`fields`, `config`, `alerts_config`), job hook settings, profile and runner rules, JSON helpers |
| `src/services/` | file-system work: loading and saving `config.json`, the records update, other homes, lock files |
| `src/services/github/` | the GitHub API: `client` (requests, retries, pages), `transport` (the `gh` and `curl` processes), `credentials` and `app_key` (tokens), `runners` |
| `src/platform/` | the processes Hydra starts: the `Child` service that gives them their environment |
| `src/testing/` | shared test helpers in `*_tests.blood` |
| `fixtures/typescript/` | what the TypeScript code gave, one file per test |

Every file uses `namespace hydra`; helpers shared by files are `priv fn`, which siblings see. Keep files under about 600 lines (1000 at most). Commands fail with a `clikit.Fault` carrying a specific `_tag`.

## Locks and records

A home may be used by the TypeScript Hydra and by this one at the same time, so every file in it keeps the TypeScript name, format and protocol.

- `config.json` changes one top-level key at a time through `set_config_key`, which holds `<file>.lock` beside the end of its symbolic links; the file's key order, unknown keys and mode survive.
- Runner records change only through `update_records` (`record_runner`, `set_desired_state`, `drop_runner_records`), which holds `runner-records.lock` in the home and reads `config.json` again meanwhile.
- `services/lock_file.blood` follows cli-core's `file-lock.ts` step by step: exclusive creation, staleness by age, a guard named after the exact file that was judged, a second look under the guard. Change neither the key nor the order of those steps, or the two versions break each other's locks.
- A Blood lock file also carries a `flock` and the mark that says so. Take the `flock` before the mark is written, and remove the file before the `flock` is dropped: whoever finds a mark without a `flock` breaks the lock at once.
- A lock still held after the wait fails `ConfigLocked`; a lock file that cannot be created or read fails `ConfigError`, never `ConfigLocked`.

## GitHub

- Every request is one `gh api --include` process, made by `github_request` or `github_list` over one `GitHub` value, which reads the API root and the token once. Make one per home and command and pass it on as `mut`.
- A request can fail with `GitHubApiError { message, status }` as well as with a `clikit.Fault`. Give the first a hint where the operation is known, or turn it into a fault with `api_fault`.
- A token reaches a process through its environment or standard input only, never through an argument: `ps` shows arguments to every user. Text from GitHub or gh goes through `scrub` before it is part of a message.
- gh sends its token under the scheme `token`, which GitHub refuses for a JWT, so `ask_with_curl` makes the one request that carries one.

## Tests

- Name every test with its area prefix: `home:`, `config:`, `lock:` and `github:` so far.
- `stand_in_programs` in `testing/programs_tests.blood` gives a test a `PATH` that holds only stand-ins for `gh` and `curl` and the real `openssl`; `answer_with` leaves what they print, `call_args` and `call_env` return what they were given. Pass that environment with `provide { Child.Fixed(vars) }`, so that no test can reach the real `gh`.
- What the stand-in `gh` prints for a scenario is a recording of the real one, which `scripts/record.sh` asks against a server on the loopback interface with an empty home; recording needs `gh`, `curl` and `openssl`.
- Pure rules are tested directly. File-system tests run under `provide { std.sys.Host }` in a `std.r#test.TempDir`; never read the real home, config or network. Lock timeouts run under `std.sys.Clock.Test`, whose `sleep` advances the clock at once, so a 10-second wait costs nothing; `hold` in `testing/harness_tests.blood` takes a lock as another command would. The virtual clock starts in 1970, so a file must be aged with `age` under that clock to look old. A test that needs a real other process holding a lock starts one with `spawn_perl` and waits for the file it writes with `appears`; `perl` must be on PATH.
- Behaviour that TypeScript defines is compared with a recording: `answer` in `testing/recording_tests.blood` returns what a query of `scripts/reference.ts` printed when `scripts/record.sh` last ran, so tests never need `packages/hydra`. Never edit a recording by hand and never record what the Blood code gave.
- Pin every bug fix with a test that fails without it.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept. `str.trim()` trims ASCII only; use `js_trim` where TypeScript used `trim()`.
- Closures cannot be stored in locals, and `catch` arms destructure the error (`std.sys.IoError { kind, path }`) rather than binding it.
- A JSON `null` is a present value: an optional setting holding `null` fails as TypeScript's checks do, while a missing key is absent.
