# Changes from the TypeScript sisyphus

The Blood sisyphus keeps the features, `_tag`s, messages and JSON documents of the TypeScript one, `@r5n/sisyphus` up to 0.17, unless a row below says otherwise. Each row gives the difference and why it was made.

## Configuration

| Difference | Reason |
| --- | --- |
| A new project's `.sisyphus/config.json` holds only `$schema` and the settings that differ from the defaults, instead of every default (about 90 lines). | Both versions merge the file over the same defaults, so the short file means the same thing, and a person reads only what their project changed. |
| A new config names its schema at `…/develop/sisyphus/schema.json` instead of `…/develop/packages/sisyphus/schema.json`. | The sources moved. The former address stays and refers to the new one, so an existing config needs no change. |
| The keys `plugins`, `scripts`, `stones` and `changelog.template` are accepted and ignored: they are neither validated nor written. | Nothing in the TypeScript sisyphus reads them; validating unused keys only produced errors for settings with no effect. |
| Saving changes only the keys a command sets, where cli-core also adds every default the file lacks. The layout of the file is kept as cli-core's `updateJson` keeps it, and the file is replaced through a temporary file renamed into place. | A release commit then shows only what the release changed; both versions merge the file over the same defaults, so the shorter file means the same thing. |
| A save does not keep a custom file mode (the new file gets the default mode). It serialises with an exclusive `flock` on `<path>.lock` instead of cli-core's lock file with a pid; the lock file is removed before the lock is released, and a waiter that wakes up on a removed lock file takes the lock again, so no lock file stays in the work tree. A symlinked config is written at the end of its links, also when that file does not exist yet, as cli-core does. | `std.sys.Fs.write_atomic` replaces the file; the config holds no secret, so its mode carries no meaning. `flock` is released by the kernel when a process dies, so no stale-lock recovery is needed. |
| The reason in `Cannot read config at <path>: <reason>` is `the file is not valid JSON` for malformed JSON instead of the JavaScript `SyntaxError` message, and the operating system's words for a file that cannot be read instead of Node's error text; a setting that does not match the schema gives the TypeScript reason. | Blood's JSON parser reports a position, not JavaScript's wording. |
| `provider.apiUrl` is normalised by Sisyphus itself rather than by the WHATWG `URL` parser: scheme and host lower-cased, an empty or default port and trailing slashes removed; another scheme, credentials, a query, a fragment, an empty host, a character `URL` forbids in a host or a port above 65535 refused; bracketed IPv6 hosts accepted. | It was written before Sisyphus used `std.url`, Blood's WHATWG parser, which the release ledger now uses for registries and push destinations; moving `provider.apiUrl` onto it is not part of the port yet; the GitLab provider uses the validated value as it is. Until then the check accepts the hosts `URL.parse` accepts in http(s) URLs and covers every case the TypeScript tests and docs name. Percent-encoding, IDNA and `..` segments are kept as written instead of being normalised, and a bare trailing `?` or `#` is refused where `URL.parse` accepts it; surrounding white space is trimmed first. |

## Workspace scan

| Difference | Reason |
| --- | --- |
| Packages are listed in path order, also in the pickers of `sis version`, whatever the order of the `workspaces` patterns and of the directory listing. | Bun's glob scan returns files in file-system order, so the TypeScript order could differ between machines; a fixed order makes `check`, plans and release commits reproducible. |
| The scan never goes into `node_modules`, and looks into each directory once for a pattern. | A faster scan on large repositories. The TypeScript scanner dropped what Bun's scan had found under `node_modules`, so the same packages are found. |
| A workspace directory that exists but cannot be listed fails with `_tag` `WorkspaceUnreadable` naming it; a missing one is skipped. | A package must never drop out of a release silently because its directory is unreadable. |
| A workspace `package.json` without a `name` fails with `_tag` `InvalidPackage` naming the file. | The TypeScript scanner kept such a package under the name `undefined`. |
| The scan's failures carry their own `_tag`s and hints: `InvalidWorkspaces` (an entry of `workspaces` that is not a string, where the TypeScript scanner failed with a `TypeError`), `NoWorkspaces`, `PackageUnreadable` (`Could not read <file>`, also for a malformed member or single-mode `package.json`, where the TypeScript scanner surfaced the raw JSON parse error), `DuplicatePackage` (with a hint to rename one) and `InvalidPackage`. The TypeScript scanner threw untagged errors with the same messages. | A workflow can tell the failures apart by `_tag`; the messages are unchanged. |
| Workspace patterns, exclusions included, are read like paths: `.` segments and empty segments are dropped, so `packages/*/`, `./tools` and `.` name `packages/<name>`, `tools` and the root, `/tools` names `tools`, and `!packages/old/` leaves `packages/old` out. | Bun's scan reads most of these the same way, but the TypeScript scanner found nothing for `/tools`, and an exclusion with a `/` at its end left nothing out, so that the package could be released. |
| A pattern with several stars before a group whose branch starts with a class that takes a `/` itself, such as `****/**/{[!a],b}`, rejects a path such as `aa/` that `Bun.Glob` matches. This and the next row concern every glob: exclusions, `ignore` and build outputs. | `Bun.Glob` lets the class take the `/` at the end of a segment there, and only there. In a million random pairs with many stars and groups 1 differed, of this kind; in a million pairs of ordinary patterns none did. |
| A few patterns with a `!(..)` that has a branch for the empty text, inside `*(..)` or `+(..)`, such as `*(*(a\|!()))`, decide some paths differently from `Bun.Glob`. | What a repetition does when nothing was taken depends there on the order in which `Bun.Glob` tries things. In a million random pairs whose patterns may have this 13 differed. In as many pairs without a `!(..)` in a repetition, nested groups included, none did, and neither did any of 200,000 random lists of workspace patterns over a tree of packages. |

## Versions, stones and commits

| Difference | Reason |
| --- | --- |
| A stone file and an archived stone are written through a temporary file renamed into place instead of being written in place. | A crash or a full disk can no longer leave a half-written stone that the next run refuses to parse. |
| A stone file or archive that cannot be listed, read or written fails with `_tag` `StoneStorage` naming the path and the cause; the TypeScript manager passed the raw Node error on. | The failure says which file and why; parse failures keep their TypeScript messages. |
| `String(json.id)` in the stone id mismatch message is approximated: a number, boolean or `null` prints as written and an absent id as `undefined`, but an array or object id prints as JSON. | Blood has no JavaScript `String()`; only malformed files reach this message. |
| `commits.skip.messagePatterns` are compiled by `pkg/regex`'s PCRE engine, case-insensitive. It accepts lookahead, lookbehind and backreferences as JavaScript does, but JavaScript-only syntax (for example `\cX` escapes or the `v` flag's set notation) may be refused. Some syntax is accepted and read differently: `\A`, `\z`, `\h`, `\R`, `\K`, `\Q..\E`, `\p{..}`, `[[:alpha:]]` and `{,3}` have a meaning of their own, which JavaScript gives them not at all or only with a flag, `\w` and `\b` know letters beyond ASCII, and `$` also matches before a final line end. A refused pattern fails with the TypeScript message and the engine's reason in `causes`. | Blood has no JavaScript regular expressions; the PCRE dialect is the closest. |
| Git runs with the environment of the `Child` service, which inherits the process environment in production; tests give it a fixed environment. The runtime passes an inherited environment as text, so a variable whose value is not UTF-8 reaches git, npm, gh and curl with U+FFFD in place of its invalid bytes, where Bun passes the bytes. A path that is not UTF-8 in `git log` output is read with replacement characters. | Tests isolate git from the user's configuration without changing the test process's own environment; `std.sys.Command` output is UTF-8 text. |
| A changelog that cannot be read or written fails with `_tag` `ChangelogFailed` naming it; changelogs are written through a temporary file renamed into place. | The same reason as for stones; the rollback still restores each file's first snapshot. |

## Dependency graph and version writer

| Difference | Reason |
| --- | --- |
| Package names are sorted by bytes (code points) rather than by JavaScript's UTF-16 code units. | The two orders differ only between astral characters and U+E000 to U+FFFF, which npm package names cannot contain; the orders of dependents and releases are unchanged. |
| A manifest that cannot be read or written, is not valid JSON or is not an object fails with `_tag` `PackageUpdateFailed` naming the file and the cause; TypeScript passed the raw Node error or `SyntaxError` on. The manifest is checked before anything is recorded or written. | The failure names the manifest and why. |
| The version writer keeps each manifest's first original for rollback even if a run lists the file twice. | The TypeScript updater kept the last read, so a repeated file would roll back to an already-updated text. |
| Two different object keys that are lone surrogate escapes (`"\ud800"`, `"\ud801"`) count as one repeated key when `update_json` rebuilds their object, so only the last stays; cli-core's `updateJson` keeps both. | A Blood string is UTF-8 and cannot hold a lone surrogate, so both keys decode to the replacement character. No manifest or config has such keys. |

## Git state and the run lock

| Difference | Reason |
| --- | --- |
| The run lock is taken with `begin_release_run` and given back with `end_release_run` around the work, instead of a callback (`withReleaseRunLock`). | Blood passes closures only as call arguments; the pair keeps the same order: lock, push check, work, release with a warning. |
| The process identity of the running program is read once by the command and passed to each lock, instead of a module-level cache. | Blood has no mutable globals; the guarantee of one `ps` per run is unchanged and tested. |
| `ps` runs as `env LC_ALL=C TZ=UTC ps -o lstart= -p <pid>`. | The child keeps the inherited environment byte for byte instead of rebuilding it as text with the two overrides. |
| There is no Windows process identity. | The Blood build targets Linux and macOS. |
| Lock metadata whose `pid` or `schemaVersion` is written as a fraction or with an exponent (`2.0`, `1e3`) is malformed. | Both versions write plain integers; only a hand-edited file differs. |
| Lock, push-record and Git failures carry Blood's text for the system error (`No such file or directory`) where TypeScript showed Node's (`ENOENT: no such file or directory, open ...`). | The messages keep the operation and path; the system wording comes from the runtime. |
| Paths in `git status` records that are not UTF-8 are read with replacement characters. | `std.sys.Command` output is text; the owned-path fingerprint still hashes Git's bytes unchanged. |
| When a recorded push refuses the run and the run lock then cannot be given back, the warning is added to the failure's `causes`. | TypeScript logged it as a separate warning line; carried in the failure it also reaches JSON output, where a log line would not. |

## Release source, prepared release and release summary

| Difference | Reason |
| --- | --- |
| Every subprocess is looked up on the `PATH` of the environment it is given, as Bun's shell does; the Blood runtime alone would look it up on Sisyphus's own `PATH`. | A child started with its own environment runs the program that environment names; tests rely on it for command shims. |
| The release source hash, checkout validation and prepared release take the directory to work from instead of reading `process.cwd()`. | Blood has no working-directory global to change; Git still names the repository root. |
| A breaking note cut at 240 UTF-16 code units is cut before a character that would not fit, never inside one. | TypeScript's `slice` can split a character above U+FFFF and leave half of it in the note. |
| A symbolic link target that is not UTF-8 is hashed and compared with replacement characters. | `std.sys.Fs.read_link` returns text; Git and npm package files do not use such targets. |
| A Git failure while hashing or validating the release source fails with `_tag` `GitFailed` naming the command and Git's message. | TypeScript let Bun's raw `ShellError` through. |
| The roll preview is plain text, and so is everything else the command shell writes except the questions. | The preview is built and tested apart from the terminal; see the command line section. |

## Release pull request

| Difference | Reason |
| --- | --- |
| Pull request calls go through the `Forge` service: `Forge.Live(provider)` backs it with the GitHub or GitLab provider, and the default layer, used where no provider has been created, fails `ProviderNotDetected`. | Tests substitute the git host without a provider binary; the command that opens a release pull request creates the provider and provides `Forge.Live`. |
| The flow returns the lines it would print (warnings, generated stones, the title and packages, and in a preview the PR body) in a log the command writes to stderr, keeping the lines written before a failure. | The flow stays independent of the terminal; JSON mode keeps stdout for the result document. |
| A git command that reaches origin without prompts runs as `env GCM_INTERACTIVE=never GIT_TERMINAL_PROMPT=0 [GIT_SSH_COMMAND=…] git …`. | The inherited environment reaches git byte for byte; Blood's `Command.env` takes text only. |
| A checkout that cannot be restored carries git's message in `causes`, and a failure whose recovery also fails reports both messages as `causes` under `_tag` `AggregateError`. | TypeScript's causes held Bun's generic `ShellError` text. |
| The carry warnings (a release carried, or a pull merge of a sound release) join the same log. | As above. |
| The temporary worktree that judges a merged release is a `sisyphus-release-<random hex>` directory under the system temporary directory, created with mode 0700 and resolved through links. | Blood has no `mkdtemp`; the name and mode keep it private and unique as `mkdtempSync` does. |

## Release ledger

| Difference | Reason |
| --- | --- |
| The ledger id is the sha256 of the canonical JSON (keys sorted) of the base commit, the eight options, the packages and the stones, so it never equals the id TypeScript gives the same release. Creating a ledger is refused both when `history/<id>.json` exists and when any readable history ledger records the same base commit, options (apart from `dryRun`), packages and stones, naming that ledger. | TypeScript hashes its options in the order each caller builds them, which a port cannot reproduce exactly; the content comparison keeps the guard against starting again a release that either implementation completed. |
| A write refused because another live process holds the write lock, or because the ledger changed since it was read, fails with the typed error `LedgerConflict`, reported as `_tag` `ReleaseLedgerError` with the TypeScript message. | Blood has no error subclasses; abort and rollback need to tell exactly these two cases apart, as `claimReleaseLedger` does with `LockHeldError` and `LedgerChangedError`. |
| The ledger handle counts the artifact hashes it computes in `hashes`. | The TypeScript test spies on `calculateIntegrity`; Blood has no mutable globals, so the count lives on the handle. |
| System error text in ledger messages is written the way Node writes it (`ENOENT: no such file or directory, lstat '<path>'`, likewise `EACCES`, `EEXIST`, `ENOTDIR`, `EISDIR`, `ENOTEMPTY`, `EINVAL`), with `<errno name>: <message>` for other codes. | Messages that embed a system error, such as `Invalid package manifest for <name> at <file>: ENOENT…`, stay the same; the mapping is Sisyphus's own because Blood reports error kinds, not Node's text. |
| The text after `Failed to parse active release ledger at <path>: ` (and the other JSON read failures) is `not valid JSON` instead of the JavaScript `SyntaxError` message. | Blood's JSON parser reports a position, not JavaScript's wording. |
| A temporary ledger or artifact file that cannot be removed after a failure gives `_tag` `AggregateError` with the cleanup message and both failures as `causes`. | TypeScript throws an `AggregateError` there; Blood faults carry causes instead of nested errors. |

## npm artifacts and the registry

| Difference | Reason |
| --- | --- |
| A publish manifest whose dependency section is not an object, or whose specifier is not a string, fails with `_tag` `TypeError` naming the section, the dependency and the package. | TypeScript fails there only by accident (`version.startsWith is not a function`) or, for a string section, renders an object of its characters; a clear refusal names what to fix. |
| A publish manifest that is not JSON fails with `_tag` `SyntaxError` and `Package manifest is not valid JSON`; a package manifest read for its registry or privacy fails with `Failed to parse <name>: not valid JSON`; an `npm pack --json` output that is not JSON reads as a missing file list or artifact identity. | Blood's JSON parser reports a position, not JavaScript's wording; the messages keep the TypeScript prefixes. |
| Registry visibility probes of one round run one after another instead of concurrently. | Each probe keeps its own deadline-bound budget (at least five seconds), so a round of several unresponsive probes can overrun the timeout by that minimum per package; the TypeScript `Promise.all` overlapped them. |
| `NPM_CONFIG_REGISTRY` and `npm_config_registry` are read from the environment child processes get. | It is the environment npm itself sees, and tests substitute it without changing the process environment. |
| A failed `npm pack` or `npm view` subprocess names the command, its exit code and directory, with npm's stderr as a cause. | TypeScript passed Bun's generic `ShellError`; the context follows the repository rule for subprocess failures. |

## Release commit, tags and push

| Difference | Reason |
| --- | --- |
| The canonical push URL of a special-scheme remote with a non-ASCII host is computed after mapping fullwidth forms and ideographic full stops to ASCII and lowercasing the host; hosts that need other UTS #46 mappings (compatibility characters, decomposed sequences) get a canonical URL that differs from the one TypeScript records. | `std.url` performs no UTS #46 mapping or NFC normalisation and leaves them to callers. The difference fails closed: a release recorded by TypeScript is refused on resume as having a changed push remote, never pushed elsewhere. |
| The release commit, its tags and the push take explicit inputs (the repository root, the commit plan, the ledger handle and a `LocalReleaseState`) instead of a shared session object. | Blood passes state explicitly; a ledger handle given as `mut` keeps a not-applied mark also when the step then fails, as the shared TypeScript ledger object does. |

## Release session and npm publishing

| Difference | Reason |
| --- | --- |
| The release session holds its ledger handle with a `has_ledger` flag instead of an optional ledger, and every step writes the ledger through that handle in place. | Blood has no `mut` pattern bindings, so a handle inside an `Option` could only be updated through a copy assigned back; writing in place keeps the session's handle at the last persisted state also when a later step fails, which the rollback's compare-and-swap relies on. |
| The session steps report a ledger conflict as `LedgerConflict` for the roll command to turn into the ledger fault, and the preparation and publication of npm artifacts clean up on either failure. | Blood's `try` wraps one failure type, so cleanup that must run on every failure catches each type explicitly. |

## Resume, abort and rollback

| Difference | Reason |
| --- | --- |
| The release commit takes the run's ledger handle in place with a `has_ledger` flag instead of an optional ledger. | The commit records the expected tree in the ledger; writing through the session's handle keeps it current for the rollback's compare-and-swap, also when the commit then fails. |
| Resume and abort return the warning that the run lock could not be given back in their result (`warnings`) instead of logging it inside the service. | Services in the Blood port write nothing to stderr; the CLI prints the warning, as TypeScript's `releaseOrWarn` does, and a failed run carries it among its causes. |
| Resume tells a reconcile refusal from an unexpected failure by its `_tag`: `Error`, `AggregateError`, `TypeError`, `SyntaxError`, `ReleaseLedgerError`, `GitFailed` and `ProviderRequestFailed` are wrapped as an incomplete release after the boundary, every other tag is reported as it is. | Blood failures carry a tag rather than a class, so the `instanceof Exit` test of TypeScript becomes a fixed list of the tags of its plain errors. |

## GitHub and GitLab providers

| Difference | Reason |
| --- | --- |
| A provider is one `GitProvider` value whose functions dispatch on its kind, instead of a class per provider behind an interface. | Blood has no classes; one value with plain functions is simpler than a service with a layer per provider, and the `Forge` service already gives tests their seam. |
| `gh` is checked with `gh --version` instead of `which gh`. | The result is the same without depending on `which` being installed. |
| GitLab API calls run `curl` as a subprocess instead of `fetch`: `curl --disable --silent --show-error --globoff --proto =http,https --http1.1 --include --suppress-connect-headers --connect-timeout 30 --max-time 300 --config -`, with the URL, method and headers in a curl config on its standard input and the body in a file of a private temporary directory, removed after the request. | Blood's TLS is unaudited, so no API call uses it. The token is never in curl's arguments, where any process could read it; `--disable` keeps a user `.curlrc` (`verbose`, `trace`, `location`, `output`) from printing the token or sending it elsewhere; `--globoff` and `--proto` keep a path or a redirect from expanding into other requests or schemes. |
| Every value in the curl config is a double-quoted string with backslash, double quote, CR, LF and tab escaped; the request URL is parsed with `std.url` and sent as its `href`, as `fetch` parses it. A token is trimmed of surrounding white space as `fetch` trims a header, and one with a line break inside is refused when the provider is created (`GitLab token contains a line break`), where `fetch` refuses it at the first request. | A value from the repository's configuration can then never add a curl option to a process that holds the token. The body is kept off the config because curl releases before 8.2.0 cap a config line at 100 KB. |
| A GitLab request has a 30-second connect timeout and a 5-minute limit; a transport failure reads `GitLab API request failed: <curl's message>`. | `fetch` has no limit, so a server that never answers would hold the release run lock forever; curl's message replaces the `TypeError` text of `fetch`. |
| Sisyphus follows GitLab redirects itself, as `fetch` does: at most 20; 301 and 302 turn a POST into a GET without body, 303 every method but HEAD; 307 and 308 keep both. A redirect to another origin drops the token header, and one to a scheme other than `http` or `https` fails. | curl's `--location` would resend custom headers such as `PRIVATE-TOKEN` to any host; `fetch` drops only `Authorization` on a cross-origin redirect, so the Blood port is stricter. |
| The GitLab error message carries the reason phrase the server sends with HTTP/1.1, so `GitLab API error: 404 Not Found` reads as in TypeScript. | curl is asked for HTTP/1.1 because HTTP/2 has no reason phrase. |
| GitLab needs a `curl` binary, which `fetch` did not: creating the GitLab provider runs `curl --version` and fails `curl is not installed` without it, so preflight and a resumed run refuse before any push or publish. curl uses its own CA store and proxy settings (`CURL_CA_BUNDLE`, the system store, `http_proxy`, `https_proxy`, `ALL_PROXY`, `NO_PROXY`) instead of Bun's bundle, `NODE_EXTRA_CA_CERTS` and Bun's proxy handling. | Blood's TLS is unaudited, so the port uses curl; a GitLab CI image must install it, and a self-managed GitLab behind a private CA or proxy needs curl's settings. |
| A `gh` that cannot be started fails a call with `gh could not be started: <reason>` in place of its stderr, so the call reports `ProviderRequestFailed` or its own message as when gh fails, without gh's arguments. | The arguments can carry a pull request body or release notes; TypeScript's shell error printed the whole command line. |
| When `gh` fails with empty stderr, the message ends `Failed with exit code <n>` instead of `ShellError: Failed with exit code <n>`. | Blood has no shell error object to interpolate; the exit code is what it carried. |
| A program missing from the `PATH` of an explicit child environment now fails to start instead of being looked up on Sisyphus's own `PATH`. | Only tests set an explicit child environment; they can now show that a missing `gh` or `curl` is refused. |
| The provider release of a resumed run reads its stones back from the release ledger, which records the stones the run passed. | Resume has no other source of the stones, and the ledger holds exactly the ones the run planned. |

## Command line

| Difference | Reason |
| --- | --- |
| The command line is parsed by `std.cli` from derived types, and help and `--help --json` are generated from tables that describe each command and option once (`src/cli/info.blood`), because `std.cli` keeps the fields of an argument private. The documents, help pages, usage errors, retired paths and `help` command match cli-core's; the tests compare them with what the TypeScript CLI printed. | A test fails when the tables and the parser disagree on a command, an option, its short form, value or negation, or a positional, so they cannot drift apart. |
| Text output has no colour (the questions at a terminal have some, and so have `error:` and the hint of a failure), and failures are written as `error:`, `hint:` and `caused by:` lines instead of cli-core's framed symbols; at a terminal the help breaks its lines between words; control characters in them and in suggestions are escaped as cli-core's `sanitise` does. Progress lines of `sis stone` (edit, merge, delete) are plain sentences, on stdout in text mode and on stderr in JSON mode. | Plain lines read the same in a terminal, a log and a pipe, and need no terminal detection. |
| Questions look different from clack's and are drawn on stderr by `clikit`, the menu's title, suggestions and goodbye included: the question, its choices with a pointer, one line of key hints, and after the answer a record of the question and the answer. A long list scrolls within the height of the terminal, and `NO_COLOR` turns the colours off. The choices, their order, the defaults and the conditions are those of TypeScript. | One hand-written renderer serves every Blood CLI, and stdout stays the result of the command. |
| A question needs stderr to be a terminal as well as stdin and stdout. With stderr redirected a command behaves as it does outside a terminal, and git does not ask for credentials. | The questions are drawn on stderr, so nobody would see them. |
| SIGINT, SIGTERM or SIGHUP at a question gives the terminal its old mode back, frees the release run lock and exits with 128 plus the signal's number. The TypeScript exit codes are the same, but it leaves the lock file for the next run to recover, and after SIGHUP it leaves the terminal in raw mode. | A command ends the same way however a question ends. |
| `--flag=true`, `--flag=false` and `--no-<flag>` are refused (`<flag> takes no value`) for a flag that defaults to false; `--no-<flag>` stays for the options that TypeScript leaves unset when absent (`init` and `roll` release toggles). camelCase spellings such as `--dryRun` are accepted as aliases, as mri accepts them. | `std.cli` reads a boolean flag as present or absent; the negatable flags are the ones whose absence means something. |
| `--<flag>=true` and `--<flag>=false` are refused with exit code 2 on the negatable `init` and `roll` toggles as well (`--npm=false`, `--tags=true`); `--<flag>` and `--no-<flag>` set them. | `std.cli` gives a boolean flag no value; TypeScript read the text after `=` as the flag's value, so `--npm=false` and `--no-npm` meant the same and `--npm=no` meant true. |
| An unknown option is named in the message only when it is spelled like an option (`--` and letters, digits and dashes, or `-` and one letter); anything else reads `Unknown option`. | A mistyped value passed as an option is not echoed. |

## The init command

| Difference | Reason |
| --- | --- |
| `init --default --force` leaves `$schema`, `currentRelease`, `lastStone` and `stones` in the file and removes everything else, where TypeScript also writes every default. | The same rule as for a new project: both versions read the same settings from it, and the file shows only what a project changed. |
| The settings and the baseline are saved in one write, where TypeScript saves the settings first and `lastStone` after them. | A run that stops in between leaves no config without its baseline. |
| The CI templates are constants in the binary instead of files beside the code. A test compares their SHA-256 with the recorded ones of the TypeScript templates, and the `ci:` tests run the scripts inside the files that `sis init --ci` writes. | Blood cannot embed a file, and Sisyphus ships as one executable. |
| Workflow files are written through a temporary file renamed into place, a symbolic link at its end. One that cannot be written fails with `Failed to write <path>: <reason>`, and a GitLab include that cannot be read as UTF-8 with `Failed to read <path>: …`; TypeScript passed the raw Node error on and decoded the include leniently. | The same reasons as for the other files Sisyphus writes; the failure says which file. |
| Progress and the next steps are plain lines (`Detected GitHub Actions repository`, `CI workflows created`, one line per file, the steps) instead of clack's symbols and note box, on stdout in text mode and on stderr in JSON mode. The JSON documents match TypeScript key for key. | The same plain-line output as the rest of the command line. |

## Release units

| Difference | Reason |
| --- | --- |
| The version file patterns of `units.<id>.versionFiles` run on the PCRE engine of the Blood `regex` package in multi-line mode, where TypeScript used a JavaScript `RegExp` with the `m` flag; the capture count check compiles `<pattern>\|` the same way. The common syntax (anchors, `\s`, classes, groups, quantifiers) behaves the same; JavaScript-only syntax may be refused or match differently. | Blood has no JavaScript regular expression engine. |
| Units are read in the order of the config file. JavaScript lists object keys that look like integers (`"1"`, `"20"`) first, so TypeScript reorders such unit ids. | Blood's JSON objects keep the file order; ids are names such as `atlas`. |
| The cause of an unreadable member manifest is Node's error text (`ENOENT: no such file or directory, open '<file>'`) for a file that cannot be read and `<file> is not valid JSON` for one that does not parse; the message and hint are the TypeScript ones. | Bun's JSON parser words its errors its own way. |
| `SIS_PREBUILT_DIR` is read from the environment child processes get. | It is the environment the prebuilt command itself starts with, and tests substitute it without changing the process environment, as for `NPM_CONFIG_REGISTRY`. |
| A tarball of the prebuilt command whose packed manifest is not JSON fails with `_tag` `SyntaxError` and `Packed manifest of <file> is not valid JSON`, and one whose manifest is `null` is refused as a tarball that is not a member (`ReleaseUnitTarballMismatch`). | TypeScript passed the raw `SyntaxError` on and failed on `null` only by accident (a `TypeError` from reading its name); both refusals name the tarball. |

## The roll command

| Difference | Reason |
| --- | --- |
| Progress is plain lines on stdout as each step finishes (`Release plan`, `Committed`, `Tagged`, `Pushed`, `Published`, the warnings and the summary) instead of clack's spinners, notes and outro; JSON mode writes only the report, as TypeScript does. The report documents match TypeScript key for key, including `failed` and `blocked` reports and the `abort` section. | The same plain-line output as the rest of the command line. |
| `--abort` runs before the configuration is read, as in TypeScript, so a malformed `.sisyphus/config.json` does not stop it. | The abort must be possible whatever state the repository is in. |
| An option given twice in any spelling (`--npm -n`, `--tags --no-tags`, `-dd`, `--dry-run --dryRun`) is refused with exit code 2 and `--<flag> can only be provided once`, for every command, as cli-core's `validateOccurrences` does before and after the command word. | `std.cli` keeps the last occurrence; the shell checks the raw words first to keep cli-core's refusal. |

## The version command

| Difference | Reason |
| --- | --- |
| The preview and progress are plain lines (`[dry-run]`, `Stone: <message>`, `Tag: <tag>`, one `name@version => next <emoji>` line per package, `Stone <id> created` and the next commands) instead of clack's framed step and note, on stdout in text mode and on stderr in JSON mode. The JSON documents match TypeScript key for key. | The same plain-line output as the rest of the command line. |
| `--bump <type> --all` lists the packages in path order. | The workspace order of the port, described under the workspace scan. |
| `pr.skip.titlePatterns` are compiled case-insensitively by `pkg/regex`'s PCRE engine, as `commits.skip.messagePatterns` are; a pattern it refuses is reported as `Invalid regex pattern in pr.skip.titlePatterns` and never matches, as an invalid JavaScript pattern does. The type of a squash commit is read from its title with the rule of `/^(\w+)(?:\(.*?\))?!?:/`, written out by hand. | One regular expression engine for every configured pattern; the fixed rule needs none. |
| `sis version --from-pr` reads pull requests through `gh` and merge requests through `curl`, as the providers of the release do. | Blood's TLS is unaudited, so no request goes through it. |
