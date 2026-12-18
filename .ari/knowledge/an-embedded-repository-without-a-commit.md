---
kind: "gotcha"
scope: []
sources: ["resume-a-stranded-run-lease-once-its-cause"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
An embedded repository without a commit (a turn that ran 'git init nested') makes ari's tree hash fail before the next turn starts, so a run that resumes such a task ends skipped or blocked without starting an agent turn; count turns accordingly in tests.
