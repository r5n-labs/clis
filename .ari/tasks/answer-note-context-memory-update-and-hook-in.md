---
title: "Answer note context memory update and hook in the Blood ari"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: []
criteria:
  - id: "AC-1"
    text: "The program ari answers note, context and memory with the exit code, the standard output, the standard error and the changes of the TypeScript program, as text and with --json, and takes the text of a note from its words, a file or the standard input"
    checks: [program]
  - id: "AC-2"
    text: "The program ari answers every event of ari hook with the decision, the exit code and the streams of the TypeScript program, also for an empty, a broken and a closed standard input; it prints nothing that TypeScript does not print, and denies what it cannot check before an edit or a command"
    checks: [program, callers]
  - id: "AC-3"
    text: "The program ari answers ari update as the TypeScript program does, finds the package manager from its own place, and updates only for a person at a terminal"
    checks: [callers]
  - id: "AC-4"
    text: "The help, the options and the refusals of the five commands are those of the TypeScript program"
    checks: [program]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says which commands the program answers"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  program:
    run: "sh ariadne/scripts/test.sh -k 'program: ' -k 'cli: '"
    expect: pass
    timeout: 900
  callers:
    run: "sh ariadne/scripts/test.sh -k 'command: ' -k 'hook: ' -k 'update: '"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q 'run_named_command' ariadne/AGENTS.md && grep -q 'program:' ariadne/AGENTS.md && grep -q 'Unfinished' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The code of these commands is there, but only tests call it: the program itself still refuses all of them. This task joins them to the command line and compares the whole program with TypeScript, because a function that is right can still be called with the wrong options, streams or exit code.

`ari hook` counts most. An agent runs it at nearly every step and reads its standard output as an answer, so a word too many breaks the agent, and a wrong exit code or an answer after a failure lets an edit pass that nobody checked.

The options of a command reach its function under the names of TypeScript. What only the tests had for this, the readers of flags, moves into the sources, and the tests use the parser of the program instead of their own.

No test may ask a real registry or start a real package manager: `ari update` runs with stand-ins on loopback and a search path of its own. No test may reach the home of a person: every one that starts the program calls `require_own_home` first.

Compare again with `sh ariadne/scripts/record.sh <checkout> -k program: -k cli: -k command: -k hook: -k update:`.
