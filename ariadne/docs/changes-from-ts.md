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

## Secrets, private data and local notes

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The scan and the redaction answer for a line of any length | A line of more than 65,536 bytes whose search takes too many steps is refused: `The search for secrets and private data gave up on line 2, which has 65538 characters` | the budget of Blood's engine, see above; "nothing found" would be a guess. Prose, minified code, source maps and base64 of several times that length are searched to the end. Refused are a line that repeats the first letters of a token, and more than 300,000 letters and digits without another sign between them |
| A local entry of any shape is compared with a text | An entry with such a line is refused: `The search for hosts, addresses and keys gave up on the local entry <id>` | a copy of it could not be found, and the text would look clean. More than 65,536 letters and digits without another sign are enough; an entry has at most 1,200 bytes unless the configuration allows more |
| The place of an echo can start or end inside a character above U+FFFF, and half of it stays | The whole character is hidden | texts are UTF-8 in Blood and cannot be cut there; it happens only behind a hidden character that kept a letter and its mark apart, or behind an id with less than twelve digits |

## Configuration

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `routing` and `review.agent` may name an agent `constructor` or another property that every JavaScript object has, although `agents` does not define it | refused: `<path> names agent "constructor", which agents does not define` | TypeScript finds the property of the object instead of an agent; the task would only fail when the agent starts |

## Front matter

Contracts, knowledge entries and packs are read with the YAML package of Blood instead of `Bun.YAML`. No text gives another value than with TypeScript; these are refused although TypeScript reads them, or refused in other words:

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `<label> is not valid YAML (YAML Parse error: Unexpected token)` | `<label> is not valid YAML (unexpected indentation at line 3, column 1)` | the words of the parser differ, and Blood's name the place |
| A text may both be broken and repeat a key: Bun reports one of the two | Blood may report the other | the parsers give up at different places |
| A plain text may start with a comma in block style (`title: , x`), and a comma in the first column may follow a bracket, a key without a value or a comment | refused | not YAML; quote the text or indent the comma |
| Control characters, U+FFFE and U+FFFF may stand outside quotes | refused | not YAML; ari itself writes every text in quotes |
| A tag or an anchor may stand before `?`, a tag before a mapping whose first key is a number, true, null or tagged, a lone `!` before nothing | refused | Bun gives the tag to the key as well, or reads it in brackets and in lines in two ways |
| A text may start with a `...` line, or with a byte order mark in a later line | refused | Bun counts one more document, or reads the mark as a letter |
| Tabs may stand among the blanks of a block scalar; an empty one that names its indentation and keeps its line breaks (`a: \|2+`) may be followed by a last line of blanks | refused in some places where Bun reads them | the two parsers draw the line elsewhere, and Bun counts one more line break for the second |
| A value may be nested as deep as memory allows, and aliases may repeat each other without end | more than 128 levels, more than 100,000 values with every alias counted as what it stands for, and more than 1,000 brackets left of their mapping are refused | limits against files made to exhaust ari |
