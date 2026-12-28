---
title: "Give the installation and the memory a guide of their own"
pack: "basic"
priority: "normal"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
  - tools/scripts/blood-docs.test.ts
lock:
  - packages/**
  - clikit/**
depends: ["take-an-installation-away-and-permit-agents-in"]
criteria:
  - id: "AC-1"
    text: "The chapters of ariadne/AGENTS.md about installing, removing, the doctor and updates stand in src/services/install/AGENTS.md, and those about knowledge, sleep, snapshots and their commands in src/services/knowledge/AGENTS.md, word for word but for their links"
    checks: [guides]
  - id: "AC-2"
    text: "The main guide says in a few lines what each of the two covers, links to it, and names the functions that the checks of closed tasks look for there"
    checks: [guides, names]
  - id: "AC-3"
    text: "Every link in the three guides and in the list of differences leads to a file and a heading that exist, and a test in the repository keeps it so"
    checks: [links]
checks:
  guides:
    run: "grep -q 'src/services/install/AGENTS.md' ariadne/AGENTS.md && grep -q 'src/services/knowledge/AGENTS.md' ariadne/AGENTS.md && grep -q '^## The plan of an installation' ariadne/src/services/install/AGENTS.md && grep -q '^## Sleep' ariadne/src/services/knowledge/AGENTS.md"
    expect: pass
    timeout: 30
  names:
    run: "for name in install_managed_file detect_install_state plan_install execute_plan run_install run_user_install run_uninstall allow_agents check_receipts build_context supersede_entry apply_proposal restore_snapshot memory_request Unfinished; do grep -q \"$name\" ariadne/AGENTS.md || { echo \"$name is missing\"; exit 1; }; done"
    expect: pass
    timeout: 30
  links:
    run: "bun test tools/scripts/blood-docs.test.ts"
    expect: pass
    timeout: 120
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
`ariadne/AGENTS.md` had more than 1,100 lines, and whoever works on one part had to read all of it. Two groups of chapters move into guides beside the code they are about. Nothing is written anew: a reviewer compares the moved chapters with those of the commit before, and reads the lines that replace them.

The rule that a test never reaches the home of a person stays in the main guide, with a link to how a test of an installation keeps it.
