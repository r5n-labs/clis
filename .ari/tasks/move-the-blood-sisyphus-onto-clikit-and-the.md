---
title: "Move the Blood sisyphus onto clikit and the workspace toolchain"
pack: "basic"
scope:
  - workspace.blood
  - package.lock
  - .gitignore
  - sisyphus/**
  - clikit/**
  - atlas/**
  - tools/github/blood/**
  - tools/scripts/blood-install.test.ts
  - tools/scripts/release-workflow-units.test.ts
  - tools/scripts/repository-units.test.ts
  - tools/scripts/workflows.test.ts
  - tools/AGENTS.md
  - .github/AGENTS.md
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
  - AGENTS.md
  - docs/blood-layout.md
lock:
  - packages/**
depends: [port-sisyphus-to-blood-init-and-the-ci]
criteria:
  - id: "AC-1"
    text: "`sisyphus` is a member of the root `workspace.blood` and built with its pinned Blood: `sisyphus/package.blood` names no toolchain and depends on `clikit` by path with `allow_ffi: true`, the workspace's one lock file pins `regex` to the tag of that release, `tools/github/blood/install.sh` keeps the digests of that release only, and `blood check` and `blood lint` at the repository root report nothing for any member"
    checks: [pin, check, lint]
  - id: "AC-2"
    text: "Sisyphus declares its command line for help once, in `clikit.Info`, `CommandDoc` and `OptionDoc` tables: help, `--help --json`, the raw-argument scan and the usage errors read those tables and no private field of `std.cli`; a test fails when the tables and the parser spec disagree on a command, an option, its short form, whether it takes a value or can be negated, or a positional, and the same clikit helper checks atlas"
    checks: [shared, clikit, cli, atlas]
  - id: "AC-3"
    text: "Sisyphus uses clikit for what it copied: `Fault`, `Outcome`, the output and JSON helpers, retired paths and the shared test helpers; what clikit gains for it is covered by `clikit:` tests, and every `.blood` file stays under 1000 lines"
    checks: [shared, clikit]
  - id: "AC-4"
    text: "No user-visible behaviour changes: the whole sisyphus suite, which compares help, documents, refusals and exit codes with the TypeScript CLI, and the whole atlas suite pass with no test failed, skipped or refused"
    checks: [sisyphus, atlas]
  - id: "AC-5"
    text: "CI installs one Blood in every job, fetches the locked Blood packages before anything builds a member, and runs the sisyphus suite in the `Blood` job on every platform; the `tools/scripts` tests pin it, and the guides and `docs/blood-layout.md` describe it"
    checks: [pin, tools]
checks:
  pin:
    run: "grep -q '^ *members. \\[\"clikit\", \"atlas\", \"sisyphus\"\\]$' workspace.blood && version=$(sed -n 's/^ *toolchain. \"\\(.*\\)\"$/\\1/p' workspace.blood) && [ -n \"$version\" ] && ! grep -q toolchain sisyphus/package.blood && grep -q 'name. \"clikit\".*allow_ffi. true' sisyphus/package.blood && [ ! -e sisyphus/package.lock ] && grep -q \"refs/tags/v$version\\\"\" package.lock && [ \"$(grep -c 'refs/tags/' package.lock)\" = 1 ] && [ \"$(grep -cE '^  \"[0-9.]+ (Darwin|Linux) ' tools/github/blood/install.sh)\" = 3 ] && [ \"$(grep -cF \"\\\"$version \" tools/github/blood/install.sh)\" = 3 ] && ! grep -q 'Install Blood for sisyphus' .github/workflows/ci.yml && grep -q 'sh sisyphus/scripts/test.sh' .github/workflows/ci.yml"
    expect: pass
    timeout: 60
  shared:
    run: "! grep -rnE 'ArgForm|\\.form\\b|\\.id\\.to_u64\\(\\)|cli\\.Kind' sisyphus/src clikit/src && ! grep -rnE '(struct (Fault|Outcome|Retired) |fn (fault|usage_error|io_fault|describe_io|fault_json|pretty|write_stdout|write_stderr|str_json|opt_json|report_outcome|retired_match|retired_fault|doc_of)\\()' sisyphus/src && grep -rq 'clikit.Info' sisyphus/src/cli && ! find sisyphus/src clikit/src atlas/src -name '*.blood' -exec wc -l {} + | awk '$2 != \"total\" && $1 >= 1000 { print; found = 1 } END { exit !found }'"
    expect: pass
    timeout: 60
  check:
    run: "out=$(~/.blood/bin/blood check 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: check'"
    expect: pass
    timeout: 1200
  lint:
    run: "out=$(~/.blood/bin/blood lint 2>&1); status=$?; printf '%s\\n' \"$out\" | tail -n 30; [ \"$status\" = 0 ] && printf '%s\\n' \"$out\" | tail -n 1 | grep -qx 'ok: 0 lint findings'"
    expect: pass
    timeout: 1200
  clikit:
    run: sh clikit/scripts/test.sh
    expect: pass
    timeout: 1200
  cli:
    run: "sh sisyphus/scripts/test.sh -k 'cli:'"
    expect: pass
    timeout: 3000
  atlas:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
  sisyphus:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
  tools:
    run: bun test tools/scripts --parallel --timeout 60000
    expect: pass
    timeout: 1200
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The Blood sisyphus was laid out for `clikit` before `clikit` existed: it carries its own copies of the fault, the output documents and the test helpers, pins Blood 0.0.20 in its own `package.blood`, and reads fields of `std.cli` that Blood 0.0.23 made private, so it does not build with the workspace's toolchain. This task makes it a workspace member on the shared library, as atlas is (`docs/blood-layout.md`).

Constraints. No command, text, JSON document or exit code changes, in sisyphus or in atlas. `clikit` gains only what sisyphus needs and another CLI could use; what is worded like cli-core stays in `sisyphus/`. Prompts, npm packaging and `packages/` are not touched. `release.yml` changes only to fetch the locked Blood packages, because a member's build now reads the workspace's lock.

A reviewer verifies it by running the checks and by comparing `--help`, `--help --json`, each command's help and refused command lines between a build of the commit before the merge (f011fdd9, Blood 0.0.20) and this one.
