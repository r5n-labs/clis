---
title: "Port hydra to Blood: the GitHub API"
pack: "basic"
priority: "high"
labels: ["blood-port", "hydra"]
scope:
  - hydra/**
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/scripts/blood-install.test.ts
  - AGENTS.md
  - docs/blood-layout.md
lock:
  - packages/hydra/**
  - packages/core/**
  - workspace.blood
  - hydra/src/services/lock_file.blood
  - hydra/src/services/lock_file_tests.blood
depends: []
criteria:
  - id: "AC-1"
    text: "A GitHub URL reads as a repository or an organisation as parseGitHubUrl in packages/hydra/src/providers/github-url.ts reads it, with the same failure messages, and the path of its runners is encoded as runnersPath encodes it; both are compared with recordings of the TypeScript code"
    checks: [github]
  - id: "AC-2"
    text: "Every request to GitHub is one `gh api --include` subprocess with the method, the `Accept` and `X-GitHub-Api-Version` headers and the full URL beneath the API root. The token reaches gh only through its environment: it is in no argument, no failure and no recording, and gh's debug, colour, telemetry and update-notice settings cannot add to what it prints. `HYDRA_GITHUB_API_URL` replaces the root under the rules and messages of resolveApiUrl"
    checks: [github]
  - id: "AC-3"
    text: "Failures, retries and waits are those of packages/hydra/src/github/client.ts: `GitHubApiError` with `<operation> failed: <method> <path> returned <status> (<detail>)` or `got no response (<detail>)`; three attempts with waits of 0.5 s and 1 s after a server error or no response, only for requests that are safe to repeat; a rate limit of up to 60 s waited out, also for a POST, and a longer one reported at once with its reset time; a limit of 30 s for one request; tokens and control characters removed from a detail of at most 200 characters; an answer that is not JSON or has another shape reported without its content"
    checks: [github]
  - id: "AC-4"
    text: "A listing follows the next-page links beneath the API root, asks for 100 entries a page, stops after 100 pages, refuses a link that leaves the root, and with a cache repeats the entity tag of each page and reuses a page GitHub answers with 304"
    checks: [github]
  - id: "AC-5"
    text: "The token comes from `gh auth token --hostname github.com`, read once, or in the app mode from an installation token minted with an RS256 JWT, kept until five minutes before it expires. The private key must be a regular file of the user running Hydra, closed to its group and others, and an RSA key; otherwise the request stops before GitHub is called, with `GitHubCredentialsError` and the TypeScript message and hint. The key's content never enters Hydra's memory, output or arguments, and the JWT never an argument"
    checks: [github]
  - id: "AC-6"
    text: "Runners are listed, read and deleted as in packages/hydra/src/github/runners.ts: a missing runner reads as none, a deletion ends as deleted, gone or busy, and the permission hints are the TypeScript ones"
    checks: [github]
  - id: "AC-7"
    text: "The tests reach no network and need neither packages/hydra nor a real gh, curl or key of the user: the stand-in gh replays what the real gh printed for answers of a loopback server when `hydra/scripts/record.sh` last ran, and the same answers gave the recorded outcomes of the TypeScript client"
    checks: [github, all]
  - id: "AC-8"
    text: "The `Blood` job of CI runs the hydra tests on macOS and both Linux platforms; the guides name hydra as a Blood member with its test command, and `hydra/docs/changes-from-ts.md` lists every difference of this slice with its reason"
    checks: [ci, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  github:
    run: "sh hydra/scripts/test.sh -k github:"
    expect: pass
    timeout: 900
  all:
    run: sh hydra/scripts/test.sh
    expect: pass
    timeout: 1800
  ci:
    run: bun test tools/scripts/blood-install.test.ts tools/scripts/repository-guide.test.ts --timeout 60000
    expect: pass
    timeout: 300
  guides:
    run: grep -q "hydra/scripts/test.sh" AGENTS.md && grep -q "hydra" docs/blood-layout.md && grep -q "gh api" hydra/docs/changes-from-ts.md && grep -q "services/github" hydra/AGENTS.md
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Second slice of the Blood port of Hydra: what packages/hydra/src/github and providers/github-url.ts do, through `gh api` subprocesses instead of `fetch`. Runner provisioning, the supervisor, alerts, the command shell and packaging follow in later tasks.

This slice builds on `port-hydra-to-blood-package-home-and-config`, which is finished but blocked on a person's decision about its base and its locks, so it is not listed under `depends`. It uses these modules of that slice: `domain/config.blood` (the `Credentials` settings), `domain/fields.blood` and `domain/json_doc.blood` (JavaScript string rules and JSON values), `domain/home.blood`, `platform/child.blood` (the environment of child processes) and `testing/recording_tests.blood`. It does not use `services/lock_file.blood` and locks it, because the open decision may still change that module.

`HYDRA_GITHUB_API_URL` stays, although the design of the first slice expected to drop it: `gh api` takes a full URL, so the documented feature costs nothing to keep.

Verify with `sh hydra/scripts/test.sh -k github:`. To compare with TypeScript again, run `sh hydra/scripts/record.sh <checkout> -k github:`, which needs Bun, gh and packages/hydra, and talks only to a server on the loopback interface.
