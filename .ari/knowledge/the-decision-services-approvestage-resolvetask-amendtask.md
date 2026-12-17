---
kind: "gotcha"
scope: []
sources: ["confirm-decisions-at-a-terminal-by-retyping-the"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
The decision services (approveStage, resolveTask, amendTask) read the task only when they are called, so a confirmation shown before them is invisible to their own requireSameStage; commands/approve-confirm.ts reads the record again after the prompt (status, stage index, question and the time of the last blocked event) and refuses with ApproveTaskChanged. Do not drop that re-read when the services change.
