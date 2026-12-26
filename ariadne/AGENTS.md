# Ariadne (Blood) - Agent Guidelines

Ariadne written in Blood: one package, namespace `ariadne`, built to one native executable, `ari`. It replaces [`packages/ariadne`](../packages/ariadne/AGENTS.md) once it ships; until then the TypeScript package stays the released Ariadne and is not changed for the port. The root [AGENTS.md](../AGENTS.md) and [docs/blood-layout.md](../docs/blood-layout.md) still apply; this guide covers what is particular to Ariadne. Every deliberate difference from the TypeScript Ariadne is listed in [docs/changes-from-ts.md](docs/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh ariadne/scripts/test.sh` |
| Run one area | `sh ariadne/scripts/test.sh -k cli:` |
| Record what TypeScript gives | `sh ariadne/scripts/record.sh "$PWD"` |

- `scripts/test.sh` builds `.build/ari` and runs the tests with `ARIADNE_BIN` naming it, so always run tests through the script. Set `BLOOD` to use another compiler path.
- Never put `.build/ari` on `PATH`: the hooks of this repository call the released `ari` by its bare name.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the version, the help of the program itself, and the refusal of every command that is not ported |
| `domain/text/` | JavaScript's rules for text: UTF-16 units (`units.blood`), white space (`space.blood`), case (`case.blood`), the four normal forms (`normal.blood`), and the generated Unicode tables (`*_tables.blood`) |
| `domain/patterns/` | JavaScript's regular expressions: the reader of their syntax (`parse.blood`, `escapes.blood`, `tree.blood`), the writer for Blood's engine (`emit.blood`, `ranges.blood`), and test, match, replace and split (`matching.blood`) |
| `domain/json/` | JSON as JavaScript holds and writes it: reading (`value.blood`), numbers (`number.blood`), strings (`string.blood`), the compact and the stable layout (`write.blood`), SHA-256 (`hash.blood`) |
| `domain/values/` | the readers that check a value from a file (`readers.blood`) |
| `domain/files/` | globs: matching (`glob.blood`) and what is wrong with one (`glob_problems.blood`) |
| `domain/markdown/` | quoting (`quote.blood`) and the sections of a document (`sections.blood`) |
| `domain/yaml/` | YAML as `Bun.YAML` reads it (`value.blood`), repeated and unreadable keys (`keys.blood`, `flow.blood`), front matter (`front_matter.blood`) |
| `domain/formats/` | the types and the files of ari: contracts, configuration, packs, records, the journal and knowledge entries |
| `domain/decisions/` | what stands in an SSH signature (`sshsig.blood`), a public key (`public_key.blood`) and an allowed signers file (`allowed_signers.blood`, `signer_options.blood`) |
| `domain/shell/` | a shell command line: its pieces (`scan.blood`), commands and words (`words.blood`), braces (`braces.blood`), programs and their options (`programs.blood`, `sed.blood`), names and paths (`places.blood`), and what one command passes on to a later one (`flow.blood`) |
| `domain/ids.blood` | ids made of titles |
| `testing/` | shared test helpers and the recordings |
| `docs/changes-from-ts.md` | every difference from the TypeScript Ariadne |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

## Text

ari compares and changes text by JavaScript's rules, and Blood's own differ. Never call `trim`, `lower`, `<` or `len` of Blood on a text where TypeScript calls its counterpart; use these:

| TypeScript | Here |
|------------|------|
| `s.trim()`, `s.trimEnd()`, `s.trim() === ""` | `js_trimmed(s)`, `js_trimmed_end(s)`, `is_js_blank(s)` |
| `s.toLowerCase()`, `s.toUpperCase()` | `js_lower(s)`, `js_upper(s)` |
| `s.normalize("NFC")` | `normalised(s, .Nfc)`, also `.Nfd`, `.Nfkc`, `.Nfkd` |
| `a < b`, `sort()` | `utf16_cmp(a, b)` |
| `s.length`, `s.slice(0, n)`, `s.slice(-n)` | `utf16_len(s)`, `utf16_prefix(s, n)`, `utf16_suffix(s, n)` |

- `utf16_prefix` and `utf16_suffix` never split a character. JavaScript's `slice` can cut a surrogate pair and leave half of it; look at each call that can do so.
- White space, the order and the cuts by UTF-16 units were taken over from argus (`domain/text.blood`, `domain/json/string.blood`, `domain/syntax/utf16.blood`). They move to `clikit` with the other shared code of the Blood CLIs.
- `scripts/unicode-tables.ts` writes the tables from the Unicode data of the Bun that runs it, 17.0 with Bun 1.5.0. Never edit them: `bun test ariadne/scripts` compares their digest, and makes them again when Bun has the same Unicode version. To move to a Bun with another Unicode version, run `bun ariadne/scripts/unicode-tables.ts` and record again.
- The tests compare every code point by a digest for each block of 4,096, and random sequences one by one. A recording compares 20,000 more sequences that it does not keep; `ARIADNE_ROUNDS=<count>` sets another number.

## Patterns

Never give a pattern of the TypeScript version to `regex` directly: the engine follows PCRE and reads `\w`, `\s`, `\b`, `.`, `$`, the flag `i`, characters above U+FFFF and the groups of a loop in another way. Copy the source and the flags into `js_pattern`, in a raw string:

```blood
let key = js_pattern(r"^(\w+)[ \t]*=\s*(.*)$", "")
let .Some(m) = js_match(key, line, 0)? else { return .None }
let value = group_text(m, line, 2) ?? ""
```

| TypeScript | Here |
|------------|------|
| `/a/g`, `new RegExp(source, flags)` with a source from the code | `js_pattern(source, flags)` |
| `new RegExp(source, flags)` with a source from the user | `try_js_pattern(source, flags)` |
| `p.test(s)`, `p.exec(s)` with `lastIndex` | `js_test(p, s)`, `js_match(p, s, from)` |
| `[...s.matchAll(p)]`, `s.match(p)` with `g` | `js_matches(p, s)` |
| `m[1]`, `m.groups.name`, `m.indices[1]` | `group_text(m, s, 1)`, `named_text(p, m, s, "name")`, `m.spans[1]` |
| `s.replace(p, "$1")`, `s.replace(p, (m) => ...)` | `js_replaced(p, s, "$$1")`, `js_replaced_by(p, s) { m => ... }` |
| `s.split(p)` | `js_split(p, s)` |

- Places are bytes of the text, not UTF-16 units.
- `js_pattern` stops the program when the pattern is refused, so every pattern needs a test that builds it. `try_js_pattern` fails with `PatternRefused`: `Invalid` when JavaScript throws a `SyntaxError` too, `Untranslated` when only the translation cannot take it. Code that catches the `SyntaxError` in TypeScript may do the same for `Invalid`; `Untranslated` must reach the user or count as the stricter answer.
- Refused are, among others: a repeated part that can match nothing (`(?:a*)*`), a reference to a group that may not be set, groups and references inside a lookbehind, a lookbehind without a longest match, references under the flag `i`, `i` together with `u`, octal escapes, and properties without a table. `REFUSED_PATTERNS` in the tests lists them. A new property goes into `scripts/unicode-tables.ts`.
- Every search can fail with `PatternStopped`, and that never means "no match". `Budget`: one start took more than the 10 million steps of the engine, or the whole search took too many in a text of more than 65,536 bytes. `HalfCharacter`: without the flag `u`, JavaScript's match ends inside a character above U+FFFF, where no text of Blood can be cut. A guard that decides about secrets or shell commands takes the stricter answer; everything else hands on `pattern_fault(e)`.
- **Decided for the privacy scan:** when the search for secrets gives up on a text of more than 65,536 bytes, the scan goes through the text line by line where the pattern cannot match across lines, and otherwise refuses the text with a message. It never counts as "nothing found".
- Six patterns of ari can end inside a character. `NON_TIMESTAMP_CHARACTERS`, `NON_ALPHANUMERIC` and `NOT_LINE_BREAK` are only used to replace, which works: each half is replaced, as in JavaScript. Give the token pattern of `shell-words.ts`, its part `escaped` and its `ESCAPE` the flag `u` as well, or a backslash before an emoji is a failure; the words that the token pattern gives are the same, and the recordings compare all three with `u`, too.
- Building a pattern takes about 10 microseconds, and at most 300 for one with `\p{L}`. Build it outside a loop and pass it on.
- The queries of `scripts/reference-patterns.ts` collect every pattern of the TypeScript sources, the ones that are built while the program runs included, make texts for each, and give test, all matches with their groups, a match from a random place, replace and split. `ARIADNE_ROUNDS=<count>` sets how many texts for each pattern a recording compares beyond the ones it keeps. The texts stand in the recordings as hexadecimal digits, because some of them look like tokens.

## Values

An unknown value is a `std.json.Value` in **JavaScript's shape**: a repeated key keeps its first place and its last value, keys that look like an array index come first by number, and a number is spelt as `JSON.stringify` spells it. `parse_js` gives this shape, `js_object` and `js_list` build it, and every function here expects it. A member that is absent is `.None`, where TypeScript has `undefined`; `.Null` is `null`. An optional field that is absent stays absent when it is written: push a member only when it is there.

| TypeScript | Here |
|------------|------|
| `JSON.parse(text)` | `parse_js(text)` fails with `std.json.Bad` |
| `JSON.stringify(v)`, `stableStringify(v)`, `stableLine(v)` | `compact_json(v)`, `stable_stringify(v)`, `stable_line(v)` |
| `JSON.stringify(text)` in a message | `js_string(text)` |
| numbers, lists and objects to write | `count_json(u64)`, `number_json(f64)`, `texts_json([str])`, `js_list(items)`, `js_object(pairs)`, `clikit.str_json(text)` |
| `sha256Hex(data)` | `sha256_hex(data)` |
| `withValidation(subject, hint, () => read(v))` | `with_validation(subject, hint, try read(v))` |
| `value.key`, `value[key]` | `field(value, key)` |
| `readObject`, `readMap`, `readList`, `readOptional`, `readOptionalYaml` | `read_object`, `read_map`, `read_list`, `read_optional`, `read_optional_yaml`, with a closure for the parts |
| `readRequired(v, path, read)` | `read(required(v, path)?, path)?` |
| `readString`, `readName`, `readPositiveInteger` and the other readers | the same names in snake case |
| `readEnum(names, v, path)` | `read_enum(TABLE, v, path)`, where `TABLE` pairs each name with its value, and `name_of(TABLE, x)` back |
| `throw new ValidationError(message)` | `fail invalid(message)` |
| `slugify`, `uniqueId`, `count(n, noun)`, `estimateTokens`, `diffLines` | `slugify`, `unique_id`, `counted`, `estimate_tokens`, `diff_lines` |
| `matchesAny(path, globs)` | `matches_any(path, globs)`; for many paths `globs_of(globs)` once and `any_glob_matches` |
| `globProblem`, `fileGlobProblem`, `writtenGlobProblem`, `writtenFileGlobProblem`, `shownGlob` | `glob_problem`, `file_glob_problem`, `written_glob_problem`, `written_file_glob_problem`, `shown_glob` |
| `code`, `fenced`, `indent`, `quoted`, `itemText` and the rest of `quote.ts` | `code_span`, `fenced`, `indented`, `quoted`, `item_text`; the margin is always given |
| `escapeHidden`, `oneLine`, `asLines`, `normaliseLineEndings` | `escape_hidden`, `one_line`, `as_lines`, `normalise_line_endings` |
| `readSections`, `headingKey`, `openingFence`, `closesFence` | `read_sections`, `heading_key`, `opening_fence`, `closes_fence` |

- `domain/json/{number,string,value}.blood` and `domain/files/glob.blood` were taken over from argus at 0d2cc454 (its `domain/json/` and `domain/files/glob.blood`). They move to `clikit` with the other shared code.
- The matcher of globs differs from the one in argus in one rule. Bun walks up to the first group of a pattern as if there were none, and tries every length of each star only when the start of a branch goes with the path there (`head` of `Glob`); a class at the start of a branch also goes with the end of the path. The rule was found by comparing, not in Bun's sources: with it 12 million pairs of star-heavy patterns and paths gave no difference, and without it 34 of 2 million did.
- A test that only looks at the characters of a word is a loop here, not a `js_pattern`: a loop has no budget to run out of.

## Front matter

| TypeScript | Here |
|------------|------|
| `splitFrontMatter(text)` | `split_front_matter(text)` gives `FrontMatter { data, body }` |
| `parseYaml(text, label)` | `parse_yaml(text, label)` |
| `joinFrontMatter(fields, body)`, `yamlString(text)`, `yamlList(texts)` | `join_front_matter(fields, body)`, `yaml_string(text)`, `yaml_list(texts)` |

- The value has JavaScript's shape and may hold `Infinity` and `NaN`. All of them fail with `ValidationError`.
- The package `yaml` gives the nodes, and `domain/yaml/value.blood` makes the values: which plain scalars are numbers, true or null, what a tag does, merges with `<<`, keys that are not texts. It also reads a closing bracket left of its mapping, which the package refuses.
- Where Bun and the package read a text in two ways and no rule was found, the text is refused; `REFUSED_BY_ARI` in the tests holds the reasons. A new difference must become a rule or a refusal, never another value.
- Never call the package `yaml` directly: it drops repeated keys and reads merges as plain keys.

## Formats

The files of `.ari/` and the values that every part passes on. A type has the name that TypeScript gives it, its fields are in snake case, and `?` or `null` is an `Option`. An enum has a table of its names, such as `TASK_STATUSES`: `name_of(TASK_STATUSES, status)` gives the text and `read_enum` the value.

| File | Types | Functions |
|------|-------|-----------|
| `contract_types`, `contract`, `contract_problems` | `Contract` (`attempts` is `budget.attempts`), `CheckSpec`, `CheckExpectation`, `Criterion`, `Priority` | `parse_contract(id, text, config)`, `hash_contract(text)`, `contract_template(title, pack, priority, labels)`, `select_checks(c, select)`, `done_change_fields(before, after)`, `contract_problems(c, packs)`, `amendable_problems(c, packs)`, `criteria_problems(c)` |
| `priority`, `dependencies` | | `priority_of(c)`, `labels_of(c)`, `priority_rank(p)`, `has_any_label(c, labels)`, `label_problems(labels)`, `effective_priorities(tasks)` gives a map, `cycle_through(start, depends_of)`, `cycle_problem(cycle)` |
| `config_types`, `config`, `agents`, `run_config`, `review_argus`, `model_name` | `AriConfig` (`AriConfig {}` holds the defaults), `VerifyPolicy`, `SigningPolicy`, `AgentConfig`, `AgentRef`, `AgentRole`, `Routing`, `RunSettings`, `RunNotify`, `ReviewSettings`, `ReviewArgus`, `ArgusStep`, `ArgusInvocation` | `parse_config(v)`, `parse_verify_policy(v)`, `config_problem(v)`, `read_agent_ref(v, path)`, `has_role(agent, role)`, `branch_name_problem(name)`, `watch_interval_in_range(n)`, `is_model_name(name)`, `argus_steps(argus)`, `argus_step_variables(step)`, `argus_argv(argus, step, call)` |
| `pack_types`, `packs`, `builtin_packs` | `Pack`, `Stage`, `Gate`, `GateKind`, `CheckSelection`, `StageExpectation` | `builtin_packs()`, `parse_pack(text, source)`, `available_packs(own)`, `resolve_pack(name, own)`, `gates_hash(pack, config)`, `gate_kind(gate)`, `stage_instruction(stage, id)`, `artifact_file(path, id)`, `current_stage(task, pack)` |
| `record_types`, `record_reader` | `TaskRecord`, `Task`, `TaskStatus`, `InvalidTask`, `HistoryEvent`, `StageEvidence`, `FailedAttempt`, `GateResult`, `CheckEvidence`, `CommandOutcome`, `Approval`, `ApprovedStage`, `ReviewedState`, `SignatureEntry`, `DecisionKind`, `Note`, `NoteAuthor` | `parse_record(id, v)`, and `stable_stringify(record_json(record))` for the file |
| `record`, `amendments` | `FrozenHashes`, `Amendment`, `AmendedValues`, `AmendedText` | `new_record`, `is_untouched`, `mark_ready`, `start_record`, `record_stage_success`, `record_failure`, `record_waiting`, `block_record`, `blocked_by_run`, `resolve_record`, `approve_record`, `add_note`, `with_knowledge_used`, `mark_notes_promoted`, `unmark_notes_promoted`, `with_signature`, `changes_after_done`, `amend_record`, `frozen_digest`, `amended_values`, `amended_text` |
| `journal`, `journal_stats` | `JournalEvent`, `JournalEventType`, `JournalDetail`, `ActivePointer` | `parse_journal_event(v)`, `journal_event_json(event)`, `active_pointer_json(pointer)`, `with_journal_stats(record, events)` |
| `knowledge` | `KnowledgeEntry`, `KnowledgeKind`, `KnowledgeStatus` | `parse_entry(id, text)`, `parse_entry_with(id, text, hint)`, `serialise_entry(entry)`, `normalise_text(text)` |
| `next_action` | `NextAction`, `NextActionKind` | `start_command(id)`, `block_command(id)`, `answer_command(id, answer)`, `accept_command(id)` |

- Signatures and hashes of other files cover the bytes of a record, a contract and a knowledge entry. Each type has a builder `<type>_json` that puts the members in the order of the TypeScript objects and leaves an absent optional one out; write a value only through it.
- `gates_hash` of a record is `None` for a file without the member and for one with `null`, and ari writes `null`, as TypeScript does. Hash the bytes of the file, never a record that was read and written again.
- A step of a record takes the record and gives a new one. Steps that keep the output of commands or the text of a person take `redact`, a function from text to text that may fail: pass `without_local_ids`, or the one of the privacy scan where TypeScript calls `withPrivateRedaction`. There is no default, so that no caller forgets it.
- `BUILTIN_PACKS` is the function `builtin_packs()`. Records hold the hash of the gates of a pack, so no character of a pack may change; `PACK_HASHES` in the tests pins each of them.
- Never change the order of a table of names: refusals list the names in it.
- The tests change valid files at random places and compare what both versions say (`mangled_texts`). The test `corpus:` compares every record, contract and knowledge entry of this repository; its recording holds only hashes, and files that came later are passed over.

## Signatures

| TypeScript | Here |
|------------|------|
| `sshsigEvidence(armoured)` | `signer_evidence(armoured)` gives `SignerEvidence { key_type, namespace_name, hash_algorithm, touch }` or fails with `SignerRefused { why }`; `touch` is `sk`, a `SignerTouch` |
| `parsePublicKey(text)`, `keyFingerprint(text)` | `signer_key(text)` gives `SignerKey { key_type, key }`, `signer_fingerprint(text)` |
| `parseSignerLine(line)` | `signer_line(line)` |
| `keyListing(text, principal, publicKey, now)` | `signer_listing(text, principal, public_key, now)` gives `.Listed` or `.Unlisted(window)`; `now` is in milliseconds |
| `windowText(window)`, `unreadableLine(text)` | `signer_window_text(window)`, `signer_unreadable_line(text)` |
| `listsPrincipal(text, principal)` | `signer_lists_principal(text, principal)` |
| `signerChanges(before, after)` | `signer_changes(before ?? "", after ?? "")` |

- Nothing here proves a signature: only `ssh-keygen` does. Ask `signer_evidence` after it, never instead of it.
- Anybody can write a signature or a list. Check a length against what is left before you add it to a place, and never take a count from the text as the size of something.
- `workingSigners` and `signersAt` read the file from the disk and from git, so they come with the state.
- The tests make a key with `ssh-keygen` in a temporary directory. Its signature differs in each run, so a recording keeps only what does not depend on the key.

## Shell commands

| TypeScript | Here |
|------------|------|
| `shellCommands(text)`, `everyCommand(text)` | `shell_commands(text)`, `shell_every_command(text)` give `ShellCommand`s |
| `gitCall(args)`, `baseName(word)` | `shell_git_call(args)`, `shell_base_name(word)` |
| `SHELL`, `SHELL_CODE`, `INTERPRETER`, `runsCode(name)` | `is_shell_name(name)`, `is_shell_code_option(word)`, `is_interpreter_name(name)`, `shell_runs_code(name)` |
| `commandWords`, `simpleWords`, `isReader`, `runnerOf` | `shell_command_words`, `shell_simple_words`, `is_shell_reader`, `shell_runner`, each with a `ShellCommand` |
| `isOption`, `operands`, `sedScripts`, `SED_SUBSTITUTION` | `is_shell_option`, `shell_operands`, `shell_sed_scripts`, `is_sed_substitution` |
| `braceWords(word)` | `shell_brace_words(word)` |
| `Place`, `Placed` | `ShellPlace`, `ShellPlaced`; `closer` is a place in the list |
| `expandNames`, `plainNames`, `readings` | `shell_expanded_names(text, placed)`, `shell_plain_names(text)`, `shell_readings(path, place)` |
| `tokensOf(text, code)`, `runnerScript(runner)` | `shell_parts(text, code)`, `shell_runner_script(runner)` |
| `flowOf(placed, i)`, `isQuiet(placed, i)` | `let flows = shell_flows(placed)` once for a list, then `shell_flow(placed, flows, i)`, `is_shell_quiet(placed, flows, i, flow)` |
| `feedsLater(placed, i, flow.outputs)`, `fedRunner(placed)` | `shell_feeds_later(flows, i)`, `shell_fed_runner(placed, flows)` |

- The hook decides by these words which commands it stops, so a word that is split in another way is a hole. Compare each change on generated lines with `ARIADNE_ROUNDS=100000 sh ariadne/scripts/record.sh <checkout> -k shell:`; more than 60,000 rounds also compare every line of four signs.
- The order of the rules in `shell_token` is the order of the alternatives in the pattern `TOKEN` of shell-words.ts.
- An agent writes these lines. Read each text once, call nothing that calls itself for each level, and work out for the whole list what every command asks for: a hook that is slow on a long line may be ended before it answers. `shell_every_command` keeps the text of each level, so its result grows with the square of the depth.
- `placeCommands` looks at the disk, so it comes with the state. Until then the tests take the places from TypeScript.

## Recordings

Expected results come from the TypeScript Ariadne, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor `packages/ariadne`.
- `scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. Read the diff of the fixtures before you commit it.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH`, `TMPDIR` and two that keep git from settings and repositories outside that directory; `scripts/reference-network.ts` makes every `fetch` fail.
- `scripts/reference-kit.ts` holds what the queries share. Give each area a file of its own, `scripts/reference-<area>.ts`, and add one line for it to `scripts/reference.ts`.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:` for what the program answers itself and for the recordings, `text:` for case, white space, order and normal forms, `pattern:` for regular expressions, `json:`, `value:` for readers and ids, `glob:`, `quote:`, `markdown:` for sections and line differences, `yaml:` for front matter, `contract:` for contracts, priorities and dependencies, `config:`, `pack:`, `record:` for records and the journal, `knowledge:`, `corpus:` for the files of this repository, `signer:` for signatures, keys and allowed signers, `shell:` for command lines.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- Pin every bug fix with a test that fails without it.
