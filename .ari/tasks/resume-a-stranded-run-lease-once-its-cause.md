---
title: "Resume a stranded run lease once its cause is fixed"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/run-workers.ts
  - packages/ariadne/src/services/run-handshake.ts
  - packages/ariadne/src/services/run-loop.ts
  - packages/ariadne/src/services/run-watch/classify.ts
  - packages/ariadne/src/services/run-watch/signature.ts
  - packages/ariadne/tests/cli/run-resume*.test.ts
  - packages/ariadne/tests/cli/workers-resume.test.ts
  - packages/ariadne/tests/services/run-watch-work.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/resume-a-stranded-run-lease-once-its-cause.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/run-worktrees.test.ts
  - packages/ariadne/tests/cli/run-waiting.test.ts
  - packages/ariadne/tests/cli/run-people.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/run-unattended.test.ts
  - packages/ariadne/tests/cli/run-notify.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
  - packages/ariadne/tests/cli/workers-takeover.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/workers-waiting.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
  - packages/ariadne/tests/services/run-watch.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A lease left skipped after its agent loop started (an Exit from the loop, a worker that returned an error, or a recovery error) is taken up again by a later ari run --all, at most once per run, once its worktree's configuration, contract and record read, its frozen inputs are unchanged and its configuration is trusted, while a waiting or blocked lease that a person approves or answers during a run is still resumed in that run as before; it resumes in its worktree and is integrated when its agent finishes; a skipped lease's reason names the cause and the worktree where a person fixes it; when its agent loop ends skipped in 2 runs in a row (counted in the optional lease key skippedRuns, read as 0 when absent) the run blocks the task with a question that names the cause and reports it blocked with the answer action; every lease file is written by one serialiser, so a lease that was never skipped has no skippedRuns key and ari 0.10 still reads it; the skipped-trap scenario (a turn writes an invalid .ari/config.json, a person restores it in the worktree) ends integrated on the next run"
    checks: [resume-skipped, resume-workers]
  - id: "AC-2"
    text: "When run.setup fails or leaves changes in a worktree ari has just created, ari deletes the untracked files and symbolic links and restores the unstaged tracked changes that appeared during setup, and nothing that was there before; it never deletes a directory entry such as a nested repository, and any failure of this clean-up leaves the worktree in place instead of failing the run; it then removes the worktree without --force, so the task is reported skipped with no lease and starts afresh from the branch on the next run; the setup-dirty scenario (setup writes junk.txt, a person fixes and commits run.setup) is integrated by the next run, and a setup that runs git init -q nested leaves the run finished, the other task integrated and the worktree kept; at the start of a run, a skipped lease whose record is still ready and whose HEAD is still its fork is removed without --force when its worktree is clean (recovered kind restarted, task branch deleted while it holds nothing beyond the branch) and the task starts afresh in the same run; a skipped lease or a creating lease that git will not remove stays skipped with its cause as reason and is listed in kept on every run, with the paths that hold changes and the command a person runs to remove it"
    checks: [resume-skipped]
  - id: "AC-3"
    text: "Recovery of a creating lease whose worktree record is already active, blocked or done (a crash between starting the task and marking the lease running) moves the lease to running and goes on with the lease as written, so the task resumes and is integrated in the same run instead of ari trying to remove the worktree; a creating lease whose record is ready or unreadable is removed as before"
    checks: [resume-skipped]
  - id: "AC-4"
    text: "Recovery of a lease whose record is active and not waiting, whatever the lease's state, moves it to waiting with the action ari approve <id> --contract --reason \"<text>\" when the task's frozen inputs changed, or ari approve --config when its configuration is not trusted, instead of keeping a stale state and action; recovery builds every action with the same builder as the queue; the blocked-contract scenario (a person answers a block and widens the contract) reports waiting with the contract action on the next run, and after the person accepts the contract the task resumes and is integrated"
    checks: [resume-waits]
  - id: "AC-5"
    text: "A worker that dies after recovery settled its task is reported with the lease's outcome, reason and action (blocked with the answer action, waiting with its action, integration, or integrated when recovery cleaned it up), and only a task whose lease is still running or creating is reported skipped with the crash reason and the worker log; an ari run that takes over a leased worktree whose run is gone runs like a worker, without the sleep pass after done and without pruning run files, so the sleep ledger of that worktree stays empty"
    checks: [resume-workers]
  - id: "AC-6"
    text: "The watch counts a skipped task as no work, like an unavailable one, so a pass whose only results are skipped tasks does not start another pass by itself"
    checks: [watch-work]
  - id: "AC-7"
    text: "When the re-verification of a rebased task fails, the integration lease's reason ends with the command that retries it once a person finds the checks passing (git commit --amend --no-edit in the task worktree); the next ari run --all then verifies the task again whatever its tree, and integrates it only when the checks pass; a task whose check failed once in the re-verification is integrated after a person runs that command, and one whose check still fails stays in integration at step verify"
    checks: [resume-verify]
  - id: "AC-8"
    text: "docs/reference.md, docs/design.md and README.md describe how a skipped lease resumes, the skippedRuns rule and its question, the run.setup clean-up, the restarted recovered kind, the creating-lease recovery, the worker-crash outcome, the takeover without the sleep pass and the retry after a failed re-verification, the reference's 'What a person does' table has a row for each skipped case (a kept worktree, an unreadable worktree file, the block after skippedRuns), and no page still says that a skipped task waits for a person in every case; the new documentation test asserts these texts, the locked queue, worker and documentation suites pass unchanged and the command drift test passes"
    checks: [queue-unchanged, workers-unchanged, docs]
checks:
  resume-skipped:
    run: bun test packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts --timeout 30000
    expect: pass
    timeout: 600
  resume-waits:
    run: bun test packages/ariadne/tests/cli/run-resume-waits.test.ts --timeout 30000
    expect: pass
    timeout: 600
  resume-workers:
    run: bun test packages/ariadne/tests/cli/workers-resume.test.ts --timeout 30000
    expect: pass
    timeout: 600
  watch-work:
    run: bun test packages/ariadne/tests/services/run-watch-work.test.ts packages/ariadne/tests/services/run-watch.test.ts --timeout 30000
    expect: pass
    timeout: 300
  resume-verify:
    run: bun test packages/ariadne/tests/cli/run-resume-verify.test.ts --timeout 30000
    expect: pass
    timeout: 600
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/run-worktrees.test.ts packages/ariadne/tests/cli/run-waiting.test.ts packages/ariadne/tests/cli/run-people.test.ts packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/cli/run-notify.test.ts --timeout 30000
    expect: pass
    timeout: 900
  workers-unchanged:
    run: bun test packages/ariadne/tests/cli/workers-crash.test.ts packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-integration.test.ts packages/ariadne/tests/cli/workers-waiting.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
A run lease that ends `skipped` is a dead end today. No candidate branch picks a `skipped` lease, fresh-task selection excludes every leased task, recovery keeps the stale state, and from the next run nothing points at the kept worktree. Recovery also keeps a `blocked` lease and its stale answer action when the person's answer left a changed contract, a worker that dies right after its agent blocked is reported `skipped` with no action, and a crash between starting a task and marking its lease `running` leaves a `creating` lease that can never be removed. A failed re-verification after a rebase has no working person action when the check passes on reproduction, because nothing moves the branch. This task makes every such lease move on by itself once its cause is fixed, cleans up only the files that a failed `run.setup` wrote in a worktree that ari has just created, names a retry command for a failed re-verification, and makes a takeover in a leased worktree skip the sleep pass like a worker does.

Verify with the converted reproductions: a turn that breaks `.ari/config.json` is resumed and integrated after a person restores the file; a `run.setup` that writes `junk.txt` leaves no worktree behind and the task is integrated once the setup is fixed, while one that runs `git init -q nested` keeps the worktree and the run finishes; an answered block with a widened contract asks for `ari approve q --contract --reason "<text>"` and resumes after it; a worker killed after its agent blocked reports `blocked` with the answer action; a takeover leaves no sleep-ledger entry; a check that failed once in the re-verification is integrated after `git commit --amend --no-edit`. The locked queue and worker suites pass unchanged.
