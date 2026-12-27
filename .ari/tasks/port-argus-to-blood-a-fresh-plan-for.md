---
title: "Port argus to Blood: a fresh plan for the report commands"
pack: "basic"
priority: "high"
labels: ["blood-port","argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/viewer/**
  - argus/src/domain/syntax/**
depends: [port-argus-to-blood-the-run-command, argus-report-commands-in-blood]
criteria:
  - id: "AC-1"
    text: "argus report create and argus report verify plan the project as it is and print, exit with and save what TypeScript does, as text and as JSON, for a project whose checks a model answered: open and answered checks, --only, --include-verified, --base with and without change questions, a file that cannot be parsed or read"
    checks: [command, recordings]
  - id: "AC-2"
    text: "Verdicts that argus report verify saves on the answers of argus run show in the next argus run and argus report create, and a verdict is dropped when its source changes, as in TypeScript"
    checks: [command, recordings]
  - id: "AC-3"
    text: "argus run, report create and report verify make their plan with one function and give the cache lock back with one function; a lock that cannot be given back is the failure after the result was told, and a cause after a failure"
    checks: [command, one_way]
  - id: "AC-4"
    text: "No command says any more that it is not part of the Blood Argus, and the documents say so"
    checks: [one_way]
  - id: "AC-5"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  command:
    run: "sh argus/scripts/test.sh -k command:"
    expect: pass
    timeout: 1200
  recordings:
    run: "for name in command-report-fresh run-reports; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  one_way:
    run: "! test -e argus/src/commands/unfinished.blood && ! grep -rn 'unfinished(\\|not part of the Blood Argus' argus/src argus/AGENTS.md argus/docs --include=*.blood --include=*.md && test $(grep -rn 'scan_project(' argus/src/commands | wc -l) -eq 1"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
`argus report create` and `argus report verify` stop at `fresh_report`, because the planner was not
ported when they were written. `prepare_review` makes the plan of `argus run`; both report commands use
it now, and `argus run` ends with `given_back`, which they already have.

The run courses get two more steps: one that shows a review with the ids that the model's answers give
it, and one that fills a verdict template in. Whole invocations are compared with the TypeScript CLI as
before, beside a stand-in for the model on loopback.
