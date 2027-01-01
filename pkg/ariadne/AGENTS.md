# Ariadne (Blood) - Agent Guidelines

Ariadne is one Blood package, namespace `ariadne`, built to one native executable, `ari`. The root [AGENTS.md](../../AGENTS.md) and [docs/blood-layout.md](../../docs/blood-layout.md) apply here too; this guide covers what is particular to Ariadne.

Up to 0.18 Ariadne was a TypeScript package, whose sources are in the history of `packages/ariadne`. **That version is still in use:** on Windows, Intel Macs and Linux with an older glibc it is the last one, it may work on the same repository as this one, and an `ari run` that it started goes on after an update. So both versions have to read each other's files and respect each other's locks: the files of `.ari/`, of the state directory and of `~/.ari/`, the hashes and signatures over them, the JSON documents and the exit codes keep their form. "Both versions" below means 0.18 and this one. Every deliberate difference is listed in [docs/ariadne/changes-from-ts.md](../../docs/ariadne/changes-from-ts.md), and a difference that is not listed there is a bug.

## Toolchain

| Task | Command |
|------|---------|
| Fetch the locked packages, once per checkout | `~/.blood/bin/blood pkg fetch` |
| Type check, then lint (must report no findings) | `~/.blood/bin/blood check`, `~/.blood/bin/blood lint` |
| Run every test | `sh scripts/test.sh ariadne` |
| Run one area | `sh scripts/test.sh ariadne -k cli:` |

- `sh scripts/test.sh ariadne`, like every command here run at the root of the repository, builds `.build/ari` and `.build/helper` and runs the tests with `ARIADNE_BIN` naming the first, so always run tests through the script. Set `BLOOD` to use another compiler path.
- Never put `.build/ari` on `PATH`: the hooks of this repository call the released `ari` by its bare name.
- `.blood/` and `.build/` are ignored. `blood test` exits 2 when `-k` matches nothing.
- A `?` inside the arguments of `try f(…)` leaves the function: the `try` guards only the call of `f`. So does one in `f(…) ?? other`; only `f(…) catch { .. }` takes it as well. To guard the arguments too, put the whole expression into a function of its own and guard the call of that one.

## Layout

Sources live under `src/`, in the folders of [docs/blood-layout.md](../../docs/blood-layout.md). Every `foo_tests.blood` sits beside `foo.blood`.

| Path | Holds |
|------|-------|
| `main.blood`, `cli/` | the entry point, the commands of the program (`commands.blood`), what a command line asks for (`exec.blood`, `words.blood`, `did_you_mean.blood`), the help (`help.blood`), the menu (`menu.blood`), the commands that were removed (`retired.blood`), the version (`info.blood`), whether an answer may hold colours (`colour.blood`), the colours of a status (`status_colours.blood`), and how a text fits the terminal (`fitted.blood`) |
| `domain/text/` | JavaScript's rules for text: UTF-16 units (`units.blood`), white space (`space.blood`), case (`case.blood`), the four normal forms (`normal.blood`), and the generated Unicode tables (`*_tables.blood`) |
| `domain/patterns/` | JavaScript's regular expressions: the reader of their syntax (`parse.blood`, `escapes.blood`, `tree.blood`), the writer for Blood's engine (`emit.blood`, `ranges.blood`), and test, match, replace and split (`matching.blood`) |
| `domain/json/` | JSON as JavaScript holds and writes it: reading (`value.blood`), numbers (`number.blood`), strings (`string.blood`), the compact and the stable layout (`write.blood`), changes to a text with comments (`edit.blood`) and to one member (`member.blood`), SHA-256 (`hash.blood`) |
| `domain/values/` | the readers that check a value from a file (`readers.blood`) |
| `domain/files/` | globs: matching (`glob.blood`) and what is wrong with one (`glob_problems.blood`); paths by the rules of `node:path` (`paths.blood`) |
| `domain/markdown/` | quoting (`quote.blood`), the sections of a document (`sections.blood`) and what instructions import with `@` (`imports.blood`) |
| `domain/yaml/` | YAML by the rules of `Bun.YAML`, which 0.18 uses (`value.blood`), repeated and unreadable keys (`keys.blood`, `flow.blood`), front matter (`front_matter.blood`) |
| `domain/formats/` | the types and the files of ari: contracts, configuration, packs, records, the journal, knowledge entries, the tasks that `ari compact` removed (`pruned.blood`), snapshots and the ledgers of the sleep pass and of imports |
| `domain/workflow/` | what a stage and the next step come to: a design and its sections (`design.blood`), the classes of gate results (`outcomes.blood`), the limit of a review (`review_limit.blood`), the next action (`next.blood`), the small changes that a check should notice (`mutants.blood`) |
| `domain/review/` | the rules of a review: which names of a change could configure the reviewer (`copy_names.blood`, `launchers.blood`), the prompt (`prompt.blood`, `argus_section.blood`), the verdict (`verdict.blood`), what argus prints (`argus_report.blood`) and the answers to it (`argus_answers.blood`) |
| `domain/privacy/` | what may not get into a commit: secrets and private data (`scan.blood`, `rules.blood`, `values.blood`, `keys.blood`) and copies of local entries (`echo.blood`, `echo_index.blood`, `echo_tokens.blood`, `echo_words.blood`) |
| `domain/decisions/` | what stands in an SSH signature (`sshsig.blood`), a public key (`public_key.blood`) and an allowed signers file (`allowed_signers.blood`, `signer_options.blood`) |
| `domain/shell/` | a shell command line: its pieces (`scan.blood`), commands and words (`words.blood`), braces (`braces.blood`), programs and their options (`programs.blood`, `sed.blood`), names and paths (`places.blood`, `ari_names.blood`), what one command passes on to a later one (`flow.blood`), what each one writes (`steps.blood`, `writes.blood`), the subshells and conditions around it (`shapes.blood`), the directories and variables it runs with (`placing.blood`, `mktemp.blood`), and code inside other code (`nested_code.blood`) |
| `domain/hooks/` | the agents that ari knows (`adapters.blood`), the types of their hooks (`hook_types.blood`), what is in a payload (`payload.blood`) |
| `domain/knowledge/` | what is common to all entries: the ranking of a search (`ranking.blood`, `natural_log.blood`), the words of a task (`content_terms.blood`), how alike two texts are (`similarity.blood`, `entry_differences.blood`) and which entries belong together (`alike.blood`), which files an entry names (`named_files.blood`), which entries a filter keeps (`entry_filter.blood`), whether two scopes meet (`scope_overlap.blood`, `scope_tokens.blood`), what done tasks used (`usage.blood`), when a sleep is due (`sleep_due.blood`) and what it leaves to others (`sleep_candidates.blood`) |
| `domain/run/` | what `ari run` keeps: the lines of a turns file (`turns.blood`), what an agent used (`usage.blood`), the totals of a task (`totals.blood`), a lease (`lease.blood`), what a worker reports (`worker_result.blood`), which tasks may not run side by side (`overlap.blood`), what a person does about a task (`person_words.blood`), the report of a run over all tasks (`queue_report.blood`), and what a person is told about it (`notify_event.blood`) |
| `domain/update/` | the versions that the registry names (`versions.blood`) and the address of a registry (`registry_url.blood`) |
| `domain/ids.blood`, `domain/ledger_ids.blood`, `domain/faults.blood` | ids made of titles; ids made of times; the two kinds of failure |
| `platform/` | what the system does for ari, and the only place that waits: signals and waits (`interrupts.blood`), programs (`child.blood`), process groups (`groups.blood`), standard input (`input.blood`), files (`files.blood`, `writes.blood`, `private_files.blood`, `file_mode.blood`, `access.blood`), whole directories (`trees.blood`) and the terminal of a command with `--json` (`console.blood`) |
| `services/processes/` | the commands of a contract (`runner.blood`), the locks of ari (`record_lock.blood`) and the one of a settings file, which goes by its age (`file_lock.blood`), who a process is (`identity.blood`, `space.blood`), the programs that the repository names (`trusted_process.blood`), agents (`agent_process.blood`) and their variables (`environment.blood`) |
| `services/run/` | the files of the runs: their paths (`paths.blood`), the ledger (`ledger.blood`, `turns_file.blood`), the logs (`log.blood`), the totals (`totals.blood`), and how long they stay (`retention.blood`); who holds a checkout (`checkout_owner.blood`), and an agent that waits until that is written down (`handshake.blood`) |
| `services/run_queue/` | the runs that share a repository: leases (`lease.blood`), the lock (`lock.blood`), git in a worktree of the run (`queue_git.blood`), the place of the worktrees (`location.blood`), the branch and what stands on it (`branch.blood`, `tip.blood`), who holds a task (`claims.blood`), and the ari that works on one (`worker.blood`); the run over all tasks (`queue.blood`) and its parts, which the section "Every ready task" names |
| `services/run_notify/` | what a run tells a person: what waits for that and what they know already (`outbox.blood`), the command that tells them (`send.blood`), the notifier of a run (`notifier.blood`) and the delivery between two runs (`deliver.blood`) |
| `services/run_watch/` | `ari run --all --watch`: the loop (`watch_loop.blood`), what it does in earnest (`watch.blood`), one run of it and what its output means (`watch_pass.blood`), and what tells that there may be new work (`watch_signature.blood`) |
| `services/git/` | running git (`git.blood`), and what ari asks it: the repository (`repository.blood`), the working tree (`working_tree.blood`), the objects of a commit (`objects.blood`), the places it keeps files in without running it (`locations.blood`), what a task was in an earlier commit (`history.blood`) |
| `services/store/` | the files under `.ari/` and in the state directory: their paths (`places.blood`), configuration, packs and knowledge (`files.blood`), tasks and records (`tasks.blood`), the tasks that `ari compact` removed (`pruned.blood`), the active task and the journal (`state.blood`), what the journal holds (`journal_reader.blood`), the entries of a ledger (`ledger_files.blood`) |
| `services/workflow/` | the parts of the gates: commands and their evidence (`evidence.blood`), what the person hears meanwhile (`progress.blood`), a temporary worktree of a commit (`base_worktree.blood`), the regression gate (`regression.blood`), which altered lines the checks notice (`mutants.blood`), the artifact gate (`artifact_gate.blood`), the templates of designs (`design_scaffold.blood`); the gates of a stage (`gates.blood`) and those that a review or a person decides (`review_gates.blood`); the life of a task: what each step reads first (`workspace.blood`), its contract (`create_task.blood`), its start (`start.blood`), what comes next in a worktree (`next_task.blood`), the end of a stage (`complete.blood`), what a person decides (`decide.blood`) also about a finished task (`done_amendment.blood`), lists and views (`task_lists.blood`), what a task left behind (`task_notes.blood`) and what the commands print (`documents.blood`) |
| `services/review/` | the copy for a reviewer (`review_copy.blood`, `copy.blood`), the git that works in it (`copy_git.blood`) and its repository (`isolated_repository.blood`); what `ari review` and the gate do with it (`command.blood`, `run.blood`, `stored.blood`); how argus is started (`argus_process.blood`), asked (`argus_evidence.blood`) and answered (`argus_verdicts.blood`), where it keeps its state (`argus_state.blood`) and which candidates a reviewer may answer (`argus_offer.blood`) |
| `services/privacy/` | the guard of every commit: the local entries that a text is compared with (`local_tier.blood`), how a copy is named (`copies.blood`), refusals, withheld texts and changed files (`guard.blood`) |
| `services/knowledge/` | the local entries of a clone (`local_knowledge.blood`), the text of a note from a file or standard input (`note_input.blood`), new entries before they are written (`drafts.blood`), notes, lists, searches and archives (`entries.blood`), an entry that replaces another (`supersede.blood`), the code that shows an entry (`evidence.blood`) and what tasks said about it (`marks.blood`) |
| `services/sleep/` | the ledger of changes to the knowledge that can be undone (`ledger.blood`) and what an entry of it says about them (`changes.blood`), the pass (`pass.blood`), which entries name files that are gone (`gone_files.blood`), a proposal (`proposal.blood`, `rehearsal.blood`, `apply.blood`), what takes both back (`undo.blood`) and their JSON (`views.blood`) |
| `services/compact/` | `ari compact`: which done tasks can go and their removal (`prune.blood`), both halves, archived entries and what the `stop` hook does (`compact.blood`) |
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
| `commands/approve/` | `ari approve` (`approve.blood`): the list and what a person picks from it (`from_list.blood`, `pick.blood`), the screen (`screen.blood`, `sections.blood`), the words of the dialog (`dialog.blood`), the confirmation and the recording (`confirm.blood`), and the texts (`render.blood`) |
| `commands/install/` | `ari install` in a project (`install.blood`), its questions (`questions.blood`), what `--check` finds different (`drift.blood`), and the texts: the state (`status_text.blood`), the plan (`plan_text.blood`), the result (`report_text.blood`), and how lines fit into the terminal (`look.blood`); `ari install --scope user` (`install_user.blood`) and its texts (`user_report.blood`); `--presence` of both commands (`install_presence.blood`) |
| `commands/uninstall/` | `ari uninstall` for a project and a user (`uninstall.blood`) and its texts (`report.blood`) |
| `commands/memory/` | `ari note` (`note.blood`), `ari context` (`context.blood`), `ari verify` (`verify.blood`, `verify_render.blood`) and `ari memory` (`memory.blood`): what its options ask for (`modes.blood`), the texts for a person (`render.blood`, `sleep_render.blood`, `import_render.blood`, and `commands/snapshot_render.blood`), and the browser (`browse.blood`, `browse_knowledge.blood`, `browse_tasks.blood`, `browse_format.blood`) |
| `services/trust/` | which commands of a repository a person has trusted: what they are (`subject.blood`), the records (`record.blood`, `repository.blood`), the answer (`status.blood`), the question (`guard.blood`), and trust that goes on after an edit of ari itself (`carry.blood`) |
| `services/decisions/` | what a person decides about a task and signs: the signed text (`payload.blood`), whether signatures are required (`policy.blood`), the settings of git (`git_signing.blood`), signing and checking (`sign.blood`, `verify_signature.blood`), what a signature backs (`backing.blood`), and what commands call (`recording.blood`, `local_check.blood`) |
| `services/presence/` | how a person shows that they are there: the way that counts (`method.blood`), a touch of a security key (`challenge.blood`), Touch ID (`touch_id.blood`), a key press (`terminal.blood`), the question itself (`confirm.blood`), one at a time (`turn.blood`), what a person has chosen (`preference.blood`) and what they let agents start (`agents.blood`), and the service that only the entry point provides (`service.blood`) |
| `services/approvals/` | what a person decides about a task before it is recorded: what agents propose (`proposal_schema.blood`, `proposals.blood`), the codes of decisions (`codes.blood`), the state that a decision is frozen to (`state.blood`), what the person saw (`shown.blood`), recording and rehearsing (`record.blood`); what waits for a person in all working trees: the decisions about one task (`items.blood`), the list (`inbox.blood`), what a person picks from it (`choices.blood`) |
| `services/verify/` | what `ari verify` reads in the history of git: the records and contracts of earlier commits (`record_history.blood`, `stage_contract.blood`), which commits and tasks a run judges (`context.blood`, `selection.blood`, `local.blood`, `commit_paths.blood`), by which rules (`ref_policy.blood`), what the start and the accepted changes of a task froze (`authority.blood`, `base.blood`, `finished_change.blood`), the pack and the configuration for it (`reference.blood`, `stored_gates.blood`), done tasks that went missing (`deleted.blood`), changes to the rules (`config_changes.blood`), the checks that `--replay` runs again (`replay.blood`), and the types of the report (`report.blood`) |
| `services/update/` | whether a newer ari exists: the switches (`enabled.blood`), the question to the registry (`registry.blood`, `check.blood`), what ari remembers of the answer (`cache.blood`) and says about it (`notice.blood`), the child that asks once a day (`refresh.blood`); the package manager that installed ari (`installer.blood`) and the update through it (`apply.blood`); the settings of the program itself (`cli_state.blood`) |
| `services/suggest/` | what bare `ari` proposes: what it reads (`state.blood`) and the rows (`rows.blood`) |
| `services/user/` | the homes of the user and of the agents (`homes.blood`), the marks of an agent and of a run, the clock (`marks.blood`) |
| `testing/` | shared test helpers and the recordings |
| `docs/ariadne/changes-from-ts.md` | every difference from the TypeScript Ariadne |

Rules live in `domain/`, which reads at most; files, locks and processes live in `services/` and `platform/`.

## Unfinished

What 0.18 does and this version does not. Whoever finds a gap writes it down here, and whoever closes it takes the entry out. The section itself stays: checks of closed tasks look for it.

No gap is known.

## Text

ari compares and changes text by JavaScript's rules, because ids, hashes, orders and cuts have to come out as in 0.18, and Blood's own rules differ. Never call `trim`, `lower`, `<` or `len` of Blood on a text that comes from a file, a command line or a program; use these:

| For | Use |
|-----|-----|
| trimming, and whether a text is blank | `js_trimmed(s)`, `js_trimmed_end(s)`, `is_js_blank(s)` |
| lower and upper case | `js_lower(s)`, `js_upper(s)` |
| a normal form | `normalised(s, .Nfc)`, also `.Nfd`, `.Nfkc`, `.Nfkd` |
| comparing and sorting | `utf16_cmp(a, b)` |
| a length, the first or the last `n` characters | `utf16_len(s)`, `utf16_prefix(s, n)`, `utf16_suffix(s, n)` |

- `utf16_prefix` and `utf16_suffix` never split a character, where JavaScript's `slice` can leave half of one.
- The files `*_tables.blood` hold Unicode 17.0, as the JavaScript engine of Bun 1.5.0 gave it: `normalize`, `toLowerCase`, `toUpperCase` and `\p{…}` for every code point. The script that wrote them, `pkg/ariadne/scripts/unicode-tables.ts`, is in the history up to commit 0caa6091. Never edit a table: `sh scripts/test.sh repository packaging` compares its digest. To move to another version of Unicode, run that script with an engine that has it; what changes then leaves the comparison with the recordings.
- The tests compare every code point by a digest for each block of 4,096, and random sequences one by one.

## Patterns

Every pattern of ari is written in JavaScript's syntax. Never give one to `regex` directly: the engine follows PCRE and reads `\w`, `\s`, `\b`, `.`, `$`, the flag `i`, characters above U+FFFF and the groups of a loop in another way. Give the source and the flags to `js_pattern`, in a raw string:

```blood
let key = js_pattern(r"^(\w+)[ \t]*=\s*(.*)$", "")
let .Some(m) = js_match(key, line, 0)? else { return .None }
let value = group_text(m, line, 2) ?? ""
```

| For | Use |
|-----|-----|
| a pattern that stands in the code | `js_pattern(source, flags)` |
| a pattern that a user wrote | `try_js_pattern(source, flags)` |
| a test, a match from a place on | `js_test(p, s)`, `js_match(p, s, from)` |
| all matches | `js_matches(p, s)` |
| a group by number or name, and its place | `group_text(m, s, 1)`, `named_text(p, m, s, "name")`, `m.spans[1]` |
| replacing by a text or a function | `js_replaced(p, s, "$$1")`, `js_replaced_by(p, s) { m => ... }` |
| splitting | `js_split(p, s)` |

- Places are bytes of the text, not UTF-16 units.
- `js_pattern` stops the program when the pattern is refused, so every pattern needs a test that builds it. `try_js_pattern` fails with `PatternRefused`: `Invalid` when JavaScript throws a `SyntaxError` too, `Untranslated` when only the translation cannot take it. A caller may answer `Invalid` as a mistake in the pattern; `Untranslated` must reach the user or count as the stricter answer.
- Refused are, among others: a repeated part that can match nothing (`(?:a*)*`), a reference to a group that may not be set, groups and references inside a lookbehind, a lookbehind without a longest match, references under the flag `i`, `i` together with `u`, octal escapes, and properties without a table. `REFUSED_PATTERNS` in the tests lists them. A new property needs a table made like the others.
- Every search can fail with `PatternStopped`, and that never means "no match". `Budget`: one start took more than the 10 million steps of the engine, or the whole search took too many in a text of more than 65,536 bytes. `HalfCharacter`: without the flag `u`, JavaScript's match ends inside a character above U+FFFF, where no text of Blood can be cut. A guard that decides about secrets or shell commands takes the stricter answer; everything else hands on `pattern_fault(e)`.
- **Decided for the privacy scan:** when the search for secrets gives up on a text of more than 65,536 bytes, the scan goes through the text line by line where the pattern cannot match across lines, and otherwise refuses the text with a message. It never counts as "nothing found".
- A pattern without the flag `u` can end inside a character above U+FFFF. Where it is only used to replace, that works: each half is replaced, as in JavaScript. Give every other one the flag `u`.
- Building a pattern takes about 10 microseconds, and at most 300 for one with `\p{L}`. Build it outside a loop and pass it on.
- The recordings of patterns hold every pattern of 0.18 with texts for each, and compare test, all matches with their groups, a match from a random place, replace and split. The texts stand there as hexadecimal digits, because some of them look like tokens.

## Values

An unknown value is a `std.json.Value` in **JavaScript's shape**: a repeated key keeps its first place and its last value, keys that look like an array index come first by number, and a number is spelt as `JSON.stringify` spells it. `parse_js` gives this shape, `js_object` and `js_list` build it, and every function here expects it. A member that is absent is `.None`; `.Null` is `null`. An optional field that is absent stays absent when it is written: push a member only when it is there.

| For | Use |
|-----|-----|
| reading JSON | `parse_js(text)`, which fails with `std.json.Bad` |
| writing JSON: compact, the layout of a record, one line of a log | `compact_json(v)`, `stable_stringify(v)`, `stable_line(v)` |
| a text in quotes in a message | `js_string(text)` |
| numbers, lists and objects to write | `count_json(u64)`, `number_json(f64)`, `texts_json([str])`, `js_list(items)`, `js_object(pairs)`, `clikit.str_json(text)` |
| a hash | `sha256_hex(data)` |
| a failure that names the file | `with_validation(subject, hint, try read(v))` |
| a member, also one that has to be there | `field(value, key)`, `read(required(v, path)?, path)?` |
| objects, maps, lists and optional values | `read_object`, `read_map`, `read_list`, `read_optional`, `read_optional_yaml`, with a closure for the parts |
| a name from a table, and back | `read_enum(TABLE, v, path)`, where `TABLE` pairs each name with its value, and `name_of(TABLE, x)` |
| a refusal of a value | `fail invalid(message)` |
| ids, counts, tokens, line differences | `slugify`, `unique_id`, `counted`, `estimate_tokens`, `diff_lines` |
| globs | `matches_any(path, globs)`; for many paths `globs_of(globs)` once and `any_glob_matches` |
| what is wrong with a glob, and how to show one | `glob_problem`, `file_glob_problem`, `written_glob_problem`, `written_file_glob_problem`, `shown_glob` |
| quoting stored text | `code_span`, `fenced`, `indented`, `quoted`, `item_text`; the margin is always given |
| hidden characters and line ends | `escape_hidden`, `one_line`, `as_lines`, `normalise_line_endings` |
| the sections of a document | `read_sections`, `heading_key`, `opening_fence`, `closes_fence` |

- `domain/json/{number,string,value}.blood` and `domain/files/glob.blood` were taken over from argus at 0d2cc454 (its `domain/json/` and `domain/files/glob.blood`). Look there too when one of them has a mistake.
- The matcher of globs differs from the one in argus in one rule. Bun walks up to the first group of a pattern as if there were none, and tries every length of each star only when the start of a branch goes with the path there (`head` of `Glob`); a class at the start of a branch also goes with the end of the path. The rule was found by comparing, not in Bun's sources: with it 12 million pairs of star-heavy patterns and paths gave no difference, and without it 34 of 2 million did.
- A test that only looks at the characters of a word is a loop here, not a `js_pattern`: a loop has no budget to run out of.

## Front matter

| For | Use |
|-----|-----|
| the front matter and the body of a file | `split_front_matter(text)` gives `FrontMatter { data, body }` |
| YAML alone | `parse_yaml(text, label)` |
| writing | `join_front_matter(fields, body)`, `yaml_string(text)`, `yaml_list(texts)` |

- The value has JavaScript's shape and may hold `Infinity` and `NaN`. All of them fail with `ValidationError`.
- The package `yaml` gives the nodes, and `domain/yaml/value.blood` makes the values: which plain scalars are numbers, true or null, what a tag does, merges with `<<`, keys that are not texts. It also reads a closing bracket left of its mapping, which the package refuses.
- Where Bun and the package read a text in two ways and no rule was found, the text is refused; `REFUSED_BY_ARI` in the tests holds the reasons. A new difference must become a rule or a refusal, never another value.
- Never call the package `yaml` directly: it drops repeated keys and reads merges as plain keys.

## Formats

The files of `.ari/` and the values that every part passes on. The fields of a type are the members of its JSON in snake case, and one that may be missing or `null` is an `Option`. An enum has a table of its names, such as `TASK_STATUSES`: `name_of(TASK_STATUSES, status)` gives the text and `read_enum` the value.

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

- Signatures and hashes of other files cover the bytes of a record, a contract and a knowledge entry. Each type has a builder `<type>_json` that puts the members in the order that the files have and leaves an absent optional one out; write a value only through it.
- `gates_hash` of a record is `None` for a file without the member and for one with `null`, and ari writes `null`. Hash the bytes of the file, never a record that was read and written again.
- A step of a record takes the record and gives a new one. Steps that keep the output of commands or the text of a person take `redact`, a function from text to text that may fail: pass `redact_committed` for what gets into a commit, or at least `without_local_ids` for a text that was redacted before. There is no default, so that no caller forgets it.
- Records hold the hash of the gates of a pack, so no character of a pack may change; `PACK_HASHES` in the tests pins each of them.
- Never change the order of a table of names: refusals list the names in it.
- The tests change valid files at random places (`mangled_texts`) and compare what ari says with the recordings. The tests `corpus:` compare 471 real records, contracts and knowledge entries, which this repository kept below `.ari/` until 28 December 2026 and `fixtures/records.tar.xz` holds now; their recording holds only hashes.

## Secrets, private data and local notes

What ari commits must hold no secret, no private data and nothing of a local entry. A miss is the worst error that this code can make.

| For | Use |
|-----|-----|
| finding secrets and private data | `scan_privacy(p, text, .Commit)`, `.Import` for texts that a person is about to take over; there is no default |
| naming what was found | `describe_flag(flag)`, `is_flag_description(text)`, `added_findings(found, before)` |
| taking it out | `redact_private(p, text)`, `redact_found(found)` |
| finding copies of local entries | `local_index(e, entries, committed)`, then `find_local(text, index, own)`, whose answer holds `.echoes`, `.copies` and `.cited` |
| the redaction of a record | `CommittedRedaction { patterns, index }` with `redact_committed(redaction, text)` |

The guard in `services/privacy/` stands on them, and everything that ari writes into a commit passes it. `root` is the root of the working tree; `revision` is the commit whose texts a local entry may repeat, and `.None` stands for that of `exemption_revision(root)`: the base of the active task, or `HEAD`.

| For | Use |
|-----|-----|
| the local entries that a text is compared with | `read_local_tier(root, revision)`; `held_local_tier(local, committed, strict)` for a caller that holds the lock, where `strict` fails for an entry that cannot be read |
| refusing texts | `require_committable(root, texts, revision)`, with `Committable { text, place }` for each |
| refusing texts and writing them under a lock | `let guard = entry_guard(root, texts, revision)?` before the caller takes locks of its own, then `with_guard(guard) { => write }?` inside them |
| records and questions, where ari redacts instead | `committed_redaction(root, revision)`, `withheld_text(text, tier)` |
| what is wrong, as messages | `committable_messages(texts, tier)`, `committable_file_messages(path, text, tier)`, `private_data_problems(tier.patterns, texts)`, `local_copy_messages(texts, tier)`, `file_copy_messages(path, text, tier)` |
| the files under `.ari/` that a task changed | `changed_ari_file_problems(root, base, changed, except)` |
| the files of local entries | `local_directory(root)`, `list_local_knowledge(local)`, `read_local_entry(local, id)`, `write_local_entry(local, entry)`, `rewrite_local_entry(local, entry)`, `with_local_lock(local) { => .. }` |
| the text of a note | `read_note_file(path)`, `read_note_stdin()` |

- **The guard refuses whenever it cannot look.** A git command, a lock, a directory or a file that fails is a failure of the guard, and so is a signal. Never turn one into "nothing found": no `?? []`, no `exists_at` in front of a read, no catch that does not ask `is_exit` first. `guard_failures_tests.blood` breaks each of them for every way into the guard; add a new way to its `GUARD_ASKS`.
- The guard needs the bundle `Guard`. `LocalWarnings` remembers for a whole command which unreadable entries ari has warned about: `main` provides `LocalWarnings.Once`, and so does a test.
- Read the tier once for a command that checks several texts. The commit is read once for each tier, however many files are checked.
- Build `p = privacy_patterns()` and `e = echo_patterns()` once for each command and pass them on.
- `scan_privacy`, `redact_private`, `redact_committed` and `local_index` fail with `PrivacySearchStopped` when a search gives up. That is a refusal of the text: hand it on, and never catch it to go on as if nothing was found. The message has the length of the line or the id of the entry, and never the text itself.
- Give `CommittedRedaction` `index: .None` in a clone without local entries, never an index of none: that one folds a text with the id of a local entry, which has to stay as it is.
- A step of a record takes the redaction as `record_failure(record, attempt, budget) { text => redact_committed(redaction, text)? }`.
- Spans are bytes of the folded text, not of the text that was given. `folded_line` of the scan is NFKC without the characters that nobody sees; `folded_text` of the echo normalises once more, so that a letter and its accent join when a hidden character between them is gone.
- A text without a match keeps every byte. One with a match is written in its folded form, but for the lines of `redact_private` that hold nothing.
- Lines of private keys and runs of characters are found by loops, because a pattern that looks for them takes too many steps in a long text. A new rule must hold for a line of any length: use a loop, or a pattern whose search `privacy: a text of any length` still gets through.
- Never put a sample that looks like a secret into a file in one piece. `samples_tests.blood` marks where it is cut with `·`, and `sample` puts it together. Recordings hold digests and hexadecimal digits instead of generated texts. The recordings `echo-cases` and `echo-edges` list the tokens of a text in one piece, so give a key there a prefix that no service uses.
- The texts behind those digests hold each kind of secret and private data whole, cut, in quotes, over line ends, in look-alikes and in other normal forms, keys with their lines cut or shifted, and local entries with copies of them.

## Knowledge, sleep and snapshots

[A guide of its own](src/services/knowledge/AGENTS.md) covers the entries and the context of a task (`build_context`, `supersede_entry`), the sleep pass (`sleep_when_pending`, `apply_proposal`, `undo_sleep`), snapshots and the import of a memory (`snapshot_automatically`, `restore_snapshot`, `pending_import`, `apply_import`) and the commands (`memory_command`, `memory_request`, `browse_memory`, `task_notes_listing`, `render_notes_listing`, `render_task_notes`). **Only people run `ari memory --restore`.**

## Waits and signals

No signal handler of ari does anything: `main` holds SIGHUP, SIGINT and SIGTERM back with `Interrupts.Live`, every wait hears them, and the clean-ups run on the ordinary way out.

- **Every blocking wait goes through `platform/`**: `run_program`, `run_command` and `run_git` for a child, `with_lock` for a lock, `pause(ms)` for a moment, `read_input(most)` for the standard input, `Interrupts.wait(ns)` in a loop of your own. Never call `Clock.sleep`, `Process.run`, `spawn_io`, a lock or a read of standard input of `std.sys` anywhere else. `sh scripts/test.sh repository packaging` looks for that, and for the file calls that `platform/` replaces. A question to a person goes through `clikit.Console`, whose failure for a signal has the same tag; the watcher of ari hears that signal as well.
- **`launch` in `platform/launch.blood` starts every program**, and it never gives the system a relative path: some versions of macOS look one up from the directory of the program, others from that of ari. `/usr/bin/env` runs a relative program from its own directory, so that it still sees the name that it was given. A program that the system would refuse, or whose name holds a `=`, gets its whole path instead.
- The wait that a signal arrives in fails with the tag `clikit.SIGNAL_TAG`, and every later wait, child and lock fails at once in the same way. So a caller that swallows the failure cannot go on to write a record. `exec` then ends with 129, 130 or 143, whatever the command made of it, and writes nothing about it.
- **Clean up with `defer` or `errdefer`** in the line after the resource was taken. There is no gap in which a signal could leave it behind. A child that runs when the signal arrives is told to end, has two seconds, is killed then, and has ended before the clean-ups run.
- A clean-up that waits itself, such as `git worktree remove`, runs inside `provide { Interrupts.Unheard } { .. }`: it hears nothing, so it must be short.
- **A failure of a wait is never an answer.** Code that handles only the failures that ari expects writes `if !is_exit(f) { fail f }`, and code that turns any error into an outcome asks `is_interruption(f)` first. A `?? fallback` behind a call that waits is a mistake, except in a clean-up.
- A loop that works for long without a wait calls `stop_if_interrupted()?` now and then.
- `provide { Interrupts.Until(deadline) } { .. }` ends every wait inside with the tag `LATE_TAG` once the monotonic clock passes `deadline`. A hook keeps its time limit with it. `is_interruption` is true for it too.
- Tests provide `Interrupts.Unheard`, or `Interrupts.Live` and send the signal to themselves. `testing/helper.blood` is a program of its own for tests that need other processes; `testing/background_tests.blood` starts it.

| For | Use |
|-----|-----|
| a program | `run_program(Program { argv, cwd, vars, bare, input, limit_ms, apart })` gives `Ran { exit, stdout, stderr, timed_out }`, with `exit_number(exit)` and `decoded(bytes)`; `output_of(p)` when only a success matters; `start_child`, `look_at` and `stop_child` for a loop of your own |
| a shell command of a contract | `run_command(command, cwd, seconds)` gives `CommandOutcome`; `command_passed`, `command_failed`, `command_killed`, `command_unrunnable`, `text_tail`, `lines_tail` |
| processes and groups | `signal_group(leader, sig)`, `group_alive(leader)`, `process_alive(pid)`; `ProcessIdentity`, `GroupIdentity` and `GroupState` in `services/processes/identity.blood` |
| a lock | `with_lock(path, subject) { => .. }`, `with_record_lock(path, id) { => .. }`, `with_lock_now(path, held, unusable) { => .. }` |

- `needs { Programs }` stands for all that running a program takes, `needs { Store }` for that and writing files, `needs { UserPlaces }` for finding the homes.
- A program is looked up in the absolute entries of `PATH` only and started by its absolute path. Its environment is that of ari with `vars` changed; `without_git_location()` takes the place of a repository out of it. Tests change the environment with `std.sys.Env.Fixed`.
- A lock names its holder by number and start, never by age, and the protocol is that of 0.18, so both versions exclude each other; do not add a `flock`, which 0.18 would not see. `with_lock` twice on one path in one process waits for itself.

## Files, git and the store

| For | Use |
|-----|-----|
| paths | `join_path`, `resolve_path(base, p)`, `normal_path`, `dir_name`, `base_name(p, ext)`, `real_path` |
| what stands at a path | `exists_at`, `entry_at`, `target_at`, `through_link` |
| reading | `read_file`, `read_bytes`, `names_in` (nothing for a missing directory) |
| directories, removing, modes | `make_dirs(p, mode)`, `remove_file`, `change_mode`, `restrict_directory` |
| writing | `write_atomically`, `write_file_atomically(p, bytes, AtomicWrite { .. })`, `write_exclusively(p, bytes, exists, mode)`, `append_privately` |
| a temporary directory | `make_temporary(prefix)?`, then `defer remove_temporary(directory)` |
| failures | `exit_fault(message, hint)` for one that ari expects and explains, `plain_fault(message)` for any other, such as one of git; `is_exit(f)` tells them apart |
| git | `run_git(cwd, args, GitOptions { vars, allowed, input })` gives `GitOutput { exit_code, stdout, stderr }`; `git_bytes`, `git_errors`, `split_nul`; `run_git_by(without_hooks(), ..)` or another `GitRunner` |
| the repository and its worktrees | `listed_worktrees(root)`, `main_checkout(common, root)`; without git `git_locations(root)`, `worktree_roots(repository)`, `main_checkout_of(repository)` |
| the state of the working tree | `tree_hash`, and `tree_hash_by(runner, ..)` for a runner of your own |
| the files that globs match | `file_hashes(root, globs)`; `files_matching(root, globs)` when their names are enough, since it reads none of them |
| the files of ari | `read_ari_config`, `read_task`, `list_tasks` or `list_tasks_of`, `read_task_record`, `update_record(root, state, id) { record => .. }`, `create_task_files`, `taken_task_ids` |
| homes | `user_home()`, `claude_home()`, `user_state()` and the others of `services/user/homes.blood`; `home_directory()`, `account_home()`; the environment is always `std.sys.Env` |
| who runs ari, and the time | `agent_variable()`, `inside_run()`, `iso_now()` |

- **Never write or remove with `std.sys.Fs` directly.** Its `write` gives a new file to the user alone, where ari leaves that to the umask, and its `remove` also deletes an empty directory. The functions of `platform/` are the only place for both, and no test looks for this either.
- Take the functions of `domain/files/paths.blood` and never `std.path`, whose `join` lets an absolute second path win.
- Compare two paths, or look one up, only after `real_path` or `canonical_path`. They give the spelling of the file system (`platform/spelling.blood`): macOS finds a file by a name in another case, too, and a guard that compares the text would let it pass. They list every directory on the way, about 1 ms for a path of 18 names. A question about more than one path makes one `KnownPlaces` (`platform/known_places.blood`) and asks `known_place(mut known, path)` or `known_real_path(mut known, path)`, which give the same answers and list no directory twice. It lasts for that question only, because files change between two of them; a `ProjectFinder` has its own in `finder.known`. `path: known places` counts the listings. Their tests probe the file system and have a recording for each kind.
- A failure of a file reads as Node writes it (`ENOENT: no such file or directory, open '<path>'`), because some of these texts end up in records and messages.
- `GitOptions.allowed` without an entry means only exit code 0. The working directory of git is always given.
- The tests of git ask questions about small repositories that shell scripts build (`git_scenarios()`). A `git` in front of the search path writes down each command, and the recording holds those too, so ari has to run the same ones.
- The tests of the store carry out the steps of `STORE_STORY` and compare the answers and every file.

## Journal, history, settings files and commands

| For | Use |
|-----|-----|
| the journal | `journal_tail(state, id, count)`, `each_journal_batch(state, id) { events => .. }` |
| settings files of agents | `edit_json(text, value)`, `without_json_comments(text)`, `settings_text`, `write_json_object`, `write_settings`; `InstallAction` with the table `INSTALL_ACTIONS` |
| the files of the program itself | `read_state(path)` gives the value or none; give the fallback for a value that does not pass the reader too |
| writing behind a link | `write_through_links(path, bytes, mode)`, `canonical_path(path)` |
| a check of `ari doctor` | `doctor_pass`, `doctor_warn`, `doctor_fail`, `doctor_check_of(check, hint)`, `doctor_counts`, and `doctor_check_json` for the document |
| what commands share | `project_root()`, `write_warnings(warnings)`, `comma_list`, `optional_text`, `model_option`, `require_outside_run(action, hint)`, `require_terminal(command, verb, gerund)`, `render_gates`, `shell_quoted` |

- **Change a file that a person also writes through `edit_json` only**, or through `write_json_object`, which calls it. It keeps comments, layout, order and line ends, and gives an unchanged value back byte for byte, which is what makes an installation undo itself. Never write such a file with `compact_json` or `clikit.pretty`.
- `write_through_links` follows a link to the file that it names, also when nothing stands there yet; `write_atomically` of the store replaces the link.
- The tests of `edit_json` write values as a person might (`untidy`), change them at random places and compare the edits. Give a file that went wrong a test of its own.

## Gates

| For | Use |
|-----|-----|
| a design | `design_template(title, required)`, `design_report(DesignReading { .. })`, `scaffold_designs(root, pack, id, title)` |
| what a stage came to | `domain/workflow/outcomes.blood`, with the enums `StageClass` and `GateClass` |
| the limit of a review | `review_limit(config, agent)`, `review_limit_detail` |
| what comes next | `next_action(NextInput { .. })`, `startable_tasks(tasks) { task => .. }` with the condition for a candidate, and `next_action_json` for the document |
| commands and their evidence | `run_specs(specs, expect, cwd, label)`; `command_specs(checks)` makes the commands of a contract; `check_run_json` |
| what a person hears meanwhile | the label of `run_specs`, `.None` for silence, and the service `Progress`: a command that has somewhere to write provides a layer of it, every other one has `Progress.Said(.Nobody)` from `main` |
| the worktree of a base commit | `with_base_worktree(root, base, settings) { directory => .. }` |
| the regression gate | `evaluate_regression(RegressionInput { .. }) { action => .. }`, where the closure fails when nobody trusts the configuration |
| what the checks notice | `probe_tests(root, limit)` gives `MutantReport`; it alters files only in the worktree of the base commit, and only regular ones |
| the artifact gate | `artifact_result(ArtifactInput { .. }) { text => .. }`, where the closure gives what must not be committed and `[]` when nothing is compared; `artifact_gate(gate)` gives the `ArtifactGate` of a `Gate` |

- **A gate that could not run has not passed.** `CheckEvidence.ok` comes from `check_evidence` alone: a command that was killed, ran out of time or could not start is neither the pass nor the failure that a stage expects. A failure of a wait is no evidence at all and goes on to the caller.
- **The worktree of a base commit goes on every path.** `with_base_worktree` takes it away after a result, after a failure and after a signal, under `Interrupts.Unheard`. It touches what git keeps for a worktree only when that names the very directory that it made. Never add or remove a worktree in another way.
- The regression gate copies the changed test files into that worktree. A link on the way there is replaced by a directory first, so that nothing is written outside of it.
- `needs { Gates }` stands for all that evaluating a gate takes.
- A course in `regression_courses()` is a repository, a gate and the environment; the recording holds the result, the messages, every git command and what is left. Its commands print what they find, so the output tells how the worktree looked.

## Reviews

A reviewer is an agent that reads a change which may be hostile. It works in a copy of the change that brings no settings, instructions or programs of the change with it.

| For | Use |
|-----|-----|
| `ari review` | `review_command()` and `run_review_command(asked)` in `commands/review.blood`, with `asked_review_options` in `commands/options.blood`; `review_report_json(report)` gives the document, `render_review(report)` the text; exit code 1 unless `report.outcome.ok` |
| one review | `review_task(root, ReviewOptions { .. })` gives `ReviewReport { task, stage, outcome }`; `run_review(ReviewTarget { .. }, agent, mut ledger)` below it |
| the gate | `agent_review_gate(input, stage, mut ledger)`, `stored_review(root, task, stage, reviewer)` |
| the copy | `review_snapshot(root, ReviewedTree { tree, base, id })`, then `with_review_copy(root, base, snapshot) { directory => .. }`, which gives whether the copy changed; the closure keeps the result of the reviewer in a variable of its caller |
| what the copy leaves out | `is_launcher(rules, path, link)` with `launcher_rules(manifests)`, `changed_manifests(git, directory, changes)`, `imported_paths(text)` |
| the prompt and the verdict | `review_prompt(ReviewPromptInput { .. })` gives `ReviewPrompt { prompt, argus }`, `parse_verdict(output, extra_keys)` gives `.Read { verdict, extras }` or `.Unread(problem)` |
| argus | `collect_argus_evidence(ArgusQuestion { .. })`, `start_argus(context, step, argv, seconds)`, `read_argus_output(stdout, changed)` gives `.Report`, `.Failure(message)` or `.Invalid`, `argus_section(candidates, max_bytes)` |
| the answers to argus | `offered_ids(candidates, included)`, `read_offer(snapshot, candidates, location)`, `read_answers(value, offered)`, `send_verdicts(VerdictsRequest { .. })` |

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
- A course in `copy_courses()` is a repository and a change of it; the recording holds the files of the copy, its tree, every git command and what is left. `thrown_copies` makes more of them. None has names that differ in case or normal form only, because a file system may know the difference or not.

## Workflow

| For | Use |
|-----|-----|
| the gates of a stage | `evaluate_stage(StageInput { root, task, pack, config }, mut ledger)`; the ledger is an `Option`, and a review writes down in it that it started |
| the start of a task | `start_task(root, id)`, `start_draft_task(root, id)` give `StartedTask { task, next }` |
| the other steps | `create_task` with `CreateOptions`, `ready_task`, `block_task`, `resolve_task`, `approve_stage`, `amend_task` with `AmendOptions { onto, signing }`; for `signing` see the [decisions](#decisions) |
| the next step | `next_action_for(root)`, which only reads |
| `ari check` and `ari done` | `check_active(root, mut ledger)`; `finish_stage(root, options, mut ledger)` gives `FinishedStage { completion, snapshot }` and calls `complete_stage(root, CompletionOptions { task, success_only }, mut ledger)`; the warnings of both stand in `completion.warnings` |
| lists and views | `tasks_matching(root, TaskFilter { .. })`, `task_notes_listing(root)`, `task_notes(root, id)`; the notes, status, pack and used entries stand in `task` of a row, the place of a note is its number, and `unpromoted_notes(record)` counts those that are no entry yet |
| a change to a done task | `require_done_change(root, config, task, contract_text)` |
| notes and the context | `note_document(root, NoteInput { .. }) { => .. }`; name the failure of a closure that cannot fail: `note_document<clikit.Fault>`; `context_document(root, id, budget)` |
| the documents | the function that gives the result, then the one that ends in `_json`: `created_task_json`, `started_task_json`, `task_view_json`, `stage_check_json`, `completed_stage_json(completion, snapshot)` and the others in `documents.blood` |

- `Workflow` is the bundle of all that changing a task takes. A caller writes `needs { Workflow }`, so that a new service in it changes no other part. What only reads asks for `Programs`, and `context_document` for `FileMode` too, because it writes to the journal.
- A stage that did not pass is `!check.ok` or `!is_completed(outcome)`, and the command turns it into its exit code. `CompletionOutcome.Unavailable` and `CompletionOutcome.Waiting` are not failures of the task and cost no attempt.
- **An interrupted wait is no outcome.** It fails, and nothing is recorded. Evaluating the gates takes long, so `complete_stage` asks `stop_if_interrupted()` once more before it writes.
- **The record is read again under its lock.** What a person decided while the gates ran stays: the result of the gates goes into the record as it is then, and is refused when what the gates judged has changed.
- The ledger is a parameter of its own and `mut`, because `ari run` reads afterwards which reviews started. `check_document` takes it from the environment; give `.None` where no run is involved.
- **An answer keeps its question.** `resolve_task` writes the decision `<question>`, an empty line and `Answer: <answer>` (`answer_entry.blood`), so its id comes from the words of the question. What nobody sees in the question is written out as `\u001b`, and private data and local knowledge are taken out of it. `knowledge.maxEntryBytes` counts the answer only, because a person cannot shorten what an agent asked, so an entry can be longer than that limit; nothing checks it when an entry is read.
- An active decision of the task that holds the same question and answer already stays the only one, and one that holds only the answer, as earlier versions wrote it, gets the question and keeps its id. **Another answer to the same question becomes an entry of its own**, and both are active: ari cannot tell whether the second one replaces the first or adds to it. A person archives the old one with `ari memory <old> --archive --superseded-by <new>`.
- The recordings were made with the text that Blood writes for an answer, so that the stories compare everything else.
- The clock is always `std.sys.Clock`, never a parameter. A test sets it with a layer.
- Expected failures that a caller tells apart have a tag: `FrozenGatesChanged`, `TaskHeldElsewhere`, `TaskDoneOnBranch`, `PointerNotRestored`, `TreeChangedDuringGates` and `UnwritableScope`. Compare with the constant, `f.tag == FROZEN_GATES_CHANGED`, never with a text.
- Checks that were just evaluated are printed in the order in which the gates put them together, those of a record in the order of their names. `evaluated_gates_json` does the first, `gate_results_json` the second.
- A story is a list of steps, `["approveStage","one","Ada",false]`, that a test carries out in a repository of its own (`task_lines`). After each step it compares the answer or the refusal and every file under `.ari/` and in the state directory. `task_steps_of` reads the short forms, `StoryKind.Commands` compares the git commands too, `["in","other"]` goes on in the worktree `other` beside the repository and `["in",null]` back in the repository, and `.git/meddle` with `.git/meddle.when` changes something while ari works. Durations are settled to 0.

## Signatures

| For | Use |
|-----|-----|
| what a signature says of itself | `signer_evidence(armoured)` gives `SignerEvidence { key_type, namespace_name, hash_algorithm, touch }` or fails with `SignerRefused { why }` |
| a public key | `signer_key(text)` gives `SignerKey { key_type, key }`, `signer_fingerprint(text)` |
| an allowed signers file | `signer_line(line)`, `signer_lists_principal(text, principal)`, `signer_changes(before ?? "", after ?? "")` |
| whether a key is listed | `signer_listing(text, principal, public_key, now)` gives `.Listed` or `.Unlisted(window)`; `now` is in milliseconds |

- Nothing here proves a signature: only `ssh-keygen` does. Ask `signer_evidence` after it, never instead of it.
- Anybody can write a signature or a list. Check a length against what is left before you add it to a place, and never take a count from the text as the size of something.
- `working_signers` and `signers_at`, which read the file from the disk and from git, are part of the [decisions](#decisions).
- The tests make a key with `ssh-keygen` in a temporary directory. Its signature differs in each run, so a recording keeps only what does not depend on the key.

## Shell commands

| For | Use |
|-----|-----|
| the commands of a line | `shell_commands(text)`, `shell_every_command(text)?` with the code inside other code; both give `ShellCommand`s |
| what a command is | `shell_command_words`, `shell_simple_words`, `is_shell_reader`, `shell_runner`, `shell_git_call(args)` |
| programs that read code | `is_shell_name(name)`, `is_interpreter_name(name)`, `shell_runs_code(name)` |
| where a command runs | `place_shell_commands(mut placer, commands, shell_start(cwd))?` with one `ShellPlacer { roots }` for everything on a command line |
| what it passes on | `let flows = shell_flows(placed)` once for a list, then `shell_flow(placed, flows, i)`, `is_shell_quiet(placed, flows, i, flow)`, `shell_feeds_later(flows, i)` |
| what it writes | `shell_steps(mut known, commands, cwd)?` gives `ShellSteps { directory, bases, steps }` |
| whether an agent may run it | `shell_decision(mut finder, command, cwd)?` |
| whether an agent may write a file | `edit_problem(mut finder, path)?`, `write_problems(mut finder, targets)?`; `home_problem(mut finder, path)?` and `home_shell_problem(mut finder, text, cwd)?` for the files of ari in a home |
| a guarded path that a command only names | `mention_of(mut finder, commands, query, writer)?`, `mention_reason(mention, writer)` |

- The hook decides by these words which commands it stops, so a word that is split in another way is a hole. The recordings of `shell:` hold generated lines with the words that 0.18 gave. After a wanted change assert its lines in the test, whole.
- The order of the rules in `shell_token` counts: each token starts where the one before it ended, and the first rule that fits takes it.
- An agent writes these lines. Read each text once, call nothing that calls itself for each level, and work out for the whole list what every command asks for: a hook that is slow on a long line may be ended before it answers. `shell_every_command` reads each level again for the one above it, so it refuses more than 1,000 levels and stops when `Interrupts.Until` says that the time is over. The hook turns that failure into its answer that it could not check the command; never go on with the commands read so far.
- `ShellPlaced.names` holds only the variables that a later question about the command can ask for: those that it or the command behind it mentions, the exported ones when it starts git or another program that reads code, and all for `eval`. `exported` is empty for every other command.
- **A failure of `shell_decision`, `edit_problem` or anything below them ends in a denial, never in an answer of the part that was read.** They fail when the time is over, when a line holds too much code inside other code, and when its directories double too often. Each `cd` that may fail doubles the directories in which the next command may run, so twenty-five of them are enough for that.
- What ari cannot tell counts as guarded: a pattern that cannot be translated matches, a directory that is not known may be the one of a project, and a project whose state cannot be read is one with a task.
- The recordings of `policy:` hold whole decisions over the repositories and homes of `policy_tests.blood`. The commands are only read, never run.
- Made lines rarely meet a rule that needs three things at once, so `policy_rules_tests.blood` holds lines for one rule each. A new rule needs a test of its own that asserts the decision; see that it fails without the rule. A test asks with one finder for a whole group; ask with `fresh: true` where it matters which projects are open already.
- A name in another case has two recordings, `policy-any-case` and `policy-exact-case`, because file systems differ. On macOS the second one is compared only with `TMPDIR` on a case-sensitive volume, in a directory whose name holds `.blood-tmp-`.

## Trust

| For | Use |
|-----|-----|
| asking before a command starts | `require_trusted_config(TrustContext { root, config }, action)?` |
| asking without a person | `is_trusted(context, commands)?` |
| the state | `trust_status(root, config)?`, `needs_trust(status)`; the state is a `TrustState` |
| giving and taking it | `grant_trust(root, config, shown)?`, `withdraw_trust(root, sha256)?` |
| keeping it over an edit of ari itself | `carry_trust(root) { => .. }?` |
| `ari approve --config` | `show_or_grant_trust`, `revoke_trust`; `trust_report_json` and `revoke_report_json` give the documents, `render_trust` and `render_revoke` the texts |

- **Whatever starts a command that the configuration or a pack names calls `require_trusted_config` first**, or asks `is_trusted` with the exact command where nobody can be asked. The checks of a contract are not among them.
- When something cannot be read, the answer is no: a configuration or a pack is a failure for the caller, and a record that is damaged, too large or not the own one counts as none. Never catch one of these failures to go on.
- A new way to run a command from a file of the repository belongs into `trust_document` and into `trusted_commands`: the first one asks again after a change, the second one shows the command. Leave a new section out of the document while it is not set, because every record that people have holds the digest of today.
- `clikit.can_ask(false)` in the guard is right for `--json` only because the command line provides `CommandConsole` with `json` then. Keep it that way for every command with a document.
- A test of trust has a home of its own, and `trust_act` stops when the records would lie outside its directory. Never let one reach the records of the person who runs the tests.

## Decisions

| For | Use |
|-----|-----|
| who signs | `decision_signer(root, id)?` gives an `Option<DecisionSigner>`, a plain value: show its `summary` before the question and pass it on with `signing_by(signer)` |
| signing | `signed_decision(SigningInput { root, config, record, kind, signing }) { record => .. }?`; `signing` is `.Nobody`, `.By(signer)` or `.Rehearsal`, which stops with the tag `REHEARSED_TAG` where the signature would be made |
| recording it | `seal_decision(fresh, signed, kind) { record => .. }?`, inside the lock of the record |
| what counts here | `counted_approvals(LocalDecisions { root, config, record }, approvals)?` gives `.None` when every approval counts, `require_signed_decisions(local)?` |
| the rule in force | `decision_policy(root, config, record)?`, `requires_signing(config.signing)` |
| the settings of git | `signing_setup(root)?` gives `.Ready(setup)` or `.Unready(why)`, `is_trusted_scope(scope)` |
| messages and signatures | `sign_message(..)?`, `verify_message(MessageQuery { .. })?`, `verify_signature(SignatureQuery { .. })?` |
| what a signature backs | `decision_problems(entry, record, DecisionMatch { .. })`, `backing_of(record, index, kind, options) { entry => .. }`, `judged_decisions(record) { at, in_force => .. }` |
| the allowed signers | `working_signers(root)?`, `signers_at(root, commit)?` |

- The payload is signed text: a byte that differs makes every signature that people have made worthless, and those of 0.18 with them. Never change `decision_payload`.
- **Never let a failure turn a rule off.** A base commit whose configuration only this version refuses is a failure when it asks for signatures, not a base without a rule. `is_refused_here_alone` knows those refusals by their words, so a new one that `docs/ariadne/changes-from-ts.md` lists under values or configuration belongs into it too.
- `ssh-keygen` from the search path checks signatures, and never the `gpg.ssh.program` of the user, which could accept everything. That setting names the program that signs, and it counts from the global and the system settings only.
- The program that signs talks to the person. `run_aloud` gives it the standard input of ari and passes on what it says while it runs; use `run_program` for everything that asks nobody.
- `fixtures/stand-ins/ssh-keygen` signs in the clear for the recorded stories. No word of the real program may get into a recording, because its versions differ; `decision-real.txt` holds only whether a signature was good.

## Presence

| For | Use |
|-----|-----|
| the way that counts | `resolve_presence(root)?` gives a `PresenceChoice`: `.Key { setup, require_verified, pinned }`, `.TouchId` or `.Terminal`; `method_of(choice)` names it |
| asking | `confirm_presence(choice, PresenceRequest { digest, reason, screen, kept })?`, inside `one_touch_at_a_time(method, kept) { => .. }?` |
| a signature with a touch | `with_touch(signer, choice, kept)`: `signed_decision` then refuses a signature that shows no touch, or one of another key |
| keys that a person has pinned | `require_pinned_keys(choice, roots)?`, `security_key_signatures(roots)?` |
| what agents may start | `read_agent_permission()?` gives `.Absent`, `.Valid(permission)` or `.Invalid(why)`; `agents_may_start()?`, `agents_may_open_dialog()?` |
| what a person has chosen | `read_presence_preference()?` |

- **`Presence` has no default layer, and only `ariadne.main` provides `Presence.Live`.** A command that asks a person says so with `Presence` in its `needs`. Give the service no default: a test that forgot the stand-in would open a dialog on the machine of a person.
- No test opens a dialog, asks for a finger or a key, or uses a key of a person. `Presence.StandIn` answers what `ARI_TEST_PRESENCE` says (`accept`, `cancel`, `hold` or `unavailable`) and fails without it. A test of a command that asks a person starts `.build/helper`, which has the stand-in, and never `.build/ari`. `safety_tests.blood` looks for all this in the sources and in both programs.
- A way that a person has chosen never gives way to another one, and a file that cannot be read permits nothing. Do not turn one of these failures into the next best way.
- `require_touch` reads only what a signature says about itself. Call it after `verify_message` or `verify_signature` has accepted the signature.
- The lock `~/.ari/confirm.lock` holds for both versions, because one touch must not answer two requests.
- The stories of `presence_tests.blood` use a nonce that is the same in every challenge. Signatures of security keys come from throwaway keys made from fixed seeds.
- Whether the real dialog opens and a real key blinks is for a person to try: no test can show it.

## Approvals

| For | Use |
|-----|-----|
| a proposal | `DecisionProposal`, whose content is a `Suggestion`, `.Answer { text }` or `.Contract { reason, onto }`; `write_proposal`, `withdraw_proposals`, `read_proposals`, `is_stale_proposal(proposal, record)`, `settle_proposal`, which gives a warning or nothing |
| the code of a decision | `item_code(view)`, `read_item_code(word)`, `accept_codes_command(codes)` |
| a decision | `PendingDecision { id, verdict }` with the `Verdict` `.Stage { by }`, `.Answer { text }` or `.Contract { reason, onto }` |
| the state that it is frozen to | `read_task_state`, `stage_to_decide`, `require_decidable`, `frozen_state`, `present_gates_hash` |
| comparing with what was shown | `require_same_state(root, expected, kept)`, `require_same_basis`, with `ExpectedState { decision, frozen, record }`; the member `guard` of a `DecisionSigner`, `.Some(ShownGuard { shown, kept })` |
| recording | `record_decision(root, decision, signing)?` gives `RecordedDecision { record, outcome }`, `rehearse_decision(root, decision)?` |
| what waits for a person | `collect_inbox(root)?` gives an `Inbox { candidates, command, warnings }`, `find_holding(root, id)?` a `Holder { held, warnings }`; a `Candidate` is `.Task` or `.Trust`, and `item_of(candidate)` gives its `InboxItem` |
| the list for a person | `listed_inbox(root)?`: the inbox without the questions of tasks that are done on the default branch. Show a person this one, and look codes up in `collect_inbox` |
| what a person picks | `choice_of(root, decision)?` gives a `TaskChoice`, `chosen(candidate, typed)` a `Choice`, `in_recording_order` |

- **A proposal records nothing.** Only `record_decision` changes a task, and only after a person confirmed their presence.
- A `FrozenState` holds the parts that matter for a decision. A part without a value (`.Some(.None)`) is something else than one that is not there (`.None`): the code of the decision and the guard depend on it.
- The guard comes before the touch: `signed_by` compares what is about to be signed with what was shown, and asks for no signature when they differ. A decision that needs no signature has no guard, so its caller asks `require_same_state` after the confirmation.
- `settle_proposal` runs after the decision stands, so a failure is only a warning. An interruption stays one.
- A task is held by one working tree: the pointer counts first, then a copy that is active or blocked, then a contract that changed after the task was done, then a proposal. The decisions of the others are not listed.
- What cannot be read is a warning of the inbox and never ends it, but for a signal: a list that a signal cut short looks like a list with nothing in it.
- The code of a decision holds the real path of its working tree, so a recording cannot hold it. The step `inbox` proves each code by the view that it stands for and records the view.
- A story shows a decision with the step `show`, changes what was shown with `alter`, and records with `decide` (`alone`, `signed` or `shown`).

## The commands approve and propose

| For | Use |
|-----|-----|
| the commands | `approve_command()` and `propose_command()` describe them; `run_approve(flags, id, json)?` and `run_propose(flags, id)?` give a `clikit.Outcome`. `run_approve` needs the bundle `Deciding`, which holds `Workflow`, `PresencePrompt` and `UserPlaces` |
| several decisions at once, or one | `decide_together(here, picked, json)?` gives a `Vec<Decided>`, each with the `DecidedOutcome` `.Recorded(what)`, `.Failed(fault)` or `.NotReached`; `decide_one(here, choice, json)?` gives the one `RecordedDecision` |
| the list and its codes | `decide_from_list(here, json)?`, `accept_codes(here, codes, json)?` |
| the screen and the dialog | `decision_screen(here, prepared, agents_start)`, `revoke_screen(root)`, `screen_text(screen, ending, look)`, whose width and colours `screen_look(json)` gives; `dialog_reason(choices, quoted)?` |
| the texts and the document | `render_inbox(items, command)`, `render_refused_items(items)`, `render_decided(decided, colours)`, `decision_report_json(decided)` |

- **Nothing is recorded before the person confirmed all of it.** `decide_together` rehearses every decision, shows one screen and asks once. Another command that records what a person decides calls it, or `decide_one`, and never `record_decision`.
- What the person confirmed is compared with the present state after the confirmation, and again before each decision after the first one. A failure of the first decision is the failure of the call; a later one is the outcome of its decision, and those behind it are `.NotReached`.
- An interruption is never the outcome of a decision: it ends the call. What was recorded before it stands.
- `decisions_text(choices)` and `revoke_text(root)` are the texts whose digest a security key signs. They hold the real path of the working tree, so the step `pictured` of a story compares the texts and not the digests.
- An agent that runs `ari approve` without arguments gets the list, even at a terminal: `decide_from_list` asks only when `clikit.can_ask(json)` holds and no variable of an agent is set.
- The form puts what can be recorded as it is before what needs a typed text. That order is for the eye only: `in_recording_order` has the one in which the decisions are recorded.
- A story runs the two commands with the step `["ari", {}, "approve", ..]`. `{"tty": true, "answers": [..]}` puts a person at a terminal who gives these answers, and `<answer some-task>` stands for the code that the list shows then. `usage` gives the exit codes and refusals of many command lines.
- In a linked working tree a story starts a task with `startTask`: `begin` writes below `.git`, which is a file there. A step that is refused does not end a story, so assert the answer of each step.
- The question for one key needs a real terminal: `decide_seat_tests.blood` runs the act `approve` of the helper program there, in a home of its own and with the stand-in for the dialog.

## The commands task, next, check, done and scope

`task_command()`, `next_command()`, `check_command()`, `done_command()` and `scope_command()` describe the commands. `run_task(TaskFlags { block, label, title, pack, priority, ready, scope, start, status }, id, json)?`, `run_next()?`, `run_check()?`, `run_done()?` and `run_scope(staged)?` run them, and each gives a `clikit.Outcome`; `title` is the text of `--new`.

- `commands/options.blood` turns the options of a command line, a JSON object whose members have camel case names, into the flags of a command: `asked_task_flags(options)` and one function for each other command that has options.
- The exit code of `check`, `done` and `scope` is that of the `Outcome`: 1 when a gate, the stage or a file fails, which is an answer and no fault. A fault means that ari could not judge.
- `ari scope` has the tier `internal`: help leaves it out, `--help --json` lists it.
- `ari task --block` tells what it left out of the question on stderr, and only without `--json`.
- Stories run them with the step `["ari", {}, "task", ..]` of [approve and propose](#the-commands-approve-and-propose).

## Verify

| For | Use |
|-----|-----|
| the commits of a run | `base_window(..)?`, `all_window(head)`, `local_window(root, head)?`, `empty_window(mode, head)`; `in_range(window, commit)`, `range_fork(window)` |
| the rules of the range | `range_policy(root, commits, PolicySource { command, reference })?` gives a `RangePolicy`; `policy_at(root, commit, source)?` |
| the past of a task | `task_history(root, window, record)?` gives a `TaskHistory`: the versions, the authority, the finish, the frozen values and the proven base; `continuity_problems(..)?` |
| the gates of an earlier commit | `reference_gates(mut context, history, task)?`, `gates_of(mut context, commit, name)?`, `artifacts_at(mut context, commit, pack, id)?`; the context keeps what it has read; `finished_gates(..)`, `matches_frozen_gates(..)` |
| the contract when a stage passed | `contract_when_passed(..)?` gives `.Unchanged`, `.Found { .. }` or `.Missing { .. }` |
| the report | `VerifyReport`, and `verify_report_json(report)` for the document |

- **CI relies on this part, so an answer that is too kind is the worst mistake.** When something cannot be read, never take that for "nothing to find".
- A file of an earlier commit that is not valid is left out. Go through `stored_json` and `readable` for that: they leave out what both versions refuse, and fail for what only this one cannot read, because the two would otherwise judge by different files without a word. `contract_at` fails in the same way for a glob that this version cannot match for certain, because parsing a contract does not judge its globs.
- **The rules of a range come from the commit that it is compared with.** A configuration there that cannot be read is refused with `VerifyRefConfigInvalid`. `decision_policy` falls back to the working tree in the same case, on purpose: do not make one like the other.
- `World` of `world_tests.blood` makes a history without a program of ari: `plan_in`, `start_in`, `pass_in`, `finish_in`, `accept_in` and the others write what ari would have written, `write_in` and `keep_record` write what somebody forged, `commit_world` commits it with any parents, and `check_out_world` puts the branch into the working tree. A commit has a time that the world gives it, so its hash is the same on every machine.
- The recordings `verify-history*` keep every answer about the histories of `HISTORY_STORIES` in full, and `made_histories_tests.blood` throws histories and forges them, with a digest in the recording. For a new question tell a history of its own and assert the answer in the test.

### Recomputing

| For | Use |
|-----|-----|
| the whole run | `verify(root, mode)?` with `VerifyMode` as `.Base(ref)`, `.All` or `.Local`; it needs `Judging`, which is `Workflow` and `CommitAnswers`, and its messages go to `Progress` |
| what a task changed | `changes_of_task(ChangesInput)?`, `task_window(ChangesInput)?` |
| the plan of a task | `plan_task(..)?` gives a `TaskPlan`. A `PlannedGate` says in its `GateWork` what is left to do, and `settle_gate` does it |
| scope and locks | `scope_outcome`, `locked_outcome`; the trees that the second one reads stay in the context |
| the checkout | `CheckoutGuard` in the context holds the state before the first command and who changed it |
| paths that no task covers | `range_coverage(mut context, source, selected)?`; `is_coverage_refusal(tag)` knows the tags of a range that nobody can assign to tasks |
| people and signatures | `signing_source(..)?`, `decision_review(..)?`, `person_findings`, `review_gate_findings`, `omitted_gate_problems` |
| the output in a report | `public_tail(text)?` |

- **A question about a commit that a full hash names goes through `known_commits.blood`** (`known_file_at`, `is_known_commit`, `known_parent_of`, `is_known_ancestor`, `known_common_ancestor`), because a run asks about the same few commits again and again and each question starts git. Whoever starts `verify` provides `CommitAnswers.Kept`. Answers count only from `begin_reading(root)` to `CommitAnswers.end()`, while `verify` reads and before it runs a command, and only for one state of one repository: the root, its git directory, and what `shallow` and `info/grafts` hold, since both change the parents of a commit. `refs/replace` changes nothing, because every git of ari runs with `--no-replace-objects`. Nothing is kept about a name that moves, about a question that failed, or that git lacks something, since a fetch may bring it.
- **Every plan is made before the first command starts**, since a command may change what git says. `settle_in_order` then goes through the tasks in the order in which they began.
- `shared_run` starts a command once for all tasks that ask for it alike. After one that changed the checkout it gives `.None`, and the gate fails: whatever ran then would judge something else than the commit. A new way to start a command has to go through it, or through `guarded_start` and `note_change` like `regression_outcome`.
- Ask for the trust of a configuration at both places: when a gate is planned, where a missing trust makes it attested, and once more right before its command starts.
- `.Local` runs before each push and starts no command. `without_commands` takes those gates out and says so.
- `tell_history`, `tell_people`, `tell_scope`, `tell_command`, `tell_coverage` and `tell_signed` make the histories whose whole reports `assert_same_reports` compares. A story starts a few hundred programs, and a test has 300 seconds, so a group has several tests with a recording each (`verify-history-<part>`, `verify-run-<part>`) and about a dozen stories. For the stories of `tell_history` it also compares what ari reads in the history. A new story gets a test of its own that asserts the report. Nothing in a recording may be text of `git` or of a shell: a command of a story that fails prints its own words.

### Reporting

| For | Use |
|-----|-----|
| `ari verify` | `run_verify(VerifyFlags)?` gives a `clikit.Outcome` whose code is 1 when a task failed, a path is uncovered or a check regressed |
| `--replay` | `replay(root, since)?`, `DEFAULT_REPLAY_SINCE`; the document comes from `replay_report_json` |
| the texts | `render_verify`, `render_replay`, `verify_line`, `without_log_commands` |
| the messages meanwhile | the layer `Progress.Said(.Verify)`, which writes to standard error |

- **What a command printed and what a person wrote must not leave its place in the text.** A log of CI would read a line that starts with `ok` as a verdict, and `##[` or an escape sequence as an order. So the text is put together first, and then every line goes through `verify_line`; output and commands also go through `without_log_commands`.
- The document of `--json` keeps the output as it was, without its private parts, and in the bytes that 0.18 writes.
- The tests start the built program in a fixture and compare standard output, standard error and the exit code.

## The agents of a repository

What a person and an installation write below `agents`, `routing` and `review` of `.ari/config.json`. Which program an agent of the configuration starts is in "Agent processes and the ledger".

| For | Use |
|-----|-----|
| the presets | `agent_presets()`, `preset_named(name)`, `require_preset`, `preset_roles(preset)`, `preset_entry(preset, role, model)` |
| the programs of agents | `detect_binary(binaries)`, and `detect_binaries(lists)`, which asks all programs at the same time |
| the entries of a configuration | `add_agent(root, NewAgent { preset, name, role, model })`, `remove_agent(root, name)`, `list_agents(root)`, `describe_ref(ref)` |
| who works and who reviews | `routing_edit(text, RoutingChoice { task, review })` gives `RoutingEdit { changes, next }` and writes nothing |

- **A configuration that ari would refuse is never written.** `add_agent`, `remove_agent` and `routing_edit` check the next configuration first. They know nothing of trust: a caller that writes for a person does it inside `carry_trust`, as `commands/agents.blood` does, so that trust goes on only where it was before.
- A program that is asked for its version gets the base variables only, no input, and five seconds. Whatever it started ends with it, also when a signal ends ari.
- Tests name their stand-ins `ari-stand-in-<name>` and put them on a search path of their own. Never look for the program of a real agent in a test.

## Agents, the active task and its scope

| For | Use |
|-----|-----|
| what ari knows of an agent | `hook_adapters()`, `hook_adapter(name)`, `implemented_events(adapter)`; `HookAdapter` holds it, `HookAgent` names it, and the names of the events stand in `HOOK_EVENTS` |
| an event of an agent and the answer | `hook_input(agent, event, payload, cwd)`, `render_decision(agent, event, decision)`, `hook_handler(agent, command, registration)` |
| the active task | `open_active_workspace(root)`, or `open_active_workspace_at(root, place)`, which runs no git; `contract_drift(task, text)` |
| the scope | `check_scope(root, staged)` gives `ScopeReport`, with `scope_report_json` for the document; `artifacts_of(root, contract)` |
| the projects that govern a path | `ProjectFinder {}`, `governing_projects(mut finder, path)`, `project_at(mut finder, path)`; both give places in `finder.projects` |

- `hook_input` and `governing_projects` fail when they cannot tell what an agent is about to do. A hook that asks for permission denies then; never turn such a failure into "nothing found".
- The recordings of `scope_scenarios()` and `project_scenarios()` hold the git commands too, so ari has to run the same ones.
- A `ProjectFinder` serves one decision and keeps what it found, git included: a question to git that belongs to a decision passes `found: project.git.clone()`, so that the search path is read once.

## The events of an agent

| For | Use |
|-----|-----|
| `ari hook` | `run_hook(agent, event)`, which writes `stdout` of the response as it is and nothing else |
| the answer to an event | `respond_to_hook(HookQuestion { agent, event, payload, cwd })` gives `HookResponse { stdout, warning }`; `evaluate_hook(input)` below it gives `HookOutcome { decision, expired, warning }`, and `decide_in_time(input, limit_ns)` is its part before an edit and a command |
| the start of a session | `session_start(workspace, agent, mut warnings, scope)`, `session_brief(workspace)`, `session_outcome` |

- An event goes through `respond_to_hook`: it reads the payload, asks `evaluate_hook` or `session_outcome`, and renders the answer for the agent. A failure on the way **denies** an edit and a command; every other event goes on with a warning on stderr. An interruption is no failure and ends ari.
- `hook_payload` keeps eight levels of a payload and puts `null` below them. A new field that lies deeper needs a larger `PAYLOAD_LEVELS`.
- A decision has 20 seconds. `Interrupts.Until` ends only waits, so what works on a long text without a wait has to be fast by itself.
- A part of a session start that cannot be built is left out with a warning (`session_part`); it never costs the agent the rules.
- The hook of the user stands back where the agent runs the hooks of the project. When ari cannot tell, it says so to the person and to nobody else. It takes a project as trusted only in settings that it can read whole: a file that it refuses means that it cannot tell.
- Stories compare events with the step `["hook", agent, event, payload]`: `HOME_STEPS` first, which gives the story a home of its own, `own` for a file there and `owned` for all of them. `StandingPlace` keeps an event without a working directory in the fixture; without it a test would write into the state of the repository that it runs in.

## Installing, checking and updating

[A guide of its own](src/services/install/AGENTS.md) covers the files that ari shares with their owner (`install_managed_file`), the plan and the command (`detect_install_state`, `plan_install`, `execute_plan`, `run_install`, `run_user_install`), the way back (`run_uninstall`), the permission for agents (`allow_agents`) and `ari doctor` with its checks (`run_doctor(cwd, version)`, `check_receipts`, `check_signing`, `run_state_checks`, `check_leftovers`, `check_executable`, `coverage_checks`). **Read it before you write a test that installs or removes anything**: it says how such a test stays away from the home of a person.

## Updates

[The same guide](src/services/install/AGENTS.md#updates) tells how ari learns of a newer version and installs it, and how no test asks a real server.

## Agent processes and the ledger

Everything that ari starts because the repository names it, agents, review tools and the notify command, goes through `run_trusted_process`. It needs the bundle `AgentStarts`; `run_agent_process` needs `TrustPrompt`, because it asks a person itself.

| For | Use |
|-----|-----|
| choosing an agent | `select_agent(config, AgentRequest { agent, model, route, role })`, `agent_argv(agent, prompt)` |
| its environment | `minimal_environment(names)`, `agent_environment(agent)`, `with_absolute_path(environment)`; an environment is a list of pairs, and `with_variable(vars, name, value)` sets one |
| running an agent | `run_agent_process(agent, prompt, AgentProcess { root, config, cwd, vars, stdout, seconds }, mut recorder)`; `run_held_agent(.., spawned)` hears of its group before it runs |
| running another program | `run_trusted_process(TrustedProcess { .. }, mut recorder) { action => .. }`, and `run_held_process(.., trust, spawned)` |
| the ledger | `run_ledger(paths, run, task)`, `ledger_from_environment(root, task)` |
| who writes into it | `task_recorder(ledger, fields, usage)`, `review_recorder(ledger, fields)`, `notify_recorder(paths, run, heading)`, `no_recorder()` |
| its lines | `read_turns(paths, run)`, `open_task_turn(lines, task)`, `record_settled(ledger, fields)`, `close_open_reviews(ledger, turn)` |
| totals and usage | `task_totals(paths, run, task, unavailable)`, `totals_json(totals)`, `UsageReader { parser }` with `feed_usage(mut r, bytes)`, `finish_usage(mut r, exit_code)` |
| the paths | `run_paths(root)`, `run_paths_under(common, main)` |

- **No program of the repository starts before a person trusts its commands.** `trust` runs first, in front of the ledger and the start, and its failure is the failure of the call. Never pass a closure that does nothing. `run_agent_process` and `run_held_agent` pass `require_trusted_config`, and `agent-story` runs both of them before anybody trusts the repository and after its commands changed.
- **A child gets the variables of `vars` and no other one.** Neither the environment of ari nor the place of its repository or the mark of its run reaches it in another way; the test compares every name and value that arrives, for made-up environments. Never print or record a value of the real one.
- A recorder is data. When the process has ended, also when that failed, call `note_recorded(mut ledger, recorder)`: only then does the ledger know the turn that the next review belongs to.
- A held program stands behind `/bin/sh`, which waits for a line on its standard input and replaces itself. So the lease names its group before it runs, and it never runs when ari dies in between. It takes no input of its own.
- A program is over when its first process, its group and its outputs are. The group gets five seconds after SIGTERM, ten with `gentle`; an output that a process outside the group holds open is given up after five, or at once after a signal. ari looks at the outputs once more after the end before it gives them up, so the last lines are never lost.
- A line of the turns file that this ari does not know is passed over, in both versions. A new member would make every line unknown to the older one, so a change to a line needs a new `v`.
- The totals count in doubles, and `two_digits_after_point` rounds like JavaScript's `toFixed(2)`: Blood's own formatting rounds a tie to the even digit.
- Agents in tests are shell scripts in the directory of the test. **Never start a real agent**, and give each fixture a home of its own. A stand-in that is killed says nothing (`exec 2>/dev/null`), because shells report that in their own words.

## The run of one task

| For | Use |
|-----|-----|
| a run | `run_agent(root, RunOptions { agent, model, task, output, run, resume, unattended })` gives `RunReport { task, agent, ending, settles, turns }`, then `run_report_json(report)`; `ending` is a `WorkerReport`, which is also what a worker leaves behind |
| who takes note of the agents | the service `RunHooks`: `holds_agents()`, `on_spawn(group, mark)`, `on_exit()`, `on_settled(settled)` |
| going on with a run | `RunResume.Interrupted`, `.Settle`, `.Recorded`, `.Gone`, with the names in `RUN_RESUMES` |
| the prompt | `run_prompt(root, id, PromptLead)`, `unattended_block(id)`; [the reference](../../docs/ariadne/reference.md) quotes the block, so change both |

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
- **The end of a stage writes in this order:** the line of the journal, the record, then the snapshot; at the last stage the record, the removal of the journal, then the active task. What a stop in between leaves is what both versions go on from. The story `writes-order` in `services/workflow/finish_tests.blood` pins it: a stand-in for git notes the files at each command.
- **A story with agents** goes through `compare_runs(recording, [(title, story)])`. `["agents", {name: script}, {settings}]` configures shell scripts as agents, and the step `runAgent` gives the report, the prompts, the calls of the hooks and the new lines of the turns file. An agent that needs ari calls `"$HOME/bin/ari" <time> done`, `block <id> <question>` or `note <text>`, a stand-in of the fixture (`testing/loop_helper.blood`); never let one call `ari` from PATH, which is the ari of the user.
- **What someone else does between two turns** cannot come from the agent, whose group ends with it. `MEANWHILE_STORY` in `services/run/run_silent_story_tests.blood` lets the stand-in for git (`.git/meddle`) do it, in the first git command after the line `settled` in the turns file. ari waits for that command, so the order depends on no clock.
- **Stories take their time from git:** each step runs ari's own git commands, about 13 ms each on macOS. `/usr/bin/git` of macOS only looks for the git of Xcode and starts it, which doubles that time; `quick_path()` of the stories of `verify` puts the real one in front. It is a link there, so a test that counts what ari asks the file system cannot use it. The tests of an area run side by side only as far as the `blood` processes of the machine leave slots, so both the sum and the longest test count. Give a story that waits or takes over ten seconds a test and a recording of its own. `assert_same_tasks` puts the stand-in for git into a story only when a step names `.git/meddle`, because it doubles the time of each command. `--slowest 20` behind `scripts/test.sh` lists the times.

## Leases, locks and branches

| For | Use |
|-----|-----|
| leases | `read_lease`, `list_leases`, `write_lease`, `update_lease(paths, id) { lease => .. }`, `remove_lease`; `store_lease` for a caller that holds the lock, `with_lease_lock(paths, id) { => .. }` |
| the lock of a run | `take_run_lock`, `take_free_run_lock`, `release_run_lock`, `read_run_lock`; a run asks with a `RunClaim`, and `TakenLock` tells which dead run it replaced |
| git in a worktree of the run | `queue_git`, `task_git`, `queue_revision`, `is_queue_ancestor`, `move_ref(cwd, RefMove { ref, from, to })`, `delete_ref`, `task_head` |
| other commands there | `run_limited(cwd, argv, seconds)`, `reason_of(fault)` |
| the place of the worktrees | `resolve_location`, `require_usable_location`, `ensure_excluded` |
| the branch | `read_tip`, `apply_start_rule(paths, root, RunStart { run, branch, head })`, `move_branch(paths, root, BranchMove { branch, from, to })` |
| who holds a task | `claims_elsewhere`, `holder_of`, `done_on_branch` in `claims.blood` |
| a worker | `self_argv(args)`, `worker_words(id, options)` without the ari in front, `start_worker(paths, WorkerTask { run, id, worktree }, options)`, `stop_workers(move workers)`, `read_worker_result(path)` |

- **The number of a process means something only where it was given.** Ask `owned_here` before you look for the process of a lock; a lock from another place counts as alive, and only a person removes it.
- **A branch moves only from where ari left it.** `move_branch` writes the next commit into the branch file first, so that a run that dies in between knows its own move again, and gives git the old commit along with the new one.
- A question to git about a branch or a worktree of the run goes through `queue_git`, which drops the variables that name another repository; for the contents of files it is `read_blobs_with(root, objects, without_git_location())`. `run_paths` and `claims_elsewhere` keep those variables. `run_limited` drops them too, and it asks nobody for trust: its caller does.
- A `StartedWorker` is linear. Keep all of them in one `Vec.new_linear()` and give them to `stop_workers` on each way out; a signal goes to a worker only while it runs, because its number belongs to somebody else afterwards.
- A story in `queue_story_tests.blood` is a script that makes repositories and a list of acts, whose answers are compared with a recording. Each has a home of its own, and **the story refuses to start when `require_own_home` or `require_inside` finds a place of the user or an act outside of it**. A new act goes into `queue_act`, and its answer is asserted in the test. `vars` is what the environment has beside the one of a fixture.
- The words of a failing git come from a stand-in in the `bin` of the story.

## Every ready task

| For | Use |
|-----|-----|
| the command | `run_run(RunFlags)`; `run_queue(launch, QueueOptions { agent, model, output, workers })` gives a `QueueReport`, then `queue_report_json(report, order)`; `hold_run(root, id)` and `run_held_agents(root, held, options)` for one task |
| the state of a run | `Queue` (`queue_state.blood`), handed on as `mut q`; `patch_lease`, `enter_task`, `enter_task_with_stage`, `report_entry` |
| what an earlier run left | `recover_one`, `recover_leftovers`, `adopt_live`, `await_adopted`, `end_adoptions` |
| the next task | `queue_candidates(mut q, tip)`, `goes_on(lease)`, `tasks_conflict(left, right)` in `domain/run/overlap.blood` |
| the steps of a task | `start_new_task`, `drive_lease`, `settle_run`, `integrate_lease`, `within_task` |
| several at once | `run_pool(mut q, mut pool)`, `await_worker`, `settle_worker`, `take_back`, `settle_crash` (`pool.blood`) |
| the report | `newest_report(paths)`, `parse_report_text(text, path)` |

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
- **A story is a shell script** behind the words of `scripts/queue-story.sh`, run in an empty home. Its `ari` is the program itself, which refuses to start in another home and with `approve`; `person` is `.build/helper`; `scripts/queue-story.pl` takes out what differs from run to run. `compare_queues(recording, [(title, script)])` in `services/run_queue/story_tests.blood` compares the whole output. `settings` refuses a place for the worktrees outside the home, and `one` and `group` signal only numbers that the story wrote down itself, never one below 2.
- A story waits for events (`there`, `meets`, `recorded`, `one_gone`), never for a time. An agent that waits does so with `hold <name>`, two minutes at most, so that it does not outlive a story that failed. Agents that work at once wait for each other with `heard`, `landed` and `stands`, so that their order is the same in every run. A program that writes to both outputs at once has no order: let it use one of them.

## Notifications

| For | Use |
|-----|-----|
| the notifier of a run | `run_notifier(config, root, paths, run)` gives a `RunNotifier`, which does nothing without `run.notify` |
| what it hears | `notify_task_entered`, `notify_task_started`, `notify_run_ended`, `notify_interrupted`, `flush_notifications`, `notifier_warnings`, each with the notifier as `mut n` |
| what waits to be sent | `read_outbox(paths, run)`, `store_outbox(paths, outbox)`, `flush_outbox(mut outbox, run, send, save)`, `are_notifications_due(paths, now)` |
| sending | `send_event(target, event, heading)`; a signal is a failure with `is_interruption` and never a `NotifyFailure` |
| between two runs | `deliver_queued(root, paths, config)`, which holds the lock of the runs meanwhile |

- **The command of `run.notify` starts only while a person trusts the configuration.** `send_event` asks right before every start, because an agent may have changed what is trusted since the last one. It asks nobody: without trust the event waits.
- **The command gets the base set of the environment and what `run.notify.env` names, nothing else.** Its output goes to `notify.log` of the run, which only the user may read, like `notify.json`.
- An event holds the reason of a task or of the end of a run, which can be a question that an agent wrote. JSON escapes the control characters in them; nothing else is taken out.
- **An event is written down before it is sent and again after it.** A run that dies in between sends it twice, never not at all. The first event that nobody takes ends a flush, so the order stays.
- A signal ends the command and leaves its event in the outbox without an attempt. `notify_interrupted` takes the end of the run out again, since the next run goes on.
- In a story `notified` configures `$HOME/notify.sh`, `notifier` writes it, and `notices` prints what it heard and what waits. It appends to a file and reaches nobody; never let a test start a real notifier.

## The watch

| For | Use |
|-----|-----|
| the watch | `run_watch(launch, WatchOptions { pass, interval_seconds })` gives a `WatchResult`; `watch_result_json(result)`, `render_watch(result)` |
| its loop | `watch_loop(interval)` and the service `WatchDeps`; `WatchDeps.Live(root, paths, options)` is the real one |
| one pass | `run_pass(root, options)`, which also waits for the end, `read_pass_result(text, exit_code)`, `classify_pass(result)`, `did_work(report)` |
| whether there may be new work | `watch_signature(WatchedState { root, paths, branch, diverged })`, `watch_signature_lines(watched)` |

- **A pass is an ordinary `ari run --all --json`** in a process of its own. Between two passes the watch holds no lock and no lease, except the lock of the runs while it delivers what waits.
- The watch starts a pass only when a line of the signature changed, when a failed pass is due again, or fifteen minutes after a pass that left a task without an agent. Put whatever a new pass may have to do with into the signature.
- **A signal ends the watch only after its pass has ended.** The pass gets the fifteen seconds of a worker to stop its agents, and the lock of a delivery is given back.
- `watch_loop` asks the clock and `WatchDeps` for everything, so its tests play it with a script on a simulated clock (`watch_loop_tests.blood`). The stories wait for a line of the watch with `said <name> <text> [<count>]`; `person watched` and `person delivers` do one step of it without the five seconds of a wait.

## The command line

| For | Use |
|-----|-----|
| a command | `<name>_command()` gives a `clikit.CommandDoc`, and `run_<name>(..)?` a `clikit.Outcome` with the document, the text and the exit code |
| all of them | `ari_commands()` and `run_named_command` in `cli/commands.blood` |
| a command with others below it | a `CommandDoc` for the command itself, and one for each below it, whose name is the whole path: `agents` and `agents list`. `commands_below(commands, above)` gives them |
| reading a command line | `read_request(args, commands)?`, which starts nothing and gives a `Request`: a text that is there, the general help, the menu, or a command to run; `exec` carries it out. `command_call(command, words, json)?` gives the `CommandCall { options, operands, json }` of a command |
| the help | `root_page(commands, suggestions, all, json)`, `command_page(commands, command, all, json)`, `help_suggestions()` in `services/suggest/rows.blood` |
| the menu | `open_menu(commands, json)?` |
| the commands that were removed | `RETIRED_COMMANDS`, `refuse_removed(words)?` |

- **A command joins the program with two lines in `cli/commands.blood`:** its `CommandDoc` in `ari_commands()`, in the order in which the help lists them, and its call in `run_named_command`, for example `"context" => run_context(operand_at(call.operands, 0), ..)?`. Help, `--help --json`, the options and every refusal follow from the `CommandDoc`. A layer that only one command needs, such as `CommitAnswers.Kept`, is provided in the line of that command. Assert its help and its refusals in a test of its own.
- **A command with others below it takes no words of its own:** alone it prints its help, and only the commands below it have a line in `run_named_command`. Its tests are in `cli/groups_tests.blood`: words at random, and calls of the whole program.
- `options` is a JSON object with names in camel case, `dryRun` for `--dry-run`. It holds only what was given: a flag as a boolean, and everything else as text, a number in JavaScript's spelling. Defaults belong to the function of the command. `commands/options.blood` turns the object into the flags of a command with `is_on(flags, name)` and `flag_text(flags, name)`.
- `run_on_console` runs every command under `CommandConsole`, and with `--json` nobody is asked anywhere below it.
- **Test a command as a whole program too.** `program_tests.blood` starts the built `ari` for a list of command lines, each with its standard input and its directory. A function that is right can still get the wrong options or write to the wrong stream.
- In a `CommandDoc`, `value` is empty for a flag, `"number"` for a number and `"value"` for a text. `negatable` marks a flag without a default, so that the command can tell `--no-x` from nothing.
- **A test starts the built program with `ari_transcript`, or with the path that `released_program(args)` gives for the words of one call.** It refuses words that can open a real dialog, so ask it again for each call, and never read the path yourself: `safety_tests.blood` looks for that. The environment of a fixture does not hold the path, so ask outside `Env.Fixed`.
- **A test gets the menu only from `released_menu(lines)`,** because the menu leads to every command, also to those that ask a person. It takes the lines that the test picks and refuses `approve`, `install` and `uninstall`. Take the keys from `menu_keys`, which knows only these lines, and leave a list with Escape: a bare Enter picks whatever stands there once ari has another command.
- **A page of the help carries its colours until `write_page` prints it,** and that takes them out where the reader wants none. `clikit.write_page` below it breaks the lines for a terminal. Measure a column without the colours, as `help_columns` does. The recording `cli-pages` holds the coloured pages of the commands of 0.18; assert the page of a new or changed command in its test.
- **`help_suggestions` runs for every general help, so it stays cheap:** it starts no program but the one that `home_directory` needs without `HOME`, and reads a file only through `suggest_text` or after `is_small_file`. Each row is tried on its own, and one that fails suggests nothing. A new row gets its place in `suggested_rows` or `project_rows`, where the most urgent comes first, and a test that asserts it.
- **A command that goes away gets an entry in `RETIRED_COMMANDS`** with what replaces it. A command line that starts with it ends with exit 2 and the tag `RetiredCommand`, and `ari --help --json` lists it.
- The menu runs a command as if it was called without words, tells its failure, and comes back to the line where the person was. Only a signal ends it from below. The recording `cli-menus` holds what a scripted person sees.
- A word that no ari knows is refused with exit 2 by `unknown_command`. `EVERY_COMMAND` in `cli/exec.blood` names the commands of 0.18 in their order, and one of them that `ari_commands()` lacked would be refused with exit 1 by `unported`. Take a command that goes away out of both, and give it an entry in `RETIRED_COMMANDS`.

## Recordings

`fixtures/typescript/<name>.txt` holds what the last TypeScript Ariadne answered. A test opens a `recording(name)`, asks it for each step with `answer`, compares with `assert_same` and ends with `close_recording`, which fails when an answer is left over. The program that answered is gone, so the recordings are fixed.

- **Nothing can record them again, and nobody edits one by hand.** When ari is meant to differ, that part leaves the comparison, the test asserts the new behaviour, and [docs/ariadne/changes-from-ts.md](../../docs/ariadne/changes-from-ts.md) says why.
- New behaviour gets an ordinary test that asserts it, never a recording of what the Blood program gave.
- **The list of questions behind a recording is as fixed as the recording**, because the test asks for the answers in their order: `git_scenarios()`, `scope_scenarios()`, `project_scenarios()`, `STORE_STORY`, `PINNED_EDITS`, `SUGGEST_PARTS`, `known_commands()`, `regression_courses()`, `copy_courses()` and the stories of tasks, runs, installations and `ari verify`. Use their helpers for a new question, in a test beside them.
- For many made inputs a recording keeps only a digest for every 20 lines (`assert_same_digests`). When one of them differs, find the line by comparing with the program of the commit before.

## Tests

- Name every test with its area prefix, because the ari checks select areas with `-k`: `cli:` for what the program answers itself, `program:` for whole command lines with their streams and exit codes, `text:` for case, white space, order and normal forms, `pattern:` for regular expressions, `json:`, `value:` for readers and ids, `glob:`, `quote:`, `markdown:` for sections and line differences, `yaml:` for front matter, `contract:` for contracts, priorities and dependencies, `config:`, `pack:`, `record:` for records and the journal, `knowledge:`, `corpus:` for the files of this repository, `wait:` for signals, `child:` for programs, commands and process identities, `lock:`, `queue:` for `ari run --all` and for who holds a checkout, `git:`, `store:`, `path:` for paths, file failures, homes and the search path, `journal:` for reading the journal and naming ledger entries, `history:`, `settings:` for settings files and changes to them, `hook:` for the agents and their payloads, `scope:`, `project:` for the projects that govern a path, `shared:` for what the commands share, `privacy:` for secrets, private data and the redaction of records, `echo:` for copies of local entries, `guard:` for what may be committed, `local:` for the files of local entries, `note:` for the text of a note, `design:` for designs and their templates, `next:` for the next action, `outcome:` for the classes of results and the limit of a review, `gate:` for evidence and artifacts, `regression:` for the regression gate and its worktree, `signer:` for signatures, keys and allowed signers, `shell:` for command lines, `policy:` for what an agent may write and run, `trust:` for the trust in the commands of a repository, `search:` for ranking, similarity, filters and scopes that meet, `memory:` for changes to the knowledge and their ledger, `context:` for what an agent reads before a task, `review:` for the copy, the prompt and the verdict of a review and for what argus says, `launch:` for the path by which the system finds a program, `agent:` for agents and the other programs of a repository, `ledger:` for turns files, logs and totals, `usage:` for what an agent used, `decision:` for signed decisions and the records of earlier commits, `lease:` for leases and the lock of a run, `queue:` for git, places, branches and commands of a run, `claim:` for who holds a task, `worker:` for the ari that works on one, `run:` for the prompt, the turns and the end of a run on one task, `hookfile:` for the hooks in settings files, `managed:` for installing, removing and receipts, `home-guard:` for the refusal to write outside of a fixture, `git-hooks:`, `agents-md:` for the block of ari and the first configuration, `sleep:` for the pass, proposals and what takes them back, `compact:` for what `ari compact` removes and keeps, `task:` for the life of a task, `document:` for what its commands print, `presence:` for how a person confirms, `approvals-proposals:` and `approvals-decisions:` for what a person decides about a task, `approvals-inbox:` for what waits for one, `decide:` for `ari approve`, `propose:` for `ari propose`, `work:` for `ari task`, `next`, `check`, `done` and `scope`, `task-notes:` for what a task left behind, `task-answer:` for the decision that an answer becomes, `doctor-setup:` for what `ari doctor` says about an installation, `verify:` for what `ari verify` judges, `snapshot:` for saved plans, `import:` for the memory of Claude Code, `command:` for `ari note`, `ari context` and `ari memory` with its browser, `verify-text:` for the texts of a report, `event:` and `session:` for the events of an agent and the start of a session, `codex:` for the projects that Codex trusts, `setup:` for the setup check, `instructions:` for what hides `AGENTS.md`, `doctor:` for the report of `ari doctor`, `agents:` for `ari agents`, `installation:` for plans and stories of `ari install`, `installing:` and `user-install:` for a project and a home, `install-signing:` and `permission:` for `--signing` and `--presence`, `install-guard:` for the fence around these tests, `uninstall:` and `uninstalling:` for the way back, `legacy:` for what ari 0.7 left, `update:` for the update check and the update, `notify:` for notifications, `watch:` for `ari run --all --watch`, and `files:` for making directories.
- Tests of locks and signals use short waits, and end only processes that they started, by the recorded number.
- **No test asks that something takes less than a time**, because a loaded machine takes longer. To show that ari does not wait for a limit, provide `StillClock(std.sys.Clock.now())` (`testing/still_clock.blood`), under which no limit is ever over; `helper agent-without-time` does so in a process of its own. To show that ari does not wait for a program, let the program sleep for longer than a test may take, or let it hold on until the test removes a file and then say so. That something takes at least a time may be asked.
- Test services in a `std.r#test.TempDir` under `std.sys.Host`. Never read the real home directory, network or user configuration.
- **No test may reach the home of a person.** A test that writes below a home, a state directory or a user configuration first calls `require_own_home(dir)`, in the block that provides the environment; it fails unless all those places lie in the fixture. Provide that environment directly around the code that needs it, never around the call of a closure that was passed in, because a closure keeps the services of the place where it was written. The second barrier is `scripts/test.sh`: it runs the tests with a temporary directory as HOME (`scripts/throwaway-home.sh`), in which git refuses a commit without a named author, as on the Linux runners.
- **An answer must not depend on where the temporary directory lies.** It is below `/var/folders` on macOS and in `/tmp` on Linux, so a path such as `/tmp/*` names the fixture on one of them only.
- The test runner names only the type of the failure that ends a test. Let a test whose fixture or subject can fail end in `ends_with(message, hint)?`, which shows what the fault says.
- Pin every bug fix with a test that fails without it.

## Packaging

`npm/` holds the four npm packages, as [atlas](../atlas/AGENTS.md#packaging) has them: `npm/ariadne` (`@r5n/ariadne` with the commands `ari` and `ariadne`, both the same POSIX `sh` launcher) and `npm/ariadne-<platform>` for `darwin-arm64`, `linux-x64` and `linux-arm64`. The shared `build-release.sh` and `pack.sh` in the root `scripts/` take their settings from `release.conf`. They are the members of the `ariadne` release unit in `.sisyphus/config.json`, and nobody publishes them by hand. The version in the manifests is that of `package.blood`, which `pack.sh` checks.

- **The launcher runs before every hook of an agent, so it asks the file system and starts no program.** `-ef` compares the link that was called with the places where Bun and npm put the package, and the loaders of glibc and musl or `/System/Library/CoreServices` name the platform. With the glibc loader it starts the glibc program, and without it the static one. Where musl's loader is a file and not a link, musl is the libc of the system, so Alpine gets the static program with `gcompat` too, and Debian or Ubuntu with the `musl` package keeps the faster one of glibc. Only a link from elsewhere costs a `readlink`, and only a failure or a package further up costs `uname` and `dirname`. On a loaded machine it added 7 ms to the start of the program where the launcher of the other CLIs added 40 ms. Its variables start with `_ari_`, because a shell exports a changed variable that it found in its environment.
- The launcher works out its place from its own file at every start and remembers nothing, so an installation goes on working where it was moved to.
- A hook with `onFailure: block` stops every edit when ari cannot start. So every failure of the launcher is one line that names the platform or the missing package and says what to do, with exit code 1. An empty program file counts as missing, because `dash` runs it as a script that succeeds. A program in a foreign format is the one case with the words of the shell: neither `bash` nor `dash` comes back from an `exec` that fails, and looking into the file would cost every hook time. The version in the line for other systems is the last one in TypeScript.
- The job `Blood` in CI runs these scripts on macOS arm64, Linux x64 and Linux arm64. The four tests below give every program that they start a home inside their temporary directory.
- `sh pkg/ariadne/scripts/launcher-test.sh [<binary>]` is ariadne's own, not the shared one, which starts it: it also counts the programs that the launcher starts, moves the installations, and plays other systems with copies whose paths of the loaders lead into a fixture.
- `npm/ariadne/run-entry.js` ships as `dist/cli.js`, the path with which an `ari run` of Ariadne 0.18 starts its workers and passes, also after an update. **It has to become the native ari and must not start it as a child**, because a worker accepts its task only when its parent holds the lease. `process.execve` exists only from Bun 1.3.14 on, so it calls `execv` through `bun:ffi`, and first gives SIGPIPE and SIGXFSZ, which Bun ignores, their usual effect again. It also marks every descriptor above 2 to close at the start, because Bun 1.2.20 leaves 3 and 10 open on Linux and ari would hand them to every agent; it uses `ioctl` with `FIOCLEX`, since `fcntl` is variadic and `bun:ffi` calls it wrongly on macOS arm64. `sh pkg/ariadne/scripts/entry-test.sh <Bun>...` tests it with a stand-in: that signals, the signal mask and the open files are those of a direct start, and that each way to fail gives one line and exit code 1. It passed with 1.2.23, 1.3.0, 1.3.13, 1.4.5 and 1.5.0. Never drop or move the file.
- `sh pkg/ariadne/scripts/upgrade-test.sh [<release binary>]` packs the packages, serves them from a registry on the loopback address and installs them globally with npm. The packed ari installs itself for a user, updates itself with `ari update --apply` to a version that the test publishes, and renews that installation; a pseudo-terminal answers its questions. Last, it moves the installations. Every home lies in the fixture.
- `sh pkg/ariadne/scripts/smoke-test.sh <program> [<argument>...]` asks a release binary what it answers for itself and lets it verify a small git repository, once without a change and once with a file that no task covers, which `requireTask` makes a failure. Then it installs ari there with the hooks of Claude Code, takes a task from its title to `ari done` and verifies that. It asks the hook for an edit as Claude Code does, with the command that the settings file names, and `ari` stands on `PATH` in the fixture only.
- The release binary has a budget of 8 MiB (8,388,608 bytes). It stands in `release.conf`, and `scripts/build-release.sh` fails when the program is larger. Linux x64 is the largest platform.
