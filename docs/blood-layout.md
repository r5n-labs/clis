# Blood CLI layout

How every R5N CLI written in Blood is laid out, and why. Each rule below was checked against Blood 0.0.23 or later with a scratch workspace; where Blood forces a choice, the reason is given.

## The shape

```
workspace.blood              members and the toolchain pin
package.lock                 the packages of every member, pinned (blood pkg)
assets/<cli>.svg             the logos
docs/<cli>/                  the guides for users
scripts/                     the scripts that build, test, pack and release every member
pkg/clikit/                  shared library: the CLI shell every Blood CLI uses
  package.blood              Package { name: "clikit", src: "src", ffi: Ffi {} }
  src/
    fault.blood              Fault: _tag, message, hint, exit code, causes
    out.blood                Outcome and the JSON or text document a command writes
    terminal_text.blood      text made safe for a terminal or for a field of a JSON failure
    cli/                     the tables that describe a command line, help documents, the raw-argument scan, usage errors over std.cli, and completion/, which turns the tables into static scripts for bash, zsh and fish, one file per shell
    prompt/                  questions at a terminal: confirm, text, select and multiselect, and the Console service they talk through
    platform/                the Sys service: working directory, euid, file owner, fchmod
    testing/                 harness helpers for in-process, spawned-binary and pseudo-terminal tests, and the check that the tables match the parser
pkg/<cli>/                   one directory per CLI: atlas, sisyphus, hydra, argus, ariadne
  package.blood              Package { name, version, entry: "<cli>.main", src: "src", deps: [clikit with allow_ffi] }
  release.conf               the name, the size budget and the extra files, for the shared scripts
  AGENTS.md  README.md
  npm/                       npm packages and launcher
  scripts/                   only what no other CLI needs, such as a smoke test of its own release binary
  fixtures/                  files that tests read, such as recorded output
  native/                    C that is compiled in, with its origins and checksums (argus)
  src/
    main.blood               <cli>.main: provides the live services and calls exec
    cli/                     argument spec, help, routing (exec and dispatch), suggestions
    commands/                one file per command, or a folder per command that needs several (commands/run/)
    domain/                  parsing, discovery, resolution, planning; reads through Fs, Env and Sys, never writes
    services/                wrappers over git, gh, npm and the file system
    platform/                signals, processes, terminals
    testing/                 this CLI's harnesses
```

What two members share stands beside `pkg/`, once, and a member holds only what is its own.

Every `foo_tests.blood` sits beside `foo.blood`. Two kinds of test file have no source file of their own name: the tests of a whole folder take the folder's name (`cli/cli_tests.blood` drives atlas's command line from end to end), and one area of a large source file gets a file named for the area (`commands/run/signal_tests.blood` and `commands/run/terminal_tests.blood` test `run.blood`).

The folders named above exist from their first file: atlas's `services/` and `platform/` hold one each, so a reader always finds a kind of code in the same place. Any other folder that would hold one file stays flat in its parent until a second file joins it.

`domain/` holds what a CLI knows about its own data. It may read files, variables and file owners through `std.sys.Fs`, `std.sys.Env` and `clikit.Sys`, as atlas's config discovery does, but it never writes a file, prints or starts a process; that belongs to `services/`, `platform/` and the commands.

## Workspace

```blood
Workspace {
    members: ["pkg/*"]
    toolchain: "0.0.26"
}
```

- `members` takes in every directory of `pkg/`, so `pkg/` holds Blood packages and nothing else.
- The `toolchain` pin is root-only: once `workspace.blood` exists, a `toolchain` field in a member's `package.blood` is an error. CI reads the pin from `workspace.blood`.
- Blood finds `workspace.blood` by walking up from the working directory, so commands run inside a member still see every member and the pin.
- The root `package.lock` is the one lock file: in a workspace `blood pkg` writes the packages of every member there, whatever directory it runs in, and Blood ignores a lock beside a member's `package.blood`. Run `blood pkg fetch` once per checkout. Until the locked packages are in Blood's cache every `blood` command fails, also for a member that needs none of them, so each CI job that uses Blood fetches them right after it installs Blood.
- Blood's own packages lock to the tag of the toolchain. After moving the pin, run `blood pkg update` in the member that depends on them.
- Run one `blood` command at a time in a checkout: a second one that starts meanwhile can take the workspace over, and the first then fails with `source was superseded by a newer owner`.
- Blood keeps its cache outside the checkout, in `~/.cache/blood` or the directory that `BLOOD_CACHE_DIR` names. Releases before 0.0.23 kept it in `.blood/` at the root and in the members; those directories stay ignored and can be deleted.

## Packages and dependencies

```blood
Package {
    name: "atlas"
    version: "0.9.0"
    entry: "atlas.main"
    src: "src"
    ffi: Ffi {}
    deps: [Dep { name: "clikit", source: .Path { path: "../clikit" }, allow_ffi: true }]
}
```

- `src: "src"` makes Blood load every `.blood` file under `src/`, recursively. Subfolders need no manifest.
- Give a workspace dependency `source: .Path { path: "../<member>" }`. Blood also finds a member by name alone, but the path says where it is.
- A package whose code wires std's extern services (`std.sys.FsSys`, `std.sys.ProcSys`) needs `ffi: Ffi {}`, library or not; `clikit` does, for `Sys.Live`.
- A CLI's `Dep` on `clikit` needs `allow_ffi: true`. Without it Blood treats the dependency as a package without FFI and refuses every definition that reaches `Sys.Live`, the `clikit` tests included.
- C that a CLI calls sits in `native/`, listed under `common: Link { c_sources, include_dirs }` of its `Ffi`, and `symbols` names what an `extern service` may bind. Vendored C keeps upstream's relative layout, has a README with the origin, revision and SHA-256 of every file, and is marked `linguist-generated` in the root `.gitattributes`. Put a Blood service before the `extern service`, because a layer cannot replace foreign calls and tests need to.
- One of Blood's own packages is `Dep { name: "regex", source: .Blood }`, as in sisyphus.
- Add a child `package.blood` only at a capability or FFI boundary, never to group files.

## Namespaces and visibility

- One namespace per package, named for it: every file under `pkg/atlas/src/` starts with `namespace atlas` and every file under `pkg/clikit/src/` with `namespace clikit`, whatever folder it is in. Folders organise files; they do not change names.
- Sibling files of one package and namespace call each other's `priv` free functions by short name, across folders. A `priv` method stays in its file.
- A child namespace (`namespace atlas.cli`) cannot see the parent's `priv` items, nor the parent its children's, so it forces `pub` on everything shared. Use none, in a CLI or in `clikit`. The one exception is a second program that only tests start, such as argus's `testing/lock_racer.blood`: Blood builds a program from a `pub fn main` alone, and a namespace holds one `main`. Give that file a namespace of its own with nothing but the `main` in it.
- Across packages only `pub` is visible, always qualified: `clikit.Fault`, `clikit.report_outcome(o, json)`. Blood has no imports or aliases.
- Mark every item `pub` or `priv`; bare items are public today.

## Command line

- `std.cli` keeps the fields of an argument private, so a CLI describes its command line once, in tables: a `clikit.Info` with a `CommandDoc` per command, an `OptionDoc` per option and a `PositionalDoc` per positional. `--help --json`, the scan of the raw words and the usage errors read them. Never reach for the private fields another way.
- A test in every CLI calls `clikit.assert_spec_described(info, spec)`. It asks the parser through `std.cli`'s public API and names each command, option, short form, value, negation and positional on which the tables and the parser disagree.
- A CLI that prints `std.cli`'s own help page gives the parser the help text too, as atlas does, and tests that the page holds what the tables say. A CLI that lays out its own help, as the other four do, gives the parser none and writes its page with `clikit.write_page`, which fits it to the width of a terminal.
- `clikit` holds what more than one CLI words the same way. What a CLI words in its own way, such as its help page, stays in its `cli/`. Every CLI prints a completion script with `<cli> completions <bash|zsh|fish>`; `clikit.completion_script` makes it from the same table, and the script calls no program.
- A command asks a person through `clikit.ask_confirm`, `ask_text`, `ask_select` and `ask_many`, and only when `clikit.can_ask(json)` holds; give every question a flag. `main` lists `clikit.Console` in its `needs`. A cancel and a signal arrive as quiet faults: propagate them like any other, and the shell exits 0 or 128 plus the signal's number and prints nothing. Questions are drawn on stderr, so stdout stays the result.
- A child process that may itself ask at the terminal (git for a password) must stay in the CLI's process group: the terminal stops a reader from any other. `std.sys.Process.run_status` keeps it there, `std.sys.spawn_stdin` does not, and `std.sys.spawn_io` lets the caller choose with `own_group`.

## Tests

- Name every test with an area prefix (`export:`, `run:signal`) in a CLI and `clikit:` in the library, because scripts and ari checks select tests with `-k`.
- `*_tests.blood` files form the test batch, which builds skip. A `pub` helper in a library's `*_tests.blood` is visible to the tests of the packages that depend on it, so `pkg/clikit/src/testing/` holds shared harness helpers in `*_tests.blood` files and they never reach a release binary. `clikit.run_on_terminal` runs a built binary on a pseudo-terminal, makes the moves of a person when a text appears, and reports the exit code, the screen and whether the terminal has its old mode again.
- `blood test <member>` picks that member's tests plus the tests one call away in other members; a bare `blood test` covers the whole workspace from any directory. For a library the tests one call away are those of every member that depends on it: `blood test clikit` run in `pkg/clikit/` also picks each CLI test that calls clikit, and those fail without the CLI's binary. So each script names its member, and clikit's filters by its prefix:
  - `sh scripts/test.sh <cli> [-k area:]` builds the program in `pkg/<cli>/.build/` and runs `blood test <cli>` with the binary's path in `<CLI>_BIN`;
  - `sh scripts/test.sh clikit` runs `blood test clikit -k clikit:`, so it runs clikit's own tests and nothing else.
- `blood test` exits 2 when `-k` matches nothing.
- `blood test <member>` refuses to pick more than 500 tests without `--all-reaching`. `scripts/test.sh` passes the flag; it lifts only the limit, and `-k` narrows the selection as before.

## Naming

- Files and folders: `snake_case.blood`; tests `snake_case_tests.blood`. Package and CLI directory names are lowercase single words (`atlas`, `clikit`).
- One concept per file, named for it: `dotenv.blood`, `private_file.blood`, `export.blood`. When three or more files share a prefix, fold them into a folder named for the prefix and drop it from the names inside, except the file that is the concept itself. This applies directly under a folder of `src/`; inside the folder of one topic, such as `services/release/`, files keep their prefixes, so nothing nests deeper. For example, atlas's `run.blood`, `run_tests.blood`, `run_signal_tests.blood` and `run_terminal_tests.blood` become `commands/run/` with `run.blood`, `run_tests.blood`, `signal_tests.blood` and `terminal_tests.blood`.
- Aim for at most about 600 lines per file; the repository limit is 1000. Split along a seam the file already has, not by line count.
- Names follow `blood guide naming`: no stutter (`clikit.fault`, not `clikit.clikit_fault`), `Options`, `Config` and `Context` spelled out.

## CI and scripts

- `.github/actions/blood` reads `toolchain` from `workspace.blood`, installs that release and checks it against the digests pinned in `scripts/install-blood.sh`.
- The jobs `Type Check` and `Lint` run `blood check` and `blood lint` at the repository root, which covers every member. The job `package-tests` runs `sh scripts/test.sh` for `clikit` and each CLI on every platform. The `Blood` job runs the launcher test and the release build of each CLI there, and packs or updates the npm packages with those binaries. Both install npm 11 first, which the sisyphus tests need, and every job fetches the locked packages.
- `Ariadne Verify` and the release workflow's binary jobs install the same Blood and fetch the same packages.
- A new CLI joins with a directory in `pkg/`, its tests in the matrix of `package-tests`, its steps in the `Blood` job and its commands to the root `AGENTS.md` Quick Reference.
