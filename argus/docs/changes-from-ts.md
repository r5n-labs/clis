# Changes from the TypeScript Argus

The Blood Argus in `argus/` replaces `packages/argus` once it ships. It keeps the same features, file formats and messages; this file lists every deliberate difference and why, slice by slice. A difference that is not listed here is a bug.

## Release

| Change | Reason |
| --- | --- |
| Version 0.8.0, one native executable per platform instead of a Bun bundle | No Bun requirement; the next minor of the 0.7 line marks the breaking runtime change of a 0.x package. |

## Configuration

| Change | Reason |
| --- | --- |
| A JSON document that contains an escaped lone surrogate (`"\ud800"`) is refused as invalid JSON. | Blood strings are always valid UTF-8, so the code unit cannot be held; JavaScript would keep it and write it back escaped. Argus configurations never need one. |
| The cause of `Cannot read valid JSON from <path>` names Blood's parse position instead of JavaScript's `SyntaxError` text. | Blood's JSON parser reports a byte offset; the message, hint and exit code are unchanged. |
| A configuration file that is not valid UTF-8 fails `Cannot read valid JSON from <path>` with the cause `The file is not UTF-8`. | Node's `readFileSync(path, "utf8")` replaces each invalid byte with U+FFFD and goes on, so a Latin-1 file loads with its text silently changed, and the next edit writes the replacement characters back. Blood strings are always valid UTF-8, and refusing the file keeps the original bytes for a person to convert. |
| A working directory that cannot be read (removed while Argus starts) fails `Cannot read the working directory` with the operating system's reason. | `process.cwd()` let a raw `ENOENT` escape in the TypeScript loader. |
| A save whose target disappears after the file was loaded fails `Cannot save configuration: <path>` with the hint `Check file and directory permissions`. | The TypeScript editor let a raw `ENOENT` escape from `realpathSync`; the Blood one reports it like any other failed save. |

## Review state

| Change | Reason |
| --- | --- |
| Failures that the TypeScript store let escape as raw Node errors fail with a path and a hint: `Cannot save evaluation`, `Cannot save evaluation journal`, `Cannot read evaluation journal`, `Cannot read evaluation journals` when the journal directory cannot be listed, `Cannot remove evaluation journal`, `Cannot save run report`, `Cannot read run reports`, `Cannot read Argus cache lock`, `Cannot remove Argus cache lock`, and `Cannot create Argus cache lock` when the cache directory cannot be made. Overwriting a stale lock that fails is `CacheLockReplaceFailed`, as opening it already was. | Every failure names its operation, input and cause; a raw error reached the user as an unexpected crash. |
| A cache entry that is not valid UTF-8 fails `Invalid evaluation cache: <path>`, and a journal that is not valid UTF-8 fails `Invalid evaluation journal: <path>`, each with the hint for a damaged entry. | Node replaces invalid bytes with U+FFFD before parsing, so the TypeScript store could accept an answer whose text no longer matches what was written. A file Argus wrote is always UTF-8, so such bytes mean damage. |
| A lock owner whose `pid` is zero or negative is never stale. | `kill(pid, 0)` with such a pid probes a process group rather than a process, so the TypeScript Argus could replace a lock because some unrelated group was gone. Argus never writes such an owner. |
| A `run.lock` or reclaim file whose owner cannot be written, as on a full disk, is removed again before `Cannot create Argus cache lock: <path>` is reported. | The TypeScript store left the empty file behind, and a lock without an owner is never stale, so every later run was refused until a person removed it. |
| A cached or journalled answer that is not a JSON object is refused with `answer must be an object`. | The validation library of the TypeScript Argus ended in a `TypeError` of its own there. A person sees the same `Invalid evaluation cache` or `Invalid evaluation journal` as before. |
| When releasing the cache lock after a failure itself fails, that release failure is added to the causes of the first failure. | A `finally` in the TypeScript lock let the release failure replace the failure that mattered. |
| A run report that cannot be pruned is listed as `<path>: <reason>` with the operating system's description of the failure. | Blood has no Node error message to copy; the path and the reason are both still there. |
| Not finished yet: the cache lock is not released when SIGINT or SIGTERM ends the process, so `run.lock` stays and the next run on the same host replaces it as stale. | No Blood command holds the lock so far. The slice that adds the first one releases it as the TypeScript Argus does (`argus/AGENTS.md`, State) and removes this row. |

## Syntax

| Change | Reason |
| --- | --- |
| A source of more than 2 GiB fails `Cannot parse <path>`, with the cause `The source is longer than tree-sitter can address`. | tree-sitter counts bytes in 32 bits. The TypeScript Argus cannot hold such a file in a string and ends in a raw error of the runtime while it reads the file. |
