---
title: "Port sisyphus to Blood: the release session and npm publishing"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-the-release-session-and.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-the-release-commit-tags]
criteria:
  - id: "AC-1"
    text: "A release session holds what `session.ts` in `packages/sisyphus/src/services/release/` holds and behaves as it does: the release options, the repository root (resolved once), the refusal to run outside the repository root (`_tag` `NotRepositoryRoot`), the owned paths (package manifests, changelogs when enabled, the Sisyphus config and the stone files, normalised, de-duplicated, sorted and refused with `Release paths changed` when a later call differs), the build configuration resolved once, the package-set key, the first irreversible operation and `hasCrossedIrreversibleBoundary`, the incomplete-release error (a `ReleasePushNotApplied` failure passed through) and completion"
    checks: [publish]
  - id: "AC-2"
    text: "The ledger plan is kept as `ledger-plan.ts` keeps it: a ledger created only when npm, push, provider releases or publish-only tags need one (never on a dry run) with the resolved npm tag; finalisation validating publish sources, recording the expected tree of a publish-only base and the release commit; recovery of a release commit with the TypeScript refusals; release tags reconciled (missing tags created at the release commit, moved tags refused, tags marked ready); npm registries recorded once per package; and the push configured for the branch and tags, or the tags only for publish-only, with the destination validated for provider releases; each failure with the TypeScript message and hint"
    checks: [publish]
  - id: "AC-3"
    text: "Preflight runs and inspects the checks `preflight.ts` lists, in its order and scope (no active release, repository root, commit author, npm tag and build configuration, clean owned paths, release tags available with `_tag` `ReleaseTagExists`, push destination, npm registries and committed sources with at most 20 changes listed, declared outputs untracked, ignored build inputs), and `inspect` collects each distinct failure once"
    checks: [publish]
  - id: "AC-4"
    text: "npm artifacts are prepared as `npm-artifacts.ts` prepares them: the publish commit bound to the recorded release commit, sources validated, the root build run once after stale declared outputs are cleaned, each public package built, its publish manifest rendered and its identity checked, staged, packed, its packed identity and manifest checked, source changes during a build or pack refused with the TypeScript messages, the artifact recorded in the ledger, the npm access validated (`Invalid publishConfig.access: expected public or restricted`), and a version already published with another artifact refused before anything is pushed"
    checks: [publish]
  - id: "AC-5"
    text: "Publishing keeps the at-most-once guarantee of `npm-publish.ts`, `npm-reconcile.ts` and `release-push.ts`: the artifact verified, the phase set to external and the operation marked started before `npm publish <artifact> --tag --access --ignore-scripts --registry` runs and completed after; a started publication reconciled against the registry (completed when the registry holds the recorded integrity, refused on a mismatch, invalid metadata or an unconfirmed lookup, republished from the verified durable artifact on `E404`, and a publish conflict reported as accepted but not listed yet); the push of release refs reconciled when started and marked started before it runs; each checked against a fake registry served on localhost that accepts `npm publish`"
    checks: [publish]
  - id: "AC-6"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and the `publish:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  publish:
    run: "sh sisyphus/scripts/test.sh -k publish:"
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
The sixth slice of the Blood rewrite of sisyphus, fourth part: the release session that carries a run's state, the ledger plan, preflight, npm artifact preparation, npm publishing with its reconciliation and the push step with its irreversible boundary. Provider releases, resume, abort and rollback, and the roll command that drives a release come in the next tasks. `packages/sisyphus` and `tools` are not touched.

Constraints. git and npm run as the real binaries in temporary directories with isolated configuration; npm only ever reaches a fake registry served on localhost with a placeholder token written into the fixture's own npm user config, never the network or the real registry. Tokens are never printed.

A reviewer verifies it by running the checks.
