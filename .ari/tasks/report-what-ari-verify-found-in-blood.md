---
title: "Report what ari verify found in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["recompute-the-gates-of-a-task-for-ari"]
criteria:
  - id: "AC-1"
    text: "A rule of verify that can be broken without a test noticing gets a history of its own, compared with TypeScript, unless breaking it cannot change an answer"
    checks: [verify]
  - id: "AC-2"
    text: "ari verify prints the same text, the same document and the same progress lines as in TypeScript and gives the same exit code, and it refuses the same options, references and configurations with the same words"
    checks: [text, recordings]
  - id: "AC-3"
    text: "What a command printed or a person wrote stays in its place in the text: no line of it reads as a verdict of ari, and none is an order to the log of CI or to the terminal"
    checks: [text, recordings]
  - id: "AC-4"
    text: "ari verify --replay runs the checks of the done tasks whose scope changed, and names the same tasks, regressions and knowledge as in TypeScript"
    checks: [text, recordings]
  - id: "AC-5"
    text: "ariadne/AGENTS.md names the parts of the report, who provides the progress lines and how the stories of verify are made"
    checks: [guides]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  verify:
    run: "sh ariadne/scripts/test.sh -k verify:"
    expect: pass
    timeout: 1800
  text:
    run: "sh ariadne/scripts/test.sh -k verify-text:"
    expect: pass
    timeout: 1800
  recordings:
    run: "test -s ariadne/fixtures/typescript/verify-text.txt && test -s ariadne/fixtures/typescript/verify-replay.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '### Reporting' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari verify` is what CI and the hook before a push run. The two tasks before this one read the history and judge the tasks; `verify(root, mode)` gives the report. This one adds what a person and CI see of it: the command with its options and exit codes, the text, the progress on standard error, and `--replay`, which runs the checks of done tasks again when their scope changed.

The rules that no test notices come first, so that no wrong answer hides behind the new text. Breaking each rule on purpose in a throwaway copy shows which ones they are.

The counterparts are `packages/ariadne/src/commands/memory/verify.ts` and `packages/ariadne/src/services/replay.ts`. The command is a function that gives a `clikit.Outcome`; the parsing of the arguments and the wiring into `main` belong to a later slice.

A log of CI reads some lines as orders, and a person reads `ok` at the start of a line as a verdict. What a command printed or a person wrote must therefore stay in its place in the text.

CI runs the area `verify:` in the suite and once more for the closed tasks, so its time counts twice. The stories therefore start git without the wrapper of the shell and ask for the places of a home only once, as the stories of `ari run` do. The tests of the command start with `verify-text:`, so the area `verify:` does not run them as well.
