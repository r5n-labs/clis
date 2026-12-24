---
title: "Close the gaps the review found in the user-scope install"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/hooks/**
  - packages/ariadne/src/services/setup-check/**
  - packages/ariadne/src/services/uninstall/**
  - packages/ariadne/src/services/install/**
  - packages/ariadne/src/services/doctor/**
  - packages/ariadne/src/services/integrations/**
  - packages/ariadne/src/commands/**
  - packages/ariadne/tests/**
  - packages/ariadne/README.md
  - packages/ariadne/docs/**
  - packages/ariadne/AGENTS.md
  - SECURITY.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "At user scope (ARI_HOOK_SCOPE=user), in a repository whose .ari/config.json names commands that no person has trusted on this machine or that changed since, the session start answers only ari's fixed user-scope rules and one fixed line saying that the repository's commands are untrusted: no brief, context pack, next action, import hint or other text built from the repository's files, no journal entry, and no systemMessage notice that asks the person to trust the commands; a project-scope session start in the same repository is unchanged"
    checks: [review-fixes, hooks]
  - id: "AC-2"
    text: "When the user copy answers in a repository with .ari/, its rules no longer claim that a shell hook stops commands and say that no ari project hook guards the session, while the people-only rule stays; the setup check then reports that ari's project hooks for the host agent are missing, with 'ari install --agent <agent> --hooks', when the repository's hook file for the host (or Claude Code's, for Cursor and Copilot) holds no ari hooks; a project hook's session start text and setup findings are unchanged"
    checks: [review-fixes, hooks]
  - id: "AC-3"
    text: "SECURITY.md, the README, docs/reference.md, docs/design.md and the shell hook's deny reasons say that the user-scope install and uninstall and 'ari update --apply' apply only from a terminal, and no longer that they apply only from a person's terminal; the docs say that a terminal is not proof that a person is present"
    checks: [review-fixes, hooks]
  - id: "AC-4"
    text: "A home directory that is a git repository, whose .ari/ holds ari's user state and no config.json, is not an ari project: a user-scope session start in a directory below it allows, starts no git process and writes no file, and a project hook there sees no governing project; a home .ari/ that holds config.json still counts as a project"
    checks: [review-fixes, hooks]
  - id: "AC-5"
    text: "After 'ari install --scope user --agent claude,codex' and 'ari uninstall --scope user' in a home that held only ~/.claude/settings.json, the home holds the same files byte for byte and none of the directories that the install created (~/.codex, ~/.agents, ~/.claude/skills, ~/.ari/receipts, ~/.ari), and no receipt store that holds only {}; a directory that existed before the install, or that still holds other files, stays"
    checks: [uninstall]
  - id: "AC-6"
    text: "'ari uninstall --scope user' clears the user state (update.json, update.lock, notices.json, seen.json and the updates key of cli-state.json) once no user target remains also when ~/.ari/user-install.json is absent, and names it on the manifest row; with no user target and no state there is no manifest row; a dry run reports the same and changes nothing; docs/design.md and docs/reference.md describe this"
    checks: [uninstall]
  - id: "AC-7"
    text: "'ari doctor' reads ~/.ari/seen.json: with a manifest it reports a 'user hooks ran' check naming, per listed agent, when its user hooks last ran in a repository with .ari/, ok when every listed agent ran within 14 days and warn naming each agent that never ran or not within 14 days, with a hint; and a user copy that steps aside because it cannot tell whether the host loads the repository's project hooks gives Claude Code, Codex CLI and Gemini CLI payloads a systemMessage notice saying so at most once a day per repository, with no model context"
    checks: [review-fixes, doctor, hooks]
  - id: "AC-8"
    text: "README.md, docs/reference.md, docs/design.md and the package AGENTS.md describe the behaviour of AC-1 to AC-7, and the command-drift, agents-block, help, install-paths, session-start, import-surface and unattended-run tests pass"
    checks: [drift]
checks:
  review-fixes:
    run: bun test packages/ariadne/tests/hooks/user-scope-review.test.ts --timeout 60000
    expect: pass
    timeout: 900
  hooks:
    run: bun test packages/ariadne/tests/hooks/user-scope.test.ts packages/ariadne/tests/hooks/setup-check.test.ts packages/ariadne/tests/hooks/setup-check-update.test.ts packages/ariadne/tests/hooks/session-start.test.ts packages/ariadne/tests/hooks/people-only.test.ts packages/ariadne/tests/hooks/user-scope-guards.test.ts packages/ariadne/tests/hooks/update-guard.test.ts packages/ariadne/tests/hooks/projects.test.ts packages/ariadne/tests/hooks/projects-git-free.test.ts packages/ariadne/tests/hooks/waiting.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  uninstall:
    run: bun test packages/ariadne/tests/cli/uninstall-user-state.test.ts packages/ariadne/tests/cli/uninstall-user.test.ts packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/uninstall-skills.test.ts packages/ariadne/tests/cli/install-user.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  doctor:
    run: bun test packages/ariadne/tests/cli/setup-check-surface.test.ts packages/ariadne/tests/cli/doctor.test.ts packages/ariadne/tests/cli/suggestions.test.ts --timeout 60000
    expect: pass
    timeout: 1800
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts packages/ariadne/tests/cli/agents-block.test.ts packages/ariadne/tests/cli/help.test.ts packages/ariadne/tests/cli/install-paths.test.ts packages/ariadne/tests/cli/agents-user-scope-doc.test.ts packages/ariadne/tests/cli/import-surface.test.ts packages/ariadne/tests/cli/run-unattended.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 5
---
A review of the user-scope install found seven gaps. At user scope, a cloned repository's untrusted configuration still drives the session start and its notice asks the person to trust it; the user copy's rules claim guards that only project hooks provide; the docs promise a person where only a terminal is checked; a home directory that is a git repository becomes an ari project through ari's own ~/.ari; the user uninstall leaves the directories and empty receipt stores it created, and keeps the user state when the manifest is absent; and ~/.ari/seen.json has no reader.

This task closes each gap and pins it with a test that fails on the previous behaviour. A reviewer can verify it with tests/hooks/user-scope-review.test.ts, the uninstall and doctor tests named in the checks, and by reading the changed sections of the README, docs/reference.md and docs/design.md.
