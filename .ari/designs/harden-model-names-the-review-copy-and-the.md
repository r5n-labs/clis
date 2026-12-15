# Harden model names, the review copy and the review recheck

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
Three smaller holes, each one reproduced.

**1. A model name can be an option.**
- `parseAgentRef` (`domain/agents-config.ts`) splits a routing string at the first `:`, and the model only has to be non-empty.
- `.ari/config.json` with the routing `"claude:--dangerously-skip-permissions"` parses, and `agentArgv` (`services/agent-process.ts`) builds `["claude", "-p", PROMPT, "--model", "--dangerously-skip-permissions"]`.
- With an agent whose argv holds `{model}`, the routing `"gem:--yolo"` gives `["gemini", "-p", PROMPT, "--yolo"]`.
- Routing is not part of the trust record, so this changes what an agent may do without any trust prompt.

**2. The review copy keeps too few launcher files at the base.**
- `services/review/copy.ts` keeps `.mise.toml`, `.npmrc`, `.tool-versions`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml` and `mise.toml` at the task's base, and matches them by name.
- A change that adds any of these files runs the planted program in the reviewer's own tools:
  - `mise.local.toml`, or an environment file such as `mise.dev.toml`;
  - `.config/mise/config.toml`;
  - a Yarn release under `.yarn/releases/`, which `yarnPath` points to;
  - `.pnpmfile.cjs` (install hooks);
  - `rust-toolchain.toml`, whose `path` names a toolchain directory;
  - a `packageManager` change that corepack follows.

**3. The review recheck looks at the wrong state.**
- `evaluateStage` (`services/gates.ts`) takes the reviewed state only after the review gate returned (`recheckOf`), and rechecks only when the review is not the stage's last gate.
- With `review.command` set to `echo reviewed >> src/app.txt` and a stage `[review, checks, scope]`, `ari done` finished the task. The review passed, although the command itself changed `src/app.txt`.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Where models come from:**
- **Configuration:** `readAgentRef` and `parseAgentRef` (routing strings and objects), `readAgent` (`agents.<name>.model`, through `readNonEmptyString`) and `readReview` (`review.model`, in `domain/config.ts`).
- **Command-line flags,** all read with `optionalText`:
  - `ari run --model` (`commands/run.ts`);
  - `ari review --model` (`commands/review.ts`);
  - `ari agents add --model` (`commands/agents.ts`);
  - `ari install --task-model` and `--review-model` (`services/install/answers.ts`).
- **The interactive install:** `modelStep` in `commands/install-prompts.ts` accepts any typed text and writes it into `routing`; with a stricter rule, a bad answer there would leave a configuration that no command can read.
- **Selection:** `selectAgent` merges the request, the routing and the agent's model, then calls `agentArgv` as a dry run.

**Model names that the tests use** all fit a strict rule: `opus`, `gpt-5.5`, `gpt-5.5-mini`, `o3`, `o4-mini`, `steady`, `sharp`, `own`, `large` and `gpt-test`.

**The review copy:**
- `withholdWithin` walks the copy by entry name with `isKeptAtBase(name)`, and `restore` uses `isKeptAtBasePath(path)`.
- Names are case-folded with `foldName`.
- The rule documented in `docs/reference.md` ("What the review copy holds"): a touched launcher carries the `.ari-withheld` suffix and its own name holds the version at the base; an untouched one stays; a symbolic link carries the suffix.
- `tests/cli/review-copy.test.ts` is 970 lines and pins the current behaviour.

**The recheck:**
- `recheckOf` returns `approvalGate` again for the approval and the people fallback, and otherwise compares `currentState` taken after the gate with the state at the end.
- The pinned messages are `the working tree changed while the gates after the review ran` (`tests/cli/review.test.ts`, `tests/services/workflow.test.ts`) and, for the agent path, `the working tree changed while the review ran` (`services/review/run.ts`).

**Knowledge entries consulted:**
- no-source-or-test-file-may: `review-copy.test.ts` is near the limit, so the launcher tests go to a new file, and the launcher rules may move to `copy-launchers.ts`.
- spend-agents-last-run-bun-check: each hole gets a regression test that fails on the current code before the fix.
- a-test-that-fails-once-on: the recheck tests use commands that change files deterministically, with no timing.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Models:**
1. **A strict model-name rule, checked where a model enters and again in `agentArgv`.**
   - **Cost:** an exotic model name with other characters needs a later widening.
2. **Put routing into the trust record.**
   - **Cost:** every model change would ask for trust, and a trusted flag injection would still be an injection.
3. **Insert `--` before the model.**
   - **Cost:** most agent CLIs do not read an option value after `--`.

**Launchers:**
1. **Extend the name list, add path patterns for the multi-segment locations, and add a conditional rule for `package.json`.**
   - **Cost:** more rules to keep current.
2. **Withhold every changed dotfile.**
   - **Cost:** it hides ordinary changes from the reviewer.

**Recheck:**
1. **Capture the state before the review gate, and compare it after the gate and at the end of the stage.**
   - **Cost:** one more tree hash per review gate.
2. **Run review commands in a copy, as for agents.**
   - **Cost:** a larger change, and some review commands need the real working tree.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1 in each part.

### Model names
`domain/model-name.ts` defines:
- `MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+=[\]-]*$/` and `MAX_MODEL_NAME_LENGTH = 200`;
- `isModelName(text)`;
- `readModelName(value, path)`, which throws `ValidationError` with: `<path> must be a model name: it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] and has at most 200 characters`.

It replaces `readNonEmptyString` for every model in `domain/agents-config.ts` and in `readReview`.

**Flags.** `commands/shared.ts` gains `modelFlag(value, flag)`, which wraps `optionalText` and throws `UsageError` (exit 2) with `<flag> must be a model name: ...`. It is used by the `--model` of `ari run`, `ari review` and `ari agents add`, and by `--task-model` and `--review-model` of `ari install` (`services/install/answers.ts`).

**The interactive install.** `modelStep` passes a `validate` function to its text prompt that returns the rule's message for a non-empty answer that `isModelName` rejects, so the prompt asks again and never writes a model that the configuration would refuse.

**`agentArgv`.** It checks the model before it builds the argv, and throws `Exit` with tag `AgentModelInvalid`, exit 1:
- message: `The model "<escaped>" of agent "<name>" is not a model name`;
- hint: `Use a model name that starts with a letter or digit, such as opus or gpt-5.5`.

Models stay outside the trust record.

### Launchers
`services/review/copy-launchers.ts` (split out of `copy.ts`) defines:
- **`LAUNCHER_NAMES`,** matched by name at any depth: the current seven, plus `.mise.local.toml`, `mise.local.toml`, `.rtx.toml`, `.nvmrc`, `.node-version`, `.python-version`, `.ruby-version`, `rust-toolchain`, `rust-toolchain.toml`, `.pnpmfile.cjs`, `.pnpmfile.mjs`, `pnpm-workspace.yaml` and `.corepack.env`.
- **`LAUNCHER_NAME_PATTERN = /^\.?mise\.[a-z0-9_-]+(\.local)?\.toml$/`,** tried on the folded name, for the environment files of mise.
- **`LAUNCHER_PATH_GLOBS`,** matched on the folded path with a `**/` prefix:
  - `.config/mise.toml`;
  - `.config/mise/config.toml` and `.config/mise/config.*.toml`;
  - `.config/mise/conf.d/*.toml`;
  - `.mise/config.toml` and `.mise/config.*.toml`;
  - `mise/config.toml` and `mise/config.*.toml`;
  - `.yarn/releases/**` and `.yarn/plugins/**`.
- **`isLauncherPath(path)`,** which applies all three, and an `isKeptAtBase` that takes the entry's path, so the directory walk can use path rules.
- **`package.json`** (any depth) counts as a launcher only for a change whose `packageManager`, `devEngines` or `volta` differ between the base blob and the snapshot blob, or where either side does not parse. The diff of the change already gives both blobs.

The rule for a touched or untouched launcher, and for symbolic links, is the existing one.

### The recheck
`evaluateStage` changes as follows:
1. Before a review or approval gate, it takes `before = currentState(context)`.
2. After the gate, if it passed and is not a people gate, it takes `after`.
3. If `before` differs from `after`, the gate fails with `the working tree changed while the review ran`.
4. Every passed review gate is rechecked after the stage's last gate, including when the review is the last gate. A difference from `after` gives `the working tree changed while the gates after the review ran`.
5. People gates keep re-running `approvalGate` at the end.

The agent review path keeps its own check inside `classifiedReview`, and the argus import after it keeps `requireUnchangedTree`.

### Documentation and tests
**Documentation:**
- `docs/reference.md`: the model rule in the routing and agents sections, the full launcher list and what stays uncovered in "What the review copy holds", and the recheck in the review gate section.
- `docs/design.md`: Review agents and Gates.
- `SECURITY.md`: the model rule.
- `packages/ariadne/AGENTS.md`: the review-copy rule names `services/review/copy-launchers.ts` as the home of the launcher lists.

**Tests:**
- `tests/domain/model-name.test.ts`: valid names (including `anthropic/claude-sonnet-4`, `llama3.1:8b`, `claude-opus-4@20250514` and `opus[1m]`), and invalid ones (a leading `-`, spaces, control characters, 201 characters).
- `tests/cli/model-names.test.ts`:
  - the routing string;
  - the routing object;
  - `agents.<name>.model`;
  - `review.model`;
  - each flag;
  - the interactive install, in a pseudo-terminal, asking again after `--yolo` and accepting `opus`;
  - `agentArgv` through a stored model that bypasses parsing.
- `tests/cli/review-copy-launchers.test.ts`: each new name, the path globs at the root and nested, `package.json` with and without a `packageManager` change, and case folding.
- `tests/cli/review-recheck.test.ts`: the reproduction with the review first and last, a later gate that writes, and an unchanged tree.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A model name must start with a letter or digit, hold only letters, digits and . _ - : / @ + = [ ], and be at most 200 characters; .ari/config.json that names another model in a routing string (for example 'claude:--dangerously-skip-permissions'), a routing object, agents.<name>.model or review.model fails to parse with a configuration error naming the path and the rule, so no command or hook reads it
- AC-2: ari run --model, ari review --model, ari agents add --model and ari install --task-model or --review-model with such a name exit 2 with a usage error naming the flag, the interactive install asks again with the rule when a typed model breaks it, and agentArgv refuses a model that breaks the rule with Exit tag AgentModelInvalid before any process starts, so neither the modelFlag pair nor a {model} placeholder can turn a model into an option of the agent CLI
- AC-3: The review copy also keeps at the task's base, with the .ari-withheld suffix on the changed version, a changed mise.local.toml, .mise.local.toml, mise.<env>.toml, .mise.<env>.toml, mise.<env>.local.toml, .rtx.toml, .config/mise.toml, .config/mise/config.toml, .config/mise/config.<env>.toml, .config/mise/conf.d/*.toml, .mise/config.toml, mise/config.toml, .nvmrc, .node-version, .python-version, .ruby-version, rust-toolchain, rust-toolchain.toml, .pnpmfile.cjs, .pnpmfile.mjs, pnpm-workspace.yaml, .corepack.env and any file under .yarn/releases or .yarn/plugins, at any depth and in any letter case, and a changed package.json whose packageManager, devEngines or volta differ from the base (or that does not parse on either side); untouched ones stay, and a symbolic link among them carries the suffix
- AC-4: The stage evaluator captures the reviewed state before a review or approval gate runs and checks it after the gate and after the stage's last gate: a review.command that changes the working tree fails the review gate with 'the working tree changed while the review ran', also when the review is the stage's last gate, so ari done does not advance; a later gate that changes the tree still fails it with 'the working tree changed while the gates after the review ran', and an unchanged tree passes as before
- AC-5: docs/reference.md and docs/design.md state the model name rule, the full list of launcher files the review copy keeps at the base and what it does not cover, and the review recheck; packages/ariadne/AGENTS.md says that the launcher rules live in services/review/copy-launchers.ts; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- a new `domain/model-name.ts`, plus `domain/agents-config.ts` and `domain/config.ts`;
- `services/agent-process.ts`;
- `commands/shared.ts`, `commands/run.ts`, `commands/review.ts`, `commands/agents.ts`, `services/install/answers.ts` and `commands/install-prompts.ts`;
- `services/review/copy.ts` and a new `services/review/copy-launchers.ts`;
- `services/gates.ts` (`evaluateStage` and `recheckOf`);
- four new test files and shared helpers;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- the trust record;
- agent presets;
- the agent review copy's preparation, apart from the launcher rules;
- signing and verify.

`review-copy.test.ts`, `review-copy-opencode.test.ts`, `review.test.ts`, `tests/services/workflow.test.ts`, `tests/services/agent-process.test.ts` and `tests/cli/routing.test.ts` are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **A model name the rule rejects:** a provider that needs a character outside the rule (for example a space) would be rejected. The error names the rule, and widening it is a one-line change. None of the providers that the presets cover needs one.
- **The launcher list goes stale:** it follows the files that mise, rtx, nvm, pyenv, rbenv, rustup, pnpm, corepack and Yarn documented at the time of writing. The implementer re-checks mise's documented configuration paths, which change between releases, and the reference lists what is not covered:
  - `bunfig.toml` preload targets;
  - `.envrc`, which direnv runs only for an allowed directory;
  - other version managers;
  - programs that a review command starts by a relative path.
- **Withheld `package.json` files:** a reviewer whose tools need the changed `packageManager` sees the base version under the real name and the change under the suffix, as for the other launchers.
- **Cost of the recheck:** each review or approval gate now takes one extra tree hash before it runs. This costs one `git add --all` into a temporary index.
