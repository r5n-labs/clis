---
kind: "pattern"
scope: []
sources: ["show-failing-command-output-and-progress-in-ari"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
ari verify --base and --all report progress through one CommandProgress hook (services/evidence.ts) that runSpecs and runConfigSpecs take as an optional last argument; announcedProgress returns the silent QUIET_PROGRESS when no notify is given, so ari check, ari done, ari run and the integration verify print nothing. gateProgress in verify/reproduce.ts labels a gate's lines: sharedRun passes it only to a command it starts (a cached or skipped run prints nothing), and recompute.ts regressionOutcome passes it to evaluateRegression for the setup, @base and HEAD runs. Replay passes announcedProgress itself. The command writes each line to stderr after oneLine and inert. Failing runs reach the report as failing, built by failingRuns: the tail is redacted with withPrivateRedaction(withoutLocalIds), which reads nothing, then each line again as a log viewer shows it without ANSI colour codes (a code's final letter hides a token or home path from the boundary checks), and a first line that the runner's 8 KiB cap cut becomes a marker line, because redaction cannot recognise a token cut before its prefix.
