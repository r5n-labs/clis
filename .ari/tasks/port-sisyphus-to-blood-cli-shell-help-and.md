---
title: "Port sisyphus to Blood: CLI shell, help and JSON, check and stone"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-cli-shell-help-and.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-github-and-gitlab-providers]
criteria:
  - id: "AC-1"
    text: "The `sisyphus` executable parses its command line with `std.cli`: the global `--json`/`-j`, `--help`/`-h` and `--version`/`-v` accepted before or after the command, and the commands `check`, `init`, `roll`, `stone` and `version` with every option and positional the TypeScript commands declare; a refused command line exits 2 with `_tag` `UsageError`, and a retired path (`stone list`, `pr`, `actions`, `migrate` and the rest of `SISYPHUS_RETIRED`) exits 2 with `_tag` `RetiredCommand` and its replacement as the hint"
    checks: [cli]
  - id: "AC-2"
    text: "`--help --json` and `<command> --help --json` are generated from the `std.cli.Spec` plus a table of what the spec cannot hold (tier, json, prompts, examples), in the TypeScript document shape (name, bin, version, description, suggestions, exitCodes, options, commands with path, tier, json, prompts, passthrough, positionals, options, examples, and retired); `--version --json` prints `{ name, bin, version }`; text help lists the primary and advanced commands, the options and the exit codes"
    checks: [cli]
  - id: "AC-3"
    text: "Help shows at most three suggestions from the repository state as `suggest.ts` derives them (broken config, interrupted release, no repository, below the project root, not set up, pending stones, missing or recorded baseline, missing or outdated CI), reading local files and git state only"
    checks: [cli]
  - id: "AC-4"
    text: "A command failure prints its message, hint and causes to stderr and exits with its code; in JSON mode stdout carries exactly one document, the result or `{ \"error\": { \"_tag\", \"message\", \"hint\", \"exitCode\", \"causes\" } }`, and nothing else"
    checks: [cli]
  - id: "AC-5"
    text: "`sis check` reports the root package, the packages, each pending stone with its predicted versions or why it is invalid, and the combined release, with the same JSON document as `check.ts` and its text rendering"
    checks: [cli]
  - id: "AC-6"
    text: "`sis stone` lists (with `--verbose` descriptions), shows, edits with `--message`, merges with `--merge` (and `--delete` of the originals) and deletes pending stones with the JSON results, usage errors and `StoneNotFound` failure of `stone/*.ts`; the picker and prompts, which need a terminal, refuse as the TypeScript does outside a terminal"
    checks: [cli]
  - id: "AC-7"
    text: "Tests spawn the built executable in temporary repositories; `sisyphus/docs/changes-from-ts.md` lists every deliberate difference (the interactive menu and pickers among them), `sisyphus/AGENTS.md` lists the new files and the `cli:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  cli:
    run: "sh sisyphus/scripts/test.sh -k cli:"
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
The eighth slice of the Blood rewrite of sisyphus, first part: the command-line shell, help and its JSON self-description generated from `std.cli.Spec`, failure output, suggestions, and the `check` and `stone` commands. `init`, `roll` and `version` are declared with their full options here so help is complete; their runs come with the next tasks and until then fail with a clear message. `packages/sisyphus` and `tools` are not touched.

Constraints. No network; prompts and the interactive menu are not ported in this task. A reviewer verifies it by running the checks.
