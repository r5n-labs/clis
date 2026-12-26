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

## Project files and git

| Change | Reason |
| --- | --- |
| A machine without git, or one where it cannot be started, fails `Cannot resolve the base revision <base>: git could not be run` with the hint `Install git and make sure it is on PATH`. | The TypeScript Argus let the runtime's raw error escape. |
| A project file or directory that cannot be read for another reason than permission, for example because it was removed during the scan, fails `Cannot read project file: <path>` or `Cannot read project directory: <path>` with the operating system's reason. | A raw `ENOENT` or `EIO` reached the user as an unexpected crash. The tags `UnreadableFile` and `UnreadableDirectory` and their hint about `exclude` still mean missing permission only. |
| A symbolic link that takes the place of a file between its check and its opening fails `Source escapes project or is a symlink: <path>`. | The TypeScript Argus refused it too, with a raw `ELOOP`. |
| A verdict that names a pipe as evidence is dropped at once. | The TypeScript Argus opened the pipe and waited until something wrote to it. |
| A file whose name is not UTF-8 is listed with U+FFFD in the place of the invalid bytes, and fails by that name when the configuration selects it. | Blood strings are always valid UTF-8. The file is not passed over in silence, and one that nothing selects does no harm. |
| Names that differ in a letter outside the Latin alphabets of Europe, or in a symbol outside ASCII such as an emoji, are sorted by the code of that character, after all others. | `localeCompare` uses the Unicode collation tables, which Blood does not have. ASCII and the accented letters of Europe sort as before, whatever the language of the machine. The order decides where a file stands in a list and in the context of a question, so a question whose context holds two such files can be asked once more instead of being answered from the cache. |
| A few patterns in which `**` touches a group, such as `{**}**/**/` or `*{**/}`, decide some paths differently from `Bun.Glob`. | `Bun.Glob` treats such patterns in ways that follow from its implementation and from no rule. In 2.4 million random pairs of a pattern and a path 90 differed, and every one was of this kind; ordinary groups such as `{src,test}/**/*.ts` do not. |
| When several git commands of a snapshot fail, the first in a fixed order is reported. | The TypeScript Argus reported whichever ended first. |
| When the temporary directory of the diffs cannot be made, filled or removed, the failure names it: `Cannot create a temporary directory in <path>`, `Cannot collect changes: <path> could not be copied for its diff`, `Cannot collect changes: <path> could not be removed`. | Raw Node errors escaped. |

## Verification

| Change | Reason |
| --- | --- |
| A submission whose rationale is missing or no text is refused with `rationale must be a string`. | The validation library of the TypeScript Argus ended in a `TypeError` of its own there. |

## Syntax

| Change | Reason |
| --- | --- |
| A source of more than 2 GiB fails `Cannot parse <path>`, with the cause `The source is longer than tree-sitter can address`. | tree-sitter counts bytes in 32 bits. The TypeScript Argus cannot hold such a file in a string and ends in a raw error of the runtime while it reads the file. |

## Formats

| Change | Reason |
| --- | --- |
| A catalogue whose header entry has no `msgstr` gives the reason `The header entry has no msgstr`; a `msgstr` or `msgid_plural` with a comment before it and no `msgid` gives `A msgstr stands before the first msgid`. | gettext-parser ended in a `TypeError` there, and its text, `undefined is not an object`, was shown as the reason. The message and the line are the same. |
| The reason for an unknown keyword that starts with a character outside the Basic Multilingual Plane, such as an emoji, names U+FFFD. | gettext-parser reads UTF-16 code units one by one and named half of the character, which Blood strings cannot hold. |
| An escape for half a surrogate pair in a Godot string (`"\ud800"`) is U+FFFD. | JavaScript kept the half. Blood strings are always valid UTF-8, and Godot refuses such an escape itself. Two escapes that make up one character give that character, as before. |

## GDScript

| Change | Reason |
| --- | --- |
| An escape for half a surrogate pair in a script string (`"\uD83D"`) is U+FFFD. | JavaScript kept the half. Blood strings are always valid UTF-8, and Godot refuses such an escape itself. Two escapes that make up one character give that character, as before. |
| An expression that waits for more than 1000 others, such as a chain of 1001 calls, stays unresolved and is listed as such. | The TypeScript Argus followed five thousand calls, and at twenty thousand it ended in `Maximum call stack size exceeded`, which stopped the whole run. |
| `get_node` on a receiver that cannot be followed looks at that receiver once. | The TypeScript Argus looked twice at each link: a chain of 24 such calls took more than a minute, and every further one doubles that. The result is the same. |
| In a script with a syntax error the place named by `GDScript syntax not understood` can be another one near it. | tree-sitter weighs the ways to go on after an error by the bytes that it skips. The TypeScript Argus gave it UTF-16, where an ASCII character has two, and Blood gives it UTF-8. That accounts for more than half of the cases; the cause of the others is not known. Of 5,759 damaged scripts 314 named another place; both versions refuse the same scripts. |
| An expression that Argus does not know and that is longer than 200 bytes is told apart by its place in the file, not by its text. | The TypeScript Argus kept the whole text, so nested expressions added up to more than the file. It can only matter where an expression leads back to an equal one at another place; none of the compared scripts showed a difference. |
