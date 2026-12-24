---
title: "Keep the user-scope commands and ari's home files with people"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/uninstall.ts
  - packages/ariadne/src/commands/install-user.ts
  - packages/ariadne/src/commands/shared.ts
  - packages/ariadne/src/services/hooks/shell-policy.ts
  - packages/ariadne/src/services/hooks/write-policy.ts
  - packages/ariadne/src/services/hooks/home-guard.ts
  - packages/ariadne/tests/hooks/user-scope-guards.test.ts
  - packages/ariadne/tests/hooks/shell.test.ts
  - packages/ariadne/tests/hooks/people-only.test.ts
  - packages/ariadne/tests/hooks/write-ari-paths.test.ts
  - packages/ariadne/tests/cli/uninstall-user.test.ts
  - packages/ariadne/tests/cli/uninstall.test.ts
  - packages/ariadne/tests/cli/uninstall-skills.test.ts
  - packages/ariadne/tests/cli/legacy-integrations.test.ts
  - packages/ariadne/tests/cli/install-user.test.ts
  - packages/ariadne/tests/cli/help.test.ts
  - packages/ariadne/tests/cli/command-drift.test.ts
  - packages/ariadne/tests/cli/agents-block.test.ts
  - packages/ariadne/tests/helpers/user-scope.ts
  - packages/ariadne/tests/helpers/ari-0.7.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/AGENTS.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "'ari uninstall --scope user' that would remove anything (no --dry-run) fails with exit 1 and _tag UserScopeNeedsTerminal unless stdin and stdout are both terminals, with --yes and with --json too, before any file under the home directory changes; with --dry-run it still runs without a terminal; in a terminal with --yes (and --json) it removes exactly as before; ARI_RUN still refuses first with _tag InsideRun, --git-hooks with --scope user is still a usage error (exit 2), and the project-scope uninstall is unchanged"
    checks: [uninstall, legacy]
  - id: "AC-2"
    text: "The before-shell hook denies 'ari install --scope user' (also --scope=user, any option order, through bunx, a path or bash -lc) unless --dry-run, -d or --check is among its words, and 'ari uninstall --scope user' unless --dry-run or -d is among them, with a reason that names a person and a terminal; it does so also where no repository that ari governs is involved (the working directory outside every repository); outside a governed repository 'ari install --scope user --dry-run', 'ari install --scope user --check', 'ari uninstall --scope user --dry-run' and a project 'ari install' are allowed; the existing people-only and shell rules keep their decisions"
    checks: [guards, hooks]
  - id: "AC-3"
    text: "The before-edit hook and the shell write check deny a write, a new directory or a removal at or under ~/.ari (the HOME of the hook process, resolved through symbolic links), and a removal of a directory that contains it, with a reason that names ari's own files in the home directory, also when no governed repository is involved; when ~/.ari is the .ari directory of a repository that ari governs (a home that is itself a repository), a file that agents may write there (a design or a contract) is decided by the project's rules as before; writes elsewhere are unchanged"
    checks: [guards, hooks]
  - id: "AC-4"
    text: "README, docs/reference.md, docs/design.md and AGENTS.md describe the terminal requirement of the user-scope uninstall, the shell rule for the user-scope commands and the guard of ~/.ari; the existing uninstall, 0.7 skill, legacy integration, user install, shell, people-only and write tests pass, changed only to run a user-scope removal in a terminal; the help, command-drift and agents-block tests pass"
    checks: [uninstall, legacy, hooks, drift]
checks:
  guards:
    run: bun test packages/ariadne/tests/hooks/user-scope-guards.test.ts --timeout 60000
    expect: pass
    timeout: 900
  uninstall:
    run: bun test packages/ariadne/tests/cli/uninstall-user.test.ts packages/ariadne/tests/cli/install-user.test.ts --timeout 60000
    expect: pass
    timeout: 1200
  legacy:
    run: bun test packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/uninstall-skills.test.ts packages/ariadne/tests/cli/legacy-integrations.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  hooks:
    run: bun test packages/ariadne/tests/hooks/shell.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/hooks/write-ari-paths.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Owner decision O9 keeps enforcement with project installs, and the user-scope commands change a person's own files: `ari install --scope user` already applies only from a terminal, but `ari uninstall --scope user` still removes with `--yes` from anywhere, the shell hook stops a user-scope command only inside a repository that ari governs, and nothing stops an agent from editing or deleting ari's own files under `~/.ari` (receipts, the user install manifest, the notices and liveness files, and the trust records).

This task makes the user-scope uninstall need a terminal as the install does, lets the shell hook of a project install deny the applying forms of both user-scope commands wherever the agent runs them, and guards `~/.ari` in the write checks of the project hooks. The terminal requirement and the shell rule of `ari update --apply` belong to the update branch, which adds that command.

A reviewer verifies it with the checks, and by running `ari uninstall --scope user --yes </dev/null` with `HOME` pointed at a scratch directory, and `ari hook claude before-edit` with a payload whose file lies under that `HOME`'s `.ari`.
