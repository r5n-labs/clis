# Refuse copies of local knowledge on every committed write

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
The docs promise that ari will not copy a local entry (`ari note --local`) into a committed file. Today only an exact copy of an active entry is refused, and the design gate only finds a whole entry as a substring, so a prefix, a changed full stop, backticks around a host or an archived entry pass. Questions, answers, contract reasons, titles, labels, scope globs, later design edits, other designs, hand-written knowledge entries and contract bodies are not checked at all. Local ids and text reach records through notes, questions, check output and evidence, and sleep apply reads the tier before it locks. The review's reproductions (`privacy.test.ts`, `localid.test.ts`, `design.test.ts`) show each bypass.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
- `services/local-knowledge.ts` owns the tier, its lock and the id (`local:` + 12 hex of SHA-256 of the trimmed text). Its twin helpers serve notes, global notes and both proposal kinds; `gates.ts` has its own variant for the design gate.
- `domain/quote.ts` `withoutLocalIds` (lower case only) filters `lastFailure` text in `domain/record.ts`; `domain/privacy.ts` holds the import scan's patterns.
- Evidence integrity needs the recorded gates to equal the pack's, so a new check must ride on an existing gate. The sdlc design stage has no scope gate; spec-driven's specify stage has neither a scope nor an artifact gate.
- Locks are synchronous and not re-entrant, with a 10-second deadline. Locked tests pin today's refusal and gate messages, one gate detail per case, and the import proposal messages and problem count.

Knowledge consulted:
- the-design-gate-checks-structure-only: the privacy check must not suggest the gate judges meaning.
- no-source-or-test-file-may: files stay under 1000 lines, so the logic goes into new modules.
- ari-covers-the-run-loop-task: no daemon or database; the guard reads files per write.
- r5n-cli-core-testing-is-test: tests use the existing helpers.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Patch each caller.** Still exact copies only, callers drift apart, and later `.ari` edits stay unchecked.
2. **One shared echo check on every committed write path and over changed `.ari` files in every stage, with block questions and ari's own record text redacted.** Two new modules and one call per path; false positives are bounded by thresholds, token rules and an exemption.
3. **Fuzzy similarity.** Hard to explain and misses a host inside a long sentence.
4. **Salt or encrypt local entries.** Does not apply: the agent copies the plain text.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2: deterministic, linear, explainable, and it closes every reproduced bypass. Refusing a block question would cut the only path from an unattended agent to a person, so that path redacts instead.

**`domain/local-echo.ts`** (pure) implements AC-1: folding, the `text`, `words` and `token` rules with their thresholds, token boundaries (a full stop before a token is a boundary, so a subdomain or `ops@<host>` still holds it), ids in any case and bare digests of existing entries, the exemption of `text` and `words` runs found in committed texts (never tokens or ids), and `redactLocal`. An echo's spans are every span any rule matched for the entry. A URL with a path, port or user, and a host followed by a path, are tokens on any host, two-label public ones included; only loopback and reserved example hosts are left out, as AC-1's look-alikes ask. A URL with a path or port also yields its address without scheme, user, query, fragment, trailing slash or leading `www.`, so a copy that drops or changes the scheme still matches and its redaction covers the path. A key-like run is read without `=` padding, `=` does not join it to a name before it, and each part between `/`, `_`, `-` and `+` that meets the key rule on its own is a token too; key-like tokens need only no letter or digit beside them. A dotted chain whose first part is a common code receiver (`this`, `ctx`, `config`, `window` and the like) is a member chain, not a host, unless `//` or `@` precedes it or it ends in an internal suffix other than `.local` (`config.corp.internal` is a host, `env.local` is code), and a dotted name on an unlisted suffix followed by a path with no letter (`items.length/2`) is no URL. The index settles the exemption once when it is built: it maps each 8-word run to its entries, and each run and whole entry that committed text holds to the committed files holding it, so a check costs about the candidate's length, never scans the committed text, and can leave out the checked file's own committed copy. A bare scheme and host counts as its host name, so a link to a public site's front page does not make every link to that site private; the docs and tests state this reading. `wholeCopies` keeps today's exact-copy refusal at any length, so AC-1's "whole entry of 23 characters" look-alike is read as such an entry inside a longer text; the tests and docs say so. `privacy.ts` only exports its shared patterns.

**`services/privacy-guard.ts`** reads every local entry, active and archived, under the local lock. A read (`requireNoLocalCopy`, `localRedaction`, the gates, previews) finds nothing to read or lock when no tier exists and creates nothing; a knowledge write (`withNoLocalCopy`) always takes the lock, as `ari note --local` does, and holds it until the entry is written. A local file that cannot be parsed still counts through its body under its id, with one warning on stderr, so `--block` and `ari done` never fail on it; the import keeps strict parsing. Exemption texts are the knowledge entries and the root `AGENTS.md` and `CLAUDE.md` as committed at the task's base, for a write as for a gate (a write takes the active task's base, or HEAD when no task is active), never counting the checked file's own committed version, so neither an untracked file, a changed file, a file committed during the task nor an entry's own older text exempts anything. It turns echoes into messages, one per id and echoing entry, each listed once: `<where> cites the local entry <id>; local entries stay in this clone, so cite committed entries only`, `<where> repeats the local entry <id>; local entries stay in this clone` (the gate says `repeats the text of`), `repeats words of`, and `repeats a host name from` (or an e-mail address, an IP address, a URL, a long key-like string). A refusal is `Exit` with tag `LocalCopyRefused` and the hint "Read the local entry with 'ari memory <id>' and leave out what it holds, or keep the text in local knowledge with 'ari note --local'". An id that no entry has gives `<where> cites the local id <id>; local ids stay in this clone` and the hint "Leave the local id out, or keep the text in local knowledge with 'ari note --local'", since `ari memory` cannot show it.

**Write paths.** `ari note` and `note --global` (text and scope) are checked; the global note checks and writes inside knowledge ids → local. `approve --answer` refuses before the record changes, and its decision entry is guarded inside record → knowledge ids → local. `approve --contract --reason`, and `task --new` before it picks an id (title, labels, scope). Contract text is checked at `--ready`, `--start` and `approve --contract`, the last at any status, drafts included. Sleep and import proposals list echo problems with their other problems, also with `--dry-run`; an import entry kept local acts as a local entry for the proposal's committed entries, and a message both checks produce is listed once. Sleep apply takes sleep → knowledge ids → local before it reads anything and holds the local lock until its new entries are written. Lock order everywhere: import → sleep → record → knowledge ids → local.

**Every stage.** After the gates run, `evaluateStage` checks changed `.ari/designs/*.md`, `.ari/knowledge/*.md` and `.ari/tasks/*.md`, and the root `AGENTS.md` and `CLAUDE.md` (they are exemption sources, so a copy there would leak and launder at once), against the tier, except the files a structured artifact gate (sections or traceable) already checks; every such gate now checks its own file. Problems go onto the scope gate, else the artifact gate, else the first gate, which fails with `; <n> changed .ari or instruction file(s) hold local text` added to its summary. For a file that existed at the base, only what the change added counts: `addedFindings` drops each id the base version cited and each echo whose every match (kind, entry and words) the base version held, so an unrelated edit to `AGENTS.md` or ari archiving a committed entry passes. One `git ls-tree` and one `git cat-file --batch` read the exemption texts and the base versions, and one index serves every file.

**Record text.** Record functions in `domain/record.ts` take an optional redaction (default `withoutLocalIds`); `committedText` applies it to every gate summary, detail and check output tail in `lastFailure` and evidence, and `block()` to its question and history detail. `completeStage` builds `localRedaction`, redacts the gates and an escalated question before it takes the record lock, and still shows the agent the raw output. Commands, exit codes, hashes and the summary and question prefixes that `domain/outcomes.ts` reads stay intact.

**Block questions.** `blockTask` records the redacted question and returns what it withheld; JSON output adds `withheld` and text mode warns on stderr. The run queue's composed question takes the same path.

**Not changed.** `ari note --local`, the journal and the id format. Ids stay unsalted because `--import --apply --dry-run` must print the ids an apply creates; the docs say an id is as private as its text.

**Tests.** `tests/domain/local-echo.test.ts` (AC-1), `tests/cli/privacy-local-copies.test.ts` (AC-2, `--block`, the held local lock), `tests/cli/privacy-local-stages.test.ts` (AC-3, check output) and `tests/domain/record-local-ids.test.ts` (AC-4 record text). Accepted cases avoid anything the next task's secret scan flags.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `domain/local-echo.ts` folds text and reports per local entry, active or archived, the strongest `text`, `words` or `token` echo with the contract's thresholds and token kinds, finds ids in any case and bare digests, exempts committed runs but never tokens or ids, redacts with `<local text>` and `<local id>`, reports nothing for the look-alikes, and is not fooled by a zero-width space.
- AC-2: `note`, `note --global` (text, scope), `approve --answer`, `approve --contract --reason` and `task --new` (title, labels, scope) refuse ids and echoes with exit 1 and `LocalCopyRefused`, write nothing, name the id and kind but not the text, keep the exact-copy wording and order, and hint at `ari memory <id>`.
- AC-3: sleep and import proposals list echo problems and refuse, also with `--dry-run`; the design gate reports one detail per id and echoing entry; every stage checks changed `.ari` designs, knowledge entries and contracts on its scope, artifact or first gate; `--ready`, `--start` and `approve --contract` refuse a contract that echoes the tier.
- AC-4: `--block` records a redacted question, exits 0 and reports `withheld` with a warning; composed questions, `lastFailure` and evidence are redacted with commands, exit codes and hashes untouched; the tier is read under its lock, knowledge writes hold it until written, and locks follow import, sleep, record, knowledge ids, local.
- AC-5: `docs/design.md`, `docs/reference.md` (commands, the every-stage check, the `LocalCopyRefused` tag) and `README.md` describe the refused paths, the redaction, the rules and thresholds, the exemption, archived entries, the unsalted id, and deleting an entry's file to make it no longer private; the drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
Touches `src/domain/local-echo.ts` (new), `quote.ts`, `privacy.ts` (exports only), `record.ts`; `src/services/privacy-guard.ts` (new), `local-knowledge.ts`, `knowledge.ts`, `documents.ts`, `workflow.ts`, `gates.ts`, the sleep and import proposal and apply modules; `src/commands/task.ts`; four new test files; the three docs. Leaves alone the secret scan (the next task), the tier's storage and id format, `ari note --local`, the run-queue code and the hooks.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- False positives: a generic local sentence makes its 8-word runs private unless committed; a public host under a listed suffix, a member chain ending in a listed suffix whose first part is not a known receiver (`logger.child.info`), or a mixed-case path of 20 or more characters with a digit becomes unquotable; a short exact copy stays refused. The receiver list can also hide a real host whose first label is such a word (`config.acme.io` written without a scheme, or `config.local`); its URL and any address still count, and a host under any other internal suffix always counts. Deliberate: the person filed it as private. Archiving does not lift the guard; the docs tell a person to delete the entry's file, and no command or hint points an agent there.
- The every-stage check reports only what a change adds to a file that existed at the base, so text committed before the task never fails it; a change that only repeats a match the file already held is not reported, which leaks nothing new. A custom stage whose first gate is an approval would carry the problems there and wait for a person; no built-in pack has one.
- Sleep apply holds the local lock only through in-memory work and its entry writes, well inside other readers' 10-second deadline.
- Source files, commit messages and paraphrases are not policed; the docs call the guard a net for careless copies, not a boundary against a hostile agent.
