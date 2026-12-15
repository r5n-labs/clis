# Refuse copies of local knowledge on every committed write

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
Local knowledge is ari's answer to "where does a private fact go": `ari note --local` keeps it under the git common directory, and the README and `docs/design.md` promise that ari refuses to copy it into a committed file. The promise does not hold:

- **Only exact copies are caught.** `localTwin` (`services/local-knowledge.ts`) refuses a text only when, lower-cased with collapsed spaces, it equals an active local entry. A prefix (`Remember: <text>`), a dropped or added full stop, or any other change passes. The design gate (`gates.ts` `localProblems`) does a substring check on the whole entry text, so backticks around a host name or a missing full stop pass.
- **Archived local entries are not protected.** After `ari memory <id> --archive`, `ari note --global "<same text>"` exits 0 and writes the private host name into `.ari/knowledge/`.
- **Block questions, answers and other record text are not checked.** `ari task <id> --block` (the path the hooks steer a stuck agent to) writes any text into the committed record; `ari approve <id> --answer` writes the answer into the record and creates a committed decision entry from it; contract-change reasons, task titles, labels and scope globs are not checked either.
- **Committed `.ari` files are checked once at most.** The design gate runs only in the design stage. The implement and review stages have no artifact gate, and the scope gate drops every `.ari/` path, yet every contract lets the implementer edit its design. A design edited later, another task's design, a hand-edited knowledge entry or a contract body written before `--start` is committed without any check.
- **Local ids and local text reach task records.** Nothing checks notes, questions or answers for `local:<hex>`, although `docs/design.md` says "No local id reaches a task record". Ari's own failure text hides ids in gate details and summaries, but not in check output tails, and evidence is not filtered at all. A failing check that prints a local entry's host name commits it into `lastFailure`.
- **The sleep apply reads the local tier too early.** `applyProposal` reads local entries before it takes any lock (`sleep-apply.ts:52`), so a local entry written meanwhile is not checked.

The review reproduced each bypass (`privacy.test.ts`, `localid.test.ts` and `design.test.ts` in the memory review's reproductions): every variant exits 0 or passes the gate, and the record or `.ari/knowledge/` then holds the private text or id.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What exists.**
- `services/local-knowledge.ts`: the local tier (`<git-common-dir>/ari/local/knowledge/<12 hex>.md`, files 0600, directories 0700), `withLocalLock`, `withImportLock`, `localIdFor` (`local:` + the first 12 hex digits of SHA-256 of the trimmed text), `localTwin` and `requireNoLocalTwin`. No command removes a local entry; `--archive` only changes its status.
- Callers of the exact-twin check: `documents.ts` `noteDocument` (task notes), `knowledge.ts` `addGlobalNote`, `sleep-proposal.ts` `localTwinProblems` (merges and promotions), `memory-import/proposal.ts` `proposalProblems` (any active entry with the same normalised text), and `gates.ts` `localProblems` (cited ids, and whole-text substring with `LOCAL_ECHO_MIN_CHARS = 24`, active entries only).
- `domain/quote.ts`: `LOCAL_ID_TEXT = /local:[0-9a-f]{12}(?:-\d+)?/g` (lower case only), `withoutLocalIds` and `HIDDEN_LOCAL_ID = "<local id>"`. `domain/record.ts` `withoutLocalIdsIn` applies it to the gate summaries and details of `lastFailure` only.
- Write paths into committed files:
  - `workflow.ts` `addNote`, `blockTask`, `resolveTask` (record answer plus `createEntry` of a decision), `amendTask` (reason into history), `createTask` (title, labels and scope into the contract, the title's slug into the id), `readyTask` and `startTask` (validate the contract through `requireNoProblems`);
  - `completeStage`, which records failures, evidence and a reviewer's escalation question (`block()` at `workflow.ts:276`);
  - `knowledge.ts` `createEntry`; `sleep-apply.ts`; `memory-import/apply.ts`;
  - `run-queue/drive.ts:330`, which calls `blockTask` with a question that ari composes from a failure cause, and ignores the result.
- `gates.ts` `evaluateStage` runs a stage's gates in order. `evidence-integrity.ts` requires the gates recorded in evidence to equal the pack's, so a check must ride on an existing gate rather than add a gate result. Every built-in stage has at least one gate; most have a scope gate, the feature and spike design stages have an artifact gate, and one approval stage has neither.
- `repo.ts` `changedFilesSince(root, base)` lists tracked changes, staged changes and untracked files since the base.
- Locks: `withLock` is a synchronous file lock with a 10-second deadline and a live-pid check. Today `resolveTask` nests record → knowledge ids; import apply nests import → knowledge ids → local; import undo nests import → sleep → knowledge ids → local; sleep apply nests sleep → knowledge ids.

**Pinned behaviour.**
- `tests/cli/local-knowledge.test.ts` pins these messages:
  - `The entry repeats the local entry <id>; local entries stay in this clone`
  - `The note repeats the local entry <id>`
  - `merges[0].entry repeats the local entry <id>; local entries stay in this clone`
  - design gate: `<path> cites the local entry <id>; local entries stay in this clone, so cite committed entries only`
  - design gate: `<path> repeats the text of the local entry <id>; local entries stay in this clone`
- The same test pins exactly one artifact detail per case, finds the artifact gate by name, pins that `ari done` prints the local id while the record holds `the local entry <local id>`, and that a design containing a 17-character local entry ("Short phrase here.") passes the gate. The refusal hint is not pinned.
- `tests/cli/import-apply.test.ts` pins the count of problems in a mixed proposal (exactly 3).

**Knowledge consulted.** `ari memory --search "privacy local knowledge"`, `"lock record"`, `"test fixture"` and `"file size"`, committed tier:
- the-design-gate-checks-structure-only: the design gate checks structure, not meaning. This change adds a privacy check to it, but must not let anyone believe a design is verified by the gate alone.
- no-source-or-test-file-may: no file over 1000 lines. `workflow.ts` has 723 lines and `gates.ts` 335, so the new logic goes into new modules, not into those files.
- ari-covers-the-run-loop-task: no daemon, no database. The guard reads files on each write; nothing is indexed.
- r5n-cli-core-testing-is-test: `@r5n/cli-core/testing` is test-only, so the new tests use the existing helpers.

No committed entry covers the local tier's guard itself.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Patch each caller.** Add `.trim()` and punctuation stripping to `localTwin`, include archived entries, and call it from the missing paths.
   - **Cost:** still only exact copies. A prefix or one changed word passes. Each caller keeps its own variant, which is how the design gate and the notes drifted apart. Later edits of committed `.ari` files stay unchecked.
2. **One shared echo check with three rules (containment, word runs, distinctive tokens) and ids, used by every committed write path and by the gates of every stage over changed `.ari` files; text a person must still receive (block questions, ari's own record text) is redacted instead of refused.**
   - **Cost:** two new modules, one call per write path and one check in `evaluateStage`.
   - **Risk:** false positives when a local entry holds generic words. Thresholds, the token rules and an exemption for runs that are already committed keep this bounded.
3. **Fuzzy similarity (Levenshtein or BM25) between the candidate and each local entry.**
   - **Cost:** a threshold that is hard to explain, quadratic cost on long designs, and both false positives and misses on short texts.
   - **Weakness:** it cannot say why it refused, and a host name copied into a long sentence scores low.
4. **Encrypt or salt local entries so copies are harmless.**
   - Does not apply: the text an agent copies is the plain text it read.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2. It is explainable (each refusal names the rule and the entry), deterministic, linear in the text size, and it closes every reproduced bypass. One module means one behaviour on every path. Refusing a block question would close the only path from an unattended agent to a person, so that path, like ari's own text, redacts.

### `domain/local-echo.ts` (new, pure)

```ts
export type EchoKind = "text" | "words" | "token";
export type EchoToken = "email" | "ip-address" | "host" | "url" | "key";
export type LocalEcho = { entry: string; kind: EchoKind; token: EchoToken | null; spans: Span[] };
export type Span = { start: number; end: number };
export const LOCAL_ECHO_MIN_CHARS = 24;
export const LOCAL_RUN_MIN_WORDS = 8;
export const LOCAL_RUN_MIN_CHARS = 40;
export const HIDDEN_LOCAL_TEXT = "<local text>";
export function folded(text: string): string;
export function echoWords(text: string): { word: string; start: number; end: number }[];
export function distinctiveTokens(text: string): { kind: EchoToken; value: string }[];
export function citedLocalIds(text: string, entries: readonly Pick<KnowledgeEntry, "id">[]): string[];
export function localEchoes(text: string, entries: readonly LocalSource[], committed: readonly string[]): LocalEcho[];
export function redactLocal(text: string, entries: readonly LocalSource[], committed: readonly string[]): string;
```

`LocalSource` is `Pick<KnowledgeEntry, "id" | "text">`. `committed` holds the texts that the exemption looks at (see below).

**`folded`.** NFKC, then every `\p{Default_Ignorable_Code_Point}` removed (zero-width spaces, soft hyphens, word joiners). Every other step works on the folded text, so offsets in spans are offsets in it.

**`echoWords`.** Every match of `/[\p{L}\p{N}]+/gu` on the folded text, with its offsets, and the word lower-cased on its own. So backticks, quotes, Markdown marks, full stops, dots inside host names and line breaks are all word boundaries, and lower-casing never shifts an offset.

**`localEchoes`.** For each entry, sorted by id, report the strongest echo in the order `text`, `words`, `token`, or nothing. "Contains" always means "at word boundaries": sequences of whole words compare equal.
- **`text`**: the entry's words, joined with single spaces and at least `LOCAL_ECHO_MIN_CHARS` characters long, appear as consecutive words of the candidate.
- **`words`**: some window of `LOCAL_RUN_MIN_WORDS` consecutive entry words, whose joined length is at least `LOCAL_RUN_MIN_CHARS`, appears in the candidate. Build a map from the candidate's 8-word windows (joined) to their positions and probe it with the entry's windows, so the cost stays linear.
- **`token`**: some distinctive token of the entry appears in the candidate. The search is case-insensitive on the folded candidate. A token matches only at token boundaries:
  - not preceded by `[a-z0-9_%+-]` (a preceding full stop is a boundary, so `api.<host>` and `_svc._tcp.<host>` still hold `<host>`);
  - not followed by `[a-z0-9_-]`, nor by `.` and a letter or digit.

  So a full stop or backtick after a host name does not hide it.
- **Exemption.** A `text` or `words` echo is dropped when its matched run (the joined words) also appears, at word boundaries, in one of the `committed` texts. The service passes the active and archived committed knowledge entries other than the file being checked, and the root `AGENTS.md` and `CLAUDE.md` when they exist. A local entry that restates a committed convention therefore does not make that convention unquotable. A `token` echo and a cited id are never exempt.

Each echo carries the spans of the candidate it matched (every occurrence), which `redactLocal` uses.

**`distinctiveTokens`.** Read on the folded, lower-cased text. The patterns come from `domain/privacy.ts` where they exist, so the scan and the guard agree. A token is:
- an e-mail address;
- an IPv4 address, except `127.0.0.0/8` and `0.0.0.0`, or an IPv6 address shaped as in `privacy.ts`, except `::1` and `::`;
- a URL (`scheme://…`, trailing `.,;:)` stripped), or a host followed by `/` and at least one path segment;
- a host name of labels `[a-z0-9-]+` joined by dots, whose last label is alphabetic and is not a file extension (`ts tsx js jsx mjs cjs mts cts json jsonc md mdx yml yaml toml lock txt sh py rs go rb css scss html svg png jpg gif`), and which is not under `example.com`, `example.net` or `example.org`, nor the TLDs `example`, `test`, `invalid` or `localhost`. It counts when:
  - its suffix is one of `privacy.ts` `INTERNAL_SUFFIXES` (`internal`, `local`, `lan`, `localdomain`, `home.arpa`, `corp`, `intranet`, `ts.net`), with any number of labels;
  - or it has at least three labels and either one label holds a digit or a hyphen, or its last label is in `PUBLIC_SUFFIXES`: `com net org edu gov io dev app cloud ai co me info biz xyz tech site online uk de fr nl eu us ca au pl ch se jp`.

  So a member chain such as `task.record.status` or `os.path.join` in a local note is not a token, while a three-label host under a public suffix, or one with a numbered label, is;
- a run of at least 16 hex digits with a digit and a letter;
- a base64-like run `[A-Za-z0-9+/_-]{20,}={0,2}`, taken from the folded text before lower-casing, holding an upper-case letter, a lower-case letter and a digit. It is compared case-insensitively.

Consequences:
- A two-label public host such as a package registry's domain is not distinctive.
- `local-knowledge.test.ts` and `tsconfig.base.json` are file names, not hosts.
- An entry of 23 characters can still be caught by its tokens, but never by `text`.

**`citedLocalIds`.** Every match of `/local:[0-9a-f]{12}(?:-\d+)?/gi` on the folded text, lower-cased, in text order, without duplicates; then every bare 12-hex digest of an existing local entry (the id without `local:`) found at hex boundaries (not preceded or followed by a hex digit), case-insensitively. A 12-hex run that is no local entry's digest (a short commit id) is not cited.

**`redactLocal`.** Folds the text; if it cites no id and echoes nothing, returns the text unchanged. Otherwise it replaces every cited id and digest with `<local id>` and every echo span with `<local text>`, merging overlapping spans, and returns the folded text with those replacements.

`domain/quote.ts` keeps `withoutLocalIds`, now case-insensitive (`/local:[0-9a-f]{12}(?:-\d+)?/gi`), for callers that have no local entries at hand.

### `services/privacy-guard.ts` (new)

```ts
export type Committable = { text: string; where: string };
export type LocalCopy = { where: string; message: string };
export type LocalTier = { entries: KnowledgeEntry[]; committed: string[] };
export function readLocalTier(root: string, exceptFile?: string): Promise<LocalTier>;
export function localCopies(texts: readonly Committable[], tier: LocalTier, style?: "write" | "file"): LocalCopy[];
export async function requireNoLocalCopy(root: string, texts: readonly Committable[]): Promise<void>;
export function withNoLocalCopy<T>(root: string, local: string, texts: readonly Committable[], write: () => T): T;
export async function localRedaction(root: string): Promise<(text: string) => string>;
export async function changedAriFileProblems(root: string, base: string, except: readonly string[]): Promise<string[]>;
```

**`readLocalTier`** reads every local entry, active and archived, under `withLocalLock`, and the exemption texts: the committed knowledge entries (active and archived) except `exceptFile`, and the root `AGENTS.md` and `CLAUDE.md` if present.

**`localCopies`** is pure. It turns echoes into messages, cited ids first (in text order), then entries by id. With `style: "write"` (the default):

| Echo | Message |
|---|---|
| a cited id or digest of an existing entry, active or archived | `<where> cites the local entry <id>; local entries stay in this clone, so cite committed entries only` |
| a cited id that names no file | `<where> cites the local id <id>; local ids stay in this clone` |
| `text` | `<where> repeats the local entry <id>; local entries stay in this clone` (the current wording) |
| `words` | `<where> repeats words of the local entry <id>; local entries stay in this clone` |
| `token` | `<where> repeats <description> from the local entry <id>; local entries stay in this clone` |

The `<description>` of a token is one of: "an e-mail address", "an IP address", "a host name", "a URL", "a long key-like string".

With `style: "file"` (gates), `text` reads `<path> repeats the text of the local entry <id>; local entries stay in this clone`, the current gate wording. One entry yields at most one message.

**`requireNoLocalCopy`** reads the tier, releases the lock and throws the first problem:
- `new Exit(message, LOCAL_COPY_HINT, 1, { tag: "LocalCopyRefused" })`;
- `LOCAL_COPY_HINT` is "Read the local entry with 'ari memory <id>' and leave out what it holds, or keep the text in local knowledge with 'ari note --local'". The local entry is already in the agent's context pack, so the hint discloses nothing new. The hint never tells an agent how to delete a local entry; the docs tell people.

It serves record writes (task note, answer, reason, title, labels, scope). A concurrent local write of the same text between the check and the record write is the same actor's doing and copies nothing.

**`withNoLocalCopy`** checks and then runs `write` while still holding the local lock. It serves writes that create a committed knowledge file, so no local entry can appear between the check and the write.

**`localRedaction`** reads the tier under the lock and returns `(text) => redactLocal(text, entries, committed)`.

**`changedAriFileProblems`** lists `changedFilesSince(root, base)`, keeps `.ari/designs/*.md`, `.ari/knowledge/*.md` and `.ari/tasks/*.md` that exist and are not in `except`, and returns `localCopies` problems for each file's text in the `file` style, with the file's own knowledge entry excluded from the exemption.

### Write paths

| Path | Where | `where` |
|---|---|---|
| `ari note` (task note) | `documents.ts` `noteDocument` replaces `requireNoLocalTwin` | `The note` |
| `ari note --global` | `knowledge.ts` `addGlobalNote`: `withKnowledgeIdsLock` → `withNoLocalCopy` → write | `The entry`, and `The scope` for each glob |
| `ari approve <id> --answer` | `workflow.ts` `resolveTask`, before `updateRecord` | `The answer` |
| `ari approve <id> --contract --reason` | `workflow.ts` `amendTask`, first line | `The reason` |
| `ari approve <id> --contract` (the contract text) | `workflow.ts` `amendTask`, through `requireNoProblems` | `the contract` |
| `ari task --new` | `workflow.ts` `createTask`, before the id is chosen | `The title`, `The label`, `The scope` |
| `ari task <id> --ready` and `--start` | `workflow.ts` `readyTask` and `startTask`, added to the list passed to `requireNoProblems` | `the contract` |
| `ari memory --sleep --apply` and `--dry-run` | `sleep-proposal.ts` `localCopyProblems` replaces `localTwinProblems`, over each merge and promotion entry's text and scope | `merges[i].entry`, `promotions[i].entry` |
| `ari memory --import --apply` and `--dry-run` | `memory-import/proposal.ts` `proposalProblems`, committed entries only | `entries[i]` |
| design gate | `gates.ts` `localProblems` calls `localCopies(..., "file")` with active and archived entries | the artifact path |
| every stage | `gates.ts` `evaluateStage` calls `changedAriFileProblems` | each changed file's path |

Notes on the paths:
- **`ari note --global` and the decision entry of an answer.** `knowledge.ts` `createEntry` gains a `guard: { local: string; texts: Committable[] }` option and, inside `withKnowledgeIdsLock`, writes through `withNoLocalCopy`. `addGlobalNote` passes the entry's text and scope. `resolveTask` passes the answer for the decision entry it creates inside `updateRecord`, after its own `requireNoLocalCopy` before the record is touched, so a refused answer leaves the task blocked and no entry is written.
- **Contract text.** `readyTask`, `startTask` and `amendTask` add `localCopies` problems of the whole contract file (front matter and body) to the list they already pass to `requireNoProblems`, so the refusal keeps that function's message and hint and names the problem (`the contract repeats words of the local entry <id>; …`). `startDraftDocument` keeps the task ready, as it does for every contract problem.
- **Sleep apply.** `applyProposal` takes sleep → knowledge ids → local, and runs the whole check (schema, local copies, rehearsal) inside those locks. The early `listLocalKnowledge` at the top goes. `previewProposal` reads local entries under `withLocalLock`.
- **Import apply.** The proposal adds problems for committed entries:
  - copies of an existing local entry (all of them, active and archived);
  - copies of an entry that the same proposal keeps local: the proposal's local entries are passed as pseudo-entries, with the message `entries[i] repeats entries[j], which this proposal keeps local; local entries stay in this clone`.

  The exact-duplicate check against active entries stays as it is: the `repeats the active entry` message for a local twin of a local import is pinned. `check` already runs under import → knowledge ids → local.
- **Design gate.** The design template keeps its sentence.
- **Lock order.** Every nested lock follows import → sleep → record → knowledge ids → local. `resolveTask` checks first, then nests record → knowledge ids. That order goes into the Memory section of `docs/design.md`.

### Every stage: changed `.ari` files

`evaluateStage` computes, once per evaluation, `changedAriFileProblems(root, base, except)`, where `except` holds the artifact paths of the stage's structured artifact gates, which already check their own file. When it finds problems, they are appended to the details of one gate of the stage, whose result then fails and whose summary gains `; <n> changed .ari file(s) hold local text`:
1. the stage's scope gate, when it has one;
2. otherwise its artifact gate;
3. otherwise its first gate.

The gate list itself never changes, so `evidence-integrity.ts` still sees the pack's gates, and evidence is only recorded when every gate passes. The pinned design-gate case is unaffected: its only changed `.ari` markdown is the artifact's own file.

### Ari's own record text, and block questions

**Record text.** `domain/record.ts` replaces `withoutLocalIdsIn` with `committedText(attempt, redact)`, where `redact` defaults to `withoutLocalIds`. `recordFailure`, `recordWaiting`, `recordStageSuccess` and `block` take the `redact` function as an optional last argument and apply it to every gate's `summary`, every `details` line and every `checks[].outputTail`, and to `block()`'s question and history detail. `command`, `exitCode`, `outputSha256`, `timedOut` and `durationMs` are never touched, so evidence integrity, replay and `ari verify` see the same facts. The runner keeps the raw tail, so the report of the same `ari done` still shows it to the agent that caused it.

`completeStage` builds `localRedaction(root)` before it settles the record and passes it to every record function it calls, including the reviewer's escalation question.

**Block questions.** `blockTask` reads the tier under the local lock, computes the echoes of the question, records `redactLocal(question, …)` and returns `BlockedTask = Task & { withheld: string[] }`, where `withheld` describes each echo without its text (`words of the local entry <id>`, `a host name from the local entry <id>`, `the local id <id>`). The question is never refused, because `--block` is how a stuck agent, attended or not, reaches a person, and a refusal in an unattended turn would leave nobody told. `blockDocument` adds `withheld` to its JSON only when it is not empty, and the text renderer prints `warning: the question held private text, so ari recorded it with <local text> in its place (<descriptions>)` on stderr. The run queue's composed question goes through the same `blockTask`, and `drive.ts` ignores the result, so no run-queue code changes.

### Not changed

`ari note --local` (the local tier is the place for private text), the journal (context events already keep committed ids only), `knowledgeUsed`, and the local id format.

**Local ids stay unsalted.** A salt would have to be created at the first local write. `ari memory --import --apply --dry-run` must print the ids that the apply creates, and must write nothing (`import-apply.test.ts` pins both), so a dry run before the first local write could not show stable ids. With this guard, a local id never reaches a committed file through ari, and everywhere it is shown the text is shown too. The docs say instead that the id is a hash of the text and as private as the text.

### Tests

**`tests/domain/local-echo.test.ts`** (new). Each rule, positive and negative:
- a containment with a prefix, with backticks and without a full stop;
- a word run of 8 words and 40 or more characters, and its misses: 7 words, and 8 words under 40 characters;
- a 23-character entry never matching by `text`;
- each token kind, with:
  - an internal-suffix host of two labels;
  - a three-label host under a listed public suffix, and one with a numbered label;
  - a subdomain of a local host (preceded by a full stop) and a service-record form;
  - a host with a path;
  - an IPv4 address and loopback (no match);
  - a 16-hex run;
  - a base64 run;
  - an e-mail address;
- a zero-width space and a soft hyphen inside a copied host name, still found;
- non-tokens: a `.test.ts` file name, a two-label public host, a host under `example.com`, member chains such as `task.record.status` and `os.path.join`;
- `citedLocalIds` with upper-case hex, and the bare digest of an existing entry, and a 12-hex commit id that is no entry's digest (not cited);
- the exemption: an 8-word run also present in a committed entry or in `AGENTS.md` is not reported, while a token of the same entry is;
- `redactLocal` on a text with an id, a digest, a word run and a host, keeping everything else.

**`tests/cli/privacy-local-copies.test.ts`** (new). The review's reproductions, asserting refusal (exit 1, `_tag` `LocalCopyRefused`, the record and `.ari/knowledge/` unchanged, `git status` clean apart from the fixture):
- `note --global` with a prefixed copy, with an extra or missing full stop, and with the text of an archived local entry;
- a task note embedding the text;
- `note` and `note --global` citing a local id, in upper case, and its bare digest;
- `approve --answer` with an embedded copy: no decision entry and the task stays blocked;
- `approve --contract --reason`;
- `task --new` with a title, a label and a scope glob that hold a local host name: no contract file;
- `note --global --scope` with a glob naming it;
- the hint names `ari memory <id>`;
- `task --block` with the exact text and with a cited id: exit 0, the record's question holds `<local text>` or `<local id>` and no local text, JSON `withheld` names the entry, and text mode prints the warning;
- the lock order: the test holds the local lock (a lock file with the test process's pid). `ari note --global` and `ari memory --sleep --apply` then fail after the 10-second deadline with "Another ari process is still changing the local knowledge", and leave nothing written.

**`tests/cli/privacy-local-stages.test.ts`** (new):
- a sleep proposal whose merge entry shares an 8-word run: the problem is listed and nothing is written, also with `--dry-run`;
- an import proposal whose committed entry repeats a local entry of the same proposal;
- the design gate for the four design variants of the reproduction, each failing with one detail, plus a 17-character local entry inside a design that still passes;
- a task in the implement stage whose own design, another task's design and a hand-written knowledge entry are edited to hold a local host: the scope gate fails with one detail per file, and `ari done` records no evidence;
- a stage without a scope gate (the feature pack's design stage carries it on its artifact gate) reports another changed design there;
- a contract whose body holds a local host: `--ready`, `--start` and `approve --contract` list the problem and refuse;
- a run of a committed convention that a local entry repeats is accepted in a design.

**`tests/domain/record-local-ids.test.ts`** (new):
- `recordFailure`, `recordWaiting` and `recordStageSuccess` with a local id in a summary, a detail and an output tail, all hidden, and a local entry's host name in an output tail replaced with `<local text>` when the redaction is passed;
- `block()` with an ari-composed question holding an id;
- commands, exit codes and hashes unchanged.

**Keep the tests valid for the next task.** The next task (refuse-secrets-and-personal-data-in-committed-memory) locks these files and adds a secret scan to the same guard. So:
- every case that these tests expect to be accepted uses text without an e-mail address, an IP address, an internal host name, a home path or a token shape;
- the refused cases may use them, because the local-copy check runs first and keeps its `LocalCopyRefused` tag;
- every sleep and import proposal case asserts its problems with `toContain`, never an exact list or count, because the next task may add a scan problem to a proposal whose text it flags.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `domain/local-echo.ts` folds text (NFKC, default-ignorables removed) and reports, per local entry (active or archived), the strongest echo:
  - `text`: containment at word boundaries, at least 24 characters;
  - `words`: an 8-word run of at least 40 characters;
  - `token`: a distinctive token (e-mail, non-loopback IP, URL or host with a path, internal host, three-label host under a listed public suffix or with a numbered or hyphenated label, long hex, mixed base64), where a preceding full stop is a boundary.

  It finds local ids in any case and bare digests of existing entries. Runs already in committed knowledge or the root instruction files are exempt; tokens and ids never are. `redactLocal` replaces what it finds. The look-alikes below the thresholds, member chains, file names and example hosts produce nothing.
- AC-2: `ari note`, `note --global` (text and scope), `approve --answer`, `approve --contract --reason` and `task --new` (title, labels, scope) refuse an echo or cited id with exit 1 and `LocalCopyRefused`, and write nothing. The message names the id and the kind, never the text, and keeps the current exact-copy wording; the hint names `ari memory <id>`. Every refusal reproduction of the review is refused.
- AC-3: Sleep proposals and committed import entries (including copies of entries the same proposal keeps local) list local-copy problems and refuse whole, also with `--dry-run`. The design gate reports one detail per cited id and per echoing entry with the current wording. Every stage also checks the `.ari` designs, knowledge entries and contracts changed since the base, on its scope, artifact or first gate. `--ready`, `--start` and `approve --contract` refuse a contract that echoes the local tier.
- AC-4: `--block` never refuses: it records the question with local text and ids redacted, exits 0 and reports what it withheld. Ari's composed questions and the summaries, details and output tails of `lastFailure` and of evidence pass through the same redaction, built from the local tier. The guard reads the local tier under its lock, and knowledge writes hold it until the file is written, in the order import, sleep, record, knowledge ids, local. Sleep apply no longer reads local entries before its locks.
- AC-5: `docs/design.md`, `docs/reference.md` and `README.md` describe every refused path, the `--block` redaction, the three rules and their thresholds, the exemption, archived entries, ids and local text kept out of every record field, that a local id is an unsalted hash as private as its text, and how a person makes an entry no longer private. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `src/domain/local-echo.ts` (new);
- `src/domain/quote.ts` (shared, case-insensitive id pattern);
- `src/domain/record.ts` (`committedText`, the `redact` argument, `block`);
- `src/services/privacy-guard.ts` (new);
- `src/services/local-knowledge.ts` (removes `localTwin` and `requireNoLocalTwin`);
- `src/services/knowledge.ts`, `documents.ts`, `workflow.ts`, `gates.ts` (one call each, plus `evaluateStage`'s check and `blockTask`'s redaction; `LOCAL_ECHO_MIN_CHARS` moves to the domain);
- `src/services/sleep-proposal.ts`, `sleep-apply.ts`, `memory-import/proposal.ts`, `memory-import/apply.ts`;
- `src/commands/` renderers for `--block`'s warning;
- the four new test files;
- the three docs.

**Leaves alone:**
- the scan of secrets and personal data (the next task, refuse-secrets-and-personal-data-in-committed-memory, plugs it into this guard and the same redaction);
- the local tier's storage and id format;
- `ari note --local`;
- the run-queue code (its composed question is redacted inside `blockTask`);
- the hooks.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **False positives.** A local entry holding generic sentences makes every 8-word run of them private, unless the run is already in committed knowledge or the root instruction files. A local entry that names a public host under a listed suffix makes that host private. This is deliberate, because the person filed the text as private. The refusal names the entry and the hint says how to read it. Archiving does not lift the guard; the docs tell a person that deleting the entry's file under `<git-common-dir>/ari/local/knowledge/` is how an entry stops being private. No command does this, so an agent is never pointed at it.
- **The every-stage check can fail a task for a file it did not write**, for example when a person adds a local entry that an earlier committed design already repeats and that design changes again in this task. The detail names the file and the entry, so the fix is to reword it.
- **A redacted block question may be harder to answer.** The person sees `<local text>` where the agent quoted a private fact. Most people answer from the clone that holds the local entry, and the warning tells the agent to rephrase if it can.
- **What the guard cannot see.**
  - It covers ari's own write paths and the changed `.ari` files. It does not police source files or commit messages.
  - A determined paraphrase (synonyms, a host spelled with " dot ") passes.

  The docs say this plainly. The guard is a safety net for careless copies, not a boundary against a hostile agent; enforcement against hostile agents is the gates' and CI's job.
- **Cost.** It reads up to `knowledge.maxBytes` of local text per write, plus the committed knowledge and two instruction files only when a `text` or `words` echo needs the exemption. The window map keeps the check linear even for a large design. The every-stage check reads only the `.ari` markdown files changed since the base.
- **Conflict risk.** `workflow.ts` `resolveTask` and `amendTask`, and `domain/record.ts`, are also changed by the enforcement work (signed decisions). The guard is one call at the top of each and one optional argument on the record functions, so a merge stays mechanical.
