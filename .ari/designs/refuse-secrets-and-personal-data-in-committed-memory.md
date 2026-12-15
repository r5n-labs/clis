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
- Gate details and check output tails of failures and evidence go into the committed record unfiltered, so a failing test that prints a token or a stack trace with `/Users/<name>/` commits it.
- The run queue blocks a task with a question composed from a failure cause (which can name an agent binary under a home directory), and that question is committed too.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The scan today.**
- `domain/privacy.ts` exports `scanPrivacy(text): { flag, line }[]` with five flags (`email`, `ip-address`, `internal-host`, `token`, `home-path`) and `describeFlag`.
- `services/claude-memory/scan.ts` uses it for the import candidates.
- `memory-import/proposal.ts` `committedProblems` turns it into `entries[i] would be committed, but its text holds <descriptions joined with " and "> (line n); set "local": true or rewrite it`.

**Pinned scan behaviour.**
- `tests/cli/import-candidates.test.ts` pins every line of a POSITIVE corpus (exactly one flag per line, with the line number) and a NEGATIVE corpus (no flag):
  - `token=`, `token: `, `secret`, `password`, `passwd`, `api_key` and `apikey` each followed by ten lower-case letters are positive;
  - `box-1.<suffix>` for every internal suffix is a positive internal host;
  - an address at a reserved example domain is a positive e-mail, so import mode has no exemption for example domains;
  - paths under a named user's home directory (the macOS, Linux and Windows forms and the Claude project-directory forms) are positive home paths;
  - a 40-hex commit id and a 64-hex digest are negative;
  - `example.com`, `.claude/settings.local.json`, `12:30:45` and `std::vector` are negative.
- `tests/cli/import-apply.test.ts` pins that a mixed proposal lists exactly three problems, and the e-mail and internal-host wordings.

**The guard from the previous task.**
- refuse-copies-of-local-knowledge-on-every-committed adds `services/privacy-guard.ts`, which is called on every committed write path: task note, global note and scope, answer, contract-change reason, task title, labels and scope, contract text at ready, start and accepted change, sleep proposal entries, committed import entries, the design gate, and the check of `.ari` designs, knowledge entries and contracts changed since the base in every stage.
- `--block` and ari's own record text are redacted, not refused: `domain/record.ts` `committedText` applies a `redact` function to the summaries, details and output tails of `lastFailure` and evidence, and to `block()`'s question; `blockTask` reports what it withheld.
- Its locked tests use refused cases that may contain host names, accepted cases free of flagged text, and `toContain` for proposal problems.

**Code that must not change.**
- `services/runner.ts` produces `outputTail`, and `tests/services/runner.test.ts` pins its exact bytes. Redaction belongs to the record, not to the runner.
- Evidence integrity (`evidence-integrity.ts`) compares check commands and exit status, never tails.

**Knowledge consulted.** `ari memory --search "secret token credential"`, `"privacy local knowledge"` and `"test fixture"`, committed tier:
- atlas-is-released-code-a-profile: another CLI in this monorepo handles secret references. It reminds the reader that test fixtures must never hold a real secret; fake ones are assembled at run time, as `import-candidates.test.ts` already does.
- no-source-or-test-file-may: `privacy.ts` is 81 lines. The vendor table, the value rules and the redaction live in their own modules (`privacy-patterns.ts`, `privacy-redact.ts`) if it would grow past a comfortable size.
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
   - **Mitigation:** the keyword must end the name and the value must look like a secret; exemptions for loopback, documentation, placeholder and annotation values, service users, code members, SSH remotes and example domains; a hint that sends the fact to `ari note --local`, and line numbers that point at the cause.
4. **Entropy-based detection.**
   - **Cost:** it flags commit hashes and digests, which the NEGATIVE corpus pins as allowed and which notes cite all the time.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 3.

### `domain/privacy.ts`

```ts
export type PrivacyMode = "import" | "commit";
export function scanPrivacy(text: string, mode?: PrivacyMode): PrivacyFlag[];
export function redactPrivate(text: string): string;
```

`mode` defaults to `import`, so `services/claude-memory/scan.ts` and `committedProblems` keep today's results. The guard and the redaction use `commit`.

`PrivacyFlagName` gains `phone`, described as "a phone number". `FLAG_ORDER` becomes `email, ip-address, internal-host, token, home-path, phone`. Existing patterns stay; these are added in both modes.

**`token`, keyword assignments.**
- **Keywords**, case-insensitive, with `_` or `-` allowed between words: `token`, `secret`, `secret key`, `secret key base`, `password`, `passwd`, `pwd`, `passphrase`, `api key`, `access key`, `private key`, `client secret`, `credential`, `credentials`.
- **Name rule.** A name or quoted key that *ends* with a keyword, then optional quotes, then `=>`, `=` or `:`, then optional quotes and a value: `["']?[A-Za-z0-9_.-]*<keyword>["']?\s*(?:=>|=|:)\s*["']?(<value>)`, where the value is `[^\s"'`,;]+`. So `GITHUB_TOKEN`, `_authToken`, `db_password`, an AWS secret access key name, `SECRET_KEY_BASE` and `client_secret` match, while `max_tokens`, `estimatedTokens`, `tokenizer`, `TOKEN_LIMIT`, `credential.helper`, `secretName`, `resetPasswordUrl` and `apiKeyHeader` do not.
- **What a value must be.** At least 6 characters, holding a digit or at least 12 characters long, and none of the following:
  - a **placeholder**: it starts with `<`, `$`, `{`, `%` or `*`; it is made of `x`, `X` or `*` only; it is one of `changeme`, `redacted`, `example`, `null`, `none`, `true`, `false`, `string`, `number`, `undefined`; or it starts with `process.env`, `env.`, `secrets.`, `vars.` or `os.environ`;
  - a **type name in annotation context**: letters only, starting with an upper-case letter, and followed (after optional spaces) by `|`, `;`, `,`, `)`, `>`, `[]`, `}` or the backtick that closes a code span. A PascalCase passphrase at the end of a line or before other words is still a value;
  - a **version**: `v?\d+(?:\.\d+)+`;
  - a **path or URL without credentials**: it starts with `/`, `~/`, `./` or `../`, or it is a URL whose authority holds no `user:password@`;
  - a **plain number**, unless the keyword is `password`, `passwd`, `pwd` or `passphrase`.
- **The existing rule** (`(?:token|secret|password|passwd|api_key|apikey)[ \t]*[=:][ \t]*\S{8,}`) stays, and its match is dropped when its value, read with the same value pattern as the name rule (so a closing backtick, quote or comma is not part of it), is one of the values above that is not a value. The corpus is unaffected: its values are ten lower-case letters.
- **"is" form.** `\b(?:password|passphrase|passwd|secret|token|api[ _-]?key)\s+(?:is|was)\s+["'`]?([^\s"'`,;]{8,})`, where the value holds a letter and a digit and is not a version. "The staging password is <a mixed value with digits>" is flagged; "the token is HttpOnly", "the token is GitHub's", "the session token is JWT-signed" and "the password is stored in the vault" are not. `pin` is not a keyword, so "the Bun pin is v1.4.10" is not flagged.
- **Name and white space.** A name ending with a keyword, followed by white space and `[A-Za-z0-9+/=_-]{20,}` that holds a letter and a digit and is not a path. This catches `secret_key_base <hex>`, but not a bare hex run.
- **URL credentials.** `[a-z][a-z0-9+.-]*://([^\s/:@]+):([^\s/@]+)@([^\s/:?#]+)`, unless the password is a placeholder or the host is `localhost`, in `127.0.0.0/8` or `[::1]`.
- **Vendor shapes** (each with its length):
  - `(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}`;
  - `AIza[0-9A-Za-z_-]{35}`;
  - `xapp-[0-9A-Za-z-]{20,}`;
  - `xox[abposr]-[0-9A-Za-z-]{10,}`, which replaces `xoxb-` and `xoxp-` and keeps them matching;
  - `hooks\.slack\.com/services/[A-Za-z0-9/]{20,}`;
  - `discord(?:app)?\.com/api/webhooks/\d+/[\w-]{20,}`;
  - `ASIA[A-Z0-9]{16}`;
  - `SG\.[\w-]{16,}\.[\w-]{16,}`.
- **Bearer.** `Bearer\s+([A-Za-z0-9._~+/-]{6,}=*)` with a digit, or at least 20 characters. This replaces the 20-character rule, which stays a subset.

**`home-path`.** Add `/(?:Users|home)/<seg>`, followed by the end of the line, white space or one of `:'"`),;`. A home path is exempt when its user segment:
- starts with `<`, `$`, `{` or `%`;
- or is, in any case, a generic or service user: `user`, `username`, `runner`, `me`, `you`, `shared`, `node`, `bun`, `ubuntu`, `ec2-user`, `vscode`, `circleci`, `linuxbrew`, `app`.

The exemption applies to the existing trailing-slash rules too, so `/home/runner/work` and `/home/node/app` are not flagged. The corpus's `alice` paths are unaffected. The Claude project-directory forms stay as they are.

**`phone`.** `(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)` whose digits count 8 to 15.

**Exemptions in both modes.**
- `ip-address` skips:
  - `127.0.0.0/8`, `0.0.0.0`, `255.255.255.255`;
  - the documentation ranges `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`;
  - `::1`, `::`, and `2001:db8::/32`.
- `internal-host` skips names ending in `cluster.local`.

**Commit mode** adds, on top:
- **Folding.** Each line is folded (NFKC, then `\p{Default_Ignorable_Code_Point}` removed) before it is scanned, so a zero-width space cannot split a token. Line numbers are unchanged.
- **Internal hosts.** A name with an internal suffix counts only when one of its labels holds a digit or a hyphen, it has at least three labels, it follows `@` or `//`, or it is followed by `:` and a port number. So `box-1.<suffix>`, `db.<name>.internal` and a URL's host stay flagged, while `guard.local`, `context.local` and `entry.local` in a design do not.
- **E-mail.** An address is skipped when it is a `git@<host>:` remote (the address is followed by `:`), or when its domain is `example.com`, `example.net`, `example.org` or under the TLDs `example`, `test`, `invalid` or `localhost`.

**Not flagged, on purpose.** Each is documented with its reason:
- `~/…` and `/root/…` paths, which name no person;
- hosts with public suffixes, which ari cannot tell from public ones;
- bare hex or base64 runs, which would flag commit hashes and digests;
- in commit mode, a two-label internal host without a digit or hyphen (it reads like a code member);
- paraphrases.

The review's `tilde`, `linuxRoot`, `privateHostNoSuffix` and `hexSecret`-without-keyword cases are in this group. Its `hexSecret` sample (`secret_key_base <hex>`) is flagged through the name-and-white-space rule.

**`redactPrivate(text)`.** It is pure and uses commit mode: global versions of the same patterns, including the procedural IPv6 check, on the folded text. Each flagged match becomes `<redacted KIND>`, where KIND is the flag name. For a keyword assignment only the value is replaced, so `GITHUB_TOKEN=<redacted token>` stays readable. A home-directory prefix (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`) of a user that is not exempt becomes `~`, and the rest of the path is kept. Matches are replaced from the longest to the shortest, so they do not overlap.

### `services/privacy-guard.ts`

```ts
export function privateDataProblems(texts: readonly Committable[], style?: "write" | "file"): string[];
export async function requireCommittable(root: string, texts: readonly Committable[]): Promise<void>;
export function committedRedaction(local: (text: string) => string): (text: string) => string;
```

**`privateDataProblems`** runs `scanPrivacy(text, "commit")` and renders one problem per text: `<where> holds <descriptions with "(line n)" joined by " and ">; it would be committed`. In `file` style it renders one problem per flagged line: `<path> holds <description> (line n); it would be committed`.

**`requireCommittable`** replaces `requireNoLocalCopy` at every call site of the previous task:
1. It runs the local-copy check first and throws `LocalCopyRefused` if it finds anything.
2. Otherwise it throws the first scan problem as `new Exit(message, PRIVATE_HINT, 1, { tag: "PrivateDataRefused" })`. `PRIVATE_HINT` is "Keep host names, addresses and personal data in local knowledge with 'ari note --local', and keep tokens and credentials out of ari".

`withNoLocalCopy` becomes `withCommittable` and does the same check before the write. Both checks run before any id is allocated, so nothing flagged ever reaches a slug or a task id.

**Contracts.** `readyTask`, `startTask` and `amendTask` add `privateDataProblems` of the contract text to the list they pass to `requireNoProblems`, after the local-copy problems of the previous task and only when there are none of those.

**Proposals.**
- Sleep proposal entries get `merges[i].entry holds …; it would be committed` among their problems. A sleep proposal's `reason` stays in the untracked ledger and is not checked.
- Committed import entries keep `committedProblems` with its current wording and import mode, now with the extended shapes. The import lists every problem, as it does today, and the `exactly three problems` pin still holds.

**Gates.** The design gate and the every-stage check of changed `.ari` files (both from the previous task) run the local-copy check first. For each file without a local-copy detail, they add `privateDataProblems(…, "file")`. So a design that copies a local entry still reports exactly one detail, which the locked local-tier tests pin.

**Block questions.** `blockTask` applies `committedRedaction(localRedaction)`, which is the local redaction followed by `redactPrivate`. `withheld` gains one description per redacted kind (`a token or secret`, `a home directory path`, …). The question is never refused, for the reason the previous task gives.

### Records

`committedText` in `domain/record.ts` keeps its shape; `completeStage` now passes `committedRedaction(localRedaction)`, so every gate `summary`, every `details` line and every `checks[].outputTail`, in `recordFailure`, `recordWaiting` and `recordStageSuccess`, and the question and history detail written by `block()`, are first stripped of local text and ids and then of flagged matches. The default redaction (no local tier at hand) becomes `withoutLocalIds` followed by `redactPrivate`.

`command`, `exitCode`, `outputSha256`, `timedOut` and `durationMs` are never touched, so evidence integrity, replay and `ari verify` see the same facts. The runner keeps the raw tail in memory, so the failure report of the same `ari done` still shows it to the agent that caused it. Only the committed copy is redacted.

### Tests

**`tests/domain/privacy-scan.test.ts`** (new):
- every sample of the review's `privacy-scan.ts` with its expected flags, in both modes;
- the four "not flagged on purpose" samples;
- positive cases: a PascalCase passphrase after a password key on its own line, a JSON password, a quoted YAML password, an npm auth token line, a phone number, a home path without a trailing slash, a URL with credentials at a non-local host;
- a false-positive corpus with nothing flagged in commit mode:
  - `max_tokens: 128000`, `estimatedTokens: 1048576`, `input_tokens: 152340`, `TOKEN_LIMIT=100000`, `tokenizer: cl100k_base`;
  - `credential.helper=manager-core`, `resetPasswordUrl: /auth/reset-password`, `secretName: registry-credentials`, `apiKeyHeader: X-Goog-Api-Key`;
  - "The token is HttpOnly", "The token is GitHub's", "The session token is JWT-signed", "The Bun pin is v1.4.10", "password is stored in the vault", "Bearer tokens expire";
  - `token: string`, a field typed `token` with a PascalCase type followed by `| null`, inside a code span and inside `{ … }`;
  - placeholders: `${{ secrets.NPM_TOKEN }}`, `password=<password>`, `/Users/<you>/`;
  - `/home/runner/work`, `/home/node/app`, `/home/ubuntu`, `/home/ec2-user`, `/home/vscode`, `/home/circleci`, `/home/linuxbrew`, `127.0.0.1:3000`, a documentation address;
  - `postgres://postgres:postgres@localhost/app`;
  - `api.default.svc.cluster.local`;
  - code members `guard.local`, `context.local`, `session.local`, `input.local`, `entry.local` and `facts.local`;
  - a `git@github.com:owner/repo.git` remote and an address at `example.com`;
  - a 40-hex commit id;
- the same corpus in import mode, where the code members (internal hosts), the git remote and the example-domain address (e-mail) are still flagged as they are today, and every other line stays clean;
- a zero-width space inside a token, flagged in commit mode;
- `redactPrivate` on a line with a token, a home path and an e-mail address.

Fake secrets are assembled from parts at run time, as `import-candidates.test.ts` does, so the file holds no literal secret.

**`tests/cli/privacy-secrets.test.ts`** (new). The review's `secret-note.test.ts` reproduction, asserting the correct outcome: `note --global "CI uses token=<built at run time>"` exits 1 with `PrivateDataRefused`, and `.ari/knowledge/` and `git status` are unchanged. Then each path refuses with the same tag and writes nothing:
- a task note with a phone number;
- `approve --answer` with URL credentials: no decision entry, task still blocked;
- `approve --contract --reason`;
- `task --new` with a token in the title, and in a label: no contract file;
- a contract body with a private address: `--start` refuses;
- a sleep proposal merge entry with a JSON password;
- a design with a Google API key: the artifact gate fails with one `holds a token or secret` detail;
- a design that mentions `guard.local`, a `git@github.com:` remote and `/home/node/app`: the artifact gate passes;
- a design edited in the implement stage to hold a token: the scope gate fails with that detail.

And `task --block` with a home path and a token: exit 0, the question in the record holds `~` and `<redacted token>`, and `withheld` names both kinds.

A check that prints a fake token and a `/Users/<name>/` path fails a stage. The record's `lastFailure` tail then holds `<redacted token>` and `~/`, and not the token or the name. The output of the same `ari done` still shows them.

**`tests/domain/record-redaction.test.ts`** (new). The record functions over crafted attempts and evidence, including `block()` with a composed question naming a home path, with commands and hashes unchanged.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `scanPrivacy` gains an import mode (default, today's corpus exactly) and a commit mode, and these shapes in both:
  - names ending in a secret keyword with a secret-looking value (not a placeholder, annotation type, version, path, URL without credentials, or a plain number except for passwords), `is` forms with an 8-character value holding a letter and a digit, a keyword name with a long key, URL credentials, vendor keys and webhooks, and short bearer values, as `token`;
  - home paths without a trailing slash;
  - the new `phone` flag.

  Loopback, documentation addresses, `cluster.local`, placeholder and service home users are exempt. Commit mode folds each line and exempts code-member internal names, `git@` remotes and example-domain addresses. The review's samples are flagged except the four kept on purpose, and the false-positive corpus is clean in commit mode.
- AC-2: Every guarded path refuses commit-mode flagged text after the local-copy check, with exit 1, `PrivateDataRefused`, a message naming the kinds and lines, and the local-knowledge hint. Nothing is written and no slug is made. Proposals and contracts list the problem, the gates add scan details only for files without local-copy details, and there is no override. `--block` redacts instead of refusing. The review's token note is refused.
- AC-3: `redactPrivate` turns flagged matches into `<redacted KIND>` and home prefixes into `~`. The record applies it, after the local redaction, to the summaries, details and output tails of failures and evidence, and to block questions. Runner output, commands, exit codes and hashes are untouched.
- AC-4: `docs/design.md`, `docs/reference.md`, `README.md` and `SECURITY.md` describe the kinds, both modes and their exemptions, the guarded paths, the redaction and what is not caught. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/domain/privacy.ts`, plus `privacy-patterns.ts` and `privacy-redact.ts` beside it if the tables need their own files;
- `src/domain/record.ts` (the default redaction);
- `src/services/privacy-guard.ts`, and the call sites renamed from the previous task: `knowledge.ts`, `documents.ts`, `workflow.ts`, `gates.ts`, `sleep-proposal.ts`, `sleep-apply.ts`, `memory-import/proposal.ts`;
- `src/services/claude-memory/scan.ts` and `commands/memory/import-render.ts`, only if the new flag needs a description;
- the three new tests;
- `docs/design.md`, `docs/reference.md`, `README.md`, and `SECURITY.md` (one sentence that committed memory is scanned and records are redacted).

**Leaves alone:**
- the runner;
- evidence integrity;
- the journal and other untracked state: the journal holds shell commands, and a later task of this area makes such files private instead;
- `ari note --local`;
- the run-queue code. Its composed question is redacted inside `blockTask`.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **False positives refuse legitimate text.** Examples are a private-range IP in an infrastructure note, a real e-mail address in a design about commit authorship, or a `password` key with a long literal in a schema note. The hint sends the fact to local knowledge, and the message names the line. There is no override by design, so a person who needs such text committed must reword it, for example with a reserved example domain or a documentation address. That is the owner's chosen trade-off. The commit-mode exemptions and the precise keyword rule are there so that ordinary design prose about ari itself passes, which the false-positive corpus pins.
- **The every-stage check now scans changed `.ari` files**, so a test fixture of another suite that edits a design or knowledge entry with flagged text during a task would start failing. The package-suite check catches that before the task can finish; the whole package suite passes on develop in about four minutes with `--parallel`.
- **Precision stays heuristic.**
  - A secret with no keyword and no known prefix passes: a bare random string, or a password spelt out in prose without "is".
  - A private two-label host such as `<name>.internal` passes in commit mode, because it cannot be told from a code member.
  - A paraphrase passes.

  The docs list these gaps. Push protection and secret scanning on the remote remain the backstop.
- **Redacting evidence changes what `ari verify --replay` and review prompts show for new tails.** Only new records are redacted; existing records keep their text.
- **Conflict risk.** `domain/record.ts` is also touched by the enforcement work, which signs decisions. The change is confined to the redaction that the record functions already take.
