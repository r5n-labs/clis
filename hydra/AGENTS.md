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

- The Blood release is pinned once, as `toolchain` in the root `workspace.blood`; `package.blood` has no pin of its own. A newer local Blood refuses an older pin, so run it as `BLOOD_TOOLCHAIN=0.0.19 ~/.blood/bin/blood ...` when it is not the pinned release.
- `scripts/test.sh` builds `.build/hydra` and runs `blood test hydra` with `HYDRA_BIN` naming the binary, passing its arguments on; set `BLOOD` to use another compiler path. Always run tests through the script.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- `clikit` (`../clikit`) supplies `Fault`, `usage_error`, the JSON and text writers and the platform service; use it instead of local copies.

## Layout

| Folder | Holds |
|------|-------|
| `src/main.blood` | `hydra.main`: calls `exec` with the process's arguments |
| `src/cli/` | `exec`, the version, and later the command line, help and suggestions |
| `src/domain/` | pure logic: the home and its paths, the strict `config.json` rules (`fields`, `config`, `alerts_config`), job hook settings, profile and runner rules, JSON helpers |
| `src/services/` | file-system work: loading and saving `config.json`, the records update, other homes, the `flock` helper |
| `src/testing/` | shared test helpers in `*_tests.blood` |

Every file uses `namespace hydra`; helpers shared by files are `priv fn`, which siblings see. Keep files under about 600 lines (1000 at most). Commands fail with a `clikit.Fault` carrying a specific `_tag`.

## Locks and records

- `config.json` changes one top-level key at a time through `set_config_key`, under an exclusive `flock` on `<file>.lock` beside the end of its symbolic links; the file's key order, unknown keys and mode survive.
- Runner records change only through `update_records` (`record_runner`, `set_desired_state`, `drop_runner_records`), which holds `runner-records.lock` in the home and reads `config.json` again inside it.
- Every lock is a `flock` on a file that is never removed, taken by `acquire_lock`: a holder that dies releases it, so there is no stale-lock takeover. An existing lock file is opened read-only (`flock` needs no write access) and a missing one created. After locking, the name must still be the locked file, or the lock is taken again after the poll interval; once held, the file's modification time is set to now for the TypeScript Hydra's staleness rule.
- A lock still held after the wait fails `ConfigLocked`; a lock file that cannot be opened or locked fails `ConfigError`, never `ConfigLocked`.

## Tests

- Name every test with its area prefix: `home:` and `config:` so far.
- Pure rules are tested directly. File-system tests run under `provide { std.sys.Host }` in a `std.r#test.TempDir`; never read the real home, config or network. Lock timeouts run under `std.sys.Clock.Test`, whose `sleep` advances the clock at once, so a 10-second wait costs nothing; `hold` in `testing/harness_tests.blood` takes a lock through its own descriptor as another process would. A test that needs a real other process holding a lock starts one with `spawn_perl` and waits for the file it writes with `appears`; `perl` must be on PATH.
- Pin every bug fix with a test that fails without it.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept. `str.trim()` trims ASCII only; use `js_trim` where TypeScript used `trim()`.
- Closures cannot be stored in locals, and `catch` arms destructure the error (`std.sys.IoError { kind, path }`) rather than binding it.
- A JSON `null` is a present value: an optional setting holding `null` fails as TypeScript's checks do, while a missing key is absent.
