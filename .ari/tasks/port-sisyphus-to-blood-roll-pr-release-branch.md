---
title: "Port sisyphus to Blood: roll --pr release branch and pull request"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-roll-pr-release-branch.md
lock:
  - packages/sisyphus/**
  - packages/core/**
depends: [port-sisyphus-to-blood-release-source-prepared-release]
criteria:
  - id: "AC-1"
    text: "Git commands that reach origin get the environment of `getRemoteGitEnv` in `packages/sisyphus/src/services/release/remote-git.ts`: unchanged when the run may prompt; otherwise `GCM_INTERACTIVE=never`, `GIT_TERMINAL_PROMPT=0` and `GIT_SSH_COMMAND` with `-o BatchMode=yes` added to the SSH command from the environment or `core.sshCommand` when it or `ssh.variant` says it takes OpenSSH options, and left alone for `GIT_SSH` and other programs; `CI` is read as `isContinuousIntegration` reads it"
    checks: [remotegit]
  - id: "AC-2"
    text: "The release PR flow behaves as `runReleasePr` in `commands/roll-pr.ts` against a real repository with a bare origin and a recording provider layer: a dirty tree refused without stashing; the release branch cut from `origin/<default branch>` and the config read there; pending stones plus stones generated from commits applied (versions, changelogs, archive, `currentRelease` with its five keys and both hashes, `lastStone` at the cut commit), committed under the PR title and body text, pushed with `--force`, and the PR found and updated or labelled and created; the preview changing no ref, branch or remote; the user's checkout restored afterwards, also on a failure, which removes only the files the run created; a failed restore failing `ReleaseBranchRestoreFailed`; `--pr` with another roll option refused as a usage error; and the result document `status`, `title`, `packages`, `stones` and `pr`"
    checks: [rollpr]
  - id: "AC-3"
    text: "A release branch the Blood flow pushed is accepted by the TypeScript `loadPreparedRelease` on that branch, checked by running it with `bun`, and fetch and push go through a recording `ssh` with prompts disabled"
    checks: [rollpr]
  - id: "AC-4"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and test areas (`remotegit:`, `rollpr:`), every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  remotegit:
    run: "sh sisyphus/scripts/test.sh -k remotegit:"
    expect: pass
    timeout: 1800
  rollpr:
    run: "sh sisyphus/scripts/test.sh -k rollpr:"
    expect: pass
    timeout: 2400
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3000
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The fifth slice of the Blood rewrite of sisyphus, second part: `sis roll --pr`. It cuts the release branch from the base, applies the plan there, records the prepared release, pushes the branch and creates or updates the release pull request, then restores the user's checkout, also after a failure. Provider calls go through a Blood service whose real GitHub and GitLab layer is the providers slice; carrying an unpublishable release is the next task, and the command wiring is the CLI slice. `packages/sisyphus` is not touched.

Constraints. Git runs as the real binary in temporary repositories with a local bare origin; no test reaches the network, GitHub or GitLab. A release branch pushed by one version must be publishable by the other, so interoperability is checked with the TypeScript module through `bun`.

A reviewer verifies it by running the checks.
