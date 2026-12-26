---
title: "Port sisyphus to Blood: the roll command"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-the-roll-command.md
lock:
  - packages/**
  - tools/**
  - atlas/**
depends: [lay-sisyphus-out-by-the-blood-cli-layout]
criteria:
  - id: "AC-1"
    text: "`sis roll` reads `--changelog`, `--create-release`, `--dry-run`, `--npm`, `--push` and `--tags` (with their short, camel-case and `--no-` forms) as given or left out, and refuses as `roll.ts` and `roll-publish.ts` do: `--abort`, `--resume` and `--publish-only` with the flags they cannot take, a provider release without tags and push (usage error when the flags turned them off, failure when the config did), no pending stones, stones naming unknown packages, an incomplete release, no `currentRelease`, nothing to publish, and a release without `--yes` (`--json requires --yes` or `A non-interactive release requires --yes`, exit 2)"
    checks: [roll]
  - id: "AC-2"
    text: "`sis roll --dry-run` prints the preview and the changelog entries, runs every preflight check, and returns the TypeScript report: `planned` with its `changelogs`, or `blocked` with its `blockers` and exit code 1; with only ignored packages pending it reports `planned` with the warning"
    checks: [roll]
  - id: "AC-3"
    text: "`sis roll --yes` runs the release through the existing session steps in the TypeScript order (preflight, ledger, versions, changelogs, stone removal, `lastStone`, commit, tags, ledger finalisation, npm artifacts, `local-ready`, push, npm publish, provider releases, completion, registry visibility), and a failure before anything irreversible rolls back the commit, tags and files, restores the stones and config and removes the ledger, while a later failure keeps local state and fails `Release incomplete after ... began`"
    checks: [roll, all]
  - id: "AC-4"
    text: "`--publish-only` publishes `currentRelease` in publish order (tags, artifacts, push of tags, npm, provider releases), `--resume` settles the active ledger and `--abort` discards an incomplete release that reached nothing external, each with the TypeScript report mode and status; `--pr` runs the release pull request flow with the live provider through `gh` or `curl`"
    checks: [roll, all]
  - id: "AC-5"
    text: "The JSON result is the TypeScript `buildReleaseReport` document (schemaVersion 1, key order, packages from the ledger or the plan, tags, operations, warnings, abort, blockers, changelogs, error); in JSON mode a failure writes the `failed` report as the only stdout document and the failure on stderr, as cli-core does once a command wrote its document"
    checks: [roll]
  - id: "AC-6"
    text: "Tests run the built executable and the TypeScript CLI of this checkout on the same repositories and compare exit codes, documents and the repository each leaves, with no network; `sisyphus/docs/changes-from-ts.md` lists every deliberate difference, `sisyphus/AGENTS.md` lists the new files, every file stays under 1000 lines, and `blood check` and `blood lint` over `src/` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint $(find src -name '*.blood') 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  roll:
    run: "sh sisyphus/scripts/test.sh -k 'cli: roll'"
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
The eighth slice of the Blood rewrite of sisyphus, third part: the `roll` command, wiring the release session, ledger, npm, push, provider, resume and abort services of the earlier slices into the command shell, with the TypeScript release report as its JSON result. `packages/sisyphus` and `tools` are not touched.

Constraints. No network: registries, remotes and providers are local stand-ins in tests. Prompts are not ported, so consent is `--yes`. A reviewer verifies it by running the checks.
