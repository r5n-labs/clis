# Blood CLI layout

How every R5N CLI written in Blood is laid out, and why. Each rule below was checked against Blood 0.0.19 with a scratch workspace; where Blood forces a choice, the reason is given.

## The shape

```
workspace.blood            members and the toolchain pin
clikit/                    shared library: the CLI shell every Blood CLI uses
  package.blood            Package { name: "clikit", src: "src", ffi: Ffi {} }
  scripts/test.sh
  src/
    fault.blood            Fault: _tag, message, hint, exit code, causes
    out.blood              Outcome and the JSON or text document a command writes
    cli/                   help documents, the raw-argument scan, usage errors over std.cli
    platform/              the Sys service: working directory, euid, file owner, fchmod
    testing/               harness helpers for in-process and spawned-binary tests
<cli>/                     one directory per CLI: atlas/, sisyphus/, ...
  package.blood            Package { name, version, entry: "<cli>.main", src: "src", deps: [clikit] }
  AGENTS.md  README.md
  docs/  npm/  scripts/    release notes, npm packages and launcher, build/test/pack scripts
  src/
    main.blood             <cli>.main: provides the live services and calls exec
    cli/                   argument spec, help, routing (exec and dispatch), suggestions
    commands/              one file per command
    domain/                pure logic: parsing, resolution, planning; no services
    services/              wrappers over git, gh, npm and the file system
    platform/              signals, processes, terminals
    testing/               this CLI's harnesses
```

Every `foo_tests.blood` sits beside `foo.blood`. A folder that would hold one file stays flat in its parent until a second file joins it.

## Workspace

```blood
Workspace {
    members: ["clikit", "atlas"]
    toolchain: "0.0.19"
}
```

- `members` lists each Blood directory explicitly. A glob such as `"*"` would match `packages/`, `tools/` and `node_modules/`.
- The `toolchain` pin is root-only: once `workspace.blood` exists, a `toolchain` field in a member's `package.blood` is an error. CI reads the pin from `workspace.blood`.
- Blood finds `workspace.blood` by walking up from the working directory, so commands run inside a member still see every member and the pin.
- A command run at the root keeps its store in `.blood/` at the root; one run inside a member keeps it in that member's `.blood/`. Both are ignored.

## Packages and dependencies

```blood
Package {
    name: "atlas"
    version: "0.9.0"
    entry: "atlas.main"
    src: "src"
    ffi: Ffi {}
    deps: [Dep { name: "clikit", source: .Path { path: "../clikit" } }]
}
```

- `src: "src"` makes Blood load every `.blood` file under `src/`, recursively. Subfolders need no manifest.
- Give a workspace dependency `source: .Path { path: "../<member>" }`. Blood also finds a member by name alone, but the path says where it is.
- A package whose code wires std's extern services (`std.sys.FsSys`, `std.sys.ProcSys`) needs `ffi: Ffi {}`, library or not; `clikit` does, for `Sys.Live`.
- Add a child `package.blood` only at a capability or FFI boundary, never to group files.

## Namespaces and visibility

- One package, one namespace: every file under `atlas/src/` starts with `namespace atlas`, whatever folder it is in. Folders organise files; they do not change names.
- Sibling files of one package and namespace call each other's `priv` free functions by short name, across folders. A `priv` method stays in its file.
- A child namespace (`namespace atlas.cli`) cannot see the parent's `priv` items, nor the parent its children's, so it forces `pub` on everything shared. Do not use one inside a CLI.
- Across packages only `pub` is visible, always qualified: `clikit.Fault`, `clikit.report_outcome(o, json)`. Blood has no imports or aliases.
- Mark every item `pub` or `priv`; bare items are public today.

## Tests

- Name every test with an area prefix (`export:`, `run:signal`) in a CLI and `clikit:` in the library, because scripts and ari checks select tests with `-k`.
- `*_tests.blood` files form the test batch, which builds skip. A `pub` helper in a library's `*_tests.blood` is visible to the tests of the packages that depend on it, so `clikit/src/testing/` holds shared harness helpers in `*_tests.blood` files and they never reach a release binary.
- `blood test <member>` picks that member's tests plus the tests one call away in other members; a bare `blood test` covers the whole workspace from any directory. So each script names its member and its prefix:
  - `sh <cli>/scripts/test.sh [-k area:]` builds `<cli>/.build/<cli>` and runs `blood test <cli>` with the binary's path in `<CLI>_BIN`;
  - `sh clikit/scripts/test.sh` runs `blood test clikit -k clikit:`.
- `blood test` exits 2 when `-k` matches nothing.

## Naming

- Files and folders: `snake_case.blood`; tests `snake_case_tests.blood`. Package and CLI directory names are lowercase single words (`atlas`, `clikit`).
- One concept per file, named for it: `dotenv.blood`, `private_file.blood`, `export.blood`. When three or more files share a prefix (`run_signal`, `run_terminal`), fold them into a folder.
- Aim for at most about 600 lines per file; the repository limit is 1000. Split along a seam the file already has, not by line count.
- Names follow `blood guide naming`: no stutter (`clikit.fault`, not `clikit.clikit_fault`), `Options`, `Config` and `Context` spelled out.

## CI and scripts

- `tools/github/blood` reads `toolchain` from `workspace.blood`, installs that release and checks it against the digests pinned in `install.sh`.
- The `Blood` job runs `blood check` and `blood lint` at the repository root, which covers every member, then `sh clikit/scripts/test.sh` and each CLI's `scripts/test.sh`, launcher test, release build and pack dry run.
- A new CLI joins by adding its directory to `members`, its steps to the `Blood` job and its commands to the root `AGENTS.md` Quick Reference.
