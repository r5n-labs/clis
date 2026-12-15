# Recompute every gate that verify can and list the rest

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`reproducibleGates` (`services/evidence-integrity.ts`) lets verify reproduce only four gate kinds: `checks`, `invariants`, `scope` and `locked`. Every other recorded gate is taken from the record as it stands:

- an `artifact` gate (the design);
- `criteria`;
- `regression`;
- `command` gates of a project pack;
- `tests-unchanged`;
- the `approval` gate;
- a `review` gate, passed by an agent, a command or a person.

An agent can therefore hand-write a done record of an `sdlc` task with an empty `approvals` list and evidence that claims a passed design approval and a passed review. That record passes every mode of `ari verify`, even though no person approved anything and no design file exists. Telling a person's review from a machine's by the evidence does not help either: `gateClass` calls a review gate a person's only when it has no check entries, so a forged review gate with one fake entry and the summary "the review command passed" looks like a verdict. A reader of the report also cannot tell which of the gates verify proved and which it believed.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**The history task.** It moves verify to `services/verify/` and gives each selected task:
- an authority record and an authoritative contract;
- a finishing commit F, the first commit whose record is done;
- a gate reference (HEAD's pack in `--base` and local mode, `finishedGates` in `--all`).
Checks, invariants, scope and locked are recomputed in `services/verify/reproduce.ts` and `locks.ts`. A task that was done at the fork and changed only in notes gets no gates. In a clone without the base commit, the locks are compared with the authority record's hashes, and a commit that finishes several tasks is checked against the union of their scopes. This task builds on those modules.

**Gates and how they evaluate today** (`services/gates.ts`):
- `artifactGate` reads the file from the working tree, then calls the pure `designReport` (`domain/design.ts`) with the contract's criteria, and adds `localProblems` for local knowledge entries.
- `criteriaGate` is the pure `criteriaProblems(contract)`.
- `evaluateRegression` (`services/regression.ts`) runs the regression checks in a base worktree (`withBaseWorktree`), with the window's test files copied in, after `regression.setup`, which goes through `runConfigSpecs` and so through the trust guard. It then runs them on the working tree.
- `commandGate` runs a pack command through `runConfigSpecs`.
- `reviewGate` decides from the configuration: `review.agent` runs the review agent (summary `the review agent <name> ...`, one check entry); otherwise `review.command` runs that command (check name `review`, summary `the review command passed`); with neither, the gate is `approvalGate`, a person's approval.
- `approvalGate` and the people fallback of `reviewGate` accept any approval of the stage whose state matches.

**Who decided a gate.** `domain/outcomes.ts` `gateClass` classifies a recorded gate by its evidence: `approval`, and `review` with no checks, are a person's. That is right for `ari done`, which wrote the evidence itself, but not for verify, which must not let the evidence decide how it is judged.

**Approvals in the record.** `domain/record.ts` `approve` appends `{ artifactHashes, at, by, stage, treeHash }` to `approvals` and an `approved` history event `{ at, by, stage }` with the same `at`.

**Trust.** `services/trust/guard.ts` `requireTrustedConfig` prompts on a terminal. `trustedByEnvironment`, `trustStatus` and `needsTrust` (`services/trust/status.ts`) tell without prompting. `packages/ariadne/AGENTS.md` requires every process that a pack defines to start through `runAgentProcess`, `runTrustedProcess` or `runConfigSpecs`; only contract checks go through `runSpecs`.

**Ignore rules.** `git check-ignore --no-index` reads the working tree's `.gitignore` files, which the branch under test controls.

**Pinned behaviour:**
- `tests/memory/verify.test.ts` pins the `--all` gate list of a basic task as `[checks, invariants, scope, locked]`.
- `tests/cli/trust.test.ts` verifies `--all` without trust for a pack that only runs contract checks.
- `tests/cli/design.test.ts` verifies an `sdlc` task with `problems: []`.
- In some fixtures designs are ignored by git (`.gitignore` holding `.ari/designs/`), committed before the task.

**Knowledge entries consulted:**
- the-design-gate-checks-structure-only: the artifact gate checks structure only, so recomputing it in CI proves that the design exists and is shaped right, not that it is good; the attested list says so for the approval.
- ari-covers-the-run-loop-task: authority stays in git and CI, so what cannot be recomputed is listed rather than fetched from elsewhere.
- no-source-or-test-file-may: the artifact evaluation moves to its own module rather than growing `gates.ts`, and the tests are three files by theme.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
1. **Recompute only what is deterministic:** artifact, criteria, regression and command gates. Decide from the reference configuration which reviews were a person's, check that every people gate is backed by an approval and an approved event, and list everything else as attested.
   - **Cost:** a base worktree per regression gate, and command gates that may be slow or need trust in CI.
2. **Recompute everything, including review agents and commands.**
   - **Cost:** a review verdict is a judgement by a model or a script. Running it again in CI gives a different answer, needs credentials, and is not a recomputation of the recorded fact.
3. **Fail every record that holds a gate verify cannot recompute.**
   - **Cost:** every task with a review or an approval would fail, which makes verify useless.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 1.

### Modules
- `services/artifact-gate.ts` takes `artifactGate` out of `gates.ts`. It exposes `artifactResult({ gate, contract, path, text, size, local })`, which works on text already read. `gates.ts` keeps calling it with the working-tree file, as today.
- `services/verify/recompute.ts` holds `recomputeGates(context, task)`. For each stage that the record passed, it walks the stage's gates in the reference pair: the pack and configuration whose gates hash equals the authoritative frozen one (defined with `people.ts` below), or, when none matches, the history task's gate reference, which now also carries its `config` and the commit it was read at. A command gate or a `regression` block that a later commit changed is therefore recomputed as the task ran it:
  - **`artifact`:** reads the file with `fileAt(root, F, path)`. An unfinished task in `--base` reads it at HEAD, and local mode reads the working tree.
    - When the file is missing and `git check-ignore -q --no-index <path>` reports it ignored, verify looks at the `.gitignore` files on the path from the root to the file. When none of them changed in the range (`git diff --name-only fork HEAD` in `--base` and the unpushed range, the uncommitted changes in local mode, nothing in `--all`), the gate is attested: `<path> is ignored by git at <short commit>`. Otherwise the gate fails with `<path> is ignored only through <gitignore path>, which changed in this range`, so a branch cannot hide a missing design by ignoring it.
    - Otherwise `artifactResult` runs on the text (or on "does not exist") and is reported as an `artifact` gate. Local entries are checked only in local mode.
  - **`criteria`:** `criteriaProblems(authoritative contract)`. Each problem becomes `the record passed the criteria gate, but the contract fails it: <problem>`. It is not a gate entry, so the pinned gate lists stay as they are.
  - **`regression`:** `evaluateRegression` with:
    - `base` = the authority's base;
    - `changedFiles` = the files of the task's window from `taskChanges`;
    - the reference `config`.

    When the base commit is not in the clone, the gate is attested: `the base commit <short> is not in this clone`. When `regression.setup` is not empty and the configuration is not trusted, the gate is attested with the trust reason.
  - **`command`:** each command gate is re-run through `runConfigSpecs` with the reference config, after `isTrusted` said yes, so the guard never prompts, and is reported as a `command` gate. A command whose first words are `ari review` or `ariadne review` is attested as a review verdict instead, because re-running it would run a model again. Without trust, the gate is attested.
  - **`tests-unchanged`:** always attested. The test files at the start of a later stage are not in git.
  - **`review` and `approval`:** never recomputed. See the next section.
- A task that was done at the fork and changed only in notes (the history task's continuity-only case) gets no recompute and no attested entries.
- `services/verify/people.ts` holds `peopleProblems(task, reference)`. It decides from the reference configuration, never from the recorded checks.
  - **The reference configuration** is the configuration under which the task's gates ran. It is the first of the (pack, configuration) pairs at the task's base commit, the authority commit, the finishing commit and HEAD whose `gatesHash` equals the authoritative frozen gates hash from the history task. The base commit comes first because the run queue and rebases put other tasks' configuration into every later commit of the task; the frozen hash identifies the right one. When no pair matches (the base is missing and the configuration changed), a passed review gate counts as a machine's only when its evidence matches the reviewer of one of those configurations, and as a person's otherwise.
  - **A person's review:** when the reference config has neither `review.agent` nor `review.command`, every passed `review` gate is a person's, whatever checks or summary it records.
  - **A machine's review:** when a reviewer is configured, the recorded gate must match it: for `review.command`, a check named `review` whose command is that command; for `review.agent`, the summary `the review agent <name> ...` with the configured name. Otherwise the problem is `the evidence of stage "<stage>" records a review by <recorded>, but the configuration at <short commit> reviews with <configured>`, where `<recorded>` is the recorded check's command or the agent named in the summary.
  - **Approvals.** For every passed `approval` gate, and every passed person's review, without an approval of that stage in `record.approvals`:
    - `the evidence of stage "<stage>" records a passed approval gate, but the record holds no approval of that stage`;
    - for a review gate: `the evidence of stage "<stage>" records a review that a person approved, but the record holds no approval of that stage`.
  - For every approval without an `approved` history event of the same `stage`, `at` and `by`, the problem is `the approval of stage "<stage>" by <by> at <at> has no approved event in the history`.
  - It runs in every mode, for every selected task.

### Trust
`services/trust/guard.ts` exports `isTrusted({ root, config })`:

```ts
trustedByEnvironment() || !needsTrust(trustStatus(root, config))
```

It never prompts, so verify never prompts. A task whose gates only run contract checks never asks for trust.

### The attested list
`TaskVerification` gains `attested: AttestedGate[]` with `AttestedGate = { gate: GateKind; stage: string; reason: string }`. The reasons are fixed strings:

- the verdict of a review agent, or of a command gate that starts `ari review`: `the verdict of the review agent "<name>" is not recomputed`;
- a review command: `the verdict of the review command is not recomputed`;
- a people gate: `approved by <by> at <at>; the approval is not signed`, one entry per approval of that stage;
- `tests-unchanged`: `the test files at the start of stage "<stage>" are not in git`;
- a check that an earlier stage expected to fail: `<check> was expected to fail in stage "<stage>"; HEAD is past that stage`;
- an ignored artifact: `<path> is ignored by git at <short commit>`;
- untrusted command or regression setup: `the configuration is not trusted here; set ARI_TRUST_CONFIG=1 in CI to recompute it`;
- a regression gate without its base: `the base commit <short> is not in this clone`;
- locks without their base (gate `locked`): `the base commit <short> is not in this clone; the locked files are compared with the lock hashes of the record at <short commit>`;
- a commit that finishes several tasks (gate `scope`): `<short commit> starts and finishes <n> tasks; its paths are checked against the union of their scopes`.

`renderVerify` prints one `  attested: <gate> (<stage>): <reason>` line per entry, after the task's problems. The top-level keys of the report do not change in this task.

### When it runs
- **Done tasks:** recompute runs in every mode, except for the continuity-only case.
- **Unfinished tasks:** recompute runs for their passed stages in `--base` and in the unpushed range of local mode.
- **`peopleProblems`:** runs in every mode.

`ok` is false when a recomputed gate fails or `peopleProblems` adds a problem. Attested entries never change `ok`.

### Documentation and tests
**Documentation:**
- `docs/reference.md`, in the verify section, gets a table: gate kind, recomputed or attested, mode, reason. It says that a CI with `ARI_TRUST_CONFIG=1` re-runs command gates, which may start processes that need credentials.
- `docs/design.md` "Verification" gets the same rule in prose.
- `SECURITY.md` says that approvals stay forgeable until signing is required.
- `packages/ariadne/AGENTS.md`: the rule on pack processes names verify's re-run of command gates through `runConfigSpecs`.

**Tests.** They assert with `toMatchObject` or mapped fields, never `toEqual` on whole entries or on the report's keys, because later tasks add keys.
- `tests/cli/verify-people.test.ts`:
  - case B (a hand-written done `sdlc` record with no approvals and no design) under `--base`, `--all` and local;
  - the same record whose review gate carries a fake check entry named `review` and the summary `the review command passed`;
  - a review gate whose recorded command differs from the configured `review.command`;
  - a `review.command` changed by a later commit of the range, after the task finished under the old one: the task still passes, because its base commit's configuration matches the frozen hash;
  - an approval without its event;
  - a real approval that passes.
- `tests/cli/verify-recompute.test.ts`:
  - an artifact that is too short at the finishing commit;
  - a missing section;
  - an ignored design (attested) with the ignore rule committed before the task;
  - an ignore rule added in the range (fails);
  - a broken criteria binding;
  - a command gate that now fails, with trust and without;
  - a command gate that starts `ari review` (attested);
  - the attested list and its text lines.
- `tests/cli/verify-regression.test.ts`:
  - a regression check whose test file also passes on the base;
  - an untrusted `regression.setup`;
  - a `--single-branch` clone without the base commit (attested).

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: A hand-written done record of an sdlc task with an empty approvals list, whose evidence claims passed artifact, approval and review gates, fails ari verify --base <ref before the task>, ari verify --all and ari verify on uncommitted changes with exit 1 and the problems 'the evidence of stage "design" records a passed approval gate, but the record holds no approval of that stage' and 'the evidence of stage "review" records a review that a person approved, but the record holds no approval of that stage', plus a failing artifact gate whose details say that .ari/designs/<id>.md does not exist; the review problem stays when the forged review gate carries a check entry and the summary 'the review command passed', because a review gate is a person's whenever the reference configuration (the one, among the configurations at the task's base, authority, finishing and HEAD commits, whose gates hash equals the authoritative frozen gates hash) has neither review.agent nor review.command; a review gate whose evidence names another reviewer than the reference configuration fails with 'the evidence of stage "<stage>" records a review by <recorded>, but the configuration at <short commit> reviews with <configured>'; and an approval without an approved history event of the same stage, time and person fails with 'the approval of stage "<stage>" by <by> at <at> has no approved event in the history'
- AC-2: For every artifact gate that a passed stage recorded, verify re-evaluates the gate on the file at the task's finishing commit (HEAD for an unfinished task in --base, the working tree in local mode) with the gate's minBytes, sections and traceable rules and the authoritative contract's criteria, and reports it as an artifact gate; a missing file that git ignores there is listed as attested with the reason '<path> is ignored by git at <short commit>' only when no .gitignore on its path changed in the range (fork..HEAD, or the uncommitted changes in local mode), and otherwise fails the artifact gate with '<path> is ignored only through <gitignore path>, which changed in this range'
- AC-3: A record that passed a criteria gate while the authoritative contract fails criteriaProblems gets the problem 'the record passed the criteria gate, but the contract fails it: <problem>'; the gate list of a basic task under --all stays checks, invariants, scope, locked
- AC-4: A regression gate that a passed stage recorded is re-evaluated with evaluateRegression against the authority's base and the test files of the task's window: a regression check that passes on the base with those test files, or fails on HEAD, fails the regression gate; regression.setup runs only when the configuration is trusted (ARI_TRUST_CONFIG=1 or a trust record) and never prompts, and otherwise the gate is listed as attested with the reason 'the configuration is not trusted here; set ARI_TRUST_CONFIG=1 in CI to recompute it'; when the base commit is not in the clone the gate is listed as attested with the reason 'the base commit <short> is not in this clone'
- AC-5: Each command gate that a passed stage recorded is re-run through runConfigSpecs from the pack that verify uses as the reference when the configuration is trusted, without a prompt, and reported as a command gate; a command gate whose command starts with 'ari review' or 'ariadne review' is listed as attested with the reason of a review verdict instead; when the configuration is not trusted the gate is listed as attested with the reason above, verify never prompts for trust, and a task whose gates only run contract checks still verifies without trust
- AC-6: Every task entry of the verify report carries attested: a list of { gate, stage, reason } naming what verify took from the record or from a weaker reference: the verdict of a review agent or review command, each approval by a person ('approved by <by> at <at>; the approval is not signed'), tests-unchanged, checks that an earlier stage expected to fail, ignored artifacts, untrusted command or regression gates, regression gates and locks whose base commit is not in the clone, and the scope of a commit that finishes several tasks; the text output prints one 'attested: <gate> (<stage>): <reason>' line per entry under the task
- AC-7: The expectations of the existing and the history verify suites, the run queue integration and the other callers of ari verify still hold, and a task that was done at the fork and changed only in notes, journalStats and knowledgeUsed still gets no gates and no attested entries
- AC-8: docs/reference.md and docs/design.md list which gates verify recomputes, in which modes, and which it attests with the reasons above, and say that a trusted CI re-runs command gates, which may start processes that need credentials; SECURITY.md names what stays on trust; packages/ariadne/AGENTS.md says that verify re-runs command gates through runConfigSpecs; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- `services/verify/`: new `recompute.ts` and `people.ts`, plus the wiring in `index.ts`, `reproduce.ts` and `locks.ts`;
- `services/evidence-integrity.ts` and `services/finished-gates.ts`: the reference carries its config and commit;
- `services/gates.ts` and a new `services/artifact-gate.ts`;
- `services/regression.ts`, `services/base-worktree.ts` and `services/evidence.ts`, only as needed to call them from verify;
- `services/repo.ts`: the ignore check and the `.gitignore` changes of the range;
- `services/trust/guard.ts` and `status.ts`: `isTrusted`;
- `domain/outcomes.ts`: reused, possibly exported helpers;
- `commands/memory/verify.ts`: the attested lines;
- the three new test files and shared helpers;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- signatures (a later task);
- coverage of commits outside tasks;
- the gates as `ari done` evaluates them, except that the artifact evaluation moves to its own module.

The existing verify suites, the history task's suites and the run-queue integration tests are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Command gates in CI:** a trusted CI re-runs every command gate of a project pack, which may need credentials or network access that CI lacks; the gate then fails there. The reference says so. Command gates that start `ari review` are attested, so CI never calls a model for them.
- **Ignored designs:** a design ignored by a rule that was already on `<ref>` stays attested, because the people who protect `<ref>` chose that rule. Per-clone excludes (`.git/info/exclude`, `core.excludesFile`) are empty in a fresh CI clone.
- **Base worktrees:** recomputing regression gates under `--all` creates one per task that has one. This is slow on large histories, but `--all` is an audit, not the CI check.
- **Approvals are still forgeable:** the people check proves that an approval entry exists, not that a person made it. Signing closes that, and until then the attested entry says "the approval is not signed".
