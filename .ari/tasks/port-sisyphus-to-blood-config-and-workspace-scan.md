---
title: "Port sisyphus to Blood: config and workspace scan"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-config-and-workspace-scan.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: []
criteria:
  - id: "AC-1"
    text: "`sisyphus/` is a Blood 0.0.19 package (`package.blood` pinning `toolchain: \"0.0.19\"`, namespace `sisyphus`, entry `sisyphus.main`) laid out like the Blood atlas: `fault.blood` (`Fault` with `tag`, `message`, `hint`, `code`, `causes`), `out.blood` (the JSON failure document `{\"error\": {\"_tag\", \"message\", \"hint\", \"exitCode\", \"causes\"}}` and stdout writing that treats a closed pipe as success), `scripts/test.sh` (builds `.build/sisyphus` and runs `blood test` with `SIS_BIN` naming it), `.gitignore` for `.blood/` and `.build/`, and an `AGENTS.md` naming the toolchain, layout, test areas and conventions; `blood check` and `blood lint` report nothing"
    checks: [blood, all]
  - id: "AC-2"
    text: "Reading `.sisyphus/config.json` merges the file over the TypeScript defaults the way cli-core's `deepMerge` does (objects merge key by key, arrays and scalars replace, so `pr.labelMapping` and `changelog.sections` keep default keys) and validates every key with the TypeScript wording: a wrongly typed key fails with `_tag` `InvalidConfig`, message `<path> must be <expected>` (for example `release.npmVisibilityTimeout must be a number`, `dependents.kinds must be an array of dependency sections`) and the schema hint; malformed JSON or a non-object fails with `_tag` `ConfigError` and `Cannot read config at <path>`; a missing file gives the defaults; `provider` is optional, `type` must be `github` or `gitlab`, `host` is trimmed, lower-cased and must be a host name with an optional port, `apiUrl` must be an http(s) URL without credentials, query or fragment and loses its trailing slashes and gets a lower-case host, and `apiUrl` with `github` fails with `provider.apiUrl is only used with GitLab`; the unused keys `plugins`, `scripts`, `stones` and `changelog.template` are accepted and ignored"
    checks: [config]
  - id: "AC-3"
    text: "Saving the config changes only the keys a command sets: an existing file keeps its key order and every key the command did not touch (including unknown ones), the result is two-space JSON with a final newline written through a temporary file renamed into place, and a missing `.sisyphus/` is created; a config that does not exist yet is written with only `$schema` and the keys whose values differ from the defaults, and reading that file back gives the same settings as the full TypeScript file; `require_initialised` fails with `_tag` `NotInitialised` and the hint to run `sis init` when no config file exists"
    checks: [config]
  - id: "AC-4"
    text: "The workspace scan reads the root `package.json` `workspaces` (an array, or an object's `packages`), fails with `No workspaces found in package.json.` and the `--single` hint when there are none and with `Could not read package.json` when the file is missing or malformed, expands each pattern to `<pattern>/package.json` with Bun's glob syntax (`*`, `**`, `?`, `[...]`, `{a,b}`, a leading `./` stripped, dot directories not matched), never enters a `node_modules` directory, drops directories that a `!pattern` matches (as a directory or as its `package.json`), fails naming both files when two directories hold the same package name, lists packages in path order, narrows only the selectable names with a substring `filter` while every package stays resolvable, and in single mode reads only the root `package.json`; each package records its name, its version (`0.0.0` when missing), whether it is private, its `package.json` path relative to the root, and its `workspace:` dependencies by section (dependencies, devDependencies, optionalDependencies, peerDependencies) in that order"
    checks: [workspace]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` exists and lists each deliberate difference from the TypeScript sisyphus made so far with its reason (at least: the minimal config written for a new project, ignoring the unused config keys, key-order-preserving saves, and the deterministic path order of the workspace scan)"
    checks: [all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 1200
  config:
    run: "sh sisyphus/scripts/test.sh -k config:"
    expect: pass
    timeout: 1200
  workspace:
    run: "sh sisyphus/scripts/test.sh -k workspace:"
    expect: pass
    timeout: 1200
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The first slice of the Blood rewrite of sisyphus (see `sisyphus/docs/changes-from-ts.md` once written): the package skeleton copied from the Blood atlas, the `.sisyphus/config.json` reader and writer, and the workspace scan that every later command needs. Nothing here runs Git, npm or a provider, and `packages/sisyphus` (the TypeScript CLI, which keeps releasing until the Blood one is proven) is not touched.

Constraints. The config must read every file the TypeScript sisyphus writes and keep its validation messages and `_tag`s, because workflows and people match them. Tests use Blood's service substitution (`std.sys.MemFs`) or a `std.r#test.TempDir`, never the real home directory or network.

A reviewer verifies it by running the checks and reading `config_tests.blood` and `workspace_tests.blood` against `packages/sisyphus/src/commands/config.ts`, `src/constants.ts`, `src/services/WorkspaceScanner.ts`, `src/domain/Package.ts` and their tests.
