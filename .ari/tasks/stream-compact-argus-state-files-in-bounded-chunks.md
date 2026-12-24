---
title: "Stream compact Argus state files in bounded chunks"
pack: "autonomous"
priority: "low"
labels: ["blood-port", "argus"]
scope:
  - argus/src/domain/jsjson.blood
  - argus/src/domain/jsjson_tests.blood
  - argus/src/services/state_files.blood
  - argus/src/services/state_files_tests.blood
  - argus/src/services/run_reports.blood
  - argus/src/services/run_reports_tests.blood
  - argus/docs/changes-from-ts.md
  - .ari/designs/stream-compact-argus-state-files-in-bounded-chunks.md
lock:
  - packages/argus/**
  - packages/core/**
depends:
  - "port-argus-to-blood-config-and-state"
criteria:
  - id: "AC-1"
    text: "A compact state file (`write_json(..., compact=true)`, used for run reports) reaches its temporary file while later values are still being encoded, as `writeCompactJson` in packages/argus/src/storage/compact-json.ts does: pending text is written to the descriptor once it reaches 1 MiB (1,048,576 bytes), so at most 1 MiB plus the value being encoded is held unwritten, and the whole document is never built as one string. The bytes written stay exactly `compact_json(v)` followed by a newline, and the atomic rename, mode 0600 and directory mode 0700 are unchanged"
    checks: [state, blood]
  - id: "AC-2"
    text: "A `state:` test pins AC-1 with structural counters, never wall-clock time: writing a compact document of more than 4 MiB reaches the descriptor in more than one write, the longest pending text never exceeds 1 MiB plus the longest single value, and the file equals `compact_json(v)` and a newline. A second `state:` test pins the bytes of a small document, an empty object and an empty list against `JSON.stringify` output generated from packages/argus"
    checks: [state]
  - id: "AC-3"
    text: "Every other Argus test still passes, `sh argus/scripts/check.sh` reports no findings, and every touched file stays under 1000 lines"
    checks: [all, blood]
checks:
  blood:
    run: sh argus/scripts/check.sh
    expect: pass
    timeout: 1800
  state:
    run: "sh argus/scripts/test.sh -k state:"
    expect: pass
    timeout: 1800
  config:
    run: "sh argus/scripts/test.sh -k config:"
    expect: pass
    timeout: 1800
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 3000
invariants:
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood `compact_json` builds a whole run report as one string and `write_atomically` writes it in one go, so a report of tens of MB is held twice (as the `std.json.Value` and as the string), while the TypeScript writer flushes to the descriptor every 1 MiB and packages/argus/tests/storage/encoding.test.ts pins that with a counter. This task restores the bounded streaming. It comes from the review of the config and state slice and starts only after that slice is done.

Verify with `sh argus/scripts/test.sh -k state:` and by reading the counters the new test asserts.
