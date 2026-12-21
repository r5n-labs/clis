---
title: "Treat a published atlas private file as written"
pack: "autonomous"
priority: "high"
scope:
  - packages/atlas/src/services/file-output.ts
  - packages/atlas/src/services/file-output.test.ts
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "'atlas init' and 'atlas export' without --force exit 0, print their JSON report and leave the complete 0600 file at the destination when removing the temporary file after the link fails, whether the temporary file vanished (ENOENT) or cannot be removed (EBUSY)"
    checks: [published]
  - id: "AC-2"
    text: "A vanished temporary file leaves only the published file in the directory, and a run with no fault behaves as before"
    checks: [published]
  - id: "AC-3"
    text: "Existing destinations, forced overwrites, non-file targets and write failures keep their tags, messages and file modes"
    checks: [unchanged]
checks:
  published:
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
`writePrivateFile` publishes a file by writing a temporary sibling and linking it to the destination, so the link fails with an existing destination instead of replacing it. After the link succeeded it removed the temporary file with a plain `rm`, inside the same `try` that turns every failure into `AtlasWriteFailed`.

- **The defect.** When that last `rm` threw (the temporary file was deleted by something else, or a Windows virus scanner held it), `atlas init` or `atlas export` reported a failed write although the destination was complete. A rerun then failed with `AtlasOutputExists`, so the user could not tell that the first run had worked.
- **The fix.** The temporary file is removed best-effort after the publish. A failure of that removal is ignored, and the failure path shares the same helper.
- **Left alone.** A crash between the write and the link still leaves a `.<name>.<uuid>.tmp` file. cli-core installs no signal handlers and `cli.main()` is the only exit point, so a cleanup in this service would have to reimplement the exit codes; the window is a few milliseconds.

Verify with `bun test packages/atlas/src/services/file-output.test.ts --timeout 30000`: it runs the real CLI in a subprocess that makes `link` delete the temporary file or `rm` of it throw, and fails on the previous behaviour.
