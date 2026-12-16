# Refuse secrets and personal data in committed memory

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
Task notes, answers and knowledge live in `.ari/tasks/` and `.ari/knowledge/`, which every clone and every pull request carries. The README tells people never to put tokens there and to keep host names and personal data local. Ari enforces this nowhere except in `ari memory --import --apply`, and even there the scan misses common shapes.

**The write path.** `ari note --global "CI uses token=<a GitHub token>"` exits 0. It writes the token into `.ari/knowledge/` and into the entry's file name, because the id is a slug of the text.

**What `scanPrivacy` (`domain/privacy.ts`) misses.** The review's scan reproduction (`privacy-scan.ts`) shows that it flags none of these:
- a keyword inside a longer name (an AWS secret access key assignment);
- a JSON key (`"password": "…"`);
- the phrase `password is …`;
- vendor keys: Stripe live keys, Google API keys, Slack app tokens and Slack webhooks;
- a keyword followed by white space and a key (`secret_key_base <hex>`);
- short bearer tokens;
- a home path without a trailing slash;
- international phone numbers.

URL credentials are flagged only by accident: the password and the host read as an e-mail address.

**The scan is tuned for imports, not prose.** Run as it is on designs, notes and contracts, it would refuse ordinary engineering text. Its internal-host rule flags any identifier followed by `.local` or `.internal`, so code members in a design (`guard.local`, `context.local`) read as hosts. Its e-mail rule flags an SSH remote such as `git@github.com:owner/repo.git` and addresses at reserved example domains, which designs about commit signing need. Its home-path rule flags the users of common images and services (`/home/node/app`). A naive keyword rule would add more: `max_tokens: 128000`, `TOKEN_LIMIT=100000`, `credential.helper=manager-core` or "the token is HttpOnly".

**Ari's own text.**
- Gate details and check output tails of failures and evidence go into the committed record with only local text removed, so a failing test that prints a token or a stack trace with `/Users/<name>/` commits it.
- The run queue blocks a task with a question composed from a failure cause (which can name an agent binary under a home directory), and that question is committed too.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The scan today.**
- `domain/privacy.ts` exports `scanPrivacy(text): { flag, line }[]` with five flags (`email`, `ip-address`, `internal-host`, `token`, `home-path`), `describeFlag`, and the patterns that `domain/local-echo.ts` reuses (`EMAIL_PATTERN`, `IPV4_PATTERN`, `INTERNAL_HOST_SUFFIXES`, `ipv6Runs`).
- `services/claude-memory/scan.ts` uses it for the import candidates, and `commands/memory/import-render.ts` prints the flags with `describeFlag`.
- `memory-import/proposal.ts` `committedProblems` turns it into `entries[i] would be committed, but its text holds <descriptions joined with " and "> (line n); set "local": true or rewrite it`.

**Pinned scan behaviour.**
- `tests/cli/import-candidates.test.ts` pins every line of a POSITIVE corpus (exactly one flag per line, with the line number) and a NEGATIVE corpus (no flag):
  - `token=`, `token: `, `secret`, `password`, `passwd`, `api_key` and `apikey` each followed by ten lower-case letters are positive;
  - `box-1.<suffix>` for every internal suffix is a positive internal host;
  - an address at a reserved example domain is a positive e-mail, so import mode keeps no exemption for example domains;
  - paths under a named user's home directory (the macOS, Linux and Windows forms and the Claude project-directory forms) are positive home paths;
  - a 40-hex commit id and a 64-hex digest are negative;
  - `example.com`, `.claude/settings.local.json`, `12:30:45` and `std::vector` are negative.
- `tests/cli/import-apply.test.ts` pins that a mixed proposal lists exactly three problems, and the e-mail and internal-host wordings.

**The guard of the previous task** (refuse-copies-of-local-knowledge-on-every-committed, commit f07da60). `services/privacy-guard.ts` holds:
- `requireNoLocalCopy(root, texts, revision?)` and `withNoLocalCopy(root, texts, revision?)`, which throw `LocalCopyRefused` with the first echo. Callers: `ari note` (`documents.ts`), `ari note --global` and its scope (`knowledge.ts`, through the `EntryGuard` that `createEntry` runs before it allocates an id), `approve --answer` and its decision entry, `approve --contract --reason` and `task --new` with its title, labels and scope (`workflow.ts`).
- `localCopyMessages(texts, tier)`, which `workflow.ts` `contractCopies` uses for the contract at `--ready`, `--start` and an accepted change, and `sleep-proposal.ts` `localCopyProblems` uses for the merge and promotion entries and their scopes. Import proposals add it beside `committedProblems`.
- `fileCopyMessages(path, text, tier)` for the design gate in `gates.ts` `artifactGate`, and `changedAriFileProblems(root, base, changed, except)`, which returns `{ files, problems }` for the every-stage check of designs, knowledge entries and contracts under `.ari/` and of the root `AGENTS.md` and `CLAUDE.md` changed since the base. It reports only the local text that the change added. `gates.ts` `withAriFileProblems` puts the problems on the scope gate, else the artifact gate, else the first gate, with the summary suffix `<n> changed .ari or instruction file(s) hold(s) local text`, which `privacy-local-stages.test.ts` pins.
- `localRedaction(root, revision?)`, which `completeStage` applies to the gates through `domain/record.ts` `committedText` and to the escalated question, and `withheldText(text, tier)`, which `blockTask` uses: `--block` is never refused, it returns `withheld`, and `commands/task.ts` prints `warning: the question held local knowledge (…), so ari recorded <local text> or <local id> in its place`, which `privacy-local-copies.test.ts` pins with `toContain`.
- The record functions (`recordFailure`, `recordWaiting`, `recordStageSuccess`, `block`) take a `redact` that defaults to `withoutLocalIds`.
- Its locked tests use refused cases that hold host names (they must stay `LocalCopyRefused`), accepted cases free of flagged text, and exact `withheld` lists for questions whose only private part is local text.

**Code that must not change.**
- `services/runner.ts` produces `outputTail`, and `tests/services/runner.test.ts` pins its exact bytes. Redaction belongs to the record, not to the runner.
- Evidence integrity (`evidence-integrity.ts`) compares check commands and exit status, never tails.
- The run queue calls `blockTask` for its composed questions, so it needs no change.

**Knowledge consulted.** `ari memory --search "secret token credential"`, `"privacy local knowledge"` and `"test fixture secret"`, committed tier:
- atlas-is-released-code-a-profile: another CLI in this monorepo handles secret references. It reminds the reader that test fixtures must never hold a real secret; fake ones are assembled at run time, as `import-candidates.test.ts` already does.
- no-source-or-test-file-may: `privacy.ts` is 98 lines and the new rules would triple it, so the rules and the value tests go into their own modules from the start.
- the-design-gate-checks-structure-only: the gate gains a privacy check, still no judgement of meaning.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Warn instead of refuse.**
   - **Cost:** the token is already in the file and in its name when anyone reads the warning, and agents ignore warnings.
2. **Refuse with an override flag** (`--allow-private`).
   - **Cost:** an agent that hits the refusal passes the flag. The owner ruled out an override that an agent could pass.
3. **Extend the scan with precise keyword and value rules, keep the import corpus exact in an import mode, add a commit mode with the exemptions prose needs, refuse on every committed path through the existing guard, and redact block questions and what ari writes itself.**
   - **Cost:** more patterns to keep precise, two modes to keep apart.
   - **Mitigation:** the keyword must end the name and the value must look like a secret; exemptions for loopback, documentation, placeholder, code and annotation values, service users, code members, SSH remotes and example domains; a hint that sends the fact to `ari note --local`, and line numbers that point at the cause.
4. **Entropy-based detection.**
   - **Cost:** it flags commit hashes and digests, which the NEGATIVE corpus pins as allowed and which notes cite all the time.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 3. It is the only one that stops the token before it reaches a file or a file name without giving an agent a way around it, and the mitigation keeps design prose about ari itself committable.

### Modules

- `domain/privacy.ts`: the types, `scanPrivacy`, `describeFlag`, `isFlagDescription`, `foldedLine` and `redactPrivate`.
- `domain/privacy-rules.ts`: one finder per flag that returns the matches of a line with their positions, and the patterns that `local-echo.ts` imports (moved unchanged; `local-echo.ts` imports them from here).
- `domain/privacy-values.ts`: the keyword list and the tests of a value (placeholder, annotation, version, path, number) and of the exemptions (addresses, home users, domains).

```ts
export type PrivacyMode = "import" | "commit";
export function scanPrivacy(text: string, mode?: PrivacyMode): PrivacyFlag[];
export function redactPrivate(text: string): string;
```

`mode` defaults to `import`, so `services/claude-memory/scan.ts` and `committedProblems` keep today's results on the corpus. The guard and the redaction use `commit`. Scanning and redacting share the finders, so whatever the scan flags in commit mode the redaction removes, and a redacted text scans clean.

`PrivacyFlagName` gains `phone`, described as "a phone number". `FLAG_ORDER` becomes `email, ip-address, internal-host, token, home-path, phone`. Existing patterns stay; these are added in both modes.

**`token`, keyword assignments.**
- **Keywords**, case-insensitive, with `_` or `-` allowed between words: `token`, `secret`, `secret key`, `secret key base`, `password`, `passwd`, `pwd`, `passphrase`, `api key`, `access key`, `private key`, `client secret`, `credential`, `credentials`.
- **Name rule.** A name or quoted key that *ends* with a keyword, then optional quotes, then `=>`, `=` or `:`, then optional quotes and a value: `(?<![A-Za-z0-9_.-])["']?[A-Za-z0-9_.-]*?<keyword>["']?[ \t]*(?:=>|=|:)[ \t]*["']?(<value>)`, where the value is `[^\s"'`,;]+` with trailing `)`, `]`, `}`, `>`, `:` and `.` left out. So `GITHUB_TOKEN`, `_authToken`, `db_password`, an AWS secret access key name, `SECRET_KEY_BASE` and `client_secret` match, while `max_tokens`, `estimatedTokens`, `tokenizer`, `TOKEN_LIMIT`, `credential.helper`, `secretName`, `resetPasswordUrl` and `apiKeyHeader` do not.
- **What a value must be.** It holds a digit or is at least 12 characters long (there is no other minimum, so a five-character value with a digit after `pwd:` and a five-digit number after `password=` are flagged), and it is none of the following:
  - a **placeholder**: it starts with `<`, `$`, `{`, `%` or `*`; it is made of `x`, `X` or `*` only; it is one of `changeme`, `redacted`, `example`, `null`, `none`, `true`, `false`, `string`, `number`, `undefined`, `password`, `pass`, `secret` or `token`; it starts with `your_` or `your-`; it starts with `process.env`, `env.`, `secrets.`, `vars.` or `os.environ`; or it names another value in code: a member path, `^[A-Za-z_$]+(?:\??\.[A-Za-z_$]+)+$`, whose parts hold no digit (`config.apiKey`, `input.token`; a dotted value with a digit such as `abc123.def456` stays a value), a call, an index or a generic, read from the value's start on the rest of the line, whose name holds no digit and whose bracket closes and holds only names, digits and code punctuation (white space only after a comma): `(…)`, `[…]` or `<…>`, alone or chained with members and further calls, indexes and generics, where the chain must reach at least the end of the trimmed value (`z.string().min(8)`, `tokens[next]`, `ReadonlyArray<string>`, `config.secrets[0].value`, `parse(input, options)`; `Tq(8vN#2pL!x` and `Tq(8)vN#2pL!x` stay values, because the call is at most their start), an environment variable name (`^[A-Z]+(?:_[A-Z]+)+$`: two or more words of upper-case letters only, joined by `_`, such as `CLOUDFLARE_API_TOKEN`; `AB12CD34EF56GH78IJ90` and `API_KEY_2` are not names), or a camelCase identifier in code context (`^[a-z]+(?:[A-Z][a-z]*)+$`, letters only with an inner upper-case letter, followed by the same punctuation as a type name below, as in `{ token: tokenSchema }`; a camelCase passphrase at the end of a line or before words is still a value, and an all-lower-case value such as the corpus's ten `v`s is never one). These code and placeholder values are wider than the contract's examples and are listed among the documented gaps;
  - a **type name in annotation context**: a PascalCase name whose digit runs, if any, are followed by an upper-case letter, and which holds at least one lower-case letter (`SessionToken`, `Uint8Array`; the all-capital `HUNTER2HUNTER2X` is not a type), alone or in a union with type names or lower-case words and `[]` suffixes, that covers the whole value and is followed (after optional spaces) by `|`, `;`, `,`, `)`, `>`, `[]`, `}` or the backtick that closes a code span, or that is itself a union or array (`SessionToken|null`). A value of which a type name is only the start (`Tq)8vN#2pL!x`, `K>7f2Lq9wZ0pR4`) is still a value, and so is a PascalCase passphrase at the end of a line or before other words;
  - the code and type tests above never apply to a value in quotes, which is a string, so a quoted password that holds a bar or a bracket counts;
  - a **version**: `v?\d+(?:\.\d+)+`;
  - a **path or URL without credentials**: it starts with `/`, `~/`, `./` or `../`, or it is a URL whose authority holds no `user:password@`;
  - a **plain number**, unless the keyword is `password`, `passwd`, `pwd` or `passphrase`.
- **The existing rule** (`(?:token|secret|password|passwd|api_key|apikey)[ \t]*[=:][ \t]*\S{8,}`) stays. Its value is read again with the value pattern of the name rule, after an optional opening quote or backtick (so the backticks of a code span, a quote, a bracket or a comma are not part of it), and the match is dropped when no value can be read, when that value is shorter than 8 characters, or when it is one of the non-values above. The corpus is unaffected: its values are ten lower-case letters.
- **"is" form.** A name that ends with a keyword, as in the name rule (`(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]*?(?:password|passphrase|passwd|secret|token|api[ _-]?key)`), then `\s+(?:is|was):?\s+`, an optional quote or backtick and a value `[^\s"'`,;]+`. After the trailing punctuation is trimmed the value must be at least 8 characters long, hold a letter and a digit, not be a version, and not read as a description: a size, alone or followed by `-` and lower-case words (`256bit`, `32bytes`, `32-bytes`, `32-bytes-long`), or a name whose `-`-separated parts, read in lower case, are algorithm or encoding names (`base64url`, `argon2id`, `sha256`, `aes256`, `ed25519`, `hs256`, `es256`, …), versions (`v2`, `v10`), numbers or words, with at least one algorithm name or version (`hmac-sha256`, `sha3-256`, `HS256-signed`, `base64url-encoded`, `v2-signed`). A compound whose other parts are none of these is a value, so `Spring2024-office`, `hunter22-staging`, `a8f3k2l9-prod` and `abc123-dev` are flagged. "The staging password is <a mixed value with digits>", "The DB_PASSWORD is <…>" and "The staging password is: <…>" are flagged; "the token is HttpOnly", "the token is GitHub's", "the session token is JWT-signed" or "HS256-signed", "the secret is sha256-hashed", "the token was ab12cd3." and "the password is stored in the vault" are not. `pin` is not a keyword, so "the Bun pin is v1.4.10" is not flagged.
- **Name and white space.** A name ending with a keyword, followed by white space and a key-like value: `[A-Za-z0-9+/=_-]{20,}` that holds a letter and a digit, does not start with `/`, and is not a phrase of letter-only or digit-only words joined by `-` or `_` (a slug such as `rotate-secrets-every-90-days`). This catches `secret_key_base <hex>`, but not a bare hex run.
- **URL credentials.** `(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*://([^\s/:@]*):([^\s/@]+)@([^\s/:?#]+|\[…\])`, unless the password is a placeholder or the host is `localhost`, under `.localhost`, in `127.0.0.0/8` or `[::1]`. The user may be empty (`redis://:<password>@<host>`). In both modes an e-mail match that starts inside such a URL's credentials and host is dropped, so the refusal names only a token and the redaction keeps the host (`https://<redacted token>@<host>/`).
- **Vendor shapes** (each with its length):
  - the `BEGIN` or `END` line of a private key, `-----(?:BEGIN|END) [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----`, which also matches OpenSSH and PGP keys (`PGP PRIVATE KEY BLOCK`);
  - the existing prefixes (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `glpat-`, `npm_`, `sk-`), which now count only at the start of a word, so a slug such as `ask-…` or `risk-…` is not a token (a prefix glued to the end of another word is a documented gap);
  - `(?:AKIA|ASIA)[A-Z0-9]{16}` (permanent and temporary AWS keys);
  - `(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}`;
  - `AIza[0-9A-Za-z_-]{35}`;
  - `xapp-[0-9A-Za-z-]{20,}`;
  - `xox[abeoprs]-[0-9A-Za-z-]{10,}` (every Slack token kind), which replaces `xoxb-` and `xoxp-` in the prefix list and keeps them matching;
  - `hooks\.slack\.com/services/[A-Za-z0-9/]{20,}`;
  - `discord(?:app)?\.com/api/webhooks/\d+/[\w-]{20,}`;
  - `SG\.[\w-]{16,}\.[\w-]{16,}`.
- **Bearer.** `\b[Bb]earer\s+([A-Za-z0-9._~+/-]{6,}=*)` with a digit, or at least 20 characters. This replaces the 20-character rule, which stays a subset.

**`home-path`.**
- Add `/(?:Users|home)/<seg>` without a trailing slash, followed by the end of the line, white space, one of `:'"`),;?!]}>`, or a full stop that ends the sentence. The user segment holds none of these, so `/home/runner?` names `runner` and a redaction keeps the question mark.
- Import mode keeps today's home-path rules as they are, with only the user exemptions below, so it still flags `src/pages/home/<name>/`. Commit mode (see below) skips a `/Users/` or `/home/` inside a relative path.
- A home path is exempt, in every form (the macOS, Linux and Windows forms and the encoded Claude project-directory forms), when its user segment:
  - starts with `<`, `$`, `{` or `%`;
  - or is, in any case, a generic or service user: `user`, `username`, `runner`, `me`, `you`, `shared`, `node`, `bun`, `ubuntu`, `ec2-user`, `vscode`, `circleci`, `linuxbrew`, `app`, and also `git` (Gitea), `ci`, `codespace`, `gitpod`, `coder`, `vagrant`, `pi` and `jovyan`.

So `/home/runner/work`, `/home/node/app` and `-home-me-repo` are not flagged, and the corpus's `alice` paths are.

**`phone`.** `(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)` whose digits count 8 to 15. When the greedy match holds more than 15 digits, because further digit groups follow (a year, office hours), the same pattern with four, three and then two groups is tried at the same start, and the first match of at most 15 digits counts.

**Exemptions in both modes.**
- `ip-address` skips:
  - loopback `127.0.0.0/8` and the unspecified `0.0.0.0`;
  - the documentation ranges `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`;
  - `::1`, `::`, and `2001:db8::/32`.
- `internal-host` skips names ending in `cluster.local`.

**Commit mode** adds, on top:
- **Folding.** Each line is folded (NFKC, then `\p{Default_Ignorable_Code_Point}` removed) before it is scanned, so a zero-width space cannot split a token. Line numbers are unchanged.
- **Internal hosts.** A name with an internal suffix counts only when one of its labels holds a digit or a hyphen, it has at least three labels, it follows `@` or `//`, or it is followed by `:` and a port number. So `box-1.<suffix>`, `db.<name>.internal`, `<name>.local:<port>` and a URL's host stay flagged, while `guard.local`, `context.local` and `entry.local` in a design do not. A member chain of three or more labels that ends in an internal suffix (such as `this.state` followed by `.local`) is still flagged, as the contract asks.
- **Home paths.** A `/Users/<name>` or `/home/<name>` counts only in a path that starts at the root: the path that holds it, read back to white space, a quote, a backtick, a bracket, `,`, `;`, `=`, `|` or `:`, starts with `/` or `\`, and is not the path of an `http` or `https` URL with a host (`https://app.example.com/home/dashboard` is a web route). Stopping at `:` keeps the second part of a path list, a remote path and a drive or URL form. So `/mnt/c/Users/<name>/`, `/var/home/<name>/`, `/System/Volumes/Data/Users/<name>/`, `PATH=/usr/bin:/Users/<name>/bin`, `<user>@<host>:/home/<name>/notes`, `C:/Users/<name>/` and `file:///Users/<name>/` stay home paths, while a relative path such as `src/pages/home/index.tsx` or `./home/fixtures/` names no home directory and is not flagged.
- **E-mail.** An address is skipped when its user is `git` (an SSH remote in any form: `git@<host>:`, `ssh://git@<host>/`, `ssh -T git@<host>`), when its domain is `openssh.com` (OpenSSH algorithm names such as `sk-ssh-ed25519@openssh.com`), or when its domain is `example.com`, `example.net`, `example.org` or under one of them, or under the TLDs `example`, `test`, `invalid` or `localhost`.

**Not flagged, on purpose.** Each is documented with its reason:
- `~/…` and `/root/…` paths, which name no person, and, in commit mode, a `/Users/` or `/home/` inside a relative path, which names no home directory;
- hosts with public suffixes, which ari cannot tell from public ones;
- bare hex or base64 runs, which would flag commit hashes and digests;
- in commit mode, a two-label internal host without a digit or hyphen, which reads like a code member;
- values that look like code or a placeholder (above), and paraphrases.

The review's `tilde`, `linuxRoot` and `privateHostNoSuffix` samples and the bare hex of its `hexSecret` sample are in this group. The `hexSecret` sample itself (`secret_key_base <hex>`) is flagged through the name-and-white-space rule.

**`redactPrivate(text)`.** It is pure and uses commit mode, through the same finders. A line in which nothing is found is returned unchanged; otherwise the folded line (NFKC, invisible characters removed) is returned with each match replaced by `<redacted KIND>`, where KIND is the flag name. For a keyword assignment, a bearer header and URL credentials only the value (or `user:password`) is replaced, so `GITHUB_TOKEN=<redacted token>` stays readable. A home-directory prefix (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`) of a user that is not exempt becomes `~`, and the rest of the path is kept; the encoded Claude project-directory forms (`-Users-<name>-…`) are not a path prefix, so they become `<redacted home-path>` like any other match, and the docs say so. Overlapping matches are merged into one replacement named after the match that starts first. Before the line pass, a private key block is replaced whole by one `<redacted token>`: from its `BEGIN` line to its `END` line, or to the end of the text when the `END` line is missing, and, for a text that starts inside a block (an output tail keeps only its last 60 lines and 8 KB, so it can start inside a line too), the key body before each orphan `END` marker with it. On the marker's own line that body is the run of base64 directly before it, with escaped `\n` or `\r\n` line breaks inside (a key in a JSON string), and the space-separated fields of base64 before that run (a key whose lines were joined with spaces): a field of at least 16 characters, or a shorter one that is the first field before the marker or starts the line. What precedes that body is the line's prefix. Before the marker's line, the lines are dropped while their trailing base64 run, trailing white space aside, is preceded by white space only or by a prefix that equals the marker line's prefix once runs of digits (with `.`, `:` or `,` between them) count as one and white space is collapsed, so indentation, `web-1  | ` beside `web-12 | ` and timestamps of differing precision all match; the line next to the marker may be of any length, the ones before it need at least 16 characters. The line pass then repeats on its own result until it stops changing (at most four passes): a replacement can end a path, so a home path glued to a redacted host (`<host>/Users/<name>/repo`) is only rooted after the first pass. Because the match positions belong to the folded line, a recorded line that held a match is kept in its folded form, so a full-width letter or a ligature elsewhere on that line is recorded as its plain form; the docs say so.

### `services/privacy-guard.ts`

```ts
export function privateDataProblems(texts: readonly Committable[], style?: "write" | "file"): string[];
export async function requireCommittable(root: string, texts: readonly Committable[], revision?: string): Promise<void>;
export async function withCommittable(root: string, texts: readonly Committable[], revision?: string): Promise<EntryGuard>;
export function committableMessages(texts: readonly Committable[], tier: LocalTier): string[];
export function committableFileMessages(path: string, text: string, tier: LocalTier): string[];
export async function committedRedaction(root: string, revision?: string): Promise<Redact>;
```

**`privateDataProblems`** runs `scanPrivacy(text, "commit")` and renders one problem per text: `<where> holds <descriptions, each with "(line n)", joined by " and ">; it would be committed`. In `file` style it renders one problem per flagged line: `<path> holds <descriptions joined by " and "> (line n); it would be committed`.

**`requireCommittable`** replaces `requireNoLocalCopy`, and **`withCommittable`** replaces `withNoLocalCopy`, at every call site:
1. They run the local-copy check first and throw `LocalCopyRefused` if it finds anything.
2. Otherwise they throw the first scan problem as `new Exit(message, PRIVATE_HINT, 1, { tag: "PrivateDataRefused" })`. `PRIVATE_HINT` is "Keep host names, addresses and personal data in local knowledge with 'ari note --local', and keep tokens and credentials out of ari".

`withCommittable` does both checks inside the guard that `createEntry` runs before it allocates an id, and `createTask` calls `requireCommittable` before it picks an id, so nothing flagged ever reaches a slug or a task id.

**`committableMessages`** replaces `localCopyMessages` for contracts and sleep proposals: for each text it lists the local-copy messages, and only when a text has none, its `privateDataProblems`.
- **Contracts.** `readyTask`, `startTask` and `amendTask` list `the contract holds …; it would be committed` among the problems they pass to `requireNoProblems`, beside the contract's other problems. When that list holds a private-data problem, `requireNoProblems` throws with the tag `PrivateDataRefused` (exit 1) and a hint that starts with `PRIVATE_HINT` and then names the contract file and the command to run again, so `ari task <id> --ready`, `--start` and an accepted contract change (`--contract`) refuse such a contract like the other commands. A contract whose only problems are other ones keeps today's untagged error, and a contract that repeats local knowledge keeps the previous task's listing. The message keeps the listing form of `requireNoProblems` on purpose, because a contract can have several problems at once: `The contract of "<id>" has <n> problem(s):` followed by `  - the contract holds <descriptions with line numbers>; it would be committed` and the other problems, so the `<where> holds …; it would be committed` form is one line of it. The docs and the tests pin this form.
- **Sleep proposals.** `localCopyProblems` becomes `committedTextProblems`, so merge and promotion entries and their scopes get `merges[i].entry holds …; it would be committed` among their problems, also with `--dry-run` and `--force`. A sleep proposal's `reason` stays in the untracked ledger and is not checked.
- **Import proposals.** Committed import entries keep `committedProblems` with its current wording and import mode, now with the extended shapes. Two additions keep the import from being weaker than `ari note --global`: the text is folded as in commit mode before it is scanned (import mode on a folded text flags a superset of commit mode), and each scope glob is scanned in commit mode, as `note --global` scans its scope, with `entries[i].scope[j] would be committed, but it holds <descriptions>; set "local": true or rewrite it`. The import lists every problem, as it does today, and the `exactly three problems` pin still holds.

**`committableFileMessages`** replaces `fileCopyMessages` in the design gate: the file's local-copy messages, or, when it has none, its file-style `privateDataProblems`.

**Gates.** The design gate (`artifactGate`) and the every-stage check of changed files (`changedAriFileProblems`, over the same designs, knowledge entries, contracts and root instruction files) run the local-copy check first. For each file without a local-copy detail they add the file-style problems:
- the design gate scans the whole design;
- the every-stage check counts a flagged line only when the file at the base held no identical line, as it reports only the local text that a change added, so a task that edits a file holding older flagged text is not failed for it.

`changedAriFileProblems` returns `{ local, private, problems }`, and the summary gains `; <n> changed .ari or instruction file(s) hold(s) private data` beside the pinned local-text suffix. So a design that copies a local entry still reports exactly one detail, which the locked local-tier tests pin.

**Block questions.** `withheldText(text, tier)` first removes local text and ids as now, then applies `redactPrivate`. `withheld` gains one description per redacted kind (`a token or secret`, `a home directory path`, …) after the local items. The question is never refused, for the reason the previous task gives. `commands/task.ts` keeps its local warning unchanged for the local items and writes a second line for the kinds (told apart with `isFlagDescription`): `warning: the question held private data (<kinds>), so ari recorded <redacted KIND> or ~ in its place`.

### Records

`committedRedaction(root, revision)` replaces `localRedaction`: the local redaction followed by `redactPrivate`. `completeStage` applies it to the gates through `committedText` and to the escalated question, as it does now. `domain/record.ts` gains `withPrivateRedaction(redact)`, which applies `redactPrivate` after a given redaction, and `committedRedaction` is `withPrivateRedaction` of the local redaction. `committedText` applies that redaction to every gate `summary`, every `details` line and every `checks[].outputTail` of `lastFailure` (`recordFailure`, `recordWaiting`) and of evidence (`recordStageSuccess`), and `block()` to the question and history detail it writes, so they are stripped of flagged matches after the local redaction. The default that these functions use when a caller passes no redaction stays `withoutLocalIds`: the locked `record-local-ids` test pins that a record written without a redaction keeps an internal host in a detail line while it hides local ids, so the private redaction cannot be that default. No ari path relies on the default: `completeStage` redacts the gates and the escalated question with `committedRedaction` before it calls the record functions, and `blockTask` records the question that `withheldText` redacted, which covers the questions that the run queue composes. Applying the redaction twice changes nothing.

`command`, `exitCode`, `outputSha256`, `timedOut` and `durationMs` are never touched, so evidence integrity, replay and `ari verify` see the same facts. The runner keeps the raw tail in memory, so the failure report of the same `ari done` still shows it to the agent that caused it. Only the committed copy is redacted.

### Docs

- `docs/design.md`: the privacy part of Memory gains a paragraph on the scan (its kinds, the two modes, the exemptions of both modes and of commit mode, the guarded paths, `PrivateDataRefused`, the redaction of block questions and record text) and on what it does not catch; the Security section says that committed memory is scanned and record text is redacted.
- `docs/reference.md`: the import's flag table gains `phone` and the new shapes and names both modes and their exemptions; a section on secrets and personal data beside the one on copies of local knowledge lists the refused paths with their names (`The note`, `The entry`, `The scope`, `The answer`, `The reason`, `The title`, `The label`, `the contract`), the message, the hint and the tag, the gate details and summary, the proposal listings, the `--block` redaction with `withheld` and the second warning, the redaction of record text (`<redacted KIND>`, `~`, the encoded Claude forms), and the gaps; the command lines of `ari note`, `ari task --new`, `--block`, `--answer` and `--contract` name the new tag.
- `README.md`: the paragraph on tokens and credentials says that ari refuses them, and personal data, on every committed write and redacts them in what it records itself; the import step's flag list gains phone numbers.
- `SECURITY.md`: one sentence in the Ariadne part.
- The gaps the docs list: bare hex and base64 without a keyword, `~` and `/root` paths, home directories inside relative paths (in commit mode), dotted letter-only values, hosts with public suffixes, two-label internal hosts without a digit or hyphen in commit mode, code-shaped and placeholder values, a known token prefix glued to the end of a word, and paraphrases.

### Tests

**`tests/domain/privacy-scan.test.ts`** (new):
- every sample of the review's `privacy-scan.ts` with its expected flags, in both modes;
- the samples not flagged on purpose: the `~` path, the `/root` path, the host with a public suffix and the bare hex;
- the POSITIVE and NEGATIVE corpora of `import-candidates.test.ts` in import mode, with the same flags;
- positive cases: a PascalCase passphrase after a password key on its own line, a dotted value with digits after `secret=`, a camelCase passphrase at the end of a line, an upper-case value with digits after `API_KEY=`, short values after `pwd:` and `password=`, a JSON password, a quoted YAML password, an npm auth token line, a phone number, a home path without a trailing slash, a URL with credentials at a non-local host, each vendor shape, a short bearer value and a value after `is`;
- a false-positive corpus with nothing flagged in commit mode:
  - `max_tokens: 128000`, `estimatedTokens: 1048576`, `input_tokens: 152340`, `TOKEN_LIMIT=100000`, `tokenizer: cl100k_base`;
  - `credential.helper=manager-core`, `resetPasswordUrl: /auth/reset-password`, `secretName: registry-credentials`, `apiKeyHeader: X-Goog-Api-Key`;
  - "The token is HttpOnly", "The token is GitHub's", "The session token is JWT-signed", "The Bun pin is v1.4.10", "password is stored in the vault", "Bearer tokens expire";
  - `token: string`, a field typed `token` with a PascalCase type followed by `| null`, inside a code span and inside `{ … }`, `token: Uint8Array;`, `apiKey: config.apiKey`, `password: z.string().min(8)`, `{ token: tokenSchema }` and `token: GITHUB_TOKEN`;
  - placeholders: `${{ secrets.NPM_TOKEN }}`, `password=<password>`, `/Users/<you>/`;
  - `/home/runner/work`, `/home/node/app`, `/home/ubuntu`, `/home/ec2-user`, `/home/vscode`, `/home/circleci`, `/home/linuxbrew`, `127.0.0.1:3000`, a documentation address;
  - `postgres://postgres:postgres@localhost/app`;
  - `api.default.svc.cluster.local`;
  - code members `guard.local`, `context.local`, `session.local`, `input.local`, `entry.local` and `facts.local`;
  - a relative path that holds `/home/` (`src/pages/home/index.tsx`), which import mode still flags;
  - a `git@github.com:owner/repo.git` remote and an address at `example.com`;
  - a slug that holds `sk-` and a 40-hex commit id;
- the same corpus in import mode, where the code members (internal hosts), the git remotes, the OpenSSH algorithm name and the example-domain address (e-mail) are still flagged as they are today, the relative path and the web route are flagged as home paths, and every other line stays clean;
- the review's first round: punctuated and all-capital secrets, the "is" form after a name and with `is:`, an empty-user Redis URL, PGP and `END` key lines, phone numbers followed by more digit groups and a home path before `?` are flagged; descriptive "is" values, values in code spans, a compact union, service users before punctuation and the new service users are not;
- a zero-width space inside a token, flagged in commit mode;
- `redactPrivate` on a line with a token, a home path and an e-mail address, on URL credentials (the host is kept), on whole OpenSSH and PGP key blocks, a block without its `END` line and a tail that starts inside a block, bare, indented, log-prefixed, timestamped, JSON-escaped or space-joined, on a home path glued to a redacted host, and on every positive case and every pair of flagged samples glued together, after which the commit-mode scan finds nothing and a second redaction changes nothing.

Fake secrets are assembled from parts at run time, as `import-candidates.test.ts` does, so the file holds no literal secret.

**`tests/cli/privacy-secrets.test.ts`** (new). The review's `secret-note.test.ts` reproduction, asserting the correct outcome: `note --global "CI uses token=<built at run time>"` exits 1 with `PrivateDataRefused`, the message and the hint, and `.ari/knowledge/` and `git status` are unchanged. Then each command path exits 1 with the same tag and writes nothing:
- a task note with a phone number;
- `note --global` with a home path in its scope;
- `approve --answer` with URL credentials: no decision entry, task still blocked;
- `approve --contract --reason`;
- `task --new` with a token in the title, and in a label: no contract file;
- a contract body with a private address: `--start` refuses with `PrivateDataRefused`, the message `The contract of "<id>" has 1 problem(s):` and the line `  - the contract holds an IP address (line n); it would be committed`.

The proposals and gates list the problem instead of carrying the tag:
- a sleep proposal merge entry with a JSON password, also with `--dry-run` and `--force`: the proposal fails with `merges[0].entry holds a token or secret (line 1); it would be committed`;
- an import proposal whose committed entry holds a phone number: the import lists it in its own wording;
- a design with a Google API key: the artifact gate fails with one `holds a token or secret` detail;
- a design that mentions `guard.local`, a `git@github.com:` remote and `/home/node/app`: the artifact gate passes;
- a design edited in the implement stage to hold a token: the scope gate fails with that detail and the private-data summary;
- a text that holds both a local host and a token is refused with `LocalCopyRefused` only.

Also `approve --contract` with a contract that holds a private address (the listing and the tag), a sleep promotion with a token, and an import proposal whose committed entries hold an internal host or a token in a scope glob and a full-width token in the text. And `task --block` with a home path and a token: exit 0, the question in the record holds `~` and `<redacted token>`, `withheld` names both kinds, and text mode warns.

A check that prints a private key block, and a block question that holds one, leave no key line in the record. A check that prints a fake token and a `/Users/<name>/` path fails a stage. The record's `lastFailure` tail then holds `<redacted token>` and `~/`, and not the token or the name, while the output of the same `ari done` still shows them.

**`tests/domain/record-redaction.test.ts`** (new). The record functions over crafted attempts and evidence, with `withPrivateRedaction` of `withoutLocalIds` and of a local redaction: summaries, details and tails redacted; `block()` with a composed question naming a home path; commands, exit codes and hashes unchanged.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `scanPrivacy` gains an import mode (the default, today's corpus exactly) and a commit mode, and these shapes in both: names ending in a secret keyword with a secret-looking value (not a placeholder, annotation type, version, path, URL without credentials, or a plain number except for passwords), `is` forms with an 8-character value holding a letter and a digit, a keyword name with a long key, URL credentials, vendor keys and webhooks, and short bearer values, as `token`; home paths without a trailing slash; and the new `phone` flag. Loopback, documentation addresses, `cluster.local`, placeholder and service home users are exempt. Commit mode folds each line and exempts code-member internal names, `git@` remotes and example-domain addresses. The review's samples are flagged except the four kept on purpose, the import corpora keep their flags, and the false-positive corpus is clean in commit mode.
- AC-2: Every guarded path refuses commit-mode flagged text after the local-copy check and only when it found nothing, with exit 1, `PrivateDataRefused`, a message naming the kinds and lines, and the local-knowledge hint. Nothing is written and no slug or task id is made. Proposals and contracts list the problem (imports keep their wording and import mode), the gates add scan details only for files without local-copy details, and there is no override. `--block` redacts instead of refusing and adds the kinds to `withheld`. The review's token note is refused.
- AC-3: `redactPrivate` turns flagged matches into `<redacted KIND>` and home prefixes into `~`. The record applies it, after the local redaction, to the summaries, details and output tails of failures and evidence, and to block questions and their history detail. Runner output, commands, exit codes and hashes are untouched.
- AC-4: `docs/design.md`, `docs/reference.md`, `README.md` and `SECURITY.md` describe the kinds, both modes and their exemptions, the guarded paths, the redaction and what is not caught. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/domain/privacy.ts`, and the new `src/domain/privacy-rules.ts` and `src/domain/privacy-values.ts`;
- `src/domain/local-echo.ts` (its import of the moved patterns only);
- `src/domain/record.ts` (`withPrivateRedaction`);
- `src/services/privacy-guard.ts`, and the call sites renamed from the previous task: `knowledge.ts`, `documents.ts`, `workflow.ts`, `gates.ts`, `sleep-proposal.ts`, `sleep-apply.ts`;
- `src/commands/task.ts` (the second warning line);
- the three new tests;
- `docs/design.md`, `docs/reference.md`, `README.md`, and `SECURITY.md` (one sentence that committed memory is scanned and records are redacted).

**Leaves alone:**
- `services/claude-memory/scan.ts` and `commands/memory/import-render.ts`: they keep calling the scan in import mode and render the new flag through `describeFlag`; `memory-import/proposal.ts` changes only in `committedProblems` (folding and the scope globs);
- the runner;
- evidence integrity;
- the journal and other untracked state: the journal holds shell commands, and a later task of this area makes such files private instead;
- `ari note --local`;
- the run-queue code. Its composed question is redacted inside `blockTask`.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **False positives refuse legitimate text.** Examples are a private-range IP in an infrastructure note, a real e-mail address in a design about commit authorship, a `password` key with a long literal in a schema note, a default credential such as `postgres` and `postgres` in the URL of a service host other than `localhost`, and a three-label member chain under an internal suffix. The hint sends the fact to local knowledge, and the message names the line. There is no override by design, so a person who needs such text committed must reword it, for example with a reserved example domain or a documentation address. That is the owner's chosen trade-off. The commit-mode exemptions and the precise keyword rule are there so that ordinary design prose about ari itself passes, which the false-positive corpus pins.
- **The every-stage check now scans changed `.ari` files**, so a test fixture of another suite that edits a design or knowledge entry with flagged text during a task would start failing. The package-suite check catches that before the task can finish.
- **Precision stays heuristic.**
  - A secret with no keyword and no known prefix passes: a bare random string, or a password spelt out in prose without "is".
  - A value that looks like code or a placeholder passes: a password of upper-case words joined by `_`, a camelCase password followed by code punctuation, one that starts with `your_`, one written as a member path, a call or an index, or one of the placeholder words.
  - A private two-label host such as `<name>.internal` without a digit or hyphen passes in commit mode, because it cannot be told from a code member.
  - A home directory inside a relative path passes in commit mode.
  - A value of letter-only words joined by dots reads as a member path and passes.
  - A value after `is` or `was` that reads as a description (a size, or parts built from algorithm names, versions, numbers and words, such as `staging-v12`) passes, and so does a password written wholly as a chain of calls, indexes or generics whose brackets close and hold only letters, digits and code punctuation.
  - Key lines in an output tail that holds neither the `BEGIN` nor the `END` line of their block, or whose per-line prefix differs from the `END` line's in more than its numbers, stay in the record; a word directly before an orphan `END` marker may be redacted with the key.
  - A paraphrase passes.

  The docs list these gaps. They also say that a web route written as a rooted path outside a URL, such as a settings route directly under `/home/`, reads as a home directory and is refused, like a private-range address or a real e-mail address in a design. Push protection and secret scanning on the remote remain the backstop.
- **Cost.** Every rule is linear in the line: patterns that could restart inside a long word (the URL scheme, a name before a keyword, a `/Users/` path) are anchored with a look-behind, so a 250 KB single-word memory file scans in milliseconds.
- **Redacting evidence changes what `ari verify --replay` and review prompts show for new tails.** Only new records are redacted; existing records keep their text.
- **Conflict risk.** `domain/record.ts` is also touched by the enforcement work, which signs decisions. The change is confined to one exported helper beside the redaction that the record functions already take.
