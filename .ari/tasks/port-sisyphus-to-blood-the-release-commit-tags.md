---
title: "Port sisyphus to Blood: the release commit, tags and the atomic push"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-the-release-commit-tags.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-npm-artifacts-and-the]
criteria:
  - id: "AC-1"
    text: "The release commit and tags are made as `local-release.ts`, `commit-meta.ts` and `commit-tree.ts` in `packages/sisyphus/src/services/release/` make them: only the release-owned paths staged and committed (`git commit --only` with literal pathspecs), the configured author validated and passed, the committer set from the configuration, the expected release tree written through a private index before the commit and the new commit's parent and tree checked against it, the index restored after a failed commit unless a hook changed release-owned files (then rollback is blocked with the TypeScript reason), a moved base commit refused, and lightweight tags created even when tag signing is on; each failure carries the TypeScript message and hint"
    checks: [push]
  - id: "AC-2"
    text: "A recorded release commit is validated and checked out on resume as `commit-tree.ts` does it: a missing source commit or expected tree, a different `HEAD`, a wrong parent, a wrong tree and a publish-only commit other than the base each refused with the TypeScript message and hint, and the release commit checked out from the base only when it exists, the tracked files are clean and it validates"
    checks: [push]
  - id: "AC-3"
    text: "Push destinations are resolved as `remote-url.ts` resolves them: the push remote from `branch.<name>.pushRemote`, `remote.pushDefault`, `branch.<name>.remote` or a lone `origin`, detached `HEAD` refused, exactly one push URL required, embedded credentials refused, the canonical URL equal to the WHATWG `URL.href` (query and fragment dropped) that `bun` computes for the same inputs, scp-like remotes as `ssh://` URLs and local paths as `file:` URLs, the provider recorded when the URL names one, and a remote whose URL no longer matches the recorded destination refused"
    checks: [push]
  - id: "AC-4"
    text: "The release refs are pushed and reconciled as `remote-url.ts` and `push-reconcile.ts` do it, against bare repositories on disk: one atomic push of the recorded oids with the push process recorded and cleared, release ref sources validated, remote refs read with `ls-remote`, an interrupted push retried while the remote branch is missing or at an ancestor, a push whose refs all landed completed without pushing again, a push that landed through a descendant branch recognised after fetching it, a divergent or rejected push marked not applied with `_tag` `ReleasePushNotApplied` and the TypeScript hint, a partly landed push with a diverged ref refused, and an inspection failure after a failed push reported with both causes"
    checks: [push]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and the `push:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  push:
    run: "sh sisyphus/scripts/test.sh -k push:"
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
The sixth slice of the Blood rewrite of sisyphus, third part: the git side of a release (the release commit and its expected tree, the lightweight tags, the push destination, the atomic push and its reconciliation after a crash). The release session, the ledger plan, npm publishing and resume, abort and rollback that drive these steps come in the next tasks. `packages/sisyphus` and `tools` are not touched.

Constraints. git runs as the real binary in temporary directories with isolated global configuration; every remote is a bare repository on disk, so no test reaches the network. The run's push process is recorded under the release run lock exactly as the run-lock slice records it. Tokens and credential-bearing URLs are never printed.

A reviewer verifies it by running the checks.
