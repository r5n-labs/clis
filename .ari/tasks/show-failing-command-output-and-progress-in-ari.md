---
title: "Show failing command output and progress in ari verify"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/evidence.ts
  - packages/ariadne/src/services/regression.ts
  - packages/ariadne/src/services/replay.ts
  - packages/ariadne/src/services/verify.ts
  - packages/ariadne/src/services/verify/context.ts
  - packages/ariadne/src/services/verify/reproduce.ts
  - packages/ariadne/src/services/verify/recompute.ts
  - packages/ariadne/src/commands/memory/verify.ts
  - packages/ariadne/tests/cli/verify-output.test.ts
  - packages/ariadne/tests/helpers/verify-output.ts
  - packages/ariadne/tests/cli/verify-regression.test.ts
  - packages/ariadne/tests/cli/verify-push.test.ts
  - packages/ariadne/tests/helpers/verify-push.ts
  - packages/ariadne/tests/memory/replay.test.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .github/AGENTS.md
  - SECURITY.md
  - tools/scripts/repository-guide.test.ts
  - .ari/designs/show-failing-command-output-and-progress-in-ari.md
lock:
  - packages/ariadne/src/services/runner.ts
  - packages/ariadne/src/services/gates.ts
  - packages/ariadne/src/services/privacy-guard.ts
  - packages/ariadne/src/domain/privacy.ts
  - packages/ariadne/src/services/run-queue/integrate.ts
  - .github/workflows/ci.yml
  - packages/ariadne/tests/memory/verify.test.ts
  - packages/ariadne/tests/cli/verify-push-docs.test.ts
  - packages/ariadne/tests/cli/privacy-secrets.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Under `ari verify --base <ref>` and `--all`, each gate entry of a checks, invariants or command gate in the report carries `failing`, an array with one `{ name, command, expect, ok, exitCode, timedOut, outputTail }` (the `CheckRun` shape that moves unchanged from `services/replay.ts` to `services/evidence.ts`) for each re-run of that gate that missed its expectation, its `outputTail` redacted with `withPrivateRedaction(withoutLocalIds)`, which is the committed redaction without the local tier and starts no process and no git call; a gate whose re-runs all met their expectations carries no `failing` key, so its JSON keeps its current shape. After a failing gate's detail lines the text report prints, for each such run, `    <name> (<command>) output:` followed by one `      | <line>` per line of the tail, or `    <name> (<command>) printed no output` when the tail is blank, or `    <name> (<command>) output: shown above under <task> <gate>` when the same run (command, expectation, exit code, timeout flag and tail) was already shown in this report, naming the first task in report order that showed it, so a command that two tasks share prints its tail once. Every line that this change adds (each heading, tail line and progress line of AC-3) has its hidden characters escaped as `\\uXXXX` (an ESC shows as `\\u001b`) and each `##[` written as `##` followed by U+FF3B FULLWIDTH LEFT SQUARE BRACKET in place of `[`, so that it holds no raw control character and no `##[`, and a tail line that starts with `::` sits behind the `| ` gutter, so no stdout line starts with `::` after its leading whitespace; the report lines that exist today are not passed through the new neutralisation. tests/cli/verify-output.test.ts proves it with a committed `tools/noisy.sh` check that prints `first line`, a GitHub token assembled at run time (no committed source holds a literal token), an ESC-coloured `red`, `::error::boom` and `##[error]boom` and then fails: the text holds `    works (sh tools/noisy.sh) output:`, `      | first line`, `      | <redacted token>`, `      | \\u001b[31mred`, `      | ::error::boom` and the neutralised `##[error]boom` line, holds no raw ESC, no token and no `##[`, and no stdout line starts with `::` after its whitespace, while the JSON `failing` equals the one exact entry; two finished tasks (scopes `src/**` and `docs/**`) that share `sh tools/noisy.sh` give one `output:` block and one `output: shown above under <first> checks` line, `<first>` read from the JSON report order and never hard-coded, and both JSON gates carry `failing`; a check `{ run: sh tools/slow.sh, timeout: 1 }` that prints `waiting` and then sleeps shows `      | waiting` and `timedOut: true`; a failing command gate of the trusted `GATED_PACK` (with `src/gate.txt` removed) carries exactly `[{ name: 'command', command: 'probe gate && test -f src/gate.txt', expect: 'pass', exitCode: 1, ok: false, outputTail: '', timedOut: false }]` and prints `    command (probe gate && test -f src/gate.txt) printed no output`. The exact assertion in tests/cli/verify-push.test.ts on the failing checks gate of the ranged run gains its `failing` entry `{ command: probed('works', CHECK), exitCode: 1, expect: 'pass', name: 'works', ok: false, outputTail: '', timedOut: false }`; that is the one intended change to an existing pinned shape."
    checks: [output, push]
  - id: "AC-2"
    text: "A regression gate that `--base` or `--all` re-runs and that misses its expectation carries `failing` with one entry, redacted as in AC-1, for each `setup[i]`, `<name>@base` and HEAD run of `evaluateRegression` that missed its expectation (today those runs are discarded and only the detail text remains), and the text report prints them as in AC-1. `RegressionInput` gains an optional `progress`, which `runOnBase` passes to the setup `runConfigSpecs` and the `@base` `runSpecs` and `evaluateRegression` passes to the HEAD `runSpecs`, so each of those runs writes its own start line (AC-3) and a hung `@base` or setup command leaves one. A new test in tests/cli/verify-regression.test.ts calls `ari(repo, ['verify', '--base', base, '--json'])` directly on a done regression task whose probe a later commit weakens to `echo weakened; true`: the regression gate's `failing` equals `[{ name: 'probe@base', command: 'sh tests/probe.sh', expect: 'fail', exitCode: 0, ok: false, outputTail: 'weakened', timedOut: false }]`, and stderr holds, in this order, `ari verify: <id> regression: probe@base started`, a line `ari verify: <id> regression: probe@base should fail but exited with 0 after <seconds> s` and `ari verify: <id> regression: probe started`. The existing tests of that file still pass unchanged."
    checks: [regression]
  - id: "AC-3"
    text: "`ari verify --base <ref>`, `ari verify --all` and `ari verify --replay`, in text and JSON mode alike, write to stderr `ari verify: <task> <gate>: <name> started (timeout <n> s): <command>` just before each command they start (replay's gate is `checks`), and after each command that missed its expectation `ari verify: <task> <gate>: <describeCheck>` followed by ` after <seconds with one decimal> s`, or by nothing more when the command timed out, because `timed out after <n> ms` already holds the duration; a command that met its expectation writes no finished line. The lines come in execution order; a run served from verify's shared results, or not started because an earlier command changed the checkout, writes no line. The hook is one `CommandProgress` (`started`, `finished`) that `runSpecs` and `runConfigSpecs` take as an optional last argument defaulting to a silent `QUIET_PROGRESS`; `announcedProgress(label, notify)` formats the lines, `verify(root, mode, options)` takes an optional `notify`, and the command writes each line once with `process.stderr.write`; only verify's re-runs and replay pass a hook, so `ari check`, `ari done` and `ari run` start their commands as they do today. JSON stdout stays exactly one document. tests/cli/verify-output.test.ts asserts, among the stderr lines that start with `ari verify: `, the order: the passing check's start line, `works started (timeout 300 s): sh tools/noisy.sh`, a line ending `works should pass but exited with 1 after <s.s> s`, then the invariant's start line, with `JSON.parse(stdout)` succeeding; exactly one start line for the command that two tasks share; `works started (timeout 1 s)` and a line ending `timed out after <n> ms` for the timed-out check; and `<id> command: command started` for the command gate. tests/cli/verify-regression.test.ts asserts the regression lines of AC-2, and tests/memory/replay.test.ts asserts `ari verify: <id> checks: <name> started (timeout` for a regressed replay."
    checks: [output, regression, replay]
  - id: "AC-4"
    text: "Plain `ari verify`, the pre-push hook, still starts no command, so its stdout is byte for byte what it is today, it writes no stderr line that starts with `ari verify: ` and its JSON carries no `failing`: `ProbedText` and `verifyTextProbed` in tests/helpers/verify-push.ts return `stderr`, and tests/cli/verify-push.test.ts asserts that the plain text run wrote no such line (a guard that passes before the change too). `ari check` and `ari done` keep showing raw tails to the agent and recording them redacted as they do today (`services/gates.ts` is locked and tests/cli/privacy-secrets.test.ts passes unchanged), and `ari run`'s integration reasons are unchanged (`services/run-queue/integrate.ts` is locked). `ari verify --replay` keeps its JSON exactly, raw tails included; its text shows each failing check's tail as `    | <line>` lines, none for a blank tail, each line escaped with the same hidden-character escaping and `##[` neutralisation as AC-1, and `indent()` is removed: tests/memory/replay.test.ts proves it with a regressed replay whose check prints an ESC sequence, whose text shows `    | \\u001b[` and whose JSON `outputTail` still holds the raw ESC. No flag or option is added, so `--help --json` and tests/cli/command-drift.test.ts are unchanged, and the locked files stay byte for byte."
    checks: [push, privacy, replay, docs]
  - id: "AC-5"
    text: "`packages/ariadne/docs/reference.md`: the `ari verify` row gives each gate as `{ gate, recorded, current, ok, details }` 'plus `failing` when a re-run command missed its expectation', each entry as `{ name, command, expect, ok, exitCode, timedOut, outputTail }`, the tail as the last 60 lines and at most 8 KiB of the combined output, 'redacted for private data (keys, tokens, hosts, personal paths) as recorded tails are, without the local tier', and names the stderr lines; the `--replay` row says that it writes the same lines and that its tails are escaped but not redacted, so it should not run where its log is public; a **What verify shows of a command.** paragraph after **What runs** covers the heading, the gutter, the escaping, the `##[` form, `printed no output` and `shown above under <task> <gate>` (the first task in this report that shows it), that plain `ari verify` starts no command and prints none of this, that a command served from a shared result prints no line, and that the gap after a start line also covers the checkout comparison after the command and, for a regression gate, the base worktree; no phrase that tests/cli/verify-push-docs.test.ts forbids is used. `docs/design.md` gains a short **What a CI log shows.** paragraph after **One checkout, guarded** that gives the reasons (a job killed before the report prints, public logs, the runner's `::` and `##[` parsing, report lines that exist today left as they are), and its cost paragraph says that this starts no process and no git call. `packages/ariadne/README.md`'s CI row says that `ari verify --base` names each command on stderr as it starts and prints the redacted output tail of each failing check, invariant, regression or command gate; the package `AGENTS.md` names `failingRuns` and `gateProgress` in the `reproduce.ts` entry and says that `runSpecs` and `runConfigSpecs` take an optional `CommandProgress` that only verify and replay pass; `SECURITY.md`, after its verify paragraph, says that verify prints the failing tails redacted, with hidden characters escaped, behind a `| ` gutter and with `##[` broken, and that report lines that quote record text or paths are not neutralised. `.github/AGENTS.md`'s CI paragraph drops 'does not print yet', says that the log names each command on stderr as it starts and each command that missed its expectation, that the report shows the redacted last 60 lines of each failing command's output and that the job runs the base commit's verifier, so a pull request shows this only once its base holds the change, and keeps 'to see why a check failed, run its command'. tests/cli/verify-output.test.ts pins 'plus `failing` when a re-run command missed its expectation', 'started (timeout' and '**What verify shows of a command.**' in the reference and '**What a CI log shows.**' in the design; tools/scripts/repository-guide.test.ts pins 'names each command on stderr as it starts' and 'the redacted last 60 lines of each failing command's output' in the CI section, asserts that it no longer contains 'does not print yet' and keeps every existing statement; every existing documentation pin of these files still passes."
    checks: [output, docs, push, doc-pins]
checks:
  output:
    run: bun test packages/ariadne/tests/cli/verify-output.test.ts --timeout 30000
    expect: pass
    timeout: 600
  regression:
    run: bun test packages/ariadne/tests/cli/verify-regression.test.ts --timeout 30000
    expect: pass
    timeout: 600
  push:
    run: bun test packages/ariadne/tests/cli/verify-push.test.ts packages/ariadne/tests/cli/verify-push-findings.test.ts packages/ariadne/tests/cli/verify-push-docs.test.ts packages/ariadne/tests/memory/verify.test.ts --timeout 30000
    expect: pass
    timeout: 900
  replay:
    run: bun test packages/ariadne/tests/memory/replay.test.ts --timeout 30000
    expect: pass
    timeout: 300
  privacy:
    run: bun test packages/ariadne/tests/cli/privacy-secrets.test.ts --timeout 30000
    expect: pass
    timeout: 600
  docs:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
  doc-pins:
    run: "bun test packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-deleted.test.ts packages/ariadne/tests/cli/decisions-sign.test.ts --timeout 30000 -t 'documentation of ari verify|documents which gates verify recomputes|in the reference|the reference say|in the package guide'"
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne tools/scripts/repository-guide.test.ts
  - bun run lint:size
budget:
  attempts: 4
---
CI's `Ariadne Verify` job runs `ari verify --base` on every pull request. When a re-run check fails, its log says only `<check> should pass but exited with 1`, so a maintainer cannot tell a real failure from a flake, and a job killed by its timeout leaves no verify output at all, because verify prints its report once, at the end. On #200 the job caught a real Linux-only failure that only another job's log could explain.

This task makes `ari verify --base` and `--all` show what failed and what is running:

- **Failing output.** Each failing checks, invariants, regression or command gate in the report carries `failing`, one `CheckRun` (`{ name, command, expect, ok, exitCode, timedOut, outputTail }`) per re-run that missed its expectation. The tail is the runner's last 60 lines (at most 8 KiB), redacted with `withPrivateRedaction(withoutLocalIds)`, the committed redaction without the local tier, which is pure. The text report prints each tail after the gate's details, behind a `      | ` gutter, with hidden characters escaped and `##[` neutralised. It prints `printed no output` for a blank tail and `shown above under <task> <gate>` for a run that an earlier task in the report already showed. The regression gate keeps the `setup[i]`, `<name>@base` and HEAD runs that it discards today.
- **Progress.** One `CommandProgress` hook (`started`, `finished`) is threaded through `runSpecs` and `runConfigSpecs` as an optional last argument that defaults to a silent `QUIET_PROGRESS`. Verify's re-runs, the regression gate's runs and `--replay` pass `announcedProgress`, so stderr gets `ari verify: <task> <gate>: <name> started (timeout <n> s): <command>` before each command and one line for each command that missed its expectation. A cached or skipped run writes nothing. JSON stdout stays one document.
- **Replay text.** `--replay` renders tails with the same `    | ` gutter, escaping and `##[` neutralisation and writes the same progress lines. Its JSON stays raw and is not redacted; the reference says so.

What stays as it is:

- Plain `ari verify`, the pre-push hook, starts no command, so its output does not change at all.
- `ari check`, `ari done` and `ari run` pass no hook (`services/gates.ts` and `services/run-queue/integrate.ts` are locked).
- No flag is added, so `--help --json` and the command drift test stay as they are.
- No workflow changes.
- No hand-written stone: the Release PR derives the minor stone from the `feat(ariadne): …` commit.

Why the gutter and the neutralisation: the Actions runner trims a line's leading whitespace and then treats a leading `::` as a workflow command, so indentation alone is not enough, and its legacy parser finds `##[` anywhere in a line. Every line that this change adds goes through `oneLine` (escapeHidden plus escaped line breaks) and through `inert`. `inert` writes `##` followed by U+FF3B FULLWIDTH LEFT SQUARE BRACKET in place of `##[`. That character is visible and is not one that `escapeHidden` escapes. The report lines that exist today are left as they are, so the pre-push output cannot change. The area note that proposed this change lost the replacement character in transit; this contract names it.

Docs: `docs/reference.md` (the `ari verify` and `--replay` rows and a **What verify shows of a command.** paragraph), `docs/design.md` (a **What a CI log shows.** paragraph and the cost note), `README.md`, the package `AGENTS.md`, `SECURITY.md` and the CI paragraph of `.github/AGENTS.md`, which drops 'does not print yet' and keeps 'to see why a check failed, run its command'. Another task in parallel also edits `.github/AGENTS.md` and `tools/scripts/repository-guide.test.ts`, so this task changes only the sentences it owns there. Read `tools/AGENTS.md` before editing `tools/scripts`.

The checks and invariants need only Bun, git, `sh` and the repository's dependencies, because CI's `Ariadne Verify` job re-runs them on `ubuntu-latest`. No test contacts GitHub, GitLab or npm. The token in the noisy fixture is assembled at run time, so no committed file holds one. The timeout test pays about 2 seconds (a 1-second timeout plus the runner's output grace), and durations are matched by pattern, never by value. The biome invariant names `tools/scripts/repository-guide.test.ts` because `bun biome check packages/ariadne` does not reach it.

A reviewer verifies it in three ways.

1. **The checks.** `output` drives the new behaviour end to end through the CLI: the noisy fixture, the shared command, the timeout and the command gate, plus the docs pins. `regression` covers the weakened probe. `push` covers the one pinned-shape change and the guard that plain `ari verify` writes no progress line. `replay` covers the escaped replay text and its unchanged raw JSON. `privacy` covers `ari check` and `ari done`, whose tails stay raw and are recorded redacted. `docs` and `doc-pins` cover the guides and the existing documentation pins.
2. **A scratch run.** In a scratch clone of this branch, make a scratch commit that breaks one of this task's checks, then run `bun packages/ariadne/src/cli.ts verify --base <fork>` with `ARI_TRUST_CONFIG=1`. Expect:
   - stderr shows a start line for each command and a line for the one that failed;
   - the text report shows its tail behind the gutter;
   - `--json` stays one parseable document, with `failing` on that gate only;
   - plain `bun packages/ariadne/src/cli.ts verify` prints what the installed release prints and writes no `ari verify: ` line.
3. **No CI proof in the pull request itself.** The pull request's own `Ariadne Verify` run uses the base commit's verifier, so it cannot show the new output. The CLI tests are the proof; the first pull request whose base holds this change shows it in CI.
