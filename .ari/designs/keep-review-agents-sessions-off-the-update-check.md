# Keep review agents' sessions off the update check and document the dist-tags request

## Problem

The task `cached-update-check-ari-update-and-ari-update` added a cached daily update check. A session start in any repository with `.ari/` reads its cache and, when the cache is stale, starts a detached `ari update --json` that asks the npm registry for the dist-tags of `@r5n/ariadne`. Two gaps remain.

1. **Review agents.** A review agent works in a temporary copy that holds `.ari/`. Once the user-scope hooks of the parallel lane are installed, a reviewer's session start reaches the update code, which has two effects:
   - it refreshes the person's update cache over the network, from a process that should only read the change;
   - it puts the line "ask the person to run 'ari update --apply'" into the reviewer's context, which is noise for a reviewer.

   Task agents inside `ari run` are already quiet through `ARI_RUN`, but a run never gives that variable to review agents. A reviewer that starts the ari on its `PATH` gets no protection either. With the base set, the reviewer drops `ARI_UPDATE_CHECK`. With `inheritEnv`, it gets whatever the person's shell holds.
2. **`SECURITY.md`.** The "What leaves the machine" section opens with "Ariadne opens no network connection of its own". Since the update check, that sentence is false, and the request it now makes is not described anywhere in that file.

## Context

- `services/review/run.ts` builds the reviewer's environment in `reviewEnvironment(agent)`, as `withAbsolutePath(agentEnvironment(agent.config))`. It is the only place that builds a review agent's environment. `agentEnvironment` returns the base set plus `env`, or the whole environment minus `ARI_RUN` and git's location variables when `inheritEnv` is true.
- `services/update/enabled.ts` exports `CHECK_VARIABLE` (`ARI_UPDATE_CHECK`). The value `0` turns off both the request (`networkOff`) and every notice (`checkOff`). The previous task locked this module and `agent-process.ts`, and this task leaves both unchanged.
- `ari update --json` with `ARI_UPDATE_CHECK=0` sends no request and reports the reason "ARI_UPDATE_CHECK=0 turns the update check off". That gives a test at the public boundary: a reviewer script can run it.
- `tests/cli/review.test.ts` already has a test that dumps the reviewer's environment for both the base set and `inheritEnv`. The documentation tests `run-notify-docs`, `import-surface`, `workers-surface`, `run-ledger-docs` and `run-docs` pin phrases of `SECURITY.md`.

Knowledge entries consulted:
- the-agent-shell-hook-refuses-every: no shell command or note may hold the words of a people-only ari command.
- the-claude-review-agent-sometimes-prints: a missing verdict needs only a second `ari done`.

## Options

1. **Set `ARI_UPDATE_CHECK=0` in `reviewEnvironment`**, after `agentEnvironment` and before `withAbsolutePath`.
   - It covers both the base set and `inheritEnv`, in one line in the one place that builds a reviewer's environment.
   - Cost: a reviewer can no longer check for updates. A reviewer has no reason to.
2. **Add `ARI_UPDATE_CHECK`, `NO_UPDATE_NOTIFIER` and `CI` to the base set of `minimalEnvironment`**, as the previous task's follow-up note proposed.
   - It passes a person's opt-out through, but it does not quiet a reviewer whose person never opted out, which is the usual case.
   - Passing `CI` to every task agent, review agent, argus and notify command would change how agent CLIs behave, and `agent-process.ts` is locked here.
3. **Give review agents `ARI_RUN`.** That would trigger the unattended rules and every `InsideRun` refusal for a reviewer, which changes far more than the update check.

## Decision

Option 1.
- It quiets every reviewer, whatever its environment holds, and changes nothing else that an agent sees.
- The person's own sessions keep the check, and task agents keep the base set unchanged; inside a run they are already quiet through `ARI_RUN`.
- This deviates from the follow-up note recorded in the previous task, for the reasons given in Option 2.

`SECURITY.md`:
- Replace the false sentence with one that names the update check as the one request Ariadne makes itself.
- Add a bullet that covers:
  - the request, `GET <registry>/-/package/@r5n%2fariadne/dist-tags` with `User-Agent: ari-update-check`;
  - what it never sends: no credentials, since the registry URL loses user name, password, query and fragment, no `.npmrc` data and no repository data;
  - when it runs, kept exact:
    - automatically: from a session start in a repository with `.ari/`, at most once a day after an answer and at most every 6 h after a failure;
    - explicitly: whenever someone runs `ari update`.
  - who never makes it automatically: a session start inside an unattended run starts no refresh, because `ARI_RUN` turns the automatic check off. The text must not claim more: a task agent that runs `ari update` itself still sends the request, because the foreground check obeys only `ARI_UPDATE_CHECK=0`.
  - review agents: they never make the request at all, automatic or explicit, because ari starts them with `ARI_UPDATE_CHECK=0`;
  - the switches, with their real reach:
    - `ARI_UPDATE_CHECK=0` stops every request, `ari update` included;
    - `NO_UPDATE_NOTIFIER`, `CI` and `ari update --notify off` stop the automatic check and the notices only, so an explicit `ari update` still asks the registry;
  - the registry variables `ARI_UPDATE_REGISTRY` and `npm_config_registry`;
  - that `ari update --apply` hands over to the package manager, which talks to its own registry under its own configuration.

How this meets the frozen wording of AC-3 ("that review agents and unattended runs never make it"):
- "it" is read as the automatic update check, which is exactly true for both: unattended runs through `ARI_RUN`, review agents through `ARI_UPDATE_CHECK=0`.
- For review agents the text also states the stronger fact: they make no request even explicitly.
- The weaker case is stated too: an explicit `ari update` inside a run still asks the registry. Stopping that would change `commands/update.ts` or the switches module. Neither is in this task's scope, so it is left as a possible later change, and the text does not hide it.

`docs/reference.md` gets the reviewer rule in the update check section. `docs/design.md` gets it in the update check section and in the security paragraph on agent environments.

## Acceptance criteria

- AC-1: A review agent gets `ARI_UPDATE_CHECK=0` both with the base set and with `inheritEnv` true, also when ari runs with `ARI_UPDATE_CHECK=1`. The environment-dump test of `review.test.ts` asserts it and fails on the previous behaviour, because the base set dropped the variable and `inheritEnv` passed `1` through.
- AC-2: A reviewer script runs `ari update --json` in its copy while ari runs with the check enabled against a fake registry on 127.0.0.1.
  - The reviewer is configured with `env: ["ARI_UPDATE_REGISTRY"]`, so the fake's URL reaches it through the base set. On the previous behaviour, that reviewer would therefore send its request to the fake, not to the real registry, and the test stays offline either way.
  - The script stores the reason, which names `ARI_UPDATE_CHECK=0`, the fake records no request, and the review passes.
- AC-3: `SECURITY.md` drops "opens no network connection of its own" and describes the dist-tags request, what it sends and does not send, when it runs, the reviewers and runs that never make it, and the switches.
- AC-4: `docs/reference.md` and `docs/design.md` state the reviewer rule. The documentation tests that pin `SECURITY.md` and the command-drift test pass.

## Scope

In scope:
- `packages/ariadne/src/services/review/run.ts`: `reviewEnvironment` and an import of `CHECK_VARIABLE`.
- `packages/ariadne/tests/cli/review.test.ts`: the extended environment test and the `ari update` reviewer test. It imports the existing `fake-registry` and `update` helpers without changing them.
- `SECURITY.md`, `packages/ariadne/docs/reference.md` and `packages/ariadne/docs/design.md`.

Left alone: `agent-process.ts`, the base set and `services/update/*`.

## Risks and open questions

- **A reviewer that needs `ARI_UPDATE_CHECK` set otherwise.** None is known. The variable only affects ari's update check.
- **An explicit `ari update` inside an unattended run.** It still asks the registry (see the Decision). `SECURITY.md` says so instead of hiding it.
- **The PATH `ari` shim.** The `ari update` reviewer test relies on the test's `ari` shim on the reviewer's `PATH`, which `withAbsolutePath` keeps because the entry is absolute. If the shim cannot start under the reviewer's environment, the test writes the error into the file, and the assertion on the reason shows it.
- **Documentation tests.** They pin phrases of `SECURITY.md`. The edit only replaces one sentence and adds one bullet, so their phrases stay.
