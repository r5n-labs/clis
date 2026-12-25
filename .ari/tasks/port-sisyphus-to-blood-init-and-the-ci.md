---
title: "Port sisyphus to Blood: init and the CI workflows"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-init-and-the-ci.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [port-sisyphus-to-blood-keep-the-layout-of]
criteria:
  - id: "AC-1"
    text: "`sis init` creates the config, merges setting flags into an existing one with `--force`, resets it with `--default --force` and otherwise keeps it, records `HEAD` as the baseline when none is recorded and never moves a recorded one, and warns when `HEAD` does not resolve: status, JSON document, exit code and effective settings equal the TypeScript CLI in twin repositories, for every `init` case of `cli-contract.test.ts` and every setting flag"
    checks: [cli, config, all]
  - id: "AC-2"
    text: "`sis init --ci all|create-stone|release` writes the workflow files the TypeScript CLI writes for GitHub and GitLab, up to the pinned version, keeps the other workflow's jobs in the shared GitLab file, previews with `--dry-run` and gives the same JSON document; the embedded templates equal the TypeScript templates byte for byte, and every case of `init-ci.test.ts` is a Blood test"
    checks: [cli, all]
  - id: "AC-3"
    text: "Every refusal (`ConfigExists`, `WorkflowsExist`, `UnsupportedCiProvider`, a missing provider, an unreadable config, `--ci` with settings, `--force` or `--default`, an unknown `--ci` value, `--dry-run` or `--yes` without `--ci`, `--default` with settings) has the exit code, tag, message and hint of TypeScript and changes no file"
    checks: [cli, all]
  - id: "AC-4"
    text: "`sis init` no longer fails as unavailable; `sisyphus/docs/changes-from-ts.md` loses that row and lists what differs; `sisyphus/AGENTS.md` lists the new files; every file stays under 1000 lines, and `blood check` and `blood lint` over `src/` report nothing"
    checks: [blood, cli, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -type f -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  cli:
    run: "sh sisyphus/scripts/test.sh -k 'cli:'"
    expect: pass
    timeout: 3000
  config:
    run: "sh sisyphus/scripts/test.sh -k 'config:'"
    expect: pass
    timeout: 3000
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
`sis init` is declared in the Blood build but refused. This task ports it, with `init --ci`, from `packages/sisyphus/src/commands/init.ts`, `init-ci.ts` and `ci/`. The Blood build has no prompts, so it behaves everywhere as TypeScript does outside a terminal. A new project's config keeps holding only `$schema` and the settings that differ from the defaults. `packages/`, `tools` and `atlas` are not touched.

Constraints. No network. A reviewer verifies it by running the checks.
