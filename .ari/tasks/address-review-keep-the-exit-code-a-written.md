---
title: "Address review: Keep the exit code a written error document states"
pack: "basic"
priority: "high"
scope: ["packages/core/README.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The README says that a command's failure, Cancel and an Exit with code 0 included, ends the CLI with its exit code once the readers of stdout and stderr have taken the output, however many timers are still pending, and no longer says that it ends at once"
    checks: [readme-drain]
  - id: "AC-2"
    text: "Behaviour is unchanged: no source or test file changes, and the core tests, including the exit-after-failure cases, still pass"
    checks: [unchanged]
checks:
  readme-drain:
    run: grep -qF "the CLI ends with it once the readers of stdout and stderr have taken its output, however many timers are still pending" packages/core/README.md
    expect: pass
    timeout: 60
  unchanged:
    run: bun test packages/core/tests --timeout 30000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/core
  - bun run lint:size
budget:
  attempts: 3
---
The review of the commit that makes a rendered failure's exit code final found one wording defect in the README sentence it added. The sentence says the CLI "ends with it at once, however many timers are still pending". That overstates what happens: `main` calls `lifecycle.exit(code)` without a limit, which waits until the readers of stdout and stderr have taken all output or gone away, however long that takes, and only then calls `process.exit(code)`. The `cli.main` bullet of the same README already says so.

Change the sentence in `packages/core/README.md` ("Errors and exit codes") to say that the CLI ends with the failure's code once the readers of stdout and stderr have taken its output, however many timers are still pending. Nothing else changes.

The review also found an untracked `.ari/tasks/keep-the-exit-code-a-written-error-document.json` left over from an abandoned task. It is not part of this change and is never staged.

Verify with the `readme-drain` check, which fails on the previous wording, and with `bun test packages/core/tests --timeout 30000`.
