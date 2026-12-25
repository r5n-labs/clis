---
title: "Key config trust by the git common directory and a set of trusted hashes"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/git-locations.ts
  - packages/ariadne/src/services/suggest.ts
  - packages/ariadne/src/services/trust/**
  - packages/ariadne/src/services/run-queue/worktree.ts
  - packages/ariadne/src/services/run-queue/integrate.ts
  - packages/ariadne/src/services/run-queue/drive.ts
  - packages/ariadne/src/services/run-queue/actions.ts
  - packages/ariadne/src/services/doctor/configuration.ts
  - packages/ariadne/src/services/uninstall/kept.ts
  - packages/ariadne/src/commands/trust-mode.ts
  - packages/ariadne/tests/cli/trust*.test.ts
  - packages/ariadne/tests/services/trust*.test.ts
  - packages/ariadne/tests/services/git-locations.test.ts
  - packages/ariadne/tests/cli/run-*.test.ts
  - packages/ariadne/tests/cli/approve.test.ts
  - packages/ariadne/tests/cli/approve-terminal.test.ts
  - packages/ariadne/tests/cli/uninstall.test.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock:
  - packages/ariadne/src/services/trust/subject.ts
  - packages/ariadne/src/services/verify/recompute.ts
  - packages/ariadne/src/commands/approve.ts
  - packages/ariadne/src/commands/approve-confirm.ts
depends: []
criteria:
  - id: "AC-1"
    text: "Trust follows the repository: after 'ari approve --config --yes' in the main checkout, a new 'git worktree add' of the same commit reports state trusted with no other step and ari run there starts its agent; a linked worktree whose .ari configuration hashes differently reports changed; a separate clone of the repository reports untrusted; 'ari approve --config --yes' in a linked worktree trusts that hash for the main checkout too; the JSON of 'ari approve --config' gains 'repository', the real path of the git common directory"
    checks: [trust-cli]
  - id: "AC-2"
    text: "The store: ~/.ari/trust/repositories/<sha256 of the real path of the git common directory>.json holds { v: 1, repository, trusted: [{ sha256, trustedAt, root }] } with mode 0600, written atomically under a lock and validated with banditypes; a record that cannot be read or names another repository counts as no entries; a grant adds the hash (once, newest last) and also writes the legacy ~/.ari/trust/<sha256 of the real path>.json for the granting root; at most 32 hashes are kept, the oldest dropped first; a legacy record whose hash matches still counts as trusted (dual read), and no grant deletes a legacy record"
    checks: [trust-services, trust-cli]
  - id: "AC-3"
    text: "'ari approve --config --revoke' removes the current hash from the repository record (the whole repository record when the configuration cannot be read or .ari/ is missing) and this worktree's legacy record, keeps every other hash, and prints { action, environment, root, repository }"
    checks: [trust-cli]
  - id: "AC-4"
    text: "ari run: carryTrust no longer deletes or writes a trust record and returns carried when the worktree's hash is trusted for the repository, not-needed when nothing needs trust or ARI_TRUST_CONFIG=1, and waiting otherwise; integrate still removes only the run worktree's legacy record; the config wait state, its person action and ConfigNotTrusted handling keep their tests green, adapted where a worktree used to lose trust by path"
    checks: [run]
  - id: "AC-5"
    text: "ARI_TRUST_CONFIG=1 (exactly '1') still lets ari run, requireTrustedConfig, trustReady and ari verify proceed with no record, no prompt and no TTY, and writes no record; any other value does not"
    checks: [trust-cli, trust-services, verify]
  - id: "AC-6"
    text: "trustStatus, isTrusted and needsTrust stay synchronous: the common directory comes from parsing .git and commondir in the shared services/git-locations.ts, which suggest.ts now imports, with no git subprocess; a directory without a readable .git falls back to the legacy record alone; suggest, doctor and uninstall keep reading files only and their texts describe the repository record"
    checks: [trust-services, surfaces]
  - id: "AC-7"
    text: "README.md, docs/reference.md, docs/design.md and SECURITY.md say trust follows the repository (its git common directory) and the hash, that a separate clone is a separate repository, that a hash trusted once counts in every worktree of the clone whatever its scripts, and that the record is unsigned JSON and not a boundary against a local agent; command-drift and the doc pins pass"
    checks: [docs]
checks:
  trust-services:
    run: bun test packages/ariadne/tests/services/trust.test.ts packages/ariadne/tests/services/trust-repository.test.ts packages/ariadne/tests/services/git-locations.test.ts --timeout 30000
    expect: pass
    timeout: 300
  trust-cli:
    run: bun test packages/ariadne/tests/cli/trust.test.ts packages/ariadne/tests/cli/trust-carry.test.ts packages/ariadne/tests/cli/trust-repository.test.ts packages/ariadne/tests/cli/approve.test.ts --timeout 60000
    expect: pass
    timeout: 900
  run:
    run: bun test packages/ariadne/tests/cli/run-worktrees.test.ts packages/ariadne/tests/cli/run-resume-waits.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts packages/ariadne/tests/cli/run-notify-failures.test.ts packages/ariadne/tests/cli/run-notify-trust.test.ts packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/services/run-watch.test.ts --timeout 180000
    expect: pass
    timeout: 1800
  verify:
    run: bun test packages/ariadne/tests/cli/verify-recompute.test.ts packages/ariadne/tests/cli/verify-regression.test.ts --timeout 120000
    expect: pass
    timeout: 1200
  surfaces:
    run: bun test packages/ariadne/tests/cli/suggestions.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/uninstall.test.ts --timeout 60000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/verify-forgery.test.ts packages/ariadne/tests/cli/run-cleanup-docs.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Config trust is keyed today by the real path of the worktree, so every `git worktree add` (and every run worktree, which `carryTrust` patches by deleting and rewriting a record) starts untrusted even when its commands are exactly the ones a person trusted in the main checkout. Key trust instead by the real path of the git common directory, with a set of trusted hashes per repository, so a hash a person trusted once counts in every worktree of the clone, a separate clone stays a separate repository, and a changed hash still asks again.

`ARI_TRUST_CONFIG=1` keeps working non-interactively for CI, `carryTrust` keeps its return values for the run queue, and the legacy per-path record is still read and written for one minor version, so an older ari in the same worktree (such as the global one behind the pre-push hook) still sees trust. The record stays unsigned JSON: it guards against configuration that arrives through git and nobody accepted, not against a local agent.
