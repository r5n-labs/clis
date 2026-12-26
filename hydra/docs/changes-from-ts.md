# Changes from the TypeScript Hydra

The Blood Hydra keeps the features, `_tag`s, messages and JSON documents of the TypeScript one (`packages/hydra`) unless a row below says otherwise. Each row gives the difference and why it was made.

## Home and configuration

| Difference | Reason |
| --- | --- |
| The lock files `runner-records.lock` and `config.json.lock` are the TypeScript ones: created only when nothing stands there, removed on release, given up as abandoned after 60 or 5 seconds, and taken over under the same `.break-<key>-<n>` guards. A Blood command also holds a kernel `flock` on its file and says so in it, with a second line `flock`. Another Blood command breaks such a file at once when the `flock` is gone, and never while it is held. | A TypeScript Hydra and a Blood one can share a home, so each must wait for the other. The kernel drops a `flock` with its holder, so a Blood command that died blocks nobody for a minute, and a slow one is never taken for dead. A TypeScript command cannot see the `flock`: it judges a Blood lock by its age, as it judges its own. |
| A records lock file that cannot be created or read (a missing home, a symbolic link in its place, a file this user cannot read) fails `_tag` `ConfigError` with `Cannot take the config lock <path>: <cause>`, not `ConfigLocked`. | `ConfigLocked` means another command holds the lock and a retry will succeed; these failures need a person, so a script that retries on `ConfigLocked` must not loop on them. |
| A save re-encodes the whole document as two-space JSON with a final newline. Key order, unknown keys and values are kept; another indentation, CRLF line endings and number spellings such as `1.0` are rewritten. | cli-core's format-preserving `updateJson` has no Blood counterpart; re-encoding is simpler and deterministic, and what a reader of a diff cares about, the keys and their order, stays. |
| A save keeps the file's permission bits less any the umask clears (cli-core set them exactly with `fchmod`). | `std.sys.AtomicFile` creates the staging file with a mode under the umask; a mode such as `0600` is kept exactly. |
| A config that is not JSON reads `Cannot read config at <path>: not valid JSON` (and `not valid UTF-8` for bytes that are not text) instead of the JavaScript parser's message; a JSON value that is not an object reads `Config must be an object` for every kind, where TypeScript worded `null` and scalars differently. | Blood's parser reports a byte offset, not JavaScript's text; the hint, which says what to do, is unchanged. |
| An unusable `config.json` fails with `_tag` `ConfigError` instead of the generic `Exit`. `No profiles configured`, `Profile "<name>" not found` and `Runner "<id>" not found` carry `NoProfiles`, `ProfileNotFound` and `RunnerNotFound`, and job hook settings `JobHooksInvalid`. | Scripts reading `--json` failures can tell these apart without matching messages. |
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
| A failure of the file system reads `Cannot <what Hydra was doing>: <cause>` where TypeScript passed on the text of Node (`EACCES: permission denied, mkdir '…'`). Its `_tag` is `Error` as before. | Blood gives the kind of the failure and the path, not Node's text, and the words now say which step failed. |
| `curl`, `tar`, `bash` for `config.sh` and other programs that cannot be started count as ended with exit code 127 and `<program>: <cause>`; TypeScript gave exit code 1 and `bun: command not found: <program>`. | 127 is what a shell answers, and the text no longer names Bun. |
| `hydra remove` of a runner whose `.runner`, the file `config.sh` writes, is not JSON fails with `Cannot determine GitHub URL from runner config`, as for one without a URL, instead of the message of the JavaScript parser. | Both mean the same to the user, and nothing has been stopped or deleted at that point. |
| A cleanup target that `config.json` names twice is cleaned and reported once. TypeScript cleaned it twice and reported the second time, when nothing was left to remove. | The report now says what was removed. |
| `cleanup.lastRun` counts only when it is an RFC 3339 time, as Hydra writes it. Any other text means the automatic cleanup is due. | JavaScript's `Date.parse` also reads other spellings, in ways that depend on the engine. |

## Supervisor and service

| Difference | Reason |
| --- | --- |
| The installed service runs `<hydra> supervise --home <home>` with the absolute path of the Hydra program. TypeScript named Bun and the script `cli.js` as two arguments. Everything else in the launchd and systemd definitions is byte for byte the same. | The Blood Hydra is one program without a runtime. A definition that the TypeScript Hydra installed keeps naming Bun and that script until `hydra service install` writes it again. |
| A second SIGTERM or SIGINT during a pass is noticed when the pass ends, like the first. TypeScript died at once on the second and left its pid file behind. | Signals are held while a pass runs, so that none can cut it between a stop and the start that follows. The wait is bounded by the time limits of the pass, the pid file is removed, and SIGKILL still ends the supervisor at once without touching a runner. |
| A runner whose directory cannot be listed or whose process list cannot be read is logged with the words of Hydra (`Cannot <what Hydra was doing>: <cause>`) instead of the text of Node. | As for the runners above. |

## Alerts

| Difference | Reason |
| --- | --- |
| Discord alerts go out through `curl`, which has to be on `PATH`; without it a message waits in the queue with `Discord did not answer (could not run curl: <cause>)`. | As for GitHub: the connection is left to a maintained program that Hydra needs anyway. The webhook URL and the bot token reach it through its standard input. |
| When Discord gives no answer, the reason in brackets is one of Hydra's own (`timed out after 15 s`, `the host was not found`, `no secure connection`, `the connection was closed`, `curl exited with <n>`) instead of Bun's code or number. A refused connection stays `ECONNREFUSED`. | What `curl` says can repeat the webhook URL, so Hydra never passes it on and words the exit code. |
| Times in `alerts/queue.json` are whole milliseconds, rounded up, and its keys always come in one order. | TypeScript can write fractions when Discord asks for a wait such as 1.0005 seconds. Both versions read both. |
| A bot sink whose `channelId` stands before its `botTokenFile` in `config.json`, and that Discord refused, is tried once more when a TypeScript Hydra takes over from a Blood one. | TypeScript compares the settings as text, in the order of the file; `hydra alerts set` writes them in the order both versions agree on. |
