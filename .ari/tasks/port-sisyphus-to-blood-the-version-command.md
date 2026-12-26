---
title: "Port sisyphus to Blood: the version command"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-the-version-command.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-cli-shell-help-and]
criteria:
  - id: "AC-1"
    text: "`sis version` with `--major`/`--minor`/`--patch` lists (and `-M`/`-m`/`-p`), or `--bump <type>` with `--all` or `--yes`, positional or `--message` message, positional description, `--tag` and `--filter`, previews with `--dry-run` and otherwise writes one stone, with the TypeScript result document `{ dryRun, stones }`, the same saved stone file, and the dependents the stone drags along"
    checks: [version]
  - id: "AC-2"
    text: "Every refusal of `version.ts`, `version-input.ts` and `version-from-pr.ts` before any write fails with the TypeScript `_tag`, message, hint and exit code, in the TypeScript order: PR-only flags without `--from-pr`, flags `--from-pr` cannot take, empty or repeated package lists, a package in two lists, two messages, empty values, an invalid prerelease tag or bump, `--from-commits` with a manual selection, `--all` without `--bump`, `--bump` with lists, a missing message or selection, `--bump` without `--all`/`--yes`, unknown, ignored and filtered-out packages, and a missing release baseline"
    checks: [version]
  - id: "AC-3"
    text: "`sis version --from-commits` writes one stone per conventional commit group since `lastStone.commit` (or previews them with `--dry-run`), with `--filter` and `--tag`, giving the TypeScript documents and stone files"
    checks: [version]
  - id: "AC-4"
    text: "`sis version --from-pr` reads the request from `--url` or the current branch through the provider (`gh` for GitHub, `curl` for GitLab), analyses open, merge-commit, rebased and squashed requests as `PullRequestAnalyzer` does, applies `pr.skip`, `pr.labelMapping` and `--bump`/`--packages`/`--message`, and returns the TypeScript `skipped`, `dry-run` and `created` documents and refusals"
    checks: [version]
  - id: "AC-5"
    text: "Tests run the built executable and the TypeScript CLI of this checkout on the same repositories, with a stand-in `gh` and no network; `sisyphus/docs/changes-from-ts.md` lists every deliberate difference (no prompts, plain progress lines among them), `sisyphus/AGENTS.md` lists the new files, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  version:
    run: "sh sisyphus/scripts/test.sh -k 'cli: version'"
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
The eighth slice of the Blood rewrite of sisyphus, second part: the `version` command, which creates stones from flags, from conventional commits and from pull or merge requests. It runs through the command shell of the previous task, which already declares every option. `packages/sisyphus` and `tools` are not touched.

Constraints. No network: GitHub is reached only through a stand-in `gh` in tests, and through `gh` or `curl` subprocesses in the product. Prompts are not ported. A reviewer verifies it by running the checks.
