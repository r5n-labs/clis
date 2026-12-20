# Running and caching

[Argus](../README.md) / Running and caching

## Running a review

An external config keeps all Argus state outside the reviewed project. Running `argus init` inside a project creates `.argus/config.json`; subsequent commands discover it upwards. The root in the config is relative to the config file. Init never overwrites an existing config. Argus never executes or edits reviewed source code.

`run --dry-run` is a read-only preview with an exact request count for the current plan: it needs no credentials, takes no cache lock and writes nothing, so it also works while another run holds `cache/run.lock`. Answers from that plan may schedule a bounded expanded review, so the preview cannot predict every future request. `run` sends pending requests and saves each successful response immediately. `run --limit 5` limits a trial to five requests. Repeating `run` resumes remaining work. `run --follow-up-limit 10` caps expanded reviews at ten requests per run (the default); use `--follow-up-limit 0` to disable them. Follow-ups also count towards `--limit`, so `run --limit 5` evaluates at most five distinct requests in total (retry attempts are additional). All commands support `--help` and `--help --json`; Core supplies the `-i` command menu. Parsing is strict: unknown options, surplus arguments, repeated options, malformed numbers and options without a value are usage errors (exit code 2) reported before any work starts. API credentials come from the environment for the [selected model](models.md); Atlas can supply them through its existing environment composition.

During `run`, a terminal progress bar shows saved requests and percentage on stderr. Redirected output contains start and finish summaries plus any retry notices. The final output shows counts, the number of unsettled review candidates, the saved report path and a command to create a fresh review queue. Individual findings are available through `report`; blocked reasons also appear in `run --dry-run`. Errors show how many requests were saved before the run stopped. With `--json`, stdout carries only the compact result index (including `reportPath` and `prunedReports`); progress stays on stderr. Each index entry's `contextReview` gives the expansion state, its notes and `unresolvedCount`; the unresolved expressions themselves quote source, so they stay in the saved snapshot (`report show`). Change checks list them like any other check, with each path labelled `before:` (baseline commit) or `after:` (working tree). `run --dry-run` and `run` exit with code 1 when any check is blocked.

`run` defaults to eight concurrent requests. Use `run --concurrency 4` to adjust the worker count (1–32), or `--concurrency 1` for sequential execution. Starts are paced at at most 15 per second, with a shared 200,000-byte rolling one-second input allowance. Bytes are a conservative pacing proxy, not an exact token count; requests larger than that allowance wait for it to clear and delay subsequent starts. API rate limits can change, so all workers share server-requested cooldowns as well.

`--only <globs>` restricts `run`, `run --dry-run` and `report create` to the files whose project-relative path matches a glob. Separate several globs with newlines, for example `--only $'src/**\nlib/**'`, and put a backslash before a glob character that is part of a file name (`lib/odd\[1\].ts`). The filter drops targets after the plan has computed their fingerprints, so it never changes the identity of an answer: answers that a filtered run saves serve the full plan afterwards, and `run --only 'src/**' --limit 5` spends its five requests on matching files instead of on whatever comes first in plan order. It does not change what Argus reads as context, so related files outside the filter still supply evidence. A filtered `report create` saves a snapshot of the matching checks only, and that snapshot becomes the latest one. An `--only` without a glob is a usage error. [Ariadne](ariadne.md) uses it to spend a review's request budget on the files of the change.

## Cache semantics

```
config directory/
  config.json
  cache/
    evaluations/<input-sha256>/<question-sha256>.json
    requests/<request-sha256>.json   receipt: status, timings, token usage
    run.lock
  reports/<timestamp>.json           compact run index, newest keepRunReports kept
  reports/<timestamp>.html
  reviews/latest.json
  reviews/<snapshot-id>.json
  reviews/<snapshot-id>.index.json   candidate list read by report list
  reviews/<snapshot-id>.verdicts.json
  verifications/<review-id>.json
```

Each request leaves a receipt in `cache/requests/`. While a request is in flight the receipt records its status and start time. When the answer arrives, the raw response is journalled there so that a save interrupted at that point is recovered without another API request. Once the answers are stored in `evaluations/`, the receipt keeps only the model, question count, start and save times, duration, whether the answer was recovered, and token usage. Set `keepRequestPayloads: true` in the [configuration](configuration.md#configuration-commands) to keep the full request payload and raw response as well; both contain source code. Receipts written by Argus versions before receipts existed are not recovered: their questions are requested again.

Each `run` writes its compact result index, the same document as `run --json` without source, contexts or evidence, to `reports/<timestamp>.json` as single-line JSON. Argus keeps the newest `keepRunReports` run reports (20 by default, 1–1000) and deletes older ones after saving the new report; stderr then reports how many were pruned and `run --json` includes the count as `prunedReports`. HTML reports in the same folder are never pruned. Use `report create` for a complete, retrievable snapshot.

Completed batch responses are journalled with each answer’s evaluation identity before individual cache entries are written. If saving a batch is interrupted, planning recovers all journalled answers before batching pending questions; the next locked run finishes the cache writes.

Input fingerprints include project identity, target identity and the exact evidence supplied. Question fingerprints include instructions, criteria, context policy, evaluator version and provider/model identity; a [custom TypeSafe URL](models.md#custom-typesafe-endpoint) or a [self-hosted Clef URL](models.md#self-hosted-clef-endpoint) adds its own identity, and without one the identity is unchanged. Short and canonical Cloudflare model names use the same identity; existing Jev identities are preserved. Adding or editing a question only schedules that question. Changing source or a supplied dependency invalidates affected checks. Changing question order, IDs, flags or confidence thresholds does not. Moving a method to another line preserves its answer when its supplied evidence is unchanged; full-file contexts necessarily change when the file changes.

Responses are validated before caching, including question IDs, categories, confidence, probability sums and usage. Writes are atomic. Request receipts retain token usage and timings; raw payloads and responses are retained only with `keepRequestPayloads`. Cache and snapshots contain source code; keep `cache/` and `reports/` out of Git. API keys are never persisted. Concurrent writers are rejected by `run.lock`. Ctrl-C (SIGINT) and SIGTERM release the lock before the process exits. A lock whose owning process no longer exists on the same host is replaced automatically, with a notice on stderr; one process at a time replaces it while holding `run.lock.reclaim`, so concurrent runs after a crash still leave a single holder, and the others report the cache as locked. A `run.lock.reclaim` left by a terminated process on the same host is replaced the same way. Before a run deletes a stale file it checks that the file it moved is the one it judged, and puts a different one back, so a lock that another run took meanwhile is never removed. A lock or reclaim file held by a running process, another host or an unreadable owner is kept; remove `run.lock.reclaim` by hand only when no Argus process is running, and `argus --help` names the file when it blocks a run. A lock that cannot be created (for example, a read-only cache) is reported as such rather than as a held lock.

Invalid responses, network failures, timeouts and HTTP 408, 429, 500, 502, 503, 504 or 529 automatically retry up to three times, waiting at least 1, 2 and 4 seconds. A longer `Retry-After` header takes precedence, up to five minutes; a provider that asks for a longer wait stops the run immediately with the requested delay in the hint instead of pausing every worker. Use `--retries 0` to disable retries or `--retries N` to allow up to ten; longer retry sequences cap the exponential delay at 30 seconds. Retries may incur additional charges and do not consume extra `--limit` or follow-up slots: those limits count distinct review requests. Answers are validated before anything is marked checked.

Permanent errors (such as invalid credentials) or exhausted retries stop new work. HTTP 401 and 403 point to the credential variables instead of suggesting a rerun, and an invalid response reports its validation reason as the cause. Already active requests finish and save successful answers before the run exits and releases its lock. A successful insufficient-context answer may trigger a separately budgeted [expanded review](source-and-context.md#context-selection). A response saved before an interruption can be recovered without another API request. `report create` reflects current source and configuration; retrieval commands read saved snapshots. The newest run reports remain in `reports/` for historical inspection. Terminal, JSON (`--json`) and standalone React HTML reports are available.

A project directory or selected source file the current user cannot read fails the command with its path and a hint to fix its permissions or add it to `exclude`.

See [review and verification](review.md) for saved snapshots, HTML reports and independent verdicts.
