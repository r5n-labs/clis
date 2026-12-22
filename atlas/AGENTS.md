# Atlas (Blood) - Agent Guidelines

Atlas written in Blood: one package, namespace `atlas`, built to one native executable. The root [AGENTS.md](../AGENTS.md) still applies; this guide covers what differs from the TypeScript packages. User-facing behaviour belongs in [README.md](README.md).

## Toolchain

| Task | Command |
|------|---------|
| Type check | `~/.blood/bin/blood check` |
| Lint (must report no findings) | `~/.blood/bin/blood lint` |
| Build the binary | `~/.blood/bin/blood build -o .build/atlas` |
| Run every test | `sh scripts/test.sh` |
| Run one area | `sh scripts/test.sh -k export:` |
| Syntax and std reference | `blood guide`, `blood guide std`, `blood guide list` |

- `package.blood` pins `toolchain: "0.0.19"`. Install exactly that release, and move the pin and this guide together.
- `ffi: Ffi {}` wires std's own extern services (`std.sys.FsSys` and friends). Atlas declares no C symbols of its own.
- `scripts/test.sh` builds `.build/atlas` and runs `blood test` with `ATLAS_BIN` naming it, passing its arguments on; set `BLOOD` to use another compiler path. Command tests spawn that binary, so always run tests through the script.
- `.blood/` (compiler cache) and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- Biome, `tsconfig` and `bun check` do not read this directory. The ari checks for atlas tasks run `blood check`, `blood lint` and the script.

## Layout

| File | Holds |
|------|-------|
| `main.blood` | `atlas.main`: provides `Sys.Live` and calls `exec` |
| `app.blood` | argument handling, dispatch, help and `--help --json` documents |
| `cli.blood` | the derived `std.cli` command line, the hand-written option table, the pre-scan for `--json` and retired paths, usage error messages |
| `out.blood`, `fault.blood` | `Outcome`, `Fault` and how both are printed in text and JSON mode |
| `sys.blood` | the `atlas.Sys` service: working directory, euid, file owner, `fchmod` |
| `text.blood`, `paths.blood` | JavaScript white space, `~` expansion, path helpers |
| `dotenv.blood` | dotenv parser and serialiser |
| `config.blood`, `discovery.blood`, `resolve.blood` | schema, discovery and trust check, merging and resolution |
| `private_file.blood` | the 0600 temporary-file-then-link writer used by `init` and `export` |
| `init.blood`, `profiles.blood`, `export.blood`, `suggest.blood` | one file per command, plus help suggestions |
| `*_tests.blood` | tests; `harness_tests.blood` holds the shared helpers |

Keep every file under 1000 lines. Commands return an `Outcome` or fail with a `Fault` carrying a specific `_tag`; only `exec` turns them into output and an exit code, and `main` returns that code. Messages and hints never include a configured value, a secret, or an operand the user typed.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:`, `dotenv:`, `config:`, `init:`, `profiles:`, `export:` (and `run:` for `atlas run`).
- Test in process through `exec` with substituted services, or spawn `.build/atlas` through `spawn_atlas`. Prefer the binary for anything that touches real file modes, owners or concurrency.
- In-process tests provide `std.sys.MemFs`, `std.sys.Env.Fixed(env_with(home, pairs))`, `std.sys.Random.Fixed`, `std.sys.Stdio.Capture` (inside `run_in`) and `Sys.Fixed(cwd, uid, owners)`, which reports `owners[path]` or `uid` for every other path. To make one operation fail, wrap `std.sys.Fs` in a test layer, as `RefuseRemove` in `export_tests.blood` does.
- Binary tests make a `std.r#test.TempDir`, give it a `home` directory and pass the environment explicitly: `spawn_atlas` replaces it with `HOME`, `PATH=/usr/bin:/bin` and the pairs given. Never read the real home directory, network or user config.
- Pin every bug fix with a test that fails without it.

## Blood notes

- Slices of a `str` are views: `.clone()` one that is kept, returned or stored. A `str` literal constant passed to a parameter that keeps it needs `.clone()` too.
- `str.trim()` trims ASCII only. Use `js_trim` wherever 0.8 used JavaScript's `trim()`.
- Closures cannot be stored in locals; `catch` arms destructure the error rather than binding it.
- `std.sys.Stat` has no owner, so `Sys.Live` uses `std.sys.FsSys.lstat` with a `CStat`.
