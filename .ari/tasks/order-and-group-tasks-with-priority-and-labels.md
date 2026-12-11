---
title: "Order and group tasks with priority and labels"
pack: "autonomous"
scope:
  - packages/ariadne/src/domain/contract.ts
  - packages/ariadne/src/domain/types.ts
  - packages/ariadne/src/domain/next.ts
  - packages/ariadne/src/domain/priority.ts
  - packages/ariadne/src/commands/task.ts
  - packages/ariadne/src/services/workflow.ts
  - packages/ariadne/src/services/documents.ts
  - packages/ariadne/src/services/hooks/brief.ts
  - packages/ariadne/tests/domain/priority*.test.ts
  - packages/ariadne/tests/domain/next-priority*.test.ts
  - packages/ariadne/tests/cli/task-priority*.test.ts
  - packages/ariadne/tests/cli/run-priority*.test.ts
  - packages/ariadne/tests/hooks/brief-priority*.test.ts
  - packages/ariadne/tests/helpers/priority*.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/task.test.ts
  - packages/ariadne/tests/domain/next.test.ts
  - packages/ariadne/tests/domain/contract.test.ts
  - packages/ariadne/tests/cli/mcp-parity.test.ts
  - packages/ariadne/tests/cli/design.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A contract may declare priority (critical, high, normal or low) and labels (a list of strings); both are optional fields of Contract that stay absent when the front matter omits them, read through a helper that defaults priority to normal and labels to none; the parser checks only the enum and the list shape, and contractProblems reports duplicates, empty labels, whitespace or commas in a label, more than 20 labels and labels over 100 characters; a contract without either key parses to the same value, hashes the same and orders the same as before"
    checks: [priority-domain, next-unchanged, contract-unchanged]
  - id: "AC-2"
    text: "Among fresh ready tasks that can start, ari next and the ari run --all pick order sort by effective priority, then dependency depth, then id, where a task's effective priority is the highest of its own and that of every ready or draft task that depends on it, directly or through other ready or draft tasks, computed by a reverse-reachability walk that is safe with cycles and ignores unknown or unreadable tasks; leases keep their place before fresh tasks in the queue, and the adopt step of ari next keeps id order while the draft step sorts by effective priority, then id"
    checks: [priority-domain, priority-run, next-unchanged, queue-unchanged]
  - id: "AC-3"
    text: "ari task --new accepts --priority <level> and --label <list>, writes them into the contract with yamlString only when given, and its JSON document is unchanged otherwise; without --new, --label <list> lists only tasks that carry at least one listed label (exact, case-sensitive) and combines with --status, keeping invalid rows as --status does; --priority without --new and --label with an id or another mode are usage errors with exit 2; list rows and the single-task view, in text and JSON, show priority and labels"
    checks: [priority-cli, task-unchanged, documents-unchanged]
  - id: "AC-4"
    text: "After the active tasks, the session brief orders the ready tasks it lists with startableTasks, so dependency depth and priority now apply to it"
    checks: [priority-brief]
  - id: "AC-5"
    text: "docs/reference.md and docs/design.md describe both keys, that they belong in the contract before start and are frozen with it, the order and the --label option, and that a repository whose contracts use them needs this ari everywhere it is read (CI, the git hooks' global ari) with no way back for done tasks; the command drift test passes"
    checks: [drift, priority-cli]
checks:
  priority-domain:
    run: bun test packages/ariadne/tests/domain/priority.test.ts packages/ariadne/tests/domain/next-priority.test.ts --timeout 30000
    expect: pass
    timeout: 300
  next-unchanged:
    run: bun test packages/ariadne/tests/domain/next.test.ts --timeout 30000
    expect: pass
    timeout: 300
  contract-unchanged:
    run: bun test packages/ariadne/tests/domain/contract.test.ts --timeout 30000
    expect: pass
    timeout: 300
  task-unchanged:
    run: bun test packages/ariadne/tests/cli/task.test.ts --timeout 30000
    expect: pass
    timeout: 300
  documents-unchanged:
    run: bun test packages/ariadne/tests/cli/mcp-parity.test.ts packages/ariadne/tests/cli/design.test.ts --timeout 30000
    expect: pass
    timeout: 300
  priority-run:
    run: bun test packages/ariadne/tests/cli/run-priority.test.ts --timeout 30000
    expect: pass
    timeout: 300
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts --timeout 30000
    expect: pass
    timeout: 600
  priority-cli:
    run: bun test packages/ariadne/tests/cli/task-priority.test.ts --timeout 30000
    expect: pass
    timeout: 300
  priority-brief:
    run: bun test packages/ariadne/tests/hooks/brief-priority.test.ts --timeout 30000
    expect: pass
    timeout: 300
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
Ready tasks start in order of dependency depth, then id, so the order of the work depends on how tasks happen to be named, and nothing groups the tasks that serve one ticket or epic. `priority` decides which ready task goes first, a low-priority prerequisite inherits the priority of the work that waits on it, and `labels` (for example `ticket:linear:ABC-123`) group tasks for listing.

Verify with three ready tasks: a `high` task runs before a `normal` one whatever their ids, and a `low` task that a `critical` ready task depends on runs first; `ari task --label ticket:x` lists only the labelled tasks.
