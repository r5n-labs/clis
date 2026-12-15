---
title: "Archive only exact duplicates and hold the knowledge budget"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/**
  - packages/ariadne/src/services/sleep.ts
  - packages/ariadne/src/services/sleep-*.ts
  - packages/ariadne/src/services/knowledge.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/memory-import/**
  - packages/ariadne/src/services/doctor/memory.ts
  - packages/ariadne/src/commands/memory/**
  - packages/ariadne/tests/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/README.md
  - .ari/designs/archive-only-exact-duplicates-and-hold-the-knowledge.md
lock:
  - packages/ariadne/tests/memory/sleep.test.ts
  - packages/ariadne/tests/memory/sleep-dry-run.test.ts
  - packages/ariadne/tests/memory/sleep-rehearsal.test.ts
  - packages/ariadne/tests/memory/sleep-undo.test.ts
  - packages/ariadne/tests/memory/sleep-due.test.ts
  - packages/ariadne/tests/memory/sleep-ledger.test.ts
  - packages/ariadne/tests/memory/knowledge.test.ts
  - packages/ariadne/tests/memory/note.test.ts
  - packages/ariadne/tests/domain/config.test.ts
  - packages/ariadne/tests/cli/memory.test.ts
  - packages/ariadne/tests/cli/local-knowledge.test.ts
  - packages/ariadne/tests/cli/import-apply.test.ts
  - packages/ariadne/tests/cli/import-undo.test.ts
  - packages/ariadne/tests/cli/install-summary.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/approve.test.ts
depends:
  - refuse-copies-of-local-knowledge-on-every-committed
criteria:
  - id: "AC-1"
    text: "The deterministic sleep pass archives an active, unprotected entry as a duplicate only when an older active entry has the same kind, the same normalised text (normaliseText: NFC, lower case, collapsed white space) and the same set of scope globs; it keeps the older one, still credits the uses of the archived one to it, and never archives a constraint or a decision; the review's reproduction (a negated rule, the same rule with another scope, the same fact with another port) leaves all six entries active and lists each pair as a merge candidate; a pair that differs only in case and white space with equal scopes is still archived exactly as today"
    checks: [sleep-dedup, sleep-unchanged]
  - id: "AC-2"
    text: "A merge candidate cluster carries a differences list, present only when not empty, naming negation when the clusters' texts disagree on a negation word (not, no, never, nor, none, cannot, without, avoid, or a word ending in n't), numbers when their sequences of numbers differ, and scope when their scope sets differ; ari memory --sleep prints the differences after the cluster's similarity in text mode; knowledge.duplicateSimilarity stays an accepted and validated key (mergeSimilarity must not exceed it) that no longer archives anything, and the docs say so"
    checks: [sleep-dedup, sleep-unchanged, config-unchanged]
  - id: "AC-3"
    text: "When the active constraints and decisions alone hold more than knowledge.maxBytes, the pass archives nothing for the budget and its report gains protectedBytes (present only then, in text as a line saying that constraints and decisions alone exceed the budget and that a person archives one or raises knowledge.maxBytes); otherwise it archives unprotected entries by lowest utility, then age, until the active bytes fit, as today; the report keeps its keys pruned, archived, activeBytes, maxBytes, candidates and ledger, and SleepFacts and sleepDue keep their shape"
    checks: [knowledge-budget, sleep-unchanged, memory-unchanged]
  - id: "AC-4"
    text: "At write time ari refuses only what the pass cannot repair: ari note --global with --kind constraint or decision exits 1 with _tag KnowledgeOverBudget, the message 'Constraints and decisions would hold N bytes of active text, over knowledge.maxBytes (M)' and a hint that tells the agent to keep the rule as a task note with ari note so a later sleep proposal can promote it, and to ask a person to archive a constraint or decision or to raise knowledge.maxBytes (never to archive entries itself), and writes nothing, when the active committed constraints and decisions plus the new text exceed the budget; the check runs under the knowledge ids lock, so two concurrent constraint notes cannot both fit into the last free bytes; a fact, pattern or gotcha note is accepted whatever the total (maxEntryBytes still applies), and the next pass archives the least-used, oldest unprotected entries to fit; ari memory --sleep --apply (and --dry-run) lists the problem 'the proposal would take the active constraints and decisions to N bytes, over knowledge.maxBytes (M)' when its protected bytes after the plan exceed both the budget and the protected bytes before it, and ari memory --import --apply (and --dry-run) lists 'the proposal would take the committed constraints and decisions to N bytes, over knowledge.maxBytes (M)' for its committed entries; a person's answer through ari approve --answer is never refused for the budget; in the review's reproduction (three constraint notes past a small budget) the note that crosses it is refused and no later pass archives a fact for the budget; a fact note that takes the total past the budget is accepted, and the next pass archives the oldest least-used fact instead of the new one"
    checks: [knowledge-budget, memory-unchanged, import-unchanged]
  - id: "AC-5"
    text: "docs/design.md (Sleep: Deduplicate, Budget and the candidates), docs/reference.md (ari note --global, ari memory --sleep and its JSON report, --apply and --import --apply problems, the KnowledgeOverBudget tag and knowledge.duplicateSimilarity) and README.md describe exact-duplicate archiving, the differences list, the write-time budget for constraints and decisions and its exemption for answers, that other kinds are trimmed by the next pass, protectedBytes, and that parallel ari run workers check the budget against their own worktree, so a merged branch can exceed it until the next pass trims it or reports protectedBytes; the command drift test passes"
    checks: [drift, knowledge-budget]
checks:
  sleep-dedup:
    run: bun test packages/ariadne/tests/memory/sleep-dedup.test.ts --timeout 30000
    expect: pass
    timeout: 300
  knowledge-budget:
    run: bun test packages/ariadne/tests/memory/knowledge-budget.test.ts --timeout 30000
    expect: pass
    timeout: 600
  sleep-unchanged:
    run: bun test packages/ariadne/tests/memory/sleep.test.ts packages/ariadne/tests/memory/sleep-dry-run.test.ts packages/ariadne/tests/memory/sleep-rehearsal.test.ts packages/ariadne/tests/memory/sleep-undo.test.ts packages/ariadne/tests/memory/sleep-due.test.ts packages/ariadne/tests/memory/sleep-ledger.test.ts --timeout 30000
    expect: pass
    timeout: 900
  config-unchanged:
    run: bun test packages/ariadne/tests/domain/config.test.ts packages/ariadne/tests/memory/knowledge.test.ts packages/ariadne/tests/memory/note.test.ts --timeout 30000
    expect: pass
    timeout: 300
  memory-unchanged:
    run: bun test packages/ariadne/tests/cli/memory.test.ts packages/ariadne/tests/cli/local-knowledge.test.ts packages/ariadne/tests/cli/install-summary.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/approve.test.ts --timeout 30000
    expect: pass
    timeout: 900
  import-unchanged:
    run: bun test packages/ariadne/tests/cli/import-apply.test.ts packages/ariadne/tests/cli/import-undo.test.ts --timeout 30000
    expect: pass
    timeout: 600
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
The sleep pass treats any two same-kind entries with a normalised Levenshtein similarity of 0.95 as duplicates and archives the newer one, so "Do not mock the database" archives "Do mock the database", a rule scoped to `packages/a/**` archives the same rule for `packages/b/**`, and a fact about port 5432 archives the one about 5433. Separately, nothing holds `knowledge.maxBytes` when entries are written, and when constraints and decisions alone exceed it the pass archives every fact and gotcha. This task makes the pass archive only exact duplicates (same kind, normalised text and scope) and leaves near-duplicates to a judged proposal, with the differences that make them risky named on the cluster. It refuses a write only when the pass could not repair it, that is a constraint or decision that takes the protected entries past the budget, and lets every other entry in so that the pass trims by utility, which is ledgered and undoable; and it stops the pass from wiping unprotected entries for a budget it cannot reach.

The design is `.ari/designs/archive-only-exact-duplicates-and-hold-the-knowledge.md`. A reviewer verifies it with `tests/memory/sleep-dedup.test.ts` (the review's sleep reproduction turned into the correct outcome, plus the differences list) and `tests/memory/knowledge-budget.test.ts` (the review's budget reproduction, the refusal of protected writes on each path, a fact accepted at the budget and trimmed by the next pass, the concurrent constraint notes and protectedBytes). The locked sleep, config, import and doctor suites prove that exact duplicates, report shapes, the due facts and the import counts did not move.
