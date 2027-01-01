# Changes from the TypeScript Argus

The Blood Argus keeps the features, file formats, `_tag`s and messages of the TypeScript one, `@r5n/argus` up to 0.7.6. This file lists every deliberate difference and why. A difference that is not listed here is a bug. What it means for someone who updates is in [upgrading](upgrading.md).

## Release

| Change | Reason |
| --- | --- |
| Version 0.8.0 is one native executable per platform instead of a bundle that Bun runs. | No runtime has to be installed. Below 1.0.0 a minor version may drop platforms. |
| There is no binary for Windows, Intel Macs, musl-based Linux such as Alpine, or a glibc older than 2.36. Version 0.7 stays available there. | Blood builds for macOS on arm64 and for Linux with glibc on x64 and arm64. |
| The package holds a `sh` launcher at `bin/argus` and gets the binary from an optional dependency for each platform. `dist/cli.js` is gone. | npm and Bun install only the package that fits the machine. A script that started the file itself has to start `argus`. |
| The judgement benchmark is gone. | It was a script of the repository that called internals of the TypeScript Argus, and never part of the package. |

## Command line

| Change | Reason |
| --- | --- |
| Text is plain: no frame characters, and no colours but the red of `error:` and the dimmed hint of a failure at a terminal, where the help also breaks its lines between words. A failure begins with `error:`, its advice with `hint:`. The words are the same, and so are the streams they go to. | The words are the same in a log, in a pipe and at a terminal, and one writer serves every Blood CLI. `--json` was and is the form for scripts. |
| `argus completions <bash, zsh or fish>` prints a static completion script; TypeScript Argus had none. | Completion does not start the program on every Tab, and the scripts need no bash-completion package. |
| Questions and the menu of `argus -i` are drawn on stderr by `clikit`: the question, its choices with a pointer, one line of keys, and after the answer a record of the question and the answer. The questions, choices, their order and first answers are those of the TypeScript Argus. Only the choice under the pointer shows its hint; TypeScript showed those of all ticked choices as well. A question needs stderr to be a terminal as well as stdin and stdout. | Stdout stays the result of the command, and nobody would see a question on a redirected stderr. |
| An answer that is refused is asked for again below the complaint, with the refused text to correct. The complaint about an empty choice of presets is `Select at least one preset`. | TypeScript drew the complaint into the frame of the question. |
| `argus run --fail-on` with `candidates` or `confirmed` exits 1 when the review has open candidates or saved `confirmed` verdicts, and adds `failOn` to the JSON document. | TypeScript's `argus run` exited 1 only for blocked checks, so a CI job could not fail on findings. The help of `run` lists the new option. |
| Presets that a person picks, and answers that they flag anew, are taken in the order of the list. | TypeScript wrote them to the file in the order in which the person ticked them, which no question shows. The same choice now gives the same file. |
| A cause that the system or the JSON parser gave, after `caused by:` and in `causes`, is in the words of Blood, such as `<path>: No such file or directory`. | The texts of Node and of its parser belong to a runtime that is gone. The messages, hints, tags and exit codes are unchanged. |
| `argus -- --help` fails with `Unknown command: --help`. | What follows `--` is no option. TypeScript meant the same, but Bun took the first `--` away before Argus saw it. |
| `argus report export --sarif [path]` writes SARIF 2.1.0 for code scanning. | TypeScript 0.7 had only the LLM handoff and the HTML page. CI systems such as GitHub code scanning can show the candidates beside the code. |

## Configuration

| Change | Reason |
| --- | --- |
| A JSON document that contains an escaped lone surrogate (`"\ud800"`) is refused as invalid JSON. | Blood strings are always valid UTF-8, so the code unit cannot be held; JavaScript would keep it and write it back escaped. Argus configurations never need one. |
| The cause of `Cannot read valid JSON from <path>` names Blood's parse position instead of JavaScript's `SyntaxError` text. | Blood's JSON parser reports a byte offset; the message, hint and exit code are unchanged. |
| A configuration file that is not valid UTF-8 fails `Cannot read valid JSON from <path>` with the cause `The file is not UTF-8`. | Node's `readFileSync(path, "utf8")` replaces each invalid byte with U+FFFD and goes on, so a Latin-1 file loads with its text silently changed, and the next edit writes the replacement characters back. Blood strings are always valid UTF-8, and refusing the file keeps the original bytes for a person to convert. |
| A working directory that cannot be read (removed while Argus starts) fails `Cannot read the working directory` with the operating system's reason. | `process.cwd()` let a raw `ENOENT` escape in the TypeScript loader. |
| A save whose target disappears after the file was loaded fails `Cannot save configuration: <path>` with the hint `Check file and directory permissions`. | The TypeScript editor let a raw `ENOENT` escape from `realpathSync`; the Blood one reports it like any other failed save. |
| An answer that `flag` lists twice counts once towards `minConcernProbability`. | Its probability was added for each mention, so a check could be flagged by an answer that is not likely enough. |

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
| SIGHUP and SIGQUIT release `run.lock` and end the running requests as SIGINT and SIGTERM do, unless they are ignored, as under `nohup`. | The TypeScript Argus handled only the other two, so closing the terminal left the lock behind. Requests are processes of their own now, which must not go on without Argus. |

## Project files and git

| Change | Reason |
| --- | --- |
| A machine without git, or one where it cannot be started, fails `Cannot resolve the base revision <base>: git could not be run` with the hint `Install git and make sure it is on PATH`. | The TypeScript Argus let the runtime's raw error escape. |
| A project file or directory that cannot be read for another reason than permission, for example because it was removed during the scan, fails `Cannot read project file: <path>` or `Cannot read project directory: <path>` with the operating system's reason. | A raw `ENOENT` or `EIO` reached the user as an unexpected crash. The tags `UnreadableFile` and `UnreadableDirectory` and their hint about `exclude` still mean missing permission only. |
| A symbolic link that takes the place of a file between its check and its opening fails `Source escapes project or is a symlink: <path>`. | The TypeScript Argus refused it too, with a raw `ELOOP`. |
| A verdict that names a pipe as evidence is dropped at once. | The TypeScript Argus opened the pipe and waited until something wrote to it. |
| A file whose name is not UTF-8 is listed with U+FFFD in the place of the invalid bytes, and fails by that name when the configuration selects it. | Blood strings are always valid UTF-8. The file is not passed over in silence, and one that nothing selects does no harm. |
| Names that differ in a letter outside the Latin alphabets of Europe, or in a symbol outside ASCII such as an emoji, are sorted by the code of that character, after all others. | `localeCompare` uses the Unicode collation tables, which Blood does not have. ASCII and the accented letters of Europe sort as before, whatever the language of the machine. The order decides where a file stands in a list and in the context of a question, so a question whose context holds two such files can be asked once more instead of being answered from the cache. |
| A pattern with several stars before a group whose branch starts with a class that takes a `/` itself, such as `****/**/{[!a],b}`, rejects a path such as `aa/` that `Bun.Glob` matches. | `Bun.Glob` lets the class take the `/` at the end of a segment there, and only there. In a million random pairs of a pattern and a path with many stars and groups 2 differed, both of this kind; in a million pairs of ordinary patterns none did. |
| A few patterns with a `!(..)` that has a branch for the empty text, inside `*(..)` or `+(..)`, such as `*(*(a\|!()))`, decide some paths differently from `Bun.Glob`. | What a repetition does when nothing was taken depends there on the order in which `Bun.Glob` tries things. In a million random pairs whose patterns may have this 12 differed. In as many pairs without a `!(..)` in a repetition, nested groups included, none did. |
| When several git commands of a snapshot fail, the first in a fixed order is reported. | The TypeScript Argus reported whichever ended first. |
| When the temporary directory of the diffs cannot be made, filled or removed, the failure names it: `Cannot create a temporary directory in <path>`, `Cannot collect changes: <path> could not be copied for its diff`, `Cannot collect changes: <path> could not be removed`. | Raw Node errors escaped. |

## Model calls

| Change | Reason |
| --- | --- |
| Requests go through a `curl` child process, so curl has to be on `PATH`. Without it a review fails `Cannot find curl, which sends the requests to the model` before anything is asked. | Blood's own TLS is young, and a review sends sources and a key. curl is part of macOS and of nearly every Linux image, and it brings the certificates and proxies of the machine. |
| The certificates that curl trusts decide, with `SSL_CERT_FILE`, `SSL_CERT_DIR` and `CURL_CA_BUNDLE`. `NODE_EXTRA_CA_CERTS` has no effect, and `NODE_TLS_REJECT_UNAUTHORIZED=0` no longer turns the check off. | The first two are variables of a runtime that is gone. Nothing should send a key to a host whose certificate is not checked. |
| The user agent is `argus/<version>` instead of `Bun/<version>`. | There is no Bun. |
| An answer of more than 64 MiB is cut off and fails like one that is no JSON. | `fetch` had no limit, so a broken provider could fill the memory. |
| The reason behind `<provider> request failed or timed out` and `<provider> returned an invalid response` is in Argus's own words. | The TypeScript Argus passed on the text of `fetch`, of the JSON parser or a `TypeError` of its validation library. The messages, hints, tags and exit codes are unchanged, and curl's own text is left out because it can repeat an address with a password. |
| A key with a character outside visible ASCII fails without a request. | `fetch` refused some of these characters and sent others, which the provider then refused. |
| `Retry-After` with a date that names no zone is read as UTC. | JavaScript read it in the zone of the machine. HTTP dates are always in UTC. |
| A range of addresses in `NO_PROXY` may name a port, as every other entry may: `10.0.0.0/8:8080`. | `fetch` in Bun passed over such an entry without a word, so the request went to the proxy. |
| A SOCKS proxy in `ALL_PROXY` and its like is used. | `fetch` in Bun passed over it without a word and went to the provider directly, which a person who sets a proxy does not expect. curl supports it. |
| git does not get `TYPESAFE_API_KEY`, `CLEF_API_KEY`, `CLEF_FLASH_API_KEY`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AUTH_TOKEN`. | A filter or a pager that a repository configures has no use for the keys. |

## Review runs

| Change | Reason |
| --- | --- |
| A signal that arrives during a run first lets Argus save the answers that have arrived, then ends it. | The TypeScript Argus ended at once, and an answer that it had received but not written was asked for and paid for again. |
| A receipt that cannot be written fails `Cannot save request receipt: <path>` with a hint. | A raw Node error reached the user as an unexpected crash. |
| A process that is ended by SIGKILL can leave a request running, for 60 seconds at most. | The request is a `curl` process, and nothing can act on SIGKILL. Its answer is lost, as it was before. |

## Verification

| Change | Reason |
| --- | --- |
| A submission whose rationale is missing or no text is refused with `rationale must be a string`. | The validation library of the TypeScript Argus ended in a `TypeError` of its own there. |
| Failures to write that the TypeScript store let escape as raw Node errors fail with a path and a hint: `Cannot save review snapshot`, `Cannot save review snapshot index`, `Cannot save latest review snapshot`, `Cannot create verdict template`, `Cannot read verdict templates` and `Cannot save verdict`. | Every failure names its operation, input and cause. |
| A verdict template that could not be written to the end, as on a full disk, is removed again. | An existing template is never overwritten, so the TypeScript Argus would have kept half a template for good. |
| A snapshot whose hash is right but whose report has a member of the wrong type is refused with a message such as `Expected a string` or `Expected a whole number`; a line or a count must be a whole number. | Only a snapshot that somebody made by hand gets this far. The validation library of the TypeScript Argus ended in a `TypeError` of its own there, and it accepted `1.5` as a line. |

## HTML report

| Change | Reason |
| --- | --- |
| The page is drawn by plain JavaScript instead of React, and a report is about 217 KB smaller. It shows and copies the same. | The script of the page is a few modules that a browser runs as they are, so building Argus needs no bundler and no npm package. |
| The status column sorts by the words that it shows, and a search finds names also as the page writes them, such as `Needs review` or `Error handling`. | Both used the names of the report, which the page does not show: a flagged check stands there as `checked`. |

## Syntax

| Change | Reason |
| --- | --- |
| A source of more than 2 GiB fails `Cannot parse <path>`, with the cause `The source is longer than tree-sitter can address`. | tree-sitter counts bytes in 32 bits. The TypeScript Argus cannot hold such a file in a string and ends in a raw error of the runtime while it reads the file. |
| `syntax not understood` can name another place in a file with a syntax error, usually one nearer to it. The same files are refused. | tree-sitter weighs the ways out of an error by the bytes they skip. The TypeScript Argus hands it UTF-16, in which every character of ASCII takes two; the same C sources give either place for either encoding. A review of a change notes the place when the file did not parse in the base commit, so the question about such a change can be asked once more. |

## TypeScript

| Change | Reason |
| --- | --- |
| Half of a surrogate pair that a string writes as an escape without its other half, such as `"\uD83E"`, is U+FFFD in the strings and names of a target. | Blood strings are always valid UTF-8. The source of the target is unchanged, because the escape itself is ASCII; a test with such a title is asked about once more. |
| A source that nests tens of thousands of levels deep, or a chain of that many names, is reviewed like any other. | The TypeScript Argus ended in `RangeError: Maximum call stack size exceeded` there. |
| A method that returns `this` is followed to the type of the receiver of the call, including a subclass, and the declared return types of `declare function`, interface methods and abstract methods are followed. | The TypeScript Argus did not read these return types, so calls on their results stayed unresolved. |

## Blood

| Change | Reason |
| --- | --- |
| `.blood` files are read as a language of their own, with targets for functions, types, capabilities and tests. The default `include` lists `**/*.blood`, which also holds for a configuration that names no `include`. | The TypeScript Argus read them as plain text when a configuration selected them. The CLIs of this repository are written in Blood. |
| `argus config preset` knows `blood` and the names of its eleven questions, and lists `blood` in its help, its menu and the hint after an unknown preset. | The questions are about Blood code only. |
| `argus init` and `argus config preset all` add the questions about Blood when a review covers a `.blood` file, and say so in one line and in `note` of `init --json`. The help of `init --preset` names it. | A project with Blood code has its questions without a second command. A project without Blood code gets the configuration of the TypeScript Argus. |
| `argus run --dry-run` ends with a line that names `argus config preset blood` when the project has Blood code and the configuration none of these questions. Its JSON document is unchanged. | A configuration from before never asks anything new by itself, so somebody has to hear that there is more to ask. |

## Formats

| Change | Reason |
| --- | --- |
| A catalogue whose header entry has no `msgstr` gives the reason `The header entry has no msgstr`; a `msgstr` or `msgid_plural` with a comment before it and no `msgid` gives `A msgstr stands before the first msgid`. | gettext-parser ended in a `TypeError` there, and its text, `undefined is not an object`, was shown as the reason. The message and the line are the same. |
| The reason for an unknown keyword that starts with a character outside the Basic Multilingual Plane, such as an emoji, names U+FFFD. | gettext-parser reads UTF-16 code units one by one and named half of the character, which Blood strings cannot hold. |
| An escape for half a surrogate pair in a Godot string (`"\ud800"`) is U+FFFD. | JavaScript kept the half. Blood strings are always valid UTF-8, and Godot refuses such an escape itself. Two escapes that make up one character give that character, as before. |
| A Godot string that ends in an escaped backslash (`"C:\\"`) ends there. | The grammar read on to the next quotation mark, so Argus refused the file or misread what followed. |

## GDScript

| Change | Reason |
| --- | --- |
| An escape for half a surrogate pair in a script string (`"\uD83D"`) is U+FFFD. | JavaScript kept the half. Blood strings are always valid UTF-8, and Godot refuses such an escape itself. Two escapes that make up one character give that character, as before. |
| An expression that waits for more than 1000 others, such as a chain of 1001 calls, stays unresolved and is listed as such. | The TypeScript Argus followed five thousand calls, and at twenty thousand it ended in `Maximum call stack size exceeded`, which stopped the whole run. |
| A lambda body belongs to the method or member initialiser that holds it: its calls, attributes and node lookups are operations of that unit, and its parameters and locals shadow names outside it while the enclosing method's locals remain visible. | The TypeScript Argus stopped at the lambda node, so it omitted what a lambda called and could not see a name it shadowed. |
| A bare `super()` in a method calls the method of the same name in the nearest ancestor that declares it, and in `_init` the parent's `_init`. | The TypeScript Argus followed `super.name()` but not `super()`, leaving the parent call unresolved. |
| `get_node` on a receiver that cannot be followed looks at that receiver once. | The TypeScript Argus looked twice at each link: a chain of 24 such calls took more than a minute, and every further one doubles that. The result is the same. |
| In a script with a syntax error the place named by `GDScript syntax not understood` can be another one near it. | tree-sitter weighs the ways to go on after an error by the bytes that it skips. The TypeScript Argus gave it UTF-16, where an ASCII character has two, and Blood gives it UTF-8. That accounts for more than half of the cases; the cause of the others is not known. Of 5,759 damaged scripts 314 named another place; both versions refuse the same scripts. |
| An expression that Argus does not know and that is longer than 200 bytes is told apart by its place in the file, not by its text. | The TypeScript Argus kept the whole text, so nested expressions added up to more than the file. It can only matter where an expression leads back to an equal one at another place; none of the compared scripts showed a difference. |
