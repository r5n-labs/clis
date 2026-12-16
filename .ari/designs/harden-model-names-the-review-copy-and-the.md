# Harden model names, the review copy and the review recheck

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
There are three smaller holes, and each one has been reproduced.

**1. A model name can be an option.**
- `parseAgentRef` (`domain/agents-config.ts`) splits a routing string at the first `:`. The model only has to be non-empty (`readNonEmptyString`), and the same goes for a routing object, `agents.<name>.model` and `review.model` (`readReview` in `domain/config.ts`).
- `.ari/config.json` with the routing `"claude:--dangerously-skip-permissions"` parses. `agentArgv` (`services/agent-process.ts`) then builds `["claude", "-p", PROMPT, "--model", "--dangerously-skip-permissions"]`, and a CLI that reads options with a lenient parser takes the second option as a flag.
- With an agent whose argv holds `{model}`, the routing `"gem:--yolo"` gives `["gemini", "-p", PROMPT, "--yolo"]`.
- The `--model` flags of `ari run`, `ari review` and `ari agents add`, and `--task-model` and `--review-model` of `ari install`, accept any non-empty text, and the interactive install accepts any typed text.
- Routing is not part of the trust record. A change to it can therefore change what an agent may do without any trust prompt.

**2. The review copy keeps too few launcher files at the base.**
- `services/review/copy.ts` keeps `.mise.toml`, `.npmrc`, `.tool-versions`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml` and `mise.toml` at the task's base. It matches them by name only (`LAUNCHER_NAMES`, `isKeptAtBase(name)`).
- A change that adds any of the following gets its planted program run by the reviewer's own tools:
  - `mise.local.toml`, or an environment file such as `mise.dev.toml`;
  - `.config/mise/config.toml`;
  - a Yarn release under `.yarn/releases/`, which `yarnPath` points to;
  - `.pnpmfile.cjs` (install hooks);
  - `rust-toolchain.toml`;
  - a `packageManager` change that Corepack follows.
- Path rules are new, so a symbolic link to a directory needs a rule too. Suppose the change replaces `.yarn/releases` with a link: restoring the base release is then blocked by `parentsAreDirectories`, and the link leads to the change's release.

**3. The review recheck looks at the wrong state.**
- `evaluateStage` (`services/gates.ts`) takes the reviewed state only after the review gate has returned (`recheckOf`).
- It rechecks only when the review is not the stage's last gate.
- With `review.command` set to `echo reviewed >> src/app.txt` and a stage `[review, checks, scope]`, `ari done` finished the task. The review passed, although the command itself changed `src/app.txt`.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
This branch starts at e7c4cc71, which is `develop` at ab10c0cb plus the contracts. The two commits since then add the contracts of later tasks and raise `checkTimeoutSeconds` in `.ari/config.json`; no earlier task of the branch has changed this code, and the references below were re-checked against it.

A person has accepted a contract change: `tests/cli/trust.test.ts` is now in the scope and in the `model-cli` check, and the rule of AC-1 allows `#` after the first character, so OpenCode's `provider/model#variant` fits.

**Where models come from:**
- **Configuration:**
  - `readAgentRef` and `parseAgentRef` read routing strings and objects (`routing.default`, `routing.stages.<stage>` and `routing.review`).
  - `readAgent` reads `agents.<name>.model`.
  - `readReview` reads `review.model`.
  - All of them use `readNonEmptyString`. `parseConfig` wraps a `ValidationError` in `Exit("Invalid config: <message>")` with the hint `Fix the reported value in .ari/config.json`, and every command and hook that opens the workspace goes through it.
- **Command-line flags:**
  - `ari run --model` (`commands/run.ts`), `ari review --model` (`commands/review.ts`) and `ari agents add --model` (`commands/agents.ts`) are read with `optionalText` from `commands/shared.ts`, which does not trim.
  - `ari install --task-model` and `--review-model` are read with `text` in `services/install/answers.ts`, which trims and rejects empty text.
  - No module in `services/` imports from `commands/`, and `domain/` does not use `UsageError`.
- **The interactive install:** `modelStep` in `commands/install-prompts.ts` writes any typed text into `routing`. The `text` prompt of `@r5n/cli-core` passes clack's options through, and clack 1.9 `text` accepts `validate`, which returns a message that keeps the prompt open.
- **Selection:**
  - `selectAgent` merges the request, the routing and the agent's model, then calls `agentArgv(invocation, "")` as a dry run.
  - `runAgentProcess`, `storedReview` and the review recorder call `agentArgv` too.
  - No model reaches `agentArgv` other than through the configuration or these flags; the run queue passes `--model` to its workers in memory.

**Model names in use:**
- The tests and docs use `opus`, `gpt-5.5`, `gpt-5.5-mini`, `o3`, `o4-mini`, `o5:mini`, `m-1`, `steady`, `sharp`, `own`, `large`, `bold`, `loud`, `x` and `gpt-test`.
- One test conflicts: `tests/cli/trust.test.ts:418` configures `agents.appended.model: "a‮b"` to show that the trust display escapes a hidden character in a model. Under AC-1 that configuration no longer parses. The accepted contract change puts the file in the scope and in the `model-cli` check, so it changes with this task (see Tests).
- `tests/domain/config.test.ts:217` pins `routing.default (model) must not be empty` for `"codex:"`, so the rule must keep that message for an empty or blank model.
- Provider forms such as `anthropic/claude-sonnet-4`, `llama3.1:8b`, `claude-opus-4@20250514`, `opus[1m]` and `anthropic.claude-3-sonnet-20240229-v1:0` all fit the contract's rule.
- `docs/reference.md:598` notes that OpenCode's `--model` value has the form `provider/model#variant`, such as `openai/gpt-5#high`. It fits the rule, because `#` is allowed after the first character.

**The review copy:**
- `withholdWithin` walks the copy and calls `isKeptAtBase(entry.name)` for each entry. A changed entry, a symbolic link, or one inside an agent configuration directory is withheld when it matches.
- `restore` puts the base version of touched, regular-at-base paths back when `isKeptAtBasePath(path)` holds (`isInstructionPath || isLauncherPath`). `parentsAreDirectories` refuses to restore through a symbolic link.
- `changesBetween` reads `git diff --raw -z --no-renames base snapshot`. It keeps only the modes, because the object ids are abbreviated without `--no-abbrev`.
- Names are case-folded with `foldName`, and `domain/glob.ts` matches with `Bun.Glob`, whose `**/` also matches at the root and whose patterns match dot segments.
- The documented rule ("What the review copy holds" in `docs/reference.md`):
  - a touched launcher carries the `.ari-withheld` suffix, and its own name holds the version at the base (a new one leaves nothing there);
  - an untouched one stays;
  - a symbolic link carries the suffix.
- mise's current configuration page lists these project files:
  - `mise.toml`, `mise.local.toml`, `.mise.toml` and `.mise.local.toml`;
  - `mise/config.toml`, `.mise/config.toml`, `.config/mise.toml`, `.config/mise/config.toml` and `.config/mise/mise.toml`;
  - `conf.d/*.toml` beside each of those configuration directories, and `conf.d/*/mise.toml` folder fragments;
  - a `config.local.toml` beside each `config.toml`, and `mise.<env>.toml` and `mise.<env>.local.toml` variants;
  - `.tool-versions`, the idiomatic version files once they are enabled, and `.miserc.toml`, `.miserc.local.toml` and `.config/miserc.toml`, which it reads before anything else;
  - the contract adds `.rtx.toml` for rtx, mise's former name.
- `tests/cli/review-copy.test.ts` is 970 lines and pins the current behaviour. It is locked.

**The recheck:**
- `recheckOf` re-runs `approvalGate` at the end for an approval and for the people fallback (a review with neither `review.command` nor `review.agent`). Otherwise it compares `currentState` taken after the gate with the state at the end, and only for a review that is not last.
- `approvalGate` takes its own `currentState` once an approval exists.
- `domain/outcomes.ts` classifies a failed `review` gate with checks as a verdict, which spends an attempt, and one without checks as people-only.
- The agent review path already compares the tree before and after the agent, in `classifiedReview` (`services/review/run.ts`). Its comparison leaves out only `.ari/tasks/*.json` and `.ari/knowledge/**`, so on that path the stage evaluator's own comparison (which also leaves out the contracts under `.ari/tasks/**`) can only add an artifact that git ignores.
- These messages are pinned:
  - `the working tree changed while the gates after the review ran` (`tests/cli/review.test.ts`, `tests/services/workflow.test.ts`);
  - `the working tree changed while the review ran`, on the agent path.

**Knowledge entries consulted:**
- no-source-or-test-file-may: `review-copy.test.ts` is near the limit, so the launcher tests go to a new file and the launcher rules move to `copy-launchers.ts`.
- spend-agents-last-run-bun-check: each hole gets a regression test that fails on the current code before the fix.
- a-test-that-fails-once-on: the recheck tests use commands that change files deterministically, with no timing, and the interactive test waits for each prompt rather than sleeping.
- the-design-gate-checks-structure-only: the gate checks structure only, so this design names files, functions, messages and tests concretely.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Models:**
1. **A strict model-name rule, checked wherever a model enters and again in `agentArgv`.**
   - **Cost:** a model name with other characters, such as a space, needs the rule widened later.
2. **Put routing into the trust record.**
   - **Cost:** every model change would ask for trust, and a trusted flag injection would still be an injection.
3. **Insert `--` before the model.**
   - **Cost:** most agent CLIs do not read an option's value after `--`, and a `{model}` placeholder can stand anywhere.

**Launchers:**
1. **Extend the name list, add a name pattern for mise's variants, add path globs for the files that only a directory names, add a rule for symbolic links to those directories, and add a field rule for `package.json`.**
   - **Cost:** more rules to keep current with the tools.
2. **Withhold every changed dotfile and every changed `package.json`.**
   - **Cost:** it hides ordinary changes from the reviewer and still misses `rust-toolchain`, `pnpm-workspace.yaml` and `.yarn/releases`.

**Recheck:**
1. **Capture the state before each review or approval gate, compare it after the gate, and recheck at the end of the stage.**
   - **Cost:** one more tree hash per review gate.
2. **Run review commands in a copy, as for review agents.**
   - **Cost:** a larger change, and some review commands need the real working tree.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1 in each part. Each is the smallest change that closes the reproduced hole, and none weakens an existing check.

### Model names
**The rule.** A new `domain/model-name.ts` defines:
- `MAX_MODEL_NAME_LENGTH = 200` and `MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+=[\]#-]*$/`, so `#` (like every punctuation mark) may follow the first character but never be it;
- `MODEL_NAME_RULE`, the text `it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] # and has at most 200 characters`, with the number taken from the constant;
- `MODEL_NAME_HINT`, the text `Use a model name such as opus, gpt-5.5 or anthropic/claude-sonnet-4`;
- `isModelName(text)`: the pattern matches and the length is at most the maximum;
- `modelNameProblem(subject)`: `<subject> must be a model name: <MODEL_NAME_RULE>`;
- `readModelName(value, path)`: `readNonEmptyString` first, so an empty or blank model keeps `<path> must not be empty`, then a `ValidationError` with `modelNameProblem(path)` when `isModelName` fails.

**The configuration.** `readModelName` replaces `readNonEmptyString` for every model:
- in `readAgent` (`agents.<name>.model`);
- in `readAgentRef` (`routing.*.model`);
- in `parseAgentRef` (path `routing.<...> (model)`);
- in `readReview` (`review.model`).

`parseConfig` then fails with exit 1, for example: `Invalid config: routing.default (model) must be a model name: it starts with ...`. That applies to every command and hook, because they all read the configuration through it.

**Flags.** `commands/shared.ts` gains `modelOption(value, flag)`. It is not called `modelFlag`, so that it cannot be confused with the agent key `agents.<name>.modelFlag`:
- it calls `optionalText`;
- it returns `undefined` or a model that `isModelName` accepts;
- otherwise it throws `UsageError` (exit 2) with `modelNameProblem(flag)` and `MODEL_NAME_HINT`.

It replaces `optionalText` for `--model` in `ari run`, `ari review` and `ari agents add`. In `services/install/answers.ts` a local `modelText(value, flag)` does the same after `text` has trimmed the value, for `--task-model` and `--review-model`. It throws the same `UsageError` built from the domain's texts, because services do not import commands.

**The interactive install.** `modelStep` passes `validate` to its text prompt:
- it trims the answer;
- an empty answer is accepted (the CLI's default);
- any other answer that `isModelName` rejects returns `modelNameProblem("The model")`, so the prompt shows the rule and asks again.

The install therefore never writes a model that the configuration would refuse.

**`agentArgv`.** Before it builds anything, it throws `Exit` (exit 1, tag `AgentModelInvalid`) when the model is set and `isModelName` rejects it:
- message: `The model "<model, escapeHidden>" of agent "<name>" is not a model name`;
- hint: `MODEL_NAME_HINT`, plus the rule.

Because `selectAgent` calls `agentArgv` as a dry run, this happens before any agent process starts. Neither the `modelFlag` pair nor a `{model}` placeholder can then receive text that begins with `-`. Models stay outside the trust record.

### Launchers
A new `services/review/copy-launchers.ts` holds every launcher rule. It works on folded paths, and `copy.ts` folds them with its existing `foldName`.

**`LAUNCHER_NAMES`** are matched by the last path segment, at any depth:
- the current seven;
- `.miserc.toml` and `.miserc.local.toml`;
- `.nvmrc`, `.node-version`, `.python-version` and `.ruby-version`;
- `rust-toolchain` and `rust-toolchain.toml`;
- `.pnpmfile.cjs`, `.pnpmfile.mjs` and `pnpm-workspace.yaml`;
- `.corepack.env`.

**Two name patterns** are also matched on the last segment:
- `MISE_VARIANT = /^\.?mise\..+\.toml$/` covers `mise.local.toml` and `.mise.local.toml`, `mise.<env>.toml` and `.mise.<env>.toml`, and `mise.<env>.local.toml`, whatever the environment's name;
- `RTX_FILE = /^\.rtx(\..+)?\.toml$/` covers `.rtx.toml`, `.rtx.local.toml` and `.rtx.<env>.toml`.

**`LAUNCHER_FILE_GLOBS`** are matched on the whole folded path with `matchesAny`. Each starts with `**/`, so it matches at any depth:
- `.config/mise/config.toml` and `.config/mise/config.*.toml`, which cover `config.<env>.toml` and `config.local.toml`;
- `.mise/config.toml`, `.mise/config.*.toml`, `mise/config.toml` and `mise/config.*.toml`;
- `.config/mise/conf.d/*.toml`, `.mise/conf.d/*.toml` and `mise/conf.d/*.toml`;
- `.config/miserc.toml`;
- `.yarn/releases/**` and `.yarn/plugins/**`.

Names already cover `.config/mise.toml`, `.config/mise.<env>.toml`, `.config/mise/mise.toml` and the `conf.d/*/mise.toml` fragments.

**`LAUNCHER_DIRECTORY_GLOBS`** are `**/` plus each directory on the way to a file glob:
- `.config`, `.config/mise` and `.config/mise/conf.d`;
- `.mise`, `.mise/conf.d`, `mise` and `mise/conf.d`;
- `.yarn`, `.yarn/releases` and `.yarn/plugins`.

A symbolic link at such a path is a launcher. It carries the suffix, so the base files beneath it can be restored instead of being reached through the link.

**`package.json`** at any depth, matched on the folded last segment (so `Package.json` counts too), is a launcher in two cases:
- It is a symbolic link.
- Its folded path is in the copy's set of changed manifests. `changedManifests(git, directory, changes)` builds that set from the changes whose folded last segment is `package.json`:
  - `changesBetween` adds `--no-abbrev` and keeps both object ids and modes;
  - an absent side counts as `{}`;
  - a regular side is read with `git cat-file blob <oid>` in the copy (no filters run) and must parse with `JSON.parse` as an object;
  - a side that does not parse, is not an object, or is not a regular file (a link or a submodule) makes the manifest a launcher;
  - otherwise it is a launcher when `isDeepStrictEqual` finds a difference in `packageManager`, `devEngines` or `volta`.

**The exported check** is `isLauncher(foldedPath, link, manifests)`. In `copy.ts`:
- the walk calls `isKeptAtBase(copy, path, entry)`, which is `INSTRUCTION_NAMES.has(name) || isLauncher(foldName(path), entry.isSymbolicLink(), copy.manifests)`;
- `isLauncherPath(copy, path)` keeps its exclusion of paths inside an agent configuration directory or a `.env` directory and calls `isLauncher` with `link` false;
- `withholdAgentConfig` computes `copy.manifests` before the walk.

The rule for a touched or untouched launcher is unchanged:
- a touched one carries the suffix, and its own name holds the base version when that was a regular file;
- an untouched one stays;
- a symbolic link carries the suffix.

### The recheck
`evaluateStage` sends review and approval gates to a new `reviewedGate(kind, context, last)`. `evaluateGate` then takes only the other kinds, so its switch stays exhaustive. `reviewedGate` works like this:
1. **A people gate** (an `approval`, or a `review` with neither `review.command` nor `review.agent`) is judged by `approvalResult(kind, context, state)` over `currentState(context)` taken when the gate runs. This is the former `approvalGate`, made synchronous over a given state, so it adds no hash. If it passes and is not last, the end of the stage judges it again against the final state, as today.
2. **Any other review gate** first settles trust with `requireTrustedConfig`, the same check that `runConfigSpecs` and `classifiedReview` make, which then pass without a question. Only then does it take `before = currentState(context)`, so a file that a person saves while the trust question is open belongs to the state the review judges, not to a change during it.
3. It runs the review: `review.command` through `runConfigSpecs`, or the agent through `agentReviewGate`. If the review passed, `after = currentState(context)` is taken. When `after` differs from `before`:
   - a `review.command` fails the gate with `the working tree changed while the review ran`. It keeps the command's evidence as its checks, so `domain/outcomes.ts` classifies it as a verdict: `ari done` spends an attempt and does not advance. This holds also when the review is the stage's last gate;
   - a review agent gives no verdict: the summary is `reviewSummary(agent, "unavailable")` with the detail `the working tree changed while the review ran`, the result that the agent's own comparison in `classifiedReview` gives for a change during its run. The outer comparison also covers the moments before the agent's snapshot and after its own check, and one tree change then has one outcome whichever comparison sees it.
4. **A passed review that is not last** is rechecked once the stage's last gate has run. A final state that differs from `after` gives `the working tree changed while the gates after the review ran`, as today, for a command and an agent alike. For a last review, `after` already is the state after the stage's last gate, so it is not hashed a third time.
5. **The final state** is hashed once and shared by every recheck of the stage.

`sameState` compares the tree hash (without `.ari/tasks/**` and `.ari/knowledge/**`) and the stage's artifact hashes, as before. The agent review keeps its own before-and-after check inside `classifiedReview`, and the argus import after it keeps `requireUnchangedTree`.

### Documentation and tests
**Documentation:**
- `docs/reference.md`:
  - the model rule under "Agent configuration" and routing, at `--model` of `ari run`, `ari review` and `ari agents add`, and at `--task-model` and `--review-model` of `ari install` and its guided routing step;
  - the full launcher list, and what stays uncovered, in "What the review copy holds";
  - the before-and-after comparison of a review, after the `ari done` outcome table, because it decides those outcomes and `ari review` never runs `review.command`; it links to the `ari review` section for the agent's own comparison.
- `docs/design.md`: the model rule under Configuration and in the trust section's "What is pinned"; the launcher rules under Review agents; the `review` gate row and the recheck under Gates.
- `README.md`: the review-copy and routing lines that the changes touch.
- `SECURITY.md`: that a routing change cannot turn a model into an option, and the wider launcher list.
- `packages/ariadne/AGENTS.md`: the review-copy rule names `services/review/copy-launchers.ts` as the home of the launcher rules.

**Tests**, each written first and seen failing on the current code:
- `tests/domain/model-name.test.ts`:
  - valid names: `opus`, `gpt-5.5`, `anthropic/claude-sonnet-4`, `llama3.1:8b`, `claude-opus-4@20250514`, `opus[1m]`, `openai/gpt-5#high` and one of 200 characters;
  - invalid names: a leading `-`, a leading `.`, a leading `#`, a space, a control character, a hidden character such as U+202E, the empty text and 201 characters;
  - `readModelName`'s message names the path and the rule, and an empty or blank model still gives `must not be empty`.
- `tests/cli/model-names.test.ts`:
  - the routing string, the routing object, `agents.<name>.model` and `review.model` each make `ari check` and `ari agents list` fail with the path and the rule;
  - each flag exits 2 naming the flag: `ari run --model=--yolo`, `ari review --model=--yolo`, `ari agents add claude --model=--yolo` and `ari install --task-agent ... --review-agent ... --task-model=--yolo` (and `--review-model`), and nothing is written;
  - the interactive install in a pseudo-terminal (`tests/helpers/pty.ts`, given an `env` option) types `--yolo`, sees the rule, then types `opus`, and writes `routing.default` `claude:opus`;
  - `agentArgv` and `selectAgent` with a model that bypassed parsing throw `AgentModelInvalid`, for a `modelFlag` agent and for a `{model}` agent.
- `tests/cli/review-copy-launchers.test.ts`, through `ari review` with a recording reviewer, as in `review-copy.test.ts`:
  - each new name, at the root and nested, in another letter case, changed (suffix, base under the name) and untouched (stays);
  - a new one, which leaves nothing under its own name;
  - mise variants and the path globs at the root and nested;
  - a changed file under `.yarn/releases`;
  - a symbolic link among them, and a link that replaces `.yarn/releases`, after which the base release is back;
  - `package.json` with a `packageManager`, `devEngines` or `volta` change (kept at the base) and with only a `scripts` change (not kept);
  - a `package.json` that does not parse;
  - a nested `package.json`, and a `Package.json` in another letter case.
- `tests/cli/trust.test.ts`, which the accepted contract change put in the scope and in the `model-cli` check:
  - the model test at line 418 (`ari approve --config shows the model that reaches each agent command`) uses a valid model (`a.b`) for `appended` and expects `  model: appends --settings a.b by default`; the other agents and the check that no hidden character is shown stay as they are;
  - a new case in the same `describe` configures only `agents.appended` with the model `"a‮b"` and runs the trust display (`approve --config`, untrusted, as text and with `--json`): it exits 1, the message (and the JSON error) names `agents.appended.model` and the rule, no hidden character reaches stdout or stderr, and no trust record is written;
  - this case fails on the current code, where the display exits 0 and shows the escaped model.
- `tests/cli/review-recheck.test.ts`:
  - the reproduction with `review.command` `echo reviewed >> src/app.txt` as the first gate and as the last gate (fails with `the working tree changed while the review ran`, outcome `failed`, `ari done` does not advance);
  - a later check that writes (fails with `... the gates after the review ran`);
  - an unchanged tree (passes and advances);
  - in a pseudo-terminal with `ARI_TRUST_CONFIG=0`, a file saved while the trust question is open, before a `review.command` as the first and as the last gate and before a review agent: the review judges the saved file and `ari done` advances without spending an attempt (`tests/helpers/pty.ts` gains an `act` step that runs once the awaited text is shown);
  - a review agent that passes while it appends to a git-ignored artifact of the stage, which its own comparison does not see: no verdict, with the detail `the working tree changed while the review ran`, and no attempt spent.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A model name must start with a letter or digit, hold only letters, digits and . _ - : / @ + = [ ] #, and be at most 200 characters; .ari/config.json that names another model in a routing string (for example 'claude:--dangerously-skip-permissions'), a routing object, agents.<name>.model or review.model fails to parse with a configuration error naming the path and the rule, so no command or hook reads it
- AC-2: ari run --model, ari review --model, ari agents add --model and ari install --task-model or --review-model with such a name exit 2 with a usage error naming the flag, the interactive install asks again with the rule when a typed model breaks it, and agentArgv refuses a model that breaks the rule with Exit tag AgentModelInvalid before any process starts, so neither the modelFlag pair nor a {model} placeholder can turn a model into an option of the agent CLI
- AC-3: The review copy also keeps at the task's base, with the .ari-withheld suffix on the changed version, a changed mise.local.toml, .mise.local.toml, mise.<env>.toml, .mise.<env>.toml, mise.<env>.local.toml, .rtx.toml, .config/mise.toml, .config/mise/config.toml, .config/mise/config.<env>.toml, .config/mise/conf.d/*.toml, .mise/config.toml, mise/config.toml, .nvmrc, .node-version, .python-version, .ruby-version, rust-toolchain, rust-toolchain.toml, .pnpmfile.cjs, .pnpmfile.mjs, pnpm-workspace.yaml, .corepack.env and any file under .yarn/releases or .yarn/plugins, at any depth and in any letter case, and a changed package.json whose packageManager, devEngines or volta differ from the base (or that does not parse on either side); untouched ones stay, and a symbolic link among them carries the suffix
- AC-4: The stage evaluator captures the reviewed state before a review or approval gate runs and checks it after the gate and after the stage's last gate: a review.command that changes the working tree fails the review gate with 'the working tree changed while the review ran', also when the review is the stage's last gate, so ari done does not advance; a later gate that changes the tree still fails it with 'the working tree changed while the gates after the review ran', and an unchanged tree passes as before
- AC-5: docs/reference.md and docs/design.md state the model name rule, the full list of launcher files the review copy keeps at the base and what it does not cover, and the review recheck; packages/ariadne/AGENTS.md says that the launcher rules live in services/review/copy-launchers.ts; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- a new `src/domain/model-name.ts`, plus `src/domain/agents-config.ts` and `src/domain/config.ts`;
- `src/services/agent-process.ts`;
- `src/commands/shared.ts`, `src/commands/run.ts`, `src/commands/review.ts`, `src/commands/agents.ts`, `src/services/install/answers.ts` and `src/commands/install-prompts.ts`;
- `src/services/review/copy.ts` and a new `src/services/review/copy-launchers.ts`;
- `src/services/gates.ts`: `evaluateStage`, the new `reviewedGate`, and `approvalGate` reshaped into `approvalResult`;
- four new test files, and `tests/helpers/pty.ts` (an `env` option);
- `tests/cli/trust.test.ts`, which the accepted contract change added to the scope and to the `model-cli` check;
- `docs/reference.md`, `docs/design.md`, `README.md`, `packages/ariadne/AGENTS.md` and `SECURITY.md`;
- this design.

**Leaves alone:**
- the trust record and its subject;
- the agent presets;
- the review copy's preparation, apart from the launcher rules and the object ids that `changesBetween` keeps;
- the agent review's own tree check;
- signing, approvals and `ari verify`.

`review-copy.test.ts`, `review-copy-opencode.test.ts`, `review.test.ts`, `tests/services/workflow.test.ts`, `tests/services/agent-process.test.ts` and `tests/cli/routing.test.ts` are locked, and they must pass unchanged.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **The trust display loses its model escaping test.**
  - `tests/cli/trust.test.ts:418` showed that the trust display escapes a hidden character in a model. AC-1 makes that configuration fail to parse, so the test now uses `a.b` and a new case pins the refusal instead (see Tests).
  - The settled conflict was the reason for the accepted contract change: the file is in the scope and the `model-cli` check runs it, so the gates catch a break and `bun run test` stays green.
  - The hidden-character escaping of the trust display stays in the code. Its other cases in the same file (commands, `review.command`, `regression.setup`, pack command gates) still pin it, and a model can no longer hold such a character.
- **A model name that the rule rejects.**
  - The rule allows OpenCode's `provider/model#variant`, because `#` may follow the first character.
  - A provider that needs a space, a comma, a quotation mark or another character outside the list is rejected, from `--model` with exit 2 and from the configuration with exit 1, with the rule's message. Widening it needs a contract change.
- **A configuration that 0.10 accepted is refused.** A repository whose routing or `review.model` holds a name outside the rule stops parsing after the upgrade, for every command and hook. The message names the path and the rule, so the fix is one edit.
- **The launcher list goes stale.** It follows the files that mise (its current configuration page), rtx, nvm, fnm, pyenv, rbenv, rustup, pnpm, Corepack, npm, Volta and Yarn read from a project. The reference lists what is not covered:
  - files that a kept launcher names by path: a `bunfig.toml` preload, a `yarnPath` or plugin outside `.yarn/releases` and `.yarn/plugins`, a `rust-toolchain.toml` `path`, a `pnpmfile` setting, a mise `_.source` or `_.file`;
  - `.envrc`, which direnv runs only for a directory that a person allowed;
  - other version managers and their files;
  - package scripts, and programs that a review command starts by a relative path.
- **Withholding more than needed.** A symbolic link named `.config`, `.mise`, `mise` or `.yarn` carries the suffix even when it leads to an ordinary directory. A reviewer then reads it under the suffixed name. A changed `package.json` is withheld only for the three fields, so ordinary dependency changes stay readable under the real name.
- **Trust is settled before a review agent's stored verdict is read.** A review gate now asks for or checks the trust in `.ari/` before anything else, also on the agent path, where `storedReview` used to return a stored `fail` before `classifiedReview` checked trust. Such a stored verdict exists only when the agent ran under trust, so this differs only after a person revoked the trust or the commands changed since: the gate then asks again, or stops with `ConfigNotTrusted`, instead of repeating the stored `fail` and spending an attempt.
- **Cost:**
  - Each review or approval gate now takes one tree hash before it runs, but a people gate reuses that hash for its judgement.
  - Each passed review that is not last shares one final hash.
  - Each changed `package.json` costs up to two `git cat-file` calls.
