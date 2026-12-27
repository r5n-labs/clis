---
title: "Port argus to Blood: the review planner"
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
depends: [port-argus-to-blood-projects-and-contexts, port-argus-to-blood-the-review-runner-and]
criteria:
  - id: "AC-1"
    text: "A plan has the items, contexts, input hashes, question hashes, blocked reasons and counts of TypeScript for every preset and context mode, with and without a base revision, with paths that a run is limited to, with small request limits and with an endpoint of its own"
    checks: [planner, recordings]
  - id: "AC-2"
    text: "A cache that TypeScript wrote answers a plan of Blood without one new request"
    checks: [planner, recordings]
  - id: "AC-3"
    text: "An answer that asks for more context leads to one follow-up question with the notes of TypeScript, or to none when there is nothing to add or no room for it, in a new plan and in the refresh of a running one"
    checks: [planner, recordings]
  - id: "AC-4"
    text: "A context carries its id in the plan, so batches, receipts and reports hash none again; a refresh appends contexts and changes none; a new plan holds no context that no question asks about; counters and places pin this"
    checks: [planner, runner, reports]
  - id: "AC-5"
    text: "Everything ported before still passes"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  planner:
    run: "sh argus/scripts/test.sh -k planner:"
    expect: pass
    timeout: 900
  runner:
    run: "sh argus/scripts/test.sh -k runner:"
    expect: pass
    timeout: 900
  reports:
    run: "sh argus/scripts/test.sh -k report:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in planner-plans planner-presets planner-cache planner-follow-ups; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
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
  attempts: 4
---
A review plan is the list of questions that a run asks, each with its context, its place in the cache and the reason why it cannot be asked. This task ports `services/ReviewPlanner.ts` and puts the id of a context into the plan.

Decisions:

- `ReviewPlan.contexts` holds each context with its id, as a report does. The planner has to hash a context anyway to find its answers, so the memory that batches kept for this goes away, and so does the second function that writes a context as JSON.
- The planner keeps the project and its indexes while a run goes on, because a refresh builds more contexts. It appends them, and a context at a place that exists stays as it is.
- Before a plan is handed out, contexts that a follow-up replaced are dropped. TypeScript left that to its garbage collector.
- The command that needs a base revision for questions about changes, and the paths of `--only`, stay with the commands. The planner takes the project as it was read.
- Scripts of Godot and the evidence for translations join in the task after this one, when their branch is finished.

Out of scope: the commands, GDScript.

Verify with `sh argus/scripts/test.sh -k planner:`; `sh argus/scripts/record.sh <checkout> -k planner:` compares with TypeScript again.
