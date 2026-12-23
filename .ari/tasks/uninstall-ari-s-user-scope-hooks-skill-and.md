---
title: "Uninstall ari's user-scope hooks, skill and manifest byte for byte"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/uninstall*.ts
  - packages/ariadne/src/commands/install-user*.ts
  - packages/ariadne/src/services/uninstall/**
  - packages/ariadne/src/services/install/user-*.ts
  - packages/ariadne/tests/cli/uninstall*.test.ts
  - packages/ariadne/tests/cli/install-user*.test.ts
  - packages/ariadne/tests/helpers/user-scope.ts
  - packages/ariadne/README.md
  - packages/ariadne/docs/reference.md
  - packages/ariadne/AGENTS.md
lock:
  - packages/ariadne/src/services/hooks/user-hooks.ts
  - packages/ariadne/src/services/integrations/managed-file.ts
  - packages/ariadne/src/services/legacy/skills.ts
depends: []
criteria:
  - id: "AC-1"
    text: "After 'ari install --scope user --yes' for claude and codex, 'ari uninstall --scope user --yes' run outside any git repository gives the home back byte for byte: a settings file that existed before the install gets its earlier bytes back, a file that ari created is removed, each ari skill directory that is left empty is removed, the receipts of those files are dropped and ~/.ari/user-install.json is removed; the report has one hooks row per agent, one user-skill row per skill place and a manifest row"
    checks: [user]
  - id: "AC-2"
    text: "A file changed after the install keeps the change: a settings file that gained a key loses only ari's user entries; an ari skill whose text changed after ari wrote it is skipped with a reason and left byte for byte; a SKILL.md that ari did not write gets no row and is left as it is; a settings file that is a symbolic link is restored through the link and stays a link"
    checks: [user]
  - id: "AC-3"
    text: "At user scope --hooks removes only the user hooks and --skills only ari's user skill and ari 0.7's user skills; --agent limits the hooks to the named agents and the skill places to those that a named agent reads; an uninstall that leaves part of the user install rewrites the manifest to list what is still installed (a restored manifest row), and only the uninstall that removes the last part removes the manifest"
    checks: [user]
  - id: "AC-4"
    text: "--dry-run writes nothing and reports exactly the rows of the real run that follows; --git-hooks with --scope user exits 2 and names the repository; inside an unattended run (ARI_RUN set) a user-scope uninstall refuses with _tag InsideRun before any file under the home changes"
    checks: [user]
  - id: "AC-5"
    text: "Each installed row of 'ari install --scope user' carries undo, the uninstall command that reverses it: 'ari uninstall --scope user --agent <agent> --hooks' for a hooks row and 'ari uninstall --scope user --agent <agents that read it> --skills' for a skill row, null for skipped, failed and pending rows and in a dry run; running a row's undo command with --yes removes that piece and leaves the others"
    checks: [user, drift]
  - id: "AC-6"
    text: "The help and the 0.7 cleanup hold: the descriptions of uninstall's --mcp, --skills and --scope still name ari 0.7 and no other option names a skill; the existing uninstall, 0.7 skill, legacy integration and help tests pass, uninstall.test.ts changing only where it pinned that --scope user --hooks is a usage error; README, reference and AGENTS.md name only live commands"
    checks: [legacy, drift]
checks:
  user:
    run: bun test packages/ariadne/tests/cli/uninstall-user.test.ts packages/ariadne/tests/cli/install-user.test.ts --timeout 60000
    expect: pass
    timeout: 900
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 60000
    expect: pass
    timeout: 600
  legacy:
    run: bun test packages/ariadne/tests/cli/uninstall.test.ts packages/ariadne/tests/cli/uninstall-skills.test.ts packages/ariadne/tests/cli/legacy-integrations.test.ts packages/ariadne/tests/cli/help.test.ts --timeout 60000
    expect: pass
    timeout: 1800
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari install --scope user` writes ari's session start hooks into each agent's home, the receipted `ari` skill into `~/.claude/skills` and `~/.agents/skills`, and `~/.ari/user-install.json`. Per owner decision O8 the uninstall must remove them byte for byte. Today `ari uninstall --scope user` handles only what ari 0.7 left (MCP entries and skills) and refuses `--hooks`.

This task teaches the user-scope uninstall the user hooks, ari's user skill and the manifest, keeps the 0.7 cleanup as it is, and gives the rows of the user install their undo commands. A reviewer verifies it with the checks, and by running `ari install --scope user --yes` and then `ari uninstall --scope user --dry-run` with `HOME` pointed at a scratch directory.
