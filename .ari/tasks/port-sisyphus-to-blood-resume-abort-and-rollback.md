---
title: "Port sisyphus to Blood: resume, abort and rollback of a release"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-resume-abort-and-rollback.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-the-release-session-and]
criteria:
  - id: "AC-1"
    text: "A release that changed files locally is rolled back as `rollback.ts` rolls it back: nothing once the irreversible boundary is crossed; refused with the TypeScript messages when rollback is blocked, the release commit cannot be identified, `HEAD` moved, a release-owned file changed after the commit, or a created tag moved; otherwise the ledger claimed (a changed ledger or held lock reported with `_tag` `ReleaseLedgerChanged`), the branch and created tags restored in one ref transaction, the owned paths unstaged, the changelogs and manifests restored and, when asked, the ledger removed"
    checks: [resume]
  - id: "AC-2"
    text: "The release commit is created through the session so that its ledger handle stays current, also when the commit fails; a commit followed by `finalize_external_release` in one session succeeds without a ledger conflict"
    checks: [resume]
  - id: "AC-3"
    text: "`resume.ts` is ported under the release run lock: `No incomplete release found` without a ledger; a completed ledger finalised without the original `HEAD`; otherwise the release commit recovered, checked out from the base for a publish-only release and validated, the ledger plan completed, missing artifacts prepared from committed sources only, the phase set to `local-ready`, the push, npm publication and completion resumed, and a failure after the irreversible boundary reported as an incomplete release unless it is a reconcile refusal; provider releases are left to the providers task"
    checks: [resume]
  - id: "AC-4"
    text: "`abort.ts` is ported under the release run lock: `No incomplete release found`; a started push that reached nothing marked not applied (`Cannot confirm whether release <id> reached <remote>` when the remote cannot be inspected); a release with external progress refused; otherwise the ledger claimed, the release commit discarded with `git reset --keep` when `HEAD` is still on it, release tags deleted only while they point to the release commit, the warnings of `abort.ts`, and the ledger removed"
    checks: [resume]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and the `resume:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  resume:
    run: "sh sisyphus/scripts/test.sh -k resume:"
    expect: pass
    timeout: 3000
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The sixth slice of the Blood rewrite of sisyphus, last part: rolling back a local release, resuming an incomplete one and aborting one that reached nothing external. The roll command that drives these comes with the CLI task, provider releases with the providers task. `packages/sisyphus` and `tools` are not touched.

Constraints. git and npm run as the real binaries in temporary directories with isolated configuration; npm only ever reaches a fake registry served on localhost. Tokens are never printed.

A reviewer verifies it by running the checks.
