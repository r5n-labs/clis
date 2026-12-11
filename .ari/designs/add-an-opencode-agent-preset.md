# Add an OpenCode agent preset

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`ari agents add` knows three presets: `claude`, `codex` and `gemini`. A person who uses OpenCode for headless runs or reviews writes the agent entry by hand, so they:

- choose flags without knowing which are least-privilege;
- cannot name it in `ari install --task-agent`;
- miss that ari's review copy does not withhold OpenCode's project configuration.

That last gap means a reviewer started in the copy takes its agents, commands and plugins from the change under review. OpenCode plugins are code.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Presets.**
- `services/agents/presets.ts` holds the presets. `commands/agents.ts` and `agents/routing-setup.ts` derive preset names from `AGENT_PRESETS`.
- `services/install/planner.ts` hard-codes `PRESET_NAMES = ["claude", "codex", "gemini"]`, so `checkRouting` refuses any other preset.
- `services/agents/detect.ts` is a generic binary finder with no agent list.
- The install agent list (`InstallAgent`, `AGENT_BINARIES`, `INSTALL_AGENT_NAMES`) is the list of hook adapters. It is spread across `install/`, `uninstall/`, `doctor/` and the install commands, and pinned by `tests/cli/install-surface.test.ts` and `tests/services/install-planner.test.ts`.
- `services/hooks/registry.ts` already names OpenCode as an agent that supports hooks only through a plugin.

**Model flag.** `agentArgv` (`agent-process.ts`) appends `modelFlag` and the model after the argv, after a positional `{prompt}`.

**Review copy.** `services/review/copy.ts` renames known agent configuration names (`.agents`, `.claude`, `.codex`, `.gemini`, `.mcp.json`) at any depth, case-folded, to `<name>.ari-withheld`. It keeps touched instruction files at their base version, and `AGENTS.md` and `CLAUDE.md` are already instruction files. The package guide says to check these lists whenever a preset is added.

**OpenCode 2.5.1, checked here** with `opencode run --help` and the binary's strings:
- `run [flags] [<message...>]` takes `--agent`, `--model provider/model#variant`, `--format json`, `--standalone` and `--auto`. `--auto` auto-approves every permission that is not explicitly denied, so it is a bypass.
- `build` and `plan` are built-in agent ids.
- The built-in `plan` agent denies edits except under `~/.opencode/plan/`, outside any repository. It does not deny shell, subagents or web fetch (`opencode debug agents` lists its rules: `* allow`, then `edit * deny` and `edit ~/.opencode/plan/* allow`).
- A rule that nothing matches becomes "ask", and in a headless run an ask is refused, with "nobody is present to give it".
- Project configuration is `opencode.json`, `opencode.jsonc` and `.opencode/` (including `.opencode/opencode.json(c)`). `.opencode/bin` is OpenCode's install directory, not project configuration.
- `OPENCODE_CONFIG`, `OPENCODE_CONFIG_DIR` and `OPENCODE_CONFIG_CONTENT` select configuration, and `OPENCODE_DISABLE_PROJECT_CONFIG` turns project configuration off.

No committed knowledge entry covers OpenCode: `ari memory --search "opencode preset"` found none.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **A task command with `--auto`**, so the agent never stops on a permission ask.
   - **Cost:** it is a permission bypass, which ari never adds.
2. **`run --standalone` with `build` for tasks and `plan` for reviews, no `--auto`, accepted by the planner, with OpenCode's configuration withheld in the copy.**
   - **Strength:** the project's own permissions decide what the task agent may do, and headless asks are refused rather than hanging.
   - **Cost:** a project whose permissions ask for edits gets a task agent that cannot edit until a person allows it in `opencode.json`. The docs must say so.
3. **Add OpenCode to the install agent list too.**
   - **Cost:** that list means "agents with hook adapters". Adding an agent without one spreads through `install/`, `uninstall/`, `doctor/`, the prompts and two pinned tests, and needs a third support level. That is worth a task of its own, once there is a hook adapter.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2.

**The preset.** `presets.ts` gains `opencode`:
- label `OpenCode`, binary `opencode`;
- `command` `["opencode", "run", "--standalone", "--agent", "build", "{prompt}"]`;
- `reviewCommand` `["opencode", "run", "--standalone", "--agent", "plan", "{prompt}"]`;
- `modelFlag` `--model`, in the format `provider/model#variant`.

`install/planner.ts` derives `PRESET_NAMES` from `AGENT_PRESETS`, so `--task-agent opencode` and `--review-agent opencode` are accepted. The install agent list stays the list of hook adapters.

**The review copy.** `copy.ts` adds `.opencode`, `opencode.json` and `opencode.jsonc` to the agent configuration names. They are withheld at any depth, case-folded, like the others.

**Verification first.** The implementation stage starts by running the real CLI in a scratch repository and recording the results in the reference with the version:
1. The review command with a permissive user configuration (`permission.bash: allow`, `task: allow`): try a shell write and a subagent edit, and confirm that the copy-hash check catches either. Confirm also that a question tool call ends rather than waiting for the turn timeout.
2. The task command without `--auto`: does an edit go through with the default permissions?
3. `--model` placed after the message: is it parsed as a flag?
4. After a turn, does `pgrep -g <pgid>` find nothing left, and is no background service running?

If step 1 shows that the reviewer can write inside the copy, the copy-hash check fails such a review, so the preset is still safe. The reference then says that review isolation depends on the user's permissions. If step 3 fails, the preset puts `{model}` before the message instead of using `modelFlag`.

**Verification results.** OpenCode 2.5.1 ran with its home and configuration directories in a scratch directory and a local stand-in for an OpenAI-compatible model that returned scripted tool calls, so nothing was signed in and no remote model was asked:
1. Step 1 found that the `plan` agent can write in the copy. Its `edit` and `write` tools are refused outside `~/.opencode/plan/` ("Cannot use write to modify files outside the Plan directory"), and a write under `~/.opencode/plan/` succeeds. But with the default permissions its shell tool wrote a file in the working directory, and so did the `general` subagent that it started. A user-level `permission.edit: allow` (or `"permission": "allow"`) let `edit` and `write` through as well; `permission.bash` and `permission.task` set to `allow` changed nothing. A question tool call was cancelled at once ("This non-interactive run cannot ask the user questions"), and the run went on and exited 0. So the contract's wording that the plan agent "cannot write in the copy even with a permissive user configuration or a subagent" is wrong as a fact: the docs record what was observed instead, as this decision foresaw. A user-level `agent.plan.permission` with `edit`, `shell` and `subagent` set to `deny` removed the three tools, also beside a global `permission.edit: allow`, and the docs recommend it. The preset keeps the contract's commands, because OpenCode has no flag that denies a tool and a preset carries no variable values.
2. The task command without `--auto` edits and runs shell commands without asking, because `build` allows every action except reading `.env` files. A rule set to `ask` was refused ("This non-interactive run cannot ask the user for permission, so the request was rejected").
3. `--model` after the message was read as the option (the stand-in received the named model), so the preset uses `modelFlag`.
4. `--standalone` starts `serve --stdio`, a terminal helper and each shell command in process groups of their own, not in the group of `opencode run`. After a normal exit, and after SIGTERM or SIGKILL to the run's group, `pgrep` found none of them within five seconds and no OpenCode process was running.
5. `opencode.json`, `.opencode/opencode.jsonc` and an upper-case `OPENCODE.JSON` (on a case-insensitive file system) in the working directory each let `plan` edit; `OPENCODE_DISABLE_PROJECT_CONFIG=1` stopped that. `OPENCODE_CONFIG`, absolute or relative to the working directory, and `OPENCODE_CONFIG_DIR` each loaded a configuration that let `plan` edit.

**Out of scope:**
- a usage parser for `--format json`;
- OpenCode in the install agent list, with doctor rows and a hook adapter.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: `ari agents add opencode` writes the `build` task command, the `plan` review command and `--model` for every role, with no bypass flag. A stub that echoes its argv shows where the model lands.
- AC-2: `ari install --task-agent opencode` and `--review-agent opencode` are accepted through preset names derived from `AGENT_PRESETS`, and the install agent list is unchanged.
- AC-3: The review copy withholds `opencode.json`, `opencode.jsonc` and `.opencode` at any depth, case-folded, and a stub OpenCode reviewer sees none of them under their own names.
- AC-4: The existing preset, install and review copy behaviour is unchanged.
- AC-5: The reference, the README and `SECURITY.md` name OpenCode and record the verified version and the observed facts. Those facts are: the plan agent under permissive settings, the writable `~/.opencode/plan`, refused headless asks, the model flag's place, the process group, `opencode.json` permissions, and configuration variables passed through `inheritEnv`. The drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `services/agents/presets.ts`, `services/install/planner.ts` (deriving preset names) and `services/review/copy.ts` (one name list);
- new tests `agents-opencode`, `install-opencode` and `review-copy-opencode`, and helpers named `opencode*`;
- the reference, the design document, the README and `SECURITY.md`.

**Leaves alone:**
- the install agent list, uninstall and doctor;
- hook adapters;
- the run ledger's usage parsers;
- the trust subject, which already covers every agent entry.

The agents, review copy, install surface and install planner tests are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **OpenCode is young** and its flags have changed between major versions. The reference names the verified version. `ari doctor` reports a missing binary but not its version.
- **The plan agent is not read-only:** `plan` may write under `~/.opencode/plan/`, outside the copy where the hash check cannot see it, and with the default permissions its shell and its subagents can write anywhere the user can. A write in the copy or the working tree fails the review; one elsewhere is seen by no check. The docs say so and give the user-level deny rules that make it read-only.
- **Withholding `opencode.json`** also hides a project's model and provider settings from the reviewer, so a review may need `--model` or user-level configuration. This is the same trade-off as for `.claude` and `.codex`.
- **Configuration variables:** `inheritEnv: true` passes `OPENCODE_CONFIG` and `OPENCODE_CONFIG_DIR`, and a relative value resolves inside the copy. The docs recommend naming variables in `env` instead of inheriting everything. Naming `OPENCODE_DISABLE_PROJECT_CONFIG=1` is a further backstop.
