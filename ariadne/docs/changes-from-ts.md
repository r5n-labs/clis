# Changes from the TypeScript Ariadne

Every deliberate difference between the Blood Ariadne and `packages/ariadne`, with its reason. A difference that is not listed here is a bug.

## Command line

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A failure is drawn with a frame and colours | `error:`, `hint:` and `caused by:` lines on stderr | the house style of the CLIs written in Blood; the JSON document is the same |
| Every command | `ari` answers `--version` and `--help` and refuses all other words with exit 1 | the commands arrive with later slices; a refusal is better than an answer that is not true |

## Signals and programs

| TypeScript | Blood | Reason |
|------------|-------|--------|
| SIGHUP, SIGINT or SIGTERM ends ari by the signal itself when no clean-up is registered, and in the middle of anything | ari notices the signal at its next wait, cleans up and always exits with 129, 130 or 143 | one way out for every command; a shell shows the same code for both |
| A git command that runs when the signal arrives goes on | it gets SIGTERM, two seconds, then SIGKILL, before ari cleans up | git removes its lock files on SIGTERM, and nothing runs on behind the back of the clean-up |
| A wait for a lock hears no signal until it is over, up to ten seconds | it ends at once | the wait is the same as any other |
| `ps`, which tells the start of a process, is looked up in every entry of `PATH` | in the absolute entries only, like git | an entry such as `.` lets a project put a program of its own in the way |
| The start of ari's own process is asked for once | once for each lock | a call takes about 3 ms on macOS and none on Linux |
| A process group with the number 0 or 1 in a run file would get the signals | nothing is sent | 0 is ari's own group and 1 every process of the user; no group that ari starts has them |

## Files

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `<file> is not valid JSON (JSON Parse error: Expected '}')` | `<file> is not valid JSON (expected str, found Token.End at 1:2 (byte 1))` | the words of the parser differ, and Blood's name the place |
| `EPERM: operation not permitted`, and the names of rare errors of the system | `EACCES: permission denied`, and the words of the system for a rare error | Blood gives both refusals as one kind |
| Without `HOME`, the home comes from the account by a call of the system | from the program that knows the accounts (`id -P` or `getent`), and a failure `Ari cannot tell the home directory of this user` when it is missing | Blood has no such call; the directory is the same |
| `Cannot edit JSON`: a text that is not JSON gives the words of the parser alone, and one with something behind its value is changed | `Cannot edit JSON: <words of the parser>` for both | ari reads the text before it changes it, so neither happens in a command; a file that is no JSON must not be written |
| A line of the journal, a record in an earlier commit or a state file such as the receipts of an installation may hold half a surrogate pair | it is read with U+FFFD in its place | such a file is no JSON for a strict reader, and ari would count or undo less without a word |

## Patterns

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A search takes as long as it needs | A search that takes more than 10 million steps from one place, or too many in a text of more than 65,536 bytes, is a failure | Blood's engine has a budget; an answer of "nothing found" would hide a secret or let a command pass |
| Without the flag `u`, a match can end inside a character above U+FFFF | That search is a failure | texts are UTF-8 in Blood and cannot be cut there; it can happen with a backslash before such a character in a shell command, and the port of that code reads whole characters instead |

## Values

| TypeScript | Blood | Reason |
|------------|-------|--------|
| JSON may hold half a surrogate pair (`"\ud800"`) | Such a document is refused like one that is not JSON | texts are UTF-8 in Blood and cannot hold it |
| JSON may be nested as deep as memory allows | A document with more than 128 levels is refused, and a line of the journal like that counts as no event | the limit of Blood's reader; the files of ari have fewer than ten |
| An integer may be as large as a double | An integer from 2^64 on is refused: `<path> is too large: ari counts up to 18446744073709551615` | counts are 64-bit integers; the refusal names the reason instead of rounding |
| A glob may repeat a `!(..)` that has an empty alternative, such as `*(a\|!())` | Such a glob is refused: `repeats a !(..) that has an empty alternative, which ari cannot match` | what it matches depends in `Bun.Glob` on the order in which it tries things, and a scope must not be decided differently without a word |

## Configuration

| TypeScript | Blood | Reason |
|------------|-------|--------|
| `routing` and `review.agent` may name an agent `constructor` or another property that every JavaScript object has, although `agents` does not define it | refused: `<path> names agent "constructor", which agents does not define` | TypeScript finds the property of the object instead of an agent; the task would only fail when the agent starts |

## Trust

| TypeScript | Blood | Reason |
|------------|-------|--------|
| The commands that a person is asked about stand in a frame | on plain lines on stdout, below `Commands that ari would run for this repository` | the house style of the CLIs written in Blood; the lines are the same |
| A trust record may hold half a surrogate pair in its texts | such a record counts as none, so ari asks again | texts are UTF-8 in Blood; a digest or a path that only resembles another one must not count as trust |

## Signatures

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A signature whose key has the type `constructor`, or the name of another property that every JavaScript object has, ends in an internal error (`TypeError`) | refused: `a constructor key cannot make a ssh-ed25519 signature` | TypeScript finds the property of the object instead of the kinds of signatures; no such key exists, and ari refuses in both versions |

## Shell commands

| TypeScript | Blood | Reason |
|------------|-------|--------|
| About ten thousand commands inside each other, each one in a here-document of the one before, end in an internal error (`RangeError`), which the hook answers with `ari could not check this before-shell event: Maximum call stack size exceeded.` | above 1,000 commands inside each other the same answer names the reason: `More than 1,000 commands stand inside each other` | the hook must answer, and each level is read again for the one above it, so many levels take long |
| A string of about 20 MB between double quotes that holds more than a million here-documents is split at its first quote | read to its closing quote | the pattern of TypeScript gives up at a limit of its engine |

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

## Decisions

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A base commit whose configuration requires signatures and holds a value that only Blood refuses (see [Values](#values) and [Configuration](#configuration)) requires them | every command that asks for the rule fails with the refusal | the answer "nothing has to be signed" would let the working tree turn the rule off |
| The time of a decision may have any form that `Date.parse` takes, some of them in the zone of the machine | the form that ari writes, `2026-01-05T10:00:00.000Z`; another one gives `the decision's time <time> cannot be read`, as a time that is none does in TypeScript | a person signs only times that ari wrote, and the same record must not be good on one machine and bad on another |
| The payload of a signature may hold half a surrogate pair | it does not match: `payload` | texts are UTF-8 in Blood; ari never signs such a text |
