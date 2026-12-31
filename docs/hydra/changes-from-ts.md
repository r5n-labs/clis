# Changes from the TypeScript Hydra

The Blood Hydra keeps the features, `_tag`s, messages and JSON documents of the TypeScript one, `@r5n/hydra` up to 2.1.4, unless a row below says otherwise. Each row gives the difference and why it was made.

## Home and configuration

| Difference | Reason |
| --- | --- |
| The lock files `runner-records.lock` and `config.json.lock` are the TypeScript ones: created only when nothing stands there, removed on release, given up as abandoned after 60 or 5 seconds, and taken over under the same `.break-<key>-<n>` guards. A Blood command also holds a kernel `flock` on its file and says so in it, with a second line `flock`. Another Blood command breaks such a file at once when the `flock` is gone, and never while it is held. | A TypeScript Hydra and a Blood one can share a home, so each must wait for the other. The kernel drops a `flock` with its holder, so a Blood command that died blocks nobody for a minute, and a slow one is never taken for dead. A TypeScript command cannot see the `flock`: it judges a Blood lock by its age, as it judges its own. |
| A records lock file that cannot be created or read (a missing home, a symbolic link in its place, a file this user cannot read) fails `_tag` `ConfigError` with `Cannot take the config lock <path>: <cause>`, not `ConfigLocked`. | `ConfigLocked` means another command holds the lock and a retry will succeed; these failures need a person, so a script that retries on `ConfigLocked` must not loop on them. |
| A save re-encodes the whole document as two-space JSON with a final newline. Key order, unknown keys and values are kept; another indentation, CRLF line endings and number spellings such as `1.0` are rewritten. | The library that kept the format in TypeScript has no Blood counterpart; re-encoding is simpler and deterministic, and what a reader of a diff cares about, the keys and their order, stays. |
| A save keeps the file's permission bits less any the umask clears (TypeScript set them exactly with `fchmod`). | `std.sys.AtomicFile` creates the staging file with a mode under the umask; a mode such as `0600` is kept exactly. |
| A config that is not JSON reads `Cannot read config at <path>: not valid JSON` (and `not valid UTF-8` for bytes that are not text) instead of the JavaScript parser's message; a JSON value that is not an object reads `Config must be an object` for every kind, where TypeScript worded `null` and scalars differently. | Blood's parser reports a byte offset, not JavaScript's text; the hint, which says what to do, is unchanged. |
| An unusable `config.json` fails with `_tag` `ConfigError` instead of the generic `Exit`. `No profiles configured`, `Profile "<name>" not found` and `Runner "<id>" not found` carry `NoProfiles`, `ProfileNotFound` and `RunnerNotFound`, and job hook settings `JobHooksInvalid`. `hydra doctor` in a home without profiles still fails with `Exit`. | Scripts reading `--json` failures can tell these apart without matching messages. |
| `Known profiles:` lists profiles in file order, also for names that look like integers. | JavaScript's `Object.keys` moves integer-like keys first; file order is what a person wrote. |

## GitHub

| Difference | Reason |
| --- | --- |
| Every request is one process instead of a `fetch` of Hydra's own: `gh api --include` with the gh login, `curl` with a GitHub App. A program that cannot be started fails the request at once with `got no response (could not run <program>: <cause>)`. | Blood's TLS is not audited yet, so Hydra leaves the connection to a program that is maintained for it. Each login uses what its host has: `gh` holds the default login, and a host with a GitHub App needs no `gh`, as before. Hydra needs `curl` in any case, to download the runner. The headers reach it through its standard input, because every user of the machine can read arguments. |
| A GitHub App needs `openssl` on `PATH` to sign its JWT; OpenSSL and the LibreSSL that macOS ships both do. `create`, `update` and `remove` check for `openssl` and `curl` first and fail `GitHubCredentialsError` before they change a file or ask GitHub. The gh login needs neither for its requests. | Bun could sign by itself. Blood has no audited RSA, and with its own the private key would have to enter Hydra's memory. |
| The private key of a GitHub App never enters Hydra's memory: Hydra checks the file (type, owner, mode) and `openssl` then opens it by its resolved path. TypeScript checked and read one open file. | A file can be exchanged between the check and the read only by someone who may write to the key's directory, who could put another key there before the check as well. |
| With the gh login a redirect is followed. TypeScript reported it as a failure, and with a GitHub App Hydra still does. | `gh` follows redirects and has no setting against it. It does not send the token to another host. |
| A failure without an answer carries the words of `gh` or `curl` (`Get "https://…": dial tcp …`) instead of those of Bun. | They come from the program that made the connection. The rest of the message, the number of attempts and the waits are unchanged. |
| With the gh login a control character inside a JSON answer arrives in caret notation (`^[`), and requests carry the user agent of `gh`. | `gh api` rewrites the first for terminals and sets the second. Hydra shows neither. |
| `GitHubCredentialsError` for a refused `gh` login no longer repeats a token that `gh` might print. | TypeScript removed tokens from the failures of requests only. |

## Runners

| Difference | Reason |
| --- | --- |
| The archive of a runner release is unpacked only when it has the SHA-256 that GitHub lists for the file in the same answer that names the version; another one fails `RunnerDownloadFailed` with `The download of <file> does not have the SHA-256 GitHub lists for it`. A release without a listed SHA-256 is taken as TypeScript takes it. | The archive holds programs that run as the user with a registration token at hand. TypeScript relied on the connection alone; GitHub now lists the digest, so a damaged or exchanged file can be told. |
| On Linux on arm64 the runner is GitHub's `linux-arm64` one. TypeScript took the `linux-x64` one on every CPU. | Hydra has a binary for that platform now, and an x64 runner does not start there. |
| A failure of the file system reads `Cannot <what Hydra was doing>: <cause>` where TypeScript passed on the text of Node (`EACCES: permission denied, mkdir '…'`). Its `_tag` is `Error` as before. | Blood gives the kind of the failure and the path, not Node's text, and the words now say which step failed. |
| `curl`, `tar`, `bash` for `config.sh` and other programs that cannot be started count as ended with exit code 127 and `<program>: <cause>`; TypeScript gave exit code 1 and `bun: command not found: <program>`. | 127 is what a shell answers, and the text no longer names Bun. |
| `hydra remove` of a runner whose `.runner`, the file `config.sh` writes, is not JSON fails with `Cannot determine GitHub URL from runner config`, as for one without a URL, instead of the message of the JavaScript parser. | Both mean the same to the user, and nothing has been stopped or deleted at that point. |
| `hydra cleanup --work` leaves a runner's `_work` alone when it is a symbolic link, and names the runner in the report (`linked` in JSON). | Hydra 2 followed the link and emptied the directory it pointed to, which may be anywhere on the machine. The workspace cleanup hook already refuses such a link. |
| `hydra cleanup --work` treats a runner as running when `run.sh`, `Runner.Listener` or `Runner.Worker` runs from its directory, or when its `.pid` names a process that did not start after the file was written. | Hydra 2 only asked whether the pid answered, so a runner started by hand or with a missing or stale `.pid` lost its workspace under a running job. A pid proves nothing. |
| A cleanup target that `config.json` names twice is cleaned and reported once. TypeScript cleaned it twice and reported the second time, when nothing was left to remove. | The report now says what was removed. |
| `cleanup.lastRun` counts only when it is an RFC 3339 time, as Hydra writes it. Any other text means the automatic cleanup is due. | JavaScript's `Date.parse` also reads other spellings, in ways that depend on the engine. |

## Supervisor and service

| Difference | Reason |
| --- | --- |
| The installed service runs `<hydra> supervise --home <home>`. For an npm installation `<hydra>` is the launcher of `@r5n/hydra`, `<prefix>/node_modules/@r5n/hydra/bin/hydra`, and for a program built from source its own path. TypeScript named Bun and the script `dist/cli.js` as two arguments. Everything else in the launchd and systemd definitions is byte for byte the same. | The Blood Hydra is one program without a runtime. An update replaces the launcher at its path, and the launcher looks for the program each time it starts. The program itself stands in the package of its platform, whose place is up to the package manager and with pnpm even names the version, so a service that named it could break with any update. The launcher replaces itself with the program, so the service manager still sees the supervisor as its own process. |
| The package still has a `dist/cli.js`. It starts the native Hydra with the same arguments, streams and environment, passes SIGHUP, SIGINT and SIGTERM on and ends as it ended. | A definition that Hydra 2 installed names Bun and that script. Without the file an update would leave the runners without a supervisor, and nobody would be told. |
| `hydra service` and `hydra doctor` say when the installed definition is that of Hydra 2 or starts a program that is gone. `hydra service --json` has a new member `definition` (`current`, `hydra-2`, `broken` or `null`), and `hydra doctor` a check `service:<label>`, a warning for the first and a failure for the second. A launchd daemon that names this home counts too. | The old definition needs Bun, which Hydra itself no longer does, so it has to be renewed before Bun is removed. |
| `hydra service install` replaces a running service: it writes the definition, stops the service, waits for its supervisor to end (60 seconds at most) and loads it again. It still refuses beside a supervisor that somebody started by hand. TypeScript refused beside any supervisor. | The supervisor of an installed service always runs, so the renewal that `hydra doctor` asks for would never have been possible without removing the service first. |
| A second SIGTERM or SIGINT during a pass is noticed when the pass ends, like the first. TypeScript died at once on the second and left its pid file behind. | Signals are held while a pass runs, so that none can cut it between a stop and the start that follows. The wait is bounded by the time limits of the pass, the pid file is removed, and SIGKILL still ends the supervisor at once without touching a runner. |
| A runner whose directory cannot be listed or whose process list cannot be read is logged with the words of Hydra (`Cannot <what Hydra was doing>: <cause>`) instead of the text of Node. | As for the runners above. |

## Alerts

| Difference | Reason |
| --- | --- |
| Discord alerts go out through `curl`, which has to be on `PATH`; without it a message waits in the queue with `Discord did not answer (could not run curl: <cause>)`. | As for GitHub: the connection is left to a maintained program that Hydra needs anyway. The webhook URL and the bot token reach it through its standard input. |
| When Discord gives no answer, the reason in brackets is one of Hydra's own (`timed out after 15 s`, `the host was not found`, `no secure connection`, `the connection was closed`, `curl exited with <n>`) instead of Bun's code or number. A refused connection stays `ECONNREFUSED`. | What `curl` says can repeat the webhook URL, so Hydra never passes it on and words the exit code. |
| Times in `alerts/queue.json` are whole milliseconds, rounded up, and its keys always come in one order. | TypeScript can write fractions when Discord asks for a wait such as 1.0005 seconds. Both versions read both. |
| A bot sink whose `channelId` stands before its `botTokenFile` in `config.json`, and that Discord refused, is tried once more when a TypeScript Hydra takes over from a Blood one. | TypeScript compares the settings as text, in the order of the file; `hydra alerts discord` writes them in the order both versions agree on. |

## Command line

| Difference | Reason |
| --- | --- |
| Text is plain: no box or gutter characters, no colours but the red of `error:` and the dimmed hint of a failure at a terminal, where the help also breaks its lines between words, and one line for each step where TypeScript turned a spinner. A failure begins with `error:`, its advice with `hint:`, and the note about another home with `warning:`. The words are the same, and so are the streams they go to. | The words are the same in a log, in a pipe and on a terminal, and one writer serves every Blood CLI. `--json` was and is the form for scripts. |
| Questions and the menu of `hydra -i` are drawn on stderr by `clikit`: the question, its choices with a pointer, one line of key hints, and after the answer a record of the question and the answer. The questions, choices, their order and defaults are those of TypeScript. A question needs stderr to be a terminal as well as stdin and stdout; without one a command refuses as it does outside a terminal. | Stdout stays the result of the command, and nobody would see a question on a redirected stderr. |
| At most 64 runners are handled at the same time, also with a larger `--concurrency`. | That is the limit of Blood's tasks. Each runner that is created or updated copies files and starts processes of its own, so a machine is busy long before. |
| A runner that fails for a reason Hydra has no words for (a full disk, a directory it may not write) counts as one failed runner of `start`, `stop` and `update`, and the others go on. TypeScript ended the whole command and said nothing about the runners it had already handled. | The report names every runner, also when one of them meets the unexpected. |
| `updated`, `refreshed` and `skipped` in the document of `hydra update --batch <n>` come in the order of the runners. TypeScript gave them in the order in which the runners of a batch were done. | The same command gives the same document. |
| `hydra doctor` has two more checks when `config.json` names a GitHub App: `program:openssl` and `program:curl` fail when that program is not on `PATH`, and the text says to install it. | A GitHub App needs both programs here (see GitHub), so their absence would first show when a command needs them. |
| A file that is not JSON is called `not valid JSON`, and a damaged `alerts/queue.json` has no `causes`. TypeScript passed on what the JavaScript parser or its own checker said, such as `"bad banditype" is not a function`. | Those texts belong to an engine that is gone. The message names the file and what to do, as before. |
| `hydra -- --help` fails with `Unknown command: --help`. | What follows `--` is no option. TypeScript meant the same, but Bun took the first `--` away before Hydra saw it. |

## Package

| Difference | Reason |
| --- | --- |
| Hydra is a native binary for macOS on arm64 and for Linux with glibc on x64 and arm64. `@r5n/hydra` holds a launcher and installs the binary of the machine as an optional dependency. On another system it exits 1 and names these platforms, where the TypeScript package ran wherever Bun does. | A binary needs no Bun and no Node. Hydra never worked on Windows. On Intel Macs and musl-based Linux `@r5n/hydra@2` still runs. |
| `dist/cli.js` is no longer the program. It starts the launcher with the same arguments, streams and environment, passes `SIGHUP`, `SIGINT` and `SIGTERM` on and ends as Hydra ended. | The service definitions of TypeScript start that file with Bun, so an update without it would leave the runners without a supervisor. |
