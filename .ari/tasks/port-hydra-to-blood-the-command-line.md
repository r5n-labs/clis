---
title: "Port hydra to Blood: the command line"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope: ["hydra/**"]
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
depends: ["port-hydra-to-blood-alerts"]
criteria:
  - id: "AC-1"
    text: "Every command, option, alias, positional, default, tier, example, exit code and retired path is the TypeScript one: `--help --json` of Hydra and of each command is equal to the recording but for the version, and so is each help page"
    checks: [cli]
  - id: "AC-2"
    text: "The command line is read as TypeScript reads it: wrong, repeated, misplaced and negated options, `--`, clusters of short flags, numbers, unknown commands with their suggestion, retired paths, `help [command] --all`, and options that do not go together end with the recorded exit code, message and hint, on the recorded stream"
    checks: [cli]
  - id: "AC-3"
    text: "Each command does to the home, the runners and GitHub what TypeScript does and tells the same in its text and in its `--json` document, for a success, a partial failure and a refusal; a document is the only text on stdout"
    checks: [command]
  - id: "AC-4"
    text: "The home comes from `--home`, HYDRA_HOME or the default; another home in the working directory stops a command that changes something and is a warning for one that reads, and a broken config.json stops all but help and doctor"
    checks: [cli]
  - id: "AC-5"
    text: "`start --wait-online` and `update` wait for GitHub to see a runner, and name what keeps it offline, DNS among it, as TypeScript does"
    checks: [command]
  - id: "AC-6"
    text: "Several runners are created, stopped and updated at once within `--concurrency`; after a failure no further runner is created, and the results come in the order of the runners"
    checks: [command]
  - id: "AC-7"
    text: "Questions are asked on a terminal only, each has an option that answers it, and a cancelled one changes nothing and exits as in TypeScript; `hydra -i` runs the commands that a person picks"
    checks: [cli, command]
  - id: "AC-8"
    text: "`hydra doctor` reports what TypeScript reports, and with a GitHub App also a missing `openssl` or `curl` with what to do about it"
    checks: [command]
  - id: "AC-9"
    text: "No test and no recording reaches the real home, launchd, systemd, GitHub, Discord or a runner, and no token, key or webhook URL is in an output or a recording"
    checks: [secrets, command]
  - id: "AC-10"
    text: "Everything ported before still passes"
    checks: [all]
  - id: "AC-11"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
  - id: "AC-12"
    text: "hydra/AGENTS.md describes the command line and how to add a command; hydra/docs/changes-from-ts.md lists each difference with its reason"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  cli:
    run: "sh hydra/scripts/test.sh -k cli:"
    expect: pass
    timeout: 1200
  command:
    run: "sh hydra/scripts/test.sh -k command:"
    expect: pass
    timeout: 1800
  secrets:
    run: "test -n \"$(ls hydra/fixtures/typescript/cli-*.txt)\" && ! grep -rEn 'webhooks/[0-9]+/[A-Za-z0-9_-]+|Bot [A-Za-z0-9._-]+|fixture-webhook-token|fixture\\.bot-token|PRIVATE KEY|gh[opsu]_[A-Za-z0-9]' hydra/fixtures/typescript"
    expect: pass
    timeout: 30
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 2400
  guides:
    run: "grep -q '## Command line' hydra/AGENTS.md && grep -q '## Command line' hydra/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The services of the Blood Hydra are complete, but nothing reaches them: `hydra` only knows its version. This task gives it the command line of the TypeScript one: every command with its options, questions, texts and documents, the help, and the choice of the home.

Command names, options, exit codes, `--json` documents and `_tag`s are what scripts depend on, so they are compared with recordings of the TypeScript Hydra. Its colours, spinners and box characters are not kept.

Verify with `sh hydra/scripts/test.sh -k cli:` and `-k command:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k cli:` (or `-k command:`), which runs `packages/hydra` in a home of its own with stand-ins for every program it starts.
