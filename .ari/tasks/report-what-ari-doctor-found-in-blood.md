---
title: "Report what ari doctor found in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock: []
depends: ["check-the-state-of-a-repository-for-ari"]
criteria:
  - id: "AC-1"
    text: "The report has the same checks in the same order, the same skipped checks with their reasons and the same document and lines for a person as TypeScript: outside a repository, in one without ari, in a whole installation, with a configuration that cannot be read, without git and without ari on the search path"
    checks: [report]
  - id: "AC-2"
    text: "A check that fails becomes a line of the report with a way out, and the others go on; an interruption ends the command"
    checks: [report]
  - id: "AC-3"
    text: "The program answers ari doctor and ari doctor --json with exit 0, or with exit 1 when a check fails, and its help is the one of TypeScript"
    checks: [report, words]
  - id: "AC-4"
    text: "The whole report changes, makes and removes no file below the home, in the repository or in its git directory"
    checks: [report]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the function that gives the report"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  report:
    run: "sh ariadne/scripts/test.sh -k 'doctor: the whole report' -k 'doctor: a report' -k 'doctor: no check' -k 'doctor: the program'"
    expect: pass
    timeout: 900
  words:
    run: "sh ariadne/scripts/test.sh -k 'cli: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'run_doctor(cwd, version)' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
This ports `packages/ariadne/src/services/doctor/run.ts` and `commands/doctor.ts`: which check runs where, in which order, and what happens to one that fails. The checks themselves came with the two tasks before; the rendering is there and gets its command.

`ari doctor` only looks, and it reads the home of the user. Its tests are stories of an installation, whose harness refuses a home and git hooks outside its own tree before each step.

Compare with TypeScript through `sh ariadne/scripts/record.sh <checkout> -k 'doctor: '`. A recording holds no process number, time, host name or message of git or of the operating system.
