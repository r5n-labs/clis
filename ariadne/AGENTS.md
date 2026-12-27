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

- `scripts/test.sh` builds `.build/ari` and `.build/helper` and runs the tests with `ARIADNE_BIN` naming the first, so always run tests through the script. Set `BLOOD` to use another compiler path.
- Never put `.build/ari` on `PATH`: the hooks of this repository call the released `ari` by its bare name.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- A `?` inside the arguments of `try f(…)` leaves the function: the `try` guards only the call of `f`. So does one in `f(…) ?? other`; only `f(…) catch { .. }` takes it as well. Where TypeScript has the arguments inside its `try`, put the whole expression into a function of its own and guard the call of that one.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the commands of the program (`commands.blood`), what a command line asks for (`exec.blood`, `words.blood`, `did_you_mean.blood`), the help (`help.blood`), the menu (`menu.blood`), the commands that were removed (`retired.blood`), the version (`info.blood`), whether an answer may hold colours (`colour.blood`), and how a text fits the terminal (`fitted.blood`) |
| `domain/text/` | JavaScript's rules for text: UTF-16 units (`units.blood`), white space (`space.blood`), case (`case.blood`), the four normal forms (`normal.blood`), and the generated Unicode tables (`*_tables.blood`) |
| `domain/patterns/` | JavaScript's regular expressions: the reader of their syntax (`parse.blood`, `escapes.blood`, `tree.blood`), the writer for Blood's engine (`emit.blood`, `ranges.blood`), and test, match, replace and split (`matching.blood`) |
| `domain/json/` | JSON as JavaScript holds and writes it: reading (`value.blood`), numbers (`number.blood`), strings (`string.blood`), the compact and the stable layout (`write.blood`), changes to a text with comments (`edit.blood`) and to one member as cli-core makes them (`member.blood`), SHA-256 (`hash.blood`) |
| `domain/values/` | the readers that check a value from a file (`readers.blood`) |
| `domain/files/` | globs: matching (`glob.blood`) and what is wrong with one (`glob_problems.blood`); paths by the rules of `node:path` (`paths.blood`) |
| `domain/markdown/` | quoting (`quote.blood`), the sections of a document (`sections.blood`) and what instructions import with `@` (`imports.blood`) |
| `domain/yaml/` | YAML as `Bun.YAML` reads it (`value.blood`), repeated and unreadable keys (`keys.blood`, `flow.blood`), front matter (`front_matter.blood`) |
| `domain/formats/` | the types and the files of ari: contracts, configuration, packs, records, the journal, knowledge entries, snapshots and the ledgers of the sleep pass and of imports |
| `domain/workflow/` | what a stage and the next step come to: a design and its sections (`design.blood`), the classes of gate results (`outcomes.blood`), the limit of a review (`review_limit.blood`), the next action (`next.blood`) |
| `domain/review/` | the rules of a review: which names of a change could configure the reviewer (`copy_names.blood`, `launchers.blood`), the prompt (`prompt.blood`, `argus_section.blood`), the verdict (`verdict.blood`), what argus prints (`argus_report.blood`) and the answers to it (`argus_answers.blood`) |
| `domain/privacy/` | what may not get into a commit: secrets and private data (`scan.blood`, `rules.blood`, `values.blood`, `keys.blood`) and copies of local entries (`echo.blood`, `echo_index.blood`, `echo_tokens.blood`, `echo_words.blood`) |
| `domain/decisions/` | what stands in an SSH signature (`sshsig.blood`), a public key (`public_key.blood`) and an allowed signers file (`allowed_signers.blood`, `signer_options.blood`) |
| `domain/shell/` | a shell command line: its pieces (`scan.blood`), commands and words (`words.blood`), braces (`braces.blood`), programs and their options (`programs.blood`, `sed.blood`), names and paths (`places.blood`, `ari_names.blood`), what one command passes on to a later one (`flow.blood`), what each one writes (`steps.blood`, `writes.blood`), the subshells and conditions around it (`shapes.blood`), the directories and variables it runs with (`placing.blood`, `mktemp.blood`), and code inside other code (`nested_code.blood`) |
| `domain/hooks/` | the agents that ari knows (`adapters.blood`), the types of their hooks (`hook_types.blood`), what is in a payload (`payload.blood`) |
| `domain/knowledge/` | what is common to all entries: the ranking of a search (`ranking.blood`, `natural_log.blood`), the words of a task (`content_terms.blood`), how alike two texts are (`similarity.blood`, `entry_differences.blood`), which entries a filter keeps (`entry_filter.blood`), whether two scopes meet (`scope_overlap.blood`, `scope_tokens.blood`), what done tasks used (`usage.blood`), when a sleep is due (`sleep_due.blood`) and what it leaves to others (`sleep_candidates.blood`) |
| `domain/run/` | what `ari run` keeps: the lines of a turns file (`turns.blood`), what an agent used (`usage.blood`), the totals of a task (`totals.blood`), a lease (`lease.blood`), what a worker reports (`worker_result.blood`), which tasks may not run side by side (`overlap.blood`), what a person does about a task (`person_words.blood`), the report of a run over all tasks (`queue_report.blood`), and what a person is told about it (`notify_event.blood`) |
| `domain/ids.blood`, `domain/ledger_ids.blood`, `domain/faults.blood` | ids made of titles; ids made of times; the two kinds of failure |
| `platform/` | what the system does for ari, and the only place that waits: signals and waits (`interrupts.blood`), programs (`child.blood`), process groups (`groups.blood`), standard input (`input.blood`), files (`files.blood`, `writes.blood`, `private_files.blood`, `file_mode.blood`, `access.blood`), whole directories (`trees.blood`) and the terminal of a command with `--json` (`console.blood`) |
| `services/processes/` | the commands of a contract (`runner.blood`), the locks of ari (`record_lock.blood`) and the one of cli-core for a file (`file_lock.blood`), who a process is (`identity.blood`, `space.blood`), the programs that the repository names (`trusted_process.blood`), agents (`agent_process.blood`) and their variables (`environment.blood`) |
| `services/run/` | the files of the runs: their paths (`paths.blood`), the ledger (`ledger.blood`, `turns_file.blood`), the logs (`log.blood`), the totals (`totals.blood`), and how long they stay (`retention.blood`); who holds a checkout (`checkout_owner.blood`), and an agent that waits until that is written down (`handshake.blood`) |
| `services/run_queue/` | the runs that share a repository: leases (`lease.blood`), the lock (`lock.blood`), git in a worktree of the run (`queue_git.blood`), the place of the worktrees (`location.blood`), the branch and what stands on it (`branch.blood`, `tip.blood`), who holds a task (`claims.blood`), and the ari that works on one (`worker.blood`); the run over all tasks (`queue.blood`) and its parts, which the section "Every ready task" names |
| `services/run_notify/` | what a run tells a person: what waits for that and what they know already (`outbox.blood`), the command that tells them (`send.blood`), the notifier of a run (`notifier.blood`) and the delivery between two runs (`deliver.blood`) |
| `services/run_watch/` | `ari run --all --watch`: the loop (`watch_loop.blood`), what it does in earnest (`watch.blood`), one run of it and what its output means (`watch_pass.blood`), and what tells that there may be new work (`watch_signature.blood`) |
| `services/git/` | running git (`git.blood`), and what ari asks it: the repository (`repository.blood`), the working tree (`working_tree.blood`), the objects of a commit (`objects.blood`), the places it keeps files in without running it (`locations.blood`), what a task was in an earlier commit (`history.blood`) |
| `services/store/` | the files under `.ari/` and in the state directory: their paths (`places.blood`), configuration, packs and knowledge (`files.blood`), tasks and records (`tasks.blood`), the active task and the journal (`state.blood`), what the journal holds (`journal_reader.blood`), the entries of a ledger (`ledger_files.blood`) |
| `services/workflow/` | the parts of the gates: commands and their evidence (`evidence.blood`), what the person hears meanwhile (`progress.blood`), a temporary worktree of a commit (`base_worktree.blood`), the regression gate (`regression.blood`), the artifact gate (`artifact_gate.blood`), the templates of designs (`design_scaffold.blood`); the gates of a stage (`gates.blood`) and those that a review or a person decides (`review_gates.blood`); the life of a task: what each step reads first (`workspace.blood`), its contract (`create_task.blood`), its start (`start.blood`), what comes next in a worktree (`next_task.blood`), the end of a stage (`complete.blood`), what a person decides (`decide.blood`) also about a finished task (`done_amendment.blood`), lists and views (`task_lists.blood`), what a task left behind (`task_notes.blood`) and what the commands print (`documents.blood`) |
| `services/review/` | the copy for a reviewer (`review_copy.blood`, `copy.blood`), the git that works in it (`copy_git.blood`) and its repository (`isolated_repository.blood`); what `ari review` and the gate do with it (`command.blood`, `run.blood`, `stored.blood`); how argus is started (`argus_process.blood`), asked (`argus_evidence.blood`) and answered (`argus_verdicts.blood`), where it keeps its state (`argus_state.blood`) and which candidates a reviewer may answer (`argus_offer.blood`) |
| `services/privacy/` | the guard of every commit: the local entries that a text is compared with (`local_tier.blood`), how a copy is named (`copies.blood`), refusals, withheld texts and changed files (`guard.blood`) |
| `services/knowledge/` | the local entries of a clone (`local_knowledge.blood`), the text of a note from a file or standard input (`note_input.blood`), new entries before they are written (`drafts.blood`), notes, lists, searches and archives (`entries.blood`), and an entry that replaces another (`supersede.blood`) |
| `services/sleep/` | the ledger of changes to the knowledge that can be undone (`ledger.blood`) and what an entry of it says about them (`changes.blood`), the pass (`pass.blood`), a proposal (`proposal.blood`, `rehearsal.blood`, `apply.blood`), what takes both back (`undo.blood`) and their JSON (`views.blood`) |
| `services/snapshots/` | the plans of tasks that outlive a context: their files (`history.blood`), saving (`save.blood`), giving back (`restore.blood`) and showing them (`list.blood`) |
| `services/memory_import/` | the memory that Claude Code keeps beside ari: where it is (`locate.blood`), what its files hold (`scan.blood`), what became of each (`status.blood`, `candidates.blood`), and a proposal that makes entries of them (`proposal.blood`, `apply.blood`, `undo.blood`, `ledger.blood`) |
| `services/context/` | what an agent reads before a task: the parts that always stand in it (`fixed.blood`), those that may be left out (`candidates.blood`, `failure.blood`), how they fit into a budget (`layout.blood`), the result (`pack.blood`) and `build_context` (`context.blood`) |
| `services/hooks/` | the active task of a working tree (`active.blood`), its scope (`scope.blood`), the projects that govern a path (`projects.blood`), the hooks of ari in a settings file (`hook_set.blood`), in those of a project (`install.blood`) and of a user (`user_hooks.blood`), the hooks of git (`git_hooks.blood`), and what an agent may do: which files it may write (`write_policy.blood`), those of ari in its home (`home_guard.blood`), which commands it may run (`shell_policy.blood`, `approve_policy.blood`), and the guarded paths that a command only names (`shell_mentions.blood`); the answer to an event: its frame (`respond.blood`), the decision or what else happens (`evaluate.blood`), what an agent reads when a session starts (`session_start.blood`, `session_outcome.blood`, `session_texts.blood`, `brief.blood`), the notice for the person (`notice.blood`) and the hook of the user (`user_scope.blood`) |
| `services/settings/` | the settings files of agents, which people write too (`settings_file.blood`), the block of ari in `AGENTS.md` and the first configuration (`agents_md.blood`) |
| `services/managed/` | files that ari shares with their owner: installing and removing (`managed_file.blood`), the receipts for that (`receipts.blood`), the settings that ari adds beside its hooks (`settings_keys.blood`), dry runs (`file_view.blood`), the base of a project and of a user (`scope_base.blood`) |
| `services/agents/` | the agents of a repository: what ari knows of each (`presets.blood`), which of them are on the machine (`detect.blood`), adding and removing them (`manage.blood`), and the choice of who works and who reviews (`routing_setup.blood`) |
| `services/doctor/` | what `ari doctor` finds: the shape of a check (`result.blood`), a file for each group of checks, their order and what happens to one that stops (`run.blood`), whether Claude Code keeps a memory of its own (`auto_memory.blood`), and the instructions that keep Claude Code from `AGENTS.md` (`instructions.blood`) |
| `services/install/` | what an installation for a user writes beside the hooks: the skill (`user_skill.blood`), the manifest (`user_manifest.blood`) and the list of directories that ari made (`user_directories.blood`); what an installation in a project knows (`state.blood`), plans (`planner.blood`) and checks at the end (`self_check.blood`), the commands that repeat or undo a step (`commands.blood`), what the flags ask for (`answers.blood`, `setup.blood`), how a plan is carried out (`apply.blood`), what follows from it (`report.blood`, `resume.blood`), and the types of all of them (`types.blood`) |
| `services/uninstall/` | taking away what ari installed: what there is to remove (`plan.blood`), the removal of each target and what a row says about it (`execute.blood`), the hooks, the skill and the manifest of a user (`user.blood`), and what ari keeps for the user (`user_state.blood`) |
| `services/legacy/` | what ari 0.7 left behind: its MCP server in the settings of agents (`mcp.blood`, `toml_block.blood`) and in the file that Claude Code keeps for itself (`claude_state.blood`), its skills (`skills.blood`), and what of it is there (`detect.blood`) |
| `services/setup_check/` | what is wrong with a setup: the checks and their result (`check.blood`), those of a user (`user_probes.blood`) and of a project (`project_probes.blood`), and the few files that they may read (`reader.blood`) |
| `commands/` | a file for each command, and what they share (`shared.blood`, `doctor_render.blood`) |
| `commands/install/` | `ari install` in a project (`install.blood`), its questions (`questions.blood`), what `--check` finds different (`drift.blood`), and the texts: the state (`status_text.blood`), the plan (`plan_text.blood`), the result (`report_text.blood`), and how lines fit into the terminal (`look.blood`); `ari install --scope user` (`install_user.blood`) and its texts (`user_report.blood`); `--presence` of both commands (`install_presence.blood`) |
| `commands/uninstall/` | `ari uninstall` for a project and a user (`uninstall.blood`) and its texts (`report.blood`) |
| `commands/memory/` | `ari note` (`note.blood`), `ari context` (`context.blood`), `ari verify` (`verify.blood`, `verify_render.blood`) and `ari memory` (`memory.blood`): what its options ask for (`modes.blood`), the texts for a person (`render.blood`, `sleep_render.blood`, `import_render.blood`, and `commands/snapshot_render.blood`), and the browser (`browse.blood`, `browse_knowledge.blood`, `browse_tasks.blood`, `browse_format.blood`) |
| `services/trust/` | which commands of a repository a person has trusted: what they are (`subject.blood`), the records (`record.blood`, `repository.blood`), the answer (`status.blood`), the question (`guard.blood`), and trust that goes on after an edit of ari itself (`carry.blood`) |
| `services/decisions/` | what a person decides about a task and signs: the signed text (`payload.blood`), whether signatures are required (`policy.blood`), the settings of git (`git_signing.blood`), signing and checking (`sign.blood`, `verify_signature.blood`), what a signature backs (`backing.blood`), and what commands call (`recording.blood`, `local_check.blood`) |
| `services/presence/` | how a person shows that they are there: the way that counts (`method.blood`), a touch of a security key (`challenge.blood`), Touch ID (`touch_id.blood`), a key press (`terminal.blood`), the question itself (`confirm.blood`), one at a time (`turn.blood`), what a person has chosen (`preference.blood`) and what they let agents start (`agents.blood`), and the service that only the entry point provides (`service.blood`) |
| `services/approvals/` | what a person decides about a task before it is recorded: what agents propose (`proposal_schema.blood`, `proposals.blood`), the codes of decisions (`codes.blood`), the state that a decision is frozen to (`state.blood`), what the person saw (`shown.blood`), recording and rehearsing (`record.blood`); what waits for a person in all working trees: the decisions about one task (`items.blood`), the list (`inbox.blood`), what a person picks from it (`choices.blood`) |
| `services/verify/` | what `ari verify` reads in the history of git: the records and contracts of earlier commits (`record_history.blood`, `stage_contract.blood`), which commits and tasks a run judges (`context.blood`, `selection.blood`, `local.blood`, `commit_paths.blood`), by which rules (`ref_policy.blood`), what the start and the accepted changes of a task froze (`authority.blood`, `base.blood`, `finished_change.blood`), the pack and the configuration for it (`reference.blood`, `stored_gates.blood`), done tasks that went missing (`deleted.blood`), changes to the rules (`config_changes.blood`), the checks that `--replay` runs again (`replay.blood`), and the types of the report (`report.blood`) |
| `services/update/` | whether a newer ari exists: the switches (`enabled.blood`), the question to the registry (`registry.blood`, `check.blood`), what ari remembers of the answer (`cache.blood`) and says about it (`notice.blood`), the child that asks once a day (`refresh.blood`); the package manager that installed ari (`installer.blood`) and the update through it (`apply.blood`); the settings of the program itself (`cli_state.blood`) |
| `services/user/` | the homes of the user and of the agents (`homes.blood`), the marks of an agent and of a run, the clock (`marks.blood`) |
| `testing/` | shared test helpers and the recordings |
| `docs/changes-from-ts.md` | every difference from the TypeScript Ariadne |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

## Unfinished

What the TypeScript Ariadne does and this build does not. Whoever finds a gap writes it down here, and whoever closes it takes the entry out. The section itself stays: checks of closed tasks look for it.

No gap is known: every command of TypeScript is in `ari_commands()` in `cli/commands.blood`, in the same order.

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
- A step of a record takes the record and gives a new one. Steps that keep the output of commands or the text of a person take `redact`, a function from text to text that may fail: pass `without_local_ids`, or `redact_committed` where TypeScript calls `withPrivateRedaction`. There is no default, so that no caller forgets it.
- `BUILTIN_PACKS` is the function `builtin_packs()`. Records hold the hash of the gates of a pack, so no character of a pack may change; `PACK_HASHES` in the tests pins each of them.
- Never change the order of a table of names: refusals list the names in it.
- The tests change valid files at random places and compare what both versions say (`mangled_texts`). The test `corpus:` compares every record, contract and knowledge entry of this repository; its recording holds only hashes, and files that came later are passed over.

## Secrets, private data and local notes

What ari commits must hold no secret, no private data and nothing of a local entry. A miss is the worst error that this code can make. The rules are those of `privacy.ts`, `privacy-rules.ts`, `privacy-values.ts` and `local-echo.ts`.

| TypeScript | Here |
|------------|------|
| `scanPrivacy(text, "commit")` | `scan_privacy(p, text, .Commit)`, `.Import` for texts that a person is about to take over; there is no default |
| `describeFlag(flag)`, `isFlagDescription(text)` | `describe_flag(flag)`, `is_flag_description(text)` |
| `redactPrivate(text)` | `redact_private(p, text)` |
| `localIndex(entries, committed)` | `local_index(e, entries, committed)` |
| `findLocal(text, index, own)` | `find_local(text, index, own)`; `own` is `.None` for `NO_OWN_SOURCE` |
| `localEchoes`, `wholeCopies`, `citedLocalIds` | `.echoes`, `.copies` and `unique_ids(found.cited)` of what `find_local` gives |
| `addedFindings(found, before)`, `redactFound(found)` | `added_findings(found, before)`, `redact_found(found)` |
| `committedRedaction(root)`, a closure | `CommittedRedaction { patterns, index }` with `redact_committed(redaction, text)`; a closure cannot be returned |

The guard of `privacy-guard.ts` stands on them, and everything that ari writes into a commit passes it. `root` is the root of the working tree; `revision` is the commit whose texts a local entry may repeat, and `.None` stands for that of `exemption_revision(root)`: the base of the active task, or `HEAD`.

| TypeScript | Here |
|------------|------|
| `Committable { text, where }` | `Committable { text, place }` |
| `readLocalTier(root, revision?)` | `read_local_tier(root, revision)` |
| `heldLocalTier`, `localTierWith` | `held_local_tier(local, committed, strict)` for a caller that holds the lock, `local_tier_with(..)`; `strict` fails for an entry that cannot be read |
| `committedTexts(root, revision)` | `committed_texts(root, revision)` |
| `requireCommittable(root, texts, revision?)` | `require_committable(root, texts, revision)` |
| `withCommittable(root, texts, revision?)`, which returns a function | `let guard = entry_guard(root, texts, revision)?` before the caller takes locks of its own, then `with_guard(guard) { => write }?` inside them |
| `committedRedaction(root, revision?)` | `committed_redaction(root, revision)`, for `redact_committed` |
| `withheldText(text, tier)` | `withheld_text(text, tier)` |
| `privateDataProblems(texts)` | `private_data_problems(tier.patterns, texts)` |
| `committableMessages(texts, tier)`, `committableFileMessages(path, text, tier)` | `committable_messages(texts, tier)`, `committable_file_messages(path, text, tier)` |
| `localCopyMessages`, `fileCopyMessages` | `local_copy_messages(texts, tier)`, `file_copy_messages(path, text, tier)` |
| `keptIndex(kept, tier)`, `keptCopyMessages(texts, kept)` | `kept_index(kept, tier)`, `kept_copy_messages(texts, kept)` |
| `entryTexts(draft, where, scopeWhere)` | `entry_texts(text, scope, place, scope_place)` |
| `changedAriFileProblems(root, base, changed, except)` | `changed_ari_file_problems(root, base, changed, except)`; `private` is the field `personal` |
| `localDirectory(root)`, `localDirectoryIn(common)`, `localPath`, `localIds` | `local_directory(root)`, `local_directory_in(common)`, `local_path(local, id)`, `local_ids(local)` |
| `listLocalKnowledge`, `readLocalKnowledgeLeniently`, `readLocalEntry` | `list_local_knowledge(local)`, `read_local_leniently(local)`, `read_local_entry(local, id)` |
| `writeLocalEntry`, `rewriteLocalEntry`, `localIdFor(text, taken)` | `write_local_entry(local, entry)`, `rewrite_local_entry(local, entry)`, `local_id_for(text, mut taken)` |
| `withLocalLock`, `withImportLock` | `with_local_lock(local) { => .. }`, `with_import_lock(local) { => .. }` |
| `activeTextBytes`, `requireLocalBudget`, `localFixHint` | `active_text_bytes(entries)`, `require_local_budget(entries, texts, most)`, `local_fix_hint(path)` |
| `readNoteFile(path)`, `readNoteStdin()` | `read_note_file(path)`, `read_note_stdin()` |

- **The guard refuses whenever it cannot look.** A git command, a lock, a directory or a file that fails is a failure of the guard, and so is a signal. Never turn one into "nothing found": no `?? []`, no `exists_at` in front of a read, no catch that does not ask `is_exit` first. `guard_failures_tests.blood` breaks each of them for every way into the guard; add a new way to its `GUARD_ASKS`.
- The guard needs the bundle `Guard`. `LocalWarnings` remembers for a whole command which unreadable entries ari has warned about: `main` provides `LocalWarnings.Once`, and so does a test.
- Read the tier once for a command that checks several texts. The commit is read once for each tier, however many files are checked.
- Build `p = privacy_patterns()` and `e = echo_patterns()` once for each command and pass them on.
- `scan_privacy`, `redact_private`, `redact_committed` and `local_index` fail with `PrivacySearchStopped` when a search gives up. That is a refusal of the text: hand it on, and never catch it to go on as if nothing was found. The message has the length of the line or the id of the entry, and never the text itself.
- Give `CommittedRedaction` `index: .None` in a clone without local entries, never an index of none: that one folds a text with the id of a local entry, which TypeScript leaves as it stands.
- A step of a record takes the redaction as `record_failure(record, attempt, budget) { text => redact_committed(redaction, text)? }`.
- Spans are bytes of the folded text, not of the text that was given. `folded_line` of the scan is NFKC without the characters that nobody sees; `folded_text` of the echo normalises once more, so that a letter and its accent join when a hidden character between them is gone.
- A text without a match keeps every byte. One with a match is written in its folded form, but for the lines of `redact_private` that hold nothing.
- Lines of private keys and runs of characters are found by loops, because a pattern that looks for them takes too many steps in a long text. A new rule must hold for a line of any length: use a loop, or a pattern whose search `privacy: a text of any length` still gets through.
- Never put a sample that looks like a secret into a file in one piece. `samples_tests.blood` marks where it is cut with `·`, and `sample` puts it together; `scripts/privacy-texts.ts` does so with `glued`. Recordings hold digests and hexadecimal digits instead of generated texts. The recordings `echo-cases` and `echo-edges` list the tokens of a text in one piece, so give a key there a prefix that no service uses.
- `scripts/privacy-texts.ts` makes texts with each kind of secret and private data whole, cut, in quotes, over line ends, in look-alikes and in other normal forms, and keys with their lines cut or shifted; `scripts/echo-texts.ts` makes local entries, committed texts and copies of them. `ARIADNE_ROUNDS=<count>` sets how many a recording compares beyond the ones it keeps, and is the seed as well.

## Knowledge and the context of a task

| TypeScript | Here |
|------------|------|
| `rankBm25(query, documents)`, `contentTerms(text)`, `similarity(left, right)` | `rank_bm25(query, documents)`, `content_terms(text)`, `similarity(left, right)` |
| `filterEntries(entries, filter, files)`, `needsFiles(filter)`, `tierOf(entry)` | `filter_entries(entries, filter, files)`, `needs_files(filter)`, `tier_of(id)` |
| `scopesOverlap(left, right, files)` | `area_meets(area, right)` with `let area = scope_area(left, files)` once for all entries |
| `globsMayOverlap(a, b)`, `scopeSpecificity(scope, taskScope)` | `globs_may_overlap(a, b)`, `scope_specificity(scope, scope_globs(task_scope))` |
| `entryDifferences(entries)`, `sameScope(left, right)` | `entry_differences(entries)`, `same_scope(left, right)` |
| `readDraft`, `noteDraft`, `entryFrom(draft, origin)`, `allocateId(draft, taken)`, `archived(entry, by)` | `read_draft`, `note_draft(config, draft)`, `entry_from(draft, id, origin)`, `allocate_id(draft, mut taken)`, `archived_entry(entry, by)` |
| `isProtected(entry)`, `isChangeable(entry)`, `protectedBytes`, `keptBytes`, `budgetFor`, `dateOf`, `splitGlobList` | `is_protected(entry.kind)`, `is_changeable(entry.id)`, and the same names in snake case |
| `createEntry(root, state, draft, origin, { budget, guard })` | `create_entry(root, state, draft, origin, guard, budget)` |
| `addGlobalNote(root, input)`, `addLocalNote(root, input)` | `add_global_note(root, draft)`, `add_local_note(root, draft)` |
| `listEntries`, `searchKnowledge`, `showKnowledge`, `archiveKnowledge` | the same names in snake case; the options are `ListOptions` and `ArchiveOptions` |
| `requireAnyEntry`, `requireEntry`, `requireChangeableEntry`, `requireChangeable`, `rewriteEntry`, `activeSuccessor`, `activeSources`, `repositoryFiles` | the same names in snake case |
| `supersedeEntry(root, id, input, { force })` | `supersede_entry(root, id, SupersedeInput { .. }, force)` gives `SupersedeResult`, with the warnings for the caller to print |
| `withSleepLock`, `writeLedger(state, at, body)`, `pruneLedger(state, keep)`, `changesKnowledge(entry)` | `with_sleep_lock(state) { => .. }`, `write_ledger(state, at, work)`, `prune_ledger(state, keep)`, `changes_knowledge(entry.work)` |
| `carryOutLogged(entry, () => work())` | `carry_out_logged(entry, try { work()? })?` |
| `plannedRetirements`, `plannedCreations`, `commitRetirements` | the same names in snake case |
| `buildContext(root, options)` | `build_context(root, ContextOptions { .. })` gives `ContextPack`, and `context_pack_json(pack)` the document |
| `failureParts(failure, { commandOutput })`, `detailLine`, `summaryLine` | `failure_parts(failure, command_output)`, `detail_line`, `summary_line`, for the prompt of a run too |

- **Never take `std.f64.ln` for a score.** It differs from the logarithm of JavaScript in the last bit for one number in ten, and two entries with the same score then change places. `natural_log` rounds every value correctly.
- A change of an entry runs inside `with_sleep_lock` and reads the entry again there; a new entry takes its id inside `with_knowledge_ids_lock`. A change of more than one file goes through `write_ledger` and `carry_out_logged` first, so that a change that stops half way says how to take it back.
- A caller builds the guard before it takes a lock, and writes through it inside.
- The bytes of a context are part of its contract: agents keep it by its `sha256`. Every length in `layout.blood` is one of bytes, and `footer_reserve` counts on the longest last line that can come out. Change neither without the sweeps of `context_tests.blood`, which ask for the context at one budget after another.
- Text that a person, an agent or a check wrote gets into the context only through `quoted`, `item_text`, `fenced_block`, `code_span` or `one_line`. The story `quoting` has a text for every line end and every start of a block of Markdown.
- The query `memory` does the same steps in a repository for each version and compares the answers, the commands of git and the files of the knowledge, the ledger, the local entries and the journal after each. `StandingClock` and `StandingDate` hold the time still.

## Sleep

| TypeScript | Here |
|------------|------|
| `sleep(root)`, `previewSleep(root)`, `sleepWhenPending(root)` | `run_sleep_pass(root)`, `preview_sleep_pass(root)`, `sleep_when_pending(root)`, which gives nothing when no pass was due |
| `readSleepFacts(root, { candidates })`, `sleepDue(facts)` | `read_sleep_facts(root, with_candidates)`, `sleep_due(facts)`, whose reasons are empty when no pass is due, and `sleep_due_json(facts)` |
| `applyProposal(root, file, { force })`, `previewProposal` | `apply_proposal(root, file, force)`, `preview_proposal(root, file, force)` |
| `undoSleep(root, id)`, `previewUndo(root, id)`, `restoreKnowledge(root, local, id)` | `undo_sleep(root, id)`, `preview_undo(root, id)`, `restore_knowledge(root, local, id)` |
| `readLedger(state)`, `undoneBy(entries)`, `isNoteSupersede(entry)` | `read_ledger(state)` gives `LedgerRecord`, either `.Work` or `.Undo`; `undone_by(records)`, `is_note_supersede(entry.work)` |
| `snapshotOf(bytes)`, `readFileSnapshot(value, path)`, `readSha256` | `snapshot_of(bytes)` gives `FileSnapshot`, which holds the bytes; `read_file_snapshot`, `read_sha256` |
| `candidatesOf`, `doneTasks`, `creditedUses`, `survivorFinder`, `rehearsalWindow` | `candidates_of`, `finished_tasks`, `credited_uses`, `has_survivor`, `measured_tasks(tasks, count)` |
| `contextIds(journal)` | `context_ids(journal)` |

- The documents of `ari memory --sleep --json` come from `views.blood`: `sleep_report_json`, `sleep_preview_json`, `applied_proposal_json`, `proposal_preview_json`, `undo_report_json` and `undo_preview_json`. A caller prints `warnings` on stderr as well.
- `apply_proposal` takes the lock of the ledger, then that of the ids, then that of the local entries, and gives the last two back before it writes to a task, whose lock another ari may hold for long. Keep this order in everything that takes two of them.
- What a proposal says is checked again under these locks, and what it does stands in the ledger before the first file changes. An undo is written down once it is done, since a second undo carries on where the first one stopped.
- A pass, a proposal and an undo read everything before they write anything, and a file that cannot be read stops them. An undo gives back the bytes that the ledger kept, never an entry that ari wrote anew.
- The query `sleep` works like the query `memory` and knows its steps too. It also compares the tasks and the locks, and puts the git commands of a step in order, because TypeScript runs some of them at once. `carry_out_steps` prepares a project for a test with the same steps.

## Snapshots and the import of a memory

| TypeScript | Here |
|------------|------|
| `saveSnapshot(root, { task, reason, trigger })` | `save_snapshot(root, SnapshotOptions { task, reason, trigger })`; `saved` is false when the newest snapshot of the task holds the same plan |
| `snapshotAutomatically(root, task, trigger)` | `snapshot_automatically(root, task, trigger)`, which gives an id, a warning or neither, and fails only when a signal ends ari |
| `restoreSnapshot(root, id, { dryRun })` | `restore_snapshot(root, id, dry_run)`; `restore_notice(report)` is the line for a person |
| `listSnapshots(root, { task })`, `showSnapshot(root, id)` | `list_snapshots(root, task)`, `show_snapshot(root, id)` |
| `readSnapshots(state)`, `readSnapshot(state, id)`, `parseSnapshotEntry` | `read_snapshots(state)` gives `SnapshotHistory { entries, unreadable }`; `read_snapshot(state, id)`, `parse_snapshot_entry` |
| `importContext(root, environment, cwd)` | `import_context(root, cwd)`; the environment is the one of the process |
| `importCandidates(context, from)`, `applyImport`, `previewImport` | `import_candidates(context, from)`, `apply_import(context, file, from)`, `preview_import(context, file, from)` |
| `undoImport(context, id)`, `previewImportUndo` | `undo_import(context, id)`, `preview_import_undo(context, id)` |
| `pendingImport(root, environment)`, `importHint(input, off)` | `pending_import(root, cwd, capped)`, `import_hint(context, capped, off)`; with `capped` both fail with the tag `ImportReadCap` instead of reading more than a hint is worth |
| `importHintLines(pending)` | `import_hint_lines(pending)` |
| `readImportLedger(local)`, `liveImports(entries)`, `undoneImports(entries)` | `read_import_ledger(local)`, `live_imports(records)`, `undone_imports(records)` |
| `locateClaudeMemory(input)`, `scanMemoryDirectory(directory)` | `locate_claude_memory(context, from)`, `scan_memory_directory(directory)` |
| `autoMemoryDecisionAt`, `installDecides`, `checkAutoMemory` | `auto_memory_decision_at(root, checkout)`, `install_decides(decision)`, `check_auto_memory(root)` |

- The documents of the commands come from `saved_snapshot_json`, `restore_report_json`, `snapshot_listing_json`, `snapshot_view_json`, `import_candidates_json`, `applied_import_json` and `undone_import_json`. A caller prints `warnings` on stderr as well.
- A hint that fails is no hint of nothing: a caller that must go on shows no hint, or says why there is none, but never says that all files were decided about.
- `apply_import` takes the lock of the imports, then that of the ids, then that of the local entries; an undo takes that of the sleep ledger behind the first. What a proposal says is checked before ari waits and again under the locks, with the files read anew.
- What an import creates stands in its ledger before the first file is written, so an import that stops half way fails with the tag `ImportInterrupted` and can be undone. A restore writes its entry of the history afterwards, like TypeScript.
- Everything that Claude Code keeps lies in the home of a person. The steps of the query `import` go through `import_act`, which calls `require_own_home` before each of them, and the script does the same with `requireOwnHome`. Call neither `locate_claude_memory` nor `auto_memory_decision_at` in a test without it.
- The query `snapshots` works like the query `sleep` and knows its steps too, and the query `import` knows those of both. In the steps of `import`, `<home>` and `<project>` stand for the home and for the name that Claude Code gives the project.

## The commands note, context and memory

| TypeScript | Here |
|------------|------|
| `note`, `context`, `memory`: name, options, operands, examples | `note_command()`, `context_command()`, `memory_command()`, each a `clikit.CommandDoc` |
| `run` of `note.ts` | `run_note(NoteFlags { file, force, global, kind, local, scope, stdin, supersedes }, words)` |
| `run` of `context.ts` | `run_context(id, budget)`; the budget is the number as it was parsed |
| `run` of `memory.ts` | `run_memory(MemoryFlags { .. }, operands, json)` |
| `memoryRequest(flags, operands, { json })` | `memory_request(flags, operands, json)` gives a `MemoryRequest`, or the usage error of a combination that ari does not take |
| `browseMemory(root)` | `browse_memory(root)` |
| `renderEntries`, `renderSearch`, `renderEntry`, `renderArchived`, `renderUnarchived` | the same names in snake case |
| `renderReport`, `renderDue`, `renderApplied`, `renderUndone` | `render_sleep` and `render_sleep_preview`, `render_due` and `render_not_due`, `render_proposal` and `render_proposal_preview`, `render_sleep_undo(report, dry_run)` |
| `renderCandidates`, `renderImportApplied`, `renderImportUndone` | `render_import_candidates`, `render_import`, `render_import_undo` |
| `renderSave`, `renderListing`, `renderView`, `renderRestore` | `render_saved_snapshot`, `render_snapshots`, `render_snapshot`, `render_restore` |
| `renderNotesListing`, `renderTaskNotes` | `render_notes_listing(listing)`, `render_task_notes(notes)`, over what `task_notes_listing` and `task_notes` of `services/workflow/` give |

- Each `run_` function gives a `clikit.Outcome`. In JSON mode the program writes `doc`, otherwise `text` with a line break behind it, or as it is when `raw` is set. Failures are for `clikit.report_fault`.
- `run_memory` needs `clikit.Console`: `answered` provides `JsonConsole` when stdout is kept for a document. On a terminal the list writes itself, because the pointer to the browser comes on stderr behind it.
- `memory_request` decides before anything is read. A new mode or option belongs into `MEMORY_MODES`, into `memory_command()` and into the query `memory-requests`, whose live run asks every set of options.
- **Only people run `ari memory --restore`.** It refuses inside of an `ari run`, as do `--superseded-by` and `ari note --supersedes`. A test runs it only in a fixture with a home of its own. The browser neither offers nor names it.
- The browser archives a constraint or a decision only after a yes, and the pointer starts on No. Escape goes back by one question. `guarded` shows why something failed and goes on; a signal and a fault of ari itself end the browser. One `BrowseSession` goes through all lists, because the filter that a person sets in one of them, or that the view of a task sets, holds in the others.
- The query `memory-commands` works like the query `import` and knows its steps too. Its step `ari` runs a command line, for example `["ari",{},"memory","--all","--json"]`: `in` names another working tree, `env` sets variables and `tty` puts a terminal on the standard streams. Its step `browse` gives a list of answers to the browser: a number that every question can take, the start of a label, a text, `null` for Escape, or an object that removes the file `gone` first. `as_commands` turns steps of the services into command lines, so every story of the services runs through the commands as well.
- `ScriptedSeat` is a person at a terminal: it reads each question from what `clikit` draws and types the keys of the answer. One test opens the browser at a real terminal, through the act `browse` of the helper program.

## Waits and signals

TypeScript registers a clean-up for a signal in 15 places, and some of them run git or remove a worktree, which a signal handler cannot do. Here no handler does anything: `main` holds SIGHUP, SIGINT and SIGTERM back with `Interrupts.Live`, every wait hears them, and the clean-ups run on the ordinary way out.

- **Every blocking wait goes through `platform/`**: `run_program`, `run_command` and `run_git` for a child, `with_lock` for a lock, `pause(ms)` for a moment, `read_input(most)` for the standard input, `Interrupts.wait(ns)` in a loop of your own. `scripts/waits.test.ts` refuses `Clock.sleep`, `Process.run`, `spawn_io` and the like anywhere else. A question to a person goes through `clikit.Console`, whose failure for a signal has the same tag; the watcher of ari hears that signal as well.
- **`launch` in `platform/launch.blood` starts every program**, and it never gives the system a relative path: some versions of macOS look one up from the directory of the program, others from that of ari. `/usr/bin/env` runs a relative program from its own directory, so that it still sees the name that it was given. A program that the system would refuse, or whose name holds a `=`, gets its whole path instead.
- The wait that a signal arrives in fails with the tag `clikit.SIGNAL_TAG`, and every later wait, child and lock fails at once in the same way. So a caller that swallows the failure cannot go on to write a record. `exec` then ends with 129, 130 or 143, whatever the command made of it, and writes nothing about it.
- **Clean up with `defer` or `errdefer`** in the line after the resource was taken. There is no gap in which a signal could leave it behind. A child that runs when the signal arrives is told to end, has two seconds, is killed then, and has ended before the clean-ups run.
- A clean-up that waits itself, such as `git worktree remove`, runs inside `provide { Interrupts.Unheard } { .. }`: it hears nothing, so it must be short.
- **A failure of a wait is never an answer.** Code that ports `if (!(error instanceof Exit)) throw error` writes `if !is_exit(f) { fail f }`, and code that turns any error into an outcome asks `is_interruption(f)` first. A `?? fallback` behind a call that waits is a mistake, except in a clean-up.
- A loop that works for long without a wait calls `stop_if_interrupted()?` now and then.
- `provide { Interrupts.Until(deadline) } { .. }` ends every wait inside with the tag `LATE_TAG` once the monotonic clock passes `deadline`, as `stopGitProcesses` does for the time limit of a hook. `is_interruption` is true for it too.
- Tests provide `Interrupts.Unheard`, or `Interrupts.Live` and send the signal to themselves. `testing/helper.blood` is a program of its own for tests that need other processes; `testing/background_tests.blood` starts it.

| TypeScript | Here |
|------------|------|
| `onInterrupt(cleanUp)`, `haltIfInterrupted()`, `haltIfSignalled(code)` | `defer`, `stop_if_interrupted()?`, nothing: `run_program` waits for the signal that ended its child |
| `Bun.spawn`, `Bun.spawnSync` | `run_program(Program { argv, cwd, vars, bare, input, limit_ms, apart })` gives `Ran { exit, stdout, stderr, timed_out }`, with `exit_number(exit)` and `decoded(bytes)`; `output_of(p)` when only a success matters; `start_child`, `look_at` and `stop_child` for a loop of your own |
| `runCommand(command, { cwd, timeoutSeconds })` | `run_command(command, cwd, seconds)` gives `CommandOutcome`; `command_passed`, `command_failed`, `command_killed`, `command_unrunnable`, `text_tail`, `lines_tail` |
| `signalGroup`, `groupAlive`, `processAlive` | `signal_group(leader, sig)`, `group_alive(leader)`, `process_alive(pid)` |
| `startToken`, `stableStartToken`, `currentProcess`, `ownerAlive`, `groupState`, `stopProvenGroup`, `processSpace` | the same names in snake case; `ProcessIdentity`, `GroupIdentity`, `GroupState` |
| `withLock`, `withLockWhile`, `withRecordLock`, `withLockNow` | `with_lock(path, subject) { => .. }`, `with_record_lock(path, id) { => .. }`, `with_lock_now(path, held, unusable) { => .. }` |

- `needs { Programs }` stands for all that running a program takes, `needs { Store }` for that and writing files, `needs { UserPlaces }` for finding the homes.
- A program is looked up in the absolute entries of `PATH` only and started by its absolute path. Its environment is that of ari with `vars` changed; `without_git_location()` takes the place of a repository out of it. Tests change the environment with `std.sys.Env.Fixed`.
- A lock names its holder by number and start, never by age, and the protocol is that of cli-core's `file-lock.ts`, so both versions exclude each other. `with_lock` twice on one path in one process waits for itself.
- `run_program` and the lock were written after `platform/child.blood` and `services/lock_file.blood` of hydra, whose lock also carries a `flock` that TypeScript would not understand, and `file_mode.blood` was taken over from argus. They move to `clikit` with the other shared code.

## Files, git and the store

| TypeScript | Here |
|------------|------|
| `join`, `resolve(base, p)`, `normalize`, `dirname`, `basename(p, ext)` | `join_path`, `resolve_path(base, p)`, `normal_path`, `dir_name`, `base_name(p, ext)` |
| `existsSync`, `entryAt`, `targetAt`, `throughLink`, `realpathSync` | `exists_at`, `entry_at`, `target_at`, `through_link`, `real_path` |
| `readFileSync(p, "utf8")`, `readFileSync(p)`, `readdirSync` | `read_file`, `read_bytes`, `names_in` (nothing for a missing directory) |
| `mkdirSync(p, { recursive, mode })`, `rmSync(p, { force })`, `chmodSync` | `make_dirs(p, mode)`, `remove_file`, `change_mode` |
| `writeAtomically`, `writeFileAtomically(p, text, { mode, durable })`, `writeExclusively` | `write_atomically`, `write_file_atomically(p, bytes, AtomicWrite { .. })`, `write_exclusively(p, bytes, exists, mode)` |
| `restrictDirectory`, `appendPrivately` | `restrict_directory`, `append_privately` |
| `mkdtempSync(join(tmpdir(), prefix))` | `make_temporary(prefix)?`, then `defer remove_temporary(directory)` |
| `new Exit(message, hint)`, `new Error(message)`, `error instanceof Exit` | `exit_fault(message, hint)`, `plain_fault(message)`, `is_exit(f)` |
| `runGit(cwd, args, { env, allowedExitCodes, stdin })` | `run_git(cwd, args, GitOptions { vars, allowed, input })` gives `GitOutput { exit_code, stdout, stderr }`; `git_bytes`, `git_errors`, `split_nul` |
| `runGitWithoutHooks`, `copyGit(settings)` | `run_git_by(without_hooks(), ..)`, `run_git_by(GitRunner { settings, vars }, ..)` |
| `repositoryRoot`, `gitPath`, `commonGitPath`, `commonDirectory`, `isIgnored`, `ignoredByRules`, `headCommit`, `gitUserName`, `gitConfigEntry`, `resolveCommit`, `mergeBase`, `unpushedBoundary` | the same names in snake case |
| `changedFilesSince`, `changedFilesBetween`, `treeHash`, `fileHashes`, `hiddenFiles`, `treeBlobs`, `treeEntries`, `matchingBlobs`, `checkoutHash`, `readBlobs` | the same names in snake case; `tree_hash_by(runner, ..)` for a runner of your own |
| `worktreeRoots`, `mainCheckoutOf` of `repo.ts` and of `git-locations.ts` | `listed_worktrees(root)`, `main_checkout(common, root)`, and `worktree_roots(repository)`, `main_checkout_of(repository)` |
| `gitLocations(root, read)`, `repositoryDirectory`, `readPointer` | `git_locations(root)` or `git_locations_by(root) { path => .. }`, `repository_directory`, `read_pointer` |
| `readConfig`, `readTask`, `listTasks`, `readRecord`, `updateRecord`, `createTaskFiles`, `takenTaskIds` | `read_ari_config`, `read_task`, `list_tasks` or `list_tasks_of`, `read_task_record`, `update_record(root, state, id) { record => .. }`, `create_task_files`, `taken_task_ids` |
| `listProjectPacks`, `readProjectPack`, `listKnowledge`, `writeKnowledgeEntry`, `withKnowledgeIdsLock` | the same names in snake case |
| `stateDirectory`, `claimLockPath`, `readActive`, `writeActive`, `clearActive`, `appendJournal`, `removeJournal` | the same names in snake case |
| `isAriStatePath`, `isAriConfigPath`, `scopedPaths`, `strayAriPaths`, `holdsAriState`, `designArtifacts`, `outsideAri` | the same names in snake case |
| `userHome(env)`, `claudeHome(env)`, `userState(env)` and the other homes; `homeDirectory`, `accountHome` | `user_home()`, `claude_home()`, `user_state()`, ..; `home_directory()`, `account_home()`; the environment is always `std.sys.Env` |
| `agentVariable`, `insideRun`, `systemClock` | `agent_variable()`, `inside_run()`, `iso_now()` |

- **Never write or remove with `std.sys.Fs` directly.** Its `write` gives a new file to the user alone, where Node leaves that to the umask, and its `remove` deletes an empty directory, where Node refuses. `scripts/waits.test.ts` holds this rule too.
- Take the functions of `domain/files/paths.blood` and never `std.path`, whose `join` lets an absolute second path win.
- Compare two paths, or look one up, only after `real_path` or `canonical_path`. They give the spelling of the file system (`platform/spelling.blood`): macOS finds a file by a name in another case, too, and a guard that compares the text would let it pass. They list every directory on the way, about 1 ms for a path of 18 names. A question about more than one path makes one `KnownPlaces` (`platform/known_places.blood`) and asks `known_place(mut known, path)` or `known_real_path(mut known, path)`, which give the same answers and list no directory twice. It lasts for that question only, because files change between two of them; a `ProjectFinder` has its own in `finder.known`. `path: known places` counts the listings. Their tests probe the file system and have a recording for each kind.
- A failure of a file reads as Node writes it (`ENOENT: no such file or directory, open '<path>'`), because some of these texts end up in records and messages.
- `GitOptions.allowed` without an entry means only exit code 0. The working directory of git is always given.
- The tests of git ask both versions the same questions about small repositories that shell scripts build, and a `git` in front of the search path writes down each command, so both must also run the same ones. Add a repository to `git_scenarios()` for a new question.
- The tests of the store let both versions do the same steps and compare the answers and every file. Add a step to `STORE_STORY` and to both sides of the query `store` for a new operation.

## Journal, history, settings files and commands

| TypeScript | Here |
|------------|------|
| `journalTail(state, id, count)`, `journalBatches(state, id)` | `journal_tail(state, id, count)`, `each_journal_batch(state, id) { events => .. }` |
| `isTimestampId`, `compareTimestampIds`, `nextTimestampId(at, taken)`, `nextTimestampIdAfter(at, newest, taken)`, `timestampedFiles` | the same names in snake case, `taken` as a closure behind the call |
| `statusAt`, `fileAt`, `hasCommit`, `parentOf`, `isAncestor`, `commonAncestor`, `commitsBetween`, `isShallow` | the same names in snake case; the status is the value of the record, or none |
| `editJson(text, value)`, `withoutComments(text)` | `edit_json(text, value)`, `without_json_comments(text)` |
| `settingsText`, `readJsonObject`, `parseJsonObject`, `jsonObjectText`, `writeJsonObject`, `writeSettings`, `plannedAction` | the same names in snake case; `InstallAction` with the table `INSTALL_ACTIONS` |
| `readState(path, read, fallback)` | `read_state(path)` gives the value or none; give the fallback for a value that does not pass the reader too |
| `writeAtomically` of `settings-file.ts`, `canonicalPath` | `write_through_links(path, bytes, mode)`, `canonical_path(path)` |
| `pass`, `warn`, `fail`, `fromInstallCheck`, `countChecks` of `doctor/result.ts` | `doctor_pass`, `doctor_warn`, `doctor_fail`, `doctor_check_of(check, hint)`, `doctor_counts`, and `doctor_check_json` for the document |
| `visibleLine`, `quote` of `doctor/result.ts` | `visible_line`, `shell_quoted` |
| `projectRoot`, `warned`, `commaList`, `optionalText`, `modelOption` | `project_root()`, `write_warnings(warnings)`, `comma_list`, `optional_text`, `model_option` |
| `requireOutsideRun(action, hint)`, `requireTerminal(command, verb, gerund)`, `renderGates` | `require_outside_run(action, hint)`, `require_terminal(command, verb, gerund)`, `render_gates` |

- **Change a file that a person also writes through `edit_json` only**, or through `write_json_object`, which calls it. It keeps comments, layout, order and line ends, and gives an unchanged value back byte for byte, which is what makes an installation undo itself. Never write such a file with `compact_json` or `clikit.pretty`.
- `write_through_links` follows a link to the file that it names, also when nothing stands there yet; `write_atomically` of the store replaces the link.
- The tests of `edit_json` write values as a person might (`untidy`), change them at random places and compare the edits. Add a file that went wrong to `PINNED_EDITS`.

## Gates

| TypeScript | Here |
|------------|------|
| `designTemplate(title, required)`, `designReport(reading)` | `design_template(title, required)`, `design_report(DesignReading { .. })`; `requirements` are the fields `sections` and `traceable` |
| `classifyStage`, `gateClass`, `escalationOf`, `escalationQuestion`, `unavailableProblems`, `isWaiting`, `holdsWaitingResult`, `approvalsSinceWait`, `notesSinceWait`, `waitingInstruction`, `questionDetail` | the same names in snake case, with the enums `StageClass` and `GateClass` |
| `reviewSummary(agent, kind)`, `reviewSummaryKind`, `reviewSummaryAgent`, `ariFilesHeld(count, held)` | the same names in snake case, with the enums `ReviewSummaryKind` and `AriFileHeld` |
| `reviewLimit(config, agent)`, `reviewLimitDetail` | `review_limit(config, agent)`, `review_limit_detail`; the agent is a `ReviewLimitAgent { name, timeout_seconds }` or none |
| `nextAction(input)`, `startableTasks(tasks, candidates)` | `next_action(NextInput { .. })`, `startable_tasks(tasks, candidates)`, and `next_action_json` for the document |
| `gateResult(gate, ok, summary, details, checks)` | `GateResult { gate, ok, summary, details, checks }` |
| `runSpecs(specs, expect, cwd, progress)` | `run_specs(specs, expect, cwd, label)`; `command_specs(checks)` makes the commands of a contract |
| `runConfigSpecs(trust, action, ..)` | ask for trust, then `run_specs` |
| `announcedProgress(label, notify)`, `QUIET_PROGRESS`, `Notify` | the label of `run_specs`, `.None` for silence, and the service `Progress`: a command that has somewhere to write provides a layer of it, every other one `Progress.Quiet` |
| `checkRun`, `describeCheck`, `failingChecks`, `checkEvidence` | the same names in snake case, and `check_run_json` |
| `withBaseWorktree(root, base, use, settings)` | `with_base_worktree(root, base, settings) { directory => .. }` |
| `evaluateRegression(input)` | `evaluate_regression(RegressionInput { .. }) { action => .. }`, where the closure fails when nobody trusts the configuration (`requireTrustedConfig`) |
| `artifactResult({ .., tier })`, `workingArtifact`, `textArtifact`, `isStructured` | `artifact_result(ArtifactInput { .. }) { text => .. }`, where the closure gives what must not be committed (`committableFileMessages`) and `[]` stands for `tier: null`; the others have the same names in snake case, and `artifact_gate(gate)` gives the `ArtifactGate` of a `Gate` |
| `scaffoldDesigns(root, pack, id, title)` | `scaffold_designs(root, pack, id, title)` |

- **A gate that could not run has not passed.** `CheckEvidence.ok` comes from `check_evidence` alone: a command that was killed, ran out of time or could not start is neither the pass nor the failure that a stage expects. A failure of a wait is no evidence at all and goes on to the caller.
- **The worktree of a base commit goes on every path.** `with_base_worktree` takes it away after a result, after a failure and after a signal, under `Interrupts.Unheard`. It touches what git keeps for a worktree only when that names the very directory that it made. Never add or remove a worktree in another way.
- The regression gate copies the changed test files into that worktree. A link on the way there is replaced by a directory first, so that nothing is written outside of it.
- `needs { Gates }` stands for all that evaluating a gate takes.
- A course in `regression_courses()` is a repository, a gate and the environment; both versions run it, and the recording holds the result, the messages, every git command and what is left. Its commands print what they find, so the output tells how the worktree looked.

## Reviews

A reviewer is an agent that reads a change which may be hostile. It works in a copy of the change that brings no settings, instructions or programs of the change with it.

| TypeScript | Here |
|------------|------|
| `reviewTask(root, options)` | `review_task(root, ReviewOptions { .. })` gives `ReviewReport { task, stage, outcome }`; what `notify` hears goes to `Progress` |
| `runReview(target, agent, ledger)`, `agentReviewGate` | `run_review(ReviewTarget { .. }, agent, mut ledger)`, `agent_review_gate(input, stage, mut ledger)` |
| `storedReview` | `stored_review(root, task, stage, reviewer)` |
| `commands/review.ts` | `review_command()` and `run_review_command(asked)` in `commands/review.blood`, with `asked_review_options` in `commands/options.blood`; `review_report_json(report)` gives the document, `render_review(report)` the text; exit code 1 unless `report.outcome.ok` |
| `collectArgusEvidence`, `summarise`, `argusLines` | `collect_argus_evidence(ArgusQuestion { .. })`, `argus_summary(found, section, sending)`, `argus_lines(summary)` |
| `sendVerdicts`, `startArgus` | `send_verdicts(VerdictsRequest { .. })`, `start_argus(context, step, argv, seconds)` |
| `importedPaths(text)` | `imported_paths(text)` |
| `requireCopyOutside(root)` | `require_copy_outside(root)` |
| `snapshotCommit(root, tree, base, id)` | `review_snapshot(root, ReviewedTree { tree, base, id })` |
| the copy that `run.ts` prepares, uses and compares | `with_review_copy(root, base, snapshot) { directory => .. }` gives whether the copy changed; the closure keeps the result of the reviewer in a variable of its caller |
| `copySettings`, `settingArguments`, `copyGit`, `withholdAgentConfig`, `withIsolatedRepository` | the same names in snake case; only `with_review_copy` calls them |
| `isLauncher`, `changedManifests` | `is_launcher(rules, path, link)` with `launcher_rules(manifests)`, `changed_manifests(git, directory, changes)` |
| `reviewPrompt(input)`, `peopleAnswers(history)` | `review_prompt(ReviewPromptInput { .. })` gives `ReviewPrompt { prompt, argus }`, `people_answers(history)` |
| `parseVerdict(output, extraKeys)` | `parse_verdict(output, extra_keys)` gives `ParsedVerdict`: `.Read { verdict, extras }` or `.Unread(problem)` |
| `blockingFindings`, `describeFinding` | the same names in snake case |
| `readArgusOutput(stdout, changed)`, `singleLine(text, limit)` | `read_argus_output(stdout, changed)` gives `ArgusReading`: `.Report`, `.Failure(message)` or `.Invalid`; `single_line(text, limit)` |
| `argusSection(candidates, maxBytes)` | `argus_section(candidates, max_bytes)` |
| `readAnswers(value, offered)`, `offeredIds`, `readOffer` | `read_answers(value, offered)`, `offered_ids(candidates, included)`, and `read_offer(snapshot, candidates, location)`, which fails with `ArgusUnusable { why }` where TypeScript returns a text |
| `locateArgusConfig`, `requireQuietState`, `watchedTree`, `requireUnchangedTree(root, before, doing)` | the same names in snake case; the first fails with `ArgusUnusable`, and `doing` is always given |

- **What cannot be read is no verdict.** `.Unread`, `.Invalid`, `.Failure` and `ArgusUnusable` say why; none of them is a pass, and a caller must not turn one into an empty list of findings.
- **The copy leaves out more rather than less.** A manifest that ari cannot read counts as changed, and a name that is not UTF-8 stops the review, because ari could neither judge nor rename it. A new name of a settings file, of an instruction or of a launcher goes into the tables of `domain/review/copy_names.blood` and `launchers.blood`, folded by `fold_name`.
- `with_review_copy` takes the copy, its worktree and its entry in the repository away on every path, as `with_base_worktree` does. The reviewer sees a repository of its own that reads the objects of the real one, so nothing that it does with git reaches a ref or a setting of the user.
- After a signal `with_review_copy` fails, also when the reviewer had finished: its caller has nothing to record.
- **Argus never decides.** Without its evidence the review goes on with a warning, and it fails with `ArgusUnavailable` only when a person asked for argus by a flag. Candidates and answers change neither the verdict nor the findings. An argus that touches the working tree ends the review.
- The answers go to argus in a file of the user alone, in a temporary directory that is gone afterwards, and only when the review ended cleanly. `send_verdicts` gives `.None` when argus was not to hear of any.
- A verdict of `fail` stands for the gate until the tree, the command of the reviewer, the stage or the history of the task changes. `review_task` always asks the reviewer.
- `run_review` hands the ledger to `note_recorded` after the reviewer, also when the reviewer failed to start or ran out of time.
- The stories in `review_runs_tests.blood` and `review_argus_runs_tests.blood` start a stand-in reviewer and a stand-in argus. Both are shell scripts that do what files below `.git` say, so a step changes their answer without changing the configuration and its trust. `review_steps_of` explains the short forms of the steps.
- `ari review` stores no verdict: only the gate of `ari done` does. `commands/review_tests.blood` compares its command lines with the same stand-ins, and the released program with a signal in the middle of a review.
- A course in `copy_courses()` is a repository and a change of it; both versions make the copy, and the recording holds its files, its tree, every git command and what is left. `thrown_copies` makes more of them. Those that are recorded have no names that differ in case or normal form only, because a file system may know the difference or not; `ARIADNE_ROUNDS=<count>` compares more, with such names.

## Workflow

| TypeScript | Here |
|------------|------|
| `evaluateStage(input, ledger)` | `evaluate_stage(StageInput { root, task, pack, config }, mut ledger)`; the ledger is an `Option`, and a review writes down in it that it started |
| `scopedTestHashes`, `reviewedState`, `hashDifferences` | the same names in snake case |
| `createTask`, `readyTask`, `blockTask`, `resolveTask`, `approveStage`, `amendTask`, `noteOnTask`, `frozenInputsChanged`, `showTask` | the same names in snake case, without the clock; `create_task` takes `CreateOptions`, `amend_task` takes `AmendOptions { onto, signing }`; for `signing` see the [decisions](#decisions) |
| `startTask(root, id)`, `startDraftTask(root, id)` | `start_task(root, id)`, `start_draft_task(root, id)` give `StartedTask { task, next }`, then `started_task_json` |
| `nextActionFor(root)` | `next_action_for(root)`, which only reads |
| `checkActive(root, ledger)`, `completeStage(root, options, ledger)` | `check_active(root, mut ledger)`, `complete_stage(root, CompletionOptions { task, success_only }, mut ledger)` |
| `listTasks(root, filter)` | `tasks_matching(root, TaskFilter { .. })` |
| `taskNotesListing(root)`, `taskNotes(root, id)` of `services/task-notes.ts` | `task_notes_listing(root)`, `task_notes(root, id)`, then `task_notes_listing_json`, `task_notes_json`. Notes, status, pack and used entries stand in `task` of a row and of the notes, so read them there; the place of a note is its number, and `unpromoted_notes(record)` counts those that are no entry yet |
| `requireDoneChange` of `services/done-amendment.ts` | `require_done_change(root, config, task, contract_text)` |
| `newTaskDocument`, `readyDocument`, `blockDocument`, `listDocument`, `viewDocument`, `checkDocument` | the function that gives the result, then `created_task_json`, `ready_task_json`, `blocked_task_json`, `task_list_json`, `task_view_json`, `stage_check_json` |
| `finishStage(root, options)`, `doneDocument(root)` | `finish_stage(root, options, mut ledger)`, `done_document(root)` give `FinishedStage { completion, snapshot }`, then `completed_stage_json(completion, snapshot)`; the warnings of both stand in `completion.warnings` |
| `noteDocument(root, input, readText)` | `note_document(root, NoteInput { .. }) { => .. }`, then `note_document_json`; name the failure of a closure that cannot fail: `note_document<clikit.Fault>` |
| `contextDocument`, `parseStatuses` | `context_document(root, id, budget)`, then `context_pack_json`; `parse_statuses(values)` |

- `Workflow` is the bundle of all that changing a task takes. A caller writes `needs { Workflow }`, so that a new service in it changes no other part. What only reads asks for `Programs`, and `context_document` for `FileMode` too, because it writes to the journal.
- A stage that did not pass is `!check.ok` or `!is_completed(outcome)`, and the command turns it into its exit code. `CompletionOutcome.Unavailable` and `CompletionOutcome.Waiting` are not failures of the task and cost no attempt.
- **An interrupted wait is no outcome.** It fails, and nothing is recorded. Evaluating the gates takes long, so `complete_stage` asks `stop_if_interrupted()` once more before it writes.
- **The record is read again under its lock.** What a person decided while the gates ran stays: the result of the gates goes into the record as it is then, and is refused when what the gates judged has changed.
- The ledger is a parameter of its own and `mut`, because `run-loop` reads afterwards which reviews started. `check_document` takes it from the environment; give `.None` where no run is involved.
- **An answer keeps its question.** `resolve_task` writes the decision `<question>`, an empty line and `Answer: <answer>` (`answer_entry.blood`), so its id comes from the words of the question. What nobody sees in the question is written out as `\u001b`, and private data and local knowledge are taken out of it. `knowledge.maxEntryBytes` counts the answer only, because a person cannot shorten what an agent asked, so an entry can be longer than that limit; nothing checks it when an entry is read.
- An active decision of the task that holds the same question and answer already stays the only one, and one that holds only the answer, as earlier versions wrote it, gets the question and keeps its id. **Another answer to the same question becomes an entry of its own**, and both are active: ari cannot tell whether the second one replaces the first or adds to it. A person archives the old one with `ari memory <old> --archive --superseded-by <new>`.
- The recorder gives TypeScript the text that Blood writes for an answer (`scripts/reference-answers.ts`), so that the stories can go on comparing everything else.
- The clock is always `std.sys.Clock`, there is no parameter for it. A test sets it with a layer.
- Expected failures that a caller tells apart have a tag: `FrozenGatesChanged`, `TaskHeldElsewhere`, `TaskDoneOnBranch`, `PointerNotRestored`, `TreeChangedDuringGates` and `UnwritableScope`. Compare with the constant, `f.tag == FROZEN_GATES_CHANGED`, never with a text.
- Checks that were just evaluated are printed in the order in which TypeScript puts them together, those of a record in the order of their names. `evaluated_gates_json` does the first, `gate_results_json` the second.
- A story is a list of steps, `["approveStage","one","Ada",false]`, that both versions carry out in a repository of their own (`scripts/reference-tasks.ts`, `task_lines`). After each step it compares the answer or the refusal and every file under `.ari/` and in the state directory. `task_steps_of` reads the short forms, `StoryKind.Commands` compares the git commands too, `["in","other"]` goes on in the worktree `other` beside the repository and `["in",null]` back in the repository, and `.git/meddle` with `.git/meddle.when` changes something while ari works. Durations are settled to 0 on both sides.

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
- `working_signers` and `signers_at`, which read the file from the disk and from git, are part of the [decisions](#decisions).
- The tests make a key with `ssh-keygen` in a temporary directory. Its signature differs in each run, so a recording keeps only what does not depend on the key.

## Shell commands

| TypeScript | Here |
|------------|------|
| `shellCommands(text)`, `everyCommand(text)` | `shell_commands(text)`, `shell_every_command(text)?` give `ShellCommand`s |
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
| `shellSteps(commands, cwd)` | `shell_steps(mut known, commands, cwd)?` gives `ShellSteps { directory, bases, steps }` |
| `placeCommands(commands, startAt(cwd, roots))`, `childNames(from, assigned, inherits)` | `place_shell_commands(mut placer, commands, shell_start(cwd))?` with one `ShellPlacer { roots }` for everything on a command line, `shell_child_names(..)` |
| `ariName(path, globs)` | `shell_ari_name(path, globs)` gives `ShellAriName { prefix, suffix, loose }` |
| `commandLines(text)` of home-guard.ts | `shell_command_lines_in(text)?` |
| `shellDecision(projects, command, cwd)` | `shell_decision(mut finder, command, cwd)?` |
| `editProblem(projects, path)`, `writeProblems(projects, targets)` | `edit_problem(mut finder, path)?`, `write_problems(mut finder, targets)?` |
| `homeProblem(projects, path)`, `homeShellProblem(projects, text, cwd)` | `home_problem(mut finder, path)?`, `home_shell_problem(mut finder, text, cwd)?` |
| `mentionOf(..)`, `mentionReason(..)` | `mention_of(mut finder, commands, query, writer)?`, `mention_reason(mention, writer)` |

- The hook decides by these words which commands it stops, so a word that is split in another way is a hole. Compare each change on generated lines with `ARIADNE_ROUNDS=100000 sh ariadne/scripts/record.sh <checkout> -k shell:`; more than 60,000 rounds also compare every line of four signs. `<checkout>` needs the corrected `shell-braces.ts`, which came after ariadne 0.18.0: the one before it counts some sequences for ever, so the query refuses it.
- The order of the rules in `shell_token` is the order of the alternatives in the pattern `TOKEN` of shell-words.ts.
- An agent writes these lines. Read each text once, call nothing that calls itself for each level, and work out for the whole list what every command asks for: a hook that is slow on a long line may be ended before it answers. `shell_every_command` reads each level again for the one above it, so it refuses more than 1,000 levels and stops when `Interrupts.Until` says that the time is over. The hook turns that failure into its answer that it could not check the command; never go on with the commands read so far.
- `ShellPlaced.names` holds only the variables that a later question about the command can ask for: those that it or the command behind it mentions, the exported ones when it starts git or another program that reads code, and all for `eval`. `exported` is empty for every other command.
- **A failure of `shell_decision`, `edit_problem` or anything below them ends in a denial, never in an answer of the part that was read.** They fail when the time is over, when a line holds too much code inside other code, and when its directories double too often. Each `cd` that may fail doubles the directories in which the next command may run, so twenty-five of them are enough for that.
- What ari cannot tell counts as guarded: a pattern that cannot be translated matches, a directory that is not known may be the one of a project, and a project whose state cannot be read is one with a task.
- `scripts/reference-policy.ts` asks TypeScript for whole decisions over the repositories and homes of `policy_tests.blood`. After a change of a rule compare made command lines with `ARIADNE_ROUNDS=20000 sh ariadne/scripts/record.sh <checkout> -k policy:`. The commands are only read, never run.
- Made lines rarely meet a rule that needs three things at once, so `policy_rules_tests.blood` holds lines for one rule each. Add one for a new rule, and see that the test fails without the rule. A test asks with one finder for a whole group; ask with `fresh: true` where it matters which projects are open already.
- A name in another case has two recordings, `policy-any-case` and `policy-exact-case`, because file systems differ. Record both after a change: on macOS the second one needs `TMPDIR` on a case-sensitive volume, in a directory whose name holds `.blood-tmp-`.

## Trust

| TypeScript | Here |
|------------|------|
| `requireTrustedConfig({ config, root }, action)` | `require_trusted_config(TrustContext { root, config }, action)?` |
| `isTrusted(context, commands)` | `is_trusted(context, commands)?` |
| `trustStatus(root, config)`, `needsTrust(status)` | `trust_status(root, config)?`, `needs_trust(status)`; the state is a `TrustState` |
| `grantTrust(root, config, shown)`, `withdrawTrust(root, sha256)` | `grant_trust(root, config, shown)?`, `withdraw_trust(root, sha256)?` |
| `carryTrust(root, edit)` of `services/trust/carry.ts` | `carry_trust(root) { => .. }?`; the `carryTrust` of the run queue is another function |
| `trustSubject`, `commandLines`, `askToTrust`, `trustedByEnvironment` | `trust_subject`, `trust_command_lines`, `ask_to_trust`, `trusted_by_environment` |
| `readTrustRecord`, `trustedHashes` and the others of `record.ts` and `repository.ts` | the same names in snake case |
| `showOrGrantTrust`, `revokeTrust` of `commands/trust-mode.ts` | the same names in snake case; `trust_report_json` and `revoke_report_json` give the documents, `render_trust` and `render_revoke` the texts |

- **Whatever starts a command that the configuration or a pack names calls `require_trusted_config` first**, or asks `is_trusted` with the exact command where nobody can be asked. The checks of a contract are not among them.
- When something cannot be read, the answer is no: a configuration or a pack is a failure for the caller, and a record that is damaged, too large or not the own one counts as none. Never catch one of these failures to go on.
- A new way to run a command from a file of the repository belongs into `trust_document` and into `trusted_commands`: the first one asks again after a change, the second one shows the command. Leave a new section out of the document while it is not set, because every record that people have holds the digest of today.
- `clikit.can_ask(false)` in the guard is right for `--json` only because the command line provides `JsonConsole` then. Keep it that way for every command with a document.
- A test of trust has a home of its own, and `trust_act` stops when the records would lie outside its directory. Never let one reach the records of the person who runs the tests.

## Decisions

| TypeScript | Here |
|------------|------|
| `decisionSigner(root, id)` | `decision_signer(root, id)?` gives an `Option<DecisionSigner>`, a plain value: show its `summary` before the question and pass it on with `signing_by(signer)` |
| `signedDecision({ apply, config, kind, record, root, signer })` | `signed_decision(SigningInput { root, config, record, kind, signing }) { record => .. }?`; `signing` is `.Nobody`, `.By(signer)` or `.Rehearsal`, which stops with the tag `REHEARSED_TAG` where the signature would be made |
| `sealDecision(fresh, signed, { apply, kind })` | `seal_decision(fresh, signed, kind) { record => .. }?`, inside the lock of the record |
| `countedApprovals(local, approvals)`, `requireSignedDecisions(local)` | `counted_approvals(LocalDecisions { root, config, record }, approvals)?` gives `.None` when every approval counts, `require_signed_decisions(local)?` |
| `decisionPolicy(root, config, record)`, `requiresSigning(config)` | `decision_policy(root, config, record)?`, `requires_signing(config.signing)` |
| `signingSetup(root)`, `isTrustedScope(scope)` | `signing_setup(root)?` gives `.Ready(setup)` or `.Unready(why)`, `is_trusted_scope(scope)` |
| `signMessage(setup, namespace, payload, subject)`, `verifyMessage(query)`, `verifySignature(query)` | `sign_message(..)?`, `verify_message(MessageQuery { .. })?`, `verify_signature(SignatureQuery { .. })?` |
| `matchProblems(entry, record, options)`, `priorInForce`, `payloadIndex`, `startIndex` | `decision_problems(entry, record, DecisionMatch { .. })`, `prior_in_force`, `payload_index`, `start_index` |
| `backingOf(record, index, kind, verify, options)`, `judgedDecisions(record, judge)` | `backing_of(record, index, kind, options) { entry => .. }`, `judged_decisions(record) { at, in_force => .. }`; `backing_reason`, `approval_index` and `last_amended_before` beside them |
| `workingSigners(root)`, `signersAt(root, commit)` | `working_signers(root)?`, `signers_at(root, commit)?` |
| `recordAt`, `contractAt`, `recordVersions`, `incarnationOf`, `sameIncarnation`, `shortCommit` of `verify/record-history.ts` | the same names in snake case |

- A place that TypeScript gives as -1 is `.None` here. Compare it as an `Option`, and think about what -1 did in the comparison.
- The payload is signed text: a byte that differs makes every signature of the other version worthless. Change `decision_payload` in both versions or in none.
- **Never let a failure turn a rule off.** A base commit whose configuration only this version refuses is a failure when it asks for signatures, not a base without a rule. `is_refused_here_alone` knows those refusals by their words, so a new one that `docs/changes-from-ts.md` lists under values or configuration belongs into it too.
- `ssh-keygen` from the search path checks signatures, and never the `gpg.ssh.program` of the user, which could accept everything. That setting names the program that signs, and it counts from the global and the system settings only.
- The program that signs talks to the person. `run_aloud` gives it the standard input of ari and passes on what it says while it runs; use `run_program` for everything that asks nobody.
- `fixtures/stand-ins/ssh-keygen` signs in the clear for the recorded stories. No word of the real program may get into a recording, because its versions differ; `decision-real.txt` holds only whether a signature was good.

## Presence

| TypeScript | Here |
|------------|------|
| `resolvePresence(root)` | `resolve_presence(root)?` gives a `PresenceChoice`: `.Key { setup, require_verified, pinned }`, `.TouchId` or `.Terminal`; `method_of(choice)` names it |
| `confirmPresence(choice, { digest, kept, reason, screen })` | `confirm_presence(choice, PresenceRequest { digest, reason, screen, kept })?`, inside `one_touch_at_a_time` |
| `oneTouchAtATime(method, use, kept)` | `one_touch_at_a_time(method, kept) { => .. }?` |
| `pinnedSigner(presenceSigner(signer, requireVerified, kept), pinned, kept)` | `with_touch(signer, choice, kept)`: `signed_decision` then refuses a signature that shows no touch, or one of another key |
| `requirePinnedKeys(choice, roots)`, `securityKeySignatures(roots)` | `require_pinned_keys(choice, roots)?`, `security_key_signatures(roots)?` |
| `readAgentPermission()`, `agentsMayStart()`, `agentsMayOpenDialog()` | `read_agent_permission()?` gives `.Absent`, `.Valid(permission)` or `.Invalid(why)`; `agents_may_start()?`, `agents_may_open_dialog()?` |
| `writeAgentPermission(method, key)`, `removeAgentPermission()`, `accountHomeMatch()` | the same names in snake case |
| `readPresencePreference()` | `read_presence_preference()?` |
| `PRESENCE_PROVIDERS` | the service `Presence` |
| `applyTestPresence()` of the test helpers | the layer `Presence.StandIn` |

- **`Presence` has no default layer, and only `ariadne.main` provides `Presence.Live`.** A command that asks a person says so with `Presence` in its `needs`. Give the service no default: a test that forgot the stand-in would open a dialog on the machine of a person.
- No test opens a dialog, asks for a finger or a key, or uses a key of a person. `Presence.StandIn` answers what `ARI_TEST_PRESENCE` says (`accept`, `cancel`, `hold` or `unavailable`) and fails without it. A test of a command that asks a person starts `.build/helper`, which has the stand-in, and never `.build/ari`. `safety_tests.blood` looks for all this in the sources and in both programs.
- A way that a person has chosen never gives way to another one, and a file that cannot be read permits nothing. Do not turn one of these failures into the next best way.
- `require_touch` reads only what a signature says about itself. Call it after `verify_message` or `verify_signature` has accepted the signature.
- The lock `~/.ari/confirm.lock` holds for both versions, because one touch must not answer two requests.
- The stories of `presence_tests.blood` go through the query `decision-story`, with a nonce that is the same in every challenge. Signatures of security keys come from throwaway keys that `reference-presence.ts` makes from fixed seeds.
- Whether the real dialog opens and a real key blinks is for a person to try: no test can show it.

## Approvals

| TypeScript | Here |
|------------|------|
| `Proposal`, `parseProposal(value)`, `serialiseProposal(proposal)` | `DecisionProposal`, `parse_decision_proposal(value)`, `serialise_proposal(proposal)`; what is proposed is a `Suggestion`, `.Answer { text }` or `.Contract { reason, onto }` |
| `proposalBasis(record)`, `isStale(proposal, record)` | `proposal_basis(record)`, `is_stale_proposal(proposal, record)` |
| `writeProposal`, `withdrawProposals`, `settleProposal`, `readProposals`, `proposalsOf` | the same names in snake case; `settle_proposal` gives a warning, or nothing |
| `itemCode(view)`, `readCode(word)`, `commandFor(codes)` | `item_code(view)`, `read_item_code(word)`, `accept_codes_command(codes)` |
| `PendingDecision` | `PendingDecision { id, verdict }` with the `Verdict` `.Stage { by }`, `.Answer { text }` or `.Contract { reason, onto }`; `verdict_kind(verdict)` gives its kind |
| `readTaskState(root, id)`, `stageToDecide(state, kind)`, `requireDecidable(state, decision, stage, movedBase)`, `frozenState(state, decision, stage)`, `currentGates(state)` | `read_task_state`, `stage_to_decide`, `require_decidable`, `frozen_state`, `present_gates_hash` |
| `requireSameState(root, expected, kept)`, `requireSameBasis(shown, present, kept)` | the same names in snake case, with `ExpectedState { decision, frozen, record }`; `kept` is `NOTHING_RECORDED` where TypeScript leaves it out |
| `displayedSigner(signer, { decision, frozen, record, stage }, kept)` | the member `guard` of a `DecisionSigner`: `.Some(ShownGuard { shown, kept })` |
| `recordDecision(root, decision, signer)`, `rehearseDecision(root, decision)` | `record_decision(root, decision, signing)?` gives `RecordedDecision { record, outcome }`, `rehearse_decision(root, decision)?` |
| `collectInbox(root)`, `findHolding(root, id)` | `collect_inbox(root)?` gives an `Inbox { candidates, command, warnings }`, `find_holding(root, id)?` a `Holder { held, warnings }`; a `Candidate` is `.Task` or `.Trust`, and `item_of(candidate)` gives its `InboxItem` |
| nothing | `listed_inbox(root)?`: the inbox without the questions of tasks that are done on the default branch. Show a person this one, and look codes up in `collect_inbox` |
| `proposalRefusal(held, proposed)`, `contractDrifted(stored)`, `isComplete(item)`, `isReadFailure(error)` | `proposal_refusal(held, suggestion)?`, `contract_drifted(stored)`, `is_complete_item(item)`, `is_read_failure(failure)`; an interruption is no read failure |
| `choiceOf(root, decision)`, `chosen(candidate, text)`, `inRecordingOrder`, `followsContract`, `requireContracts`, `candidatesWith`, `requireComplete`, `kindOf`, `rootOf` | `choice_of(root, decision)?` gives a `TaskChoice`, `chosen(candidate, typed)` a `Choice`, the others the same names in snake case but `choice_kind(choice)` and `choice_root(choice)` |

- **A proposal records nothing.** Only `record_decision` changes a task, and only after a person confirmed their presence.
- A `FrozenState` holds the parts that matter for a decision. A part without a value (`.Some(.None)`) is something else than one that is not there (`.None`): the code of the decision and the guard depend on it.
- The guard comes before the touch: `signed_by` compares what is about to be signed with what was shown, and asks for no signature when they differ. A decision that needs no signature has no guard, so its caller asks `require_same_state` after the confirmation.
- `settle_proposal` runs after the decision stands, so a failure is only a warning. An interruption stays one.
- A task is held by one working tree: the pointer counts first, then a copy that is active or blocked, then a contract that changed after the task was done, then a proposal. The decisions of the others are not listed.
- What cannot be read is a warning of the inbox and never ends it, but for a signal: a list that a signal cut short looks like a list with nothing in it.
- The code of a decision holds the real path of its working tree, so a recording cannot hold it. The step `inbox` proves each code by the view that it stands for and records the view.
- A story shows a decision with the step `show`, changes what was shown with `alter`, and records with `decide` (`alone`, `signed` or `shown`).

## The commands approve and propose

| TypeScript | Here |
|------------|------|
| `approve`, `propose` | `approve_command()` and `propose_command()` describe them; `run_approve(flags, id, json)?` and `run_propose(flags, id)?` give a `clikit.Outcome`. `run_approve` needs the bundle `Deciding`, which holds `Workflow`, `PresencePrompt` and `UserPlaces` |
| `decideTogether(here, choices)`, `decideOne(here, choice)` | `decide_together(here, picked, json)?` gives a `Vec<Decided>`, each with the `DecidedOutcome` `.Recorded(what)`, `.Failed(fault)` or `.NotReached`; `decide_one(here, choice, json)?` gives the one `RecordedDecision` |
| `confirmRevoke(root)` | `confirm_revoke(root, json)?` |
| `decisionScreen(here, prepared)`, `revokeScreen(root)`, `screenText(screen, ending)` | `decision_screen(here, prepared, agents_start)`, `revoke_screen(root)`, `screen_text(screen, ending, look)`, whose width and colours `screen_look(json)` gives |
| `dialogReason(choices, quoted)` | `dialog_reason(choices, quoted)?` |
| `decideFromList(here)`, `acceptCodes(here, codes)` | `decide_from_list(here, json)?`, `accept_codes(here, codes, json)?` |
| `renderInbox`, `renderRefused`, `renderDecided`, `decisionReport` | `render_inbox(items, command)`, `render_refused_items(items)`, `render_decided(decided, colours)`, `decision_report_json(decided)` |

- **Nothing is recorded before the person confirmed all of it.** `decide_together` rehearses every decision, shows one screen and asks once. Another command that records what a person decides calls it, or `decide_one`, and never `record_decision`.
- What the person confirmed is compared with the present state after the confirmation, and again before each decision after the first one. A failure of the first decision is the failure of the call; a later one is the outcome of its decision, and those behind it are `.NotReached`.
- An interruption is never the outcome of a decision: it ends the call. What was recorded before it stands.
- `decisions_text(choices)` and `revoke_text(root)` are the texts whose digest a security key signs. They hold the real path of the working tree, so the step `pictured` of a story compares the texts and not the digests.
- An agent that runs `ari approve` without arguments gets the list, even at a terminal: `decide_from_list` asks only when `clikit.can_ask(json)` holds and no variable of an agent is set.
- The form puts what can be recorded as it is before what needs a typed text. That order is for the eye only: `in_recording_order` has the one in which the decisions are recorded.
- A story runs the two commands with the step `["ari", {}, "approve", ..]`. `{"tty": true, "answers": [..]}` puts a person at a terminal who gives these answers, and `<answer some-task>` stands for the code that the list shows then. `usage` gives the exit codes and refusals of many command lines.
- In a linked working tree a story starts a task with `startTask`: `begin` writes below `.git`, which is a file there. A step that is refused does not end a story, so read a new recording before you trust it.
- The question for one key needs a real terminal: `decide_seat_tests.blood` runs the act `approve` of the helper program there, in a home of its own and with the stand-in for the dialog.

## The commands task, next, check, done and scope

| TypeScript | Here |
|------------|------|
| `task`, `next`, `check`, `done`, `scope` | `task_command()`, `next_command()`, `check_command()`, `done_command()` and `scope_command()` describe them |
| `run` of each | `run_task(TaskFlags { block, label, title, pack, priority, ready, scope, start, status }, id, json)?`, `run_next()?`, `run_check()?`, `run_done()?`, `run_scope(staged)?`, each a `clikit.Outcome`; `title` is the text of `--new` |

- `commands/options.blood` turns the options of a command line, a JSON object under the names of TypeScript, into the flags of a command: `asked_task_flags(options)` and one function for each other command that has options.
- The exit code of `check`, `done` and `scope` is that of the `Outcome`: 1 when a gate, the stage or a file fails, which is an answer and no fault. A fault means that ari could not judge.
- `ari scope` has the tier `internal`: help leaves it out, `--help --json` lists it.
- `ari task --block` tells what it left out of the question on stderr, and only without `--json`, as TypeScript does.
- Stories run them with the step `["ari", {}, "task", ..]` of [approve and propose](#the-commands-approve-and-propose).

## Verify

| TypeScript | Here |
|------------|------|
| `VerifyReport`, `TaskVerification`, `GateVerification`, `AttestedGate`, `ConfigChange`, `UncoveredChange` | the same names; `verify_report_json(report)` gives the document with its members in the order of TypeScript |
| `VerifyWindow`, `VerifyContext`; `inRange`, `rangeFork` | the same names; `in_range(window, commit)`, `range_fork(window)` |
| `baseWindow(root, ref, head)`, `allWindow(head)`, `localWindow(root, head)` | `base_window(..)?`, `all_window(head)`, `local_window(root, head)?`, and `empty_window(mode, head)` |
| `rangePolicy(root, commits, { command, ref })`, `policyAt` | `range_policy(root, commits, PolicySource { command, reference })?` gives a `RangePolicy`; `policy_at(root, commit, source)?` |
| `changedTaskIds`, `doneIds`, `localTaskIds`, `startPositions` | the same names in snake case |
| `taskHistory(root, window, record)` | `task_history(root, window, record)?` gives a `TaskHistory`: the versions, the authority, the finish, the frozen values and the proven base |
| `continuityProblems(context, history, record, contract, text)`, `isNotesOnly(..)` | `continuity_problems(..)?`, `is_notes_only(window, history, record, contract_text)` |
| `referenceGates(context, history, task)`, `gatesOf`, `artifactsAt` | `reference_gates(mut context, history, task)?`, `gates_of(mut context, commit, name)?`, `artifacts_at(mut context, commit, pack, id)?`; the context keeps what it has read |
| `finishedGates(task, today, stored)`, `matchesFrozenGates(packs, config, task)` | `finished_gates(..)`, `matches_frozen_gates(..)` |
| `contractWhenPassed(context, history, record, passedAt)` | `contract_when_passed(..)?` gives `.Unchanged`, `.Found { .. }` or `.Missing { .. }` |
| `lostDoneTasks`, `configChanges`, `isPushedSquash`, `commitPaths`, `mergesOf`, `remergePaths` | the same names in snake case |

- **CI relies on this part, so an answer that is too kind is the worst mistake.** When something cannot be read, first ask what TypeScript concludes from it, and never take it for "nothing to find".
- TypeScript leaves out a file of an earlier commit that is not valid. Go through `stored_json` and `readable` for that: they let through what both versions refuse, and fail for what only this one cannot read. `contract_at` fails in the same way for a glob that this version cannot match for certain, because parsing a contract does not judge its globs.
- **The rules of a range come from the commit that it is compared with.** A configuration there that cannot be read is refused with `VerifyRefConfigInvalid`. `decision_policy` falls back to the working tree in the same case, on purpose and in both versions: do not make one like the other.
- `World` of `world_tests.blood` makes a history without a program of ari: `plan_in`, `start_in`, `pass_in`, `finish_in`, `accept_in` and the others write what ari would have written, `write_in` and `keep_record` write what somebody forged, `commit_world` commits it with any parents, and `check_out_world` puts the branch into the working tree. A commit has a time that the world gives it, so its hash is the same on every machine.
- Add a history to `HISTORY_STORIES` and `tell_history` for a new question; the recordings `verify-history*` keep every answer about it in full. `made_histories_tests.blood` throws histories and forges them, with a digest in the recording: `ARIADNE_ROUNDS=<n>` with `record.sh` compares n more.

### Recomputing

| TypeScript | Here |
|------------|------|
| `verify(root, mode, { notify })` | `verify(root, mode)?` with `VerifyMode` as `.Base(ref)`, `.All` or `.Local`; it needs `Judging`, which is `Workflow` and `CommitAnswers`, and its messages go to `Progress` |
| `taskChanges`, `taskWindow` of `task-changes.ts` | `changes_of_task(ChangesInput)?`, `task_window(ChangesInput)?` |
| `evidenceProblems`, `reproducibleGates` | the same names in snake case |
| `planTask` with `plannedGate`, `settledGate` | `plan_task(..)?` gives a `TaskPlan`. A `PlannedGate` says in its `GateWork` what is left to do, and `settle_gate` does it, since a closure cannot be kept |
| `scopeOutcome`, `lockedOutcome`, `companionScopes` | the same names in snake case; the trees that `locked_outcome` reads stay in the context |
| `checkoutState`, `checkoutChange` | the same names; `CheckoutGuard` in the context holds the state before the first command and who changed it |
| `coverage(..)` | `range_coverage(mut context, source, selected)?`; `is_coverage_refusal(tag)` knows the tags of a range that nobody can assign to tasks |
| `signingSource`, `decisionReview` of `signatures.ts` | `signing_source(..)?`, `decision_review(..)?` |
| `peopleGateFindings`, `reviewFindings`, `omittedGateProblems` | `person_findings`, `review_gate_findings`, `omitted_gate_problems` |
| `recomputeTask`, `failingRuns` | the same names; `public_tail(text)?` is what a report may show of an output |

- **A question about a commit that a full hash names goes through `known_commits.blood`** (`known_file_at`, `is_known_commit`, `known_parent_of`, `is_known_ancestor`, `known_common_ancestor`), because a run asks about the same few commits again and again and each question starts git. Whoever starts `verify` provides `CommitAnswers.Kept`. Answers count only from `begin_reading(root)` to `CommitAnswers.end()`, while `verify` reads and before it runs a command, and only for one state of one repository: the root, its git directory, and what `shallow` and `info/grafts` hold, since both change the parents of a commit. `refs/replace` changes nothing, because every git of ari runs with `--no-replace-objects`. Nothing is kept about a name that moves, about a question that failed, or that git lacks something, since a fetch may bring it.
- **Every plan is made before the first command starts**, since a command may change what git says. `settle_in_order` then goes through the tasks in the order in which they began.
- `shared_run` starts a command once for all tasks that ask for it alike. After one that changed the checkout it gives `.None`, and the gate fails: whatever ran then would judge something else than the commit. A new way to start a command has to go through it, or through `guarded_start` and `note_change` like `regression_outcome`.
- Ask for the trust of a configuration at both places: when a gate is planned, where a missing trust makes it attested, and once more right before its command starts.
- `.Local` runs before each push and starts no command. `without_commands` takes those gates out and says so.
- `tell_history`, `tell_people`, `tell_scope`, `tell_command`, `tell_coverage` and `tell_signed` make the histories whose whole reports `assert_same_reports` compares. Add a story to the list of its group; it starts a few hundred programs, and a test has 300 seconds, so a group has several tests with a recording each (`verify-history-<part>`, `verify-run-<part>`) and about a dozen stories. `assert_same_reports` makes a history once and also compares what both versions read in it, for the stories of `tell_history`. A story of `tell_command` may change its checkout, so each version gets a repository of its own. Nothing in a recording may be text of `git` or of a shell: a command of a story that fails prints its own words.

### Reporting

| TypeScript | Here |
|------------|------|
| the command of `commands/memory/verify.ts` | `run_verify(VerifyFlags)?` gives a `clikit.Outcome` whose code is 1 when a task failed, a path is uncovered or a check regressed |
| `replay(root, { since, notify })`, `DEFAULT_REPLAY_SINCE` | `replay(root, since)?`, the same name; the document comes from `replay_report_json` |
| `renderVerify`, `renderReplay` | the same names in snake case |
| `progressLine` | the layer `Progress.Verifying`, which writes to standard error |
| `oneLine`, `inert` of that file | `verify_line`, `without_log_commands` |

- **What a command printed and what a person wrote must not leave its place in the text.** A log of CI would read a line that starts with `ok` as a verdict, and `##[` or an escape sequence as an order. So the text is put together first, and then every line goes through `verify_line`; output and commands also go through `without_log_commands`.
- The document of `--json` keeps the output as it was, without its private parts, in the bytes that TypeScript writes: CI compares the two.
- The tests start the built program in a fixture and compare standard output, standard error and the exit code with the query `verify-command`. The query takes the frame off what TypeScript says about a failure.

## The agents of a repository

What a person and an installation write below `agents`, `routing` and `review` of `.ari/config.json`. Which program an agent of the configuration starts is in "Agent processes and the ledger".

| TypeScript | Here |
|------------|------|
| `AGENT_PRESETS`, `requirePreset`, `requirePresetRole`, `presetRoles(preset)`, `isTaskOnlyPreset(name)`, `taskOnlyPresetError(name, subject)`, `presetEntry(preset, role, model)` | `agent_presets()` and `preset_named(name)`, `require_preset`, `require_preset_role`, `preset_roles(preset)`, `is_task_only_preset(name)`, `task_only_preset_fault(name, subject)`, `preset_entry(preset, role, model)` |
| `detectBinary(binaries)`, and several of them with `Promise.all` | `detect_binary(binaries)`, and `detect_binaries(lists)`, which asks all programs at the same time |
| `addAgent(root, options)`, `removeAgent(root, name)`, `listAgents(root)`, `describeRef(ref)` | `add_agent(root, NewAgent { preset, name, role, model })`, `remove_agent(root, name)`, `list_agents(root)`, `describe_ref(ref)` |
| `routingEdit(text, choice)`, `describeModel(ref)` | `routing_edit(text, RoutingChoice { task, review })` gives `RoutingEdit { changes, next }` and writes nothing; `describe_model(ref)` |

- **A configuration that ari would refuse is never written.** `add_agent`, `remove_agent` and `routing_edit` check the next configuration first. They know nothing of trust: a caller that writes for a person does it inside `carry_trust`, as `commands/agents.blood` does, so that trust goes on only where it was before.
- A program that is asked for its version gets the base variables only, no input, and five seconds. Whatever it started ends with it, also when a signal ends ari.
- Tests name their stand-ins `ari-stand-in-<name>` and put them on a search path of their own. Never look for the program of a real agent in a test.

## Agents, the active task and its scope

| TypeScript | Here |
|------------|------|
| `HOOK_ADAPTERS`, `hookAdapter(name)`, `implementedEvents(adapter)` | `hook_adapters()`, `hook_adapter(name)`, `implemented_events(adapter)`; `HookAdapter` holds what is known of an agent, `HookAgent` names it |
| `adapter.handler(command, registration)`, `adapter.parse(event, payload, cwd)`, `renderDecision(adapter, event, decision)` | `hook_handler(agent, command, registration)`, `hook_input(agent, event, payload, cwd)`, `render_decision(agent, event, decision)` |
| `isHookEvent(name)`, `PERMISSION_EVENTS.has(event)` | `hook_event_named(name)`, `is_permission_event(event)`; the names stand in `HOOK_EVENTS` |
| `fieldOf`, `stringField`, `payloadCwd`, `patchPaths` | `member_of`, `string_field`, `payload_cwd`, `patch_paths` |
| `openActiveWorkspace(root, located)`, `contractDrift(task, text)` | `open_active_workspace(root)`, or `open_active_workspace_at(root, place)`, which runs no git; `contract_drift(task, text)` |
| `checkScope(root, { staged })`, `artifactsOf(root, contract)` | `check_scope(root, staged)` gives `ScopeReport`, with `scope_report_json` for the document; `artifacts_of(root, contract)` |
| `projectFinder()`, `finder.governing(path)`, `finder.at(path)`, `finder.opened()` | `ProjectFinder {}`, `governing_projects(mut finder, path)`, `project_at(mut finder, path)`, `finder.projects`; the first two give places in the last |
| `holdsProject`, `inside`, `isDirectory`, `faultOf` of `projects.ts`; `relative(from, to)` | `holds_project(mut known, directory)`, `inside`, `is_directory_at`, `fault_text`; `relative_path(from, to)` |

- `hook_input` and `governing_projects` fail when they cannot tell what an agent is about to do. A hook that asks for permission denies then; never turn such a failure into "nothing found".
- Add a repository to `scope_scenarios()` or `project_scenarios()` for a new question. Both versions also have to run the same git commands. A question whose answer depends on the letter case of file names goes into `live`.
- A `ProjectFinder` serves one decision and keeps what it found, git included: a question to git that belongs to a decision passes `found: project.git.clone()`, so that the search path is read once.

## The events of an agent

| TypeScript | Here |
|------------|------|
| `respondToHook(agent, event, input, cwd)` | `respond_to_hook(HookQuestion { agent, event, payload, cwd })` gives `HookResponse { stdout, warning }`; `run_hook(agent, event)` is `ari hook`, which writes `stdout` as it is and nothing else |
| `evaluateHook(input, adapter)` | `evaluate_hook(input)` gives `HookOutcome { decision, expired, warning }`; `decide_in_time(input, limit_ns)` is its part before an edit and a command |
| `sessionStart(workspace, adapter, warnings, scope)`, `sessionBrief(workspace)` | `session_start(workspace, agent, mut warnings, scope)`, `session_brief(workspace)` |
| `sessionOutcome`, `renderOutcome`, `renderAsideNotice`, `userHost`, `userAnswer`, `markSeen` | the same names in snake case |

- An event goes through `respond_to_hook`: it reads the payload, asks `evaluate_hook` or `session_outcome`, and renders the answer for the agent. A failure on the way **denies** an edit and a command; every other event goes on with a warning on stderr. An interruption is no failure and ends ari.
- `hook_payload` keeps eight levels of a payload and puts `null` below them. A new field that lies deeper needs a larger `PAYLOAD_LEVELS`.
- A decision has 20 seconds. `Interrupts.Until` ends only waits, so what works on a long text without a wait has to be fast by itself.
- A part of a session start that cannot be built is left out with a warning (`session_part`); it never costs the agent the rules.
- The hook of the user stands back where the agent runs the hooks of the project. When ari cannot tell, it says so to the person and to nobody else. It takes a project as trusted only in settings that it can read whole: a file that Bun or Blood refuses means that ari cannot tell.
- Stories compare events with the step `["hook", agent, event, payload]` of the query `tasks`: `HOME_STEPS` first, which gives each version a home of its own, `own` for a file there and `owned` for all of them. `StandingPlace` keeps an event without a working directory in the fixture; without it a test would write into the state of the repository that it runs in.

## Installing and removing

| TypeScript | Here |
|------------|------|
| `installManagedFile(target)`, `removeManagedFile(target, view, forget)`, `managedState(target)` | `install_managed_file(target)`, `remove_managed_file(target, mut view, forget)`, `managed_state(target)`; a target implements the trait `RemovableFile`, and `ManagedFile` too when ari writes into the file |
| `removeManagedLink`, `forgetManagedFile`, `carryOut` | `remove_managed_link(place, held, mut view, forget)`, `forget_managed_file(place)`, `carry_out(base, file, removal, mut view)` |
| `diskView`, `linkSafeView`, `overlayView`, `canonicalOverlayView`; `view.read`, `view.write`, `view.remove` | the same names in snake case give a `FileView`; `view_text(view, base, file)`, `write_view(mut view, ..)`, `remove_from_view(mut view, ..)` |
| `readReceipt`, `writeReceipt`, `inspectReceipts` | the same names in snake case; `InstallReceipt`, `ReceiptStore`; `write_private_json(path, value)` writes such a file for the user alone |
| `plannedKeys`, `missingKeys`, `recordedKeys`, `recordKeys`, `forgetKeys`, `withoutRecordedKeys` | the same names in snake case; `KeyChange`, with the names of its actions in `KEY_ACTIONS` |
| `installAgentHooks`, `uninstallAgentHooks`, `removeAgentHooks`, `agentHooksInstalled`, `planHookFile` | `install_agent_hooks(root, adapter, state)`, `uninstall_agent_hooks(..)`, `remove_agent_hooks(root, adapter, state, mut view, forget)`, `agent_hooks_installed(root, adapter)`, `plan_hook_file(adapter, before)` |
| `userHooksFile`, `userHooksText`, `userHooksInText`, `userHookPath`; `USER_HOOK_FILES[agent].location(env)` | the same names in snake case; `user_hook_location(agent)`; `user_hooks_file(agent)` is a target for the functions of the first row |
| `installGitHooks`, `uninstallGitHooks`, `planGitHooks`, `planGitHookRemoval`, `gitHookManager`, `gitHooksInstalled` | the same names in snake case |
| `upsertAgentsBlock`, `agentsBlockText`, `initialiseConfig`, `configText` | the same names in snake case |
| `scopeBase(scope, cwd)`, `requireScope(value)`, `displayPath(scope, file)` | `scope_base(scope, cwd)`, `require_scope(value)`, `display_path(scope, file)`; `InstallScope` |
| `withFileLock(path, use)` of cli-core | `with_file_lock(path) { => .. }` |

- **The files belong to the user.** What ari cannot read as it expects, it refuses by name and leaves byte for byte as it is; what ari did not write survives an installation and a removal. Read such a file with `settings_text` only: `read_file` puts U+FFFD in the place of bytes that are not UTF-8, and that text would be written back.
- One file that is refused must not stop the others. A command that treats several catches the failure of each, a dry run included, and reports it.
- A dry run takes the same steps through an overlay. Never write a second way that only tells what would happen.
- The receipts and the settings have the same bytes in both versions, because one installs what the other removes. `assert_same_turns` lets both take turns on the same files.
- `with_file_lock` judges a lock by its age, as cli-core does, and `with_lock` by the process that holds it. A file that the TypeScript CLIs lock with `withFileLock` needs the first one.
- **A test that installs at user scope calls `require_user_files_inside(root)` first.** It calls `require_own_home(root)` and also looks at the settings file of each agent and at the receipts; `acts` in `scripts/reference-managed.ts` does the same. One run without such a check has already changed the settings of a person. Run these tests only through `scripts/test.sh` and `scripts/record.sh`.
- **A test that installs or removes provides `FencedFiles(root)` around it and calls `require_unfenced(root)` after it.** The fence stands below everything that writes and refuses each change outside of `root`, whichever way ari was led there; the second call fails when ari took such a refusal for a failure that it passes over. `scripts/fence.ts` does the same for TypeScript, through the functions that `scripts/fence-preload.ts` replaces before a query imports them. Programs that ari starts are not behind the fence. An operation of `std.sys.Fs` that changes something and is new to ari gets its line in `FencedFiles` and in `FENCED_CHANGES` of its test before anything calls it.
- An uninstall looks at every file before it removes the first one, because one skill can be a link to another. A target that fails keeps its receipt and its place in the manifest, and the others go on; only the end of an interrupted wait leaves `execute_uninstall`.

## The plan of an installation

| TypeScript | Blood |
|------------|-------|
| `detectInstallState(root)`, with settings that were read before | `detect_install_state(root)`, `install_state_with(root, config)`; `.None` stands for settings that are missing or broken |
| `detectLegacyState(root)` | `detect_legacy_state(root)` |
| `targetOptions`, `candidateTargets`, `preselectedTargets`, `routingCandidates` | `target_options`, `candidate_targets`, `preselected_targets`, `routing_candidates` |
| `planInstall(state, answers)`, `installWarnings` | `plan_install(state, answers)`, `install_warnings` |
| `duplicateDrops(state, ids)` | `duplicate_drops(state, ids)` |
| `installCommand(target)`, `undoCommand(target)` | `install_command(kind, agent)`, `undo_command(kind, agent)` |
| `selfCheck(root, rows)`, `checkAriOnPath`, `checkName` | `self_check(root, rows)`, `check_ari_on_path(found)`, `check_name(kind, agent, file)` |

- **A state is read once and names every agent.** `agent_info` and `option_of` assert that; build a state with `install_state_with` and never by hand outside a test.
- **A file that ari cannot work with is a problem of its target, not of the command.** `problem_of` takes a refusal of ari and the errors in `FILE_ERRORS`. Any other failure, an interruption too, ends the command.
- **A target that git does not know is asked for in one go** (`untracked_files`). A file behind a link or in a submodule belongs to another repository, so ari says nothing about it.
- **Nothing here writes.** What a plan does to the files is the work of `execute_plan`.

## The installation in a project

| TypeScript | Blood |
|------------|-------|
| the command `install`, `ctx.args` | `install_command_doc()`, `asked_install(options)`, which gives an `InstallRequest` |
| `runInstall(ctx)` | `run_install(request, version, visual, colours)?` gives a `clikit.Outcome` |
| `runUserInstall(ctx)`, `renderUserReport(report)` | `run_user_install(request, version, visual, colours)?`, which `run_install` calls for `--scope user`; `render_user_install(report)` |
| `runUninstall(ctx)`, `renderUninstall(report)` | `run_uninstall(request, version, visual, colours)?`, `render_uninstall(report, colours)` |
| `allowAgents(output, flags)`, `disallowAgents(output, flags)` | `allow_agents(given, colours)?`, `disallow_agents(given, colours)?`; `given` names every option of the command line, also one that is `false` |
| `flagAnswers`, `unattendedAnswers`, `needsSetup` | the same names in snake case, in `answers.blood`; `kind_flags` holds the targets that the flags name |
| `promptAnswers(state, fixed)` | `ask_answers(state, fixed, colours)?` |
| `executePlan(root, plan, mode, events)` | `execute_plan(root, plan, mode, tell)?` gives an `Execution`; `tell` hears an `ExecutionStep` after each target |
| `parseSetupCommand(text)` | `parse_setup_command(text)?` |
| `resumeCommands(root)`, `integrationReport(state)` | `resume_commands(root)`, `integration_report(state)` |
| `planDrift(state, rows, flags)` | `plan_drift(state, rows, flags)`, with the `InstallFlags` of the request |

- **Nothing is written before a person agrees.** `run_install` carries a plan out as `ExecutionMode.Preview` first, shows what that found and asks. `--dry-run` and `--check` end there. A question that a person leaves is `clikit.cancelled()`, and nothing has changed.
- **A run that stops half way says what it has written.** `execute_plan` stops at the first target that fails: the rows before it keep what was done, its own says why it failed, and all others are `pending`. A target of several files fails as a whole, so its row does not name those of its files that were written before.
- **`carry_trust` surrounds the writing, not the preview.** Without it every change of ari itself would take the trust of a person away. `--run-setup` alone never gives trust.
- **`--signing` needs a person who confirms the plan.** `--yes`, a stream that is no terminal and an unattended run are refused before ari reads anything.
- **`--scope user` changes the home of a person, so it writes only at a terminal**, and never inside an unattended run; `--yes` leaves out the question, not the terminal. `--dry-run` and `--check` work everywhere. An option that belongs to a repository is refused, `--no-signing` and its like are not.
- What a person sees goes to stderr in the layouts of `look.blood`: nothing is wider than the terminal, and a cut never splits a character or a colour.
- A story of an installation runs with `install_lines_at_home`: its search path holds git and the programs of the story, and it proves before every step that could lead out that the home and the hooks of git lie in its own directory. `FencedFiles` stands around each step. For a user ari shows whole paths, so those stories run in `user_trees`, whose paths all have the same length: a line then breaks at the same word on every machine.

## The setup of a user and of a project

| TypeScript | Here |
|------------|------|
| `userSkillFile(skill)`, `userSkillPath`, `isUserSkill`; `USER_SKILL_READERS`, `USER_SKILL_LABELS` | `user_skill_file(skill)`, a target for `install_managed_file` and `remove_managed_file`; `user_skill_path(skill)`, `is_user_skill(text)`, `user_skill_readers(skill)`, `user_skill_label(skill)` |
| `readUserManifest()`, `manifestAction(current)`, `writeUserManifest(current, now)`, `rewriteUserManifest(manifest)`, `removeUserManifest()` | the same names in snake case; `UserManifest` has the current `schema` unless one is given |
| `missingDirectories(files)`, `recordCreatedDirectories`, `takeCreatedDirectories`, `removeEmptyCreated` | the same names in snake case |
| `planUserInstall({ agents, hooksOnly })`, `executeUserInstall(plan, mode)`; `userSelfCheck(rows)`, `userPlanDrift`, `userInstallation()`, `rowName(target)` | `plan_user_install(agents, hooks_only)`, `preview_user_install(plan)` and `apply_user_install(plan)`; the other names in snake case, `user_row_name(subject)` |
| `planUninstall(root, selection, bases)`, `executeUninstall(root, plan, bases, mode)`, `requireScopeFits`, `keptByUninstall(scope)`; `homeDisplay(file)` | `plan_uninstall(selection, base)`, `execute_uninstall(plan, base, mode)` with `.Preview` or `.Apply`, and the other names in snake case; `base` is what `scope_base` gives |
| `LEGACY_MCP_TARGETS`, `legacyMcpTarget(agent)`, `legacyMcpFile(target, scope)`; `LEGACY_SKILL_TARGETS`, `legacySkillTarget(agent)`, `legacySkillFiles(target, scope)`, `skillPlace(file, agent)`, `removeEmptyDirectories` | `legacy_mcp_targets()`, `legacy_skill_targets()`, and the other names in snake case; the files are targets for `remove_managed_file` |
| `detectLegacy(base, scope)`, `hasLegacy`, `legacyUninstallCommand`, `legacyReason`; `claudeStateServers()`, `claudeStateFixes(servers)` | the same names in snake case |
| `runSetupProbes({ agent, workspace, env, userCopy }, scopes)`; `USER_SETUP`, `HELP_SETUP`, `ALL_SETUP`; `setupLine(findings)`, `setupNotice(findings, root)` | `run_setup_probes(SetupInput { .. }, scopes)`; the same constants; `setup_line(findings)`, `setup_notice(findings, root)` |
| `hiddenInstructions(root)`, `hiddenText`, `hiddenFix` of `doctor/instructions.ts` | the same names in snake case; `HiddenInstructions` |
| `renderChecks(checks)`, `renderDoctor(report)`, `pad(text, width)`; `supportsColour(process.stdout)` and `color` of cli-core | `render_checks(checks, colours)`, `render_doctor(checks, skipped, colours)`, `in_column(text, width)`; `colour_supported()` and `coloured(colour, text)` |

- **The setup check runs before every session.** It starts no process, reads at most 16 files, and none of more than 256 KiB. What it cannot read it names in `unreadable`; a failure of one check does not stop the others, and only the end of an interrupted wait leaves `run_setup_probes`.
- The text of the skill, the manifest and the list of directories have the same bytes in both versions. Change `USER_SKILL_TEXT` here and in TypeScript together, as long as both are published: ari takes any other text for an old skill.
- A skill of ari 0.7 may stand behind a link. `skill_place` tells whether it belongs to this agent alone. A caller skips a `Foreign` one that has a receipt and names it in its report, and removes the directory only when the skill is `InPlace`.
- The tests are stories for `assert_same_managed`, whose steps `setupActs` in `scripts/reference-setup.ts` and `setup_step` know. The step `with` runs another one with one more variable, and `show` reads a file: a story lists its files only at its end, so what a later step writes over needs a `show` first. Stories that need `homedir()` run once more in a process whose `HOME` is the home of the story, because Bun reads it only at its start.

## What ari doctor finds

| TypeScript | Here |
|------------|------|
| `runDoctor({ cwd, version })`, which gives a `DoctorReport`; the command `doctor` | `run_doctor(cwd, version)`, with `doctor_report_json(report)` and `render_doctor(checks, skipped, colours)`; `doctor_command()`, `run_doctor_command()` |
| `attempt(name, run)`, `stopped(name, error)` | `attempted_checks(name, try …)` for a list of checks and `attempted_check(name, try …)` for one; `stopped_check(name, f)` |
| `checkMemory(root)`, `checkTasks(root, config)` | `check_memory(root)`, `check_tasks(root, config)`, each a list of checks |
| `checkSnapshots(root)`, `checkReceipts(scopes)`, `checkSigning(root, config)` | `check_snapshots(root)`, `check_receipts(scopes)`, `check_signing(root, config)`, each one check |
| `checkUpdate(current, env)`, `checkUserSetup(env, now)` | `check_update(current)`, `check_user_setup()`, lists that are empty when there is nothing to say |
| `runStateChecks(root, config)`, `DEPENDENCY_DIRECTORIES` | `run_state_checks(root, config)`, empty in a clone where no `ari run` ever worked; the same constant |
| the hint of an `Exit`, then "run 'ari doctor' again" | `then_doctor_again(hint)` |
| `accessSync(path, constants.W_OK)` | `may_write(path)` in `platform/access.blood`, which asks the shell |

- **A check only looks.** It writes nothing, starts no program that signs and asks no registry. A failure for a person becomes a check with the state `fail`; only one that nobody expected leaves the function, and the report turns it into a check too.
- **The order of the report is that of `run_doctor`, not that in which the checks run.** `REPOSITORY_ONLY` and `NEEDS_CONFIGURATION` name what is left out, with a reason for each. Give a new check its place there, and a name for the case that it stops.
- **A check that stops never ends the report.** Call it through `attempted_checks` or `attempted_check`; they let only an interruption pass.
- `check_signing` never proves that a key signs. It compares the settings of git with `.ari/allowed_signers`, and says of a key without a touch that any process can use it.
- The groups of `run_state_checks` come from the leases. A group counts as left behind when the run of its lease has ended and something of the group still runs. `ari run` stops it only while its first process is there, because the number may belong to someone else later; without it the hint names the commands for a person.
- The tests are the step `doctor` of `scripts/reference-doctor.ts`, in the stories of the queue and of the memory commands, and the steps `checkReceipts` and `checkUserSetup` of the managed stories. Each step asks for the home first. In a live run, `with_checks` and `with_setup_checks` put a check behind every step of the stories of other areas. The whole report is the step `doctor` of the stories of an installation. A test of it needs a search path without the real agents of the machine, because the report asks each of them for its version: `lone_env` gives one.

## What ari doctor says about an installation

Each check gives one `DoctorCheck` or a list of them, and changes nothing. The files lie in `services/doctor/`.

| TypeScript | Here |
|------------|------|
| `checkConfiguration(root)`, `checkTrust(root, config)` | `check_configuration(root)?`, a `ConfigurationResult { check, config, skip_reason }`; `check_trust(root, config)?` |
| `targetChecks(targets)`, `coverageChecks(state)` | `target_checks(targets)`, `coverage_checks(state)`, both from an `InstallState` |
| `legacyChecks(state)` | `legacy_checks(state.legacy)` |
| `checkLeftovers(root, now)` | `check_leftovers(root)?`; the clock of the program gives the time |
| `checkMemoryImport(root, environment)` | `check_memory_import(root)?` |
| `checkLocalKnowledge(local, maxBytes)` | `check_local_knowledge(local, max_bytes)?` |
| `checkAgentBinaries(config)`, `checkAgentApprovals()`, `checkExecutable(running)` | `check_agent_binaries(config)?`, `check_agent_approvals()?`, `check_executable(running)?` |

- `check_leftovers` names directories of this repository only: an index by the tag in its name, and a worktree because git knows it. It prints the command that removes them, and never runs it. An interrupted git is a fault there, not an answer without leftovers.
- `coverage_checks` has no word about an agent whose hooks are missing while others are there: hooks are all that an installation has for an agent, so TypeScript never gets there either.
- Stories run a check with the step `["doctorSetup", "leftovers", {..}]` of an [installation](#installing-and-removing). The last member can hold `env`, whose values may name `<root>`, and what the check is asked with: `now`, `running`, `most`. `several` sorts what a file system lists in an order of its own. `remember` and `trust` are steps that prepare: a memory of Claude Code, and the trust of a person.

## Updates

| TypeScript | Here |
|------------|------|
| `checkNow()`, `startUpdateRefresh(warnings)`, `releaseRefreshLock()` | `check_now(current)`, `start_update_refresh()`, which gives the warning, `release_refresh_lock()` |
| `cachedRelease()`, `updateNotice()`, `availableText(release)` | `cached_release(current)`, `update_notice(current)`, `available_text(release)`; `current` is the version of this ari |
| `networkOff`, `checkOff`, `notifySetting`; `setCliState` | `network_off()`, `check_off()`, `notify_setting()`; `set_cli_state(key, value)` |
| `installMethod(entry)`, `globalInstallCommand(method)`, `userInstallPresent()` | `install_method(entry)`, `global_install_command(method)`, `user_install_present()`; `running_entry()` tells where this ari is |
| `updateJson(text, value)` of cli-core for one text, or without one member | `with_text_member(text, key, value)`, `without_text_member(text, key)` |
| the command `update` | `run_update(current, entry, options)`, and `update_outcome(answer)` for its document and text |
| `inheritedRun` | `Program { attached: true }` gives a program the terminal of ari whole |
| `withFileLock` with an owner that another process gives back | `take_aged_lock(lock, owner, untouched_ms, wait_ms)`, then `release_lock(lock, owner)` in the other process |

- **No test asks a real server.** `start_registry(dir)` starts a registry on this machine, and its `path` puts a guard before curl that passes on requests to that registry only and notes the others in `refused`. One test takes the registry away and shows that the check fails. On the side of TypeScript `allowLoopback()` ends the process with 97 at any other address.
- **No test in Blood runs a real package manager**; `scripts/upgrade-test.sh` does (see [Packaging](#packaging)). `build_rig` puts stand-ins for the manager and for `ari` into a `bin` that is the whole search path, and `require_own_home` guards the home. A program that asks a person is tested with `clikit.run_on_terminal`.
- ari asks through curl, with `-q` first, so that no `.curlrc` changes the request, and with an environment that holds the proxies and the certificates only. A proxy with a password stays in the environment: every user of the machine can read the words of a program.
- The child of `start_update_refresh` gets the base variables and `NETWORK_VARIABLES`. Whatever else it needs must be added there and in the recording `update-refreshes`, which lists all that reaches it.
- The files `update.json`, `cli-state.json` and `update.lock` have the same form in both versions, because one reads what the other wrote.

## Agent processes and the ledger

Everything that ari starts because the repository names it, agents, review tools and the notify command, goes through `run_trusted_process`. It needs the bundle `AgentStarts`; `run_agent_process` needs `TrustPrompt`, because it asks a person itself.

| TypeScript | Here |
|------------|------|
| `selectAgent(config, request)`, `agentArgv(agent, prompt)` | `select_agent(config, AgentRequest { agent, model, route, role })`, `agent_argv(agent, prompt)` |
| `minimalEnvironment(names)`, `agentEnvironment(agent)`, `withAbsolutePath(environment)` | the same names in snake case; an environment is a list of pairs, and `with_variable(vars, name, value)` sets one |
| `runAgentProcess(agent, prompt, options)` | `run_agent_process(agent, prompt, AgentProcess { root, config, cwd, vars, stdout, seconds }, mut recorder)`; with `onSpawn` it is `run_held_agent(.., spawned)` |
| `runTrustedProcess(argv, options)` | `run_trusted_process(TrustedProcess { .. }, mut recorder) { action => .. }`, and `run_held_process(.., trust, spawned)` |
| `runLedger`, `ledgerFromEnvironment(root, task?)` | `run_ledger(paths, run, task)`, `ledger_from_environment(root, task)` |
| `taskRecorder`, `reviewRecorder`, `notifyRecorder`, no recorder | `task_recorder(ledger, fields, usage)`, `review_recorder(ledger, fields)`, `notify_recorder(paths, run, heading)`, `no_recorder()` |
| `closeOpenReviews`, `recordSettled`, `readLines`, `openTaskTurn` | `close_open_reviews(ledger, turn)`, `record_settled(ledger, fields)`, `read_turns(paths, run)`, `open_task_turn(lines, task)` |
| `taskTotals`, `interruptedLog`, `totalsLines` | `task_totals(paths, run, task, unavailable)`, `interrupted_log(paths, run, task)`, `totals_lines(totals)`, and `totals_json(totals)` for the report |
| `usageParser(name)`: `feed`, `finish` | `UsageReader { parser }` with `feed_usage(mut r, bytes)`, `finish_usage(mut r, exit_code)` |
| `runPaths(root)`, `pathsUnder(common, main)` | `run_paths(root)`, `run_paths_under(common, main)`; the paths below them have the names of TypeScript, `reportPath` and `logDirectory` with `run_` in front |

- **No program of the repository starts before a person trusts its commands.** `trust` runs first, in front of the ledger and the start, and its failure is the failure of the call. Never pass a closure that does nothing. `run_agent_process` and `run_held_agent` pass `require_trusted_config`, and `agent-story` runs both of them before anybody trusts the repository and after its commands changed.
- **A child gets the variables of `vars` and no other one.** Neither the environment of ari nor the place of its repository or the mark of its run reaches it in another way; the test compares every name and value that arrives with TypeScript, for made-up environments. Never print or record a value of the real one.
- A recorder is data. When the process has ended, also when that failed, call `note_recorded(mut ledger, recorder)`: only then does the ledger know the turn that the next review belongs to.
- A held program stands behind `/bin/sh`, which waits for a line on its standard input and replaces itself. So the lease names its group before it runs, and it never runs when ari dies in between. It takes no input of its own.
- A program is over when its first process, its group and its outputs are. The group gets five seconds after SIGTERM, ten with `gentle`; an output that a process outside the group holds open is given up after five, or at once after a signal. ari looks at the outputs once more after the end before it gives them up, so the last lines are never lost.
- A line of the turns file that this ari does not know is passed over, in both versions. A new member would make every line unknown to the older one, so a change to a line needs a new `v`.
- The totals count in doubles, and `two_digits_after_point` is `toFixed(2)`: Blood's own formatting rounds a tie to the even digit.
- Agents in tests are shell scripts in the directory of the test. **Never start a real agent**, and give each fixture a home of its own. A stand-in that is killed says nothing (`exec 2>/dev/null`), because shells report that in their own words.

## The run of one task

| TypeScript | Here |
|------------|------|
| `runAgent(root, options)` | `run_agent(root, RunOptions { agent, model, task, output, run, resume, unattended })` gives `RunReport { task, agent, ending, settles, turns }`, then `run_report_json(report)` |
| `options.hooks` | the service `RunHooks`: `holds_agents()`, `on_spawn(group, mark)`, `on_exit()`, `on_settled(settled)` |
| `options.hooks.onInterrupt` | no call: `run_agent` fails with an interruption, see below |
| `RunOutcome`, `WaitsFor`; `report.outcome`, `reason`, `waitsFor` | `WorkerOutcome`, `WaitsFor`; `report.ending`, a `WorkerReport`, which is also what a worker leaves behind |
| `RunResume` | `RunResume.Interrupted`, `.Settle`, `.Recorded`, `.Gone`, with the names in `RUN_RESUMES` |
| `plannedRoutes(config, { agent })` | `planned_routes(config, agent)` |
| `recordedResult(view, mark)`, `newestFailure(view)` | `recorded_result(view, TurnMark { history, last_failure_at })`, `newest_failure(view)` give a `StageAttempt` |
| `runPrompt(root, id, lead)`, `unattendedBlock(id)` | `run_prompt(root, id, PromptLead)`, `unattended_block(id)` |

```blood
priv fn run_agent(root: str, options: RunOptions) -> RunReport needs { Workflow, RunHooks } fails { clikit.Fault }
priv fn planned_routes(config: AriConfig, agent: Option<str>) -> Vec<Option<AgentRef>>
priv fn recorded_result(view: TaskView, before: TurnMark) -> Option<StageAttempt>
```

- **`RunHooks` has no default layer.** Whoever starts a run says who takes note of its agents: a layer of its own that writes the lease or the owner of the checkout, or `RunHooks.Nobody`. With `holds_agents()` an agent runs only after `on_spawn` has returned, so its group is known before it does anything.
- **A signal is no outcome.** `run_agent` ends the agent, then fails with an interruption (`is_interruption(f)`), and records nothing. The caller marks its lease in `catch`, inside `provide { Interrupts.Unheard }`, because every wait of the interrupted ari ends at once, also that for the lock of the lease.
- `run_agent` checks the routes of every stage and the trust in the repository before it starts the task. A refusal leaves the task as it was.
- The settings are those from the start of the run, for the agents, the limits and the retries. The gates read their own each time, as `ari done` does.
- A turn has a result of its own when the agent ran `ari done` or blocked the task; `recorded_result` finds it by the mark that was taken before the turn. Otherwise ari judges the gates itself, unless the agent failed and changed nothing.
- **The end of a stage writes in this order:** the line of the journal, the record, then the snapshot; at the last stage the record, the removal of the journal, then the active task. A stop in between leaves what TypeScript leaves. The story `writes-order` in `workflow/finish_tests.blood` pins it: a stand-in for git notes the files at each command.
- **A story with agents** goes through `compare_runs(recording, [(title, story)])`. `["agents", {name: script}, {settings}]` configures shell scripts as agents, and the step `runAgent` gives the report, the prompts, the calls of the hooks and the new lines of the turns file. An agent that needs ari calls `"$HOME/bin/ari" <time> done`, `block <id> <question>` or `note <text>`, a stand-in of the fixture (`testing/loop_helper.blood`); never let one call `ari` from PATH, which is the ari of the user.
- **What someone else does between two turns** cannot come from the agent, whose group ends with it. `MEANWHILE_STORY` in `run/run_silent_story_tests.blood` lets the stand-in for git (`.git/meddle`) do it, in the first git command after the line `settled` in the turns file. ari waits for that command, so the order depends on no clock.
- **Stories take their time from git:** each step runs ari's own git commands, about 13 ms each on macOS. `/usr/bin/git` of macOS only looks for the git of Xcode and starts it, which doubles that time; `quick_path()` of the stories of `verify` puts the real one in front. It is a link there, so a test that counts what ari asks the file system cannot use it. The tests of an area run side by side only as far as the `blood` processes of the machine leave slots, so both the sum and the longest test count. Give a story that waits or takes over ten seconds a test and a recording of its own. `assert_same_tasks` puts the stand-in for git into a story only when a step names `.git/meddle`, because it doubles the time of each command. `--slowest 20` behind `scripts/test.sh` lists the times.

## Leases, locks and branches

| TypeScript | Here |
|------------|------|
| `readLease`, `listLeases`, `readableLeases`, `leaseIds` | the same names in snake case, with `paths` first |
| `writeLease`, `updateLease(paths, id, change)`, `removeLease`, `storeLease`, `withLeaseLock` | `write_lease`, `update_lease(paths, id) { lease => .. }`, `remove_lease`, `store_lease` for a caller that holds the lock, `with_lease_lock(paths, id) { => .. }` |
| `takeRunLock`, `takeFreeRunLock`, `releaseRunLock`, `readRunLock`, `refuseLiveLock`, `ownedHere`, `currentPlace` | the same names in snake case; a run asks with a `RunClaim`, and `TakenLock` tells which dead run it replaced |
| `git`, `taskGit`, `revision`, `ancestor`, `moveRef`, `deleteRef`, `taskHead`, `taskStateDirectory` of `run-queue/git.ts` | `queue_git`, `task_git`, `queue_revision`, `is_queue_ancestor`, `move_ref(cwd, RefMove { ref, from, to })`, `delete_ref`, `task_head`, `task_state_directory` |
| `runLimited(cwd, argv, seconds)`, `lastLines`, `reasonOf` | `run_limited(cwd, argv, seconds)`, `last_lines(text, count)`, `reason_of(fault)` |
| `resolveLocation`, `requireUsableLocation`, `ensureExcluded`, `insideLocation`, `createLocation`, `realPathOf`, `linkedPathOf` | the same names in snake case |
| `readTip(root, commit)`, `statusesAt(root, commit)` | `read_tip`, `statuses_at`, a list in the order of git |
| `applyStartRule`, `moveBranch`, `requireUsableBranch`, `requireUnmoved`, `checkedOutIn`, `readBranchFile`, `writeBranchFile` | `apply_start_rule(paths, root, RunStart { run, branch, head })`, `move_branch(paths, root, BranchMove { branch, from, to })`, and the others in snake case |
| `claimsElsewhere(root)`, `holderOf(root, id)`, `doneOnBranch(root, branch)` of `services/worktrees.ts` | `claims_elsewhere`, `holder_of`, `done_on_branch` in `claims.blood` |
| `selfArgv(args)`, `workerArgv(id, options)`, `startWorker`, `stopWorkers`, `readWorkerResult`, `workerEnvironment` | `self_argv(args)`, `worker_words(id, options)` without the ari in front, `start_worker(paths, WorkerTask { run, id, worktree }, options)`, `stop_workers(move workers)`, `read_worker_result(path)`, `worker_environment()` |
| `pruneRunFiles(paths, current)` | `prune_run_files(paths, current)` |

- **The number of a process means something only where it was given.** Ask `owned_here` before you look for the process of a lock; a lock from another place counts as alive, and only a person removes it.
- **A branch moves only from where ari left it.** `move_branch` writes the next commit into the branch file first, so that a run that dies in between knows its own move again, and gives git the old commit along with the new one.
- A question to git about a branch or a worktree of the run goes through `queue_git`, which drops the variables that name another repository; for the contents of files it is `read_blobs_with(root, objects, without_git_location())`. `run_paths` and `claims_elsewhere` keep those variables, as in TypeScript. `run_limited` drops them too, and it asks nobody for trust: its caller does.
- A `StartedWorker` is linear. Keep all of them in one `Vec.new_linear()` and give them to `stop_workers` on each way out; a signal goes to a worker only while it runs, because its number belongs to somebody else afterwards.
- A story in `queue_story_tests.blood` is a script that makes repositories and a list of acts, which both versions carry out. Each has a home of its own, and **the story refuses to start when `require_own_home` or `require_inside` finds a place of the user or an act outside of it**. Add an act to `queue_act` and to `queue-acts` in `scripts/reference-queue.ts`. Acts whose answer has words of git itself belong into `live`: they run only while recording. `vars` is what the environment has beside the one of a fixture; the harness gives TypeScript a fixed one, so the story hands them over in the query.
- The words of a failing git come from a stand-in in the `bin` of the story.

## Every ready task

| TypeScript | Here |
|------------|------|
| `runQueue(launch, options)` | `run_queue(launch, QueueOptions { agent, model, output, workers })` gives a `QueueReport`; `queue_report_json(report, order)` |
| `holdRun(root, id, clock)` | `hold_run(root, id)`, then `run_held_agents(root, held, options)`; the command is `run_run(RunFlags)` |
| `Queue`, `patch`, `record`, `recordWithStage`, `entryOf` | `Queue` (`queue_state.blood`), handed on as `mut q`; `patch_lease`, `enter_task`, `enter_task_with_stage`, `report_entry` |
| `recoverOne`, `recoverLeftovers`, `adoptLive`, `awaitAdopted`, `endedAdoptions` | the same names in snake case, `end_adoptions` for the last; `busy` is `q.busy`, the tasks that a worker of this run has |
| `candidates(queue, tip, busy)`, `goesOn` | `queue_candidates(mut q, tip)`, `goes_on(lease)` |
| `startNew`, `driveLease`, `settleRun`, `integrateLease`, `withinTask` | `start_new_task`, `drive_lease`, `settle_run`, `integrate_lease`, `within_task` |
| `runPool`, `nextEvent`, `childExited`, `takeBack`, `crashed` | `run_pool(mut q, mut pool)`, `await_worker`, `settle_worker`, `take_back`, `settle_crash` (`pool.blood`) |
| `worktreeFootprint`, `candidateFootprint`, `workerFailure` | `worktree_footprint(worktree, id)`, `candidate_footprint(tip, candidate)`, `fail_worker(mut q, lease, f)` |
| `tasksConflict(left, right)` | `tasks_conflict(left, right)` in `domain/run/overlap.blood` |
| `newestReport(paths)`, `parseReportText(text, path)` | `newest_report(paths)`, `parse_report_text(text, path)`; a text without JSON is an expected failure in both here, where `parseReportText` throws what `JSON.parse` says |

```blood
priv fn run_queue(launch: str, options: QueueOptions) -> QueueReport needs { Workflow, std.sys.Stdio } fails { clikit.Fault }
priv fn queue_candidates(mut q: Queue, tip: TipState) -> Vec<QueueCandidate> needs { TrustStore } fails { clikit.Fault }
priv fn drive_lease(mut q: Queue, lease: Lease, mark: Option<LeftMark>) needs { Workflow, std.sys.Stdio } fails { clikit.Fault }
priv fn settle_run(mut q: Queue, lease: Lease, ending: WorkerReport) needs { Workflow, std.sys.Stdio } fails { clikit.Fault }
priv fn note_interrupted_queue(mut q: Queue) needs { Store, std.sys.Stdio } fails { clikit.Fault }
```

- **Where a task stands is in its lease, not in `q`.** Each step writes the lease first and the report after it, so the next run finds the step at which this one died. Never keep something only in `q` that a later run needs.
- `work_on_queue` is the loop of one worker, which works on each task in this process; with more it calls `run_pool`, where each task has an ari of its own. There `run_task_loop` only sets `q.awaits_worker`, and `start_awaited_worker` starts the ari once the step that asked for it is over.
- **No worker outlives the run.** `pool` holds the children as linear values, and whoever owns it ends in `stop_pool`, after a signal and after a failure of the run too. A worker gets fifteen seconds to stop its agent before it is killed.
- **Tasks whose files meet never run at once.** A task counts from the moment it is passed over, so none behind it can overtake it for ever, and one that an earlier run left alive counts too.
- A worker that ends without a result leaves its task as the lease says; only a result makes `take_back` believe that the agent has ended.
- `q.notifier` tells a person how the tasks stand; see [Notifications](#notifications).
- **An expected failure of one task ends that task, not the run.** `within_task` turns it into the skipped state of its lease; a failure of ari itself goes on and ends the run. An interruption is neither: it goes through everything, and `run_queue` notes it in the leases and the report inside `provide { Interrupts.Unheard }`.
- `Interrupts.Marking(paths, id)` writes the interruption into the lease as soon as a wait hears the signal, before the agent gets its seconds to end, because whoever sent the signal may kill ari meanwhile.
- **A worktree goes only when git agrees.** Nothing here passes `--force`; `keep_refused` keeps what git refuses to remove and tells the person why. A directory is removed file by file, and only what the snapshot before `run.setup` did not have.
- **No failure of `verify` is a pass.** `verify_again` gives the reason of a failed step for a refusal that belongs to the range, also for one that only this version has; any other failure ends the run.
- **A story is a shell script** behind the words of `scripts/queue-story.sh`, run in an empty home by both versions. Its `ari` is the program itself, which refuses to start in another home and with `approve`; `person` is `.build/helper`; `scripts/queue-story.pl` takes out what differs from run to run. `compare_queues(recording, [(title, script)])` in `run_queue/story_tests.blood` compares the whole output. `settings` refuses a place for the worktrees outside the home, and `one` and `group` signal only numbers that the story wrote down itself, never one below 2.
- A story waits for events (`there`, `meets`, `recorded`, `one_gone`), never for a time. An agent that waits does so with `hold <name>`, two minutes at most, so that it does not outlive a story that failed. Agents that work at once wait for each other with `heard`, `landed` and `stands`, so that their order is the same in every run. A program that writes to both outputs at once has no order: let it use one of them.

## Notifications

| TypeScript | Here |
|------------|------|
| `runNotifier(context)` | `run_notifier(config, root, paths, run)` gives a `RunNotifier`, which does nothing without `run.notify` |
| `taskEntered`, `taskStarted`, `runEnded`, `interrupted`, `flush`, `warnings` | `notify_task_entered`, `notify_task_started`, `notify_run_ended`, `notify_interrupted`, `flush_notifications`, `notifier_warnings`, each with the notifier as `mut n` |
| `readOutbox`, `storeOutbox`, `flushOutbox`, `notificationsDue` | `read_outbox(paths, run)`, `store_outbox(paths, outbox)`, `flush_outbox(mut outbox, run, send, save)`, `are_notifications_due(paths, now)` |
| `sendEvent(context, event, heading)` | `send_event(target, event, heading)`; a signal is a failure with `is_interruption` and never a `NotifyFailure` |
| `deliverQueued(context)` | `deliver_queued(root, paths, config)`, which holds the lock of the runs meanwhile |

- **The command of `run.notify` starts only while a person trusts the configuration.** `send_event` asks right before every start, because an agent may have changed what is trusted since the last one. It asks nobody: without trust the event waits.
- **The command gets the base set of the environment and what `run.notify.env` names, nothing else.** Its output goes to `notify.log` of the run, which only the user may read, like `notify.json`.
- An event holds the reason of a task or of the end of a run, which can be a question that an agent wrote. JSON escapes the control characters in them; nothing else is taken out, here as in TypeScript.
- **An event is written down before it is sent and again after it.** A run that dies in between sends it twice, never not at all. The first event that nobody takes ends a flush, so the order stays.
- A signal ends the command and leaves its event in the outbox without an attempt. `notify_interrupted` takes the end of the run out again, since the next run goes on.
- In a story `notified` configures `$HOME/notify.sh`, `notifier` writes it, and `notices` prints what it heard and what waits. It appends to a file and reaches nobody; never let a test start a real notifier.

## The watch

| TypeScript | Here |
|------------|------|
| `runWatch(launch, options)` | `run_watch(launch, WatchOptions { pass, interval_seconds })` gives a `WatchResult`; `watch_result_json(result)`, `render_watch(result)` |
| `watchLoop(deps)`, `WatchDeps` | `watch_loop(interval)` and the service `WatchDeps`; `WatchDeps.Live(root, paths, options)` is the real one |
| `startPass`, `readPassResult`, `classifyPass`, `didWork` | `run_pass(root, options)`, which also waits for the end, `read_pass_result(text, exit_code)`, `classify_pass(result)`, `did_work(report)` |
| `watchSignature(inputs)`, `signatureLines(inputs)` | `watch_signature(WatchedState { root, paths, branch, diverged })`, `watch_signature_lines(watched)` |

- **A pass is an ordinary `ari run --all --json`** in a process of its own. Between two passes the watch holds no lock and no lease, except the lock of the runs while it delivers what waits.
- The watch starts a pass only when a line of the signature changed, when a failed pass is due again, or fifteen minutes after a pass that left a task without an agent. Put whatever a new pass may have to do with into the signature.
- **A signal ends the watch only after its pass has ended.** The pass gets the fifteen seconds of a worker to stop its agents, and the lock of a delivery is given back.
- `watch_loop` asks the clock and `WatchDeps` for everything, so its tests play it with a script on a simulated clock (`watch_loop_tests.blood`). The stories wait for a line of the watch with `said <name> <text> [<count>]`; `person watched` and `person delivers` do one step of it without the five seconds of a wait.

## The command line

| TypeScript | Here |
|------------|------|
| `defineCommand({ name, args, positionals, .. })` | `<name>_command()` gives a `clikit.CommandDoc`, and `run_<name>(..)?` a `clikit.Outcome` with the document, the text and the exit code |
| `defineCli({ commands })` | `ari_commands()` and `run_named_command` in `cli/commands.blood` |
| `defineCommand({ name, subcommands })` | a `CommandDoc` for the command itself, and one for each below it, whose name is the whole path: `agents` and `agents list`. `commands_below(commands, above)` gives them |
| `execute`, `route` | `exec`, `read_request(args, commands)?`, which starts nothing and gives a `Request`: a text that is there, the general help, the menu, or a command to run |
| `formatGlobalHelp`, `formatCommandHelp`, `describeCli` | `root_page(commands, suggestions, all, json)`, `command_page(commands, command, all, json)` |
| `suggestions(cwd)`, `collectSuggestions` | `suggestions_at(cwd)`, `help_suggestions()` in `services/suggest/rows.blood` |
| `openMenu` | `open_menu(commands, json)?` |
| `RETIRED_COMMANDS`, `rejectRetired` | `RETIRED_COMMANDS`, `refuse_removed(words)?` |
| `walkCommands`, `locate` | `located(commands, command, words)?` |
| `parseGlobalArgs`; `parseCommandArgs` and what `runCommand` checks | `open_words(args)?`; `command_call(command, words, json)?` |
| `ctx.args`, `ctx.positionals`, `ctx.json` | `CommandCall { options, operands, json }` |

- **A command joins the program with two lines in `cli/commands.blood`:** its `CommandDoc` in `ari_commands()`, in the order of `packages/ariadne/src/cli.ts`, and its call in `run_named_command`, for example `"context" => run_context(operand_at(call.operands, 0), ..)?`. Help, `--help --json`, the options and every refusal follow from the `CommandDoc`. A layer that only one command needs, such as `Progress.Verifying`, is provided in the line of that command. Add the command to `known_commands()` in `cli/words_tests.blood` too: that compares its help and its words with TypeScript.
- **A command with others below it takes no words of its own:** alone it prints its help, as in TypeScript, and only the commands below it have a line in `run_named_command`. Its tests are in `cli/groups_tests.blood`: words at random, and the calls that both whole programs answer.
- `options` is a JSON object with the names of TypeScript, `dryRun` for `--dry-run`. It holds only what was given: a flag as a boolean, and everything else as text, a number in JavaScript's spelling. Defaults belong to the function of the command. `commands/options.blood` turns the object into the flags of a command with `is_on(flags, name)` and `flag_text(flags, name)`.
- With `--json`, `answered` runs the command under `JsonConsole`, so nobody is asked anywhere below it.
- **Compare a command as a whole program too.** The query `program` runs a list of command lines, each with its standard input and its directory, and `program_tests.blood` starts the built `ari` for the same list. A function that is right can still get the wrong options or write to the wrong stream.
- In a `CommandDoc`, `value` is empty for a flag, `"number"` for a number and `"value"` for a text. `negatable` marks a flag that has no default in TypeScript, so that the command can tell `--no-x` from nothing.
- **A test starts the built program with `ari_transcript`, or with the path that `released_program(args)` gives for the words of one call.** It refuses words that can open a real dialog, so ask it again for each call, and never read the path yourself: `safety_tests.blood` looks for that. The environment of a fixture does not hold the path, so ask outside `Env.Fixed`.
- **A test gets the menu only from `released_menu(lines)`,** because the menu leads to every command, also to those that ask a person. It takes the lines that the test picks and refuses `approve`, `install` and `uninstall`. Take the keys from `menu_keys`, which knows only these lines, and leave a list with Escape: a bare Enter picks whatever stands there once ari has another command.
- **A page of the help carries its colours until `write_page` prints it,** and that takes them out where the reader wants none. Measure a column without them, as `help_columns` does. The query `cli-pages` compares the coloured pages of every command in `ari_commands()`, so a new command needs no test of its own for its help.
- **`help_suggestions` runs for every general help, so it stays cheap:** it starts no program but the one that `home_directory` needs without `HOME`, and reads a file only through `suggest_text` or after `is_small_file`. Each row is tried on its own, and one that fails suggests nothing. A new row gets its place in `suggested_rows` or `project_rows`, where the most urgent comes first, and a part in `SUGGEST_PARTS` of `suggest_tests.blood`, which also puts states together at random.
- **A command that goes away gets an entry in `RETIRED_COMMANDS`** with what replaces it. A command line that starts with it ends with exit 2 and the tag `RetiredCommand`, and `ari --help --json` lists it.
- The menu runs a command as if it was called without words, tells its failure, and comes back to the line where the person was. Only a signal ends it from below. The query `cli-menus` compares what a scripted person sees.
- A command that this build lacks is refused with exit 1 by `unported`, and a word that no ari knows with exit 2 by `unknown_command`. `EVERY_COMMAND` in `cli/exec.blood` tells them apart: it names the commands of TypeScript in their order, and a test compares it with the TypeScript program.

## Recordings

Expected results come from the TypeScript Ariadne, never from a hand or from the Blood binary. A test opens a `recording(name)`, asks it a query of `scripts/reference.ts` for each step with `answer`, compares with `assert_same` and ends with `close_recording`.

- `scripts/test.sh` reads the answers from `fixtures/typescript/<name>.txt`, so the tests need neither Bun nor `packages/ariadne`.
- `scripts/record.sh <checkout>` lets the TypeScript code in `<checkout>` answer, asserts that Blood agrees, and then writes the answers. Read the diff of the fixtures before you commit it.
- A query runs with a temporary directory as its working directory and home, and with no other variables than `HOME`, `PATH`, `TMPDIR` and two that keep git from settings and repositories outside that directory; `scripts/reference-network.ts` makes every `fetch` fail.
- **`reference-network.ts` reaches only the process that loads it, not a program that this one starts.** A session start of the TypeScript ari lets a second, detached ari ask the registry for a newer release. So a query that starts the whole program adds `NO_UPDATE_CHECK` of `reference-hook-events.ts` to its environment.
- For many made inputs whose answers nobody reads, use `assert_same_digests` in place of `answer` and `assert_same_lines`: the recording then keeps a digest for every 20 lines, and a run of `record.sh` still compares each line. Keep in full what a person may want to look up.
- `scripts/reference-kit.ts` holds what the queries share. Give each area a file of its own, `scripts/reference-<area>.ts`, and add one line for it to `scripts/reference.ts`.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:` for what the program answers itself and for the recordings, `program:` for whole command lines with their streams and exit codes, `text:` for case, white space, order and normal forms, `pattern:` for regular expressions, `json:`, `value:` for readers and ids, `glob:`, `quote:`, `markdown:` for sections and line differences, `yaml:` for front matter, `contract:` for contracts, priorities and dependencies, `config:`, `pack:`, `record:` for records and the journal, `knowledge:`, `corpus:` for the files of this repository, `wait:` for signals, `child:` for programs, commands and process identities, `lock:`, `queue:` for `ari run --all` and for who holds a checkout, `git:`, `store:`, `path:` for paths, file failures, homes and the search path, `journal:` for reading the journal and naming ledger entries, `history:`, `settings:` for settings files and changes to them, `hook:` for the agents and their payloads, `scope:`, `project:` for the projects that govern a path, `shared:` for what the commands share, `privacy:` for secrets, private data and the redaction of records, `echo:` for copies of local entries, `guard:` for what may be committed, `local:` for the files of local entries, `note:` for the text of a note, `design:` for designs and their templates, `next:` for the next action, `outcome:` for the classes of results and the limit of a review, `gate:` for evidence and artifacts, `regression:` for the regression gate and its worktree, `signer:` for signatures, keys and allowed signers, `shell:` for command lines, `policy:` for what an agent may write and run, `trust:` for the trust in the commands of a repository, `search:` for ranking, similarity, filters and scopes that meet, `memory:` for changes to the knowledge and their ledger, `context:` for what an agent reads before a task, `review:` for the copy, the prompt and the verdict of a review and for what argus says, `launch:` for the path by which the system finds a program, `agent:` for agents and the other programs of a repository, `ledger:` for turns files, logs and totals, `usage:` for what an agent used, `decision:` for signed decisions and the records of earlier commits, `lease:` for leases and the lock of a run, `queue:` for git, places, branches and commands of a run, `claim:` for who holds a task, `worker:` for the ari that works on one, `run:` for the prompt, the turns and the end of a run on one task, `hookfile:` for the hooks in settings files, `managed:` for installing, removing and receipts, `home-guard:` for the refusal to write outside of a fixture, `git-hooks:`, `agents-md:` for the block of ari and the first configuration, `sleep:` for the pass, proposals and what takes them back, `task:` for the life of a task, `document:` for what its commands print, `presence:` for how a person confirms, `approvals-proposals:` and `approvals-decisions:` for what a person decides about a task, `approvals-inbox:` for what waits for one, `decide:` for `ari approve`, `propose:` for `ari propose`, `work:` for `ari task`, `next`, `check`, `done` and `scope`, `task-notes:` for what a task left behind, `task-answer:` for the decision that an answer becomes, `doctor-setup:` for what `ari doctor` says about an installation, `verify:` for what `ari verify` judges, `snapshot:` for saved plans, `import:` for the memory of Claude Code, `command:` for `ari note`, `ari context` and `ari memory` with its browser.
- Tests of locks and signals use short waits, and end only processes that they started, by the recorded number.
- **No test asks that something takes less than a time**, because a loaded machine takes longer. To show that ari does not wait for a limit, provide `StillClock(std.sys.Clock.now())` (`testing/still_clock.blood`), under which no limit is ever over; `helper agent-without-time` does so in a process of its own. To show that ari does not wait for a program, let the program sleep for longer than a test may take, or let it hold on until the test removes a file and then say so. That something takes at least a time may be asked.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- **No test may reach the home of a person.** A test that writes below a home, a state directory or a user configuration first calls `require_own_home(dir)`, in the block that provides the environment; it fails unless all those places lie in the fixture. A query of `scripts/` calls `requireOwnHome(root)` of `own-home.ts`. Provide that environment directly around the code that needs it, never around the call of a closure that was passed in, because a closure keeps the services of the place where it was written. The second barrier is `scripts/test.sh`, and `scripts/record.sh` with it: it runs the tests with a temporary directory as HOME (`scripts/throwaway-home.sh`), in which git refuses a commit without a named author, as on the Linux runners.
- **An answer must not depend on where the temporary directory lies.** It is below `/var/folders` on macOS and in `/tmp` on Linux, so a path such as `/tmp/*` names the fixture on one of them only. Run a new recording with `TMPDIR` below `/tmp` too.
- The test runner names only the type of the failure that ends a test. Let a test whose fixture or subject can fail end in `ends_with(message, hint)?`, which shows what the fault says.
- Pin every bug fix with a test that fails without it.

## Packaging

`npm/` holds the four npm packages, as [atlas](../atlas/AGENTS.md#packaging) has them: `npm/ariadne` (`@r5n/ariadne` with the commands `ari` and `ariadne`, both the same POSIX `sh` launcher) and `npm/ariadne-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. `scripts/build-release.sh` and `scripts/pack.sh` call the shared scripts in `tools/blood/` with the settings in `release.conf`. Nothing is released from here yet: `packages/ariadne` owns the name on npm until the switch. The version in the manifests is that of `package.blood`, which `pack.sh` checks.

- **The launcher runs before every hook of an agent, so it asks the file system and starts no program.** `-ef` compares the link that was called with the places where Bun and npm put the package, and the loader of glibc or `/System/Library/CoreServices` names the platform. Only a link from elsewhere costs a `readlink`, and only a failure or a package further up costs `uname` and `dirname`. On a loaded machine it added 7 ms to the start of the program where the launcher of the other CLIs added 40 ms. Its variables start with `_ari_`, because a shell exports a changed variable that it found in its environment.
- The launcher works out its place from its own file at every start and remembers nothing, so an installation goes on working where it was moved to.
- A hook with `onFailure: block` stops every edit when ari cannot start. So every failure of the launcher is one line that names the platform or the missing package and says what to do, with exit code 1. An empty program file counts as missing, because `dash` runs it as a script that succeeds. A program in a foreign format is the one case with the words of the shell: neither `bash` nor `dash` comes back from an `exec` that fails, and looking into the file would cost every hook time. The version in the line for other systems is the last one in TypeScript.
- The job `Blood` in CI runs these scripts on macOS arm64, Linux x64 and Linux arm64. The four tests give every program that they start a home inside their temporary directory.
- `sh scripts/launcher-test.sh [<binary>]` is ariadne's own, not the one in `tools/blood/`: it also counts the programs that the launcher starts, moves the installations, and plays other systems with copies whose paths of the loaders lead into a fixture.
- `npm/ariadne/run-entry.js` ships as `dist/cli.js`, the path with which an `ari run` of Ariadne 0.18 starts its workers and passes, also after an update. **It has to become the native ari and must not start it as a child**, because a worker accepts its task only when its parent holds the lease. `process.execve` exists only from Bun 1.3.14 on, so it calls `execv` through `bun:ffi`, and first gives SIGPIPE and SIGXFSZ, which Bun ignores, their usual effect again. It also marks every descriptor above 2 to close at the start, because Bun 1.2.20 leaves 3 and 10 open on Linux and ari would hand them to every agent; it uses `ioctl` with `FIOCLEX`, since `fcntl` is variadic and `bun:ffi` calls it wrongly on macOS arm64. `sh scripts/entry-test.sh <Bun>...` tests it with a stand-in: that signals, the signal mask and the open files are those of a direct start, and that each way to fail gives one line and exit code 1. It passed with 1.2.23, 1.3.0, 1.3.13, 1.4.5 and 1.5.0. Never drop or move the file.
- `sh scripts/upgrade-test.sh [<release binary> [<npm tarball of the TypeScript Ariadne>]]` packs the packages, serves them from a registry on the loopback address, and updates a global install of the TypeScript Ariadne to them with `bun add -g` and with `npm install -g`. Then a native ari updates itself through both: until `ari update` is a command of the program, `.build/helper` takes its place in the package, with `own` as its entry. Last, it moves the installations. Every home lies in the fixture.
- `sh scripts/smoke-test.sh <program> [<argument>...]` asks a release binary what it answers for itself and lets it verify a small git repository, once without a change and once with a file that no task covers, which `requireTask` makes a failure. Then it installs ari there with the hooks of Claude Code, takes a task from its title to `ari done` and verifies that. It asks the hook for an edit as Claude Code does, with the command that the settings file names, and `ari` stands on `PATH` in the fixture only.
- The release binary has a budget of 6 MiB (6,291,456 bytes). The program that ships holds only its help so far (270 kB). The helper program, which reaches about four fifths of the sources, has 3.3 MB as a release build, and its build takes about 100 seconds of processor time.
