---
title: "Recompute every gate that verify can and list the rest"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/verify/**
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/services/evidence-integrity.ts
  - packages/ariadne/src/services/finished-gates.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/artifact-gate.ts
  - packages/ariadne/src/services/regression.ts
  - packages/ariadne/src/services/base-worktree.ts
  - packages/ariadne/src/services/evidence.ts
  - packages/ariadne/src/services/repo.ts
  - packages/ariadne/src/services/trust/guard.ts
  - packages/ariadne/src/services/trust/status.ts
  - packages/ariadne/src/domain/outcomes.ts
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/tests/cli/verify-people.test.ts
  - packages/ariadne/tests/cli/verify-recompute.test.ts
  - packages/ariadne/tests/cli/verify-regression.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/recompute-every-gate-that-verify-can-and-list.md
lock:
  - packages/ariadne/tests/cli/verify.test.ts
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/verify-forgery.test.ts
  - packages/ariadne/tests/cli/verify-deleted.test.ts
  - packages/ariadne/tests/cli/verify-unfinished.test.ts
  - packages/ariadne/tests/cli/verify-unpushed.test.ts
  - packages/ariadne/tests/cli/verify-shapes.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
depends:
  - make-verify-trust-git-history-over-the-task
criteria:
  - id: "AC-1"
    text: "A hand-written done record of an sdlc task with an empty approvals list, whose evidence claims passed artifact, approval and review gates, fails ari verify --base <ref before the task>, ari verify --all and ari verify on uncommitted changes with exit 1 and the problems 'the evidence of stage \"design\" records a passed approval gate, but the record holds no approval of that stage' and 'the evidence of stage \"review\" records a review that a person approved, but the record holds no approval of that stage', plus a failing artifact gate whose details say that .ari/designs/<id>.md does not exist; the review problem stays when the forged review gate carries a check entry and the summary 'the review command passed', because a review gate is a person's whenever the reference configuration (the one, among the configurations at the task's base, authority, finishing and HEAD commits, whose gates hash equals the authoritative frozen gates hash) has neither review.agent nor review.command; a review gate whose evidence names another reviewer than the reference configuration fails with 'the evidence of stage \"<stage>\" records a review by <recorded>, but the configuration at <short commit> reviews with <configured>'; and an approval without an approved history event of the same stage, time and person fails with 'the approval of stage \"<stage>\" by <by> at <at> has no approved event in the history'"
    checks: [verify-people]
  - id: "AC-2"
    text: "For every artifact gate that a passed stage recorded, verify re-evaluates the gate on the file at the task's finishing commit (HEAD for an unfinished task in --base, the working tree in local mode) with the gate's minBytes, sections and traceable rules and the authoritative contract's criteria, and reports it as an artifact gate; a missing file that git ignores there is listed as attested with the reason '<path> is ignored by git at <short commit>' only when no .gitignore on its path changed in the range (fork..HEAD, or the uncommitted changes in local mode), and otherwise fails the artifact gate with '<path> is ignored only through <gitignore path>, which changed in this range'"
    checks: [verify-recompute]
  - id: "AC-3"
    text: "A record that passed a criteria gate while the authoritative contract fails criteriaProblems gets the problem 'the record passed the criteria gate, but the contract fails it: <problem>'; the gate list of a basic task under --all stays checks, invariants, scope, locked"
    checks: [verify-recompute, verify-unchanged]
  - id: "AC-4"
    text: "A regression gate that a passed stage recorded is re-evaluated with evaluateRegression against the authority's base and the test files of the task's window: a regression check that passes on the base with those test files, or fails on HEAD, fails the regression gate; regression.setup runs only when the configuration is trusted (ARI_TRUST_CONFIG=1 or a trust record) and never prompts, and otherwise the gate is listed as attested with the reason 'the configuration is not trusted here; set ARI_TRUST_CONFIG=1 in CI to recompute it'; when the base commit is not in the clone the gate is listed as attested with the reason 'the base commit <short> is not in this clone'"
    checks: [verify-regression]
  - id: "AC-5"
    text: "Each command gate that a passed stage recorded is re-run through runConfigSpecs from the pack that verify uses as the reference when the configuration is trusted, without a prompt, and reported as a command gate; a command gate whose command starts with 'ari review' or 'ariadne review' is listed as attested with the reason of a review verdict instead; when the configuration is not trusted the gate is listed as attested with the reason above, verify never prompts for trust, and a task whose gates only run contract checks still verifies without trust"
    checks: [verify-recompute, verify-callers]
  - id: "AC-6"
    text: "Every task entry of the verify report carries attested: a list of { gate, stage, reason } naming what verify took from the record or from a weaker reference: the verdict of a review agent or review command, each approval by a person ('approved by <by> at <at>; the approval is not signed'), tests-unchanged, checks that an earlier stage expected to fail, ignored artifacts, untrusted command or regression gates, regression gates and locks whose base commit is not in the clone, and the scope of a commit that finishes several tasks; the text output prints one 'attested: <gate> (<stage>): <reason>' line per entry under the task"
    checks: [verify-recompute, verify-people, verify-unchanged]
  - id: "AC-7"
    text: "The expectations of the existing and the history verify suites, the run queue integration and the other callers of ari verify still hold, and a task that was done at the fork and changed only in notes, journalStats and knowledgeUsed still gets no gates and no attested entries"
    checks: [verify-unchanged, verify-history, queue-unchanged, verify-callers]
  - id: "AC-8"
    text: "docs/reference.md and docs/design.md list which gates verify recomputes, in which modes, and which it attests with the reasons above, and say that a trusted CI re-runs command gates, which may start processes that need credentials; SECURITY.md names what stays on trust; packages/ariadne/AGENTS.md says that verify re-runs command gates through runConfigSpecs; the command drift test passes"
    checks: [verify-recompute, drift]
checks:
  verify-people:
    run: bun test packages/ariadne/tests/cli/verify-people.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-recompute:
    run: bun test packages/ariadne/tests/cli/verify-recompute.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-regression:
    run: bun test packages/ariadne/tests/cli/verify-regression.test.ts --timeout 30000
    expect: pass
    timeout: 300
  verify-unchanged:
    run: bun test packages/ariadne/tests/cli/verify.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-history:
    run: bun test packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/verify-unfinished.test.ts packages/ariadne/tests/cli/verify-unpushed.test.ts packages/ariadne/tests/cli/verify-shapes.test.ts --timeout 30000
    expect: pass
    timeout: 900
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 600
  verify-callers:
    run: bun test packages/ariadne/tests/cli/design.test.ts packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/workflow.test.ts packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/review.test.ts packages/ariadne/tests/cli/regression.test.ts packages/ariadne/tests/services/workflow.test.ts --timeout 30000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
After the history task, verify re-runs checks and invariants and recomputes scope and locked, but it takes every other gate from the record: an artifact gate, a regression gate, a command gate and every gate that a person decides. A hand-written done record that claims a design approval that never happened therefore still passes, even when the forged review gate dresses up as a review command's verdict. This task recomputes the gates that CI can recompute honestly (artifact, criteria, regression and command gates), decides from the reference configuration rather than from the evidence whether a review was a person's, checks that every gate a person passed is backed by an approval and an approved event in the record, and lists per task what verify still takes on trust.

Verify with a hand-written done sdlc record with no approvals and no design file: every mode fails, naming the missing approvals and the missing design; then give its review gate a fake check entry named review, and it still fails.
