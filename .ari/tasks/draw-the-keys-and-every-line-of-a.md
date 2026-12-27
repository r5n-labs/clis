---
title: "Draw the keys and every line of a question inside its frame"
pack: "basic"
priority: "high"
labels: ["terminal-questions"]
scope:
  - packages/core/**
  - packages/ariadne/src/commands/approve-pick.ts
  - packages/ariadne/tests/cli/**
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - argus/scripts/reference-terminal.ts
  - package.json
  - bun.lock
lock:
  - packages/argus/src/**
  - clikit/**
depends: []
criteria:
  - id: "AC-1"
    text: "confirm, text, select and multiselect show the keys that work below the question, inside its frame, while the question is open, never as a line before it, and the keys are gone from the screen once a key answered or cancelled the question"
    checks: [questions]
  - id: "AC-2"
    text: "At a narrow width every row of an open question, of its typed text and of an answered one starts with the bar or a mark of the frame, also when the message has several lines"
    checks: [questions, picker]
  - id: "AC-3"
    text: "The list of bare ari approve puts the decisions that can be recorded as they are first and the ones that need a typed answer or reason after them, both in the order of the inbox, and the hint of the latter starts with what has to be typed; `a` still ticks all"
    checks: [picker]
  - id: "AC-4"
    text: "Esc, Ctrl-C, Ctrl-D, the end of input, JSON mode, a missing terminal and NO_COLOR behave as before"
    checks: [questions, prompting]
  - id: "AC-5"
    text: "The core README and the ariadne reference describe where the keys are and how the list is ordered"
    checks: [docs]
checks:
  questions:
    run: bun test packages/core/tests/questions.test.ts --timeout 60000
    expect: pass
    timeout: 300
  picker:
    run: bun test packages/ariadne/tests/cli/approve-picker.test.ts packages/ariadne/tests/cli/approve-picker-screen.test.ts --timeout 60000
    expect: pass
    timeout: 600
  prompting:
    run: bun test packages/core/tests/interactive.test.ts packages/core/tests/end-of-input.test.ts packages/core/tests/cli.test.ts --timeout 60000
    expect: pass
    timeout: 600
  docs:
    run: "grep -q 'last row of its frame' packages/core/README.md && grep -q 'need a typed answer or reason come last' packages/ariadne/docs/reference.md"
    expect: pass
    timeout: 30
invariants:
  - bun biome check
  - bun check
  - bun run lint:size
budget:
  attempts: 3
---
The TypeScript CLIs log the key hint of a question as a line of its own before the question, so it reads as the end of the previous one. `text` does not wrap its message, so the later lines of a message with several lines, and every line that the terminal wraps, start at column 0 outside the frame. The list of bare `ari approve` mixes decisions that need nothing typed with questions that need an answer, and `a` ticks all of them.

`@clack/prompts` draws instructions inside the frame of `select` and `multiselect` only, so these two get our keys as their instructions. `text` and `confirm` are drawn by core itself on the prompt classes of `@clack/core`, which is declared at the version that `@clack/prompts` already bundles. This framework is replaced by clikit soon, so nothing else changes: no new option for callers, and `a` still ticks all.

`argus/scripts/reference-terminal.ts` reads the screen of the TypeScript Argus and skips the key hint before a question; it has to skip the row inside the frame instead, so that a recording stays the same.

A reviewer runs bare `ari approve` in a repository with a proposed and an unproposed answer, at 80 columns and at 40.
