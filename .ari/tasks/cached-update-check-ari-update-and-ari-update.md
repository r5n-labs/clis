---
title: "Cached update check, ari update and ari update --apply"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/update/**
  - packages/ariadne/src/commands/update.ts
  - packages/ariadne/src/commands/update-render.ts
  - packages/ariadne/src/commands/index.ts
  - packages/ariadne/src/cli.ts
  - packages/ariadne/src/define-command.ts
  - packages/ariadne/src/services/hooks/session-start.ts
  - packages/ariadne/src/services/suggest.ts
  - packages/ariadne/src/services/doctor/run.ts
  - packages/ariadne/src/services/doctor/update.ts
  - packages/ariadne/src/services/doctor/executable.ts
  - packages/ariadne/src/services/install/self-check.ts
  - packages/ariadne/tests/cli/update*.test.ts
  - packages/ariadne/tests/cli/source-guards.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/services/update-version.test.ts
  - packages/ariadne/tests/helpers/fake-registry.ts
  - packages/ariadne/tests/helpers/update.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock:
  - test-setup.ts
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/doctor.test.ts
  - packages/ariadne/tests/cli/suggestions.test.ts
  - packages/ariadne/tests/cli/install.test.ts
  - packages/ariadne/tests/hooks/session-start.test.ts
  - packages/ariadne/tests/hooks/user-scope.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "'ari update --json' against a Bun.serve fake on 127.0.0.1 named by ARI_UPDATE_REGISTRY exits 0 and prints current, latest, updateAvailable, checkedAt, method, command, reason and notify with the fake's latest version; the fake sees one GET of /-/package/@r5n%2fariadne/dist-tags with User-Agent ari-update-check, and ~/.ari/update.json then holds the answer. Version selection ignores pre-release tags for a stable running version and takes the newer of latest and next for a pre-release one (pinned in update-version.test.ts)"
    checks: [version, update]
  - id: "AC-2"
    text: "A closed port, an HTTP error status, a body over 64 KiB, a body that is not JSON and a latest tag that is not semver each make 'ari update --json' exit 0 with latest null, updateAvailable false and a reason, and record the failure in ~/.ari/update.json; with that cache, session start, bare 'ari --help --json' and 'ari doctor --json' show no update line, suggestion or check"
    checks: [update]
  - id: "AC-3"
    text: "Session start in a governed repository, with the check enabled and a missing or stale cache, starts one detached 'ari update --json' refresh and exits while the fake registry still holds its answer; two concurrent session starts lead to exactly one request; a cache whose last attempt succeeded less than 24 h ago, or failed less than 6 h ago, starts no refresh, while one that succeeded 25 h ago or failed 7 h ago does"
    checks: [refresh]
  - id: "AC-4"
    text: "ARI_UPDATE_CHECK=0, NO_UPDATE_NOTIFIER, CI, ARI_RUN and 'ari update --notify off' (stored as updates in ~/.ari/cli-state.json and undone by --notify on) each leave a session start with a missing cache without a refresh: no update.json, no update.lock and zero requests. ARI_UPDATE_CHECK=0 also makes 'ari update' send no request and report the reason"
    checks: [refresh, update]
  - id: "AC-5"
    text: "With a cached newer version, session start in a governed repository adds the line \"Setup: Ariadne <latest> is available (this is <current>); ask the person to run 'ari update --apply'\", 'ari --help --json' lists the suggestion 'ari update --apply', and 'ari doctor --json' has an 'ari update' warn check with that hint; with the running version cached, doctor passes that check and the others say nothing; a repository without .ari gets no session line; bare ari and doctor send no request and start no refresh"
    checks: [update]
  - id: "AC-6"
    text: "A static test fails when fetch( appears in packages/ariadne/src outside services/update/registry.ts, or when a module outside services/update/ and commands/update.ts imports the registry or the foreground check"
    checks: [guards]
  - id: "AC-7"
    text: "Install method detection, run at the CLI boundary from fixture entries, maps a bun (.bun/install/global/node_modules/@r5n/ariadne/), npm (lib/node_modules/@r5n/ariadne/), pnpm (pnpm/global/) and yarn (yarn/global/) path to 'bun add -g', 'npm install -g', 'pnpm add -g' and 'yarn global add' of @r5n/ariadne@<version>, which 'ari update --json' reports as method and command; a source checkout reports method null and command null"
    checks: [apply]
  - id: "AC-8"
    text: "'ari update --apply' fails with _tag UpdateInsideRun inside ARI_RUN and with _tag UpdateNeedsTerminal without a terminal or with --json, before any request or process start; in a terminal from a source checkout it fails with _tag UpdateMethodUnknown naming the path and the bun and npm commands; 'ari update --dry-run' works without a terminal, prints the manager command and runs nothing"
    checks: [apply]
  - id: "AC-9"
    text: "With a manager shim passed through the subprocess PATH, 'ari update --apply' in a terminal runs the manager once with the expected argv; a non-zero exit fails with _tag UpdateFailed naming the command and the exit code; when ~/.ari/user-install.json exists it then starts the newly installed entry (which the shim rewrote) with 'install --scope user' and no --yes, and without that manifest it starts nothing more; when the registry's version equals the running one it reports up to date and runs no manager"
    checks: [apply]
  - id: "AC-10"
    text: "The 'ari install' self-check hint and the doctor 'ari on PATH' hint name the detected manager's install command and keep 'bun add -g @r5n/ariadne' for an unknown method, so the existing install and doctor tests pass unchanged"
    checks: [apply, surface]
  - id: "AC-11"
    text: "'ari --help --json' lists update as an advanced JSON command right after doctor; the help, command-drift, session-start, user-scope, suggestions, doctor and install tests pass; README.md, docs/reference.md, docs/design.md and the package AGENTS.md describe the command, the cache, the switches and the notices"
    checks: [surface]
checks:
  version:
    run: bun test packages/ariadne/tests/services/update-version.test.ts --timeout 60000
    expect: pass
    timeout: 300
  update:
    run: bun test packages/ariadne/tests/cli/update.test.ts --timeout 60000
    expect: pass
    timeout: 900
  refresh:
    run: bun test packages/ariadne/tests/cli/update-refresh.test.ts --timeout 60000
    expect: pass
    timeout: 900
  apply:
    run: bun test packages/ariadne/tests/cli/update-apply.test.ts --timeout 60000
    expect: pass
    timeout: 900
  guards:
    run: bun test packages/ariadne/tests/cli/source-guards.test.ts --timeout 60000
    expect: pass
    timeout: 300
  surface:
    run: bun test packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/user-scope.test.ts packages/ariadne/tests/cli/suggestions.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/install.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
ari learns whether a newer release exists without slowing anything down, and a person can update in one step (owner decision O10). A cached daily check of the npm dist-tags runs in a detached child; the notice appears at session start in governed repositories, in bare `ari` and in `ari doctor`; `ari update` refreshes in the foreground, and `ari update --apply` (terminal only) updates through the package manager that installed ari and then continues into the new binary's previewed `ari install --scope user` when a user install exists. Nothing updates automatically, and the tests never touch the network: they use a fake registry on 127.0.0.1 and shims on the subprocess PATH.

This is a side lane beside the user-scope install: the update code lives in `services/update/` and `commands/update.ts`, with small additions to session start, suggest and doctor, and `--apply` continues by starting a process instead of importing the install code.

A reviewer verifies it with the checks, and by reading `services/update/refresh.ts` for the lock, the attempt stamp written before the child starts, and the child's release of the lock.
