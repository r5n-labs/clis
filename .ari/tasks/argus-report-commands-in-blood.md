---
title: "Argus report commands in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/viewer/**
  - argus/src/domain/languages/**
  - argus/src/domain/syntax/**
  - argus/src/domain/models/**
  - argus/src/services/models/**
  - argus/src/domain/reports/viewer_assets.blood
depends: []
criteria:
  - id: "AC-1"
    text: "argus report list, show and export give for the same saved snapshot the exit code, the output, the JSON document and the messages of the TypeScript argus: the latest and a named snapshot, every queue, settled candidates, pages of 50, parts, reviews and evidence by id, and snapshots, indexes and templates that are missing, damaged or of another project"
    checks: [reports, recordings]
  - id: "AC-2"
    text: "At a terminal argus report show and argus report verify offer the same choices with the same labels and hints as the TypeScript argus, and take the same answers"
    checks: [reports, recordings]
  - id: "AC-3"
    text: "argus report export --html writes one private page that is new, names the verdict template it made, and leaves what is already there as it is"
    checks: [reports, recordings]
  - id: "AC-4"
    text: "Around the plan, argus report create and argus report verify do what the TypeScript argus does for the same plan: they save the snapshot, the template and the verdicts with the same names and contents and print the same summary, and verify works under the cache lock and gives it back after a success and after a failure"
    checks: [reports, recordings]
  - id: "AC-5"
    text: "Planning a review is one call that both commands share, and the only one of argus report that is not ported"
    checks: [plan]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-7"
    text: "argus/AGENTS.md says how the report commands work, and argus/docs/changes-from-ts.md names every deliberate difference"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  reports:
    run: "sh argus/scripts/test.sh -k report-command:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in report-list report-show report-export report-pages report-html report-pickers report-damage report-planned; do test -s argus/fixtures/typescript/command-$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  plan:
    run: "test \"$(grep -rl 'fail unfinished(' argus/src/commands | sort | tr '\\n' ' ')\" = 'argus/src/commands/report/fresh_report.blood argus/src/commands/review.blood '"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '`report-command:`' argus/AGENTS.md && grep -q 'fresh_report' argus/AGENTS.md && grep -q 'argus report' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The commands of `packages/argus/src/commands/report/` work on what `argus report create` saved: a snapshot, its index of candidates and its verdict templates. The Blood argus has the code that reads and writes these files, the parts for agents and the HTML page, but its commands stop after their arguments.

This task ports the five commands. `list`, `show` and `export` become complete. `create` and `verify` plan the review anew, and the planner is ported on another branch, so everything around the plan is written here and the plan itself is one call, `fresh_report` in `commands/report/fresh_report.blood`, which whoever ports `argus run` fills in.

Snapshots for the comparison are made by the TypeScript argus from synthetic plans. No test plans a real project, calls a model or uses the network.

Out of scope: `argus run`, packaging, and changes to `packages/argus`.

Verify with `sh argus/scripts/test.sh -k report-command:`; `sh argus/scripts/record.sh <checkout> -k report-command:` runs both programs on the same state directories again.
