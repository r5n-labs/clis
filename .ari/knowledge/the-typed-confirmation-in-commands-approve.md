---
kind: "gotcha"
scope: ["packages/ariadne/src/commands/approve*.ts"]
sources: ["confirm-decisions-at-a-terminal-by-retyping-the"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
The typed confirmation in commands/approve-confirm.ts also hashes what the decision will hold before and after the prompt (the contract text in every mode; the tree and stage artifacts for a stage approval; the gates, locked files, scoped tests and the --onto merge base for an accepted contract) and refuses with ApproveTaskChanged when any of them moved. Its read before the prompt must use only what the recording service itself reads (readTask, resolvePack, currentStage, reviewedState, fileHashes, scopedTestHashes); showTask is unsuitable because it also reads the active pointer, which throws on a damaged file that the services tolerate.
