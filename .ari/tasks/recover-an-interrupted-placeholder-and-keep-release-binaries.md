---
title: "Recover an interrupted placeholder and keep release binaries for 30 days"
pack: "autonomous"
scope:
  - tools/scripts/npm-bootstrap-placeholder.ts
  - tools/scripts/npm-bootstrap-placeholder.test.ts
  - tools/scripts/repository-guide.test.ts
  - tools/scripts/release-workflow-units.test.ts
  - tools/scripts/workflows.test.ts
  - .github/workflows/release.yml
  - .github/AGENTS.md
  - tools/AGENTS.md
lock:
  - tools/scripts/release-units.test.ts
  - tools/scripts/blood-install.test.ts
depends: [build-release-unit-binaries-in-the-release-workflow]
criteria:
  - id: "AC-1"
    text: "Ctrl-C on the terminal while `npm publish` or `npm deprecate` waits for the second factor ends npm but not `tools/scripts/npm-bootstrap-placeholder.ts`. For the deprecation the script exits 1 and stderr says that `npm deprecate` was interrupted, then prints the `npm deprecate` command and the trusted-publisher settings. For the publish it exits 1, says that `npm publish` was interrupted, stores nothing on the registry and removes its `npm-bootstrap-*` temporary directory. Both are tested with the real npm on a pseudo-terminal against a local registry that never confirms"
    checks: [bootstrap]
  - id: "AC-2"
    text: "For a name whose registry version `0.0.0` has the placeholder's description and no deprecation, whatever other versions exist, the script publishes nothing, deprecates `<name>@0.0.0` and prints the trusted-publisher settings, exit 0; with `--dry-run` it says that it would deprecate it, changes nothing and exits 0. Every other existing name is refused as before (`<name> already exists on the registry; configure its trusted publisher instead`, exit 1), including one whose placeholder is already deprecated and one whose `0.0.0` is not the placeholder; when npm cannot read `<name>@0.0.0` for a reason other than `E404`, or prints something that is not JSON, the script changes nothing and exits 1 with `Cannot tell whether ...`"
    checks: [bootstrap]
  - id: "AC-3"
    text: "The `binaries` job of `release.yml` keeps its artifacts for 30 days, the same as `sisyphus-release-state`, because GitHub lets a job wait for approval, and a run be re-run, for up to 30 days. A test pins that the two retentions are equal and at least 30"
    checks: [workflows]
  - id: "AC-4"
    text: "`.github/AGENTS.md` says that `latest` names the `0.0.0` placeholder until the first release, that installing it warns only once it is deprecated, that Ctrl-C ends npm while the script still prints the recovery, that running the script again deprecates a placeholder left without a deprecation, and that the binaries are kept for 30 days and why. `tools/AGENTS.md` names the repair in its entry of the script. A test pins the sentences, and the claim that `latest` names a deprecated `0.0.0` is gone"
    checks: [guides]
checks:
  bootstrap:
    run: bun test tools/scripts/npm-bootstrap-placeholder.test.ts --timeout 60000
    expect: pass
    timeout: 600
  workflows:
    run: bun test tools/scripts/release-workflow-units.test.ts tools/scripts/workflows.test.ts tools/scripts/release-units.test.ts --timeout 60000
    expect: pass
    timeout: 900
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 60000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
The review of pull request #226 found that the placeholder script, which now shares the caller's terminal with npm so that npm can wait for the second factor, dies with npm on Ctrl-C. The only way out of a confirmation that never arrives then skips the recovery text and leaves the temporary directory, and a second run refuses the name without mentioning the missing deprecation. On 2026-12-24 all five reserved `@r5n/atlas-*` names were in that state on the public registry: `latest` was `0.0.0` without a deprecation, although `.github/AGENTS.md` says that installing it warns. The review also found that release unit binaries expire after 7 days, while a release can wait 30 days for approval and be recovered with "Re-run failed jobs" for as long, which rebuilds no binary.

The script survives the interrupt and repairs an undeprecated placeholder when it runs again, the binaries live as long as the run can use them, and the guides say so. Nothing here touches the public registry: a person deprecates the five names by running the script.

The review's fourth finding is a project-memory note from the earlier task that names the wrong pull request and asks the reader to wait for merged work. It is ari's own state, so it is corrected with `ari note --global --supersedes` during implement and has no check.

A reviewer verifies it with the three checks. The terminal tests press Ctrl-C only after the local registry has seen npm poll for the confirmation, so they do not depend on timing.
