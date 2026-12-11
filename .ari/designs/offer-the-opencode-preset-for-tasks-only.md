# Offer the opencode preset for tasks only

## Problem

The opencode preset added by `add-an-opencode-agent-preset` gives `--role review` and `--role both` a review command of `opencode run --standalone --agent plan {prompt}`. Runs of OpenCode 2.5.1, recorded in that task's design and in `docs/reference.md`, showed that the `plan` agent is not read-only:
- its shell tool is allowed by default;
- it can start the `general` subagent, which may edit;
- a user-level `permission` that allows `edit` lets it edit.

Each of the three wrote a file. ari fails a review whose copy changed, but a shell command can write wherever the user can, and `~/.opencode/plan/` stays writable outside the copy. Every other preset's review command is read-only by construction:
- `claude` with `--tools Read,Grep,Glob`;
- `codex` with `--sandbox read-only`;
- `gemini` with `--approval-mode plan`.

So `ari agents add opencode --role review` or `ari install --review-agent opencode` gives a person a reviewer that looks as safe as the others but is not. AC-5 of the earlier task also claimed the plan agent cannot write in the copy, which the observations contradict.

## Context

- `src/services/agents/presets.ts`:
  - `AgentPreset` has a required `reviewCommand: string[]`.
  - `presetEntry(preset, role, model)` builds the entry for `task`, `review` and `both`.
  - `requirePreset` and `requirePresetRole` validate names.
- `src/services/agents/routing-setup.ts` `entryFor`:
  - It creates a preset entry for the roles the routing needs: `both` when one agent does both.
  - It recognises an existing entry as preset-made by comparing it with `presetEntry` for every role in `PRESET_ROLES`, then upgrades it to `both`.
  - Calling `presetEntry` for a role the preset does not offer must not happen in that comparison.
- `routingEdit` is not called by `planInstall`. It runs inside `executePlan` (`install/apply.ts`), whose preview pass turns a thrown `UsageError` into a failed row and exit 1. A refusal that must exit 2 therefore belongs in the planner.
- `src/services/install/planner.ts` `checkRouting`:
  - It validates `--task-agent` and `--review-agent` before any write, and accepts configured agents and preset names.
  - It is the right place for an early, write-free refusal of a preset that cannot review.
- Interactive routing in `commands/install-prompts.ts` offers only install agents (hook adapters), and opencode is not one, so the prompts never offer opencode and need no change.
- `ari install` works out every change in memory before it writes, so a `UsageError` thrown while planning writes nothing.
- `tests/cli/agents-opencode.test.ts`, `install-opencode.test.ts` and `review-copy-opencode.test.ts` came from the earlier task. They assert the review command and must change. The locked tests (`agents`, `review-copy`, `install-surface`, `install-planner`) cover the other presets.
- Knowledge consulted:
  - the-design-gate-checks-structure-only: the design gate checks structure only, so the claims here rest on the recorded runs and on tests, not on the gate.
  - ari-covers-the-run-loop-task: adding agent presets is part of the roadmap, so a preset that ships must keep ari's review guarantees.

## Options

1. **Keep the review command and document the deny rules.**
   - No code change.
   - The preset would still hand out a reviewer that can write outside the copy unless each person edits their user configuration.
   - It breaks the rule that every preset's review command is read-only by construction.
2. **Make the review command read-only through flags.** OpenCode 2.5.1 has no flag that denies the shell tool or subagents for one run. Its permissions come only from configuration files, which the review copy withholds and ari must not write into the user's home. Not possible today.
3. **Offer the preset for the task role only (chosen).**
   - `reviewCommand` becomes nullable, and opencode has `null`.
   - `presetEntry` refuses `review` and `both` for such a preset with a `UsageError` that gives the reason and names the presets that can review.
   - `checkRouting` refuses `--review-agent` naming such a preset when no agent of that name is configured.
   - `entryFor` compares only with the roles the preset offers.
   - A hand-written opencode reviewer entry stays possible and is accepted, because its command is the person's choice. The docs keep the observations and deny rules for that case.

## Decision

Option 3.

**Presets:**
- `AgentPreset.reviewCommand` becomes `string[] | null`. A new exported `presetRoles(preset)` returns `["task"]` for a preset without one, else `PRESET_ROLES`.
- `presetEntry` throws `UsageError` when the role is `review` or `both` and the preset has no review command:
  - message: `The <label> preset offers the task role only: <label> has no read-only mode, so ari does not offer it as a reviewer`;
  - hint: `Add it with --role task, and review with one of: <presets with a review command>`.
- `ari agents add` already validates through `presetEntry` before `writeConfig`, so nothing is written.

**Install planner.** `checkRouting` adds one rule. It throws the same `UsageError`, with `--review-agent` in the message, when `choice.review.agent` names a preset without a review command and no configured agent of that name has the `review` role. That covers a missing entry and a configured opencode entry without the review role, whether the preset made it or a person did. Both exit 2 before any change is planned or written. A configured entry that has the review role, written by hand, passes as before.

**Routing setup.** `entryFor` compares an existing entry against `presetRoles(preset)` instead of `PRESET_ROLES`, so the comparison never asks `presetEntry` for a role the preset does not offer. The planner rule already refuses every path where `entryFor` would need a review role from a task-only preset. The `presetEntry` refusal stays as a guard; if it is ever reached in `executePlan`, it becomes a failed row and exit 1, and writes nothing.

**Tests.** They change only in the opencode test files and helper:
- `agents-opencode`:
  - the task entry;
  - the refusal of `review` and `both` with exit 2 and an unchanged config;
  - the run argv.
- `install-opencode`:
  - the refusal of `--review-agent opencode` with exit 2, and no `.ari/config.json` change in a dry run or a real run;
  - success of `--task-agent opencode --review-agent claude`;
  - the refusal with exit 2, and the configuration unchanged, when opencode is already configured as a task agent from its preset.
- `review-copy-opencode`: its reviewer entry is written by hand as `{command: [opencode, run, --standalone, --agent, plan, {prompt}], roles: [review]}`, so the withholding is still tested through a real review.

**Docs.**
- The preset table in `reference.md` shows `—` for opencode's review command and says why.
- `ari agents add` and `ari install` describe the refusal.
- The OpenCode observations and the user-level deny rules stay, now framed as what to know before configuring OpenCode as a reviewer by hand.
- The README and SECURITY.md say the preset is task-only and why.
- `design.md` records the decision.

## Acceptance criteria

- AC-1: The opencode preset has no review command. `ari agents add opencode` writes only the task command with `modelFlag --model` and roles `[task]`. `--role review` and `--role both` fail with exit 2, give the reason, name the presets that can review, and write no configuration byte.
- AC-2: `ari install --review-agent opencode` fails with exit 2 for the same reason before it writes anything. `--task-agent opencode --review-agent claude` still writes opencode as the task agent from its preset. A hand-written opencode entry with a review role is still accepted.
- AC-3: The review copy still withholds OpenCode's project configuration, shown by a review through a hand-configured opencode reviewer stub.
- AC-4: The claude, codex and gemini presets and every other install and review behaviour are unchanged.
- AC-5: `docs/reference.md`, the README and SECURITY.md state that the opencode preset offers the task role only, and why. They keep the recorded observations and deny rules for hand-configured reviewers, list no preset review command for opencode, and the command drift test passes.

## Scope

`presets.ts`, `routing-setup.ts` and `install/planner.ts`; the three opencode test files and their helper; `docs/reference.md`, `docs/design.md`, the README and SECURITY.md. The other presets' tests are locked. `install-prompts.ts` is untouched, because it never offers opencode.

## Risks and open questions

- **Upgrading from the earlier preset.** A person who already ran `ari agents add opencode --role both` from the earlier commit keeps that entry. It is configuration they hold, and ari keeps accepting it. That commit was never released, so no published version handed out the review command.
- **Future OpenCode versions.** If OpenCode gains a flag that denies shell, subagents and edits for one run, the preset can get a review command again in a separate task, with fresh observations.
- **The other refusal path.** The planner refuses, with exit 2, a configured opencode entry without the review role, so `entryFor` never reaches `presetEntry(preset, "both")` for it in practice. The guard inside `presetEntry` would give exit 1 through a failed row. No test pins that path, because the planner rule makes it unreachable from the CLI.
