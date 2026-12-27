# Installing, checking and updating - Agent Guidelines

How ari gets into a project and into the home of a person, how it gets out again, what `ari doctor` finds there, and how ari learns of a newer version. [The guide of Ariadne](../../../AGENTS.md) applies here too. The code lies in `services/install/`, `services/managed/`, `services/uninstall/`, `services/user/`, `services/legacy/`, `services/setup_check/`, `services/doctor/`, `services/update/`, `commands/install/` and `commands/uninstall/`.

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
- **No test in Blood runs a real package manager**; `scripts/upgrade-test.sh` does (see [Packaging](../../../AGENTS.md#packaging)). `build_rig` puts stand-ins for the manager and for `ari` into a `bin` that is the whole search path, and `require_own_home` guards the home. A program that asks a person is tested with `clikit.run_on_terminal`.
- ari asks through curl, with `-q` first, so that no `.curlrc` changes the request, and with an environment that holds the proxies and the certificates only. A proxy with a password stays in the environment: every user of the machine can read the words of a program.
- The child of `start_update_refresh` gets the base variables and `NETWORK_VARIABLES`. Whatever else it needs must be added there and in the recording `update-refreshes`, which lists all that reaches it.
- The files `update.json`, `cli-state.json` and `update.lock` have the same form in both versions, because one reads what the other wrote.
