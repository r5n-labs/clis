---
title: "Port sisyphus to Blood: GitHub and GitLab providers and provider releases"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-github-and-gitlab-providers.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-resume-abort-and-rollback]
criteria:
  - id: "AC-1"
    text: "A provider is created as `createGitProvider` creates it: from a given remote or from `origin` with the configured provider settings, refusing a missing or unrecognised remote with `_tag` `ProviderNotDetected` and the TypeScript messages and hint, Bitbucket as not yet supported, a missing or unauthenticated `gh` with the TypeScript messages, and a GitLab run without a token (`GITLAB_TOKEN`, then `CI_JOB_TOKEN`, then the token `glab auth status --show-token` prints) with `GitLab token not found`"
    checks: [provider]
  - id: "AC-2"
    text: "The GitHub provider runs every operation of `GitHubProvider.ts` through the `gh` binary as a subprocess with the same arguments, results and failures: default branch, find, create with labels, update, get, get from the current branch, commits, files (renames, the 3000-file limit, an unexpected response), label creation with failures ignored, release lookup (404 as none, other statuses and invalid bodies as failures) and release creation with `--verify-tag` and `--prerelease`; request failures carry `_tag` `ProviderRequestFailed`"
    checks: [provider]
  - id: "AC-3"
    text: "The GitLab provider runs every operation of `GitLabProvider.ts` through the `curl` binary as a subprocess against the configured API URL (`apiUrl`, then `CI_API_V4_URL`, then `https://<host>/api/v4`), with the same results and failures; the token reaches curl only through its standard input, never through its arguments, and appears in no output or failure message"
    checks: [provider]
  - id: "AC-4"
    text: "Release pull requests reach the real provider through a `Forge` layer over the provider, and provider releases are ported from `provider-release.ts`, `release-notes.ts` and the provider parts of `ledger-plan.ts` and `preflight.ts`: notes as `getProviderRelease` writes them, the plan recorded in the ledger, the remote tags verified before creation, each release created at most once with its started state reconciled against the provider, and resume creating them before completing"
    checks: [provider]
  - id: "AC-5"
    text: "Tests reach no network: `gh` and `glab` are stand-in scripts on `PATH` and GitLab is a fake HTTP server on localhost that real curl calls; `sisyphus/docs/changes-from-ts.md` lists every deliberate difference, `sisyphus/AGENTS.md` lists the new files and the `provider:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  provider:
    run: "sh sisyphus/scripts/test.sh -k provider:"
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
The seventh slice of the Blood rewrite of sisyphus: the GitHub and GitLab providers and provider releases. Blood's own TLS is not used: every request goes through `gh`, `glab` or `curl`. The pull-request analysis of `sis version --pr` comes with the CLI task. `packages/sisyphus` and `tools` are not touched.

Constraints. Tokens are never printed, logged or passed on a command line. Tests never contact GitHub, GitLab or any other network service.

A reviewer verifies it by running the checks.
