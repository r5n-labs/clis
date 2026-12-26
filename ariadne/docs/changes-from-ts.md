# Changes from the TypeScript Ariadne

Every deliberate difference between the Blood Ariadne and `packages/ariadne`, with its reason. A difference that is not listed here is a bug.

## Command line

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A failure is drawn with a frame and colours | `error:`, `hint:` and `caused by:` lines on stderr | the house style of the CLIs written in Blood; the JSON document is the same |
| Every command | `ari` answers `--version` and `--help` and refuses all other words with exit 1 | the commands arrive with later slices; a refusal is better than an answer that is not true |

## Patterns

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A search takes as long as it needs | A search that takes more than 10 million steps from one place, or too many in a text of more than 65,536 bytes, is a failure | Blood's engine has a budget; an answer of "nothing found" would hide a secret or let a command pass |
| Without the flag `u`, a match can end inside a character above U+FFFF | That search is a failure | texts are UTF-8 in Blood and cannot be cut there; it can happen with a backslash before such a character in a shell command, and the port of that code reads whole characters instead |

## Values

| TypeScript | Blood | Reason |
|------------|-------|--------|
| JSON may hold half a surrogate pair (`"\ud800"`) | Such a document is refused like one that is not JSON | texts are UTF-8 in Blood and cannot hold it |
| JSON may be nested as deep as memory allows | A document with more than 128 levels is refused | the limit of Blood's reader; the files of ari have fewer than ten |
| An integer may be as large as a double | An integer from 2^64 on is refused: `<path> is too large: ari counts up to 18446744073709551615` | counts are 64-bit integers; the refusal names the reason instead of rounding |
| A glob may repeat a `!(..)` that has an empty alternative, such as `*(a\|!())` | Such a glob is refused: `repeats a !(..) that has an empty alternative, which ari cannot match` | what it matches depends in `Bun.Glob` on the order in which it tries things, and a scope must not be decided differently without a word |
