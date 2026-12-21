---
title: "Address review: Report success once a private file is published"
pack: "basic"
priority: "high"
scope:
  - packages/atlas/src/services/file-output.ts
  - packages/atlas/src/services/file-output.test.ts
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The fault-injection tests prove that each injected fault fired: a run with a fault records it, a run without a fault records nothing, and a changed temporary-file name or an unhonoured mock makes the test fail instead of passing as the happy path"
    checks: [injected]
  - id: "AC-2"
    text: "When the temporary file cannot be removed after the destination is published, 'atlas init' and 'atlas export' still exit 0 with their JSON report, keep stdout to that one document, and name the leftover temporary file in a warning on stderr; a clean run prints no such warning"
    checks: [injected]
  - id: "AC-3"
    text: "Published files, forced overwrites, existing destinations, non-file targets and write failures keep their tags, messages and 0600 mode"
    checks: [unchanged]
checks:
  injected:
    run: bun test packages/atlas/src/services/file-output.test.ts --timeout 30000
    expect: pass
    timeout: 300
  unchanged:
    run: bun test packages/atlas/src/commands/init.test.ts packages/atlas/src/commands/export.test.ts packages/atlas/src/commands/validation.test.ts --timeout 30000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/atlas
  - bun run lint:size
budget:
  attempts: 3
---
Follow-up to the review of `fix(atlas): report success once a private file is published`. The review approved the fix and raised two minor points about `packages/atlas/src/services/file-output.ts` and its test.

- **The fault may not fire.** The test injects its faults with `mock.module("node:fs/promises")` in a `bun --eval` subprocess and recognises the temporary file with a regex that copies its naming. If a Bun release stopped honouring the mock for built-ins, or the naming changed, every fault case would run the happy path and pass on old and new code alike. The injection now appends the fault it fired to a marker file outside the project directory, and each test asserts that marker: the fault name for a fault case, nothing for the control case.
- **A silent leftover.** When the temporary file cannot be removed after the publish (`EBUSY`, `EPERM`), a second hard link to the exported 0600 file stays in the directory without a word. The removal stays best-effort and never fails the command, but a failed removal now logs a warning on stderr that names the leftover path, through the framework's `log.warn` with `process.stderr` as its output, as `atlas init` does for hidden profiles. A forced rename and a clean removal print nothing.

Verify with `bun test packages/atlas/src/services/file-output.test.ts --timeout 30000`. The new assertions fail on the previous behaviour: the marker assertions need the injection to record its faults, and the locked case needs the warning.
