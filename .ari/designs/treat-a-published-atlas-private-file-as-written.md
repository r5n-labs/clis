# Treat a published atlas private file as written

## Problem

`atlas init` and `atlas export` (without `--force`) write through `writePrivateFile` in `packages/atlas/src/services/file-output.ts`.

- It writes a temporary sibling (`.<name>.<uuid>.tmp`, mode 0600), then calls `link(temp, destination)`, which fails with `EEXIST` instead of replacing an existing file.
- Once the link has succeeded the destination is complete and published. The code then calls `rm(tempPath)` without `force`, inside the same `try` whose `catch` rethrows, and `writePrivateFile` wraps every non-`Exit` error as `AtlasWriteFailed`.
- When that final `rm` throws, the command reports "Failed to write ..." although the file is there. Two ways it throws:
  - Something else already deleted the temporary file, so the plain `rm` fails with `ENOENT`.
  - On Windows, a virus scanner holds the file, so `rm` fails with `EBUSY` or `EPERM`.
- A rerun then fails with `AtlasOutputExists`, so the user cannot tell that the first run had worked.

A TLA+ model of the function (`failureHonest` property) found the counterexample: P1 links, an interfering actor removes the temporary file, P1's `rm` fails and the result is `writeFailed` while `published` is true.

## Context

- `writePrivateFile` has two callers, `commands/init.ts` (no force) and `commands/export.ts` (`--force` optional). Only the no-force branch links; the force branch uses `rename`, which leaves no temporary file behind.
- The failure path already removes the temporary file with `rm(tempPath, { force: true }).catch(() => undefined)`.
- `packages/atlas/src/commands/validation.test.ts` and `export.test.ts` pin the tags (`AtlasWriteFailed`, `AtlasOutputExists`, `AtlasOutputNotFile`), the messages and the 0600 mode; they must stay green.
- cli-core installs no signal handlers and `cli.main()` is the only exit point, so a crash or Ctrl-C between the write and the link leaves the temporary file behind whatever this function does.
- Knowledge consulted:
  - no-source-or-test-file-may: the new test goes in a file of its own beside the service.

## Options

1. **`rm(tempPath, { force: true })` inside the existing `try`.** It fixes `ENOENT` but not `EBUSY` or `EPERM`, which still land in the `catch` and become `AtlasWriteFailed`.
2. **Move the removal out of the `try` and make it best-effort (chosen).** It fixes every way the removal can fail, because the destination is already published when it runs. Cost: a locked temporary file is left behind silently, as a second hard link to a 0600 file of the same owner and mode.
3. **Also remove the temporary file on SIGINT and SIGTERM.** It would narrow the crash window, but the window is milliseconds long and a handler in this service would have to reproduce the exit codes that `cli.main()` owns. It is out of proportion for an accepted limitation.

## Decision

Option 2.

- `writeThroughTemporaryFile` returns right after a successful `rename` (force branch) and ends the `try` right after the `link` (no-force branch).
- After the `try`/`catch`, a new helper `discardTemporaryFile(tempPath)` runs `rm(tempPath, { force: true }).catch(() => undefined)`. The existing `catch` uses the same helper, so both paths clean up the same way.
- The unpublished paths are unchanged: a link that fails with `EEXIST` still throws `AtlasOutputExists` and removes the temporary file, and any other failure still becomes `AtlasWriteFailed`.
- Regression test `packages/atlas/src/services/file-output.test.ts` runs the real CLI (`atlas init --json`, `atlas export --json`) in a subprocess whose preload wraps `node:fs/promises` with `mock.module`:
  - `vanishedTemporaryFile`: `link` publishes, then deletes the temporary file, so the next `rm` sees `ENOENT`.
  - `lockedTemporaryFile`: `rm` of a temporary file throws `EBUSY`.
  - `none`: a control run proves the harness itself does not break the happy path.
  - Each case asserts exit 0, the JSON report, the file content and mode 0600; the vanished case also asserts the directory holds only the published file. The four fault cases fail on the previous code with exit 1.
- The test must not use `process.env.PATH` tricks or change shared helpers (`src/testing/helpers.ts`); it uses `runProcess`, `cliEnv` and `CLI_ENTRY` as they are.

## Acceptance criteria

- AC-1: `atlas init` and `atlas export` without `--force` exit 0, print their JSON report and leave the complete 0600 file at the destination when removing the temporary file after the link fails, whether the temporary file vanished (`ENOENT`) or cannot be removed (`EBUSY`).
- AC-2: A vanished temporary file leaves only the published file in the directory, and a run with no fault behaves as before.
- AC-3: Existing destinations, forced overwrites, non-file targets and write failures keep their tags, messages and file modes (`init`, `export` and `validation` test files stay green).

## Scope

- `packages/atlas/src/services/file-output.ts`: the removal moves out of the `try`, with one small helper.
- `packages/atlas/src/services/file-output.test.ts`: the new regression test.
- Nothing else: callers, error tags, constants, the shared test helpers and the other atlas commands stay as they are.

## Risks and open questions

- A temporary file that cannot be removed stays next to the published file, silently. It is a hard link to the same 0600 inode, so it exposes nothing the destination does not, but a user would find an unexplained dotfile. Reporting it would need a logger in a service that has none; accepted.
- The test relies on `mock.module` for a built-in module inside a `bun --eval` subprocess. The sisyphus tests use the same technique for their prompts module; the control case fails loudly if a Bun release stops honouring it for `node:fs/promises`.
- A crash between the write and the link still leaves a temporary file; this change does not claim to remove that limitation.
