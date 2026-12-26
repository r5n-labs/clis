---
title: "Port argus to Blood: report data, review snapshots and verdicts"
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
  - argus/src/domain/syntax/**
depends: []
criteria:
  - id: "AC-1"
    text: "A report made from a review plan has the review ids, definition ids, context ids, statuses, candidate selection, counts and member order of TypeScript, for evaluated, pending and blocked items, for a context or a question that several items share, and for skipped files, as recorded from TypeScript"
    checks: [report, recordings]
  - id: "AC-2"
    text: "The candidates, their queues, the index document, the verification summary and a report read back from a snapshot are those of TypeScript, also for choices named like members of a JavaScript object"
    checks: [report, recordings]
  - id: "AC-3"
    text: "Saving a report writes the snapshot, its candidate index and latest.json byte for byte as TypeScript does, with the same snapshot id, modes and shared evidence; saving the same report again keeps the snapshot; either version reads what the other wrote"
    checks: [snapshot, recordings]
  - id: "AC-4"
    text: "A snapshot or an index that was changed, belongs to another project or protocol, lacks evidence or has an unsupported version is refused with TypeScript's message and hint, and a snapshot without separate evidence is still read"
    checks: [snapshot, recordings]
  - id: "AC-5"
    text: "A submission is resolved against the files of its snapshot, and importing verdicts writes TypeScript's files, saves nothing when one of them is stale or its evidence changed, and joins the saved verdicts to a report"
    checks: [snapshot, recordings]
  - id: "AC-6"
    text: "The verdict templates of a snapshot are created once, are never overwritten, and are listed with their time and progress, newest first"
    checks: [snapshot, recordings]
  - id: "AC-7"
    text: "Evidence that contexts share is fingerprinted once when a snapshot is saved and checked once when it is read, each context is fingerprinted once however many questions share it, and a report takes over the contexts of its plan without copying them"
    checks: [report, snapshot]
  - id: "AC-8"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  report:
    run: "sh argus/scripts/test.sh -k report:"
    expect: pass
    timeout: 900
  snapshot:
    run: "sh argus/scripts/test.sh -k snapshot:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in report-data report-queues report-snapshots report-verdicts report-damage; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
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
Argus turns a review plan into a report, saves it as a review snapshot, and later joins the verdicts of a reviewer to it. This task ports that data and its files: `reports/report-data.ts`, `candidates.ts`, `selection.ts`, `queues.ts`, `verification-summary.ts`, `report-index.ts`, `schema.ts`, `SharedEvidence.ts`, and what is missing of `verification/` (`ReviewSnapshotStore.ts`, `snapshot-index.ts`, the writing half of `VerificationStore.ts`).

Ids are hashes of canonical JSON, and a snapshot is accepted only when its hash matches, so a snapshot or a verdict that either version wrote must be byte for byte what the other would have written.

The planner does not exist in Blood yet. The tests build review plans themselves, and the reference side builds the same plan for the TypeScript code from the same description.

Out of scope: the handoff for agents, the texts that commands print, the HTML viewer (tasks of their own), and the command line.

Verify with `sh argus/scripts/test.sh -k report:` and `-k snapshot:`; `sh argus/scripts/record.sh <checkout> -k report:` compares with TypeScript again.
