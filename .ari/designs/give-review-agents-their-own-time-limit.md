# Give review agents their own time limit

## Problem

A review borrows the limit of a check. `classifiedReview` in `services/review/run.ts` runs the review agent with `agent.config.timeoutSeconds ?? config.checkTimeoutSeconds`. `commandReview` in `services/gates.ts` runs `review.command` with `checkTimeoutSeconds`. `checkTimeoutSeconds` defaults to 300 (`DEFAULT_CHECK_TIMEOUT_SECONDS`). A model review takes longer than that, and how much longer depends on the criteria, because the reviewer reads the code they name.

The evidence:

- With `review.agent: claude` and `review.model: opus`, a design review of a contract with ten detailed criteria took 404 seconds by hand and passed. Under the 300-second limit it failed five times in a row.
- The run queue's first task timed out on seven consecutive `ari check` runs.
- A design shrunk from 46 KB to 21 KB still timed out.

A review that times out gives no verdict and is classed `unavailable`. It spends no attempt, but the stage can never pass, and only a person editing `.ari/config.json` gets it moving. Both ways to raise the limit today cost something:

- `agents.<name>.timeoutSeconds` on the reviewer is part of the frozen gates hash and of the trust digest. Every started task then needs a contract approval, and the configuration a new trust grant.
- `checkTimeoutSeconds` is outside both, but it stretches every contract check, so a hung test waits as long as a review.

## Context

What exists and must be respected:

- `domain/config.ts`. `readReview` reads `review` through `readObject(value, "review", ["command", "agent", "model", "argus"])` and adds `agent`, `model` and `argus` only when set. `readObject` refuses an unknown key with "`review has unknown key "<key>"; expected …`", so an older ari rejects any new key. Agent `timeoutSeconds` and `review.argus.timeoutSeconds` use `readPositiveNumber` ("`<path> must be a positive number`").
- The task `harden-model-names-the-review-copy-and-the` is done (commit `f5122220`, this task's base), and this task builds on the code as it left it:
  - `readReview` reads `review.model` through `readModelName`;
  - in `services/gates.ts`, `evaluateStage` sends the `approval` and `review` gates through `reviewedGate(kind, context, last)`. It hashes the tree before and after the reviewer and once more at the end of the stage;
  - `reviewerOf(context)` picks the reviewer: `agentReview` (which calls `agentReviewGate`) when `review.agent` is set, else `commandReview(command, context)` when `review.command` is set;
  - `commandReview` builds the spec `{ name: "review", run: command, timeoutSeconds: context.config.checkTimeoutSeconds }`, runs it through `runConfigSpecs` and gives the details `failingChecks(evidence)`. A timed-out check reads "`review should pass but timed out after <ms> ms`".
- This repository's own `.ari/config.json` already raised `checkTimeoutSeconds` from 300 to 1800 (commit `c1a1495a`), the 0.10 workaround: every review and every contract check now waits up to half an hour.
- `domain/types.ts`: `review: { command: string | null; agent?: string; model?: string; argus?: ReviewArgus }`.
- `domain/packs.ts` `gatesHash(pack, config)` hashes `stableStringify({ regression, review, stages, testGlobs, ...reviewer })`. `reviewer` is `agents[review.agent]` when a review agent is set. Records freeze this hash at `--start`, and `ari check` and `ari done` refuse a mismatch until a person accepts it. `tests/domain/packs.test.ts` pins three 0.10 hashes: `58665809…` for `{}`, `a139206a…` for `review.command`, and `af00a647…` for a codex review agent.
- `services/trust/subject.ts` pins explicit keys only: every `agents` entry, `review.command`, `review.argus`, `regression.setup`, `run.setup`, `run.notify` and command gates. A new `review` key does not enter the trust digest unless added there.
- `services/review/run.ts`. `classifiedReview` serves both `agentReviewGate` (the gate) and `runReview` (`ari review`). A timeout adds the problem "`the review agent did not finish within <n> seconds`", which `tests/cli/review.test.ts` pins exactly. Any run problem makes the review `unavailable` (`reviewKind`), and `agentReviewGate` then puts the problems in the gate's details. `domain/outcomes.ts` classes "`the review agent <name> gave no verdict`" as `unavailable` and "`the review command failed`" as a `verdict` failure.
- Argus uses `review.argus.timeoutSeconds ?? checkTimeoutSeconds` (`argus-evidence.ts`, `argus-verdicts.ts`). `ari run` turns use `agent.config.timeoutSeconds ?? run.turnTimeoutSeconds` (`run-turn.ts`). `agent-process.ts` and `runner.ts` cap every timer at `2_147_483_647` ms.
- Helpers: `tests/helpers/run.ts` has `reviewedTask` (stand-in reviewer `critic`, `reviewed` pack), `reviewerBehaviour`, `editConfig` and `record`. `tests/helpers/review.ts` has `UNTRUSTED` and, in `trust()`, the pattern by which a test grants trust in the configuration under it.

Knowledge entries consulted:

- ari-covers-the-run-loop-task: the run loop and review burndown are core use. A review that can never finish stalls an unattended queue.
- spend-agents-last-run-bun-check: verify with focused CLI and unit tests and `bun check` first. The stub reviewer keeps the tests deterministic, with no model call.
- no-source-or-test-file-may: the limit logic goes into its own small module, not into `config.ts` or `run.ts`.
- the-design-gate-checks-structure-only: the decision below states the key, precedence, hash and messages exactly, so a review can check them.

## Options

**A. Raise `DEFAULT_CHECK_TIMEOUT_SECONDS` to 1800.** Cost: one constant, but every hung check and invariant then waits half an hour, and nothing separates reviews from checks. Rejected.

**B. A new key `review.timeoutSeconds` inside the gates hash.** Cost: simple, but adding or raising it freezes every started task behind a contract approval, which is exactly today's problem with the agent key. Rejected.

**C. A new key `review.timeoutSeconds` outside the gates hash and the trust digest, with a default of the larger of 1800 and `checkTimeoutSeconds`.** It beats the reviewer's own `agents.<name>.timeoutSeconds`.
- Cost: a new domain module, a hash exemption, and a README note that an older ari rejects the key.
- A limit does not change what a gate decides on, only how long ari waits for it. `run` is outside the hash for the same reason. So the exemption keeps the hash's meaning.

**D. The same key, but the agent key beats it.** Cost: a person who set the agent key for long task turns could not shorten or lengthen reviews without touching that frozen, trusted key. Rejected in favour of C's order.

**E. A default of exactly 1800 seconds, ignoring `checkTimeoutSeconds`.** Cost: a repository that raised `checkTimeoutSeconds` above 1800 as the 0.10 workaround would see its reviews cut shorter after the upgrade. Rejected; C takes the larger of the two.

## Decision

Option C, because it is the only option that lets a person raise the review limit on a repository with started tasks without a contract approval or a trust grant, and it does so without touching any check's limit. A configuration without the key hashes exactly as in 0.10.

### 1. Configuration

- `review.timeoutSeconds` is an optional positive number. `readReview` adds `"timeoutSeconds"` to the `readObject` key list and reads the value with `readPositiveNumber(raw.timeoutSeconds, "review.timeoutSeconds")` when it is not `undefined`.
  - `null`, `0`, `-1` and `"60"` fail with "`review.timeoutSeconds must be a positive number`".
  - The parsed `review` gets `timeoutSeconds` only when set, so `parseConfig({})` and every 0.10 configuration parse to the same object as before.
- `domain/types.ts`: `review` gains `timeoutSeconds?: number`.
- `DEFAULT_CONFIG` and `ari install` do not write the key.
- The key may be set with or without `review.agent` or `review.command`, because `ari review --agent <name>` uses it too.

### 2. The limit (`domain/review-limit.ts`, new)

```ts
export const DEFAULT_REVIEW_TIMEOUT_SECONDS = 1800;
export type ReviewLimit = { seconds: number; source: string };
export function reviewLimit(
  config: Pick<AriConfig, "review" | "checkTimeoutSeconds">,
  agent: { name: string; config: { timeoutSeconds?: number } } | null,
): ReviewLimit;
export function reviewLimitDetail(limit: ReviewLimit): string;
```

Precedence, first match wins:

1. `config.review.timeoutSeconds` gives source `review.timeoutSeconds`.
2. `agent.config.timeoutSeconds`, for a review agent (not for `review.command`), gives source `agents.<name>.timeoutSeconds`.
3. Otherwise: when `checkTimeoutSeconds` is greater than 1800, `{ seconds: checkTimeoutSeconds, source: "checkTimeoutSeconds" }`; otherwise `{ seconds: 1800, source: "the default" }`.

Examples:

| Configuration | Limit |
| --- | --- |
| `{}` | 1800, `the default` |
| `checkTimeoutSeconds: 2400` | 2400, `checkTimeoutSeconds` |
| `checkTimeoutSeconds: 1800` | 1800, `the default` |
| agent `timeoutSeconds: 600` | 600, `agents.critic.timeoutSeconds` |
| that agent and `review.timeoutSeconds: 3600` | 3600, `review.timeoutSeconds` |

`reviewLimitDetail` returns exactly:

`the review limit of ${seconds} seconds comes from ${source}; ask a person to raise review.timeoutSeconds in .ari/config.json, which changes neither the frozen gates of started tasks nor the trust record`

The text holds no command that only people run, and it names the one key that is safe to change. It is addressed to a person through the agent, because the gate's details reach agents (`ari check`, `ari done` and the run loop's failure report), and an agent may not edit `.ari/config.json`: `before-edit` denies it as "written only by ari", and the shell hook stops a shell write to it. An agent that read "raise review.timeoutSeconds" would spend turns on denied edits, which is the noise the sibling task removes.

### 3. Wiring

- `services/review/run.ts` `classifiedReview` computes `const limit = reviewLimit(config, agent)` and passes `limit.seconds` as `timeoutSeconds`. On a timeout `runProblems` holds the pinned problem `the review agent did not finish within ${limit.seconds} seconds`, followed by `reviewLimitDetail(limit)`.
  - The gate (`agentReviewGate`) and `ari review` both go through this function.
  - The review stays `unavailable`, `ari done` spends no attempt, and `ari review --json` lists both problems.
- `services/gates.ts`: `commandReview(command, context)` computes `const limit = reviewLimit(context.config, null)` and builds its spec with `timeoutSeconds: limit.seconds`.
  - When an evidence entry has `timedOut`, the gate's details are the failing checks followed by `reviewLimitDetail(limit)`; otherwise they are the failing checks alone, as in 0.10.
  - The summary stays "the review command failed", a `verdict` failure that spends an attempt, as in 0.10.
  - `reviewedGate`, `reviewerOf`, the tree rechecks and `commandGate` do not change.
- Unchanged:
  - contract checks and invariants, command gates, `run.setup` and `regression.setup` (`checkTimeoutSeconds`);
  - argus (`review.argus.timeoutSeconds ?? checkTimeoutSeconds`);
  - `ari run` turns (`agent.config.timeoutSeconds ?? run.turnTimeoutSeconds`);
  - `agent-process.ts`;
  - the stored-review reuse, which never reuses a result without a verdict.
- `ari doctor` and `ari next` do not change. The gate's details already name the limit at the moment it matters, and a doctor check would only restate the configuration.

### 4. Gates hash and trust

- `gatesHash` hashes the review without its limit: `const { timeoutSeconds: _, ...judged } = review;` (the pattern of `routing-setup.ts`), then `stableStringify({ regression, review: judged, stages, testGlobs, ...reviewer })`.
  - A configuration without the key gives the 0.10 bytes, so the three pinned hashes stay.
  - Adding, changing or removing the key changes no hash.
  - The reviewer's `agents.<name>.timeoutSeconds` is still inside `reviewer`, as in 0.10.
- `services/trust/subject.ts` does not change. It never reads the new key, so the trust digest ignores it, and it keeps pinning the agent key.

### 5. Docs

- `docs/reference.md`:
  - the agent `timeoutSeconds` row loses "A review defaults to `checkTimeoutSeconds`" and says that a review uses `review.timeoutSeconds` first;
  - the `ari review` section gets a paragraph with the key, the default, the precedence, the two problems on a timeout, and the fact that the key is outside the gates hash and the trust record;
  - the advice under "Run configuration" points to `review.timeoutSeconds` instead of warning only about the reviewer's agent key;
  - the `checkTimeoutSeconds` bullet of "Tuning ari to a repository" says that reviews have their own limit, `review.timeoutSeconds`, outside the gates hash.
- `docs/design.md`:
  - the gates hash paragraph ("`review` (with `review.argus`)") adds "without `review.timeoutSeconds`";
  - step 3 of "Review agents" names the review limit and its order;
  - the run configuration paragraph, which today warns that "`timeoutSeconds` on the agent that `review.agent` names would change the frozen gates of every started task and the trust digest", adds that a slow review raises `review.timeoutSeconds` instead, which is outside the gates hash and the trust digest;
  - the `review` configuration paragraph lists the key.
- The trust paragraphs of both docs ("What the record pins", "What is pinned") name `checkTimeoutSeconds`, `review.timeoutSeconds` and `run.turnTimeoutSeconds` among the settings outside the trust record, never a class of timeouts, because the record pins `review.argus.timeoutSeconds` and `run.notify.timeoutSeconds` with the rest of their objects.
- `README.md`:
  - the review agent paragraph, the run advice (line 248) and "Tuning ari to a repository" give the whole order: `review.timeoutSeconds`, else the review agent's own `agents.<name>.timeoutSeconds`, else the larger of 1800 and `checkTimeoutSeconds`;
  - the run advice says to raise `review.timeoutSeconds` for slow reviews, and keeps saying that the reviewer's agent key limits the review whenever `review.timeoutSeconds` is not set;
  - "Tuning ari to a repository" says after `checkTimeoutSeconds` that reviews have their own limit;
  - both say that an older ari rejects a configuration with `review.timeoutSeconds` (`review has unknown key`), so every copy of ari that reads the repository, CI included, must be upgraded first.

### 6. Tests

`tests/domain/review-limit.test.ts` (unit, no processes):

- the precedence examples in the table above;
- the exact `reviewLimitDetail` text;
- `parseConfig` accepts `review: { timeoutSeconds: 2.5 }`, rejects `0`, `-1`, `"60"` and `null` with the message above, and leaves the key out when it is absent;
- `gatesHash(BUILTIN_PACKS[0], parseConfig(x))` is unchanged when `review.timeoutSeconds: 3600` is added to each of the three pinned 0.10 configurations;
- the reviewer's agent `timeoutSeconds` still changes the hash;
- `trustSubject(root, parseConfig(...)).sha256` is equal with and without the key, in a `mkdtempSync` directory without `.ari`, removed in `afterEach`. `trustSubject` reads no trust record, so the case does not depend on the `~/.ari/trust` of the machine's real `HOME`, which `trustStatus` would read.

`tests/cli/review-limit.test.ts` (CLI, with `perTestRepo(() => seededRepo(...))`, `reviewedTask`, `reviewerBehaviour`, `editConfig` and `record`):

- `checkTimeoutSeconds: 1` and a reviewer that runs `sleep 2` and then prints a pass verdict: the review gate of `ari check --json` passes, and `ari review --agent critic --json` reports `ok: true, timedOut: false`.
- One `ari check --json` shows that checks and command gates keep `checkTimeoutSeconds` while the review takes the new limit:
  - set-up: a project pack `limited` with the gates `checks`, a `command` gate `sleep 2`, `review` and `scope`; the stand-in reviewer `critic` (`standInReviewer`, reading `reviewerBehaviour`'s script); a task started with the contract check `sleep 2`; then `checkTimeoutSeconds: 1` and `review.timeoutSeconds: 30`, and a reviewer that sleeps 2 seconds before its pass verdict;
  - the checks gate fails because the check timed out (its evidence has `timedOut: true`), the command gate fails the same way, and the review gate passes;
  - every gate runs whatever an earlier gate decided, so all three show in the same report.
- `run.setup`, `regression.setup`, argus and `ari run` turns keep their code unchanged. The locked `tests/cli/review-argus.test.ts` (argus's own limit) and `tests/cli/run-silent.test.ts` (an agent's limit over `run.turnTimeoutSeconds`) keep passing. Two cases pin the fallbacks that no locked suite runs, each with `checkTimeoutSeconds: 1` and `review.timeoutSeconds: 30`:
  - `review.argus` without its own `timeoutSeconds` and a fake argus that sleeps 3 seconds: `ari review --json` passes with the warning `argus did not finish within 1 seconds`;
  - `run.setup: [["sleep", "3"]]`: `ari run --all --json` skips the task with `run.setup[0] (sleep 3) did not finish within 1 seconds`.
- `review.timeoutSeconds: 1` and `sleep 5`:
  - `ari done --json` gives `{ attempts: 0, outcome: "unavailable" }`, and the record's `attempts` is unchanged;
  - the review gate's summary is `the review agent critic gave no verdict`;
  - its details contain `the review agent did not finish within 1 seconds` and the detail from `review.timeoutSeconds`.
- Agent `timeoutSeconds: 1` (set at start through `reviewedTask`'s `reviewer` option, because it is frozen) with `review.timeoutSeconds: 30` added afterwards and `sleep 2`: passes. The agent key alone with `sleep 5`: the detail names `agents.critic.timeoutSeconds`.
- The reviewer's script lives outside the configuration (`reviewerBehaviour`), and `checkTimeoutSeconds` and `review.timeoutSeconds` are outside the hash, so each case changes them after the start without touching the frozen gates.
- A task started with the `reviewed` pack after `review` was set to `{ "command": "sleep 2" }` and `checkTimeoutSeconds: 1` (not through `reviewedTask`, which sets an agent; switching the review kind would change the frozen gates):
  - the gate passes ("the review command passed");
  - after `review.timeoutSeconds: 1` is added (outside the hash, so the same task), it is "the review command failed", and the details contain the limit line from `review.timeoutSeconds`.
- A started task whose configuration the test trusted first, the way `trust()` in `tests/helpers/review.ts` does under `UNTRUSTED`. After `review.timeoutSeconds: 30` is added, `ari check --json` under `UNTRUSTED` reports no gates-hash change and no `ConfigNotTrusted`, and the review runs.
- The docs: `docs/reference.md`, `docs/design.md` and `README.md` contain `review.timeoutSeconds`; the reference contains `1800`; the reference no longer contains "A review defaults to `checkTimeoutSeconds`"; the run configuration paragraph of `docs/design.md` and the "Tuning ari to a repository" sections of `docs/reference.md` and `README.md` each name `review.timeoutSeconds` and say that it is outside the gates hash.

The locked suites keep their exact assertions, in particular:

- `tests/cli/review.test.ts` ("the review agent did not finish within 1 seconds" with an agent `timeoutSeconds: 1`);
- `tests/domain/packs.test.ts` (the 0.10 hashes);
- `tests/services/trust.test.ts`;
- `tests/cli/run-silent.test.ts` (an agent's own limit wins over `run.turnTimeoutSeconds`).

## Acceptance criteria

- AC-1: `review.timeoutSeconds` is an optional positive number, absent unless set. `reviewLimit` applies `review.timeoutSeconds`, then the review agent's `agents.<name>.timeoutSeconds`, then the larger of 1800 and `checkTimeoutSeconds` (`review.command` skips the agent step), with the key each came from. Checks, command gates, `run.setup`, argus and `run.turnTimeoutSeconds` keep their limits; a CLI case shows a contract check and a command gate timing out under `checkTimeoutSeconds` while the review in the same `ari check` passes.
- AC-2: With `checkTimeoutSeconds` 1, a reviewer that takes 2 seconds passes the gate and `ari review`, and so does `review.command "sleep 2"`. `review.timeoutSeconds` 30 beats an agent `timeoutSeconds` of 1.
- AC-3: A review agent past its limit gives no verdict: the summary says so, the details hold the pinned timeout problem and the limit line naming its key and asking a person to raise `review.timeoutSeconds`, `ari done` spends no attempt, and `ari review --json` lists both. A `review.command` past its limit fails as in 0.10, with the limit line.
- AC-4: `gatesHash` leaves `review.timeoutSeconds` out, so the 0.10 hashes are unchanged. Adding, changing or removing the key changes neither the gates hash nor the trust digest, and a started, trusted task accepts it. The reviewer's own agent key stays covered as in 0.10.
- AC-5: The reference (including its "Tuning ari to a repository" section), the design (including its run configuration paragraph) and the README document the key, its default, precedence, hash and trust treatment and the upgrade note. A test reads them back, and the command drift test passes.

## Scope

Changes:

- `packages/ariadne/src/domain/review-limit.ts` (new), `config.ts` (`readReview`), `types.ts` (the `review` type) and `packs.ts` (`gatesHash`);
- `src/services/review/run.ts` (`classifiedReview`) and `src/services/gates.ts` (`commandReview`: the spec's limit and the details);
- `tests/domain/review-limit.test.ts` and `tests/cli/review-limit.test.ts`, plus `tests/helpers/**` only if a helper needs a new option;
- `docs/reference.md`, `docs/design.md` and `README.md`.

Left alone:

- `agent-process.ts`, `run-turn.ts`, argus and the trust subject;
- `ari doctor`, `ari next` and the outcome classes;
- every locked suite.

## Risks and open questions

- **An older ari rejects the key** ("review has unknown key"). A repository that sets it breaks a pinned older `ari verify` in CI. The README note says to upgrade every copy first. The key is optional and never written by `ari install`, so nothing changes until a person adds it.
- **Longer default waits.** A hung reviewer now holds a stage for up to 30 minutes instead of 5 before it reports `unavailable`. That is the trade the evidence asks for. A person can lower `review.timeoutSeconds` without touching frozen gates.
- **A limit outside the hash.** A person can shorten the limit of a started task's review without approval. That changes only how long ari waits, never what passes, so it is safe in the same way that `run.turnTimeoutSeconds` is.
- **A turn still bounds the reviews inside it.** When a task agent runs `ari done` itself during an `ari run` turn, its reviewer runs inside that turn, and the turn's limit (the agent's `timeoutSeconds`, else `run.turnTimeoutSeconds`, default 3600) still stops it. The settle that ari runs after the turn starts the reviewer outside any turn, with the review limit. The default 1800 fits inside the default turn, so nothing changes there.
- **This repository's own workaround.** `.ari/config.json` here holds `checkTimeoutSeconds: 1800`. After the upgrade a person may lower it again, because reviews no longer need it. This task does not change `.ari/config.json`, which only people edit.
- **Open question: should a timed-out `review.command` become `unavailable`, as a timed-out agent is?** This design keeps 0.10's class (a verdict failure that spends an attempt), because the command is the repository's own script and its timeout is like a failed check. Changing the class would touch `domain/outcomes.ts` and its locked tests, so it is left as a follow-up for a person to decide.
