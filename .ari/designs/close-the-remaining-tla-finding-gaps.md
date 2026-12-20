# Close the remaining TLA finding gaps

## Problem

Hydra serialises every read-then-write of a runner's `.pid` with `withRunnerLock`, and keeps one supervisor per home with an exclusive `supervisor/.pid`. Both break a lock whose holder has exited through `breakAbandoned` in `packages/hydra/src/providers/runner-lock.ts`, and that break still decides on what it read and then unlinks by path:

- `removeIfContent` reads the file and later unlinks whatever is at the path, so a lock or guard that replaced the one it read is removed.
- `breakAbandoned` removes `.hydra.lock.break` in a `finally` without checking that it still holds it.
- `breakAbandonedGuard` removes a guard it judged dead after another waiter may have replaced it with a live one, and removes any guard older than ten seconds even while its holder lives.

After two crashes (a holder killed holding `.hydra.lock`, a breaker killed holding `.hydra.lock.break`) two live contenders both enter `withRunnerLock`: the TLA model `hydra-runner-lock-after-2-crashes` reaches it in 27 steps, and a test that only delays fs calls gets two holders. Two `hydra start` commands can then launch two listeners for one runner, and two supervisors can run for one home.

The other gaps of the completeness audit (ariadne run recovery, task pointer and snapshot restore; the core stale lock and exit code; atlas group signal and private file; argus; sisyphus; hydra provision race) are finished fixes whose own tasks wait for a person to trust the `.ari` configuration or move their base. This task does not take them over.

## Context

- `packages/hydra/src/providers/runner-lock.ts` holds `createExclusive` (write a staging file, then `link` it into place), `withRunnerLock`, `breakAbandoned` and the holder token `<pid>\n<uuid>\n`. A holder is abandoned when its pid does not answer, or when the process with that pid started after the lock was written (a recycled pid).
- `packages/hydra/src/supervisor/lock.ts` takes `supervisor/.pid` with `createExclusive`, refuses with `SupervisorRunning` while `pidFileState` reports a live supervisor, and otherwise calls `breakAbandoned`.
- The unmerged `stale-lock-protocol` unit rewrites core's synchronous `withFileLock` with generation guards keyed by the lock's inode, modification time and content. Hydra's locks are asynchronous and judge liveness by pid, so they cannot call that function, but the protocol carries over.
- `packages/hydra/tests/runner-races.test.ts` plants `.hydra.lock.break` and `supervisor/.pid.break` files by name to test the break; those names change.
- Knowledge consulted: none of the committed entries covers hydra's runner lock.

## Options

1. **Keyed generation guards (the core protocol, asynchronous).** Judge the lock, take guard `<lock>.break-<key>-<n>` where the key hashes the lock's inode, modification time and content, step past a guard whose holder has exited to generation `n + 1`, read the lock again under the guard and remove it only if it is the same file and still abandoned, then remove the guards. Costs a stat and a read per judgement and leaves a dead breaker's guard of a lock that is gone until a later break cleans it.
2. **Rename, verify, link back.** Rename the lock to a private name, check that the renamed file is the one judged abandoned, delete it or link it back. Costs a window in which a live holder's lock is absent, and a failed link back takes the lock from a live holder.
3. **Keep one fixed guard and only check its content before removing it.** A read-then-unlink is still two steps, so two waiters that both judged a dead guard can still remove each other's live guard; it narrows the race without closing it.

## Decision

Option 1. A guard is tied to one lock file, so once that file is gone every guard of its key is harmless, and within one key the guards are exclusive: a waiter takes generation `n + 1` only after it has seen generation `n` held by a process that has exited, and nobody removes a guard of a lock that still exists except its own holder. The lock is removed only while the remover holds such a guard and has read the same file again, so the two-crash interleaving cannot remove a live holder's lock. Dropping the age expiry makes a live breaker's guard last as long as the breaker; a waiter gives up with `RunnerLocked` at its deadline instead. The supervisor's pid file uses the same `breakStaleLock` with its own rule (its pid does not answer or was recycled, or it is this process's own pid). Option 2 is rejected for the window in which no lock exists, and option 3 does not close the race.

## Acceptance criteria

- AC-1: A runner lock left by a dead holder together with a guard left by a dead breaker never lets two live contenders hold the runner lock at once, under the interleaving that let two in on the previous code.
- AC-2: A lock is removed only under the takeover guard of that exact file after reading it again; a dead guard is passed by taking the next one, never removed while another process may hold it, and never expires by age, so a waiter gives up with `RunnerLocked` while a live breaker keeps the guard.
- AC-3: The supervisor's pid file breaks with the same protocol: a dead supervisor's pid file and a dead breaker's guard do not keep the next supervisor out and leave nothing behind, and concurrent supervisors still leave exactly one running.
- AC-4: Start, stop, status and the supervisor otherwise behave as before.

## Scope

- `packages/hydra/src/providers/runner-lock.ts`: `breakStaleLock`, keyed generation guards, `abandonedHolder`; `breakAbandoned` and the age expiry go.
- `packages/hydra/src/supervisor/lock.ts`: break with `breakStaleLock` and the supervisor's rule.
- `packages/hydra/tests/runner-lock.test.ts`: the regression test of the two-crash interleaving, plus the runner lock tests moved from `runner-races.test.ts`.
- `packages/hydra/tests/helpers/breaker.ts` and `packages/hydra/tests/fixtures/stalled-breaker.ts`: a real breaker process that dies or stalls while it holds the guard, so tests no longer plant guard files by name.
- `packages/hydra/tests/runner-races.test.ts`: the supervisor's guard test uses that breaker.
- `packages/hydra/docs/reference.md` and `packages/hydra/AGENTS.md`: one sentence each on the break.
- Left alone: hydra's runner records lock (`runner-records.ts`, covered by the stale-lock-protocol unit), core, and every other package.

## Risks and open questions

- A guard of a lock that is already gone, left by a breaker that died, stays until a later break of that same file, which never comes; it is a small file beside `.hydra.lock`. Hydra does not sweep it, because telling a dead breaker's guard from a live one needs the same liveness check the break does.
- The recycled-pid rule trusts `ps` elapsed times; a holder whose clock jumps could be judged recycled. The lock is still read again under the guard, so the worst case is one extra break attempt, not two holders.
- When the stale-lock-protocol unit lands, hydra and core carry the same protocol in two forms (synchronous and asynchronous); folding them together is left for later.
